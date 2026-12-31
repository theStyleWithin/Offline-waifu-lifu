// Offline Waifu Life, native. One program for PC, Switch and PS4.
#include <SDL.h>

#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <stdexcept>

#include "game.hpp"
#include "ui.hpp"

#ifdef __SWITCH__
#include <switch.h>
#endif
#ifdef __ORBIS__
#include <orbis/Sysmodule.h>
#endif

namespace {

const char* VERSION = "0.3";

// What was done, written as it happens, so that a problem can be traced afterwards.
FILE* logFile = nullptr;
void note(const char* format, ...) {
  if (!logFile) return;
  va_list args;
  va_start(args, format);
  fprintf(logFile, "%u ", SDL_GetTicks());
  vfprintf(logFile, format, args);
  fputc('\n', logFile);
  fflush(logFile);
  va_end(args);
}

enum class Screen { Profiles, Cards, Edit, Pictures, CardFiles, Swiper, Collection, Character, Town, FreeBuild };

// The desktop game's side menu. What is not built here yet is shown, greyed.
struct Entry { const char* label; bool here; Screen screen; };
const Entry MENU[] = {{"Swiper", true, Screen::Swiper}, {"My Party", false, Screen::Swiper}, {"Collection", true, Screen::Collection},
                      {"Items", false, Screen::Swiper}, {"Trader", false, Screen::Swiper}, {"Town", true, Screen::Town},
                      {"Story", false, Screen::Swiper}, {"Visual Novel", false, Screen::Swiper}, {"Hotel", false, Screen::Swiper},
                      {"Games", false, Screen::Swiper}, {"Battle", false, Screen::Swiper}, {"Quests", false, Screen::Swiper},
                      {"Prize Wheels", false, Screen::Swiper}, {"Card Maker", true, Screen::Cards}, {"Backup", false, Screen::Swiper}};

// What can be painted in Free Build, with the farm's own things first.
struct Brush { const char* id; const char* name; const char* icon; };
const Brush TOWN_BRUSHES[] = {{"", "Look", "look"}, {"-", "Eraser", "eraser"}, {"hall", "Town Hall", "hall"}, {"house", "House", "house"},
    {"farm", "Farm", "farm"}, {"workshop", "Workshop", "workshop"}, {"school", "School", "school"}, {"tower", "Watchtower", "tower"},
    {"cafe", "Cafe", "cafe"}, {"park", "Park", "park"}, {"bakery", "Bakery", "bakery"}, {"gym", "Gym", "gym"}, {"grove", "Grove", "grove"},
    {"road", "Road", ""}, {"rock", "Rocks", "rock"}, {"rv", "RV", "rv"}, {"cottage", "Forest Cottage", "cottage"},
    {"american", "American House", "american"}, {"japanese", "Japanese House", "japanese"}, {"mansion", "Mansion", "mansion"},
    {"castle", "Castle", "castle"}};
const Brush FARM_BRUSHES[] = {{"", "Look", "look"}, {"-", "Eraser", "eraser"}, {"field", "Empty field", "field"},
    {"field:lemon", "Lemons", "lemon"}, {"field:strawberry", "Strawberries", "strawberry"}, {"field:chili", "Chilies", "chili"},
    {"field:watermelon", "Watermelons", "watermelon"}, {"field:avocado", "Avocados", "avocado"}, {"barn", "Barn", "barn"},
    {"road", "Road", ""}, {"rv", "RV", "rv"}, {"cottage", "Forest Cottage", "cottage"}, {"american", "American House", "american"},
    {"japanese", "Japanese House", "japanese"}, {"mansion", "Mansion", "mansion"}, {"castle", "Castle", "castle"}};

Screen section(Screen s) {
  return s == Screen::FreeBuild ? Screen::Town : s == Screen::Edit || s == Screen::Pictures || s == Screen::CardFiles ? Screen::Cards : s == Screen::Character ? Screen::Collection : s;
}

unsigned rarityColor(const json& card) {
  for (const auto& r : game::RARITIES)
    if (card.value("rarity", "") == r.name) return r.color;
  return 0x9aa3ad;
}

struct App {
  game::Game g;
  Screen screen = Screen::Profiles;
  ui::Input in;
  std::string message, confirm, chosen, wantFocus;
  std::function<void()> confirmed;
  Uint32 messageUntil = 0;
  int page = 0, plot = -1;
  json draft;
  std::string draftPicture;
  std::function<void(const std::string&)> typedDone;
  bool running = true;

  void say(const std::string& m) {
    message = m;
    messageUntil = SDL_GetTicks() + 5000;
  }
  void attempt(const std::function<void()>& f) {
    try {
      f();
    } catch (const std::exception& e) {
      say(e.what());
      note("refused: %s", e.what());
    }
  }
  void go(Screen s) {
    screen = s;
    page = 0;
    message.clear();
    note("screen %d", static_cast<int>(s));
  }
  void sure(const std::string& question, std::function<void()> then) {
    confirm = question;
    confirmed = std::move(then);
  }
  void type(const std::string& title, const std::string& start, int limit, std::function<void(const std::string&)> done) {
    typedDone = std::move(done);
    ui::ask(title, start, limit);
  }

  std::string color = "purple";
  bool light = false;

  void saveTheme() {
    ui::setTheme(color, light);
    attempt([this] { game::writeFile(game::paths.data + "/theme.json", json{{"color", color}, {"mode", light ? "light" : "dark"}}.dump()); });
  }
  void loadTheme(const std::string& file) {
    try {
      json t = json::parse(game::readFile(file));
      color = t.value("color", color);
      light = t.value("mode", "dark") == "light";
    } catch (const std::exception&) {
    }
    ui::setTheme(color, light);
  }

