//! Controllers. Each console keeps its own layout and button names; on PC the layout follows the
//! pad in hand.

use sdl2::controller::{Axis, Button as Pad, GameController};
use sdl2::event::Event;
use sdl2::joystick::{HatState, Joystick};
use sdl2::{GameControllerSubsystem, JoystickSubsystem};
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Button {
    None,
    Up,
    Down,
    Left,
    Right,
    Accept,
    Back,
    Alt,
    Extra,
    Start,
    Prev,
    Next,
}

impl Button {
    pub fn direction(self) -> bool {
        matches!(self, Button::Up | Button::Down | Button::Left | Button::Right)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Style {
    Keyboard,
    Xbox,
    PlayStation,
    Nintendo,
}

pub struct Pads {
    style: Style,
    circle_confirms: bool,
    stick: [i32; 2],
    owner: [u32; 2], // the pad holding each axis
    controllers: HashMap<u32, GameController>,
    sticks: HashMap<u32, Joystick>,
    game: GameControllerSubsystem,
    joy: JoystickSubsystem,
}

/// Raw button numbers, for pads SDL has no layout for.
fn raw(b: u8) -> Button {
    match b {
        0 => Button::Accept,
        1 => Button::Back,
        2 => Button::Alt,
        3 => Button::Extra,
        4 => Button::Prev,
        5 => Button::Next,
        7 => Button::Start,
        _ => Button::None,
    }
}

fn standard(b: Pad) -> Button {
    match b {
        Pad::A => Button::Accept,
        Pad::B => Button::Back,
        Pad::X => Button::Alt,
        Pad::Y => Button::Extra,
        Pad::LeftShoulder => Button::Prev,
        Pad::RightShoulder => Button::Next,
        Pad::Start => Button::Start,
        Pad::DPadUp => Button::Up,
        Pad::DPadDown => Button::Down,
        Pad::DPadLeft => Button::Left,
        Pad::DPadRight => Button::Right,
        _ => Button::None,
    }
}

impl Pads {
    pub fn new(game: GameControllerSubsystem, joy: JoystickSubsystem) -> Pads {
        Pads {
            style: Style::Keyboard,
            circle_confirms: false,
            stick: [0; 2],
            owner: [u32::MAX; 2],
            controllers: HashMap::new(),
            sticks: HashMap::new(),
            game,
            joy,
        }
    }

    pub fn style(&self) -> Style {
        self.style
    }

    /// Keys or mouse were touched last.
    pub fn using_keyboard(&mut self) {
        self.style = Style::Keyboard;
    }

    fn held(&mut self, id: u32) {
        let name = self.controllers.get(&id).map(|c| c.name()).unwrap_or_default();
        let has = |parts: &[&str]| parts.iter().any(|p| name.contains(p));
        self.style = if has(&["Nintendo", "Switch", "Joy-Con"]) {
            Style::Nintendo
        } else if has(&["PS3", "PS4", "PS5", "PlayStation", "DualShock", "DualSense"]) {
            Style::PlayStation
        } else {
            Style::Xbox
        };
    }

    /// A stick pushed past most of the way counts as a direction, once.
    fn tilt(&mut self, who: u32, axis: usize, value: i32, released: &mut Button) -> Button {
        if axis > 1 {
            return Button::None;
        }
        let mut dir = if value > 20000 {
            1
        } else if value < -20000 {
            -1
        } else {
            0
        };
        // Another pad resting or drifting does not let go for the one holding the stick.
        if self.stick[axis] != 0 && who != self.owner[axis] && dir == 0 {
            return Button::None;
        }
        // Once held, it stays held until well back, so a wobble is not a second press.
        if self.stick[axis] * value > 14000 {
            dir = self.stick[axis];
        }
        if dir == self.stick[axis] {
            return Button::None;
        }
        // A diagonal is one direction: whichever was pushed first.
        if dir != 0 && self.stick[1 - axis] != 0 {
            dir = 0;
        }
        if dir == self.stick[axis] {
            return Button::None;
        }
        let named = |d: i32| match (axis, d > 0) {
            (0, true) => Button::Right,
            (0, false) => Button::Left,
            (_, true) => Button::Down,
            (_, false) => Button::Up,
        };
        if self.stick[axis] != 0 {
            *released = named(self.stick[axis]);
        }
        self.stick[axis] = dir;
        self.owner[axis] = who;
        if dir == 0 {
            Button::None
        } else {
            named(dir)
        }
    }

    /// What an event from a pad asks for. `released` is set to a direction that was let go.
    pub fn event(&mut self, e: &Event, released: &mut Button) -> Button {
        let known = |p: &Pads, id: &u32| p.controllers.contains_key(id);
        match *e {
            Event::ControllerDeviceAdded { which, .. } => {
                // Hints name its buttons before one is pressed.
                if let Ok(c) = self.game.open(which) {
                    let id = c.instance_id();
                    self.controllers.insert(id, c);
                    self.held(id);
                }
            }
            Event::ControllerDeviceRemoved { which, .. } => {
                self.controllers.remove(&which);
                self.stick = [0; 2];
            }
            Event::ControllerButtonDown { which, button, .. } => {
                self.held(which);
                return standard(button);
            }
            Event::ControllerButtonUp { button, .. } => {
                if standard(button).direction() {
                    *released = standard(button);
                }
            }
            Event::ControllerAxisMotion { which, axis, value, .. } => {
                let axis = match axis {
                    Axis::LeftX => 0,
                    Axis::LeftY => 1,
                    _ => return Button::None,
                };
                let b = self.tilt(which, axis, value as i32, released);
                if b != Button::None {
                    self.held(which);
                }
                return b;
            }
            Event::JoyDeviceAdded { which, .. } => {
                if !self.game.is_game_controller(which) {
                    if let Ok(j) = self.joy.open(which) {
                        self.sticks.insert(j.instance_id(), j);
                    }
                }
            }
            Event::JoyDeviceRemoved { which, .. } => {
                self.sticks.remove(&which);
                self.stick = [0; 2]; // an unplugged stick is not held
            }
            // A pad SDL knows is heard above; only the others are read by number.
            Event::JoyButtonDown { which, button_idx, .. } if !known(self, &which) => return self.other(raw(button_idx)),
            Event::JoyButtonUp { which, button_idx, .. } if !known(self, &which) => {
                if raw(button_idx).direction() {
                    *released = raw(button_idx);
                }
            }
            Event::JoyHatMotion { which, state, .. } if !known(self, &which) => {
                let b = match state {
                    HatState::Up | HatState::LeftUp | HatState::RightUp => Button::Up,
                    HatState::Down | HatState::LeftDown | HatState::RightDown => Button::Down,
                    HatState::Left => Button::Left,
                    HatState::Right => Button::Right,
                    HatState::Centered => {
                        *released = Button::Up; // the hat is centred: nothing is held
                        Button::None
                    }
                };
                return self.other(b);
            }
            Event::JoyAxisMotion { which, axis_idx, value, .. } if !known(self, &which) => {
                let b = self.tilt(which, axis_idx as usize, value as i32, released);
                return self.other(b);
            }
            _ => {}
        }
        Button::None
    }

    fn other(&mut self, b: Button) -> Button {
        if b != Button::None {
            self.style = Style::Xbox;
        }
        b
    }

    /// As printed on what the player is holding.
    pub fn name(&self, b: Button) -> &'static str {
        let circle = self.circle_confirms;
        let n: [&str; 4] = match b {
            Button::Accept => ["Enter", "A", if circle { "Circle" } else { "Cross" }, "A"],
            Button::Back => ["Esc", "B", if circle { "Cross" } else { "Circle" }, "B"],
            Button::Alt => ["Space", "X", "Square", "X"],
            Button::Extra => ["Tab", "Y", "Triangle", "Y"],
            Button::Start => ["P", "Start", "Options", "+"],
            Button::Prev => ["Page Up", "LB", "L1", "L"],
            Button::Next => ["Page Down", "RB", "R1", "R"],
            _ => ["Arrows", "D-pad", "D-pad", "D-pad"],
        };
        n[match self.style {
            Style::Keyboard => 0,
            Style::Xbox => 1,
            Style::PlayStation => 2,
            Style::Nintendo => 3,
        }]
    }
}
