const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../src/core');
const { Store } = require('../app/store');

const PNG = fs.readFileSync(path.join(__dirname, 'pixel.png'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'owl-'));
const add = (store, card) => store.act('saveCard', { card, bytes: PNG });

test('starts with no cards and draws nobody', () => {
  const store = new Store(tmp());
  assert.strictEqual(store.state.cards.length, 0);
  assert.strictEqual(store.act('draw').encounter, null);
});

test('keep, sell and discard', () => {
  const store = new Store(tmp(), { rng: () => 0 });
  add(store, { name: 'Mira', rarity: 'Rare' });
  for (const choice of ['keep', 'sell', 'discard']) {
    store.act('draw');
    store.act('resolve', { choice });
  }
  assert.strictEqual(store.state.characters.length, 1);
  assert.strictEqual(store.state.characters[0].serial, 1);
  assert.strictEqual(store.state.cards[0].minted, 3);
  assert.strictEqual(store.state.gold, 60);
});

test('the same encounter stays until it is chosen', () => {
  const store = new Store(tmp());
  add(store, { name: 'Mira' });
  const first = store.act('draw').encounter;
  assert.deepStrictEqual(store.act('draw').encounter, first);
  assert.deepStrictEqual(new Store(store.dir).state.encounter, first);
});

test('a character fills one party slot, and deleting the card clears it', () => {
  const store = new Store(tmp());
  add(store, { name: 'Mira' });
  store.act('draw');
  const { id } = store.act('resolve', { choice: 'keep' }).characters[0];
  store.act('setParty', { slot: 0, characterId: id });
  store.act('setParty', { slot: 3, characterId: id });
  assert.deepStrictEqual(store.state.party, [null, null, null, id, null, null]);
  store.act('deleteCard', { id: store.state.cards[0].id });
  assert.deepStrictEqual(store.state.party, Array(6).fill(null));
  assert.strictEqual(store.state.characters.length, 0);
  assert.strictEqual(fs.readdirSync(store.artDir).length, 0);
});

test('a refused card leaves nothing behind', () => {
  const store = new Store(tmp());
  assert.throws(() => add(store, { name: ' ' }), /name/);
  assert.throws(() => store.act('saveCard', { card: { name: 'x' }, bytes: Buffer.from('<svg/>') }), /PNG/);
  assert.strictEqual(fs.readdirSync(store.artDir).length, 0);
});

test('search, filter and sort', () => {
  const store = new Store(tmp(), { rng: () => 0 });
  add(store, { name: 'Zed', rarity: 'Common', tags: 'winter, cat' });
  store.act('draw');
  store.act('resolve', { choice: 'keep' });
  assert.strictEqual(core.collection(store.state, { search: 'CAT' }).length, 1);
  assert.strictEqual(core.collection(store.state, { rarity: 'Epic' }).length, 0);
});

test('backup restores cards and pictures into an empty game', () => {
  const store = new Store(tmp());
  add(store, { name: 'Mira' });
  const file = path.join(tmp(), 'b.json');
  store.backup(file);
  const other = new Store(tmp());
  other.restore(file);
  assert.strictEqual(other.state.cards[0].name, 'Mira');
  assert.ok(fs.existsSync(path.join(other.artDir, other.state.cards[0].art)));
});

test('a backup cannot write outside the picture folder', () => {
  const store = new Store(tmp());
  const file = path.join(tmp(), 'b.json');
  const state = { ...core.emptyState(), cards: [{ id: 'a', name: 'x', art: '../evil.png' }] };
  fs.writeFileSync(file, JSON.stringify({ state, art: { '../evil.png': PNG.toString('base64') } }));
  assert.throws(() => store.restore(file), /picture/);
});

test('a damaged save is set aside, not overwritten', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'save.json'), 'not json');
  const store = new Store(dir);
  assert.match(store.notice, /could not be read/);
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('save.json.damaged-')));
});