  bool backPressed() const { return in.back && confirm.empty() && !ui::typing(); }

  void heading(const std::string& title) { ui::text(title, 208, 22, 28, ui::theme.text, 1000, true); }

  // A screen inside another has a way back; B does the same.
  bool subHeading(const std::string& title) {
    heading(title);
    return ui::button("back", {1150, 18, 110, 40}, "Back") || backPressed();
  }

  void pager(int total, int perPage) {
    int pages = std::max(1, (total + perPage - 1) / perPage);
    page = std::max(0, std::min(page, pages - 1));
    if (pages < 2) return;
    if (ui::button("prev", {610, 670, 100, 40}, "Previous", {page > 0})) page--;
    ui::centered(std::to_string(page + 1) + " / " + std::to_string(pages), {720, 670, 90, 40}, 18, ui::theme.muted);
    if (ui::button("next", {820, 670, 100, 40}, "Next", {page < pages - 1})) page++;
  }

  void sidebar() {
    ui::fill({0, 0, 184, ui::H}, ui::theme.panel);
    ui::text("Offline", 12, 10, 20, ui::theme.accentInk, 0, true);
    ui::text("Waifu Life", 12, 33, 20, ui::theme.accentInk, 0, true);
    int y = 64;
    for (const auto& e : MENU) {
      bool active = e.here && section(screen) == e.screen;
      if (ui::button(std::string("nav:") + e.label, {12, y, 160, 31}, e.label, {e.here, active, true, 16, ""})) return open(e.screen);
      y += 35;
    }
    ui::text(g.name, 12, 588, 15, ui::theme.muted, 160);
    ui::text(std::to_string(g.state.value("gold", 0)) + " gold", 12, 606, 15, ui::theme.gold, 160);
    if (ui::button("nav:save", {12, 626, 160, 28}, "Save game", {true, false, true, 15, ""}))
      attempt([this] {
        g.save();
        say("Saved.");
      });
    if (ui::button("nav:switch", {12, 657, 160, 28}, "Switch profile", {true, false, true, 15, ""})) return go(Screen::Profiles);
    if (ui::button("nav:theme", {12, 688, 160, 28}, "Settings", {true, false, true, 15, ""})) settingsOpen = true;
  }

  bool settingsOpen = false;
  void settings() {
    ui::box({340, 180, 600, 340}, ui::theme.panel, ui::theme.border, 14);
    ui::text("Settings", 370, 204, 28, ui::theme.text, 0, true);
    std::string shown = color;
    shown[0] = static_cast<char>(toupper(shown[0]));
    if (ui::button("color", {370, 270, 540, 48}, "Colour:  " + shown)) {
      auto at = std::find(ui::COLORS.begin(), ui::COLORS.end(), color);
      color = ui::COLORS[at == ui::COLORS.end() ? 0 : (at - ui::COLORS.begin() + 1) % ui::COLORS.size()];
      saveTheme();
    }
    if (ui::button("mode", {370, 330, 540, 48}, std::string("Mode:  ") + (light ? "Light" : "Dark"))) {
      light = !light;
      saveTheme();
    }
    ui::text(std::string("Native ") + VERSION, 370, 402, 16, ui::theme.muted);
    if (ui::button("done", {370, 440, 540, 48}, "Done", {true, true, false, 20, ""}) || in.back) settingsOpen = false;
  }

  void open(Screen s) {
    go(s);
    if (s == Screen::Town) {
      plot = -1;
      attempt([this] { g.found(); });
    }
  }

  // L and R go through the menu, as in the desktop game.
  void turn(int by) {
    static const Screen order[] = {Screen::Swiper, Screen::Collection, Screen::Town, Screen::Cards};
    for (int i = 0; i < 4; i++)
      if (order[i] == section(screen)) return open(order[(i + by + 4) % 4]);
  }

  void cardFace(SDL_Rect r, const json& card, const std::string& title, const std::string& under, int imageHeight) {
    ui::round(r, ui::rgb(rarityColor(card)), 14);
    ui::round({r.x + 3, r.y + 3, r.w - 6, r.h - 6}, ui::theme.card, 11);
    ui::picture(g.artPath(card.value("art", "")), {r.x + 3, r.y + 3, r.w - 6, imageHeight}, true);
    ui::text(title, r.x + 12, r.y + imageHeight + 10, 17, ui::theme.text, r.w - 24, true);
    size_t cut = under.find('\n');
    ui::text(under.substr(0, cut), r.x + 12, r.y + imageHeight + 32, 13, ui::theme.muted, r.w - 24);
    if (cut != std::string::npos) ui::text(under.substr(cut + 1), r.x + 12, r.y + imageHeight + 49, 13, ui::theme.muted, r.w - 24);
  }

  static std::string traits(const json& c) {
    return c.value("rarity", "") + " · " + c.value("element", "") + "\n" + c.value("trait", "") + " · " + c.value("nature", "");
  }

  bool tile(const std::string& id, int k, int top, const json& card, const std::string& title) {
    SDL_Rect r{208 + (k % 5) * 212, top + (k / 5) * 292, 198, 280};
    bool hit = ui::area(id, r);
    if (ui::focused() == id) ui::round({r.x - 4, r.y - 4, r.w + 8, r.h + 8}, ui::rgb(0xffd978), 17);
    cardFace(r, card, title, traits(card), 214);
    return hit;
  }

