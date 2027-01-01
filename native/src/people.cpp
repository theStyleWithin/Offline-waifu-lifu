// The Swiper, your characters, parties, items and the trader.
#include <algorithm>
#include <unordered_map>

#include "app.hpp"

static std::vector<std::string> texts(const json& values, const char* key = "name") {
  std::vector<std::string> out;
  for (const auto& x : values) out.push_back(x.is_string() ? x.get<std::string>() : str(x, key));
  return out;
}

static std::string label(const json& card, const json& ch) { return str(card, "name") + " #" + std::to_string(num(ch, "serial", 1)); }

static std::string describe(const json& item) {
  if (str(item, "kind") == "food") return str(item, "flavor") + " · " + std::to_string(num(item, "xp")) + " XP";
  return str(item, "kind") == "gift" ? "+" + std::to_string(num(item, "bond")) + " bond" : str(item, "about");
}

static bool isPack(const json& item) { return str(item, "effect") == "pack" || str(item, "effect") == "rarepack"; }

void App::swiper() {
  heading("Swiper");
  if (list(state, "cards").empty()) {
    ui::text("You have no cards yet. Make your first one and someone will show up here.", 204, 60, 18, ui::theme.muted);
    if (ui::button("make", {204, 100, 200, 44}, "Make a card", {true, true, false, 18, ""})) show("cards");
    return;
  }
  const json met = state.value("encounter", json());
  if (!met.is_object()) {
    act("draw");
    return;
  }
  const json* c = card(str(met, "cardId"));
  if (!c) return;
  const int middle = 724;
  const json picture = *c;
  cardFace({middle - 180, 56, 360, 566}, picture, label(picture, met), 500);
  const bool behind = !list(state, "behind").empty(), ahead = !list(state, "ahead").empty();
  if (ui::button("prior", {middle - 240, 300, 46, 60}, "\xe2\x97\x80", {behind})) {
    act("back");
    return;
  }
  if (ui::button("after", {middle + 194, 300, 46, 60}, "\xe2\x96\xb6", {ahead})) {
    act("skip");
    return;
  }
  if (ui::button("discard", {middle - 280, 640, 130, 44}, "Discard", {true, false, false, 17, ""})) {
    act("resolve", {{"choice", "discard"}});
    return;
  }
  const json& price = query("sellPrice", str(picture, "id"));
  if (ui::button("sell", {middle - 142, 640, 170, 44}, "Sell for " + std::to_string(price.is_number() ? price.get<int>() : 0), {true, false, false, 17, ""})) {
    act("resolve", {{"choice", "sell"}});
    return;
  }
  if (ui::button("skip", {middle + 36, 640, 110, 44}, "Skip", {true, false, false, 17, ""})) {
    act("skip");
    return;
  }
  if (ui::button("keep", {middle + 154, 640, 126, 44}, "\xe2\x99\xa5 Keep", {true, true, false, 18, ""})) act("resolve", {{"choice", "keep"}});
}

void App::roster(json& chosen, int y, bool withSort) {
  int k = 0;
  auto at = [&]() {
    SDL_Rect r{204 + (k % 4) * 267, y + (k / 4) * 40, 260, 34};
    k++;
    return r;
  };
  const std::string search = str(chosen, "search");
  json* target = &chosen;
  if (ui::button("r:search", at(), search.empty() ? "Search name, artist, tag or series" : "Search: " + search, {true, false, true, 14, ""}))
    type("Search name, artist, tag or series (empty shows all)", search, 40, [this, target](const std::string& v) { (*target)["search"] = v, page = 0; });
  auto filter = [&](const char* key, const std::vector<std::string>& options, const std::string& blank) {
    std::string k2 = key;
    chooser(std::string("r:") + key, at(), "", options, str(chosen, key), blank, [this, target, k2](const std::string& v) { (*target)[k2] = v, page = 0; });
  };
  std::set<std::string> series, tags;
  for (const auto& c : list(state, "cards")) {
    if (!str(c, "series").empty()) series.insert(str(c, "series"));
    for (const auto& t : list(c, "tags")) tags.insert(t.get<std::string>());
  }
  if (!series.count(str(chosen, "series"))) chosen["series"] = "";
  if (!tags.count(str(chosen, "tag"))) chosen["tag"] = "";
  filter("rarity", texts(list(defs, "rarities")), "Any rarity");
  filter("element", texts(list(defs, "elements")), "Any element");
  filter("trait", texts(list(defs, "traits")), "Any trait");
  filter("nature", texts(list(defs, "natures")), "Any nature");
  if (!series.empty()) filter("series", {series.begin(), series.end()}, "Any series");
  if (!tags.empty()) filter("tag", {tags.begin(), tags.end()}, "Any tag");
  if (withSort)
    chooser("r:sort", at(), "Sort", {"my order", "newest", "oldest", "name", "rarity", "level", "bond"}, str(chosen, "sort"), "",
            [this, target](const std::string& v) { (*target)["sort"] = v, page = 0; });
}

