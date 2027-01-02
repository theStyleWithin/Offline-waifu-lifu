#include "app.hpp"

#include <algorithm>
#include <cstdarg>
#include <cstdio>

unsigned hexColor(const std::string& text, unsigned otherwise) {
  unsigned v = 0;
  if (text.size() == 7 && text[0] == '#' && sscanf(text.c_str() + 1, "%x", &v) == 1) return v;
  return otherwise;
}

void App::note(const char* format, ...) {
  if (!logFile) return;
  va_list args;
  va_start(args, format);
  fprintf(logFile, "%u ", SDL_GetTicks());
  vfprintf(logFile, format, args);
  fputc('\n', logFile);
  fflush(logFile);
  va_end(args);
}

void App::say(const std::string& m) {
  message = m;
  messageUntil = SDL_GetTicks() + 6000;
}

bool App::attempt(const std::function<void()>& f) {
  try {
    f();
    return true;
  } catch (const std::exception& e) {
    say(e.what());
    note("refused: %s", e.what());
    return false;
  }
}

bool App::act(const std::string& action, const json& args, json* result) {
  message.clear();
  return attempt([&] {
    json reply = js::call("act", action, args);
    state = std::move(reply["state"]);
    day = str(reply, "day", day);
    changed();
    json& r = reply["result"];
    if (result) *result = r;
    else if (r.is_string() && !r.get<std::string>().empty()) say(r.get<std::string>());
  });
}

void App::enter(const json& snapshot) {
  state = snapshot.at("state");
  day = str(snapshot, "day");
  profile = snapshot.at("profile");
  folder = str(snapshot, "dir");
  playing = true;
  changed();
  ui::forgetPictures();
  draft = draftOpened = json::object();
  draftPicture.clear();
  search.clear();
  series.clear();
  cardFolder.clear();
  characterFolder.clear();
  ticked.clear();
  choosing = arranging = false;
  moving.clear();
  filters = {{"search", ""}, {"rarity", ""}, {"element", ""}, {"trait", ""}, {"nature", ""}, {"series", ""}, {"tag", ""}, {"sort", "my order"}};
  hotelFilters = filters;
  hotelFilters["sort"] = "level";
  tab = "food";
  battleStage = 0;
  resetTown();
  storyReset();
  opponent.clear();
  held = nullptr;
  stack = nullptr;
  stackPaused = true;
  const json place = state.value("place", json::object());
  viewing = str(place, "viewing");
  view = str(place, "view", "swiper");
  if (view == "settings" || view == "vn") view = "swiper";
  page = 0;
  message.clear();
  if (!str(snapshot, "notice").empty()) say(str(snapshot, "notice"));
}

void App::leave() {
  stackStop();
  attempt([this] { js::call("leave"); });
  playing = false;
  state = json();
  changed();
  ui::forgetPictures();
  view = "start";
  page = 0;
}

void App::show(const std::string& name) {
  stackStop();
  held = nullptr;
  view = name;
  page = 0;
  message.clear();
  choosing = arranging = false;
  ticked.clear();
  moving.clear();
  watching = walking = false;
  note("view %s", name.c_str());
  // Remembered so that the game reopens on the same screen.
  if (playing && name != "settings" && name != "files") {
    try {
      json reply = js::call("act", "setPlace", json{{"view", name}, {"viewing", viewing.empty() ? json() : json(viewing)}});
      state = std::move(reply["state"]);
    } catch (const std::exception& e) {
      note("place: %s", e.what());
    }
  }
}

void App::sure(const std::string& question, std::function<void()> then) {
  message.clear(); // the last news would sit over the question
  confirmText = question;
  confirmed = std::move(then);
  overlayFocus = "no"; // the answer that loses nothing
}

void App::type(const std::string& title, const std::string& start, int limit, std::function<void(const std::string&)> done) {
  typedDone = std::move(done);
  if (ui::focused().rfind("pick:", 0) != 0) returnFocus = ui::focused();
  ui::ask(title, start, limit);
}

void App::pick(const std::string& title, std::vector<std::string> options, int current, std::function<void(int)> done) {
  message.clear();
  // The cursor comes back to what opened the list, unless a press there spends or removes.
  const std::string from = ui::focused();
  if (!from.empty() && from.rfind("pick:", 0) != 0 && !ui::acts(from)) returnFocus = from;
  pickTitle = title;
  pickOptions = std::move(options);
  pickAt = current;
  pickPage = current > 0 ? current / 30 : 0;
  picked = std::move(done);
  overlayFocus = current >= 0 ? "pick:" + std::to_string(current) : "";
  if (current < 0 && !pickOptions.empty() && pickOptions[0].rfind("Empty", 0) == 0) overlayFocus = "pick:1";
}

