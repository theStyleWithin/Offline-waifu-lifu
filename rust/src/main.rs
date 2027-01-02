//! Offline Waifu Life, native, in Rust. The screens are Rust; the rules and the save code are the
//! desktop game's own JavaScript, so saves are the same in every version.

#![cfg_attr(windows, windows_subsystem = "windows")]

mod app;
mod audio;
mod cards;
mod carts;
mod files;
mod games;
mod i18n;
mod js;
mod pad;
mod people;
mod play;
#[cfg(feature = "portable")]
mod portable;
mod screens;
mod story;
#[cfg(test)]
mod tests;
mod town;
mod ui;
mod vn;
mod vnedit;

use app::{App, VERSION};
use files::Places;
use pad::{Button, Pads};
use sdl2::event::{Event, WindowEvent};
use sdl2::keyboard::Keycode;
use sdl2::pixels::PixelFormatEnum;
use serde_json::json;
use std::io::{BufRead, BufReader};
use std::time::{Duration, Instant};
use ui::{Input, H, W};

const NAME: &str = "Offline Waifu Life";

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

/// The folder the program is in, with "/" at the end.
fn here() -> String {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_string_lossy().replace('\\', "/"))).map_or_else(|| "./".into(), |d| d + "/")
}

/// Where things are, and the folder of fonts, pictures and rules.
fn set_paths(places: &mut Places) -> String {
    let owl = env("OWL_DATA");
    // The portable build keeps its saves beside the .exe.
    #[cfg(feature = "portable")]
    let usual = || here() + "OfflineWaifuLife-native-data";
    #[cfg(all(windows, not(feature = "portable")))]
    let usual = || env("APPDATA").unwrap_or_else(|| ".".into()) + "/offline-waifu-life-native";
    #[cfg(all(not(windows), not(feature = "portable")))]
    let usual = || env("HOME").unwrap_or_else(|| ".".into()) + "/.local/share/offline-waifu-life-native";
    let base = owl.clone().unwrap_or_else(usual);
    #[cfg(windows)]
    let base = base.replace('\\', "/");
    places.data = base.clone();
    places.folders = vec![format!("{base}/card-art"), format!("{base}/Downloads")];
    places.exports = format!("{base}/Downloads");
    // Where the player can find what they take out of the game. Files are still looked for in the
    // game's own Downloads, where earlier copies wrote them.
    if owl.is_none() {
        #[cfg(feature = "portable")]
        let out = Some(here() + "OfflineWaifuLife-files");
        #[cfg(not(feature = "portable"))]
        let out = Some(files::documents()).filter(|d| !d.is_empty()).map(|d| d + "/Offline Waifu Life");
        if let Some(out) = out {
            places.folders.push(out.clone());
            places.exports = out;
        }
    }
    if let Some(assets) = env("OWL_ASSETS") {
        return assets + "/";
    }
    #[cfg(feature = "portable")]
    {
        let folder = format!("{base}/assets/");
        // If this fails, the missing fonts are reported once the window is up.
        let _ = portable::unpack(&folder);
        folder
    }
    #[cfg(not(feature = "portable"))]
    {
        here() + "assets/"
    }
}

fn apply(input: &mut Input, b: Button) {
    match b {
        Button::Up => input.dy = -1,
        Button::Down => input.dy = 1,
        Button::Left => input.dx = -1,
        Button::Right => input.dx = 1,
        Button::Accept => input.accept = true,
        Button::Back => input.back = true,
        Button::Alt => input.alt = true,
        Button::Extra => input.extra = true,
        Button::Start => input.pause = true,
        Button::Prev => input.prev = true,
        Button::Next => input.next = true,
        Button::None => {}
    }
}

