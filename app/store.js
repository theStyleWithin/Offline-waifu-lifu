// The save file and the card pictures, all inside one folder on this computer.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../src/core');

const MAX_ART_BYTES = 20 * 1024 * 1024;

function imageType(b) {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 6 && /^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return 'gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

class Store {
  constructor(dir, { rng = Math.random, now = Date.now } = {}) {
    this.dir = dir;
    this.artDir = path.join(dir, 'art');
    this.file = path.join(dir, 'save.json');
    this.rng = rng;
    this.now = now;
    this.notice = '';
    fs.mkdirSync(this.artDir, { recursive: true });
    this.state = this.load();
  }

  load() {
    for (const file of [this.file, this.file + '.bak']) {
      if (!fs.existsSync(file)) continue;
      try {
        return core.normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch (error) {
        // Set the unreadable file aside so that nothing overwrites it.
        const aside = `${file}.damaged-${this.now()}`;
        fs.renameSync(file, aside);
        this.notice = `A save file could not be read and was moved to ${aside}.`;
      }
    }
    return core.emptyState();
  }

  write() {
    const temp = this.file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(this.state));
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(temp, this.file);
  }

  addArt(bytes) {
    const data = Buffer.from(bytes);
    const type = imageType(data);
    if (!type) throw new Error('Use a PNG, JPG, GIF or WebP picture.');
    if (data.length > MAX_ART_BYTES) throw new Error('That picture is over 20 MB.');
    const name = `${crypto.randomUUID()}.${type}`;
    fs.writeFileSync(path.join(this.artDir, name), data);
    return name;
  }

  artPath(name) {
    return core.ART_NAME.test(name) ? path.join(this.artDir, name) : null;
  }

  removeUnusedArt() {
    const used = new Set(core.artNames(this.state));
    for (const name of fs.readdirSync(this.artDir)) {
      if (!used.has(name)) fs.rmSync(path.join(this.artDir, name), { force: true });
    }
  }

  // The date on this computer's clock, which decides the trader's deals.
  today() {
    const d = new Date(this.now());
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  // Applies one change to a copy, so a refused change leaves the game as it was.
  act(action, args = {}) {
    const next = structuredClone(this.state);
    const newId = () => crypto.randomUUID();
    let result = '';
    if (action === 'saveCard') {
      const art = args.bytes ? this.addArt(args.bytes) : args.card.art;
      try {
        core.saveCard(next, { ...args.card, art }, newId, this.now());
      } catch (error) {
        if (args.bytes) fs.rmSync(path.join(this.artDir, art), { force: true });
        throw error;
      }
    } else if (action === 'storyArt') {
      const art = this.addArt(args.bytes);
      try {
        core.storyAction(next, 'storyEdit', { index: args.index, changes: { art } });
      } catch (error) {
        fs.rmSync(path.join(this.artDir, art), { force: true });
        throw error;
      }
    } else if (action.startsWith('story')) core.storyAction(next, action, args);
    else if (action === 'deleteCard') core.deleteCard(next, args.id);
    else if (action === 'blurCard') core.blurCard(next, args.id);
    else if (action === 'draw') core.draw(next, this.rng);
    else if (action === 'skip') core.skip(next, this.rng);
    else if (action === 'back') core.back(next);
    else if (action === 'resolve') core.resolve(next, args.choice, newId, this.now());
    else if (action === 'buy') core.buy(next, args.itemId, args.quantity, this.today());
    else if (action === 'useItem') result = core.useItem(next, args.itemId, args.characterId, this.rng, newId, this.now());
    else if (action === 'release') core.release(next, args.id);
    else if (action === 'setParty') core.setParty(next, args.slot, args.characterId);
    else if (action === 'battleStart') core.battleStart(next, args.stage, this.rng);
    else if (action === 'battleMove') core.battleMove(next, args, this.rng);
    else if (action === 'battleEnd') next.battle = null;
    else if (action === 'claim') result = core.claim(next, args.questId);
    else if (action === 'spin') result = core.spin(next, args.wheelId, args.times, this.rng);
    else if (action === 'claimDaily') result = core.claimDaily(next, this.today());
    else if (action === 'setPlace') core.setPlace(next, args.view, args.viewing);
    else result = core.townAction(next, action, args, this.rng);
    this.state = next;
    this.result = result;
    this.write();
    if (['saveCard', 'deleteCard', 'storyArt', 'storyEdit', 'storyPaint', 'storyReset'].includes(action)) this.removeUnusedArt();
    return this.state;
  }

  // One file holding the save and every picture.
  backup(target) {
    const art = {};
    for (const name of core.artNames(this.state)) {
      const file = path.join(this.artDir, name);
      if (fs.existsSync(file)) art[name] = fs.readFileSync(file).toString('base64');
    }
    fs.writeFileSync(target, JSON.stringify({ state: this.state, art }));
  }

  restore(source) {
    const data = JSON.parse(fs.readFileSync(source, 'utf8'));
    const state = core.normalize(data.state);
    const pictures = core.artNames(state).map((name) => {
      const bytes = Buffer.from(String((data.art || {})[name] || ''), 'base64');
      const card = state.cards.find((c) => c.art === name);
      if (!imageType(bytes)) throw new Error(`The backup is missing the picture for ${card ? card.name : 'a story card'}.`);
      return [name, bytes];
    });
    // Keep what is about to be replaced, in case the wrong file was picked.
    this.backup(path.join(this.dir, 'before-restore.json'));
    for (const [name, bytes] of pictures) fs.writeFileSync(path.join(this.artDir, name), bytes);
    this.state = state;
    this.write();
    this.removeUnusedArt();
    return this.state;
  }
}

module.exports = { Store, imageType };
