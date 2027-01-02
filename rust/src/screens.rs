//! The frame around every screen: the side menu, the first screen and the settings.

use crate::app::{flag, num, text_of, App, Res, VERSION};
use crate::ui::{look, r, Look, Theme, COLORS, H, W};
use serde_json::{json, Value};

/// The desktop game's side menu.
const MENU: [(&str, &str); 15] = [
    ("swiper", "Swiper"),
    ("party", "My Party"),
    ("collection", "Collection"),
    ("items", "Items"),
    ("trader", "Trader"),
    ("town", "Town"),
    ("story", "Story"),
    ("vn", "Visual Novel"),
    ("hotel", "Hotel"),
    ("games", "Games"),
    ("battle", "Battle"),
    ("quests", "Quests"),
    ("wheels", "Prize Wheels"),
    ("cards", "Card Maker"),
    ("backup", "Backup"),
];

/// The menu in this player's order.
fn menu(state: &Value) -> Vec<(&'static str, &'static str)> {
    let mine = crate::app::arr(state, "menu").iter().filter_map(Value::as_str);
    let mut out: Vec<(&str, &str)> = Vec::new();
    for view in mine.chain(MENU.iter().map(|e| e.0)) {
        if let Some(e) = MENU.iter().find(|e| e.0 == view) {
            if !out.contains(e) {
                out.push(*e);
            }
        }
    }
    out
}

/// Steam's full screen interface (Game Mode on a Deck) has no use for a window.
fn game_mode() -> bool {
    std::env::var("SteamGamepadUI").is_ok_and(|v| v == "1")
}

impl App {
    /// The menu entry a screen belongs under.
    fn section(&self) -> String {
        match self.view.as_str() {
            "character" => "collection",
            "edit" => "cards",
            "files" if self.file_from == "edit" => "cards",
            "files" => &self.file_from,
            v => v,
        }
        .to_string()
    }

    pub fn apply_settings(&mut self, s: &Value) {
        self.ui.theme = Theme::new(s.get("color").and_then(Value::as_str).unwrap_or("purple"), text_of(s, "mode") == "light");
        let full = if flag(s, "fullscreen") || game_mode() { sdl2::video::FullscreenType::Desktop } else { sdl2::video::FullscreenType::Off };
        let _ = self.ui.canvas.window_mut().set_fullscreen(full);
    }

    fn sidebar(&mut self) {
        let t = self.ui.theme;
        self.ui.fill(r(0, 0, 184, H), t.panel);
        self.ui.bold("Offline Waifu Life", 12, 8, 17, t.accent_ink, 168);
        let state = self.state.clone();
        let mut y = 34;
        let section = self.section();
        for (view, label) in menu(&state) {
            if self.ui.button(&format!("nav:{view}"), r(10, y, 164, 31), label, look(16).primary(section == view).left()) {
                return self.show(view);
            }
            y += 35;
        }
        let guest = flag(&self.profile, "guest");
        let who = if guest { "Guest (not saved)".to_string() } else { text_of(&self.profile, "name").to_string() };
        self.ui.text(&who, 12, 562, 14, t.muted, 160);
        self.ui.bold(&format!("{} gold", num(&state, "gold")), 12, 580, 15, t.gold, 160);
        if self.ui.button("nav:save", r(10, 606, 164, 30), "Save game", look(15).left()) {
            if !guest {
                self.attempt(|a| {
                    a.js.call("save", json!([]))?;
                    a.say(format!("Game saved for {}. You will start here next time.", text_of(&a.profile, "name")));
                    Ok(())
                });
            } else {
                self.ask("Save this guest game as a profile", "", 30, |a, name| {
                    a.open("keepGuest", json!([name]))?;
                    a.say(format!("Saved. {} is now a profile.", text_of(&a.profile, "name")));
                    Ok(())
                });
            }
        }
        if self.ui.button("nav:switch", r(10, 644, 164, 30), "Switch profile", look(15).left()) {
            if guest && !crate::app::arr(&state, "cards").is_empty() {
                self.sure("Leave the guest game? It will be thrown away.", |a| {
                    a.leave();
                    Ok(())
                });
            } else {
                self.leave();
            }
            return;
        }
        if self.ui.button("nav:settings", r(10, 682, 164, 30), "Settings", look(15).primary(self.view == "settings").left()) {
            if self.view != "settings" {
                self.settings_from = self.section();
            }
            self.show("settings");
        }
    }

    /// L and R go through the menu.
    fn turn(&mut self, by: i32) {
        let order = menu(&self.state);
        let section = self.section();
        if let Some(i) = order.iter().position(|e| e.0 == section) {
            let to = order[(i as i32 + by).rem_euclid(order.len() as i32) as usize].0;
            self.show(to);
            self.ui.focus(&format!("nav:{to}"));
        }
    }

