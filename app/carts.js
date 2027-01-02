// Cartridges: a story or visual novel played from the player's own file. The game keeps only
// what the player did with it; the file stays theirs and is never changed or removed.
// Nothing here has to do with profiles: each profile has its own cartridges, and leaving or
// switching profiles ejects none of them.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../src/core');
const Story = require('../src/story');
const VnStory = require('../src/vnstory');
const { storyText, MAX_PAGE } = require('./vnimport');
const Zip = require('./zip');
const Safe = require('./safe-delete');

const MAX_CART = 600 * 1024 * 1024; // the largest file a cartridge is read from, pictures and all

// Which file this is: its size and a sum over all of it, so a changed file of the same size
// is not taken for the one that was ejected.
function fingerprint(file) {
  const { size } = fs.statSync(file);
  if (size > MAX_CART) throw new Error('That file is too big.');
  const piece = Buffer.alloc(Math.min(4 * 1024 * 1024, size || 1));
  const fd = fs.openSync(file, 'r');
  let sum = 0;
  try {
    for (let at = 0; at < size;) {
      const got = fs.readSync(fd, piece, 0, Math.min(piece.length, size - at), at);
      if (!got) throw new Error('The file for this cartridge has moved or changed. Insert it again.');
      sum = Zip.crc32(piece.subarray(0, got), sum);
      at += got;
    }
  } finally {
    fs.closeSync(fd);
  }
  return `${size}-${sum.toString(16)}`;
}

function head(file) {
  const zip = Zip.inside(file);
  if (zip) return Zip.readZip(file, zip, MAX_PAGE).toString('latin1', 0, 64);
  const piece = Buffer.alloc(64);
  const fd = fs.openSync(file, 'r');
  try {
    return piece.toString('latin1', 0, fs.readSync(fd, piece, 0, 64, 0));
  } finally {
    fs.closeSync(fd);
  }
}

function gameIn(file) {
  const bad = () => new Error('That is not a game from here.');
  const zip = Zip.inside(file);
  if (!zip && fs.statSync(file).size > MAX_CART) throw new Error('That file is too big.');
  let data;
  try {
    data = JSON.parse((zip ? Zip.readZip(file, zip, MAX_CART) : fs.readFileSync(file)).toString('utf8'));
  } catch {
    throw bad();
  }
  const game = data && data.format === 'owl-story' && data.version === 1 ? data.game : null;
  if (!game || !Array.isArray(game.tiles)) throw bad();
  return { game, art: data.art && typeof data.art === 'object' ? data.art : {} };
}

// What the player did with a story: progress, party and who was cast. A picture that stays in
// the player's own folder is known by name only; art-links.json says where it is.
function keep(story, links) {
  const cards = {};
  const art = {};
  story.tiles.forEach((tile, i) => {
    if (!tile) return;
    if (tile.art && Object.hasOwn(links, tile.art)) art[i] = tile.art;
    if (tile.cardId) cards[i] = tile.cardId;
    (tile.foes || []).forEach((foe, n) => { if (foe.cardId) cards[`${i}.${n}`] = foe.cardId; });
  });
  const { id, done, play, test, party, roles } = story;
  return structuredClone({ id, done, play, test, party, roles, cards, art });
}

// The file's game with what was kept put back. The rules check all of it, as for any save.
function build(game, data, cards) {
  const raw = structuredClone(game);
  const held = data || {};
  for (const [at, cardId] of Object.entries(held.cards || {})) {
    const [i, n] = at.split('.');
    const tile = raw.tiles[i];
    const place = n === undefined ? tile : tile && (tile.foes || [])[n];
    if (!place) continue;
    place.cardId = cardId;
    delete place.unknown;
  }
  for (const [i, name] of Object.entries(held.art || {})) {
    if (!raw.tiles[i]) continue;
    raw.tiles[i].art = name;
    delete raw.tiles[i].wantsPicture;
  }
  if (data) Object.assign(raw, { done: held.done, play: held.play, test: held.test, party: held.party, roles: { ...raw.roles, ...held.roles } });
  else Object.assign(raw, { play: null, test: null, party: [] });
  const story = Story.normalize(raw, cards, held.id || crypto.randomUUID());
  if (!story) throw new Error('That is not a game from here.');
  return story;
}

