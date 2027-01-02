//! A small interface drawn fresh every frame. A button is chosen with the direction pad and A, or
//! by touching it; there is nothing else to get stuck on.

use crate::i18n::I18n;
use crate::pad::{Button, Pads, Style};
use ab_glyph::{Font, FontVec, PxScale, ScaleFont};
use sdl2::pixels::{Color, PixelFormatEnum};
use sdl2::rect::Rect;
use sdl2::render::{BlendMode, Canvas, Texture, TextureCreator};
use sdl2::video::{Window, WindowContext};
use std::collections::{HashMap, VecDeque};
use std::io::Read;

pub const W: i32 = 1280;
pub const H: i32 = 720;

#[derive(Clone, Copy, Default)]
pub struct Input {
    pub dx: i32,
    pub dy: i32,
    pub alt: bool,
    pub extra: bool,
    pub pause: bool,
    pub accept: bool,
    pub back: bool,
    pub prev: bool,
    pub next: bool,
    pub tapped: bool,
    pub x: i32,
    pub y: i32,
}

/// A place on the 1280 by 720 screen.
#[derive(Clone, Copy, Default)]
pub struct R {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
pub const fn r(x: i32, y: i32, w: i32, h: i32) -> R {
    R { x, y, w, h }
}
impl R {
    fn has(&self, x: i32, y: i32) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
    /// The same place grown by `n` on every side.
    pub fn grow(&self, n: i32) -> R {
        r(self.x - n, self.y - n, self.w + 2 * n, self.h + 2 * n)
    }
    fn sdl(&self) -> Option<Rect> {
        (self.w > 0 && self.h > 0).then(|| Rect::new(self.x, self.y, self.w as u32, self.h as u32))
    }
}

pub fn rgb(hex: u32) -> Color {
    Color::RGBA((hex >> 16) as u8, (hex >> 8) as u8, hex as u8, 255)
}
pub fn rgba(hex: u32, alpha: u8) -> Color {
    Color { a: alpha, ..rgb(hex) }
}

/// The desktop game's colour themes.
#[derive(Clone, Copy)]
pub struct Theme {
    pub bg: Color,
    pub panel: Color,
    pub card: Color,
    pub control: Color,
    pub line: Color,
    pub border: Color,
    pub muted: Color,
    pub text: Color,
    pub accent: Color,
    pub accent_ink: Color,
    pub notice: Color,
    pub gold: Color,
}

pub const COLORS: [&str; 8] = ["purple", "pink", "red", "orange", "green", "teal", "blue", "gray"];

fn hsl(h: f64, sat: f64, l: f64) -> Color {
    let c = (1.0 - (2.0 * l - 1.0).abs()) * sat;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = l - c / 2.0;
    let red = if h < 60.0 {
        c
    } else if h < 120.0 {
        x
    } else if h < 240.0 {
        0.0
    } else if h < 300.0 {
        x
    } else {
        c
    };
    let green = if h < 60.0 {
        x
    } else if h < 180.0 {
        c
    } else if h < 240.0 {
        x
    } else {
        0.0
    };
    let blue = if h < 120.0 {
        0.0
    } else if h < 180.0 {
        x
    } else if h < 300.0 {
        c
    } else {
        x
    };
    let part = |v: f64| ((v + m) * 255.0 + 0.5) as u8;
    Color::RGB(part(red), part(green), part(blue))
}

impl Theme {
    pub fn new(color: &str, light: bool) -> Theme {
        // Hue and strength of the background, then of the accent, as in the game's style sheet.
        const SETS: [[f64; 5]; 8] = [
            [252.0, 0.24, 337.0, 0.55, 0.52],
            [330.0, 0.30, 330.0, 0.60, 0.48],
            [355.0, 0.28, 355.0, 0.62, 0.46],
            [24.0, 0.32, 22.0, 0.80, 0.38],
            [145.0, 0.22, 145.0, 0.55, 0.30],
            [185.0, 0.26, 185.0, 0.65, 0.29],
            [218.0, 0.30, 215.0, 0.65, 0.45],
            [220.0, 0.0, 220.0, 0.08, 0.42],
        ];
        let [h, s, ah, as_, al] = SETS[COLORS.iter().position(|c| *c == color).unwrap_or(0)];
        let accent = hsl(ah, as_, al);
        if light {
            Theme {
                accent,
                bg: hsl(h, s, 0.95),
                panel: hsl(h, s, 0.90),
                card: hsl(h, s, 0.99),
                control: hsl(h, s, 0.99),
                line: hsl(h, s, 0.84),
                border: hsl(h, s, 0.74),
                muted: hsl(h, s, 0.36),
                text: hsl(h, 0.30, 0.12),
                accent_ink: hsl(ah, 0.70, 0.36),
                notice: hsl(ah, 0.60, 0.88),
                gold: rgb(0x7a5200),
            }
        } else {
            Theme {
                accent,
                bg: hsl(h, s, 0.09),
                panel: hsl(h, s, 0.13),
                card: hsl(h, s, 0.18),
                control: hsl(h, s, 0.20),
                line: hsl(h, s, 0.25),
                border: hsl(h, s, 0.30),
                muted: hsl(h, s, 0.70),
                text: hsl(h, 0.30, 0.94),
                accent_ink: hsl(ah, 1.0, 0.78),
                notice: hsl(ah, 0.22, 0.20),
                gold: rgb(0xffd36b),
            }
        }
    }
}

/// How a button looks.
#[derive(Clone, Copy)]
pub struct Look {
    pub enabled: bool,
    pub primary: bool,
    pub left: bool,
    pub size: i32,
}
impl Default for Look {
    fn default() -> Look {
        Look { enabled: true, primary: false, left: false, size: 18 }
    }
}
/// An ordinary button with smaller or larger letters.
pub fn look(size: i32) -> Look {
    Look { size, ..Look::default() }
}
impl Look {
    pub fn enabled(mut self, yes: bool) -> Look {
        self.enabled = yes;
        self
    }
    pub fn primary(mut self, yes: bool) -> Look {
        self.primary = yes;
        self
    }
    pub fn left(mut self) -> Look {
        self.left = true;
        self
    }
}

struct Glyph {
    tex: Option<Texture>,
    w: i32,
    h: i32,
    x: i32,
    y: i32,
    advance: i32,
}

#[derive(Clone)]
struct Item {
    id: String,
    r: R,
    enabled: bool,
}

struct Picture {
    file: String,
    tex: Option<Texture>,
    w: i32,
    h: i32,
    soft: Option<Texture>,
    face: bool, // kept tiny, for the little faces a town full of people is drawn with
    used: u32,
}

#[derive(Default)]
struct Keys {
    title: String,
    typed: String,
    limit: usize,
    open: bool,
    shift: bool,
    opened: bool,
}

pub struct Ui {
    pub canvas: Canvas<Window>,
    maker: TextureCreator<WindowContext>,
    assets: String,
    fonts: [FontVec; 2],
    extra: Option<FontVec>,              // a player's own font, for other scripts
    glyphs: HashMap<(char, i32), Glyph>, // the sign of the size says bold
    emoji: HashMap<char, Option<Texture>>,
    sprites: HashMap<String, Option<Texture>>,
    wheels: HashMap<String, (String, Texture)>, // what each was made from
    pub theme: Theme,
    pub i18n: I18n,
    pub pads: Pads,
    items: Vec<Item>,
    last: Vec<Item>,
    held: String,
    screen: String,
    near: String, // what a tap just missed
    held_rect: R,
    waited: bool, // a frame went by with only the side menu to choose from
    pub input: Input,
    waiting: bool,
    moved: bool,
    pictures: VecDeque<Picture>, // newest first
    loads: u32,
    frame: u32,
    keys: Keys,
}

// A small file can claim an enormous picture, so the size is read before anything is unpacked.
const MOST_PIXELS: u64 = 112_000_000;
fn fits(w: u32, h: u32, most: u64) -> bool {
    w > 0 && h > 0 && w <= 16384 && h <= 16384 && w as u64 * h as u64 <= most
}

/// The picture as RGBA, shrunk by whole steps: a collection of photos would fill the memory.
fn decode(file: &str, largest: u32) -> Option<(u32, u32, Vec<u8>)> {
    use image::ImageDecoder;
    let mut reader = image::ImageReader::open(file).ok()?.with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    limits.max_alloc = Some(MOST_PIXELS * 8);
    reader.limits(limits);
    let decoder = reader.into_decoder().ok()?;
    let (sw, sh) = decoder.dimensions();
    let color = decoder.color_type();
    let deep = color.bytes_per_pixel() / color.channel_count() > 1;
    if !fits(sw, sh, if deep { 32_000_000 } else { MOST_PIXELS }) {
        return None;
    }
    let px = image::DynamicImage::from_decoder(decoder).ok()?.into_rgba8();
    let step = (sw.max(sh) / largest).max(1);
    let (w, h) = ((sw / step).max(1), (sh / step).max(1));
    if step == 1 {
        return Some((w, h, px.into_raw()));
    }
    let mut small = Vec::with_capacity(w as usize * h as usize * 4);
    for y in 0..h {
        for x in 0..w {
            small.extend_from_slice(&px.get_pixel((x * step).min(sw - 1), (y * step).min(sh - 1)).0);
        }
    }
    Some((w, h, small))
}

fn texture(maker: &TextureCreator<WindowContext>, format: PixelFormatEnum, w: u32, h: u32, pixels: &[u8]) -> Option<Texture> {
    let mut tex = maker.create_texture_static(format, w, h).ok()?;
    tex.update(None, pixels, w as usize * 4).ok()?;
    tex.set_blend_mode(BlendMode::Blend);
    Some(tex)
}

fn load(maker: &TextureCreator<WindowContext>, file: &str, largest: u32) -> Option<(Texture, i32, i32)> {
    let (w, h, px) = decode(file, largest)?;
    Some((texture(maker, PixelFormatEnum::ABGR8888, w, h, &px)?, w as i32, h as i32))
}

/// Capitals under 9 pixels cannot be read on a 7 inch screen.
fn legible(size: i32) -> i32 {
    size.max(14)
}

/// Chinese, Japanese and Korean are written without spaces: a line may end at any of them.
fn anywhere(c: char) -> bool {
    matches!(c as u32, 0x2e80..=0xd7ff | 0xf900..=0xfaff | 0xff00..=0xffef | 0x20000..)
}

fn invisible(c: char) -> bool {
    c == '\u{fe0f}' || c == '\u{200d}'
}

/// Buttons that spend, sell, discard, remove or confirm at one press, and Quit. The player can move
/// onto any of them; the game never puts the cursor there by itself. A new button of that sort
/// belongs on this list.
pub fn acts(id: &str) -> bool {
    const WHOLE: [&str; 25] = [
        "discard",
        "sell",
        "release",
        "delete",
        "folder:delete",
        "free:reset",
        "yes",
        "key:ok",
        "key:del",
        "quit",
        "sellhome",
        "clear",
        "upgrade",
        "p:over",
        "giveup",
        "flee",
        "b:flee",
        "store:all",
        "farm:plant",
        "h:party",
        "move",
        "e:mapdel",
        "e:noart",
        "e:nodoor",
        "e:unlock",
    ];
    const MORE: [&str; 4] = ["b:mend", "b:power", "b:sweep", "skill"];
    const STARTS: [&str; 16] =
        ["buy", "spin:", "give:", "sell:", "feed:", "use:", "open:", "build:", "plant:", "out:", "x:", "hide:", "pd:", "h:rm", "delete:", "s:del:"];
    const MORE_STARTS: [&str; 2] = ["s:over:", "e:nofoe"];
    WHOLE.contains(&id) || MORE.contains(&id) || STARTS.iter().chain(&MORE_STARTS).any(|s| id.starts_with(s))
}

/// Only moving between pages forgives a near miss; everything else needs an exact tap.
fn navigation(id: &str) -> bool {
    const WHOLE: [&str; 11] =
        ["back", "set:back", "inside:back", "p:back", "pick:cancel", "pick:prev", "pick:next", "prev", "next", "rows:prev", "rows:next"];
    (id != "nav:save" && id.starts_with("nav:"))
        || id == "settings"
        || WHOLE.contains(&id)
        || ["tab:", "tt:", "sim:", "room:", "e:tab"].iter().any(|s| id.starts_with(s))
}

fn font(file: &str) -> Option<FontVec> {
    let mut data = Vec::new();
    std::fs::File::open(file).ok()?.take(64 << 20).read_to_end(&mut data).ok()?;
    FontVec::try_from_vec_and_index(data, 0).ok()
}

impl Ui {
    /// `assets` is the folder of fonts and pictures.
    pub fn new(canvas: Canvas<Window>, assets: &str, player_font: &str, i18n: I18n, pads: Pads) -> Option<Ui> {
        let maker = canvas.texture_creator();
        let fonts = [font(&format!("{assets}DejaVuSans.ttf"))?, font(&format!("{assets}DejaVuSans-Bold.ttf"))?];
        Some(Ui {
            canvas,
            maker,
            assets: assets.into(),
            fonts,
            extra: font(player_font),
            glyphs: HashMap::new(),
            emoji: HashMap::new(),
            sprites: HashMap::new(),
            wheels: HashMap::new(),
            theme: Theme::new("purple", false),
            i18n,
            pads,
            items: Vec::new(),
            last: Vec::new(),
            held: String::new(),
            screen: String::new(),
            near: String::new(),
            held_rect: R::default(),
            waited: false,
            input: Input::default(),
            waiting: false,
            moved: false,
            pictures: VecDeque::new(),
            loads: 0,
            frame: 0,
            keys: Keys::default(),
        })
    }