  void profiles() {
    ui::text("Who is playing?", 380, 56, 28, ui::theme.text, 0, true);
    auto list = game::profiles();
    pager(static_cast<int>(list.size()), 5);
    int y = 112;
    for (int i = page * 5; i < static_cast<int>(list.size()) && i < page * 5 + 5; i++, y += 76) {
      const game::Profile p = list[i];
      ui::round({380, y, 520, 64}, ui::theme.card, 12);
      ui::text(p.name, 396, y + 22, 19, ui::theme.text, 220, true);
      if (ui::button("p:" + p.id, {624, y + 13, 170, 38}, "Continue", {true, true, false, 18, ""})) {
        g.open(p);
        ui::forgetPictures();
        open(Screen::Swiper);
        if (!g.notice.empty()) say(g.notice);
        return;
      }
      if (ui::button("x:" + p.id, {804, y + 13, 84, 38}, "Delete", {true, false, false, 15, ""}))
        sure("Delete " + p.name + " and everything in it?", [p] { game::deleteProfile(p.id); });
    }
    if (ui::button("new", {380, y + 8, 520, 46}, "Create profile", {true, true, false, 20, ""}))
      type("Name the profile", "", 30, [](const std::string& name) { game::createProfile(name); });
#ifdef __ORBIS__
    // An app that ends itself shows as a crash on the PS4, so the console closes it.
    ui::text("Close with the PS button.", 380, y + 70, 16, ui::theme.muted);
#else
    if (ui::button("quit", {380, y + 66, 140, 38}, "Quit")) running = false;
#endif
    // Drawn last, so the cursor starts on a profile.
    if (ui::button("settings", {1130, 20, 130, 40}, "Settings")) settingsOpen = true;
  }

  void cards() {
    heading("Card Maker");
    if (ui::button("add", {208, 70, 180, 40}, "Create card", {true, true, false, 18, ""})) {
      draft = {{"name", ""}, {"rarity", "Common"}, {"element", "None"}, {"trait", "Strong"}, {"nature", "Bashful"}};
      draftPicture.clear();
      return go(Screen::Edit);
    }
    if (ui::button("export", {398, 70, 180, 40}, "Export all cards")) attempt([this] { say("Saved as " + g.exportCards()); });
    if (ui::button("import", {588, 70, 180, 40}, "Import cards")) return go(Screen::CardFiles);
    auto& list = g.state["cards"];
    if (list.empty()) ui::text("No cards yet. Make one, or import a card file.", 208, 140, 18, ui::theme.muted);
    for (int i = page * 5; i < static_cast<int>(list.size()) && i < page * 5 + 5; i++) {
      std::string id = list[i].value("id", "");
      if (tile("c:" + id, i - page * 5, 130, list[i], list[i].value("name", ""))) {
        draft = *g.card(id);
        draftPicture.clear();
        return go(Screen::Edit);
      }
    }
    pager(static_cast<int>(list.size()), 5);
  }

  void cycle(const char* key, const char* label, const std::vector<std::string>& values, int y) {
    std::string value = draft.value(key, values[0]);
    ui::text(label, 560, y + 11, 18, ui::theme.text);
    if (ui::button(key, {680, y, 420, 40}, value, {true, false, true, 18, ""})) {
      auto at = std::find(values.begin(), values.end(), value);
      draft[key] = values[at == values.end() ? 0 : (at - values.begin() + 1) % values.size()];
    }
  }

  void edit() {
    bool editing = !draft.value("id", "").empty();
    if (subHeading(editing ? "Edit card" : "New card")) return go(Screen::Cards);
    SDL_Rect art{208, 80, 320, 427};
    ui::box(art, ui::theme.card, ui::theme.border, 14, 2);
    SDL_Rect inside{art.x + 3, art.y + 3, art.w - 6, art.h - 6};
    if (!draftPicture.empty()) ui::picture(draftPicture, inside, true);
    else if (editing) ui::picture(g.artPath(draft.value("art", "")), inside, true);
    else ui::centered("No picture yet", art, 18, ui::theme.muted);
    if (ui::button("pic", {208, 520, 320, 40}, "Choose picture")) return go(Screen::Pictures);
    std::string name = draft.value("name", "");
    ui::text("Name", 560, 91, 18, ui::theme.text);
    if (ui::button("name", {680, 80, 420, 40}, name.empty() ? "(press to type)" : name, {true, false, true, 18, ""}))
      type("Name this card", name, 60, [this](const std::string& v) { draft["name"] = v; });
    std::vector<std::string> rarities;
    for (const auto& r : game::RARITIES) rarities.push_back(r.name);
    cycle("rarity", "Rarity", rarities, 130);
    cycle("element", "Element", game::ELEMENTS, 180);
    cycle("trait", "Trait", game::TRAITS, 230);
    cycle("nature", "Nature", game::NATURES, 280);
    if (ui::button("save", {680, 340, 420, 44}, editing ? "Save card" : "Create card", {true, true, false, 20, ""}))
      attempt([this] {
        g.saveCard(draft, draftPicture);
        go(Screen::Cards);
      });
    if (editing && ui::button("delete", {680, 400, 420, 40}, "Delete card")) {
      std::string id = draft.value("id", "");
      sure("Delete this card and every character from it?", [this, id] {
        g.deleteCard(id);
        go(Screen::Cards);
      });
    }
  }

