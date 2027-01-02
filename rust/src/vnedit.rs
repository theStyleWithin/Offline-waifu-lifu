//! Writing a visual novel of your own: scenes, their lines and choices, and who is in them. The
//! rules are src/vnedit.js; every change is saved as it is made.

use crate::app::{arr, by_id, flag, hex_color_or, num, text_of, App};
use crate::ui::{look, r, rgb, Look, R};
use serde_json::{json, Value};

// What is selected; 0 and up is a line.
const NONE: i32 = -3;
const SCENE: i32 = -2;
const ENDING: i32 = -1;
const ROWS: i32 = 10;

pub struct Edit {
    id: String,
    scene: i32,
    sel: i32,
    people: bool, // the list of characters is up
}

impl Default for Edit {
    fn default() -> Edit {
        Edit { id: String::new(), scene: 0, sel: NONE, people: false }
    }
}

const PICTURES: [&str; 5] = [".png", ".jpg", ".jpeg", ".gif", ".webp"];

fn goes_to<'a>(story: &'a Value, id: &str) -> &'a str {
    by_id(arr(story, "scenes"), id).map_or("the story ends", |s| text_of(s, "name"))
}

fn named(list: &Value, key: &str) -> (Vec<String>, Vec<String>) {
    arr(list, key).iter().map(|x| (text_of(x, "name").to_string(), text_of(x, "id").to_string())).unzip()
}

impl App {
    /// One change, saved at once. None if it was refused; the reason is on screen.
    fn vn_change(&mut self, action: &str, args: Value) -> Option<Value> {
        self.message.clear();
        let id = self.vn_edit.id.clone();
        let mut result = None;
        self.attempt(|a| {
            let mut got = a.js.call("vnEdit", json!([id, action, args]))?;
            a.take_state(&mut got);
            result = Some(got["result"].take());
            Ok(())
        });
        result
    }

    /// The words as far as they fit.
    fn clipped(&mut self, s: &str, wide: i32, size: i32) -> String {
        let mut s = self.ui.i18n.tr(s).replace('\n', " ");
        if self.ui.text_width(&s, size) <= wide {
            return s;
        }
        while !s.is_empty() && self.ui.text_width(&format!("{s}\u{2026}"), size) > wide {
            s.pop();
        }
        s + "\u{2026}"
    }

    /// Where a scene or a choice leads.
    fn pick_scene(&mut self, story: &Value, title: &str, now: &str, done: impl FnOnce(&mut App, String) + 'static) {
        let mut names = vec!["The story ends".to_string()];
        let mut ids = vec![String::new()];
        let mut at = 0;
        for s in arr(story, "scenes") {
            if text_of(s, "id") == now {
                at = ids.len() as i32;
            }
            names.push(text_of(s, "name").into());
            ids.push(text_of(s, "id").into());
        }
        names.push("+ New scene".into());
        ids.push("new".into());
        self.pick(title, names, at, move |a, i| {
            if let Some(id) = ids.into_iter().nth(i) {
                done(a, id);
            }
            Ok(())
        });
    }

    /// A new character from a name; `then` is told who they are.
    fn type_person(&mut self, then: impl FnOnce(&mut App, String) + 'static) {
        self.ask("Character's name", "", 40, move |a, name| {
            if !name.is_empty() {
                if let Some(id) = a.vn_change("personAdd", json!({"name": name})) {
                    then(a, id.as_str().unwrap_or("").into());
                }
            }
            Ok(())
        });
    }

    /// The same from a card.
    fn person_from_cards(&mut self, then: impl FnOnce(&mut App, String) + 'static) {
        let (names, ids) = named(&self.state, "cards");
        if ids.is_empty() {
            return self.say("No cards yet. Type a name instead.");
        }
        self.pick("Which card joins?", names, -1, move |a, i| {
            if let Some(card) = ids.get(i) {
                if let Some(id) = a.vn_change("personAdd", json!({"cardId": card})) {
                    then(a, id.as_str().unwrap_or("").into());
                }
            }
            Ok(())
        });
    }

    fn vn_picture(&mut self, title: &str, action: &'static str, args: Value) {
        self.choose_file(title, &PICTURES, false, move |a, file| {
            let mut with = args.clone();
            with["file"] = json!(file);
            a.vn_change(action, with);
            Ok(())
        });
    }

    fn go_to_line(&mut self, line: i32) {
        self.vn_edit.sel = line;
        self.page = (line + 1) / ROWS;
    }