    // ---- Shapes ----

    pub fn fill(&mut self, at: R, c: Color) {
        let Some(rect) = at.sdl() else { return };
        self.canvas.set_blend_mode(if c.a == 255 { BlendMode::None } else { BlendMode::Blend });
        self.canvas.set_draw_color(c);
        let _ = self.canvas.fill_rect(rect);
    }

    pub fn round(&mut self, at: R, c: Color, radius: i32) {
        let radius = radius.min(at.w / 2).min(at.h / 2).max(0);
        self.fill(r(at.x, at.y + radius, at.w, at.h - 2 * radius), c);
        for i in 0..radius {
            let dy = (radius - i) as f64 - 0.5;
            let inset = radius - (((radius * radius) as f64 - dy * dy).sqrt() + 0.5) as i32;
            self.fill(r(at.x + inset, at.y + i, at.w - 2 * inset, 1), c);
            self.fill(r(at.x + inset, at.y + at.h - 1 - i, at.w - 2 * inset, 1), c);
        }
    }

    pub fn boxed(&mut self, at: R, inside: Color, border: Color, radius: i32, width: i32) {
        self.round(at, border, radius);
        self.round(at.grow(-width), inside, radius - width);
    }

    /// How full something is.
    pub fn bar(&mut self, at: R, part: f64, c: Color) {
        self.round(at, self.theme.line, at.h / 2);
        if part > 0.0 {
            self.round(r(at.x, at.y, at.h.max((at.w as f64 * part.min(1.0)) as i32), at.h), c, at.h / 2);
        }
    }

