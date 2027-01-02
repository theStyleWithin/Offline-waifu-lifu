//! What every screen shares. The rules and saves are the desktop game's own (see js.rs); the
//! screens only draw what they are given and say what was chosen.

use crate::files::{self, Places};
use crate::js::Js;
use crate::ui::{r, rgb, Look, Ui, R};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::rc::Rc;
use std::time::Instant;

pub const VERSION: &str = "0.4";

/// Shown wherever something is backed up or ejected.
pub const KEEP_PUT: &str =
    "Keep your art and story folders where they are. Moving or renaming them after you back up or eject can interrupt your game.";

pub type Res = Result<(), String>;
pub type FileDone = Rc<dyn Fn(&mut App, String) -> Res>;
type Then = Box<dyn FnOnce(&mut App) -> Res>;
type Typed = Box<dyn FnOnce(&mut App, String) -> Res>;
type Picked = Box<dyn FnOnce(&mut App, usize) -> Res>;

// Text, numbers and lists from the game's data, without tripping on what is missing.
pub fn text_of<'a>(j: &'a Value, key: &str) -> &'a str {
    j.get(key).and_then(Value::as_str).unwrap_or("")
}
pub fn num(j: &Value, key: &str) -> i32 {
    num_or(j, key, 0)
}
pub fn num_or(j: &Value, key: &str, otherwise: i32) -> i32 {
    j.get(key).and_then(Value::as_f64).map_or(otherwise, |n| n as i32)
}
pub fn flag(j: &Value, key: &str) -> bool {
    j.get(key).and_then(Value::as_bool).unwrap_or(false)
}
pub fn arr<'a>(j: &'a Value, key: &str) -> &'a [Value] {
    j.get(key).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}
/// "+3", "-1".
pub fn plus(n: i32) -> String {
    format!("{}{n}", if n >= 0 { "+" } else { "" })
}
pub fn by_id<'a>(list: &'a [Value], id: &str) -> Option<&'a Value> {
    list.iter().find(|x| text_of(x, "id") == id)
}
/// "#rrggbb" as a number.
pub fn hex_color(text: &str) -> u32 {
    hex_color_or(text, 0x9aa3ad)
}
pub fn hex_color_or(text: &str, otherwise: u32) -> u32 {
    text.strip_prefix('#').filter(|h| h.len() == 6).and_then(|h| u32::from_str_radix(h, 16).ok()).unwrap_or(otherwise)
}

pub struct App {
    // ---- The game that is open ----
    pub js: Js,
    pub ui: Ui,
    pub places: Places,
    pub state: Rc<Value>,
    pub defs: Rc<Value>,
    pub profile: Value,
    pub day: String,
    pub folder: String, // the open profile's own
    pub playing: bool,
    answers: HashMap<String, Rc<Value>>, // queries since the last change

    // ---- Where the player is ----
    pub view: String,
    pub message: String,
    pub viewing: String,
    message_until: u64,
    pub page: i32,
    pub settings_from: String, // where Back leaves Settings for
    pub running: bool,
    pub names_stale: bool, // the player's own names, which are never translated

    // ---- Questions drawn over the screen ----
    pub confirm_text: String,
    confirmed: Option<Then>,
    typed_done: Option<Typed>,
    pub pick_title: String,
    pub pick_options: Vec<String>,
    pick_at: i32,
    pick_page: i32,
    picked: Option<Picked>,
    pub overlay_focus: String, // where the choice starts on the next question or list
    pub return_focus: String,  // where it goes on the next frame of a screen
    pub back_used: bool,       // the screen has answered this B

    // Lists of the player's files, to pick one from.
    pub file_title: String,
    pub file_from: String,
    pub file_endings: Vec<&'static str>,
    pub file_done: Option<FileDone>,
    pub file_found: Vec<String>,
    pub file_deep: bool,

