#include "i18n.hpp"

#include <SDL.h>
#include <dirent.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <set>

#include "compat.hpp"

#ifdef __SWITCH__
#include <switch.h>
#endif
#ifdef __ORBIS__
#include <stdint.h>
extern "C" int32_t sceSystemServiceParamGetInt(int32_t paramId, int32_t* value);
#endif

namespace i18n {
namespace {

// A key with gaps, as "Delete {1}?": parts[0] gap[0] parts[1] ...
struct Pattern { std::vector<std::string> parts; std::vector<int> gaps; std::string to; size_t fixed = 0; };

const char* BUILT_IN[] = {"es", "fr", "de", "pt", "it"};
std::string assets, data, code = "en";
std::map<std::string, std::string> words, done;
std::vector<Pattern> patterns;
std::set<std::string> own;

bool readLines(const std::string& file, std::vector<std::string>& out) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return false;
  std::string line;
  int c;
  while ((c = fgetc(f)) != EOF && out.size() < 5000) {
    if (c == '\n') out.push_back(line), line.clear();
    else if (c != '\r' && line.size() < 2000) line += static_cast<char>(c);
  }
  if (!line.empty()) out.push_back(line);
  fclose(f);
  if (!out.empty() && out[0].compare(0, 3, "\xef\xbb\xbf") == 0) out[0].erase(0, 3); // as Notepad saves
  return true;
}

// "\n" in a file is a new line.
std::string plain(const std::string& s) {
  std::string out;
  for (size_t i = 0; i < s.size(); i++)
    if (s[i] == '\\' && i + 1 < s.size() && s[i + 1] == 'n') out += '\n', i++;
    else out += s[i];
  return out;
}

bool gapAt(const std::string& s, size_t i) { return i + 2 < s.size() && s[i] == '{' && s[i + 1] >= '1' && s[i + 1] <= '9'; }

void add(const std::string& line) {
  if (line.empty() || line[0] == '#' || line[0] == '@') return;
  const size_t at = line.find(" = ");
  if (at == std::string::npos) return;
  const std::string key = plain(line.substr(0, at)), to = plain(line.substr(at + 3));
  if (key.empty() || to.empty()) return;
  Pattern p;
  std::string part;
  for (size_t i = 0; i < key.size(); i++)
    if (gapAt(key, i) && key[i + 2] == '}') p.parts.push_back(part), p.gaps.push_back(key[i + 1] - '0'), part.clear(), i += 2;
    else part += key[i];
  if (p.gaps.empty()) {
    words[key] = to;
    return;
  }
  p.parts.push_back(part);
  for (const auto& s : p.parts) p.fixed += s.size();
  if (p.fixed < 2) return; // it would swallow everything
  p.to = to;
  auto same = std::find_if(patterns.begin(), patterns.end(), [&](const Pattern& o) { return o.parts == p.parts; });
  if (same != patterns.end()) *same = p;
  else patterns.push_back(p);
}

std::string find(const std::string& s, int depth);

// "Poison hurts Ada. Ada is out.": several sentences, each known on its own.
bool sentences(const std::string& s, int depth, std::string& out) {
  std::vector<std::string> parts;
  size_t from = 0;
  for (size_t i = 0; i + 2 < s.size(); i++)
    if ((s[i] == '.' || s[i] == '!' || s[i] == '?') && s[i + 1] == ' ') parts.push_back(s.substr(from, i + 1 - from)), from = i + 2;
  std::string rest = s.substr(from);
  while (!rest.empty() && rest.back() == ' ') rest.pop_back();
  if (!rest.empty()) parts.push_back(rest);
  if (parts.size() < 2 || parts.size() > 24) return false;
  out.clear();
  for (const auto& part : parts) {
    const std::string got = find(part, depth + 1);
    if (got == part) return false;
    out += (out.empty() ? "" : " ") + got;
  }
  return true;
}

bool match(const Pattern& p, const std::string& s, int depth, std::string& out) {
  if (s.size() < p.fixed || s.compare(0, p.parts[0].size(), p.parts[0]) != 0) return false;
  size_t at = p.parts[0].size();
  std::string got[10];
  bool dotted = false; // "a · b" is two things, unless the key says otherwise
  for (const auto& part : p.parts) dotted = dotted || part.find(" \xc2\xb7 ") != std::string::npos;
  for (size_t i = 0; i < p.gaps.size(); i++) {
    const std::string& next = p.parts[i + 1];
    const bool last = i + 1 == p.gaps.size();
    size_t end;
    if (last) {
      if (s.size() < at + next.size() || s.compare(s.size() - next.size(), next.size(), next) != 0) return false;
      end = s.size() - next.size();
    } else {
      end = next.empty() ? std::string::npos : s.find(next, at);
      if (end == std::string::npos) return false;
    }
    got[p.gaps[i]] = s.substr(at, end - at);
    if (!dotted && got[p.gaps[i]].find(" \xc2\xb7 ") != std::string::npos) return false;
    at = end + next.size();
  }
  out.clear();
  for (size_t i = 0; i < p.to.size(); i++) {
    if (gapAt(p.to, i)) {
      const int n = p.to[i + 1] - '0';
      if (p.to[i + 2] == '}') {
        out += got[n], i += 2;
        continue;
      }
      if (p.to.compare(i + 2, 3, ":t}") == 0) { // this part is the game's words too
        out += find(got[n], depth + 1), i += 4;
        continue;
      }
    }
    out += p.to[i];
  }
  return true;
}

// The English back again if nothing fits.
std::string find(const std::string& s, int depth) {
  if (s.empty() || depth > 3 || own.count(s)) return s;
  auto hit = words.find(s);
  if (hit != words.end()) return hit->second;
  std::string out;
  // A question with a note under it: each line is known on its own.
  const size_t line = s.find('\n');
  if (line != std::string::npos) return find(s.substr(0, line), depth + 1) + "\n" + find(s.substr(line + 1), depth + 1);
  if (sentences(s, depth, out)) return out;
  for (const auto& p : patterns)
    if (match(p, s, depth, out)) return out;
  // "Fire · Strong": each on its own.
  const std::string dot = " \xc2\xb7 ";
  size_t at = s.find(dot);
  if (at != std::string::npos) return find(s.substr(0, at), depth + 1) + dot + find(s.substr(at + dot.size()), depth + 1);
  // "Folder: name": the label, and the rest if it is a word of the game's.
  at = s.find(": ");
  if (at != std::string::npos && words.count(s.substr(0, at))) return words[s.substr(0, at)] + ": " + find(s.substr(at + 2), depth + 1);
  // "Nature, Music": a list of the game's words.
  at = s.find(", ");
  if (at != std::string::npos && words.count(s.substr(0, at))) {
    const std::string tail = s.substr(at + 2), rest = find(tail, depth + 1);
    if (rest != tail || words.count(tail)) return words[s.substr(0, at)] + ", " + rest;
  }
  // A picture in front of a name.
  at = s.find(' ');
  if (at != std::string::npos && at && std::all_of(s.begin(), s.begin() + at, [](char c) { return (c & 0x80) != 0; }))
    return s.substr(0, at + 1) + find(s.substr(at + 1), depth + 1);
  return s;
}

std::vector<std::string> playerFiles() {
  std::vector<std::string> out;
  if (DIR* d = opendir((data + "/lang").c_str())) {
    while (dirent* e = readdir(d)) {
      const std::string n = e->d_name;
      if (n.size() > 4 && n.size() < 20 && n[0] != '.' && n.compare(n.size() - 4, 4, ".txt") == 0) out.push_back(n.substr(0, n.size() - 4));
    }
    closedir(d);
  }
  std::sort(out.begin(), out.end());
  return out;
}

std::string nameOf(const std::string& c) {
  std::string name = c;
  for (const std::string& file : {assets + "lang-" + c + ".txt", data + "/lang/" + c + ".txt"}) {
    std::vector<std::string> lines;
    readLines(file, lines);
    for (const auto& l : lines)
      if (l.compare(0, 8, "@name = ") == 0) name = l.substr(8);
  }
  return name;
}

void load(const std::string& c) {
  code = c;
  words.clear(), patterns.clear(), done.clear();
  if (code == "en") return;
  std::vector<std::string> lines;
  readLines(assets + "lang-" + code + ".txt", lines);
  readLines(data + "/lang/" + code + ".txt", lines); // the player's own lines come last, so they win
  for (const auto& l : lines) add(l);
  std::stable_sort(patterns.begin(), patterns.end(), [](const Pattern& a, const Pattern& b) { return a.fixed > b.fixed; });
}

std::string systemLanguage() {
#if defined(__SWITCH__)
  std::string out = "en";
  u64 raw = 0;
  if (R_SUCCEEDED(setInitialize())) {
    if (R_SUCCEEDED(setGetSystemLanguage(&raw))) out = std::string(reinterpret_cast<const char*>(&raw), 2);
    setExit();
  }
  return out;
#elif defined(__ORBIS__)
  int32_t n = 1;
  if (sceSystemServiceParamGetInt(1, &n) != 0) return "en";
  return n == 2 || n == 22 ? "fr" : n == 3 || n == 20 ? "es" : n == 4 ? "de" : n == 5 ? "it" : n == 7 || n == 17 ? "pt" : "en";
#elif SDL_VERSION_ATLEAST(2, 0, 14)
  std::string out = "en";
  if (SDL_Locale* l = SDL_GetPreferredLocales()) {
    if (l[0].language) out = l[0].language;
    SDL_free(l);
  }
  return out;
#else
  const char* env = std::getenv("LANG");
  return env && env[0] && env[1] ? std::string(env, 2) : "en";
#endif
}

bool known(const std::string& c) {
  if (c == "en") return true;
  for (const auto& l : languages())
    if (l.first == c) return true;
  return false;
}

}

