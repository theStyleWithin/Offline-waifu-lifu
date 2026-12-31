// Offline Waifu Life, native. One program for PC, Switch and PS4.
#include <SDL.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <ctime>

#include "app.hpp"

#ifdef __SWITCH__
#include <switch.h>
#endif
#ifdef __ORBIS__
#include <orbis/Sysmodule.h>
#endif

// ---- The frame around every screen ----

// The desktop game's side menu.
struct Entry { const char* view; const char* label; };
static const Entry MENU[] = {{"swiper", "Swiper"}, {"party", "My Party"}, {"collection", "Collection"}, {"items", "Items"}, {"trader", "Trader"},
    {"town", "Town"}, {"story", "Story"}, {"vn", "Visual Novel"}, {"hotel", "Hotel"}, {"games", "Games"}, {"battle", "Battle"},
    {"quests", "Quests"}, {"wheels", "Prize Wheels"}, {"cards", "Card Maker"}, {"backup", "Backup"}};

// The menu in this player's order.
static std::vector<Entry> menu(const json& state) {
  std::vector<Entry> out;
  auto add = [&](const std::string& view) {
    for (const auto& e : MENU)
      if (view == e.view && std::none_of(out.begin(), out.end(), [&](const Entry& o) { return view == o.view; })) out.push_back(e);
  };
  for (const auto& v : list(state, "menu"))
    if (v.is_string()) add(v.get<std::string>());
  for (const auto& e : MENU) add(e.view);
  return out;
}

// The menu entry a screen belongs under.
static std::string section(const App& app) {
  if (app.view == "character") return "collection";
  if (app.view == "edit") return "cards";
  if (app.view == "files") return app.fileFrom == "edit" ? "cards" : app.fileFrom;
  return app.view;
}

void App::sidebar() {
  ui::fill({0, 0, 184, ui::H}, ui::theme.panel);
  ui::text("Offline Waifu Life", 12, 8, 17, ui::theme.accentInk, 168, true);
  int y = 34;
  for (const auto& e : menu(state)) {
    if (ui::button(std::string("nav:") + e.view, {10, y, 164, 31}, e.label, {true, section(*this) == e.view, true, 16, ""})) return show(e.view);
    y += 35;
  }
  ui::text(flag(profile, "guest") ? "Guest (not saved)" : str(profile, "name"), 12, 562, 14, ui::theme.muted, 160);
  ui::text(std::to_string(num(state, "gold")) + " gold", 12, 580, 15, ui::theme.gold, 160, true);
  if (ui::button("nav:save", {10, 606, 164, 30}, "Save game", {true, false, true, 15, ""})) {
    if (!flag(profile, "guest")) {
      attempt([this] {
        js::call("save");
        say("Game saved for " + str(profile, "name") + ". You will start here next time.");
      });
    } else {
      type("Save this guest game as a profile", "", 30, [this](const std::string& name) {
        enter(js::call("keepGuest", name));
        say("Saved. " + str(profile, "name") + " is now a profile.");
      });
    }
  }
  if (ui::button("nav:switch", {10, 644, 164, 30}, "Switch profile", {true, false, true, 15, ""})) {
    if (flag(profile, "guest") && !list(state, "cards").empty()) sure("Leave the guest game? It will be thrown away.", [this] { leave(); });
    else leave();
    return;
  }
  if (ui::button("nav:settings", {10, 682, 164, 30}, "Settings", {true, view == "settings", true, 15, ""})) show("settings");
}

void App::turn(int by) {
  auto order = menu(state);
  for (size_t i = 0; i < order.size(); i++)
    if (section(*this) == order[i].view) {
      std::string to = order[(i + by + order.size()) % order.size()].view;
      return show(to);
    }
}

