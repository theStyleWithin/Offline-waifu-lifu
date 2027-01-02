//! Card RPGs the player builds and walks: the list, the table, the heroes, the cast, and play with
//! its battles.

use crate::app::{arr, by_id, flag, num, num_or, text_of, App, Res};
use crate::carts::Share;
use crate::pad::{Button, Style};
use crate::ui::{look, r, rgb, Look, R};
use serde_json::{json, Value};

pub struct Story {
    id: String,
    mode: String,
    brush: String,
    link: String, // "door" or "need" while one is being joined
    more: bool,   // the rarer settings of a tile are shown
    at: i32,
    holding: i32,
    link_from: i32,
    line: usize,
    line_page: usize,
    target: usize,
    map: usize,
    tab: usize,
    pub share: Share,
}

impl Default for Story {
    fn default() -> Story {
        Story {
            id: String::new(),
            mode: "edit".into(),
            brush: "select".into(),
            link: String::new(),
            more: false,
            at: -1,
            holding: -1,
            link_from: -1,
            line: 0,
            line_page: 0,
            target: 0,
            map: 0,
            tab: 0,
            share: Share::default(),
        }
    }
}

const LAND: [(&str, u32); 6] =
    [("grass", 0x6f9e4c), ("path", 0x9a7a54), ("forest", 0x3f6b3a), ("village", 0xa08a70), ("water", 0x3f78b0), ("mountain", 0x77707e)];
const PICTURES: [&str; 5] = [".png", ".jpg", ".jpeg", ".gif", ".webp"];

fn land_color(kind: &str) -> u32 {
    LAND.iter().find(|l| l.0 == kind).map_or(0x555060, |l| l.1)
}

fn tile_at(story: &Value, i: i32) -> Option<&Value> {
    usize::try_from(i).ok().and_then(|i| arr(story, "tiles").get(i)).filter(|t| t.is_object())
}

fn role_number(role: &Value) -> String {
    let key = text_of(role, "key");
    if key.is_empty() { "r?" } else { key }.chars().skip(1).collect()
}

fn role_title(role: &Value) -> String {
    let mut out = format!("Role {}", role_number(role));
    if !text_of(role, "gender").is_empty() {
        out += &format!(" \u{b7} {}", text_of(role, "gender"));
    }
    if role.get("age").is_some_and(Value::is_number) {
        out += &format!(" \u{b7} age {}", num(role, "age"));
    }
    out
}

fn number_at(v: &Value, key: &str) -> Option<i32> {
    v.get(key).and_then(Value::as_f64).map(|n| n as i32)
}

fn place_name(story: &Value, info: &Value, i: i32) -> String {
    let width = num_or(info, "width", 12).max(1);
    let size = (width * num_or(info, "height", 8)).max(1);
    let map = arr(story, "maps").get((i / size) as usize).and_then(Value::as_str).unwrap_or("?");
    format!("tile {},{} of {map}", i % size / width + 1, i % width + 1)
}

fn has_someone(tile: &Value) -> bool {
    flag(tile, "unknown") || !text_of(tile, "cardId").is_empty()
}

impl App {
    fn open_story(&mut self, id: &str, mode: &str) {
        self.story = Story { id: id.into(), mode: mode.into(), line_page: self.story.line_page, ..Story::default() };
    }

    fn card_of(&self, id: &str) -> Option<Value> {
        by_id(arr(&self.state, "cards"), id).cloned()
    }

    /// The name of whoever a card, a hero or an enemy is.
    fn who_name(&self, one: &Value) -> String {
        if !text_of(one, "name").is_empty() {
            return text_of(one, "name").into();
        }
        if flag(one, "unknown") {
            let role: String = text_of(one, "role").chars().skip(1).collect();
            return if text_of(one, "role").len() > 1 { format!("Unknown character {role}") } else { "Unknown character".into() };
        }
        // never a blank name
        by_id(arr(&self.state, "cards"), text_of(one, "cardId")).map_or_else(|| "Someone".into(), |c| text_of(c, "name").into())
    }

    /// A ring round a card that leaves it showing.
    fn frame_card(&mut self, at: R, c: sdl2::pixels::Color, width: i32) {
        self.ui.fill(r(at.x, at.y, at.w, width), c);
        self.ui.fill(r(at.x, at.y + at.h - width, at.w, width), c);
        self.ui.fill(r(at.x, at.y, width, at.h), c);
        self.ui.fill(r(at.x + at.w - width, at.y, width, at.h), c);
    }

    fn portrait(&mut self, one: &Value, at: R) {
        if !flag(one, "unknown") {
            if let Some(c) = self.card_of(text_of(one, "cardId")) {
                return self.art(text_of(&c, "art"), at, false);
            }
        }
        let t = self.ui.theme;
        self.ui.round(at, t.line, 6);
        self.ui.centered("?", at, at.w.min(at.h) * 2 / 3, t.muted, true);
    }

    /// A laid card: its land or picture, who stands there, and its marks.
    fn face(&mut self, tile: &Value, at: R, info: &Value, secrets: bool) {
        let t = self.ui.theme;
        let kind = text_of(tile, "kind");
        self.ui.round(at, rgb(land_color(kind)), 6);
        if !text_of(tile, "art").is_empty() {
            self.art(text_of(tile, "art"), at, false);
        } else {
            let icon = by_id(arr(info, "kinds"), kind).map_or("", |k| text_of(k, "icon"));
            self.ui.text(icon, at.x + 4, at.y + 3, 18, t.text, 0);
        }
        if has_someone(tile) {
            self.portrait(tile, r(at.x + at.w / 6, at.y + at.h / 4, at.w * 2 / 3, at.h * 2 / 3));
        } else if !text_of(tile, "text").is_empty() || !arr(tile, "lines").is_empty() {
            self.ui.bold("\u{2026}", at.x + at.w / 2 - 6, at.y + at.h / 2 - 10, 24, t.text, 0);
        }
        let mut marks = String::new();
        if !arr(tile, "foes").is_empty() {
            marks.push('\u{2694}');
        }
        if tile.get("door").is_some_and(Value::is_number) {
            marks.push('\u{1f6aa}');
        }
        if !text_of(tile, "chest").is_empty() {
            marks.push('\u{1f381}');
        }
        if secrets && tile.get("needs").is_some_and(Value::is_object) {
            marks.push('\u{1f512}');
        }
        if secrets && flag(tile, "ending") {
            marks.push('\u{1f3c1}');
        }
        if !marks.is_empty() {
            self.ui.text(&marks, at.x + 3, at.y + at.h - 20, 15, t.text, 0);
        }
        if secrets && flag(tile, "wantsPicture") {
            self.ui.bold("+picture", at.x + 3, at.y + 22, 13, t.gold, 0);
        }
    }

