#include "ui.hpp"

#include <cstdio>
#include <list>
#include <map>

#define STB_TRUETYPE_IMPLEMENTATION
#include "stb_truetype.h"
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#define STBI_ONLY_GIF
#include "stb_image.h"

namespace ui {

static SDL_Renderer* ren;
static std::vector<unsigned char> fontData;
static stbtt_fontinfo font;

struct Glyph { SDL_Texture* tex = nullptr; int w = 0, h = 0, x = 0, y = 0, advance = 0; };
static std::map<std::pair<int, int>, Glyph> glyphs;

struct Item { std::string id; SDL_Rect r; bool enabled; };
static std::vector<Item> items, last;
static std::string held, screenName;
static SDL_Rect heldRect{0, 0, 0, 0};
static Input in;

struct Picture { std::string file; SDL_Texture* tex; int w, h; };
static std::list<Picture> pictures; // newest first
static int loads = 0;

static std::string title, typed;
static int limit = 0;
static bool open_ = false, shift = true, opened = false;

SDL_Color rgb(unsigned hex, int alpha) {
  return {static_cast<Uint8>(hex >> 16), static_cast<Uint8>(hex >> 8), static_cast<Uint8>(hex), static_cast<Uint8>(alpha)};
}

bool init(SDL_Renderer* renderer, const std::string& fontFile) {
  ren = renderer;
  FILE* f = fopen(fontFile.c_str(), "rb");
  if (!f) return false;
  fseek(f, 0, SEEK_END);
  long size = ftell(f);
  fseek(f, 0, SEEK_SET);
  fontData.resize(size > 0 ? size : 0);
  bool ok = size > 0 && fread(fontData.data(), 1, size, f) == static_cast<size_t>(size);
  fclose(f);
  return ok && stbtt_InitFont(&font, fontData.data(), 0) != 0;
}

void fill(SDL_Rect r, SDL_Color c) {
  SDL_SetRenderDrawBlendMode(ren, c.a == 255 ? SDL_BLENDMODE_NONE : SDL_BLENDMODE_BLEND);
  SDL_SetRenderDrawColor(ren, c.r, c.g, c.b, c.a);
  SDL_RenderFillRect(ren, &r);
}

void frame(SDL_Rect r, SDL_Color c, int width) {
  fill({r.x, r.y, r.w, width}, c);
  fill({r.x, r.y + r.h - width, r.w, width}, c);
  fill({r.x, r.y, width, r.h}, c);
  fill({r.x + r.w - width, r.y, width, r.h}, c);
}

static int nextCode(const std::string& s, size_t& i) {
  unsigned char c = s[i++];
  if (c < 0x80) return c;
  int extra = c >= 0xf0 ? 3 : c >= 0xe0 ? 2 : 1;
  int code = c & (0x3f >> extra);
  while (extra-- && i < s.size()) code = (code << 6) | (static_cast<unsigned char>(s[i++]) & 0x3f);
  return code;
}

static const Glyph& glyph(int code, int size) {
  auto key = std::make_pair(code, size);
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

int textWidth(const std::string& s, int size) {
  int w = 0;
  for (size_t i = 0; i < s.size();) w += glyph(nextCode(s, i), size).advance;
  return w;
}

void text(const std::string& s, int x, int y, int size, SDL_Color c, int maxWidth) {
  int at = x;
  for (size_t i = 0; i < s.size();) {
    const Glyph& g = glyph(nextCode(s, i), size);
    if (maxWidth && at + g.advance > x + maxWidth) break;
    if (g.tex) {
      SDL_SetTextureColorMod(g.tex, c.r, c.g, c.b);
      SDL_Rect to{at + g.x, y + g.y, g.w, g.h};
      SDL_RenderCopy(ren, g.tex, nullptr, &to);
    }
    at += g.advance;
  }
}

void centered(const std::string& s, SDL_Rect r, int size, SDL_Color c) {
  int w = std::min(textWidth(s, size), r.w - 8);
  text(s, r.x + (r.w - w) / 2, r.y + (r.h - size) / 2, size, c, r.w - 8);
}

static const Item* find(const std::vector<Item>& list, const std::string& id) {
  for (const auto& i : list)
    if (i.id == id) return &i;
  return nullptr;
}

void focus(const std::string& id) { held = id; }
std::string focused() { return held; }

void begin(const Input& input, const std::string& screen) {
  in = input;
  items.clear();
  loads = 0;
  if (screen != screenName) {
    screenName = screen;
    held.clear();
    last.clear();
  }
}

bool area(const std::string& id, SDL_Rect r, bool enabled) {
  items.push_back({id, r, enabled});
  if (!enabled) return false;
  if (open_ && id.compare(0, 4, "key:") != 0) return false;
  SDL_Point p{in.x, in.y};
  bool touched = in.tapped && SDL_PointInRect(&p, &r);
  if (touched) held = id;
  if (!touched && !(in.accept && held == id)) return false;
  // One press does one thing: nothing drawn later in this frame can be set off by it.
  in.accept = in.tapped = false;
  return true;
}

void outline(const std::string& id, SDL_Rect r) {
  if (held != id) return;
  frame({r.x - 4, r.y - 4, r.w + 8, r.h + 8}, rgb(0xffd34d), 4);
}

bool button(const std::string& id, SDL_Rect r, const std::string& label, bool enabled, int size, unsigned color) {
  bool pressed = area(id, r, enabled);
  fill(r, rgb(enabled ? color : 0x1d2030));
  if (held == id && enabled) fill(r, rgb(0xffffff, 30));
  centered(label, r, size, rgb(enabled ? 0xffffff : 0x6b7080));
  outline(id, r);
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
    for (const auto& i : last) {
      if (!i.enabled) continue;
      int d = heldRect.w ? std::abs(i.r.x - heldRect.x) + std::abs(i.r.y - heldRect.y) : 0;
      if (d < best) best = d, held = i.id;
    }
  } else if (in.dx || in.dy) {
    int x = from->r.x + from->r.w / 2, y = from->r.y + from->r.h / 2, best = 1 << 30;
    std::string to;
    for (const auto& i : last) {
      if (!i.enabled || i.id == held) continue;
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

static SDL_Texture* load(const std::string& file, int& w, int& h) {
  int sw, sh, n;
  unsigned char* px = stbi_load(file.c_str(), &sw, &sh, &n, 4);
  if (!px) return nullptr;
  // Shrunk before it goes to the screen: a collection of photos would fill the memory.
  int step = std::max(1, std::max(sw, sh) / 512);
  w = std::max(1, sw / step);
  h = std::max(1, sh / step);
  std::vector<unsigned char> small(static_cast<size_t>(w) * h * 4);
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) SDL_memcpy(&small[(static_cast<size_t>(y) * w + x) * 4], &px[(static_cast<size_t>(y) * step * sw + x * step) * 4], 4);
  stbi_image_free(px);
  SDL_Texture* tex = SDL_CreateTexture(ren, SDL_PIXELFORMAT_ABGR8888, SDL_TEXTUREACCESS_STATIC, w, h);
  if (!tex) return nullptr;
  SDL_UpdateTexture(tex, nullptr, small.data(), w * 4);
  SDL_SetTextureBlendMode(tex, SDL_BLENDMODE_BLEND);
  return tex;
}

void picture(const std::string& file, SDL_Rect r) {
  auto it = pictures.begin();
  while (it != pictures.end() && it->file != file) ++it;
  if (it == pictures.end()) {
    // One new picture a frame, so a page of them never stops the buttons working.
    if (loads++) {
      centered("...", r, 24, rgb(0x6b7080));
      return;
    }
    Picture p{file, nullptr, 0, 0};
    p.tex = load(file, p.w, p.h);
    pictures.push_front(p);
    if (pictures.size() > 40) {
      if (pictures.back().tex) SDL_DestroyTexture(pictures.back().tex);
      pictures.pop_back();
    }
    it = pictures.begin();
  } else {
    pictures.splice(pictures.begin(), pictures, it);
    it = pictures.begin();
  }
  if (!it->tex) {
    centered("No preview", r, 18, rgb(0x8a90a6));
    return;
  }
  float scale = std::min(r.w / static_cast<float>(it->w), r.h / static_cast<float>(it->h));
  int w = static_cast<int>(it->w * scale), h = static_cast<int>(it->h * scale);
  SDL_Rect to{r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h};
  SDL_RenderCopy(ren, it->tex, nullptr, &to);
}

void forgetPictures() {
  for (auto& p : pictures)
    if (p.tex) SDL_DestroyTexture(p.tex);
  pictures.clear();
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
  SDL_Rect box{140, 90, 1000, 540};
  fill(box, rgb(0x171a29));
  text(title, 170, 110, 28, rgb(0xffffff));
  fill({170, 156, 940, 52}, rgb(0x0b0d16));
  text(typed + "_", 184, 166, 30, rgb(0xffffff), 912);
  static const char* rows[] = {"1234567890", "qwertyuiop", "asdfghjkl-", "zxcvbnm,.'"};
  for (int y = 0; y < 4; y++)
    for (int x = 0; rows[y][x]; x++) {
      char c = rows[y][x];
      char shown[2] = {static_cast<char>(shift ? toupper(c) : c), 0};
      if (button(std::string("key:") + c, {170 + x * 94, 228 + y * 66, 86, 58}, shown, true, 28)) {
        typeChar(shown);
        if (shift) shift = false;
      }
    }
  if (button("key:shift", {170, 500, 180, 60}, shift ? "SHIFT" : "shift")) shift = !shift;
  if (button("key:space", {362, 500, 330, 60}, "space")) typeChar(" ");
  if (button("key:del", {704, 500, 180, 60}, "delete")) eraseChar();
  if (button("key:ok", {896, 500, 214, 60}, "OK", true, 24, 0x2f7d46)) {
    open_ = false;
    out = typed;
    return true;
  }
  if (button("key:cancel", {896, 108, 214, 40}, "cancel", true, 20) || input.back) open_ = false;
  return false;
}

}
