#include "links.hpp"

#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cstdio>
#include <cstring>
#include <vector>
#ifdef _WIN32
#include <windows.h>
#endif

Kind kindOf(const std::string& path) {
#ifdef _WIN32
  const DWORD a = GetFileAttributesA(path.c_str());
  if (a == INVALID_FILE_ATTRIBUTES) return Kind::None;
  if (a & FILE_ATTRIBUTE_REPARSE_POINT) return Kind::Link;
  return a & FILE_ATTRIBUTE_DIRECTORY ? Kind::Folder : Kind::File;
#else
  struct stat s;
#ifdef __SWITCH__
  if (stat(path.c_str(), &s) != 0) return Kind::None; // its cards have no links
#else
  if (lstat(path.c_str(), &s) != 0) return Kind::None;
  if (S_ISLNK(s.st_mode)) return Kind::Link;
#endif
  return S_ISDIR(s.st_mode) ? Kind::Folder : Kind::File;
#endif
}

void removeTree(const std::string& p) {
  const Kind kind = kindOf(p);
  if (kind == Kind::Folder) {
    std::vector<std::string> names;
    if (DIR* d = opendir(p.c_str())) {
      while (dirent* e = readdir(d))
        if (strcmp(e->d_name, ".") && strcmp(e->d_name, "..")) names.push_back(e->d_name);
      closedir(d);
    }
    for (const auto& n : names) removeTree(p + "/" + n);
    rmdir(p.c_str());
  } else if (kind != Kind::None) {
#ifdef _WIN32
    // A linked folder is removed as a folder, which takes the link and not what it points to.
    if (kind == Kind::Link && RemoveDirectoryA(p.c_str())) return;
#endif
    std::remove(p.c_str());
  }
}

bool flushToDisk(const std::string& file) {
#ifdef _WIN32
  // Windows has no way to flush a folder.
  const HANDLE h = CreateFileA(file.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  const bool ok = FlushFileBuffers(h) != 0;
  CloseHandle(h);
  return ok;
#else
  const int fd = open(file.c_str(), O_RDWR);
  if (fd < 0) return false;
  const bool ok = fsync(fd) == 0;
  close(fd);
#ifndef __SWITCH__
  // The folder too, so that the file's name is kept. Not every file system allows it.
  const size_t slash = file.find_last_of('/');
  const int folder = open(slash == std::string::npos ? "." : file.substr(0, slash + 1).c_str(), O_RDONLY);
  if (folder >= 0) {
    fsync(folder);
    close(folder);
  }
#endif
  return ok;
#endif
}

bool createNew(const std::string& file) {
  const int fd = open(file.c_str(), O_CREAT | O_EXCL | O_WRONLY, 0666);
  if (fd < 0) return false;
  close(fd);
  return true;
}

bool removeEmpty(const std::string& folder) { return rmdir(folder.c_str()) == 0; }