void App::chooseFile(const std::string& title, std::vector<std::string> endings, std::function<void(const std::string&)> done, bool deep) {
  fileTitle = title;
  fileEndings = std::move(endings);
  fileDone = std::move(done);
  fileFrom = view;
  show("files");
  fileDeep = deep;
  const auto found = files::list(fileEndings, deep);
  fileFound = found;
  if (!found.empty()) returnFocus = "f:" + found[0];
}

void App::stackSync() {
  if (!playing || !stack.is_object() || !inMatch()) return;
  try {
    json pos = js::call("stackPos");
    if (pos.is_null()) return;
    json reply = js::call("act", "gameSync", json{{"pos", pos}});
    state = std::move(reply["state"]);
    changed();
  } catch (const std::exception& e) {
    say(e.what());
  }
}

void App::stackStop() {
  if (!stack.is_object()) return;
  stackSync();
  attempt([] { js::call("stackForget"); });
  stack = nullptr;
  stackPaused = true;
}

bool App::inMatch() const {
  auto it = state.is_object() ? state.find("match") : state.end();
  return state.is_object() && it != state.end() && it->is_object() && str(*it, "over").empty();
}

static const json* byId(const json& list, const std::string& id) {
  if (list.is_array())
    for (const auto& x : list)
      if (str(x, "id") == id) return &x;
  return nullptr;
}
const json* App::card(const std::string& id) const { return byId(list(state, "cards"), id); }
const json* App::character(const std::string& id) const { return byId(list(state, "characters"), id); }
const json* App::item(const std::string& id) const { return byId(list(defs, "items"), id); }
int App::owned(const std::string& itemId) const { return num(state.value("inventory", json::object()), itemId.c_str()); }

unsigned App::rarityColor(const std::string& rarity) const {
  for (const auto& r : list(defs, "rarities"))
    if (str(r, "name") == rarity) return hexColor(str(r, "color"));
  return 0x9aa3ad;
}

bool App::blurred(const std::string& art) const {
  for (const auto& c : list(state, "cards"))
    if (flag(c, "blurred") && str(c, "art") == art) return true;
  return false;
}

bool App::back() const {
  if (!(in.back && confirmText.empty() && pickOptions.empty() && !ui::typing())) return false;
  backUsed = true;
  return true;
}

bool App::heading(const std::string& title, bool hasBack) {
  ui::text(title, 204, 16, 26, ui::theme.text, hasBack ? 920 : 1060, true);
  return hasBack && (ui::button("back", {1158, 12, 110, 38}, "Back") || back());
}

void App::pager(int total, int perPage, int y) {
  int pages = std::max(1, (total + perPage - 1) / perPage);
  page = std::max(0, std::min(page, pages - 1));
  if (pages < 2) return;
  if (ui::button("prev", {610, y, 100, 40}, "Previous", {page > 0})) page--;
  ui::centered(std::to_string(page + 1) + " / " + std::to_string(pages), {720, y, 90, 40}, 17, ui::theme.muted);
  if (ui::button("next", {820, y, 100, 40}, "Next", {page < pages - 1})) page++;
}

std::string App::artPath(const std::string& art) {
  const json& places = query("artPlaces");
  const auto at = places.find(art);
  return at != places.end() && at->is_string() ? at->get<std::string>() : folder + "/art/" + art;
}

void App::art(const std::string& file, SDL_Rect r, bool cover) {
  const std::string where = artPath(file);
  if (where.empty()) { // see Backup to find it again
    ui::fill(r, ui::theme.control);
    if (r.w >= 90) ui::centered("Picture not found", r, 14, ui::theme.muted);
    return;
  }
  ui::picture(where, r, cover, blurred(file));
}

