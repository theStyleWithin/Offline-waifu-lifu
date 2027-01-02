// Offline Waifu Life, native. One program for Linux, Windows, Switch and PS4.
#include <SDL.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <ctime>

#include "app.hpp"
#include "carts.hpp"
#include "i18n.hpp"
#include "pad.hpp"
#include "portable.hpp"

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
  if (ui::button("nav:settings", {10, 682, 164, 30}, "Settings", {true, view == "settings", true, 15, ""})) {
    if (view != "settings") settingsFrom = section(*this);
    show("settings");
  }
}

void App::turn(int by) {
  auto order = menu(state);
  for (size_t i = 0; i < order.size(); i++)
    if (section(*this) == order[i].view) {
      std::string to = order[(i + by + order.size()) % order.size()].view;
      show(to);
      ui::focus("nav:" + to);
      return;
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
    ui::text(name, 298, y + 12, 19, ui::theme.text, 225, true);
    long long when = 0;
    if (shown[i].contains("lastPlayed") && shown[i]["lastPlayed"].is_number()) when = shown[i]["lastPlayed"].get<long long>() / 1000;
    if (when) {
      char text[64] = "";
      time_t t = static_cast<time_t>(when);
      if (tm* local = localtime(&t)) strftime(text, sizeof text, "Last played %Y-%m-%d %H:%M", local);
      ui::text(text, 298, y + 40, 13, ui::theme.muted, 225);
    }
    if (ui::button("p:" + id, {534, y + 14, 134, 38}, "Continue", {true, i == 0, false, 17, ""})) {
      attempt([this, id] { enter(js::call("openProfile", id)); });
      return;
    }
    if (ui::button("hide:" + id, {674, y + 14, 74, 38}, "Hide", {true, false, false, 15, ""})) {
      attempt([this, id, name] {
        js::call("setHidden", id, true);
        changed();
        say(name + " is hidden. You can bring the profile back in Settings.");
      });
      return;
    }
    if (ui::button("away:" + id, {754, y + 14, 140, 38}, "Eject profile", {true, false, false, 15, ""}))
      sure("Eject the profile \"" + name + "\"? All of it, cards and pictures too, is saved to one file of yours and then leaves the game. Cartridge files are not inside it.\n" + std::string(KEEP_PUT), [this, id, name] {
        chooseFormat(*this, [this, id, name](bool zip) {
          attempt([&] {
            const std::string file = files::fresh(name, zip ? ".zip" : ".owlprofile");
            const bool kept = js::call("ejectProfile", id, file).get<int>() > 0;
            say("Ejected to " + file + ". Keep that file." + (kept ? "\nThe damaged save was kept beside it." : ""));
          });
          changed();
        });
      });
    if (ui::button("x:" + id, {900, y + 14, 76, 38}, "Delete", {true, false, false, 15, ""}))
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
  if (ui::button("bring", {390, 660, 250, 40}, "Bring back a profile"))
    return chooseFile("Bring back a profile", {".owlprofile", ".zip"}, [this](const std::string& file) {
      attempt([&] {
        const json name = js::call("bringBackProfile", file);
        changed();
        say("Brought back " + name.get<std::string>() + ".");
      });
    });
  if (ui::button("restore", {170, 660, 210, 40}, "Restore a backup"))
    return chooseFile("Restore a backup", {".json", ".zip"}, [this](const std::string& file) {
      type("Name the profile for this backup", "", 30, [this, file](const std::string& name) {
        enter(js::call("createProfile", name));
        const std::string made = str(profile, "id");
        if (attempt([&] { state = js::call("restore", file)["state"]; })) {
          changed();
          ui::forgetPictures();
          say("Backup restored.");
        } else {
          leave();
          attempt([&] { js::call("deleteProfile", made); });
          changed();
        }
      });
    });
#ifdef __ORBIS__
  // An app that ends itself shows as a crash on the PS4, so the console closes it.
  ui::text("Close with the PS button.", 30, 680, 15, ui::theme.muted);
#else
  if (ui::button("quit", {20, 660, 140, 40}, "Quit")) running = false;
#endif
  // Drawn last, so the cursor starts on a profile.
  if (ui::button("settings", {1130, 20, 130, 40}, "Settings")) show("settings");
}

// Steam's full screen interface (Game Mode on a Deck) has no use for a window.
static bool gameMode() {
  const char* v = std::getenv("SteamGamepadUI");
  return v && std::string(v) == "1";
}

static SDL_Window* window;

static void applySettings(const json& s) {
  ui::setTheme(str(s, "color", "purple"), str(s, "mode") == "light");
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  SDL_SetWindowFullscreen(window, flag(s, "fullscreen") || gameMode() ? SDL_WINDOW_FULLSCREEN_DESKTOP : 0);
#endif
}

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
  if (ui::button("set:full", {x + 262, y, 250, 40}, std::string("Full screen: ") + (flag(now, "fullscreen") || gameMode() ? "Yes" : "No"), {!gameMode(), false, true, 16, ""})) {
    json next = now;
    next["fullscreen"] = !flag(now, "fullscreen");
    change(next);
  }
#endif
  std::vector<std::string> codes, names;
  std::string language;
  for (const auto& [code, name] : i18n::languages()) {
    codes.push_back(code), names.push_back(name);
    if (code == i18n::current()) language = name;
  }
  if (ui::button("set:lang", {x + 524, y - 52, 300, 40}, "Language: " + language, {true, false, true, 16, ""}))
    pick("Language", names, static_cast<int>(std::find(names.begin(), names.end(), language) - names.begin()), [codes](int i) {
      if (i >= 0 && i < static_cast<int>(codes.size())) i18n::choose(codes[i]);
    });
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
  if (ui::button("set:back", {1140, 660, 120, 40}, "Back", {true, true, false, 18, ""}) || back()) show(playing ? settingsFrom : "start");
}