    fn play_story(&mut self, id: &str, restart: bool) {
        let list = self.query("storyList", json!([]));
        let none = list.as_array().into_iter().flatten().any(|s| text_of(s, "id") == id && flag(s, "fights") && num(s, "heroes") == 0);
        self.open_story(id, "play");
        if self.act("storyPlay", json!({"id": id, "restart": restart})) && none {
            self.say("No heroes chosen: an Unknown character fights for you. Pick your own under Heroes.");
        }
    }

    /// Picks one of the player's cards; `first` entries come first.
    fn pick_card(&mut self, title: &str, first: &[(&str, &str)], role: &Value, done: impl FnOnce(&mut App, String) -> Res + 'static) {
        let mut names: Vec<String> = first.iter().map(|f| f.0.to_string()).collect();
        let mut ids: Vec<String> = first.iter().map(|f| f.1.to_string()).collect();
        // A role with an age lists only the cards that fit it.
        let aged = role.get("age").is_some();
        for c in arr(&self.state, "cards") {
            let id = text_of(c, "id");
            if aged && !arr(role, "cards").iter().any(|a| a.as_str() == Some(id)) {
                continue;
            }
            names.push(text_of(c, "name").into());
            ids.push(id.into());
        }
        let note = if !aged {
            ""
        } else if num(role, "age") < 18 {
            " Only cards under 18 are listed."
        } else {
            " Only adult cards are listed."
        };
        self.pick(format!("{title}{note}"), names, -1, move |a, i| match ids.into_iter().nth(i) {
            Some(id) => done(a, id),
            None => Ok(()),
        });
        self.overlay_focus = "pick:cancel".into(); // two quick presses choose nobody
    }

    /// The role a place or enemy holds, if any.
    fn role_of(&mut self, story: &str, one: &Value) -> Value {
        let roles = self.query("storyRoles", json!([story]));
        roles.as_array().into_iter().flatten().find(|role| text_of(role, "key") == text_of(one, "role")).cloned().unwrap_or(Value::Null)
    }

    // ---- The list ----

    fn story_library(&mut self) {
        let t = self.ui.theme;
        self.heading("Story", false);
        self.ui.text("Build your own RPG stories from cards. Each saves in its own slot as you make it.", 204, 56, 16, t.muted, 0);
        if self.ui.button("s:new", r(204, 84, 200, 42), "+ New story", look(17).primary(true)) {
            return self.ask("Name your new story", "", 60, |a, title| {
                if let Some(Value::String(id)) = a.act_result("storyNew", json!({"title": title})) {
                    a.open_story(&id, "edit");
                    a.story.brush = "grass".into();
                }
                Ok(())
            });
        }
        if self.ui.button("s:import", r(416, 84, 200, 42), "Import a story", Look::default()) {
            return self.choose_file("Import a story", &[".owlstory"], false, |a, file| {
                let mut got = a.js.call("importStory", json!([file]))?;
                a.take_state(&mut got);
                let title = text_of(&got, "title").to_string();
                a.say(format!("Imported {title}."));
                let Some(id) = arr(&a.state, "stories").last().map(|s| text_of(s, "id").to_string()) else { return Ok(()) };
                if a.query("storyRoles", json!([id])).as_array().is_some_and(|roles| !roles.is_empty()) {
                    a.open_story(&id, "cast");
                    a.say(format!("Imported {title}. Choose who plays its roles."));
                }
                Ok(())
            });
        }
        self.insert_button(r(628, 84, 240, 42));
        let rows = self.query("storyList", json!([]));
        let rows: &[Value] = rows.as_array().map_or(&[], Vec::as_slice);
        let away = self.ejected("story");
        if rows.is_empty() && away.is_empty() {
            self.ui.text("No stories yet. Name one to get a blank table.", 204, 150, 18, t.muted, 0);
            return;
        }
        let all = rows.len() + away.len();
        self.pager(all, 4, 670);
        let from = self.page as usize * 4;
        for i in from.max(rows.len())..all.min(from + 4) {
            self.ejected_row(&away[i - rows.len()], 142 + (i - from) as i32 * 128, 118);
        }
        for (i, g) in rows.iter().enumerate().skip(from).take(4) {
            let (id, title) = (text_of(g, "id"), text_of(g, "title"));
            let (done, ready, cartridge) = (flag(g, "done"), flag(g, "playable"), flag(g, "cart"));
            let y = 142 + (i - from) as i32 * 128;
            self.ui.boxed(r(204, y, 1056, 118), t.card, t.border, 10, 1);
            self.ui.bold(title, 220, y + 14, 21, t.text, 620);
            let line = format!(
                "{} \u{b7} {}{}",
                if done { "Finished" } else { "In development" },
                num(g, "cards"),
                if num(g, "cards") == 1 { " tile" } else { " tiles" }
            );
            self.ui.text(&line, 220, y + 44, 15, t.muted, 0);
            let mut x = 220;
            let mut item = |a: &mut App, what: &str, label: &str, w: i32, enabled: bool, primary: bool| {
                let hit = a.ui.button(&format!("{what}:{id}"), r(x, y + 70, w, 38), label, look(16).enabled(enabled).primary(primary));
                x += w + 8;
                hit
            };
            let started = flag(g, "started");
            if done {
                if item(self, "s:play", if started { "Continue" } else { "Play" }, 130, true, true) {
                    return self.play_story(id, false);
                }
                if started && item(self, "s:over", "Start over", 120, true, false) {
                    let id = id.to_string();
                    return self.sure(format!("Lose your progress in {title}?"), move |a| {
                        a.play_story(&id, true);
                        Ok(())
                    });
                }
                if !cartridge && item(self, "s:back", "Back to development", 200, true, false) {
                    self.act("storyDone", json!({"id": id, "done": false}));
                    return;
                }
            } else {
                if item(self, "s:test", "Playtest", 110, ready, true) {
                    return self.play_story(id, true);
                }
                if !cartridge && item(self, "s:build", "Build", 110, true, true) {
                    return self.open_story(id, "edit");
                }
                if !cartridge && item(self, "s:done", "Mark finished", 150, ready, false) {
                    self.act("storyDone", json!({"id": id, "done": true}));
                    return;
                }
            }
            if item(self, "s:heroes", "Heroes", 100, true, false) {
                return self.open_story(id, "heroes");
            }
            if num(g, "roles") != 0 && item(self, "s:cast", "Cast", 80, true, false) {
                return self.open_story(id, "cast");
            }
            if item(self, "s:export", "Export", 90, true, false) {
                let id = id.to_string();
                self.attempt(|a| {
                    a.open_story(&id, "share");
                    let done = a.share_preview("story", &id);
                    if done.is_err() {
                        a.open_story("", "edit");
                    }
                    done?;
                    a.return_focus = "share:add".into();
                    Ok(())
                });
                return;
            }
            if item(self, "cart:eject", "Eject cartridge", 160, true, false) {
                return self.eject_cartridge("story", id, title);
            }
            if !cartridge && item(self, "s:del", "Delete", 90, true, false) {
                let id = id.to_string();
                return self.sure(format!("Delete {title} and everything in it?"), move |a| {
                    a.act("storyDelete", json!({"id": id}));
                    Ok(())
                });
            }
        }
    }

