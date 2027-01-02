//! The town, the farm, Free Build, homes and the people living in them.

use crate::app::{arr, by_id, flag, hex_color_or, num, num_or, plus, text_of, App};
use crate::ui::{look, r, rgb, rgba, Look, R};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

struct Walker {
    from: (i32, i32),
    to: (i32, i32),
    since: u64,
}

pub struct Town {
    sim: String,
    tab: String,
    free_map: String,
    brush: String,
    crop: String,
    piece: String,
    back_to: Option<i32>, // the plot to choose again, out of a home
    plot: i32,
    inside: i32,
    room: i32,
    phase: i32,
    free_day: i32,
    panel_page: usize,
    pub watching: bool,
    pub walking: bool,
    want_panel: bool,
    pub watched_at: u64,
    walkers: HashMap<String, Walker>,
}

impl Default for Town {
    fn default() -> Town {
        Town {
            sim: "town".into(),
            tab: "map".into(),
            free_map: "town".into(),
            brush: "look".into(),
            crop: "lemon".into(),
            piece: "bed".into(),
            back_to: None,
            plot: -1,
            inside: -1,
            room: 0,
            phase: 1,
            free_day: 1,
            panel_page: 0,
            watching: false,
            walking: false,
            want_panel: false,
            watched_at: 0,
            walkers: HashMap::new(),
        }
    }
}

const SIZE: i32 = 12;
const MAP_X: i32 = 204;
const MAP_W: i32 = 790;
const MAP_H: i32 = 484;
const PANEL_X: i32 = 1004;
const PANEL_W: i32 = 266;
const SCALE: f32 = 1.02;
const TIMES: [&str; 4] = ["Morning", "Day", "Evening", "Night"];

/// The top corner of a plot on the screen.
fn corner(i: i32, map_y: i32) -> (i32, i32) {
    let (row, column) = (i / SIZE, i % SIZE);
    (MAP_X + 3 + (((column - row) * 32 + SIZE * 32) as f32 * SCALE) as i32, map_y + 24 + (((column + row) * 16 + 40) as f32 * SCALE) as i32)
}

type Go = Box<dyn FnOnce(&mut App)>;

/// A line in the side panel: a button when it has an id, plain words when not.
struct Row {
    id: String,
    label: String,
    detail: String,
    enabled: bool,
    primary: bool,
    go: Option<Go>,
}

fn words(label: impl Into<String>, detail: impl Into<String>) -> Row {
    Row { id: String::new(), label: label.into(), detail: detail.into(), enabled: true, primary: false, go: None }
}

fn choice(id: impl Into<String>, label: impl Into<String>, detail: impl Into<String>, go: impl FnOnce(&mut App) + 'static) -> Row {
    Row { id: id.into(), label: label.into(), detail: detail.into(), enabled: true, primary: false, go: Some(Box::new(go)) }
}

impl Row {
    fn enabled(mut self, yes: bool) -> Row {
        self.enabled = yes;
        self
    }
    fn primary(mut self, yes: bool) -> Row {
        self.primary = yes;
        self
    }
}

fn entries(v: &Value) -> impl Iterator<Item = (&String, &Value)> {
    v.as_object().into_iter().flat_map(Map::iter)
}

impl App {
    /// Lines of small text under one another, a page at a time, in a box.
    fn panel_rows(&mut self, all: Vec<Row>, area: R) {
        let t = self.ui.theme;
        let wide = area.w - 20;
        let mut heights = Vec::with_capacity(all.len());
        for row in &all {
            let detail = if row.detail.is_empty() { 0 } else { (self.ui.text_width(&row.detail, 14) / wide + 1) * 20 };
            heights.push(if row.id.is_empty() { (self.ui.text_width(&row.label, 14) / wide + 1) * 20 + 6 + detail } else { 36 + detail + 4 });
        }
        let mut starts = vec![0];
        let mut used = 0;
        for (i, h) in heights.iter().enumerate() {
            if used != 0 && used + h > area.h - 44 {
                starts.push(i);
                used = 0;
            }
            used += h;
        }
        let pages = starts.len();
        self.town.panel_page = self.town.panel_page.min(pages - 1);
        let from = starts[self.town.panel_page];
        let end = starts.get(self.town.panel_page + 1).copied().unwrap_or(all.len());
        let mut y = area.y;
        for row in all.into_iter().take(end).skip(from) {
            if row.id.is_empty() {
                y = self.ui.wrapped(&row.label, area.x, y, area.w, 14, t.text) + 2;
                if !row.detail.is_empty() {
                    y = self.ui.wrapped(&row.detail, area.x, y, area.w, 13, t.muted);
                }
                y += 4;
                continue;
            }
            // After a choice on the map the cursor goes to the first thing that can be done.
            if self.town.want_panel && row.enabled && !crate::ui::acts(&row.id) {
                self.ui.focus(&row.id);
                self.town.want_panel = false;
            }
            if self.ui.button(&row.id, r(area.x, y, area.w, 34), &row.label, look(14).enabled(row.enabled).primary(row.primary).left()) {
                if let Some(go) = row.go {
                    go(self);
                    return;
                }
            }
            y += 36;
            if !row.detail.is_empty() {
                y = self.ui.wrapped(&row.detail, area.x + 4, y, area.w - 4, 13, t.muted);
            }
            y += 4;
        }
        if pages > 1 {
            let at = area.y + area.h - 34;
            let page = self.town.panel_page;
            if self.ui.button("rows:prev", r(area.x, at, 74, 32), "\u{25c0}", look(14).enabled(page > 0)) {
                self.town.panel_page -= 1;
            }
            let label = format!("{} / {pages}", self.town.panel_page + 1);
            self.ui.centered(&label, r(area.x + 78, at, area.w - 156, 32), 14, t.muted, false);
            if self.ui.button("rows:next", r(area.x + area.w - 74, at, 74, 32), "\u{25b6}", look(14).enabled(page < pages - 1)) {
                self.town.panel_page += 1;
            }
        }
        self.town.want_panel = false;
    }

