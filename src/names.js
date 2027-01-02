// Keeps people's names out of the stories that are shared. Every name becomes a placeholder,
// one number to a character, which whoever imports the story fills with a name of their own.
'use strict';

const LABEL = /\[Unknown character (\d{1,4})\]/g;
const label = (n) => `[Unknown character ${n}]`;
// Names the game or the novel maker gives when nobody has typed one.
const GENERIC = new Set(['enemy', 'character', 'narrator', 'unknown', 'unknown character', 'someone', 'nobody']);
// Names that are also everyday words. These are only replaced where they are clearly a name.
const ORDINARY = new Set(('will may june april rose hope grace faith joy summer sky star angel hunter max mark art bill amber ruby crystal dawn eve iris lily ' +
  'daisy violet sunny rain snow storm ash sage red blue gray grey white black king queen knight lord lady guard ghost wolf bear fox cat dog bat rat slime ' +
  'goblin dragon thief doctor nurse teacher captain mom dad mother father boy girl man woman chase page miles frank pat rich drew reed love melody harmony').split(' '));
const TITLES = new Set(('the a an and of de la le von van mr mrs ms mx miss sir dame dr doctor nurse officer agent sergeant sgt captain capt general major colonel detective ' +
  'professor prof teacher coach chef lord lady king queen prince princess duke duchess count baron aunt auntie uncle grandma grandpa granny mom mum dad mama papa ' +
  'brother sister father mother saint st old young little big master mistress elder').split(' '));
// Words that open a name ("Dark Knight") but are too common to hide on their own.
const COMMON = new Set(('dark light bright silver golden iron blood moon sun night shadow fire ice wild mad sweet lucky brave evil good great new last first true ' +
  'fallen lost holy high low north south east west stone river hill wood').split(' '));
// Chinese, Japanese and Korean run words together, so there a name counts wherever it appears.
const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// One spelling for matching: accents joined to their letters, and one kind of apostrophe.
const plain = (value) => String(value || '').normalize('NFC').replace(/[\u2018\u2019\u02BC\u2032]/g, "'");
const tidy = (value) => String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, 60);
const keyOf = (value) => plain(value).replace(/\s+/g, ' ').toLowerCase();
const small = (found) => found[0] !== found[0].toUpperCase();
const pattern = (value) => {
  const body = value.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&').replace(/ /g, '\\s+').replace(/'/g, "['\u2018\u2019\u02BC\u2032]");
  return JOINED.test(value) ? body : `(?<![\\p{L}\\p{M}\\p{N}])${body}(?![\\p{L}\\p{M}\\p{N}])`;
};

