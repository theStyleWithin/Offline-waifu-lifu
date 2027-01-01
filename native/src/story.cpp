// Card RPGs the player builds and walks: the list, the table, the heroes, the
// cast, and play with its battles.
#include <algorithm>

#include "app.hpp"
#include "carts.hpp"
#include "files.hpp"
#include "pad.hpp"

int shareScreen(App& app, const std::string& what, const std::string& kind, const std::string& id, std::vector<std::string>& extra, json& preview);

namespace {

struct Ui {
  std::string id, mode = "edit", brush = "select", link; // link: "door" or "need" while one is being joined
  bool more = false; // the rarer settings of a tile are shown
  int at = -1, holding = -1, linkFrom = -1, line = 0, target = 0, map = 0, tab = 0;
  std::vector<std::string> extra; // names the exporter added to those to be hidden
  json preview;
} su;

const unsigned LAND[] = {0x6f9e4c, 0x9a7a54, 0x3f6b3a, 0xa08a70, 0x3f78b0, 0x77707e};
const char* KIND_ORDER[] = {"grass", "path", "forest", "village", "water", "mountain"};

unsigned landColour(const std::string& kind) {
  for (int i = 0; i < 6; i++)
    if (kind == KIND_ORDER[i]) return LAND[i];
  return 0x555060;
}

void openStory(const std::string& id, const std::string& mode) {
  su = Ui();
  su.id = id;
  su.mode = mode;
}

// A ring round a card that leaves it showing.
void frame(SDL_Rect r, SDL_Color c, int width) {
  ui::fill({r.x, r.y, r.w, width}, c);
  ui::fill({r.x, r.y + r.h - width, r.w, width}, c);
  ui::fill({r.x, r.y, width, r.h}, c);
  ui::fill({r.x + r.w - width, r.y, width, r.h}, c);
}

const json* storyNamed(const App& app, const std::string& id) {
  for (const auto& s : list(app.state, "stories"))
    if (str(s, "id") == id) return &s;
  return nullptr;
}

const json* tileAt(const json& story, int i) {
  const json& tiles = list(story, "tiles");
  return i >= 0 && i < static_cast<int>(tiles.size()) && tiles[i].is_object() ? &tiles[i] : nullptr;
}

std::string roleTitle(const json& role) {
  const std::string key = str(role, "key", "r?");
  std::string out = "Role " + key.substr(1);
  if (!str(role, "gender").empty()) out += " · " + str(role, "gender");
  if (role.contains("age") && role["age"].is_number()) out += " · age " + std::to_string(num(role, "age"));
  return out;
}

// The name of whoever a card, a hero or an enemy is.
std::string whoName(const App& app, const json& one) {
  if (!str(one, "name").empty()) return str(one, "name");
  if (flag(one, "unknown")) return str(one, "role").size() > 1 ? "Unknown character " + str(one, "role").substr(1) : "Unknown character";
  const json* c = app.card(str(one, "cardId"));
  return c ? str(*c, "name") : "Someone"; // never a blank name
}

std::string placeName(const json& story, const json& info, int i) {
  const int size = num(info, "width", 12) * num(info, "height", 8), width = num(info, "width", 12);
  const json& maps = list(story, "maps");
  const size_t map = static_cast<size_t>(i / size);
  return "tile " + std::to_string(i % size / width + 1) + "," + std::to_string(i % width + 1) + " of " +
         (map < maps.size() ? maps[map].get<std::string>() : "?");
}

}

// The names an export will hide, for the exporter to look over and add to.
// Answers 1 to export, -1 to go back and 0 to stay.
int shareScreen(App& app, const std::string& what, const std::string& kind, const std::string& id, std::vector<std::string>& extra, json& preview) {
  if (app.heading("Share " + what, true)) return -1;
  ui::wrapped(kind == "vn" ? "Character pictures, voices and names stay home. No picture or sound goes unless you include it: "
                             "check it shows nobody and holds no voice. Your own copy does not change."
                           : "These names are swapped for [Unknown character] in the file. Your own copy does not change. Nicknames and misspellings are not found: add them here.",
              204, 56, 1040, 15, ui::theme.muted);
  const json& rows = list(preview, "rows");
  const json& media = list(preview, "media");
  const int names = static_cast<int>(rows.size()), total = names + static_cast<int>(media.size());
  app.pager(total, 10);
  for (int i = app.page * 10; i < total && i < app.page * 10 + 10; i++) {
    if (i >= names) {
      const json& one = media[i - names];
      const int y = 118 + (i - app.page * 10) * 46;
      const bool on = flag(one, "on");
      const std::string blocked = str(one, "blocked"), thumb = str(one, "thumb");
      ui::box({204, y, 1056, 40}, ui::theme.card, ui::theme.border, 8);
      if (!thumb.empty()) ui::picture(thumb, {210, y + 2, 60, 36});
      ui::text((blocked.empty() ? (on ? "Goes: " : "Stays: ") + str(one, "label") : "Stays: " + str(one, "label") + ", " + blocked), 280, y + 9, 17,
               on ? ui::theme.text : ui::theme.muted, 800);
      if (!blocked.empty() || !ui::button("share:media" + std::to_string(i), {1090, y + 2, 164, 36}, on ? "Remove" : "Include", {true, false, false, 15, ""})) continue;
      const std::string mark = "keep:" + str(one, "id");
      const auto found = std::find(extra.begin(), extra.end(), mark);
      if (found == extra.end()) extra.push_back(mark);
      else extra.erase(found);
      app.attempt([&] { preview = js::call("sharePreview", kind, id, extra, app.folder + "/vn-cache/share"); });
      break;
    }
    const json& row = rows[i];
    const int count = num(row, "count"), kept = num(row, "kept"), y = 118 + (i - app.page * 10) * 46;
    std::string line = str(row, "name") + (count ? "  \xe2\x86\x92  " + str(row, "as") + "  (" + std::to_string(count) + ")" : std::string());
    if (kept) line += "  " + std::to_string(kept) + (flag(row, "suggest") ? " left: part of a name?" : " left as an everyday word");
    ui::box({204, y, 1056, 40}, ui::theme.card, ui::theme.border, 8);
    ui::text(line, 220, y + 9, 17, ui::theme.text, 840);
    if (kept && ui::button("share:force" + std::to_string(i), {1090, y + 2, 164, 36}, "Replace too", {true, false, false, 15, ""})) {
      extra.push_back(str(row, "name"));
      app.attempt([&] { preview = js::call("sharePreview", kind, id, extra, app.folder + "/vn-cache/share"); });
      break;
    }
  }
  if (!total) ui::text("No names were found. Press Export.", 204, 130, 17, ui::theme.muted);
  if (ui::button("share:add", {204, 600, 260, 44}, "+ Add a missed name"))
    app.type("A name to hide", "", 60, [&app, kind, id, &extra, &preview](const std::string& name) {
      if (name.empty()) return;
      extra.push_back(name);
      app.attempt([&] { preview = js::call("sharePreview", kind, id, extra, app.folder + "/vn-cache/share"); });
    });
  if (kind == "vn" && ui::button("share:bg", {204, 652, 260, 44}, "Include all backgrounds")) {
    for (const auto& one : media) {
      const std::string mark = "keep:" + str(one, "id");
      if (flag(one, "bg") && str(one, "blocked").empty() && std::find(extra.begin(), extra.end(), mark) == extra.end()) extra.push_back(mark);
    }
    app.attempt([&] { preview = js::call("sharePreview", kind, id, extra, app.folder + "/vn-cache/share"); });
  }
  return ui::button("share:go", {1000, 600, 260, 44}, "Export", {true, true, false, 18, ""}) ? 1 : 0;
}

