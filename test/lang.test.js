'use strict';
// The native game's language files (native/assets/lang-*.txt): well formed, no broken
// placeholders, the same lines in every language, and letters the game's font has.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const assets = path.join(__dirname, '..', 'native', 'assets');
const CODES = ['es', 'fr', 'de', 'pt', 'it'];

function read(code) {
  const lines = fs.readFileSync(path.join(assets, `lang-${code}.txt`), 'utf8').split(/\r?\n/); // Windows checks out with \r\n
  const words = new Map();
  for (const line of lines) {
    if (!line || line.startsWith('#') || line.startsWith('@name = ')) continue;
    const at = line.indexOf(' = ');
    assert.ok(at > 0, `${code}: no " = " in: ${line}`);
    const key = line.slice(0, at);
    assert.ok(!words.has(key), `${code}: listed twice: ${key}`);
    words.set(key, line.slice(at + 3));
  }
  return { lines, words };
}

// The characters a TrueType font has (its "cmap" table, format 4: the basic plane).
function covered(file) {
  const b = fs.readFileSync(file);
  let cmap = 0;
  for (let i = 0; i < b.readUInt16BE(4); i++) {
    if (b.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') cmap = b.readUInt32BE(20 + i * 16);
  }
  const has = new Set();
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const at = cmap + b.readUInt32BE(cmap + 8 + i * 8);
    if (b.readUInt16BE(at) !== 4) continue;
    const segs = b.readUInt16BE(at + 6) / 2;
    for (let s = 0; s < segs; s++) {
      const end = b.readUInt16BE(at + 14 + s * 2), start = b.readUInt16BE(at + 16 + segs * 2 + s * 2);
      for (let c = start; c <= end && c < 0xffff; c++) has.add(c);
    }
  }
  return has;
}

test('language files say they are machine translations', () => {
  for (const code of CODES) {
    const { lines } = read(code);
    assert.ok(lines[0].startsWith('@name = '), code);
    assert.ok(lines.some((l) => l.startsWith('# Machine translation')), code);
  }
});

test('no broken placeholders', () => {
  for (const code of CODES) {
    for (const [key, to] of read(code).words) {
      assert.ok(to.trim(), `${code}: empty: ${key}`);
      const want = (key.match(/\{[1-9]\}/g) || []).sort();
      const got = (to.match(/\{[1-9](:t)?\}/g) || []).map((g) => g.replace(':t', '')).sort();
      assert.deepStrictEqual(got, want, `${code}: placeholders differ: ${key}`);
      assert.ok(!/\{(?![1-9](:t)?\})|(?<!\{[1-9](:t)?)\}/.test(to), `${code}: stray brace: ${key}`);
    }
  }
});

test('every language has the same lines', () => {
  const first = [...read(CODES[0]).words.keys()];
  for (const code of CODES) assert.deepStrictEqual([...read(code).words.keys()], first, code);
});

test('the game fonts have every letter used', () => {
  const emoji = (c) => fs.existsSync(path.join(assets, `emoji-${c.toString(16)}.png`));
  for (const font of ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf']) {
    const has = covered(path.join(assets, font));
    for (const code of CODES) {
      for (const to of read(code).words.values()) {
        for (const ch of to) assert.ok(has.has(ch.codePointAt(0)) || emoji(ch.codePointAt(0)), `${code}: ${font} has no "${ch}" in: ${to}`);
      }
    }
  }
});

