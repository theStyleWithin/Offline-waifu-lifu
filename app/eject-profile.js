// "Eject profile": the whole profile goes to a file the player keeps and leaves the game,
// and "Bring back a profile" reads it in again as a new one. Nothing to do with cartridges.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Store, imageType, backupValues } = require('./store');
const core = require('../src/core');
const VnStory = require('../src/vnstory');
const Zip = require('./zip');
const Safe = require('./safe-delete');
const { spare, temp, flush } = Safe;

const ID = /^[0-9a-f-]{36}$/;
const stop = (why) => new Error(`${why} Nothing was removed.`);

// Reads the written file back and holds it against what is in the profile.
function verify(file, store) {
  const pictures = new Set(core.artNames(store.state));
  const novels = new Set(store.state.vns.filter((v) => !v.cart).map((v) => v.id));
  let saved = false, missing = false;
  for (const [key, name, value] of backupValues(file)) {
    if (key === 'missing') missing = true;
    else if (key === 'state') saved = JSON.stringify(value) === JSON.stringify(store.slim());
    else if (key === 'art' && name !== null && pictures.has(name)) {
      const bytes = Buffer.from(String(value), 'base64');
      if (imageType(bytes) && value === fs.readFileSync(store.artPath(name)).toString('base64')) pictures.delete(name);
    } else if (key === 'vns' && name !== null && novels.has(name)) {
      VnStory.parse(value);
      if (value === fs.readFileSync(store.vnFile(name), 'utf8')) novels.delete(name);
    }
  }
  if (!saved || missing || pictures.size || novels.size) throw stop('The file did not read back the same.');
}

const DAMAGED = /^save\.json(\.bak)?\.damaged-\d+$/;
const LISTS = ['cards', 'characters', 'parties', 'stories', 'vns', 'carts'];

// The save must be whole before anything is written from it, and is looked at without
// opening the profile, which would move a bad one aside. Gives how many cards it holds.
function sound(dir) {
  const names = fs.readdirSync(dir);
  if (!names.includes('save.json')) {
    // Never played, unless there is the trace of a save that went bad.
    if (!names.includes('save.json.bak') && !names.some((n) => DAMAGED.test(n))) return 0;
    throw stop('A save of this profile is damaged. Open the profile, press Save game, then eject: the damaged file is kept.');
  }
  let raw, state;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, 'save.json'), 'utf8'));
    state = core.normalize(raw);
  } catch {
    throw stop('This profile\'s save is damaged, so it stays in the game.');
  }
  // Nothing may be dropped in the reading: a damaged character would be left out unnoticed.
  const size = (from, list) => (from[list] || []).length;
  if (LISTS.some((list) => size(raw, list) > size(state, list))
    || ['cards', 'characters'].some((area) => size(raw.folders || {}, area) > size(state.folders, area))) {
    throw stop('Some characters or other things in this save are damaged, so the profile stays in the game.');
  }
  return state.cards.length;
}

const methods = {
  async ejectProfile(id, target) {
    const info = this.info(id);
    if (!info) throw new Error('No such profile.');
    const dir = this.dir(id);
    const cards = sound(dir);
    const store = new Store(dir, this.options);
    if (store.notice || store.state.cards.length !== cards) throw stop('This profile\'s save could not all be read.');
    if (core.artNames(store.state).some((name) => !store.artPath(name) || !fs.existsSync(store.artPath(name)))) {
      throw stop('Some pictures are missing. Open the profile and find them first.');
    }
    if (store.state.vns.some((v) => !v.cart && !fs.existsSync(store.vnFile(v.id)))) throw stop('A visual novel is missing.');
    if (!target || fs.existsSync(target) || target.startsWith(this.root)) throw stop('Choose a new file of your own.');
    const plain = temp(target, '.plain'), part = temp(target, '.part'), back = temp(target, '.check');
    let kept = 0;
    try {
      store.backupTo(plain, false, { profile: { id, name: info.name, hidden: info.hidden, blurred: info.blurred } });
      verify(plain, store);
      if (Zip.isZipName(target)) {
        Zip.zipFile(plain, part, 'profile.owlprofile');
        await Zip.unzip(part, back);
        verify(back, store);
        fs.renameSync(part, target);
      } else fs.renameSync(plain, target);
      flush(target); // on the disk before the profile is removed
      // A save that once went bad may still hold things: it is kept beside the file.
      for (const name of fs.readdirSync(dir).filter((n) => DAMAGED.test(n))) {
        const copy = spare(target, `.${name}`);
        fs.copyFileSync(path.join(dir, name), copy);
        flush(copy);
        kept += 1;
      }
    } finally {
      for (const file of [plain, part, back]) fs.rmSync(file, { force: true });
    }
    // Where the player's own files are stays on this machine, never in the profile file.
    const away = path.join(this.base, 'away');
    fs.mkdirSync(away, { recursive: true });
    fs.writeFileSync(path.join(away, `${id}.json`), JSON.stringify({ links: store.links, carts: store.cartPaths() }));
    this.remove(id);
    return kept;
  },

  // Always a new profile: one that is here is never written over.
  async bringBackProfile(file) {
    let plain = null;
    let made = null;
    try {
      let source = file;
      if (Zip.inside(file)) await Zip.unzip(file, (source = plain = temp(path.join(this.base, 'bring-back'), '.tmp')));
      let meta = null;
      for (const [key, , value] of backupValues(source)) if (key === 'profile') meta = value;
      if (!meta || typeof meta.name !== 'string') throw new Error('That is not an ejected profile. A backup is brought in with "Restore a backup".');
      const taken = new Set(this.list().map((p) => p.name.toLowerCase()));
      const base = meta.name.trim().slice(0, 25) || 'Player';
      let name = base;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      made = this.create(name, this.now());
      const store = new Store(this.dir(made), this.options);
      try {
        const held = JSON.parse(fs.readFileSync(path.join(this.base, 'away', `${ID.test(meta.id) ? meta.id : 'none'}.json`), 'utf8'));
        store.links = held.links || {};
        store.writeLinks();
        for (const [key, where] of Object.entries(held.carts || {})) store.setCartPath(key, where);
      } catch {
        // Brought from another machine: pictures come from the file, cartridges are inserted again.
      }
      store.restore(source);
      Safe.remove(store.dir, (name) => name === 'before-restore.json');
      this.change(made, { hidden: meta.hidden === true, blurred: meta.blurred === true });
      return name;
    } catch (error) {
      if (made) this.remove(made);
      throw error;
    } finally {
      if (plain) fs.rmSync(plain, { force: true });
    }
  },
};

module.exports = { methods };
