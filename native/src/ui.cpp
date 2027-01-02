#include "ui.hpp"
#include "pad.hpp"
#include "i18n.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <list>
#include <map>

#define STB_TRUETYPE_IMPLEMENTATION
#include "stb_truetype.h"
#include "webp/src/webp/decode.h"
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#define STBI_ONLY_GIF
#define STBI_MAX_DIMENSIONS 16384
#include "stb_image.h"

namespace ui {

static SDL_Renderer* ren;
static std::vector<unsigned char> fontData[2];
static stbtt_fontinfo fonts[2];
static std::vector<unsigned char> extraData; // a player's own font, for other scripts
static stbtt_fontinfo extra;
static bool hasExtra = false;
static std::string assets;
static std::map<std::string, SDL_Texture*> sprites;
static bool waiting = false, moved = false;
Theme theme;
const std::vector<std::string> COLORS = {"purple", "pink", "red", "orange", "green", "teal", "blue", "gray"};

struct Glyph { SDL_Texture* tex = nullptr; int w = 0, h = 0, x = 0, y = 0, advance = 0; };
static std::map<std::pair<int, int>, Glyph> glyphs; // the sign of the size says bold

struct Item { std::string id; SDL_Rect r; bool enabled; };
static std::vector<Item> items, last;
static std::string held, screenName, near; // near: what a tap just missed
static SDL_Rect heldRect{0, 0, 0, 0};
static bool waited = false; // a frame went by with only the side menu to choose from
static Input in;

// `face`: kept tiny, for the little faces a town full of people is drawn with.
struct Picture { std::string file; SDL_Texture* tex; int w, h; SDL_Texture* soft = nullptr; int sw = 0, sh = 0; bool face = false; Uint32 used = 0; };
static std::list<Picture> pictures; // newest first
static int loads = 0;
static Uint32 frame = 0;

static std::string title, typed;
static int limit = 0;
static bool open_ = false, shift = true, opened = false;

SDL_Color rgb(unsigned hex, int alpha) {
  return {static_cast<Uint8>(hex >> 16), static_cast<Uint8>(hex >> 8), static_cast<Uint8>(hex), static_cast<Uint8>(alpha)};
}

static SDL_Color hsl(double h, double sat, double l) {
  double c = (1 - std::fabs(2 * l - 1)) * sat, x = c * (1 - std::fabs(std::fmod(h / 60, 2) - 1)), m = l - c / 2;
  double r = h < 60 ? c : h < 120 ? x : h < 240 ? 0 : h < 300 ? x : c;
  double g = h < 60 ? x : h < 180 ? c : h < 240 ? x : 0;
  double bl = h < 120 ? 0 : h < 180 ? x : h < 300 ? c : x;
  auto part = [m](double v) { return static_cast<Uint8>((v + m) * 255 + 0.5); };
  return {part(r), part(g), part(bl), 255};
}

void setTheme(const std::string& color, bool light) {
  // Hue and strength of the background, then of the accent, as in the game's style sheet.
  static const double sets[][5] = {{252, .24, 337, .55, .52}, {330, .30, 330, .60, .48}, {355, .28, 355, .62, .46},
                                   {24, .32, 22, .80, .38},   {145, .22, 145, .55, .30}, {185, .26, 185, .65, .29},
                                   {218, .30, 215, .65, .45}, {220, 0, 220, .08, .42}};
  size_t i = 0;
  while (i < COLORS.size() && COLORS[i] != color) i++;
  const double* v = sets[i < COLORS.size() ? i : 0];
  double h = v[0], s = v[1], ah = v[2], as = v[3], al = v[4];
  theme.accent = hsl(ah, as, al);
  if (light) {
    theme.bg = hsl(h, s, .95), theme.panel = hsl(h, s, .90), theme.card = hsl(h, s, .99), theme.control = hsl(h, s, .99);
    theme.line = hsl(h, s, .84), theme.border = hsl(h, s, .74), theme.muted = hsl(h, s, .36), theme.text = hsl(h, .30, .12);
    theme.accentInk = hsl(ah, .70, .36), theme.notice = hsl(ah, .60, .88), theme.gold = rgb(0x7a5200);
  } else {
    theme.bg = hsl(h, s, .09), theme.panel = hsl(h, s, .13), theme.card = hsl(h, s, .18), theme.control = hsl(h, s, .20);
    theme.line = hsl(h, s, .25), theme.border = hsl(h, s, .30), theme.muted = hsl(h, s, .70), theme.text = hsl(h, .30, .94);
    theme.accentInk = hsl(ah, 1, .78), theme.notice = hsl(ah, .22, .20), theme.gold = rgb(0xffd36b);
  }
}

static bool loadFont(int which, const std::string& file) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return false;
  fseek(f, 0, SEEK_END);
  long size = ftell(f);
  fseek(f, 0, SEEK_SET);
  fontData[which].resize(size > 0 ? size : 0);
  bool ok = size > 0 && fread(fontData[which].data(), 1, size, f) == static_cast<size_t>(size);
  fclose(f);
  return ok && stbtt_InitFont(&fonts[which], fontData[which].data(), 0) != 0;
}

