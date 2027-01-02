//! Visual novels made with Sudo Make Visual Novel: the slots, and the player. The player follows
//! the one that comes with Sudo Make Visual Novel (github.com/theStyleWithin/sudo-make-art),
//! Copyright (C) 2026 by Gamehopper, used under its licence.

use crate::app::{arr, by_id, flag, hex_color_or, num, num_or, text_of, App};
use crate::audio::{self, Audio};
use crate::carts::Share;
use crate::pad::Button;
use crate::ui::{look, own, r, rgb, rgba, Look, H, R, W};
use sdl2::pixels::Color;
use serde_json::{json, Map, Value};

#[derive(Default)]
pub struct Vn {
    player: Option<Box<Player>>,
    sharing: String, // which novel is being shared
    naming: String,  // or having its characters named
    pub share: Share,
    slots: Value,
    audio: Audio,
}

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Title,
    Say,
    Choice,
    Wait,
    End,
}
#[derive(Clone, Copy, PartialEq)]
enum Menu {
    None,
    Main,
    Save,
    Load,
    History,
    Options,
}

struct Player {
    slot: String,
    dir: String,
    p: Value,
    vars: Map<String, Value>,
    sp: Map<String, Value>,
    log: Vec<Value>,
    options: Vec<Value>, // the choices on screen
    scene: String,
    bg: String,
    cg: String,
    music: String,
    who: String,
    full: String,
    prompt: String,
    ending: String,
    before: String,
    notice: String,
    at: i32,
    speed: i32,
    shown: usize,
    history_page: i32,
    first_line: usize, // of a line too long for one box
    page_end: usize,
    volume: f64,
    mode: Mode,
    menu: Menu,
    auto_play: bool,
    skip: bool,
    grab: bool,
    test: bool, // being tried out from the editor
    since: u64,
    done_at: u64,
    wait_until: u64,
    shake_until: u64,
    flash_until: u64,
    bg_since: u64,
    notice_until: u64,
    flash: Color,
}

impl Player {
    fn new(slot: &str, dir: String, p: Value) -> Player {
        Player {
            slot: slot.into(),
            dir,
            p,
            vars: Map::new(),
            sp: Map::new(),
            log: Vec::new(),
            options: Vec::new(),
            scene: String::new(),
            bg: String::new(),
            cg: String::new(),
            music: String::new(),
            who: String::new(),
            full: String::new(),
            prompt: String::new(),
            ending: String::new(),
            before: String::new(),
            notice: String::new(),
            at: 0,
            speed: 40,
            shown: 0,
            history_page: 0,
            first_line: 0,
            page_end: 0,
            volume: 0.8,
            mode: Mode::Title,
            menu: Menu::None,
            auto_play: false,
            skip: false,
            grab: true,
            test: false,
            since: 0,
            done_at: 0,
            wait_until: 0,
            shake_until: 0,
            flash_until: 0,
            bg_since: 0,
            notice_until: 0,
            flash: rgb(0xffffff),
        }
    }
    fn variable(&self, name: &str) -> Value {
        self.vars.get(name).cloned().unwrap_or_else(|| json!(0))
    }
}

/// A number as C's %g writes it.
fn general(d: f64) -> String {
    if !d.is_finite() {
        return d.to_string().to_lowercase();
    }
    let exponent = format!("{d:.5e}").split('e').nth(1).and_then(|e| e.parse::<i32>().ok()).unwrap_or(0);
    let trim = |s: &str| if s.contains('.') { s.trim_end_matches('0').trim_end_matches('.').to_string() } else { s.to_string() };
    if !(-4..6).contains(&exponent) {
        let s = format!("{d:.5e}");
        let (mantissa, _) = s.split_once('e').unwrap_or((&s, ""));
        format!("{}e{}{:02}", trim(mantissa), if exponent < 0 { '-' } else { '+' }, exponent.abs())
    } else {
        trim(&format!("{d:.*}", (5 - exponent).max(0) as usize))
    }
}

fn words(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => {
            let d = n.as_f64().unwrap_or(0.0);
            if d == d.floor() && d.abs() < 1e15 {
                (d as i64).to_string()
            } else {
                general(d)
            }
        }
        _ => String::new(),
    }
}

/// A value as written in a story: a number or a yes or no where it can be one.
fn value(v: &Value) -> Value {
    let Value::String(s) = v else { return if v.is_null() { json!(0) } else { v.clone() } };
    match s.as_str() {
        "true" => json!(true),
        "false" => json!(false),
        _ => s.trim_start().parse::<f64>().ok().filter(|d| d.is_finite()).map_or_else(|| json!(s), |d| json!(d)),
    }
}

fn number(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_bool().map(|b| if b { 1.0 } else { 0.0 }))
}

fn holds(v: &Player, c: &Value) -> bool {
    if !c.is_object() || text_of(c, "v").is_empty() {
        return true;
    }
    let (a, b) = (v.variable(text_of(c, "v")), value(&c["val"]));
    let order = match (number(&a), number(&b)) {
        (Some(x), Some(y)) => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
        _ => words(&a).cmp(&words(&b)),
    };
    match text_of(c, "op") {
        "!=" => order.is_ne(),
        ">" => order.is_gt(),
        "<" => order.is_lt(),
        ">=" => order.is_ge(),
        "<=" => order.is_le(),
        _ => order.is_eq(),
    }
}

fn set_variable(v: &mut Player, o: &Value) {
    let (name, op) = (text_of(o, "v"), text_of(o, "op"));
    let val = value(&o["val"]);
    let new = if op == "+" || op == "-" {
        let a = number(&v.variable(name)).unwrap_or(0.0);
        let b = number(&val).unwrap_or(0.0);
        json!(if op == "+" { a + b } else { a - b })
    } else {
        val
    };
    v.vars.insert(name.into(), new);
}

/// {name} in the words of a story is what that variable holds.
fn fill(v: &Player, text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(open) = rest.find('{') {
        out += &rest[..open];
        let inside = &rest[open + 1..];
        match inside.find('}') {
            Some(end) if end > 0 => {
                out += &words(&v.variable(inside[..end].trim_end_matches(' ')));
                rest = &inside[end + 1..];
            }
            _ => {
                out.push('{');
                rest = inside;
            }
        }
    }
    out + rest
}

