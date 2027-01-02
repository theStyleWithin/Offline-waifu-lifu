//! Card Maker, the card editor, choosing files and backups.

use crate::app::{arr, by_id, flag, num, text_of, App, Res, KEEP_PUT};
use crate::ui::{look, r, rgb, Look};
use serde_json::{json, Value};
use std::collections::BTreeSet;

const PICTURES: [&str; 5] = [".png", ".jpg", ".jpeg", ".gif", ".webp"];

pub fn names(list: &[Value], key: &str) -> Vec<String> {
    list.iter().map(|x| x.as_str().unwrap_or_else(|| text_of(x, key)).to_string()).collect()
}

fn series_list(state: &Value) -> Vec<String> {
    let all: BTreeSet<&str> = arr(state, "cards").iter().map(|c| text_of(c, "series")).filter(|s| !s.is_empty()).collect();
    all.into_iter().map(String::from).collect()
}

const GENDERS: [&str; 4] = ["Not set", "Female", "Male", "Insert your own"];

impl App {
    fn folder_count(&mut self, area: &str, id: &str) -> i32 {
        self.query("folderCount", json!([area, id])).as_i64().unwrap_or(0) as i32
    }

    fn open_folder(&mut self, area: &str) -> &mut String {
        if area == "cards" {
            &mut self.card_folder
        } else {
            &mut self.character_folder
        }
    }

    /// Folders above a list.
    pub fn folder_bar(&mut self, area: &'static str, y: i32) {
        let state = self.state.clone();
        let folders = arr(&state["folders"], area);
        let open = self.open_folder(area).clone();
        let (mut current, mut current_name) = (String::new(), "All".to_string());
        if let Some(f) = by_id(folders, &open) {
            current = open.clone();
            current_name = text_of(f, "name").into();
        }
        if open == "none" && !folders.is_empty() {
            current_name = "No folder".into();
        } else if current.is_empty() {
            self.open_folder(area).clear();
        }
        if !folders.is_empty() {
            let open = self.open_folder(area).clone();
            let label = format!("Folder: {current_name} ({})", self.folder_count(area, &open));
            if self.ui.button("folder:pick", r(204, y, 250, 36), &label, look(15).left()) {
                let mut options = vec![format!("All ({})", self.folder_count(area, ""))];
                let mut ids = vec![String::new()];
                for f in folders {
                    options.push(format!("{} ({})", text_of(f, "name"), self.folder_count(area, text_of(f, "id"))));
                    ids.push(text_of(f, "id").into());
                }
                options.push(format!("No folder ({})", self.folder_count(area, "none")));
                ids.push("none".into());
                self.pick("Folders", options, 0, move |a, i| {
                    *a.open_folder(area) = ids.get(i).cloned().unwrap_or_default();
                    a.page = 0;
                    Ok(())
                });
            }
        }
        let x = if folders.is_empty() { 204 } else { 462 };
        if self.ui.button("folder:new", r(x, y, 110, 36), "+ Folder", look(15)) {
            self.ask("Name the folder", "", 40, move |a, v| {
                a.act("folderNew", json!({"area": area, "name": v}));
                Ok(())
            });
        }
        if current.is_empty() {
            return;
        }
        if self.ui.button("folder:rename", r(x + 118, y, 110, 36), "Rename", look(15)) {
            let id = current.clone();
            self.ask("Rename the folder", &current_name, 40, move |a, v| {
                a.act("folderName", json!({"area": area, "id": id, "name": v}));
                Ok(())
            });
        }
        if self.ui.button("folder:delete", r(x + 236, y, 150, 36), "Delete folder", look(15)) {
            self.sure(format!("Delete the folder \"{current_name}\"? What is in it is kept."), move |a| {
                a.act("folderDelete", json!({"area": area, "id": current}));
                Ok(())
            });
        }
    }