bool init(SDL_Renderer* renderer, const std::string& folder) {
  ren = renderer;
  assets = folder;
  setTheme("purple", false);
  return loadFont(0, folder + "DejaVuSans.ttf") && loadFont(1, folder + "DejaVuSans-Bold.ttf");
}

void playerFont(const std::string& file) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return;
  fseek(f, 0, SEEK_END);
  long size = ftell(f);
  fseek(f, 0, SEEK_SET);
  if (size > 0 && size <= (64 << 20)) {
    extraData.resize(size);
    int at = fread(extraData.data(), 1, size, f) == static_cast<size_t>(size) ? stbtt_GetFontOffsetForIndex(extraData.data(), 0) : -1;
    hasExtra = at >= 0 && stbtt_InitFont(&extra, extraData.data(), at) != 0;
  }
  fclose(f);
}

std::string own(const std::string& s) { return "\x01" + s; }
const std::string& tr(const std::string& s) { return i18n::tr(s); }

void fill(SDL_Rect r, SDL_Color c) {
  SDL_SetRenderDrawBlendMode(ren, c.a == 255 ? SDL_BLENDMODE_NONE : SDL_BLENDMODE_BLEND);
  SDL_SetRenderDrawColor(ren, c.r, c.g, c.b, c.a);
  SDL_RenderFillRect(ren, &r);
}

void round(SDL_Rect r, SDL_Color c, int radius) {
  radius = std::max(0, std::min({radius, r.w / 2, r.h / 2}));
  fill({r.x, r.y + radius, r.w, r.h - 2 * radius}, c);
  for (int i = 0; i < radius; i++) {
    double dy = radius - i - 0.5;
    int inset = radius - static_cast<int>(std::sqrt(radius * radius - dy * dy) + 0.5);
    fill({r.x + inset, r.y + i, r.w - 2 * inset, 1}, c);
    fill({r.x + inset, r.y + r.h - 1 - i, r.w - 2 * inset, 1}, c);
  }
}

void box(SDL_Rect r, SDL_Color inside, SDL_Color border, int radius, int width) {
  round(r, border, radius);
  round({r.x + width, r.y + width, r.w - 2 * width, r.h - 2 * width}, inside, radius - width);
}

static int nextCode(const std::string& s, size_t& i) {
  unsigned char c = s[i++];
  if (c < 0x80) return c;
  int extra = c >= 0xf0 ? 3 : c >= 0xe0 ? 2 : 1;
  int code = c & (0x3f >> extra);
  while (extra-- && i < s.size()) code = (code << 6) | (static_cast<unsigned char>(s[i++]) & 0x3f);
  return code;
}

