//! Chess, checkers, solitaire, Chinese checkers and Waifu Stack-Off.

use crate::app::{arr, by_id, flag, num, num_or, text_of, App};
use crate::pad::{Button, Style};
use crate::ui::{look, r, rgb, rgba, Look, R};
use serde_json::{json, Value};

pub struct Games {
    opponent: String,
    pub held: Value, // what is picked up on a board
    promo: String,
    stack: Value,     // the falling blocks as last heard of
    pub paused: bool, // the blocks
    at: u64,
    seated: String, // the board the cursor has been put on
}

impl Default for Games {
    fn default() -> Games {
        Games { opponent: String::new(), held: Value::Null, promo: "queen".into(), stack: Value::Null, paused: true, at: 0, seated: String::new() }
    }
}

const BLOCKS: [u32; 8] = [0x000000, 0xff6fa8, 0xffb84d, 0xffe45c, 0x63d98a, 0x4fc3e8, 0x8f8bff, 0xd27bff];
const GLYPHS: [(char, &str); 6] = [('k', "\u{265a}"), ('q', "\u{265b}"), ('r', "\u{265c}"), ('b', "\u{265d}"), ('n', "\u{265e}"), ('p', "\u{265f}")];
const RANKS: [&str; 13] = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS: [&str; 4] = ["\u{2660}", "\u{2665}", "\u{2666}", "\u{2663}"];

fn int(v: &Value) -> i64 {
    v.as_f64().map_or(0, |n| n as i64)
}

impl App {
    pub fn in_match(&self) -> bool {
        self.state.get("match").is_some_and(|m| m.is_object() && text_of(m, "over").is_empty())
    }

    /// Writes the boards down.
    pub fn stack_sync(&mut self) {
        if !self.playing || !self.games.stack.is_object() || !self.in_match() {
            return;
        }
        let done = self.js.call("stackPos", json!([])).and_then(|pos| {
            if pos.is_null() {
                return Ok(None);
            }
            self.js.call("act", json!(["gameSync", {"pos": pos}])).map(Some)
        });
        match done {
            Ok(Some(mut reply)) => self.take_state(&mut reply),
            Ok(None) => {}
            Err(e) => self.say(e),
        }
    }

    /// And lets them go.
    pub fn stack_stop(&mut self) {
        if !self.games.stack.is_object() {
            return;
        }
        self.stack_sync();
        self.attempt(|a| a.js.call("stackForget", json!([])).map(drop));
        self.games.stack = Value::Null;
        self.games.paused = true;
    }

    /// Asks the falling blocks to do something, and keeps what they look like now.
    fn stack_call(&mut self, name: &str, args: Value) {
        self.attempt(|a| {
            a.games.stack = a.js.call(name, args)?;
            Ok(())
        });
    }

    fn start_game(&mut self, kind: &str, who: &str) {
        self.games.held = Value::Null;
        self.stack_stop();
        self.act("gameStart", json!({"kind": kind, "characterId": who}));
    }

    fn move_in_game(&mut self, m: Value) {
        self.games.held = Value::Null;
        self.act("gameMove", json!({"move": m}));
    }

    /// The card of one of the characters, and the character.
    fn playmate(&self, id: &str) -> Option<(Value, Value)> {
        let ch = by_id(arr(&self.state, "characters"), id)?;
        let card = by_id(arr(&self.state, "cards"), text_of(ch, "cardId"))?;
        Some((ch.clone(), card.clone()))
    }

    fn playmate_name(&self, id: &str) -> String {
        self.playmate(id).map_or_else(|| "?".into(), |(ch, c)| format!("{} #{}", text_of(&c, "name"), num_or(&ch, "serial", 1)))
    }