std::vector<std::pair<std::string, std::string>> languages() {
  std::vector<std::pair<std::string, std::string>> out = {{"en", "English"}};
  for (const char* c : BUILT_IN) out.push_back({c, nameOf(c)});
  for (const auto& c : playerFiles())
    if (c != "en" && std::none_of(out.begin(), out.end(), [&](const auto& o) { return o.first == c; })) out.push_back({c, nameOf(c)});
  return out;
}

void init(const std::string& assetDir, const std::string& dataDir) {
  assets = assetDir, data = dataDir;
  mkdir((data + "/lang").c_str(), 0777);
  std::vector<std::string> saved;
  readLines(data + "/language.txt", saved);
  std::string c = !saved.empty() ? saved[0] : std::getenv("OWL_SCRIPT") ? "en" : systemLanguage(); // tests stay in English
  load(known(c) ? c : "en");
}

std::string current() { return code; }

void choose(const std::string& c) {
  load(c);
  if (FILE* f = fopen((data + "/language.txt").c_str(), "wb")) {
    fprintf(f, "%s\n", c.c_str());
    fclose(f);
  }
}

const std::string& tr(const std::string& text) {
  static std::string bare;
  if (!text.empty() && text[0] == '\x01') { // marked as the player's own
    bare = text.substr(1);
    return bare;
  }
  if (code == "en") return text;
  auto hit = done.find(text);
  if (hit != done.end()) return hit->second;
  if (done.size() > 4000) done.clear();
  std::string out = find(text, 0);
  if (out == text && !own.count(text) && !words.count(text) && std::count_if(text.begin(), text.end(), [](char c) { return (c | 32) >= 'a' && (c | 32) <= 'z'; }) > 1) report("miss", text);
  return done.emplace(text, std::move(out)).first->second;
}