    // ---- Words ----

    fn glyph(&mut self, c: char, size: i32, bold: bool) -> &mut Glyph {
        let key = (c, if bold { -size } else { size });
        if !self.glyphs.contains_key(&key) {
            let own = &self.fonts[bold as usize];
            let font = match &self.extra {
                Some(extra) if own.glyph_id(c).0 == 0 && extra.glyph_id(c).0 != 0 => extra,
                _ => own,
            };
            let scaled = font.as_scaled(PxScale::from(size as f32));
            let id = font.glyph_id(c);
            let mut g = Glyph { tex: None, w: 0, h: 0, x: 0, y: 0, advance: (scaled.h_advance(id) + 0.5) as i32 };
            if let Some(outline) = font.outline_glyph(id.with_scale(PxScale::from(size as f32))) {
                let bounds = outline.px_bounds();
                let (w, h) = (bounds.width() as u32, bounds.height() as u32);
                if w > 0 && h > 0 {
                    let mut px = vec![0u8; (w * h * 4) as usize];
                    outline.draw(|x, y, cover| {
                        let at = ((y * w + x) * 4) as usize;
                        if at + 4 <= px.len() {
                            let v = ((cover.clamp(0.0, 1.0) * 255.0) as u32) << 24 | 0xffffff;
                            px[at..at + 4].copy_from_slice(&v.to_ne_bytes());
                        }
                    });
                    g.tex = texture(&self.maker, PixelFormatEnum::ARGB8888, w, h, &px);
                    g.w = w as i32;
                    g.h = h as i32;
                    g.x = bounds.min.x as i32;
                    g.y = (scaled.ascent() + 0.5) as i32 + bounds.min.y as i32;
                }
            }
            self.glyphs.insert(key, g);
        }
        self.glyphs.get_mut(&key).unwrap()
    }