    fn start_screen(&mut self) {
        let t = self.ui.theme;
        self.ui.bold("Who is playing?", 380, 40, 28, t.text, 0);
        let all = self.query("profiles", json!([]));
        let shown: Vec<&Value> = all.as_array().into_iter().flatten().filter(|p| !flag(p, "hidden")).collect();
        self.pager(shown.len(), 5, 628);
        let mut y = 96;
        let from = self.page * 5;
        for i in from..(shown.len() as i32).min(from + 5) {
            let p = shown[i as usize];
            let id = text_of(p, "id").to_string();
            let name = text_of(p, "name").to_string();
            self.ui.round(r(280, y, 720, 66), t.card, 12);
            self.ui.bold(&name, 298, y + 12, 19, t.text, 225);
            if let Some(when) = p.get("lastPlayed").and_then(Value::as_f64).filter(|w| *w >= 1000.0) {
                let text = format!("Last played {}", self.js.local_time(when));
                self.ui.text(&text, 298, y + 40, 13, t.muted, 225);
            }
            if self.ui.button(&format!("p:{id}"), r(534, y + 14, 134, 38), "Continue", look(17).primary(i == 0)) {
                self.attempt(|a| a.open("openProfile", json!([id])));
                return;
            }
            if self.ui.button(&format!("hide:{id}"), r(674, y + 14, 74, 38), "Hide", look(15)) {
                self.attempt(|a| {
                    a.js.call("setHidden", json!([id, true]))?;
                    a.changed();
                    a.say(format!("{name} is hidden. You can bring the profile back in Settings."));
                    Ok(())
                });
                return;
            }
            if self.ui.button(&format!("away:{id}"), r(754, y + 14, 140, 38), "Eject profile", look(15)) {
                let question = format!(
                    "Eject the profile \"{name}\"? All of it, cards and pictures too, is saved to one file of yours and then leaves the game. Cartridge files are not inside it.\n{}",
                    crate::app::KEEP_PUT
                );
                let (id, name) = (id.clone(), name.clone());
                self.sure(question, move |a| {
                    a.choose_format(move |a, zip| {
                        a.attempt(|a| {
                            let file = a.fresh(&name, if zip { ".zip" } else { ".owlprofile" });
                            let kept = a.js.call("ejectProfile", json!([id, file]))?.as_i64().unwrap_or(0) > 0;
                            let mut text = format!("Ejected to {file}. Keep that file.");
                            if kept {
                                text += "\nThe damaged save was kept beside it.";
                            }
                            a.say(text);
                            Ok(())
                        });
                        a.changed();
                        Ok(())
                    });
                    Ok(())
                });
            }
            if self.ui.button(&format!("x:{id}"), r(900, y + 14, 76, 38), "Delete", look(15)) {
                let id = id.clone();
                self.sure(format!("Delete the profile \"{name}\" with all its cards, pictures and progress? This cannot be undone."), move |a| {
                    a.js.call("deleteProfile", json!([id]))?;
                    a.changed();
                    Ok(())
                });
            }
            y += 76;
        }
        if self.ui.button("new", r(380, y + 6, 520, 44), "Create profile", look(20).primary(true)) {
            self.ask("Name the profile", "", 30, |a, name| a.open("createProfile", json!([name])));
        }
        if self.ui.button("guest", r(380, y + 58, 520, 40), "Play as guest", Look::default()) {
            self.attempt(|a| a.open("guest", json!([])));
            return;
        }
        self.ui.centered(
            "A guest game is thrown away when you leave, unless you save it as a profile.",
            r(280, y + 102, 720, 24),
            14,
            t.muted,
            false,
        );
        if self.ui.button("bring", r(390, 660, 250, 40), "Bring back a profile", Look::default()) {
            return self.choose_file("Bring back a profile", &[".owlprofile", ".zip"], false, |a, file| {
                let name = a.js.call("bringBackProfile", json!([file]))?;
                a.changed();
                a.say(format!("Brought back {}.", name.as_str().unwrap_or("")));
                Ok(())
            });
        }
        if self.ui.button("restore", r(170, 660, 210, 40), "Restore a backup", Look::default()) {
            return self.choose_file("Restore a backup", &[".json", ".zip"], false, |a, file| {
                a.ask("Name the profile for this backup", "", 30, move |a, name| {
                    a.open("createProfile", json!([name]))?;
                    let made = text_of(&a.profile, "id").to_string();
                    if !a.attempt(|a| a.restore(&file)) {
                        a.leave();
                        a.attempt(|a| a.js.call("deleteProfile", json!([made])).map(drop));
                        a.changed();
                    }
                    Ok(())
                });
                Ok(())
            });
        }
        if self.ui.button("quit", r(20, 660, 140, 40), "Quit", Look::default()) {
            self.running = false;
        }
        // Drawn last, so the cursor starts on a profile.
        if self.ui.button("settings", r(1130, 20, 130, 40), "Settings", Look::default()) {
            self.show("settings");
        }
    }

