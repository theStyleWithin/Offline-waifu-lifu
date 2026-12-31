// Visual novels made with Sudo Make Visual Novel: the slots, and the player.
// The player follows the one that comes with Sudo Make Visual Novel
// (github.com/theStyleWithin/sudo-make-art), Copyright (C) 2026 by Gamehopper,
// used under its licence.
#include <algorithm>
#include <cmath>
#include <ctime>
#include <memory>

#include "app.hpp"
#include "audio.hpp"
#include "files.hpp"
#include "pad.hpp"

namespace {

enum class Mode { Title, Say, Choice, Wait, End };
enum class Menu { None, Main, Save, Load, History, Options };

struct Player {
  std::string slot, dir;
  json p, vars, sp = json::object();
  json log = json::array();
  json options = json::array(); // the choices on screen
  std::string scene, bg, cg, music, who, full, prompt, ending, before, notice;
  int at = 0, speed = 40, shown = 0, historyPage = 0;
  double volume = 0.8;
  Mode mode = Mode::Title;
  Menu menu = Menu::None;
  bool autoPlay = false, skip = false, grab = true;
  Uint32 since = 0, doneAt = 0, waitUntil = 0, shakeUntil = 0, flashUntil = 0, bgSince = 0, noticeUntil = 0;
  SDL_Color flash{255, 255, 255, 255};
};
std::unique_ptr<Player> vnp;

std::string words(const json& v) {
  if (v.is_string()) return v.get<std::string>();
  if (v.is_boolean()) return v.get<bool>() ? "true" : "false";
  if (v.is_number()) {
    double d = v.get<double>();
    if (d == std::floor(d) && std::fabs(d) < 1e15) return std::to_string(static_cast<long long>(d));
    char out[32];
    snprintf(out, sizeof out, "%g", d);
    return out;
  }
  return "";
}

// A value as written in a story: a number or a yes or no where it can be one.
json value(const json& v) {
  if (!v.is_string()) return v.is_null() ? json(0) : v;
  const std::string s = v.get<std::string>();
  if (s == "true") return true;
  if (s == "false") return false;
  char* end = nullptr;
  double d = strtod(s.c_str(), &end);
  if (!s.empty() && end && !*end) return d;
  return s;
}
bool number(const json& v, double& out) {
  if (v.is_number()) out = v.get<double>();
  else if (v.is_boolean()) out = v.get<bool>() ? 1 : 0;
  else return false;
  return true;
}
json variable(const Player& v, const std::string& name) { return v.vars.contains(name) ? v.vars[name] : json(0); }

bool holds(const Player& v, const json& c) {
  if (!c.is_object() || str(c, "v").empty()) return true;
  const json a = variable(v, str(c, "v")), b = value(c.value("val", json()));
  const std::string op = str(c, "op");
  double x, y;
  int order;
  if (number(a, x) && number(b, y)) order = x < y ? -1 : x > y ? 1 : 0;
  else order = words(a).compare(words(b));
  if (op == "!=") return order != 0;
  if (op == ">") return order > 0;
  if (op == "<") return order < 0;
  if (op == ">=") return order >= 0;
  if (op == "<=") return order <= 0;
  return order == 0;
}

void setVariable(Player& v, const json& o) {
  const std::string name = str(o, "v"), op = str(o, "op");
  const json val = value(o.value("val", json()));
  double a = 0, b = 0;
  if (op == "+" || op == "-") {
    number(variable(v, name), a);
    number(val, b);
    v.vars[name] = op == "+" ? a + b : a - b;
  } else {
    v.vars[name] = val;
  }
}

std::string fill(const Player& v, const std::string& text) {
  std::string out;
  for (size_t i = 0; i < text.size(); i++) {
    size_t end = text[i] == '{' ? text.find('}', i + 1) : std::string::npos;
    if (end == std::string::npos || end == i + 1) {
      out += text[i];
      continue;
    }
    std::string name = text.substr(i + 1, end - i - 1);
    while (!name.empty() && name.back() == ' ') name.pop_back();
    out += words(variable(v, name));
    i = end;
  }
  return out;
}

const json* entry(const json& p, const char* group, const std::string& id) {
  auto g = p.find(group);
  if (g == p.end() || !g->is_object() || id.empty()) return nullptr;
  auto it = g->find(id);
  return it == g->end() ? nullptr : &*it;
}
std::string imageFile(const Player& v, const std::string& id) {
  const json* a = entry(v.p, "images", id);
  return a ? str(*a, "file") : "";
}
const json* sceneNamed(const Player& v, const std::string& id) {
  for (const auto& s : list(v.p, "scenes"))
    if (str(s, "id") == id) return &s;
  return nullptr;
}

void toast(Player& v, const std::string& text) {
  v.notice = text;
  v.noticeUntil = SDL_GetTicks() + 2200;
}
void playMusic(Player& v, const std::string& id, float fade) {
  v.music = id;
  const json* s = entry(v.p, "sounds", id);
  const std::string file = s ? str(*s, "file") : "";
  if (s && !audio::playable(file)) toast(v, "This kind of sound cannot be played: " + str(*s, "name"));
  audio::music(file, fade);
}
void setBackground(Player& v, const std::string& id, const std::string& effect) {
  v.before = effect == "cut" ? "" : imageFile(v, v.bg);
  v.bg = id;
  v.bgSince = SDL_GetTicks();
  if (effect == "black" || effect == "flash") {
    v.flash = ui::rgb(effect == "black" ? 0x000000 : 0xffffff);
    v.flashUntil = SDL_GetTicks() + 500;
    v.before.clear();
  }
  const json* a = entry(v.p, "images", id);
  if (a && flag(*a, "video")) toast(v, "Moving backgrounds (video) cannot be played here.");
}
// The steps that change what is seen or heard.
void visual(Player& v, const json& st) {
  const std::string t = str(st, "t");
  if (t == "bg") setBackground(v, str(st, "img"), str(st, "fx"));
  else if (t == "cg") v.cg = str(st, "img");
  else if (t == "show") v.sp[str(st, "ch")] = {{"sp", str(st, "sp")}, {"at", str(st, "at", "center")}};
  else if (t == "hide") v.sp.erase(str(st, "ch"));
  else if (t == "music") playMusic(v, str(st, "snd"), st.contains("fade") && st["fade"].is_number() ? st["fade"].get<float>() : 1.f);
}

std::string snapshot(const Player& v) {
  const int back = v.mode == Mode::Say || v.mode == Mode::Choice ? 1 : 0;
  json log = json::array();
  for (size_t i = v.log.size() > 60 ? v.log.size() - 60 : 0; i < v.log.size(); i++) log.push_back(v.log[i]);
  return json{{"scene", v.scene}, {"i", v.at - back}, {"vars", v.vars}, {"bg", v.bg}, {"cg", v.cg}, {"sp", v.sp}, {"music", v.music}, {"log", log},
              {"t", static_cast<double>(time(nullptr)) * 1000}}
      .dump();
}

void clearStory(Player& v) {
  v.vars = v.p.contains("vars") && v.p["vars"].is_object() ? v.p["vars"] : json::object();
  v.sp = json::object();
  v.log = json::array();
  v.options = json::array();
  v.scene.clear();
  v.bg.clear();
  v.cg.clear();
  v.before.clear();
  v.at = 0;
  v.autoPlay = v.skip = false;
}

}