    /// The Morning to Night and Watch buttons with what everyone is doing.
    fn watch_button(&mut self, at: R) {
        let label = if self.town.watching { "Stop watching" } else { "\u{25b6} Watch the day" };
        if self.ui.button("watch", at, label, look(14).primary(self.town.watching)) {
            self.town.watching = !self.town.watching;
            self.town.watched_at = self.ticks();
        }
    }

    /// Who is out and about.
    fn people_rows(&mut self, life: &[Value], map_y: i32, out: &mut Vec<Row>) {
        if life.is_empty() {
            return;
        }
        for (i, name) in TIMES.iter().enumerate() {
            let on = self.town.phase == i as i32;
            if self.ui.button(&format!("time:{i}"), r(PANEL_X + 8 + i as i32 * 63, map_y + 10, 60, 30), name, look(12).primary(on)) {
                self.town.phase = i as i32;
            }
        }
        self.watch_button(r(PANEL_X + 8, map_y + 44, PANEL_W - 16, 32));
        for line in life {
            out.push(words(format!("{} {}.", text_of(line, "name"), text_of(line, "text")), ""));
        }
    }

    /// Who lives in a home.
    fn resident_rows(&mut self, key: &str, which: &str, free: bool, room: i32, out: &mut Vec<Row>) {
        let at = self.town.plot;
        let who = self.query("residents", json!([key, at]));
        if !who.is_object() {
            return;
        }
        out.push(
            choice("home:inside", "Go inside", "", move |a| {
                a.town.inside = at;
                a.town.room = 0;
                a.town.panel_page = 0;
            })
            .primary(true),
        );
        let living = arr(&who, "living");
        out.push(words(format!("{} of {room} living here", living.len()), ""));
        for c in living {
            let (id, name) = (text_of(c, "id").to_string(), text_of(c, "name").to_string());
            let see = id.clone();
            out.push(choice(format!("see:{id}"), name.clone(), "", move |a| {
                a.viewing = see;
                a.show("character");
            }));
            let (gone, map) = (id.clone(), which.to_string());
            out.push(choice(format!("out:{id}"), format!("Move {name} out"), "", move |a| {
                a.act(if free { "freeMoveOut" } else { "moveOut" }, json!({"map": map, "characterId": gone}));
            }));
            if which == "farm" && !free {
                let works = flag(c, "works");
                let label = format!("{}{name} works the fields", if works { "\u{2713} " } else { "" });
                let hand = id.clone();
                out.push(
                    choice(format!("work:{id}"), label, "", move |a| {
                        a.act("farmWork", json!({"characterId": hand, "working": !works}));
                    })
                    .primary(works),
                );
            }
        }
        if living.len() as i32 >= room {
            return;
        }
        let mut names = Vec::new();
        let mut ids = Vec::new();
        for c in arr(&who, "others") {
            names.push(text_of(c, "name").to_string());
            ids.push(text_of(c, "id").to_string());
        }
        if ids.is_empty() {
            let none = arr(&self.state, "characters").is_empty();
            out.push(words(if none { "Keep someone from the Swiper to move them in." } else { "Everyone you have is already here." }, ""));
            return;
        }
        let map = which.to_string();
        out.push(
            choice("movein", "Move someone in...", "", move |a| {
                a.pick("Who moves in?", names, -1, move |a, i| {
                    if let Some(id) = ids.get(i) {
                        a.act(if free { "freeMoveIn" } else { "moveIn" }, json!({"map": map, "index": at, "characterId": id}));
                    }
                    Ok(())
                });
            })
            .primary(true),
        );
    }

    fn set_sim(&mut self, next: &str) {
        let t = &mut self.town;
        t.sim = next.into();
        t.tab = "map".into();
        t.plot = -1;
        t.inside = -1;
        t.panel_page = 0;
        t.watching = false;
        t.brush = "look".into();
    }