const methods = {
  // Where each cartridge's file is. Beside the save, so no backup or export carries a path.
  cartPaths() {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, 'carts.json'), 'utf8')) || {};
    } catch {
      return {};
    }
  },

  setCartPath(key, file) {
    const paths = this.cartPaths();
    if (file) paths[key] = file;
    else delete paths[key];
    Safe.write(this.dir, 'carts.json', JSON.stringify(paths));
  },

  // The file of a cartridge, or an error asking for it to be put in again.
  cartFile(key) {
    const file = this.cartPaths()[key];
    if (!file || !fs.existsSync(file) || fingerprint(file) !== key) {
      throw new Error('The file for this cartridge has moved or changed. Insert it again.');
    }
    return file;
  },

  // The save as written: a story in the slot is left in its file, only the player's part is kept.
  slim(state = this.state) {
    if (!state.stories.some((s) => s.cart)) return state;
    const held = new Map(state.stories.filter((s) => s.cart).map((s) => [s.cart, s]));
    return {
      ...state,
      stories: state.stories.filter((s) => !s.cart),
      carts: state.carts.map((r) => (held.has(r.key) ? { ...r, in: true, data: keep(held.get(r.key), this.links) } : r)),
    };
  },

  // Puts back the stories that were in when the game was saved. One whose file is away waits.
  hydrate(state) {
    for (const record of state.carts || []) {
      if (record.kind !== 'story' || !record.in || state.stories.some((s) => s.cart === record.key)) continue;
      try {
        const { game, art } = gameIn(this.cartFile(record.key));
        const story = build(this.placeArt(game, art, record.key), record.data, state.cards);
        state.stories.push({ ...story, cart: record.key });
      } catch {
        // Listed as waiting to be put in again; what was kept stays in the save.
      }
    }
    return state;
  },

  // Cartridges that are not in.
  cartList() {
    const inside = new Set([...this.state.stories, ...this.state.vns].map((one) => one.cart).filter(Boolean));
    return (this.state.carts || []).filter((r) => !inside.has(r.key)).map(({ key, kind, title }) => ({ key, kind, title }));
  },

  async insertCart(file) {
    const key = fingerprint(file);
    const next = structuredClone(this.state);
    next.carts = next.carts || [];
    let record = next.carts.find((r) => r.key === key);
    const story = record ? record.kind === 'story' : /^\s*\{\s*"format"\s*:\s*"owl-story"/.test(head(file));
    const data = (record && record.data) || {};
    // A story written here and ejected comes back into the game, so that it can be written on.
    let back = false;
    let one;
    if (story) {
      const { game, art } = gameIn(file);
      one = next.stories.find((s) => s.cart === key);
      if (!one) {
        if (next.stories.length >= Story.MAX_GAMES) throw new Error(`There is room for ${Story.MAX_GAMES} games. Delete one first.`);
        back = !!data.own;
        one = build(this.placeArt(game, art, key), record && record.data, next.cards);
        if (!back) one.cart = key;
        next.stories.push(one);
      }
    } else {
      const parsed = VnStory.parse(await storyText(file));
      one = next.vns.find((v) => v.cart === key);
      if (!one) {
        back = !!data.made;
        const id = data.id || crypto.randomUUID();
        core.addVn(next, id, data.name || parsed.name);
        one = next.vns[next.vns.length - 1];
        Object.assign(one, { saves: data.saves || {}, ...(data.names && { names: data.names }), ...(!back && { cart: key }) });
        if (back) this.writeVnFile(id, { ...parsed, made: true });
      }
    }
    const kind = story ? 'story' : 'vn';
    const title = story ? one.title : one.name;
    if (back) {
      next.carts = next.carts.filter((r) => r.key !== key);
    } else {
      if (!record) next.carts.push((record = { key, kind, title }));
      record.in = true;
      delete record.data;
    }
    this.setCartPath(key, back ? null : file);
    this.state = next;
    this.write();
    return { kind, title, id: one.id };
  },

  cartSlot(kind, id) {
    const one = (kind === 'vn' ? this.state.vns : this.state.stories).find((x) => x.id === id);
    if (!one) throw new Error(kind === 'vn' ? 'That visual novel is gone.' : 'That game is gone.');
    return one;
  },

  // Whether ejecting has to write the player a file first, as the game holds the only copy.
  ejectNeedsFile(kind, id) {
    return !this.cartSlot(kind, id).cart;
  },

  // Takes a cartridge out. An imported copy is first written to `target`, which is then its file.
  ejectCart(kind, id, target) {
    this.cartSlot(kind, id);
    const next = structuredClone(this.state);
    next.carts = next.carts || [];
    const list = kind === 'vn' ? next.vns : next.stories;
    const one = list.find((x) => x.id === id);
    let key = one.cart;
    const own = !key;
    const made = own && kind === 'vn' && this.vnMade().includes(id);
    if (own) {
      if (!target || fs.existsSync(target)) throw new Error('Choose a new file to eject to.');
      const zipped = Zip.isZipName(target);
      const temp = Safe.temp(target, zipped ? '.new.zip' : '.part');
      // Two the same would share one record of saves, so a later copy is made a line longer.
      const taken = () => next.carts.some((r) => r.key === fingerprint(temp));
      let extra = '';
      if (kind === 'vn') {
        if (fs.statSync(this.vnFile(id)).size > MAX_PAGE) throw new Error('This visual novel is too large to be inserted again, so it stays in the game.');
        do {
          Zip.asChosen(temp, 'visual-novel.json', (file) => {
            fs.copyFileSync(this.vnFile(id), file);
            if (extra) fs.appendFileSync(file, extra);
          });
          extra += '\n';
        } while (taken());
        const back = zipped ? Zip.readZip(temp, Zip.inside(temp), MAX_PAGE).toString('utf8') : fs.readFileSync(temp, 'utf8');
        VnStory.parse(back);
        if (back.trimEnd() !== fs.readFileSync(this.vnFile(id), 'utf8').trimEnd()) throw new Error('The file did not read back the same. Nothing was removed.');
      } else {
        // A picture the game holds the only copy of goes into the file. One in the player's own
        // folder stays where it is and is not copied.
        const art = {};
        for (const name of new Set(one.tiles.filter((t) => t && t.art).map((t) => t.art))) {
          const held = path.join(this.artDir, name);
          if (fs.existsSync(held)) art[name] = fs.readFileSync(held).toString('base64');
        }
        const { title, done, start, maps } = one;
        // No cards go into the file: who was cast is kept in the game.
        const tiles = one.tiles.map((t) => {
          if (!t) return null;
          const { cardId, foes, art: picture, ...tile } = t;
          return { ...tile, ...(picture && (Object.hasOwn(art, picture) ? { art: picture } : { wantsPicture: true })), ...(foes && { foes: foes.map(({ cardId: drop, ...foe }) => foe) }) };
        });
        const roles = Object.fromEntries(Object.entries(one.roles).map(([k, { cardId, called, ...role }]) => [k, role]));
        const text = JSON.stringify({ format: 'owl-story', version: 1, game: { title, done, start, maps, tiles, roles }, art });
        do {
          Zip.asChosen(temp, 'game.owlstory', (file) => fs.writeFileSync(file, text + extra));
          extra += '\n';
        } while (taken());
        const back = gameIn(temp).art;
        if (Object.keys(art).some((name) => back[name] !== art[name])) throw new Error('The file did not read back the same. Nothing was removed.');
      }
      fs.renameSync(temp, target);
      Safe.flush(target); // on the disk before the game lets go of its own copy
      key = fingerprint(target);
    }
    next.carts = next.carts.filter((r) => r.key !== key);
    const data = kind === 'vn' ? { id, name: one.name, saves: one.saves, names: one.names, ...(made && { made }) } : { ...keep(one, this.links), ...(own && { own }) };
    next.carts.push({ key, kind, title: kind === 'vn' ? one.name : one.title, data });
    list.splice(list.indexOf(one), 1);
    this.setCartPath(key, null);
    this.state = next;
    this.write();
    if (kind === 'vn') this.removeUnusedVns();
    else this.removeUnusedArt(); // our own copies, now in the file
    this.clearEjected();
    return this.state;
  },

  // Eject means eject: nothing read or unpacked from the cartridge stays behind.
  clearEjected() {
    this.cartText = null;
    this.cartArt = null;
    this.held = null;
    Safe.dropScratch(path.join(this.dir, 'vn-cache'));
    this.write(); // once more, so that the spare copy of the save no longer holds it either
  },

  // Throws away what was kept for a cartridge. Its file is not touched.
  forgetCart(key) {
    const next = structuredClone(this.state);
    next.carts = (next.carts || []).filter((r) => r.key !== key);
    next.stories = next.stories.filter((s) => s.cart !== key);
    next.vns = next.vns.filter((v) => v.cart !== key);
    this.setCartPath(key, null);
    this.state = next;
    this.write();
    this.clearEjected();
    return this.state;
  },

  // [visual novel]
  // Sharing must know every character picture, so each cartridge that is in is read first: one
  // at a time, keeping only those pictures. The one being shared keeps its whole story.
  async shareLoad(id) {
    this.cartText = null;
    if (!this.cartArt) this.cartArt = new Map();
    for (const slot of this.state.vns.filter((v) => v.cart)) {
      if (slot.id !== id && this.cartArt.has(slot.cart)) continue;
      try {
        const text = await storyText(this.cartFile(slot.cart));
        const story = VnStory.parse(text);
        this.cartArt.set(slot.cart, Object.values(story.chars).flatMap((c) => Object.values(c.sprites).map((image) => story.images[image].src)));
        if (slot.id === id) this.cartText = { id, text };
      } catch (error) {
        if (slot.id === id) throw error;
      }
    }
  },

  // A novel in the slot is read from its file just before it is needed, and let go after.
  async vnLoad(id) {
    this.cartText = null;
    const slot = this.state.vns.find((v) => v.id === id);
    if (slot && slot.cart) this.cartText = { id, text: await storyText(this.cartFile(slot.cart)) };
  },
  // [/visual novel]
};

// What a story in a cartridge can still do: be played and cast, not rewritten.
const PLAYING = ['storyPlay', 'storyStep', 'storyFlee', 'storyFight', 'storyHeroAdd', 'storyHeroRemove', 'storyBringParty', 'storyCast', 'storyName', 'storyAutoCast'];

module.exports = { methods, PLAYING };