// What the player remembers goes into this slot of the save file.
static std::string kept(App& app, const std::string& key) {
  for (const auto& s : list(app.state, "vns"))
    if (str(s, "id") == vnp->slot) return str(s.value("saves", json::object()), key.c_str());
  return "";
}
static void keep(App& app, const std::string& key, const std::string& text) {
  app.act("vnKeep", {{"id", vnp->slot}, {"key", key}, {"value", text}});
}

static void finish(App& app, const std::string& text) {
  Player& v = *vnp;
  keep(app, "auto", "");
  v.mode = Mode::End;
  v.skip = v.autoPlay = false;
  v.ending = text.empty() ? "The End" : text;
}

static void speak(App& app, const json& st) {
  Player& v = *vnp;
  v.who = str(st, "who");
  const std::string sprite = str(st, "sprite");
  if (!v.who.empty() && !sprite.empty() && v.sp.contains(v.who)) v.sp[v.who]["sp"] = sprite;
  v.full = fill(v, str(st, "text"));
  const json* c = entry(v.p, "chars", v.who);
  v.log.push_back({{"who", c ? str(*c, "name") : ""}, {"text", v.full}});
  if (v.log.size() > 200) v.log.erase(v.log.begin());
  v.mode = Mode::Say;
  v.shown = 0;
  v.doneAt = 0;
  v.since = SDL_GetTicks();
  v.grab = true;
  keep(app, "auto", snapshot(v));
}