void App::start() {
  ui::text("Who is playing?", 380, 40, 28, ui::theme.text, 0, true);
  const json& all = query("profiles");
  std::vector<json> shown;
  for (const auto& p : all)
    if (!flag(p, "hidden")) shown.push_back(p);
  pager(static_cast<int>(shown.size()), 5, 628);
  int y = 96;
  for (int i = page * 5; i < static_cast<int>(shown.size()) && i < page * 5 + 5; i++, y += 76) {
    const std::string id = str(shown[i], "id"), name = str(shown[i], "name");
    ui::round({280, y, 720, 66}, ui::theme.card, 12);
    ui::text(name, 298, y + 12, 19, ui::theme.text, 300, true);
    long long when = 0;
    if (shown[i].contains("lastPlayed") && shown[i]["lastPlayed"].is_number()) when = shown[i]["lastPlayed"].get<long long>() / 1000;
    if (when) {
      char text[64] = "";
      time_t t = static_cast<time_t>(when);
      if (tm* local = localtime(&t)) strftime(text, sizeof text, "Last played %Y-%m-%d %H:%M", local);
      ui::text(text, 298, y + 40, 13, ui::theme.muted, 300);
    }
    if (ui::button("p:" + id, {620, y + 14, 150, 38}, "Continue", {true, i == 0, false, 17, ""})) {
      attempt([this, id] { enter(js::call("openProfile", id)); });
      return;
    }
    if (ui::button("h:" + id, {782, y + 14, 90, 38}, "Hide", {true, false, false, 15, ""})) {
      attempt([this, id, name] {
        js::call("setHidden", id, true);
        changed();
        say(name + " is hidden. You can bring the profile back in Settings.");
      });
      return;
    }
    if (ui::button("x:" + id, {884, y + 14, 90, 38}, "Delete", {true, false, false, 15, ""}))
      sure("Delete the profile \"" + name + "\" with all its cards, pictures and progress? This cannot be undone.", [this, id] {
        js::call("deleteProfile", id);
        changed();
      });
  }
  y = std::max(y, 96);
  if (ui::button("new", {380, y + 6, 520, 44}, "Create profile", {true, true, false, 20, ""}))
    type("Name the profile", "", 30, [this](const std::string& name) { enter(js::call("createProfile", name)); });
  if (ui::button("guest", {380, y + 58, 520, 40}, "Play as guest")) {
    attempt([this] { enter(js::call("guest")); });
    return;
  }
  ui::centered("A guest game is thrown away when you leave, unless you save it as a profile.", {280, y + 102, 720, 24}, 14, ui::theme.muted);
#ifdef __ORBIS__
  // An app that ends itself shows as a crash on the PS4, so the console closes it.
  ui::text("Close with the PS button.", 30, 680, 15, ui::theme.muted);
#else
  if (ui::button("quit", {20, 660, 140, 40}, "Quit")) running = false;
#endif
  // Drawn last, so the cursor starts on a profile.
  if (ui::button("settings", {1130, 20, 130, 40}, "Settings")) show("settings");
}

static void applySettings(const json& s) { ui::setTheme(str(s, "color", "purple"), str(s, "mode") == "light"); }

