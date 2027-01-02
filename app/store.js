// The save file and the card pictures, all inside one folder on this computer.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../src/core');
const Story = require('../src/story');
const VnStory = require('../src/vnstory');
const VnEdit = require('../src/vnedit');
const Names = require('../src/names');
const VnShare = require('../src/vnshare');
const { storyText, storyTextNow, MAX_PAGE } = require('./vnimport');
const Carts = require('./carts');
const Zip = require('./zip');
const Safe = require('./safe-delete');

const MAX_ART_BYTES = 20 * 1024 * 1024;
const MAX_GAME_BYTES = 300 * 1024 * 1024;
// One line of a card file holds one card, so this is room for its largest picture.
const MAX_CARD_LINE = 30 * 1024 * 1024;
// Story games stop being taken in once the save would pass this: every change writes the
// whole save, and beyond it that takes gigabytes of memory.
const MAX_SAVE_BYTES = 400 * 1024 * 1024;
// One value of a backup: the save, or a visual novel written out as text (at most twice its
// size). Above the limit on the save, so that whatever is backed up can be restored.
const MAX_BACKUP_VALUE = 500 * 1024 * 1024;
// Lists and entries in one backup, which take far more memory than their bytes.
const MAX_BACKUP_ITEMS = 20e6;
// How far below a picked picture the others are looked for.
const SEARCH_DEPTH = 4;
const SEARCH_ENTRIES = 5000;
const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`;

// The values in a backup, one at a time: with its pictures the whole file can be larger
// than any one string may be. Gives [key, name, value]; name is set inside art and vns.
function* backupValues(source) {
  const file = fs.openSync(source, 'r');
  try {
    const piece = Buffer.alloc(1 << 20);
    let got = 0, at = 0, items = 0;
    const bad = () => new Error('That is not a backup from this game.');
    const more = () => {
      got = fs.readSync(file, piece);
      at = 0;
      return got > 0;
    };
    // The next byte that is not a space, left where it is.
    const next = () => {
      for (;;) {
        for (; at < got; at++) {
          const c = piece[at];
          if (c !== 32 && c !== 10 && c !== 13 && c !== 9) return c;
        }
        if (!more()) return -1;
      }
    };
    const take = (c) => {
      if (next() !== c) return false;
      at++;
      return true;
    };
    const value = () => {
      if (next() < 0) throw bad();
      const held = [];
      let from = at, size = 0, depth = 0, quoted = false, slashes = 0;
      // Refused while it is being read, so a file that is one endless value is never held whole.
      const keep = () => {
        size += at - from;
        if (size > MAX_BACKUP_VALUE) throw bad();
        held.push(Buffer.from(piece.subarray(from, at)));
      };
      for (;;) {
        if (at >= got) {
          keep();
          if (!more()) throw bad();
          from = 0;
        }
        if (quoted) {
          // Jump to the next quote; it ends the text unless backslashes escape it.
          let end = piece.indexOf(34, at);
          if (end < 0 || end >= got) end = got;
          let n = 0;
          while (end - 1 - n >= at && piece[end - 1 - n] === 92) n++;
          if (n === end - at) n += slashes;
          if (end === got) {
            slashes = n;
            at = got;
            continue;
          }
          at = end + 1;
          slashes = 0;
          if (n % 2 === 0) {
            quoted = false;
            if (!depth) break;
          }
          continue;
        }
        const c = piece[at];
        if ((c === 44 || c === 123 || c === 91) && ++items > MAX_BACKUP_ITEMS) throw bad();
        if (c === 34) quoted = true;
        else if (c === 123 || c === 91) depth++;
        else if (c === 125 || c === 93) {
          if (!depth) break;
          if (!--depth) {
            at++;
            break;
          }
        } else if (!depth && (c === 44 || c <= 32)) break;
        at++;
      }
      keep();
      const bytes = Buffer.concat(held);
      held.length = 0; // a large save is not kept twice while it is read
      // A picture is one long text with nothing escaped in it.
      if (bytes[0] === 34 && bytes.indexOf(92) < 0 && bytes.indexOf(34, 1) === bytes.length - 1) return bytes.toString('utf8', 1, bytes.length - 1);
      return JSON.parse(bytes.toString('utf8'));
    };
    // The names in an object whose opening brace is taken; the caller reads each value.
    function* names() {
      if (take(125)) return;
      do {
        const name = value();
        if (typeof name !== 'string' || !take(58) || ++items > MAX_BACKUP_ITEMS) throw bad();
        yield name;
      } while (take(44));
      if (!take(125)) throw bad();
    }
    if (!take(123)) throw bad();
    for (const key of names()) {
      if ((key === 'art' || key === 'vns') && take(123)) {
        for (const name of names()) yield [key, name, value()];
      } else yield [key, null, value()];
    }
    if (next() !== -1) throw bad();
  } finally {
    fs.closeSync(file);
  }
}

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

const usual = (a) => a.replace(/\\/g, '/');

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
    this.linksFile = path.join(dir, 'art-links.json');
    this.links = this.loadLinks();
    // Left over only if the game stopped while a novel was being played.
    Safe.seed(dir);
    Safe.dropScratch(path.join(dir, 'vn-cache'));
    this.state = this.hydrate(this.load());
  }

  // A picture picked from the player's files is not copied in: the save holds a name, and this
  // list says where the file is. It is kept apart from the save, and is never read from or
  // written into a backup or anything shared, so no file from elsewhere can name a path.
  loadLinks() {
    const links = {};
    try {
      for (const [name, link] of Object.entries(JSON.parse(fs.readFileSync(this.linksFile, 'utf8')))) {
        if (core.ART_NAME.test(name) && link && typeof link.path === 'string' && Number.isInteger(link.size)) links[name] = link;
      }
    } catch {
      // No list yet, or one that cannot be read: those pictures can be found again.
    }
    return links;
  }

  writeLinks() {
    Safe.write(this.dir, 'art-links.json', JSON.stringify(this.links));
  }

  // The size and kind of a picture where it lies, or null if it is not a picture that can be used.
  look(file) {
    try {
      const size = fs.statSync(file).size;
      if (size > MAX_ART_BYTES) return null;
      const head = Buffer.alloc(16);
      const fd = fs.openSync(file, 'r');
      try {
        const got = fs.readSync(fd, head, 0, 16, 0);
        const type = imageType(head.subarray(0, got));
        return type ? { size, type } : null;
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return null;
    }
  }

  linkArt(file) {
    const seen = this.look(file);
    if (!seen) {
      if (fs.existsSync(file) && fs.statSync(file).size > MAX_ART_BYTES) throw new Error('That picture is over 20 MB.');
      throw new Error('Use a PNG, JPG, GIF or WebP picture.');
    }
    // A picture from a profile's own art folder goes when its card does, so it is copied.
    const inside = usual(file).startsWith(`${usual(this.artDir)}/`) || /\/profiles\/[0-9a-f-]{36}\/art\/[^/]+$/.test(usual(file));
    if (inside) return this.addArt(fs.readFileSync(file));
    const name = `${crypto.randomUUID()}.${seen.type}`;
    this.links[name] = { path: file, size: seen.size };
    this.writeLinks();
    return name;
  }

  // Forgets a picture just taken in. Only a copy of our own is removed, never the player's file.
  dropArt(name) {
    Safe.remove(this.dir, (one) => one === `art/${name}`);
    if (this.links[name]) {
      delete this.links[name];
      this.writeLinks();
    }
  }

  // Where each picture with no copy here is: its file, or '' if that has moved or gone.
  artPlaces() {
    const places = {};
    for (const name of core.artNames(this.state)) {
      if (!this.links[name] || fs.existsSync(path.join(this.artDir, name))) continue;
      places[name] = this.look(this.links[name].path) ? this.links[name].path : '';
    }
    return places;
  }

  // The file names of the pictures that are not where they were.
  missingArt() {
    const places = this.artPlaces();
    return Object.keys(places).filter((name) => !places[name]).map((name) => path.basename(usual(this.links[name].path)));
  }

  // The player points at one missing picture; the others that moved with it are found too.
  findArt(picked) {
    const places = this.artPlaces();
    const lost = Object.keys(places).filter((name) => !places[name]);
    const seen = this.look(picked);
    const base = (p) => p.slice(usual(p).lastIndexOf('/') + 1);
    const sameName = lost.filter((n) => base(this.links[n].path) === base(picked));
    const sameSize = lost.filter((n) => seen && this.links[n].size === seen.size);
    const first = sameName.find((n) => sameSize.includes(n)) || sameName[0] || (sameSize.length === 1 ? sameSize[0] : null);
    if (!seen || !first) throw new Error('That is not one of the missing pictures.');
    const was = this.links[first].path.slice(0, -base(this.links[first].path).length);
    const now = picked.slice(0, -base(picked).length);
    this.links[first] = { path: picked, size: seen.size };
    let found = 1;
    for (const name of lost) {
      if (name === first) continue;
      const old = this.links[name].path;
      const tries = [...(old.startsWith(was) ? [now + old.slice(was.length)] : []), now + base(old)];
      const to = tries.find((p) => (this.look(p) || {}).size === this.links[name].size);
      if (!to) continue;
      this.links[name] = { path: to, size: this.links[name].size };
      found += 1;
    }
    // Then the folders inside the one that was picked from.
    const still = new Map(lost.filter((name) => name !== first && !this.look(this.links[name].path))
      .map((name) => [name, base(this.links[name].path)]));
    let seenEntries = 0;
    const folders = [[now, 0]];
    while (folders.length && still.size && seenEntries < SEARCH_ENTRIES) {
      const [folder, depth] = folders.shift();
      let names;
      try {
        names = fs.readdirSync(folder);
      } catch {
        continue; // a folder that may not be read
      }
      for (const entry of names.slice(0, SEARCH_ENTRIES - seenEntries)) {
        seenEntries += 1;
        const at = path.join(folder, entry); // one kind of slash, on every system
        let kind;
        try {
          kind = fs.lstatSync(at); // a link is neither, so it is never followed
        } catch {
          continue;
        }
        if (kind.isDirectory()) {
          if (depth < SEARCH_DEPTH && !entry.startsWith('.')) folders.push([`${at}/`, depth + 1]);
        } else if (kind.isFile()) {
          for (const [name, wanted] of still) {
            if (wanted !== entry || (this.look(at) || {}).size !== this.links[name].size) continue;
            this.links[name] = { path: at, size: this.links[name].size };
            still.delete(name);
            found += 1;
          }
        }
      }
    }
    this.writeLinks();
    return { found, left: lost.length - found };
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
        Safe.record(this.dir, [path.basename(aside)]);
        this.notice = `A save file could not be read and was moved to ${aside}.`;
      }
    }
    return core.emptyState();
  }

  write() {
    const text = JSON.stringify(this.slim());
    if (fs.existsSync(this.file)) Safe.write(this.dir, 'save.json.bak', fs.readFileSync(this.file));
    Safe.write(this.dir, 'save.json', text);
  }

  addArt(bytes) {
    const data = Buffer.from(bytes);
    const type = imageType(data);
    if (!type) throw new Error('Use a PNG, JPG, GIF or WebP picture.');
    if (data.length > MAX_ART_BYTES) throw new Error('That picture is over 20 MB.');
    const name = `${crypto.randomUUID()}.${type}`;
    fs.writeFileSync(path.join(this.artDir, name), data);
    Safe.record(this.dir, [`art/${name}`]);
    return name;
  }

  // The pictures a cartridge carries, laid out under names that belong to that file. A tile
  // whose picture is not in the file only says that it had one.
  placeArt(game, art, key) {
    const named = new Map();
    const place = (old) => {
      if (!named.has(old)) {
        const data = Buffer.from(String(Object.hasOwn(art, old) ? art[old] : ''), 'base64');
        const type = data.length <= MAX_ART_BYTES && imageType(data);
        const name = type ? `c-${key}-${named.size}.${type}` : '';
        if (name && !fs.existsSync(path.join(this.artDir, name))) Safe.write(this.dir, `art/${name}`, data);
        named.set(old, name);
      }
      return named.get(old);
    };
    const tiles = game.tiles.map((tile) => {
      if (!tile || !tile.art) return tile;
      const { art: old, ...rest } = tile;
      const name = place(String(old));
      return name ? { ...rest, art: name } : { ...rest, wantsPicture: true };
    });
    return { ...game, tiles };
  }

  // The file a picture is read from: our copy if there is one, else where the player keeps it.
  artPath(name) {
    if (!core.ART_NAME.test(name)) return null;
    const own = path.join(this.artDir, name);
    const link = this.links[name];
    return !fs.existsSync(own) && link && this.look(link.path) ? link.path : own;
  }

  removeUnusedArt() {
    const used = new Set(core.artNames(this.state));
    Safe.remove(this.dir, (name) => name.startsWith('art/') && !used.has(name.slice(4)));
  }

  // [visual novel]
  vnFile(id) {
    return path.join(this.vnDir, `${id}.json`);
  }

  removeUnusedVns() {
    const used = new Set(this.state.vns.flatMap((v) => [`${v.id}.json`, `${v.id}.json.bak`]));
    Safe.remove(this.dir, (name) => name.startsWith('vn/') && !used.has(name.slice(3)));
  }

  // The story of one slot as it is on disk, checked again on the way out.
  vnFileStory(id) {
    const slot = this.state.vns.find((v) => v.id === id);
    if (!slot) throw new Error('That visual novel is gone.');
    if (slot.cart) {
      // Read ahead of time where the screen could; otherwise read from its file now.
      const text = this.cartText && this.cartText.id === id ? this.cartText.text : storyTextNow(this.cartFile(slot.cart));
      if (text === null) throw new Error('The file for this cartridge has moved or changed. Insert it again.');
      return VnStory.parse(text);
    }
    try {
      return VnStory.parse(fs.readFileSync(this.vnFile(id), 'utf8'));
    } catch (error) {
      // A story being written keeps the copy from before its last change.
      if (!fs.existsSync(`${this.vnFile(id)}.bak`)) throw error;
      return VnStory.parse(fs.readFileSync(`${this.vnFile(id)}.bak`, 'utf8'));
    }
  }

  // Written to one side first, so that a story is never left half written. "made" comes
  // early in the file: that is how the list knows which novels were written here.
  writeVnFile(id, story) {
    const { made, ...rest } = story;
    const file = this.vnFile(id);
    const data = Buffer.from(JSON.stringify({ app: 'sudo-make-vn', kind: 'vn', v: 1, ...(made && { made }), ...rest }));
    // No larger than can be imported again. One already over may still be made smaller.
    if (data.length > MAX_PAGE && !(fs.existsSync(file) && data.length < fs.statSync(file).size)) {
      throw new Error(`This visual novel would be over ${mb(MAX_PAGE)}, the most that can be kept. Use fewer or smaller pictures and sounds.`);
    }
    if (fs.existsSync(file)) Safe.write(this.dir, `vn/${id}.json.bak`, fs.readFileSync(file));
    Safe.write(this.dir, `vn/${id}.json`, data);
  }

  // The novels written here, which are the ones that can be opened in the editor.
  vnMade() {
    return this.state.vns.map((v) => v.id).filter((id) => {
      if (!fs.existsSync(this.vnFile(id))) return false;
      const head = Buffer.alloc(64);
      const fd = fs.openSync(this.vnFile(id), 'r');
      try {
        fs.readSync(fd, head, 0, 64, 0);
      } finally {
        fs.closeSync(fd);
      }
      return head.toString('latin1').includes('"v":1,"made":true');
    });
  }

  vnNew(title) {
    const story = VnEdit.blank(title);
    const next = structuredClone(this.state);
    const id = crypto.randomUUID();
    core.addVn(next, id, story.name);
    this.writeVnFile(id, story);
    this.state = next;
    this.write();
    return id;
  }

  // The story as the editor draws it.
  vnOutline(id) {
    return VnEdit.outline(this.editing(id));
  }

  // The story being edited is kept in memory, as its pictures make it slow to read.
  editing(id) {
    if (!this.state.vns.some((v) => v.id === id)) throw new Error('That visual novel is gone.');
    if (!this.held || this.held.id !== id) {
      const story = this.vnFileStory(id);
      if (!story.made) throw new Error('Only a story written here can be edited.');
      this.held = { id, story };
    }
    return this.held.story;
  }

  // One change in the editor, saved at once. `args.bytes` is a picture file, and
  // `args.cardId` a card whose name (and age) a new character takes.
  vnEdit(id, action, args = {}) {
    const story = this.editing(id);
    this.held = null; // read again if anything below fails
    const { bytes, cardId, ...given } = args;
    if (bytes) {
      const data = Buffer.from(bytes);
      const type = imageType(data);
      if (!type) throw new Error('Use a PNG, JPG, GIF or WebP picture.');
      given.picture = `data:image/${type === 'jpg' ? 'jpeg' : type};base64,${data.toString('base64')}`;
    }
    if (cardId) {
      const card = this.state.cards.find((c) => c.id === cardId);
      if (!card) throw new Error('That card is gone.');
      Object.assign(given, { name: card.name, age: card.age });
    }
    const result = VnEdit.apply(story, action, given);
    this.writeVnFile(id, story);
    this.held = { id, story };
    const slot = this.state.vns.find((v) => v.id === id);
    if (action === 'title' && slot.name !== story.name) this.act('vnRename', { id, name: story.name });
    return result;
  }

  // The story to play: with the names this player gave its placeholders.
  vnStory(id) {
    const story = this.vnFileStory(id);
    const left = Object.entries(story.chars).filter(([, c]) => /^\[Unknown character \d+\]$/.test(c.name) && !Object.keys(c.sprites).length);
    Names.novelWords(story, Names.filler(this.state.vns.find((v) => v.id === id).names));
    for (const [key, c] of left) {
      const card = this.state.cards.find((one) => one.name === c.name && one.art && Story.fits({ age: c.age }, one));
      const file = card && this.artPath(card.art);
      if (!file || !fs.existsSync(file)) continue;
      const type = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.gif': 'gif', '.webp': 'webp' }[path.extname(file).toLowerCase()];
      if (!type) continue;
      story.images[`card_${key}`.slice(0, 24)] = { name: c.name, src: `data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`, thumb: '', video: false };
      c.sprites = { main: `card_${key}`.slice(0, 24) };
    }
    return story;
  }

  // The placeholders in a story, and what this player has called each.
  vnSlots(id) {
    const story = this.vnFileStory(id);
    const { names } = this.state.vns.find((v) => v.id === id);
    // A line of each one's, or failing that one that speaks of them, to tell them apart by.
    const said = [], all = [];
    for (const step of story.scenes.flatMap((scene) => scene.steps)) {
      if (step.t === 'say') said.push({ who: (story.chars[step.who] || {}).name, text: step.text });
    }
    Names.novelWords(structuredClone(story), (text) => (all.push(text), text));
    return Names.numbers(story, Names.novelWords).map((n) => {
      const tag = Names.label(n);
      // A role with an age takes only a card on the same side of 18, as in a story game.
      const aged = Object.values(story.chars).find((c) => c.name === tag && c.age !== undefined);
      const role = aged && { age: aged.age, cards: this.state.cards.filter((c) => Story.fits({ age: aged.age }, c)).map((c) => c.id) };
      const line = (said.find((s) => s.who === tag) || {}).text || all.find((t) => t.includes(tag) && t !== tag) || '';
      return { n, name: (names && names[n]) || '', line: line.slice(0, 100), ...role };
    });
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
    if (held && held.cart) throw new Error('Eject this cartridge and insert the newer file.');
    const id = held ? held.id : crypto.randomUUID();
    if (!held) core.addVn(next, id, story.name);
    this.writeVnFile(id, story);
    this.held = null;
    this.state = next;
    this.write();
    return held ? held.name : story.name;
  }

  // A novel as it is shared: no character pictures or voices, and every name we know of, and any
  // the exporter adds, becomes a placeholder. The names this player gave placeholders are not in
  // the file at all. An added "keep:..." is a picture or sound the exporter ticked.
  shareVn(id, added = []) {
    const story = this.vnFileStory(id);
    const taken = Names.numbers(story, Names.novelWords);
    const ticked = (name) => String(name).startsWith('keep:');
    const who = [...Object.values(story.chars), ...this.state.cards].map(({ name }) => ({ name }))
      .concat(added.filter((name) => !ticked(name)).slice(0, 50).map((name) => ({ name, added: true })));
    const keep = new Set(added.filter(ticked).map((name) => name.slice(5)));
    const media = VnShare.strip(story, keep, who.map((one) => Names.tidy(one.name)), this.characterArt());
    const names = Names.replacer(who, Math.max(0, ...taken) + 1);
    Names.variables(story, names.scrub);
    Names.novelWords(story, names.scrub, names.whole);
    return { story, title: story.name, rows: names.rows(), media };
  }

  // Every picture that is of a card, or of a character in any of this player's novels.
  characterArt() {
    const art = [];
    for (const card of this.state.cards) {
      const file = card.art && this.artPath(card.art);
      if (file && fs.existsSync(file)) art.push(fs.readFileSync(file).toString('base64'));
    }
    for (const { id, cart } of this.state.vns) {
      if (cart && this.cartArt && this.cartArt.has(cart)) {
        art.push(...this.cartArt.get(cart));
        continue;
      }
      let story;
      try {
        story = this.vnFileStory(id);
      } catch {
        continue; // a novel that cannot be read has no characters to match
      }
      for (const c of Object.values(story.chars)) for (const image of Object.values(c.sprites)) art.push(story.images[image].src);
    }
    return art;
  }

  exportVn(id, target, added) {
    Safe.unused(target);
    // A shared copy is played, not edited: its names are placeholders until cast.
    const { story: { made, ...story } } = this.shareVn(id, added);
    const data = Buffer.from(JSON.stringify({ app: 'sudo-make-vn', kind: 'vn', v: 1, ...story }));
    if (data.length > MAX_PAGE) throw new Error(`The copy would be over ${mb(MAX_PAGE)} and could not be imported. Untick some pictures or sounds.`);
    fs.writeFileSync(target, data);
  }

  // [/visual novel]
  // The date on this computer's clock, which decides the trader's deals.
  today() {
    const d = new Date(this.now());
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  // Applies one change to a copy, so a refused change leaves the game as it was.
  act(action, args = {}) {
    // Going back to the screen already written down is not worth writing the save again.
    if (action === 'setPlace') {
      const now = { ...this.state, place: this.state.place };
      core.setPlace(now, args.view, args.viewing);
      const was = this.state.place;
      if (was && now.place.view === was.view && now.place.viewing === was.viewing) {
        this.result = '';
        return this.state;
      }
    }
    // Deleting a cartridge also drops what was kept for it; nothing else may rewrite its story.
    let gone = null;
    if (action.startsWith('story') && action !== 'storyNew') {
      const story = this.state.stories.find((s) => s.id === args.id);
      if (story && story.cart) {
        if (action === 'storyDelete') gone = story.cart;
        else if (!Carts.PLAYING.includes(action)) throw new Error('This story is on a cartridge: it can be played, not changed.');
      }
    } else if (action === 'vnDelete') gone = (this.state.vns.find((v) => v.id === args.id) || {}).cart;
    if (gone) {
      this.result = '';
      return this.forgetCart(gone);
    }
    const next = structuredClone(this.state);
    const newId = () => crypto.randomUUID();
    let result = '';
    if (action === 'saveCard') {
      const art = args.picked ? this.linkArt(args.picked) : args.bytes ? this.addArt(args.bytes) : args.card.art;
      try {
        core.saveCard(next, { ...args.card, art }, newId, this.now());
      } catch (error) {
        if (args.picked || args.bytes) this.dropArt(art);
        throw error;
      }
    } else if (action === 'storyArt') {
      const art = args.picked ? this.linkArt(args.picked) : this.addArt(args.bytes);
      try {
        core.storyAction(next, 'storyEdit', { id: args.id, index: args.index, changes: { art } }, newId);
      } catch (error) {
        this.dropArt(art);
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

  // A story game as it is shared: the script, with names turned into placeholders, and no
  // pictures or characters.
  shareStory(id, added = []) {
    const { who, ...game } = core.exportStory(this.state, id);
    const first = Math.max(0, ...Object.keys(game.roles).map((key) => Number(key.slice(1)))) + 1;
    const names = Names.replacer([...who, ...this.state.cards.map(({ name }) => ({ name })), ...added.slice(0, 50).map((name) => ({ name, added: true }))], first);
    Names.gameWords(game, names.scrub);
    // Someone who is only talked about gets a role too, so the new owner can cast them.
    for (const person of names.people) {
      if (person.count && person.n >= first) {
        const card = this.state.cards.find((c) => Names.tidy(c.name).toLowerCase() === person.name.toLowerCase());
        game.roles[`r${person.n}`] = Story.traits(card);
      }
    }
    Names.genders(game.roles, names.scrub);
    return { game, title: game.title, rows: names.rows() };
  }

  // One file holding a single game's script, to hand to someone. The empty list of pictures
  // keeps the file readable by earlier copies of the game.
  exportStory(id, target, added) {
    Safe.unused(target);
    const { game } = this.shareStory(id, added);
    fs.writeFileSync(target, JSON.stringify({ format: 'owl-story', version: 1, game, art: {} }));
  }

  // What an export would replace, for the exporter to look over first.
  sharePreview(kind, id, added) {
    const { title, rows, media = [] } = kind === 'vn' ? this.shareVn(id, added) : this.shareStory(id, added);
    return { title, rows, media };
  }

  // The file may come from anyone: every picture is checked, and saved under a
  // new name so that it can never replace one already here.
  importStory(source) {
    const refuse = () => new Error('That is not a game from here.');
    if (fs.statSync(source).size > MAX_GAME_BYTES) throw new Error('That file is too big.');
    // Asked before anything is read, as a save near the limit is slow even to copy.
    const held = fs.existsSync(this.file) ? fs.statSync(this.file).size : 0;
    if (held + fs.statSync(source).size > MAX_SAVE_BYTES) {
      throw new Error(`There is not room for this game: the save would be over ${mb(MAX_SAVE_BYTES)}. Delete a story game first.`);
    }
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
      const dropped = new Set(renamed.values());
      Safe.remove(this.dir, (name) => name.startsWith('art/') && dropped.has(name.slice(4)));
      throw error;
    }
  }

  // One file of cards and their pictures, without the rest of the game. `ids`
  // picks some of them; left out, every card goes. Answers with how many went.
  exportCards(target, ids) {
    Safe.unused(target);
    return Zip.asChosen(target, 'cards.owlcards', (file) => this.exportCardsTo(file, ids));
  }

  exportCardsTo(target, ids) {
    const wanted = ids ? new Set(ids) : null;
    const cards = this.state.cards.filter((c) => !wanted || wanted.has(c.id));
    if (!cards.length) throw new Error('There are no cards to export.');
    // Written beside the target first, so a failure leaves no half a file.
    const temp = Safe.temp(target, '.part');
    try {
      fs.writeFileSync(temp, `${JSON.stringify({ format: 'owl-cards', version: 1, count: cards.length })}\n`);
      for (const { minted, folder, ...card } of cards) {
        const file = this.artPath(card.art);
        if (!file || !fs.existsSync(file)) throw new Error(`The picture for ${card.name} is missing.`);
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
      Safe.remove(this.dir, (name) => name.startsWith('art/') && written.includes(name.slice(4)));
      throw error;
    }
    return { added, skipped: seen - added };
  }

  // One file holding the save and every picture. Written a picture at a time, so that a
  // large collection does not have to fit in memory, or in one string.
  backup(target, safety = false, extra = null) {
    // The copy kept before a restore is the game's own, and is replaced each time.
    if (!safety) Safe.unused(target);
    return Zip.asChosen(target, 'backup.json', (file) => this.backupTo(file, safety, extra));
  }

  backupTo(target, safety, extra) {
    // Only a save from an older copy can be this large. The copy kept before a restore is
    // still made, as it holds what is about to be replaced.
    if (!safety && fs.existsSync(this.file) && fs.statSync(this.file).size > MAX_BACKUP_VALUE) {
      throw new Error(`The save is over ${mb(MAX_BACKUP_VALUE)}, too large for a backup that could be restored. Delete a story game first.`);
    }
    const temp = Safe.temp(target, '.tmp');
    try {
      fs.writeFileSync(temp, `{"state":${JSON.stringify(this.slim())},"art":{`);
      let comma = '';
      const add = (name, text) => {
        fs.appendFileSync(temp, `${comma}${JSON.stringify(name)}:`);
        fs.appendFileSync(temp, JSON.stringify(text));
        comma = ',';
      };
      const missing = [];
      for (const name of new Set(core.artNames(this.state))) {
        const file = this.artPath(name);
        if (file && fs.existsSync(file)) add(name, fs.readFileSync(file).toString('base64'));
        else if (this.links[name]) missing.push(name);
      }
      fs.appendFileSync(temp, '},"vns":{');
      comma = '';
      for (const { id, name } of this.state.vns) {
        if (!safety && fs.existsSync(this.vnFile(id)) && fs.statSync(this.vnFile(id)).size > MAX_BACKUP_VALUE / 2) {
          throw new Error(`The visual novel ${name} is too large for a backup that could be restored. Make it smaller or delete it first.`);
        }
        if (fs.existsSync(this.vnFile(id))) add(id, fs.readFileSync(this.vnFile(id), 'utf8'));
      }
      // Noted, so that a backup made while a picture was away can still be restored.
      const more = { ...(missing.length && { missing }), ...extra };
      fs.appendFileSync(temp, `}${Object.entries(more).map(([k, v]) => `,"${k}":${JSON.stringify(v)}`).join('')}}`);
      fs.renameSync(temp, target);
      return missing.map((name) => (this.state.cards.find((c) => c.art === name) || { name: 'a story card' }).name);
    } catch (error) {
      fs.rmSync(temp, { force: true });
      throw error;
    }
  }

  // Backups and card files may be picked as zips; they are unpacked to one side first.
  async fromZip(source, then) {
    if (!Zip.inside(source)) return then(source);
    const plain = Safe.temp(path.join(this.dir, 'unzip'), '.tmp');
    try {
      await Zip.unzip(source, plain);
      return then(plain);
    } finally {
      fs.rmSync(plain, { force: true });
    }
  }

  restore(source) {
    // Everything is unpacked to one side and checked before anything here is touched.
    const stage = path.join(this.dir, 'restore-tmp');
    Safe.dropScratch(stage);
    fs.mkdirSync(stage, { recursive: true });
    try {
      let saved, count = 0;
      const staged = { art: new Map(), vns: new Map() };
      let away = new Set();
      for (const [key, name, value] of backupValues(source)) {
        if (key === 'state') saved = value;
        if (key === 'missing' && Array.isArray(value)) away = new Set(value);
        if (name === null || !staged[key]) continue;
        const bytes = key === 'art' ? Buffer.from(String(value || ''), 'base64') : null;
        if (bytes ? !imageType(bytes) : typeof value !== 'string') {
          staged[key].delete(name);
          continue;
        }
        // The player's own file is still there and the same: no copy of it is made.
        const linked = key === 'art' && this.links[name] && this.artPath(name) === this.links[name].path;
        if (linked && fs.readFileSync(this.links[name].path).toString('base64') === value) {
          staged.art.set(name, null);
          continue;
        }
        const file = Safe.keepScratch(stage, String(count += 1), bytes || value);
        staged[key].set(name, file);
      }
      const state = core.normalize(saved);
      const pictures = [...new Set(core.artNames(state))].filter((name) => staged.art.get(name) !== null && !(away.has(name) && !staged.art.has(name))).map((name) => {
        const card = state.cards.find((c) => c.art === name);
        if (!staged.art.has(name)) throw new Error(`The backup is missing the picture for ${card ? card.name : 'a story card'}.`);
        return [staged.art.get(name), path.join(this.artDir, name)];
      });
      const vns = state.vns.filter((v) => !v.cart).map(({ id, name }) => {
        const file = staged.vns.get(id);
        if (!file) throw new Error(`The backup is missing the visual novel ${name}.`);
        VnStory.parse(fs.readFileSync(file, 'utf8'));
        return [file, this.vnFile(id)];
      });
      // A file in the game's folders that it did not make is the player's, and stays as it is.
      const rel = (to) => `${to.startsWith(this.vnDir) ? 'vn' : 'art'}/${path.basename(to)}`;
      const moves = [...pictures, ...vns].filter(([from, to]) => {
        if (!fs.existsSync(to) || Safe.ours(this.dir, rel(to))) return true;
        if (fs.readFileSync(to).equals(fs.readFileSync(from))) return false;
        throw new Error(`A file of yours is in the way: ${to}`);
      });
      // Keep what is about to be replaced, in case the wrong file was picked.
      // Kept before a restore. One that is not the game's is left, and another name taken.
      let before = path.join(this.dir, 'before-restore.json');
      if (fs.existsSync(before) && !Safe.ours(this.dir, 'before-restore.json')) before = Safe.temp(path.join(this.dir, 'before-restore'), '.json');
      this.backup(before, true);
      Safe.record(this.dir, [path.basename(before)]);
      this.held = null;
      for (const [from, to] of moves) {
        try {
          fs.renameSync(from, to);
        } catch {
          fs.copyFileSync(from, to); // the pictures are kept on another drive
        }
      }
      Safe.record(this.dir, moves.map(([, to]) => rel(to)));
      this.state = this.hydrate(state);
      this.write();
      this.removeUnusedArt();
      this.removeUnusedVns();
      return this.state;
    } finally {
      Safe.dropScratch(stage);
    }
  }
}

Object.assign(Store.prototype, Carts.methods);

module.exports = { Store, imageType, backupValues };