static const Glyph& glyph(int code, int size, bool bold) {
  const bool other = hasExtra && !stbtt_FindGlyphIndex(&fonts[bold], code) && stbtt_FindGlyphIndex(&extra, code);
  const stbtt_fontinfo& font = other ? extra : fonts[bold];
  auto key = std::make_pair(code, bold ? -size : size);
  auto found = glyphs.find(key);
  if (found != glyphs.end()) return found->second;
  Glyph g;
  float scale = stbtt_ScaleForPixelHeight(&font, static_cast<float>(size));
  int advance, bearing, ascent;
  stbtt_GetCodepointHMetrics(&font, code, &advance, &bearing);
  stbtt_GetFontVMetrics(&font, &ascent, nullptr, nullptr);
  g.advance = static_cast<int>(advance * scale + 0.5f);
  int w = 0, h = 0, xoff = 0, yoff = 0;
  unsigned char* bits = stbtt_GetCodepointBitmap(&font, 0, scale, code, &w, &h, &xoff, &yoff);
  if (bits && w && h) {
    std::vector<Uint32> pixels(w * h);
    for (int i = 0; i < w * h; i++) pixels[i] = (static_cast<Uint32>(bits[i]) << 24) | 0xffffff;
    g.tex = SDL_CreateTexture(ren, SDL_PIXELFORMAT_ARGB8888, SDL_TEXTUREACCESS_STATIC, w, h);
    SDL_UpdateTexture(g.tex, nullptr, pixels.data(), w * 4);
    SDL_SetTextureBlendMode(g.tex, SDL_BLENDMODE_BLEND);
    g.w = w;
    g.h = h;
    g.x = xoff;
    g.y = static_cast<int>(ascent * scale + 0.5f) + yoff;
  }
  if (bits) stbtt_FreeBitmap(bits, nullptr);
  return glyphs.emplace(key, g).first->second;
}

static SDL_Texture* load(const std::string& file, int& w, int& h, int largest = 512);

// Emoji are drawn from pictures of their own, as the fonts have no colour.
static SDL_Texture* emoji(int code) {
  if (code < 0x2300) return nullptr;
  static std::map<int, SDL_Texture*> known;
  auto found = known.find(code);
  if (found != known.end()) return found->second;
  char name[32];
  snprintf(name, sizeof name, "emoji-%x.png", code);
  int w, h;
  return known.emplace(code, load(assets + name, w, h)).first->second;
}

// Capitals under 9 pixels cannot be read on a 7 inch screen.
static int legible(int size) { return std::max(size, 14); }

static int rawWidth(const std::string& s, int size, bool bold) {
  size = legible(size);
  int w = 0;
  for (size_t i = 0; i < s.size();) {
    int code = nextCode(s, i);
    if (code == 0xfe0f || code == 0x200d) continue;
    w += emoji(code) ? size + 4 : glyph(code, size, bold).advance;
  }
  return w;
}

static void raw(const std::string& s, int x, int y, int size, SDL_Color c, int maxWidth, bool bold) {
  size = legible(size);
  int at = x;
  for (size_t i = 0; i < s.size();) {
    int code = nextCode(s, i);
    if (code == 0xfe0f || code == 0x200d) continue;
    if (SDL_Texture* picture = emoji(code)) {
      if (maxWidth && at + size + 4 > x + maxWidth) break;
      SDL_Rect to{at + 1, y, size + 2, size + 2};
      SDL_SetTextureAlphaMod(picture, c.a);
      SDL_RenderCopy(ren, picture, nullptr, &to);
      at += size + 4;
      continue;
    }
    const Glyph& g = glyph(code, size, bold);
    if (maxWidth && at + g.advance > x + maxWidth) break;
    if (g.tex) {
      SDL_SetTextureColorMod(g.tex, c.r, c.g, c.b);
      SDL_Rect to{at + g.x, y + g.y, g.w, g.h};
      SDL_RenderCopy(ren, g.tex, nullptr, &to);
    }
    at += g.advance;
  }
}

// A longer language gets smaller letters before it loses any, and "..." if even that
// is not enough. English is drawn as it always was.
static std::string fitted(const std::string& s, int& size, int room, bool bold) {
  std::string shown = i18n::tr(s);
  if (!room || !i18n::translated(s)) return shown;
  while (size > 14 && rawWidth(shown, size, bold) > room) size--;
  if (rawWidth(shown, size, bold) <= room) return shown;
  i18n::report("clip", shown);
  while (!shown.empty() && rawWidth(shown + "\xe2\x80\xa6", size, bold) > room) {
    while (shown.size() > 1 && (static_cast<unsigned char>(shown.back()) & 0xc0) == 0x80) shown.pop_back();
    shown.pop_back();
  }
  return shown + "\xe2\x80\xa6";
}

int textWidth(const std::string& s, int size, bool bold) { return rawWidth(i18n::tr(s), size, bold); }

void text(const std::string& s, int x, int y, int size, SDL_Color c, int maxWidth, bool bold) {
  size = legible(size);
  const std::string shown = fitted(s, size, maxWidth, bold);
  raw(shown, x, y, size, c, maxWidth, bold);
}