    fn add_line(&mut self, after: Option<i32>) {
        let scene = self.vn_edit.scene;
        self.ask("What is said here", "", 600, move |a, text| {
            let mut args = json!({"scene": scene, "text": text});
            if let Some(after) = after {
                args["after"] = json!(after);
            }
            if !text.is_empty() {
                if let Some(line) = a.vn_change("lineAdd", args).and_then(|m| m.as_f64()) {
                    a.go_to_line(line as i32);
                }
            }
            Ok(())
        });
    }

    fn vn_people(&mut self, story: &Value) {
        let t = self.ui.theme;
        if self.heading(&format!("Characters of {}", text_of(story, "title")), true) {
            self.vn_edit.people = false;
            self.page = 0;
            return;
        }
        if self.ui.button("ve:typed", r(204, 56, 200, 40), "+ Type a name", look(17).primary(true)) {
            return self.type_person(|_, _| {});
        }
        if self.ui.button("ve:card", r(416, 56, 200, 40), "+ From my cards", Look::default()) {
            return self.person_from_cards(|_, _| {});
        }
        self.ui.text(
            "Your own names are left out when you export. A character without a picture is shown as a plain shape.",
            204,
            108,
            15,
            t.muted,
            0,
        );
        let people = arr(story, "people");
        if people.is_empty() {
            self.ui.text("No characters yet. Lines are read by the narrator.", 204, 146, 18, t.gold, 0);
        }
        self.pager(people.len(), 6, 670);
        let from = self.page as usize * 6;
        for (i, p) in people.iter().enumerate().skip(from).take(6) {
            let (who, name) = (text_of(p, "id").to_string(), text_of(p, "name").to_string());
            let y = 138 + (i - from) as i32 * 82;
            self.ui.boxed(r(204, y, 1056, 72), t.card, t.border, 10, 1);
            self.ui.round(r(216, y + 14, 10, 44), rgb(hex_color_or(text_of(p, "color"), 0x7c6cff)), 4);
            let short = self.clipped(&name, 320, 20);
            self.ui.bold(&short, 240, y + 14, 20, t.text, 320);
            let picture = flag(p, "picture");
            self.ui.text(if picture { "Has a picture" } else { "No picture" }, 240, y + 44, 14, t.muted, 0);
            if self.ui.button(&format!("ve:rename{i}"), r(580, y + 16, 130, 40), "Rename", Look::default()) {
                let start = name.clone();
                return self.ask("Character's name", &start, 40, move |a, to| {
                    a.vn_change("personName", json!({"who": who, "name": to}));
                    Ok(())
                });
            }
            if self.ui.button(&format!("ve:pic{i}"), r(718, y + 16, 170, 40), "Own picture...", Look::default()) {
                return self.vn_picture(&format!("Choose a picture of {name}"), "personPicture", json!({"who": who}));
            }
            if self.ui.button(&format!("ve:nopic{i}"), r(896, y + 16, 180, 40), "Remove picture", look(16).enabled(picture)) {
                self.vn_change("personPicture", json!({"who": who}));
                return;
            }
            if self.ui.button(&format!("delete:who{i}"), r(1140, y + 16, 108, 40), "Remove", Look::default()) {
                return self.sure(format!("Remove {name}? Their lines stay, read by the narrator."), move |a| {
                    a.vn_change("personDelete", json!({"who": who}));
                    Ok(())
                });
            }
        }
    }

    fn panel_row(&mut self, y: &mut i32, id: &str, label: &str, enabled: bool) -> bool {
        let short = self.clipped(label, 280 - 24, 15);
        let hit = self.ui.button(id, r(980, *y, 280, 36), &short, look(15).enabled(enabled).left());
        *y += 42;
        hit
    }

    fn panel_heading(&mut self, y: &mut i32, text: &str) {
        let c = self.ui.theme.muted;
        self.ui.text(text, 980, *y, 14, c, 280);
        *y += 20;
    }

