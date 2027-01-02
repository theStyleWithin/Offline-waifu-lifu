//! Other languages. Screens are written in English; the words are swapped as they are drawn, from
//! the same plain text files the C++ build uses (assets/lang-es.txt, or a player's own lang/xx.txt
//! in the data folder). Anything not listed stays English.

use serde_json::Value as Json;
use std::collections::{HashMap, HashSet};
use std::fs;

/// A key with gaps, as "Delete {1}?": parts[0] gaps[0] parts[1] ...
struct Pattern {
    parts: Vec<String>,
    gaps: Vec<u8>,
    to: String,
    fixed: usize,
}

const BUILT_IN: [&str; 5] = ["es", "fr", "de", "pt", "it"];
const DOT: &str = " \u{b7} ";

#[derive(Default)]
pub struct I18n {
    assets: String,
    data: String,
    code: String,
    words: HashMap<String, String>,
    done: HashMap<String, String>,
    patterns: Vec<Pattern>,
    own: HashSet<String>,
    reported: HashSet<String>,
}

fn read_lines(file: &str, out: &mut Vec<String>) {
    let Ok(bytes) = fs::read(file) else { return };
    let text = String::from_utf8_lossy(&bytes);
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text); // as Notepad saves
    for line in text.split('\n') {
        if out.len() >= 5000 {
            break;
        }
        out.push(line.replace('\r', "").chars().take(2000).collect());
    }
}

/// "\n" in a file is a new line.
fn plain(s: &str) -> String {
    s.replace("\\n", "\n")
}

/// The digit of a gap that starts the text, and what follows it.
fn gap(s: &str) -> Option<(u8, &str)> {
    let b = s.as_bytes();
    if b.len() > 2 && b[0] == b'{' && (b'1'..=b'9').contains(&b[1]) {
        Some((b[1] - b'0', &s[2..]))
    } else {
        None
    }
}

/// "Scene 1" is the name a new scene is given, not something the player wrote.
fn given_name(s: &str) -> bool {
    s.len() > 6 && s.strip_prefix("Scene ").is_some_and(|n| n.bytes().all(|c| c.is_ascii_digit()))
}

impl I18n {
    /// Reads the chosen language, or the system's on the first run.
    pub fn new(assets: &str, data: &str, system: &str) -> I18n {
        let mut out = I18n { assets: assets.into(), data: data.into(), code: "en".into(), ..I18n::default() };
        let _ = fs::create_dir(format!("{data}/lang"));
        let mut saved = Vec::new();
        read_lines(&format!("{data}/language.txt"), &mut saved);
        let mut code = match saved.first() {
            Some(c) if !c.is_empty() => c.clone(),
            _ if std::env::var_os("OWL_SCRIPT").is_some() => "en".into(), // tests stay in English
            _ => system.to_string(),
        };
        if code != "en" && !out.languages().iter().any(|l| l.0 == code) {
            code = "en".into();
        }
        out.load(&code);
        out
    }

    pub fn current(&self) -> &str {
        &self.code
    }