    /// Emoji are drawn from pictures of their own, as the fonts have no colour.
    fn emoji(&mut self, c: char) -> bool {
        if (c as u32) < 0x2300 {
            return false;
        }
        let (maker, assets) = (&self.maker, &self.assets);
        self.emoji.entry(c).or_insert_with(|| load(maker, &format!("{assets}emoji-{:x}.png", c as u32), 512).map(|t| t.0)).is_some()
    }

    fn advance(&mut self, c: char, size: i32, bold: bool) -> i32 {
        if self.emoji(c) {
            size + 4
        } else {
            self.glyph(c, size, bold).advance
        }
    }

    fn raw_width(&mut self, s: &str, size: i32, bold: bool) -> i32 {
        let size = legible(size);
        s.chars().filter(|&c| !invisible(c)).map(|c| self.advance(c, size, bold)).sum()
    }

    #[allow(clippy::too_many_arguments)]
    fn raw(&mut self, s: &str, x: i32, y: i32, size: i32, color: Color, max: i32, bold: bool) {
        let size = legible(size);
        let mut at = x;
        for c in s.chars().filter(|&c| !invisible(c)) {
            if self.emoji(c) {
                if max != 0 && at + size + 4 > x + max {
                    break;
                }
                let to = r(at + 1, y, size + 2, size + 2);
                if let (Some(Some(picture)), Some(to)) = (self.emoji.get_mut(&c), to.sdl()) {
                    picture.set_alpha_mod(color.a);
                    let _ = self.canvas.copy(picture, None, to);
                }
                at += size + 4;
                continue;
            }
            self.glyph(c, size, bold);
            let g = self.glyphs.get_mut(&(c, if bold { -size } else { size })).unwrap();
            if max != 0 && at + g.advance > x + max {
                break;
            }
            if let (Some(tex), Some(to)) = (&mut g.tex, r(at + g.x, y + g.y, g.w, g.h).sdl()) {
                tex.set_color_mod(color.r, color.g, color.b);
                let _ = self.canvas.copy(tex, None, to);
            }
            at += g.advance;
        }
    }

    /// A longer language gets smaller letters before it loses any, and "..." if even that is not
    /// enough. English is drawn as it always was.
    fn fitted(&mut self, s: &str, size: &mut i32, room: i32, bold: bool) -> String {
        let mut shown = self.i18n.tr(s);
        if room == 0 || !self.i18n.translated(s) {
            return shown;
        }
        while *size > 14 && self.raw_width(&shown, *size, bold) > room {
            *size -= 1;
        }
        if self.raw_width(&shown, *size, bold) <= room {
            return shown;
        }
        self.i18n.report("clip", &shown);
        while !shown.is_empty() && self.raw_width(&format!("{shown}\u{2026}"), *size, bold) > room {
            shown.pop();
        }
        shown + "\u{2026}"
    }

    pub fn text_width(&mut self, s: &str, size: i32) -> i32 {
        let shown = self.i18n.tr(s);
        self.raw_width(&shown, size, false)
    }

    pub fn width_of(&mut self, s: &str, size: i32, bold: bool) -> i32 {
        let shown = self.i18n.tr(s);
        self.raw_width(&shown, size, bold)
    }

    /// `max` is the room there is, or 0 for any.
    pub fn text(&mut self, s: &str, x: i32, y: i32, size: i32, c: Color, max: i32) {
        self.text_as(s, x, y, size, c, max, false);
    }
    pub fn bold(&mut self, s: &str, x: i32, y: i32, size: i32, c: Color, max: i32) {
        self.text_as(s, x, y, size, c, max, true);
    }
    #[allow(clippy::too_many_arguments)]
    fn text_as(&mut self, s: &str, x: i32, y: i32, size: i32, c: Color, max: i32, bold: bool) {
        let mut size = legible(size);
        let shown = self.fitted(s, &mut size, max, bold);
        self.raw(&shown, x, y, size, c, max, bold);
    }

