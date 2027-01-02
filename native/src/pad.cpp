#include "pad.hpp"

#include <string>

#ifdef __ORBIS__
#include <stdint.h>
extern "C" int32_t sceSystemServiceParamGetInt(int32_t paramId, int32_t* value);
#endif

namespace pad {
namespace {

#if defined(__SWITCH__)
Style current = Style::Nintendo;
#elif defined(__ORBIS__)
Style current = Style::PlayStation;
#else
Style current = Style::Keyboard;
#endif
bool circleConfirms = false;
int stick[2] = {0, 0};
SDL_JoystickID stickOwner[2] = {-1, -1}; // the pad holding each axis

// A stick pushed past most of the way counts as a direction, once.
Button tilt(SDL_JoystickID who, int axis, int value, Button& released) {
  if (axis > 1) return Button::None;
  int dir = value > 20000 ? 1 : value < -20000 ? -1 : 0;
  // Another pad resting or drifting does not let go for the one holding the stick.
  if (stick[axis] && who != stickOwner[axis] && !dir) return Button::None;
  // Once held, it stays held until well back, so a wobble is not a second press.
  if (stick[axis] * value > 14000) dir = stick[axis];
  if (dir == stick[axis]) return Button::None;
  // A diagonal is one direction: whichever was pushed first.
  if (dir && stick[1 - axis]) dir = 0;
  if (dir == stick[axis]) return Button::None;
  if (stick[axis]) released = axis ? (stick[axis] > 0 ? Button::Down : Button::Up) : (stick[axis] > 0 ? Button::Right : Button::Left);
  stick[axis] = dir;
  stickOwner[axis] = who;
  if (!dir) return Button::None;
  return axis ? (dir > 0 ? Button::Down : Button::Up) : (dir > 0 ? Button::Right : Button::Left);
}

bool direction(Button b) { return b == Button::Up || b == Button::Down || b == Button::Left || b == Button::Right; }

// ---- Raw button numbers, for the consoles and for pads SDL has no layout for ----
Button raw(int b) {
#if defined(__SWITCH__)
  switch (b) { // the right button, A, confirms
    case 0: return Button::Accept;
    case 1: return Button::Back;
    case 2: return Button::Alt;   // X
    case 3: return Button::Extra; // Y
    case 6: return Button::Prev;
    case 7: return Button::Next;
    case 10: return Button::Start; // +
    case 12: case 16: return Button::Left;
    case 13: case 17: return Button::Up;
    case 14: case 18: return Button::Right;
    case 15: case 19: return Button::Down;
  }
#elif defined(__ORBIS__)
  switch (b) {
    case 0: return circleConfirms ? Button::Back : Button::Accept; // cross
    case 1: return circleConfirms ? Button::Accept : Button::Back; // circle
    case 2: return Button::Alt;   // square
    case 3: return Button::Extra; // triangle
    case 4: return Button::Prev;
    case 5: return Button::Next;
    case 9: return Button::Start; // options
    case 13: return Button::Up;
    case 14: return Button::Down;
    case 15: return Button::Left;
    case 16: return Button::Right;
  }
#else
  switch (b) {
    case 0: return Button::Accept;
    case 1: return Button::Back;
    case 2: return Button::Alt;
    case 3: return Button::Extra;
    case 4: return Button::Prev;
    case 5: return Button::Next;
    case 7: return Button::Start;
  }
#endif
  return Button::None;
}

#if !defined(__SWITCH__) && !defined(__ORBIS__)
Button standard(int b) {
  switch (b) {
    case SDL_CONTROLLER_BUTTON_A: return Button::Accept;
    case SDL_CONTROLLER_BUTTON_B: return Button::Back;
    case SDL_CONTROLLER_BUTTON_X: return Button::Alt;
    case SDL_CONTROLLER_BUTTON_Y: return Button::Extra;
    case SDL_CONTROLLER_BUTTON_LEFTSHOULDER: return Button::Prev;
    case SDL_CONTROLLER_BUTTON_RIGHTSHOULDER: return Button::Next;
    case SDL_CONTROLLER_BUTTON_START: return Button::Start;
    case SDL_CONTROLLER_BUTTON_DPAD_UP: return Button::Up;
    case SDL_CONTROLLER_BUTTON_DPAD_DOWN: return Button::Down;
    case SDL_CONTROLLER_BUTTON_DPAD_LEFT: return Button::Left;
    case SDL_CONTROLLER_BUTTON_DPAD_RIGHT: return Button::Right;
  }
  return Button::None;
}

void held(SDL_JoystickID id) {
  SDL_GameController* c = SDL_GameControllerFromInstanceID(id);
  const char* name = c ? SDL_GameControllerName(c) : "";
  const std::string n = name ? name : "";
  auto has = [&](const char* part) { return n.find(part) != std::string::npos; };
  current = has("Nintendo") || has("Switch") || has("Joy-Con") ? Style::Nintendo
            : has("PS3") || has("PS4") || has("PS5") || has("PlayStation") || has("DualShock") || has("DualSense") ? Style::PlayStation
                                                                                                                  : Style::Xbox;
}
#endif

}

void init() {
#ifdef __ORBIS__
  // The console says which button confirms: cross, or circle as in Japan.
  int32_t assign = 1;
  if (sceSystemServiceParamGetInt(1000, &assign) == 0) circleConfirms = assign == 0;
#endif
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  SDL_InitSubSystem(SDL_INIT_GAMECONTROLLER);
#endif
}

Button event(const SDL_Event& e, Button& released) {
  Button b = Button::None;
  if (e.type == SDL_JOYDEVICEREMOVED) stick[0] = stick[1] = 0; // an unplugged stick is not held
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  switch (e.type) {
    case SDL_CONTROLLERDEVICEADDED: // hints name its buttons before one is pressed
      if (SDL_GameController* c = SDL_GameControllerOpen(e.cdevice.which)) held(SDL_JoystickInstanceID(SDL_GameControllerGetJoystick(c)));
      return b;
    case SDL_CONTROLLERDEVICEREMOVED:
      if (SDL_GameController* c = SDL_GameControllerFromInstanceID(e.cdevice.which)) SDL_GameControllerClose(c);
      stick[0] = stick[1] = 0;
      return b;
    case SDL_CONTROLLERBUTTONDOWN:
      held(e.cbutton.which);
      return standard(e.cbutton.button);
    case SDL_CONTROLLERBUTTONUP:
      if (direction(standard(e.cbutton.button))) released = standard(e.cbutton.button);
      return b;
    case SDL_CONTROLLERAXISMOTION:
      b = tilt(e.caxis.which, e.caxis.axis, e.caxis.value, released);
      if (b != Button::None) held(e.caxis.which);
      return b;
  }
  // A pad SDL knows is heard above; only the others are read by number.
  if ((e.type == SDL_JOYBUTTONDOWN || e.type == SDL_JOYBUTTONUP) && SDL_GameControllerFromInstanceID(e.jbutton.which)) return b;
  if (e.type == SDL_JOYHATMOTION && SDL_GameControllerFromInstanceID(e.jhat.which)) return b;
  if (e.type == SDL_JOYAXISMOTION && SDL_GameControllerFromInstanceID(e.jaxis.which)) return b;
  if (e.type == SDL_JOYDEVICEADDED) {
    if (!SDL_IsGameController(e.jdevice.which)) SDL_JoystickOpen(e.jdevice.which);
    return b;
  }
#else
  if (e.type == SDL_JOYDEVICEADDED) {
    SDL_JoystickOpen(e.jdevice.which);
    return b;
  }
#endif
  if (e.type == SDL_JOYBUTTONDOWN) b = raw(e.jbutton.button);
  else if (e.type == SDL_JOYBUTTONUP && direction(raw(e.jbutton.button))) released = raw(e.jbutton.button);
  else if (e.type == SDL_JOYHATMOTION) {
    b = e.jhat.value & SDL_HAT_UP ? Button::Up : e.jhat.value & SDL_HAT_DOWN ? Button::Down
        : e.jhat.value & SDL_HAT_LEFT ? Button::Left : e.jhat.value & SDL_HAT_RIGHT ? Button::Right : Button::None;
    if (b == Button::None) released = Button::Up; // the hat is centred: nothing is held
  }
#ifndef __SWITCH__ // there the sticks already arrive as buttons
  else if (e.type == SDL_JOYAXISMOTION)
    b = tilt(e.jaxis.which, e.jaxis.axis, e.jaxis.value, released);
#endif
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  if (b != Button::None) current = Style::Xbox;
#endif
  return b;
}

void usingKeyboard() {
#if !defined(__SWITCH__) && !defined(__ORBIS__)
  current = Style::Keyboard;
#endif
}

Style style() { return current; }

const char* name(Button b) {
  struct Names { const char *keys, *xbox, *ps, *nintendo; };
  Names n{"", "", "", ""};
  switch (b) {
    case Button::Accept: n = {"Enter", "A", circleConfirms ? "Circle" : "Cross", "A"}; break;
    case Button::Back: n = {"Esc", "B", circleConfirms ? "Cross" : "Circle", "B"}; break;
    case Button::Alt: n = {"Space", "X", "Square", "X"}; break;
    case Button::Extra: n = {"Tab", "Y", "Triangle", "Y"}; break;
    case Button::Start: n = {"P", "Start", "Options", "+"}; break;
    case Button::Prev: n = {"Page Up", "LB", "L1", "L"}; break;
    case Button::Next: n = {"Page Down", "RB", "R1", "R"}; break;
    default: n = {"Arrows", "D-pad", "D-pad", "D-pad"}; break;
  }
  return current == Style::Keyboard ? n.keys : current == Style::Xbox ? n.xbox : current == Style::PlayStation ? n.ps : n.nintendo;
}

}
