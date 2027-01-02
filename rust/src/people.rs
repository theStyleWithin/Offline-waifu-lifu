//! The Swiper, your characters, parties, items and the trader.

use crate::app::{arr, by_id, num, num_or, text_of, App};
use crate::cards::names;
use crate::ui::{look, own, r, rgb, Look};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};

const KINDS: [(&str, &str); 4] = [("food", "Food"), ("gift", "Gifts"), ("combat", "Combat"), ("usable", "Usable")];

fn label(card: &Value, ch: &Value) -> String {
    format!("{} #{}", text_of(card, "name"), num_or(ch, "serial", 1))
}

fn describe(item: &Value) -> String {
    match text_of(item, "kind") {
        "food" => format!("{} \u{b7} {} XP", text_of(item, "flavor"), num(item, "xp")),
        "gift" => format!("+{} bond", num(item, "bond")),
        _ => text_of(item, "about").into(),
    }
}

fn is_pack(item: &Value) -> bool {
    matches!(text_of(item, "effect"), "pack" | "rarepack")
}

/// Which of the two filtered lists.
#[derive(Clone, Copy)]
pub enum Roster {
    Collection,
    Hotel,
}

impl App {
    pub fn swiper(&mut self) {
        self.heading("Swiper", false);
        let t = self.ui.theme;
        let state = self.state.clone();
        if arr(&state, "cards").is_empty() {
            self.ui.text("You have no cards yet. Make your first one and someone will show up here.", 204, 60, 18, t.muted, 0);
            if self.ui.button("make", r(204, 100, 200, 44), "Make a card", look(18).primary(true)) {
                self.show("cards");
            }
            return;
        }
        let met = &state["encounter"];
        if !met.is_object() {
            self.act("draw", json!({}));
            return;
        }
        let Some(card) = by_id(arr(&state, "cards"), text_of(met, "cardId")) else { return };
        let middle = 724;
        self.card_face(r(middle - 180, 56, 360, 566), card, &label(card, met), 500);
        let behind = !arr(&state, "behind").is_empty();
        let ahead = !arr(&state, "ahead").is_empty();
        if self.ui.button("prior", r(middle - 240, 300, 46, 60), "\u{25c0}", Look::default().enabled(behind)) {
            self.act("back", json!({}));
            return;
        }
        if self.ui.button("after", r(middle + 194, 300, 46, 60), "\u{25b6}", Look::default().enabled(ahead)) {
            self.act("skip", json!({}));
            return;
        }
        if self.ui.button("discard", r(middle - 280, 640, 130, 44), "Discard", look(17)) {
            self.act("resolve", json!({"choice": "discard"}));
            return;
        }
        let price = self.query("sellPrice", json!([text_of(card, "id")]));
        let sell = format!("Sell for {}", price.as_f64().unwrap_or(0.0) as i32);
        if self.ui.button("sell", r(middle - 142, 640, 170, 44), &sell, look(17)) {
            self.act("resolve", json!({"choice": "sell"}));
            return;
        }
        if self.ui.button("skip", r(middle + 36, 640, 110, 44), "Skip", look(17)) {
            self.act("skip", json!({}));
            return;
        }
        if self.ui.button("keep", r(middle + 154, 640, 126, 44), "\u{2665} Keep", look(18).primary(true)) {
            self.act("resolve", json!({"choice": "keep"}));
        }
    }

    fn filters_of(&mut self, which: Roster) -> &mut Value {
        match which {
            Roster::Collection => &mut self.filters,
            Roster::Hotel => &mut self.hotel_filters,
        }
    }

    fn filter_chooser(&mut self, which: Roster, key: &'static str, at: crate::ui::R, options: Vec<String>, blank: &str) {
        let value = text_of(self.filters_of(which), key).to_string();
        self.chooser(&format!("r:{key}"), at, "", options, &value, blank, move |a, v| {
            a.filters_of(which)[key] = json!(v);
            a.page = 0;
            Ok(())
        });
    }