    fn story_share(&mut self, story: &Value) {
        let id = text_of(story, "id");
        let chosen = self.share_screen(text_of(story, "title"), "story", id);
        if chosen < 0 {
            return self.open_story("", "edit");
        }
        if chosen == 0 {
            return;
        }
        self.attempt(|a| {
            let file = a.fresh(text_of(&a.story.share.preview, "title"), ".owlstory");
            a.js.call("exportStory", json!([id, file, a.story.share.extra]))?;
            a.open_story("", "edit");
            a.say(format!("Exported to {file}. It has the script only, no pictures or characters."));
            Ok(())
        });
    }

    fn heroes(&mut self, story: &Value, info: &Value) {
        let t = self.ui.theme;
        let id = text_of(story, "id");
        let done = flag(story, "done");
        if self.heading(&format!("Heroes of {}", text_of(story, "title")), true) {
            return self.open_story(if done { "" } else { id }, "edit");
        }
        if self.ui.button("h:play", r(204, 56, 130, 40), "Play", look(17).primary(true)) {
            return self.play_story(id, !done);
        }
        let party = arr(story, "party");
        let most = num_or(info, "maxHeroes", 4);
        if self.ui.button("h:party", r(342, 56, 200, 40), "Bring in My Party", Look::default()) {
            self.act("storyBringParty", json!({"id": id}));
            return;
        }
        let room = (party.len() as i32) < most && !arr(&self.state, "cards").is_empty();
        if self.ui.button("h:add", r(550, 56, 150, 40), "Add hero", look(17).enabled(room)) {
            let id = id.to_string();
            return self.pick_card("Which card joins?", &[], &Value::Null, move |a, card| {
                a.act("storyHeroAdd", json!({"id": id, "cardId": card}));
                Ok(())
            });
        }
        let line = format!("Up to {most}. This party belongs to this story: nothing here changes My Party or your collection.");
        self.ui.text(&line, 204, 108, 15, t.muted, 0);
        if party.is_empty() {
            self.ui.text("No heroes yet: an Unknown character fights for you.", 204, 146, 18, t.gold, 0);
        }
        for (i, hero) in party.iter().enumerate() {
            let y = 138 + i as i32 * 110;
            self.ui.boxed(r(204, y, 560, 100), t.card, t.border, 10, 1);
            self.portrait(hero, r(214, y + 8, 64, 84));
            let name = self.who_name(hero);
            self.ui.bold(&name, 292, y + 18, 20, t.text, 300);
            self.ui.text(&format!("Level {}", num_or(hero, "level", 1)), 292, y + 50, 16, t.muted, 0);
            if self.ui.button(&format!("h:rm{i}"), r(620, y + 30, 130, 40), "Remove", Look::default()) {
                self.act("storyHeroRemove", json!({"id": id, "slot": i}));
                return;
            }
        }
    }

    fn cast(&mut self, story: &Value) {
        let t = self.ui.theme;
        let id = text_of(story, "id");
        let leave_to = if flag(story, "done") { "" } else { id };
        if self.heading("Who plays them?", true) {
            return self.open_story(leave_to, "edit");
        }
        self.ui.text(
            "Pick one of your cards or type a name for each. You can come back later. Auto-fill matches gender and age.",
            204,
            56,
            15,
            t.muted,
            0,
        );
        self.ui.text("Unknown characters still play, shown as ?. A role with an age only takes a card of a fitting age.", 430, 96, 15, t.muted, 840);
        if self.ui.button("c:auto", r(204, 84, 200, 40), "Auto-fill roles", look(17).primary(true)) {
            self.act("storyAutoCast", json!({"id": id}));
            if arr(&self.state, "cards").is_empty() {
                self.say("No one to cast yet. Make or import a card first.");
            }
            return;
        }
        let roles = self.query("storyRoles", json!([id]));
        let roles: &[Value] = roles.as_array().map_or(&[], Vec::as_slice);
        self.pager(roles.len(), 7, 670);
        let from = self.page as usize * 7;
        for (k, role) in roles.iter().skip(from).take(7).enumerate() {
            let key = text_of(role, "key");
            let (y, count) = (136 + k as i32 * 72, num(role, "count"));
            self.ui.boxed(r(204, y, 1056, 64), t.card, t.border, 10, 1);
            self.ui.bold(&role_title(role), 220, y + 10, 18, t.text, 0);
            let mut place = match count {
                0 => "named in the story".to_string(),
                1 => "1 place".into(),
                n => format!("{n} places"),
            };
            if !text_of(role, "line").is_empty() {
                place += &format!(" \u{b7} says \"{}\"", text_of(role, "line"));
            }
            self.ui.text(&place, 220, y + 38, 14, t.muted, 640);
            let card = self.card_of(text_of(role, "cardId"));
            let called = text_of(role, "called");
            let label = match &card {
                Some(c) => text_of(c, "name"),
                None if !called.is_empty() => called,
                None => "Unknown character",
            };
            if self.ui.button(&format!("c:{key}"), r(920, y + 12, 320, 40), label, Look::default()) {
                let (id, key, called) = (id.to_string(), key.to_string(), called.to_string());
                let title = format!("Who plays {}?", role_title(role));
                return self.pick_card(&title, &[("Unknown character", ""), ("Type a name...", "?")], role, move |a, card| {
                    if card != "?" {
                        a.act("storyCast", json!({"id": id, "role": key, "cardId": card}));
                        return Ok(());
                    }
                    a.ask("Name for this character", &called, 40, move |a, name| {
                        a.act("storyName", json!({"id": id, "role": key, "name": name}));
                        Ok(())
                    });
                    Ok(())
                });
            }
        }
        if self.ui.button("c:skip", r(880, 10, 260, 42), "Done / skip for now", Look::default()) {
            self.open_story(leave_to, "edit");
        }
    }

    // ---- Building ----