static void playStory(App& app, const std::string& id, bool restart) {
  bool none = false;
  for (const auto& s : app.query("storyList"))
    if (str(s, "id") == id) none = flag(s, "fights") && !num(s, "heroes");
  openStory(id, "play");
  if (app.act("storyPlay", {{"id", id}, {"restart", restart}}) && none)
    app.say("No heroes chosen: an Unknown character fights for you. Pick your own under Heroes.");
}

// Picks one of the player's cards; `extra` entries come first.
static void pickCard(App& app, const std::string& title, std::vector<std::pair<std::string, std::string>> first,
                     std::function<void(const std::string&)> done, const json& role = json()) {
  std::vector<std::string> names, ids;
  for (const auto& [name, id] : first) names.push_back(name), ids.push_back(id);
  // A role with an age lists only the cards that fit it.
  const bool aged = role.is_object() && role.contains("age");
  for (const auto& c : list(app.state, "cards")) {
    const std::string id = str(c, "id");
    if (aged) {
      bool fits = false;
      for (const auto& allowed : list(role, "cards")) fits = fits || allowed == id;
      if (!fits) continue;
    }
    names.push_back(str(c, "name")), ids.push_back(id);
  }
  const std::string note = !aged ? "" : num(role, "age") < 18 ? " Only cards under 18 are listed." : " Only adult cards are listed.";
  app.pick(title + note, names, -1, [ids, done](int i) {
    if (i >= 0 && i < static_cast<int>(ids.size())) done(ids[i]);
  });
  app.overlayFocus = "pick:cancel"; // two quick presses choose nobody
}

// The role a place or enemy holds, if any.
static json roleOf(App& app, const std::string& story, const json& one) {
  for (const auto& role : app.query("storyRoles", story))
    if (str(role, "key") == str(one, "role")) return role;
  return json();
}

static void portrait(App& app, const json& one, SDL_Rect r) {
  const json* c = flag(one, "unknown") ? nullptr : app.card(str(one, "cardId"));
  if (c) return app.art(str(*c, "art"), r);
  ui::round(r, ui::theme.line, 6);
  ui::centered("?", r, std::min(r.w, r.h) * 2 / 3, ui::theme.muted, true);
}

// A laid card: its land or picture, who stands there, and its marks.
static void face(App& app, const json& tile, SDL_Rect r, const json& info, bool secrets) {
  const std::string kind = str(tile, "kind");
  ui::round(r, ui::rgb(landColour(kind)), 6);
  if (!str(tile, "art").empty()) {
    app.art(str(tile, "art"), r);
  } else {
    std::string icon;
    for (const auto& k : list(info, "kinds"))
      if (str(k, "id") == kind) icon = str(k, "icon");
    ui::text(icon, r.x + 4, r.y + 3, 18, ui::theme.text);
  }
  if (flag(tile, "unknown") || !str(tile, "cardId").empty())
    portrait(app, tile, {r.x + r.w / 6, r.y + r.h / 4, r.w * 2 / 3, r.h * 2 / 3});
  else if (!str(tile, "text").empty() || !list(tile, "lines").empty())
    ui::text("\xe2\x80\xa6", r.x + r.w / 2 - 6, r.y + r.h / 2 - 10, 24, ui::theme.text, 0, true);
  std::string marks;
  if (!list(tile, "foes").empty()) marks += "\xe2\x9a\x94";
  if (tile.contains("door") && tile["door"].is_number()) marks += "\xf0\x9f\x9a\xaa";
  if (!str(tile, "chest").empty()) marks += "\xf0\x9f\x8e\x81";
  if (secrets && tile.contains("needs") && tile["needs"].is_object()) marks += "\xf0\x9f\x94\x92";
  if (secrets && flag(tile, "ending")) marks += "\xf0\x9f\x8f\x81";
  if (!marks.empty()) ui::text(marks, r.x + 3, r.y + r.h - 20, 15, ui::theme.text);
  if (secrets && flag(tile, "wantsPicture")) ui::text("+picture", r.x + 3, r.y + 22, 13, ui::theme.gold, 0, true);
}

