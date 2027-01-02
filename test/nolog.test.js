'use strict';
// The game keeps a short log for fixing bugs. It must never say what the player presses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const sources = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
  const name = `${dir}/${e.name}`;
  if (e.isDirectory()) return sources(name);
  return /\.(cpp|hpp|c|h|rs|js)$/.test(e.name) ? [name] : [];
});
const LOG = /\b(note|console\.\w+|SDL_Log\w*)\b!?\s*\(|owl-log|writeln!\(\s*log|fprintf\(\s*logFile/;
const INPUT = /button|\bkey|focus|typed|keycode|scancode|\btap|mouse|finger/i;
// A message built somewhere else cannot be checked here, so note() is given it in place.
const HIDDEN = /\bnote\(\s*&?[a-z_.]+\s*\)/;

test('nothing the player presses is written to a log', () => {
  const found = [];
  for (const file of ['native/src', 'native/js', 'rust/src', 'app', 'ui', 'src'].flatMap(sources)) {
    fs.readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, i) => {
      if (HIDDEN.test(line) || (LOG.test(line) && INPUT.test(line))) found.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepStrictEqual(found, []);
});