  void pictures() {
    if (subHeading("Choose a picture")) return go(Screen::Edit);
    auto files = game::listFiles({".png", ".jpg", ".jpeg", ".gif"});
    pager(static_cast<int>(files.size()), 10);
    if (files.empty()) {
      ui::text("No pictures found. Put PNG or JPG files in:", 208, 90, 18, ui::theme.muted);
      ui::text(game::paths.pictures.front(), 208, 120, 18, ui::theme.gold);
    }
    for (int i = page * 10; i < static_cast<int>(files.size()) && i < page * 10 + 10; i++) {
      int k = i - page * 10;
      SDL_Rect r{208 + (k % 5) * 212, 74 + (k / 5) * 294, 198, 282};
      std::string id = "f:" + files[i];
      bool hit = ui::area(id, r);
      if (ui::focused() == id) ui::round({r.x - 4, r.y - 4, r.w + 8, r.h + 8}, ui::rgb(0xffd978), 17);
      ui::box(r, ui::theme.card, ui::theme.border, 14, 2);
      ui::picture(files[i], {r.x + 3, r.y + 3, r.w - 6, 246}, true);
      ui::text(game::baseName(files[i]), r.x + 10, r.y + 258, 14, ui::theme.text, r.w - 20);
      if (hit) {
        draftPicture = files[i];
        return go(Screen::Edit);
      }
    }
  }

  void cardFiles() {
    if (subHeading("Import cards")) return go(Screen::Cards);
    auto files = game::listFiles({".owlcards"});
    pager(static_cast<int>(files.size()), 8);
    if (files.empty()) ui::text("No .owlcards files in the card-art or Downloads folders.", 208, 90, 18, ui::theme.muted);
    for (int i = page * 8; i < static_cast<int>(files.size()) && i < page * 8 + 8; i++)
      if (ui::button("o:" + files[i], {208, 80 + (i - page * 8) * 56, 700, 44}, game::baseName(files[i]), {true, false, true, 18, ""})) {
        std::string file = files[i];
        attempt([this, file] {
          int skipped = 0, added = g.importCards(file, skipped);
          go(Screen::Cards);
          say("Added " + std::to_string(added) + " cards, " + std::to_string(skipped) + " were here already.");
        });
        return;
      }
  }

  void swiper() {
    heading("Swiper");
    if (g.state["cards"].empty()) {
      ui::text("Make some cards in Card Maker first.", 208, 80, 18, ui::theme.muted);
      return;
    }
    json met = g.state["encounter"];
    if (!met.is_object()) {
      attempt([this] { g.draw(); });
      return;
    }
    json* card = g.card(met.value("cardId", ""));
    if (!card) {
      g.state["encounter"] = nullptr;
      return;
    }
    const int middle = 724;
    cardFace({middle - 170, 56, 340, 530}, *card, card->value("name", "?") + " #" + std::to_string(met.value("serial", 1)), traits(*card), 452);
    if (ui::button("prior", {middle - 228, 290, 44, 56}, "\xe2\x97\x80", {!g.state["behind"].empty()})) return attempt([this] { g.back(); });
    if (ui::button("after", {middle + 184, 290, 44, 56}, "\xe2\x96\xb6", {!g.state["ahead"].empty()})) return attempt([this] { g.skip(); });
    if (ui::button("pass", {middle - 250, 608, 115, 42}, "Discard")) return attempt([this] { g.resolve("discard"); });
    if (ui::button("sell", {middle - 125, 608, 150, 42}, "Sell for " + std::to_string(g.sellPrice(*card))))
      return attempt([this] { g.resolve("sell"); });
    if (ui::button("skip", {middle + 35, 608, 95, 42}, "Skip")) return attempt([this] { g.skip(); });
    if (ui::button("keep", {middle + 140, 608, 110, 42}, "\xe2\x99\xa5 Keep", {true, true, false, 18, ""}))
      return attempt([this] { g.resolve("keep"); });
  }

  void collection() {
    heading("Collection");
    auto& list = g.state["characters"];
    pager(static_cast<int>(list.size()), 10);
    if (list.empty()) ui::text("Nobody yet. Keep someone in the Swiper.", 208, 80, 18, ui::theme.muted);
    for (int i = page * 10; i < static_cast<int>(list.size()) && i < page * 10 + 10; i++) {
      std::string id = list[i].value("id", "");
      json* card = g.card(list[i].value("cardId", ""));
      if (!card) continue;
      if (tile("h:" + id, i - page * 10, 70, *card,
               card->value("name", "?") + " #" + std::to_string(list[i].value("serial", 1)) + " · Lv." + std::to_string(list[i].value("level", 1)))) {
        chosen = id;
        return go(Screen::Character);
      }
    }
  }

  void meter(const std::string& label, int value, int most, int y) {
    ui::text(label + " " + std::to_string(value) + "/" + std::to_string(most), 516, y, 14, ui::theme.muted);
    ui::round({516, y + 20, 320, 8}, ui::theme.line, 4);
    if (value > 0) ui::round({516, y + 20, std::max(8, 320 * std::min(value, most) / most), 8}, ui::theme.accent, 4);
  }

  void statBox(int x, int y, int w, const std::string& value, const std::string& label) {
    ui::round({x, y, w, 52}, ui::theme.card, 10);
    ui::centered(value, {x, y + 4, w, 26}, 17, ui::theme.text, true);
    ui::centered(label, {x, y + 28, w, 20}, 13, ui::theme.muted);
  }