    fn story_edit(&mut self, id: &str, index: i32, changes: Value) {
        self.act("storyEdit", json!({"id": id, "index": index, "changes": changes}));
    }

    fn side_row(&mut self, y: &mut i32, what: &str, label: &str) -> bool {
        let hit = self.ui.button(&format!("e:{what}"), r(980, *y, 280, 36), label, look(15).left());
        *y += 42;
        hit
    }

    fn side_heading(&mut self, y: &mut i32, text: &str) {
        let c = self.ui.theme.muted;
        self.ui.text(text, 980, *y, 14, c, 280);
        *y += 20;
    }

    fn tile_picture(&mut self, id: &str, index: i32) {
        let id = id.to_string();
        self.choose_file("Choose a picture for this tile", &PICTURES, false, move |a, file| {
            a.act("storyArt", json!({"id": id, "index": index, "file": file}));
            Ok(())
        });
    }

    /// The panel beside the table, for the card that is selected.
    fn card_panel(&mut self, story: &Value, info: &Value) {
        let t = self.ui.theme;
        self.ui.boxed(r(968, 56, 304, 656), t.panel, t.border, 10, 1);
        let id = text_of(story, "id").to_string();
        let index = self.story.at;
        let Some(tile) = tile_at(story, index) else {
            self.ui.wrapped(
                "Pick a kind of tile, then press the table to lay it down. Choose Select and press a tile to write on it.",
                980,
                72,
                280,
                16,
                t.muted,
            );
            return;
        };
        let (x, w) = (980, 280);
        let mut y = 66;
        let mut kind_name = by_id(arr(info, "kinds"), text_of(tile, "kind")).map_or(text_of(tile, "kind"), |k| text_of(k, "name")).to_string();
        if number_at(story, "start") == Some(index) {
            kind_name += " \u{b7} the piece starts here";
        }
        self.ui.bold(&kind_name, x, y, 17, t.text, w);
        y += 28;
        for (i, (name, shown)) in [("Card", "Scene"), ("Fight", "Fight"), ("Events", "Events")].into_iter().enumerate() {
            let on = self.story.tab == i;
            if self.ui.button(&format!("e:tab{name}"), r(x + i as i32 * 95, y, 90, 34), shown, look(15).primary(on)) {
                self.story.tab = i;
            }
        }
        y += 44;

        if self.story.tab == 0 {
            let narration = text_of(tile, "text").to_string();
            self.side_heading(&mut y, "Narrator");
            if self.side_row(&mut y, "text", if narration.is_empty() { "(nothing said)" } else { &narration }) {
                return self.ask("What the narrator says here", &narration, 600, move |a, v| {
                    a.story_edit(&id, index, json!({"text": v}));
                    Ok(())
                });
            }
            self.side_heading(&mut y, "Character");
            let who = if has_someone(tile) { self.who_name(tile) } else { "Nobody".into() };
            if self.side_row(&mut y, "who", &who) {
                let role = self.role_of(&id, tile);
                return self.pick_card("Who stands on this tile?", &[("Nobody", "")], &role, move |a, card| {
                    a.story_edit(&id, index, json!({"cardId": card}));
                    Ok(())
                });
            }
            if let Some(c) = self.card_of(text_of(tile, "cardId")) {
                // Their age and gender, which Auto-fill goes by.
                let card = text_of(tile, "cardId").to_string();
                let age = if c.get("age").is_some_and(Value::is_number) { num(&c, "age").to_string() } else { String::new() };
                let gender = text_of(&c, "gender").to_string();
                let label = format!("Age: {}", if age.is_empty() { "not set" } else { &age });
                if self.side_row(&mut y, "age", &label) {
                    return self.ask("Age (a number, or empty)", &age, 4, move |a, v| {
                        a.act("cardTraits", json!({"id": card, "age": v, "gender": gender}));
                        Ok(())
                    });
                }
                let label = format!("Gender: {}", if gender.is_empty() { "not set" } else { &gender });
                if self.side_row(&mut y, "gender", &label) {
                    let options = ["Not set", "Female", "Male", "Insert your own"].map(String::from).to_vec();
                    return self.pick("Gender", options, -1, move |a, i| {
                        let keep = move |a: &mut App, g: String| {
                            a.act("cardTraits", json!({"id": card, "age": age, "gender": g}));
                            Ok(())
                        };
                        match i {
                            3 => {
                                a.ask("Gender", "", 30, keep);
                                Ok(())
                            }
                            1 => keep(a, "Female".into()),
                            2 => keep(a, "Male".into()),
                            _ => keep(a, String::new()),
                        }
                    });
                }
            }
            self.side_heading(&mut y, "Dialogue: press a line to change it");
            let lines: Vec<String> = arr(tile, "lines").iter().filter_map(|l| l.as_str().map(String::from)).collect();
            fn joined(all: &[String]) -> String {
                all.iter().filter(|l| !l.is_empty()).map(String::as_str).collect::<Vec<_>>().join("\n")
            }
            let per = 4;
            let pages = lines.len() / per + 1;
            self.story.line_page = self.story.line_page.min(pages - 1);
            let from = self.story.line_page * per;
            for i in from..lines.len().min(from + per) {
                if self.side_row(&mut y, &format!("line{i}"), &lines[i]) {
                    let start = lines[i].clone();
                    return self.ask("What they say (empty to remove)", &start, 600, move |a, v| {
                        let mut next = lines;
                        next[i] = v;
                        a.story_edit(&id, index, json!({"lines": joined(&next)}));
                        Ok(())
                    });
                }
            }
            if self.ui.button("e:addline", r(x, y, 130, 34), "+ Add line", look(15)) {
                return self.ask("What they say", "", 600, move |a, v| {
                    let mut next = lines;
                    next.push(v);
                    a.story_edit(&id, index, json!({"lines": joined(&next)}));
                    Ok(())
                });
            }
            if pages > 1 && self.ui.button("e:morelines", r(x + 140, y, 140, 34), "More lines", look(15)) {
                self.story.line_page = (self.story.line_page + 1) % pages;
            }
            y += 42;
            let wanted = flag(tile, "wantsPicture");
            if wanted && self.side_row(&mut y, "art", "Add the missing picture...") {
                return self.tile_picture(&id, index);
            }
            if self.side_row(&mut y, "more", if self.story.more { "Less" } else { "More" }) {
                self.story.more = !self.story.more;
            }
            if !self.story.more {
                return;
            }
            let blocks = flag(tile, "blocks");
            if self.side_row(&mut y, "blocks", &format!("Blocks the way: {}", if blocks { "yes" } else { "no" })) {
                return self.story_edit(&id, index, json!({"blocks": !blocks}));
            }
            if !wanted && self.side_row(&mut y, "art", "Own picture...") {
                return self.tile_picture(&id, index);
            }
            if !text_of(tile, "art").is_empty() && self.side_row(&mut y, "noart", "Remove picture") {
                self.story_edit(&id, index, json!({"art": ""}));
            }
        } else if self.story.tab == 1 {
            self.ui.wrapped("Landing on this tile starts a battle with these.", x, y, w, 14, t.muted);
            y += 42;
            self.foe_rows(&id, index, tile, info, y);
        } else {
            let door = number_at(tile, "door");
            self.side_heading(&mut y, "Door: joins two tiles, both ways");
            if let Some(door) = door {
                self.ui.text(&format!("Leads to {}", place_name(story, info, door)), x, y, 14, t.text, w);
                y += 22;
            }
            if self.side_row(&mut y, "door", "Pick where it leads") {
                self.story.link = "door".into();
                self.story.link_from = index;
                return;
            }
            if door.is_some() && self.side_row(&mut y, "nodoor", "Remove door") {
                return self.story_edit(&id, index, json!({"door": null}));
            }
            self.side_heading(&mut y, "Treasure found here");
            let chest = text_of(tile, "chest").to_string();
            if self.side_row(&mut y, "chest", if chest.is_empty() { "(none)" } else { &chest }) {
                return self.ask("An item found here", &chest, 40, move |a, v| {
                    a.story_edit(&id, index, json!({"chest": v}));
                    Ok(())
                });
            }
            self.side_heading(&mut y, "Locked until");
            let needs = &tile["needs"];
            let locked = needs.is_object();
            let item = text_of(needs, "item").to_string();
            let label = format!("An item: {}", if item.is_empty() { "(none)" } else { &item });
            if self.side_row(&mut y, "need", &label) {
                return self.ask("An item needed to come here", &item, 40, move |a, v| {
                    a.story_edit(&id, index, json!({"needs": {"item": v}}));
                    Ok(())
                });
            }
            if let Some(first) = number_at(needs, "at") {
                self.ui.text(&format!("Visit {} first", place_name(story, info, first)), x, y, 14, t.text, w);
                y += 22;
            }
            if self.side_row(&mut y, "visit", "Pick a tile to visit first") {
                self.story.link = "need".into();
                self.story.link_from = index;
                return;
            }
            if locked {
                if self.side_row(&mut y, "unlock", "Remove lock") {
                    return self.story_edit(&id, index, json!({"needs": null}));
                }
                let words = text_of(tile, "locked").to_string();
                let label = if words.is_empty() { "Words while locked: (none)" } else { &words };
                if self.side_row(&mut y, "lockwords", label) {
                    let id = id.clone();
                    return self.ask("What to say while locked", &words, 600, move |a, v| {
                        a.story_edit(&id, index, json!({"locked": v}));
                        Ok(())
                    });
                }
            }
            let ending = flag(tile, "ending");
            if self.side_row(&mut y, "ending", &format!("The story ends here: {}", if ending { "yes" } else { "no" })) {
                self.story_edit(&id, index, json!({"ending": !ending}));
            }
        }
    }