fn entry<'a>(p: &'a Value, group: &str, id: &str) -> Option<&'a Value> {
    if id.is_empty() {
        return None;
    }
    p.get(group)?.get(id)
}
fn image_file(v: &Player, id: &str) -> String {
    entry(&v.p, "images", id).map_or("", |a| text_of(a, "file")).into()
}
fn scene_named<'a>(p: &'a Value, id: &str) -> Option<&'a Value> {
    by_id(arr(p, "scenes"), id)
}

fn clear_story(v: &mut Player) {
    v.vars = v.p.get("vars").and_then(Value::as_object).cloned().unwrap_or_default();
    v.sp = Map::new();
    v.log.clear();
    v.options.clear();
    v.scene.clear();
    v.bg.clear();
    v.cg.clear();
    v.before.clear();
    v.at = 0;
    v.auto_play = false;
    v.skip = false;
}

fn shown_at(look: &Value) -> Value {
    let at = look.get("at").and_then(Value::as_str).unwrap_or("center");
    json!({"sp": text_of(look, "sp"), "at": at})
}

/// How long Auto leaves a finished line up.
fn auto_pause(v: &Player) -> u64 {
    900 + (v.full.len() as f64 * 45.0 / (v.speed as f64 / 40.0).max(0.5)) as u64
}

impl App {
    fn toast(&mut self, v: &mut Player, text: impl Into<String>) {
        v.notice = text.into();
        v.notice_until = self.ticks() + 2200;
    }

    fn play_music(&mut self, v: &mut Player, id: &str, fade: f32) {
        v.music = id.into();
        let found = entry(&v.p, "sounds", id).map(|s| (text_of(s, "file").to_string(), text_of(s, "name").to_string()));
        let file = found.as_ref().map_or("", |f| f.0.as_str()).to_string();
        if let Some((_, name)) = &found {
            if !audio::playable(&file) {
                let text = format!("This kind of sound cannot be played: {name}");
                self.toast(v, text);
            }
        }
        self.vn.audio.music(&file, fade);
    }

    fn set_background(&mut self, v: &mut Player, id: &str, effect: &str) {
        v.before = if effect == "cut" { String::new() } else { image_file(v, &v.bg) };
        v.bg = id.into();
        v.bg_since = self.ticks();
        if effect == "black" || effect == "flash" {
            v.flash = rgb(if effect == "black" { 0x000000 } else { 0xffffff });
            v.flash_until = self.ticks() + 500;
            v.before.clear();
        }
        if entry(&v.p, "images", id).is_some_and(|a| flag(a, "video")) {
            self.toast(v, "Moving backgrounds (video) cannot be played here.");
        }
    }

    /// The steps that change what is seen or heard.
    fn visual(&mut self, v: &mut Player, st: &Value) {
        match text_of(st, "t") {
            "bg" => self.set_background(v, text_of(st, "img"), text_of(st, "fx")),
            "cg" => v.cg = text_of(st, "img").into(),
            "show" => drop(v.sp.insert(text_of(st, "ch").into(), shown_at(st))),
            "hide" => drop(v.sp.remove(text_of(st, "ch"))),
            "music" => {
                let fade = st.get("fade").and_then(Value::as_f64).unwrap_or(1.0) as f32;
                self.play_music(v, text_of(st, "snd"), fade);
            }
            _ => {}
        }
    }