    /// The panel beside the scene.
    fn vn_panel(&mut self, story: &Value, scene: &Value) {
        let t = self.ui.theme;
        self.ui.boxed(r(968, 56, 304, 656), t.panel, t.border, 10, 1);
        let (x, w, at) = (980, 280, self.vn_edit.scene);
        let mut y = 68;
        let lines = arr(scene, "lines");
        let count = lines.len() as i32;
        if self.vn_edit.sel >= count {
            self.vn_edit.sel = count - 1;
        }
        let sel = self.vn_edit.sel;
        // A scene with no lines left has nothing to show for one.
        if sel == NONE || (sel >= 0 && count == 0) {
            self.ui.wrapped("Press + Add line to write. Press a row of the scene to change it. Everything is saved as you go.", x, y, w, 16, t.muted);
            return;
        }

        if sel == SCENE {
            let name = text_of(scene, "name").to_string();
            self.panel_heading(&mut y, "Scene name");
            if self.panel_row(&mut y, "ve:scenename", &name, true) {
                return self.ask("Scene name", &name, 60, move |a, to| {
                    a.vn_change("sceneName", json!({"scene": at, "name": to}));
                    Ok(())
                });
            }
            let has = !text_of(scene, "bg").is_empty();
            self.panel_heading(&mut y, if has { "Background: picture added" } else { "Background: keeps the last one" });
            if self.panel_row(&mut y, "ve:bg", "Own picture...", true) {
                return self.vn_picture("Choose a background", "background", json!({"scene": at}));
            }
            if has && self.panel_row(&mut y, "ve:nobg", "Remove picture", true) {
                self.vn_change("background", json!({"scene": at}));
                return;
            }
            self.panel_heading(&mut y, "Where the story begins");
            let first = num(story, "start") == at;
            if self.panel_row(&mut y, "ve:start", &format!("Story starts here: {}", if first { "yes" } else { "no" }), !first) {
                self.vn_change("sceneStart", json!({"scene": at}));
            }
        } else if sel == ENDING {
            let choices = arr(scene, "choices");
            let n = choices.len();
            self.panel_heading(&mut y, "After the last line");
            if n == 0 {
                let next = text_of(scene, "next").to_string();
                if self.panel_row(&mut y, "ve:next", &format!("Then: {}", goes_to(story, &next)), true) {
                    return self.pick_scene(story, "Then what?", &next, move |a, to| {
                        a.vn_change("next", json!({"scene": at, "goto": to}));
                    });
                }
                self.panel_heading(&mut y, "Or let the reader choose");
            }
            for (i, choice) in choices.iter().enumerate() {
                let (text, to) = (text_of(choice, "text").to_string(), text_of(choice, "goto").to_string());
                if self.panel_row(&mut y, &format!("ve:choice{i}"), &format!("{}. {text}", i + 1), true) {
                    return self.ask("Choice (empty to remove)", &text, 200, move |a, v| {
                        a.vn_change("choiceText", json!({"scene": at, "choice": i, "text": v}));
                        Ok(())
                    });
                }
                if self.panel_row(&mut y, &format!("ve:goto{i}"), &format!("    Go to: {}", goes_to(story, &to)), true) {
                    return self.pick_scene(story, "Where does it go?", &to, move |a, s| {
                        a.vn_change("choiceGoto", json!({"scene": at, "choice": i, "goto": s}));
                    });
                }
            }
            if n < 6 && self.ui.button("ve:addchoice", r(x, y, w, 36), "+ Add a choice", look(15).primary(n == 0)) {
                return self.ask("What the reader can choose", "", 200, move |a, v| {
                    a.vn_change("choiceAdd", json!({"scene": at, "text": v}));
                    Ok(())
                });
            }
            if n != 0 {
                self.ui.wrapped("Empty the words of a choice to remove it.", x, y + 46, w, 14, t.muted);
            }
        } else {
            let i = sel;
            let line = &lines[i as usize];
            let (text, who) = (text_of(line, "text").to_string(), text_of(line, "who").to_string());
            let speaker = by_id(arr(story, "people"), &who);
            self.panel_heading(&mut y, "Who says it");
            if self.panel_row(&mut y, "ve:who", speaker.map_or("Narrator", |p| text_of(p, "name")), true) {
                let mut names = vec!["Narrator".to_string()];
                let mut ids = vec![String::new()];
                let mut now = 0;
                for p in arr(story, "people") {
                    if text_of(p, "id") == who {
                        now = ids.len() as i32;
                    }
                    names.push(text_of(p, "name").into());
                    ids.push(text_of(p, "id").into());
                }
                names.push("+ Type a name".into());
                names.push("+ From my cards".into());
                return self.pick("Who says it?", names, now, move |a, chosen| {
                    let give = move |a: &mut App, id: String| {
                        a.vn_change("lineWho", json!({"scene": at, "line": i, "who": id}));
                    };
                    let known = ids.len();
                    if chosen < known {
                        give(a, ids[chosen].clone());
                    } else if chosen == known {
                        a.type_person(give);
                    } else if chosen == known + 1 {
                        a.person_from_cards(give);
                    }
                    Ok(())
                });
            }
            if let Some(speaker) = speaker {
                if self.panel_row(&mut y, "ve:whopic", "Their picture...", true) {
                    let title = format!("Choose a picture of {}", text_of(speaker, "name"));
                    return self.vn_picture(&title, "personPicture", json!({"who": who}));
                }
                if flag(speaker, "picture") && self.panel_row(&mut y, "ve:nowhopic", "Remove their picture", true) {
                    self.vn_change("personPicture", json!({"who": who}));
                    return;
                }
            }
            self.panel_heading(&mut y, "Words");
            if self.panel_row(&mut y, "ve:text", &text, true) {
                return self.ask("What is said (empty to remove)", &text, 600, move |a, v| {
                    a.vn_change("lineText", json!({"scene": at, "line": i, "text": v}));
                    Ok(())
                });
            }
            // A line too long for its button is shown whole underneath.
            if self.ui.text_width(&text, 15) > w - 24 {
                let shown = self.clipped(&text, w * 7, 15);
                y = (self.ui.wrapped(&shown, x, y, w, 15, t.text) + 12).min(480);
            }
            let mut by = 0;
            if self.ui.button("ve:up", r(x, y, 136, 36), "Move up", look(15).enabled(i > 0)) {
                by = -1;
            } else if self.ui.button("ve:down", r(x + 144, y, 136, 36), "Move down", look(15).enabled(i + 1 < count)) {
                by = 1;
            }
            if by != 0 {
                if let Some(to) = self.vn_change("lineMove", json!({"scene": at, "line": i, "by": by})).and_then(|v| v.as_f64()) {
                    self.go_to_line(to as i32);
                }
                return;
            }
            y += 42;
            if self.panel_row(&mut y, "ve:after", "+ Add line after this", true) {
                return self.add_line(Some(i));
            }
            if self.panel_row(&mut y, "delete:line", "Remove line", true) {
                self.sure("Remove this line?", move |a| {
                    if a.vn_change("lineDelete", json!({"scene": at, "line": i})).is_some() {
                        a.vn_edit.sel = NONE;
                    }
                    Ok(())
                });
            }
        }
    }