    pub fn games(&mut self) {
        let (state, kinds) = (self.state.clone(), self.query("gameKinds", json!([])));
        let game = &state["match"];
        if !game.is_object() {
            self.games.seated.clear();
            self.choose_game(kinds.as_array().map_or(&[], Vec::as_slice));
            return;
        }

        // ---- A match ----
        let t = self.ui.theme;
        let (kind, over, who) = (text_of(game, "kind"), text_of(game, "over"), text_of(game, "characterId"));
        let info = by_id(kinds.as_array().map_or(&[], Vec::as_slice), kind).cloned().unwrap_or(Value::Null);
        let Some((ch, c)) = self.playmate(who) else { return };
        self.heading(text_of(&info, "name"), false);
        let pos = &game["pos"];

        if kind == "stack" && !self.games.stack.is_object() {
            self.stack_call("stackView", json!([]));
            self.games.paused = true;
        }
        let stacking = kind == "stack" && self.games.stack.is_object();

        self.ui.boxed(r(204, 56, 220, 260), t.card, t.border, 12, 2);
        self.art(text_of(&c, "art"), r(207, 59, 214, 254), false);
        self.ui.bold(text_of(&c, "name"), 204, 324, 19, t.text, 220);
        let max = num_or(&self.defs, "maxBond", 100);
        self.ui.text(&format!("Affection {}/{max}", num(&ch, "bond")), 204, 350, 14, t.muted, 0);
        self.ui.bar(r(204, 372, 220, 8), num(&ch, "bond") as f64 / max as f64, rgb(0xe0588f));
        let said = if stacking && over.is_empty() { text_of(&self.games.stack, "said").to_string() } else { text_of(game, "line").to_string() };
        let y = (self.ui.wrapped(&format!("\"{said}\""), 204, 390, 222, 15, t.gold) + 10).max(470);
        if !over.is_empty() {
            let verdict = match over {
                "won" => format!("You won {} gold.", num(&info, "gold")),
                "lost" => "You lost.".into(),
                _ => "A draw.".into(),
            };
            self.ui.bold(&verdict, 204, y, 19, t.text, 230);
            if self.ui.button("again", r(204, y + 34, 220, 42), "Play again", look(17).primary(true)) {
                return self.start_game(kind, who);
            }
            if self.ui.button("leave", r(204, y + 84, 220, 42), "Back to games", Look::default()) {
                self.stack_stop();
                self.act("gameLeave", json!({}));
                return;
            }
        } else {
            if self.ui.button("save", r(204, y, 220, 40), "Save", look(17).primary(true)) {
                self.games.paused = true;
                self.stack_sync();
                self.act("gameSave", json!({}));
                return;
            }
            fn quit(a: &mut App) -> Result<(), String> {
                a.games.held = Value::Null;
                // The board on screen is let go, so what was not saved is not kept.
                a.attempt(|a| a.js.call("stackForget", json!([])).map(drop));
                a.games.stack = Value::Null;
                a.games.paused = true;
                a.act("gameExit", json!({}));
                Ok(())
            }
            if self.ui.button("exit", r(204, y + 48, 220, 40), "Exit", Look::default()) {
                self.games.paused = true;
                self.stack_sync();
                if self.query("unsaved", json!([])).as_bool() == Some(true) {
                    self.sure("Exit without saving?", quit);
                } else {
                    let _ = quit(self);
                }
                return;
            }
            if self.ui.button("giveup", r(204, y + 96, 220, 40), "Give up", Look::default()) {
                self.games.paused = true;
                self.sure("Really give up?", |a| {
                    a.games.held = Value::Null;
                    a.stack_sync();
                    a.act("gameResign", json!({}));
                    a.games.stack = Value::Null;
                    Ok(())
                });
                return;
            }
        }

        let moves = self.query("gameMoves", json!([]));
        let moves: &[Value] = moves.as_array().map_or(&[], Vec::as_slice);
        // A new board of checkers starts the cursor on a piece of yours that can move.
        if !over.is_empty() {
            self.games.seated.clear();
        } else if (kind == "checkers" || kind == "chinese") && !moves.is_empty() {
            let seat = format!("{kind}{who}");
            if self.games.seated != seat || self.ui.focused().is_empty() {
                self.games.seated = seat;
                let to = format!("{}:{}", if kind == "checkers" { "s" } else { "h" }, num(&moves[0], "from"));
                self.ui.focus(&to);
            }
        }
        if over.is_empty() && !self.games.held.is_null() && self.back() {
            self.games.held = Value::Null;
        }
        // A new board takes the choice from the button that opened it.
        if (kind == "chess" || kind == "checkers") && over.is_empty() && !moves.is_empty() {
            let at = self.ui.focused();
            if at.is_empty() || at == "again" || at.starts_with("play:") {
                let to = format!("s:{}", num(&moves[0], "from"));
                self.ui.focus(&to);
            }
        }
        let last: Vec<i64> = arr(game, "last").iter().map(int).collect();
        match kind {
            "chess" | "checkers" => self.board_game(kind == "chess", pos, moves, &last, over),
            "chinese" => self.chinese(pos, moves, &last, over),
            "solitaire" => self.solitaire(pos, moves, over),
            _ if stacking => self.stack_off(over),
            _ => {}
        }
    }