/// Brings the desktop game's profiles over the first time, and reads the choices made before.
fn first_run(app: &mut App) -> Result<(), String> {
    let data = app.places.data.clone();
    app.js.call("init", json!([data]))?;
    app.defs = std::rc::Rc::new(app.js.call("defs", json!([]))?);
    if env("OWL_DATA").is_none() {
        let mut old = Vec::new(); // where the desktop game kept its saves
        #[cfg(feature = "portable")]
        old.push(here() + "OfflineWaifuLife-data");
        #[cfg(windows)]
        let root = env("APPDATA");
        #[cfg(not(windows))]
        let root = env("XDG_CONFIG_HOME").or_else(|| env("HOME").map(|h| h + "/.config"));
        if let Some(root) = root {
            old.extend(["/Offline Waifu Life", "/offline-waifu-life"].map(|f| root.clone() + f));
        }
        let mut brought = 0;
        for folder in old {
            brought += app.places.adopt(&folder);
            let settings = format!("{folder}/settings.json");
            if !files::exists(&format!("{data}/settings.json")) && files::exists(&settings) {
                app.js.call("copySettings", json!([settings]))?;
            }
        }
        if brought > 0 {
            app.say(format!("Brought over {brought} profiles. The originals are unchanged."));
        }
    }
    // Colours chosen in an earlier native version.
    let theme = format!("{data}/theme.json");
    if !files::exists(&format!("{data}/settings.json")) && files::exists(&theme) {
        app.js.call("copySettings", json!([theme]))?;
    }
    let settings = app.js.call("settings", json!([]))?;
    app.apply_settings(&settings);
    Ok(())
}

fn system_language() -> String {
    // SAFETY: SDL hands back a list it allocated, ended by a null language, freed by SDL_free.
    unsafe {
        let list = sdl2::sys::SDL_GetPreferredLocales();
        let mut out = "en".to_string();
        if !list.is_null() {
            if !(*list).language.is_null() {
                out = std::ffi::CStr::from_ptr((*list).language).to_string_lossy().into_owned();
            }
            sdl2::sys::SDL_free(list.cast());
        }
        out
    }
}

