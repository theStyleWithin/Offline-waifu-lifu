// Card Maker, the card editor, choosing files and backups.
#include <algorithm>
#include <cstdlib>

#include "app.hpp"
#include "carts.hpp"

static std::vector<std::string> names(const json& list, const char* key = "name") {
  std::vector<std::string> out;
  for (const auto& x : list) out.push_back(x.is_string() ? x.get<std::string>() : str(x, key));
  return out;
}

static std::vector<std::string> seriesList(const json& state) {
  std::set<std::string> all;
  for (const auto& c : list(state, "cards"))
    if (!str(c, "series").empty()) all.insert(str(c, "series"));
  return {all.begin(), all.end()};
}

void App::folderBar(const std::string& area, std::string& open, int y) {
  const json& folders = list(list(state, "folders"), area.c_str());
  std::string current, currentName = "All";
  for (const auto& f : folders)
    if (str(f, "id") == open) current = open, currentName = str(f, "name");
  if (open == "none" && !folders.empty()) currentName = "No folder";
  else if (current.empty()) open.clear();
  auto count = [&](const std::string& id) { return std::to_string(query("folderCount", area, id).is_number() ? query("folderCount", area, id).get<int>() : 0); };
  if (!folders.empty() && ui::button("folder:pick", {204, y, 250, 36}, "Folder: " + currentName + " (" + count(open) + ")", {true, false, true, 15, ""})) {
    std::vector<std::string> options = {"All (" + count("") + ")"}, ids = {""};
    for (const auto& f : folders) options.push_back(str(f, "name") + " (" + count(str(f, "id")) + ")"), ids.push_back(str(f, "id"));
    options.push_back("No folder (" + count("none") + ")"), ids.push_back("none");
    std::string* target = &open;
    pick("Folders", options, 0, [this, ids, target](int i) {
      *target = ids[i];
      page = 0;
    });
  }
  int x = folders.empty() ? 204 : 462;
  if (ui::button("folder:new", {x, y, 110, 36}, "+ Folder", {true, false, false, 15, ""}))
    type("Name the folder", "", 40, [this, area](const std::string& v) { act("folderNew", {{"area", area}, {"name", v}}); });
  if (current.empty()) return;
  if (ui::button("folder:rename", {x + 118, y, 110, 36}, "Rename", {true, false, false, 15, ""}))
    type("Rename the folder", currentName, 40, [this, area, current](const std::string& v) { act("folderName", {{"area", area}, {"id", current}, {"name", v}}); });
  if (ui::button("folder:delete", {x + 236, y, 150, 36}, "Delete folder", {true, false, false, 15, ""}))
    sure("Delete the folder \"" + currentName + "\"? What is in it is kept.", [this, area, current] { act("folderDelete", {{"area", area}, {"id", current}}); });
}

void App::importCards() {
  chooseFile("Import cards", {".owlcards", ".zip"}, [this](const std::string& file) {
    attempt([&] {
      json got = js::call("importCards", file);
      state = got["state"];
      changed();
      std::string text = "Imported " + std::to_string(num(got, "added")) + " cards.";
      if (num(got, "skipped")) text += " " + std::to_string(num(got, "skipped")) + " already here.";
      for (const auto& f : list(got, "failed"))
        if (f.is_string()) text += " " + f.get<std::string>();
      say(text);
    });
  });
}

void App::exportCards(const json& ids) {
  chooseFormat(*this, [this, ids](bool zip) {
    attempt([&] {
      std::string file = files::fresh("my-cards", zip ? ".zip" : ".owlcards");
      json sent = js::call("exportCards", file, ids);
      choosing = false;
      ticked.clear();
      say("Exported " + sent.dump() + " cards to " + file + ". Copy it to a stick or card to share.");
    });
  });
}