bool translated(const std::string& text) { return code != "en" && !text.empty() && text[0] != '\x01' && tr(text) != text; }

void forget() { own.clear(), done.clear(); }

// "Scene 1" is the name a new scene is given, not something the player wrote: it is
// shown in their language, and stays as it is in the story.
static bool givenName(const std::string& s) {
  return s.size() > 6 && s.compare(0, 6, "Scene ") == 0 && s.find_first_not_of("0123456789", 6) == std::string::npos;
}

void protect(const nlohmann::json& j) {
  static const char* keys[] = {"name", "title", "subtitle", "series", "tags", "nickname", "gender", "text", "chest", "item", "locked", "artist"};
  if (j.is_array())
    for (const auto& x : j) protect(x);
  if (!j.is_object()) return;
  for (const auto& [key, value] : j.items()) {
    if (value.is_structured()) protect(value);
    if (std::none_of(std::begin(keys), std::end(keys), [&](const char* k) { return key == k; })) continue;
    if (value.is_string() && !givenName(value.get<std::string>())) own.insert(value.get<std::string>());
    if (value.is_array())
      for (const auto& x : value)
        if (x.is_string()) own.insert(x.get<std::string>());
  }
}

void report(const char* what, const std::string& text) {
  static const char* path = std::getenv("OWL_I18N_LOG");
  if (!path || code == "en") return;
  static std::set<std::string> seen;
  if (!seen.insert(what + text).second) return;
  if (FILE* f = fopen(path, "a")) {
    fprintf(f, "%s\t%s\n", what, text.c_str());
    fclose(f);
  }
}

}
