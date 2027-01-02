// The player's own files: pictures to import and places to export to.
#pragma once
#include <string>
#include <vector>

namespace files {

extern std::string data;                  // profiles and settings
extern std::vector<std::string> folders;  // where pictures, card files and stories are found
extern std::string exports;               // where exported files are written

void makeDirs(const std::string& dir);
// Also looks in the player's Downloads and Pictures, and on an SD card.
void addPlayerFolders();
bool exists(const std::string& file);
// Files in the player's folders ending in one of these, as full paths.
std::vector<std::string> list(const std::vector<std::string>& endings, bool deep = false);
// The folder it is in and its name, to tell files apart.
std::string shortName(const std::string& file);
std::string baseName(const std::string& file);
// The player's Documents folder, or "" if there is none to be had.
std::string documents();
// A name in the export folder that nothing is using yet.
std::string fresh(const std::string& name, const std::string& ending);
// The first time, brings profiles over from another data folder. The originals are only read.
int adopt(const std::string& from);

}