    // Card Maker
    pub draft: Value,
    pub draft_opened: Value, // the card as typed, and as it was opened
    pub draft_picture: String,
    pub search: String,
    pub series: String,
    pub card_folder: String,
    pub ticked: HashSet<String>,
    pub choosing: bool,  // choosing cards to export
    pub arranging: bool, // with this, a second press says where the first goes
    pub moving: String,

    // Collection and Hotel
    pub filters: Value,
    pub hotel_filters: Value,
    pub character_folder: String,
    pub tab: String,

    // Screens with a good deal of their own to remember.
    pub battle_stage: i32,
    pub wheel: crate::play::Wheels,
    pub town: crate::town::Town,
    pub games: crate::games::Games,
    pub story: crate::story::Story,
    pub vn: crate::vn::Vn,
    pub vn_edit: crate::vnedit::Edit,

    clock: Instant,
    pub log: Option<std::fs::File>,
}

fn no_filters(sort: &str) -> Value {
    json!({"search": "", "rarity": "", "element": "", "trait": "", "nature": "", "series": "", "tag": "", "sort": sort})
}

impl App {
    pub fn new(js: Js, ui: Ui, places: Places, clock: Instant) -> App {
        App {
            js,
            ui,
            places,
            state: Rc::default(),
            defs: Rc::default(),
            profile: Value::Null,
            day: String::new(),
            folder: String::new(),
            playing: false,
            answers: HashMap::new(),
            view: "start".into(),
            message: String::new(),
            viewing: String::new(),
            message_until: 0,
            page: 0,
            settings_from: "swiper".into(),
            running: true,
            names_stale: true,
            confirm_text: String::new(),
            confirmed: None,
            typed_done: None,
            pick_title: String::new(),
            pick_options: Vec::new(),
            pick_at: 0,
            pick_page: 0,
            picked: None,
            overlay_focus: String::new(),
            return_focus: String::new(),
            back_used: false,
            file_title: String::new(),
            file_from: String::new(),
            file_endings: Vec::new(),
            file_done: None,
            file_found: Vec::new(),
            file_deep: false,
            draft: json!({}),
            draft_opened: Value::Null,
            draft_picture: String::new(),
            search: String::new(),
            series: String::new(),
            card_folder: String::new(),
            ticked: HashSet::new(),
            choosing: false,
            arranging: false,
            moving: String::new(),
            filters: no_filters("my order"),
            hotel_filters: no_filters("level"),
            character_folder: String::new(),
            tab: "food".into(),
            battle_stage: 0,
            wheel: Default::default(),
            town: Default::default(),
            games: Default::default(),
            story: Default::default(),
            vn: Default::default(),
            vn_edit: Default::default(),
            clock,
            log: None,
        }
    }

    /// Milliseconds since the game started.
    pub fn ticks(&self) -> u64 {
        self.clock.elapsed().as_millis() as u64
    }

    pub fn note(&mut self, line: &str) {
        let now = self.ticks();
        if let Some(log) = &mut self.log {
            let _ = writeln!(log, "{now} {line}");
        }
    }

    pub fn say(&mut self, m: impl Into<String>) {
        self.message = m.into();
        self.message_until = self.ticks() + 6000;
    }

    pub fn message_showing(&self) -> bool {
        !self.message.is_empty() && self.ticks() < self.message_until
    }

    /// A refusal by the game is shown, not fatal.
    pub fn attempt(&mut self, f: impl FnOnce(&mut App) -> Res) -> bool {
        match f(self) {
            Ok(()) => true,
            Err(e) => {
                self.note(&format!("refused: {e}"));
                self.say(e);
                false
            }
        }
    }

    /// Does one thing in the game. None if it was refused; the reason is on screen.
    pub fn act_result(&mut self, action: &str, args: Value) -> Option<Value> {
        self.message.clear();
        match self.js.call("act", json!([action, args])) {
            Ok(mut reply) => {
                if let Some(day) = reply.get("day").and_then(Value::as_str) {
                    self.day = day.into();
                }
                self.state = Rc::new(reply["state"].take());
                self.changed();
                Some(reply["result"].take())
            }
            Err(e) => {
                self.note(&format!("refused: {e}"));
                self.say(e);
                None
            }
        }
    }