    /// Choosing who to play with, and what.
    fn choose_game(&mut self, kinds: &[Value]) {
        let t = self.ui.theme;
        let state = self.state.clone();
        self.heading("Games", false);
        let ids = self.query("collection", json!([{"sort": "bond"}]));
        let ids: &[Value] = ids.as_array().map_or(&[], Vec::as_slice);
        if ids.is_empty() {
            self.ui.text("Keep a character first, then they can play with you.", 204, 60, 18, t.muted, 0);
            return;
        }
        let mut y = 52;
        let saved = arr(&state, "saved");
        if !saved.is_empty() && self.ui.button("saved", r(204, y, 260, 36), &format!("Saved games ({})", saved.len()), look(15)) {
            let mut options = Vec::new();
            let mut games = Vec::new();
            for m in saved {
                let kind = text_of(m, "kind");
                let name = by_id(kinds, kind).map_or("", |k| text_of(k, "name"));
                options.push(format!("{name} with {}", self.playmate_name(text_of(m, "characterId"))));
                games.push((kind.to_string(), text_of(m, "characterId").to_string()));
            }
            self.pick("Continue which game?", options, -1, move |a, i| {
                a.games.held = Value::Null;
                if let Some((kind, who)) = games.get(i) {
                    a.act("gameResume", json!({"kind": kind, "characterId": who}));
                }
                Ok(())
            });
            return;
        }
        y += 44;
        let opponent = self.games.opponent.clone();
        if !opponent.is_empty() && by_id(arr(&state, "characters"), &opponent).is_some() {
            let line = format!("What will you play with {}?  Playing raises their affection.", self.playmate_name(&opponent));
            self.ui.text(&line, 204, y, 17, t.text, 0);
            y += 28;
            let mut x = 204;
            for k in kinds {
                let id = text_of(k, "id");
                let kept = saved.iter().any(|m| text_of(m, "kind") == id && text_of(m, "characterId") == opponent);
                if self.ui.button(&format!("play:{id}"), r(x, y, 206, 42), text_of(k, "name"), look(16).primary(true)) {
                    if !kept {
                        return self.start_game(id, &opponent);
                    }
                    let (kind, who) = (id.to_string(), opponent.clone());
                    self.pick(
                        format!("There is a saved game of {}.", text_of(k, "name")),
                        vec!["Continue it".into(), "Start over (the saved game is thrown away)".into()],
                        0,
                        move |a, i| {
                            a.games.held = Value::Null;
                            if i == 0 {
                                a.act("gameResume", json!({"kind": kind, "characterId": who}));
                            } else {
                                a.start_game(&kind, &who);
                            }
                            Ok(())
                        },
                    );
                    return;
                }
                let about = if kept {
                    "Saved game: press to continue.".to_string()
                } else {
                    format!("{} Win: {} gold.", text_of(k, "about"), num(k, "gold"))
                };
                self.ui.wrapped(&about, x + 2, y + 48, 202, 13, t.muted);
                x += 214;
            }
            y += 100;
        } else {
            self.ui.text("Pick who to play with. Playing raises their affection.", 204, y, 17, t.muted, 0);
            y += 34;
        }
        let per = if self.games.opponent.is_empty() { 12 } else { 6 };
        self.pager(ids.len(), per, 670);
        let from = (self.page * per) as usize;
        for (k, id) in ids.iter().skip(from).take(per as usize).enumerate() {
            let id = id.as_str().unwrap_or("");
            let Some((ch, c)) = self.playmate(id) else { continue };
            let k = k as i32;
            let at = r(204 + (k % 6) * 178, y + (k / 6) * 232, 168, 222);
            let title = format!("{} \u{b7} {} \u{2665}", text_of(&c, "name"), num(&ch, "bond"));
            if self.tile(&format!("opp:{id}"), at, &c, &title) {
                self.games.opponent = id.into();
                self.page = 0;
                if let Some(first) = kinds.first() {
                    self.return_focus = format!("play:{}", text_of(first, "id"));
                }
            }
        }
    }