    pub fn centered(&mut self, s: &str, at: R, size: i32, c: Color, bold: bool) {
        let mut size = legible(size);
        let shown = self.fitted(s, &mut size, at.w - 6, bold);
        let w = self.raw_width(&shown, size, bold).min(at.w - 6);
        self.raw(&shown, at.x + (at.w - w) / 2, at.y + (at.h - size) / 2, size, c, at.w - 6, bold);
    }

    /// Words wrapped to a width; answers with where the next line would go.
    pub fn wrapped(&mut self, s: &str, x: i32, y: i32, w: i32, size: i32, c: Color) -> i32 {
        self.wrapped_as(s, x, y, w, size, c, false)
    }
    pub fn wrapped_bold(&mut self, s: &str, x: i32, y: i32, w: i32, size: i32, c: Color) -> i32 {
        self.wrapped_as(s, x, y, w, size, c, true)
    }

    #[allow(clippy::too_many_arguments)]
    fn wrapped_as(&mut self, s: &str, x: i32, mut y: i32, w: i32, size: i32, c: Color, bold: bool) -> i32 {
        let size = legible(size);
        let whole = self.i18n.tr(s);
        let (mut line, mut word) = (String::new(), String::new());
        let mut space = false; // between the line and the word
        macro_rules! fit {
            () => {
                if !word.is_empty() {
                    let longer = if line.is_empty() { word.clone() } else { format!("{line}{}{word}", if space { " " } else { "" }) };
                    if !line.is_empty() && self.raw_width(&longer, size, bold) > w {
                        self.raw(&line, x, y, size, c, w, bold);
                        y += size + 6;
                        line = word.clone();
                    } else {
                        line = longer;
                    }
                    word.clear();
                }
            };
        }
        for ch in whole.chars() {
            if ch == ' ' {
                fit!();
                space = true;
            } else if ch == '\n' {
                fit!();
                self.raw(&line, x, y, size, c, w, bold);
                y += size + 6;
                line.clear();
                space = false;
            } else if anywhere(ch) {
                fit!();
                word.push(ch);
                fit!();
                space = false;
            } else {
                word.push(ch);
            }
        }
        fit!();
        if line.is_empty() {
            return y;
        }
        self.raw(&line, x, y, size, c, w, bold);
        y + size + 6
    }

    // ---- Choosing ----

    pub fn focus(&mut self, id: &str) {
        self.held = id.into();
    }
    pub fn focused(&self) -> &str {
        &self.held
    }
    /// Drawn on the last frame.
    pub fn shown(&self, id: &str) -> bool {
        self.last.iter().any(|i| i.id == id)
    }
    /// The screen has moved the choice itself this frame.
    pub fn stay(&mut self) {
        self.moved = true;
    }
    /// The screen has used the pad itself: nothing else reacts to it.
    pub fn take(&mut self) {
        self.input.accept = false;
        self.moved = true;
    }
    /// A tap inside `at`, for things that work out for themselves what was touched.
    pub fn take_tap(&mut self, at: R) -> Option<(i32, i32)> {
        if !self.input.tapped || self.keys.open || !at.has(self.input.x, self.input.y) {
            return None;
        }
        self.input.tapped = false;
        Some((self.input.x, self.input.y))
    }
    /// The ring round the chosen thing, drawn on top.
    pub fn outline(&mut self, id: &str, at: R) {
        if self.held != id {
            return;
        }
        let ring = rgb(0xffd978);
        self.fill(r(at.x - 4, at.y - 4, at.w + 8, 4), ring);
        self.fill(r(at.x - 4, at.y + at.h, at.w + 8, 4), ring);
        self.fill(r(at.x - 4, at.y, 4, at.h), ring);
        self.fill(r(at.x + at.w, at.y, 4, at.h), ring);
    }

    /// A picture is still waiting to be read.
    pub fn loading(&self) -> bool {
        self.waiting
    }

    /// `screen` changes when what is shown changes.
    pub fn begin(&mut self, input: Input, screen: &str) {
        self.input = input;
        self.items.clear();
        self.loads = 0;
        self.frame += 1;
        self.waiting = false;
        self.moved = false;
        if screen != self.screen {
            self.screen = screen.into();
            self.held.clear();
            self.last.clear();
        }
        // A finger that lands just outside a button still means that button.
        self.near.clear();
        if !input.tapped {
            return;
        }
        let mut best = 9; // pixels
        for i in &self.last {
            if i.r.has(input.x, input.y) {
                self.near.clear();
                return;
            }
            let dx = (i.r.x - input.x).max(input.x - (i.r.x + i.r.w - 1)).max(0);
            let dy = (i.r.y - input.y).max(input.y - (i.r.y + i.r.h - 1)).max(0);
            let d = dx.max(dy);
            if i.enabled && d < best {
                best = d;
                self.near = i.id.clone();
            }
        }
        // Dropped after the search, so a miss beside one is not handed to the next button.
        if !navigation(&self.near) {
            self.near.clear();
        }
    }