    /// The same, showing what the game answers.
    pub fn act(&mut self, action: &str, args: Value) -> bool {
        match self.act_result(action, args) {
            Some(result) => {
                if let Some(s) = result.as_str().filter(|s| !s.is_empty()) {
                    self.say(s);
                }
                true
            }
            None => false,
        }
    }

    /// A question for the game's rules, remembered until the next change.
    pub fn query(&mut self, name: &str, args: Value) -> Rc<Value> {
        let key = format!("{name}{args}");
        if let Some(found) = self.answers.get(&key) {
            return found.clone();
        }
        let got = match self.js.call(name, args) {
            Ok(v) => v,
            Err(e) => {
                self.note(&format!("refused: {e}"));
                self.say(e);
                Value::Null
            }
        };
        let got = Rc::new(got);
        self.answers.insert(key, got.clone());
        got
    }

    pub fn changed(&mut self) {
        self.answers.clear();
        self.names_stale = true;
    }

    /// Takes the state out of a reply from the game.
    pub fn take_state(&mut self, reply: &mut Value) {
        self.state = Rc::new(reply["state"].take());
        self.changed();
    }

    pub fn enter(&mut self, mut snapshot: Value) -> Res {
        if !snapshot["state"].is_object() {
            return Err("That profile could not be opened.".into());
        }
        self.day = text_of(&snapshot, "day").into();
        self.folder = text_of(&snapshot, "dir").into();
        let notice = text_of(&snapshot, "notice").to_string();
        self.profile = snapshot["profile"].take();
        self.state = Rc::new(snapshot["state"].take());
        self.playing = true;
        self.changed();
        self.ui.forget_pictures();
        self.draft = json!({});
        self.draft_opened = json!({});
        self.draft_picture.clear();
        self.search.clear();
        self.series.clear();
        self.card_folder.clear();
        self.character_folder.clear();
        self.ticked.clear();
        self.choosing = false;
        self.arranging = false;
        self.moving.clear();
        self.filters = no_filters("my order");
        self.hotel_filters = no_filters("level");
        self.tab = "food".into();
        self.battle_stage = 0;
        self.town = Default::default();
        self.story = Default::default();
        self.vn_edit = Default::default();
        self.games = Default::default();
        let place = &self.state["place"];
        self.viewing = text_of(place, "viewing").into();
        self.view = place.get("view").and_then(Value::as_str).unwrap_or("swiper").into();
        if self.view == "settings" {
            self.view = "swiper".into();
        }
        self.page = 0;
        self.message.clear();
        if !notice.is_empty() {
            self.say(notice);
        }
        Ok(())
    }

    /// Asks the game for a profile and opens it.
    pub fn open(&mut self, call: &str, args: Value) -> Res {
        let snapshot = self.js.call(call, args)?;
        self.enter(snapshot)
    }

    pub fn leave(&mut self) {
        self.stack_stop();
        self.vn_stop();
        self.games.held = Value::Null;
        self.attempt(|a| a.js.call("leave", json!([])).map(drop));
        self.playing = false;
        self.state = Rc::default();
        self.changed();
        self.ui.forget_pictures();
        self.view = "start".into();
        self.page = 0;
    }

    pub fn show(&mut self, name: &str) {
        self.stack_stop();
        self.vn_stop();
        self.games.held = Value::Null;
        self.town.watching = false;
        self.town.walking = false;
        self.view = name.into();
        self.page = 0;
        self.message.clear();
        self.choosing = false;
        self.arranging = false;
        self.ticked.clear();
        self.moving.clear();
        self.note(&format!("view {name}"));
        // Remembered so that the game reopens on the same screen.
        if self.playing && name != "settings" && name != "files" {
            let viewing = (!self.viewing.is_empty()).then_some(self.viewing.as_str());
            let args = json!(["setPlace", {"view": name, "viewing": viewing}]);
            match self.js.call("act", args) {
                Ok(mut reply) => self.state = Rc::new(reply["state"].take()),
                Err(e) => self.note(&format!("place: {e}")),
            }
        }
    }