    fn board_game(&mut self, chess: bool, pos: &Value, moves: &[Value], last: &[i64], over: &str) {
        let t = self.ui.theme;
        let board = arr(pos, "board");
        // Checkers: what is held is the piece and the landings so far.
        let from = self.games.held.get(0).map_or(-1, int);
        let path: Vec<i64> = self.games.held.as_array().into_iter().flatten().skip(1).map(int).collect();
        let mut targets = Vec::new();
        let mut open = Vec::new();
        let steps_of = |m: &Value| -> Vec<i64> { arr(m, "path").iter().map(int).collect() };
        for m in moves {
            if i64::from(m.get("from").map_or(-1, |v| int(v) as i32)) != from {
                continue;
            }
            if chess {
                targets.push(i64::from(num(m, "to")));
                continue;
            }
            let steps = steps_of(m);
            if steps.len() <= path.len() || steps[..path.len()] != path[..] {
                continue;
            }
            // A jump chain can be finished in one go as well as landing by landing.
            targets.push(steps[path.len()]);
            targets.extend(steps.last());
            open.push(m);
        }
        let (cell, left, top) = (78, 500, 56);
        for (i, piece) in board.iter().take(64).enumerate() {
            let i = i as i32;
            let n = i64::from(i);
            let at = r(left + (i % 8) * cell, top + (i / 8) * cell, cell, cell);
            let piece = piece.as_str().unwrap_or("");
            let id = format!("s:{i}");
            let dark = ((i >> 3) + (i & 7)) % 2 == 1;
            let mut color = rgb(if dark { 0x7a5a78 } else { 0xe8d8d0 });
            if last.contains(&n) {
                color = rgb(if dark { 0x9a7a40 } else { 0xf0dc90 });
            }
            if n == from || path.contains(&n) {
                color = rgb(0xe0588f);
            }
            self.ui.fill(at, color);
            let hit = self.ui.area(&id, at, over.is_empty());
            if targets.contains(&n) {
                self.ui.round(r(at.x + cell / 2 - 12, at.y + cell / 2 - 12, 24, 24), rgb(0x3fbf7f), 12);
            }
            if let Some(first) = piece.chars().next() {
                if chess {
                    let white = first.is_ascii_uppercase();
                    let glyph = GLYPHS.iter().find(|g| g.0 == first.to_ascii_lowercase()).map_or("", |g| g.1);
                    let x = at.x + (cell - self.ui.text_width(glyph, 60)) / 2;
                    for dx in [-2, 0, 2] {
                        for dy in [-2, 0, 2] {
                            self.ui.text(glyph, x + dx, at.y + 6 + dy, 60, rgb(if white { 0x222028 } else { 0xf4f0f8 }), 0);
                        }
                    }
                    self.ui.text(glyph, x, at.y + 6, 60, rgb(if white { 0xffffff } else { 0x222028 }), 0);
                } else {
                    let mine = first.eq_ignore_ascii_case(&'r');
                    self.ui.round(at.grow(-10), rgb(if mine { 0x222028 } else { 0xffffff }), (cell - 20) / 2);
                    self.ui.round(at.grow(-13), rgb(if mine { 0xfaf6f8 } else { 0x3a3044 }), (cell - 26) / 2);
                    if first.is_ascii_uppercase() {
                        self.ui.centered("\u{2605}", at, 34, rgb(0xd9a520), true);
                    }
                }
            }
            self.ui.outline(&id, at.grow(-4));
            if !hit {
                continue;
            }
            if targets.contains(&n) {
                if chess {
                    let promo = if self.games.promo == "knight" { "n" } else { &self.games.promo[..1] }.to_string();
                    return self.move_in_game(json!({"from": from, "to": i, "promo": promo}));
                }
                // A landing on the way is remembered; the end of a chain makes the move.
                let mut so = path.clone();
                so.push(n);
                if let Some(m) = open.iter().find(|m| steps_of(m) == so) {
                    return self.move_in_game(json!({"from": from, "path": m["path"]}));
                }
                if !open.iter().any(|m| steps_of(m).get(path.len()) == Some(&n)) {
                    if let Some(m) = open.iter().find(|m| steps_of(m).last() == Some(&n)) {
                        return self.move_in_game(json!({"from": from, "path": m["path"]}));
                    }
                }
                let mut next = vec![from];
                next.extend(so);
                self.games.held = json!(next);
                return;
            }
            self.games.held = if moves.iter().any(|m| m.get("from").map(int) == Some(n)) { json!([i]) } else { Value::Null };
            return;
        }
        if chess {
            self.ui.wrapped("A pawn that crosses becomes", 1134, 56, 136, 12, t.muted);
            let options = ["queen", "rook", "bishop", "knight"].map(String::from).to_vec();
            let promo = self.games.promo.clone();
            self.chooser("promo", r(1134, 90, 136, 36), "", options, &promo, "", |a, v| {
                a.games.promo = v;
                Ok(())
            });
        }
        let help = format!("Press a piece, then where it goes. {}", if chess { "You play white." } else { "Jumps must be taken." });
        self.ui.text(&help, left, 692, 15, t.muted, 0);
    }