    fn import_cards(&mut self) {
        self.choose_file("Import cards", &[".owlcards", ".zip"], false, |a, file| {
            let mut got = a.js.call("importCards", json!([file]))?;
            a.take_state(&mut got);
            let mut text = format!("Imported {} cards.", num(&got, "added"));
            if num(&got, "skipped") != 0 {
                text += &format!(" {} already here.", num(&got, "skipped"));
            }
            for f in arr(&got, "failed").iter().filter_map(Value::as_str) {
                text += " ";
                text += f;
            }
            a.say(text);
            Ok(())
        });
    }

    fn export_cards(&mut self, ids: Value) {
        self.choose_format(move |a, zip| {
            let file = a.fresh("my-cards", if zip { ".zip" } else { ".owlcards" });
            let sent = a.js.call("exportCards", json!([file, ids]))?;
            a.choosing = false;
            a.ticked.clear();
            a.say(format!("Exported {sent} cards to {file}. Copy it to a stick or card to share."));
            Ok(())
        });
    }

    fn send(&mut self, card_id: &str, moving: bool) {
        let mut options = vec!["New profile...".to_string()];
        let mut ids = vec![String::new()];
        let profiles = self.query("profiles", json!([]));
        for p in profiles.as_array().into_iter().flatten() {
            if text_of(p, "id") != text_of(&self.profile, "id") && !flag(p, "hidden") {
                options.push(text_of(p, "name").into());
                ids.push(text_of(p, "id").into());
            }
        }
        let state = self.state.clone();
        let Some(card) = by_id(arr(&state, "cards"), card_id) else { return };
        let verb = if moving { "Move" } else { "Copy" };
        let name = text_of(card, "name").to_string();
        let extra = if moving { " Its collected characters go with it." } else { " Only the card is copied." };
        let title = format!("{verb} {name} to which profile?{extra}");
        let card_id = card_id.to_string();
        self.pick(title, options, 0, move |a, i| {
            let go = move |a: &mut App, target: Value| -> Res {
                let mut reply = a.js.call("sendCard", json!([card_id, target, moving]))?;
                a.take_state(&mut reply);
                a.say(format!("{} {name} to {}.", if moving { "Moved" } else { "Copied" }, text_of(&reply, "to")));
                if moving {
                    a.show("cards");
                }
                Ok(())
            };
            if i != 0 {
                return go(a, json!({"id": ids.get(i)}));
            }
            a.ask("Name the new profile", "", 30, move |a, v| go(a, json!({"name": v})));
            Ok(())
        });
        self.overlay_focus = "pick:cancel".into(); // the first profile would take the card at one press
    }

