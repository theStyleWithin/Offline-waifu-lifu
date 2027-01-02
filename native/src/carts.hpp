// The cartridge buttons, the same on the Story and Visual Novel screens.
#pragma once
#include "app.hpp"

// Shown wherever something is backed up or ejected.
constexpr const char* KEEP_PUT = "Keep your art and story folders where they are. Moving or renaming them after you back up or eject can interrupt your game.";
// The plain choice asked before any backup or eject writes a file.
void chooseFormat(App& app, std::function<void(bool zip)> then);
void insertButton(App& app, SDL_Rect r);
void insertCartridge(App& app); // asks for the file
void ejectCartridge(App& app, const std::string& kind, const std::string& id, const std::string& title);
// The row of a cartridge that is out: put it back, or forget what was kept.
void ejectedRow(App& app, const json& cart, int y, int height);
json ejected(App& app, const std::string& kind);
