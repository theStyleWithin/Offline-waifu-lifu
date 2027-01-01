// Visual novels made with Sudo Make Visual Novel: the slots, and the player.
// The player follows the one that comes with Sudo Make Visual Novel
// (github.com/theStyleWithin/sudo-make-art), Copyright (C) 2026 by Gamehopper,
// used under its licence.
#include <algorithm>
#include <cmath>
#include <ctime>
#include <memory>

#include "app.hpp"
#include "carts.hpp"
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
  int firstLine = 0, pageEnd = 0; // of a line too long for one box
  double volume = 0.8;
  Mode mode = Mode::Title;
  Menu menu = Menu::None;
  bool autoPlay = false, skip = false, grab = true;
  bool test = false; // being tried out from the editor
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

// The parts of a text as it lies in a box this wide: where each line starts and
// ends. A word too long for a line is cut, so nothing runs off the screen.
std::vector<std::pair<int, int>> lines(const std::string& s, int wide, int size, bool bold = false) {
  std::vector<std::pair<int, int>> out;
  const int n = static_cast<int>(s.size());
  int from = 0, space = -1, width = 0;
  for (int i = 0; i < n;) {
    int next = i + 1;
    while (next < n && (static_cast<unsigned char>(s[next]) & 0xc0) == 0x80) next++;
    if (s[i] == '\n') {
      out.push_back({from, i});
      from = i = next, space = -1, width = 0;
      continue;
    }
    const int letter = ui::textWidth(s.substr(i, next - i), size, bold);
    if (width + letter > wide && i > from) {
      const int end = s[i] == ' ' || space < 0 ? i : space;
      out.push_back({from, end});
      from = end < n && s[end] == ' ' ? end + 1 : end;
      i = from, space = -1, width = 0;
      continue;
    }
    if (s[i] == ' ') space = i;
    width += letter;
    i = next;
  }
  if (from < n || out.empty()) out.push_back({from, n});
  return out;
}

std::string snapshot(const Player& v) {
  const int back = v.mode == Mode::Say || v.mode == Mode::Choice ? 1 : 0;
  json log = json::array();
  const size_t said = v.log.size() - (v.mode == Mode::Say && !v.log.empty() ? 1 : 0);
  for (size_t i = said > 60 ? said - 60 : 0; i < said; i++) log.push_back(v.log[i]);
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
  if (vnp->test && key == "auto") return; // trying a story out is not reading it
  app.act("vnKeep", {{"id", vnp->slot}, {"key", key}, {"value", text}});
}