void App::collection() {
  heading("Collection");
  folderBar("characters", characterFolder, 52);
  if (ui::button("arrange", {1090, 52, 180, 36}, arranging ? "Done arranging" : "Arrange", {true, arranging, false, 15, ""})) {
    arranging = !arranging;
    moving.clear();
  }
  if (arranging) ui::text(moving.empty() ? "Press someone to pick them up." : "Press where they should go.", 760, 62, 15, ui::theme.gold, 320);
  roster(filters, 96);
  json chosen = filters;
  chosen["folder"] = characterFolder;
  const json& ids = query("collection", chosen);
  const int per = 12, total = static_cast<int>(ids.size());
  ui::text(std::to_string(total) + " of " + std::to_string(list(state, "characters").size()), 204, 683, 15, ui::theme.muted);
  pager(total, per);
  if (list(state, "characters").empty())
    ui::text(list(state, "cards").empty() ? "No one here yet. Make or import a card first." : "No one here yet. Keep cards in the Swiper to see them here.", 204, 200, 18,
             ui::theme.muted);
  for (int i = page * per; i < total && i < page * per + per; i++) {
    int k = i - page * per;
    const std::string id = ids[i].get<std::string>();
    const json* ch = character(id);
    const json* c = ch ? card(str(*ch, "cardId")) : nullptr;
    if (!c) continue;
    SDL_Rect r{204 + (k % 6) * 178, 184 + (k / 6) * 238, 168, 228};
    if (!tile("h:" + id, r, *c, str(*c, "name") + " #" + std::to_string(num(*ch, "serial", 1)) + " · Lv." + std::to_string(num(*ch, "level", 1)))) continue;
    if (!arranging) {
      viewing = id;
      return show("character");
    }
    if (moving.empty()) {
      moving = id;
    } else {
      // The one picked up takes this one's place in your own order.
      if (moving != id && act("arrange", {{"area", "characters"}, {"id", moving}, {"target", id}, {"sort", str(filters, "sort")}})) filters["sort"] = "my order";
      moving.clear();
    }
    return;
  }
}

