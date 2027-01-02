// What every screen shares. The rules and saves are the desktop game's own (see js.hpp);
// the screens only draw what they are given and say what was chosen.
#pragma once
#include <SDL.h>
#include <functional>
#include <map>
#include <set>
#include <string>
#include <vector>

#include "files.hpp"
#include "js.hpp"
#include "ui.hpp"

using js::json;

constexpr const char* VERSION = "0.4";

// Text, numbers and lists from the game's data, without tripping on what is missing.
inline std::string str(const json& j, const char* key, const std::string& otherwise = "") {
  auto it = j.is_object() ? j.find(key) : j.end();
  return j.is_object() && it != j.end() && it->is_string() ? it->get<std::string>() : otherwise;
}
inline int num(const json& j, const char* key, int otherwise = 0) {
  auto it = j.is_object() ? j.find(key) : j.end();
  return j.is_object() && it != j.end() && it->is_number() ? static_cast<int>(it->get<double>()) : otherwise;
}
inline bool flag(const json& j, const char* key) {
  auto it = j.is_object() ? j.find(key) : j.end();
  return j.is_object() && it != j.end() && it->is_boolean() && it->get<bool>();
}
inline const json& list(const json& j, const char* key) {
  static const json none = json::array();
  auto it = j.is_object() ? j.find(key) : j.end();
  return j.is_object() && it != j.end() && (it->is_array() || it->is_object()) ? *it : none;
}
inline std::string plus(int n) { return std::string(n >= 0 ? "+" : "") + std::to_string(n); }
unsigned hexColor(const std::string& text, unsigned otherwise = 0x9aa3ad);

struct App {
  // ---- The game that is open ----
  json state, defs, profile;
  std::string day, folder; // folder: the open profile's own
  bool playing = false;
  std::map<std::string, json> answers; // queries since the last change

  // ---- Where the player is ----
  std::string view = "start", message, viewing;
  ui::Input in;
  Uint32 messageUntil = 0;
  int page = 0;
  std::string settingsFrom = "swiper"; // where Back leaves Settings for
  bool running = true;

  // ---- Questions drawn over the screen ----
  std::string confirmText;
  std::function<void()> confirmed;
  std::function<void(const std::string&)> typedDone;
  std::string pickTitle;
  std::vector<std::string> pickOptions;
  int pickAt = 0, pickPage = 0;
  std::function<void(int)> picked;

  void say(const std::string& m);
  bool attempt(const std::function<void()>& f); // a refusal by the game is shown, not fatal
  void note(const char* format, ...);
  // Does one thing in the game. False if it was refused; the reason is on screen.
  bool act(const std::string& action, const json& args = json::object(), json* result = nullptr);
  // A question for the game's rules, remembered until the next change.
  template <class... A>
  const json& query(const std::string& name, const A&... args) {
    json packed = json::array();
    (packed.push_back(args), ...);
    std::string key = name + packed.dump();
    auto found = answers.find(key);
    if (found != answers.end()) return found->second;
    json got;
    attempt([&] { got = js::callWith(name, packed); });
    return answers.emplace(key, std::move(got)).first->second;
  }
  void changed() { answers.clear(), namesStale = true; }
  bool namesStale = true; // the player's own names, which are never translated
  void enter(const json& snapshot);
  void leave();
  void show(const std::string& name);
  std::string overlayFocus; // where the choice starts on the next question or list
  std::string returnFocus;  // where it goes on the next frame of a screen
  void sure(const std::string& question, std::function<void()> then);
  void type(const std::string& title, const std::string& start, int limit, std::function<void(const std::string&)> done);
  void pick(const std::string& title, std::vector<std::string> options, int current, std::function<void(int)> done);

  // ---- Looking things up ----
  const json* card(const std::string& id) const;
  const json* character(const std::string& id) const;
  const json* item(const std::string& id) const;
  std::string artPath(const std::string& art); // empty if the player's file has moved or gone
  unsigned rarityColor(const std::string& rarity) const;
  bool blurred(const std::string& art) const; // a blurred card stays blurred wherever its picture shows
  int owned(const std::string& itemId) const;

