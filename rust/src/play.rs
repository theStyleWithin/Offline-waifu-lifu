//! Quests, prize wheels and battles.

use crate::app::{arr, by_id, flag, num, num_or, text_of, App};
use crate::ui::{look, r, rgb, Look};
use serde_json::{json, Value};
use std::collections::HashMap;

/// The prize wheel that is turning, and where each one stopped.
#[derive(Default)]
pub struct Wheels {
    angle: HashMap<String, f64>,
    pub spinning: String,
    message: String,
    from: f64,
    start: u64,
}

const SLICE_COLORS: [u32; 5] = [0x8f6fd1, 0x4a89d9, 0xe0588f, 0x4fae8a, 0xd99a3d];

impl App {
    pub fn quests(&mut self) {
        let t = self.ui.theme;
        self.heading("Quests", false);
        self.ui.text("No timers and nothing expires. Each claim raises the next goal.", 204, 54, 16, t.muted, 0);
        let rows = self.query("quests", json!([]));
        let defs = self.defs.clone();
        let mut y = 82;
        for q in rows.as_array().into_iter().flatten() {
            let id = text_of(q, "id");
            let item = q.get("item").and_then(Value::as_str).and_then(|i| by_id(arr(&defs, "items"), i));
            let ready = flag(q, "ready");
            self.ui.round(r(204, y, 1064, 50), t.card, 10);
            self.ui.text(if ready { "\u{1f381}" } else { "\u{1f4dc}" }, 214, y + 12, 24, t.text, 0);
            self.ui.bold(text_of(q, "name"), 254, y + 6, 17, t.text, 300);
            let mut line = format!("{} / {} \u{b7} {} gold", num(q, "have"), num(q, "goal"), num(q, "gold"));
            if let Some(item) = item {
                line += &format!(" and {}", text_of(item, "name"));
            }
            self.ui.text(&line, 254, y + 29, 14, t.muted, 420);
            self.ui.bar(r(690, y + 20, 420, 10), num(q, "have") as f64 / num_or(q, "goal", 1).max(1) as f64, t.accent);
            if self.ui.button(&format!("claim:{id}"), r(1130, y + 8, 124, 34), "Claim", look(16).enabled(ready).primary(ready)) {
                self.act("claim", json!({"questId": id}));
                return;
            }
            y += 56;
        }
    }

