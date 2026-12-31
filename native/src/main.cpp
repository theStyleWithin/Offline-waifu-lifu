// Offline Waifu Life, native. One program for PC, Switch and PS4.
#include <SDL.h>

#include <algorithm>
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

const char* VERSION = "0.1";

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

enum class Screen { Profiles, Home, Cards, Edit, Pictures, CardFiles, Swiper, Collection, Character, Town };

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

  bool header(const std::string& title) {
    ui::text(title, 40, 24, 40, ui::rgb(0xffffff));
    if (screen == Screen::Profiles) return false;
    return ui::button("back", {1100, 20, 150, 52}, "Back") || (in.back && confirm.empty() && !ui::typing());
  }

  // Page buttons under a list; L and R turn pages too.
  void pager(int total, int perPage) {
    int pages = std::max(1, (total + perPage - 1) / perPage);
    page = std::max(0, std::min(page, pages - 1));
    if (pages < 2) return;
    if (ui::button("prev", {440, 648, 120, 50}, "< L", page > 0) || (in.prev && page > 0)) page--;
    ui::centered(std::to_string(page + 1) + " / " + std::to_string(pages), {560, 648, 160, 50}, 22, ui::rgb(0xc8cce0));
    if (ui::button("next", {720, 648, 120, 50}, "R >", page < pages - 1) || (in.next && page < pages - 1)) page++;
  }

  void tile(const std::string& id, SDL_Rect r, const json& card, const std::string& under, const std::function<void()>& pick) {
    unsigned color = 0x9aa3ad;
    for (const auto& rarity : game::RARITIES)
      if (card.value("rarity", "") == rarity.name) color = rarity.color;
    bool hit = ui::area(id, r);
    ui::fill(r, ui::rgb(0x1d2133));
    ui::picture(g.artPath(card.value("art", "")), {r.x + 6, r.y + 6, r.w - 12, r.h - 64});
    ui::frame(r, ui::rgb(color), 3);
    ui::centered(card.value("name", "?"), {r.x, r.y + r.h - 56, r.w, 26}, 22, ui::rgb(0xffffff));
    ui::centered(under, {r.x, r.y + r.h - 30, r.w, 24}, 18, ui::rgb(color));
    ui::outline(id, r);
    if (hit) pick();
  }

  void profiles() {
    header("Offline Waifu Life");
    ui::text("Who is playing?", 40, 90, 26, ui::rgb(0xc8cce0));
    auto list = game::profiles();
    pager(static_cast<int>(list.size()), 6);
    for (int i = page * 6; i < static_cast<int>(list.size()) && i < page * 6 + 6; i++) {
      int y = 140 + (i - page * 6) * 72;
      const game::Profile p = list[i];
      if (ui::button("p:" + p.id, {340, y, 480, 60}, p.name)) {
        g.open(p);
        ui::forgetPictures();
        go(Screen::Home);
        if (!g.notice.empty()) say(g.notice);
        return;
      }
      if (ui::button("x:" + p.id, {840, y, 110, 60}, "Delete", true, 20, 0x5a2a36))
        sure("Delete " + p.name + " and everything in it?", [p] { game::deleteProfile(p.id); });
    }
    if (ui::button("new", {340, 580, 480, 60}, "+ New profile", true, 26, 0x2f7d46))
      type("Name the profile", "", 30, [this](const std::string& name) { game::createProfile(name); });
#ifdef __ORBIS__
    // An app that ends itself shows as a crash on the PS4, so the console closes it.
    ui::text("Close with the PS button.", 40, 662, 20, ui::rgb(0x6b7080));
#else
    if (ui::button("quit", {40, 648, 160, 50}, "Quit")) running = false;
#endif
    ui::text(std::string("Native ") + VERSION, 1100, 660, 20, ui::rgb(0x6b7080));
  }

  void home() {
    if (header(g.name)) return go(Screen::Profiles);
    ui::text(std::to_string(g.state.value("gold", 0)) + " gold  -  " + std::to_string(g.state["cards"].size()) + " cards  -  " +
                 std::to_string(g.state["characters"].size()) + " characters",
             40, 90, 24, ui::rgb(0xffd34d));
    struct { const char* label; Screen to; } menu[] = {{"Swiper", Screen::Swiper}, {"Collection", Screen::Collection},
                                                       {"Town", Screen::Town}, {"Card Maker", Screen::Cards}};
    for (int i = 0; i < 4; i++)
      if (ui::button(menu[i].label, {390, 160 + i * 96, 500, 76}, menu[i].label, true, 32)) {
        go(menu[i].to);
        if (menu[i].to == Screen::Town) {
          plot = -1;
          attempt([this] { g.found(); });
        }
        return;
      }
    ui::centered("Your other game parts stay in the save. They arrive here one at a time.", {0, 600, ui::W, 30}, 20, ui::rgb(0x8a90a6));
  }

  void cards() {
    if (header("Card Maker")) return go(Screen::Home);
    if (ui::button("add", {40, 84, 240, 52}, "+ New card", true, 24, 0x2f7d46)) {
      draft = {{"name", ""}, {"rarity", "Common"}, {"element", "None"}, {"trait", "Strong"}, {"nature", "Bashful"}};
      draftPicture.clear();
      return go(Screen::Edit);
    }
    if (ui::button("import", {300, 84, 240, 52}, "Import cards")) return go(Screen::CardFiles);
    if (ui::button("export", {560, 84, 240, 52}, "Export all"))
      attempt([this] { say("Saved as " + g.exportCards()); });
    auto& list = g.state["cards"];
    pager(static_cast<int>(list.size()), 10);
    if (list.empty()) ui::centered("No cards yet. Make one, or import a card file.", {0, 340, ui::W, 40}, 24, ui::rgb(0x8a90a6));
    for (int i = page * 10; i < static_cast<int>(list.size()) && i < page * 10 + 10; i++) {
      int k = i - page * 10;
      std::string id = list[i].value("id", "");
      tile("c:" + id, {40 + (k % 5) * 244, 152 + (k / 5) * 248, 224, 232}, list[i], list[i].value("rarity", ""), [this, id] {
        draft = *g.card(id);
        draftPicture.clear();
        go(Screen::Edit);
      });
      if (screen != Screen::Cards) return;
    }
  }

  void cycle(const char* key, const char* label, const std::vector<std::string>& values, int y) {
    std::string value = draft.value(key, values[0]);
    if (ui::button(key, {440, y, 560, 56}, std::string(label) + ":  " + value)) {
      auto at = std::find(values.begin(), values.end(), value);
      draft[key] = values[at == values.end() ? 0 : (at - values.begin() + 1) % values.size()];
    }
  }

  void edit() {
    bool editing = !draft.value("id", "").empty();
    if (header(editing ? "Edit card" : "New card")) return go(Screen::Cards);
    SDL_Rect art{80, 110, 320, 440};
    ui::fill(art, ui::rgb(0x1d2133));
    if (!draftPicture.empty()) ui::picture(draftPicture, art);
    else if (editing) ui::picture(g.artPath(draft.value("art", "")), art);
    else ui::centered("No picture yet", art, 22, ui::rgb(0x8a90a6));
    if (ui::button("pic", {80, 566, 320, 56}, "Choose picture")) return go(Screen::Pictures);
    std::string name = draft.value("name", "");
    if (ui::button("name", {440, 110, 560, 56}, "Name:  " + (name.empty() ? "(press to type)" : name)))
      type("Name this card", name, 60, [this](const std::string& v) { draft["name"] = v; });
    std::vector<std::string> rarities;
    for (const auto& r : game::RARITIES) rarities.push_back(r.name);
    cycle("rarity", "Rarity", rarities, 178);
    cycle("element", "Element", game::ELEMENTS, 246);
    cycle("trait", "Trait", game::TRAITS, 314);
    cycle("nature", "Nature", game::NATURES, 382);
    if (ui::button("save", {440, 470, 560, 64}, "Save card", true, 28, 0x2f7d46))
      attempt([this] {
        g.saveCard(draft, draftPicture);
        go(Screen::Cards);
      });
    if (editing && ui::button("delete", {440, 566, 560, 56}, "Delete card", true, 22, 0x5a2a36)) {
      std::string id = draft.value("id", "");
      sure("Delete this card and every character from it?", [this, id] {
        g.deleteCard(id);
        go(Screen::Cards);
      });
    }
  }

  void pictures() {
    if (header("Choose a picture")) return go(Screen::Edit);
    auto files = game::listFiles({".png", ".jpg", ".jpeg", ".gif"});
    pager(static_cast<int>(files.size()), 10);
    if (files.empty()) {
      ui::centered("No pictures found. Put PNG or JPG files in:", {0, 300, ui::W, 30}, 24, ui::rgb(0xc8cce0));
      ui::centered(game::paths.pictures.front(), {0, 340, ui::W, 30}, 24, ui::rgb(0xffd34d));
    }
    for (int i = page * 10; i < static_cast<int>(files.size()) && i < page * 10 + 10; i++) {
      int k = i - page * 10;
      SDL_Rect r{40 + (k % 5) * 244, 100 + (k / 5) * 266, 224, 250};
      std::string id = "f:" + files[i];
      bool hit = ui::area(id, r);
      ui::fill(r, ui::rgb(0x1d2133));
      ui::picture(files[i], {r.x + 6, r.y + 6, r.w - 12, r.h - 40});
      ui::centered(game::baseName(files[i]), {r.x, r.y + r.h - 30, r.w, 24}, 18, ui::rgb(0xffffff));
      ui::outline(id, r);
      if (hit) {
        draftPicture = files[i];
        return go(Screen::Edit);
      }
    }
  }

  void cardFiles() {
    if (header("Import cards")) return go(Screen::Cards);
    auto files = game::listFiles({".owlcards"});
    pager(static_cast<int>(files.size()), 7);
    if (files.empty()) ui::centered("No .owlcards files in the picture or Downloads folders.", {0, 320, ui::W, 30}, 24, ui::rgb(0x8a90a6));
    for (int i = page * 7; i < static_cast<int>(files.size()) && i < page * 7 + 7; i++)
      if (ui::button("o:" + files[i], {240, 110 + (i - page * 7) * 74, 800, 60}, game::baseName(files[i]))) {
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
    if (header("Swiper")) return go(Screen::Home);
    ui::text(std::to_string(g.state.value("gold", 0)) + " gold", 260, 34, 28, ui::rgb(0xffd34d));
    if (g.state["cards"].empty()) {
      ui::centered("Make some cards in Card Maker first.", {0, 340, ui::W, 40}, 26, ui::rgb(0x8a90a6));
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
    unsigned color = 0x9aa3ad;
    for (const auto& r : game::RARITIES)
      if (card->value("rarity", "") == r.name) color = r.color;
    SDL_Rect art{440, 90, 400, 460};
    ui::fill(art, ui::rgb(0x1d2133));
    ui::picture(g.artPath(card->value("art", "")), {art.x + 8, art.y + 8, art.w - 16, art.h - 16});
    ui::frame(art, ui::rgb(color), 4);
    ui::centered(card->value("name", "?") + "  #" + std::to_string(met.value("serial", 1)), {240, 556, 800, 34}, 30, ui::rgb(0xffffff));
    ui::centered(card->value("rarity", "") + "  -  " + card->value("element", "") + "  -  " + card->value("trait", "") + "  -  " +
                     card->value("nature", ""),
                 {240, 594, 800, 28}, 20, ui::rgb(color));
    int price = g.sellPrice(*card);
    if (ui::button("keep", {900, 250, 300, 80}, "Keep", true, 32, 0x2f7d46)) return attempt([this] { g.resolve("keep"); });
    if (ui::button("sell", {900, 350, 300, 80}, "Sell  +" + std::to_string(price), true, 28, 0x7a6320))
      return attempt([this] { g.resolve("sell"); });
    if (ui::button("pass", {80, 250, 300, 80}, "Pass", true, 32, 0x5a2a36)) return attempt([this] { g.resolve("discard"); });
    if (ui::button("skip", {80, 350, 300, 60}, "Skip for now")) return attempt([this] { g.skip(); });
    if (ui::button("goback", {80, 430, 300, 60}, "Go back", !g.state["behind"].empty())) return attempt([this] { g.back(); });
  }

  void collection() {
    if (header("Collection")) return go(Screen::Home);
    auto& list = g.state["characters"];
    pager(static_cast<int>(list.size()), 10);
    if (list.empty()) ui::centered("Nobody yet. Keep someone in the Swiper.", {0, 340, ui::W, 40}, 24, ui::rgb(0x8a90a6));
    for (int i = page * 10; i < static_cast<int>(list.size()) && i < page * 10 + 10; i++) {
      int k = i - page * 10;
      std::string id = list[i].value("id", "");
      json* card = g.card(list[i].value("cardId", ""));
      if (!card) continue;
      tile("h:" + id, {40 + (k % 5) * 244, 100 + (k / 5) * 266, 224, 250}, *card,
           "#" + std::to_string(list[i].value("serial", 1)) + "  Lv " + std::to_string(list[i].value("level", 1)), [this, id] {
             chosen = id;
             go(Screen::Character);
           });
      if (screen != Screen::Collection) return;
    }
  }

  void character() {
    json* ch = g.character(chosen);
    json* card = ch ? g.card(ch->value("cardId", "")) : nullptr;
    if (!card) return go(Screen::Collection);
    if (header(card->value("name", "?"))) return go(Screen::Collection);
    ui::picture(g.artPath(card->value("art", "")), {80, 100, 400, 540});
    int y = 120;
    auto line = [&](const std::string& s, unsigned color) {
      ui::text(s, 540, y, 26, ui::rgb(color));
      y += 38;
    };
    line(card->value("rarity", "") + " " + card->value("element", "") + "  -  " + card->value("trait", "") + ", " + card->value("nature", ""), 0xc8cce0);
    line("Level " + std::to_string(ch->value("level", 1)) + "   XP " + std::to_string(ch->value("xp", 0)) + "   Bond " + std::to_string(ch->value("bond", 0)), 0xffd34d);
    auto stats = ch->value("stats", json::array());
    for (size_t i = 0; i < game::STATS.size(); i++)
      line(game::STATS[i] + ":  " + std::to_string(i < stats.size() ? stats[i].get<int>() : 0), 0xffffff);
    if (ui::button("release", {540, 570, 420, 60}, "Release  +" + std::to_string(g.sellPrice(*card)) + " gold", true, 24, 0x5a2a36)) {
      std::string id = chosen;
      sure("Release this character?", [this, id] {
        g.release(id);
        go(Screen::Collection);
      });
    }
  }

  void town() {
    json& town = g.state["town"];
    if (!town.is_object()) return go(Screen::Home);
    ui::text(town.value("name", "Town") + "  -  Day " + std::to_string(town.value("day", 1)), 40, 20, 34, ui::rgb(0xffffff));
    bool inPanel = ui::focused().compare(0, 2, "t:") == 0;
    // B goes from the panel to the map, and from the map out.
    if (in.back && confirm.empty() && !ui::typing()) {
      if (inPanel && plot >= 0) ui::focus("g:" + std::to_string(plot));
      else return go(Screen::Home);
    }
    if (ui::button("back", {1100, 14, 150, 48}, "Back")) return go(Screen::Home);
    ui::text("Food " + std::to_string(town.value("food", 0)) + "   Supplies " + std::to_string(town.value("supplies", 0)) + "   Science " +
                 std::to_string(town.value("science", 0)) + "   Gold " + std::to_string(g.state.value("gold", 0)) + "   People " +
                 std::to_string(town.value("pop", 0)) + "/" + std::to_string(g.capacity()),
             40, 68, 22, ui::rgb(0xffd34d));
    const int cell = 46, x0 = 40, y0 = 108;
    for (int i = 0; i < game::SIZE * game::SIZE; i++) {
      SDL_Rect r{x0 + (i % game::SIZE) * (cell + 2), y0 + (i / game::SIZE) * (cell + 2), cell, cell};
      std::string id = "g:" + std::to_string(i);
      bool hit = ui::area(id, r);
      const json& t = town["tiles"][i];
      const game::Building* b = t.is_object() ? game::building(t.value("type", "")) : nullptr;
      ui::fill(r, ui::rgb(b ? b->color : t.is_object() ? 0xb08968 : 0x24402c));
      if (t.is_object()) {
        ui::centered(b ? b->mark : "Hm", {r.x, r.y + 2, r.w, 30}, 22, ui::rgb(0xffffff));
        for (int l = 0; l < t.value("level", 1) && l < 3; l++) ui::fill({r.x + 8 + l * 11, r.y + 36, 8, 6}, ui::rgb(0xffffff));
      }
      if (i == plot) ui::frame(r, ui::rgb(0xffffff), 2);
      ui::outline(id, r);
      if (hit) {
        plot = i;
        // Choosing a plot goes straight to what can be done with it.
        wantFocus = "panel";
      }
    }
    panel(town);
    if (ui::button("t:endday", {980, 640, 270, 60}, "End day", true, 28, 0x2f7d46)) attempt([this] { g.endDay(); });
    int y = 682;
    ui::text(g.income(), 40, y, 20, ui::rgb(0xc8cce0));
  }

  void panel(json& town) {
    const int x = 660;
    auto first = [this](const std::string& id, bool enabled) {
      if (wantFocus == "panel" && enabled) {
        ui::focus(id);
        wantFocus.clear();
      }
    };
    if (plot < 0) {
      ui::text("Choose a plot.", x, 116, 26, ui::rgb(0xc8cce0));
      int y = 160;
      for (const auto& line : town.value("log", json::array())) {
        if (line.is_string()) ui::text(line.get<std::string>(), x, y, 20, ui::rgb(0xc8cce0), 590);
        y += 28;
        if (y > 560) break;
      }
      return;
    }
    const json t = town["tiles"][plot];
    int supplies = town.value("supplies", 0), science = town.value("science", 0);
    if (!t.is_object()) {
      ui::text("Empty plot: what goes here?", x, 112, 24, ui::rgb(0xffffff));
      int k = 0;
      for (const auto& b : game::BUILDINGS) {
        if (!b.cost) continue;
        bool can = supplies >= b.cost && science >= b.science;
        std::string id = std::string("t:") + b.id;
        first(id, can);
        std::string label = std::string(b.name) + "  " + std::to_string(b.cost);
        if (science < b.science) label += "  (sci " + std::to_string(b.science) + ")";
        if (ui::button(id, {x + (k % 2) * 298, 152 + (k / 2) * 66, 290, 56}, label, can, 21)) {
          note("build %s on %d", b.id, plot);
          attempt([this, &b] { g.build(plot, b.id); });
          // The panel changes now: it takes the cursor when it is next drawn.
          wantFocus = "panel";
          return;
        }
        k++;
      }
      if (wantFocus == "panel") wantFocus = "map";
    } else {
      const game::Building* b = game::building(t.value("type", ""));
      std::string type = t.value("type", "");
      int level = t.value("level", 1);
      ui::text(std::string(b ? b->name : "A home") + "  -  level " + std::to_string(level), x, 112, 28, ui::rgb(0xffffff));
      if (b) ui::text(b->about, x, 150, 20, ui::rgb(0xc8cce0), 590);
      int y = 192;
      if (b && b->cost && type != "road" && level < game::MAX_LEVEL) {
        bool can = supplies >= b->cost * (level + 1);
        first("t:up", can);
        if (ui::button("t:up", {x, y, 420, 56}, "Upgrade  " + std::to_string(b->cost * (level + 1)) + " supplies", can)) {
          attempt([this] { g.upgrade(plot); });
          wantFocus = "panel";
          return;
        }
        y += 68;
      }
      if (type == "grove") {
        first("t:pick", true);
        if (ui::button("t:pick", {x, y, 420, 56}, "Harvest")) attempt([this] { say(g.harvest(plot)); });
        y += 68;
      }
      if (type != "hall" && b) {
        first("t:clear", true);
        if (ui::button("t:clear", {x, y, 420, 56}, "Clear plot", true, 24, 0x5a2a36)) {
          int at = plot;
          sure("Clear this plot?", [this, at] { g.clear(at); });
        }
      }
    }
    // Nothing to do here: stay on the map.
    if (!wantFocus.empty() && wantFocus != "panel") wantFocus.clear();
  }

  void draw() {
    ui::fill({0, 0, ui::W, ui::H}, ui::rgb(0x0f1120));
    const ui::Input real = in;
    bool modal = !confirm.empty() || ui::typing();
    // While a question or the keyboard is up, the screen behind it is not drawn, so
    // nothing on it can be pressed.
    ui::begin(real, std::to_string(static_cast<int>(screen)) + (modal ? "?" : ""));
    if (!confirm.empty() && !ui::typing()) {
      ui::fill({290, 220, 700, 260}, ui::rgb(0x171a29));
      ui::centered(confirm, {300, 260, 680, 40}, 28, ui::rgb(0xffffff));
      bool no = ui::button("no", {340, 370, 270, 70}, "No") || real.back;
      bool yes = ui::button("yes", {670, 370, 270, 70}, "Yes", true, 28, 0x5a2a36);
      if (yes || no) {
        auto then = confirmed;
        confirm.clear();
        if (yes) attempt(then);
      }
    } else if (!ui::typing()) {
      switch (screen) {
        case Screen::Profiles: profiles(); break;
        case Screen::Home: home(); break;
        case Screen::Cards: cards(); break;
        case Screen::Edit: edit(); break;
        case Screen::Pictures: pictures(); break;
        case Screen::CardFiles: cardFiles(); break;
        case Screen::Swiper: swiper(); break;
        case Screen::Collection: collection(); break;
        case Screen::Character: character(); break;
        case Screen::Town: town(); break;
      }
    } else {
      std::string out;
      if (ui::keyboard(real, out)) attempt([&] { typedDone(out); });
    }
    if (!message.empty() && SDL_GetTicks() < messageUntil) {
      ui::fill({140, 596, 1000, 46}, ui::rgb(0x000000, 210));
      ui::centered(message, {150, 596, 980, 46}, 22, ui::rgb(0xffd34d));
    }
    ui::end();
  }
};

// ---- Where things are on each device, and what its buttons mean. ----

std::string setPaths() {
#if defined(__SWITCH__)
  std::string base = "sdmc:/switch/OfflineWaifuLife";
  game::paths = {base + "/native-save", {base + "/card-art", base + "/Downloads"}, base + "/Downloads"};
  return "romfs:/DejaVuSans.ttf";
#elif defined(__ORBIS__)
  std::string base = "/data/OfflineWaifuLife";
  game::paths = {base + "/native-save", {base + "/card-art", base + "/Downloads"}, base + "/Downloads"};
  return "/app0/assets/DejaVuSans.ttf";
#else
  const char* env = std::getenv("OWL_DATA");
  std::string home = std::getenv("HOME") ? std::getenv("HOME") : ".";
  std::string base = env ? env : home + "/.local/share/offline-waifu-life-native";
  game::paths = {base, {base + "/card-art", base + "/Downloads"}, base + "/Downloads"};
  if (const char* font = std::getenv("OWL_FONT")) return font;
  char* here = SDL_GetBasePath();
  std::string font = std::string(here ? here : "./") + "assets/DejaVuSans.ttf";
  SDL_free(here);
  return font;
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
  std::string fontFile = setPaths();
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
  if (!ui::init(renderer, fontFile)) {
    note("no font at %s", fontFile.c_str());
    return 1;
  }
  for (int i = 0; i < SDL_NumJoysticks(); i++) SDL_JoystickOpen(i);
  game::seed(static_cast<unsigned>(SDL_GetPerformanceCounter()) ^ static_cast<unsigned>(game::now()));

  App app;
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  if (!std::getenv("OWL_DATA") && std::getenv("HOME")) {
    const char* config = std::getenv("XDG_CONFIG_HOME");
    std::string root = config ? std::string(config) : std::string(std::getenv("HOME")) + "/.config";
    app.attempt([&] {
      for (const char* folder : {"/Offline Waifu Life", "/offline-waifu-life"})
        if (int n = game::adoptProfiles(root + folder)) app.say("Brought over " + std::to_string(n) + " profiles. The originals are unchanged.");
    });
  }
#endif
  Button heldButton = Button::None;
  Uint32 repeatAt = 0;
  int stickX = 0, stickY = 0;
  bool firstFrame = true;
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