void centered(const std::string& s, SDL_Rect r, int size, SDL_Color c, bool bold) {
  size = legible(size);
  const std::string shown = fitted(s, size, r.w - 6, bold);
  int w = std::min(rawWidth(shown, size, bold), r.w - 6);
  raw(shown, r.x + (r.w - w) / 2, r.y + (r.h - size) / 2, size, c, r.w - 6, bold);
}

// Chinese, Japanese and Korean are written without spaces: a line may end at any of them.
static bool anywhere(int code) { return (code >= 0x2e80 && code <= 0xd7ff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef) || code >= 0x20000; }

int wrapped(const std::string& s, int x, int y, int w, int size, SDL_Color c, bool bold) {
  size = legible(size);
  const std::string whole = i18n::tr(s);
  std::string line, word;
  bool space = false; // between the line and the word
  auto fit = [&] {
    if (word.empty()) return;
    std::string longer = line.empty() ? word : line + (space ? " " : "") + word;
    if (!line.empty() && rawWidth(longer, size, bold) > w) {
      raw(line, x, y, size, c, w, bold);
      y += size + 6;
      line = word;
    } else {
      line = longer;
    }
    word.clear();
  };
  for (size_t i = 0; i < whole.size();) {
    const size_t from = i;
    const int code = nextCode(whole, i);
    if (code == ' ') {
      fit();
      space = true;
    } else if (code == '\n') {
      fit();
      raw(line, x, y, size, c, w, bold);
      y += size + 6;
      line.clear();
      space = false;
    } else if (anywhere(code)) {
      fit();
      word = whole.substr(from, i - from);
      fit();
      space = false;
    } else {
      word += whole.substr(from, i - from);
    }
  }
  fit();
  if (line.empty()) return y;
  raw(line, x, y, size, c, w, bold);
  return y + size + 6;
}

void bar(SDL_Rect r, double part, SDL_Color c) {
  round(r, theme.line, r.h / 2);
  if (part > 0) round({r.x, r.y, std::max(r.h, static_cast<int>(r.w * std::min(part, 1.0))), r.h}, c, r.h / 2);
}

// Buttons that spend, sell, discard, remove or confirm at one press, and Quit. The
// player can move onto any of them; the game never puts the cursor there by itself.
// A new button of that sort belongs on this list.
bool acts(const std::string& id) {
  static const char* whole[] = {"discard", "sell", "release", "delete", "folder:delete", "free:reset", "yes", "key:ok", "key:del", "quit",
                                "sellhome", "clear", "upgrade", "p:over", "giveup", "flee", "b:flee", "store:all", "farm:plant",
                                "h:party", "move", "e:mapdel", "e:noart", "e:nodoor", "e:unlock",
                                "b:mend", "b:power", "b:sweep", "skill"};
  static const char* starts[] = {"buy", "spin:", "give:", "sell:", "feed:", "use:", "open:", "build:", "plant:", "out:", "x:", "hide:",
                                 "pd:", "h:rm", "delete:", "s:del:", "s:over:", "e:nofoe"};
  for (const char* w : whole)
    if (id == w) return true;
  for (const char* s : starts)
    if (id.rfind(s, 0) == 0) return true;
  return false;
}

static const Item* find(const std::vector<Item>& list, const std::string& id) {
  for (const auto& i : list)
    if (i.id == id) return &i;
  return nullptr;
}

void focus(const std::string& id) { held = id; }
std::string focused() { return held; }
bool shown(const std::string& id) { return find(last, id) != nullptr; }

// Only moving between pages forgives a near miss; everything else needs an exact tap.
static bool navigation(const std::string& id) {
  if (id != "nav:save" && id.rfind("nav:", 0) == 0) return true;
  for (const char* whole : {"back", "set:back", "inside:back", "p:back", "pick:cancel", "pick:prev", "pick:next", "prev", "next", "rows:prev", "rows:next", "settings"})
    if (id == whole) return true;
  for (const char* start : {"tab:", "tt:", "sim:", "room:", "e:tab"})
    if (id.rfind(start, 0) == 0) return true;
  return false;
}