    /// Code and own name; English first.
    pub fn languages(&self) -> Vec<(String, String)> {
        let mut out = vec![("en".to_string(), "English".to_string())];
        for c in BUILT_IN {
            out.push((c.to_string(), self.name_of(c)));
        }
        let mut mine: Vec<String> = fs::read_dir(format!("{}/lang", self.data))
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.len() > 4 && n.len() < 20 && !n.starts_with('.') && n.ends_with(".txt"))
            .map(|n| n[..n.len() - 4].to_string())
            .collect();
        mine.sort();
        for c in mine {
            if c != "en" && !out.iter().any(|o| o.0 == c) {
                let name = self.name_of(&c);
                out.push((c, name));
            }
        }
        out
    }

    fn name_of(&self, c: &str) -> String {
        let mut name = c.to_string();
        for file in [format!("{}lang-{c}.txt", self.assets), format!("{}/lang/{c}.txt", self.data)] {
            let mut lines = Vec::new();
            read_lines(&file, &mut lines);
            for l in lines {
                if let Some(n) = l.strip_prefix("@name = ") {
                    name = n.to_string();
                }
            }
        }
        name
    }

    /// Remembered in the data folder.
    pub fn choose(&mut self, code: &str) {
        self.load(code);
        let _ = fs::write(format!("{}/language.txt", self.data), format!("{code}\n"));
    }

    fn load(&mut self, code: &str) {
        self.code = code.into();
        self.words.clear();
        self.patterns.clear();
        self.done.clear();
        if code == "en" {
            return;
        }
        let mut lines = Vec::new();
        read_lines(&format!("{}lang-{code}.txt", self.assets), &mut lines);
        read_lines(&format!("{}/lang/{code}.txt", self.data), &mut lines); // the player's own lines come last, so they win
        for l in &lines {
            self.add(l);
        }
        self.patterns.sort_by_key(|p| std::cmp::Reverse(p.fixed));
    }

    fn add(&mut self, line: &str) {
        if line.is_empty() || line.starts_with('#') || line.starts_with('@') {
            return;
        }
        let Some((key, to)) = line.split_once(" = ") else { return };
        let (key, to) = (plain(key), plain(to));
        if key.is_empty() || to.is_empty() {
            return;
        }
        let mut parts = Vec::new();
        let mut gaps = Vec::new();
        let mut part = String::new();
        let mut rest = key.as_str();
        while !rest.is_empty() {
            if let Some((n, after)) = gap(rest).and_then(|(n, a)| a.strip_prefix('}').map(|a| (n, a))) {
                parts.push(std::mem::take(&mut part));
                gaps.push(n);
                rest = after;
                continue;
            }
            let c = rest.chars().next().unwrap();
            part.push(c);
            rest = &rest[c.len_utf8()..];
        }
        if gaps.is_empty() {
            self.words.insert(key, to);
            return;
        }
        parts.push(part);
        let fixed = parts.iter().map(String::len).sum();
        if fixed < 2 {
            return; // it would swallow everything
        }
        let p = Pattern { parts, gaps, to, fixed };
        match self.patterns.iter_mut().find(|o| o.parts == p.parts) {
            Some(same) => *same = p,
            None => self.patterns.push(p),
        }
    }

    /// "Poison hurts Ada. Ada is out.": several sentences, each known on its own.
    fn sentences(&self, s: &str, depth: u32) -> Option<String> {
        let b = s.as_bytes();
        let mut parts = Vec::new();
        let mut from = 0;
        for i in 0..b.len().saturating_sub(2) {
            if matches!(b[i], b'.' | b'!' | b'?') && b[i + 1] == b' ' {
                parts.push(&s[from..i + 1]);
                from = i + 2;
            }
        }
        let rest = s.get(from..).unwrap_or("").trim_end_matches(' ');
        if !rest.is_empty() {
            parts.push(rest);
        }
        if parts.len() < 2 || parts.len() > 24 {
            return None;
        }
        let mut out = String::new();
        for part in parts {
            let got = self.find(part, depth + 1);
            if got == part {
                return None;
            }
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(&got);
        }
        Some(out)
    }

    fn matched(&self, p: &Pattern, s: &str, depth: u32) -> Option<String> {
        if s.len() < p.fixed || !s.starts_with(&p.parts[0]) {
            return None;
        }
        let mut at = p.parts[0].len();
        let mut got: [&str; 10] = [""; 10];
        // "a · b" is two things, unless the key says otherwise
        let dotted = p.parts.iter().any(|part| part.contains(DOT));
        for (i, &n) in p.gaps.iter().enumerate() {
            let next = &p.parts[i + 1];
            let end = if i + 1 == p.gaps.len() {
                if s.len() < at + next.len() || !s.ends_with(next.as_str()) {
                    return None;
                }
                s.len() - next.len()
            } else {
                if next.is_empty() {
                    return None;
                }
                at + s.get(at..)?.find(next.as_str())?
            };
            got[n as usize] = s.get(at..end)?;
            if !dotted && got[n as usize].contains(DOT) {
                return None;
            }
            at = end + next.len();
        }
        let mut out = String::new();
        let mut rest = p.to.as_str();
        while !rest.is_empty() {
            if let Some((n, after)) = gap(rest) {
                if let Some(after) = after.strip_prefix('}') {
                    out.push_str(got[n as usize]);
                    rest = after;
                    continue;
                }
                if let Some(after) = after.strip_prefix(":t}") {
                    out.push_str(&self.find(got[n as usize], depth + 1)); // this part is the game's words too
                    rest = after;
                    continue;
                }
            }
            let c = rest.chars().next().unwrap();
            out.push(c);
            rest = &rest[c.len_utf8()..];
        }
        Some(out)
    }

    /// The English back again if nothing fits.
    fn find(&self, s: &str, depth: u32) -> String {
        if s.is_empty() || depth > 3 || self.own.contains(s) {
            return s.into();
        }
        if let Some(hit) = self.words.get(s) {
            return hit.clone();
        }
        // A question with a note under it: each line is known on its own.
        if let Some((a, b)) = s.split_once('\n') {
            return self.find(a, depth + 1) + "\n" + &self.find(b, depth + 1);
        }
        if let Some(out) = self.sentences(s, depth) {
            return out;
        }
        for p in &self.patterns {
            if let Some(out) = self.matched(p, s, depth) {
                return out;
            }
        }
        // "Fire · Strong": each on its own.
        if let Some((a, b)) = s.split_once(DOT) {
            return self.find(a, depth + 1) + DOT + &self.find(b, depth + 1);
        }
        // "Folder: name": the label, and the rest if it is a word of the game's.
        if let Some((a, b)) = s.split_once(": ") {
            if let Some(word) = self.words.get(a) {
                return format!("{word}: {}", self.find(b, depth + 1));
            }
        }
        // "Nature, Music": a list of the game's words.
        if let Some((a, tail)) = s.split_once(", ") {
            if let Some(word) = self.words.get(a) {
                let rest = self.find(tail, depth + 1);
                if rest != tail || self.words.contains_key(tail) {
                    return format!("{word}, {rest}");
                }
            }
        }
        // A picture in front of a name.
        if let Some((a, b)) = s.split_once(' ') {
            if !a.is_empty() && !a.is_ascii() && a.bytes().all(|c| c >= 0x80) {
                return format!("{a} {}", self.find(b, depth + 1));
            }
        }
        s.into()
    }

    /// Text marked with '\x01' is the player's own and is shown as it is.
    pub fn tr(&mut self, text: &str) -> String {
        if let Some(bare) = text.strip_prefix('\u{1}') {
            return bare.into();
        }
        if self.code == "en" {
            return text.into();
        }
        if let Some(hit) = self.done.get(text) {
            return hit.clone();
        }
        if self.done.len() > 4000 {
            self.done.clear();
        }
        let out = self.find(text, 0);
        if out == text && !self.own.contains(text) && !self.words.contains_key(text) && text.bytes().filter(u8::is_ascii_alphabetic).count() > 1 {
            self.report("miss", text);
        }
        self.done.insert(text.into(), out.clone());
        out
    }

    /// False for English and for the player's own words.
    pub fn translated(&mut self, text: &str) -> bool {
        self.code != "en" && !text.is_empty() && !text.starts_with('\u{1}') && self.tr(text) != text
    }

    pub fn forget(&mut self) {
        self.own.clear();
        self.done.clear();
    }

    /// Names the player wrote, found in the game's data, are never translated.
    pub fn protect(&mut self, data: &Json) {
        const KEYS: [&str; 12] = ["name", "title", "subtitle", "series", "tags", "nickname", "gender", "text", "chest", "item", "locked", "artist"];
        match data {
            Json::Array(list) => list.iter().for_each(|x| self.protect(x)),
            Json::Object(map) => {
                for (key, value) in map {
                    if value.is_array() || value.is_object() {
                        self.protect(value);
                    }
                    if !KEYS.contains(&key.as_str()) {
                        continue;
                    }
                    if let Some(s) = value.as_str() {
                        if !given_name(s) {
                            self.own.insert(s.into());
                        }
                    }
                    for x in value.as_array().into_iter().flatten().filter_map(Json::as_str) {
                        self.own.insert(x.into());
                    }
                }
            }
            _ => {}
        }
    }

    /// To OWL_I18N_LOG, for testing.
    pub fn report(&mut self, what: &str, text: &str) {
        if self.code == "en" {
            return;
        }
        let Some(path) = std::env::var_os("OWL_I18N_LOG") else { return };
        if !self.reported.insert(format!("{what}{text}")) {
            return;
        }
        if let Ok(mut f) = fs::OpenOptions::new().append(true).create(true).open(path) {
            let _ = std::io::Write::write_all(&mut f, format!("{what}\t{text}\n").as_bytes());
        }
    }
}