    pub fn roster(&mut self, which: Roster, y: i32) {
        let mut k = 0;
        let mut at = || {
            let place = r(204 + (k % 4) * 267, y + (k / 4) * 40, 260, 34);
            k += 1;
            place
        };
        let search = text_of(self.filters_of(which), "search").to_string();
        let face = if search.is_empty() { "Search name, artist, tag or series".to_string() } else { format!("Search: {search}") };
        if self.ui.button("r:search", at(), &face, look(14).left()) {
            self.ask("Search name, artist, tag or series (empty shows all)", &search, 40, move |a, v| {
                a.filters_of(which)["search"] = json!(v);
                a.page = 0;
                Ok(())
            });
        }
        let state = self.state.clone();
        let defs = self.defs.clone();
        let (mut series, mut tags) = (BTreeSet::new(), BTreeSet::new());
        for c in arr(&state, "cards") {
            if !text_of(c, "series").is_empty() {
                series.insert(text_of(c, "series").to_string());
            }
            tags.extend(arr(c, "tags").iter().filter_map(Value::as_str).map(String::from));
        }
        let chosen = self.filters_of(which);
        if !series.contains(text_of(chosen, "series")) {
            chosen["series"] = json!("");
        }
        if !tags.contains(text_of(chosen, "tag")) {
            chosen["tag"] = json!("");
        }
        self.filter_chooser(which, "rarity", at(), names(arr(&defs, "rarities"), "name"), "Any rarity");
        self.filter_chooser(which, "element", at(), names(arr(&defs, "elements"), "name"), "Any element");
        self.filter_chooser(which, "trait", at(), names(arr(&defs, "traits"), "name"), "Any trait");
        self.filter_chooser(which, "nature", at(), names(arr(&defs, "natures"), "name"), "Any nature");
        if !series.is_empty() {
            self.filter_chooser(which, "series", at(), series.into_iter().collect(), "Any series");
        }
        if !tags.is_empty() {
            self.filter_chooser(which, "tag", at(), tags.into_iter().collect(), "Any tag");
        }
        let sort = text_of(self.filters_of(which), "sort").to_string();
        let sorts = ["my order", "newest", "oldest", "name", "rarity", "level", "bond"].map(String::from).to_vec();
        self.chooser("r:sort", at(), "Sort", sorts, &sort, "", move |a, v| {
            a.filters_of(which)["sort"] = json!(v);
            a.page = 0;
            Ok(())
        });
    }

    pub fn collection(&mut self) {
        self.heading("Collection", false);
        self.folder_bar("characters", 52);
        let t = self.ui.theme;
        let arrange = if self.arranging { "Done arranging" } else { "Arrange" };
        if self.ui.button("arrange", r(1090, 52, 180, 36), arrange, look(15).primary(self.arranging)) {
            self.arranging = !self.arranging;
            self.moving.clear();
        }
        if self.arranging {
            let hint = if self.moving.is_empty() { "Press someone to pick them up." } else { "Press where they should go." };
            self.ui.text(hint, 760, 62, 15, t.gold, 320);
        }
        self.roster(Roster::Collection, 96);
        let mut chosen = self.filters.clone();
        chosen["folder"] = json!(self.character_folder);
        let ids = self.query("collection", json!([chosen]));
        let ids = ids.as_array().map_or(&[][..], Vec::as_slice);
        let state = self.state.clone();
        let (characters, cards) = (arr(&state, "characters"), arr(&state, "cards"));
        let (per, total) = (12, ids.len() as i32);
        self.ui.text(&format!("{total} of {}", characters.len()), 204, 683, 15, t.muted, 0);
        self.pager(ids.len(), per, 670);
        if characters.is_empty() {
            let text = if cards.is_empty() {
                "No one here yet. Make or import a card first."
            } else {
                "No one here yet. Keep cards in the Swiper to see them here."
            };
            self.ui.text(text, 204, 200, 18, t.muted, 0);
        }
        let from = self.page * per;
        for i in from..total.min(from + per) {
            let k = i - from;
            let id = ids[i as usize].as_str().unwrap_or("").to_string();
            let Some(ch) = by_id(characters, &id) else { continue };
            let Some(card) = by_id(cards, text_of(ch, "cardId")) else { continue };
            let at = r(204 + (k % 6) * 178, 184 + (k / 6) * 238, 168, 228);
            let title = format!("{} \u{b7} Lv.{}", label(card, ch), num_or(ch, "level", 1));
            if !self.tile(&format!("h:{id}"), at, card, &title) {
                continue;
            }
            if !self.arranging {
                self.viewing = id;
                return self.show("character");
            }
            if self.moving.is_empty() {
                self.moving = id;
            } else {
                // The one picked up takes this one's place in your own order.
                if self.moving != id {
                    let args = json!({"area": "characters", "id": self.moving, "target": id, "sort": text_of(&self.filters, "sort")});
                    if self.act("arrange", args) {
                        self.filters["sort"] = json!("my order");
                    }
                }
                self.moving.clear();
            }
            return;
        }
    }

