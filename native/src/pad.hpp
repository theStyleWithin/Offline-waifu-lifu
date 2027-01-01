// Controllers. Each console keeps its own layout and button names; on PC the
// layout follows the pad in hand.
#pragma once
#include <SDL.h>

namespace pad {

enum class Button { None, Up, Down, Left, Right, Accept, Back, Alt, Extra, Start, Prev, Next };
enum class Style { Keyboard, Xbox, PlayStation, Nintendo };

void init(); // after SDL_Init
// What an event from a pad asks for. `released` is set to a direction that was let go.
Button event(const SDL_Event& e, Button& released);
void usingKeyboard(); // keys or mouse were touched last
Style style();
const char* name(Button b); // as printed on what the player is holding

}