static void library(App& app) {
  app.heading("Story");
  ui::text("Build your own RPG stories from cards. Each saves in its own slot as you make it.", 204, 56, 16, ui::theme.muted);
  if (ui::button("s:new", {204, 84, 200, 42}, "+ New story", {true, true, false, 17, ""}))
    return app.type("Name your new story", "", 60, [&app](const std::string& title) {
      json made;
      if (app.act("storyNew", {{"title", title}}, &made) && made.is_string()) {
        openStory(made.get<std::string>(), "edit");
        su.brush = "grass";
      }
    });
  if (ui::button("s:import", {416, 84, 200, 42}, "Import a story"))
    return app.chooseFile("Import a story", {".owlstory"}, [&app](const std::string& file) {
      app.attempt([&] {
        json got = js::call("importStory", file);
        app.state = got["state"];
        app.changed();
        const json& stories = list(app.state, "stories");
        app.say("Imported " + str(got, "title") + ".");
        if (stories.empty()) return;
        const std::string id = str(stories.back(), "id");
        if (!app.query("storyRoles", id).empty()) {
          openStory(id, "cast");
          app.say("Imported " + str(got, "title") + ". Choose who plays its roles.");
        }
      });
    });
  insertButton(app, {628, 84, 240, 42});
  const json rows = app.query("storyList"), away = ejected(app, "story");
  if (rows.empty() && away.empty()) {
    ui::text("No stories yet. Name one to get a blank table.", 204, 150, 18, ui::theme.muted);
    return;
  }
  const int all = static_cast<int>(rows.size() + away.size());
  app.pager(all, 4);
  for (int i = std::max(app.page * 4, static_cast<int>(rows.size())); i < all && i < app.page * 4 + 4; i++)
    ejectedRow(app, away[i - rows.size()], 142 + (i - app.page * 4) * 128, 118);
  for (int i = app.page * 4; i < static_cast<int>(rows.size()) && i < app.page * 4 + 4; i++) {
    const json& g = rows[i];
    const std::string id = str(g, "id"), title = str(g, "title");
    const bool done = flag(g, "done"), ready = flag(g, "playable"), cartridge = flag(g, "cart");
    const int y = 142 + (i - app.page * 4) * 128;
    ui::box({204, y, 1056, 118}, ui::theme.card, ui::theme.border, 10);
    ui::text(title, 220, y + 14, 21, ui::theme.text, 620, true);
    ui::text(std::string(done ? "Finished" : "In development") + " · " + std::to_string(num(g, "cards")) + (num(g, "cards") == 1 ? " tile" : " tiles"), 220, y + 44, 15, ui::theme.muted);
    int x = 220;
    auto item = [&](const std::string& what, const std::string& label, int w, bool enabled = true, bool primary = false) {
      bool hit = ui::button(what + ":" + id, {x, y + 70, w, 38}, label, {enabled, primary, false, 16, ""});
      x += w + 8;
      return hit;
    };
    if (done) {
      if (item("s:play", flag(g, "started") ? "Continue" : "Play", 130, true, true)) return playStory(app, id, false);
      if (flag(g, "started") && item("s:over", "Start over", 120))
        return app.sure("Lose your progress in " + title + "?", [&app, id] { playStory(app, id, true); });
      if (!cartridge && item("s:back", "Back to development", 200)) {
        app.act("storyDone", {{"id", id}, {"done", false}});
        return;
      }
    } else {
      if (item("s:test", "Playtest", 110, ready, true)) return playStory(app, id, true);
      if (!cartridge && item("s:build", "Build", 110, true, true)) return openStory(id, "edit");
      if (!cartridge && item("s:done", "Mark finished", 150, ready)) {
        app.act("storyDone", {{"id", id}, {"done", true}});
        return;
      }
    }
    if (item("s:heroes", "Heroes", 100)) return openStory(id, "heroes");
    if (num(g, "roles") && item("s:cast", "Cast", 80)) return openStory(id, "cast");
    if (!cartridge && item("s:export", "Export", 90)) {
      app.attempt([&] {
        json preview = js::call("sharePreview", "story", id, std::vector<std::string>(), app.folder + "/vn-cache/share");
        openStory(id, "share");
        su.preview = preview;
        app.returnFocus = "share:add";
      });
      return;
    }
    if ((done || cartridge) && item("cart:eject", "Eject cartridge", 160)) return ejectCartridge(app, "story", id, title);
    if (!cartridge && item("s:del", "Delete", 90))
      return app.sure("Delete " + title + " and everything in it?", [&app, id] { app.act("storyDelete", {{"id", id}}); });
  }
}

static void share(App& app, const json& story) {
  const std::string id = str(story, "id");
  const int chosen = shareScreen(app, str(story, "title"), "story", id, su.extra, su.preview);
  if (chosen < 0) return openStory("", "edit");
  if (!chosen) return;
  app.attempt([&] {
    const std::string file = files::fresh(str(su.preview, "title"), ".owlstory");
    js::call("exportStory", id, file, su.extra);
    openStory("", "edit");
    app.say("Exported to " + file + ". It has the script only, no pictures or characters.");
  });
}

static void heroes(App& app, const json& story, const json& info) {
  const std::string id = str(story, "id");
  if (app.heading("Heroes of " + str(story, "title"), true)) return openStory(flag(story, "done") ? "" : id, "edit");
  if (ui::button("h:play", {204, 56, 130, 40}, "Play", {true, true, false, 17, ""})) return playStory(app, id, !flag(story, "done"));
  const json& party = list(story, "party");
  const int most = num(info, "maxHeroes", 4);
  if (ui::button("h:party", {342, 56, 200, 40}, "Bring in My Party")) {
    app.act("storyBringParty", {{"id", id}});
    return;
  }
  if (ui::button("h:add", {550, 56, 150, 40}, "Add hero", {static_cast<int>(party.size()) < most && !list(app.state, "cards").empty(), false, false, 17, ""}))
    return pickCard(app, "Which card joins?", {}, [&app, id](const std::string& card) { app.act("storyHeroAdd", {{"id", id}, {"cardId", card}}); });
  ui::text("Up to " + std::to_string(most) + ". This party belongs to this story: nothing here changes My Party or your collection.", 204, 108, 15, ui::theme.muted);
  if (party.empty()) ui::text("No heroes yet: an Unknown character fights for you.", 204, 146, 18, ui::theme.gold);
  for (int i = 0; i < static_cast<int>(party.size()); i++) {
    const int y = 138 + i * 110;
    ui::box({204, y, 560, 100}, ui::theme.card, ui::theme.border, 10);
    portrait(app, party[i], {214, y + 8, 64, 84});
    ui::text(whoName(app, party[i]), 292, y + 18, 20, ui::theme.text, 300, true);
    ui::text("Level " + std::to_string(num(party[i], "level", 1)), 292, y + 50, 16, ui::theme.muted);
    if (ui::button("h:rm" + std::to_string(i), {620, y + 30, 130, 40}, "Remove")) {
      app.act("storyHeroRemove", {{"id", id}, {"slot", i}});
      return;
    }
  }
}