    pub fn character_screen(&mut self) {
        let state = self.state.clone();
        let defs = self.defs.clone();
        let found = by_id(arr(&state, "characters"), &self.viewing);
        let Some((ch, card)) = found.and_then(|ch| Some((ch, by_id(arr(&state, "cards"), text_of(ch, "cardId"))?))) else {
            return self.show("collection");
        };
        let id = text_of(ch, "id").to_string();
        let level = num_or(ch, "level", 1);
        let (max_level, max_bond) = (num_or(&defs, "maxLevel", 100), num_or(&defs, "maxBond", 100));
        if self.heading(&format!("{} \u{b7} Lv.{level}", label(card, ch)), true) {
            return self.show("collection");
        }
        let t = self.ui.theme;
        let info = self.query("character", json!([id]));
        self.card_face(r(204, 58, 250, 392), card, text_of(card, "name"), 326);
        let x = 474;
        let top = level >= max_level;
        let xp = if top { "Top level".to_string() } else { format!("XP {}/{}", num(ch, "xp"), num(&info, "need")) };
        self.ui.text(&xp, x, 58, 14, t.muted, 0);
        let part = if top { 1.0 } else { num(ch, "xp") as f64 / (num_or(&info, "need", 1) as f64).max(1.0) };
        self.ui.bar(r(x, 78, 380, 8), part, t.accent);
        self.ui.text(&format!("Bond {}/{max_bond}", num(ch, "bond")), x, 94, 14, t.muted, 0);
        self.ui.bar(r(x, 114, 380, 8), num(ch, "bond") as f64 / max_bond as f64, rgb(0xe0588f));
        let stats = arr(ch, "stats");
        for (i, name) in names(arr(&defs, "stats"), "name").iter().enumerate() {
            let value = stats.get(i).and_then(Value::as_f64).unwrap_or(0.0) as i32;
            let i = i as i32;
            self.stat_box(x + (i % 4) * 112, 134 + (i / 4) * 56, 104, &value.to_string(), name);
        }
        self.ui.text(&format!("Favorite flavor: {}", text_of(&info, "flavor")), x, 252, 16, t.text, 0);
        self.ui.text(text_of(&info, "home"), x, 276, 16, t.text, 780);
        let release = format!("Release for {} gold", num(&info, "price"));
        if self.ui.button("release", r(x, 306, 260, 36), &release, look(16)) {
            let id = id.clone();
            self.sure(format!("Release {}? This cannot be undone.", label(card, ch)), move |a| {
                if a.act("release", json!({"id": id})) {
                    a.show("collection");
                }
                Ok(())
            });
        }
        let folders = arr(&state["folders"], "characters");
        if !folders.is_empty() {
            let options = names(folders, "name");
            let ids = names(folders, "id");
            let within = by_id(folders, text_of(ch, "folder")).map_or("", |f| text_of(f, "name"));
            let who = id.clone();
            let list = options.clone();
            self.chooser("folderput", r(x + 272, 306, 260, 36), "Folder", options, within, "No folder", move |a, v| {
                let folder = list.iter().position(|o| *o == v).and_then(|i| ids.get(i));
                a.act("folderPut", json!({"area": "characters", "id": who, "folder": folder}));
                Ok(())
            });
        }
        self.ui.bold("Give something", x, 362, 20, t.text, 0);
        if self.tab == "combat" {
            self.tab = "food".into();
        }
        for (i, (kind, name)) in [KINDS[0], KINDS[1], KINDS[3]].into_iter().enumerate() {
            if self.ui.button(&format!("tab:{kind}"), r(x + 180 + i as i32 * 108, 356, 100, 34), name, look(15).primary(self.tab == kind)) {
                self.tab = kind.into();
                self.page = 0;
            }
        }
        let have: Vec<&Value> =
            arr(&defs, "items").iter().filter(|it| text_of(it, "kind") == self.tab && !is_pack(it) && self.owned(text_of(it, "id")) != 0).collect();
        if have.is_empty() {
            self.ui.text("You have none of these.", x, 404, 16, t.muted, 0);
            if self.ui.button("totrader", r(x, 434, 200, 38), "Visit the trader", Look::default()) {
                self.show("trader");
            }
            return;
        }
        let per = 10;
        self.pager(have.len(), per, 672);
        let from = self.page * per;
        for i in from..(have.len() as i32).min(from + per) {
            let k = i - from;
            let it = have[i as usize];
            let item = text_of(it, "id");
            let at = r(204 + (k % 2) * 536, 462 + (k / 2) * 40, 528, 36);
            let text = format!("{} {} \u{b7} {} \u{b7} you have {}", text_of(it, "icon"), text_of(it, "name"), describe(it), self.owned(item));
            if self.ui.button(&format!("give:{item}"), at, &text, look(15).left()) {
                self.act("useItem", json!({"itemId": item, "characterId": id}));
                return;
            }
        }
    }