  void character() {
    json* ch = g.character(chosen);
    json* card = ch ? g.card(ch->value("cardId", "")) : nullptr;
    if (!card) return go(Screen::Collection);
    int level = ch->value("level", 1);
    if (subHeading(card->value("name", "?") + " #" + std::to_string(ch->value("serial", 1)) + " · Lv." + std::to_string(level)))
      return go(Screen::Collection);
    cardFace({208, 70, 280, 440}, *card, card->value("name", "?"), traits(*card), 362);
    meter("XP", ch->value("xp", 0), 20 + level * 10, 76);
    meter("Bond", ch->value("bond", 0), 100, 120);
    auto stats = ch->value("stats", json::array());
    for (int i = 0; i < static_cast<int>(game::STATS.size()); i++)
      statBox(516 + (i % 5) * 108, 172 + (i / 5) * 60, 100, std::to_string(i < static_cast<int>(stats.size()) ? stats[i].get<int>() : 0), game::STATS[i]);
    if (ui::button("release", {516, 310, 260, 40}, "Release for " + std::to_string(g.sellPrice(*card)) + " gold")) {
      std::string id = chosen;
      sure("Release this character?", [this, id] {
        g.release(id);
        go(Screen::Collection);
      });
    }
  }

  // ---- The town, drawn and laid out as in the desktop game ----

  static constexpr float SCALE = 1.02f;
  static constexpr int MAP_X = 200, MAP_Y = 226, MAP_W = 790, MAP_H = 484;
  // The top corner of a plot on the screen.
  static SDL_Point corner(int i) {
    int row = i / game::SIZE, column = i % game::SIZE;
    return {MAP_X + 3 + static_cast<int>(((column - row) * 32 + game::SIZE * 32) * SCALE),
            MAP_Y + 24 + static_cast<int>(((column + row) * 16 + 40) * SCALE)};
  }

  void place(const std::string& name, SDL_Point at, int alpha = 255) {
    int side = static_cast<int>(96 * SCALE + 0.5f);
    ui::sprite("town-" + name, {at.x - side / 2, at.y - static_cast<int>(56 * SCALE), side, side}, alpha);
  }

  // Free Build: which map is shown, and what choosing a plot paints ("" just looks, "-" erases).
  bool freeFarm = false;
  std::string brush;

  void freeBuild() {
    if (ui::button("tab:town", {208, 14, 84, 36}, "Town", {true, false, false, 17, ""})) return open(Screen::Town);
    ui::button("tab:farm", {300, 14, 84, 36}, "Farm", {false, false, false, 18, ""});
    ui::button("tab:free", {392, 14, 112, 36}, "Free Build", {true, true, false, 17, ""});
    for (int i = 0; i < 2; i++)
      if (ui::button(i ? "free:farm" : "free:town", {208 + i * 124, 60, 116, 36}, i ? "Free farm" : "Free town", {true, freeFarm == (i == 1), false, 16, ""})) {
        freeFarm = i == 1;
        brush.clear();
        plot = -1;
        return;
      }
    json shown = g.freeMap(freeFarm);
    std::string name = shown.value("name", "");
    bool farm = freeFarm;
    if (ui::button("free:name", {464, 60, 260, 36}, name, {true, false, true, 17, ""}))
      type("Name this place", name, 40, [this, farm](const std::string& v) { g.freeRename(farm, v); });
    if (ui::button("free:reset", {736, 60, 170, 36}, "Clear everything", {true, false, false, 16, ""}))
      sure(std::string("Erase the whole Free Build ") + (farm ? "farm?" : "town?"), [this, farm] {
        g.freeReset(farm);
        plot = -1;
      });
    const Brush* list = freeFarm ? FARM_BRUSHES : TOWN_BRUSHES;
    int count = freeFarm ? static_cast<int>(std::size(FARM_BRUSHES)) : static_cast<int>(std::size(TOWN_BRUSHES));
    for (int i = 0; i < count; i++) {
      const Brush& b = list[i];
      std::string icon = *b.icon ? std::string("town-icon-") + b.icon : "";
      if (ui::button(std::string("brush:") + b.id, {208 + (i % 8) * 133, 106 + (i / 8) * 37, 130, 32}, b.name, {true, brush == b.id, true, 12, icon}))
        brush = b.id;
    }
    if (backPressed()) ui::focus("nav:Town");
    map(shown);
    freePanel(shown);
  }

  void freePanel(const json& shown) {
    const int x = 1004, w = 266;
    ui::round({x, MAP_Y, w, MAP_H}, ui::theme.panel, 14);
    int y = MAP_Y + 12;
    y = paragraph("Everything is free here, and apart from your main town and farm.", x + 12, y, w - 24) + 8;
    y = paragraph(brush.empty() ? "Choose a brush above, then plots on the map." : brush == "-" ? "Choose a plot to erase it."
                  : "Choose a plot to build. Choose it again to make it bigger.", x + 12, y, w - 24) + 16;
    if (plot < 0 || !shown["tiles"][plot].is_object()) return;
    const json& t = shown["tiles"][plot];
    std::string type = t.value("type", "");
    const game::Building* b = game::building(type);
    std::string what = b ? b->name : "";
    for (const auto& br : FARM_BRUSHES)
      if (what.empty() && type == br.id) what = br.name;
    for (const auto& br : TOWN_BRUSHES)
      if (what.empty() && type == br.id) what = br.name;
    ui::text(what + " · level " + std::to_string(t.value("level", 1)), x + 12, y, 18, ui::theme.text, w - 24, true);
    if (t.contains("residents"))
      paragraph(std::to_string(t["residents"].size()) + " living here. Moving people in arrives in a later version.", x + 12, y + 30, w - 24);
  }