void begin(const Input& input, const std::string& screen) {
  in = input;
  items.clear();
  loads = 0;
  frame++;
  waiting = moved = false;
  if (screen != screenName) {
    screenName = screen;
    held.clear();
    last.clear();
  }
  // A finger that lands just outside a button still means that button.
  near.clear();
  if (!in.tapped) return;
  int best = 9; // pixels
  SDL_Point p{in.x, in.y};
  for (const auto& i : last) {
    if (SDL_PointInRect(&p, &i.r)) {
      near.clear();
      return;
    }
    int dx = std::max({i.r.x - p.x, p.x - (i.r.x + i.r.w - 1), 0}), dy = std::max({i.r.y - p.y, p.y - (i.r.y + i.r.h - 1), 0});
    int d = std::max(dx, dy);
    if (i.enabled && d < best) best = d, near = i.id;
  }
  // Dropped after the search, so a miss beside one is not handed to the next button.
  if (!navigation(near)) near.clear();
}

bool area(const std::string& id, SDL_Rect r, bool enabled) {
  items.push_back({id, r, enabled});
  if (!enabled) return false;
  if (open_ && id.compare(0, 4, "key:") != 0) return false;
  SDL_Point p{in.x, in.y};
  bool touched = in.tapped && (SDL_PointInRect(&p, &r) || id == near);
  if (touched) held = id;
  if (!touched && !(in.accept && held == id)) return false;
  // One press does one thing: nothing drawn later in this frame can be set off by it.
  in.accept = in.tapped = false;
  return true;
}

bool loading() { return waiting; }
void stay() { moved = true; }
void take() {
  in.accept = false;
  moved = true;
}

bool takeTap(SDL_Rect r, int& x, int& y) {
  SDL_Point p{in.x, in.y};
  if (!in.tapped || open_ || !SDL_PointInRect(&p, &r)) return false;
  x = in.x;
  y = in.y;
  in.tapped = false;
  return true;
}

void outline(const std::string& id, SDL_Rect r) {
  if (held != id) return;
  SDL_Color ring = rgb(0xffd978);
  fill({r.x - 4, r.y - 4, r.w + 8, 4}, ring);
  fill({r.x - 4, r.y + r.h, r.w + 8, 4}, ring);
  fill({r.x - 4, r.y, 4, r.h}, ring);
  fill({r.x + r.w, r.y, 4, r.h}, ring);
}

bool button(const std::string& id, SDL_Rect r, const std::string& label, Look look) {
  bool pressed = area(id, r, look.enabled);
  bool mine = held == id && look.enabled;
  if (mine) round({r.x - 3, r.y - 3, r.w + 6, r.h + 6}, rgb(0xffd978), 11);
  SDL_Color inside = look.primary ? theme.accent : theme.control, border = look.primary ? theme.accent : theme.border;
  SDL_Color ink = look.primary ? rgb(0xffffff) : theme.text;
  if (!look.enabled) {
    auto dim = [](SDL_Color a, SDL_Color b) {
      return SDL_Color{static_cast<Uint8>((a.r + b.r) / 2), static_cast<Uint8>((a.g + b.g) / 2), static_cast<Uint8>((a.b + b.b) / 2), 255};
    };
    inside = dim(inside, theme.bg), border = dim(border, theme.bg), ink = dim(ink, theme.bg);
  }
  box(r, inside, border, 8, 1);
  int icon = look.icon.empty() ? 0 : look.size + 6;
  // A centred label may run closer to the edges than a left one, so narrow buttons keep their whole word.
  int room = r.w - (look.left || icon ? 14 : 6);
  int size = legible(look.size);
  const std::string shown = fitted(label, size, room - icon, false);
  int w = std::min(rawWidth(shown, size, false), look.left || icon ? r.w - 16 - icon : room);
  int x = look.left ? r.x + 10 : r.x + (r.w - w - icon) / 2;
  if (icon) sprite(look.icon, {x, r.y + (r.h - look.size - 4) / 2, look.size + 4, look.size + 4}, look.enabled ? 255 : 110);
  raw(shown, x + icon, r.y + (r.h - size) / 2, size, ink, room - icon, false);
  return pressed;
}

