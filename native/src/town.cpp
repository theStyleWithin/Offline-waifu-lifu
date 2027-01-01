// The town, the farm, Free Build, homes and the people living in them.
#include <algorithm>
#include <cmath>

#include "app.hpp"

namespace {

constexpr int SIZE = 12, MAP_X = 204, MAP_W = 790, MAP_H = 484, PANEL_X = 1004, PANEL_W = 266;
constexpr float SCALE = 1.02f;
int mapY = 164;

// The top corner of a plot on the screen.
SDL_Point corner(int i) {
  int row = i / SIZE, column = i % SIZE;
  return {MAP_X + 3 + static_cast<int>(((column - row) * 32 + SIZE * 32) * SCALE), mapY + 24 + static_cast<int>(((column + row) * 16 + 40) * SCALE)};
}

void place(const std::string& name, SDL_Point at, int alpha = 255) {
  int side = static_cast<int>(96 * SCALE + 0.5f);
  ui::sprite("town-" + name, {at.x - side / 2, at.y - static_cast<int>(56 * SCALE), side, side}, alpha);
}

// A line in the side panel: a button when it has an id, plain words when not.
struct Row {
  std::string id, label, detail;
  bool enabled = true, primary = false;
  std::function<void()> go;
};

// Lines of small text under one another, a page at a time, in a box.
void rows(App& app, const std::vector<Row>& all, SDL_Rect area) {
  auto height = [&](const Row& r) {
    int detail = r.detail.empty() ? 0 : (ui::textWidth(r.detail, 14) / (area.w - 20) + 1) * 20;
    if (r.id.empty()) return (ui::textWidth(r.label, 14) / (area.w - 20) + 1) * 20 + 6 + detail;
    return 36 + detail + 4;
  };
  std::vector<size_t> starts = {0};
  int used = 0;
  for (size_t i = 0; i < all.size(); i++) {
    int h = height(all[i]);
    if (used && used + h > area.h - 44) starts.push_back(i), used = 0;
    used += h;
  }
  const int pages = static_cast<int>(starts.size());
  app.panelPage = std::max(0, std::min(app.panelPage, pages - 1));
  size_t end = app.panelPage + 1 < pages ? starts[app.panelPage + 1] : all.size();
  int y = area.y;
  for (size_t i = starts[app.panelPage]; i < end; i++) {
    const Row& r = all[i];
    if (r.id.empty()) {
      y = ui::wrapped(r.label, area.x, y, area.w, 14, ui::theme.text) + 2;
      if (!r.detail.empty()) y = ui::wrapped(r.detail, area.x, y, area.w, 13, ui::theme.muted);
      y += 4;
      continue;
    }
    // After a choice on the map the cursor goes to the first thing that can be done.
    if (app.wantPanel && r.enabled && !ui::acts(r.id)) {
      ui::focus(r.id);
      app.wantPanel = false;
    }
    if (ui::button(r.id, {area.x, y, area.w, 34}, r.label, {r.enabled, r.primary, true, 14, ""}) && r.go) {
      r.go();
      return;
    }
    y += 36;
    if (!r.detail.empty()) y = ui::wrapped(r.detail, area.x + 4, y, area.w - 4, 13, ui::theme.muted);
    y += 4;
  }
  if (pages > 1) {
    if (ui::button("rows:prev", {area.x, area.y + area.h - 34, 74, 32}, "\xe2\x97\x80", {app.panelPage > 0, false, false, 14, ""})) app.panelPage--;
    ui::centered(std::to_string(app.panelPage + 1) + " / " + std::to_string(pages), {area.x + 78, area.y + area.h - 34, area.w - 156, 32}, 14, ui::theme.muted);
    if (ui::button("rows:next", {area.x + area.w - 74, area.y + area.h - 34, 74, 32}, "\xe2\x96\xb6", {app.panelPage < pages - 1, false, false, 14, ""}))
      app.panelPage++;
  }
  app.wantPanel = false;
}

}

void App::resetTown() {
  sim = "town";
  townTab = "map";
  freeMap = "town";
  brush = "look";
  crop = "lemon";
  piece = "bed";
  plot = inside = -1;
  room = panelPage = 0;
  phase = freeDay = 1;
  watching = walking = wantPanel = false;
  walkers.clear();
}