void App::send(const std::string& cardId, bool move) {
  std::vector<std::string> options = {"New profile..."}, ids = {""};
  for (const auto& p : query("profiles"))
    if (str(p, "id") != str(profile, "id") && !flag(p, "hidden")) options.push_back(str(p, "name")), ids.push_back(str(p, "id"));
  const json* c = card(cardId);
  if (!c) return;
  const std::string verb = move ? "Move" : "Copy", name = str(*c, "name");
  pick(verb + " " + name + " to which profile?" + (move ? " Its collected characters go with it." : " Only the card is copied."), options, 0,
       [this, ids, cardId, move, name](int i) {
         auto go = [this, cardId, move, name](const json& target) {
           attempt([&] {
             json reply = js::call("sendCard", cardId, target, move);
             state = reply["state"];
             changed();
             say(std::string(move ? "Moved " : "Copied ") + name + " to " + str(reply, "to") + ".");
             if (move) show("cards");
           });
         };
         if (i) return go({{"id", ids[i]}});
         type("Name the new profile", "", 30, [go](const std::string& v) { go({{"name", v}}); });
       });
  overlayFocus = "pick:cancel"; // the first profile would take the card at one press
}

void App::cards() {
  heading("Card Maker");
  if (ui::button("add", {204, 56, 150, 38}, "Create card", {true, true, false, 17, ""})) {
    draft = {{"name", ""}, {"artist", ""}, {"rarity", "Common"}, {"element", "None"}, {"trait", "Strong"}, {"nature", "Bashful"}, {"tags", ""}, {"series", ""}};
    draftOpened = draft;
    draftPicture.clear();
    return show("edit");
  }
  const json& all = list(state, "cards");
  if (!choosing) {
    if (ui::button("export", {362, 56, 170, 38}, "Export all cards", {!all.empty(), false, false, 16, ""})) exportCards(nullptr);
    if (ui::button("some", {540, 56, 230, 38}, "Choose cards to export", {!all.empty(), false, false, 16, ""})) choosing = true, arranging = false;
    if (ui::button("import", {778, 56, 150, 38}, "Import cards", {true, false, false, 16, ""})) return importCards();
  } else {
    if (ui::button("export:go", {362, 56, 200, 38}, "Export " + std::to_string(ticked.size()) + " chosen", {!ticked.empty(), true, false, 16, ""}))
      return exportCards(json(std::vector<std::string>(ticked.begin(), ticked.end())));
    if (ui::button("export:all", {570, 56, 180, 38}, "Choose all shown", {true, false, false, 16, ""}))
      for (const auto& id : query("cardList", json{{"search", search}, {"series", series}, {"folder", cardFolder}})) ticked.insert(id.get<std::string>());
    if (ui::button("export:none", {758, 56, 140, 38}, "Choose none", {true, false, false, 16, ""})) ticked.clear();
    if (ui::button("export:cancel", {906, 56, 150, 38}, "Cancel export", {true, false, false, 16, ""})) choosing = false, ticked.clear();
  }
  if (all.empty()) {
    ui::text("No cards yet. Make one, or import a card file.", 204, 120, 18, ui::theme.muted);
    return;
  }
  folderBar("cards", cardFolder, 102);
  if (ui::button("search", {204, 146, 250, 36}, search.empty() ? "Search your cards" : "Search: " + search, {true, false, true, 15, ""}))
    type("Search your cards (empty shows all)", search, 40, [this](const std::string& v) { search = v, page = 0; });
  auto allSeries = seriesList(state);
  if (!series.empty() && std::find(allSeries.begin(), allSeries.end(), series) == allSeries.end()) series.clear();
  if (!allSeries.empty()) chooser("series", {462, 146, 250, 36}, "", allSeries, series, "Any series", [this](const std::string& v) { series = v, page = 0; });
  if (!choosing && ui::button("arrange", {1090, 146, 180, 36}, arranging ? "Done arranging" : "Arrange", {true, arranging, false, 15, ""})) {
    arranging = !arranging;
    moving.clear();
  }
  if (arranging) ui::text(moving.empty() ? "Press a card to pick it up." : "Press where it should go.", 726, 155, 15, ui::theme.gold, 350);
  const json& shown = query("cardList", json{{"search", search}, {"series", series}, {"folder", cardFolder}});
  const int per = 12, total = static_cast<int>(shown.size());
  pager(total, per);
  for (int i = page * per; i < total && i < page * per + per; i++) {
    int k = i - page * per;
    const std::string id = shown[i].get<std::string>();
    const json* c = card(id);
    if (!c) continue;
    SDL_Rect r{204 + (k % 6) * 178, 192 + (k / 6) * 238, 168, 228};
    bool hit = tile("c:" + id, r, *c, str(*c, "name"));
    if (choosing) {
      ui::round({r.x + r.w - 40, r.y + 8, 32, 32}, ticked.count(id) ? ui::theme.accent : ui::theme.control, 8);
      if (ticked.count(id)) ui::centered("\xe2\x9c\x93", {r.x + r.w - 40, r.y + 8, 32, 32}, 22, ui::rgb(0xffffff), true);
    }
    if (!hit) continue;
    if (choosing) {
      if (!ticked.erase(id)) ticked.insert(id);
    } else if (arranging) {
      if (moving.empty()) {
        moving = id;
      } else {
        if (moving != id) act("arrange", {{"area", "cards"}, {"id", moving}, {"target", id}});
        moving.clear();
      }
    } else {
      draft = draftOpened = *c;
      draftPicture.clear();
      return show("edit");
    }
    return;
  }
}

