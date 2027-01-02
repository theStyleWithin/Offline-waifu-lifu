//! The cartridge buttons, the same on the Story and Visual Novel screens, and the look over what a
//! shared file will hold.

use crate::app::{arr, flag, num, text_of, App, Res, KEEP_PUT};
use crate::ui::{look, r, Look, R};
use serde_json::{json, Value};

/// What is being shared: names the exporter added to those to be hidden, and what the game says
/// will go.
#[derive(Default)]
pub struct Share {
    pub extra: Vec<String>,
    pub preview: Value,
}

impl App {
    fn share_of(&mut self, kind: &str) -> &mut Share {
        if kind == "vn" {
            &mut self.vn.share
        } else {
            &mut self.story.share
        }
    }

    /// Asks the game what would go into a shared file.
    pub fn share_preview(&mut self, kind: &str, id: &str) -> Res {
        let dir = format!("{}/vn-cache/share", self.folder);
        let extra = self.share_of(kind).extra.clone();
        let preview = self.js.call("sharePreview", json!([kind, id, extra, dir]))?;
        self.share_of(kind).preview = preview;
        Ok(())
    }

    fn share_again(&mut self, kind: &str, id: &str) {
        self.attempt(|a| a.share_preview(kind, id));
    }

    /// The names an export will hide, for the exporter to look over and add to.
    /// Answers 1 to export, -1 to go back and 0 to stay.
    pub fn share_screen(&mut self, what: &str, kind: &'static str, id: &str) -> i32 {
        if self.heading(&format!("Share {what}"), true) {
            return -1;
        }
        let t = self.ui.theme;
        let note = if kind == "vn" {
            "Character pictures, voices and names stay home. No picture or sound goes unless you include it: check it shows nobody and holds no voice. Your own copy does not change."
        } else {
            "These names are swapped for [Unknown character] in the file. Your own copy does not change. Nicknames and misspellings are not found: add them here."
        };
        self.ui.wrapped(note, 204, 56, 1040, 15, t.muted);
        let preview = self.share_of(kind).preview.clone();
        let (rows, media) = (arr(&preview, "rows"), arr(&preview, "media"));
        let (names, total) = (rows.len(), rows.len() + media.len());
        self.pager(total, 10, 670);
        let from = self.page as usize * 10;
        for i in from..total.min(from + 10) {
            let y = 118 + (i - from) as i32 * 46;
            if i >= names {
                let one = &media[i - names];
                let on = flag(one, "on");
                let (blocked, thumb, label) = (text_of(one, "blocked"), text_of(one, "thumb"), text_of(one, "label"));
                self.ui.boxed(r(204, y, 1056, 40), t.card, t.border, 8, 1);
                if !thumb.is_empty() {
                    self.ui.picture(thumb, r(210, y + 2, 60, 36), false, false);
                }
                let line = if blocked.is_empty() {
                    format!("{}{label}", if on { "Goes: " } else { "Stays: " })
                } else {
                    format!("Stays: {label}, {blocked}")
                };
                self.ui.text(&line, 280, y + 9, 17, if on { t.text } else { t.muted }, 800);
                if !blocked.is_empty()
                    || !self.ui.button(&format!("share:media{i}"), r(1090, y + 2, 164, 36), if on { "Remove" } else { "Include" }, look(15))
                {
                    continue;
                }
                let mark = format!("keep:{}", text_of(one, "id"));
                let extra = &mut self.share_of(kind).extra;
                match extra.iter().position(|e| *e == mark) {
                    Some(at) => drop(extra.remove(at)),
                    None => extra.push(mark),
                }
                self.share_again(kind, id);
                break;
            }
            let row = &rows[i];
            let (count, kept) = (num(row, "count"), num(row, "kept"));
            let mut line = text_of(row, "name").to_string();
            if count != 0 {
                line += &format!("  \u{2192}  {}  ({count})", text_of(row, "as"));
            }
            if kept != 0 {
                line += &format!("  {kept}{}", if flag(row, "suggest") { " left: part of a name?" } else { " left as an everyday word" });
            }
            self.ui.boxed(r(204, y, 1056, 40), t.card, t.border, 8, 1);
            self.ui.text(&line, 220, y + 9, 17, t.text, 840);
            if kept != 0 && self.ui.button(&format!("share:force{i}"), r(1090, y + 2, 164, 36), "Replace too", look(15)) {
                self.share_of(kind).extra.push(text_of(row, "name").into());
                self.share_again(kind, id);
                break;
            }
        }
        if total == 0 {
            self.ui.text("No names were found. Press Export.", 204, 130, 17, t.muted, 0);
        }
        if self.ui.button("share:add", r(204, 600, 260, 44), "+ Add a missed name", Look::default()) {
            let id = id.to_string();
            self.ask("A name to hide", "", 60, move |a, name| {
                if !name.is_empty() {
                    a.share_of(kind).extra.push(name);
                    a.share_again(kind, &id);
                }
                Ok(())
            });
        }
        if kind == "vn" && self.ui.button("share:bg", r(204, 652, 260, 44), "Include all backgrounds", Look::default()) {
            let extra = &mut self.share_of(kind).extra;
            for one in media {
                let mark = format!("keep:{}", text_of(one, "id"));
                if flag(one, "bg") && text_of(one, "blocked").is_empty() && !extra.contains(&mark) {
                    extra.push(mark);
                }
            }
            self.share_again(kind, id);
        }
        i32::from(self.ui.button("share:go", r(1000, 600, 260, 44), "Export", look(18).primary(true)))
    }