// Carries on through the story until something needs the player.
static void run(App& app) {
  Player& v = *vnp;
  auto jump = [&](const std::string& id) {
    if (!sceneNamed(v, id)) {
      finish(app, "");
      return false;
    }
    v.scene = id;
    v.at = 0;
    return true;
  };
  for (int guard = 0;;) {
    if (++guard > 5000) {
      toast(v, "This story loops without ever stopping to show text.");
      v.mode = Mode::Say;
      return;
    }
    const json* sc = sceneNamed(v, v.scene);
    if (!sc) return finish(app, "");
    const json& steps = list(*sc, "steps");
    if (v.at >= static_cast<int>(steps.size())) return finish(app, "");
    const json st = steps[v.at++];
    const std::string t = str(st, "t");
    if (t == "say") return speak(app, st);
    if (t == "choice") {
      json open = json::array();
      for (const auto& o : list(st, "options"))
        if (holds(v, o.value("if", json()))) open.push_back(o);
      if (open.empty()) continue;
      v.options = open;
      v.prompt = fill(v, str(st, "prompt"));
      v.mode = Mode::Choice;
      v.grab = true;
      v.skip = false;
      keep(app, "auto", snapshot(v));
      return;
    }
    if (t == "goto") {
      if (!jump(str(st, "scene"))) return;
    } else if (t == "set") {
      setVariable(v, st);
    } else if (t == "if") {
      const std::string to = str(st, holds(v, st) ? "then" : "else");
      if (!to.empty() && !jump(to)) return;
    } else if (t == "wait") {
      if (v.skip) continue;
      double seconds = 1;
      number(value(st.value("s", json())), seconds);
      v.mode = Mode::Wait;
      v.waitUntil = SDL_GetTicks() + static_cast<Uint32>(std::max(0.0, std::min(30.0, seconds)) * 1000);
      return;
    } else if (t == "shake") {
      v.shakeUntil = SDL_GetTicks() + 450;
    } else if (t == "flash") {
      const std::string colour = str(st, "color", "#ffffff");
      v.flash = ui::rgb(hexColor(colour, 0xffffff));
      v.flashUntil = SDL_GetTicks() + 320;
    } else if (t == "sfx") {
      const json* s = entry(v.p, "sounds", str(st, "snd"));
      if (s) audio::sfx(str(*s, "file"));
    } else if (t == "movie") {
      if (!v.skip) toast(v, "A film clip was skipped: video cannot be played here.");
    } else if (t == "end") {
      return finish(app, str(st, "text"));
    } else {
      visual(v, st);
    }
  }
}

static void showTitle(App& app) {
  Player& v = *vnp;
  clearStory(v);
  v.mode = Mode::Title;
  v.menu = Menu::None;
  v.grab = true;
  const json title = v.p.value("title", json::object());
  setBackground(v, str(title, "bg"), "cut");
  playMusic(v, str(title, "music"), 0.6f);
}

static void begin(App& app) {
  Player& v = *vnp;
  clearStory(v);
  const json& scenes = list(v.p, "scenes");
  v.scene = str(v.p, "start");
  if (v.scene.empty() && !scenes.empty()) v.scene = str(scenes[0], "id");
  playMusic(v, "", 0.3f);
  run(app);
}

