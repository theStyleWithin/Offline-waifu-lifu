#include "carts.hpp"

#include "files.hpp"
#include "js.hpp"

static void take(App& app, const json& got) {
  app.state = got["state"];
  app.changed();
}

void chooseFormat(App& app, std::function<void(bool zip)> then) {
  app.pick("Save as", {"Normal file", "Zip file (smaller)"}, -1, [then](int chosen) {
    if (chosen == 0 || chosen == 1) then(chosen == 1);
  });
}

void insertCartridge(App& app) {
  app.chooseFile("Insert a cartridge", {".owlstory", ".run", ".zip", ".html", ".json"}, [&app](const std::string& file) {
    app.attempt([&] {
      const json got = js::call("insertCart", file);
      take(app, got);
      app.say("Inserted " + str(got, "title") + ".");
    });
  });
}

void insertButton(App& app, SDL_Rect r) {
  if (ui::button("cart:insert", r, "Insert a cartridge", {true, false, false, 17, ""})) insertCartridge(app);
}

void ejectCartridge(App& app, const std::string& kind, const std::string& id, const std::string& title) {
  auto eject = [&app, kind, id](const std::string& file) {
    app.attempt([&] {
      take(app, js::call("ejectCart", kind, id, file));
      app.say(file.empty() ? "Ejected. Your saves are kept; the file is still yours." : "Ejected to " + file + ". Your saves are kept.");
    });
  };
  app.attempt([&] {
    const bool copy = js::call("ejectNeedsFile", kind, id).get<bool>();
    // A copy the game holds is written out first.
    const std::string question = "Eject " + title + "? " + (copy ? "It is written to a file of your own, then leaves the game. " : "") + "Your saves are kept.";
    app.sure(question + "\n" + KEEP_PUT, [&app, eject, copy, kind, title] {
      if (!copy) return eject("");
      chooseFormat(app, [eject, kind, title](bool zip) { eject(files::fresh(title, zip ? ".zip" : kind == "vn" ? ".json" : ".owlstory")); });
    });
  });
}

json ejected(App& app, const std::string& kind) {
  json out = json::array();
  for (const auto& cart : app.query("cartList"))
    if (str(cart, "kind") == kind) out.push_back(cart);
  return out;
}

void ejectedRow(App& app, const json& cart, int y, int height) {
  const std::string key = str(cart, "key"), title = str(cart, "title");
  ui::box({204, y, 1056, height}, ui::theme.panel, ui::theme.line, 10);
  ui::text(title, 220, y + 14, 19, ui::theme.muted, 500, true);
  ui::text("Ejected. Your saves are kept.", 220, y + 44, 15, ui::theme.muted, 500);
  if (ui::button("cart:again:" + key, {740, y + (height - 40) / 2, 200, 40}, "Insert again", {true, true, false, 16, ""})) insertCartridge(app);
  if (ui::button("cart:forget:" + key, {952, y + (height - 40) / 2, 130, 40}, "Forget"))
    app.sure("Forget your saves for " + title + "? Its file is not touched.", [&app, key] {
      app.attempt([&] { take(app, js::call("forgetCart", key)); });
    });
}
