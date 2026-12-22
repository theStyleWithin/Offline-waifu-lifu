// Profiles are folders, each with its own save and pictures. A guest plays in a
// temporary folder that is thrown away unless they keep it as a profile.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Store } = require('./store');
const core = require('../src/core');

const ID = /^[0-9a-f-]{36}$/;

function cleanName(value) {
  const name = String(value || '').trim().slice(0, 30);
  if (!name) throw new Error('A profile needs a name.');
  return name;
}

class Profiles {
  constructor(root, options = {}) {
    this.root = path.join(root, 'profiles');
    this.options = options;
    this.now = options.now || Date.now;
    fs.mkdirSync(this.root, { recursive: true });
    this.adoptOldSave(root);
  }

  // Before profiles there was one game, kept directly in the data folder.
  adoptOldSave(root) {
    const found = ['save.json', 'save.json.bak'].filter((f) => fs.existsSync(path.join(root, f)));
    if (!found.length || this.list().length) return;
    const dir = this.dir(this.create('Player 1'));
    for (const name of [...found, 'art']) {
      if (fs.existsSync(path.join(root, name))) fs.renameSync(path.join(root, name), path.join(dir, name));
    }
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
    fs.writeFileSync(path.join(this.dir(id), 'profile.json'), JSON.stringify({ name: info.name, lastPlayed: info.lastPlayed, hidden: !!info.hidden, blurred: !!info.blurred }));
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
      if (kept.art === card.art) fs.copyFileSync(source.artPath(card.art), other.artPath(card.art));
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
    fs.rmSync(this.dir(id), { recursive: true, force: true });
  }

  guest() {
    const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'owl-guest-')), this.options);
    store.profile = { id: null, name: 'Guest', guest: true };
    return store;
  }

  discard(store) {
    if (store && store.profile.guest) fs.rmSync(store.dir, { recursive: true, force: true });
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

module.exports = { Profiles };