    fn chinese(&mut self, pos: &Value, moves: &[Value], last: &[i64], over: &str) {
        let t = self.ui.theme;
        let holes = self.query("holes", json!([]));
        let board = arr(pos, "board");
        let from = self.games.held.as_f64().map_or(-1, |n| n as i64);
        let targets: Vec<i64> = moves.iter().filter(|m| m.get("from").map(int) == Some(from)).map(|m| i64::from(num(m, "to"))).collect();
        for (i, (hole, peg)) in holes.as_array().into_iter().flatten().zip(board).enumerate() {
            let n = i as i64;
            let (hx, hy, hz) = (num(hole, "x"), num(hole, "y"), num(hole, "z"));
            let at = r(470 + ((hx - hy + 12) as f64 / 26.0 * 760.0) as i32, 56 + ((hz + 8) as f64 / 17.0 * 630.0) as i32, 34, 34);
            let peg = peg.as_str().unwrap_or("");
            let id = format!("h:{i}");
            let hit = self.ui.area(&id, at, over.is_empty());
            let mut color = if !(-4..5).contains(&hz) { t.border } else { t.line };
            if targets.contains(&n) {
                color = rgb(0x3fbf7f);
            }
            if last.contains(&n) {
                color = rgb(0xd9a520);
            }
            if n == from {
                color = rgb(0xe0588f);
            }
            self.ui.round(at, color, 17);
            if !peg.is_empty() {
                self.ui.round(at.grow(-6), rgb(if peg == "r" { 0xffffff } else { 0x4a89d9 }), 11);
            }
            self.ui.outline(&id, at);
            if !hit {
                continue;
            }
            if targets.contains(&n) {
                return self.move_in_game(json!({"from": from, "to": n}));
            }
            self.games.held = if moves.iter().any(|m| m.get("from").map(int) == Some(n)) { json!(n) } else { Value::Null };
            return;
        }
        self.ui.text("Your pegs are white. Race them to the far point.", 470, 692, 15, t.muted, 0);
    }