  // ---- Pieces screens are made of ----
  bool back() const; // B, when nothing is over the screen
  mutable bool backUsed = false; // the screen has answered this B
  bool heading(const std::string& title, bool hasBack = false);
  void pager(int total, int perPage, int y = 670);
  void art(const std::string& art, SDL_Rect r, bool cover = true);
  void cardFace(SDL_Rect r, const json& card, const std::string& title, int imageHeight);
  // A card in a grid of five across. True when chosen.
  bool tile(const std::string& id, SDL_Rect r, const json& card, const std::string& title);
  void statBox(int x, int y, int w, const std::string& value, const std::string& label);
  // A button that opens a list to choose from. `blank` is the choice of none.
  bool chooser(const std::string& id, SDL_Rect r, const std::string& label, std::vector<std::string> options,
               const std::string& value, const std::string& blank, std::function<void(const std::string&)> done);

  // ---- Screens ----
  void draw();
  void sidebar();
  void turn(int by); // L and R go through the menu
  void start();
  void settings();
  void overlay();

  void cards();
  void edit();
  void files();
  void backup();
  void swiper();
  void collection();
  void characterScreen();
  void hotel();
  void party();
  void items();
  void trader();
  void quests();
  void wheels();
  void battle();
  void town();
  void games();
  void story();
  void storyReset(); // back to the list of games
  void vn();
  void vnStop(); // closes the visual novel being played
  bool vnPlaying() const;
  void vnTest(const std::string& id); // plays a story from its editor
  // Writing a visual novel of the player's own (vnedit.cpp)
  void vnEdit(const std::string& id);
  void vnEditor();
  void vnEditReset();
  bool vnEditing() const;

  // Lists of the player's files, to pick one from.
  std::string fileTitle, fileFrom;
  std::vector<std::string> fileEndings;
  std::function<void(const std::string&)> fileDone;
  // `deep` also lists what is in folders inside the usual ones.
  void chooseFile(const std::string& title, std::vector<std::string> endings, std::function<void(const std::string&)> done, bool deep = false);
  std::vector<std::string> fileFound;
  bool fileDeep = false;

  // Card Maker
  json draft = json::object(), draftOpened; // the card as typed, and as it was opened
  std::string draftPicture, search, series, cardFolder;
  std::set<std::string> ticked;
  bool choosing = false; // choosing cards to export
  void importCards();
  void exportCards(const json& ids);
  void send(const std::string& cardId, bool move);
  // Folders above a list. With `arranging`, a second press says where the first goes.
  void folderBar(const std::string& area, std::string& open, int y);
  bool arranging = false;
  std::string moving;

  // Collection and Hotel
  json filters = json::object(), hotelFilters = json::object();
  std::string characterFolder;
  void roster(json& chosen, int y, bool withSort = true);

  std::string tab = "food";
  int battleStage = 0;
  // The prize wheel that is turning, and where each one stopped.
  std::map<std::string, double> angle;
  std::string spinning, spinMessage;
  double spinFrom = 0;
  Uint32 spinStart = 0;
  // Town, farm, Free Build and the insides of homes.
  std::string sim = "town", townTab = "map", freeMap = "town", brush = "look", crop = "lemon", piece = "bed";
  int backTo = -1; // the plot to choose again, out of a home
  int plot = -1, inside = -1, room = 0, phase = 1, freeDay = 1, panelPage = 0;
  bool watching = false, walking = false, wantPanel = false;
  Uint32 watchedAt = 0;
  struct Walker { SDL_Point from, to; Uint32 since; };
  std::map<std::string, Walker> walkers;
  void resetTown();
  bool moving_things() const { return !spinning.empty() || walking || (watching && SDL_GetTicks() - watchedAt > 3500) || (!stackPaused && view == "games") || vnMoving(); }
  bool vnMoving() const; // the story on screen is changing by itself

  // Mini games
  std::string opponent;
  json held; // what is picked up on a board
  std::string promo = "queen";
  json stack;  // the falling blocks as last heard of
  bool stackPaused = true;
  Uint32 stackAt = 0;
  void stackSync(); // writes the boards down
  void stackStop(); // and lets them go
  bool inMatch() const;

  FILE* logFile = nullptr;
};