  void map(json& town) {
    ui::round({MAP_X, MAP_Y, MAP_W, MAP_H}, ui::rgb(0x7fc4e8), 14);
    // A finger picks the diamond it lands on.
    int tx, ty;
    if (ui::takeTap({MAP_X, MAP_Y, MAP_W, MAP_H}, tx, ty)) {
      float dx = (tx - corner(0).x) / (32 * SCALE), dy = (ty - corner(0).y) / (16 * SCALE);
      int column = static_cast<int>(std::floor((dy + dx) / 2)), row = static_cast<int>(std::floor((dy - dx) / 2));
      if (column >= 0 && row >= 0 && column < game::SIZE && row < game::SIZE) choose(row * game::SIZE + column);
    }
    // The pad walks the grid: left and right along a row, up and down a column.
    std::string at = ui::focused();
    if (at.compare(0, 2, "g:") == 0 && (in.dx || in.dy)) {
      int i = std::stoi(at.substr(2)), column = i % game::SIZE + in.dx, row = i / game::SIZE + in.dy;
      if (column >= 0 && row >= 0 && column < game::SIZE && row < game::SIZE) {
        ui::focus("g:" + std::to_string(row * game::SIZE + column));
        ui::stay();
      }
    }
    // Back to front, so nearer buildings cover farther ones.
    for (int sum = 0; sum < 2 * game::SIZE - 1; sum++)
      for (int row = 0; row < game::SIZE; row++) {
        int column = sum - row;
        if (column < 0 || column >= game::SIZE) continue;
        int i = row * game::SIZE + column;
        SDL_Point p = corner(i);
        std::string id = "g:" + std::to_string(i);
        if (ui::area(id, {p.x - 17, p.y + 7, 34, 18})) choose(i);
        const json& t = town["tiles"][i];
        std::string type = t.is_object() ? t.value("type", "") : "";
        bool mine = i == plot || ui::focused() == id;
        place(mine ? "chosen" : type == "road" ? "road" : type == "field" ? "soil" : "grass", p);
        if (type == "field") {
          std::string crop = t.value("crop", "");
          int days = crop == "strawberry" ? 2 : crop == "chili" ? 3 : crop == "watermelon" ? 4 : crop == "avocado" ? 5 : 1;
          if (!crop.empty()) place(t.value("age", 0) >= days ? "crop-" + crop : "sprout", p);
          continue;
        }
        if (type.empty() || type == "road") continue;
        const game::Building* b = game::building(type);
        bool faded = false;
        if (type == "grove")
          for (const auto& v : town.value("harvested", json::array())) faded = faded || v == i;
        // Homes have one picture; everything else has one for each level.
        int level = b ? std::max(1, std::min(t.value("level", 1), 3)) : 1;
        place(type + "-" + std::to_string(level), p, faded ? 90 : 255);
      }
    std::string now = ui::focused();
    if (now.compare(0, 2, "g:") == 0) {
      SDL_Point p = corner(std::stoi(now.substr(2)));
      ui::round({p.x - 5, p.y + static_cast<int>(16 * SCALE) - 5, 10, 10}, ui::rgb(0xe0588f), 5);
    }
  }

  void choose(int i) {
    plot = i;
    ui::focus("g:" + std::to_string(i));
    if (screen == Screen::FreeBuild) {
      // With a brush in hand the cursor stays on the map, ready for the next plot.
      if (!brush.empty()) attempt([this, i] { g.freePaint(freeFarm, i, brush == "-" ? "" : brush); });
      return;
    }
    // Choosing a plot goes straight to what can be done with it.
    wantFocus = "panel";
  }

  void town() {
    json& town = g.state["town"];
    if (!town.is_object()) return open(Screen::Swiper);
    ui::button("tab:town", {208, 14, 84, 36}, "Town", {true, true, false, 17, ""});
    ui::button("tab:farm", {300, 14, 84, 36}, "Farm", {false});
    if (ui::button("tab:free", {392, 14, 112, 36}, "Free Build", {true, false, false, 17, ""})) {
      brush.clear();
      plot = -1;
      return go(Screen::FreeBuild);
    }
    ui::box({208, 60, 250, 40}, ui::theme.control, ui::theme.border);
    ui::text(town.value("name", "Town"), 220, 71, 18, ui::theme.text, 226);
    ui::text("Day " + std::to_string(town.value("day", 1)), 470, 70, 17, ui::theme.text, 0, true);
    if (ui::button("t:endday", {550, 60, 120, 40}, "End day \xe2\x96\xb8", {true, true, false, 17, ""})) attempt([this] { g.endDay(); });
    auto gain = g.gains();
    auto signed_ = [](int n) { return std::string(" (") + (n >= 0 ? "+" : "") + std::to_string(n) + ")"; };
    int x = 208;
    auto stat = [&](const std::string& value, const char* label) {
      statBox(x, 110, 104, value, label);
      x += 112;
    };
    stat(std::to_string(town.value("food", 0)) + signed_(gain.food), "Food");
    stat(std::to_string(town.value("supplies", 0)) + signed_(gain.supplies), "Supplies");
    stat(std::to_string(town.value("science", 0)) + signed_(gain.science), "Science");
    stat(std::to_string(g.defense()), "Defense");
    stat(std::to_string(town.value("pop", 0)) + " / " + std::to_string(g.capacity()), "People");
    stat(std::to_string(gain.staffed) + "%", "Staffed");
    ui::button("tab:map", {208, 176, 70, 36}, "Map", {true, true, false, 17, ""});
    ui::button("tab:missions", {286, 176, 100, 36}, "Missions", {false});
    ui::button("tab:farms", {394, 176, 80, 36}, "Farms", {false});

    // B goes from the panel to the map, and from the map to the menu.
    if (backPressed()) {
      std::string at = ui::focused();
      if (at.compare(0, 2, "t:") == 0 && plot >= 0) ui::focus("g:" + std::to_string(plot));
      else ui::focus("nav:Town");
    }
    map(town);
    panel(town);
  }