void App::characterScreen() {
  const json* found = character(viewing);
  const json* cardFound = found ? card(str(*found, "cardId")) : nullptr;
  if (!cardFound) return show("collection");
  const json ch = *found, c = *cardFound;
  const std::string id = str(ch, "id");
  const int level = num(ch, "level", 1), maxLevel = num(defs, "maxLevel", 100), maxBond = num(defs, "maxBond", 100);
  if (heading(label(c, ch) + " · Lv." + std::to_string(level), true)) return show("collection");
  const json info = query("character", id);
  cardFace({204, 58, 250, 392}, c, str(c, "name"), 326);
  const int x = 474;
  const bool top = level >= maxLevel;
  ui::text(top ? "Top level" : "XP " + std::to_string(num(ch, "xp")) + "/" + std::to_string(num(info, "need")), x, 58, 14, ui::theme.muted);
  ui::bar({x, 78, 380, 8}, top ? 1 : num(ch, "xp") / std::max(1.0, static_cast<double>(num(info, "need", 1))), ui::theme.accent);
  ui::text("Bond " + std::to_string(num(ch, "bond")) + "/" + std::to_string(maxBond), x, 94, 14, ui::theme.muted);
  ui::bar({x, 114, 380, 8}, num(ch, "bond") / static_cast<double>(maxBond), ui::rgb(0xe0588f));
  const json& stats = list(ch, "stats");
  auto names = texts(list(defs, "stats"));
  for (int i = 0; i < static_cast<int>(names.size()); i++)
    statBox(x + (i % 4) * 112, 134 + (i / 4) * 56, 104, std::to_string(i < static_cast<int>(stats.size()) ? stats[i].get<int>() : 0), names[i]);
  ui::text("Favorite flavor: " + str(info, "flavor"), x, 252, 16, ui::theme.text);
  ui::text(str(info, "home"), x, 276, 16, ui::theme.text, 780);
  if (ui::button("release", {x, 306, 260, 36}, "Release for " + std::to_string(num(info, "price")) + " gold", {true, false, false, 16, ""}))
    sure("Release " + label(c, ch) + "? This cannot be undone.", [this, id] {
      if (act("release", {{"id", id}})) show("collection");
    });
  const json& folders = list(list(state, "folders"), "characters");
  if (!folders.empty()) {
    auto options = texts(folders);
    auto ids = texts(folders, "id");
    std::string in;
    for (const auto& f : folders)
      if (str(ch, "folder") == str(f, "id")) in = str(f, "name");
    chooser("folderput", {x + 272, 306, 260, 36}, "Folder", options, in, "No folder", [this, id, options, ids](const std::string& v) {
      auto at = std::find(options.begin(), options.end(), v);
      act("folderPut", {{"area", "characters"}, {"id", id}, {"folder", at == options.end() ? json() : json(ids[at - options.begin()])}});
    });
  }
  ui::text("Give something", x, 362, 20, ui::theme.text, 0, true);
  if (tab == "combat") tab = "food";
  const char* kinds[][2] = {{"food", "Food"}, {"gift", "Gifts"}, {"usable", "Usable"}};
  for (int i = 0; i < 3; i++)
    if (ui::button(std::string("tab:") + kinds[i][0], {x + 180 + i * 108, 356, 100, 34}, kinds[i][1], {true, tab == kinds[i][0], false, 15, ""})) tab = kinds[i][0], page = 0;
  std::vector<json> have;
  for (const auto& it : list(defs, "items"))
    if (str(it, "kind") == tab && !isPack(it) && owned(str(it, "id"))) have.push_back(it);
  if (have.empty()) {
    ui::text("You have none of these.", x, 404, 16, ui::theme.muted);
    if (ui::button("totrader", {x, 434, 200, 38}, "Visit the trader")) show("trader");
    return;
  }
  const int per = 10;
  pager(static_cast<int>(have.size()), per, 672);
  for (int i = page * per; i < static_cast<int>(have.size()) && i < page * per + per; i++) {
    int k = i - page * per;
    const json& it = have[i];
    SDL_Rect r{204 + (k % 2) * 536, 462 + (k / 2) * 40, 528, 36};
    if (k == 0) r.y = 462;
    if (ui::button("give:" + str(it, "id"), r, str(it, "icon") + " " + str(it, "name") + " · " + describe(it) + " · you have " + std::to_string(owned(str(it, "id"))),
                   {true, false, true, 15, ""})) {
      act("useItem", {{"itemId", str(it, "id")}, {"characterId", id}});
      return;
    }
  }
}

