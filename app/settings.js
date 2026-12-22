// Choices about the program itself, shared by every profile.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SIZES = [80, 90, 100, 110, 125, 150];
const MODES = ['dark', 'light'];
const COLORS = ['purple', 'pink', 'red', 'orange', 'green', 'teal', 'blue', 'gray'];

function clean(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    size: SIZES.includes(value.size) ? value.size : 100,
    fullscreen: value.fullscreen === true,
    animations: value.animations !== false,
    mode: MODES.includes(value.mode) ? value.mode : 'dark',
    color: COLORS.includes(value.color) ? value.color : 'purple',
  };
}

function load(dir) {
  try {
    return clean(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')));
  } catch {
    return clean();
  }
}

function save(dir, raw) {
  const settings = clean(raw);
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
  return settings;
}

module.exports = { SIZES, MODES, COLORS, load, save };