static void cast(App& app, const json& story) {
  const std::string id = str(story, "id");
  if (app.heading("Who plays them?", true)) return openStory(flag(story, "done") ? "" : id, "edit");
  ui::text("Pick one of your cards or type a name for each. You can come back later. Auto-fill matches gender and age.", 204, 56, 15, ui::theme.muted);
  ui::text("Unknown characters still play, shown as ?. A role with an age only takes a card of a fitting age.", 430, 96, 15, ui::theme.muted, 840);
  if (ui::button("c:auto", {204, 84, 200, 40}, "Auto-fill roles", {true, true, false, 17, ""})) {
    app.act("storyAutoCast", {{"id", id}});
    if (list(app.state, "cards").empty()) app.say("No one to cast yet. Make or import a card first.");
    return;
  }
  const json roles = app.query("storyRoles", id);
  app.pager(static_cast<int>(roles.size()), 7);
  for (int i = app.page * 7; i < static_cast<int>(roles.size()) && i < app.page * 7 + 7; i++) {
    const json& role = roles[i];
    const std::string key = str(role, "key");
    const int y = 136 + (i - app.page * 7) * 72, count = num(role, "count");
    ui::box({204, y, 1056, 64}, ui::theme.card, ui::theme.border, 10);
    ui::text(roleTitle(role), 220, y + 10, 18, ui::theme.text, 0, true);
    std::string where = !count ? std::string("named in the story") : std::to_string(count) + (count == 1 ? " place" : " places");
    if (!str(role, "line").empty()) where += " · says \"" + str(role, "line") + "\"";
    ui::text(where, 220, y + 38, 14, ui::theme.muted, 640);
    const json* c = app.card(str(role, "cardId"));
    const std::string called = str(role, "called");
    if (ui::button("c:" + key, {920, y + 12, 320, 40}, c ? str(*c, "name") : !called.empty() ? called : "Unknown character"))
      return pickCard(app, "Who plays " + roleTitle(role) + "?", {{"Unknown character", ""}, {"Type a name...", "?"}},
                      [&app, id, key, called](const std::string& card) {
                        if (card != "?") return static_cast<void>(app.act("storyCast", {{"id", id}, {"role", key}, {"cardId", card}}));
                        app.type("Name for this character", called, 40, [&app, id, key](const std::string& name) {
                          app.act("storyName", {{"id", id}, {"role", key}, {"name", name}});
                        });
                      }, role);
  }
  if (ui::button("c:skip", {880, 10, 260, 42}, "Done / skip for now")) return openStory(flag(story, "done") ? "" : id, "edit");
}

// ---- Building ----