    pub fn cards(&mut self) {
        self.heading("Card Maker", false);
        if self.ui.button("add", r(204, 56, 150, 38), "Create card", look(17).primary(true)) {
            self.draft = json!({"name": "", "artist": "", "rarity": "Common", "element": "None", "trait": "Strong", "nature": "Bashful", "tags": "", "series": ""});
            self.draft_opened = self.draft.clone();
            self.draft_picture.clear();
            return self.show("edit");
        }
        let state = self.state.clone();
        let all = arr(&state, "cards");
        let t = self.ui.theme;
        let any = look(16).enabled(!all.is_empty());
        if !self.choosing {
            if self.ui.button("export", r(362, 56, 170, 38), "Export all cards", any) {
                self.export_cards(Value::Null);
            }
            if self.ui.button("some", r(540, 56, 230, 38), "Choose cards to export", any) {
                self.choosing = true;
                self.arranging = false;
            }
            if self.ui.button("import", r(778, 56, 150, 38), "Import cards", look(16)) {
                return self.import_cards();
            }
        } else {
            let label = format!("Export {} chosen", self.ticked.len());
            if self.ui.button("export:go", r(362, 56, 200, 38), &label, look(16).enabled(!self.ticked.is_empty()).primary(true)) {
                let mut ids: Vec<&String> = self.ticked.iter().collect();
                ids.sort();
                return self.export_cards(json!(ids));
            }
            if self.ui.button("export:all", r(570, 56, 180, 38), "Choose all shown", look(16)) {
                let shown = self.query("cardList", json!([{"search": self.search, "series": self.series, "folder": self.card_folder}]));
                self.ticked.extend(shown.as_array().into_iter().flatten().filter_map(Value::as_str).map(String::from));
            }
            if self.ui.button("export:none", r(758, 56, 140, 38), "Choose none", look(16)) {
                self.ticked.clear();
            }
            if self.ui.button("export:cancel", r(906, 56, 150, 38), "Cancel export", look(16)) {
                self.choosing = false;
                self.ticked.clear();
            }
        }
        if all.is_empty() {
            self.ui.text("No cards yet. Make one, or import a card file.", 204, 120, 18, t.muted, 0);
            return;
        }
        self.folder_bar("cards", 102);
        let label = if self.search.is_empty() { "Search your cards".to_string() } else { format!("Search: {}", self.search) };
        if self.ui.button("search", r(204, 146, 250, 36), &label, look(15).left()) {
            let now = self.search.clone();
            self.ask("Search your cards (empty shows all)", &now, 40, |a, v| {
                a.search = v;
                a.page = 0;
                Ok(())
            });
        }
        let all_series = series_list(&state);
        if !self.series.is_empty() && !all_series.contains(&self.series) {
            self.series.clear();
        }
        if !all_series.is_empty() {
            let value = self.series.clone();
            self.chooser("series", r(462, 146, 250, 36), "", all_series, &value, "Any series", |a, v| {
                a.series = v;
                a.page = 0;
                Ok(())
            });
        }
        let arrange = if self.arranging { "Done arranging" } else { "Arrange" };
        if !self.choosing && self.ui.button("arrange", r(1090, 146, 180, 36), arrange, look(15).primary(self.arranging)) {
            self.arranging = !self.arranging;
            self.moving.clear();
        }
        if self.arranging {
            let hint = if self.moving.is_empty() { "Press a card to pick it up." } else { "Press where it should go." };
            self.ui.text(hint, 726, 155, 15, t.gold, 350);
        }
        let shown = self.query("cardList", json!([{"search": self.search, "series": self.series, "folder": self.card_folder}]));
        let shown = shown.as_array().map_or(&[][..], Vec::as_slice);
        let (per, total) = (12, shown.len() as i32);
        self.pager(shown.len(), per, 670);
        let from = self.page * per;
        for i in from..total.min(from + per) {
            let k = i - from;
            let id = shown[i as usize].as_str().unwrap_or("").to_string();
            let Some(card) = by_id(all, &id) else { continue };
            let at = r(204 + (k % 6) * 178, 192 + (k / 6) * 238, 168, 228);
            let hit = self.tile(&format!("c:{id}"), at, card, text_of(card, "name"));
            if self.choosing {
                let ticked = self.ticked.contains(&id);
                let mark = r(at.x + at.w - 40, at.y + 8, 32, 32);
                self.ui.round(mark, if ticked { t.accent } else { t.control }, 8);
                if ticked {
                    self.ui.centered("\u{2713}", mark, 22, rgb(0xffffff), true);
                }
            }
            if !hit {
                continue;
            }
            if self.choosing {
                if !self.ticked.remove(&id) {
                    self.ticked.insert(id);
                }
            } else if self.arranging {
                if self.moving.is_empty() {
                    self.moving = id;
                } else {
                    if self.moving != id {
                        let moving = self.moving.clone();
                        self.act("arrange", json!({"area": "cards", "id": moving, "target": id}));
                    }
                    self.moving.clear();
                }
            } else {
                self.draft = card.clone();
                self.draft_opened = card.clone();
                self.draft_picture.clear();
                self.show("edit");
            }
            return;
        }
    }