fn run() -> Result<(), String> {
    let clock = Instant::now();
    let mut places = Places::default();
    let assets = set_paths(&mut places);
    sdl2::hint::set("SDL_RENDER_SCALE_QUALITY", "1");
    files::make_dirs(&format!("{}/profiles", places.data));
    for dir in &places.folders {
        files::make_dirs(dir);
    }
    #[cfg(not(windows))]
    places.add_player_folders(); // after make_dirs: nothing is created in these
    let mut log = std::fs::File::create(format!("{}/owl-log.txt", places.data)).ok();
    let mut note = |line: String| {
        if let Some(log) = &mut log {
            let _ = std::io::Write::write_all(log, format!("{} {line}\n", clock.elapsed().as_millis()).as_bytes());
        }
    };
    note(format!("start {VERSION} rust"));

    // A Nintendo pad on PC confirms with the button marked A, as it does on the Switch.
    sdl2::hint::set("SDL_GAMECONTROLLER_USE_BUTTON_LABELS", "1");
    let failed = |note: &mut dyn FnMut(String), e: String| {
        note(format!("SDL: {e}"));
        e
    };
    let sdl = sdl2::init().map_err(|e| failed(&mut note, e))?;
    let video = sdl.video().map_err(|e| failed(&mut note, e))?;
    let joystick = sdl.joystick()?;
    let controller = sdl.game_controller()?;
    let window = video.window(NAME, W as u32, H as u32).position_centered().resizable().build().map_err(|e| e.to_string())?;
    // The first screen maker that works: the graphics chip's, else software.
    let mut canvas = window
        .into_canvas()
        .accelerated()
        .present_vsync()
        .build()
        .or_else(|_| {
            video
                .window(NAME, W as u32, H as u32)
                .position_centered()
                .resizable()
                .build()
                .map_err(|e| e.to_string())?
                .into_canvas()
                .software()
                .build()
                .map_err(|e| e.to_string())
        })
        .map_err(|e| failed(&mut note, e))?;
    canvas.set_logical_size(W as u32, H as u32).map_err(|e| e.to_string())?;
    let i18n = i18n::I18n::new(&assets, &places.data, &system_language());
    let pads = Pads::new(controller, joystick);
    let mut ui = ui::Ui::new(canvas, &assets, &format!("{}/font.ttf", places.data), i18n, pads).ok_or_else(|| {
        note(format!("no fonts in {assets}"));
        format!("The game's fonts are missing from {assets}")
    })?;
    ui.theme = ui::Theme::new("purple", false);
    video.text_input().start();

    let js =
        js::Js::start(&format!("{assets}rules.js"), &format!("{}/guest-tmp", places.data)).inspect_err(|e| note(format!("start failed: {e}")))?;
    let mut app = App::new(js, ui, places, clock);
    app.log = log;
    if let Err(e) = first_run(&mut app) {
        app.note(&format!("start failed: {e}"));
        app.say(e);
    }

    let mut events = sdl.event_pump()?;
    let mut held = Button::None;
    let mut down: Vec<Button> = Vec::new(); // directions still pressed, newest last
    let mut repeat_at = 0;
    let mut first_frame = true;
    let mut keys_typed = false; // the name is being typed on a real keyboard
    let mut redraw = 3;
    let mut drawn_at = 0;
    // A test can play the game from a script, one input a line.
    let mut script = env("OWL_SCRIPT").and_then(|p| std::fs::File::open(p).ok()).map(|f| BufReader::new(f).lines());

    while app.running {
        let mut input = Input::default();
        while let Some(e) = events.poll_event() {
            // Anything that happens is shown, but a resting stick's wobble is nothing.
            if !matches!(e, Event::ControllerAxisMotion { .. } | Event::JoyAxisMotion { .. }) {
                redraw = 3;
            }
            let mut released = Button::None;
            let mut b = app.ui.pads.event(&e, &mut released);
            // A centred hat lets go of every direction.
            if matches!(e, Event::JoyDeviceRemoved { .. }) || (released != Button::None && matches!(e, Event::JoyHatMotion { .. })) {
                down.clear();
                held = Button::None;
            } else if released != Button::None {
                down.retain(|&d| d != released);
                if released == held {
                    // go back to one still held
                    held = down.last().copied().unwrap_or(Button::None);
                    repeat_at = app.ticks() + 400;
                }
            }
            let mut key = false;
            match e {
                Event::Quit { .. } => app.running = false,
                Event::Window { win_event: WindowEvent::FocusLost, .. } => app.games.paused = true,
                // The on-screen names stay as they are: a Steam Deck trackpad is a mouse too.
                Event::MouseButtonDown { which, x, y, .. } if which != u32::MAX => {
                    input.tapped = true;
                    input.x = x;
                    input.y = y;
                }
                Event::FingerDown { x, y, .. } => {
                    input.tapped = true;
                    input.x = (x * W as f32) as i32;
                    input.y = (y * H as f32) as i32;
                }
                Event::TextInput { text, .. } if app.ui.typing() => {
                    app.ui.type_text(&text);
                    keys_typed = true;
                }
                Event::KeyDown { keycode: Some(k), repeat, .. } => {
                    key = true;
                    app.ui.pads.using_keyboard();
                    let typing = app.ui.typing();
                    // A key held down does not press the same action again.
                    let again = repeat && !matches!(k, Keycode::Up | Keycode::Down | Keycode::Left | Keycode::Right | Keycode::Backspace);
                    if again {
                    } else if typing && k == Keycode::Backspace {
                        app.ui.erase_char();
                        keys_typed = true;
                    } else if typing && keys_typed && (k == Keycode::Return || k == Keycode::KpEnter) {
                        input.pause = true; // OK
                    } else if !typing && k == Keycode::Space {
                        input.alt = true;
                    } else if !typing && k == Keycode::P {
                        input.pause = true;
                    } else if !typing && k == Keycode::Tab {
                        input.extra = true;
                    } else {
                        b = match k {
                            Keycode::Up => Button::Up,
                            Keycode::Down => Button::Down,
                            Keycode::Left => Button::Left,
                            Keycode::Right => Button::Right,
                            Keycode::Return => Button::Accept,
                            Keycode::Escape => Button::Back,
                            Keycode::PageUp => Button::Prev,
                            Keycode::PageDown => Button::Next,
                            _ => Button::None,
                        };
                    }
                }
                _ => {}
            }
            if b != Button::None {
                // After moving round the drawn keyboard, Enter presses the key chosen there.
                if b.direction() {
                    keys_typed = false;
                }
                apply(&mut input, b);
                let line = format!("button {} on {}", b as i32, app.ui.focused());
                app.note(&line);
                if !key && b.direction() {
                    down.retain(|&d| d != b);
                    down.push(b);
                    held = b;
                    repeat_at = app.ticks() + 400;
                }
            }
        }
        if held != Button::None && app.ticks() >= repeat_at {
            apply(&mut input, held);
            repeat_at = app.ticks() + 120;
        }
        if let Some(lines) = &mut script {
            let line = lines.next().and_then(Result::ok).unwrap_or_else(|| "quit".into());
            let s = line.trim_end_matches(['\r', '\n']);
            if s == "quit" {
                app.running = false;
            } else if let Some(at) = s.strip_prefix("tap ") {
                input.tapped = true;
                let mut n = at.split_whitespace().map(|v| v.parse().unwrap_or(0));
                input.x = n.next().unwrap_or(0);
                input.y = n.next().unwrap_or(0);
            } else if let Some(text) = s.strip_prefix("type ") {
                app.ui.type_text(text);
                keys_typed = true;
            } else if let Some(file) = s.strip_prefix("shot ") {
                app.ui.input = input;
                app.draw();
                shot(&app, file)?;
            } else if s == "where" {
                println!("view={} focus={} message={}", app.view, app.ui.focused(), app.message);
            } else {
                match s {
                    "x" => input.alt = true,
                    "start" => input.pause = true,
                    "y" => input.extra = true,
                    "up" => apply(&mut input, Button::Up),
                    "down" => apply(&mut input, Button::Down),
                    "left" => apply(&mut input, Button::Left),
                    "right" => apply(&mut input, Button::Right),
                    "a" => apply(&mut input, Button::Accept),
                    "b" => apply(&mut input, Button::Back),
                    "l" => apply(&mut input, Button::Prev),
                    "r" => apply(&mut input, Button::Next),
                    _ => {}
                }
            }
        }
        // Enter confirms only straight after typing: Steam's desktop layout sends it for pad A.
        if !app.ui.typing() || input.tapped {
            keys_typed = false;
        }
        // Nothing is drawn while nothing changes, which spares the battery and the processor.
        let acted = input.dx != 0
            || input.dy != 0
            || input.extra
            || input.alt
            || input.pause
            || input.accept
            || input.back
            || input.prev
            || input.next
            || input.tapped;
        if acted || app.ui.loading() || app.moving_things() || script.is_some() {
            redraw = 3;
        }
        if redraw <= 0 && app.ticks() - drawn_at < 500 {
            std::thread::sleep(Duration::from_millis(10));
            continue;
        }
        redraw -= 1;
        drawn_at = app.ticks();
        app.ui.input = input;
        app.draw();
        app.ui.canvas.present();
        if first_frame {
            app.note("first picture shown");
            first_frame = false;
        }
    }
    app.note("quit");
    app.stack_stop();
    app.vn_stop();
    if app.playing {
        app.leave();
    }
    Ok(())
}

/// The screen as it is, to a .bmp file.
fn shot(app: &App, file: &str) -> Result<(), String> {
    let mut pixels = app.ui.canvas.read_pixels(None, PixelFormatEnum::ARGB8888)?;
    let surface = sdl2::surface::Surface::from_data(&mut pixels, W as u32, H as u32, W as u32 * 4, PixelFormatEnum::ARGB8888)?;
    surface.save_bmp(file)
}

fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1);
    }
}