    pub fn hotel(&mut self) {
        self.heading("Hotel", false);
        let t = self.ui.theme;
        let state = self.state.clone();
        let (characters, cards) = (arr(&state, "characters"), arr(&state, "cards"));
        if characters.is_empty() {
            self.ui.text("Nobody is staying yet. Keep someone from the Swiper and they will rest here.", 204, 60, 18, t.muted, 0);
            if self.ui.button("toswiper", r(204, 100, 220, 44), "Go to the Swiper", look(18).primary(true)) {
                self.show("swiper");
            }
            return;
        }
        self.roster(Roster::Hotel, 54);
        let ids = self.query("collection", json!([self.hotel_filters]));
        let ids = ids.as_array().map_or(&[][..], Vec::as_slice);
        let (per, total) = (10, ids.len() as i32);
        self.ui.text(&format!("{total} of {}", characters.len()), 204, 683, 15, t.muted, 0);
        self.pager(ids.len(), per, 670);
        let defs = self.defs.clone();
        let stat_names = names(arr(&defs, "stats"), "name");
        let from = self.page * per;
        for i in from..total.min(from + per) {
            let k = i - from;
            let id = ids[i as usize].as_str().unwrap_or("").to_string();
            let Some(ch) = by_id(characters, &id) else { continue };
            let Some(card) = by_id(cards, text_of(ch, "cardId")) else { continue };
            let at = r(204 + (k % 2) * 536, 146 + (k / 2) * 103, 528, 96);
            let key = format!("g:{id}");
            let hit = self.ui.area(&key, at, true);
            if self.ui.focused() == key {
                self.ui.round(at.grow(3), rgb(0xffd978), 13);
            }
            let color = rgb(self.rarity_color(text_of(card, "rarity")));
            self.ui.boxed(at, t.card, color, 10, 2);
            self.art(text_of(card, "art"), r(at.x + 6, at.y + 6, 72, 84), true);
            self.ui.bold(&label(card, ch), at.x + 90, at.y + 10, 17, t.text, 340);
            self.ui.bold(&format!("Lv.{}", num_or(ch, "level", 1)), at.x + 462, at.y + 10, 17, t.accent_ink, 0);
            let line: String = stat_names
                .iter()
                .zip(arr(ch, "stats"))
                .map(|(name, v)| format!("{} {}  ", name.chars().take(3).collect::<String>(), v.as_f64().unwrap_or(0.0) as i32))
                .collect();
            self.ui.text(&line, at.x + 90, at.y + 42, 13, t.muted, 430);
            let kind = format!("{} \u{b7} {} \u{b7} {}", text_of(card, "element"), text_of(card, "trait"), text_of(card, "nature"));
            self.ui.text(&kind, at.x + 90, at.y + 66, 14, t.muted, 430);
            if hit {
                self.viewing = id;
                return self.show("character");
            }
        }
    }