void App::hotel() {
  heading("Hotel");
  if (list(state, "characters").empty()) {
    ui::text("Nobody is staying yet. Keep someone from the Swiper and they will rest here.", 204, 60, 18, ui::theme.muted);
    if (ui::button("toswiper", {204, 100, 220, 44}, "Go to the Swiper", {true, true, false, 18, ""})) show("swiper");
    return;
  }
  roster(hotelFilters, 54);
  const json& ids = query("collection", hotelFilters);
  const int per = 10, total = static_cast<int>(ids.size());
  ui::text(std::to_string(total) + " of " + std::to_string(list(state, "characters").size()), 204, 683, 15, ui::theme.muted);
  pager(total, per);
  auto names = texts(list(defs, "stats"));
  for (int i = page * per; i < total && i < page * per + per; i++) {
    int k = i - page * per;
    const std::string id = ids[i].get<std::string>();
    const json* ch = character(id);
    const json* c = ch ? card(str(*ch, "cardId")) : nullptr;
    if (!c) continue;
    SDL_Rect r{204 + (k % 2) * 536, 146 + (k / 2) * 103, 528, 96};
    bool hit = ui::area("g:" + id, r);
    if (ui::focused() == "g:" + id) ui::round({r.x - 3, r.y - 3, r.w + 6, r.h + 6}, ui::rgb(0xffd978), 13);
    ui::box(r, ui::theme.card, ui::rgb(rarityColor(str(*c, "rarity"))), 10, 2);
    art(str(*c, "art"), {r.x + 6, r.y + 6, 72, 84});
    ui::text(label(*c, *ch), r.x + 90, r.y + 10, 17, ui::theme.text, 340, true);
    ui::text("Lv." + std::to_string(num(*ch, "level", 1)), r.x + 462, r.y + 10, 17, ui::theme.accentInk, 0, true);
    std::string line;
    const json& stats = list(*ch, "stats");
    for (size_t s = 0; s < names.size() && s < stats.size(); s++) line += names[s].substr(0, 3) + " " + std::to_string(stats[s].get<int>()) + "  ";
    ui::text(line, r.x + 90, r.y + 42, 13, ui::theme.muted, 430);
    ui::text(str(*c, "element") + " · " + str(*c, "trait") + " · " + str(*c, "nature"), r.x + 90, r.y + 66, 14, ui::theme.muted, 430);
    if (hit) {
      viewing = id;
      return show("character");
    }
  }
}