// Moves to the nearest thing in the pressed direction. It works from where the things
// were drawn last, so there is never anything it cannot reach.
void end() {
  last = items;
  const Item* from = find(last, held);
  if (from && !from->enabled) from = nullptr;
  if (!from) {
    // What was chosen has gone: take the nearest thing to where it was.
    int best = 1 << 30;
    held.clear();
    const bool keepOut = !waited && !(heldRect.w && heldRect.x < 184);
    bool onlyMenu = false;
    for (const auto& i : last) {
      if (!i.enabled || acts(i.id)) continue;
      // Not into the side menu, unless that is where the choice already was. A screen
      // that is still changing over gets a frame to draw what it has first.
      if (keepOut && i.id.compare(0, 4, "nav:") == 0) {
        onlyMenu = true;
        continue;
      }
      int d = heldRect.w ? std::abs(i.r.x - heldRect.x) + std::abs(i.r.y - heldRect.y) : 0;
      if (d < best) best = d, held = i.id;
    }
    waited = held.empty() && onlyMenu;
  } else if (!moved && (in.dx || in.dy)) {
    int x = from->r.x + from->r.w / 2, y = from->r.y + from->r.h / 2, best = 1 << 30;
    std::string to;
    const bool upDown = !in.dx && from->r.x + from->r.w > 184;
    for (const auto& i : last) {
      // Up and down stay on the screen: the side menu is to the left.
      if (!i.enabled || i.id == held || (upDown && i.r.x + i.r.w <= 184)) continue;
      int ax = i.r.x + i.r.w / 2 - x, ay = i.r.y + i.r.h / 2 - y;
      int ahead = ax * in.dx + ay * in.dy, aside = std::abs(ax * in.dy) + std::abs(ay * in.dx);
      if (ahead < 4) continue;
      int score = ahead + aside * 3;
      if (score < best) best = score, to = i.id;
    }
    if (!to.empty()) held = to;
  }
  if (const Item* now = find(last, held)) heldRect = now->r;
}

// ---- Pictures ----

// A small file can claim an enormous picture, so the size is read before anything is unpacked.
// Far past any card art or background, and room for 12000 x 9000 phone photos; the consoles have
// less memory. A 16-bit picture takes over twice as much to unpack.
#if defined(__SWITCH__) || defined(__ORBIS__)
static const long long MOST_PIXELS = 64000000;
#else
static const long long MOST_PIXELS = 112000000;
#endif
static bool fits(int w, int h, long long most = MOST_PIXELS) { return w > 0 && h > 0 && w <= 16384 && h <= 16384 && static_cast<long long>(w) * h <= most; }

static unsigned char* loadWebp(const std::string& file, int& w, int& h) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return nullptr;
  std::vector<unsigned char> bytes;
  unsigned char chunk[1 << 16];
  size_t got;
  while ((got = fread(chunk, 1, sizeof chunk, f)) > 0 && bytes.size() < (64u << 20)) bytes.insert(bytes.end(), chunk, chunk + got);
  fclose(f);
  if (!WebPGetInfo(bytes.data(), bytes.size(), &w, &h) || !fits(w, h)) return nullptr;
  return WebPDecodeRGBA(bytes.data(), bytes.size(), &w, &h);
}

static SDL_Texture* load(const std::string& file, int& w, int& h, int largest) {
  int sw, sh, n;
  unsigned char* px = nullptr;
  if (stbi_info(file.c_str(), &sw, &sh, &n) && fits(sw, sh, stbi_is_16_bit(file.c_str()) ? 32000000 : MOST_PIXELS))
    px = stbi_load(file.c_str(), &sw, &sh, &n, 4);
  bool webp = false;
  if (!px) px = loadWebp(file, sw, sh), webp = px != nullptr;
  if (!px) return nullptr;
  // Shrunk before it goes to the screen: a collection of photos would fill the memory.
  int step = std::max(1, std::max(sw, sh) / largest);
  w = std::max(1, sw / step);
  h = std::max(1, sh / step);
  std::vector<unsigned char> small(static_cast<size_t>(w) * h * 4);
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) SDL_memcpy(&small[(static_cast<size_t>(y) * w + x) * 4], &px[(static_cast<size_t>(y) * step * sw + x * step) * 4], 4);
  if (webp)
    WebPFree(px);
  else
    stbi_image_free(px);
  SDL_Texture* tex = SDL_CreateTexture(ren, SDL_PIXELFORMAT_ABGR8888, SDL_TEXTUREACCESS_STATIC, w, h);
  if (!tex) return nullptr;
  SDL_UpdateTexture(tex, nullptr, small.data(), w * 4);
  SDL_SetTextureBlendMode(tex, SDL_BLENDMODE_BLEND);
  return tex;
}