    pub fn vn_open_editor(&mut self, id: &str) {
        self.vn_edit = Edit { id: id.into(), ..Edit::default() };
        self.page = 0;
        self.return_focus = "ve:addline".into(); // the first thing a writer wants
    }
    pub fn vn_editing(&self) -> bool {
        !self.vn_edit.id.is_empty()
    }

    fn go_to_scene(&mut self, to: i32) {
        self.vn_edit.scene = to;
        self.vn_edit.sel = NONE;
        self.page = 0;
    }

    pub fn vn_editor(&mut self) {
        let t = self.ui.theme;
        let story = self.query("vnOutline", json!([self.vn_edit.id]));
        if !story.is_object() {
            self.vn_edit = Edit::default();
            return;
        }
        if self.vn_edit.people {
            return self.vn_people(&story);
        }
        let scenes = arr(&story, "scenes");
        let total = scenes.len() as i32;
        if total == 0 {
            self.vn_edit = Edit::default();
            return;
        }
        self.vn_edit.scene = self.vn_edit.scene.min(total - 1).max(0);
        let at = self.vn_edit.scene;
        let scene = &scenes[at as usize];
        let lines = arr(scene, "lines");
        let count = lines.len() as i32;

        if self.ui.button("e:games", r(204, 10, 110, 36), "My stories", Look::default()) || self.back() {
            self.vn_edit = Edit::default();
            self.page = 0;
            return;
        }
        let title = text_of(&story, "title");
        let short = self.clipped(title, 306, 18);
        if self.ui.button("ve:title", r(322, 10, 330, 36), &short, Look::default()) {
            return self.ask("Story title", title, 60, |a, v| {
                a.vn_change("title", json!({"title": v}));
                Ok(())
            });
        }
        let written = scenes.iter().any(|s| !arr(s, "lines").is_empty() || !arr(s, "choices").is_empty());
        if self.ui.button("e:play", r(660, 10, 120, 36), "Playtest", look(16).enabled(written).primary(true)) {
            let id = self.vn_edit.id.clone();
            return self.vn_test(&id);
        }
        if self.ui.button("ve:people", r(788, 10, 180, 36), &format!("Characters ({})", arr(&story, "people").len()), look(16)) {
            self.vn_edit.people = true;
            self.page = 0;
            return;
        }

        // Scenes, as the maps of a story game.
        if self.ui.button("ve:prevscene", r(204, 56, 40, 34), "\u{25c0}", look(14).enabled(at > 0)) {
            return self.go_to_scene(at - 1);
        }
        let name = self.clipped(text_of(scene, "name"), 220, 15);
        if self.ui.button("ve:scene", r(250, 56, 300, 34), &format!("{name}  ({}/{total})", at + 1), look(15)) {
            self.vn_edit.sel = SCENE;
            self.page = 0;
        }
        if self.ui.button("ve:nextscene", r(556, 56, 40, 34), "\u{25b6}", look(14).enabled(at + 1 < total)) {
            return self.go_to_scene(at + 1);
        }
        if self.ui.button("ve:addscene", r(610, 56, 160, 34), "+ Add scene", look(15).enabled(total < 100)) {
            if let Some(made) = self.vn_change("sceneAdd", json!({})).and_then(|v| v.as_f64()) {
                self.go_to_scene(made as i32);
            }
            return;
        }
        if self.ui.button("delete:scene", r(778, 56, 160, 34), "Delete scene", look(15).enabled(total > 1)) {
            return self.sure(format!("Delete {} and its lines?", text_of(scene, "name")), move |a| {
                if a.vn_change("sceneDelete", json!({"scene": at})).is_some() {
                    a.go_to_scene(0);
                }
                Ok(())
            });
        }
        let hint = if !written { "Press + Add line to write the first line." } else { "Press a row to change it. Press Playtest to try the story." };
        self.ui.text(hint, 204, 100, 14, t.muted, 750);

        // The scene from top to bottom: where it is, what is said, and what follows.
        let all = count + 2;
        self.page = self.page.min((all - 1) / ROWS).max(0);
        let from = self.page * ROWS;
        for row in from..all.min(from + ROWS) {
            let sel = if row == 0 {
                SCENE
            } else if row == count + 1 {
                ENDING
            } else {
                row - 1
            };
            let label = if sel == SCENE {
                let bg = if text_of(scene, "bg").is_empty() { "keeps the last one" } else { "picture added" };
                let first = if num(&story, "start") == at { " \u{b7} story starts here" } else { "" };
                format!("Scene name \u{b7} background: {bg}{first}")
            } else if sel == ENDING {
                let choices: Vec<&str> = arr(scene, "choices").iter().map(|c| text_of(c, "text")).collect();
                if choices.is_empty() {
                    format!("Then: {}", goes_to(&story, text_of(scene, "next")))
                } else {
                    format!("Choices: {}", choices.join(" / "))
                }
            } else {
                let line = &lines[sel as usize];
                let who = by_id(arr(&story, "people"), text_of(line, "who")).map_or("Narrator", |p| text_of(p, "name"));
                format!("{who}:  {}", text_of(line, "text"))
            };
            let id = format!("ve:row{row}");
            let place: R = r(204, 124 + (row - from) * 46, 750, 40);
            let short = self.clipped(&label, 724, 16);
            if self.ui.button(&id, place, &short, look(16).left()) {
                self.vn_edit.sel = sel;
            }
            if self.vn_edit.sel == sel {
                self.ui.fill(r(place.x, place.y + 6, 5, place.h - 12), t.gold);
            }
        }
        // Pad: up from the buttons under the scene goes to its last row, and right from a row
        // goes to the panel of the chosen one. The nearest thing is elsewhere on both.
        let (dx, dy) = (self.ui.input.dx, self.ui.input.dy);
        if dy < 0 && (self.ui.focused() == "ve:addline" || self.ui.focused() == "ve:ending") {
            let to = format!("ve:row{}", all.min((self.page + 1) * ROWS) - 1);
            self.ui.focus(&to);
            self.ui.stay();
        }
        if dx > 0 {
            if let Some(row) = self.ui.focused().strip_prefix("ve:row").and_then(|n| n.parse::<i32>().ok()) {
                let sel = if row == 0 {
                    SCENE
                } else if row == count + 1 {
                    ENDING
                } else {
                    row - 1
                };
                self.vn_edit.sel = sel;
                self.ui.focus(if sel == SCENE {
                    "ve:scenename"
                } else if sel != ENDING {
                    "ve:who"
                } else if arr(scene, "choices").is_empty() {
                    "ve:next"
                } else {
                    "ve:choice0"
                });
                self.ui.stay();
            }
        }
        if self.ui.button("ve:addline", r(204, 600, 200, 44), "+ Add line", look(18).enabled(count < 200).primary(true)) {
            return self.add_line(None);
        }
        if self.ui.button("ve:ending", r(416, 600, 240, 44), "Choices and what next", Look::default()) {
            self.vn_edit.sel = ENDING;
            self.page = (count + 1) / ROWS;
        }
        self.pager(all as usize, ROWS, 670);
        self.vn_panel(&story, scene);
    }
}
