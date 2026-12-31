#include "game.hpp"

#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cstdio>
#include <ctime>
#include <random>
#include <stdexcept>

namespace game {

const Rarity RARITIES[5] = {
    {"Common", 50, 10, 0x9aa3ad}, {"Uncommon", 28, 25, 0x4cc25a}, {"Rare", 14, 60, 0x3b8cff},
    {"Epic", 6, 150, 0xa35bff},   {"Legendary", 2, 500, 0xffb31f}};
const std::vector<std::string> ELEMENTS = {"None", "Fire", "Water", "Wind", "Earth", "Light", "Dark", "Metal", "Nature", "Electric", "Ice", "Music"};
const std::vector<std::string> TRAITS = {"Strong", "Perceptive", "Enduring", "Charismatic", "Intelligent", "Agile", "Lucky"};
const std::vector<std::string> NATURES = {"Bashful", "Calm", "Cheerful", "Docile", "Impish", "Jolly", "Modest", "Quiet", "Relaxed", "Serious", "Timid"};
const std::vector<std::string> STATS = {"Strength", "Perception", "Endurance", "Charisma", "Intelligence", "Agility", "Luck"};

const std::vector<Building> BUILDINGS = {
    {"hall", "Town Hall", "TH", 0xc9b26b, 0, 0, "Homes for 4."},
    {"house", "House", "Ho", 0xd9785b, 20, 0, "Homes for 4 per level."},
    {"farm", "Farm", "Fa", 0xd8b84a, 20, 0, "+6 food per level each day."},
    {"workshop", "Workshop", "Wk", 0x8d8f9c, 25, 0, "+5 supplies per level each day."},
    {"school", "School", "Sc", 0x5b86c9, 40, 0, "+3 science per level each day."},
    {"tower", "Watchtower", "Tw", 0x7a6a58, 30, 5, "+5 defense per level."},
    {"cafe", "Cafe", "Ca", 0xa96b4f, 40, 10, "+40 gold per level each day."},
    {"park", "Park", "Pk", 0x4fae8a, 35, 15, "Party bond +2 per level each day."},
    {"bakery", "Bakery", "Bk", 0xe09a5f, 45, 20, "One baked item per level each day."},
    {"gym", "Gym", "Gy", 0xa35bd0, 60, 30, "Party +15 XP per level each day."},
    {"grove", "Grove", "Gr", 0x2f7d46, 10, 0, "Harvest it for berries once a day."},
    {"road", "Road", "", 0x6b6b72, 2, 0, "For looks."},
    {"rock", "Rocks", "Rk", 0x777b85, 0, 0, "Clear them for supplies."}};

const Building* building(const std::string& id) {
  for (const auto& b : BUILDINGS)
    if (id == b.id) return &b;
  return nullptr;
}

Paths paths;
static std::mt19937 rng{1};
void seed(unsigned value) { rng.seed(value); }
static int roll(int n) { return n > 0 ? static_cast<int>(rng() % n) : 0; }
static double chance() { return rng() / 4294967296.0; }

long long now() { return static_cast<long long>(std::time(nullptr)) * 1000; }

std::string newId() {
  static const char* hex = "0123456789abcdef";
  std::string id = "00000000-0000-4000-8000-000000000000";
  for (char& c : id)
    if (c == '0') c = hex[roll(16)];
  return id;
}

void makeDirs(const std::string& dir) {
  for (size_t i = 1; i <= dir.size(); i++) {
    if (i == dir.size() || dir[i] == '/') {
      std::string part = dir.substr(0, i);
      if (!part.empty() && part.back() != ':') mkdir(part.c_str(), 0777);
    }
  }
}

bool exists(const std::string& file) {
  struct stat s;
  return stat(file.c_str(), &s) == 0;
}

std::string readFile(const std::string& file) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) throw std::runtime_error("Could not open " + baseName(file) + ".");
  std::string out;
  char piece[65536];
  size_t got;
  while ((got = fread(piece, 1, sizeof piece, f)) > 0) out.append(piece, got);
  bool bad = ferror(f);
  fclose(f);
  if (bad) throw std::runtime_error("Could not read " + baseName(file) + ".");
  return out;
}