    /// The enemies met on a tile.
    fn foe_rows(&mut self, id: &str, index: i32, tile: &Value, info: &Value, mut y: i32) {
        let t = self.ui.theme;
        let x = 980;
        let foes: Vec<Value> = arr(tile, "foes").to_vec();
        let most = num_or(info, "maxFoes", 3) as usize;
        // The whole list is written each time; an enemy left as it was keeps its role.
        fn written(foes: &[Value], slot: usize, changed: Option<Value>) -> Value {
            let mut out = Vec::new();
            for i in 0..foes.len().max(slot + 1) {
                let mut f = match foes.get(i) {
                    Some(old) => json!({
                        "cardId": if flag(old, "unknown") { "unknown" } else { text_of(old, "cardId") },
                        "name": text_of(old, "name"),
                        "strength": num_or(old, "strength", 1),
                        "role": old["role"],
                    }),
                    None => json!({"cardId": "", "name": "", "strength": 1}),
                };
                if i == slot {
                    let Some(changed) = &changed else { continue };
                    if let (Some(f), Some(changed)) = (f.as_object_mut(), changed.as_object()) {
                        if changed.contains_key("cardId") {
                            f.remove("role");
                        }
                        f.extend(changed.clone());
                    }
                }
                if !f["role"].is_string() {
                    if let Some(f) = f.as_object_mut() {
                        f.remove("role");
                    }
                }
                out.push(f);
            }
            Value::Array(out)
        }
        for i in 0..most.min(foes.len() + 1) {
            self.side_heading(&mut y, &format!("Enemy {}", i + 1));
            if i == foes.len() {
                if self.side_row(&mut y, "foeadd", "+ Add an enemy") {
                    let next = written(&foes, i, Some(json!({"strength": 1, "name": "Enemy"})));
                    return self.story_edit(id, index, json!({"foes": next}));
                }
                break;
            }
            let f = &foes[i];
            let card = if flag(f, "unknown") {
                "Unknown character".to_string()
            } else {
                by_id(arr(&self.state, "cards"), text_of(f, "cardId")).map_or("No card", |c| text_of(c, "name")).to_string()
            };
            if self.side_row(&mut y, &format!("foecard{i}"), &format!("Card: {card}")) {
                let role = self.role_of(id, f);
                let id = id.to_string();
                return self.pick_card("Which card is this enemy?", &[("No card", "")], &role, move |a, c| {
                    a.story_edit(&id, index, json!({"foes": written(&foes, i, Some(json!({"cardId": c})))}));
                    Ok(())
                });
            }
            let name = text_of(f, "name").to_string();
            let label = format!("Name: {}", if name.is_empty() { "(the card's)" } else { &name });
            if self.side_row(&mut y, &format!("foename{i}"), &label) {
                let id = id.to_string();
                return self.ask("Name (optional)", &name, 60, move |a, v| {
                    a.story_edit(&id, index, json!({"foes": written(&foes, i, Some(json!({"name": v})))}));
                    Ok(())
                });
            }
            let strength = num_or(f, "strength", 1);
            self.ui.text(&format!("Strength {strength}"), x, y + 8, 15, t.text, 0);
            let mut change = None;
            if self.ui.button(&format!("e:weaker{i}"), r(x + 110, y, 44, 34), "-", look(18).enabled(strength > 1)) {
                change = Some(Some(json!({"strength": strength - 1})));
            } else if self.ui.button(&format!("e:stronger{i}"), r(x + 160, y, 44, 34), "+", look(18).enabled(strength < 10)) {
                change = Some(Some(json!({"strength": strength + 1})));
            } else if self.ui.button(&format!("e:nofoe{i}"), r(x + 210, y, 70, 34), "Remove", look(14)) {
                change = Some(None);
            }
            if let Some(change) = change {
                let next = written(&foes, i, change);
                return self.story_edit(id, index, json!({"foes": next}));
            }
            y += 46;
        }
    }