    /// A card or a gap of solitaire; true when pressed. A negative card is face down.
    fn playing_card(&mut self, id: &str, at: R, card: i32, blank: &str, chosen: bool, enabled: bool) -> bool {
        let t = self.ui.theme;
        let hit = self.ui.area(id, at, enabled);
        let face = rgb(if card >= 0 {
            0xfaf7f2
        } else if card == -2 {
            0x2a2433
        } else {
            0x6d4a7e
        });
        self.ui.boxed(at, face, rgb(if chosen { 0xe0588f } else { 0x8a7a92 }), 8, if chosen { 4 } else { 1 });
        if card >= 0 {
            let suit = (card / 13) as usize % 4;
            let ink = rgb(if suit == 1 || suit == 2 { 0xc0303c } else { 0x222028 });
            self.ui.bold(&format!("{}{}", RANKS[card as usize % 13], SUITS[suit]), at.x + 8, at.y + 5, 22, ink, 0);
        } else if !blank.is_empty() {
            self.ui.centered(blank, at, 26, t.muted, true);
        }
        self.ui.outline(id, at);
        hit
    }

    /// A press on a card or place of solitaire: a move, or picking up.
    fn press_card(&mut self, moves: &[Value], from: Value, to: Value) {
        let legal = |from: &Value, to: &Value| moves.iter().any(|m| &m["from"] == from && &m["to"] == to);
        let held = self.games.held.clone();
        if held.is_object() && !to.is_null() && legal(&held, &to) {
            return self.move_in_game(json!({"from": held, "to": to}));
        }
        // Pressing the same card twice sends it to its foundation.
        let home = json!({"pile": "home"});
        if !from.is_null() && held == from && legal(&from, &home) {
            return self.move_in_game(json!({"from": from, "to": home}));
        }
        self.games.held = if from.is_null() || held == from { Value::Null } else { from };
    }