// The Switch's SD card cannot rename over a file, so the old one is moved aside first.
static void replace(const std::string& temp, const std::string& file) {
  if (exists(file)) {
    std::string old = file + ".bak";
    remove(old.c_str());
    if (rename(file.c_str(), old.c_str()) != 0) throw std::runtime_error("Could not save.");
  }
  if (rename(temp.c_str(), file.c_str()) != 0) throw std::runtime_error("Could not save.");
}

void writeFile(const std::string& file, const std::string& bytes) {
  std::string temp = file + ".tmp";
  FILE* f = fopen(temp.c_str(), "wb");
  if (!f) throw std::runtime_error("Could not save. Is the card full or read-only?");
  bool ok = fwrite(bytes.data(), 1, bytes.size(), f) == bytes.size();
  ok = fclose(f) == 0 && ok;
  if (!ok) throw std::runtime_error("Could not save. Is the card full?");
  replace(temp, file);
}

std::string baseName(const std::string& file) {
  size_t slash = file.find_last_of('/');
  return slash == std::string::npos ? file : file.substr(slash + 1);
}

static std::string lower(std::string s) {
  for (char& c : s) c = static_cast<char>(tolower(static_cast<unsigned char>(c)));
  return s;
}

std::vector<std::string> listFiles(const std::vector<std::string>& endings) {
  std::vector<std::string> out;
  for (const auto& dir : paths.pictures) {
    DIR* d = opendir(dir.c_str());
    if (!d) continue;
    while (dirent* e = readdir(d)) {
      std::string name = e->d_name, low = lower(name);
      for (const auto& end : endings)
        if (low.size() > end.size() && low.compare(low.size() - end.size(), end.size(), end) == 0) {
          out.push_back(dir + "/" + name);
          break;
        }
    }
    closedir(d);
  }
  std::sort(out.begin(), out.end());
  return out;
}

static std::string cut(const std::string& s, size_t max) {
  size_t a = s.find_first_not_of(" \t\r\n"), b = s.find_last_not_of(" \t\r\n");
  if (a == std::string::npos) return "";
  std::string t = s.substr(a, b - a + 1);
  if (t.size() > max) {
    t.resize(max);
    while (!t.empty() && (static_cast<unsigned char>(t.back()) & 0x80)) t.pop_back();
  }
  return t;
}

static std::string profileDir(const std::string& id) { return paths.data + "/profiles/" + id; }

std::vector<Profile> profiles() {
  std::vector<Profile> out;
  DIR* d = opendir((paths.data + "/profiles").c_str());
  if (!d) return out;
  while (dirent* e = readdir(d)) {
    std::string id = e->d_name;
    if (id.size() != 36) continue;
    try {
      json info = json::parse(readFile(profileDir(id) + "/profile.json"));
      out.push_back({id, info.value("name", "Player"), info.value("lastPlayed", 0LL)});
    } catch (const std::exception&) {
      out.push_back({id, "Recovered profile", 0});
    }
  }
  closedir(d);
  std::sort(out.begin(), out.end(), [](const Profile& a, const Profile& b) {
    return a.lastPlayed != b.lastPlayed ? a.lastPlayed > b.lastPlayed : a.name < b.name;
  });
  return out;
}

std::string createProfile(const std::string& raw) {
  std::string name = cut(raw, 30);
  if (name.empty()) throw std::runtime_error("A profile needs a name.");
  for (const auto& p : profiles())
    if (lower(p.name) == lower(name)) throw std::runtime_error("That name is taken.");
  std::string id = newId();
  makeDirs(profileDir(id) + "/art");
  writeFile(profileDir(id) + "/profile.json", json{{"name", name}, {"lastPlayed", now()}}.dump());
  return id;
}

static void removeAll(const std::string& dir) {
  if (DIR* d = opendir(dir.c_str())) {
    while (dirent* e = readdir(d)) {
      std::string name = e->d_name;
      if (name != "." && name != "..") removeAll(dir + "/" + name);
    }
    closedir(d);
    rmdir(dir.c_str());
  } else {
    remove(dir.c_str());
  }
}

void deleteProfile(const std::string& id) {
  if (id.size() == 36) removeAll(profileDir(id));
}

static void copyTree(const std::string& from, const std::string& to) {
  if (DIR* d = opendir(from.c_str())) {
    mkdir(to.c_str(), 0777);
    while (dirent* e = readdir(d)) {
      std::string name = e->d_name;
      if (name != "." && name != "..") copyTree(from + "/" + name, to + "/" + name);
    }
    closedir(d);
  } else {
    writeFile(to, readFile(from));
  }
}