    pub fn town(&mut self) {
        if !self.state.get("town").is_some_and(Value::is_object) {
            self.act("foundTown", json!({}));
            return;
        }
        if self.town.watching && self.ticks() - self.town.watched_at > 3500 {
            self.town.watched_at = self.ticks();
            self.town.phase = (self.town.phase + 1) % 4;
            if self.town.phase == 0 && self.town.sim == "free" {
                self.town.free_day += 1;
            }
        }
        self.town.walking = false;

        for (i, (id, label)) in [("town", "Town"), ("farm", "Farm"), ("free", "Free Build")].into_iter().enumerate() {
            let at = r(204 + i as i32 * 102, 10, if i == 2 { 120 } else { 96 }, 36);
            if self.ui.button(&format!("sim:{id}"), at, label, look(16).primary(self.town.sim == id)) {
                self.set_sim(id);
                return;
            }
        }

        let sim = self.town.sim.clone();
        let free = sim == "free";
        let which = if free { self.town.free_map.clone() } else { sim.clone() }; // as the rules name it
        let key = if free { if self.town.free_map == "farm" { "freeFarm" } else { "freeTown" }.to_string() } else { sim.clone() }; // as the save names it
        let map = self.query("map", json!([key]));
        if !map.is_object() {
            return;
        }
        let tiles = arr(&map, "tiles");
        let (state, defs) = (self.state.clone(), self.defs.clone());
        let types = &defs["types"];
        let type_at = |i: i32| usize::try_from(i).ok().and_then(|i| tiles.get(i)).map_or("", |tile| text_of(tile, "type"));
        let home = |i: i32| flag(&types[type_at(i)], "home");
        let town = &state["town"];
        let (gold, supplies, science) = (num(&state, "gold"), num(town, "supplies"), num(town, "science"));
        let day = if free { self.town.free_day } else { num_or(town, "day", 1) };

        if self.town.inside >= 0 && !home(self.town.inside) {
            self.town.inside = -1;
        }

        let life = self.query("life", json!([key, day, self.town.phase]));
        let life: &[Value] = life.as_array().map_or(&[], Vec::as_slice);

        if self.town.inside >= 0 {
            let name = text_of(&types[type_at(self.town.inside)], "name").to_string();
            return self.inside_home(&key, &which, free, &name, life);
        }

        // ---- The rows above the map ----
        let t = self.ui.theme;
        let farm_info = if sim == "farm" { self.query("farmInfo", json!([])) } else { Default::default() };
        if !free {
            let name = map.get("name").and_then(Value::as_str).unwrap_or(if sim == "farm" { "New Farm" } else { "Town" }).to_string();
            if self.ui.button("place:name", r(524, 10, 250, 36), &name, look(16).left()) {
                let farm = sim == "farm";
                self.ask("Name this place", &name, 40, move |a, v| {
                    a.act(if farm { "farmRename" } else { "renameTown" }, json!({"name": v}));
                    Ok(())
                });
            }
            self.ui.bold(&format!("Day {day}"), 790, 19, 17, t.text, 0);
            if self.ui.button("endday", r(872, 10, 130, 36), "End day \u{25b8}", look(16).primary(true)) {
                self.act("endDay", json!({}));
                return;
            }
        }
        let map_y;
        if sim == "town" {
            map_y = 164;
            let sums = self.query("townInfo", json!([]));
            let made = &sums["made"];
            let stats = [
                (format!("{} ({})", num(town, "food"), plus(num(made, "food"))), "Food"),
                (format!("{supplies} ({})", plus(num(made, "supplies"))), "Supplies"),
                (format!("{science} ({})", plus(num(made, "science"))), "Science"),
                (num(&sums, "defense").to_string(), "Defense"),
                (format!("{} / {}", num(town, "pop"), num(&sums, "capacity")), "People"),
                (format!("{}%", num(&sums, "staffing")), "Staffed"),
            ];
            for (i, (value, label)) in stats.iter().enumerate() {
                self.stat_box(204 + i as i32 * 118, 54, 112, value, label);
            }
            for (i, (id, label)) in [("map", "Map"), ("missions", "Missions"), ("farms", "Groves")].into_iter().enumerate() {
                if self.ui.button(&format!("tt:{id}"), r(918 + i as i32 * 119, 61, 113, 36), label, look(15).primary(self.town.tab == id)) {
                    self.town.tab = id.into();
                    self.town.plot = -1;
                    self.town.panel_page = 0;
                }
            }
            let log: String = arr(town, "log").iter().map(|l| l.as_str().unwrap_or("").to_string() + " ").collect();
            self.ui.wrapped(&log, 204, 112, 1060, 14, t.gold);
        } else if sim == "farm" {
            map_y = 164;
            let workers = arr(&map, "workers").len() as i32;
            let mut names = Vec::new();
            let mut ids = Vec::new();
            let mut current = String::new();
            for (id, c) in entries(&defs["crops"]) {
                ids.push(id.clone());
                names.push(text_of(c, "name").to_string());
                if *id == self.town.crop {
                    current = text_of(c, "name").into();
                }
            }
            let options = names.clone();
            self.chooser("farm:crop", r(204, 56, 230, 36), "Crop", options, &current, "", move |a, v| {
                if let Some(at) = names.iter().position(|n| *n == v) {
                    a.town.crop = ids[at].clone();
                }
                Ok(())
            });
            if self.ui.button("farm:plant", r(442, 56, 230, 36), "Plant every empty field", look(15).enabled(num(&farm_info, "empty") > 0)) {
                self.act("farmPlant", json!({"crop": self.town.crop}));
                return;
            }
            let ripe = num(&farm_info, "ripe") > 0;
            if self.ui.button("farm:harvest", r(680, 56, 200, 36), "Harvest everything", look(15).enabled(ripe).primary(true)) {
                self.act("farmHarvest", json!({}));
                return;
            }
            let store = self.town.tab == "store";
            if self.ui.button("farm:store", r(888, 56, 180, 36), if store { "Back to the map" } else { "Farm store" }, look(15).primary(store)) {
                self.town.tab = if store { "map" } else { "store" }.into();
                self.page = 0;
            }
            let line = format!(
                "{workers} farmhands can tend {} fields a day \u{b7} {} growing \u{b7} {supplies} supplies",
                workers * num_or(&defs, "perWorker", 3),
                num(&farm_info, "growing")
            );
            self.ui.text(&line, 204, 100, 15, t.muted, 1060);
            let log: String = arr(town, "log").iter().map(|l| l.as_str().unwrap_or("").to_string() + " ").collect();
            self.ui.wrapped(&log, 204, 124, 1060, 14, t.gold);
        } else {
            map_y = 204;
            for (i, m) in ["town", "farm"].into_iter().enumerate() {
                let label = if i == 1 { "Free farm" } else { "Free town" };
                if self.ui.button(&format!("free:{m}"), r(524 + i as i32 * 128, 10, 122, 36), label, look(15).primary(self.town.free_map == m)) {
                    self.town.free_map = m.into();
                    self.town.plot = -1;
                    self.town.brush = "look".into();
                    self.town.panel_page = 0;
                    return;
                }
            }
            let name = text_of(&map, "name").to_string();
            if self.ui.button("free:name", r(786, 10, 290, 36), &name, look(16).left()) {
                self.ask("Name this place", &name, 40, |a, v| {
                    let map = a.town.free_map.clone();
                    a.act("freeRename", json!({"map": map, "name": v}));
                    Ok(())
                });
            }
            if self.ui.button("free:reset", r(1084, 10, 186, 36), "Clear everything", look(15)) {
                let question = format!("Erase the whole Free Build {}?", self.town.free_map);
                self.sure(question, |a| {
                    a.town.plot = -1;
                    let map = a.town.free_map.clone();
                    a.act("freeReset", json!({"map": map}));
                    Ok(())
                });
            }
            // id, name, picture
            let mut brushes: Vec<(String, String, String)> =
                vec![("look".into(), "Look / move in".into(), "town-icon-look".into()), (String::new(), "Eraser".into(), "town-icon-eraser".into())];
            let farm = self.town.free_map == "farm";
            if farm {
                brushes.push(("field".into(), "Empty field".into(), "town-icon-field".into()));
                for (id, c) in entries(&defs["crops"]) {
                    brushes.push((format!("field:{id}"), text_of(c, "name").into(), format!("town-icon-{id}")));
                }
            }
            for (id, kind) in entries(types) {
                let offered = if farm { flag(kind, "home") || id == "barn" || id == "road" } else { !flag(kind, "farmOnly") };
                if offered {
                    let icon = if text_of(kind, "icon").is_empty() { String::new() } else { format!("town-icon-{id}") };
                    brushes.push((id.clone(), text_of(kind, "name").into(), icon));
                }
            }
            for (i, (id, name, icon)) in brushes.iter().enumerate() {
                let i = i as i32;
                let style = look(12).primary(self.town.brush == *id).left();
                if self.ui.icon_button(&format!("brush:{id}"), r(204 + (i % 7) * 153, 54 + (i / 7) * 36, 149, 32), name, style, icon) {
                    self.town.brush = id.clone();
                }
            }
        }

        // ---- Lists in place of the map ----
        if sim == "town" && self.town.tab == "missions" {
            return self.missions();
        }
        if sim == "town" && self.town.tab == "farms" {
            let sums = self.query("townInfo", json!([]));
            let can = !arr(&sums, "ripe").is_empty();
            if self.ui.button("grove:all", r(204, 144, 220, 40), "Harvest everything", look(16).enabled(can).primary(true)) {
                self.act("harvest", json!({}));
                return;
            }
            let picked: Vec<i32> = arr(town, "harvested").iter().filter_map(Value::as_i64).map(|n| n as i32).collect();
            let mut k = 0;
            for (i, tile) in tiles.iter().enumerate() {
                let i = i as i32;
                if type_at(i) != "grove" {
                    continue;
                }
                let (x, y) = (204 + (k % 4) * 268, 196 + (k / 4) * 48);
                if y > 660 {
                    break;
                }
                let done = picked.contains(&i);
                self.ui.round(r(x, y, 260, 42), t.card, 10);
                let line = format!("\u{1f333} Grove \u{b7} level {} \u{b7} {}", num_or(tile, "level", 1), if done { "picked" } else { "ready" });
                self.ui.text(&line, x + 10, y + 12, 15, if done { t.muted } else { t.text }, 244);
                k += 1;
            }
            return;
        }
        if sim == "farm" && self.town.tab == "store" {
            return self.farm_store(&map["store"], num(&farm_info, "worth"));
        }

        // ---- The map ----
        self.ui.round(r(MAP_X, map_y, MAP_W, MAP_H), rgb(0x7fc4e8), 14);
        // A finger picks the diamond it lands on.
        if let Some((tx, ty)) = self.ui.take_tap(r(MAP_X, map_y, MAP_W, MAP_H)) {
            let origin = corner(0, map_y);
            let (dx, dy) = ((tx - origin.0) as f32 / (32.0 * SCALE), (ty - origin.1) as f32 / (16.0 * SCALE));
            let (column, row) = (((dy + dx) / 2.0).floor() as i32, ((dy - dx) / 2.0).floor() as i32);
            if column >= 0 && row >= 0 && column < SIZE && row < SIZE {
                return self.choose_plot(row * SIZE + column, free);
            }
        }
        if let Some(back_to) = self.town.back_to.take() {
            self.ui.focus(&format!("g:{back_to}"));
        }
        // The pad walks the grid: left and right along a row, up and down a column.
        let input = self.ui.input;
        if input.dx != 0 || input.dy != 0 {
            if let Some(i) = self.ui.focused().strip_prefix("g:").and_then(|n| n.parse::<i32>().ok()) {
                let (column, row) = (i % SIZE + input.dx, i / SIZE + input.dy);
                if column >= 0 && row >= 0 && column < SIZE && row < SIZE {
                    self.ui.focus(&format!("g:{}", row * SIZE + column));
                    self.ui.stay();
                }
            }
        }
        let picked: Vec<i32> = arr(&map, "harvested").iter().filter_map(Value::as_i64).map(|n| n as i32).collect();
        // Back to front, so nearer buildings cover farther ones.
        for sum in 0..2 * SIZE - 1 {
            for row in 0..SIZE {
                let column = sum - row;
                if !(0..SIZE).contains(&column) {
                    continue;
                }
                let i = row * SIZE + column;
                let p = corner(i, map_y);
                let id = format!("g:{i}");
                if self.ui.area(&id, r(p.0 - 17, p.1 + 7, 34, 18), true) {
                    return self.choose_plot(i, free);
                }
                let kind = type_at(i);
                let mine = i == self.town.plot || self.ui.focused() == id;
                let ground = if mine {
                    "chosen"
                } else if kind == "road" {
                    "road"
                } else if kind == "field" {
                    "soil"
                } else {
                    "grass"
                };
                self.place(ground, p, 255);
                if kind == "field" {
                    let tile = &tiles[i as usize];
                    let grown = text_of(tile, "crop");
                    if !grown.is_empty() {
                        let ready = num(tile, "age") >= num_or(&defs["crops"][grown], "days", 1);
                        let name = if ready { format!("crop-{grown}") } else { "sprout".into() };
                        self.place(&name, p, 255);
                    }
                    continue;
                }
                if kind.is_empty() || kind == "road" {
                    continue;
                }
                let faded = kind == "grove" && picked.contains(&i);
                // Homes have one picture; everything else has one for each level.
                let level = if flag(&types[kind], "home") { 1 } else { num_or(&tiles[i as usize], "level", 1).clamp(1, 3) };
                self.place(&format!("{kind}-{level}"), p, if faded { 90 } else { 255 });
            }
        }
        // Everyone who is out, walking from where they were last.
        let mut crowd: HashMap<i32, i32> = HashMap::new();
        let now_ms = self.ticks();
        for line in life {
            let spot = num(line, "at");
            let seen = crowd.entry(spot).or_insert(0);
            let here = *seen;
            *seen += 1;
            let top = corner(spot, map_y);
            const SPREAD: [i32; 5] = [0, -16, 16, -8, 8];
            let to = (top.0 - 9 + SPREAD[(here % 5) as usize], top.1 + 4 + (here % 3) * 4);
            // At night everyone at home is indoors.
            if self.town.phase == 3 && spot == num(line, "home") {
                if here == 0 {
                    self.ui.text("\u{1f4a4}", to.0 + 14, to.1 - 14, 16, t.text, 0);
                }
                continue;
            }
            let w = self.town.walkers.entry(format!("{key}:{}", text_of(line, "id"))).or_insert(Walker { from: to, to, since: 0 });
            let gone = ((now_ms - w.since) as f64 / 1400.0).min(1.0);
            let now = ((w.from.0 as f64 + (w.to.0 - w.from.0) as f64 * gone) as i32, (w.from.1 as f64 + (w.to.1 - w.from.1) as f64 * gone) as i32);
            if w.to != to {
                *w = Walker { from: now, to, since: now_ms };
                self.town.walking = true;
            } else if gone < 1.0 {
                self.town.walking = true;
            }
            let at = r(now.0, now.1, 18, 24);
            self.ui.fill(at.grow(1), rgb(0xffffff));
            if let Some(c) = by_id(arr(&state, "cards"), text_of(line, "cardId")) {
                self.art(text_of(c, "art"), at, false);
            }
        }
        let now = self.ui.focused().to_string();
        if let Some(i) = now.strip_prefix("g:").and_then(|n| n.parse::<i32>().ok()) {
            let p = corner(i, map_y);
            self.ui.round(r(p.0 - 5, p.1 + (16.0 * SCALE) as i32 - 5, 10, 10), rgb(0xe0588f), 5);
        }
        // B goes from the panel to the map, and from the map to the menu.
        if self.back() {
            if !now.starts_with("g:") && !now.starts_with("nav:") && self.town.plot >= 0 {
                self.ui.focus(&format!("g:{}", self.town.plot));
            } else {
                self.ui.focus("nav:town");
            }
        }

        // ---- What can be done with the chosen plot ----
        self.ui.round(r(PANEL_X, map_y, PANEL_W, MAP_H), t.panel, 14);
        let mut out = Vec::new();
        let mut area = r(PANEL_X + 8, map_y + 10, PANEL_W - 16, MAP_H - 18);
        let index = self.town.plot;
        let kind = type_at(index);
        let homes = |out: &mut Vec<Row>, action: &'static str| {
            for (id, kind) in entries(types) {
                if !flag(kind, "home") {
                    continue;
                }
                let lent = action == "farmBuild" && id == "rv" && flag(&farm_info, "freeRv");
                let price = if lent { 0 } else { num(kind, "gold") };
                let cost = if price != 0 { format!("{price} gold") } else { "free".into() };
                let label = format!("{} {} \u{b7} {cost}", text_of(kind, "icon"), text_of(kind, "name"));
                let what = id.clone();
                out.push(
                    choice(format!("build:{id}"), label, format!("Room for {}.", num(kind, "room")), move |a| {
                        a.act(action, json!({"index": index, "type": what}));
                        a.town.panel_page = 0;
                        a.town.want_panel = true;
                    })
                    .enabled(gold >= price),
                );
            }
        };
        let room = num(&types[kind], "room");
        if index < 0 {
            let hint = if free {
                "Everything is free here, and apart from your main town and farm. Pick a brush, then press plots."
            } else if sim == "farm" {
                "Earn gold by farming: pick a plot, put down your free RV, move someone in and tick \"works the fields\". Then plant, End day, harvest and sell."
            } else {
                "Pick a plot to build, upgrade or clear it."
            };
            out.push(words(hint, ""));
            if !life.is_empty() {
                area.y += 74;
                area.h -= 74;
            }
            self.people_rows(life, map_y, &mut out);
        } else if free {
            if self.town.brush == "look" && home(index) {
                out.push(words(text_of(&types[kind], "name"), ""));
                self.resident_rows(&key, &which, free, room, &mut out);
            } else {
                out.push(words("With Look / move in chosen, press a home to see who lives there.", ""));
            }
        } else if sim == "town" {
            if kind.is_empty() {
                out.push(words("Empty plot", ""));
                for (id, what) in entries(types) {
                    if what.get("cost").is_none() || flag(what, "farmOnly") {
                        continue;
                    }
                    let locked = science < num(what, "science");
                    let label = format!("{} {} \u{b7} {} supplies", text_of(what, "icon"), text_of(what, "name"), num(what, "cost"));
                    let detail = if locked { format!("Unlocks at {} science.", num(what, "science")) } else { text_of(what, "about").to_string() };
                    let built = id.clone();
                    out.push(
                        choice(format!("build:{id}"), label, detail, move |a| {
                            a.act("build", json!({"index": index, "type": built}));
                            a.town.panel_page = 0;
                            a.town.want_panel = true;
                        })
                        .enabled(!locked && supplies >= num(what, "cost")),
                    );
                }
                out.push(words("Homes for your characters", ""));
                homes(&mut out, "build");
            } else {
                let what = &types[kind];
                let level = num_or(&tiles[index as usize], "level", 1);
                let mut name = text_of(what, "name").to_string();
                if what.get("cost").is_some() && kind != "road" {
                    name += &format!(" \u{b7} level {level}");
                }
                out.push(words(name, text_of(what, "about")));
                if flag(what, "home") {
                    self.resident_rows(&key, &which, free, room, &mut out);
                    let name = text_of(what, "name").to_string();
                    out.push(choice("sellhome", format!("Sell home for {} gold", num(what, "gold") / 2), "", move |a| {
                        a.sure(format!("Sell the {name}? Anyone living there moves out."), move |a| {
                            a.act("clearPlot", json!({"index": index}));
                            Ok(())
                        });
                    }));
                } else {
                    let sums = self.query("townInfo", json!([]));
                    if what.get("cost").is_some() && kind != "road" && level < num_or(&defs, "maxTileLevel", 3) {
                        let price = sums["costs"][kind].get(level.max(0) as usize).and_then(Value::as_f64).unwrap_or(0.0) as i32;
                        out.push(
                            choice("upgrade", format!("Upgrade \u{b7} {price} supplies"), "", move |a| {
                                a.act("upgrade", json!({"index": index}));
                            })
                            .enabled(supplies >= price)
                            .primary(true),
                        );
                    }
                    if arr(&sums, "ripe").iter().any(|v| v.as_i64() == Some(index.into())) {
                        out.push(
                            choice("harvest", "Harvest", "", move |a| {
                                a.act("harvest", json!({"index": index}));
                            })
                            .primary(true),
                        );
                    }
                    if kind != "hall" {
                        out.push(choice("clear", "Clear plot", "", move |a| {
                            a.act("clearPlot", json!({"index": index}));
                        }));
                    }
                }
            }
        } else {
            let crops = &defs["crops"];
            if kind.is_empty() {
                out.push(words("Empty plot", ""));
                for id in ["field", "barn", "road"] {
                    let what = &types[id];
                    let label = format!("{} \u{b7} {} supplies", text_of(what, "name"), num(what, "cost"));
                    out.push(
                        choice(format!("build:{id}"), label, text_of(what, "about"), move |a| {
                            a.act("farmBuild", json!({"index": index, "type": id}));
                            a.town.panel_page = 0;
                            a.town.want_panel = true;
                        })
                        .enabled(supplies >= num(what, "cost")),
                    );
                }
                out.push(words("Homes for your farmhands", ""));
                homes(&mut out, "farmBuild");
            } else {
                let what = &types[kind];
                let tile = &tiles[index as usize];
                out.push(words(text_of(what, "name"), text_of(what, "about")));
                if flag(what, "home") {
                    self.resident_rows(&key, &which, free, room, &mut out);
                }
                let grown = text_of(tile, "crop").to_string();
                if kind == "field" && grown.is_empty() {
                    for (id, c) in entries(crops) {
                        let (days, seed) = (num(c, "days"), num(c, "seed"));
                        let seeds = if seed != 0 { format!("seeds {seed}g") } else { "free seeds".into() };
                        let detail =
                            format!("{days}{} \u{b7} {seeds} \u{b7} sells {}g each", if days == 1 { " day" } else { " days" }, num(c, "sell"));
                        let sown = id.clone();
                        out.push(
                            choice(format!("plant:{id}"), format!("Plant {}", text_of(c, "name")), detail, move |a| {
                                a.town.crop = sown.clone();
                                a.act("farmPlant", json!({"index": index, "crop": sown}));
                            })
                            .enabled(gold >= seed),
                        );
                    }
                } else if kind == "field" {
                    let c = &crops[grown.as_str()];
                    let ready = num(tile, "age") >= num_or(c, "days", 1);
                    let how = if ready { "ready".to_string() } else { format!("{} of {} days grown", num(tile, "age"), num(c, "days")) };
                    out.push(words(format!("{}: {how}", text_of(c, "name")), ""));
                    if ready {
                        out.push(
                            choice("harvest", "Harvest", "", move |a| {
                                a.act("farmHarvest", json!({"index": index}));
                            })
                            .primary(true),
                        );
                    }
                }
                let (is_home, lent) = (flag(what, "home"), flag(tile, "free"));
                let name = text_of(what, "name").to_string();
                let label = if !is_home {
                    "Clear plot".to_string()
                } else if lent {
                    "Send the RV back".into()
                } else {
                    format!("Sell home for {} gold", num(what, "gold") / 2)
                };
                out.push(choice("clear", label, "", move |a| {
                    let go = move |a: &mut App| {
                        a.act("farmClear", json!({"index": index}));
                        Ok(())
                    };
                    if !is_home && grown.is_empty() {
                        let _ = go(a);
                        return;
                    }
                    let question = if is_home {
                        format!("{} the {name}? Anyone living there moves out.", if lent { "Send back" } else { "Sell" })
                    } else {
                        "Clear this field and lose the crop?".into()
                    };
                    a.sure(question, go);
                }));
            }
        }
        self.panel_rows(out, area);
    }

    fn place(&mut self, name: &str, at: (i32, i32), alpha: u8) {
        let side = (96.0 * SCALE + 0.5) as i32;
        self.ui.sprite(&format!("town-{name}"), r(at.0 - side / 2, at.1 - (56.0 * SCALE) as i32, side, side), alpha);
    }

    fn choose_plot(&mut self, i: i32, free: bool) {
        self.town.plot = i;
        self.town.panel_page = 0;
        self.ui.focus(&format!("g:{i}"));
        if free && self.town.brush != "look" {
            // With a brush in hand the cursor stays on the map, ready for the next plot.
            let (kind, crop) = match self.town.brush.split_once(':') {
                Some((kind, crop)) => (kind.to_string(), Some(crop.to_string())),
                None => (self.town.brush.clone(), None),
            };
            let mut args = json!({"map": self.town.free_map, "index": i, "type": kind});
            if let Some(crop) = crop {
                args["crop"] = json!(crop);
            }
            self.act("freePaint", args);
            return;
        }
        self.town.want_panel = true;
        self.town.back_to = Some(i); // on the map next frame, where it stays if every action would spend
    }

    fn missions(&mut self) {
        let t = self.ui.theme;
        let missions = self.query("missions", json!([]));
        let line = format!(
            "Prestige {} \u{b7} {} of {} missions done. Finish them all for the next prestige.",
            num(&missions, "prestige"),
            num(&missions, "done"),
            num(&missions, "total")
        );
        self.ui.text(&line, 204, 140, 16, t.text, 0);
        self.ui.bar(r(204, 166, 1064, 8), num(&missions, "done") as f64 / num_or(&missions, "total", 1).max(1) as f64, t.accent);
        let open = arr(&missions, "open");
        if open.is_empty() {
            self.ui.text("No missions open. Build something new.", 204, 190, 17, t.muted, 0);
        }
        let per = 8;
        self.pager(open.len(), per, 670);
        let from = (self.page * per) as usize;
        for (k, m) in open.iter().skip(from).take(per as usize).enumerate() {
            let y = 184 + k as i32 * 58;
            self.ui.round(r(204, y, 1064, 52), t.card, 10);
            self.ui.text(text_of(m, "icon"), 214, y + 12, 26, t.text, 0);
            self.ui.bold(text_of(m, "name"), 254, y + 7, 17, t.text, 400);
            let needs = format!("{} \u{b7} needs {} power (level + 2 \u{d7} {})", text_of(m, "building"), num(m, "need"), text_of(m, "stat"));
            self.ui.text(&needs, 254, y + 30, 14, t.muted, 460);
            let (running, id, name) = (text_of(m, "running"), text_of(m, "id").to_string(), text_of(m, "name"));
            let able = arr(m, "able");
            if !running.is_empty() {
                self.ui.text(&format!("{running} is on it. Back at day's end."), 760, y + 17, 15, t.gold, 500);
            } else if able.is_empty() {
                self.ui.text("Nobody free is strong enough.", 760, y + 17, 15, t.muted, 500);
            } else if self.ui.button(&format!("m:{id}"), r(1070, y + 8, 188, 36), "Send someone...", look(15).primary(true)) {
                let mut names = Vec::new();
                let mut ids = Vec::new();
                for c in able {
                    names.push(text_of(c, "name").to_string());
                    ids.push(text_of(c, "id").to_string());
                }
                self.pick(format!("Who goes on {name}?"), names, -1, move |a, k| {
                    if let Some(who) = ids.get(k) {
                        a.act("mission", json!({"missionId": id, "characterId": who}));
                    }
                    Ok(())
                });
                return;
            }
        }
    }

    fn farm_store(&mut self, store: &Value, worth: i32) {
        let t = self.ui.theme;
        let defs = self.defs.clone();
        if store.as_object().is_none_or(Map::is_empty) {
            self.ui.text("Nothing harvested yet. Selling what you grow earns gold.", 204, 150, 17, t.muted, 0);
            return;
        }
        if self.ui.button("store:all", r(204, 144, 320, 40), &format!("Sell everything for {worth}g"), look(16).primary(true)) {
            self.act("farmSellAll", json!({}));
            return;
        }
        let mut y = 196;
        for (id, amount) in entries(store) {
            let c = &defs["crops"][id.as_str()];
            let n = amount.as_f64().unwrap_or(0.0) as i32;
            self.ui.round(r(204, y, 1064, 54), t.card, 10);
            let line = format!("{} {} \u{b7} {n} in the store", text_of(c, "icon"), text_of(c, "name"));
            self.ui.text(&line, 216, y + 17, 17, t.text, 440);
            let sell = format!("Sell for {}g", n * num(c, "sell"));
            let (action, button) = if self.ui.button(&format!("sell:{id}"), r(680, y + 8, 180, 38), &sell, look(15).primary(true)) {
                ("farmSell", true)
            } else if self.ui.button(&format!("bag:{id}"), r(868, y + 8, 180, 38), "To my items", look(15)) {
                ("farmToItems", true)
            } else if self.ui.button(&format!("feed:{id}"), r(1056, y + 8, 200, 38), &format!("Town food +{}", n * 2), look(15)) {
                ("farmToTown", true)
            } else {
                ("", false)
            };
            if button {
                self.act(action, json!({"crop": id}));
                return;
            }
            y += 62;
        }
    }

    /// Inside a home.
    fn inside_home(&mut self, key: &str, which: &str, free: bool, home_name: &str, life: &[Value]) {
        let t = self.ui.theme;
        let inside = self.town.inside;
        let rooms = self.query("rooms", json!([key, inside]));
        let rooms: &[Value] = rooms.as_array().map_or(&[], Vec::as_slice);
        if rooms.is_empty() {
            self.town.inside = -1;
            return;
        }
        if self.town.room >= rooms.len() as i32 {
            self.town.room = 0;
        }
        let here = &rooms[self.town.room.max(0) as usize];
        let defs = self.defs.clone();
        let home = &defs["home"];
        if self.ui.button("inside:back", r(1110, 10, 160, 36), "Back to the map", Look::default()) || self.back() {
            self.town.back_to = Some(inside);
            self.town.inside = -1;
            return;
        }
        self.ui.bold(&format!("Inside the {home_name}"), 540, 18, 18, t.text, 540);
        for i in 0..rooms.len() as i32 {
            if self.ui.button(&format!("room:{i}"), r(204 + i * 89, 54, 84, 32), &format!("Room {}", i + 1), look(13).primary(self.town.room == i)) {
                self.town.room = i;
            }
        }
        let which = which.to_string();
        let change = move |a: &mut App, action: &str, mut args: Value| {
            let name = if free { format!("free{}{}", action[..1].to_ascii_uppercase(), &action[1..]) } else { action.to_string() };
            args["map"] = json!(which);
            args["index"] = json!(a.town.inside);
            args["room"] = json!(a.town.room);
            a.act(&name, args);
        };
        let mut x = 204;
        for (surface, label) in [("wall", "Wallpaper"), ("floor", "Floor")] {
            let mut names = Vec::new();
            let mut ids = Vec::new();
            let mut current = String::new();
            for (id, entry) in entries(&home[format!("{surface}s").as_str()]) {
                ids.push(id.clone());
                names.push(entry[0].as_str().unwrap_or("").to_string());
                if text_of(here, surface) == id {
                    current = names[names.len() - 1].clone();
                }
            }
            let options = names.clone();
            let change = change.clone();
            self.chooser(&format!("surface:{surface}"), r(x, 92, 316, 34), label, options, &current, "", move |a, v| {
                if let Some(at) = names.iter().position(|n| *n == v) {
                    let mut args = json!({});
                    args[surface] = json!(ids[at]);
                    change(a, "surface", args);
                }
                Ok(())
            });
            x += 324;
        }
        let (cell, top) = (80, 134);
        let (cols, rows, wall_rows) = (num_or(home, "cols", 8).max(1), num_or(home, "rows", 5), num_or(home, "wallRows", 2));
        let color = |set: &str, chosen: &str| rgb(hex_color_or(home[set][text_of(here, chosen)][1].as_str().unwrap_or(""), 0x808080));
        self.ui.fill(r(204, top, cols * cell, wall_rows * cell), color("walls", "wall"));
        self.ui.fill(r(204, top + wall_rows * cell, cols * cell, (rows - wall_rows) * cell), color("floors", "floor"));
        self.ui.fill(r(204, top + wall_rows * cell - 3, cols * cell, 6), rgba(0x000000, 70));
        for n in 1..rows - wall_rows {
            self.ui.fill(r(204, top + (wall_rows + n) * cell, cols * cell, 1), rgba(0x000000, 50));
        }
        let items = &here["items"];
        let mut open = Vec::new();
        for i in 0..cols * rows {
            let at = r(204 + (i % cols) * cell, top + (i / cols) * cell, cell, cell);
            let id = format!("cell:{i}");
            let hit = self.ui.area(&id, at, true);
            let there = text_of(&items[i.to_string().as_str()], "id");
            if !there.is_empty() {
                self.ui.sprite(&format!("piece-{there}"), at.grow(-4), 255);
            } else if i >= cols * wall_rows {
                open.push(i);
            }
            self.ui.outline(&id, at.grow(-4));
            if hit {
                let piece = if self.town.piece == "none" { String::new() } else { self.town.piece.clone() };
                change(self, "decorate", json!({"cell": i, "item": piece}));
                return;
            }
        }
        // Whoever is at home just now is somewhere in one of the rooms.
        let state = self.state.clone();
        for line in life {
            if num(line, "home") != inside || num(line, "at") != inside || num(line, "room") != self.town.room || open.is_empty() {
                continue;
            }
            let n = line["spot"].as_f64().unwrap_or(0.0) as usize % open.len();
            let i = open.remove(n);
            let at = r(204 + (i % cols) * cell + 14, top + (i / cols) * cell + 2, 52, 68);
            self.ui.fill(at.grow(2), rgb(0xffffff));
            if let Some(c) = by_id(arr(&state, "cards"), text_of(line, "cardId")) {
                self.art(text_of(c, "art"), at, false);
            }
        }
        // Furniture to choose from.
        let hint =
            if free { "Pick a piece, then press a spot. Free here." } else { "Pick a piece, then press a spot. Taking it out gives its gold back." };
        self.ui.text(hint, 856, 58, 13, t.muted, 414);
        if self.ui.button("piece:none", r(856, 92, 414, 30), "Remove", look(14).primary(self.town.piece == "none")) {
            self.town.piece = "none".into();
        }
        for (k, (id, entry)) in entries(&home["items"]).enumerate() {
            let k = k as i32;
            let mut label = text_of(entry, "name").to_string();
            if !free {
                label += &format!(" {}g", num(entry, "price"));
            }
            let at = r(856 + (k % 2) * 209, 128 + (k / 2) * 34, 205, 31);
            let style = look(13).primary(self.town.piece == *id).left();
            if self.ui.icon_button(&format!("piece:{id}"), at, &label, style, &format!("piece-{id}")) {
                self.town.piece = id.clone();
            }
        }
        for (i, name) in TIMES.iter().enumerate() {
            let on = self.town.phase == i as i32;
            if self.ui.button(&format!("time:{i}"), r(204 + i as i32 * 104, 542, 98, 32), name, look(14).primary(on)) {
                self.town.phase = i as i32;
            }
        }
        self.watch_button(r(628, 542, 200, 32));
        let mut y = 582;
        for line in life {
            if num(line, "home") != inside || y > 690 {
                continue;
            }
            y = self.ui.wrapped(&format!("{} {}.", text_of(line, "name"), text_of(line, "text")), 204, y, 640, 14, t.muted);
        }
    }
}