void App::edit() {
  const bool editing = !str(draft, "id").empty();
  if (heading(editing ? "Edit " + str(draft, "name") : "New card", true)) return show("cards");
  SDL_Rect frame{204, 62, 300, 400};
  ui::box(frame, ui::theme.card, ui::theme.border, 14, 2);
  SDL_Rect inside{frame.x + 3, frame.y + 3, frame.w - 6, frame.h - 6};
  const bool soft = editing && blurred(str(draft, "art"));
  if (!draftPicture.empty()) ui::picture(draftPicture, inside, true);
  else if (!str(draft, "art").empty()) ui::picture(artPath(str(draft, "art")), inside, true, soft);
  else ui::centered("No picture yet", frame, 18, ui::theme.muted);
  if (ui::button("pic", {204, 470, 300, 38}, "Choose picture"))
    return chooseFile("Choose a picture", {".png", ".jpg", ".jpeg", ".gif", ".webp"}, [this](const std::string& file) {
      draftPicture = file;
      returnFocus = str(draft, "name").empty() ? "f:name" : "pic";
    });

  int y = 62;
  auto label = [&](const char* text) { ui::text(text, 526, y + 8, 16, ui::theme.text); };
  auto typed = [&](const char* key, const char* name, const char* prompt, const char* blank, int limit) {
    label(name);
    std::string value = str(draft, key);
    if (draft.contains(key) && draft[key].is_number()) value = std::to_string(num(draft, key));
    if (draft.contains(key) && draft[key].is_array()) {
      value.clear();
      for (const auto& t : draft[key]) value += (value.empty() ? "" : ", ") + t.get<std::string>();
    }
    if (ui::button(std::string("f:") + key, {630, y, 430, 36}, value.empty() ? blank : value, {true, false, true, 16, ""})) {
      std::string k = key;
      type(prompt, value, limit, [this, k](const std::string& v) { draft[k] = v; });
    }
    y += 40;
  };
  auto choose = [&](const char* key, const char* name, const std::vector<std::string>& values) {
    label(name);
    std::string k = key;
    chooser(std::string("f:") + key, {630, y, 430, 36}, "", values, str(draft, key, values.front()), "", [this, k](const std::string& v) { draft[k] = v; });
    y += 40;
  };
  typed("name", "Name", "Name this card", "(press to type)", 60);
  typed("artist", "Artist", "Who drew the art?", "(not set)", 60);
  choose("rarity", "Rarity", names(list(defs, "rarities")));
  choose("element", "Element", names(list(defs, "elements")));
  choose("trait", "Trait", names(list(defs, "traits")));
  choose("nature", "Nature", names(list(defs, "natures")));
  typed("tags", "Tags", "Tags, separated by commas", "(none)", 120);
  typed("series", "Series", "Which series is this from?", "(not set)", 60);
  auto allSeries = seriesList(state);
  if (!allSeries.empty() && ui::button("f:seriespick", {1068, y - 40, 110, 36}, "Pick", {true, false, false, 15, ""}))
    pick("Series", allSeries, 0, [this, allSeries](int i) { draft["series"] = allSeries[i]; });
  typed("age", "Age", "Age (a number, or empty)", "(not set)", 4);
  label("Gender");
  std::string gender = str(draft, "gender");
  std::vector<std::string> genders = {"Not set", "Female", "Male", "Insert your own"};
  if (ui::button("f:gender", {630, y, 430, 36}, gender.empty() ? "Not set" : gender, {true, false, true, 16, ""}))
    pick("Gender", genders, 0, [this, genders, gender](int i) {
      if (i == 3) return type("Type it here", gender, 30, [this](const std::string& v) { draft["gender"] = v; });
      draft["gender"] = i ? genders[i] : "";
    });
  y += 46;
  if (ui::button("save", {630, y, 430, 42}, editing ? "Save changes" : "Create card", {true, true, false, 19, ""})) {
    json args = {{"card", draft}};
    if (!draftPicture.empty()) args["file"] = draftPicture;
    const std::string name = str(draft, "name");
    if (act("saveCard", args)) {
      ui::forgetPictures();
      show("cards");
      say("Saved " + name + ".");
    }
    return;
  }
  if (!editing) return;

  const std::string id = str(draft, "id");
  const json* c = card(id);
  if (!c) return show("cards");
  if (ui::button("blur", {204, 514, 300, 36}, flag(*c, "blurred") ? "Show the art" : "Blur the art", {true, false, false, 16, ""})) {
    act("blurCard", {{"id", id}});
    return;
  }
  const json& folders = list(list(state, "folders"), "cards");
  if (!folders.empty()) {
    std::vector<std::string> options = names(folders), ids;
    std::string in = "";
    for (const auto& f : folders) {
      ids.push_back(str(f, "id"));
      if (str(*c, "folder") == str(f, "id")) in = str(f, "name");
    }
    chooser("folderput", {204, 556, 300, 36}, "Folder", options, in, "No folder", [this, id, options, ids](const std::string& v) {
      auto at = std::find(options.begin(), options.end(), v);
      act("folderPut", {{"area", "cards"}, {"id", id}, {"folder", at == options.end() ? json() : json(ids[at - options.begin()])}});
    });
  }
  if (ui::button("move", {204, 598, 146, 36}, "Move", {true, false, false, 16, ""})) return send(id, true);
  if (ui::button("copy", {358, 598, 146, 36}, "Copy", {true, false, false, 16, ""})) return send(id, false);
  if (ui::button("delete", {204, 640, 300, 36}, "Delete card", {true, false, false, 16, ""}))
    sure("Delete " + str(*c, "name") + " and every copy you own?", [this, id] {
      if (act("deleteCard", {{"id", id}})) show("cards");
    });
}