int adoptProfiles(const std::string& from) {
  std::string mark = paths.data + "/profiles-brought-over";
  if (exists(mark) || !profiles().empty()) return 0;
  DIR* d = opendir((from + "/profiles").c_str());
  if (!d) return 0;
  int n = 0;
  while (dirent* e = readdir(d)) {
    std::string id = e->d_name;
    if (id.size() != 36) continue;
    copyTree(from + "/profiles/" + id, profileDir(id));
    n++;
  }
  closedir(d);
  writeFile(mark, from);
  return n;
}

// ---- One player's game ----

static json empty() {
  return {{"version", 1},     {"gold", 0},          {"cards", json::array()}, {"characters", json::array()},
          {"encounter", nullptr}, {"behind", json::array()}, {"ahead", json::array()},  {"inventory", json::object()},
          {"town", nullptr},  {"folders", {{"cards", json::array()}, {"characters", json::array()}}}};
}

void Game::open(const Profile& profile) {
  dir = profileDir(profile.id);
  name = profile.name;
  notice.clear();
  makeDirs(dir + "/art");
  state = nullptr;
  std::string file = dir + "/save.json";
  for (const std::string& from : {file, file + ".bak"}) {
    if (!exists(from)) continue;
    try {
      json raw = json::parse(readFile(from));
      if (!raw.is_object() || !raw.value("cards", json()).is_array() || !raw.value("characters", json()).is_array())
        throw std::runtime_error("not a save");
      state = raw;
      break;
    } catch (const std::exception&) {
      // Set the unreadable file aside so that nothing overwrites it.
      rename(from.c_str(), (from + ".damaged-" + std::to_string(now())).c_str());
      notice = "A save file could not be read and was set aside.";
    }
  }
  if (state.is_null()) state = empty();
  json base = empty();
  for (auto& [key, value] : base.items())
    if (!state.contains(key)) state[key] = value;
  try {
    writeFile(dir + "/profile.json", json{{"name", name}, {"lastPlayed", now()}}.dump());
  } catch (const std::exception&) {
  }
}

void Game::save() { writeFile(dir + "/save.json", state.dump()); }
std::string Game::artPath(const std::string& art) const { return dir + "/art/" + art; }

json* Game::card(const std::string& id) {
  for (auto& c : state["cards"])
    if (c.value("id", "") == id) return &c;
  return nullptr;
}
json* Game::character(const std::string& id) {
  for (auto& c : state["characters"])
    if (c.value("id", "") == id) return &c;
  return nullptr;
}

static std::string imageType(const std::string& b) {
  if (b.size() > 8 && b.compare(0, 8, "\x89PNG\r\n\x1a\n", 8) == 0) return "png";
  if (b.size() > 3 && b.compare(0, 3, "\xff\xd8\xff", 3) == 0) return "jpg";
  if (b.size() > 6 && (b.compare(0, 6, "GIF87a") == 0 || b.compare(0, 6, "GIF89a") == 0)) return "gif";
  if (b.size() > 12 && b.compare(0, 4, "RIFF") == 0 && b.compare(8, 4, "WEBP") == 0) return "webp";
  return "";
}

static std::string addArt(const std::string& dir, const std::string& bytes) {
  std::string type = imageType(bytes);
  if (type.empty()) throw std::runtime_error("Use a PNG, JPG or GIF picture.");
  if (bytes.size() > 20u * 1024 * 1024) throw std::runtime_error("That picture is over 20 MB.");
  std::string art = newId() + "." + type;
  writeFile(dir + "/art/" + art, bytes);
  return art;
}

void Game::saveCard(json fields, const std::string& picture) {
  std::string cardName = cut(fields.value("name", ""), 60);
  if (cardName.empty()) throw std::runtime_error("A card needs a name.");
  fields["name"] = cardName;
  std::string id = fields.value("id", "");
  if (!picture.empty()) fields["art"] = addArt(dir, readFile(picture));
  if (fields.value("art", "").empty()) throw std::runtime_error("A card needs a picture.");
  if (json* old = card(id)) {
    std::string before = old->value("art", "");
    old->update(fields);
    if (before != fields.value("art", "")) remove(artPath(before).c_str());
  } else {
    fields["id"] = newId();
    fields["minted"] = 0;
    fields["createdAt"] = now();
    state["cards"].push_back(fields);
  }
  save();
}

