// A small interface drawn fresh every frame. A button is chosen with the direction pad
// and A, or by touching it; there is nothing else to get stuck on.
#pragma once
#include <SDL.h>
#include <string>
#include <vector>

namespace ui {

constexpr int W = 1280, H = 720;
struct Input { int dx = 0, dy = 0; bool alt = false, extra = false, pause = false; bool accept = false, back = false, prev = false, next = false, tapped = false; int x = 0, y = 0; };

bool init(SDL_Renderer* renderer, const std::string& assets); // the folder of fonts and pictures
void playerFont(const std::string& file); // used for letters the game's fonts lack
// Text is shown in the chosen language (see i18n.hpp). own() marks words the player
// wrote, which are drawn as they are; tr() is for cutting a label short by hand.
std::string own(const std::string& s);
const std::string& tr(const std::string& s);
void begin(const Input& input, const std::string& screen); // screen: changes when what is shown changes
void end();
bool loading(); // a picture is still waiting to be read
void stay();    // the screen has moved the choice itself this frame
void take();    // the screen has used the pad itself: nothing else reacts to it
bool takeTap(SDL_Rect r, int& x, int& y);

// The desktop game's colour themes.
struct Theme { SDL_Color bg, panel, card, control, line, border, muted, text, accent, accentInk, notice, gold; };
extern Theme theme;
extern const std::vector<std::string> COLORS;
void setTheme(const std::string& color, bool light);

SDL_Color rgb(unsigned hex, int alpha = 255);
void fill(SDL_Rect r, SDL_Color c);
void round(SDL_Rect r, SDL_Color c, int radius = 8);
void box(SDL_Rect r, SDL_Color fill, SDL_Color border, int radius = 8, int width = 1);
int textWidth(const std::string& s, int size, bool bold = false);
void text(const std::string& s, int x, int y, int size, SDL_Color c, int maxWidth = 0, bool bold = false);
void centered(const std::string& s, SDL_Rect r, int size, SDL_Color c, bool bold = false);

// Words wrapped to a width; answers with where the next line would go.
int wrapped(const std::string& s, int x, int y, int w, int size, SDL_Color c, bool bold = false);
void bar(SDL_Rect r, double part, SDL_Color c); // how full something is

// A wheel of slices (in degrees, clockwise from the top), turned by `turn` degrees.
void pie(const std::string& key, SDL_Rect r, const std::vector<double>& widths, const std::vector<SDL_Color>& colors, double turn);

// A button, as the desktop game draws them. True on the frame it is chosen. `id` names
// it, so the choice stays put between frames.
struct Look { bool enabled = true, primary = false, left = false; int size = 18; std::string icon{}; };
bool button(const std::string& id, SDL_Rect r, const std::string& label, Look look = Look());
// The same without a drawing, for things that draw themselves.
bool area(const std::string& id, SDL_Rect r, bool enabled = true);
void outline(const std::string& id, SDL_Rect r); // the ring round the chosen thing, drawn on top
void focus(const std::string& id);
std::string focused();
bool shown(const std::string& id); // drawn on the last frame
bool acts(const std::string& id); // not to be chosen unless the player moves there

void picture(const std::string& file, SDL_Rect r, bool cover = false, bool blur = false, int shade = 255); // a player's picture
bool pictureSize(const std::string& file, int& w, int& h); // false until it has been read
void sprite(const std::string& name, SDL_Rect r, int alpha = 255);    // one of the game's own
void forgetPictures();

void ask(const std::string& title, const std::string& start, int limit); // opens the keyboard
bool typing();
bool keyboard(const Input& input, std::string& out); // true when text was accepted
void typeChar(const char* utf8);
void eraseChar();

}