void App::files() {
  if (heading(fileTitle, true)) return show(fileFrom);
  auto found = fileDeep ? fileFound : files::list(fileEndings); // the deep look is done once
  const bool pictures = !fileEndings.empty() && fileEndings.front() == ".png";
  const int per = pictures ? 10 : 10, total = static_cast<int>(found.size());
  pager(total, per);
  if (found.empty()) {
    std::string endings;
    for (const auto& e : fileEndings) endings += " " + e;
    ui::text("Nothing found. Put your files (" + endings.substr(1) + ") in:", 204, 70, 18, ui::theme.muted);
    int y = 100;
    for (const auto& f : files::folders) ui::text(f, 204, y, 18, ui::theme.gold), y += 26;
    ui::text("Copy a file into one of these and it appears here. On a Steam Deck, use Desktop Mode to copy it.", 204, y + 10, 16, ui::theme.muted, 1060);
  }
  for (int i = page * per; i < total && i < page * per + per; i++) {
    int k = i - page * per;
    bool hit;
    if (pictures) {
      SDL_Rect r{204 + (k % 5) * 212, 62 + (k / 5) * 300, 198, 288};
      const std::string id = "f:" + found[i];
      hit = ui::area(id, r);
      if (ui::focused() == id) ui::round({r.x - 4, r.y - 4, r.w + 8, r.h + 8}, ui::rgb(0xffd978), 17);
      ui::box(r, ui::theme.card, ui::theme.border, 14, 2);
      ui::picture(found[i], {r.x + 3, r.y + 3, r.w - 6, 252}, true);
      ui::text(fileDeep ? files::shortName(found[i]) : files::baseName(found[i]), r.x + 10, r.y + 262, 14, ui::theme.text, r.w - 20);
    } else {
      hit = ui::button("f:" + found[i], {204, 62 + k * 54, 900, 44}, files::baseName(found[i]), {true, false, true, 17, ""});
    }
    if (hit) {
      const std::string file = found[i];
      auto done = fileDone;
      const std::string from = fileFrom;
      show(from);
      done(file);
      return;
    }
  }
}