static bool restore(App& app, const std::string& text) {
  Player& v = *vnp;
  const json o = json::parse(text, nullptr, false);
  if (!o.is_object() || !sceneNamed(v, str(o, "scene"))) return false;
  clearStory(v);
  v.menu = Menu::None;
  v.scene = str(o, "scene");
  const int steps = static_cast<int>(list(*sceneNamed(v, v.scene), "steps").size());
  v.at = std::max(0, std::min(num(o, "i"), steps));
  if (o.contains("vars") && o["vars"].is_object()) v.vars = o["vars"];
  for (const auto& l : list(o, "log"))
    if (l.is_object() && l.contains("text")) v.log.push_back(l);
  v.bg = str(o, "bg");
  v.cg = str(o, "cg");
  if (o.contains("sp") && o["sp"].is_object())
    for (auto& [c, s] : o["sp"].items())
      if (entry(v.p, "chars", c) && s.is_object()) v.sp[c] = {{"sp", str(s, "sp")}, {"at", str(s, "at", "center")}};
  playMusic(v, str(o, "music"), 0.3f);
  run(app);
  return true;
}

void App::vnStop() {
  if (!vnp) return;
  audio::stop();
  attempt([&] { js::call("vnClose", vnp->dir); });
  vnp.reset();
  ui::forgetPictures();
}

bool App::vnPlaying() const { return vnp != nullptr; }

static void open(App& app, const std::string& id) {
  auto v = std::make_unique<Player>();
  v->slot = id;
  v->dir = app.folder + "/vn-cache";
  if (!app.attempt([&] { v->p = js::call("vnOpen", id, v->dir); })) return;
  ui::forgetPictures();
  vnp = std::move(v);
  std::string speed = kept(app, "speed"), volume = kept(app, "vol");
  if (!speed.empty()) vnp->speed = std::max(0, std::min(120, atoi(speed.c_str())));
  if (!volume.empty()) vnp->volume = std::max(0.0, std::min(1.0, atof(volume.c_str())));
  audio::volume(static_cast<float>(vnp->volume));
  showTitle(app);
}

static void library(App& app) {
  app.heading("Visual Novel");
  ui::wrapped("Play visual novels made with Sudo Make Visual Novel. Import the .run or .zip it exports; nothing in the file is ever run.", 204, 56, 1040, 16,
              ui::theme.muted);
  auto bring = [&app](const std::string& replace) {
    app.chooseFile("Choose a visual novel", {".run", ".zip", ".html", ".json"}, [&app, replace](const std::string& file) {
      app.attempt([&] {
        json got = js::call("importVn", file, replace.empty() ? json(nullptr) : json(replace));
        app.state = got["state"];
        app.changed();
        app.say(replace.empty() ? "Imported " + str(got, "name") + "." : "Updated " + str(got, "name") + ". Your saves are kept.");
      });
    });
  };
  if (ui::button("vn:import", {204, 90, 260, 42}, "Import a visual novel", {true, true, false, 17, ""})) return bring("");
  const json vns = list(app.state, "vns");
  if (vns.empty()) {
    ui::text("Nothing here yet. It stays blank until you import one.", 204, 160, 18, ui::theme.muted);
    return;
  }
  app.pager(static_cast<int>(vns.size()), 6);
  for (int i = app.page * 6; i < static_cast<int>(vns.size()) && i < app.page * 6 + 6; i++) {
    const json& vn = vns[i];
    const std::string id = str(vn, "id"), name = str(vn, "name");
    const int y = 148 + (i - app.page * 6) * 82;
    ui::box({204, y, 1056, 72}, ui::theme.card, ui::theme.border, 10);
    ui::text(name, 220, y + 24, 19, ui::theme.text, 420, true);
    bool started = false;
    for (const auto& s : list(vn, "saves")) started = started || !words(s).empty();
    if (ui::button("play:" + id, {660, y + 16, 140, 40}, started ? "Continue" : "Play", {true, true, false, 16, ""})) return open(app, id);
    if (ui::button("update:" + id, {808, y + 16, 100, 40}, "Update")) return bring(id);
    if (ui::button("export:" + id, {916, y + 16, 100, 40}, "Export")) {
      app.attempt([&] {
        const std::string file = files::fresh(name, ".json");
        js::call("exportVn", id, file);
        app.say("Exported to " + file);
      });
    }
    if (ui::button("rename:" + id, {1024, y + 16, 108, 40}, "Rename"))
      app.type("Name of this visual novel", name, 120, [&app, id](const std::string& n) { app.act("vnRename", {{"id", id}, {"name", n}}); });
    if (ui::button("delete:" + id, {1140, y + 16, 108, 40}, "Delete"))
      app.sure("Delete " + name + " and its saves?", [&app, id] { app.act("vnDelete", {{"id", id}}); });
  }
}