    fn story_editor(&mut self, story: &Value, info: &Value) {
        let t = self.ui.theme;
        let id = text_of(story, "id");
        if self.back() {
            if !self.story.link.is_empty() {
                self.story.link.clear();
            } else if self.story.holding >= 0 {
                self.story.holding = -1;
            } else {
                return self.open_story("", "edit");
            }
        }
        let maps = arr(story, "maps");
        if self.story.map >= maps.len() {
            self.story.map = 0;
        }
        let list = self.query("storyList", json!([]));
        let found = by_id(list.as_array().map_or(&[], Vec::as_slice), id);
        let ready = found.is_some_and(|s| flag(s, "playable"));
        let any = found.is_some_and(|s| num(s, "cards") > 0);

        if self.ui.button("e:games", r(204, 10, 110, 36), "My stories", Look::default()) {
            return self.open_story("", "edit");
        }
        let title = text_of(story, "title");
        if self.ui.button("e:title", r(322, 10, 330, 36), title, Look::default()) {
            let (id, start) = (id.to_string(), title.to_string());
            return self.ask("Story title", &start, 60, move |a, v| {
                a.act("storyTitle", json!({"id": id, "title": v}));
                Ok(())
            });
        }
        if self.ui.button("e:play", r(660, 10, 120, 36), "Playtest", look(16).enabled(ready).primary(true)) {
            return self.play_story(id, true);
        }
        if self.ui.button("e:heroes", r(788, 10, 160, 36), &format!("Heroes ({})", arr(story, "party").len()), Look::default()) {
            return self.open_story(id, "heroes");
        }

        // Brushes: what a press on the table does.
        let mut brushes: Vec<(String, String)> =
            [("select", "Select"), ("move", "Move"), ("start", "Start"), ("erase", "Eraser")].map(|(a, b)| (a.to_string(), b.to_string())).to_vec();
        for k in arr(info, "kinds") {
            brushes.push((text_of(k, "id").into(), format!("{} {}", text_of(k, "icon"), text_of(k, "name"))));
        }
        for (i, (brush, name)) in brushes.iter().enumerate() {
            let i = i as i32;
            let style = look(15).primary(self.story.brush == *brush);
            if self.ui.button(&format!("e:brush{brush}"), r(204 + (i % 5) * 150, 52 + (i / 5) * 36, 144, 32), name, style) {
                self.story.brush = brush.clone();
                self.story.holding = -1;
            }
        }

        // Maps, once there is a tile to speak of.
        let most = num_or(info, "maxMaps", 10) as usize;
        let map_name = maps.get(self.story.map).and_then(Value::as_str).unwrap_or("").to_string();
        if any || maps.len() > 1 {
            if self.ui.button("e:map<", r(204, 126, 40, 32), "\u{25c0}", look(14).enabled(self.story.map > 0)) {
                self.story.map -= 1;
                self.story.at = -1;
            }
            let label = format!("{map_name}  ({}/{})", self.story.map + 1, maps.len());
            if self.ui.button("e:mapname", r(250, 126, 250, 32), &label, look(15)) {
                let (id, map) = (id.to_string(), self.story.map);
                return self.ask("Map name", &map_name, 60, move |a, v| {
                    a.act("storyMapName", json!({"id": id, "map": map, "name": v}));
                    Ok(())
                });
            }
            if self.ui.button("e:map>", r(506, 126, 40, 32), "\u{25b6}", look(14).enabled(self.story.map + 1 < maps.len())) {
                self.story.map += 1;
                self.story.at = -1;
            }
            if self.ui.button("e:mapadd", r(560, 126, 140, 32), "+ Add map", look(15).enabled(maps.len() < most)) {
                let next = maps.len();
                if self.act("storyMapAdd", json!({"id": id})) {
                    self.story.map = next;
                    self.story.at = -1;
                }
                return;
            }
            if self.ui.button("e:mapdel", r(708, 126, 140, 32), "Delete map", look(15).enabled(maps.len() > 1)) {
                let (id, map) = (id.to_string(), self.story.map);
                return self.sure(format!("Delete {map_name} and every tile on it?"), move |a| {
                    a.story.map = 0;
                    a.story.at = -1;
                    a.story.holding = -1;
                    a.story.link.clear();
                    a.act("storyMapDelete", json!({"id": id, "map": map}));
                    Ok(())
                });
            }
        }
        let brush = self.story.brush.clone();
        let laying = !["select", "move", "start", "erase"].contains(&brush.as_str());
        let hint = if !self.story.link.is_empty() {
            format!("Now press the tile {} You can change maps.", if self.story.link == "door" { "the door leads to." } else { "to visit first." })
        } else if !any {
            if laying { "Press the table to lay tiles." } else { "Choose a land, then press the table." }.into()
        } else if !ready {
            if brush == "start" { "Press a tile to start there." } else { "Choose Start, then press a tile." }.into()
        } else if brush == "select" {
            "Press a tile to write on it. Press Playtest when ready.".into()
        } else {
            "Choose Select, then press a tile to write.".into()
        };
        self.ui.text(&hint, 204, 164, 14, if self.story.link.is_empty() { t.muted } else { t.gold }, 750);

        let (width, height) = (num_or(info, "width", 12).max(1), num_or(info, "height", 8));
        let size = width * height;
        let start = number_at(story, "start").unwrap_or(-1);
        for k in 0..size {
            let i = self.story.map as i32 * size + k;
            let at = r(204 + (k % width) * 63, 188 + (k / width) * 65, 60, 62);
            let tile = tile_at(story, i);
            let key = format!("tile:{i}");
            let hit = self.ui.area(&key, at, true);
            match tile {
                Some(tile) => self.face(tile, at, info, true),
                None => self.ui.boxed(at, t.card, t.line, 6, 1),
            }
            if i == start {
                self.ui.text("\u{1f6a9}", at.x + at.w - 20, at.y + 2, 16, t.text, 0);
            }
            if self.story.at == i || self.story.holding == i {
                self.frame_card(at, t.gold, 3);
            }
            self.ui.outline(&key, at);
            if !hit {
                continue;
            }
            if !self.story.link.is_empty() {
                let kind = std::mem::take(&mut self.story.link);
                let from = self.story.link_from;
                if i != from {
                    let changes = if kind == "door" { json!({"door": i}) } else { json!({"needs": {"at": i}}) };
                    return self.story_edit(id, from, changes);
                }
            }
            self.story.at = i;
            if brush == "move" {
                if self.story.holding < 0 {
                    if tile.is_some() {
                        self.story.holding = i;
                    }
                } else {
                    let from = std::mem::replace(&mut self.story.holding, -1);
                    if from != i {
                        self.act("storyMove", json!({"id": id, "from": from, "to": i}));
                    }
                }
            } else if brush == "start" {
                self.act("storyStart", json!({"id": id, "index": i}));
            } else if brush != "select" {
                self.act("storyPaint", json!({"id": id, "index": i, "kind": if brush == "erase" { "" } else { brush.as_str() }}));
            }
            return;
        }
        self.card_panel(story, info);
    }