  void panel(json& town) {
    const int x = 1004, w = 266;
    ui::round({x, MAP_Y, w, MAP_H}, ui::theme.panel, 14);
    auto first = [this](const std::string& id, bool enabled) {
      if (wantFocus == "panel" && enabled) {
        ui::focus(id);
        wantFocus.clear();
      }
    };
    int y = MAP_Y + 12;
    if (plot < 0) {
      ui::text("Choose a plot.", x + 12, y, 16, ui::theme.muted);
      y += 30;
      for (const auto& line : town.value("log", json::array())) {
        if (line.is_string()) y = paragraph(line.get<std::string>(), x + 12, y, w - 24) + 6;
        if (y > MAP_Y + MAP_H - 40) break;
      }
      return;
    }
    const json t = town["tiles"][plot];
    int supplies = town.value("supplies", 0), science = town.value("science", 0);
    if (!t.is_object()) {
      ui::text("Empty plot", x + 12, y, 18, ui::theme.text, 0, true);
      y += 30;
      for (const auto& b : game::BUILDINGS) {
        if (!b.cost) continue;
        bool can = supplies >= b.cost && science >= b.science;
        std::string id = std::string("t:") + b.id;
        first(id, can);
        std::string label = std::string(b.name) + " · " + std::to_string(b.cost) + (science < b.science ? " (science " + std::to_string(b.science) + ")" : " supplies");
        if (ui::button(id, {x + 10, y, w - 20, 34}, label, {can, false, true, 15, std::string("town-icon-") + b.id})) {
          note("build %s on %d", b.id, plot);
          attempt([this, &b] { g.build(plot, b.id); });
          // The panel changes now: it takes the cursor when it is next drawn.
          wantFocus = "panel";
          return;
        }
        y += 39;
      }
    } else {
      std::string type = t.value("type", "");
      const game::Building* b = game::building(type);
      int level = t.value("level", 1);
      ui::text(std::string(b ? b->name : "A home") + " · level " + std::to_string(level), x + 12, y, 18, ui::theme.text, w - 24, true);
      y += 30;
      y = paragraph(b ? b->about : "Homes arrive in a later version. It is safe in your save.", x + 12, y, w - 24) + 10;
      if (b && b->cost && type != "road" && level < game::MAX_LEVEL) {
        bool can = supplies >= b->cost * (level + 1);
        first("t:up", can);
        if (ui::button("t:up", {x + 10, y, w - 20, 38}, "Upgrade · " + std::to_string(b->cost * (level + 1)) + " supplies", {can, true, false, 16, ""})) {
          attempt([this] { g.upgrade(plot); });
          wantFocus = "panel";
          return;
        }
        y += 46;
      }
      if (type == "grove") {
        first("t:pick", true);
        if (ui::button("t:pick", {x + 10, y, w - 20, 38}, "Harvest", {true, true, false, 16, ""})) attempt([this] { say(g.harvest(plot)); });
        y += 46;
      }
      if (type != "hall" && b) {
        first("t:clear", true);
        if (ui::button("t:clear", {x + 10, y, w - 20, 38}, "Clear plot", {true, false, false, 16, ""})) {
          int at = plot;
          sure("Clear this plot?", [this, at] { g.clear(at); });
        }
      }
    }
    // Nothing to do here: stay on the map.
    wantFocus.clear();
  }

  // Words wrapped to a width; answers with where the next line would go.
  int paragraph(const std::string& s, int x, int y, int w) {
    std::string line, word;
    for (size_t i = 0; i <= s.size(); i++) {
      if (i < s.size() && s[i] != ' ') {
        word += s[i];
        continue;
      }
      std::string longer = line.empty() ? word : line + " " + word;
      if (!line.empty() && ui::textWidth(longer, 15) > w) {
        ui::text(line, x, y, 15, ui::theme.muted, w);
        y += 21;
        line = word;
      } else {
        line = longer;
      }
      word.clear();
    }
    ui::text(line, x, y, 15, ui::theme.muted, w);
    return y + 21;
  }