    pub fn wheels(&mut self) {
        let t = self.ui.theme;
        self.heading("Prize Wheels", false);
        let (defs, state) = (self.defs.clone(), self.state.clone());
        let daily = arr(&defs, "daily");
        let claimed_daily = &state["daily"];
        let next = if daily.is_empty() { 0 } else { num(claimed_daily, "count") as usize % daily.len() };
        let claimed = text_of(claimed_daily, "last") == self.day;
        let items = arr(&defs, "items");
        let prize_icon = |prize: &str| match by_id(items, prize) {
            Some(it) if prize != "gold" => text_of(it, "icon").to_string(),
            _ => "\u{1fa99}".to_string(),
        };
        let prize_name = |prize: &str, n: i32| match by_id(items, prize) {
            Some(it) if prize != "gold" => format!("{n} \u{d7} {}", text_of(it, "name")),
            _ => format!("{n} gold"),
        };
        for (i, day) in daily.iter().enumerate() {
            let at = r(204 + i as i32 * 180, 50, 172, 66);
            self.ui.boxed(at, t.card, if i == next { t.accent } else { t.card }, 10, 2);
            self.ui.text(&format!("Day {}", i + 1), at.x + 10, at.y + 6, 13, t.muted, 0);
            let mut y = at.y + 24;
            for p in day.as_array().into_iter().flatten() {
                let prize = p[0].as_str().unwrap_or("");
                let line = format!("{} {}", prize_icon(prize), prize_name(prize, p[1].as_f64().unwrap_or(0.0) as i32));
                self.ui.text(&line, at.x + 8, y, 13, t.text, at.w - 12);
                y += 19;
            }
        }
        let label = if claimed { "Claimed today".to_string() } else { format!("Claim day {}", next + 1) };
        if self.ui.button("daily", r(1110, 62, 160, 42), &label, look(16).enabled(!claimed).primary(true)) {
            self.act("claimDaily", json!({}));
            return;
        }
        self.ui.text(
            "One free reward a day. Missing days costs nothing. The odds are listed; party Luck raises the rare ones. On average a spin pays back less than it costs.",
            204,
            124,
            14,
            t.muted,
            1066,
        );

        // A spin was decided and saved before the wheel moved; this only shows it.
        let length = 2200.0;
        let progress = if self.wheel.spinning.is_empty() { 1.0 } else { ((self.ticks() - self.wheel.start) as f64 / length).min(1.0) };
        let odds = self.query("wheels", json!([]));
        let animations = flag(&self.query("settings", json!([])), "animations");
        for (w, (wheel, odds)) in arr(&defs, "wheels").iter().zip(odds.as_array().into_iter().flatten()).enumerate() {
            let id = text_of(wheel, "id");
            let (x, cost) = (204 + w as i32 * 540, num(wheel, "cost"));
            let odds: Vec<f64> = odds.as_array().into_iter().flatten().filter_map(Value::as_f64).collect();
            let total: f64 = odds.iter().sum();
            let widths: Vec<f64> = odds.iter().map(|v| v / total * 360.0).collect();
            let colors: Vec<_> = (0..widths.len()).map(|i| rgb(SLICE_COLORS[i % 5])).collect();
            let angle = self.wheel.angle.get(id).copied().unwrap_or(0.0);
            let mut turn = angle;
            if self.wheel.spinning == id && progress < 1.0 {
                let eased = 1.0 - (1.0 - progress).powi(3);
                turn = self.wheel.from + (angle - self.wheel.from) * eased;
            }
            self.ui.bold(text_of(wheel, "name"), x, 150, 20, t.text, 0);
            self.ui.pie(id, r(x, 192, 280, 280), &widths, &colors, turn);
            let mut start = 0.0;
            let slices = arr(wheel, "slices");
            for (width, slice) in widths.iter().zip(slices) {
                let a = (start + width / 2.0 + turn).to_radians();
                self.ui.text(
                    &prize_icon(text_of(slice, "prize")),
                    x + 140 + (a.sin() * 100.0) as i32 - 11,
                    332 - (a.cos() * 100.0) as i32 - 11,
                    20,
                    t.text,
                    0,
                );
                start += width;
            }
            self.ui.fill(r(x + 134, 182, 12, 18), t.text);
            self.ui.fill(r(x + 137, 200, 6, 8), t.text);
            for (k, times) in [1, 10].into_iter().enumerate() {
                let label = format!("Spin {times} \u{b7} {}g", cost * times);
                let can = progress >= 1.0 && num(&state, "gold") >= cost * times;
                if self.ui.button(&format!("spin:{id}{times}"), r(x + k as i32 * 142, 486, 138, 42), &label, look(15).enabled(can).primary(true)) {
                    if let Some(result) = self.act_result("spin", json!({"wheelId": id, "times": times})) {
                        let last = num(&result, "last").max(0) as usize;
                        let before: f64 = widths.iter().take(last).sum();
                        self.wheel.from = angle;
                        let to = angle - (angle % 360.0) + 1800.0 - (before + widths.get(last).map_or(0.0, |w| w / 2.0));
                        self.wheel.angle.insert(id.into(), to);
                        self.wheel.message = text_of(&result, "message").into();
                        if times == 1 && animations {
                            self.wheel.spinning = id.into();
                            self.wheel.start = self.ticks();
                        } else {
                            let m = self.wheel.message.clone();
                            self.say(m);
                        }
                    }
                    return;
                }
            }
            let mut y = 192;
            for ((width, color), slice) in widths.iter().zip(&colors).zip(slices) {
                self.ui.fill(r(x + 294, y + 3, 10, 10), *color);
                let prize = text_of(slice, "prize");
                let line = format!("{} {}: {:.1}%", prize_icon(prize), prize_name(prize, num(slice, "quantity")), width / 3.6);
                self.ui.text(&line, x + 310, y, 14, t.text, 225);
                y += 26;
            }
        }
        if !self.wheel.spinning.is_empty() && progress >= 1.0 {
            self.wheel.spinning.clear();
            let m = self.wheel.message.clone();
            self.say(m);
        }
    }