template <class Keep>
static void filter(json& list, Keep keep) {
  json out = json::array();
  if (list.is_array())
    for (auto& item : list)
      if (keep(item)) out.push_back(item);
  list = out;
}

// Takes characters out of every party, home, mission and workplace.
static void forget(json& state, const std::vector<std::string>& gone) {
  auto is = [&](const json& v) { return v.is_string() && std::find(gone.begin(), gone.end(), v.get<std::string>()) != gone.end(); };
  auto slots = [&](json& list) {
    if (list.is_array())
      for (auto& v : list)
        if (is(v)) v = nullptr;
  };
  if (state.contains("party")) slots(state["party"]);
  if (state.contains("parties"))
    for (auto& p : state["parties"])
      if (p.contains("slots")) slots(p["slots"]);
  if (state.contains("lineup")) filter(state["lineup"], [&](const json& v) { return !is(v); });
  for (const char* key : {"town", "freeTown", "farm", "freeFarm"}) {
    if (!state.contains(key) || !state[key].is_object()) continue;
    json& map = state[key];
    if (map.contains("tiles"))
      for (auto& t : map["tiles"])
        if (t.is_object() && t.contains("residents")) filter(t["residents"], [&](const json& v) { return !is(v); });
    if (map.contains("workers")) filter(map["workers"], [&](const json& v) { return !is(v); });
    if (map.contains("missions"))
      filter(map["missions"], [&](const json& m) { return !is(m.value("characterId", json())); });
  }
}

void Game::deleteCard(const std::string& id) {
  json* c = card(id);
  if (!c) return;
  std::string art = c->value("art", "");
  std::vector<std::string> gone;
  for (auto& ch : state["characters"])
    if (ch.value("cardId", "") == id) gone.push_back(ch.value("id", ""));
  filter(state["cards"], [&](const json& x) { return x.value("id", "") != id; });
  filter(state["characters"], [&](const json& x) { return x.value("cardId", "") != id; });
  filter(state["behind"], [&](const json& x) { return x.value("cardId", "") != id; });
  filter(state["ahead"], [&](const json& x) { return x.value("cardId", "") != id; });
  if (state["encounter"].is_object() && state["encounter"].value("cardId", "") == id) state["encounter"] = nullptr;
  forget(state, gone);
  state["battle"] = nullptr;
  save();
  // A story may be using the same picture.
  if (!art.empty() && state.value("stories", json::array()).dump().find(art) == std::string::npos) remove(artPath(art).c_str());
}

static const char* B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static std::string encode(const std::string& in) {
  std::string out;
  out.reserve((in.size() + 2) / 3 * 4);
  for (size_t i = 0; i < in.size(); i += 3) {
    unsigned n = static_cast<unsigned char>(in[i]) << 16;
    if (i + 1 < in.size()) n |= static_cast<unsigned char>(in[i + 1]) << 8;
    if (i + 2 < in.size()) n |= static_cast<unsigned char>(in[i + 2]);
    out += B64[n >> 18];
    out += B64[(n >> 12) & 63];
    out += i + 1 < in.size() ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < in.size() ? B64[n & 63] : '=';
  }
  return out;
}

static std::string decode(const std::string& in) {
  int table[256];
  std::fill(table, table + 256, -1);
  for (int i = 0; i < 64; i++) table[static_cast<unsigned char>(B64[i])] = i;
  std::string out;
  out.reserve(in.size() / 4 * 3);
  unsigned n = 0;
  int bits = 0;
  for (unsigned char c : in) {
    if (table[c] < 0) continue;
    n = (n << 6) | table[c];
    if ((bits += 6) >= 8) out += static_cast<char>((n >> (bits -= 8)) & 255);
  }
  return out;
}

// One line at a time: a big collection is more than will fit in memory at once.
static bool readLine(FILE* f, std::string& line) {
  line.clear();
  int c;
  while ((c = fgetc(f)) != EOF && c != '\n') {
    line += static_cast<char>(c);
    if (line.size() > 30u * 1024 * 1024) throw std::runtime_error("That is not a card file from here.");
  }
  return c != EOF || !line.empty();
}

static bool safeId(const std::string& id) {
  return !id.empty() && id.size() <= 60 && id.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-") == std::string::npos;
}