void App::party() {
  heading("My Party");
  const json info = query("party");
  int x = 204;
  for (const auto& [name, value] : list(info, "stats").items()) {
    statBox(x, 50, 126, std::to_string(value.get<int>()), name);
    x += 133;
  }
  ui::text("The active party is the one you play with. Luck finds rarer characters, Perception raises sale prices, Charisma lowers shop prices.", 204, 108, 14,
           ui::theme.muted, 1066);
  const json parties = list(state, "parties");
  const std::string active = str(state, "activeParty");
  const int per = 2, total = static_cast<int>(parties.size());
  if (ui::button("party:new", {204, 672, 160, 38}, "+ New party", {total < num(defs, "maxParties", 6), false, false, 16, ""})) {
    if (act("partyNew")) page = total / per;
    return;
  }
  pager(total, per, 672);
  for (int i = page * per; i < total && i < page * per + per; i++) {
    const json& p = parties[i];
    const std::string pid = str(p, "id"), name = str(p, "name");
    const bool mine = pid == active;
    const int y = 132 + (i - page * per) * 268;
    ui::box({200, y, 1072, 260}, ui::theme.panel, mine ? ui::theme.accent : ui::theme.line, 12, mine ? 2 : 1);
    if (ui::button("pn:" + pid, {212, y + 8, 260, 34}, name, {true, false, true, 16, ""}))
      type("Name this party", name, 40, [this, pid](const std::string& v) { act("partyName", {{"id", pid}, {"name", v}}); });
    if (mine) {
      ui::text("Active", 488, y + 16, 16, ui::theme.accentInk, 0, true);
    } else {
      if (ui::button("pa:" + pid, {484, y + 8, 130, 34}, "Make active", {true, true, false, 15, ""})) {
        act("partyActivate", {{"id", pid}});
        return;
      }
      if (ui::button("pd:" + pid, {622, y + 8, 100, 34}, "Delete", {true, false, false, 15, ""}))
        sure("Delete " + name + "? Your characters stay in your collection.", [this, pid] { act("partyDelete", {{"id", pid}}); });
    }
    if (ui::button("pu:" + pid, {1150, y + 8, 52, 34}, "\xe2\x96\xb2", {i > 0, false, false, 14, ""})) {
      act("partyMove", {{"id", pid}, {"to", i - 1}});
      return;
    }
    if (ui::button("pw:" + pid, {1208, y + 8, 52, 34}, "\xe2\x96\xbc", {i < total - 1, false, false, 14, ""})) {
      act("partyMove", {{"id", pid}, {"to", i + 1}});
      return;
    }
    const json slots = info.value("slots", json::object()).value(pid, json::array());
    for (int s = 0; s < static_cast<int>(slots.size()) && s < 6; s++) {
      SDL_Rect r{212 + s * 176, y + 50, 168, 202};
      const std::string who = slots[s].is_string() ? slots[s].get<std::string>() : "";
      const json* ch = who.empty() ? nullptr : character(who);
      const json* c = ch ? card(str(*ch, "cardId")) : nullptr;
      const std::string key = "slot:" + pid + ":" + std::to_string(s);
      bool hit;
      if (c) {
        hit = tile(key, r, *c, str(*c, "name") + " · Lv." + std::to_string(num(*ch, "level", 1)));
      } else {
        hit = ui::button(key, r, "Slot " + std::to_string(s + 1) + ": empty", {true, false, false, 15, ""});
      }
      if (!hit) continue;
      // Everyone's name, only now that a list of them is wanted, and looked up by id:
      // searching the lists for each of them on every frame froze a large collection.
      std::unordered_map<std::string, const json*> people, cards;
      for (const auto& x : list(state, "characters")) people.emplace(str(x, "id"), &x);
      for (const auto& x : list(state, "cards")) cards.emplace(str(x, "id"), &x);
      std::vector<std::string> ownedIds, ownedNames;
      for (const auto& id : query("collection", json{{"sort", "name"}})) {
        const auto person = people.find(id.get<std::string>());
        if (person == people.end()) continue;
        const auto theirs = cards.find(str(*person->second, "cardId"));
        if (theirs != cards.end()) ownedIds.push_back(id.get<std::string>()), ownedNames.push_back(label(*theirs->second, *person->second));
      }
      std::vector<std::string> options = {"Empty this slot"};
      int extra = 1;
      if (c) {
        options.push_back("Open " + str(*c, "name"));
        for (int t = 0; t < 6; t++)
          if (t != s) options.push_back("Swap with slot " + std::to_string(t + 1));
        extra = static_cast<int>(options.size());
      }
      options.insert(options.end(), ownedNames.begin(), ownedNames.end());
      const bool filled = c != nullptr;
      pick(name + ", slot " + std::to_string(s + 1), options, -1, [this, pid, s, who, filled, extra, ownedIds](int o) {
        if (o == 0) {
          act("setParty", {{"party", pid}, {"slot", s}, {"characterId", nullptr}});
        } else if (filled && o == 1) {
          viewing = who;
          show("character");
        } else if (filled && o < extra) {
          int t = o - 2;
          if (t >= s) t++;
          act("partySwap", {{"id", pid}, {"from", s}, {"to", t}});
        } else {
          act("setParty", {{"party", pid}, {"slot", s}, {"characterId", ownedIds[o - extra]}});
        }
      });
      return;
    }
  }
}

static const char* KINDS[][2] = {{"food", "Food"}, {"gift", "Gifts"}, {"combat", "Combat"}, {"usable", "Usable"}};