void App::settings() {
  const int x = playing ? 204 : 240;
  heading("Settings");
  json now = query("settings");
  auto change = [this](json next) {
    attempt([&] {
      json saved = js::call("setSettings", next);
      changed();
      applySettings(saved);
    });
  };
  int y = 60;
  const bool light = str(now, "mode") == "light";
  if (ui::button("set:mode", {x, y, 250, 40}, std::string("Background: ") + (light ? "Light" : "Dark"), {true, false, true, 16, ""})) {
    json next = now;
    next["mode"] = light ? "dark" : "light";
    change(next);
  }
  std::string color = str(now, "color", "purple");
  if (ui::button("set:color", {x + 262, y, 250, 40}, "Colour: " + color, {true, false, true, 16, ""})) {
    pick("Colour", ui::COLORS, static_cast<int>(std::find(ui::COLORS.begin(), ui::COLORS.end(), color) - ui::COLORS.begin()), [this, now, change](int i) {
      json next = now;
      next["color"] = ui::COLORS[i];
      change(next);
    });
  }
  y += 52;
  if (ui::button("set:spin", {x, y, 250, 40}, std::string("Spin the prize wheels: ") + (flag(now, "animations") ? "Yes" : "No"), {true, false, true, 15, ""})) {
    json next = now;
    next["animations"] = !flag(now, "animations");
    change(next);
  }
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  if (ui::button("set:full", {x + 262, y, 250, 40}, std::string("Full screen: ") + (flag(now, "fullscreen") ? "Yes" : "No"), {true, false, true, 16, ""})) {
    json next = now;
    next["fullscreen"] = !flag(now, "fullscreen");
    change(next);
  }
#endif
  y += 62;
  if (playing) {
    ui::text("Menu order: press an entry to move it up.", x, y, 16, ui::theme.muted);
    y += 28;
    auto order = menu(state);
    for (size_t i = 0; i < order.size(); i++)
      if (ui::button(std::string("order:") + order[i].view, {x + static_cast<int>(i % 5) * 176, y + static_cast<int>(i / 5) * 40, 168, 34},
                     order[i].label, {i > 0, false, true, 15, ""})) {
        json names = json::array();
        for (const auto& e : order) names.push_back(e.view);
        std::swap(names[i], names[i - 1]);
        act("menuArrange", {{"order", names}});
        ui::focus(std::string("order:") + order[i].view);
        return;
      }
    y += 132;
  }
  ui::text("Hidden users", x, y, 18, ui::theme.text, 0, true);
  y += 30;
  int hidden = 0;
  for (const auto& p : query("profiles")) {
    if (!flag(p, "hidden")) continue;
    const std::string id = str(p, "id");
    const bool soft = flag(p, "blurred");
    if (y > 620) break;
    // A blurred name is not shown until asked for.
    ui::text(soft ? std::string("\xe2\x96\x88\xe2\x96\x88\xe2\x96\x88\xe2\x96\x88\xe2\x96\x88") : str(p, "name"), x, y + 10, 17, ui::theme.text, 220, true);
    if (ui::button("open:" + id, {x + 232, y, 100, 36}, "Open", {true, true, false, 15, ""})) {
      attempt([this, id] {
        if (playing) leave();
        enter(js::call("openProfile", id));
      });
      return;
    }
    if (ui::button("blur:" + id, {x + 342, y, 130, 36}, soft ? "Show name" : "Blur name", {true, false, false, 15, ""})) {
      attempt([&] { js::call("setBlurred", id, !soft); });
      changed();
      return;
    }
    if (ui::button("unhide:" + id, {x + 482, y, 110, 36}, "Unhide", {true, false, false, 15, ""})) {
      attempt([&] { js::call("setHidden", id, false); });
      changed();
      return;
    }
    y += 42;
    hidden++;
  }
  if (!hidden) ui::text("Nobody is hidden. Use Hide on the first screen.", x, y, 15, ui::theme.muted);
  ui::text(std::string("Offline Waifu Life ") + VERSION + " (native) · REE Open Source License 2.0", x, 660, 14, ui::theme.muted);
  ui::text("Your profiles are kept in " + files::data, x, 682, 14, ui::theme.muted, 900);
  if (ui::button("set:back", {1140, 660, 120, 40}, "Back", {true, true, false, 18, ""}) || back()) show(playing ? "swiper" : "start");
}

void App::draw() {
  ui::fill({0, 0, ui::W, ui::H}, ui::theme.bg);
  bool modal = !confirmText.empty() || ui::typing() || !pickOptions.empty();
  // While a question, a list or the keyboard is up, the screen behind it is not drawn,
  // so nothing on it can be pressed.
  ui::begin(in, view + (modal ? "?" + pickTitle + confirmText : ""));
  if (modal) {
    overlay();
  } else {
    const std::string now = view;
    if (now == "start") start();
    else if (now == "settings") settings();
    else if (now == "cards") cards();
    else if (now == "edit") edit();
    else if (now == "files") files();
    else if (now == "backup") backup();
    else if (now == "swiper") swiper();
    else if (now == "collection") collection();
    else if (now == "character") characterScreen();
    else if (now == "hotel") hotel();
    else if (now == "party") party();
    else if (now == "items") items();
    else if (now == "trader") trader();
    else if (now == "quests") quests();
    else if (now == "wheels") wheels();
    else if (now == "battle") battle();
    else if (now == "town") town();
    else if (now == "games") games();
    else if (now == "story") story();
    else if (now == "vn") vn();
    if (playing && view != "start") {
      // B on a main screen goes to the menu.
      if (in.back && back() && view == now && view == section(*this)) ui::focus("nav:" + view);
      sidebar();
      // While a game is being played the pad stays with it.
      if ((in.prev || in.next) && !(view == "games" && inMatch())) turn(in.next ? 1 : -1);
    }
  }
  if (!message.empty() && SDL_GetTicks() < messageUntil) {
    int lines = ui::textWidth(message, 16) / 900 + 1, h = 18 + lines * 22;
    int y = modal || view == "start" ? 4 : ui::H - h - 4;
    ui::box({280, y, 930, h}, ui::theme.notice, ui::theme.border, 10);
    ui::wrapped(message, 294, y + 10, 904, 16, ui::theme.text);
  }
  ui::end();
}