    fn change_settings(&mut self, next: Value) -> Res {
        let saved = self.js.call("setSettings", json!([next]))?;
        self.changed();
        self.apply_settings(&saved);
        Ok(())
    }

    fn settings(&mut self) {
        let x = if self.playing { 204 } else { 240 };
        self.heading("Settings", false);
        let now = self.query("settings", json!([]));
        let t = self.ui.theme;
        let mut y = 60;
        let light = text_of(&now, "mode") == "light";
        let face = format!("Background: {}", if light { "Light" } else { "Dark" });
        if self.ui.button("set:mode", r(x, y, 250, 40), &face, look(16).left()) {
            let mut next = (*now).clone();
            next["mode"] = json!(if light { "dark" } else { "light" });
            self.attempt(|a| a.change_settings(next));
        }
        let color = now.get("color").and_then(Value::as_str).unwrap_or("purple").to_string();
        if self.ui.button("set:color", r(x + 262, y, 250, 40), &format!("Colour: {color}"), look(16).left()) {
            let current = COLORS.iter().position(|c| *c == color).unwrap_or(COLORS.len()) as i32;
            let now = now.clone();
            self.pick("Colour", COLORS.map(String::from).to_vec(), current, move |a, i| {
                let mut next = (*now).clone();
                next["color"] = json!(COLORS.get(i));
                a.change_settings(next)
            });
        }
        y += 52;
        let spin = format!("Spin the prize wheels: {}", if flag(&now, "animations") { "Yes" } else { "No" });
        if self.ui.button("set:spin", r(x, y, 250, 40), &spin, look(15).left()) {
            let mut next = (*now).clone();
            next["animations"] = json!(!flag(&now, "animations"));
            self.attempt(|a| a.change_settings(next));
        }
        let full = format!("Full screen: {}", if flag(&now, "fullscreen") || game_mode() { "Yes" } else { "No" });
        if self.ui.button("set:full", r(x + 262, y, 250, 40), &full, look(16).enabled(!game_mode()).left()) {
            let mut next = (*now).clone();
            next["fullscreen"] = json!(!flag(&now, "fullscreen"));
            self.attempt(|a| a.change_settings(next));
        }
        let (codes, names): (Vec<String>, Vec<String>) = self.ui.i18n.languages().into_iter().unzip();
        let current = codes.iter().position(|c| c == self.ui.i18n.current()).unwrap_or(0);
        if self.ui.button("set:lang", r(x + 524, y - 52, 300, 40), &format!("Language: {}", names[current]), look(16).left()) {
            self.pick("Language", names, current as i32, move |a, i| {
                if let Some(code) = codes.get(i) {
                    a.ui.i18n.choose(code);
                    a.names_stale = true;
                }
                Ok(())
            });
        }
        y += 62;
        if self.playing {
            self.ui.text("Menu order: press an entry to move it up.", x, y, 16, t.muted, 0);
            y += 28;
            let state = self.state.clone();
            let order = menu(&state);
            for (i, (view, label)) in order.iter().enumerate() {
                let at = r(x + (i as i32 % 5) * 176, y + (i as i32 / 5) * 40, 168, 34);
                let key = format!("order:{view}");
                if self.ui.button(&key, at, label, look(15).enabled(i > 0).left()) {
                    let mut views: Vec<&str> = order.iter().map(|e| e.0).collect();
                    views.swap(i, i - 1);
                    self.act("menuArrange", json!({"order": views}));
                    self.ui.focus(&key);
                    return;
                }
            }
            y += 132;
        }
        self.ui.bold("Hidden users", x, y, 18, t.text, 0);
        y += 30;
        let mut hidden = 0;
        let profiles = self.query("profiles", json!([]));
        for p in profiles.as_array().into_iter().flatten() {
            if !flag(p, "hidden") {
                continue;
            }
            let id = text_of(p, "id").to_string();
            let soft = flag(p, "blurred");
            if y > 620 {
                break;
            }
            // A blurred name is not shown until asked for.
            let name = if soft { "\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}" } else { text_of(p, "name") };
            self.ui.bold(name, x, y + 10, 17, t.text, 220);
            if self.ui.button(&format!("open:{id}"), r(x + 232, y, 100, 36), "Open", look(15).primary(true)) {
                self.attempt(|a| {
                    if a.playing {
                        a.leave();
                    }
                    a.open("openProfile", json!([id]))
                });
                return;
            }
            if self.ui.button(&format!("blur:{id}"), r(x + 342, y, 130, 36), if soft { "Show name" } else { "Blur name" }, look(15)) {
                self.attempt(|a| a.js.call("setBlurred", json!([id, !soft])).map(drop));
                self.changed();
                return;
            }
            if self.ui.button(&format!("unhide:{id}"), r(x + 482, y, 110, 36), "Unhide", look(15)) {
                self.attempt(|a| a.js.call("setHidden", json!([id, false])).map(drop));
                self.changed();
                return;
            }
            y += 42;
            hidden += 1;
        }
        if hidden == 0 {
            self.ui.text("Nobody is hidden. Use Hide on the first screen.", x, y, 15, t.muted, 0);
        }
        self.ui.text(&format!("Offline Waifu Life {VERSION} (native) \u{b7} REE Open Source License 2.0"), x, 660, 14, t.muted, 0);
        let kept = format!("Your profiles are kept in {}", self.places.data);
        self.ui.text(&kept, x, 682, 14, t.muted, 900);
        if self.ui.button("set:back", r(1140, 660, 120, 40), "Back", look(18).primary(true)) || self.back() {
            let to = if self.playing { self.settings_from.clone() } else { "start".into() };
            self.show(&to);
        }
    }