    fn snapshot(&self, v: &Player) -> String {
        let back = i32::from(v.mode == Mode::Say || v.mode == Mode::Choice);
        let said = v.log.len() - usize::from(v.mode == Mode::Say && !v.log.is_empty());
        let log = &v.log[said.saturating_sub(60)..said];
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs()) as f64 * 1000.0;
        json!({"scene": v.scene, "i": v.at - back, "vars": v.vars, "bg": v.bg, "cg": v.cg, "sp": v.sp, "music": v.music, "log": log, "t": t})
            .to_string()
    }

    /// What the player remembers goes into this slot of the save file.
    fn kept(&self, v: &Player, key: &str) -> String {
        by_id(arr(&self.state, "vns"), &v.slot).map_or("", |s| text_of(&s["saves"], key)).into()
    }
    fn keep(&mut self, v: &Player, key: &str, text: &str) {
        if v.test && key == "auto" {
            return; // trying a story out is not reading it
        }
        self.act("vnKeep", json!({"id": v.slot, "key": key, "value": text}));
    }

    fn finish(&mut self, v: &mut Player, text: &str) {
        self.keep(v, "auto", "");
        v.mode = Mode::End;
        v.skip = false;
        v.auto_play = false;
        v.ending = if text.is_empty() { self.ui.i18n.tr("The End") } else { text.into() };
    }

    fn speak(&mut self, v: &mut Player, st: &Value) {
        v.who = text_of(st, "who").into();
        let sprite = text_of(st, "sprite");
        if !v.who.is_empty() && !sprite.is_empty() {
            if let Some(look) = v.sp.get_mut(&v.who) {
                look["sp"] = json!(sprite);
            }
        }
        v.full = fill(v, text_of(st, "text"));
        let name = entry(&v.p, "chars", &v.who).map_or("", |c| text_of(c, "name"));
        v.log.push(json!({"who": name, "text": v.full}));
        if v.log.len() > 200 {
            v.log.remove(0);
        }
        v.mode = Mode::Say;
        v.shown = 0;
        v.first_line = 0;
        v.page_end = 0;
        v.done_at = 0;
        v.since = self.ticks();
        v.grab = true;
        let now = self.snapshot(v);
        self.keep(v, "auto", &now);
    }

    /// Carries on through the story until something needs the player.
    fn run(&mut self, v: &mut Player) {
        // False when there is no such scene, and the story has ended.
        fn jump(a: &mut App, v: &mut Player, id: &str) -> bool {
            if scene_named(&v.p, id).is_none() {
                a.finish(v, "");
                return false;
            }
            v.scene = id.into();
            v.at = 0;
            true
        }
        for _ in 0..5000 {
            let Some(scene) = scene_named(&v.p, &v.scene) else { return self.finish(v, "") };
            let Some(st) = arr(scene, "steps").get(v.at.max(0) as usize).cloned() else { return self.finish(v, "") };
            v.at += 1;
            match text_of(&st, "t") {
                "say" => return self.speak(v, &st),
                "choice" => {
                    let open: Vec<Value> = arr(&st, "options").iter().filter(|o| holds(v, &o["if"])).cloned().collect();
                    if open.is_empty() {
                        continue;
                    }
                    v.options = open;
                    v.prompt = fill(v, text_of(&st, "prompt"));
                    v.mode = Mode::Choice;
                    v.grab = true;
                    v.skip = false;
                    let now = self.snapshot(v);
                    self.keep(v, "auto", &now);
                    return;
                }
                "goto" => {
                    if !jump(self, v, text_of(&st, "scene")) {
                        return;
                    }
                }
                "set" => set_variable(v, &st),
                "if" => {
                    let to = text_of(&st, if holds(v, &st) { "then" } else { "else" });
                    if !to.is_empty() && !jump(self, v, to) {
                        return;
                    }
                }
                "wait" => {
                    if v.skip {
                        continue;
                    }
                    let seconds = number(&value(&st["s"])).unwrap_or(1.0);
                    v.mode = Mode::Wait;
                    v.grab = true;
                    v.wait_until = self.ticks() + (seconds.clamp(0.0, 30.0) * 1000.0) as u64;
                    return;
                }
                "shake" => v.shake_until = self.ticks() + 450,
                "flash" => {
                    let color = st.get("color").and_then(Value::as_str).unwrap_or("#ffffff");
                    v.flash = rgb(hex_color_or(color, 0xffffff));
                    v.flash_until = self.ticks() + 320;
                }
                "sfx" => {
                    if let Some(s) = entry(&v.p, "sounds", text_of(&st, "snd")) {
                        self.vn.audio.sfx(text_of(s, "file"));
                    }
                }
                "movie" => {
                    if !v.skip {
                        self.toast(v, "A film clip was skipped: video cannot be played here.");
                    }
                }
                "end" => return self.finish(v, text_of(&st, "text")),
                _ => self.visual(v, &st),
            }
        }
        self.toast(v, "This story loops without ever stopping to show text.");
        v.mode = Mode::Say;
    }

    fn show_title(&mut self, v: &mut Player) {
        clear_story(v);
        v.mode = Mode::Title;
        v.menu = Menu::None;
        v.grab = true;
        let title = v.p["title"].clone();
        self.set_background(v, text_of(&title, "bg"), "cut");
        self.play_music(v, text_of(&title, "music"), 0.6);
    }

    fn begin_story(&mut self, v: &mut Player) {
        clear_story(v);
        v.scene = text_of(&v.p, "start").into();
        if v.scene.is_empty() {
            v.scene = arr(&v.p, "scenes").first().map_or("", |s| text_of(s, "id")).into();
        }
        self.play_music(v, "", 0.3);
        self.run(v);
    }

    fn restore_story(&mut self, v: &mut Player, text: &str) -> bool {
        let o: Value = serde_json::from_str(text).unwrap_or(Value::Null);
        let Some(steps) = o.is_object().then(|| scene_named(&v.p, text_of(&o, "scene"))).flatten().map(|s| arr(s, "steps").len() as i32) else {
            return false;
        };
        clear_story(v);
        v.menu = Menu::None;
        v.scene = text_of(&o, "scene").into();
        v.at = num(&o, "i").min(steps).max(0);
        if let Some(vars) = o["vars"].as_object() {
            v.vars = vars.clone();
        }
        v.log.extend(arr(&o, "log").iter().filter(|l| l.get("text").is_some()).cloned());
        v.bg = text_of(&o, "bg").into();
        v.cg = text_of(&o, "cg").into();
        for (c, s) in o["sp"].as_object().into_iter().flatten() {
            if entry(&v.p, "chars", c).is_some() && s.is_object() {
                v.sp.insert(c.clone(), shown_at(s));
            }
        }
        self.play_music(v, text_of(&o, "music"), 0.3);
        self.run(v);
        true
    }

    /// Closes the visual novel being played.
    pub fn vn_stop(&mut self) {
        let Some(v) = self.vn.player.take() else { return };
        self.vn.audio.stop();
        self.attempt(|a| a.js.call("vnClose", json!([v.dir])).map(drop));
        self.ui.forget_pictures();
    }

    pub fn vn_playing(&self) -> bool {
        self.vn.player.is_some()
    }

    /// The story on screen is changing by itself. One waiting for the player is a still picture,
    /// and is not drawn over and over.
    pub fn vn_moving(&self) -> bool {
        let Some(v) = &self.vn.player else { return false };
        let now = self.ticks();
        // A little past the end of each effect, so that the last frame is drawn without it.
        if now < v.shake_until + 50 || now < v.flash_until + 50 || now - v.bg_since < 450 {
            return true;
        }
        if v.menu != Menu::None {
            return false;
        }
        match v.mode {
            Mode::Wait => now >= v.wait_until,
            Mode::Say => {
                v.shown < v.page_end || v.done_at == 0 || (v.skip && now - v.done_at >= 40) || (v.auto_play && now - v.done_at >= auto_pause(v))
            }
            _ => false,
        }
    }

    fn open_novel(&mut self, id: &str) {
        let dir = format!("{}/vn-cache", self.folder);
        let mut p = Value::Null;
        if !self.attempt(|a| {
            p = a.js.call("vnOpen", json!([id, dir]))?;
            Ok(())
        }) {
            return;
        }
        self.ui.forget_pictures();
        let mut v = Box::new(Player::new(id, dir, p));
        let (speed, volume) = (self.kept(&v, "speed"), self.kept(&v, "vol"));
        if !speed.is_empty() {
            v.speed = speed.parse::<i32>().unwrap_or(0).clamp(0, 120);
        }
        if !volume.is_empty() {
            v.volume = volume.parse::<f64>().unwrap_or(0.0).clamp(0.0, 1.0);
        }
        self.vn.audio.volume(v.volume as f32);
        self.show_title(&mut v);
        self.vn.player = Some(v);
    }

    /// Plays a story from its editor.
    pub fn vn_test(&mut self, id: &str) {
        self.open_novel(id);
        if let Some(mut v) = self.vn.player.take() {
            v.test = true;
            self.begin_story(&mut v);
            self.vn.player = Some(v);
        }
    }

    // ---- The list ----

    fn novel_slots(&mut self, id: &str) {
        self.attempt(|a| {
            a.vn.slots = a.js.call("vnSlots", json!([id]))?;
            Ok(())
        });
    }

    fn novel_characters(&mut self) {
        let t = self.ui.theme;
        if self.heading("Who plays them?", true) {
            self.vn.naming.clear();
            return;
        }
        self.ui.text("Pick one of your cards or type a name for each. You can come back later. A name is used everywhere.", 204, 56, 15, t.muted, 0);
        let slots = self.vn.slots.clone();
        let slots: &[Value] = slots.as_array().map_or(&[], Vec::as_slice);
        if slots.is_empty() {
            self.ui.text("This novel has no unknown characters.", 204, 100, 17, t.muted, 0);
        }
        self.pager(slots.len(), 7, 670);
        let from = self.page as usize * 7;
        for (k, slot) in slots.iter().skip(from).take(7).enumerate() {
            let (n, y) = (num(slot, "n"), 88 + k as i32 * 72);
            let (name, line, id) = (text_of(slot, "name"), text_of(slot, "line"), self.vn.naming.clone());
            self.ui.boxed(r(204, y, 1056, 64), t.card, t.border, 10, 1);
            self.ui.bold(&format!("Unknown character {n}"), 220, y + 10, 18, t.text, 0);
            if !line.is_empty() {
                self.ui.text(&format!("\"{line}\""), 220, y + 38, 14, t.muted, 680);
            }
            let label = if name.is_empty() { "Unknown character" } else { name };
            if !self.ui.button(&format!("vn:who{n}"), r(920, y + 12, 320, 40), label, Look::default()) {
                continue;
            }
            let mut options = vec!["Unknown character".to_string(), "Type a name...".into()];
            // A role with an age lists only the cards that fit it.
            let aged = slot.get("age").is_some();
            for card in arr(&self.state, "cards") {
                if !aged || arr(slot, "cards").iter().any(|a| a.as_str() == Some(text_of(card, "id"))) {
                    options.push(text_of(card, "name").into());
                }
            }
            let (chosen_from, name) = (options.clone(), name.to_string());
            self.pick(format!("Unknown character {n}"), options, -1, move |a, chosen| {
                let call = move |a: &mut App, called: String| {
                    a.act("vnName", json!({"id": id, "n": n, "name": called}));
                    a.novel_slots(&id);
                    Ok(())
                };
                if chosen == 1 {
                    a.ask(&format!("Name for unknown character {n}"), &name, 40, call);
                    Ok(())
                } else if chosen < chosen_from.len() {
                    call(a, if chosen == 0 { String::new() } else { chosen_from[chosen].clone() })
                } else {
                    Ok(())
                }
            });
            return;
        }
        if self.ui.button("vn:skip", r(880, 10, 260, 42), "Done / skip for now", Look::default()) {
            self.vn.naming.clear();
        }
    }

    /// Imports a visual novel, over the one named `replace` if any.
    fn bring_novel(&mut self, replace: String) {
        self.choose_file("Choose a visual novel", &[".run", ".zip", ".html", ".json"], false, move |a, file| {
            let to = if replace.is_empty() { Value::Null } else { json!(replace) };
            let mut got = a.js.call("importVn", json!([file, to]))?;
            a.take_state(&mut got);
            let name = text_of(&got, "name");
            a.say(if replace.is_empty() { format!("Imported {name}.") } else { format!("Updated {name}. Your saves are kept.") });
            let id = if replace.is_empty() { arr(&a.state, "vns").last().map_or("", |s| text_of(s, "id")).to_string() } else { replace.clone() };
            if id.is_empty() {
                return Ok(());
            }
            a.vn.slots = a.js.call("vnSlots", json!([id]))?;
            if a.vn.slots.as_array().is_some_and(|s| !s.is_empty()) {
                a.vn.naming = id;
            }
            Ok(())
        });
    }

    fn novel_library(&mut self) {
        let t = self.ui.theme;
        if !self.vn.naming.is_empty() {
            return self.novel_characters();
        }
        if !self.vn.sharing.is_empty() {
            let sharing = self.vn.sharing.clone();
            let what = by_id(arr(&self.state, "vns"), &sharing).map_or("", |s| text_of(s, "name")).to_string();
            let chosen = if what.is_empty() { -1 } else { self.share_screen(&what, "vn", &sharing) };
            if chosen > 0 {
                self.attempt(|a| {
                    let file = a.fresh(text_of(&a.vn.share.preview, "title"), ".json");
                    a.js.call("exportVn", json!([sharing, file, a.vn.share.extra]))?;
                    a.say(format!("Exported to {file}"));
                    Ok(())
                });
            }
            if chosen != 0 {
                self.vn.sharing.clear();
            }
            return;
        }
        self.heading("Visual Novel", false);
        self.ui.wrapped(
            "Write your own visual novel, or play one made with Sudo Make Visual Novel: import the .run, .zip or .json it exports. Nothing in a file is ever run.",
            204,
            56,
            1040,
            16,
            t.muted,
        );
        if self.ui.button("vn:new", r(204, 90, 200, 42), "+ New story", look(17).primary(true)) {
            return self.ask("Name your new story", "", 60, |a, title| {
                let mut got = a.js.call("vnNew", json!([title]))?;
                a.take_state(&mut got);
                a.vn_open_editor(text_of(&got, "id"));
                Ok(())
            });
        }
        if self.ui.button("vn:import", r(416, 90, 260, 42), "Import a visual novel", look(17).primary(true)) {
            return self.bring_novel(String::new());
        }
        self.insert_button(r(688, 90, 240, 42));
        let state = self.state.clone();
        let vns = arr(&state, "vns");
        let away = self.ejected("vn");
        if vns.is_empty() && away.is_empty() {
            self.ui.text("Nothing here yet. Press + New story, or copy a file to Downloads and press Import.", 204, 160, 18, t.muted, 0);
            return;
        }
        let made = self.query("vnMade", json!([]));
        let all = vns.len() + away.len();
        self.pager(all, 6, 670);
        let from = self.page as usize * 6;
        for i in from.max(vns.len())..all.min(from + 6) {
            self.ejected_row(&away[i - vns.len()], 148 + (i - from) as i32 * 82, 72);
        }
        for (i, novel) in vns.iter().enumerate().skip(from).take(6) {
            let (id, name) = (text_of(novel, "id"), text_of(novel, "name"));
            let y = 148 + (i - from) as i32 * 82;
            self.ui.boxed(r(204, y, 1056, 72), t.card, t.border, 10, 1);
            self.ui.bold(name, 220, y + 24, 19, t.text, 290);
            let started = novel["saves"].as_object().is_some_and(|s| s.values().any(|v| !words(v).is_empty()));
            if self.ui.button(&format!("play:{id}"), r(520, y + 16, 120, 40), if started { "Continue" } else { "Play" }, look(16).primary(true)) {
                return self.open_novel(id);
            }
            let cartridge = !text_of(novel, "cart").is_empty();
            // A story written here is built; an imported one is cast and updated.
            let mine = made.as_array().is_some_and(|m| m.iter().any(|v| v.as_str() == Some(id)));
            if mine && self.ui.button(&format!("build:{id}"), r(648, y + 16, 110, 40), "Build", Look::default()) {
                return self.vn_open_editor(id);
            }
            if !mine && self.ui.button(&format!("names:{id}"), r(648, y + 16, 110, 40), "Cast", Look::default()) {
                self.attempt(|a| {
                    a.vn.slots = a.js.call("vnSlots", json!([id]))?;
                    a.vn.naming = id.into();
                    Ok(())
                });
                return;
            }
            // Export and Eject are on every row, in that order, as on the Story screen.
            if self.ui.button(&format!("export:{id}"), r(766, y + 16, 110, 40), "Export", Look::default()) {
                self.attempt(|a| {
                    a.vn.share.extra.clear();
                    a.ui.forget_pictures();
                    a.share_preview("vn", id)?;
                    a.vn.sharing = id.into();
                    a.return_focus = "share:add".into();
                    Ok(())
                });
                return;
            }
            if self.ui.button(&format!("cart:eject:{id}"), r(884, y + 16, 180, 40), "Eject cartridge", Look::default()) {
                return self.eject_cartridge("vn", id, name);
            }
            // A story written here is renamed in its builder, as a story game is.
            if !mine && !cartridge && self.ui.button(&format!("more:{id}"), r(1072, y + 16, 80, 40), "More", Look::default()) {
                let options = vec!["Rename".to_string(), "Update from a newer file".into()];
                self.return_focus = format!("more:{id}");
                let (id, name) = (id.to_string(), name.to_string());
                return self.pick(name.clone(), options, -1, move |a, chosen| {
                    if chosen == 1 {
                        a.bring_novel(id);
                        return Ok(());
                    }
                    let back = format!("more:{id}");
                    a.ask("Name of this visual novel", &name, 120, move |a, n| {
                        a.act("vnRename", json!({"id": id, "name": n}));
                        Ok(())
                    });
                    a.return_focus = back;
                    Ok(())
                });
            }
            if !cartridge && self.ui.button(&format!("delete:{id}"), r(1160, y + 16, 92, 40), "Delete", Look::default()) {
                let id = id.to_string();
                self.sure(format!("Delete {name} and its saves?"), move |a| {
                    a.act("vnDelete", json!({"id": id}));
                    Ok(())
                });
            }
        }
    }

    // ---- The player ----

    pub fn vn(&mut self) {
        let Some(mut v) = self.vn.player.take() else {
            if self.vn_editing() {
                self.vn_editor();
            } else {
                self.novel_library();
            }
            return;
        };
        let quit = self.vn_screen(&mut v);
        self.vn.player = Some(v);
        if quit {
            self.vn_stop();
        }
    }

    /// Words as they lie in a box this wide: where each line starts and ends. A word too long for
    /// a line is cut, so nothing runs off the screen.
    fn lie(&mut self, s: &str, wide: i32, size: i32, bold: bool) -> Vec<(usize, usize)> {
        let mut out = Vec::new();
        let (mut from, mut space, mut width, mut i) = (0, None, 0, 0);
        while let Some(c) = s[i..].chars().next() {
            let next = i + c.len_utf8();
            if c == '\n' {
                out.push((from, i));
                from = next;
                i = next;
                space = None;
                width = 0;
                continue;
            }
            let letter = self.ui.width_of(&s[i..next], size, bold);
            if width + letter > wide && i > from {
                let end = match space {
                    Some(space) if c != ' ' => space,
                    _ => i,
                };
                out.push((from, end));
                from = if s[end..].starts_with(' ') { end + 1 } else { end };
                i = from;
                space = None;
                width = 0;
                continue;
            }
            if c == ' ' {
                space = Some(i);
            }
            width += letter;
            i = next;
        }
        if from < s.len() || out.is_empty() {
            out.push((from, s.len()));
        }
        out
    }

    /// One frame of the story. True when the player leaves it.
    fn vn_screen(&mut self, v: &mut Player) -> bool {
        let now = self.ticks();
        let theme = v.p["theme"].clone();
        let ink = rgb(hex_color_or(text_of(&theme, "text"), 0xffffff));
        let accent = rgb(hex_color_or(text_of(&theme, "accent"), 0x7c6cff));
        let opacity = theme.get("boxAlpha").map_or(Some(0.82), |a| number(&value(a))).unwrap_or(0.82);
        let panel = rgba(hex_color_or(text_of(&theme, "box"), 0x101424), (opacity.clamp(0.2, 1.0) * 255.0) as u8);

        // ---- The stage, fitted to the screen ----
        let (wide, tall) = (num_or(&v.p, "w", 1280).max(1), num_or(&v.p, "h", 720).max(1));
        let s = (W as f64 / wide as f64).min(H as f64 / tall as f64);
        let stage = r(
            ((W as f64 - wide as f64 * s) / 2.0) as i32,
            ((H as f64 - tall as f64 * s) / 2.0) as i32,
            (wide as f64 * s) as i32,
            (tall as f64 * s) as i32,
        );
        self.ui.fill(r(0, 0, W, H), rgb(0x000000));
        let mut world = stage;
        if now < v.shake_until {
            world.x += ((now as f64 / 22.0).sin() * 12.0) as i32;
            world.y += ((now as f64 / 31.0).cos() * 8.0) as i32;
        }
        self.ui.fill(world, rgb(0x111111));
        let bg = image_file(v, &v.bg);
        let fading = now - v.bg_since < 400 && !v.before.is_empty() && v.before != bg;
        if fading {
            self.ui.picture(&v.before, world, true, false);
        }
        if !bg.is_empty() && (!fading || (now - v.bg_since > 200 && self.ui.picture_size(&bg).is_some())) {
            self.ui.picture(&bg, world, true, false);
        } else if !bg.is_empty() {
            self.ui.picture(&bg, r(0, 0, 1280, 1), true, false); // read it ahead of the change
        }
        let cg = image_file(v, &v.cg);
        if !cg.is_empty() {
            self.ui.picture(&cg, world, false, false);
        } else {
            for (cid, look_) in &v.sp {
                let Some(c) = entry(&v.p, "chars", cid) else { continue };
                let sprites = c["sprites"].as_object();
                let mut image = sprites.and_then(|s| s.get(text_of(look_, "sp"))).and_then(Value::as_str).unwrap_or("").to_string();
                if image.is_empty() {
                    image = sprites.and_then(|s| s.values().next()).map_or_else(String::new, words);
                }
                let file = image_file(v, &image);
                let percent = match text_of(look_, "at") {
                    "far-left" => 8,
                    "left" => 24,
                    "right" => 76,
                    "far-right" => 92,
                    _ => 50,
                };
                let scale = c.get("scale").map_or(Some(1.0), |s| number(&value(s))).unwrap_or(1.0);
                let tall = (world.h as f64 * 0.92 * scale) as i32;
                let (iw, ih) = (!file.is_empty()).then(|| self.ui.picture_size(&file)).flatten().unwrap_or((1, 2));
                let wide = (tall as i64 * iw as i64 / ih.max(1) as i64) as i32;
                let dim = v.mode == Mode::Say && entry(&v.p, "chars", &v.who).is_some() && v.who != *cid;
                let at = r(world.x + world.w * percent / 100 - wide / 2, world.y + world.h - tall, wide, tall);
                if file.is_empty() {
                    // No picture of this one: a plain silhouette stands in.
                    let flat = rgb(if dim { 0x34303c } else { 0x55505f });
                    let head = wide.min(tall) / 2;
                    self.ui.round(r(at.x + (wide - head) / 2, at.y + tall / 5, head, head), flat, head / 2);
                    self.ui.round(r(at.x + wide / 8, at.y + tall / 5 + head + 8, wide * 3 / 4, tall - tall / 5 - head - 8), flat, wide / 4);
                } else {
                    self.ui.picture_shaded(&file, at, false, false, if dim { 160 } else { 255 });
                }
            }
        }
        if now < v.flash_until {
            let mut c = v.flash;
            c.a = (v.flash_until - now).min(255) as u8;
            self.ui.fill(stage, c);
        }

        if v.menu != Menu::None {
            return self.vn_menu(v);
        }

        let white = rgb(0xffffff);
        match v.mode {
            Mode::Title => {
                let title = &v.p["title"];
                let mut heading = text_of(title, "text").to_string();
                if heading.is_empty() {
                    heading = v.p.get("name").and_then(Value::as_str).unwrap_or("Visual novel").into();
                }
                let subtitle = text_of(title, "subtitle").to_string();
                self.ui.centered(&own(&heading), r(0, 130, W, 70), 54, white, true);
                self.ui.centered(&own(&subtitle), r(0, 210, W, 34), 24, white, false);
                let resume = self.kept(v, "auto");
                let mut y = 320;
                let mut item = |a: &mut App, id: &str, label: &str, primary: bool| {
                    let hit = a.ui.button(id, r(500, y, 280, 52), label, look(22).primary(primary));
                    y += 62;
                    hit
                };
                if !resume.is_empty() && item(self, "vn:continue", "Continue", true) {
                    self.restore_story(v, &resume);
                    return false;
                }
                if item(self, "vn:start", "Start", resume.is_empty()) {
                    self.begin_story(v);
                    return false;
                }
                if item(self, "vn:load", "Load", false) {
                    v.menu = Menu::Load;
                }
                if item(self, "vn:quit", if v.test { "Back to building" } else { "Quit" }, false) || self.back() {
                    return true;
                }
            }
            Mode::End => {
                self.ui.fill(stage, rgba(0x000000, 140));
                self.ui.centered(&own(&v.ending), r(0, 260, W, 70), 46, white, true);
                let label = if v.test { "Back to building" } else { "Back to the title" };
                if self.ui.button("vn:again", r(480, 380, 320, 52), label, look(20).primary(true)) || self.back() {
                    if v.test {
                        return true;
                    }
                    self.show_title(v);
                    return false;
                }
            }
            _ => {
                if v.test && self.ui.button("vn:build", r(490, 8, 184, 34), "Back to building", look(15)) {
                    return true;
                }
                // Auto, Skip and the rest, along the top.
                for (i, name) in ["Auto", "Skip", "History", "Save", "Load", "Menu"].into_iter().enumerate() {
                    let on = (i == 0 && v.auto_play) || (i == 1 && v.skip);
                    if !self.ui.button(&format!("vn:bar{name}"), r(690 + i as i32 * 96, 8, 90, 34), name, look(15).primary(on)) {
                        continue;
                    }
                    match i {
                        0 => {
                            v.auto_play = !v.auto_play;
                            v.skip = false;
                        }
                        1 => {
                            v.skip = !v.skip;
                            v.auto_play = false;
                        }
                        2 => {
                            v.menu = Menu::History;
                            v.history_page = 0;
                        }
                        3 => v.menu = Menu::Save,
                        4 => v.menu = Menu::Load,
                        _ => v.menu = Menu::Main,
                    }
                    v.grab = true; // the cursor goes back to the story
                    return false;
                }
                if self.back() || self.ui.input.pause {
                    if self.ui.input.pause {
                        v.skip = false;
                    }
                    v.menu = Menu::Main;
                    return false;
                }
                let whole = r(0, 50, W, H - 50);
                match v.mode {
                    Mode::Wait => {
                        // The cursor waits on the story, where A does nothing, and not on the top bar.
                        if v.grab {
                            self.ui.focus("vn:next");
                            v.grab = false;
                        }
                        self.ui.area("vn:next", whole, true);
                        if now >= v.wait_until {
                            self.run(v);
                        }
                    }
                    Mode::Choice => {
                        if self.vn_choices(v, panel) {
                            return false;
                        }
                    }
                    _ => {
                        // The line being said, a few letters at a time. A long one fills the box more than once.
                        let at = r(stage.x + stage.w / 25, stage.y + stage.h - stage.h * 29 / 100, stage.w - stage.w * 2 / 25, stage.h * 26 / 100);
                        let size = ((tall as f64 * 0.042 * s) as i32 - 4).max(16);
                        let laid = self.lie(&v.full, at.w - 72, size, false); // clear of the arrow
                        let per = ((at.h - 22) / (size + 6)).max(1) as usize;
                        let count = laid.len();
                        v.first_line = v.first_line.min(count - 1);
                        let past = count.min(v.first_line + per);
                        let from = laid[v.first_line].0;
                        let total = laid[past - 1].1;
                        v.page_end = total;
                        if v.shown < total {
                            let mut n = if v.speed <= 0 || v.skip {
                                total
                            } else {
                                from + ((now - v.since) as f64 / 33.0 * ((v.speed + 15) / 30).max(1) as f64) as usize
                            };
                            n = n.min(total);
                            while n < total && !v.full.is_char_boundary(n) {
                                n += 1;
                            }
                            v.shown = n;
                        }
                        if v.shown >= total && v.done_at == 0 {
                            v.done_at = now;
                        }
                        self.ui.boxed(at, panel, accent, 14, 2);
                        for (k, &(a, b)) in laid.iter().enumerate().take(past).skip(v.first_line) {
                            if v.shown > a {
                                let mut end = v.shown.min(b);
                                while !v.full.is_char_boundary(end) {
                                    end += 1;
                                }
                                let line = own(&v.full[a..end]);
                                self.ui.text(&line, at.x + 26, at.y + 22 + (k - v.first_line) as i32 * (size + 6), size, ink, 0);
                            }
                        }
                        if v.shown >= total {
                            self.ui.text("\u{25bc}", at.x + at.w - 36, at.y + at.h - 30, 18, accent, 0);
                        }
                        if let Some(c) = entry(&v.p, "chars", &v.who) {
                            let name = own(text_of(c, "name"));
                            let wide = self.ui.width_of(&name, size, true) + 36;
                            let tag = r(at.x + 20, at.y - size - 14, wide, size + 18);
                            self.ui.round(tag, rgb(hex_color_or(text_of(c, "color"), 0x7c6cff)), 8);
                            self.ui.centered(&name, tag, size, white, true);
                        }
                        if v.grab {
                            self.ui.focus("vn:next");
                            v.grab = false;
                        }
                        // The whole stage under the buttons turns the page; so does the X button.
                        let next = self.ui.area("vn:next", whole, true) || self.ui.input.alt;
                        if next && v.shown < total {
                            v.shown = total;
                            v.done_at = now;
                        } else if next || (v.done_at != 0 && ((v.skip && now - v.done_at >= 40) || (v.auto_play && now - v.done_at >= auto_pause(v))))
                        {
                            if past == count {
                                self.run(v);
                                return false;
                            }
                            v.first_line = past;
                            v.shown = laid[past].0;
                            v.done_at = 0;
                            v.since = now;
                        }
                    }
                }
            }
        }
        if now < v.notice_until {
            let t = self.ui.theme;
            let wide = (self.ui.width_of(&v.notice, 16, false) + 40).min(1000);
            let at = r((W - wide) / 2, 50, wide, 36);
            self.ui.boxed(at, t.notice, t.border, 10, 1);
            self.ui.centered(&v.notice, at, 16, t.text, false);
        }
        false
    }

    /// True when one was chosen.
    fn vn_choices(&mut self, v: &mut Player, panel: Color) -> bool {
        let n = v.options.len() as i32;
        let white = rgb(0xffffff);
        // All below the top bar: one column, or two when that is too many (a choice holds 12 at most).
        let asked = self.lie(&v.prompt, 1060, 24, true);
        let rows = if v.prompt.is_empty() { 0 } else { asked.len().min(3) as i32 };
        let top = 56 + if rows != 0 { rows * 30 + 20 } else { 0 };
        let cols = if n > (H - top) / 64 { 2 } else { 1 };
        let tall = (n + cols - 1) / cols;
        let y = (300 - tall * 32).min(H - tall * 64).max(top);
        if rows != 0 {
            let at = y - rows * 30 - 20;
            self.ui.round(r(90, at, 1100, rows * 30 + 14), panel, 10);
            for (i, &(a, b)) in asked.iter().take(rows as usize).enumerate() {
                let line = own(&v.prompt[a..b]);
                self.ui.centered(&line, r(90, at + 7 + i as i32 * 30, 1100, 30), 24, white, true);
            }
        }
        for i in 0..n {
            let id = format!("vn:choice{i}");
            if v.grab && i == 0 {
                self.ui.focus(&id);
                v.grab = false;
            }
            let at: R = if cols == 1 { r(290, y + i * 64, 700, 54) } else { r(60 + (i % 2) * 590, y + (i / 2) * 64, 570, 54) };
            let label = own(&fill(v, text_of(&v.options[i as usize], "text")));
            if !self.ui.button(&id, at, &label, look(20)) {
                continue;
            }
            let o = v.options[i as usize].clone();
            if !text_of(&o["set"], "v").is_empty() {
                set_variable(v, &o["set"]);
            }
            let to = text_of(&o, "goto");
            if !to.is_empty() {
                if scene_named(&v.p, to).is_none() {
                    self.finish(v, "");
                    return true;
                }
                v.scene = to.into();
                v.at = 0;
            }
            self.run(v);
            return true;
        }
        false
    }

    /// The menus over the stage. True when the player leaves the story.
    fn vn_menu(&mut self, v: &mut Player) -> bool {
        let white = rgb(0xffffff);
        self.ui.fill(r(0, 0, W, H), rgba(0x000000, 200));
        let menu = v.menu;
        // Start closes what it opened.
        if self.ui.input.pause {
            v.menu = Menu::None;
            v.grab = true;
            return false;
        }
        let title = |a: &mut App, text: &str| a.ui.centered(text, r(0, 40, W, 40), 32, white, true);
        let closes = |a: &mut App, v: &mut Player| {
            if a.ui.button("vn:back", r(520, 650, 240, 46), "Back", Look::default()) || a.back() {
                v.menu = Menu::None;
                v.grab = true;
            }
        };
        match menu {
            Menu::Main => {
                title(self, "Menu");
                let last = if v.test { "Back to building" } else { "Quit" };
                for (i, name) in ["Resume", "Save", "Load", "History", "Settings", "Back to the title", last].into_iter().enumerate() {
                    let id = if i == 6 { "vn:mQuit".to_string() } else { format!("vn:m{name}") };
                    if !self.ui.button(&id, r(480, 110 + i as i32 * 60, 320, 50), name, look(20).primary(i == 0)) {
                        continue;
                    }
                    match i {
                        0 => {
                            v.menu = Menu::None;
                            v.grab = true;
                        }
                        1 => v.menu = Menu::Save,
                        2 => v.menu = Menu::Load,
                        3 => {
                            v.menu = Menu::History;
                            v.history_page = 0;
                        }
                        4 => v.menu = Menu::Options,
                        5 => self.show_title(v),
                        _ => return true,
                    }
                    return false;
                }
                let help = format!("{} or {} goes back to the story", self.ui.pads.name(Button::Start), self.ui.pads.name(Button::Back));
                self.ui.centered(&help, r(0, 560, W, 24), 16, white, false);
                if self.back() {
                    v.menu = Menu::None;
                    v.grab = true;
                }
            }
            Menu::Save | Menu::Load => {
                let saving = menu == Menu::Save;
                title(self, if saving { "Save" } else { "Load" });
                // Load opens on a slot with something in it, or on Back if all are empty.
                if !saving && !self.ui.shown("vn:slot1") {
                    let first =
                        (1..=6).find(|k| !self.kept(v, &format!("slot{k}")).is_empty()).map_or_else(|| "vn:back".into(), |k| format!("vn:slot{k}"));
                    self.ui.focus(&first);
                }
                for k in 1..=6 {
                    let raw = self.kept(v, &format!("slot{k}"));
                    let mut label = format!("Slot {k}  \u{b7}  Empty");
                    let o: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
                    if o.is_object() {
                        let scene = scene_named(&v.p, text_of(&o, "scene")).map_or("?", |s| text_of(s, "name"));
                        let date = self.js.local_time(o["t"].as_f64().unwrap_or(0.0));
                        label = format!("Slot {k}  \u{b7}  {scene}  \u{b7}  {date}");
                    }
                    if !self.ui.button(&format!("vn:slot{k}"), r(340, 110 + (k - 1) * 72, 600, 60), &label, look(18)) {
                        continue;
                    }
                    if saving {
                        let save = move |a: &mut App, v: &mut Player| {
                            // The story must be standing at a line or a choice to be written down.
                            v.menu = Menu::None;
                            v.grab = true;
                            if v.mode == Mode::Say || v.mode == Mode::Choice {
                                let now = a.snapshot(v);
                                a.keep(v, &format!("slot{k}"), &now);
                                a.toast(v, format!("Saved to slot {k}"));
                            }
                        };
                        if raw.is_empty() {
                            save(self, v);
                        } else {
                            self.return_focus = format!("vn:slot{k}");
                            self.sure(format!("Save over slot {k}? What is in it will be lost."), move |a| {
                                if let Some(mut v) = a.vn.player.take() {
                                    save(a, &mut v);
                                    a.vn.player = Some(v);
                                }
                                Ok(())
                            });
                        }
                    } else if !raw.is_empty() {
                        self.restore_story(v, &raw);
                    }
                    return false;
                }
                closes(self, v);
            }
            Menu::History => {
                title(self, "History");
                let mut all = Vec::new();
                for said in &v.log {
                    let who = text_of(said, "who");
                    let line = if who.is_empty() { text_of(said, "text").to_string() } else { format!("{who}: {}", text_of(said, "text")) };
                    for (a, b) in self.lie(&line, 1000, 16, false) {
                        all.push(line[a..b].to_string());
                    }
                }
                let per = 20;
                let total = all.len() as i32;
                let pages = ((total + per - 1) / per).max(1);
                v.history_page = v.history_page.min(pages - 1).max(0);
                let mut y = 96;
                for i in (total - (v.history_page + 1) * per).max(0)..total - v.history_page * per {
                    self.ui.text(&own(&all[i as usize]), 140, y, 16, white, 1000);
                    y += 24;
                }
                let older = format!("Older ({})", self.ui.pads.name(Button::Prev));
                let newer = format!("Newer ({})", self.ui.pads.name(Button::Next));
                if self.ui.button("vn:older", r(340, 590, 240, 42), &older, look(17).enabled(v.history_page < pages - 1)) || self.ui.input.prev {
                    v.history_page += 1;
                }
                if self.ui.button("vn:newer", r(700, 590, 240, 42), &newer, look(17).enabled(v.history_page > 0)) || self.ui.input.next {
                    v.history_page -= 1;
                }
                closes(self, v);
            }
            _ => {
                title(self, "Settings");
                let row = |a: &mut App, y: i32, label: &str, id: &str| {
                    a.ui.centered(label, r(340, y, 600, 30), 20, white, false);
                    let less = a.ui.button(&format!("{id}-"), r(480, y + 40, 150, 46), "Less", Look::default());
                    let more = a.ui.button(&format!("{id}+"), r(650, y + 40, 150, 46), "More", Look::default());
                    (less, more)
                };
                let speed = if v.speed != 0 { v.speed.to_string() } else { "instant".into() };
                let (less, more) = row(self, 150, &format!("Text speed: {speed}"), "vn:speed");
                if less || more {
                    v.speed = (v.speed + if more { 5 } else { -5 }).clamp(0, 120);
                    self.keep(v, "speed", &v.speed.to_string());
                }
                let (less, more) = row(self, 300, &format!("Volume: {}%", (v.volume * 100.0 + 0.5) as i32), "vn:vol");
                if less || more {
                    v.volume = (v.volume + if more { 0.1 } else { -0.1 }).clamp(0.0, 1.0);
                    self.keep(v, "vol", &format!("{:.2}", v.volume));
                    self.vn.audio.volume(v.volume as f32);
                }
                closes(self, v);
            }
        }
        false
    }
}