    /// The same as a button without a drawing, for things that draw themselves.
    pub fn area(&mut self, id: &str, at: R, enabled: bool) -> bool {
        self.items.push(Item { id: id.into(), r: at, enabled });
        if !enabled || (self.keys.open && !id.starts_with("key:")) {
            return false;
        }
        let touched = self.input.tapped && (at.has(self.input.x, self.input.y) || id == self.near);
        if touched {
            self.held = id.into();
        }
        if !touched && !(self.input.accept && self.held == id) {
            return false;
        }
        // One press does one thing: nothing drawn later in this frame can be set off by it.
        self.input.accept = false;
        self.input.tapped = false;
        true
    }

    /// A button, as the desktop game draws them. True on the frame it is chosen. `id` names it, so
    /// the choice stays put between frames.
    pub fn button(&mut self, id: &str, at: R, label: &str, style: Look) -> bool {
        self.icon_button(id, at, label, style, "")
    }

    /// A button with one of the game's own pictures beside the words.
    pub fn icon_button(&mut self, id: &str, at: R, label: &str, style: Look, icon: &str) -> bool {
        let pressed = self.area(id, at, style.enabled);
        if self.held == id && style.enabled {
            self.round(at.grow(3), rgb(0xffd978), 11);
        }
        let t = self.theme;
        let mut inside = if style.primary { t.accent } else { t.control };
        let mut border = if style.primary { t.accent } else { t.border };
        let mut ink = if style.primary { rgb(0xffffff) } else { t.text };
        if !style.enabled {
            let dim = |a: Color| {
                Color::RGB(
                    ((a.r as u16 + t.bg.r as u16) / 2) as u8,
                    ((a.g as u16 + t.bg.g as u16) / 2) as u8,
                    ((a.b as u16 + t.bg.b as u16) / 2) as u8,
                )
            };
            inside = dim(inside);
            border = dim(border);
            ink = dim(ink);
        }
        self.boxed(at, inside, border, 8, 1);
        // A centred label may run closer to the edges than a left one, so narrow buttons keep their whole word.
        let pic = if icon.is_empty() { 0 } else { style.size + 6 };
        let beside = style.left || pic != 0;
        let room = at.w - if beside { 14 } else { 6 };
        let mut size = legible(style.size);
        let shown = self.fitted(label, &mut size, room - pic, false);
        let w = self.raw_width(&shown, size, false).min(if beside { at.w - 16 - pic } else { room });
        let x = if style.left { at.x + 10 } else { at.x + (at.w - w - pic) / 2 };
        if pic != 0 {
            let side = style.size + 4;
            self.sprite(icon, r(x, at.y + (at.h - side) / 2, side, side), if style.enabled { 255 } else { 110 });
        }
        self.raw(&shown, x + pic, at.y + (at.h - size) / 2, size, ink, room - pic, false);
        pressed
    }

    /// Moves to the nearest thing in the pressed direction. It works from where the things were
    /// drawn last, so there is never anything it cannot reach.
    pub fn end(&mut self) {
        self.last = self.items.clone();
        let from = self.last.iter().find(|i| i.id == self.held).filter(|i| i.enabled).cloned();
        match from {
            None => {
                // What was chosen has gone: take the nearest thing to where it was.
                let mut best = 1 << 30;
                self.held.clear();
                let keep_out = !self.waited && !(self.held_rect.w != 0 && self.held_rect.x < 184);
                let mut only_menu = false;
                for i in &self.last {
                    if !i.enabled || acts(&i.id) {
                        continue;
                    }
                    // Not into the side menu, unless that is where the choice already was. A screen
                    // that is still changing over gets a frame to draw what it has first.
                    if keep_out && i.id.starts_with("nav:") {
                        only_menu = true;
                        continue;
                    }
                    let d = if self.held_rect.w != 0 { (i.r.x - self.held_rect.x).abs() + (i.r.y - self.held_rect.y).abs() } else { 0 };
                    if d < best {
                        best = d;
                        self.held = i.id.clone();
                    }
                }
                self.waited = self.held.is_empty() && only_menu;
            }
            Some(from) if !self.moved && (self.input.dx != 0 || self.input.dy != 0) => {
                let (x, y) = (from.r.x + from.r.w / 2, from.r.y + from.r.h / 2);
                let (dx, dy) = (self.input.dx, self.input.dy);
                let mut best = 1 << 30;
                let mut to = None;
                let up_down = dx == 0 && from.r.x + from.r.w > 184;
                for i in &self.last {
                    // Up and down stay on the screen: the side menu is to the left.
                    if !i.enabled || i.id == self.held || (up_down && i.r.x + i.r.w <= 184) {
                        continue;
                    }
                    let (ax, ay) = (i.r.x + i.r.w / 2 - x, i.r.y + i.r.h / 2 - y);
                    let ahead = ax * dx + ay * dy;
                    let aside = (ax * dy).abs() + (ay * dx).abs();
                    if ahead < 4 {
                        continue;
                    }
                    let score = ahead + aside * 3;
                    if score < best {
                        best = score;
                        to = Some(&i.id);
                    }
                }
                if let Some(to) = to {
                    self.held = to.clone();
                }
            }
            Some(_) => {}
        }
        if let Some(now) = self.last.iter().find(|i| i.id == self.held) {
            self.held_rect = now.r;
        }
    }