void sprite(const std::string& name, SDL_Rect r, int alpha) {
  auto found = sprites.find(name);
  if (found == sprites.end()) {
    int w, h;
    found = sprites.emplace(name, load(assets + name + ".png", w, h)).first;
  }
  if (!found->second) return;
  SDL_SetTextureAlphaMod(found->second, static_cast<Uint8>(alpha));
  SDL_RenderCopy(ren, found->second, nullptr, &r);
}

bool pictureSize(const std::string& file, int& w, int& h) {
  for (const auto& p : pictures)
    if (p.file == file && p.tex) {
      w = p.w, h = p.h;
      return true;
    }
  return false;
}

void picture(const std::string& file, SDL_Rect r, bool cover, bool blur, int shade) {
  const bool face = std::max(r.w, r.h) <= 96;
  auto it = pictures.begin();
  while (it != pictures.end() && (it->file != file || (it->face && !face))) ++it;
  if (it == pictures.end()) {
    // One new picture a frame, so a page of them never stops the buttons working.
    if (loads++) {
      waiting = true;
      centered("...", r, 24, theme.muted);
      return;
    }
    Picture p{file, nullptr, 0, 0};
    p.face = face;
    p.used = frame;
    p.tex = load(file, p.w, p.h, face ? 96 : std::max(r.w, r.h) > 600 ? 1280 : 512);
    pictures.push_front(p);
    // 40 large ones and 256 faces are kept. Never dropped: one that was on the screen just
    // now, or a screen with more than that would read them all from disk again for ever.
    int large = 0, faces = 0;
    for (auto old = pictures.begin(); old != pictures.end();) {
      if ((old->face ? ++faces > 256 : ++large > 40) && frame - old->used > 1) {
        if (old->tex) SDL_DestroyTexture(old->tex);
        if (old->soft) SDL_DestroyTexture(old->soft);
        old = pictures.erase(old);
      } else {
        ++old;
      }
    }
    it = pictures.begin();
  } else {
    pictures.splice(pictures.begin(), pictures, it);
    it = pictures.begin();
    it->used = frame;
  }
  if (!it->tex) {
    centered("No preview", r, 16, theme.muted);
    return;
  }
  if (blur) {
    // Only the colours of a few big squares are kept.
    if (!it->soft) it->soft = load(file, it->sw, it->sh, 6);
    if (it->soft) SDL_RenderCopy(ren, it->soft, nullptr, &r);
    return;
  }
  SDL_SetTextureColorMod(it->tex, static_cast<Uint8>(shade), static_cast<Uint8>(shade), static_cast<Uint8>(shade));
  float wide = r.w / static_cast<float>(it->w), tall = r.h / static_cast<float>(it->h);
  float scale = cover ? std::max(wide, tall) : std::min(wide, tall);
  if (cover) {
    int w = std::min(it->w, static_cast<int>(r.w / scale)), h = std::min(it->h, static_cast<int>(r.h / scale));
    SDL_Rect from{(it->w - w) / 2, (it->h - h) / 2, w, h};
    SDL_RenderCopy(ren, it->tex, &from, &r);
    return;
  }
  int w = static_cast<int>(it->w * scale), h = static_cast<int>(it->h * scale);
  SDL_Rect to{r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h};
  SDL_RenderCopy(ren, it->tex, nullptr, &to);
}

void forgetPictures() {
  for (auto& p : pictures) {
    if (p.tex) SDL_DestroyTexture(p.tex);
    if (p.soft) SDL_DestroyTexture(p.soft);
  }
  pictures.clear();
}