int Game::importCards(const std::string& file, int& skipped) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) throw std::runtime_error("Could not open that file.");
  json before = state;
  std::vector<std::string> written;
  int added = 0, seen = 0;
  skipped = 0;
  try {
    std::string line;
    if (!readLine(f, line)) throw std::runtime_error("That is not a card file from here.");
    json header = json::parse(line, nullptr, false);
    if (!header.is_object() || header.value("format", "") != "owl-cards" || header.value("version", 0) != 1)
      throw std::runtime_error("That is not a card file from here.");
    while (readLine(f, line)) {
      json item = json::parse(line, nullptr, false);
      if (!item.is_object() || !item.value("card", json()).is_object()) throw std::runtime_error("That card file is damaged.");
      seen++;
      json c = item["card"];
      std::string id = c.value("id", "");
      if (!safeId(id)) id = newId();
      if (card(id)) {
        skipped++;
        continue;
      }
      c["id"] = id;
      c["name"] = cut(c.value("name", ""), 60);
      if (c.value("name", "").empty()) throw std::runtime_error("That card file is damaged.");
      c["art"] = addArt(dir, decode(item.value("art", "")));
      written.push_back(c.value("art", ""));
      c["minted"] = 0;
      c.erase("folder");
      std::string folder = cut(item.value("folder", ""), 40);
      if (!folder.empty()) {
        json& list = state["folders"]["cards"];
        std::string folderId;
        for (auto& held : list)
          if (held.value("name", "") == folder) folderId = held.value("id", "");
        if (folderId.empty() && list.size() < 50) {
          folderId = newId();
          list.push_back({{"id", folderId}, {"name", folder}});
        }
        if (!folderId.empty()) c["folder"] = folderId;
      }
      state["cards"].push_back(c);
      added++;
    }
    if (seen != header.value("count", -1)) throw std::runtime_error("That card file is cut short.");
    save();
  } catch (...) {
    fclose(f);
    state = before;
    for (const auto& art : written) remove(artPath(art).c_str());
    throw;
  }
  fclose(f);
  return added;
}

std::string Game::exportCards() {
  if (state["cards"].empty()) throw std::runtime_error("There are no cards to export.");
  makeDirs(paths.exports);
  std::string target = paths.exports + "/cards-" + std::to_string(now() / 1000) + ".owlcards", temp = target + ".part";
  FILE* f = fopen(temp.c_str(), "wb");
  if (!f) throw std::runtime_error("Could not write to " + paths.exports + ".");
  auto put = [&](const json& value) {
    std::string line = value.dump() + "\n";
    if (fwrite(line.data(), 1, line.size(), f) != line.size()) throw std::runtime_error("Could not export. Is the card full?");
  };
  try {
    put({{"format", "owl-cards"}, {"version", 1}, {"count", state["cards"].size()}});
    for (json c : state["cards"]) {
      std::string folder;
      for (auto& held : state["folders"]["cards"])
        if (held.value("id", "") == c.value("folder", "-")) folder = held.value("name", "");
      c.erase("folder");
      c.erase("minted");
      put({{"card", c}, {"folder", folder}, {"art", encode(readFile(artPath(c.value("art", ""))))}});
    }
  } catch (...) {
    fclose(f);
    remove(temp.c_str());
    throw;
  }
  if (fclose(f) != 0 || rename(temp.c_str(), target.c_str()) != 0) throw std::runtime_error("Could not export.");
  return target;
}

// ---- The swiper ----

static const Rarity& rarityOf(const json& card) {
  for (const auto& r : RARITIES)
    if (card.value("rarity", "") == r.name) return r;
  return RARITIES[0];
}

static int partyStat(json& state, int stat) {
  int sum = 0;
  for (auto& id : state.value("party", json::array()))
    for (auto& c : state["characters"])
      if (c.value("id", "") == id && c.contains("stats") && c["stats"].size() > static_cast<size_t>(stat)) sum += c["stats"][stat].get<int>();
  return sum;
}