    pub fn battle(&mut self) {
        let t = self.ui.theme;
        let (defs, state) = (self.defs.clone(), self.state.clone());
        let items = arr(&defs, "items");
        let battle = &state["battle"];
        if !battle.is_object() {
            self.heading("Battle", false);
            let best = num(&state, "stage");
            let line = format!("Highest stage cleared: {best}. Everyone is healed after each fight. Town defense cuts the damage you take.");
            self.ui.text(&line, 204, 56, 16, t.muted, 1060);
            if !arr(&state, "party").iter().any(Value::is_string) {
                self.ui.text("Put someone in your party first.", 204, 90, 18, t.text, 0);
                if self.ui.button("toparty", r(204, 126, 200, 44), "Open My Party", look(18).primary(true)) {
                    self.show("party");
                }
                return;
            }
            let stage = (if self.battle_stage != 0 { self.battle_stage } else { best + 1 }).min(best + 1).max(1);
            if self.ui.button("stage:down", r(204, 92, 56, 46), "-", look(24).enabled(stage > 1)) {
                self.battle_stage = stage - 1;
            }
            let label = format!("Stage {stage}{}", if stage % 5 == 0 { " (boss)" } else { "" });
            self.ui.centered(&label, r(268, 92, 200, 46), 20, t.text, true);
            if self.ui.button("stage:up", r(476, 92, 56, 46), "+", look(24).enabled(stage < best + 1)) {
                self.battle_stage = stage + 1;
            }
            if self.ui.button("fight", r(552, 92, 200, 46), "Fight \u{25b8}", look(20).primary(true)) {
                self.battle_stage = 0;
                self.act("battleStart", json!({"stage": stage}));
                return;
            }
            self.ui.bold("What each element is strong against", 204, 170, 20, t.text, 0);
            let mut y = 204;
            for (name, against) in defs.get("strong").and_then(Value::as_object).into_iter().flatten() {
                let against: Vec<&str> = against.as_array().into_iter().flatten().filter_map(Value::as_str).collect();
                if against.is_empty() {
                    continue;
                }
                self.ui.text(&format!("{name}: {}", against.join(", ")), 204, y, 17, t.muted, 0);
                y += 30;
            }
            return;
        }
        let (stage, active, target, pp) = (num(battle, "stage"), num(battle, "active"), num(battle, "target"), num_or(&defs, "pp", 5));
        self.heading(&format!("Stage {stage}"), false);
        let (team, foes) = (arr(battle, "team"), arr(battle, "foes"));
        let (Some(you), Some(them)) = (team.get(active.max(0) as usize), foes.get(target.max(0) as usize)) else { return };
        let side = |app: &mut App, x: i32, who: &Value, under: &str| {
            app.ui.bold(text_of(who, "name"), x, 352, 18, t.text, 280);
            app.ui.text(under, x, 378, 14, t.muted, 280);
            app.ui.text(&format!("HP {}/{}", num(who, "hp"), num(who, "maxHp")), x, 400, 14, t.text, 0);
            let part = num(who, "hp") as f64 / num_or(who, "maxHp", 1).max(1) as f64;
            app.ui.bar(r(x, 420, 280, 12), part, rgb(if part > 0.3 { 0x4fae8a } else { 0xd9534f }));
        };
        self.ui.boxed(r(204, 56, 280, 288), t.card, t.border, 12, 2);
        self.art(text_of(you, "art"), r(207, 59, 274, 282), false);
        let mut under = format!("{} \u{b7} PP {}/{pp}", text_of(you, "element"), num(you, "pp"));
        if flag(you, "poisoned") {
            under += " \u{b7} poisoned";
        }
        side(self, 204, you, &under);
        self.ui.centered("VS", r(484, 170, 80, 40), 24, t.gold, true);
        self.ui.boxed(r(564, 56, 280, 288), t.card, t.border, 12, 2);
        self.ui.text(text_of(them, "icon"), 624, 116, 156, t.text, 0);
        let left = foes.iter().filter(|f| num(f, "hp") > 0).count();
        side(self, 564, them, &format!("{} \u{b7} {left} left", text_of(them, "element")));
        // What has happened, newest at the bottom.
        self.ui.round(r(860, 56, 410, 376), t.panel, 12);
        let log = arr(battle, "log");
        let mut y = 68;
        for line in &log[log.len().saturating_sub(9)..] {
            if y >= 400 {
                break;
            }
            y = self.ui.wrapped(line.as_str().unwrap_or(""), 872, y, 388, 14, t.text) + 4;
        }

        let over = text_of(battle, "over");
        if !over.is_empty() {
            let mut text = if over == "lost" { "Your team was beaten. Nothing is lost." } else { "You left the fight." }.to_string();
            if over == "won" {
                let won = self.query("rewards", json!([stage]));
                let prize = won.get("item").and_then(Value::as_str).and_then(|i| by_id(items, i));
                text = format!("Victory! {} gold and {} XP each", num(&won, "gold"), num(&won, "xp"));
                if let Some(prize) = prize {
                    text += &format!(", plus {}", text_of(prize, "name"));
                }
                text += ".";
            }
            self.ui.bold(&text, 204, 456, 21, t.text, 1060);
            if self.ui.button("continue", r(204, 496, 220, 46), "Continue", look(20).primary(true)) {
                self.act("battleEnd", json!({}));
            }
            return;
        }
        let element = text_of(you, "element");
        let skill = format!("{} skill", if element == "None" { "Power" } else { element });
        if !self.ui.shown("strike") {
            self.ui.focus("strike"); // a fight opens on an attack
        }
        let mut sent = None;
        if self.ui.button("strike", r(204, 450, 180, 48), "Strike", look(19).primary(true)) {
            sent = Some(json!({"move": "strike"}));
        } else if self.ui.button("skill", r(394, 450, 220, 48), &skill, look(19).enabled(num(you, "pp") > 0).primary(true)) {
            sent = Some(json!({"move": "skill"}));
        } else if self.ui.button("guard", r(624, 450, 130, 48), "Guard", Look::default()) {
            sent = Some(json!({"move": "guard"}));
        } else if self.ui.button("flee", r(764, 450, 120, 48), "Flee", Look::default()) {
            sent = Some(json!({"move": "flee"}));
        }
        let mut x = 204;
        for it in items {
            let id = text_of(it, "id");
            if sent.is_some() || text_of(it, "kind") != "combat" || self.owned(id) == 0 {
                continue;
            }
            let label = format!("{} {} ({})", text_of(it, "icon"), text_of(it, "name"), self.owned(id));
            if self.ui.button(&format!("use:{id}"), r(x, 508, 258, 42), &label, look(16)) {
                sent = Some(json!({"move": "item", "itemId": id}));
            }
            x += 266;
        }
        let mut k = 0;
        for (i, one) in team.iter().enumerate() {
            if sent.is_some() || i as i32 == active || num(one, "hp") <= 0 {
                continue;
            }
            let label = format!("Switch to {} ({} HP)", text_of(one, "name"), num(one, "hp"));
            if self.ui.button(&format!("switch:{i}"), r(204 + (k % 3) * 356, 560 + (k / 3) * 50, 348, 42), &label, look(16)) {
                sent = Some(json!({"move": "switch", "index": i}));
            }
            k += 1;
        }
        if let Some(sent) = sent {
            self.act("battleMove", sent);
        }
    }
}