void App::town() {
  if (!state.value("town", json()).is_object()) {
    act("foundTown");
    return;
  }
  if (watching && SDL_GetTicks() - watchedAt > 3500) {
    watchedAt = SDL_GetTicks();
    phase = (phase + 1) % 4;
    if (!phase && sim == "free") freeDay++;
  }
  walking = false;

  auto pickPlot = [this](int i) { plot = i, panelPage = 0; };
  auto switchSim = [this](const std::string& next) {
    sim = next, townTab = "map", plot = inside = -1, panelPage = 0, watching = false, brush = "look";
  };
  const char* sims[][2] = {{"town", "Town"}, {"farm", "Farm"}, {"free", "Free Build"}};
  for (int i = 0; i < 3; i++)
    if (ui::button(std::string("sim:") + sims[i][0], {204 + i * 102, 10, i == 2 ? 120 : 96, 36}, sims[i][1], {true, sim == sims[i][0], false, 16, ""})) {
      switchSim(sims[i][0]);
      return;
    }

  const bool free = sim == "free";
  const std::string which = free ? freeMap : sim;                                                       // as the rules name it
  const std::string key = free ? (freeMap == "farm" ? "freeFarm" : "freeTown") : sim;                   // as the save names it
  const json map = query("map", key);
  if (!map.is_object()) return;
  const json& tiles = list(map, "tiles");
  const json& types = list(defs, "types");
  auto typeAt = [&](int i) { return i >= 0 && i < static_cast<int>(tiles.size()) && tiles[i].is_object() ? str(tiles[i], "type") : std::string(); };
  auto info = [&](const std::string& type) -> const json& { return list(types, type.c_str()); };
  const int gold = num(state, "gold"), supplies = num(state["town"], "supplies"), science = num(state["town"], "science");
  const int day = free ? freeDay : num(state["town"], "day", 1);

  if (inside >= 0 && !flag(info(typeAt(inside)), "home")) inside = -1;

  // ---- Who is out and about ----
  const json life = query("life", key, day, phase);
  auto people = [&](std::vector<Row>& out) {
    bool anyone = !life.empty();
    if (!anyone) return;
    const char* names[] = {"Morning", "Day", "Evening", "Night"};
    for (int i = 0; i < 4; i++) {
      if (ui::button("time:" + std::to_string(i), {PANEL_X + 8 + i * 63, mapY + 10, 60, 30}, names[i], {true, phase == i, false, 12, ""})) phase = i;
    }
    if (ui::button("watch", {PANEL_X + 8, mapY + 44, PANEL_W - 16, 32}, watching ? "Stop watching" : "\xe2\x96\xb6 Watch the day", {true, watching, false, 14, ""})) {
      watching = !watching;
      watchedAt = SDL_GetTicks();
    }
    for (const auto& line : life) out.push_back({"", str(line, "name") + " " + str(line, "text") + ".", ""});
  };

  // ---- Who lives in a home ----
  auto residents = [&](std::vector<Row>& out) {
    const json who = query("residents", key, plot);
    if (!who.is_object()) return;
    const int at = plot, room_ = num(info(typeAt(plot)), "room");
    out.push_back({"home:inside", "Go inside", "", true, true, [this, at] { inside = at, room = 0, panelPage = 0; }});
    out.push_back({"", std::to_string(list(who, "living").size()) + " of " + std::to_string(room_) + " living here", ""});
    for (const auto& c : list(who, "living")) {
      const std::string id = str(c, "id"), name = str(c, "name");
      out.push_back({"see:" + id, name, "", true, false, [this, id] { viewing = id, show("character"); }});
      out.push_back({"out:" + id, "Move " + name + " out", "", true, false,
                     [this, id, which, free] { act(free ? "freeMoveOut" : "moveOut", {{"map", which}, {"characterId", id}}); }});
      if (which == "farm" && !free) {
        const bool works = flag(c, "works");
        out.push_back({"work:" + id, std::string(works ? "\xe2\x9c\x93 " : "") + name + " works the fields", "", true, works,
                       [this, id, works] { act("farmWork", {{"characterId", id}, {"working", !works}}); }});
      }
    }
    if (static_cast<int>(list(who, "living").size()) >= room_) return;
    std::vector<std::string> names, ids;
    for (const auto& c : list(who, "others")) names.push_back(str(c, "name")), ids.push_back(str(c, "id"));
    if (ids.empty()) {
      out.push_back({"", list(state, "characters").empty() ? "Keep someone from the Swiper to move them in." : "Everyone you have is already here.", ""});
      return;
    }
    out.push_back({"movein", "Move someone in...", "", true, true, [this, names, ids, which, free, at] {
                     pick("Who moves in?", names, -1, [this, ids, which, free, at](int i) {
                       act(free ? "freeMoveIn" : "moveIn", {{"map", which}, {"index", at}, {"characterId", ids[i]}});
                     });
                   }});
  };

  // ---- Inside a home ----
  if (inside >= 0) {
    const json rooms = query("rooms", key, inside);
    const json& home = list(defs, "home");
    if (!rooms.is_array() || rooms.empty()) {
      inside = -1;
      return;
    }
    if (room >= static_cast<int>(rooms.size())) room = 0;
    const json& here = rooms[room];
    if (ui::button("inside:back", {1110, 10, 160, 36}, "Back to the map") || back()) {
      backTo = inside;
      inside = -1;
      return;
    }
    ui::text("Inside the " + str(info(typeAt(inside)), "name"), 540, 18, 18, ui::theme.text, 540, true);
    for (int i = 0; i < static_cast<int>(rooms.size()); i++)
      if (ui::button("room:" + std::to_string(i), {204 + i * 89, 54, 84, 32}, "Room " + std::to_string(i + 1), {true, room == i, false, 13, ""})) room = i;
    auto change = [this, which, free](const std::string& action, json args) {
      std::string name = action;
      if (free) name = "free" + std::string(1, static_cast<char>(toupper(name[0]))) + name.substr(1);
      args["map"] = which, args["index"] = inside, args["room"] = room;
      act(name, args);
    };
    int x = 204;
    for (const char* surface : {"wall", "floor"}) {
      const json& choices = list(home, (std::string(surface) + "s").c_str());
      std::vector<std::string> names, ids;
      std::string current;
      for (const auto& [id, entry] : choices.items()) {
        ids.push_back(id), names.push_back(entry[0].get<std::string>());
        if (str(here, surface) == id) current = names.back();
      }
      const std::string label = std::string(surface) == "wall" ? "Wallpaper" : "Floor";
      const std::string field = surface;
      chooser(std::string("surface:") + surface, {x, 92, 316, 34}, label, names, current, "", [change, names, ids, field](const std::string& v) {
        auto at = std::find(names.begin(), names.end(), v);
        if (at != names.end()) change("surface", {{field, ids[at - names.begin()]}});
      });
      x += 324;
    }
    const int cell = 80, cols = num(home, "cols", 8), rowsCount = num(home, "rows", 5), wallRows = num(home, "wallRows", 2), top = 134;
    auto colour = [&](const char* set, const char* chosen) {
      const json& entry = list(list(home, set), str(here, chosen).c_str());
      return ui::rgb(hexColor(entry.is_array() && entry.size() > 1 ? entry[1].get<std::string>() : "", 0x808080));
    };
    ui::fill({204, top, cols * cell, wallRows * cell}, colour("walls", "wall"));
    ui::fill({204, top + wallRows * cell, cols * cell, (rowsCount - wallRows) * cell}, colour("floors", "floor"));
    ui::fill({204, top + wallRows * cell - 3, cols * cell, 6}, ui::rgb(0x000000, 70));
    for (int n = 1; n < rowsCount - wallRows; n++) ui::fill({204, top + (wallRows + n) * cell, cols * cell, 1}, ui::rgb(0x000000, 50));
    const json& items = list(here, "items");
    std::vector<int> open;
    for (int i = 0; i < cols * rowsCount; i++) {
      SDL_Rect r{204 + (i % cols) * cell, top + (i / cols) * cell, cell, cell};
      const std::string at = std::to_string(i), id = "cell:" + at;
      bool hit = ui::area(id, r);
      const std::string there = items.contains(at) ? str(items[at], "id") : "";
      if (!there.empty()) ui::sprite("piece-" + there, {r.x + 4, r.y + 4, cell - 8, cell - 8});
      else if (i >= cols * wallRows) open.push_back(i);
      ui::outline(id, {r.x + 4, r.y + 4, cell - 8, cell - 8});
      if (hit) {
        change("decorate", {{"cell", i}, {"item", piece == "none" ? "" : piece}});
        return;
      }
    }
    // Whoever is at home just now is somewhere in one of the rooms.
    for (const auto& line : life) {
      if (num(line, "home") != inside || num(line, "at") != inside || num(line, "room") != room || open.empty()) continue;
      size_t n = static_cast<size_t>(line["spot"].get<double>()) % open.size();
      int i = open[n];
      open.erase(open.begin() + n);
      SDL_Rect r{204 + (i % cols) * cell + 14, top + (i / cols) * cell + 2, 52, 68};
      ui::fill({r.x - 2, r.y - 2, r.w + 4, r.h + 4}, ui::rgb(0xffffff));
      if (const json* c = card(str(line, "cardId"))) art(str(*c, "art"), r);
    }
    // Furniture to choose from.
    ui::text(free ? "Pick a piece, then press a spot. Free here." : "Pick a piece, then press a spot. Taking it out gives its gold back.", 856, 58, 13,
             ui::theme.muted, 414);
    if (ui::button("piece:none", {856, 92, 414, 30}, "Remove", {true, piece == "none", false, 14, ""})) piece = "none";
    int k = 0;
    for (const auto& [id, entry] : list(home, "items").items()) {
      if (ui::button("piece:" + id, {856 + (k % 2) * 209, 128 + (k / 2) * 34, 205, 31},
                     str(entry, "name") + (free ? "" : " " + std::to_string(num(entry, "price")) + "g"), {true, piece == id, true, 13, "piece-" + id}))
        piece = id;
      k++;
    }
    const char* names[] = {"Morning", "Day", "Evening", "Night"};
    for (int i = 0; i < 4; i++)
      if (ui::button("time:" + std::to_string(i), {204 + i * 104, 542, 98, 32}, names[i], {true, phase == i, false, 14, ""})) phase = i;
    if (ui::button("watch", {628, 542, 200, 32}, watching ? "Stop watching" : "\xe2\x96\xb6 Watch the day", {true, watching, false, 14, ""})) {
      watching = !watching;
      watchedAt = SDL_GetTicks();
    }
    int y = 582;
    for (const auto& line : life) {
      if (num(line, "home") != inside || y > 690) continue;
      y = ui::wrapped(str(line, "name") + " " + str(line, "text") + ".", 204, y, 640, 14, ui::theme.muted);
    }
    return;
  }

  // ---- The rows above the map ----
  const json farmInfo = sim == "farm" ? query("farmInfo") : json();
  if (!free) {
    const std::string name = str(map, "name", sim == "farm" ? "New Farm" : "Town");
    if (ui::button("place:name", {524, 10, 250, 36}, name, {true, false, true, 16, ""}))
      type("Name this place", name, 40, [this](const std::string& v) { act(sim == "farm" ? "farmRename" : "renameTown", {{"name", v}}); });
    ui::text("Day " + std::to_string(day), 790, 19, 17, ui::theme.text, 0, true);
    if (ui::button("endday", {872, 10, 130, 36}, "End day \xe2\x96\xb8", {true, true, false, 16, ""})) {
      act("endDay");
      return;
    }
  }
  if (sim == "town") {
    mapY = 164;
    const json sums = query("townInfo");
    const json& town = state["town"];
    const json& made = list(sums, "made");
    int x = 204;
    auto stat = [&](const std::string& value, const char* label) {
      statBox(x, 54, 112, value, label);
      x += 118;
    };
    stat(std::to_string(num(town, "food")) + " (" + plus(num(made, "food")) + ")", "Food");
    stat(std::to_string(supplies) + " (" + plus(num(made, "supplies")) + ")", "Supplies");
    stat(std::to_string(science) + " (" + plus(num(made, "science")) + ")", "Science");
    stat(std::to_string(num(sums, "defense")), "Defense");
    stat(std::to_string(num(town, "pop")) + " / " + std::to_string(num(sums, "capacity")), "People");
    stat(std::to_string(num(sums, "staffing")) + "%", "Staffed");
    const char* tabs[][2] = {{"map", "Map"}, {"missions", "Missions"}, {"farms", "Groves"}};
    for (int i = 0; i < 3; i++)
      if (ui::button(std::string("tt:") + tabs[i][0], {918 + i * 119, 61, 113, 36}, tabs[i][1], {true, townTab == tabs[i][0], false, 15, ""}))
        townTab = tabs[i][0], plot = -1, panelPage = 0;
    std::string log;
    for (const auto& line : list(town, "log")) log += line.get<std::string>() + " ";
    ui::wrapped(log, 204, 112, 1060, 14, ui::theme.gold);
  } else if (sim == "farm") {
    mapY = 164;
    const json& farm = map;
    const int workers = static_cast<int>(list(farm, "workers").size());
    const json& crops = list(defs, "crops");
    std::vector<std::string> cropNames, cropIds;
    std::string current;
    for (const auto& [id, c] : crops.items()) {
      cropIds.push_back(id), cropNames.push_back(str(c, "name"));
      if (id == crop) current = str(c, "name");
    }
    chooser("farm:crop", {204, 56, 230, 36}, "Crop", cropNames, current, "", [this, cropNames, cropIds](const std::string& v) {
      auto at = std::find(cropNames.begin(), cropNames.end(), v);
      if (at != cropNames.end()) crop = cropIds[at - cropNames.begin()];
    });
    if (ui::button("farm:plant", {442, 56, 230, 36}, "Plant every empty field", {num(farmInfo, "empty") > 0, false, false, 15, ""})) {
      act("farmPlant", {{"crop", crop}});
      return;
    }
    if (ui::button("farm:harvest", {680, 56, 200, 36}, "Harvest everything", {num(farmInfo, "ripe") > 0, true, false, 15, ""})) {
      act("farmHarvest");
      return;
    }
    if (ui::button("farm:store", {888, 56, 180, 36}, townTab == "store" ? "Back to the map" : "Farm store", {true, townTab == "store", false, 15, ""}))
      townTab = townTab == "store" ? "map" : "store", page = 0;
    ui::text(std::to_string(workers) + " farmhands can tend " + std::to_string(workers * num(defs, "perWorker", 3)) + " fields a day · " +
                 std::to_string(num(farmInfo, "growing")) + " growing · " + std::to_string(supplies) + " supplies",
             204, 100, 15, ui::theme.muted, 1060);
    std::string log;
    for (const auto& line : list(state["town"], "log")) log += line.get<std::string>() + " ";
    ui::wrapped(log, 204, 124, 1060, 14, ui::theme.gold);
  } else {
    mapY = 204;
    for (int i = 0; i < 2; i++) {
      const char* m = i ? "farm" : "town";
      if (ui::button(std::string("free:") + m, {524 + i * 128, 10, 122, 36}, i ? "Free farm" : "Free town", {true, freeMap == m, false, 15, ""})) {
        freeMap = m, plot = -1, brush = "look", panelPage = 0;
        return;
      }
    }
    const std::string name = str(map, "name");
    if (ui::button("free:name", {786, 10, 290, 36}, name, {true, false, true, 16, ""}))
      type("Name this place", name, 40, [this](const std::string& v) { act("freeRename", {{"map", freeMap}, {"name", v}}); });
    if (ui::button("free:reset", {1084, 10, 186, 36}, "Clear everything", {true, false, false, 15, ""}))
      sure("Erase the whole Free Build " + freeMap + "?", [this] {
        plot = -1;
        act("freeReset", {{"map", freeMap}});
      });
    struct Brush { std::string id, name, icon; };
    std::vector<Brush> brushes = {{"look", "Look / move in", "town-icon-look"}, {"", "Eraser", "town-icon-eraser"}};
    const bool farm = freeMap == "farm";
    if (farm) {
      brushes.push_back({"field", "Empty field", "town-icon-field"});
      for (const auto& [id, c] : list(defs, "crops").items()) brushes.push_back({"field:" + id, str(c, "name"), "town-icon-" + id});
    }
    for (const auto& [id, t] : types.items())
      if (farm ? flag(t, "home") || id == "barn" || id == "road" : !flag(t, "farmOnly"))
        brushes.push_back({id, str(t, "name"), str(t, "icon").empty() ? "" : "town-icon-" + id});
    for (int i = 0; i < static_cast<int>(brushes.size()); i++)
      if (ui::button("brush:" + brushes[i].id, {204 + (i % 7) * 153, 54 + (i / 7) * 36, 149, 32}, brushes[i].name,
                     {true, brush == brushes[i].id, true, 12, brushes[i].icon}))
        brush = brushes[i].id;
  }

  // ---- Lists in place of the map ----
  if (sim == "town" && townTab == "missions") {
    const json missions = query("missions");
    ui::text("Prestige " + std::to_string(num(missions, "prestige")) + " · " + std::to_string(num(missions, "done")) + " of " +
                 std::to_string(num(missions, "total")) + " missions done. Finish them all for the next prestige.",
             204, 140, 16, ui::theme.text);
    ui::bar({204, 166, 1064, 8}, num(missions, "done") / static_cast<double>(std::max(1, num(missions, "total", 1))), ui::theme.accent);
    const json& open = list(missions, "open");
    if (open.empty()) ui::text("No missions open. Build something new.", 204, 190, 17, ui::theme.muted);
    const int per = 8;
    pager(static_cast<int>(open.size()), per);
    for (int i = page * per; i < static_cast<int>(open.size()) && i < page * per + per; i++) {
      const json& m = open[i];
      const int y = 184 + (i - page * per) * 58;
      ui::round({204, y, 1064, 52}, ui::theme.card, 10);
      ui::text(str(m, "icon"), 214, y + 12, 26, ui::theme.text);
      ui::text(str(m, "name"), 254, y + 7, 17, ui::theme.text, 400, true);
      ui::text(str(m, "building") + " · needs " + std::to_string(num(m, "need")) + " power (level + 2 × " + str(m, "stat") + ")", 254, y + 30, 14, ui::theme.muted, 460);
      const std::string running = str(m, "running"), id = str(m, "id"), name = str(m, "name");
      const json& able = list(m, "able");
      if (!running.empty()) {
        ui::text(running + " is on it. Back at day's end.", 760, y + 17, 15, ui::theme.gold, 500);
      } else if (able.empty()) {
        ui::text("Nobody free is strong enough.", 760, y + 17, 15, ui::theme.muted, 500);
      } else if (ui::button("m:" + id, {1070, y + 8, 188, 36}, "Send someone...", {true, true, false, 15, ""})) {
        std::vector<std::string> names, ids;
        for (const auto& c : able) names.push_back(str(c, "name")), ids.push_back(str(c, "id"));
        pick("Who goes on " + name + "?", names, -1, [this, id, ids](int k) { act("mission", {{"missionId", id}, {"characterId", ids[k]}}); });
        return;
      }
    }
    return;
  }
  if (sim == "town" && townTab == "farms") {
    const json sums = query("townInfo");
    if (ui::button("grove:all", {204, 144, 220, 40}, "Harvest everything", {!list(sums, "ripe").empty(), true, false, 16, ""})) {
      act("harvest");
      return;
    }
    const json& picked = list(state["town"], "harvested");
    int k = 0;
    for (int i = 0; i < static_cast<int>(tiles.size()); i++) {
      if (typeAt(i) != "grove") continue;
      const int x = 204 + (k % 4) * 268, y = 196 + (k / 4) * 48;
      if (y > 660) break;
      const bool done = std::find(picked.begin(), picked.end(), i) != picked.end();
      ui::round({x, y, 260, 42}, ui::theme.card, 10);
      ui::text("\xf0\x9f\x8c\xb3 Grove · level " + std::to_string(num(tiles[i], "level", 1)) + " · " + (done ? "picked" : "ready"), x + 10, y + 12, 15,
               done ? ui::theme.muted : ui::theme.text, 244);
      k++;
    }
    return;
  }
  if (sim == "farm" && townTab == "store") {
    const json& store = list(map, "store");
    const json& crops = list(defs, "crops");
    if (store.empty()) {
      ui::text("Nothing harvested yet. Selling what you grow earns gold.", 204, 150, 17, ui::theme.muted);
      return;
    }
    if (ui::button("store:all", {204, 144, 320, 40}, "Sell everything for " + std::to_string(num(farmInfo, "worth")) + "g", {true, true, false, 16, ""})) {
      act("farmSellAll");
      return;
    }
    int y = 196;
    for (const auto& [id, amount] : store.items()) {
      const json& c = list(crops, id.c_str());
      const int n = amount.get<int>();
      ui::round({204, y, 1064, 54}, ui::theme.card, 10);
      ui::text(str(c, "icon") + " " + str(c, "name") + " · " + std::to_string(n) + " in the store", 216, y + 17, 17, ui::theme.text, 440);
      if (ui::button("sell:" + id, {680, y + 8, 180, 38}, "Sell for " + std::to_string(n * num(c, "sell")) + "g", {true, true, false, 15, ""})) {
        act("farmSell", {{"crop", id}});
        return;
      }
      if (ui::button("bag:" + id, {868, y + 8, 180, 38}, "To my items", {true, false, false, 15, ""})) {
        act("farmToItems", {{"crop", id}});
        return;
      }
      if (ui::button("feed:" + id, {1056, y + 8, 200, 38}, "Town food +" + std::to_string(n * 2), {true, false, false, 15, ""})) {
        act("farmToTown", {{"crop", id}});
        return;
      }
      y += 62;
    }
    return;
  }

  // ---- The map ----
  auto choose = [&](int i) {
    pickPlot(i);
    ui::focus("g:" + std::to_string(i));
    if (free && brush != "look") {
      // With a brush in hand the cursor stays on the map, ready for the next plot.
      const size_t cut = brush.find(':');
      json args = {{"map", freeMap}, {"index", i}, {"type", brush.substr(0, cut)}};
      if (cut != std::string::npos) args["crop"] = brush.substr(cut + 1);
      act("freePaint", args);
      return;
    }
    wantPanel = true;
    backTo = i; // on the map next frame, where it stays if every action would spend
  };
  ui::round({MAP_X, mapY, MAP_W, MAP_H}, ui::rgb(0x7fc4e8), 14);
  // A finger picks the diamond it lands on.
  int tx, ty;
  if (ui::takeTap({MAP_X, mapY, MAP_W, MAP_H}, tx, ty)) {
    float dx = (tx - corner(0).x) / (32 * SCALE), dy = (ty - corner(0).y) / (16 * SCALE);
    int column = static_cast<int>(std::floor((dy + dx) / 2)), row = static_cast<int>(std::floor((dy - dx) / 2));
    if (column >= 0 && row >= 0 && column < SIZE && row < SIZE) return choose(row * SIZE + column);
  }
  if (backTo >= 0) ui::focus("g:" + std::to_string(backTo)), backTo = -1;
  // The pad walks the grid: left and right along a row, up and down a column.
  std::string at = ui::focused();
  if (at.compare(0, 2, "g:") == 0 && (in.dx || in.dy)) {
    int i = std::stoi(at.substr(2)), column = i % SIZE + in.dx, row = i / SIZE + in.dy;
    if (column >= 0 && row >= 0 && column < SIZE && row < SIZE) {
      ui::focus("g:" + std::to_string(row * SIZE + column));
      ui::stay();
    }
  }
  const json& crops = list(defs, "crops");
  const json& picked = list(map, "harvested");
  // Back to front, so nearer buildings cover farther ones.
  for (int sum = 0; sum < 2 * SIZE - 1; sum++)
    for (int row = 0; row < SIZE; row++) {
      int column = sum - row;
      if (column < 0 || column >= SIZE) continue;
      int i = row * SIZE + column;
      SDL_Point p = corner(i);
      const std::string id = "g:" + std::to_string(i);
      if (ui::area(id, {p.x - 17, p.y + 7, 34, 18})) return choose(i);
      const std::string kind = typeAt(i);
      const bool mine = i == plot || ui::focused() == id;
      place(mine ? "chosen" : kind == "road" ? "road" : kind == "field" ? "soil" : "grass", p);
      if (kind == "field") {
        const std::string grown = str(tiles[i], "crop");
        if (!grown.empty()) place(num(tiles[i], "age") >= num(list(crops, grown.c_str()), "days", 1) ? "crop-" + grown : "sprout", p);
        continue;
      }
      if (kind.empty() || kind == "road") continue;
      const bool faded = kind == "grove" && std::find(picked.begin(), picked.end(), i) != picked.end();
      // Homes have one picture; everything else has one for each level.
      const int level = flag(info(kind), "home") ? 1 : std::max(1, std::min(num(tiles[i], "level", 1), 3));
      place(kind + "-" + std::to_string(level), p, faded ? 90 : 255);
    }
  // Everyone who is out, walking from where they were last.
  std::map<int, int> crowd;
  for (const auto& line : life) {
    const int spot = num(line, "at"), here = crowd[spot]++;
    SDL_Point top = corner(spot);
    static const int spread[] = {0, -16, 16, -8, 8};
    SDL_Point to{top.x - 9 + spread[here % 5], top.y + 4 + (here % 3) * 4};
    // At night everyone at home is indoors.
    if (phase == 3 && spot == num(line, "home")) {
      if (!here) ui::text("\xf0\x9f\x92\xa4", to.x + 14, to.y - 14, 16, ui::theme.text);
      continue;
    }
    Walker& w = walkers.emplace(key + ":" + str(line, "id"), Walker{to, to, 0}).first->second;
    const double gone = std::min(1.0, (SDL_GetTicks() - w.since) / 1400.0);
    SDL_Point now{static_cast<int>(w.from.x + (w.to.x - w.from.x) * gone), static_cast<int>(w.from.y + (w.to.y - w.from.y) * gone)};
    if (w.to.x != to.x || w.to.y != to.y) w = {now, to, SDL_GetTicks()}, walking = true;
    else if (gone < 1) walking = true;
    SDL_Rect r{now.x, now.y, 18, 24};
    ui::fill({r.x - 1, r.y - 1, r.w + 2, r.h + 2}, ui::rgb(0xffffff));
    if (const json* c = card(str(line, "cardId"))) art(str(*c, "art"), r);
  }
  const std::string now = ui::focused();
  if (now.compare(0, 2, "g:") == 0) {
    SDL_Point p = corner(std::stoi(now.substr(2)));
    ui::round({p.x - 5, p.y + static_cast<int>(16 * SCALE) - 5, 10, 10}, ui::rgb(0xe0588f), 5);
  }
  // B goes from the panel to the map, and from the map to the menu.
  if (back()) {
    if (now.compare(0, 2, "g:") != 0 && now.compare(0, 4, "nav:") != 0 && plot >= 0) ui::focus("g:" + std::to_string(plot));
    else ui::focus("nav:town");
  }

  // ---- What can be done with the chosen plot ----
  ui::round({PANEL_X, mapY, PANEL_W, MAP_H}, ui::theme.panel, 14);
  std::vector<Row> out;
  SDL_Rect area{PANEL_X + 8, mapY + 10, PANEL_W - 16, MAP_H - 18};
  const std::string kind = typeAt(plot);
  auto homes = [&](const std::string& action, int index) {
    for (const auto& [id, t] : types.items()) {
      if (!flag(t, "home")) continue;
      const bool lent = action == "farmBuild" && id == "rv" && flag(farmInfo, "freeRv");
      const int price = lent ? 0 : num(t, "gold");
      const std::string type_ = id;
      out.push_back({"build:" + id, str(t, "icon") + " " + str(t, "name") + " · " + (price ? std::to_string(price) + " gold" : "free"),
                     "Room for " + std::to_string(num(t, "room")) + ".", gold >= price, false,
                     [this, action, type_, index] { act(action, {{"index", index}, {"type", type_}}), panelPage = 0, wantPanel = true; }});
    }
  };
  const int index = plot;
  if (plot < 0) {
    if (free) out.push_back({"", "Everything is free here, and apart from your main town and farm. Pick a brush, then press plots.", ""});
    else if (sim == "farm")
      out.push_back({"", "Earn gold by farming: pick a plot, put down your free RV, move someone in and tick \"works the fields\". Then plant, End day, harvest and sell.", ""});
    else out.push_back({"", "Pick a plot to build, upgrade or clear it.", ""});
    if (!life.empty()) area.y += 74, area.h -= 74;
    people(out);
  } else if (free) {
    if (brush == "look" && flag(info(kind), "home")) {
      out.push_back({"", str(info(kind), "name"), ""});
      residents(out);
    } else {
      out.push_back({"", "With Look / move in chosen, press a home to see who lives there.", ""});
    }
  } else if (sim == "town") {
    if (kind.empty()) {
      out.push_back({"", "Empty plot", ""});
      for (const auto& [id, t] : types.items()) {
        if (!t.contains("cost") || flag(t, "farmOnly")) continue;
        const bool locked = science < num(t, "science");
        const std::string type_ = id;
        out.push_back({"build:" + id, str(t, "icon") + " " + str(t, "name") + " · " + std::to_string(num(t, "cost")) + " supplies",
                       locked ? "Unlocks at " + std::to_string(num(t, "science")) + " science." : str(t, "about"), !locked && supplies >= num(t, "cost"), false,
                       [this, type_, index] { act("build", {{"index", index}, {"type", type_}}), panelPage = 0, wantPanel = true; }});
      }
      out.push_back({"", "Homes for your characters", ""});
      homes("build", index);
    } else {
      const json& t = info(kind);
      const int level = num(tiles[plot], "level", 1);
      out.push_back({"", str(t, "name") + (!t.contains("cost") || kind == "road" ? "" : " · level " + std::to_string(level)), str(t, "about")});
      if (flag(t, "home")) {
        residents(out);
        const std::string name = str(t, "name");
        out.push_back({"sellhome", "Sell home for " + std::to_string(num(t, "gold") / 2) + " gold", "", true, false, [this, name, index] {
                         sure("Sell the " + name + "? Anyone living there moves out.", [this, index] { act("clearPlot", {{"index", index}}); });
                       }});
      } else {
        const json sums = query("townInfo");
        if (t.contains("cost") && kind != "road" && level < num(defs, "maxTileLevel", 3)) {
          const json& costs = list(list(sums, "costs"), kind.c_str());
          const int price = level < static_cast<int>(costs.size()) ? costs[level].get<int>() : 0;
          out.push_back({"upgrade", "Upgrade · " + std::to_string(price) + " supplies", "", supplies >= price, true,
                         [this, index] { act("upgrade", {{"index", index}}); }});
        }
        const json& ripe = list(sums, "ripe");
        if (std::find(ripe.begin(), ripe.end(), plot) != ripe.end())
          out.push_back({"harvest", "Harvest", "", true, true, [this, index] { act("harvest", {{"index", index}}); }});
        if (kind != "hall") out.push_back({"clear", "Clear plot", "", true, false, [this, index] { act("clearPlot", {{"index", index}}); }});
      }
    }
  } else {
    const json& crops_ = list(defs, "crops");
    if (kind.empty()) {
      out.push_back({"", "Empty plot", ""});
      for (const char* id : {"field", "barn", "road"}) {
        const json& t = info(id);
        const std::string type_ = id;
        out.push_back({"build:" + type_, str(t, "name") + " · " + std::to_string(num(t, "cost")) + " supplies", str(t, "about"), supplies >= num(t, "cost"), false,
                       [this, type_, index] { act("farmBuild", {{"index", index}, {"type", type_}}), panelPage = 0, wantPanel = true; }});
      }
      out.push_back({"", "Homes for your farmhands", ""});
      homes("farmBuild", index);
    } else {
      const json& t = info(kind);
      const json& tile_ = tiles[plot];
      out.push_back({"", str(t, "name"), str(t, "about")});
      if (flag(t, "home")) residents(out);
      const std::string grown = str(tile_, "crop");
      if (kind == "field" && grown.empty()) {
        for (const auto& [id, c] : crops_.items()) {
          const int days = num(c, "days");
          const std::string type_ = id;
          out.push_back({"plant:" + id, "Plant " + str(c, "name"),
                         std::to_string(days) + (days == 1 ? " day" : " days") + " · " + (num(c, "seed") ? "seeds " + std::to_string(num(c, "seed")) + "g" : "free seeds") +
                             " · sells " + std::to_string(num(c, "sell")) + "g each",
                         gold >= num(c, "seed"), false, [this, type_, index] { crop = type_, act("farmPlant", {{"index", index}, {"crop", type_}}); }});
        }
      } else if (kind == "field") {
        const json& c = list(crops_, grown.c_str());
        const bool ready = num(tile_, "age") >= num(c, "days", 1);
        out.push_back({"", str(c, "name") + ": " + (ready ? "ready" : std::to_string(num(tile_, "age")) + " of " + std::to_string(num(c, "days")) + " days grown"), ""});
        if (ready) out.push_back({"harvest", "Harvest", "", true, true, [this, index] { act("farmHarvest", {{"index", index}}); }});
      }
      const bool home = flag(t, "home"), lent = flag(tile_, "free");
      const std::string name = str(t, "name");
      out.push_back({"clear", !home ? "Clear plot" : lent ? "Send the RV back" : "Sell home for " + std::to_string(num(t, "gold") / 2) + " gold", "", true, false,
                     [this, home, lent, name, grown, index] {
                       auto go = [this, index] { act("farmClear", {{"index", index}}); };
                       if (!home && grown.empty()) return go();
                       sure(home ? std::string(lent ? "Send back" : "Sell") + " the " + name + "? Anyone living there moves out." : "Clear this field and lose the crop?", go);
                     }});
    }
  }
  rows(*this, out, area);
}