void Game::draw() {
  if (state["encounter"].is_object() || state["cards"].empty()) return;
  double boost = 1 + std::min(partyStat(state, 6), 20) / 100.0;
  double total = 0, weight[5] = {0};
  for (int i = 0; i < 5; i++)
    for (auto& c : state["cards"])
      if (&rarityOf(c) == &RARITIES[i]) {
        weight[i] = RARITIES[i].weight * (i ? boost : 1);
        total += weight[i];
        break;
      }
  double pick = chance() * total;
  int chosen = 0;
  for (int i = 0; i < 5; i++) {
    if (weight[i] == 0) continue;
    chosen = i;
    if ((pick -= weight[i]) < 0) break;
  }
  std::vector<json*> pool;
  for (auto& c : state["cards"])
    if (&rarityOf(c) == &RARITIES[chosen]) pool.push_back(&c);
  json& c = *pool[roll(static_cast<int>(pool.size()))];
  int serial = c.value("minted", 0) + 1;
  c["minted"] = serial;
  state["encounter"] = {{"cardId", c.value("id", "")}, {"serial", serial}};
  save();
}

int Game::sellPrice(const json& c) {
  return static_cast<int>(rarityOf(c).price * (1 + std::min(partyStat(state, 1), 50) / 100.0) + 0.5);
}

static void tally(json& state, const char* what, int n = 1) {
  if (!state["tally"].is_object()) state["tally"] = json::object();
  state["tally"][what] = state["tally"].value(what, 0) + n;
}

static json takeNext(json& state) {
  if (state["ahead"].empty()) return nullptr;
  json next = state["ahead"][0];
  state["ahead"].erase(0);
  return next;
}

void Game::resolve(const std::string& choice) {
  json met = state["encounter"];
  if (!met.is_object()) return;
  json* c = card(met.value("cardId", ""));
  if (c && choice == "keep") {
    state["characters"].push_back({{"id", newId()}, {"cardId", met["cardId"]}, {"serial", met.value("serial", 1)}, {"level", 1},
                                   {"xp", 0}, {"bond", 0}, {"stats", std::vector<int>(7, 0)}, {"obtainedAt", now()}});
    tally(state, "kept");
  } else if (c && choice == "sell") {
    state["gold"] = state.value("gold", 0) + sellPrice(*c);
    tally(state, "sold");
  }
  tally(state, "met");
  state["encounter"] = takeNext(state);
  save();
}

void Game::skip() {
  if (!state["encounter"].is_object()) return;
  state["behind"].push_back(state["encounter"]);
  if (state["behind"].size() > 50) state["behind"].erase(0);
  state["encounter"] = takeNext(state);
  draw();
  save();
}

void Game::back() {
  if (state["behind"].empty()) throw std::runtime_error("There is nobody to go back to.");
  if (state["encounter"].is_object()) state["ahead"].insert(state["ahead"].begin(), state["encounter"]);
  state["encounter"] = state["behind"].back();
  state["behind"].erase(state["behind"].size() - 1);
  save();
}

void Game::release(const std::string& id) {
  json* ch = character(id);
  if (!ch) return;
  if (json* c = card(ch->value("cardId", ""))) state["gold"] = state.value("gold", 0) + sellPrice(*c);
  filter(state["characters"], [&](const json& x) { return x.value("id", "") != id; });
  forget(state, {id});
  tally(state, "sold");
  save();
}

// ---- The town ----

static int stock(const json& town, const char* key) { return town.value(key, 0); }
static int clampStock(int n) { return std::max(0, std::min(n, 999999)); }

void Game::found() {
  if (state["town"].is_object()) return;
  json tiles = json::array();
  for (int i = 0; i < SIZE * SIZE; i++) {
    double r = chance();
    if (r < 0.16) tiles.push_back({{"type", "grove"}, {"level", 1 + roll(3)}});
    else if (r < 0.22) tiles.push_back({{"type", "rock"}, {"level", 1}});
    else tiles.push_back(nullptr);
  }
  tiles[HALL] = {{"type", "hall"}, {"level", 1}};
  state["town"] = {{"name", "New Town"}, {"day", 1}, {"food", 20}, {"supplies", 60}, {"science", 0}, {"pop", 2},
                   {"prestige", 0}, {"tiles", tiles}, {"harvested", json::array()}, {"missions", json::array()},
                   {"done", json::array()}, {"log", json::array()}};
  save();
}

static const char* freeKey(bool farm) { return farm ? "freeFarm" : "freeTown"; }