    fn solitaire(&mut self, pos: &Value, moves: &[Value], over: &str) {
        let t = self.ui.theme;
        let (w, h, left, gap) = (96, 112, 500, 108);
        let playing = over.is_empty();
        let same = |a: &App, from: &Value| a.games.held.is_object() && &a.games.held == from;
        let (stock, waste, home, columns) = (arr(pos, "stock"), arr(pos, "waste"), arr(pos, "home"), arr(pos, "columns"));
        let (card, blank) = if stock.is_empty() { (-2, "\u{21bb}".to_string()) } else { (-1, stock.len().to_string()) };
        if self.playing_card("stock", r(left, 56, w, h), card, &blank, false, playing) || (self.ui.input.alt && playing) {
            return self.move_in_game(json!({"draw": true}));
        }
        let from_waste = json!({"pile": "waste"});
        let top = waste.last().map_or(-2, |v| int(v) as i32);
        let chosen = same(self, &from_waste);
        if self.playing_card("waste", r(left + gap, 56, w, h), top, "", chosen, playing) {
            return self.press_card(moves, if waste.is_empty() { Value::Null } else { from_waste }, Value::Null);
        }
        for (i, pile) in home.iter().take(4).enumerate() {
            let from = json!({"pile": "home", "i": i});
            let pile = pile.as_array().map_or(&[][..], Vec::as_slice);
            let top = pile.last().map_or(-2, |v| int(v) as i32);
            let chosen = same(self, &from);
            if self.playing_card(&format!("home:{i}"), r(left + (3 + i as i32) * gap, 56, w, h), top, SUITS[i], chosen, playing) {
                return self.press_card(moves, if pile.is_empty() { Value::Null } else { from }, json!({"pile": "home"}));
            }
        }
        for (i, column) in columns.iter().take(7).enumerate() {
            let (down, up) = (arr(column, "down"), arr(column, "up"));
            let to = json!({"pile": "column", "i": i});
            let x = left + i as i32 * gap;
            let mut cy = 182;
            for _ in down {
                self.ui.boxed(r(x, cy, w, h), rgb(0x6d4a7e), rgb(0x8a7a92), 8, 1);
                cy += 11;
            }
            for (n, card) in up.iter().enumerate() {
                let from = json!({"pile": "column", "i": i, "count": up.len() - n});
                let id = format!("col:{i}:{n}");
                let last = n + 1 == up.len();
                // Only the strip that shows can be touched on a card under another.
                let at = r(x, cy + n as i32 * 27, w, h);
                let strip = r(at.x, at.y, at.w, if last { at.h } else { 27 });
                let hit = self.ui.area(&id, strip, playing);
                let number = int(card) as i32;
                let suit = (number / 13) as usize % 4;
                let chosen = same(self, &from);
                self.ui.boxed(at, rgb(0xfaf7f2), rgb(if chosen { 0xe0588f } else { 0x8a7a92 }), 8, if chosen { 4 } else { 1 });
                let ink = rgb(if suit == 1 || suit == 2 { 0xc0303c } else { 0x222028 });
                self.ui.bold(&format!("{}{}", RANKS[number as usize % 13], SUITS[suit]), at.x + 8, at.y + 3, 21, ink, 0);
                self.ui.outline(&id, strip);
                if hit {
                    return self.press_card(moves, from, to);
                }
            }
            if up.is_empty() && self.playing_card(&format!("gap:{i}"), r(x, cy, w, h), -2, "", false, playing) {
                return self.press_card(moves, Value::Null, to);
            }
        }
        let help = format!(
            "Press a card, then where it goes. Press it twice for its foundation. You win once every card is face up. {} draws.",
            self.ui.pads.name(Button::Alt)
        );
        self.ui.text(&help, left, 694, 14, t.muted, 770);
    }