    // ---- Pictures ----

    /// A player's picture.
    pub fn picture(&mut self, file: &str, at: R, cover: bool, blur: bool) {
        self.picture_shaded(file, at, cover, blur, 255);
    }

    /// None until it has been read.
    pub fn picture_size(&self, file: &str) -> Option<(i32, i32)> {
        self.pictures.iter().find(|p| p.file == file && p.tex.is_some()).map(|p| (p.w, p.h))
    }

    pub fn picture_shaded(&mut self, file: &str, at: R, cover: bool, blur: bool, shade: u8) {
        let face = at.w.max(at.h) <= 96;
        let found = self.pictures.iter().position(|p| p.file == file && (!p.face || face));
        match found {
            Some(i) => {
                let mut p = self.pictures.remove(i).unwrap();
                p.used = self.frame;
                self.pictures.push_front(p);
            }
            None => {
                // One new picture a frame, so a page of them never stops the buttons working.
                self.loads += 1;
                if self.loads > 1 {
                    self.waiting = true;
                    let muted = self.theme.muted;
                    self.centered("...", at, 24, muted, false);
                    return;
                }
                let largest = if face {
                    96
                } else if at.w.max(at.h) > 600 {
                    1280
                } else {
                    512
                };
                let loaded = load(&self.maker, file, largest);
                let (tex, w, h) = match loaded {
                    Some((t, w, h)) => (Some(t), w, h),
                    None => (None, 0, 0),
                };
                self.pictures.push_front(Picture { file: file.into(), tex, w, h, soft: None, face, used: self.frame });
                // 40 large ones and 256 faces are kept. Never dropped: one that was on the screen just
                // now, or a screen with more than that would read them all from disk again for ever.
                let (mut large, mut faces) = (0, 0);
                let frame = self.frame;
                self.pictures.retain_mut(|p| {
                    let over = if p.face {
                        faces += 1;
                        faces > 256
                    } else {
                        large += 1;
                        large > 40
                    };
                    let keep = !(over && frame - p.used > 1);
                    if !keep {
                        destroy(p.tex.take());
                        destroy(p.soft.take());
                    }
                    keep
                });
            }
        }
        if self.pictures[0].tex.is_none() {
            let muted = self.theme.muted;
            self.centered("No preview", at, 16, muted, false);
            return;
        }
        let p = &mut self.pictures[0];
        let Some(to) = at.sdl() else { return };
        if blur {
            // Only the colours of a few big squares are kept.
            if p.soft.is_none() {
                p.soft = load(&self.maker, file, 6).map(|t| t.0);
            }
            if let Some(soft) = &p.soft {
                let _ = self.canvas.copy(soft, None, to);
            }
            return;
        }
        let tex = p.tex.as_mut().unwrap();
        tex.set_color_mod(shade, shade, shade);
        let (wide, tall) = (at.w as f32 / p.w as f32, at.h as f32 / p.h as f32);
        let scale = if cover { wide.max(tall) } else { wide.min(tall) };
        if cover {
            let (w, h) = (p.w.min((at.w as f32 / scale) as i32), p.h.min((at.h as f32 / scale) as i32));
            let from = r((p.w - w) / 2, (p.h - h) / 2, w, h);
            if let Some(from) = from.sdl() {
                let _ = self.canvas.copy(tex, from, to);
            }
            return;
        }
        let (w, h) = ((p.w as f32 * scale) as i32, (p.h as f32 * scale) as i32);
        if let Some(to) = r(at.x + (at.w - w) / 2, at.y + (at.h - h) / 2, w, h).sdl() {
            let _ = self.canvas.copy(tex, None, to);
        }
    }

    /// A wheel of slices (in degrees, clockwise from the top), turned by `turn` degrees.
    pub fn pie(&mut self, key: &str, at: R, widths: &[f64], colors: &[Color], turn: f64) {
        let side = at.w.min(at.h);
        if side <= 0 || widths.is_empty() || colors.is_empty() {
            return;
        }
        let made = format!("{side}:{turn}:{widths:?}");
        if self.wheels.get(key).is_none_or(|w| w.0 != made) {
            let mut px = vec![0u8; (side * side * 4) as usize];
            let half = side as f64 / 2.0;
            for y in 0..side {
                for x in 0..side {
                    let (dx, dy) = (x as f64 + 0.5 - half, y as f64 + 0.5 - half);
                    let far = (dx * dx + dy * dy).sqrt();
                    if far > half {
                        continue;
                    }
                    let angle = (dx.atan2(-dy).to_degrees() - turn).rem_euclid(360.0);
                    let (mut i, mut end) = (0, 0.0);
                    while i + 1 < widths.len() {
                        end += widths[i];
                        if angle < end {
                            break;
                        }
                        i += 1;
                    }
                    let c = colors[i % colors.len()];
                    let alpha = if far > half - 1.0 { ((half - far) * 255.0) as u32 } else { 255 };
                    let v = alpha << 24 | (c.r as u32) << 16 | (c.g as u32) << 8 | c.b as u32;
                    let from = ((y * side + x) * 4) as usize;
                    px[from..from + 4].copy_from_slice(&v.to_ne_bytes());
                }
            }
            if let Some((_, old)) = self.wheels.remove(key) {
                destroy(Some(old));
            }
            let Some(tex) = texture(&self.maker, PixelFormatEnum::ARGB8888, side as u32, side as u32, &px) else { return };
            self.wheels.insert(key.into(), (made, tex));
        }
        if let (Some((_, tex)), Some(to)) = (self.wheels.get(key), r(at.x, at.y, side, side).sdl()) {
            let _ = self.canvas.copy(tex, None, to);
        }
    }