json Game::freeMap(bool farm) {
  const json& kept = state[freeKey(farm)];
  if (kept.is_object() && kept.value("tiles", json()).is_array() && kept["tiles"].size() == SIZE * SIZE) return kept;
  json map = {{"name", farm ? "New Farm" : "Dream Town"}, {"tiles", json::array()}};
  for (int i = 0; i < SIZE * SIZE; i++) map["tiles"].push_back(nullptr);
  if (farm) {
    map["workers"] = json::array();
    map["store"] = json::object();
  }
  return map;
}

void Game::freePaint(bool farm, int index, const std::string& brush) {
  if (index < 0 || index >= SIZE * SIZE) throw std::runtime_error("No such plot.");
  json map = freeMap(farm);
  json& tile = map["tiles"][index];
  size_t colon = brush.find(':');
  std::string type = brush.substr(0, colon);
  bool home = type == "rv" || type == "cottage" || type == "american" || type == "japanese" || type == "mansion" || type == "castle";
  if (type.empty()) {
    tile = nullptr;
  } else if (tile.is_object() && tile.value("type", "") == type) {
    // Painting a building onto itself makes it a level bigger.
    if (!home && type != "road" && type != "rock") tile["level"] = tile.value("level", 1) % MAX_LEVEL + 1;
  } else {
    tile = {{"type", type}, {"level", 1}};
    if (home) tile["residents"] = json::array();
  }
  if (type == "field" && colon != std::string::npos) {
    static const std::pair<const char*, int> CROPS[] = {{"lemon", 1}, {"strawberry", 2}, {"chili", 3}, {"watermelon", 4}, {"avocado", 5}};
    for (const auto& c : CROPS)
      if (brush.substr(colon + 1) == c.first) {
        tile["crop"] = c.first;
        tile["age"] = c.second; // fully grown
      }
  }
  state[freeKey(farm)] = map;
  save();
}

void Game::freeRename(bool farm, const std::string& name) {
  size_t a = name.find_first_not_of(' '), b = name.find_last_not_of(' ');
  if (a == std::string::npos) throw std::runtime_error("The town needs a name.");
  json map = freeMap(farm);
  map["name"] = name.substr(a, b - a + 1);
  state[freeKey(farm)] = map;
  save();
}

void Game::freeReset(bool farm) {
  state[freeKey(farm)] = nullptr;
  save();
}

int Game::levels(const std::string& type) {
  int n = 0;
  for (auto& t : state["town"]["tiles"])
    if (t.is_object() && t.value("type", "") == type) n += t.value("level", 1);
  return n;
}

int Game::make(const std::string& type, int each) {
  int jobs = 0;
  for (const char* id : {"farm", "workshop", "school", "cafe", "bakery", "gym"}) jobs += levels(id);
  double staffing = jobs ? std::min(1.0, stock(state["town"], "pop") / static_cast<double>(jobs)) : 1;
  return static_cast<int>(levels(type) * each * staffing);
}

int Game::capacity() { return 4 + levels("house") * 4; }
int Game::defense() { return 5 + levels("tower") * 5; }
Game::Gains Game::gains() {
  int jobs = 0;
  for (const char* id : {"farm", "workshop", "school", "cafe", "bakery", "gym"}) jobs += levels(id);
  int pop = stock(state["town"], "pop");
  return {make("farm", 6) - pop, make("workshop", 5), make("school", 3), make("cafe", 40),
          jobs ? static_cast<int>(100 * std::min(1.0, pop / static_cast<double>(jobs)) + 0.5) : 100};
}

static void pay(json& town, int amount) {
  if (stock(town, "supplies") < amount) throw std::runtime_error("You need " + std::to_string(amount) + " supplies.");
  town["supplies"] = stock(town, "supplies") - amount;
}

void Game::build(int plot, const std::string& type) {
  json& town = state["town"];
  const Building* b = building(type);
  if (!b || !b->cost || plot < 0 || plot >= SIZE * SIZE) throw std::runtime_error("That cannot be built.");
  if (town["tiles"][plot].is_object()) throw std::runtime_error("That plot is taken.");
  if (stock(town, "science") < b->science)
    throw std::runtime_error(std::string("The ") + b->name + " needs " + std::to_string(b->science) + " science.");
  pay(town, b->cost);
  town["tiles"][plot] = {{"type", type}, {"level", 1}};
  tally(state, "built");
  save();
}