// Screen text is looked up by its English words, so a new message with no entry shows
// in English. This reads the sources for sentences and labels and fails on those.
const root = path.join(__dirname, '..');
const ls = (dir, end) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(end)).map((f) => `${dir}/${f}`);
const SOURCES = [
  ...ls('native/src', '.hpp').filter((f) => !/\/(i18n|pad|audio)\.hpp$/.test(f)),
  ...ls('native/src', '.cpp').filter((f) => !/\/(i18n|pad|audio)\.cpp$/.test(f)),
  ...['store', 'carts', 'eject-profile', 'zip', 'profiles', 'vnimport'].map((f) => `app/${f}.js`).filter((f) => fs.existsSync(path.join(root, f))),
  // Word lists, picture data and the story engine's own settings are not screen text.
  ...ls('src', '.js').filter((f) => !/\/(names|picmeta|vnstory)\.js$/.test(f)),
  'native/js/bridge.js',
];
// Not for translating: product and file names, default names that are saved, log lines
// for developers, and pieces of a line that is listed whole.
const ALLOWED = new Set([
  'use strict', 'OggS', 'KQkq', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
  'Offline Waifu Life', 'Offline Waifu Life ', '/Offline Waifu Life', '/Downloads', '/Pictures', '/Documents', '/OfflineWaifuLife-data', 'OfflineWaifuLife-files',
  'OfflineWaifuLife-native-data', 'SteamGamepadUI', 'DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'Last played %Y-%m-%d %H:%M',
  'no screen: %s', 'no fonts in %s', 'start failed: %s', 'first picture shown',
  'Party 1', 'Player 1', 'Player', 'Guest', 'Recovered profile', 'New Town', 'Dream Town', 'My story', 'Untitled story',
  'keeps the last one', 'picture added', '[Unknown character ', " : ': pick it yourself'}.", '${why} Nothing was removed.',
]);
// Strings written as bytes ("\\xc2\\xb7") are read back as the letters they make.
const unescape = (t) => Buffer.concat(t.split(/\\x([0-9a-f]{2})/i).map((part, i) => (i % 2 ? Buffer.from([parseInt(part, 16)]) : Buffer.from(part))))
  .toString('utf8');
const plain = (t) => unescape(t).replace(/\\(["'])/g, '$1');

function literals(file) {
  let s = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\s*(\/\/|#include).*$/gm, '').replace(/ \/\/ [^"'`\n]*$/gm, '');
  // C++: join neighbouring strings and blank character constants.
  if (file.endsWith('.cpp')) s = s.replace(/"\s*\n\s*"/g, '').replace(/'(\\.|[^'\\\n])'/g, '0');
  return [...s.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)];
}

test('screen text in the sources has a language entry', () => {
  const keys = [...read('de').words.keys()];
  const set = new Set(keys);
  const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const shapes = keys.filter((k) => /\{\d\}/.test(k))
    .map((k) => new RegExp(`^${k.split(/\{\d\}/).map(escape).join('.+')}$`));
  const one = (t) => set.has(t) || set.has(t.trim()) || shapes.some((re) => re.test(t.trim()));
  // The game also looks up several sentences one at a time.
  const known = (t) => one(t) || t.trim().split(/(?<=[.!?]) |\\n/).filter(Boolean).every(one);
  const missing = [];
  for (const file of SOURCES) {
    for (const m of literals(file)) {
      if (m[3] !== undefined && m[3].includes('${')) {
        // A built message: fill the gaps with a number, then match it like the game does.
        const before = m.input.slice(Math.max(0, m.index - 40), m.index);
        if (!/(Error\(|message \+?= |log\.push\(|stop\()$/.test(before) || m[3].includes("'")) continue;
        const text = m[3].replace(/\$\{[^}]*\}/g, '7');
        if (!ALLOWED.has(m[3]) && !known(text)) missing.push(`${file}: ${m[3]}`);
        continue;
      }
      const t = plain(m[1] ?? m[2] ?? m[3]);
      // Sentences and labels: a capital word, or two small words together.
      if (!/^[^a-z]*[A-Z][a-z]|[a-z]{2,} [a-z]{2,}/.test(t) || ALLOWED.has(t)) continue;
      const bare = t.replace(/^ ?· /, '').replace(/(: | · )$/, '');
      if (known(t) || known(bare)) continue;
      // The start, middle or end of a line that is put together on screen.
      if ((/^\W|\W$/.test(t) || file === 'src/life.js') && keys.some((k) => k.includes(bare))) continue;
      missing.push(`${file}: ${t}`);
    }
  }
  assert.deepStrictEqual(missing, [], 'add these to native/assets/lang-*.txt');
});