    pub fn sure(&mut self, question: impl Into<String>, then: impl FnOnce(&mut App) -> Res + 'static) {
        self.confirm_text = question.into();
        self.confirmed = Some(Box::new(then));
        self.overlay_focus = "no".into(); // the answer that loses nothing
    }

    pub fn ask(&mut self, title: &str, start: &str, limit: usize, done: impl FnOnce(&mut App, String) -> Res + 'static) {
        self.typed_done = Some(Box::new(done));
        if !self.ui.focused().starts_with("pick:") {
            self.return_focus = self.ui.focused().into();
        }
        self.ui.ask(title, start, limit);
    }

    pub fn pick(&mut self, title: impl Into<String>, options: Vec<String>, current: i32, done: impl FnOnce(&mut App, usize) -> Res + 'static) {
        // The cursor comes back to what opened the list, unless a press there spends or removes.
        let from = self.ui.focused().to_string();
        if !from.is_empty() && !from.starts_with("pick:") && !crate::ui::acts(&from) {
            self.return_focus = from;
        }
        self.pick_title = title.into();
        self.pick_at = current;
        self.pick_page = if current > 0 { current / 30 } else { 0 };
        self.overlay_focus = if current >= 0 { format!("pick:{current}") } else { String::new() };
        if current < 0 && options.first().is_some_and(|o| o.starts_with("Empty")) {
            self.overlay_focus = "pick:1".into();
        }
        self.pick_options = options;
        self.picked = Some(Box::new(done));
    }