void pie(const std::string& key, SDL_Rect r, const std::vector<double>& widths, const std::vector<SDL_Color>& colors, double turn) {
  struct Wheel { SDL_Texture* tex = nullptr; std::string made; };
  static std::map<std::string, Wheel> wheels;
  Wheel& w = wheels[key];
  const int side = std::min(r.w, r.h);
  std::string now = std::to_string(side) + ":" + std::to_string(turn);
  for (double d : widths) now += "," + std::to_string(d);
  if (!w.tex || w.made != now) {
    std::vector<Uint32> pixels(static_cast<size_t>(side) * side, 0);
    const double half = side / 2.0;
    for (int y = 0; y < side; y++)
      for (int x = 0; x < side; x++) {
        double dx = x + 0.5 - half, dy = y + 0.5 - half, far = std::sqrt(dx * dx + dy * dy);
        if (far > half) continue;
        double angle = std::fmod(std::atan2(dx, -dy) * 180 / 3.14159265358979 - turn, 360);
        if (angle < 0) angle += 360;
        size_t i = 0;
        for (double end = 0; i + 1 < widths.size() && angle >= (end += widths[i]); i++) {
        }
        SDL_Color c = colors[i % colors.size()];
        Uint32 alpha = far > half - 1 ? static_cast<Uint32>((half - far) * 255) : 255;
        pixels[static_cast<size_t>(y) * side + x] = alpha << 24 | static_cast<Uint32>(c.r) << 16 | static_cast<Uint32>(c.g) << 8 | c.b;
      }
    if (w.tex) SDL_DestroyTexture(w.tex);
    w.tex = SDL_CreateTexture(ren, SDL_PIXELFORMAT_ARGB8888, SDL_TEXTUREACCESS_STATIC, side, side);
    if (!w.tex) return;
    SDL_UpdateTexture(w.tex, nullptr, pixels.data(), side * 4);
    SDL_SetTextureBlendMode(w.tex, SDL_BLENDMODE_BLEND);
    w.made = now;
  }
  SDL_Rect to{r.x, r.y, side, side};
  SDL_RenderCopy(ren, w.tex, nullptr, &to);
}

// ---- The keyboard ----

void ask(const std::string& heading, const std::string& start, int max) {
  title = heading;
  typed = start;
  limit = max;
  open_ = opened = true;
  shift = start.empty();
  focus("key:q");
}
bool typing() { return open_; }
void typeChar(const char* utf8) {
  if (open_ && static_cast<int>(typed.size() + SDL_strlen(utf8)) <= limit) typed += utf8;
}
void eraseChar() {
  if (!open_ || typed.empty()) return;
  while (typed.size() > 1 && (static_cast<unsigned char>(typed.back()) & 0xc0) == 0x80) typed.pop_back();
  typed.pop_back();
}

bool keyboard(const Input& input, std::string& out) {
  if (!open_) return false;
  // The press that opened it must not also type on it.
  if (opened) {
    opened = false;
    in = Input{};
  }
  fill({0, 0, W, H}, rgb(0x000000, 190));
  box({140, 90, 1000, 540}, theme.panel, theme.border, 14);
  text(title, 170, 110, 26, theme.text, 0, true);
  box({170, 156, 940, 52}, theme.bg, theme.border);
  text(own(typed + "_"), 184, 166, 28, theme.text, 912);
  static const char* rows[] = {"1234567890", "qwertyuiop", "asdfghjkl-", "zxcvbnm,.'"};
  for (int y = 0; y < 4; y++)
    for (int x = 0; rows[y][x]; x++) {
      char c = rows[y][x];
      char shown[2] = {static_cast<char>(shift ? toupper(c) : c), 0};
      if (button(std::string("key:") + c, {170 + x * 94, 228 + y * 66, 86, 58}, shown, {true, false, false, 26, ""})) {
        typeChar(shown);
        if (shift) shift = false;
      }
    }
  if (button("key:shift", {170, 500, 180, 60}, shift ? "SHIFT" : "shift")) shift = !shift;
  if (button("key:space", {362, 500, 330, 60}, "space")) typeChar(" ");
  if (button("key:del", {704, 500, 180, 60}, "delete")) eraseChar();
  if (button("key:ok", {896, 500, 214, 60}, "OK", {true, true, false, 24, ""})) {
    open_ = false;
    out = typed;
    return true;
  }
  if (button("key:cancel", {896, 108, 214, 40}, "Cancel") || input.back) open_ = false;
  // Shortcuts laid out as the consoles' own keyboards have them.
  if (input.alt) eraseChar();
  if (input.extra) typeChar(" ");
  if (input.pause) {
    open_ = false;
    out = typed;
    return true;
  }
  if (pad::style() != pad::Style::Keyboard)
    text(std::string(pad::name(pad::Button::Alt)) + " delete    " + pad::name(pad::Button::Extra) + " space    " + pad::name(pad::Button::Start) +
             " OK    " + pad::name(pad::Button::Back) + " cancel",
         170, 584, 17, theme.muted);
  return false;
}

}