// The panel beside the table, for the card that is selected.
static void cardPanel(App& app, const json& story, const json& info) {
  const SDL_Rect panel{968, 56, 304, 656};
  ui::box(panel, ui::theme.panel, ui::theme.border, 10);
  const std::string id = str(story, "id");
  const int index = su.at;
  const json* found = tileAt(story, index);
  if (!found) {
    ui::wrapped("Pick a kind of tile, then press the table to lay it down. Choose Select and press a tile to write on it.", 980, 72, 280, 16, ui::theme.muted);
    return;
  }
  const json tile = *found;
  auto edit = [&app, id, index](const json& changes) { app.act("storyEdit", {{"id", id}, {"index", index}, {"changes", changes}}); };
  const int x = 980, w = 280;
  int y = 66;
  std::string kindName = str(tile, "kind");
  for (const auto& k : list(info, "kinds"))
    if (str(k, "id") == str(tile, "kind")) kindName = str(k, "name");
  if (story.contains("start") && story["start"].is_number() && num(story, "start") == index) kindName += " · the piece starts here";
  ui::text(kindName, x, y, 17, ui::theme.text, w, true);
  y += 28;
  const char *tabs[] = {"Card", "Fight", "Events"}, *shown[] = {"Scene", "Fight", "Events"};
  for (int i = 0; i < 3; i++)
    if (ui::button(std::string("e:tab") + tabs[i], {x + i * 95, y, 90, 34}, shown[i], {true, su.tab == i, false, 15, ""})) su.tab = i;
  y += 44;
  auto row = [&](const std::string& what, const std::string& label, bool enabled = true) {
    bool hit = ui::button("e:" + what, {x, y, w, 36}, label, {enabled, false, true, 15, ""});
    y += 42;
    return hit;
  };
  auto heading = [&](const std::string& text) {
    ui::text(text, x, y, 14, ui::theme.muted, w);
    y += 20;
  };

  if (su.tab == 0) {
    const std::string narration = str(tile, "text");
    heading("Narrator");
    if (row("text", narration.empty() ? "(nothing said)" : narration))
      return app.type("What the narrator says here", narration, 600, [edit](const std::string& t) { edit({{"text", t}}); });
    heading("Character");
    const std::string who = flag(tile, "unknown") || !str(tile, "cardId").empty() ? whoName(app, tile) : "Nobody";
    if (row("who", who))
      return pickCard(app, "Who stands on this tile?", {{"Nobody", ""}}, [edit](const std::string& card) { edit({{"cardId", card}}); }, roleOf(app, id, tile));
    if (const json* c = app.card(str(tile, "cardId"))) {
      // Their age and gender, which Auto-fill goes by.
      const std::string card = str(tile, "cardId");
      const std::string age = c->contains("age") && (*c)["age"].is_number() ? std::to_string(num(*c, "age")) : "";
      const std::string gender = str(*c, "gender");
      if (row("age", "Age: " + (age.empty() ? std::string("not set") : age)))
        return app.type("Age (a number, or empty)", age, 4, [&app, card, gender](const std::string& a) {
          app.act("cardTraits", {{"id", card}, {"age", a}, {"gender", gender}});
        });
      if (row("gender", "Gender: " + (gender.empty() ? std::string("not set") : gender)))
        return app.pick("Gender", {"Not set", "Female", "Male", "Insert your own"}, -1, [&app, card, age](int i) {
          auto keep = [&app, card, age](const std::string& g) { app.act("cardTraits", {{"id", card}, {"age", age}, {"gender", g}}); };
          if (i == 3) app.type("Gender", "", 30, keep);
          else keep(i == 1 ? "Female" : i == 2 ? "Male" : "");
        });
    }
    heading("Dialogue: press a line to change it");
    std::vector<std::string> lines;
    for (const auto& l : list(tile, "lines"))
      if (l.is_string()) lines.push_back(l.get<std::string>());
    auto joined = [](const std::vector<std::string>& all) {
      std::string out;
      for (const auto& l : all)
        if (!l.empty()) out += (out.empty() ? "" : "\n") + l;
      return out;
    };
    const int per = 4, pages = static_cast<int>(lines.size()) / per + 1;
    static int linePage = 0;
    linePage = std::max(0, std::min(linePage, pages - 1));
    for (int i = linePage * per; i < static_cast<int>(lines.size()) && i < linePage * per + per; i++)
      if (row("line" + std::to_string(i), lines[i]))
        return app.type("What they say (empty to remove)", lines[i], 600, [edit, lines, i, joined](const std::string& t) {
          auto next = lines;
          next[i] = t;
          edit({{"lines", joined(next)}});
        });
    if (ui::button("e:addline", {x, y, 130, 34}, "+ Add line", {true, false, false, 15, ""}))
      return app.type("What they say", "", 600, [edit, lines, joined](const std::string& t) {
        auto next = lines;
        next.push_back(t);
        edit({{"lines", joined(next)}});
      });
    if (pages > 1 && ui::button("e:morelines", {x + 140, y, 140, 34}, "More lines", {true, false, false, 15, ""})) linePage = (linePage + 1) % pages;
    y += 42;
    const bool wanted = flag(tile, "wantsPicture");
    if (wanted && row("art", "Add the missing picture..."))
      return app.chooseFile("Choose a picture for this tile", {".png", ".jpg", ".jpeg", ".gif", ".webp"}, [&app, id, index](const std::string& file) {
        app.act("storyArt", {{"id", id}, {"index", index}, {"file", file}});
      });
    if (row("more", su.more ? "Less" : "More")) su.more = !su.more;
    if (!su.more) return;
    if (row("blocks", std::string("Blocks the way: ") + (flag(tile, "blocks") ? "yes" : "no"))) return edit({{"blocks", !flag(tile, "blocks")}});
    if (!wanted && row("art", "Own picture..."))
      return app.chooseFile("Choose a picture for this tile", {".png", ".jpg", ".jpeg", ".gif", ".webp"}, [&app, id, index](const std::string& file) {
        app.act("storyArt", {{"id", id}, {"index", index}, {"file", file}});
      });
    if (!str(tile, "art").empty() && row("noart", "Remove picture")) return edit({{"art", ""}});
  } else if (su.tab == 1) {
    ui::wrapped("Landing on this tile starts a battle with these.", x, y, w, 14, ui::theme.muted);
    y += 42;
    const json foes = list(tile, "foes");
    const int most = num(info, "maxFoes", 3);
    // The whole list is written each time; an enemy left as it was keeps its role.
    auto written = [foes](int slot, const json& changed_) {
      json out = json::array();
      for (int i = 0; i <= std::max(slot, static_cast<int>(foes.size()) - 1); i++) {
        json f = i < static_cast<int>(foes.size())
                     ? json{{"cardId", flag(foes[i], "unknown") ? "unknown" : str(foes[i], "cardId")},
                            {"name", str(foes[i], "name")},
                            {"strength", num(foes[i], "strength", 1)},
                            {"role", foes[i].value("role", json())}}
                     : json{{"cardId", ""}, {"name", ""}, {"strength", 1}};
        if (i == slot) {
          if (changed_.is_null()) continue;
          if (changed_.contains("cardId")) f.erase("role");
          f.update(changed_);
        }
        if (!f["role"].is_string()) f.erase("role");
        out.push_back(f);
      }
      return out;
    };
    for (int i = 0; i < most && i <= static_cast<int>(foes.size()); i++) {
      const std::string n = std::to_string(i);
      if (i == static_cast<int>(foes.size())) {
        heading("Enemy " + std::to_string(i + 1));
        if (row("foeadd", "+ Add an enemy")) return edit({{"foes", written(i, json{{"strength", 1}, {"name", "Enemy"}})}});
        break;
      }
      const json& f = foes[i];
      heading("Enemy " + std::to_string(i + 1));
      const std::string card = flag(f, "unknown") ? "Unknown character" : app.card(str(f, "cardId")) ? str(*app.card(str(f, "cardId")), "name") : "No card";
      if (row("foecard" + n, "Card: " + card))
        return pickCard(app, "Which card is this enemy?", {{"No card", ""}}, [edit, written, i](const std::string& c) {
          edit({{"foes", written(i, json{{"cardId", c}})}});
        }, roleOf(app, id, f));
      if (row("foename" + n, "Name: " + (str(f, "name").empty() ? std::string("(the card's)") : str(f, "name"))))
        return app.type("Name (optional)", str(f, "name"), 60, [edit, written, i](const std::string& name) { edit({{"foes", written(i, json{{"name", name}})}}); });
      const int strength = num(f, "strength", 1);
      ui::text("Strength " + std::to_string(strength), x, y + 8, 15, ui::theme.text);
      if (ui::button("e:weaker" + n, {x + 110, y, 44, 34}, "-", {strength > 1, false, false, 18, ""})) return edit({{"foes", written(i, json{{"strength", strength - 1}})}});
      if (ui::button("e:stronger" + n, {x + 160, y, 44, 34}, "+", {strength < 10, false, false, 18, ""})) return edit({{"foes", written(i, json{{"strength", strength + 1}})}});
      if (ui::button("e:nofoe" + n, {x + 210, y, 70, 34}, "Remove", {true, false, false, 14, ""})) return edit({{"foes", written(i, json())}});
      y += 46;
    }
  } else {
    const bool door = tile.contains("door") && tile["door"].is_number();
    heading("Door: joins two tiles, both ways");
    if (door) {
      ui::text("Leads to " + placeName(story, info, num(tile, "door")), x, y, 14, ui::theme.text, w);
      y += 22;
    }
    if (row("door", "Pick where it leads")) {
      su.link = "door";
      su.linkFrom = index;
      return;
    }
    if (door && row("nodoor", "Remove door")) return edit({{"door", nullptr}});
    heading("Treasure found here");
    const std::string chest = str(tile, "chest");
    if (row("chest", chest.empty() ? "(none)" : chest)) return app.type("An item found here", chest, 40, [edit](const std::string& t) { edit({{"chest", t}}); });
    heading("Locked until");
    const json needs = tile.value("needs", json());
    const bool locked = needs.is_object();
    const std::string item = str(needs, "item");
    if (row("need", item.empty() ? "An item: (none)" : "An item: " + item))
      return app.type("An item needed to come here", item, 40, [edit](const std::string& t) { edit({{"needs", json{{"item", t}}}}); });
    if (locked && needs.contains("at") && needs["at"].is_number()) {
      ui::text("Visit " + placeName(story, info, num(needs, "at")) + " first", x, y, 14, ui::theme.text, w);
      y += 22;
    }
    if (row("visit", "Pick a tile to visit first")) {
      su.link = "need";
      su.linkFrom = index;
      return;
    }
    if (locked) {
      if (row("unlock", "Remove lock")) return edit({{"needs", nullptr}});
      const std::string words_ = str(tile, "locked");
      if (row("lockwords", words_.empty() ? "Words while locked: (none)" : words_))
        return app.type("What to say while locked", words_, 600, [edit](const std::string& t) { edit({{"locked", t}}); });
    }
    if (row("ending", std::string("The story ends here: ") + (flag(tile, "ending") ? "yes" : "no"))) return edit({{"ending", !flag(tile, "ending")}});
  }
}