static void finish(App& app, const std::string& text) {
  Player& v = *vnp;
  keep(app, "auto", "");
  v.mode = Mode::End;
  v.skip = v.autoPlay = false;
  v.ending = text.empty() ? ui::tr("The End") : text;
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
  v.shown = v.firstLine = v.pageEnd = 0;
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
      v.grab = true;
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

// How long Auto leaves a finished line up.
static Uint32 autoPause(const Player& v) { return 900 + static_cast<Uint32>(v.full.size() * 45 / std::max(0.5, v.speed / 40.0)); }

// A story waiting for the player is a still picture, and is not drawn over and over.
bool App::vnMoving() const {
  if (!vnp) return false;
  const Player& v = *vnp;
  const Uint32 now = SDL_GetTicks();
  // A little past the end of each effect, so that the last frame is drawn without it.
  if (now < v.shakeUntil + 50 || now < v.flashUntil + 50 || now - v.bgSince < 450) return true;
  if (v.menu != Menu::None) return false;
  if (v.mode == Mode::Wait) return now >= v.waitUntil;
  if (v.mode != Mode::Say) return false;
  if (v.shown < v.pageEnd || !v.doneAt) return true;
  return (v.skip && now - v.doneAt >= 40) || (v.autoPlay && now - v.doneAt >= autoPause(v));
}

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

int shareScreen(App& app, const std::string& what, const std::string& kind, const std::string& id, std::vector<std::string>& extra, json& preview);

// Which novel is being shared or having its characters named.
static std::string sharing, naming;
static std::vector<std::string> shareExtra;
static json sharePreview, slots;

void App::vnTest(const std::string& id) {
  ::open(*this, id);
  if (!vnp) return;
  vnp->test = true;
  ::begin(*this);
}

static void characters(App& app) {
  if (app.heading("Who plays them?", true)) {
    naming.clear();
    return;
  }
  ui::text("Pick one of your cards or type a name for each. You can come back later. A name is used everywhere.", 204, 56, 15, ui::theme.muted);
  if (slots.empty()) ui::text("This novel has no unknown characters.", 204, 100, 17, ui::theme.muted);
  app.pager(static_cast<int>(slots.size()), 7);
  for (int i = app.page * 7; i < static_cast<int>(slots.size()) && i < app.page * 7 + 7; i++) {
    const int n = num(slots[i], "n"), y = 88 + (i - app.page * 7) * 72;
    const std::string name = str(slots[i], "name"), line = str(slots[i], "line"), id = naming;
    ui::box({204, y, 1056, 64}, ui::theme.card, ui::theme.border, 10);
    ui::text("Unknown character " + std::to_string(n), 220, y + 10, 18, ui::theme.text, 0, true);
    if (!line.empty()) ui::text("\"" + line + "\"", 220, y + 38, 14, ui::theme.muted, 680);
    if (!ui::button("vn:who" + std::to_string(n), {920, y + 12, 320, 40}, name.empty() ? "Unknown character" : name)) continue;
    std::vector<std::string> options = {"Unknown character", "Type a name..."};
    // A role with an age lists only the cards that fit it.
    const bool aged = slots[i].contains("age");
    for (const auto& card : list(app.state, "cards")) {
      bool fits = !aged;
      for (const auto& allowed : list(slots[i], "cards")) fits = fits || allowed == str(card, "id");
      if (fits) options.push_back(str(card, "name"));
    }
    app.pick("Unknown character " + std::to_string(n), options, -1, [&app, id, n, name, options](int chosen) {
      auto call = [&app, id, n](const std::string& called) {
        app.act("vnName", {{"id", id}, {"n", n}, {"name", called}});
        app.attempt([&] { slots = js::call("vnSlots", id); });
      };
      if (chosen == 1) app.type("Name for unknown character " + std::to_string(n), name, 40, call);
      else if (chosen >= 0 && chosen < static_cast<int>(options.size())) call(chosen ? options[chosen] : "");
    });
    return;
  }
  if (ui::button("vn:skip", {880, 10, 260, 42}, "Done / skip for now")) naming.clear();
}

static void library(App& app) {
  if (!naming.empty()) return characters(app);
  if (!sharing.empty()) {
    std::string what;
    for (const auto& vn : list(app.state, "vns"))
      if (str(vn, "id") == sharing) what = str(vn, "name");
    const int chosen = what.empty() ? -1 : shareScreen(app, what, "vn", sharing, shareExtra, sharePreview);
    if (chosen > 0)
      app.attempt([&] {
        const std::string file = files::fresh(str(sharePreview, "title"), ".json");
        js::call("exportVn", sharing, file, shareExtra);
        app.say("Exported to " + file);
      });
    if (chosen) sharing.clear();
    return;
  }
  app.heading("Visual Novel");
  ui::wrapped("Write your own visual novel, or play one made with Sudo Make Visual Novel: import the .run, .zip or .json it exports. Nothing in a file is ever run.", 204, 56, 1040, 16,
              ui::theme.muted);
  auto bring = [&app](const std::string& replace) {
    app.chooseFile("Choose a visual novel", {".run", ".zip", ".html", ".json"}, [&app, replace](const std::string& file) {
      app.attempt([&] {
        json got = js::call("importVn", file, replace.empty() ? json(nullptr) : json(replace));
        app.state = got["state"];
        app.changed();
        app.say(replace.empty() ? "Imported " + str(got, "name") + "." : "Updated " + str(got, "name") + ". Your saves are kept.");
        const json& all = list(app.state, "vns");
        const std::string id = replace.empty() && !all.empty() ? str(all.back(), "id") : replace;
        if (id.empty()) return;
        slots = js::call("vnSlots", id);
        if (!slots.empty()) naming = id;
      });
    });
  };
  if (ui::button("vn:new", {204, 90, 200, 42}, "+ New story", {true, true, false, 17, ""}))
    return app.type("Name your new story", "", 60, [&app](const std::string& title) {
      app.attempt([&] {
        json got = js::call("vnNew", title);
        app.state = got["state"];
        app.changed();
        app.vnEdit(str(got, "id"));
      });
    });
  if (ui::button("vn:import", {416, 90, 260, 42}, "Import a visual novel", {true, true, false, 17, ""})) return bring("");
  insertButton(app, {688, 90, 240, 42});
  const json vns = list(app.state, "vns"), away = ejected(app, "vn");
  if (vns.empty() && away.empty()) {
    ui::text("Nothing here yet. Press + New story, or copy a file to Downloads and press Import.", 204, 160, 18, ui::theme.muted);
    return;
  }
  const json made = app.query("vnMade");
  const int all = static_cast<int>(vns.size() + away.size());
  app.pager(all, 6);
  for (int i = std::max(app.page * 6, static_cast<int>(vns.size())); i < all && i < app.page * 6 + 6; i++)
    ejectedRow(app, away[i - vns.size()], 148 + (i - app.page * 6) * 82, 72);
  for (int i = app.page * 6; i < static_cast<int>(vns.size()) && i < app.page * 6 + 6; i++) {
    const json& vn = vns[i];
    const std::string id = str(vn, "id"), name = str(vn, "name");
    const int y = 148 + (i - app.page * 6) * 82;
    ui::box({204, y, 1056, 72}, ui::theme.card, ui::theme.border, 10);
    ui::text(name, 220, y + 24, 19, ui::theme.text, 290, true);
    bool started = false;
    for (const auto& s : list(vn, "saves")) started = started || !words(s).empty();
    if (ui::button("play:" + id, {522, y + 16, 140, 40}, started ? "Continue" : "Play", {true, true, false, 16, ""})) return open(app, id);
    const bool cartridge = !str(vn, "cart").empty();
    if (cartridge && ui::button("cart:eject:" + id, {808, y + 16, 208, 40}, "Eject cartridge")) return ejectCartridge(app, "vn", id, name);
    // A story written here is built; an imported one is cast and updated.
    const bool mine = std::find(made.begin(), made.end(), id) != made.end();
    if (mine && ui::button("build:" + id, {670, y + 16, 130, 40}, "Build")) return app.vnEdit(id);
    if (!mine && ui::button("names:" + id, {670, y + 16, 130, 40}, "Cast")) {
      app.attempt([&] {
        slots = js::call("vnSlots", id);
        naming = id;
      });
      return;
    }
    // A story written here is renamed in its builder, as a story game is.
    if (!mine && !cartridge && ui::button("more:" + id, {808, y + 16, 100, 40}, "More")) {
      std::vector<std::string> options = {"Rename", "Update from a newer file", "Eject cartridge"};
      app.returnFocus = "more:" + id;
      return app.pick(name, options, -1, [&app, id, name, bring](int chosen) {
        if (chosen == 1) return bring(id);
        if (chosen == 2) return ejectCartridge(app, "vn", id, name);
        app.type("Name of this visual novel", name, 120, [&app, id](const std::string& n) { app.act("vnRename", {{"id", id}, {"name", n}}); });
        app.returnFocus = "more:" + id;
      });
    }
    if (!cartridge && ui::button("export:" + id, {916, y + 16, 100, 40}, "Export")) {
      app.attempt([&] {
        shareExtra.clear();
        ui::forgetPictures();
        sharePreview = js::call("sharePreview", "vn", id, shareExtra, app.folder + "/vn-cache/share");
        sharing = id;
        app.returnFocus = "share:add";
      });
      return;
    }
    if (!cartridge && ui::button("delete:" + id, {1140, y + 16, 108, 40}, "Delete"))
      app.sure("Delete " + name + " and its saves?", [&app, id] { app.act("vnDelete", {{"id", id}}); });
  }
}

void App::vn() {
  if (!vnp) return vnEditing() ? vnEditor() : library(*this);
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
      const std::string at = str(look, "at", "center");
      const int percent = at == "far-left" ? 8 : at == "left" ? 24 : at == "right" ? 76 : at == "far-right" ? 92 : 50;
      double scale = 1;
      number(value(c->value("scale", json(1))), scale);
      const int tall = static_cast<int>(world.h * 0.92 * scale);
      int iw = 1, ih = 2;
      if (!file.empty()) ui::pictureSize(file, iw, ih);
      const int wide = tall * iw / std::max(1, ih);
      const bool dim = v.mode == Mode::Say && entry(v.p, "chars", v.who) && v.who != cid;
      const SDL_Rect where{world.x + world.w * percent / 100 - wide / 2, world.y + world.h - tall, wide, tall};
      if (file.empty()) {
        // No picture of this one: a plain silhouette stands in.
        const SDL_Color flat = ui::rgb(dim ? 0x34303c : 0x55505f);
        const int head = std::min(wide, tall) / 2;
        ui::round({where.x + (wide - head) / 2, where.y + tall / 5, head, head}, flat, head / 2);
        ui::round({where.x + wide / 8, where.y + tall / 5 + head + 8, wide * 3 / 4, tall - tall / 5 - head - 8}, flat, wide / 4);
      } else {
        ui::picture(file, where, false, false, dim ? 160 : 255);
      }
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
    // Start closes what it opened.
    if (in.pause) {
      v.menu = Menu::None, v.grab = true;
      return;
    }
    auto title = [](const std::string& text) { ui::centered(text, {0, 40, ui::W, 40}, 32, ui::rgb(0xffffff), true); };
    auto closes = [&] {
      if (ui::button("vn:back", {520, 650, 240, 46}, "Back") || back()) v.menu = Menu::None, v.grab = true;
    };
    if (menu == Menu::Main) {
      title("Menu");
      const char* entries[] = {"Resume", "Save", "Load", "History", "Settings", "Back to the title", v.test ? "Back to building" : "Quit"};
      for (int i = 0; i < 7; i++) {
        if (!ui::button(i == 6 ? "vn:mQuit" : std::string("vn:m") + entries[i], {480, 110 + i * 60, 320, 50}, entries[i], {true, i == 0, false, 20, ""})) continue;
        if (i == 0) v.menu = Menu::None, v.grab = true;
        else if (i == 1) v.menu = Menu::Save;
        else if (i == 2) v.menu = Menu::Load;
        else if (i == 3) v.menu = Menu::History, v.historyPage = 0;
        else if (i == 4) v.menu = Menu::Options;
        else if (i == 5) showTitle(*this);
        else vnStop();
        return;
      }
      ui::centered(std::string(pad::name(pad::Button::Start)) + " or " + pad::name(pad::Button::Back) + " goes back to the story",
                   {0, 560, ui::W, 24}, 16, ui::rgb(0xffffff));
      if (back()) v.menu = Menu::None, v.grab = true;
    } else if (menu == Menu::Save || menu == Menu::Load) {
      const bool saving = menu == Menu::Save;
      title(saving ? "Save" : "Load");
      // Load opens on a slot with something in it, or on Back if all are empty.
      if (!saving && !ui::shown("vn:slot1")) {
        std::string first = "vn:back";
        for (int k = 6; k >= 1; k--)
          if (!kept(*this, "slot" + std::to_string(k)).empty()) first = "vn:slot" + std::to_string(k);
        ui::focus(first);
      }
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
          auto save = [this, k] {
            if (!vnp) return;
            Player& v = *vnp;
            // The story must be standing at a line or a choice to be written down.
            v.menu = Menu::None;
            v.grab = true;
            if (v.mode == Mode::Say || v.mode == Mode::Choice) {
              keep(*this, "slot" + std::to_string(k), snapshot(v));
              toast(v, "Saved to slot " + std::to_string(k));
            }
          };
          if (raw.empty()) save();
          else returnFocus = "vn:slot" + std::to_string(k), sure("Save over slot " + std::to_string(k) + "? What is in it will be lost.", save);
        } else if (!raw.empty()) {
          restore(*this, raw);
        }
        return;
      }
      closes();
    } else if (menu == Menu::History) {
      title("History");
      std::vector<std::string> all;
      for (const auto& said : v.log) {
        const std::string who = str(said, "who"), line = (who.empty() ? "" : who + ": ") + str(said, "text");
        for (const auto& [from, to] : lines(line, 1000, 16)) all.push_back(line.substr(from, to - from));
      }
      const int per = 20, total = static_cast<int>(all.size());
      const int pages = std::max(1, (total + per - 1) / per);
      v.historyPage = std::max(0, std::min(v.historyPage, pages - 1));
      int y = 96;
      for (int i = std::max(0, total - (v.historyPage + 1) * per); i < total - v.historyPage * per; i++, y += 24)
        ui::text(ui::own(all[i]), 140, y, 16, ui::rgb(0xffffff), 1000);
      if (ui::button("vn:older", {340, 590, 240, 42}, std::string("Older (") + pad::name(pad::Button::Prev) + ")", {v.historyPage < pages - 1, false, false, 17, ""}) || in.prev) v.historyPage++;
      if (ui::button("vn:newer", {700, 590, 240, 42}, std::string("Newer (") + pad::name(pad::Button::Next) + ")", {v.historyPage > 0, false, false, 17, ""}) || in.next) v.historyPage--;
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
    ui::centered(ui::own(heading_), {0, 130, ui::W, 70}, 54, ui::rgb(0xffffff), true);
    ui::centered(ui::own(str(title, "subtitle")), {0, 210, ui::W, 34}, 24, ui::rgb(0xffffff));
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
    if (item("vn:quit", v.test ? "Back to building" : "Quit") || back()) return vnStop();
  } else if (v.mode == Mode::End) {
    ui::fill(stage, ui::rgb(0x000000, 140));
    ui::centered(ui::own(v.ending), {0, 260, ui::W, 70}, 46, ui::rgb(0xffffff), true);
    if (ui::button("vn:again", {480, 380, 320, 52}, v.test ? "Back to building" : "Back to the title", {true, true, false, 20, ""}) || back())
      return v.test ? vnStop() : showTitle(*this);
  } else {
    if (v.test && ui::button("vn:build", {490, 8, 184, 34}, "Back to building", {true, false, false, 15, ""})) return vnStop();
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
      v.grab = true; // the cursor goes back to the story
      return;
    }
    if (back() || in.pause) {
      if (in.pause) v.skip = false;
      v.menu = Menu::Main;
      return;
    }
    if (v.mode == Mode::Wait) {
      // The cursor waits on the story, where A does nothing, and not on the top bar.
      if (v.grab) ui::focus("vn:next"), v.grab = false;
      ui::area("vn:next", {0, 50, ui::W, ui::H - 50});
      if (now >= v.waitUntil) run(*this);
    } else if (v.mode == Mode::Choice) {
      const int n = static_cast<int>(v.options.size());
      // All below the top bar: one column, or two when that is too many (a choice holds 12 at most).
      const auto asked = lines(v.prompt, 1060, 24, true);
      const int rowsAsked = v.prompt.empty() ? 0 : std::min(3, static_cast<int>(asked.size()));
      const int top = 56 + (rowsAsked ? rowsAsked * 30 + 20 : 0);
      const int cols = n > (ui::H - top) / 64 ? 2 : 1;
      const int tall = (n + cols - 1) / cols;
      const int y = std::max(top, std::min(300 - tall * 32, ui::H - tall * 64));
      if (rowsAsked) {
        const int box = y - rowsAsked * 30 - 20;
        ui::round({90, box, 1100, rowsAsked * 30 + 14}, panel, 10);
        for (int i = 0; i < rowsAsked; i++)
          ui::centered(ui::own(v.prompt.substr(asked[i].first, asked[i].second - asked[i].first)), {90, box + 7 + i * 30, 1100, 30}, 24, ui::rgb(0xffffff), true);
      }
      for (int i = 0; i < n; i++) {
        const std::string id = "vn:choice" + std::to_string(i);
        if (v.grab && i == 0) ui::focus(id), v.grab = false;
        const SDL_Rect r = cols == 1 ? SDL_Rect{290, y + i * 64, 700, 54} : SDL_Rect{60 + (i % 2) * 590, y + (i / 2) * 64, 570, 54};
        if (!ui::button(id, r, ui::own(fill(*vnp, str(v.options[i], "text"))), {true, false, false, 20, ""})) continue;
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
      // The line being said, a few letters at a time. A long one fills the box more than once.
      SDL_Rect box{stage.x + stage.w / 25, stage.y + stage.h - stage.h * 29 / 100, stage.w - stage.w * 2 / 25, stage.h * 26 / 100};
      const int size = std::max(16, static_cast<int>(H * 0.042 * s) - 4);
      const auto laid = lines(v.full, box.w - 72, size); // clear of the arrow
      const int per = std::max(1, (box.h - 22) / (size + 6)), count = static_cast<int>(laid.size());
      v.firstLine = std::min(v.firstLine, count - 1);
      const int past = std::min(count, v.firstLine + per);
      const int from = laid[v.firstLine].first, total = v.pageEnd = laid[past - 1].second;
      if (v.shown < total) {
        int n = v.speed <= 0 || v.skip ? total : from + static_cast<int>((now - v.since) / 33.0 * std::max(1, (v.speed + 15) / 30));
        n = std::min(n, total);
        while (n < total && (static_cast<unsigned char>(v.full[n]) & 0xc0) == 0x80) n++;
        v.shown = n;
      }
      if (v.shown >= total && !v.doneAt) v.doneAt = now;
      ui::box(box, panel, accent, 14, 2);
      for (int i = v.firstLine; i < past; i++)
        if (v.shown > laid[i].first)
          ui::text(ui::own(v.full.substr(laid[i].first, std::min(v.shown, laid[i].second) - laid[i].first)), box.x + 26, box.y + 22 + (i - v.firstLine) * (size + 6), size, ink);
      if (v.shown >= total) ui::text("\xe2\x96\xbc", box.x + box.w - 36, box.y + box.h - 30, 18, accent);
      if (const json* c = entry(v.p, "chars", v.who)) {
        const std::string name = str(*c, "name");
        const int wide = ui::textWidth(ui::own(name), size, true) + 36;
        ui::round({box.x + 20, box.y - size - 14, wide, size + 18}, ui::rgb(hexColor(str(*c, "color"), 0x7c6cff)), 8);
        ui::centered(ui::own(name), {box.x + 20, box.y - size - 14, wide, size + 18}, size, ui::rgb(0xffffff), true);
      }
      if (v.grab) ui::focus("vn:next"), v.grab = false;
      // The whole stage under the buttons turns the page; so does the X button.
      bool next = ui::area("vn:next", {0, 50, ui::W, ui::H - 50}) || in.alt;
      if (next && v.shown < total) v.shown = total, v.doneAt = now;
      else if (next || (v.doneAt && ((v.skip && now - v.doneAt >= 40) || (v.autoPlay && now - v.doneAt >= autoPause(v))))) {
        if (past == count) return run(*this);
        v.firstLine = past, v.shown = laid[past].first, v.doneAt = 0, v.since = now;
      }
    }
  }
  if (now < v.noticeUntil) {
    const int wide = std::min(1000, ui::textWidth(v.notice, 16) + 40);
    ui::box({(ui::W - wide) / 2, 50, wide, 36}, ui::theme.notice, ui::theme.border, 10);
    ui::centered(v.notice, {(ui::W - wide) / 2, 50, wide, 36}, 16, ui::theme.text);
  }
}