// `who` lists { name, n, added }: n is the number already given to that character, if any, and
// `added` marks a name the exporter asked for, which is hidden wherever it has a capital.
// Numbers for the rest start at `next` and are given only to names that are really there.
function replacer(who, next) {
  const names = new Map();
  const add = (key, entry) => {
    if (!names.has(key) && (key.length > 1 || JOINED.test(key) || entry.forced) && !GENERIC.has(key)) names.set(key, entry);
  };
  const same = new Map();
  const asked = new Set();
  for (const one of who) {
    const name = tidy(one.name);
    const key = keyOf(name);
    // A placeholder from an earlier share is nobody's name.
    if (!key || key.includes('[unknown character')) continue;
    if (one.added) asked.add(key);
    else if (!same.has(key)) same.set(key, { name, n: one.n, count: 0, kept: 0 });
    else if (!same.get(key).n) same.get(key).n = one.n;
  }
  for (const [key, person] of same) add(key, { person, strict: ORDINARY.has(key), forced: asked.has(key) });
  // The first name on its own, unless it is a title or an everyday word. Only with a capital.
  // The other words of a name are only suggested.
  const parts = new Map();
  for (const person of same.values()) {
    const words = person.name.split(' ');
    if (words.length < 2) continue;
    words.forEach((word, i) => {
      const key = keyOf(word);
      const bare = key.replace(/\.$/, '');
      if (TITLES.has(bare) || bare.length < 2) return;
      if (!i && bare.length > 2 && !ORDINARY.has(key) && !COMMON.has(key)) add(key, { person, strict: true, forced: asked.has(key) });
      else if (!names.has(key) && !parts.has(key)) parts.set(key, { person, name: word });
    });
  }
  for (const [key, part] of parts) {
    // Asked for: it is that character. Otherwise it is counted, for the exporter to decide.
    if (asked.has(key)) add(key, { person: part.person, forced: true });
    else add(key, { person: { name: part.name, count: 0, kept: 0, suggest: true }, suggest: true });
  }
  for (const key of asked) {
    if (names.has(key)) continue;
    const name = tidy(who.find((one) => one.added && keyOf(tidy(one.name)) === key).name);
    const person = { name, count: 0, kept: 0 };
    same.set(key, person);
    add(key, { person, forced: true });
  }
  const keys = [...names.keys()].sort((a, b) => b.length - a.length);
  // Placeholders come first, so that no name is found inside one.
  const find = keys.length ? new RegExp(['\\[Unknown character \\d{1,4}\\]', ...keys.map(pattern)].join('|'), 'giu') : null;

  // An everyday word with a capital only because it starts a sentence is left alone.
  const isName = (entry, found, at, text) => {
    if (JOINED.test(found)) return true;
    if (entry.forced) return !small(found);
    if (!entry.strict) return true;
    if (small(found)) return false;
    if (!ORDINARY.has(found.toLowerCase())) return true;
    const starts = /(^|[.!?…]["'”’)]*)\s*["'“‘(]*$/.test(text.slice(0, at));
    return !starts || /^[,'’!?:]/.test(text.slice(at + found.length));
  };
  const take = (entry) => {
    if (!entry.person.n) entry.person.n = next++;
    entry.person.count += 1;
    return label(entry.person.n);
  };
  const scrub = (value) => {
    const whole = String(value || '');
    if (!find) return whole;
    const text = whole.normalize('NFC');
    let changed = false;
    const out = text.replace(find, (found, at) => {
      const entry = names.get(keyOf(found));
      if (!entry) return found;
      if (entry.suggest || !isName(entry, found, at, text)) {
        if (!small(found)) entry.person.kept += 1;
        return found;
      }
      changed = true;
      return take(entry);
    });
    return changed ? out : whole;
  };
  // A field that holds a name and nothing else, so even an everyday word there is one.
  const whole = (value) => {
    const entry = names.get(keyOf(tidy(value)));
    return entry && !entry.suggest ? take(entry) : scrub(value);
  };
  // What the exporter is shown before the file is written.
  const rows = () => [...same.values(), ...[...names.values()].filter((e) => e.suggest).map((e) => e.person)]
    .filter((p) => p.count || p.kept)
    .map((p) => ({ name: p.name, as: p.count ? label(p.n) : '', count: p.count, kept: p.kept, ...(p.suggest && { suggest: true }) }));
  return { scrub, whole, rows, people: [...same.values()] };
}

// Variable names that hold a name are renamed, everywhere they are used alike.
function variables(story, change) {
  const holders = [];
  const texts = [[story.title, 'text'], [story.title, 'subtitle']];
  for (const scene of story.scenes) {
    for (const step of scene.steps) {
      if (step.v) holders.push(step);
      texts.push([step, 'text'], [step, 'prompt']);
      for (const option of step.options || []) {
        texts.push([option, 'text']);
        for (const rule of [option.set, option.if]) if (rule && rule.v) holders.push(rule);
      }
    }
  }
  const all = new Set([...Object.keys(story.vars), ...holders.map((h) => h.v)]);
  const renamed = new Map();
  for (const name of all) {
    const out = change(name);
    if (out === name) continue;
    const base = out.replace(LABEL, 'person $1').replace(/[^\w ]/g, '').slice(0, 27);
    let fresh = base;
    for (let i = 2; all.has(fresh) || [...renamed.values()].includes(fresh); i++) fresh = `${base} ${i}`;
    renamed.set(name, fresh);
  }
  if (!renamed.size) return;
  const now = (name) => (renamed.has(name) ? renamed.get(name) : name);
  story.vars = Object.fromEntries(Object.entries(story.vars).map(([name, value]) => [now(name), value]));
  for (const holder of holders) holder.v = now(holder.v);
  for (const [thing, key] of texts) {
    if (thing && thing[key]) thing[key] = thing[key].replace(/\{([A-Za-z_][\w ]*)\}/g, (all_, name) => (renamed.has(name.trim()) ? `{${renamed.get(name.trim())}}` : all_));
  }
}

// A role's gender is free text. A name in it becomes "someone": there is no room for more.
function genders(roles, change) {
  for (const role of Object.values(roles)) {
    if (!role.gender || /^(female|male|woman|man|girl|boy|non-?binary|other)$/i.test(role.gender)) continue;
    role.gender = change(role.gender).replace(LABEL, 'someone').slice(0, 30);
  }
}

// Runs `change` over every place in a story game where words are shared.
function gameWords(game, change) {
  game.title = change(game.title);
  game.maps = game.maps.map(change);
  for (const tile of game.tiles) {
    if (!tile) continue;
    for (const key of ['text', 'chest', 'locked']) if (tile[key]) tile[key] = change(tile[key]);
    if (tile.lines) tile.lines = tile.lines.map(change);
    if (tile.needs && tile.needs.item) tile.needs = { item: change(tile.needs.item) };
    for (const enemy of tile.foes || []) if (enemy.name) enemy.name = change(enemy.name);
  }
}

// The same for a visual novel. Pictures and sounds themselves are not touched.
function novelWords(story, change, whole = change) {
  const at = (thing, key) => {
    if (thing && typeof thing[key] === 'string' && thing[key]) thing[key] = change(thing[key]);
  };
  at(story, 'name');
  at(story.title, 'text');
  at(story.title, 'subtitle');
  for (const one of Object.values(story.chars)) {
    if (one.name) one.name = whole(one.name);
    // A sprite's label is also how a step asks for it, so both change alike.
    one.sprites = Object.fromEntries(Object.entries(one.sprites).map(([pose, image]) => [change(pose), image]));
  }
  for (const one of Object.values(story.images)) at(one, 'name');
  for (const one of Object.values(story.sounds)) {
    at(one, 'name');
    at(one, 'from');
  }
  for (const key of Object.keys(story.vars)) at(story.vars, key);
  for (const scene of story.scenes) {
    at(scene, 'name');
    for (const step of scene.steps) {
      for (const key of ['text', 'prompt', 'val', 'sp', 'sprite']) at(step, key);
      for (const option of step.options || []) {
        at(option, 'text');
        at(option.set, 'val');
        at(option.if, 'val');
      }
    }
  }
}

// Every placeholder's number in a story, in order.
function numbers(story, words) {
  const found = new Set();
  words(structuredClone(story), (text) => {
    for (const [, n] of String(text).matchAll(LABEL)) found.add(Number(n));
    return text;
  });
  return [...found].sort((a, b) => a - b);
}

// Puts the importer's names where the placeholders are.
const filler = (names) => (text) => text.replace(LABEL, (all, n) => (names && names[n]) || all);

module.exports = { replacer, variables, genders, gameWords, novelWords, numbers, filler, label, tidy };