    // ---- Cartridges ----

    fn insert_cartridge(&mut self) {
        self.choose_file("Insert a cartridge", &[".owlstory", ".run", ".zip", ".html", ".json"], false, |a, file| {
            let mut got = a.js.call("insertCart", json!([file]))?;
            a.take_state(&mut got);
            a.say(format!("Inserted {}.", text_of(&got, "title")));
            Ok(())
        });
    }

    pub fn insert_button(&mut self, at: R) {
        if self.ui.button("cart:insert", at, "Insert a cartridge", look(17)) {
            self.insert_cartridge();
        }
    }

    pub fn eject_cartridge(&mut self, kind: &'static str, id: &str, title: &str) {
        let (id, title) = (id.to_string(), title.to_string());
        self.attempt(|a| {
            let copy = a.js.call("ejectNeedsFile", json!([kind, id]))?.as_bool().unwrap_or(false);
            // A copy the game holds is written out first.
            let kept = if copy { "It is written to a file of your own, then leaves the game. " } else { "" };
            let question = format!("Eject {title}? {kept}Your saves are kept.\n{KEEP_PUT}");
            a.sure(question, move |a| {
                if !copy {
                    return a.eject(kind, &id, "");
                }
                a.choose_format(move |a, zip| {
                    let file = a.fresh(
                        &title,
                        if zip {
                            ".zip"
                        } else if kind == "vn" {
                            ".json"
                        } else {
                            ".owlstory"
                        },
                    );
                    a.eject(kind, &id, &file)
                });
                Ok(())
            });
            Ok(())
        });
    }

    fn eject(&mut self, kind: &str, id: &str, file: &str) -> Res {
        let mut got = self.js.call("ejectCart", json!([kind, id, file]))?;
        self.take_state(&mut got);
        self.say(if file.is_empty() {
            "Ejected. Your saves are kept; the file is still yours.".to_string()
        } else {
            format!("Ejected to {file}. Your saves are kept.")
        });
        Ok(())
    }

    /// The cartridges of one kind that are out.
    pub fn ejected(&mut self, kind: &str) -> Vec<Value> {
        self.query("cartList", json!([])).as_array().into_iter().flatten().filter(|c| text_of(c, "kind") == kind).cloned().collect()
    }

    /// The row of a cartridge that is out: put it back, or forget what was kept.
    pub fn ejected_row(&mut self, cart: &Value, y: i32, height: i32) {
        let t = self.ui.theme;
        let (key, title) = (text_of(cart, "key").to_string(), text_of(cart, "title"));
        self.ui.boxed(r(204, y, 1056, height), t.panel, t.line, 10, 1);
        self.ui.bold(title, 220, y + 14, 19, t.muted, 500);
        self.ui.text("Ejected. Your saves are kept.", 220, y + 44, 15, t.muted, 500);
        if self.ui.button(&format!("cart:again:{key}"), r(740, y + (height - 40) / 2, 200, 40), "Insert again", look(16).primary(true)) {
            self.insert_cartridge();
        }
        if self.ui.button(&format!("cart:forget:{key}"), r(952, y + (height - 40) / 2, 130, 40), "Forget", Look::default()) {
            self.sure(format!("Forget your saves for {title}? Its file is not touched."), move |a| {
                let mut got = a.js.call("forgetCart", json!([key]))?;
                a.take_state(&mut got);
                Ok(())
            });
        }
    }
}