  void draw() {
    ui::fill({0, 0, ui::W, ui::H}, ui::theme.bg);
    const ui::Input real = in;
    bool modal = !confirm.empty() || ui::typing() || settingsOpen;
    // While a question, the settings or the keyboard is up, the screen behind it is not
    // drawn, so nothing on it can be pressed.
    ui::begin(real, std::to_string(static_cast<int>(screen)) + (modal ? "?" : ""));
    if (ui::typing()) {
      std::string out;
      if (ui::keyboard(real, out)) attempt([&] { typedDone(out); });
    } else if (!confirm.empty()) {
      ui::box({290, 220, 700, 240}, ui::theme.panel, ui::theme.border, 14);
      ui::centered(confirm, {300, 260, 680, 40}, 22, ui::theme.text);
      bool no = ui::button("no", {340, 360, 270, 52}, "No") || real.back;
      bool yes = ui::button("yes", {670, 360, 270, 52}, "Yes", {true, true, false, 20, ""});
      if (yes || no) {
        auto then = confirmed;
        confirm.clear();
        if (yes) attempt(then);
      }
    } else if (settingsOpen) {
      settings();
    } else {
      switch (screen) {
        case Screen::Profiles: profiles(); break;
        case Screen::Cards: cards(); break;
        case Screen::Edit: edit(); break;
        case Screen::Pictures: pictures(); break;
        case Screen::CardFiles: cardFiles(); break;
        case Screen::Swiper: swiper(); break;
        case Screen::Collection: collection(); break;
        case Screen::Character: character(); break;
        case Screen::Town: town(); break;
        case Screen::FreeBuild: freeBuild(); break;
      }
      if (screen != Screen::Profiles) {
        // B on a main screen goes to the menu.
        if (backPressed() && screen == section(screen) && screen != Screen::Town)
          for (const auto& e : MENU)
            if (e.here && e.screen == screen) ui::focus(std::string("nav:") + e.label);
        sidebar();
        if (in.prev || in.next) turn(in.next ? 1 : -1);
      }
    }
    if (!message.empty() && SDL_GetTicks() < messageUntil) {
      int x = screen == Screen::Profiles ? 140 : 196;
      ui::round({x, 4, 940, 40}, ui::theme.notice, 10);
      ui::text(message, x + 14, 15, 17, ui::theme.text, 912);
    }
    ui::end();
  }
};

// ---- Where things are on each device, and what its buttons mean. ----

std::string setPaths() {
#if defined(__SWITCH__)
  std::string base = "sdmc:/switch/OfflineWaifuLife";
  game::paths = {base + "/native-save", {base + "/card-art", base + "/Downloads"}, base + "/Downloads"};
  return "romfs:/";
#elif defined(__ORBIS__)
  std::string base = "/data/OfflineWaifuLife";
  game::paths = {base + "/native-save", {base + "/card-art", base + "/Downloads"}, base + "/Downloads"};
  return "/app0/assets/";
#else
  const char* env = std::getenv("OWL_DATA");
  std::string home = std::getenv("HOME") ? std::getenv("HOME") : ".";
  std::string base = env ? env : home + "/.local/share/offline-waifu-life-native";
  game::paths = {base, {base + "/card-art", base + "/Downloads"}, base + "/Downloads"};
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
  game::makeDirs(game::paths.data + "/profiles");
  for (const auto& dir : game::paths.pictures) game::makeDirs(dir);
  logFile = fopen((game::paths.data + "/owl-log.txt").c_str(), "w");
  note("start %s", VERSION);

  if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_JOYSTICK) != 0) {
    note("SDL: %s", SDL_GetError());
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
    note("no screen: %s", SDL_GetError());
    return 1;
  }
#ifdef __ORBIS__
  SDL_RenderSetScale(renderer, 1.5f, 1.5f);
#else
  SDL_RenderSetLogicalSize(renderer, ui::W, ui::H);
#endif
  if (!ui::init(renderer, assets)) {
    note("no fonts in %s", assets.c_str());
    return 1;
  }
  for (int i = 0; i < SDL_NumJoysticks(); i++) SDL_JoystickOpen(i);
  game::seed(static_cast<unsigned>(SDL_GetPerformanceCounter()) ^ static_cast<unsigned>(game::now()));

  App app;
  app.loadTheme(game::paths.data + "/theme.json");
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  if (!std::getenv("OWL_DATA") && std::getenv("HOME")) {
    const char* config = std::getenv("XDG_CONFIG_HOME");
    std::string root = config ? std::string(config) : std::string(std::getenv("HOME")) + "/.config";
    app.attempt([&] {
      for (const char* folder : {"/Offline Waifu Life", "/offline-waifu-life"})
      {
        if (int n = game::adoptProfiles(root + folder)) app.say("Brought over " + std::to_string(n) + " profiles. The originals are unchanged.");
        if (!game::exists(game::paths.data + "/theme.json") && game::exists(root + folder + "/settings.json")) {
          app.loadTheme(root + folder + "/settings.json");
          app.saveTheme();
        }
      }
    });
  }
#endif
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
        else b = k == SDLK_UP ? Button::Up : k == SDLK_DOWN ? Button::Down : k == SDLK_LEFT ? Button::Left : k == SDLK_RIGHT ? Button::Right
                 : k == SDLK_RETURN ? Button::Accept : k == SDLK_ESCAPE ? Button::Back : k == SDLK_PAGEUP ? Button::Prev
                 : k == SDLK_PAGEDOWN ? Button::Next : Button::None;
      }
      if (b != Button::None) {
        apply(in, b);
        note("button %d on %s", static_cast<int>(b), ui::focused().c_str());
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
        printf("screen=%d focus=%s message=%s\n", static_cast<int>(app.screen), ui::focused().c_str(), app.message.c_str());
      } else {
        const char* names[] = {"", "up", "down", "left", "right", "a", "b", "l", "r"};
        for (int i = 1; i < 9; i++)
          if (s == names[i]) apply(in, static_cast<Button>(i));
      }
    }
    // Nothing is drawn while nothing changes, which spares the battery and the processor.
    if (in.dx || in.dy || in.accept || in.back || in.prev || in.next || in.tapped || ui::loading() || script) redraw = 3;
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
    if (firstFrame) note("first picture shown"), firstFrame = false;
  }
  note("quit");
  if (script) fclose(script);
  if (logFile) fclose(logFile);
  SDL_Quit();
#ifdef __SWITCH__
  romfsExit();
#endif
  return 0;
}