    pub fn choose_file(&mut self, title: &str, endings: &[&'static str], deep: bool, done: impl Fn(&mut App, String) -> Res + 'static) {
        self.file_title = title.into();
        self.file_endings = endings.to_vec();
        self.file_done = Some(Rc::new(done));
        self.file_from = self.view.clone();
        self.show("files");
        self.file_deep = deep;
        self.file_found = self.places.list(&self.file_endings, deep);
        if let Some(first) = self.file_found.first() {
            self.return_focus = format!("f:{first}");
        }
    }

    /// The plain choice asked before any backup or eject writes a file.
    pub fn choose_format(&mut self, then: impl FnOnce(&mut App, bool) -> Res + 'static) {
        self.pick(
            "Save as",
            vec!["Normal file".into(), "Zip file (smaller)".into()],
            -1,
            move |a, chosen| {
                if chosen <= 1 {
                    then(a, chosen == 1)
                } else {
                    Ok(())
                }
            },
        );
    }

    /// Something on screen is changing by itself, so it has to be drawn again.
    pub fn moving_things(&self) -> bool {
        !self.wheel.spinning.is_empty()
            || self.town.walking
            || (self.town.watching && self.ticks() - self.town.watched_at > 3500)
            || (!self.games.paused && self.view == "games")
            || self.vn_moving()
    }

    // ---- Looking things up ----

    /// Empty if the player's file has moved or gone.
    pub fn art_path(&mut self, art: &str) -> String {
        let places = self.query("artPlaces", json!([]));
        match places.get(art).and_then(Value::as_str) {
            Some(at) => at.into(),
            None => format!("{}/art/{art}", self.folder),
        }
    }

    pub fn rarity_color(&self, rarity: &str) -> u32 {
        arr(&self.defs, "rarities").iter().find(|x| text_of(x, "name") == rarity).map_or(0x9aa3ad, |x| hex_color(text_of(x, "color")))
    }

    /// A blurred card stays blurred wherever its picture shows.
    pub fn blurred(&self, art: &str) -> bool {
        arr(&self.state, "cards").iter().any(|c| flag(c, "blurred") && text_of(c, "art") == art)
    }

    pub fn owned(&self, item: &str) -> i32 {
        num(&self.state["inventory"], item)
    }

    // ---- Pieces screens are made of ----

    /// B, when nothing is over the screen.
    pub fn back(&mut self) -> bool {
        if !(self.ui.input.back && self.confirm_text.is_empty() && self.pick_options.is_empty() && !self.ui.typing()) {
            return false;
        }
        self.back_used = true;
        true
    }

    pub fn heading(&mut self, title: &str, has_back: bool) -> bool {
        let c = self.ui.theme.text;
        self.ui.bold(title, 204, 16, 26, c, if has_back { 920 } else { 1060 });
        has_back && (self.ui.button("back", r(1158, 12, 110, 38), "Back", Look::default()) || self.back())
    }

    pub fn pager(&mut self, total: usize, per: i32, y: i32) {
        let pages = ((total as i32 + per - 1) / per).max(1);
        self.page = self.page.min(pages - 1).max(0);
        if pages < 2 {
            return;
        }
        if self.ui.button("prev", r(610, y, 100, 40), "Previous", Look::default().enabled(self.page > 0)) {
            self.page -= 1;
        }
        let muted = self.ui.theme.muted;
        self.ui.centered(&format!("{} / {pages}", self.page + 1), r(720, y, 90, 40), 17, muted, false);
        if self.ui.button("next", r(820, y, 100, 40), "Next", Look::default().enabled(self.page < pages - 1)) {
            self.page += 1;
        }
    }

    pub fn art(&mut self, file: &str, at: R, cover: bool) {
        let path = self.art_path(file);
        if path.is_empty() {
            // see Backup to find it again
            let t = self.ui.theme;
            self.ui.fill(at, t.control);
            if at.w >= 90 {
                self.ui.centered("Picture not found", at, 14, t.muted, false);
            }
            return;
        }
        let blur = self.blurred(file);
        self.ui.picture(&path, at, cover, blur);
    }

    pub fn card_face(&mut self, at: R, card: &Value, title: &str, image_height: i32) {
        let color = rgb(self.rarity_color(text_of(card, "rarity")));
        let t = self.ui.theme;
        self.ui.round(at, color, 14);
        self.ui.round(at.grow(-3), t.card, 11);
        self.art(text_of(card, "art"), r(at.x + 3, at.y + 3, at.w - 6, image_height), true);
        self.ui.bold(title, at.x + 10, at.y + image_height + 8, 16, t.text, at.w - 20);
        let mut y = at.y + image_height + 30;
        for (a, b) in [("rarity", "element"), ("trait", "nature")] {
            if y + 14 > at.y + at.h {
                break;
            }
            let line = format!("{} \u{b7} {}", text_of(card, a), text_of(card, b));
            self.ui.text(&line, at.x + 10, y, 13, t.muted, at.w - 20);
            y += 17;
        }
    }

    /// A card in a grid of five across. True when chosen.
    pub fn tile(&mut self, id: &str, at: R, card: &Value, title: &str) -> bool {
        let hit = self.ui.area(id, at, true);
        if self.ui.focused() == id || self.moving == id {
            let ring = if self.moving == id { 0xe0588f } else { 0xffd978 };
            self.ui.round(at.grow(4), rgb(ring), 17);
        }
        self.card_face(at, card, title, at.h - 66);
        hit
    }

    pub fn stat_box(&mut self, x: i32, y: i32, w: i32, value: &str, label: &str) {
        let t = self.ui.theme;
        self.ui.round(r(x, y, w, 50), t.card, 10);
        self.ui.centered(value, r(x, y + 4, w, 24), 17, t.text, true);
        self.ui.centered(label, r(x, y + 28, w, 18), 12, t.muted, false);
    }

    /// A button that opens a list to choose from. `blank` is the choice of none.
    #[allow(clippy::too_many_arguments)]
    pub fn chooser(
        &mut self,
        id: &str,
        at: R,
        label: &str,
        mut options: Vec<String>,
        value: &str,
        blank: &str,
        done: impl FnOnce(&mut App, String) -> Res + 'static,
    ) -> bool {
        let shown = if value.is_empty() { blank } else { value };
        let face = if label.is_empty() { shown.to_string() } else { format!("{label}: {shown}") };
        if !self.ui.button(id, at, &face, crate::ui::look(15).left()) {
            return false;
        }
        if !blank.is_empty() {
            options.insert(0, blank.into());
        }
        let current = options.iter().position(|o| o == shown).unwrap_or(0);
        let copy = options.clone();
        let none = !blank.is_empty();
        let title = if label.is_empty() { blank } else { label };
        self.pick(title, options, current as i32, move |a, i| {
            let chosen = if none && i == 0 { String::new() } else { copy.get(i).cloned().unwrap_or_default() };
            done(a, chosen)
        });
        true
    }

    // ---- What is drawn over a screen ----

    pub fn modal(&self) -> bool {
        !self.confirm_text.is_empty() || self.ui.typing() || !self.pick_options.is_empty()
    }

    pub fn overlay(&mut self) {
        if !self.overlay_focus.is_empty() && !self.ui.typing() {
            let to = std::mem::take(&mut self.overlay_focus);
            self.ui.focus(&to);
        }
        let t = self.ui.theme;
        let input = self.ui.input;
        if self.ui.typing() {
            if let Some(out) = self.ui.keyboard(input) {
                if let Some(done) = self.typed_done.take() {
                    self.attempt(|a| done(a, out));
                }
            }
        } else if !self.confirm_text.is_empty() {
            self.ui.boxed(r(240, 210, 800, 260), t.panel, t.border, 14, 1);
            let question = self.confirm_text.clone();
            self.ui.wrapped(&question, 276, 250, 728, 20, t.text);
            let no = self.ui.button("no", r(340, 390, 270, 52), "No", Look::default()) || self.ui.input.back;
            let yes = self.ui.button("yes", r(670, 390, 270, 52), "Yes", crate::ui::look(20).primary(true));
            if yes || no {
                let then = self.confirmed.take();
                self.confirm_text.clear();
                if let (true, Some(then)) = (yes, then) {
                    self.attempt(then);
                }
            }
        } else {
            let total = self.pick_options.len() as i32;
            let pages = (total + 29) / 30;
            self.ui.boxed(r(160, 40, 960, 640), t.panel, t.border, 14, 1);
            let title = self.pick_title.clone();
            self.ui.bold(&title, 190, 60, 22, t.text, 740);
            if self.ui.button("pick:cancel", r(974, 54, 120, 38), "Cancel", Look::default()) || self.ui.input.back {
                self.pick_options.clear();
                return;
            }
            let from = self.pick_page * 30;
            for i in from..total.min(from + 30) {
                let k = i - from;
                let style = crate::ui::look(16).primary(i == self.pick_at).left();
                let at = r(190 + (k % 3) * 304, 108 + (k / 3) * 50, 292, 42);
                if self.ui.button(&format!("pick:{i}"), at, &self.pick_options[i as usize], style) {
                    let done = self.picked.take();
                    self.pick_options.clear();
                    if let Some(done) = done {
                        self.attempt(|a| done(a, i as usize));
                    }
                    return;
                }
            }
            if pages > 1 {
                if self.ui.button("pick:prev", r(490, 624, 100, 40), "Previous", Look::default().enabled(self.pick_page > 0)) {
                    self.pick_page -= 1;
                }
                self.ui.centered(&format!("{} / {pages}", self.pick_page + 1), r(600, 624, 80, 40), 16, t.muted, false);
                if self.ui.button("pick:next", r(690, 624, 100, 40), "Next", Look::default().enabled(self.pick_page < pages - 1)) {
                    self.pick_page += 1;
                }
            }
        }
    }

    pub fn fresh(&self, name: &str, ending: &str) -> String {
        self.places.fresh(name, ending)
    }

    pub fn short_or_base(&self, file: &str, deep: bool) -> String {
        if deep { files::short_name(file) } else { files::base_name(file) }.to_string()
    }
}
