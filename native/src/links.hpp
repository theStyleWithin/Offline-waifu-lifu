// Telling a link from the folder or file it points to, so that deleting never follows one.
#pragma once
#include <string>

enum class Kind { None, Folder, File, Link };
Kind kindOf(const std::string& path);
void removeTree(const std::string& path);
// Creates an empty file only if nothing has the name.
bool createNew(const std::string& file);
bool removeEmpty(const std::string& folder);
// Puts a file, and where the system allows it its folder, on the disk. False if the file could not be.
bool flushToDisk(const std::string& file);
