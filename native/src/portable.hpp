// The Windows portable .exe carries the game's fonts, pictures and rules inside itself.
#pragma once
#include <string>

// Writes them into folder (which ends in '/') where they are missing or differ. False if it cannot.
bool unpackAssets(const std::string& folder);