    /// One of the game's own pictures.
    pub fn sprite(&mut self, name: &str, at: R, alpha: u8) {
        if !self.sprites.contains_key(name) {
            let loaded = load(&self.maker, &format!("{}{name}.png", self.assets), 512).map(|t| t.0);
            self.sprites.insert(name.into(), loaded);
        }
        if let (Some(Some(tex)), Some(to)) = (self.sprites.get_mut(name), at.sdl()) {
            tex.set_alpha_mod(alpha);
            let _ = self.canvas.copy(tex, None, to);
        }
    }

    pub fn forget_pictures(&mut self) {
        for mut p in self.pictures.drain(..) {
            destroy(p.tex.take());
            destroy(p.soft.take());
        }
    }

    // ---- The keyboard ----

    pub fn ask(&mut self, heading: &str, start: &str, limit: usize) {
        self.keys = Keys { title: heading.into(), typed: start.into(), limit, open: true, opened: true, shift: start.is_empty() };
        self.focus("key:q");
    }
    pub fn typing(&self) -> bool {
        self.keys.open
    }
    pub fn type_text(&mut self, text: &str) {
        if self.keys.open && self.keys.typed.len() + text.len() <= self.keys.limit {
            self.keys.typed.push_str(text);
        }
    }
    pub fn erase_char(&mut self) {
        if self.keys.open {
            self.keys.typed.pop();
        }
    }

    /// The text, when it was accepted.
    pub fn keyboard(&mut self, input: Input) -> Option<String> {
        if !self.keys.open {
            return None;
        }
        // The press that opened it must not also type on it.
        if self.keys.opened {
            self.keys.opened = false;
            self.input = Input::default();
        }
        let t = self.theme;
        self.fill(r(0, 0, W, H), rgba(0, 190));
        self.boxed(r(140, 90, 1000, 540), t.panel, t.border, 14, 1);
        let title = self.keys.title.clone();
        self.bold(&title, 170, 110, 26, t.text, 0);
        self.boxed(r(170, 156, 940, 52), t.bg, t.border, 8, 1);
        let typed = own(&format!("{}_", self.keys.typed));
        self.text(&typed, 184, 166, 28, t.text, 912);
        for (y, row) in ["1234567890", "qwertyuiop", "asdfghjkl-", "zxcvbnm,.'"].iter().enumerate() {
            for (x, c) in row.chars().enumerate() {
                let shown = if self.keys.shift { c.to_ascii_uppercase() } else { c }.to_string();
                if self.button(&format!("key:{c}"), r(170 + x as i32 * 94, 228 + y as i32 * 66, 86, 58), &shown, look(26)) {
                    self.type_text(&shown);
                    self.keys.shift = false;
                }
            }
        }
        let shift = if self.keys.shift { "SHIFT" } else { "shift" };
        if self.button("key:shift", r(170, 500, 180, 60), shift, Look::default()) {
            self.keys.shift = !self.keys.shift;
        }
        if self.button("key:space", r(362, 500, 330, 60), "space", Look::default()) {
            self.type_text(" ");
        }
        if self.button("key:del", r(704, 500, 180, 60), "delete", Look::default()) {
            self.erase_char();
        }
        if self.button("key:ok", r(896, 500, 214, 60), "OK", look(24).primary(true)) {
            self.keys.open = false;
            return Some(self.keys.typed.clone());
        }
        if self.button("key:cancel", r(896, 108, 214, 40), "Cancel", Look::default()) || input.back {
            self.keys.open = false;
        }
        // Shortcuts laid out as the consoles' own keyboards have them.
        if input.alt {
            self.erase_char();
        }
        if input.extra {
            self.type_text(" ");
        }
        if input.pause {
            self.keys.open = false;
            return Some(self.keys.typed.clone());
        }
        if self.pads.style() != Style::Keyboard {
            let hint = format!(
                "{} delete    {} space    {} OK    {} cancel",
                self.pads.name(Button::Alt),
                self.pads.name(Button::Extra),
                self.pads.name(Button::Start),
                self.pads.name(Button::Back)
            );
            self.text(&hint, 170, 584, 17, t.muted, 0);
        }
        None
    }
}

fn destroy(tex: Option<Texture>) {
    if let Some(tex) = tex {
        // SAFETY: the renderer that made it is still alive.
        unsafe { tex.destroy() };
    }
}

/// Marks words the player wrote, which are drawn as they are.
pub fn own(s: &str) -> String {
    format!("\u{1}{s}")
}