    pub fn draw(&mut self) {
        if self.names_stale {
            let profiles = self.query("profiles", json!([]));
            self.ui.i18n.forget();
            self.ui.i18n.protect(&self.state);
            self.ui.i18n.protect(&profiles);
            self.names_stale = false;
        }
        let t = self.ui.theme;
        self.ui.fill(r(0, 0, W, H), t.bg);
        let modal = self.modal();
        // While a question, a list or the keyboard is up, the screen behind it is not drawn,
        // so nothing on it can be pressed.
        let screen = if modal { format!("{}?{}{}", self.view, self.pick_title, self.confirm_text) } else { self.view.clone() };
        let input = self.ui.input;
        self.ui.begin(input, &screen);
        if !modal && !self.return_focus.is_empty() {
            let to = std::mem::take(&mut self.return_focus);
            self.ui.focus(&to);
        }
        if modal {
            self.overlay();
        } else {
            let now = self.view.clone();
            self.back_used = false;
            match now.as_str() {
                "start" => self.start_screen(),
                "settings" => self.settings(),
                "cards" => self.cards(),
                "edit" => self.edit(),
                "files" => self.files(),
                "backup" => self.backup(),
                "swiper" => self.swiper(),
                "collection" => self.collection(),
                "character" => self.character_screen(),
                "hotel" => self.hotel(),
                "party" => self.party(),
                "items" => self.items(),
                "trader" => self.trader(),
                "town" => self.town(),
                "battle" => self.battle(),
                "quests" => self.quests(),
                "wheels" => self.wheels(),
                "games" => self.games(),
                "story" => self.story(),
                "vn" => self.vn(),
                _ => {}
            }
            // A story being read has the whole screen.
            if self.playing && self.view != "start" && !self.vn_playing() {
                // B on a main screen goes to the menu.
                if !self.back_used && self.back() && self.view == now && self.view == self.section() {
                    let to = format!("nav:{}", self.view);
                    self.ui.focus(&to);
                }
                self.sidebar();
                // Turning the page must not throw away a card that has not been saved.
                let on_card = self.view == "edit" || (self.view == "files" && self.file_from == "edit");
                // During a match the shoulder buttons are the game's.
                if (self.ui.input.prev || self.ui.input.next) && !(self.view == "games" && self.in_match()) {
                    if on_card && (self.draft != self.draft_opened || !self.draft_picture.is_empty()) {
                        let back = self.ui.pads.name(crate::pad::Button::Back);
                        self.say(format!("This card is not saved. Save it, or press {back} to leave it, before changing page."));
                    } else {
                        self.turn(if self.ui.input.next { 1 } else { -1 });
                    }
                }
            }
        }
        if self.message_showing() {
            let message = self.message.clone();
            let lines = self.ui.text_width(&message, 16) / 900 + 1;
            let h = 18 + lines * 22;
            let y = if modal || self.view == "start" { 4 } else { H - h - 4 };
            self.ui.boxed(r(280, y, 930, h), t.notice, t.border, 10, 1);
            self.ui.wrapped(&message, 294, y + 10, 904, 16, t.text);
        }
        self.ui.end();
    }
}