void App::items() {
  heading("Items");
  for (int i = 0; i < 4; i++)
    if (ui::button(std::string("tab:") + KINDS[i][0], {204 + i * 118, 54, 110, 36}, KINDS[i][1], {true, tab == KINDS[i][0], false, 16, ""})) tab = KINDS[i][0], page = 0;
  ui::text(tab == "usable" ? "Packs open here. Use everything else from a character's page." : tab == "combat" ? "Use these during a fight."
                                                                                                        : "Open a character from your collection to use these.",
           204, 102, 16, ui::theme.muted);
  std::vector<json> have;
  for (const auto& it : list(defs, "items"))
    if (str(it, "kind") == tab && owned(str(it, "id"))) have.push_back(it);
  if (have.empty()) ui::text("Nothing here yet.", 204, 140, 18, ui::theme.muted);
  const int per = 14;
  pager(static_cast<int>(have.size()), per);
  for (int i = page * per; i < static_cast<int>(have.size()) && i < page * per + per; i++) {
    int k = i - page * per;
    const json& it = have[i];
    SDL_Rect r{204 + (k % 2) * 536, 136 + (k / 2) * 74, 528, 66};
    const std::string id = str(it, "id");
    ui::round(r, ui::theme.card, 10);
    ui::text(str(it, "icon"), r.x + 12, r.y + 16, 30, ui::theme.text);
    ui::text(str(it, "name"), r.x + 62, r.y + 11, 17, ui::theme.text, 340, true);
    ui::text(describe(it) + " · you have " + std::to_string(owned(id)), r.x + 62, r.y + 39, 14, ui::theme.muted, isPack(it) ? 340 : 450);
    if (isPack(it) && ui::button("open:" + id, {r.x + 410, r.y + 14, 104, 38}, "Open", {true, true, false, 16, ""})) {
      act("useItem", {{"itemId", id}});
      return;
    }
  }
}

void App::trader() {
  heading("Trader");
  for (int i = 0; i < 4; i++)
    if (ui::button(std::string("tab:") + KINDS[i][0], {204 + i * 118, 54, 110, 36}, KINDS[i][1], {true, tab == KINDS[i][0], false, 16, ""})) tab = KINDS[i][0], page = 0;
  ui::text("Gold only comes from playing. Five items are 35% off each day, and nothing runs out.", 690, 63, 15, ui::theme.muted, 580);
  const json shop = query("shop");
  const json& deals = list(shop, "deals");
  auto deal = [&](const std::string& id) { return std::find(deals.begin(), deals.end(), id) != deals.end(); };
  std::vector<json> stock;
  for (const auto& it : list(defs, "items"))
    if (str(it, "kind") == tab) stock.push_back(it);
  std::stable_sort(stock.begin(), stock.end(), [&](const json& a, const json& b) { return deal(str(a, "id")) > deal(str(b, "id")); });
  const int per = 14, gold = num(state, "gold");
  pager(static_cast<int>(stock.size()), per);
  for (int i = page * per; i < static_cast<int>(stock.size()) && i < page * per + per; i++) {
    int k = i - page * per;
    const json& it = stock[i];
    const std::string id = str(it, "id");
    const int price = num(shop.value("prices", json::object()), id.c_str());
    SDL_Rect r{204 + (k % 2) * 536, 100 + (k / 2) * 80, 528, 74};
    ui::box(r, ui::theme.card, deal(id) ? ui::theme.gold : ui::theme.card, 10, 2);
    ui::text(str(it, "icon"), r.x + 10, r.y + 20, 28, ui::theme.text);
    ui::text(str(it, "name"), r.x + 54, r.y + 8, 16, ui::theme.text, 250, true);
    ui::text(describe(it), r.x + 54, r.y + 31, 13, ui::theme.muted, 260);
    ui::text(std::string(deal(id) ? "Today's deal · " : "") + "you have " + std::to_string(owned(id)), r.x + 54, r.y + 51, 13,
             deal(id) ? ui::theme.gold : ui::theme.muted, 260);
    for (int q = 0; q < 2; q++) {
      const int n = q ? 10 : 1;
      if (ui::button("buy" + std::to_string(n) + ":" + id, {r.x + 320 + q * 102, r.y + 17, 96, 40}, std::to_string(n) + " · " + std::to_string(price * n) + "g",
                     {gold >= price * n, false, false, 14, ""})) {
        if (act("buy", {{"itemId", id}, {"quantity", n}})) say("Bought " + std::to_string(n) + " " + str(it, "name") + ".");
        return;
      }
    }
  }
}
