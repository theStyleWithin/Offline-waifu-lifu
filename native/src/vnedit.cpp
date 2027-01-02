// Writing a visual novel of your own: scenes, their lines and choices, and who is
// in them. The rules are src/vnedit.js; every change is saved as it is made.
#include <algorithm>

#include "app.hpp"

namespace {

constexpr int NONE = -3, SCENE = -2, ENDING = -1; // what is selected; 0 and up is a line
constexpr int ROWS = 10;

struct Editor {
  std::string id;
  int scene = 0, sel = NONE;
  bool people = false; // the list of characters is up
} ed;

// One change, saved at once. False if it was refused; the reason is on screen.
bool change(App& app, const std::string& action, const json& args, json* result = nullptr) {
  app.message.clear();
  return app.attempt([&] {
    json got = js::call("vnEdit", ed.id, action, args);
    app.state = std::move(got["state"]);
    app.changed();
    if (result) *result = std::move(got["result"]);
  });
}

// The words as far as they fit.
std::string clipped(std::string s, int wide, int size) {
  s = ui::tr(s);
  for (char& c : s)
    if (c == '\n') c = ' ';
  if (ui::textWidth(s, size) <= wide) return s;
  while (!s.empty() && ui::textWidth(s + "\xe2\x80\xa6", size) > wide) {
    while (s.size() > 1 && (static_cast<unsigned char>(s.back()) & 0xc0) == 0x80) s.pop_back();
    s.pop_back();
  }
  return s + "\xe2\x80\xa6";
}

const json* person(const json& story, const std::string& id) {
  for (const auto& p : list(story, "people"))
    if (str(p, "id") == id) return &p;
  return nullptr;
}

std::string goesTo(const json& story, const std::string& id) {
  for (const auto& s : list(story, "scenes"))
    if (str(s, "id") == id) return str(s, "name");
  return "the story ends";
}

// Where a scene or a choice leads.
void pickScene(App& app, const json& story, const std::string& title, const std::string& now, std::function<void(const std::string&)> done) {
  std::vector<std::string> names = {"The story ends"}, ids = {""};
  int at = 0;
  for (const auto& s : list(story, "scenes")) {
    if (str(s, "id") == now) at = static_cast<int>(ids.size());
    names.push_back(str(s, "name")), ids.push_back(str(s, "id"));
  }
  names.push_back("+ New scene"), ids.push_back("new");
  app.pick(title, names, at, [ids, done](int i) {
    if (i >= 0 && i < static_cast<int>(ids.size())) done(ids[i]);
  });
}

// A new character from a name or a card; `then` is told who they are.
void typeName(App& app, std::function<void(const std::string&)> then) {
  app.type("Character's name", "", 40, [&app, then](const std::string& name) {
    json id;
    if (!name.empty() && change(app, "personAdd", {{"name", name}}, &id) && then) then(id.get<std::string>());
  });
}
void fromCards(App& app, std::function<void(const std::string&)> then) {
  std::vector<std::string> names, ids;
  for (const auto& c : list(app.state, "cards")) names.push_back(str(c, "name")), ids.push_back(str(c, "id"));
  if (ids.empty()) return app.say("No cards yet. Type a name instead.");
  app.pick("Which card joins?", names, -1, [&app, ids, then](int i) {
    json id;
    if (i >= 0 && i < static_cast<int>(ids.size()) && change(app, "personAdd", {{"cardId", ids[i]}}, &id) && then) then(id.get<std::string>());
  });
}

void choosePicture(App& app, const std::string& title, const std::string& action, json args) {
  app.chooseFile(title, {".png", ".jpg", ".jpeg", ".gif", ".webp"}, [&app, action, args](const std::string& file) {
    json with = args;
    with["file"] = file;
    change(app, action, with);
  });
}

void goToLine(App& app, int line) {
  ed.sel = line;
  app.page = (line + 1) / ROWS;
}

void addLine(App& app, int after) {
  const int scene = ed.scene;
  app.type("What is said here", "", 600, [&app, scene, after](const std::string& text) {
    json made;
    json args = {{"scene", scene}, {"text", text}};
    if (after >= 0) args["after"] = after;
    if (!text.empty() && change(app, "lineAdd", args, &made) && made.is_number()) goToLine(app, made.get<int>());
  });
}

// ---- The characters ----

void characters(App& app, const json& story) {
  if (app.heading("Characters of " + str(story, "title"), true)) {
    ed.people = false;
    app.page = 0;
    return;
  }
  if (ui::button("ve:typed", {204, 56, 200, 40}, "+ Type a name", {true, true, false, 17, ""})) return typeName(app, nullptr);
  if (ui::button("ve:card", {416, 56, 200, 40}, "+ From my cards")) return fromCards(app, nullptr);
  ui::text("Your own names are left out when you export. A character without a picture is shown as a plain shape.", 204, 108, 15, ui::theme.muted);
  const json& people = list(story, "people");
  if (people.empty()) ui::text("No characters yet. Lines are read by the narrator.", 204, 146, 18, ui::theme.gold);
  app.pager(static_cast<int>(people.size()), 6);
  for (int i = app.page * 6; i < static_cast<int>(people.size()) && i < app.page * 6 + 6; i++) {
    const json& p = people[i];
    const std::string who = str(p, "id"), name = str(p, "name"), n = std::to_string(i);
    const int y = 138 + (i - app.page * 6) * 82;
    ui::box({204, y, 1056, 72}, ui::theme.card, ui::theme.border, 10);
    ui::round({216, y + 14, 10, 44}, ui::rgb(hexColor(str(p, "color"), 0x7c6cff)), 4);
    ui::text(clipped(name, 320, 20), 240, y + 14, 20, ui::theme.text, 320, true);
    ui::text(flag(p, "picture") ? "Has a picture" : "No picture", 240, y + 44, 14, ui::theme.muted);
    if (ui::button("ve:rename" + n, {580, y + 16, 130, 40}, "Rename"))
      return app.type("Character's name", name, 40, [&app, who](const std::string& to) { change(app, "personName", {{"who", who}, {"name", to}}); });
    if (ui::button("ve:pic" + n, {718, y + 16, 170, 40}, "Own picture..."))
      return choosePicture(app, "Choose a picture of " + name, "personPicture", {{"who", who}});
    if (ui::button("ve:nopic" + n, {896, y + 16, 180, 40}, "Remove picture", {flag(p, "picture"), false, false, 16, ""})) {
      change(app, "personPicture", {{"who", who}});
      return;
    }
    if (ui::button("delete:who" + n, {1140, y + 16, 108, 40}, "Remove"))
      return app.sure("Remove " + name + "? Their lines stay, read by the narrator.", [&app, who] { change(app, "personDelete", {{"who", who}}); });
  }
}

// ---- The panel beside the scene ----

void panel(App& app, const json& story, const json& scene) {
  const SDL_Rect box{968, 56, 304, 656};
  ui::box(box, ui::theme.panel, ui::theme.border, 10);
  const int x = 980, w = 280, at = ed.scene;
  int y = 68;
  const json& lines = list(scene, "lines");
  const int count = static_cast<int>(lines.size());
  if (ed.sel >= count) ed.sel = count - 1;
  if (ed.sel == NONE) {
    ui::wrapped("Press + Add line to write. Press a row of the scene to change it. Everything is saved as you go.", x, y, w, 16, ui::theme.muted);
    return;
  }
  auto heading = [&](const std::string& text) {
    ui::text(text, x, y, 14, ui::theme.muted, w);
    y += 20;
  };
  auto row = [&](const std::string& id, const std::string& label, bool enabled = true) {
    bool hit = ui::button(id, {x, y, w, 36}, clipped(label, w - 24, 15), {enabled, false, true, 15, ""});
    y += 42;
    return hit;
  };

  if (ed.sel == SCENE) {
    const std::string name = str(scene, "name");
    heading("Scene name");
    if (row("ve:scenename", name))
      return app.type("Scene name", name, 60, [&app, at](const std::string& to) { change(app, "sceneName", {{"scene", at}, {"name", to}}); });
    const bool has = !str(scene, "bg").empty();
    heading(has ? "Background: picture added" : "Background: keeps the last one");
    if (row("ve:bg", "Own picture...")) return choosePicture(app, "Choose a background", "background", {{"scene", at}});
    if (has && row("ve:nobg", "Remove picture")) return static_cast<void>(change(app, "background", {{"scene", at}}));
    heading("Where the story begins");
    const bool first = num(story, "start") == at;
    if (row("ve:start", std::string("Story starts here: ") + (first ? "yes" : "no"), !first)) change(app, "sceneStart", {{"scene", at}});
  } else if (ed.sel == ENDING) {
    const json& choices = list(scene, "choices");
    const int n = static_cast<int>(choices.size());
    heading("After the last line");
    if (!n) {
      const std::string next = str(scene, "next");
      if (row("ve:next", "Then: " + goesTo(story, next)))
        return pickScene(app, story, "Then what?", next, [&app, at](const std::string& to) { change(app, "next", {{"scene", at}, {"goto", to}}); });
      heading("Or let the reader choose");
    }
    for (int i = 0; i < n; i++) {
      const std::string text = str(choices[i], "text"), to = str(choices[i], "goto"), k = std::to_string(i);
      if (row("ve:choice" + k, std::to_string(i + 1) + ". " + text))
        return app.type("Choice (empty to remove)", text, 200, [&app, at, i](const std::string& t) { change(app, "choiceText", {{"scene", at}, {"choice", i}, {"text", t}}); });
      if (row("ve:goto" + k, "    Go to: " + goesTo(story, to)))
        return pickScene(app, story, "Where does it go?", to, [&app, at, i](const std::string& s) { change(app, "choiceGoto", {{"scene", at}, {"choice", i}, {"goto", s}}); });
    }
    if (n < 6 && ui::button("ve:addchoice", {x, y, w, 36}, "+ Add a choice", {true, n == 0, false, 15, ""}))
      return app.type("What the reader can choose", "", 200, [&app, at](const std::string& t) { change(app, "choiceAdd", {{"scene", at}, {"text", t}}); });
    if (n) ui::wrapped("Empty the words of a choice to remove it.", x, y + 46, w, 14, ui::theme.muted);
  } else {
    const int i = ed.sel;
    const std::string text = str(lines[i], "text"), who = str(lines[i], "who");
    const json* speaker = person(story, who);
    heading("Who says it");
    if (row("ve:who", speaker ? str(*speaker, "name") : "Narrator")) {
      std::vector<std::string> names = {"Narrator"}, ids = {""};
      int now = 0;
      for (const auto& p : list(story, "people")) {
        if (str(p, "id") == who) now = static_cast<int>(ids.size());
        names.push_back(str(p, "name")), ids.push_back(str(p, "id"));
      }
      names.push_back("+ Type a name"), names.push_back("+ From my cards");
      return app.pick("Who says it?", names, now, [&app, at, i, ids](int chosen) {
        auto give = [&app, at, i](const std::string& id) { change(app, "lineWho", {{"scene", at}, {"line", i}, {"who", id}}); };
        const int known = static_cast<int>(ids.size());
        if (chosen >= 0 && chosen < known) give(ids[chosen]);
        else if (chosen == known) typeName(app, give);
        else if (chosen == known + 1) fromCards(app, give);
      });
    }
    if (speaker) {
      if (row("ve:whopic", "Their picture..."))
        return choosePicture(app, "Choose a picture of " + str(*speaker, "name"), "personPicture", {{"who", who}});
      if (flag(*speaker, "picture") && row("ve:nowhopic", "Remove their picture")) return static_cast<void>(change(app, "personPicture", {{"who", who}}));
    }
    heading("Words");
    if (row("ve:text", text))
      return app.type("What is said (empty to remove)", text, 600, [&app, at, i](const std::string& t) { change(app, "lineText", {{"scene", at}, {"line", i}, {"text", t}}); });
    // A line too long for its button is shown whole underneath.
    if (ui::textWidth(text, 15) > w - 24) y = std::min(ui::wrapped(clipped(text, w * 7, 15), x, y, w, 15, ui::theme.text) + 12, 480);
    auto move = [&](int by) {
      json to;
      if (change(app, "lineMove", {{"scene", at}, {"line", i}, {"by", by}}, &to) && to.is_number()) goToLine(app, to.get<int>());
    };
    if (ui::button("ve:up", {x, y, 136, 36}, "Move up", {i > 0, false, false, 15, ""})) return move(-1);
    if (ui::button("ve:down", {x + 144, y, 136, 36}, "Move down", {i + 1 < count, false, false, 15, ""})) return move(1);
    y += 42;
    if (row("ve:after", "+ Add line after this")) return addLine(app, i);
    if (row("delete:line", "Remove line"))
      return app.sure("Remove this line?", [&app, at, i] {
        if (change(app, "lineDelete", {{"scene", at}, {"line", i}})) ed.sel = NONE;
      });
  }
}

}

