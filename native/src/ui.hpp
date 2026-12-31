// A small interface drawn fresh every frame. A button is chosen with the direction pad
// and A, or by touching it; there is nothing else to get stuck on.
#pragma once
#include <SDL.h>
#include <string>
#include <vector>

namespace ui {

constexpr int W = 1280, H = 720;
struct Input { int dx = 0, dy = 0; bool accept = false, back = false, prev = false, next = false, tapped = false; int x = 0, y = 0; };

bool init(SDL_Renderer* renderer, const std::string& fontFile);
void begin(const Input& input, const std::string& screen); // screen: changes when what is shown changes
void end();

SDL_Color rgb(unsigned hex, int alpha = 255);
void fill(SDL_Rect r, SDL_Color c);
void frame(SDL_Rect r, SDL_Color c, int width = 2);
int textWidth(const std::string& s, int size);
void text(const std::string& s, int x, int y, int size, SDL_Color c, int maxWidth = 0);
void centered(const std::string& s, SDL_Rect r, int size, SDL_Color c);

// True on the frame it is chosen. `id` names it, so the choice stays put between frames.
bool button(const std::string& id, SDL_Rect r, const std::string& label, bool enabled = true, int size = 24, unsigned color = 0x2b2f45);
// The same without a label, for things that draw themselves.
bool area(const std::string& id, SDL_Rect r, bool enabled = true);
void outline(const std::string& id, SDL_Rect r); // the ring round the chosen thing, drawn on top
void focus(const std::string& id);
std::string focused();

void picture(const std::string& file, SDL_Rect r); // kept in proportion inside r
void forgetPictures();

void ask(const std::string& title, const std::string& start, int limit); // opens the keyboard
bool typing();
bool keyboard(const Input& input, std::string& out); // true when text was accepted
void typeChar(const char* utf8);
void eraseChar();

}