    pub fn party(&mut self) {
        self.heading("My Party", false);
        let info = self.query("party", json!([]));
        let t = self.ui.theme;
        let mut x = 204;
        for (name, value) in info["stats"].as_object().into_iter().flatten() {
            self.stat_box(x, 50, 126, &(value.as_f64().unwrap_or(0.0) as i32).to_string(), name);
            x += 133;
        }
        self.ui.text(
            "The active party is the one you play with. Luck finds rarer characters, Perception raises sale prices, Charisma lowers shop prices.",
            204,
            108,
            14,
            t.muted,
            1066,
        );
        let state = self.state.clone();
        let parties = arr(&state, "parties");
        let active = text_of(&state, "activeParty");
        let (per, total) = (2, parties.len() as i32);
        let most = num_or(&self.defs, "maxParties", 6);
        if self.ui.button("party:new", r(204, 672, 160, 38), "+ New party", look(16).enabled(total < most)) {
            if self.act("partyNew", json!({})) {
                self.page = total / per;
            }
            return;
        }
        self.pager(parties.len(), per, 672);
        let from = self.page * per;
        for i in from..total.min(from + per) {
            let p = &parties[i as usize];
            let pid = text_of(p, "id").to_string();
            let name = text_of(p, "name").to_string();
            let mine = pid == active;
            let y = 132 + (i - from) * 268;
            self.ui.boxed(r(200, y, 1072, 260), t.panel, if mine { t.accent } else { t.line }, 12, if mine { 2 } else { 1 });
            if self.ui.button(&format!("pn:{pid}"), r(212, y + 8, 260, 34), &name, look(16).left()) {
                let id = pid.clone();
                self.ask("Name this party", &name, 40, move |a, v| {
                    a.act("partyName", json!({"id": id, "name": v}));
                    Ok(())
                });
            }
            if mine {
                self.ui.bold("Active", 488, y + 16, 16, t.accent_ink, 0);
            } else {
                if self.ui.button(&format!("pa:{pid}"), r(484, y + 8, 130, 34), "Make active", look(15).primary(true)) {
                    self.act("partyActivate", json!({"id": pid}));
                    return;
                }
                if self.ui.button(&format!("pd:{pid}"), r(622, y + 8, 100, 34), "Delete", look(15)) {
                    let id = pid.clone();
                    self.sure(format!("Delete {name}? Your characters stay in your collection."), move |a| {
                        a.act("partyDelete", json!({"id": id}));
                        Ok(())
                    });
                }
            }
            if self.ui.button(&format!("pu:{pid}"), r(1150, y + 8, 52, 34), "\u{25b2}", look(14).enabled(i > 0)) {
                self.act("partyMove", json!({"id": pid, "to": i - 1}));
                return;
            }
            if self.ui.button(&format!("pw:{pid}"), r(1208, y + 8, 52, 34), "\u{25bc}", look(14).enabled(i < total - 1)) {
                self.act("partyMove", json!({"id": pid, "to": i + 1}));
                return;
            }
            for (s, slot) in arr(&info["slots"], &pid).iter().take(6).enumerate() {
                let at = r(212 + s as i32 * 176, y + 50, 168, 202);
                let who = slot.as_str().unwrap_or("").to_string();
                let ch = by_id(arr(&state, "characters"), &who);
                let card = ch.and_then(|ch| by_id(arr(&state, "cards"), text_of(ch, "cardId")));
                let key = format!("slot:{pid}:{s}");
                let hit = match (ch, card) {
                    (Some(ch), Some(card)) => {
                        let title = format!("{} \u{b7} Lv.{}", text_of(card, "name"), num_or(ch, "level", 1));
                        self.tile(&key, at, card, &title)
                    }
                    _ => self.ui.button(&key, at, &format!("Slot {}: empty", s + 1), look(15)),
                };
                if !hit {
                    continue;
                }
                self.fill_slot(pid, &name, s as i32, who, card.map(|c| text_of(c, "name").to_string()));
                return;
            }
        }
    }