void Game::upgrade(int plot) {
  json& town = state["town"];
  json& tile = town["tiles"][plot];
  const Building* b = tile.is_object() ? building(tile.value("type", "")) : nullptr;
  if (!b || !b->cost || tile.value("type", "") == "road") throw std::runtime_error("That cannot be upgraded.");
  int level = tile.value("level", 1);
  if (level >= MAX_LEVEL) throw std::runtime_error("That is already at the top level.");
  pay(town, b->cost * (level + 1));
  tile["level"] = level + 1;
  save();
}

void Game::clear(int plot) {
  json& town = state["town"];
  json& tile = town["tiles"][plot];
  if (!tile.is_object() || tile.value("type", "") == "hall") throw std::runtime_error("That cannot be cleared.");
  std::string type = tile.value("type", "");
  const Building* b = building(type);
  // Homes bought with gold in the desktop game are left for the version that knows them.
  if (!b) throw std::runtime_error("That home cannot be cleared in this version yet.");
  int back = type == "rock" ? 15 : type == "grove" ? tile.value("level", 1) * 4 : b->cost / 2;
  town["supplies"] = clampStock(stock(town, "supplies") + back);
  tile = nullptr;
  save();
}

static void addItem(json& state, const char* id) { state["inventory"][id] = std::min(999, state["inventory"].value(id, 0) + 1); }

std::string Game::harvest(int plot) {
  static const char* berries[] = {"blueberries", "cherries", "strawberry", "kiwi"};
  json& town = state["town"];
  json& tile = town["tiles"][plot];
  if (!tile.is_object() || tile.value("type", "") != "grove") throw std::runtime_error("Nothing is ready to harvest.");
  for (auto& i : town["harvested"])
    if (i == plot) throw std::runtime_error("Picked already today.");
  int n = tile.value("level", 1);
  for (int i = 0; i < n; i++) addItem(state, berries[roll(4)]);
  town["harvested"].push_back(plot);
  tally(state, "picked");
  save();
  return "Picked " + std::to_string(n) + (n == 1 ? " berry." : " berries.");
}

static void gainXp(json& ch, const json* c, int amount) {
  int level = ch.value("level", 1), xp = ch.value("xp", 0) + amount;
  while (level < 100 && xp >= 20 + level * 10) {
    xp -= 20 + level * 10;
    level++;
    // Half of all points go to the trait's stat, the rest anywhere.
    int stat = roll(7);
    if (c && chance() < 0.5)
      for (int i = 0; i < 7; i++)
        if (c->value("trait", "") == TRAITS[i]) stat = i;
    if (ch["stats"].is_array() && ch["stats"].size() == 7) ch["stats"][stat] = ch["stats"][stat].get<int>() + 1;
  }
  ch["level"] = level;
  ch["xp"] = level >= 100 ? 0 : xp;
}

void Game::endDay() {
  static const char* baked[] = {"bread", "cookies", "pancakes", "waffle", "cake"};
  json& town = state["town"];
  int food = make("farm", 6) - stock(town, "pop"), supplies = make("workshop", 5), science = make("school", 3), gold = make("cafe", 40);
  bool fed = stock(town, "food") + food >= 0;
  town["food"] = clampStock(stock(town, "food") + food);
  town["supplies"] = clampStock(stock(town, "supplies") + supplies);
  town["science"] = clampStock(stock(town, "science") + science);
  state["gold"] = state.value("gold", 0) + gold;
  json log = json::array();
  if (gold) log.push_back("The cafes earned " + std::to_string(gold) + " gold.");
  for (int n = make("bakery", 1); n > 0; n--) addItem(state, baked[roll(5)]);
  for (auto& id : state.value("party", json::array()))
    if (id.is_string())
      if (json* ch = character(id.get<std::string>())) {
        (*ch)["bond"] = std::min(100, ch->value("bond", 0) + levels("park") * 2);
        if (levels("gym")) gainXp(*ch, card(ch->value("cardId", "")), make("gym", 15));
      }
  if (!fed) log.push_back("Food ran short. Build or upgrade a farm.");
  else if (town.value("food", 0) > 0 && stock(town, "pop") < capacity()) {
    town["pop"] = stock(town, "pop") + 1;
    log.push_back("Someone new moved in.");
  }
  town["harvested"] = json::array();
  town["day"] = stock(town, "day") + 1;
  town["log"] = log;
  save();
}

}