void App::backup() {
  heading("Backup");
  int y = ui::wrapped("Your game stays on this device. A backup is one file with your progress and pictures. Cartridge files are not inside it.", 204, 60, 900, 17, ui::theme.muted) + 4;
  y = ui::wrapped(KEEP_PUT, 204, y, 900, 15, ui::theme.gold) + 8;
  if (ui::button("b:save", {204, y, 230, 42}, "Save a backup", {true, true, false, 17, ""}))
    chooseFormat(*this, [this](bool zip) {
      attempt([&] {
        std::string file = files::fresh("waifu-life-backup", zip ? ".zip" : ".json");
        const json away = js::call("backup", file);
        say("Backup saved to " + file + (away.empty() ? "" : ". Not in it, as their pictures were not found: " + std::to_string(away.size())));
      });
    });
  const json& away = query("missingArt");
  if (!away.empty() && ui::button("b:find", {688, y, 330, 42}, "Find missing pictures (" + std::to_string(away.size()) + ")"))
    return chooseFile("Find " + away[0].get<std::string>(), {".png", ".jpg", ".jpeg", ".gif", ".webp"}, [this](const std::string& file) {
      attempt([&] {
        const json got = js::call("findArt", file);
        state = got["state"];
        changed();
        ui::forgetPictures();
        say("Found " + std::to_string(num(got, "found")) + ". Still missing: " + std::to_string(num(got, "left")) + ".");
      });
    }, true);
  if (ui::button("b:restore", {446, y, 230, 42}, "Restore a backup"))
    return chooseFile("Restore a backup", {".json", ".zip"}, [this](const std::string& file) {
      sure("Replace your current game with this backup?", [this, file] {
        json got = js::call("restore", file);
        state = got["state"];
        changed();
        ui::forgetPictures();
        say("Backup restored.");
      });
    });
  y += 76;
  ui::text("Cards only", 204, y, 20, ui::theme.text, 0, true);
  y = ui::wrapped("One file with the cards you made and their pictures, for another profile, game or computer. Importing adds them to the cards already here. "
                  "To export only some, choose them in the Card Maker.", 204, y + 34, 900, 16, ui::theme.muted) + 8;
  if (ui::button("b:export", {204, y, 230, 42}, "Export all cards", {!list(state, "cards").empty(), false, false, 17, ""})) exportCards(nullptr);
  if (ui::button("b:import", {446, y, 230, 42}, "Import cards")) return importCards();
  y += 70;
  ui::text("Files are written to " + files::exports, 204, y, 15, ui::theme.muted, 1060);
}