    /// The list of who may stand in a party slot.
    fn fill_slot(&mut self, party: String, party_name: &str, slot: i32, who: String, there: Option<String>) {
        // Everyone's name, only now that a list of them is wanted, and looked up by id: searching
        // the lists for each of them on every frame froze a large collection.
        let state = self.state.clone();
        let people: HashMap<&str, &Value> = arr(&state, "characters").iter().map(|x| (text_of(x, "id"), x)).collect();
        let cards: HashMap<&str, &Value> = arr(&state, "cards").iter().map(|x| (text_of(x, "id"), x)).collect();
        let (mut ids, mut listed) = (Vec::new(), Vec::new());
        let sorted = self.query("collection", json!([{"sort": "name"}]));
        for id in sorted.as_array().into_iter().flatten().filter_map(Value::as_str) {
            let Some(person) = people.get(id) else { continue };
            if let Some(theirs) = cards.get(text_of(person, "cardId")) {
                ids.push(id.to_string());
                listed.push(own(&label(theirs, person)));
            }
        }
        let mut options = vec!["Empty this slot".to_string()];
        let filled = there.is_some();
        let mut extra = 1;
        if let Some(name) = there {
            options.push(format!("Open {name}"));
            options.extend((0..6).filter(|t| *t != slot).map(|t| format!("Swap with slot {}", t + 1)));
            extra = options.len();
        }
        options.extend(listed.iter().map(|s| s.trim_start_matches('\u{1}').to_string()));
        self.pick(format!("{party_name}, slot {}", slot + 1), options, -1, move |a, o| {
            if o == 0 {
                a.act("setParty", json!({"party": party, "slot": slot, "characterId": null}));
            } else if filled && o == 1 {
                a.viewing = who;
                a.show("character");
            } else if filled && o < extra {
                let mut other = o as i32 - 2;
                if other >= slot {
                    other += 1;
                }
                a.act("partySwap", json!({"id": party, "from": slot, "to": other}));
            } else {
                a.act("setParty", json!({"party": party, "slot": slot, "characterId": ids.get(o - extra)}));
            }
            Ok(())
        });
    }

    fn item_tabs(&mut self) {
        for (i, (kind, name)) in KINDS.into_iter().enumerate() {
            if self.ui.button(&format!("tab:{kind}"), r(204 + i as i32 * 118, 54, 110, 36), name, look(16).primary(self.tab == kind)) {
                self.tab = kind.into();
                self.page = 0;
            }
        }
    }