namespace {
void setFolders(const std::string& data, const std::string& base) {
  files::data = data;
  files::folders = {base + "/card-art", base + "/Downloads"};
  files::exports = base + "/Downloads";
}
}

namespace {

// ---- Where things are on each device, and what its buttons mean. ----

std::string setPaths() {
#if defined(__SWITCH__)
  std::string base = "sdmc:/switch/OfflineWaifuLife";
  setFolders(base + "/native-save", base);
  return "romfs:/";
#elif defined(__ORBIS__)
  std::string base = "/data/OfflineWaifuLife";
  setFolders(base + "/native-save", base);
  return "/app0/assets/";
#else
  const char* env = std::getenv("OWL_DATA");
  std::string home = std::getenv("HOME") ? std::getenv("HOME") : ".";
  std::string base = env ? env : home + "/.local/share/offline-waifu-life-native";
  setFolders(base, base);
  if (const char* assets = std::getenv("OWL_ASSETS")) return std::string(assets) + "/";
  char* here = SDL_GetBasePath();
  std::string assets = std::string(here ? here : "./") + "assets/";
  SDL_free(here);
  return assets;
#endif
}

enum class Button { None, Up, Down, Left, Right, Accept, Back, Prev, Next };

Button joyButton(int b) {
#if defined(__SWITCH__)
  switch (b) {
    case 0: return Button::Accept;
    case 1: return Button::Back;
    case 6: return Button::Prev;
    case 7: return Button::Next;
    case 12: case 16: return Button::Left;
    case 13: case 17: return Button::Up;
    case 14: case 18: return Button::Right;
    case 15: case 19: return Button::Down;
  }
#else
  switch (b) {
    case 0: return Button::Accept;
    case 1: return Button::Back;
    case 4: return Button::Prev;
    case 5: return Button::Next;
    case 13: return Button::Up;
    case 14: return Button::Down;
    case 15: return Button::Left;
    case 16: return Button::Right;
  }
#endif
  return Button::None;
}

void apply(ui::Input& in, Button b) {
  if (b == Button::Up) in.dy = -1;
  if (b == Button::Down) in.dy = 1;
  if (b == Button::Left) in.dx = -1;
  if (b == Button::Right) in.dx = 1;
  if (b == Button::Accept) in.accept = true;
  if (b == Button::Back) in.back = true;
  if (b == Button::Prev) in.prev = true;
  if (b == Button::Next) in.next = true;
}


}  // namespace

int main(int, char**) {
#ifdef __SWITCH__
  romfsInit();
#endif
  std::string assets = setPaths();
  SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
  files::makeDirs(files::data + "/profiles");
  for (const auto& dir : files::folders) files::makeDirs(dir);
  App app;
  app.logFile = fopen((files::data + "/owl-log.txt").c_str(), "w");
  app.note("start %s", VERSION);

  if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_JOYSTICK) != 0) {
    app.note("SDL: %s", SDL_GetError());
    return 1;
  }
  SDL_Window* window;
  SDL_Renderer* renderer;
#ifdef __ORBIS__
  window = SDL_CreateWindow("Offline Waifu Life", SDL_WINDOWPOS_UNDEFINED, SDL_WINDOWPOS_UNDEFINED, 1920, 1080, 0);
  renderer = window ? SDL_CreateSoftwareRenderer(SDL_GetWindowSurface(window)) : nullptr;
#else
  window = SDL_CreateWindow("Offline Waifu Life", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, ui::W, ui::H, SDL_WINDOW_SHOWN);
  renderer = window ? SDL_CreateRenderer(window, -1, SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC) : nullptr;
  if (window && !renderer) renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_SOFTWARE);
#endif
  if (!renderer) {
    app.note("no screen: %s", SDL_GetError());
    return 1;
  }
#ifdef __ORBIS__
  SDL_RenderSetScale(renderer, 1.5f, 1.5f);
#else
  SDL_RenderSetLogicalSize(renderer, ui::W, ui::H);