    // ---- Playing ----

    fn story_battle(&mut self, story: &Value, run: &Value, info: &Value) {
        let t = self.ui.theme;
        let id = text_of(story, "id");
        let fight = &run["battle"];
        let (foes, party) = (arr(fight, "foes"), arr(fight, "heroes"));
        self.heading(&format!("Battle \u{b7} {}", text_of(story, "title")), false);
        if foes.get(self.story.target).is_none_or(|f| num(f, "hp") == 0) {
            if let Some(first) = foes.iter().position(|f| num(f, "hp") > 0) {
                self.story.target = first;
            }
        }
        let fighter = |a: &mut App, f: &Value, x: i32, y: i32, marked: bool| {
            a.ui.boxed(r(x, y, 240, 150), t.card, if marked { t.gold } else { t.border }, 10, if marked { 3 } else { 1 });
            a.portrait(f, r(x + 8, y + 8, 80, 100));
            let name = a.who_name(f);
            a.ui.wrapped_bold(&name, x + 96, y + 12, 136, 16, t.text);
            let part = num(f, "hp") as f64 / num_or(f, "max", 1).max(1) as f64;
            a.ui.bar(r(x + 8, y + 116, 224, 10), part, rgb(if num(f, "hp") != 0 { 0x3fbf7f } else { 0x883344 }));
            a.ui.text(&format!("{}/{} HP", num(f, "hp"), num(f, "max")), x + 8, y + 128, 14, t.muted, 0);
        };
        self.ui.text("Enemies: press one to aim at it", 204, 54, 15, t.muted, 0);
        for (i, foe) in foes.iter().enumerate() {
            let key = format!("b:foe{i}");
            let at = r(204 + i as i32 * 252, 76, 240, 150);
            if self.ui.area(&key, at, num(foe, "hp") > 0) {
                self.story.target = i;
            }
            let marked = i == self.story.target;
            fighter(self, foe, at.x, at.y, marked);
            self.ui.outline(&key, at);
        }
        self.ui.text("Your heroes", 204, 236, 15, t.muted, 0);
        let turn = num(fight, "turn").max(0) as usize;
        for (i, hero) in party.iter().enumerate() {
            fighter(self, hero, 204 + i as i32 * 252, 258, i == turn);
        }
        let gems = num(fight, "gems");
        let diamonds = "\u{25c6}".repeat(gems.max(0) as usize);
        let actor = party.get(turn).map_or_else(String::new, |p| self.who_name(p));
        let line = format!("{actor}'s turn \u{b7} Gems {}", if gems != 0 { diamonds.as_str() } else { "none" });
        self.ui.bold(&line, 204, 424, 18, t.gold, 0);
        let mut x = 204;
        if !self.ui.shown("b:strike") {
            self.ui.focus("b:strike"); // a fight opens on an attack
        }
        for m in arr(info, "moves") {
            let (cost, mv) = (num(m, "cost"), text_of(m, "id"));
            let mut label = text_of(m, "name").to_string();
            if cost != 0 {
                label += &format!(" \u{25c6}{cost}");
            }
            if self.ui.button(&format!("b:{mv}"), r(x, 456, 160, 46), &label, look(17).enabled(gems >= cost).primary(mv == "strike")) {
                self.act("storyFight", json!({"id": id, "move": mv, "target": self.story.target}));
                return;
            }
            self.ui.wrapped(text_of(m, "about"), x + 2, 508, 156, 12, t.muted);
            x += 170;
        }
        if self.ui.button("b:flee", r(x, 456, 130, 46), "Flee", Look::default()) {
            self.act("storyFlee", json!({"id": id}));
            return;
        }
        let mut y = 556;
        let log = arr(fight, "log");
        for line in &log[log.len().saturating_sub(6)..] {
            y = self.ui.wrapped(line.as_str().unwrap_or(""), 204, y, 1040, 15, t.text) + 2;
        }
    }

