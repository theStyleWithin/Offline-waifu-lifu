// Rules and saves. The save has the same layout as the desktop game's save.json, and
// anything this version does not use yet is carried along untouched.
#pragma once
#include <string>
#include <vector>
#include "json.hpp"

using json = nlohmann::json;

namespace game {

struct Rarity { const char* name; int weight; int price; unsigned color; };
extern const Rarity RARITIES[5];
extern const std::vector<std::string> ELEMENTS, TRAITS, NATURES, STATS;

struct Building { const char* id; const char* name; const char* mark; unsigned color; int cost; int science; const char* about; };
extern const std::vector<Building> BUILDINGS;
const Building* building(const std::string& id);

constexpr int SIZE = 12, HALL = 5 * SIZE + 5, MAX_LEVEL = 3;

struct Profile { std::string id, name; long long lastPlayed = 0; };

// Where this device keeps things. Set once at start.
struct Paths {
  std::string data;                  // saves
  std::vector<std::string> pictures; // where the player's pictures and card files are found
  std::string exports;               // where card files are written
};
extern Paths paths;

void seed(unsigned value);
long long now();
std::string newId();
void makeDirs(const std::string& dir);
bool exists(const std::string& file);
std::string readFile(const std::string& file);                       // throws
void writeFile(const std::string& file, const std::string& bytes);   // whole or not at all
// Files in the picture folders ending in one of these, as full paths.
std::vector<std::string> listFiles(const std::vector<std::string>& endings);
std::string baseName(const std::string& file);

std::vector<Profile> profiles();
std::string createProfile(const std::string& name);
void deleteProfile(const std::string& id);
// The first time, brings profiles over from another data folder. The originals are only read.
int adoptProfiles(const std::string& from);

class Game {
 public:
  json state;
  std::string dir, name, notice;
  void open(const Profile& profile);
  void save();
  std::string artPath(const std::string& art) const;

  json* card(const std::string& id);
  json* character(const std::string& id);
  void saveCard(json fields, const std::string& picture); // picture: a file to copy in, or ""
  void deleteCard(const std::string& id);
  int importCards(const std::string& file, int& skipped);
  std::string exportCards(); // answers with where the file went

  void draw();
  void resolve(const std::string& choice); // keep, sell or discard
  void skip();
  void back();
  int sellPrice(const json& card);
  void release(const std::string& characterId);

  void found();
  void build(int plot, const std::string& type);
  void upgrade(int plot);
  void clear(int plot);
  std::string harvest(int plot);
  void endDay();
  int capacity();
  int defense();
  // Free Build: a second town and farm where everything costs nothing.
  json freeMap(bool farm);                                        // what is there, or an empty one
  void freePaint(bool farm, int index, const std::string& brush); // a type, "field:crop", or "" to erase
  void freeRename(bool farm, const std::string& name);
  void freeReset(bool farm);
  struct Gains { int food, supplies, science, gold, staffed; };
  Gains gains();

 private:
  int levels(const std::string& type);
  int make(const std::string& type, int each);
};

}