static void editor(App& app, const json& story, const json& info) {
  const std::string id = str(story, "id");
  if (app.back()) {
    if (!su.link.empty()) su.link.clear();
    else if (su.holding >= 0) su.holding = -1;
    else return openStory("", "edit");
  }
  const json& maps = list(story, "maps");
  if (su.map >= static_cast<int>(maps.size())) su.map = 0;
  bool ready = false, any = false;
  for (const auto& s : app.query("storyList"))
    if (str(s, "id") == id) ready = flag(s, "playable"), any = num(s, "cards") > 0;

  if (ui::button("e:games", {204, 10, 110, 36}, "My stories")) return openStory("", "edit");
  if (ui::button("e:title", {322, 10, 330, 36}, str(story, "title")))
    return app.type("Story title", str(story, "title"), 60, [&app, id](const std::string& t) { app.act("storyTitle", {{"id", id}, {"title", t}}); });
  if (ui::button("e:play", {660, 10, 120, 36}, "Playtest", {ready, true, false, 16, ""})) return playStory(app, id, true);
  if (ui::button("e:heroes", {788, 10, 160, 36}, "Heroes (" + std::to_string(list(story, "party").size()) + ")")) return openStory(id, "heroes");

  // Brushes: what a press on the table does.
  std::vector<std::pair<std::string, std::string>> brushes = {{"select", "Select"}, {"move", "Move"}, {"start", "Start"}, {"erase", "Eraser"}};
  for (const auto& k : list(info, "kinds")) brushes.push_back({str(k, "id"), str(k, "icon") + " " + str(k, "name")});
  for (int i = 0; i < static_cast<int>(brushes.size()); i++) {
    SDL_Rect r{204 + (i % 5) * 150, 52 + (i / 5) * 36, 144, 32};
    if (ui::button("e:brush" + brushes[i].first, r, brushes[i].second, {true, su.brush == brushes[i].first, false, 15, ""}))
      su.brush = brushes[i].first, su.holding = -1;
  }

  // Maps, once there is a tile to speak of.
  const int most = num(info, "maxMaps", 10);
  const std::string mapName = su.map < static_cast<int>(maps.size()) ? maps[su.map].get<std::string>() : "";
  if (any || maps.size() > 1) {
    if (ui::button("e:map<", {204, 126, 40, 32}, "\xe2\x97\x80", {su.map > 0, false, false, 14, ""})) su.map--, su.at = -1;
    if (ui::button("e:mapname", {250, 126, 250, 32}, mapName + "  (" + std::to_string(su.map + 1) + "/" + std::to_string(maps.size()) + ")", {true, false, false, 15, ""})) {
      const int map = su.map;
      return app.type("Map name", mapName, 60, [&app, id, map](const std::string& n) { app.act("storyMapName", {{"id", id}, {"map", map}, {"name", n}}); });
    }
    if (ui::button("e:map>", {506, 126, 40, 32}, "\xe2\x96\xb6", {su.map + 1 < static_cast<int>(maps.size()), false, false, 14, ""})) su.map++, su.at = -1;
    if (ui::button("e:mapadd", {560, 126, 140, 32}, "+ Add map", {static_cast<int>(maps.size()) < most, false, false, 15, ""})) {
      const int next = static_cast<int>(maps.size());
      if (app.act("storyMapAdd", {{"id", id}})) su.map = next, su.at = -1;
      return;
    }
    if (ui::button("e:mapdel", {708, 126, 140, 32}, "Delete map", {maps.size() > 1, false, false, 15, ""})) {
      const int map = su.map;
      return app.sure("Delete " + mapName + " and every tile on it?", [&app, id, map] {
        su.map = 0;
        su.at = su.holding = -1;
        su.link.clear();
        app.act("storyMapDelete", {{"id", id}, {"map", map}});
      });
    }
  }
  const bool laying = su.brush != "select" && su.brush != "move" && su.brush != "start" && su.brush != "erase";
  std::string hint = !su.link.empty() ? std::string("Now press the tile ") + (su.link == "door" ? "the door leads to." : "to visit first.") + " You can change maps."
                     : !any ? (laying ? "Press the table to lay tiles." : "Choose a land, then press the table.")
                     : !ready ? (su.brush == "start" ? "Press a tile to start there." : "Choose Start, then press a tile.")
                     : su.brush == "select" ? "Press a tile to write on it. Press Playtest when ready." : "Choose Select, then press a tile to write.";
  ui::text(hint, 204, 164, 14, su.link.empty() ? ui::theme.muted : ui::theme.gold, 750);

  const int width = num(info, "width", 12), height = num(info, "height", 8), size = width * height;
  const int start = story.contains("start") && story["start"].is_number() ? num(story, "start") : -1;
  for (int k = 0; k < size; k++) {
    const int i = su.map * size + k;
    SDL_Rect r{204 + (k % width) * 63, 188 + (k / width) * 65, 60, 62};
    const json* tile = tileAt(story, i);
    const std::string key = "tile:" + std::to_string(i);
    bool hit = ui::area(key, r);
    if (tile) face(app, *tile, r, info, true);
    else ui::box(r, ui::theme.card, ui::theme.line, 6, 1);
    if (i == start) ui::text("\xf0\x9f\x9a\xa9", r.x + r.w - 20, r.y + 2, 16, ui::theme.text);
    if (su.at == i || su.holding == i) frame(r, ui::theme.gold, 3);
    ui::outline(key, r);
    if (!hit) continue;
    if (!su.link.empty()) {
      const std::string kind = su.link;
      const int from = su.linkFrom;
      su.link.clear();
      if (i != from) {
        app.act("storyEdit", {{"id", id}, {"index", from}, {"changes", kind == "door" ? json{{"door", i}} : json{{"needs", json{{"at", i}}}}}});
        return;
      }
    }
    su.at = i;
    if (su.brush == "move") {
      if (su.holding < 0) {
        if (tile) su.holding = i;
      } else {
        const int from = su.holding;
        su.holding = -1;
        if (from != i) app.act("storyMove", {{"id", id}, {"from", from}, {"to", i}});
      }
    } else if (su.brush == "start") {
      app.act("storyStart", {{"id", id}, {"index", i}});
    } else if (su.brush != "select") {
      app.act("storyPaint", {{"id", id}, {"index", i}, {"kind", su.brush == "erase" ? std::string() : su.brush}});
    }
    return;
  }
  cardPanel(app, story, info);
}

