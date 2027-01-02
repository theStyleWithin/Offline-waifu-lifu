// Profiles are folders, each with its own save and pictures. A guest plays in a
// temporary folder that is thrown away unless they keep it as a profile.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Store } = require('./store');
const core = require('../src/core');
const Safe = require('./safe-delete');

const ID = /^[0-9a-f-]{36}$/;

function cleanName(value) {
  const name = String(value || '').trim().slice(0, 30);
  if (!name) throw new Error('A profile needs a name.');
  return name;
}

class Profiles {
  constructor(root, options = {}) {
    this.base = root;
    this.root = path.join(root, 'profiles');
    this.options = options;
    this.now = options.now || Date.now;
    fs.mkdirSync(this.root, { recursive: true });
    this.adoptOldSave(root);
    this.clearLeftovers();
  }

  // After a crash, what was unpacked to play a story is removed, whoever was playing.
  clearLeftovers() {
    const folders = fs.readdirSync(this.root).filter((id) => ID.test(id)).map((id) => path.join(this.root, id));
    try {
      folders.push(...fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('owl-guest-')).map((n) => path.join(os.tmpdir(), n)));
    } catch {
      // No temporary folder yet.
    }
    for (const folder of folders) {
      if (Safe.realFolder(folder)) Safe.dropScratch(path.join(folder, 'vn-cache'));
    }
  }

  // Before profiles there was one game, kept directly in the data folder.
  adoptOldSave(root) {
    const found = ['save.json', 'save.json.bak'].filter((f) => fs.existsSync(path.join(root, f)));
    if (!found.length || this.list().length) return;
    const dir = this.dir(this.create('Player 1'));
    for (const name of found) fs.renameSync(path.join(root, name), path.join(dir, name));
    // Only the pictures the game made move with it; anything else there stays where it is.
    const old = path.join(root, 'art');
    let pictures = [];
    try {
      pictures = Safe.namedBy(core.normalize(JSON.parse(fs.readFileSync(path.join(dir, found[0]), 'utf8'))));
    } catch {
      Safe.record(dir, found);
      return; // a save that cannot be read: its pictures are left where they are
    }
    fs.mkdirSync(path.join(dir, 'art'), { recursive: true });
    for (const name of pictures.filter((n) => n.startsWith('art/'))) {
      const from = path.join(root, name);
      if (!fs.existsSync(from)) continue;
      // Through a linked folder they are only copied.
      if (Safe.realFolder(old)) fs.renameSync(from, path.join(dir, name));
      else fs.copyFileSync(from, path.join(dir, name));
    }
    Safe.record(dir, [...found, ...pictures]);
  }

  dir(id) {
    if (!ID.test(id || '')) throw new Error('No such profile.');
    return path.join(this.root, id);
  }

  info(id) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.dir(id), 'profile.json'), 'utf8'));
      return { id, name: cleanName(raw.name), lastPlayed: Number(raw.lastPlayed) || 0, hidden: raw.hidden === true, blurred: raw.blurred === true };
    } catch {
      return fs.existsSync(path.join(this.dir(id), 'save.json')) ? { id, name: 'Recovered profile', lastPlayed: 0, hidden: false, blurred: false } : null;
    }
  }

  write(id, info) {
    Safe.seed(this.dir(id));
    Safe.write(this.dir(id), 'profile.json', JSON.stringify({ name: info.name, lastPlayed: info.lastPlayed, hidden: !!info.hidden, blurred: !!info.blurred }));
  }

  // Most recently played first.
  list() {
    return fs.readdirSync(this.root).filter((id) => ID.test(id)).map((id) => this.info(id)).filter(Boolean)
      .sort((a, b) => b.lastPlayed - a.lastPlayed || a.name.localeCompare(b.name));
  }

  checkFree(name) {
    if (this.list().some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new Error('That name is taken.');
  }

  create(value, lastPlayed = this.now()) {
    const name = cleanName(value);
    this.checkFree(name);
    const id = crypto.randomUUID();
    fs.mkdirSync(this.dir(id), { recursive: true });
    this.write(id, { name, lastPlayed });
    return id;
  }

  open(id) {
    const info = this.info(id);
    if (!info) throw new Error('No such profile.');
    this.write(id, { ...info, lastPlayed: this.now() });
    const store = new Store(this.dir(id), this.options);
    store.profile = { id, name: info.name, guest: false };
    return store;
  }

  // Copies or moves a card from the open game into another profile. `target` is
  // { id } for a profile there is, or { name } to make one.
  send(source, cardId, target, move) {
    const made = target.id ? null : this.create(target.name, 0);
    const id = made || target.id;
    try {
      if (id === source.profile.id) throw new Error('Pick a different profile.');
      if (!this.info(id)) throw new Error('No such profile.');
      const other = new Store(this.dir(id), this.options);
      const from = structuredClone(source.state);
      const card = source.state.cards.find((c) => c.id === cardId);
      const to = structuredClone(other.state);
      core.sendCard(from, to, cardId, move);
      const kept = to.cards.find((c) => c.id === cardId);
      if (kept.art === card.art) {
        const own = path.join(source.artDir, card.art);
        const there = path.join(other.artDir, card.art);
        if (fs.existsSync(own)) {
          if (!fs.existsSync(there)) {
            fs.copyFileSync(own, there);
            Safe.record(other.dir, [`art/${card.art}`]);
          }
        } else if (source.links[card.art]) {
          // The other profile is pointed at the same file of the player's.
          other.links[card.art] = source.links[card.art];
          other.writeLinks();
        }
      }
      // The other profile is saved first, so a failure cannot lose the card.
      other.state = to;
      other.write();
      if (move) {
        source.state = from;
        source.write();
        source.removeUnusedArt();
      }
      return this.info(id).name;
    } catch (error) {
      if (made) this.remove(made);
      throw error;
    }
  }

  // A hidden profile keeps its game; it is only left off the list of players.
  setHidden(id, hidden) {
    this.change(id, { hidden: !!hidden });
  }

  // Whether the name is smudged in the list of hidden users. Only the screen
  // changes: the name is still stored as it is.
  setBlurred(id, blurred) {
    this.change(id, { blurred: !!blurred });
  }

  change(id, part) {
    const info = this.info(id);
    if (!info) throw new Error('No such profile.');
    this.write(id, { ...info, ...part });
  }

  remove(id) {
    Safe.removeProfile(this.dir(id));
  }

  guest() {
    const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'owl-guest-')), this.options);
    store.profile = { id: null, name: 'Guest', guest: true };
    return store;
  }

  discard(store) {
    if (store && store.profile.guest) Safe.removeProfile(store.dir);
  }

  // Turns the guest game into a new profile.
  keep(guest, name) {
    if (!guest || !guest.profile.guest) throw new Error('Only a guest game can be kept this way.');
    const id = this.create(name);
    guest.write();
    fs.cpSync(guest.dir, this.dir(id), { recursive: true });
    this.discard(guest);
    return this.open(id);
  }
}

Object.assign(Profiles.prototype, require('./eject-profile').methods);

module.exports = { Profiles };
