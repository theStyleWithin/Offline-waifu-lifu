// The save file and the card pictures, all inside one folder on this computer.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../src/core');
const VnStory = require('../src/vnstory');
const { storyText } = require('./vnimport');

const MAX_ART_BYTES = 20 * 1024 * 1024;
const MAX_GAME_BYTES = 300 * 1024 * 1024;
// One line of a card file holds one card, so this is room for its largest picture.
const MAX_CARD_LINE = 30 * 1024 * 1024;

// The lines of a file, read a piece at a time: a big collection is more than
// will fit in one string.
function* lines(source) {
  const file = fs.openSync(source, 'r');
  try {
    const piece = Buffer.alloc(1 << 20);
    let held = [], size = 0;
    for (let got = fs.readSync(file, piece); got; got = fs.readSync(file, piece)) {
      let from = 0;
      for (let end = piece.indexOf(10); end >= 0 && end < got; end = piece.indexOf(10, from)) {
        yield Buffer.concat([...held, piece.subarray(from, end)]).toString('utf8');
        held = [];
        size = 0;
        from = end + 1;
      }
      held.push(Buffer.from(piece.subarray(from, got)));
      size += got - from;
      if (size > MAX_CARD_LINE) throw new Error('That is not a card file from here.');
    }
    if (size) yield Buffer.concat(held).toString('utf8');
  } finally {
    fs.closeSync(file);
  }
}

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
    this.vnDir = path.join(dir, 'vn');
    this.file = path.join(dir, 'save.json');
    this.rng = rng;
    this.now = now;
    this.notice = '';
    fs.mkdirSync(this.artDir, { recursive: true });
    fs.mkdirSync(this.vnDir, { recursive: true });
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

  vnFile(id) {
    return path.join(this.vnDir, `${id}.json`);
  }

  removeUnusedVns() {
    const used = new Set(this.state.vns.map((v) => `${v.id}.json`));
    for (const name of fs.readdirSync(this.vnDir)) {
      if (!used.has(name)) fs.rmSync(path.join(this.vnDir, name), { force: true });
    }
  }

  // The story of one slot, checked again on the way out.
  vnStory(id) {
    if (!this.state.vns.some((v) => v.id === id)) throw new Error('That visual novel is gone.');
    return VnStory.parse(fs.readFileSync(this.vnFile(id), 'utf8'));
  }

  // Adds a visual novel, or replaces the story in a slot and keeps its saves.
  async importVn(source, replace) {
    const text = await storyText(source);
    let story;
    try {
      story = VnStory.parse(text);
    } catch (error) {
      throw new Error(error instanceof SyntaxError ? 'No visual novel was found in that file.' : error.message);
    }
    const next = structuredClone(this.state);
    const held = replace ? next.vns.find((v) => v.id === replace) : null;
    if (replace && !held) throw new Error('That visual novel is gone.');
    const id = held ? held.id : crypto.randomUUID();
    if (!held) core.addVn(next, id, story.name);
    fs.writeFileSync(this.vnFile(id), JSON.stringify({ app: 'sudo-make-vn', kind: 'vn', v: 1, ...story }));
    this.state = next;
    this.write();
    return held ? held.name : story.name;
  }

  exportVn(id, target) {
    this.vnStory(id);
    fs.copyFileSync(this.vnFile(id), target);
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
        core.storyAction(next, 'storyEdit', { id: args.id, index: args.index, changes: { art } }, newId);
      } catch (error) {
        fs.rmSync(path.join(this.artDir, art), { force: true });
        throw error;
      }
    } else if (action.startsWith('vn')) core.vnAction(next, action, args);
    else if (action.startsWith('story')) {
      // storyNew answers with the new game's id; a fight with how it ended.
      result = core.storyAction(next, action, args, newId, this.rng);
    }
    else if (action === 'deleteCard') core.deleteCard(next, args.id);
    else if (action === 'blurCard') core.blurCard(next, args.id);
    else if (action === 'cardTraits') core.setTraits(next, args.id, args);
    else if (action === 'draw') core.draw(next, this.rng);
    else if (action === 'skip') core.skip(next, this.rng);
    else if (action === 'back') core.back(next);
    else if (action === 'resolve') core.resolve(next, args.choice, newId, this.now());
    else if (action === 'buy') core.buy(next, args.itemId, args.quantity, this.today());
    else if (action === 'useItem') result = core.useItem(next, args.itemId, args.characterId, this.rng, newId, this.now());
    else if (action === 'release') core.release(next, args.id);
    else if (action === 'setParty') core.setParty(next, args.slot, args.characterId, args.party);
    else if (action === 'arrange' || action.startsWith('folder')) core.arrangeAction(next, action, args, newId);
    else if (action === 'menuArrange') core.arrangeMenu(next, args.order);
    else if (action === 'cardTag') core.tagCard(next, args.id, args.add, args.remove);
    else if (action.startsWith('game')) result = core.gameAction(next, action, args, this.rng) || '';
    else if (action.startsWith('party')) core.partyAction(next, action, args, newId);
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
    if (['saveCard', 'deleteCard', 'storyArt', 'storyEdit', 'storyPaint', 'storyDelete', 'storyMapDelete'].includes(action)) this.removeUnusedArt();
    if (action === 'vnDelete') this.removeUnusedVns();
    return this.state;
  }

  // One file holding a single game and the pictures it uses, to hand to someone.
  exportStory(id, target) {
    const game = core.exportStory(this.state, id);
    const art = {};
    for (const name of new Set(game.tiles.filter((t) => t && t.art).map((t) => t.art))) {
      const file = path.join(this.artDir, name);
      if (fs.existsSync(file)) art[name] = fs.readFileSync(file).toString('base64');
    }
    fs.writeFileSync(target, JSON.stringify({ format: 'owl-story', version: 1, game, art }));
  }

  // The file may come from anyone: every picture is checked, and saved under a
  // new name so that it can never replace one already here.
  importStory(source) {
    const refuse = () => new Error('That is not a game from here.');
    if (fs.statSync(source).size > MAX_GAME_BYTES) throw new Error('That file is too big.');
    let data;
    try {
      data = JSON.parse(fs.readFileSync(source, 'utf8'));
    } catch {
      throw refuse();
    }
    const game = data && data.format === 'owl-story' && data.version === 1 ? data.game : null;
    if (!game || !Array.isArray(game.tiles)) throw refuse();
    const wanted = game.tiles.filter((t) => t && t.art);
    const renamed = new Map();
    try {
      for (const item of wanted) {
        if (!renamed.has(item.art)) {
          const bytes = Buffer.from(String(Object.hasOwn(data.art || {}, item.art) ? data.art[item.art] : ''), 'base64');
          renamed.set(item.art, this.addArt(bytes));
        }
        item.art = renamed.get(item.art);
      }
      const next = structuredClone(this.state);
      const title = core.importStory(next, game, () => crypto.randomUUID());
      this.state = next;
      this.write();
      this.removeUnusedArt();
      return title;
    } catch (error) {
      for (const name of renamed.values()) fs.rmSync(path.join(this.artDir, name), { force: true });
      throw error;
    }
  }

  // One file of cards and their pictures, without the rest of the game. `ids`
  // picks some of them; left out, every card goes. Answers with how many went.
  exportCards(target, ids) {
    const wanted = ids ? new Set(ids) : null;
    const cards = this.state.cards.filter((c) => !wanted || wanted.has(c.id));
    if (!cards.length) throw new Error('There are no cards to export.');
    // Written beside the target first, so a failure leaves no half a file.
    const temp = `${target}.part`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify({ format: 'owl-cards', version: 1, count: cards.length })}\n`);
      for (const { minted, folder, ...card } of cards) {
        const file = path.join(this.artDir, card.art);
        if (!fs.existsSync(file)) throw new Error(`The picture for ${card.name} is missing.`);
        const held = this.state.folders.cards.find((f) => f.id === folder);
        fs.appendFileSync(temp, `${JSON.stringify({ card, folder: held ? held.name : '', art: fs.readFileSync(file).toString('base64') })}\n`);
      }
      fs.renameSync(temp, target);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return cards.length;
  }

  // Adds the cards in a card file to this game. The file may come from anyone,
  // and either all of it is taken in or none of it.
  importCards(source) {
    const refuse = () => new Error('That is not a card file from here.');
    const parse = (line) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error('That card file is damaged or is not from here.');
      }
    };
    const next = structuredClone(this.state);
    const written = [];
    let header = null, seen = 0, added = 0;
    try {
      for (const line of lines(source)) {
        if (!header) {
          header = parse(line);
          if (!header || header.format !== 'owl-cards' || header.version !== 1) throw refuse();
          continue;
        }
        const item = parse(line);
        if (!item || !item.card) throw refuse();
        seen += 1;
        if (next.cards.some((c) => c.id === item.card.id)) continue;
        const art = this.addArt(Buffer.from(String(item.art || ''), 'base64'));
        written.push(art);
        core.importCard(next, { ...item.card, art }, item.folder, () => crypto.randomUUID(), this.now());
        added += 1;
      }
      if (!header) throw refuse();
      if (seen !== header.count) throw new Error('That card file is cut short.');
      this.state = next;
      this.write();
    } catch (error) {
      for (const name of written) fs.rmSync(path.join(this.artDir, name), { force: true });
      throw error;
    }
    return { added, skipped: seen - added };
  }

  // One file holding the save and every picture.
  backup(target) {
    const art = {};
    for (const name of core.artNames(this.state)) {
      const file = path.join(this.artDir, name);
      if (fs.existsSync(file)) art[name] = fs.readFileSync(file).toString('base64');
    }
    const vns = {};
    for (const { id } of this.state.vns) {
      if (fs.existsSync(this.vnFile(id))) vns[id] = fs.readFileSync(this.vnFile(id), 'utf8');
    }
    fs.writeFileSync(target, JSON.stringify({ state: this.state, art, vns }));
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
    const vns = state.vns.map(({ id, name }) => {
      const text = (data.vns || {})[id];
      if (typeof text !== 'string') throw new Error(`The backup is missing the visual novel ${name}.`);
      VnStory.parse(text);
      return [id, text];
    });
    // Keep what is about to be replaced, in case the wrong file was picked.
    this.backup(path.join(this.dir, 'before-restore.json'));
    for (const [name, bytes] of pictures) fs.writeFileSync(path.join(this.artDir, name), bytes);
    for (const [id, text] of vns) fs.writeFileSync(this.vnFile(id), text);
    this.state = state;
    this.write();
    this.removeUnusedArt();
    this.removeUnusedVns();
    return this.state;
  }
}

module.exports = { Store, imageType };