// ---- Playing ----

static void battle(App& app, const json& story, const json& run, const json& info) {
  const std::string id = str(story, "id");
  const json& fight = run["battle"];
  const json& foes = list(fight, "foes");
  const json& party = list(fight, "heroes");
  app.heading("Battle · " + str(story, "title"));
  if (su.target >= static_cast<int>(foes.size()) || !num(foes[su.target], "hp"))
    for (int i = static_cast<int>(foes.size()) - 1; i >= 0; i--)
      if (num(foes[i], "hp") > 0) su.target = i;
  auto fighter = [&](const json& f, int x, int y, bool marked) {
    ui::box({x, y, 240, 150}, ui::theme.card, marked ? ui::theme.gold : ui::theme.border, 10, marked ? 3 : 1);
    portrait(app, f, {x + 8, y + 8, 80, 100});
    ui::wrapped(whoName(app, f), x + 96, y + 12, 136, 16, ui::theme.text, true);
    ui::bar({x + 8, y + 116, 224, 10}, num(f, "hp") / static_cast<double>(std::max(1, num(f, "max", 1))), ui::rgb(num(f, "hp") ? 0x3fbf7f : 0x883344));
    ui::text(std::to_string(num(f, "hp")) + "/" + std::to_string(num(f, "max")) + " HP", x + 8, y + 128, 14, ui::theme.muted);
  };
  ui::text("Enemies: press one to aim at it", 204, 54, 15, ui::theme.muted);
  for (int i = 0; i < static_cast<int>(foes.size()); i++) {
    const std::string key = "b:foe" + std::to_string(i);
    SDL_Rect r{204 + i * 252, 76, 240, 150};
    if (ui::area(key, r, num(foes[i], "hp") > 0)) su.target = i;
    fighter(foes[i], r.x, r.y, i == su.target);
    ui::outline(key, r);
  }
  ui::text("Your heroes", 204, 236, 15, ui::theme.muted);
  const int turn = num(fight, "turn");
  for (int i = 0; i < static_cast<int>(party.size()); i++) fighter(party[i], 204 + i * 252, 258, i == turn);
  const int gems = num(fight, "gems");
  std::string diamonds;
  for (int i = 0; i < gems; i++) diamonds += "\xe2\x97\x86";
  const std::string actor = turn < static_cast<int>(party.size()) ? whoName(app, party[turn]) : "";
  ui::text(actor + "'s turn · Gems " + (gems ? diamonds : "none"), 204, 424, 18, ui::theme.gold, 0, true);
  int x = 204;
  if (!ui::shown("b:strike")) ui::focus("b:strike"); // a fight opens on an attack
  for (const auto& m : list(info, "moves")) {
    const int cost = num(m, "cost");
    const std::string move = str(m, "id");
    if (ui::button("b:" + move, {x, 456, 160, 46}, str(m, "name") + (cost ? " \xe2\x97\x86" + std::to_string(cost) : ""), {gems >= cost, move == "strike", false, 17, ""})) {
      app.act("storyFight", {{"id", id}, {"move", move}, {"target", su.target}});
      return;
    }
    ui::wrapped(str(m, "about"), x + 2, 508, 156, 12, ui::theme.muted);
    x += 170;
  }
  if (ui::button("b:flee", {x, 456, 130, 46}, "Flee")) {
    app.act("storyFlee", {{"id", id}});
    return;
  }
  int y = 556;
  const json& log = list(fight, "log");
  for (size_t i = log.size() > 6 ? log.size() - 6 : 0; i < log.size(); i++) y = ui::wrapped(log[i].get<std::string>(), 204, y, 1040, 15, ui::theme.text) + 2;
}

