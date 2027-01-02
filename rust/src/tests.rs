//! The rules running on this host: the player's own files stay as they are, and the byte work the
//! save code asks for comes out right.

use crate::files;
use crate::js::Js;
use serde_json::{json, Value};
use std::fs;

/// A throwaway folder, removed at the end of the test.
struct Temp(String);
impl Temp {
    fn new(name: &str) -> Temp {
        let dir = std::env::temp_dir().join(format!("owl-test-{name}-{}", std::process::id()));
        let dir = dir.to_string_lossy().into_owned();
        files::remove_tree(&dir);
        files::make_dirs(&dir);
        Temp(dir)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        files::remove_tree(&self.0);
    }
}

fn start(dir: &str) -> Js {
    let rules = format!("{dir}/rules.js");
    let native = concat!(env!("CARGO_MANIFEST_DIR"), "/../native");
    let packed = std::process::Command::new("sh").current_dir(native).args(["tools/pack-rules.sh", &rules]).status();
    assert!(packed.expect("sh").success());
    let js = Js::start(&rules, &format!("{dir}/guest-tmp")).unwrap();
    js.call("init", json!([format!("{dir}/data")])).unwrap();
    js
}

#[test]
fn cards_go_round_and_the_players_picture_stays() {
    let temp = Temp::new("cards");
    let dir = &temp.0;
    let js = start(dir);
    let picture = format!("{dir}/mine.png");
    let bytes: Vec<u8> = (0..200_000u32).map(|i| (i * 31 % 251) as u8).collect();
    let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
    png.extend(&bytes);
    fs::write(&picture, &png).unwrap();

    let made = js.call("createProfile", json!(["Tess"])).unwrap();
    let first = made["profile"]["id"].as_str().unwrap().to_string();
    let card =
        json!({"name": "Ada", "artist": "", "rarity": "Common", "element": "None", "trait": "Strong", "nature": "Bashful", "tags": "", "series": ""});
    js.call("act", json!(["saveCard", {"card": card, "file": picture}])).unwrap();

    for name in ["cards.owlcards", "cards.zip"] {
        let file = format!("{dir}/{name}");
        assert_eq!(js.call("exportCards", json!([file, Value::Null])).unwrap(), json!(1), "{name}");
        js.call("createProfile", json!([format!("into {name}")])).unwrap();
        let got = js.call("importCards", json!([file])).unwrap();
        assert_eq!(got["added"], json!(1), "{name}: {got}");
        js.call("openProfile", json!([first])).unwrap();
    }
    let backup = format!("{dir}/backup.zip");
    js.call("backup", json!([backup])).unwrap();
    js.call("restore", json!([backup])).unwrap();
    js.call("leave", json!([])).unwrap();
    js.call("deleteProfile", json!([first])).unwrap();
    assert_eq!(fs::read(&picture).unwrap(), png, "the player's picture was changed or removed");
}

#[test]
fn a_refusal_carries_the_games_message() {
    let temp = Temp::new("refusal");
    let js = start(&temp.0);
    assert_eq!(js.call("save", json!([])).unwrap_err(), "Choose a profile first.");
}

#[cfg(unix)]
#[test]
fn removing_never_follows_a_link() {
    let temp = Temp::new("links");
    let dir = &temp.0;
    files::make_dirs(&format!("{dir}/theirs"));
    files::make_dirs(&format!("{dir}/ours"));
    fs::write(format!("{dir}/theirs/keep"), "x").unwrap();
    std::os::unix::fs::symlink(format!("{dir}/theirs"), format!("{dir}/ours/link")).unwrap();
    files::remove_tree(&format!("{dir}/ours"));
    assert!(!files::exists(&format!("{dir}/ours")));
    assert!(files::exists(&format!("{dir}/theirs/keep")));
}

#[test]
fn shared_stories_carry_no_characters_or_names() {
    let temp = Temp::new("share");
    let dir = &temp.0;
    let js = start(dir);
    let picture = format!("{dir}/mine.png");
    fs::write(&picture, b"\x89PNG\r\n\x1a\nprivate-picture-bytes").unwrap();
    js.call("createProfile", json!(["Tess"])).unwrap();
    let card = json!({"name": "Zelphine", "artist": "", "rarity": "Common", "element": "None", "trait": "Strong", "nature": "Bashful", "tags": "", "series": ""});
    let card = js.call("act", json!(["saveCard", {"card": card, "file": picture}])).unwrap()["state"]["cards"][0]["id"].clone();

    let story = js.call("act", json!(["storyNew", {"title": "Road"}])).unwrap()["result"].clone();
    js.call("act", json!(["storyPaint", {"id": story, "index": 24, "kind": "grass"}])).unwrap();
    js.call("act", json!(["storyEdit", {"id": story, "index": 24, "changes": {"cardId": card, "text": "Zelphine waves."}}])).unwrap();
    let file = format!("{dir}/road.owlstory");
    js.call("exportStory", json!([story, file, []])).unwrap();

    let novel = js.call("vnNew", json!(["Tale"])).unwrap()["id"].clone();
    let who = js.call("vnEdit", json!([novel, "personAdd", {"cardId": card}])).unwrap()["result"].clone();
    js.call("vnEdit", json!([novel, "lineAdd", {"scene": 0, "who": who, "text": "I am Zelphine."}])).unwrap();
    let tale = format!("{dir}/tale.json");
    js.call("exportVn", json!([novel, tale, []])).unwrap();

    for file in [file, tale] {
        let sent = fs::read_to_string(&file).unwrap();
        assert!(sent.contains("waves") || sent.contains("I am"), "{file} lost the script: {sent}");
        for private in ["Zelphine", card.as_str().unwrap(), "private-picture", "mine.png"] {
            assert!(!sent.contains(private), "{file} carries {private}");
        }
    }
}
