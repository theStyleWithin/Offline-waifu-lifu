#include "files.hpp"

#include <dirent.h>

#include "compat.hpp"

#include <algorithm>
#include <cctype>
#include <cstdio>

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

std::vector<std::string> list(const std::vector<std::string>& endings) {
  std::vector<std::string> out;
  for (const auto& dir : folders)
    for (const auto& name : names(dir)) {
      std::string low = name;
      for (auto& c : low) c = static_cast<char>(tolower(static_cast<unsigned char>(c)));
      for (const auto& end : endings)
        if (low.size() > end.size() && low.compare(low.size() - end.size(), end.size(), end) == 0) {
          out.push_back(dir + "/" + name);
          break;
        }
    }
  return out;
}

std::string baseName(const std::string& file) { return file.substr(file.find_last_of('/') + 1); }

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