    fn story_play(&mut self, story: &Value, info: &Value) {
        let t = self.ui.theme;
        let done = flag(story, "done");
        let (id, mode) = (text_of(story, "id"), if done { "play" } else { "test" });
        let run = &story[mode];
        if !run.is_object() {
            return self.story_library();
        }
        if run["battle"].is_object() {
            return self.story_battle(story, run, info);
        }
        let (width, height) = (num_or(info, "width", 12).max(1), num_or(info, "height", 8));
        let size = (width * height).max(1);
        let at = num(run, "at");
        let map = at / size;
        let maps = arr(story, "maps");
        let ended = flag(run, "ended");
        let mut title = text_of(story, "title").to_string();
        if maps.len() > 1 && (map as usize) < maps.len() {
            title += &format!(" \u{b7} {}", maps[map as usize].as_str().unwrap_or(""));
        }
        self.heading(&title, false);
        let to_leave = if done { "" } else { id };
        if self.back() || self.ui.button("p:back", r(968, 10, 180, 36), if done { "My stories" } else { "Back to building" }, Look::default()) {
            return self.open_story(to_leave, "edit");
        }
        if self.ui.button("p:over", r(1156, 10, 116, 36), "Start over", Look::default()) {
            if !done {
                return self.play_story(id, true);
            }
            let id = id.to_string();
            return self.sure("Lose your progress?", move |a| {
                a.play_story(&id, true);
                Ok(())
            });
        }
        let has = |key: &str, i: i32| arr(run, key).iter().any(|v| v.as_i64() == Some(i.into()));
        let ways = self.query("storyWays", json!([id, mode]));
        let open = |i: i32| ways.as_array().is_some_and(|w| w.iter().any(|v| v.as_i64() == Some(i.into())));
        let walk = |a: &mut App, i: i32| {
            a.story.line = 0;
            a.act("storyStep", json!({"id": id, "index": i}));
        };
        // The pad's directions walk the piece; the choice stays off the table.
        let (dx, dy) = (self.ui.input.dx, self.ui.input.dy);
        let mut to = -1;
        if dx != 0 && at % width + dx >= 0 && at % width + dx < width {
            to = at + dx;
        }
        if dy != 0 && at % size / width + dy >= 0 && at % size / width + dy < height {
            to = at + dy * width;
        }
        let walking = (dx != 0 || dy != 0) && self.ui.focused().starts_with("p:table");
        if walking {
            self.ui.stay();
        }
        // Up with no card to walk to leaves the table, for the buttons above it.
        if walking && dy < 0 && !(to >= 0 && open(to)) {
            self.ui.focus("p:back");
        }
        // And Down from those buttons goes back to the table.
        if dy > 0 && (self.ui.focused() == "p:back" || self.ui.focused() == "p:over") {
            self.ui.focus("p:table");
            self.ui.stay();
        }

        let table = r(204, 56, width * 64, height * 66);
        // A tap says which card; the pad chooses the table as one thing.
        let touched = self.ui.take_tap(table);
        let read = self.ui.area("p:table", table, true) && touched.is_none();
        for k in 0..size {
            let i = map * size + k;
            let cell = r(204 + (k % width) * 64, 56 + (k / width) * 66, 61, 63);
            let Some(found) = tile_at(story, i) else {
                self.ui.boxed(cell, t.bg, t.line, 6, 1);
                continue;
            };
            if !has("seen", i) {
                self.ui.boxed(cell, rgb(0x4a3660), t.border, 6, 2);
                self.ui.centered("\u{2726}", cell, 22, t.muted, false);
            } else {
                let mut tile = found.clone();
                if let Some(tile) = tile.as_object_mut() {
                    if has("beaten", i) {
                        tile.remove("foes");
                    }
                    if has("opened", i) {
                        tile.remove("chest");
                    }
                }
                self.face(&tile, cell, info, false);
            }
            if open(i) {
                self.frame_card(cell, rgb(0x3fbf7f), 3);
            }
            if i == at {
                self.ui.bold("\u{265f}", cell.x + cell.w - 24, cell.y + cell.h - 34, 28, t.gold, 0);
            }
            if let Some((tx, ty)) = touched {
                if tx >= cell.x && tx < cell.x + cell.w && ty >= cell.y && ty < cell.y + cell.h && open(i) {
                    return walk(self, i);
                }
            }
        }
        self.ui.outline("p:table", table);
        if walking && to >= 0 && open(to) {
            return walk(self, to);
        }

        let roles = self.query("storyRoles", json!([id]));
        let state = self.state.clone();
        // The cast card's name, or the typed one, where the words say [Unknown character n].
        let filled = |mut words: String| {
            for role in roles.as_array().into_iter().flatten() {
                let name = by_id(arr(&state, "cards"), text_of(role, "cardId")).map_or(text_of(role, "called"), |c| text_of(c, "name"));
                let tag = format!("[Unknown character {}]", role_number(role));
                if name.is_empty() || name.contains(&tag) {
                    continue;
                }
                words = words.replace(&tag, name);
            }
            words
        };
        let speaker = |a: &App, tile: &Value| {
            let plain = a.who_name(tile);
            if !flag(tile, "unknown") || text_of(tile, "role").len() < 2 {
                return plain;
            }
            let name = filled(format!("[{plain}]"));
            if name.starts_with('[') {
                plain
            } else {
                name
            }
        };

        // What the card under the piece has to say: the narrator, then the dialogue.
        let here = tile_at(story, at);
        let mut said: Vec<(String, String)> = Vec::new();
        if let Some(here) = here {
            if !text_of(here, "text").is_empty() {
                said.push((String::new(), filled(text_of(here, "text").into())));
            }
            for l in arr(here, "lines").iter().filter_map(Value::as_str) {
                let who = if has_someone(here) { speaker(self, here) } else { String::new() };
                said.push((who, filled(l.into())));
            }
        }
        self.ui.boxed(r(204, 590, 1068, 122), t.panel, t.border, 10, 1);
        let mut text_x = 220;
        if let Some(here) = here.filter(|h| has_someone(h)) {
            self.portrait(here, r(212, 596, 84, 110));
            text_x = 308;
        }
        if ended {
            self.ui.bold("The End", text_x, 630, 30, t.gold, 0);
        } else if said.is_empty() {
            self.ui.text("Nothing stirs here.", text_x, 610, 17, t.muted, 0);
        } else {
            let line = self.story.line.min(said.len() - 1);
            self.ui.bold(&said[line].0, text_x, 600, 17, t.gold, 0);
            self.ui.wrapped(&said[line].1, text_x, 626, 1150 - text_x, 16, t.text);
            if line + 1 < said.len() && (self.ui.button("p:next", r(1160, 660, 100, 40), "Next", look(17).primary(true)) || self.ui.input.alt || read)
            {
                self.story.line = line + 1;
            }
        }
        // Beside the table: what is carried, and how to move.
        let mut y = 60;
        if !arr(run, "items").is_empty() {
            self.ui.bold("Carrying", 990, y, 17, t.text, 0);
            y += 26;
            for item in arr(run, "items") {
                y = self.ui.wrapped(&filled(item.as_str().unwrap_or("").into()), 990, y, 270, 15, t.text) + 2;
            }
            y += 12;
        }
        let pads = &self.ui.pads;
        let help = if pads.style() == Style::Keyboard {
            "Click a tile next to your piece, or choose the table and use the arrow keys. Enter or Space reads on.".to_string()
        } else {
            format!("With the table chosen, the D-pad walks your piece. {} or {} reads on.", pads.name(Button::Accept), pads.name(Button::Alt))
        };
        self.ui.wrapped(&help, 990, y.max(300), 270, 14, t.muted);
        self.ui.wrapped(if done { "Your progress is saved." } else { "Playtest" }, 990, 540, 270, 14, t.muted);
    }

    pub fn story(&mut self) {
        let info = self.query("storyInfo", json!([]));
        // A copy: an action taken on this screen replaces the state it came from.
        let state = self.state.clone();
        let found = if self.story.id.is_empty() { None } else { by_id(arr(&state, "stories"), &self.story.id) };
        let Some(now) = found else { return self.story_library() };
        match self.story.mode.as_str() {
            "play" => self.story_play(now, &info),
            "heroes" => self.heroes(now, &info),
            "cast" => self.cast(now),
            "share" => self.story_share(now),
            // A finished game is played, not edited.
            _ if flag(now, "done") => self.story_library(),
            _ => self.story_editor(now, &info),
        }
    }
}