void App::vn() {
  if (!vnp) return library(*this);
  Player& v = *vnp;
  const Uint32 now = SDL_GetTicks();
  const json theme = v.p.value("theme", json::object());
  const SDL_Color ink = ui::rgb(hexColor(str(theme, "text"), 0xffffff)), accent = ui::rgb(hexColor(str(theme, "accent"), 0x7c6cff));
  double opacity = 0.82;
  number(value(theme.value("boxAlpha", json(0.82))), opacity);
  const SDL_Color panel = ui::rgb(hexColor(str(theme, "box"), 0x101424), static_cast<int>(std::max(0.2, std::min(1.0, opacity)) * 255));

  // ---- The stage, fitted to the screen ----
  const int W = std::max(1, num(v.p, "w", 1280)), H = std::max(1, num(v.p, "h", 720));
  const double s = std::min(ui::W / static_cast<double>(W), ui::H / static_cast<double>(H));
  SDL_Rect stage{static_cast<int>((ui::W - W * s) / 2), static_cast<int>((ui::H - H * s) / 2), static_cast<int>(W * s), static_cast<int>(H * s)};
  ui::fill({0, 0, ui::W, ui::H}, ui::rgb(0x000000));
  SDL_Rect world = stage;
  if (now < v.shakeUntil) world.x += static_cast<int>(std::sin(now / 22.0) * 12), world.y += static_cast<int>(std::cos(now / 31.0) * 8);
  ui::fill(world, ui::rgb(0x111111));
  const std::string bg = imageFile(v, v.bg);
  const bool fading = now - v.bgSince < 400 && !v.before.empty() && v.before != bg;
  if (fading) ui::picture(v.before, world, true);
  int bw, bh;
  if (!bg.empty() && (!fading || (now - v.bgSince > 200 && ui::pictureSize(bg, bw, bh)))) ui::picture(bg, world, true);
  else if (!bg.empty()) ui::picture(bg, {0, 0, 1280, 1}, true); // read it ahead of the change
  const std::string cg = imageFile(v, v.cg);
  if (!cg.empty()) {
    ui::picture(cg, world, false);
  } else {
    for (auto& [cid, look] : v.sp.items()) {
      const json* c = entry(v.p, "chars", cid);
      if (!c) continue;
      const json sprites = c->value("sprites", json::object());
      std::string image = str(sprites, str(look, "sp").c_str());
      if (image.empty() && !sprites.empty()) image = words(sprites.begin().value());
      const std::string file = imageFile(v, image);
      if (file.empty()) continue;
      const std::string at = str(look, "at", "center");
      const int percent = at == "far-left" ? 8 : at == "left" ? 24 : at == "right" ? 76 : at == "far-right" ? 92 : 50;
      double scale = 1;
      number(value(c->value("scale", json(1))), scale);
      const int tall = static_cast<int>(world.h * 0.92 * scale);
      int iw = 1, ih = 2;
      ui::pictureSize(file, iw, ih);
      const int wide = tall * iw / std::max(1, ih);
      const bool dim = v.mode == Mode::Say && entry(v.p, "chars", v.who) && v.who != cid;
      ui::picture(file, {world.x + world.w * percent / 100 - wide / 2, world.y + world.h - tall, wide, tall}, false, false, dim ? 160 : 255);
    }
  }
  if (now < v.flashUntil) {
    SDL_Color c = v.flash;
    c.a = static_cast<Uint8>(std::min<Uint32>(255, (v.flashUntil - now)));
    ui::fill(stage, c);
  }

  // ---- Menus over the stage ----
  if (v.menu != Menu::None) {
    ui::fill({0, 0, ui::W, ui::H}, ui::rgb(0x000000, 200));
    const Menu menu = v.menu;
    auto title = [](const std::string& text) { ui::centered(text, {0, 40, ui::W, 40}, 32, ui::rgb(0xffffff), true); };
    auto closes = [&] {
      if (ui::button("vn:back", {520, 650, 240, 46}, "Back") || back()) v.menu = Menu::None, v.grab = true;
    };
    if (menu == Menu::Main) {
      title("Menu");
      const char* entries[] = {"Resume", "Save", "Load", "History", "Settings", "Back to the title", "Quit"};
      for (int i = 0; i < 7; i++) {
        if (!ui::button(std::string("vn:m") + entries[i], {480, 110 + i * 60, 320, 50}, entries[i], {true, i == 0, false, 20, ""})) continue;
        if (i == 0) v.menu = Menu::None, v.grab = true;
        else if (i == 1) v.menu = Menu::Save;
        else if (i == 2) v.menu = Menu::Load;
        else if (i == 3) v.menu = Menu::History, v.historyPage = 0;
        else if (i == 4) v.menu = Menu::Options;
        else if (i == 5) showTitle(*this);
        else vnStop();
        return;
      }
      if (back()) v.menu = Menu::None, v.grab = true;
    } else if (menu == Menu::Save || menu == Menu::Load) {
      const bool saving = menu == Menu::Save;
      title(saving ? "Save" : "Load");
      for (int k = 1; k <= 6; k++) {
        const std::string raw = kept(*this, "slot" + std::to_string(k));
        std::string label = "Slot " + std::to_string(k) + "  ·  Empty";
        const json o = json::parse(raw, nullptr, false);
        if (o.is_object()) {
          const json* sc = sceneNamed(v, str(o, "scene"));
          double t = 0;
          if (o.contains("t") && o["t"].is_number()) t = o["t"].get<double>();
          time_t when = static_cast<time_t>(t / 1000);
          char date[32] = "";
          if (const tm* local = localtime(&when)) strftime(date, sizeof date, "%Y-%m-%d %H:%M", local);
          label = "Slot " + std::to_string(k) + "  ·  " + (sc ? str(*sc, "name") : "?") + "  ·  " + date;
        }
        if (!ui::button("vn:slot" + std::to_string(k), {340, 110 + (k - 1) * 72, 600, 60}, label, {true, false, false, 18, ""})) continue;
        if (saving) {
          // The story must be standing at a line or a choice to be written down.
          v.menu = Menu::None;
          v.grab = true;
          if (v.mode == Mode::Say || v.mode == Mode::Choice) {
            keep(*this, "slot" + std::to_string(k), snapshot(v));
            toast(v, "Saved to slot " + std::to_string(k));
          }
        } else if (!raw.empty()) {
          restore(*this, raw);
        }
        return;
      }
      closes();
    } else if (menu == Menu::History) {
      title("History");
      const int per = 8, total = static_cast<int>(v.log.size());
      const int pages = std::max(1, (total + per - 1) / per);
      v.historyPage = std::max(0, std::min(v.historyPage, pages - 1));
      int y = 96;
      for (int i = std::max(0, total - (v.historyPage + 1) * per); i < total - v.historyPage * per; i++) {
        const std::string who = str(v.log[i], "who");
        y = ui::wrapped((who.empty() ? "" : who + ": ") + str(v.log[i], "text"), 140, y, 1000, 16, ui::rgb(0xffffff)) + 8;
        if (y > 560) break;
      }
      if (ui::button("vn:older", {340, 590, 240, 42}, "Older", {v.historyPage < pages - 1, false, false, 17, ""}) || in.prev) v.historyPage++;
      if (ui::button("vn:newer", {700, 590, 240, 42}, "Newer", {v.historyPage > 0, false, false, 17, ""}) || in.next) v.historyPage--;
      closes();
    } else {
      title("Settings");
      auto row = [&](int y, const std::string& label, const std::string& id, bool& less, bool& more) {
        ui::centered(label, {340, y, 600, 30}, 20, ui::rgb(0xffffff));
        less = ui::button(id + "-", {480, y + 40, 150, 46}, "Less");
        more = ui::button(id + "+", {650, y + 40, 150, 46}, "More");
      };
      bool less, more;
      row(150, "Text speed: " + (v.speed ? std::to_string(v.speed) : std::string("instant")), "vn:speed", less, more);
      if (less || more) v.speed = std::max(0, std::min(120, v.speed + (more ? 5 : -5))), keep(*this, "speed", std::to_string(v.speed));
      row(300, "Volume: " + std::to_string(static_cast<int>(v.volume * 100 + 0.5)) + "%", "vn:vol", less, more);
      if (less || more) {
        v.volume = std::max(0.0, std::min(1.0, v.volume + (more ? 0.1 : -0.1)));
        char text[16];
        snprintf(text, sizeof text, "%.2f", v.volume);
        keep(*this, "vol", text);
        audio::volume(static_cast<float>(v.volume));
      }
      closes();
    }
    return;
  }

  if (v.mode == Mode::Title) {
    const json title = v.p.value("title", json::object());
    std::string heading_ = str(title, "text");
    if (heading_.empty()) heading_ = str(v.p, "name", "Visual novel");
    ui::centered(heading_, {0, 130, ui::W, 70}, 54, ui::rgb(0xffffff), true);
    ui::centered(str(title, "subtitle"), {0, 210, ui::W, 34}, 24, ui::rgb(0xffffff));
    const std::string resume = kept(*this, "auto");
    int y = 320;
    auto item = [&](const std::string& id, const std::string& label, bool primary = false) {
      bool hit = ui::button(id, {500, y, 280, 52}, label, {true, primary, false, 22, ""});
      y += 62;
      return hit;
    };
    if (!resume.empty() && item("vn:continue", "Continue", true)) {
      restore(*this, resume);
      return;
    }
    if (item("vn:start", "Start", resume.empty())) return begin(*this);
    if (item("vn:load", "Load")) v.menu = Menu::Load;
    if (item("vn:quit", "Quit") || back()) return vnStop();
  } else if (v.mode == Mode::End) {
    ui::fill(stage, ui::rgb(0x000000, 140));
    ui::centered(v.ending, {0, 260, ui::W, 70}, 46, ui::rgb(0xffffff), true);
    if (ui::button("vn:again", {480, 380, 320, 52}, "Back to the title", {true, true, false, 20, ""})) return showTitle(*this);
  } else {
    // Auto, Skip and the rest, along the top.
    const char* bar[] = {"Auto", "Skip", "History", "Save", "Load", "Menu"};
    for (int i = 0; i < 6; i++) {
      const bool on = (i == 0 && v.autoPlay) || (i == 1 && v.skip);
      if (!ui::button(std::string("vn:bar") + bar[i], {690 + i * 96, 8, 90, 34}, bar[i], {true, on, false, 15, ""})) continue;
      if (i == 0) v.autoPlay = !v.autoPlay, v.skip = false;
      if (i == 1) v.skip = !v.skip, v.autoPlay = false;
      if (i == 2) v.menu = Menu::History, v.historyPage = 0;
      if (i == 3) v.menu = Menu::Save;
      if (i == 4) v.menu = Menu::Load;
      if (i == 5) v.menu = Menu::Main;
      return;
    }
    if (back()) {
      v.menu = Menu::Main;
      return;
    }
    if (in.pause) v.skip = !v.skip, v.autoPlay = false;
    if (v.mode == Mode::Wait) {
      if (now >= v.waitUntil) run(*this);
    } else if (v.mode == Mode::Choice) {
      const int n = static_cast<int>(v.options.size());
      int y = std::max(70, 300 - n * 32);
      if (!v.prompt.empty()) {
        const int wide = std::min(1100, ui::textWidth(v.prompt, 28, true) + 48);
        ui::round({(ui::W - wide) / 2, y - 54, wide, 44}, panel, 10);
        ui::centered(v.prompt, {0, y - 50, ui::W, 36}, 28, ui::rgb(0xffffff), true);
      }
      for (int i = 0; i < n; i++) {
        const std::string id = "vn:choice" + std::to_string(i);
        if (v.grab && i == 0) ui::focus(id), v.grab = false;
        if (!ui::button(id, {290, y + i * 64, 700, 54}, fill(*vnp, str(v.options[i], "text")), {true, false, false, 20, ""})) continue;
        const json o = v.options[i];
        if (o.contains("set") && !str(o["set"], "v").empty()) setVariable(v, o["set"]);
        const std::string to = str(o, "goto");
        if (!to.empty()) {
          if (!sceneNamed(v, to)) return finish(*this, "");
          v.scene = to;
          v.at = 0;
        }
        return run(*this);
      }
    } else {
      // The line being said, a few letters at a time.
      const int total = static_cast<int>(v.full.size());
      if (v.shown < total) {
        int n = v.speed <= 0 || v.skip ? total : static_cast<int>((now - v.since) / 33.0 * std::max(1, (v.speed + 15) / 30));
        n = std::min(n, total);
        while (n < total && (static_cast<unsigned char>(v.full[n]) & 0xc0) == 0x80) n++;
        v.shown = n;
      }
      if (v.shown >= total && !v.doneAt) v.doneAt = now;
      SDL_Rect box{stage.x + stage.w / 25, stage.y + stage.h - stage.h * 29 / 100, stage.w - stage.w * 2 / 25, stage.h * 26 / 100};
      ui::box(box, panel, accent, 14, 2);
      const int size = std::max(16, static_cast<int>(H * 0.042 * s) - 4);
      ui::wrapped(v.full.substr(0, v.shown), box.x + 26, box.y + 22, box.w - 52, size, ink);
      if (v.shown >= total) ui::text("\xe2\x96\xbc", box.x + box.w - 36, box.y + box.h - 30, 18, accent);
      if (const json* c = entry(v.p, "chars", v.who)) {
        const std::string name = str(*c, "name");
        const int wide = ui::textWidth(name, size, true) + 36;
        ui::round({box.x + 20, box.y - size - 14, wide, size + 18}, ui::rgb(hexColor(str(*c, "color"), 0x7c6cff)), 8);
        ui::centered(name, {box.x + 20, box.y - size - 14, wide, size + 18}, size, ui::rgb(0xffffff), true);
      }
      if (v.grab) ui::focus("vn:next"), v.grab = false;
      // The whole stage under the buttons turns the page; so does the X button.
      bool next = ui::area("vn:next", {0, 50, ui::W, ui::H - 50}) || in.alt;
      if (next) {
        if (v.shown < total) v.shown = total, v.doneAt = now;
        else return run(*this);
      } else if (v.doneAt) {
        const Uint32 pause = 900 + static_cast<Uint32>(total * 45 / std::max(0.5, v.speed / 40.0));
        if ((v.skip && now - v.doneAt >= 40) || (v.autoPlay && now - v.doneAt >= pause)) return run(*this);
      }
    }
  }
  if (now < v.noticeUntil) {
    const int wide = std::min(1000, ui::textWidth(v.notice, 16) + 40);
    ui::box({(ui::W - wide) / 2, 50, wide, 36}, ui::theme.notice, ui::theme.border, 10);
    ui::centered(v.notice, {(ui::W - wide) / 2, 50, wide, 36}, 16, ui::theme.text);
  }
}