    /// Waifu Stack-Off.
    fn stack_off(&mut self, over: &str) {
        let t = self.ui.theme;
        let input = self.ui.input;
        let finished = !over.is_empty();
        if !finished && !self.games.paused {
            // The pad and keys belong to the blocks while they fall.
            for (pressed, what) in
                [(input.dx < 0, "left"), (input.dx > 0, "right"), (input.dy < 0 || input.accept, "turn"), (input.dy > 0, "down"), (input.alt, "drop")]
            {
                if pressed {
                    self.stack_call("stackDo", json!([what]));
                }
            }
            if self.back() || input.pause {
                self.games.paused = true;
                self.ui.focus("stock"); // so that A resumes
            }
            self.ui.take();
            let now = self.ticks();
            let passed = (now - self.games.at).min(100);
            self.games.at = now;
            if !self.games.paused && passed > 0 {
                self.stack_call("stackTick", json!([passed]));
                if flag(&self.games.stack, "over") {
                    self.games.paused = true;
                    let mut pos = Value::Null;
                    self.attempt(|a| {
                        pos = a.js.call("stackPos", json!([]))?;
                        Ok(())
                    });
                    self.act("gameMove", json!({"move": {"pos": pos}}));
                    return;
                }
                if flag(&self.games.stack, "due") {
                    self.stack_sync();
                }
            }
        } else if !finished && (input.pause || input.alt) {
            self.games.paused = false;
            self.games.at = self.ticks();
        }
        let stack = self.games.stack.clone();
        let size = 33;
        let (wide, tall, heart_at) = (num_or(&stack, "wide", 9), num_or(&stack, "tall", 17), num_or(&stack, "heartAt", 10).max(1));
        let square = |a: &mut App, x: i32, y: i32, value: i32, alpha: u8| {
            let color = rgba(BLOCKS[(value % heart_at) as usize % 8], alpha);
            a.ui.round(r(x + 1, y + 1, size - 2, size - 2), color, if alpha == 255 { 8 } else { 0 });
            if value > heart_at {
                a.ui.centered("\u{2665}", r(x, y, size, size), 22, rgb(0xffffff), true);
            }
        };
        let cell = |v: &Value| (v.get(0).map_or(0, int) as i32, v.get(1).map_or(0, int) as i32);
        let (you, them) = (&stack["you"], &stack["them"]);
        for (s, x, label) in [(you, 456, "You"), (them, 973, "Them")] {
            let line = format!("{label}: {}{}", num(s, "score"), if flag(s, "dead") { " (out)" } else { "" });
            self.ui.bold(&line, x, 54, 18, t.text, 0);
            let top = 82;
            self.ui.fill(r(x, top, wide * size, tall * size), rgb(0x000000));
            for (i, value) in arr(s, "board").iter().enumerate() {
                let (i, value) = (i as i32, int(value) as i32);
                if value != 0 {
                    square(self, x + (i % wide) * size, top + (i / wide) * size, value, 255);
                }
            }
            for c in arr(s, "ghost") {
                let (cx, cy) = cell(c);
                square(self, x + cx * size, top + cy * size, num(s, "kind") + 1, 70);
            }
            for (k, c) in arr(s, "cells").iter().enumerate() {
                let (cx, cy) = cell(c);
                let heart = if k as i32 == num_or(s, "heart", -1) { heart_at } else { 0 };
                square(self, x + cx * size, top + cy * size, num(s, "kind") + 1 + heart, 255);
            }
        }
        let left = num(&stack, "left");
        self.ui.centered(&format!("{}:{:02}", left / 60, left % 60), r(770, 90, 190, 40), 30, t.text, true);
        self.ui.centered(if self.games.paused && !finished { "paused" } else { "" }, r(770, 134, 190, 24), 15, t.muted, false);
        self.ui.centered("Next", r(770, 170, 190, 24), 15, t.muted, false);
        for (k, c) in arr(you, "next").iter().enumerate() {
            let (cx, cy) = cell(c);
            let color = rgb(BLOCKS[(num(you, "nextKind") + 1) as usize % 8]);
            self.ui.round(r(833 + cx * 22, 200 + cy * 22, 20, 20), color, 5);
            if k as i32 == num_or(you, "nextHeart", -1) {
                self.ui.text("\u{2665}", 836 + cx * 22, 201 + cy * 22, 15, rgb(0xffffff), 0);
            }
        }
        if finished {
            return;
        }
        let label = if !self.games.paused {
            "Pause"
        } else if num(&stack, "ms") != 0 {
            "Resume"
        } else {
            "Start"
        };
        if self.ui.button("stock", r(780, 290, 170, 46), label, look(19).primary(true)) {
            self.games.paused = !self.games.paused;
            self.games.at = self.ticks();
        }
        let presses = [("left", "\u{25c0} Left"), ("turn", "Turn"), ("right", "Right \u{25b6}"), ("down", "Down"), ("drop", "Drop")];
        for (i, (what, label)) in presses.into_iter().enumerate() {
            if self.ui.button(&format!("do:{what}"), r(780, 352 + i as i32 * 52, 170, 44), label, look(16).enabled(!self.games.paused)) {
                self.stack_call("stackDo", json!([what]));
            }
        }
        let p = &self.ui.pads;
        let help = if p.style() == Style::Keyboard {
            "Arrows move, up turns, Space drops, P pauses and resumes.".to_string()
        } else {
            let (accept, alt, back, start) = (p.name(Button::Accept), p.name(Button::Alt), p.name(Button::Back), p.name(Button::Start));
            format!("Left and right move, {accept} or up turns, {alt} drops, {back} or {start} pauses, {alt} or {start} resumes.")
        };
        self.ui.wrapped(&format!("{help} Rows with hearts score more."), 204, 640, 236, 12, t.muted);
    }
}