void App::vnEdit(const std::string& id) {
  ed = Editor();
  ed.id = id;
  page = 0;
  returnFocus = "ve:addline";  // the first thing a writer wants
}
void App::vnEditReset() { ed = Editor(); }
bool App::vnEditing() const { return !ed.id.empty(); }

void App::vnEditor() {
  const json story = query("vnOutline", ed.id);
  if (!story.is_object()) return vnEditReset();
  if (ed.people) return characters(*this, story);
  const json& scenes = list(story, "scenes");
  const int total = static_cast<int>(scenes.size());
  ed.scene = std::max(0, std::min(ed.scene, total - 1));
  const json scene = scenes[ed.scene];
  const json& lines = list(scene, "lines");
  const int count = static_cast<int>(lines.size());

  if (ui::button("e:games", {204, 10, 110, 36}, "My stories") || back()) {
    vnEditReset();
    page = 0;
    return;
  }
  const std::string title = str(story, "title");
  if (ui::button("ve:title", {322, 10, 330, 36}, clipped(title, 306, 18)))
    return type("Story title", title, 60, [this](const std::string& t) { change(*this, "title", {{"title", t}}); });
  bool written = false;
  for (const auto& s : scenes) written = written || !list(s, "lines").empty() || !list(s, "choices").empty();
  if (ui::button("e:play", {660, 10, 120, 36}, "Playtest", {written, true, false, 16, ""})) return vnTest(ed.id);
  if (ui::button("ve:people", {788, 10, 180, 36}, "Characters (" + std::to_string(list(story, "people").size()) + ")", {true, false, false, 16, ""})) {
    ed.people = true;
    page = 0;
    return;
  }

  // Scenes, as the maps of a story game.
  auto go = [&](int to) { ed.scene = to, ed.sel = NONE, page = 0; };
  if (ui::button("ve:prevscene", {204, 56, 40, 34}, "\xe2\x97\x80", {ed.scene > 0, false, false, 14, ""})) return go(ed.scene - 1);
  if (ui::button("ve:scene", {250, 56, 300, 34}, clipped(str(scene, "name"), 220, 15) + "  (" + std::to_string(ed.scene + 1) + "/" + std::to_string(total) + ")", {true, false, false, 15, ""}))
    ed.sel = SCENE, page = 0;
  if (ui::button("ve:nextscene", {556, 56, 40, 34}, "\xe2\x96\xb6", {ed.scene + 1 < total, false, false, 14, ""})) return go(ed.scene + 1);
  if (ui::button("ve:addscene", {610, 56, 160, 34}, "+ Add scene", {total < 100, false, false, 15, ""})) {
    json made;
    if (change(*this, "sceneAdd", json::object(), &made) && made.is_number()) go(made.get<int>());
    return;
  }
  if (ui::button("delete:scene", {778, 56, 160, 34}, "Delete scene", {total > 1, false, false, 15, ""})) {
    const int at = ed.scene;
    return sure("Delete " + str(scene, "name") + " and its lines?", [this, at] {
      if (change(*this, "sceneDelete", {{"scene", at}})) ed.scene = 0, ed.sel = NONE, page = 0;
    });
  }
  ui::text(!written ? "Press + Add line to write the first line." : "Press a row to change it. Press Playtest to try the story.", 204, 100, 14, ui::theme.muted, 750);

  // The scene from top to bottom: where it is, what is said, and what follows.
  const int all = count + 2;
  page = std::max(0, std::min(page, (all - 1) / ROWS));
  for (int r = page * ROWS; r < all && r < page * ROWS + ROWS; r++) {
    const int sel = r == 0 ? SCENE : r == count + 1 ? ENDING : r - 1;
    std::string label;
    if (sel == SCENE) {
      label = std::string("Scene name · background: ") + (str(scene, "bg").empty() ? "keeps the last one" : "picture added");
      if (num(story, "start") == ed.scene) label += " · story starts here";
    } else if (sel == ENDING) {
      std::string choices;
      for (const auto& c : list(scene, "choices")) choices += (choices.empty() ? "" : " / ") + str(c, "text");
      label = choices.empty() ? "Then: " + goesTo(story, str(scene, "next")) : "Choices: " + choices;
    } else {
      const json* who = person(story, str(lines[sel], "who"));
      label = (who ? str(*who, "name") : "Narrator") + ":  " + str(lines[sel], "text");
    }
    const std::string id = "ve:row" + std::to_string(r);
    const SDL_Rect where{204, 124 + (r - page * ROWS) * 46, 750, 40};
    if (ui::button(id, where, clipped(label, 724, 16), {true, false, true, 16, ""})) ed.sel = sel;
    if (ed.sel == sel) ui::fill({where.x, where.y + 6, 5, where.h - 12}, ui::theme.gold);
  }
  // Pad: up from the buttons under the scene goes to its last row, and right from a row
  // goes to the panel of the chosen one. The nearest thing is elsewhere on both.
  if (in.dy < 0 && (ui::focused() == "ve:addline" || ui::focused() == "ve:ending"))
    ui::focus("ve:row" + std::to_string(std::min(all, (page + 1) * ROWS) - 1)), ui::stay();
  if (in.dx > 0 && ui::focused().rfind("ve:row", 0) == 0) {
    const int r = std::atoi(ui::focused().c_str() + 6);
    ed.sel = r == 0 ? SCENE : r == count + 1 ? ENDING : r - 1;
    ui::focus(ed.sel == SCENE ? "ve:scenename" : ed.sel != ENDING ? "ve:who" : list(scene, "choices").empty() ? "ve:next" : "ve:choice0");
    ui::stay();
  }
  if (ui::button("ve:addline", {204, 600, 200, 44}, "+ Add line", {count < 200, true, false, 18, ""})) return addLine(*this, -1);
  if (ui::button("ve:ending", {416, 600, 240, 44}, "Choices and what next")) {
    ed.sel = ENDING;
    page = (count + 1) / ROWS;
  }
  pager(all, ROWS);
  panel(*this, story, scene);
}