void App::cardFace(SDL_Rect r, const json& c, const std::string& title, int imageHeight) {
  ui::round(r, ui::rgb(rarityColor(str(c, "rarity"))), 14);
  ui::round({r.x + 3, r.y + 3, r.w - 6, r.h - 6}, ui::theme.card, 11);
  art(str(c, "art"), {r.x + 3, r.y + 3, r.w - 6, imageHeight});
  ui::text(title, r.x + 10, r.y + imageHeight + 8, 16, ui::theme.text, r.w - 20, true);
  int y = r.y + imageHeight + 30;
  for (const std::string& line : {str(c, "rarity") + " · " + str(c, "element"), str(c, "trait") + " · " + str(c, "nature")}) {
    if (y + 14 > r.y + r.h) break;
    ui::text(line, r.x + 10, y, 13, ui::theme.muted, r.w - 20);
    y += 17;
  }
}

bool App::tile(const std::string& id, SDL_Rect r, const json& c, const std::string& title) {
  bool hit = ui::area(id, r);
  if (ui::focused() == id || moving == id) ui::round({r.x - 4, r.y - 4, r.w + 8, r.h + 8}, ui::rgb(moving == id ? 0xe0588f : 0xffd978), 17);
  cardFace(r, c, title, r.h - 66);
  return hit;
}

void App::statBox(int x, int y, int w, const std::string& value, const std::string& label) {
  ui::round({x, y, w, 50}, ui::theme.card, 10);
  ui::centered(value, {x, y + 4, w, 24}, 17, ui::theme.text, true);
  ui::centered(label, {x, y + 28, w, 18}, 12, ui::theme.muted);
}

bool App::chooser(const std::string& id, SDL_Rect r, const std::string& label, std::vector<std::string> options,
                  const std::string& value, const std::string& blank, std::function<void(const std::string&)> done) {
  std::string shown = value.empty() ? blank : value;
  if (!ui::button(id, r, label.empty() ? shown : label + ": " + shown, {true, false, true, 15, ""})) return false;
  if (!blank.empty()) options.insert(options.begin(), blank);
  auto at = std::find(options.begin(), options.end(), shown);
  std::vector<std::string> copy = options;
  pick(label.empty() ? blank : label, std::move(options), at == copy.end() ? 0 : static_cast<int>(at - copy.begin()),
       [copy, blank, done](int i) { done(!blank.empty() && i == 0 ? "" : copy[i]); });
  return true;
}

void App::overlay() {
  if (!overlayFocus.empty() && !ui::typing()) {
    ui::focus(overlayFocus);
    overlayFocus.clear();
  }
  if (ui::typing()) {
    std::string out;
    if (ui::keyboard(in, out) && typedDone) {
      auto done = typedDone;
      attempt([&] { done(out); });
    }
  } else if (!confirmText.empty()) {
    ui::box({240, 210, 800, 260}, ui::theme.panel, ui::theme.border, 14);
    ui::wrapped(confirmText, 276, 250, 728, 20, ui::theme.text);
    bool no = ui::button("no", {340, 390, 270, 52}, "No") || in.back;
    bool yes = ui::button("yes", {670, 390, 270, 52}, "Yes", {true, true, false, 20, ""});
    if (yes || no) {
      auto then = confirmed;
      confirmText.clear();
      if (yes) attempt(then);
    }
  } else {
    int total = static_cast<int>(pickOptions.size()), pages = (total + 29) / 30;
    ui::box({160, 40, 960, 640}, ui::theme.panel, ui::theme.border, 14);
    ui::text(pickTitle, 190, 60, 22, ui::theme.text, 740, true);
    if (ui::button("pick:cancel", {974, 54, 120, 38}, "Cancel") || in.back) {
      pickOptions.clear();
      return;
    }
    for (int i = pickPage * 30; i < total && i < pickPage * 30 + 30; i++) {
      int k = i - pickPage * 30;
      if (ui::button("pick:" + std::to_string(i), {190 + (k % 3) * 304, 108 + (k / 3) * 50, 292, 42}, pickOptions[i],
                     {true, i == pickAt, true, 16, ""})) {
        auto done = picked;
        pickOptions.clear();
        attempt([&] { done(i); });
        return;
      }
    }
    if (pages > 1) {
      if (ui::button("pick:prev", {490, 624, 100, 40}, "Previous", {pickPage > 0})) pickPage--;
      ui::centered(std::to_string(pickPage + 1) + " / " + std::to_string(pages), {600, 624, 80, 40}, 16, ui::theme.muted);
      if (ui::button("pick:next", {690, 624, 100, 40}, "Next", {pickPage < pages - 1})) pickPage++;
    }
  }
}