static void play(App& app, const json& story, const json& info) {
  const std::string id = str(story, "id"), mode = flag(story, "done") ? "play" : "test";
  const json run = story.value(mode, json());
  if (!run.is_object()) return library(app);
  if (run.contains("battle") && run["battle"].is_object()) return battle(app, story, run, info);
  const int width = num(info, "width", 12), height = num(info, "height", 8), size = width * height;
  const int at = num(run, "at"), map = at / size;
  const json& maps = list(story, "maps");
  const bool done = flag(story, "done"), ended = flag(run, "ended");
  app.heading(str(story, "title") + (maps.size() > 1 && map < static_cast<int>(maps.size()) ? " · " + maps[map].get<std::string>() : ""));
  auto leave = [&] { openStory(done ? "" : id, "edit"); };
  if (app.back() || ui::button("p:back", {968, 10, 180, 36}, done ? "My stories" : "Back to building")) return leave();
  if (ui::button("p:over", {1156, 10, 116, 36}, "Start over")) {
    if (!done) return playStory(app, id, true);
    return app.sure("Lose your progress?", [&app, id] { playStory(app, id, true); });
  }
  auto has = [&](const char* key, int i) {
    const json& all = list(run, key);
    return std::find(all.begin(), all.end(), i) != all.end();
  };
  const json ways = app.query("storyWays", id, mode);
  auto open = [&](int i) { return std::find(ways.begin(), ways.end(), i) != ways.end(); };
  auto walk = [&](int i) {
    su.line = 0;
    app.act("storyStep", {{"id", id}, {"index", i}});
  };
  // The pad's directions walk the piece; the choice stays off the table.
  const int dx = app.in.dx, dy = app.in.dy;
  int to = -1;
  if (dx && at % width + dx >= 0 && at % width + dx < width) to = at + dx;
  if (dy && at % size / width + dy >= 0 && at % size / width + dy < height) to = at + dy * width;
  const bool walking = (dx || dy) && ui::focused().rfind("p:table", 0) == 0;
  if (walking) ui::stay();
  // Up with no card to walk to leaves the table, for the buttons above it.
  if (walking && dy < 0 && !(to >= 0 && open(to))) ui::focus("p:back");
  // And Down from those buttons goes back to the table.
  if (dy > 0 && (ui::focused() == "p:back" || ui::focused() == "p:over")) ui::focus("p:table"), ui::stay();

  SDL_Rect table{204, 56, width * 64, height * 66};
  // A tap says which card; the pad chooses the table as one thing.
  int tx, ty;
  const bool touched = ui::takeTap(table, tx, ty);
  const bool read = ui::area("p:table", table) && !touched;
  for (int k = 0; k < size; k++) {
    const int i = map * size + k;
    SDL_Rect r{204 + (k % width) * 64, 56 + (k / width) * 66, 61, 63};
    const json* found = tileAt(story, i);
    if (!found) {
      ui::box(r, ui::theme.bg, ui::theme.line, 6, 1);
      continue;
    }
    if (!has("seen", i)) {
      ui::box(r, ui::rgb(0x4a3660), ui::theme.border, 6, 2);
      ui::centered("\xe2\x9c\xa6", r, 22, ui::theme.muted);
    } else {
      json tile = *found;
      if (has("beaten", i)) tile.erase("foes");
      if (has("opened", i)) tile.erase("chest");
      face(app, tile, r, info, false);
    }
    if (open(i)) frame(r, ui::rgb(0x3fbf7f), 3);
    if (i == at) ui::text("\xe2\x99\x9f", r.x + r.w - 24, r.y + r.h - 34, 28, ui::theme.gold, 0, true);
    if (touched && tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h && open(i)) return walk(i);
  }
  ui::outline("p:table", table);
  if (walking && to >= 0 && open(to)) return walk(to);

  const json roles = app.query("storyRoles", id);
  // The cast card's name, or the typed one, where the words say [Unknown character n].
  auto filled = [&](std::string words) {
    for (const auto& role : roles) {
      const json* c = app.card(str(role, "cardId"));
      const std::string tag = "[Unknown character " + str(role, "key", "r?").substr(1) + "]", name = c ? str(*c, "name") : str(role, "called");
      if (name.empty() || name.find(tag) != std::string::npos) continue;
      for (size_t i = words.find(tag); i != std::string::npos; i = words.find(tag, i + name.size())) words.replace(i, tag.size(), name);
    }
    return words;
  };
  auto speaker = [&](const json& tile) {
    if (!flag(tile, "unknown") || str(tile, "role").size() < 2) return whoName(app, tile);
    const std::string name = filled("[" + whoName(app, tile) + "]");
    return name[0] == '[' ? whoName(app, tile) : name;
  };

  // What the card under the piece has to say: the narrator, then the dialogue.
  const json* here = tileAt(story, at);
  std::vector<std::pair<std::string, std::string>> said;
  if (here) {
    if (!str(*here, "text").empty()) said.push_back({"", filled(str(*here, "text"))});
    const bool someone = flag(*here, "unknown") || !str(*here, "cardId").empty();
    for (const auto& l : list(*here, "lines"))
      if (l.is_string()) said.push_back({someone ? speaker(*here) : "", filled(l.get<std::string>())});
  }
  ui::box({204, 590, 1068, 122}, ui::theme.panel, ui::theme.border, 10);
  int textX = 220;
  if (here && (flag(*here, "unknown") || !str(*here, "cardId").empty())) portrait(app, *here, {212, 596, 84, 110}), textX = 308;
  if (ended) {
    ui::text("The End", textX, 630, 30, ui::theme.gold, 0, true);
  } else if (said.empty()) {
    ui::text("Nothing stirs here.", textX, 610, 17, ui::theme.muted);
  } else {
    const int line = std::min(su.line, static_cast<int>(said.size()) - 1);
    ui::text(said[line].first, textX, 600, 17, ui::theme.gold, 0, true);
    ui::wrapped(said[line].second, textX, 626, 1150 - textX, 16, ui::theme.text);
    if (line + 1 < static_cast<int>(said.size()) && (ui::button("p:next", {1160, 660, 100, 40}, "Next", {true, true, false, 17, ""}) || app.in.alt || read))
      su.line = line + 1;
  }
  // Beside the table: what is carried, and how to move.
  int y = 60;
  if (!list(run, "items").empty()) {
    ui::text("Carrying", 990, y, 17, ui::theme.text, 0, true);
    y += 26;
    for (const auto& item : list(run, "items")) y = ui::wrapped(filled(item.get<std::string>()), 990, y, 270, 15, ui::theme.text) + 2;
    y += 12;
  }
  const bool keys = pad::style() == pad::Style::Keyboard;
  ui::wrapped(keys ? "Click a tile next to your piece, or choose the table and use the arrow keys. Enter or Space reads on."
                   : "With the table chosen, the D-pad walks your piece. " + std::string(pad::name(pad::Button::Accept)) + " or " + pad::name(pad::Button::Alt) + " reads on.",
              990, std::max(y, 300), 270, 14, ui::theme.muted);
  ui::wrapped(done ? "Your progress is saved." : "Playtest", 990, 540, 270, 14, ui::theme.muted);
}

void App::storyReset() { su = Ui(); }

void App::story() {
  const json info = query("storyInfo");
  const json* found = su.id.empty() ? nullptr : storyNamed(*this, su.id);
  if (!found) return library(*this);
  // A copy: an action taken on this screen replaces the state it came from.
  const json now = *found;
  const bool done = flag(now, "done");
  if (su.mode == "play") return ::play(*this, now, info);
  if (su.mode == "heroes" || su.mode == "cast") {
    if (su.mode == "heroes") return heroes(*this, now, info);
    return cast(*this, now);
  }
  if (su.mode == "share") return share(*this, now);
  // A finished game is played, not edited.
  if (done) return library(*this);
  editor(*this, now, info);
}