void App::draw() {
  if (namesStale) {
    const json& profiles = query("profiles");
    i18n::forget();
    i18n::protect(state);
    i18n::protect(profiles);
    namesStale = false;
  }
  ui::fill({0, 0, ui::W, ui::H}, ui::theme.bg);
  bool modal = !confirmText.empty() || ui::typing() || !pickOptions.empty();
  // While a question, a list or the keyboard is up, the screen behind it is not drawn,
  // so nothing on it can be pressed.
  ui::begin(in, view + (modal ? "?" + pickTitle + confirmText : ""));
  if (!modal && !returnFocus.empty()) {
    ui::focus(returnFocus);
    returnFocus.clear();
  }
  // A visual novel has the whole screen to itself.
  const bool immersed = view == "vn" && vnPlaying();
  if (modal) {
    overlay();
  } else {
    const std::string now = view;
    backUsed = false;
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
    if (playing && view != "start" && !immersed && !vnPlaying()) {
      // B on a main screen goes to the menu.
      if (!backUsed && back() && view == now && view == section(*this)) ui::focus("nav:" + view);
      sidebar();
      // While a game is being played the pad stays with it.
      // Turning the page must not throw away a card that has not been saved.
      const bool onCard = view == "edit" || (view == "files" && fileFrom == "edit");
      if (in.prev || in.next) {
        if (onCard && (draft != draftOpened || !draftPicture.empty()))
          say("This card is not saved. Save it, or press " + std::string(pad::name(pad::Button::Back)) + " to leave it, before changing page.");
        else if (!(view == "games" && inMatch()))
          turn(in.next ? 1 : -1);
      }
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

// Where the player can find what they take out of the game. Files are still looked for in the
// game's own Downloads, where earlier copies wrote them.
void exportTo(const std::string& dir) {
  files::exports = dir;
  files::folders.push_back(dir);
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
#ifdef _WIN32
  const char* env = std::getenv("OWL_DATA");
  char* here = SDL_GetBasePath();
  std::string beside = here ? here : "./";
  SDL_free(here);
  std::replace(beside.begin(), beside.end(), '\\', '/');
#ifdef OWL_PORTABLE
  // The portable build keeps its saves beside the .exe.
  std::string base = env ? env : beside + "OfflineWaifuLife-native-data";
#else
  std::string appdata = std::getenv("APPDATA") ? std::getenv("APPDATA") : ".";
  std::string base = env ? env : appdata + "/offline-waifu-life-native";
#endif
  std::replace(base.begin(), base.end(), '\\', '/');
  setFolders(base, base);
  if (!env) {
#ifdef OWL_PORTABLE
    exportTo(beside + "OfflineWaifuLife-files");
#else
    const std::string documents = files::documents();
    if (!documents.empty()) exportTo(documents + "/Offline Waifu Life");
#endif
  }
  if (const char* assets = std::getenv("OWL_ASSETS")) return std::string(assets) + "/";
#ifdef OWL_PORTABLE
  files::makeDirs(base);
  unpackAssets(base + "/assets/"); // if this fails, the missing fonts are reported below
  return base + "/assets/";
#else
  return beside + "assets/";
#endif
#else
  const char* env = std::getenv("OWL_DATA");
  std::string home = std::getenv("HOME") ? std::getenv("HOME") : ".";
  std::string base = env ? env : home + "/.local/share/offline-waifu-life-native";
  setFolders(base, base);
  const std::string documents = env ? "" : files::documents();
  if (!documents.empty()) exportTo(documents + "/Offline Waifu Life");
  if (const char* assets = std::getenv("OWL_ASSETS")) return std::string(assets) + "/";
  char* here = SDL_GetBasePath();
  std::string assets = std::string(here ? here : "./") + "assets/";
  SDL_free(here);
  return assets;
#endif
#endif
}

using pad::Button;

void apply(ui::Input& in, Button b) {
  if (b == Button::Up) in.dy = -1;
  if (b == Button::Down) in.dy = 1;
  if (b == Button::Left) in.dx = -1;
  if (b == Button::Right) in.dx = 1;
  if (b == Button::Accept) in.accept = true;
  if (b == Button::Back) in.back = true;
  if (b == Button::Alt) in.alt = true;
  if (b == Button::Extra) in.extra = true;
  if (b == Button::Start) in.pause = true;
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
#if !defined(__SWITCH__) && !defined(__ORBIS__) && !defined(_WIN32)
  files::addPlayerFolders(); // after makeDirs: nothing is created in these
#endif
  App app;
  app.logFile = fopen((files::data + "/owl-log.txt").c_str(), "w");
  app.note("start %s", VERSION);

  // A Nintendo pad on PC confirms with the button marked A, as it does on the Switch.
  SDL_SetHint("SDL_GAMECONTROLLER_USE_BUTTON_LABELS", "1");
  if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_JOYSTICK) != 0) {
    app.note("SDL: %s", SDL_GetError());
    return 1;
  }
  SDL_Renderer* renderer;
#ifdef __ORBIS__
  window = SDL_CreateWindow("Offline Waifu Life", SDL_WINDOWPOS_UNDEFINED, SDL_WINDOWPOS_UNDEFINED, 1920, 1080, 0);
  renderer = window ? SDL_CreateSoftwareRenderer(SDL_GetWindowSurface(window)) : nullptr;
#else
  window = SDL_CreateWindow("Offline Waifu Life", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, ui::W, ui::H, SDL_WINDOW_SHOWN | SDL_WINDOW_RESIZABLE);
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
  ui::playerFont(files::data + "/font.ttf");
  i18n::init(assets, files::data);
  pad::init();

  std::string fatal;
  try {
    js::start(assets + "rules.js", files::data + "/guest-tmp");
    js::call("init", files::data);
    app.defs = js::call("defs");
#if !defined(__SWITCH__) && !defined(__ORBIS__)
    if (!std::getenv("OWL_DATA")) {
      std::vector<std::string> old; // where the desktop game kept its saves
#ifdef _WIN32
#ifdef OWL_PORTABLE
      old.push_back(files::data.substr(0, files::data.rfind('/')) + "/OfflineWaifuLife-data");
#endif
      if (const char* appdata = std::getenv("APPDATA"))
        for (const char* folder : {"/Offline Waifu Life", "/offline-waifu-life"}) old.push_back(appdata + std::string(folder));
#else
      if (const char* home = std::getenv("HOME")) {
        const char* config = std::getenv("XDG_CONFIG_HOME");
        std::string root = config ? std::string(config) : std::string(home) + "/.config";
        for (const char* folder : {"/Offline Waifu Life", "/offline-waifu-life"}) old.push_back(root + folder);
      }
#endif
      int brought = 0;
      for (const auto& folder : old) {
        brought += files::adopt(folder);
        if (!files::exists(files::data + "/settings.json") && files::exists(folder + "/settings.json"))
          js::call("copySettings", folder + "/settings.json");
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
  std::vector<Button> down; // directions still pressed, newest last
  Uint32 repeatAt = 0;
  bool firstFrame = true;
  bool keysTyped = false; // the name is being typed on a real keyboard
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
      // Anything that happens is shown, but a resting stick's wobble is nothing: a real push lands in `in` below.
      if (e.type != SDL_CONTROLLERAXISMOTION && e.type != SDL_JOYAXISMOTION) redraw = 3;
      Button released = Button::None;
      Button b = pad::event(e, released);
      // A centred hat lets go of every direction.
      if (e.type == SDL_JOYDEVICEREMOVED || (released != Button::None && e.type == SDL_JOYHATMOTION)) {
        down.clear();
        heldButton = Button::None;
      } else if (released != Button::None) {
        down.erase(std::remove(down.begin(), down.end(), released), down.end());
        if (released == heldButton) { // go back to one still held
          heldButton = down.empty() ? Button::None : down.back();
          repeatAt = SDL_GetTicks() + 400;
        }
      }
      if (e.type == SDL_QUIT) app.running = false;
      // An overlay or another window has the player's eyes: the blocks wait.
      else if (e.type == SDL_WINDOWEVENT && e.window.event == SDL_WINDOWEVENT_FOCUS_LOST) app.stackPaused = true;
      else if (e.type == SDL_MOUSEBUTTONDOWN && e.button.which != SDL_TOUCH_MOUSEID) {
        // The on-screen names stay as they are: a Steam Deck trackpad is a mouse too.
        in.tapped = true;
        in.x = e.button.x;
        in.y = e.button.y;
      } else if (e.type == SDL_FINGERDOWN) {
        in.tapped = true;
        in.x = static_cast<int>(e.tfinger.x * ui::W);
        in.y = static_cast<int>(e.tfinger.y * ui::H);
      } else if (e.type == SDL_TEXTINPUT && ui::typing()) {
        ui::typeChar(e.text.text);
        keysTyped = true;
      } else if (e.type == SDL_KEYDOWN) {
        SDL_Keycode k = e.key.keysym.sym;
        pad::usingKeyboard();
        // A key held down does not press the same action again.
        const bool again = e.key.repeat && k != SDLK_UP && k != SDLK_DOWN && k != SDLK_LEFT && k != SDLK_RIGHT && k != SDLK_BACKSPACE;
        if (again) {
        } else if (ui::typing() && k == SDLK_BACKSPACE) ui::eraseChar(), keysTyped = true;
        else if (ui::typing() && keysTyped && (k == SDLK_RETURN || k == SDLK_KP_ENTER)) in.pause = true; // OK
        else if (!ui::typing() && k == SDLK_SPACE) in.alt = true;
        else if (!ui::typing() && k == SDLK_p) in.pause = true;
        else if (!ui::typing() && k == SDLK_TAB) in.extra = true;
        else b = k == SDLK_UP ? Button::Up : k == SDLK_DOWN ? Button::Down : k == SDLK_LEFT ? Button::Left : k == SDLK_RIGHT ? Button::Right
                 : k == SDLK_RETURN ? Button::Accept : k == SDLK_ESCAPE ? Button::Back : k == SDLK_PAGEUP ? Button::Prev
                 : k == SDLK_PAGEDOWN ? Button::Next : Button::None;
      }
      if (b != Button::None) {
        // After moving round the drawn keyboard, Enter presses the key chosen there.
        if (b == Button::Up || b == Button::Down || b == Button::Left || b == Button::Right) keysTyped = false;
        apply(in, b);
        app.note("button %d on %s", static_cast<int>(b), ui::focused().c_str());
        if (e.type != SDL_KEYDOWN && (b == Button::Up || b == Button::Down || b == Button::Left || b == Button::Right)) {
          down.erase(std::remove(down.begin(), down.end(), b), down.end());
          down.push_back(b);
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
        keysTyped = true;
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
        if (s == "y") in.extra = true;
        for (int i = 1; i < 9; i++)
          if (s == names[i]) apply(in, static_cast<Button>(i));
      }
    }
    // Enter confirms only straight after typing: Steam's desktop layout sends it for pad A.
    if (!ui::typing() || in.tapped) keysTyped = false;
    // Nothing is drawn while nothing changes, which spares the battery and the processor.
    if (in.dx || in.dy || in.extra || in.alt || in.pause || in.accept || in.back || in.prev || in.next || in.tapped || ui::loading() || app.moving_things() || script) redraw = 3;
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
  app.vnStop();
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