    pub fn items(&mut self) {
        self.heading("Items", false);
        self.item_tabs();
        let t = self.ui.theme;
        let hint = match self.tab.as_str() {
            "usable" => "Packs open here. Use everything else from a character's page.",
            "combat" => "Use these during a fight.",
            _ => "Open a character from your collection to use these.",
        };
        self.ui.text(hint, 204, 102, 16, t.muted, 0);
        let defs = self.defs.clone();
        let have: Vec<&Value> =
            arr(&defs, "items").iter().filter(|it| text_of(it, "kind") == self.tab && self.owned(text_of(it, "id")) != 0).collect();
        if have.is_empty() {
            self.ui.text("Nothing here yet.", 204, 140, 18, t.muted, 0);
        }
        let per = 14;
        self.pager(have.len(), per, 670);
        let from = self.page * per;
        for i in from..(have.len() as i32).min(from + per) {
            let k = i - from;
            let it = have[i as usize];
            let at = r(204 + (k % 2) * 536, 136 + (k / 2) * 74, 528, 66);
            let id = text_of(it, "id");
            self.ui.round(at, t.card, 10);
            self.ui.text(text_of(it, "icon"), at.x + 12, at.y + 16, 30, t.text, 0);
            self.ui.bold(text_of(it, "name"), at.x + 62, at.y + 11, 17, t.text, 340);
            let line = format!("{} \u{b7} you have {}", describe(it), self.owned(id));
            self.ui.text(&line, at.x + 62, at.y + 39, 14, t.muted, if is_pack(it) { 340 } else { 450 });
            if is_pack(it) && self.ui.button(&format!("open:{id}"), r(at.x + 410, at.y + 14, 104, 38), "Open", look(16).primary(true)) {
                self.act("useItem", json!({"itemId": id}));
                return;
            }
        }
    }

    pub fn trader(&mut self) {
        self.heading("Trader", false);
        self.item_tabs();
        let t = self.ui.theme;
        self.ui.text("Gold only comes from playing. Five items are 35% off each day, and nothing runs out.", 690, 63, 15, t.muted, 580);
        let shop = self.query("shop", json!([]));
        let deals = arr(&shop, "deals");
        let deal = |it: &Value| deals.iter().any(|d| d.as_str() == Some(text_of(it, "id")));
        let defs = self.defs.clone();
        let mut stock: Vec<&Value> = arr(&defs, "items").iter().filter(|it| text_of(it, "kind") == self.tab).collect();
        stock.sort_by_key(|it| !deal(it));
        let (per, gold) = (14, num(&self.state, "gold"));
        self.pager(stock.len(), per, 670);
        let from = self.page * per;
        for i in from..(stock.len() as i32).min(from + per) {
            let k = i - from;
            let it = stock[i as usize];
            let id = text_of(it, "id");
            let price = num(&shop["prices"], id);
            let at = r(204 + (k % 2) * 536, 100 + (k / 2) * 80, 528, 74);
            let today = deal(it);
            self.ui.boxed(at, t.card, if today { t.gold } else { t.card }, 10, 2);
            self.ui.text(text_of(it, "icon"), at.x + 10, at.y + 20, 28, t.text, 0);
            self.ui.bold(text_of(it, "name"), at.x + 54, at.y + 8, 16, t.text, 250);
            self.ui.text(&describe(it), at.x + 54, at.y + 31, 13, t.muted, 260);
            let have = format!("{}you have {}", if today { "Today's deal \u{b7} " } else { "" }, self.owned(id));
            self.ui.text(&have, at.x + 54, at.y + 51, 13, if today { t.gold } else { t.muted }, 260);
            for (q, n) in [1, 10].into_iter().enumerate() {
                let face = format!("{n} \u{b7} {}g", price * n);
                if self.ui.button(
                    &format!("buy{n}:{id}"),
                    r(at.x + 320 + q as i32 * 102, at.y + 17, 96, 40),
                    &face,
                    look(14).enabled(gold >= price * n),
                ) {
                    if self.act("buy", json!({"itemId": id, "quantity": n})) {
                        self.say(format!("Bought {n} {}.", text_of(it, "name")));
                    }
                    return;
                }
            }
        }
    }
}
