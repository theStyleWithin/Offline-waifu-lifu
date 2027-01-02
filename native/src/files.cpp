#include "files.hpp"
#include "links.hpp"

#include <dirent.h>

#include "compat.hpp"

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <cstdlib>

#ifdef _WIN32
#include <shlobj.h> // asked of Windows, as Documents is often moved (to OneDrive, say)
#endif

namespace files {

std::string data, exports;
std::vector<std::string> folders;

void makeDirs(const std::string& dir) {
  for (size_t i = 1; i <= dir.size(); i++)
    if (i == dir.size() || dir[i] == '/') mkdir(dir.substr(0, i).c_str(), 0777);
}

bool exists(const std::string& file) {
  struct stat s;
  return stat(file.c_str(), &s) == 0;
}

static std::vector<std::string> names(const std::string& dir) {
  std::vector<std::string> out;
  if (DIR* d = opendir(dir.c_str())) {
    while (dirent* e = readdir(d))
      if (e->d_name[0] != '.') out.push_back(e->d_name);
    closedir(d);
  }
  std::sort(out.begin(), out.end());
  return out;
}

void addPlayerFolders() {
  auto add = [](const std::string& dir) {
    struct stat s;
    if (stat(dir.c_str(), &s) == 0 && S_ISDIR(s.st_mode) && std::find(folders.begin(), folders.end(), dir) == folders.end())
      folders.push_back(dir);
  };
  auto addBoth = [&](const std::string& root) {
    add(root + "/Downloads");
    add(root + "/Pictures");
  };
  if (const char* home = std::getenv("HOME")) addBoth(home);
#ifdef _WIN32
  if (const char* user = std::getenv("USERPROFILE")) addBoth(user);
#endif
  // Where SteamOS and other Linux desktops mount cards.
  std::vector<std::string> cards = {"/run/media/mmcblk0p1"};
  if (const char* user = std::getenv("USER"))
    for (const auto& n : names(std::string("/run/media/") + user)) cards.push_back(std::string("/run/media/") + user + "/" + n);
  for (const auto& card : cards) {
    add(card);
    addBoth(card);
  }
}

std::vector<std::string> list(const std::vector<std::string>& endings, bool deep) {
  std::vector<std::string> out;
  std::vector<std::pair<std::string, int>> look;
  for (const auto& dir : folders) look.push_back({dir, 0});
  // Folders inside are looked in nearest first, a few deep, and links are not followed.
  int seen = 0;
  for (size_t at = 0; at < look.size() && seen < 5000; at++) {
    const std::string dir = look[at].first;
    const int depth = look[at].second;
    for (const auto& name : names(dir)) {
      if (deep && ++seen > 5000) break;
      const std::string full = dir + "/" + name;
      if (deep && kindOf(full) == Kind::Folder) {
        if (depth < 4) look.push_back({full, depth + 1});
        continue;
      }
      std::string low = name;
      for (auto& c : low) c = static_cast<char>(tolower(static_cast<unsigned char>(c)));
      for (const auto& end : endings)
        if (low.size() > end.size() && low.compare(low.size() - end.size(), end.size(), end) == 0) {
          if (std::find(out.begin(), out.end(), full) == out.end()) out.push_back(full);
          break;
        }
    }
  }
  return out;
}

std::string shortName(const std::string& file) {
  const size_t last = file.find_last_of('/');
  const size_t before = last == std::string::npos || !last ? std::string::npos : file.find_last_of('/', last - 1);
  return before == std::string::npos ? file : file.substr(before + 1);
}

std::string baseName(const std::string& file) { return file.substr(file.find_last_of('/') + 1); }

std::string documents() {
  std::string dir;
#ifdef _WIN32
  char at[MAX_PATH] = "";
  if (SHGetFolderPathA(nullptr, CSIDL_PERSONAL, nullptr, SHGFP_TYPE_CURRENT, at) == S_OK) dir = at;
  for (auto& c : dir)
    if (c == '\\') c = '/';
#else
  if (const char* home = std::getenv("HOME")) {
    struct stat s;
    dir = std::string(home) + "/Documents";
    if (stat(dir.c_str(), &s) != 0 || !S_ISDIR(s.st_mode)) dir = home; // not every system has one
  }
#endif
  return dir;
}

std::string fresh(const std::string& name, const std::string& ending) {
  std::string safe;
  for (char c : name)
    if (isalnum(static_cast<unsigned char>(c)) || c == ' ' || c == '-' || c == '_' || (c & 0x80)) safe += c;
  if (safe.empty()) safe = "file";
  makeDirs(exports);
  std::string file = exports + "/" + safe + ending;
  for (int i = 2; exists(file); i++) file = exports + "/" + safe + " " + std::to_string(i) + ending;
  return file;
}

static void copyTree(const std::string& from, const std::string& to) {
  struct stat s;
  if (stat(from.c_str(), &s) != 0) return;
  if (S_ISDIR(s.st_mode)) {
    mkdir(to.c_str(), 0777);
    for (const auto& n : names(from)) copyTree(from + "/" + n, to + "/" + n);
    return;
  }
  FILE* in = fopen(from.c_str(), "rb");
  if (!in) return;
  if (FILE* out = fopen(to.c_str(), "wb")) {
    char chunk[65536];
    size_t n;
    while ((n = fread(chunk, 1, sizeof chunk, in)) > 0) fwrite(chunk, 1, n, out);
    fclose(out);
  }
  fclose(in);
}

int adopt(const std::string& from) {
  if (exists(data + "/adopted")) return 0;
  int count = 0;
  for (const auto& id : names(from + "/profiles")) {
    std::string there = from + "/profiles/" + id, here = data + "/profiles/" + id;
    if (!exists(there + "/profile.json") || exists(here)) continue;
    copyTree(there, here);
    count++;
  }
  if (count)
    if (FILE* f = fopen((data + "/adopted").c_str(), "w")) fclose(f);
  return count;
}

}