    /// A row of the editor that is typed into.
    #[allow(clippy::too_many_arguments)]
    fn typed_row(&mut self, y: &mut i32, key: &'static str, name: &str, prompt: &'static str, blank: &str, limit: usize) {
        let t = self.ui.theme;
        self.ui.text(name, 526, *y + 8, 16, t.text, 0);
        let value = match &self.draft[key] {
            Value::Number(n) => format!("{}", n.as_f64().unwrap_or(0.0) as i32),
            Value::Array(list) => list.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", "),
            v => v.as_str().unwrap_or("").to_string(),
        };
        let face = if value.is_empty() { blank } else { &value };
        if self.ui.button(&format!("f:{key}"), r(630, *y, 430, 36), face, look(16).left()) {
            self.ask(prompt, &value, limit, move |a, v| {
                a.draft[key] = json!(v);
                Ok(())
            });
        }
        *y += 40;
    }

    /// A row of the editor chosen from a list.
    fn choice_row(&mut self, y: &mut i32, key: &'static str, name: &str, list: &str) {
        let t = self.ui.theme;
        self.ui.text(name, 526, *y + 8, 16, t.text, 0);
        let values = names(arr(&self.defs, list), "name");
        let first = values.first().cloned().unwrap_or_default();
        let value = self.draft.get(key).and_then(Value::as_str).map_or(first, String::from);
        self.chooser(&format!("f:{key}"), r(630, *y, 430, 36), "", values, &value, "", move |a, v| {
            a.draft[key] = json!(v);
            Ok(())
        });
        *y += 40;
    }

    pub fn edit(&mut self) {
        let id = text_of(&self.draft, "id").to_string();
        let editing = !id.is_empty();
        let title = if editing { format!("Edit {}", text_of(&self.draft, "name")) } else { "New card".into() };
        if self.heading(&title, true) {
            return self.show("cards");
        }
        let t = self.ui.theme;
        let frame = r(204, 62, 300, 400);
        self.ui.boxed(frame, t.card, t.border, 14, 2);
        let inside = frame.grow(-3);
        let art = text_of(&self.draft, "art").to_string();
        let soft = editing && self.blurred(&art);
        if !self.draft_picture.is_empty() {
            let file = self.draft_picture.clone();
            self.ui.picture(&file, inside, true, false);
        } else if !art.is_empty() {
            let file = self.art_path(&art);
            self.ui.picture(&file, inside, true, soft);
        } else {
            self.ui.centered("No picture yet", frame, 18, t.muted, false);
        }
        if self.ui.button("pic", r(204, 470, 300, 38), "Choose picture", Look::default()) {
            return self.choose_file("Choose a picture", &PICTURES, false, |a, file| {
                a.draft_picture = file;
                a.return_focus = if text_of(&a.draft, "name").is_empty() { "f:name" } else { "pic" }.into();
                Ok(())
            });
        }

        let mut y = 62;
        self.typed_row(&mut y, "name", "Name", "Name this card", "(press to type)", 60);
        self.typed_row(&mut y, "artist", "Artist", "Who drew the art?", "(not set)", 60);
        self.choice_row(&mut y, "rarity", "Rarity", "rarities");
        self.choice_row(&mut y, "element", "Element", "elements");
        self.choice_row(&mut y, "trait", "Trait", "traits");
        self.choice_row(&mut y, "nature", "Nature", "natures");
        self.typed_row(&mut y, "tags", "Tags", "Tags, separated by commas", "(none)", 120);
        self.typed_row(&mut y, "series", "Series", "Which series is this from?", "(not set)", 60);
        let state = self.state.clone();
        let all_series = series_list(&state);
        if !all_series.is_empty() && self.ui.button("f:seriespick", r(1068, y - 40, 110, 36), "Pick", look(15)) {
            let list = all_series.clone();
            self.pick("Series", all_series, 0, move |a, i| {
                a.draft["series"] = json!(list.get(i));
                Ok(())
            });
        }
        self.typed_row(&mut y, "age", "Age", "Age (a number, or empty)", "(not set)", 4);
        self.ui.text("Gender", 526, y + 8, 16, t.text, 0);
        let gender = text_of(&self.draft, "gender").to_string();
        let face = if gender.is_empty() { "Not set" } else { &gender };
        if self.ui.button("f:gender", r(630, y, 430, 36), face, look(16).left()) {
            let was = gender.clone();
            self.pick("Gender", GENDERS.map(String::from).to_vec(), 0, move |a, i| {
                if i == 3 {
                    a.ask("Type it here", &was, 30, |a, v| {
                        a.draft["gender"] = json!(v);
                        Ok(())
                    });
                } else {
                    a.draft["gender"] = json!(if i == 0 { "" } else { GENDERS[i] });
                }
                Ok(())
            });
        }
        y += 46;
        if self.ui.button("save", r(630, y, 430, 42), if editing { "Save changes" } else { "Create card" }, look(19).primary(true)) {
            let mut args = json!({"card": self.draft});
            if !self.draft_picture.is_empty() {
                args["file"] = json!(self.draft_picture);
            }
            let name = text_of(&self.draft, "name").to_string();
            if self.act("saveCard", args) {
                self.ui.forget_pictures();
                self.show("cards");
                self.say(format!("Saved {name}."));
            }
            return;
        }
        if !editing {
            return;
        }

        let state = self.state.clone();
        let Some(card) = by_id(arr(&state, "cards"), &id) else { return self.show("cards") };
        let blur = if flag(card, "blurred") { "Show the art" } else { "Blur the art" };
        if self.ui.button("blur", r(204, 514, 300, 36), blur, look(16)) {
            self.act("blurCard", json!({"id": id}));
            return;
        }
        let folders = arr(&state["folders"], "cards");
        if !folders.is_empty() {
            let options = names(folders, "name");
            let ids = names(folders, "id");
            let within = by_id(folders, text_of(card, "folder")).map_or("", |f| text_of(f, "name"));
            let card_id = id.clone();
            let list = options.clone();
            self.chooser("folderput", r(204, 556, 300, 36), "Folder", options, within, "No folder", move |a, v| {
                let folder = list.iter().position(|o| *o == v).and_then(|i| ids.get(i));
                a.act("folderPut", json!({"area": "cards", "id": card_id, "folder": folder}));
                Ok(())
            });
        }
        if self.ui.button("move", r(204, 598, 146, 36), "Move", look(16)) {
            return self.send(&id, true);
        }
        if self.ui.button("copy", r(358, 598, 146, 36), "Copy", look(16)) {
            return self.send(&id, false);
        }
        if self.ui.button("delete", r(204, 640, 300, 36), "Delete card", look(16)) {
            self.sure(format!("Delete {} and every copy you own?", text_of(card, "name")), move |a| {
                if a.act("deleteCard", json!({"id": id})) {
                    a.show("cards");
                }
                Ok(())
            });
        }
    }

    pub fn files(&mut self) {
        let title = self.file_title.clone();
        let from = self.file_from.clone();
        if self.heading(&title, true) {
            return self.show(&from);
        }
        let deep = self.file_deep;
        // the deep look is done once
        let found = if deep { self.file_found.clone() } else { self.places.list(&self.file_endings, false) };
        let pictures = self.file_endings.first() == Some(&".png");
        let (per, total) = (10, found.len() as i32);
        self.pager(found.len(), per, 670);
        let t = self.ui.theme;
        if found.is_empty() {
            let endings = self.file_endings.join(" ");
            self.ui.text(&format!("Nothing found. Put your files ({endings}) in:"), 204, 70, 18, t.muted, 0);
            let mut y = 100;
            for f in &self.places.folders {
                self.ui.text(f, 204, y, 18, t.gold, 0);
                y += 26;
            }
            self.ui.text(
                "Copy a file into one of these and it appears here. On a Steam Deck, use Desktop Mode to copy it.",
                204,
                y + 10,
                16,
                t.muted,
                1060,
            );
        }
        let start = self.page * per;
        for i in start..total.min(start + per) {
            let k = i - start;
            let file = &found[i as usize];
            let id = format!("f:{file}");
            let hit = if pictures {
                let at = r(204 + (k % 5) * 212, 62 + (k / 5) * 300, 198, 288);
                let hit = self.ui.area(&id, at, true);
                if self.ui.focused() == id {
                    self.ui.round(at.grow(4), rgb(0xffd978), 17);
                }
                self.ui.boxed(at, t.card, t.border, 14, 2);
                self.ui.picture(file, r(at.x + 3, at.y + 3, at.w - 6, 252), true, false);
                let name = self.short_or_base(file, deep);
                self.ui.text(&name, at.x + 10, at.y + 262, 14, t.text, at.w - 20);
                hit
            } else {
                self.ui.button(&id, r(204, 62 + k * 54, 900, 44), crate::files::base_name(file), look(17).left())
            };
            if hit {
                let file = file.clone();
                let done = self.file_done.clone();
                self.show(&from);
                if let Some(done) = done {
                    self.attempt(|a| done(a, file));
                }
                return;
            }
        }
    }

    /// Replaces the open game with a backup file.
    pub fn restore(&mut self, file: &str) -> Res {
        let mut got = self.js.call("restore", json!([file]))?;
        self.take_state(&mut got);
        self.ui.forget_pictures();
        self.say("Backup restored.");
        Ok(())
    }

    pub fn backup(&mut self) {
        self.heading("Backup", false);
        let t = self.ui.theme;
        let mut y = self.ui.wrapped(
            "Your game stays on this device. A backup is one file with your progress and pictures. Cartridge files are not inside it.",
            204,
            60,
            900,
            17,
            t.muted,
        ) + 4;
        y = self.ui.wrapped(KEEP_PUT, 204, y, 900, 15, t.gold) + 8;
        if self.ui.button("b:save", r(204, y, 230, 42), "Save a backup", look(17).primary(true)) {
            self.choose_format(|a, zip| {
                let file = a.fresh("waifu-life-backup", if zip { ".zip" } else { ".json" });
                let away = a.js.call("backup", json!([file]))?;
                let away = away.as_array().map_or(0, Vec::len);
                let mut text = format!("Backup saved to {file}");
                if away > 0 {
                    text += &format!(". Not in it, as their pictures were not found: {away}");
                }
                a.say(text);
                Ok(())
            });
        }
        let away = self.query("missingArt", json!([]));
        let away = away.as_array().map_or(&[][..], Vec::as_slice);
        if !away.is_empty() && self.ui.button("b:find", r(688, y, 330, 42), &format!("Find missing pictures ({})", away.len()), Look::default()) {
            let title = format!("Find {}", away[0].as_str().unwrap_or(""));
            return self.choose_file(&title, &PICTURES, true, |a, file| {
                let mut got = a.js.call("findArt", json!([file]))?;
                a.take_state(&mut got);
                a.ui.forget_pictures();
                a.say(format!("Found {}. Still missing: {}.", num(&got, "found"), num(&got, "left")));
                Ok(())
            });
        }
        if self.ui.button("b:restore", r(446, y, 230, 42), "Restore a backup", Look::default()) {
            return self.choose_file("Restore a backup", &[".json", ".zip"], false, |a, file| {
                a.sure("Replace your current game with this backup?", move |a| a.restore(&file));
                Ok(())
            });
        }
        y += 76;
        self.ui.bold("Cards only", 204, y, 20, t.text, 0);
        y = self.ui.wrapped(
            "One file with the cards you made and their pictures, for another profile, game or computer. Importing adds them to the cards already here. To export only some, choose them in the Card Maker.",
            204, y + 34, 900, 16, t.muted) + 8;
        let any = !arr(&self.state, "cards").is_empty();
        if self.ui.button("b:export", r(204, y, 230, 42), "Export all cards", look(17).enabled(any)) {
            self.export_cards(Value::Null);
        }
        if self.ui.button("b:import", r(446, y, 230, 42), "Import cards", Look::default()) {
            return self.import_cards();
        }
        y += 70;
        let text = format!("Files are written to {}", self.places.exports);
        self.ui.text(&text, 204, y, 15, t.muted, 1060);
    }
}