#endif
  if (!ui::init(renderer, assets)) {
    app.note("no fonts in %s", assets.c_str());
    return 1;
  }
  for (int i = 0; i < SDL_NumJoysticks(); i++) SDL_JoystickOpen(i);

  std::string fatal;
  try {
    js::start(assets + "rules.js", files::data + "/guest-tmp");
    js::call("init", files::data);
    app.defs = js::call("defs");
#if !defined(__SWITCH__) && !defined(__ORBIS__)
    if (!std::getenv("OWL_DATA") && std::getenv("HOME")) {
      const char* config = std::getenv("XDG_CONFIG_HOME");
      std::string root = config ? std::string(config) : std::string(std::getenv("HOME")) + "/.config";
      int brought = 0;
      for (const char* folder : {"/Offline Waifu Life", "/offline-waifu-life"}) {
        brought += files::adopt(root + folder);
        if (!files::exists(files::data + "/settings.json") && files::exists(root + folder + "/settings.json"))
          js::call("copySettings", root + folder + "/settings.json");
      }
      if (brought) app.say("Brought over " + std::to_string(brought) + " profiles. The originals are unchanged.");
    }
#endif
    // Colours chosen in an earlier native version.
    if (!files::exists(files::data + "/settings.json") && files::exists(files::data + "/theme.json"))
      js::call("copySettings", files::data + "/theme.json");
    applySettings(js::call("settings"));
  } catch (const std::exception& e) {
    fatal = e.what();
    app.note("start failed: %s", e.what());
    app.say(fatal);
  }
  Button heldButton = Button::None;
  Uint32 repeatAt = 0;
  int stickX = 0, stickY = 0;
  bool firstFrame = true;
  int redraw = 3;
  Uint32 drawnAt = 0;
  // A test can play the game from a script, one input a line.
  FILE* script = nullptr;
  if (const char* path = std::getenv("OWL_SCRIPT")) script = fopen(path, "r");

  while (app.running) {
#ifdef __SWITCH__
    if (!appletMainLoop()) break;
#endif
    ui::Input in;
    SDL_Event e;
    while (SDL_PollEvent(&e)) {
      redraw = 3; // anything that happens is shown
      Button b = Button::None;
      if (e.type == SDL_QUIT) app.running = false;
      else if (e.type == SDL_JOYDEVICEADDED) SDL_JoystickOpen(e.jdevice.which);
      else if (e.type == SDL_JOYBUTTONDOWN && e.jbutton.button == 2) in.alt = true; // X on the Switch, Square on the PS4
#ifdef __SWITCH__
      else if (e.type == SDL_JOYBUTTONDOWN && e.jbutton.button == 10) in.pause = true;
#elif defined(__ORBIS__)
      else if (e.type == SDL_JOYBUTTONDOWN && e.jbutton.button == 9) in.pause = true;
#else
      else if (e.type == SDL_JOYBUTTONDOWN && e.jbutton.button == 7) in.pause = true;
#endif
      else if (e.type == SDL_JOYBUTTONDOWN) b = joyButton(e.jbutton.button);
      else if (e.type == SDL_JOYBUTTONUP && joyButton(e.jbutton.button) == heldButton) heldButton = Button::None;
      else if (e.type == SDL_JOYHATMOTION) {
        b = e.jhat.value & SDL_HAT_UP ? Button::Up : e.jhat.value & SDL_HAT_DOWN ? Button::Down
            : e.jhat.value & SDL_HAT_LEFT ? Button::Left : e.jhat.value & SDL_HAT_RIGHT ? Button::Right : Button::None;
        if (b == Button::None) heldButton = Button::None;
      }
#ifndef __SWITCH__
      else if (e.type == SDL_JOYAXISMOTION && e.jaxis.axis < 2) {
        int dir = e.jaxis.value > 20000 ? 1 : e.jaxis.value < -20000 ? -1 : 0;
        int& was = e.jaxis.axis ? stickY : stickX;
        if (dir != was) {
          was = dir;
          if (dir) b = e.jaxis.axis ? (dir > 0 ? Button::Down : Button::Up) : (dir > 0 ? Button::Right : Button::Left);
          else heldButton = Button::None;
        }
      }
#endif
      else if (e.type == SDL_MOUSEBUTTONDOWN && e.button.which != SDL_TOUCH_MOUSEID) {
        in.tapped = true;
        in.x = e.button.x;
        in.y = e.button.y;
      } else if (e.type == SDL_FINGERDOWN) {
        in.tapped = true;
        in.x = static_cast<int>(e.tfinger.x * ui::W);
        in.y = static_cast<int>(e.tfinger.y * ui::H);
      } else if (e.type == SDL_TEXTINPUT && ui::typing()) {
        ui::typeChar(e.text.text);
      } else if (e.type == SDL_KEYDOWN) {
        SDL_Keycode k = e.key.keysym.sym;
        if (ui::typing() && k == SDLK_BACKSPACE) ui::eraseChar();
        else if (!ui::typing() && k == SDLK_SPACE) in.alt = true;
        else if (!ui::typing() && k == SDLK_p) in.pause = true;
        else b = k == SDLK_UP ? Button::Up : k == SDLK_DOWN ? Button::Down : k == SDLK_LEFT ? Button::Left : k == SDLK_RIGHT ? Button::Right
                 : k == SDLK_RETURN ? Button::Accept : k == SDLK_ESCAPE ? Button::Back : k == SDLK_PAGEUP ? Button::Prev
                 : k == SDLK_PAGEDOWN ? Button::Next : Button::None;
      }
      if (b != Button::None) {
        apply(in, b);
        app.note("button %d on %s", static_cast<int>(b), ui::focused().c_str());
        if (e.type != SDL_KEYDOWN && (b == Button::Up || b == Button::Down || b == Button::Left || b == Button::Right)) {
          heldButton = b;
          repeatAt = SDL_GetTicks() + 400;
        }
      }
    }
    if (heldButton != Button::None && SDL_GetTicks() >= repeatAt) {
      apply(in, heldButton);
      repeatAt = SDL_GetTicks() + 120;
    }
    if (script) {
      char line[128];
      std::string s = fgets(line, sizeof line, script) ? line : "quit";
      while (!s.empty() && (s.back() == '\n' || s.back() == '\r')) s.pop_back();
      if (s == "quit") app.running = false;
      else if (s.rfind("tap ", 0) == 0) {
        in.tapped = true;
        sscanf(s.c_str() + 4, "%d %d", &in.x, &in.y);
      } else if (s.rfind("type ", 0) == 0) {
        ui::typeChar(s.c_str() + 5);
      } else if (s.rfind("shot ", 0) == 0) {
        SDL_Surface* shot = SDL_CreateRGBSurfaceWithFormat(0, ui::W, ui::H, 32, SDL_PIXELFORMAT_ARGB8888);
        app.in = in;
        app.draw();
        SDL_RenderReadPixels(renderer, nullptr, SDL_PIXELFORMAT_ARGB8888, shot->pixels, shot->pitch);
        SDL_SaveBMP(shot, s.c_str() + 5);
        SDL_FreeSurface(shot);
      } else if (s == "where") {
        printf("view=%s focus=%s message=%s\n", app.view.c_str(), ui::focused().c_str(), app.message.c_str());
      } else {
        const char* names[] = {"", "up", "down", "left", "right", "a", "b", "l", "r"};
        if (s == "x") in.alt = true;
        if (s == "start") in.pause = true;
        for (int i = 1; i < 9; i++)
          if (s == names[i]) apply(in, static_cast<Button>(i));
      }
    }
    // Nothing is drawn while nothing changes, which spares the battery and the processor.
    if (in.dx || in.dy || in.alt || in.pause || in.accept || in.back || in.prev || in.next || in.tapped || ui::loading() || app.moving_things() || script) redraw = 3;
    if (redraw <= 0 && SDL_GetTicks() - drawnAt < 500) {
      SDL_Delay(10);
      continue;
    }
    redraw--;
    drawnAt = SDL_GetTicks();
    app.in = in;
    app.draw();
#ifdef __ORBIS__
    SDL_RenderPresent(renderer);
    SDL_UpdateWindowSurface(window);
    SDL_Delay(8);
#else
    SDL_RenderPresent(renderer);
#endif
    if (firstFrame) app.note("first picture shown"), firstFrame = false;
  }
  app.stackStop();
  app.note("quit");
  if (script) fclose(script);
  if (app.playing) app.leave();
  js::stop();
  if (app.logFile) fclose(app.logFile);
  SDL_Quit();
#ifdef __SWITCH__
  romfsExit();
#endif
  return 0;
}
