// What the game may delete: a file it listed as its own, that still holds what it wrote.
// Anything else stays. A link is never followed, and no folder with something in it is removed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const core = require('../src/core');

let table = null;
function crc32(data, seed = 0) {
  if (zlib.crc32) return zlib.crc32(data, seed);
  if (!table) {
    table = Array.from({ length: 256 }, (_, i) => {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let c = ~seed >>> 0;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

function kind(at) {
  try {
    return fs.lstatSync(at);
  } catch {
    return null;
  }
}

// A folder that is really here, not a link to one somewhere else.
const realFolder = (at) => !!kind(at) && kind(at).isDirectory();

// Takes a name that nothing has by creating it, so that no file of anyone's is ever taken over.
function spare(file, ending) {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${file}${ending}` : `${file}.${n}${ending}`;
    try {
      fs.writeFileSync(name, '', { flag: 'wx' });
      return name;
    } catch (error) {
      if (!kind(name)) throw error; // not taken: the folder cannot be written to
    }
  }
}

// A file for passing work through, with a name of its own.
const temp = (file, ending) => spare(`${file}.${crypto.randomUUID().slice(0, 8)}`, ending);

// Nothing the player already has is written over: a saved or exported file is a new one.
function unused(file) {
  if (kind(file)) throw new Error('That file is already there. Choose a new name.');
}

// What a file holds, as its size and a sum over it.
function held(file) {
  const { size } = fs.statSync(file);
  const piece = Buffer.alloc(Math.min(1024 * 1024, size || 1));
  const fd = fs.openSync(file, 'r');
  let sum = 0;
  try {
    for (let at = 0; at < size;) {
      const got = fs.readSync(fd, piece, 0, Math.min(piece.length, size - at), at);
      if (!got) break;
      sum = crc32(piece.subarray(0, got), sum);
      at += got;
    }
  } finally {
    fs.closeSync(fd);
  }
  return `${size}-${sum.toString(16)}`;
}

// The list of a folder's files that are the game's: made.txt, "what-it-holds name" a line. While a file is
// being replaced its line has both, the old and the new, so a power cut leaves it known.
function recorded(folder) {
  const out = new Map();
  try {
    for (const line of fs.readFileSync(path.join(folder, 'made.txt'), 'utf8').split('\n')) {
      const space = line.indexOf(' ');
      if (space > 0) out.set(line.slice(space + 1), line.slice(0, space));
    }
  } catch {
    // No list: nothing here is known to be the game's.
  }
  return out;
}

function list(folder, made) {
  const next = temp(path.join(folder, 'made'), '.tmp');
  fs.writeFileSync(next, [...made].map(([name, sum]) => `${sum} ${name}\n`).join(''));
  fs.renameSync(next, path.join(folder, 'made.txt'));
}

// Lists files the game has just written.
function record(folder, names) {
  const made = recorded(folder);
  let changed = !kind(path.join(folder, 'made.txt'));
  for (const name of names) {
    const at = path.join(folder, name);
    if (!kind(at) || !kind(at).isFile()) continue;
    const sum = held(at);
    if (made.get(name) !== sum) changed = true;
    made.set(name, sum);
  }
  if (changed) list(folder, made);
}

// Writes one of the game's own files whole, by way of a new file beside it.
function write(folder, name, data) {
  const file = path.join(folder, name);
  const next = temp(file, '.tmp');
  fs.writeFileSync(next, data);
  const made = recorded(folder);
  const now = ours(folder, name, made) ? [held(file)] : [];
  made.set(name, [...now, held(next)].join(','));
  list(folder, made);
  fs.renameSync(next, file);
  record(folder, [name]);
}

// Whether a file is on the list, unchanged, with no link on the way to it.
function ours(folder, name, made = recorded(folder)) {
  const parts = name.split('/');
  let at = folder;
  for (const part of parts.slice(0, -1)) {
    if (!realFolder(at) || part === '..') return false;
    at = path.join(at, part);
  }
  const file = path.join(at, parts[parts.length - 1]);
  return realFolder(at) && !!kind(file) && kind(file).isFile() && !!made.get(name) && made.get(name).split(',').includes(held(file));
}

// Removes the listed files asked for. Each name asked for leaves the list, removed or not, so
// that a file put there later under the same name is never taken for the game's.
function remove(folder, wanted) {
  if (!realFolder(folder)) return;
  const made = recorded(folder);
  const asked = [...made.keys()].filter(wanted);
  for (const name of asked) {
    if (ours(folder, name, made)) fs.rmSync(path.join(folder, name), { force: true });
    made.delete(name);
  }
  if (asked.length) list(folder, made);
}

// Removes a folder only if there is nothing in it.
function dropEmpty(folder) {
  if (realFolder(folder) && !fs.readdirSync(folder).length) fs.rmdirSync(folder);
}

// The list goes last, once it speaks of nothing, and then the folder if that emptied it.
function close(folder) {
  const file = path.join(folder, 'made.txt');
  if (kind(file) && !recorded(folder).size && !fs.statSync(file).size) fs.rmSync(file, { force: true });
  dropEmpty(folder);
}

// A working folder the game fills and empties.
function dropScratch(folder) {
  if (!realFolder(folder)) return;
  if (realFolder(path.join(folder, 'share'))) dropScratch(path.join(folder, 'share'));
  remove(folder, () => true);
  close(folder);
}

// Writes a new file into a working folder and lists it.
function keepScratch(folder, name, data) {
  const file = spare(path.join(folder, name), '');
  fs.writeFileSync(file, data);
  record(folder, [path.basename(file)]);
  return file;
}

// The files a save speaks of. Art the game makes is always named this way.
// A new picture's name, or one laid out from a story file (Store.placeArt).
const OUR_ART = /^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|c-[0-9]+-[0-9a-f]+-[0-9]+)\.(png|jpg|jpeg|gif|webp)$/;
function namedBy(state) {
  return [...core.artNames(state).filter((name) => OUR_ART.test(name)).map((name) => `art/${name}`),
    ...state.vns.filter((v) => !v.cart).flatMap((v) => [`vn/${v.id}.json`, `vn/${v.id}.json.bak`])];
}

const FIXED = ['save.json', 'save.json.bak', 'profile.json', 'art-links.json', 'carts.json'];

// A profile from before there was a list gets one, once: the game's fixed files and what its
// save speaks of. After that only what the game writes is added.
function seed(dir) {
  if (kind(path.join(dir, 'made.txt'))) return;
  let named = [];
  try {
    named = namedBy(core.normalize(JSON.parse(fs.readFileSync(path.join(dir, 'save.json'), 'utf8'))));
  } catch {
    // No save, or one that cannot be read.
  }
  record(dir, [...FIXED, ...named]);
}

// Removes a profile: the game's own files, then the folders if that left them empty.
function removeProfile(dir) {
  if (!realFolder(dir)) return;
  seed(dir);
  for (const name of ['vn-cache', 'restore-tmp']) dropScratch(path.join(dir, name));
  remove(dir, () => true);
  for (const folder of ['art', 'vn']) dropEmpty(path.join(dir, folder));
  close(dir);
}

// Puts a written file, and its folder's note of it, on the disk before anything is removed.
// A failure on the file stops the removal. Windows and the Switch cannot flush a folder.
function flush(file) {
  if (fs.flushSync) return fs.flushSync(file); // the C++ game
  const fd = fs.openSync(file, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  let folder = null;
  try {
    folder = fs.openSync(path.dirname(file), 'r');
    fs.fsyncSync(folder);
  } catch {
    // Not something this system allows.
  } finally {
    if (folder !== null) fs.closeSync(folder);
  }
}

module.exports = { crc32, realFolder, spare, temp, unused, recorded, record, write, ours, remove, dropEmpty, dropScratch, keepScratch, namedBy, seed, removeProfile, flush };
