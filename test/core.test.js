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

const owned = (options) => {
  const store = new Store(tmp(), options);
  add(store, { name: 'Mira', nature: 'Bashful', trait: 'Lucky' });
  store.act('draw');
  store.act('resolve', { choice: 'keep' });
  store.state.gold = 100000;
  return store;
};

test('buy food, feed it and level up', () => {
  const store = owned({ rng: () => 0 });
  const { id } = store.state.characters[0];
  store.act('buy', { itemId: 'cake', quantity: 2 });
  store.act('useItem', { itemId: 'cake', characterId: id });
  const ch = store.state.characters[0];
  assert.ok(ch.level > 1);
  assert.strictEqual(ch.stats.reduce((a, b) => a + b), ch.level - 1);
  assert.strictEqual(store.state.inventory.cake, 1);
  assert.match(store.result, /Mira/);
});

test('a favorite flavor is worth double', () => {
  const store = owned({ rng: () => 0 });
  assert.strictEqual(core.favoriteFlavor('Bashful'), 'Sweet');
  store.act('buy', { itemId: 'cookies', quantity: 1 });
  store.act('useItem', { itemId: 'cookies', characterId: store.state.characters[0].id });
  assert.match(store.result, /loved.*\+50 XP/);
});

test('gifts raise the bond up to its limit', () => {
  const store = owned();
  const { id } = store.state.characters[0];
  store.act('buy', { itemId: 'keepsake-ring', quantity: 3 });
  store.act('useItem', { itemId: 'keepsake-ring', characterId: id });
  store.act('useItem', { itemId: 'keepsake-ring', characterId: id });
  assert.strictEqual(store.state.characters[0].bond, 100);
  assert.throws(() => store.act('useItem', { itemId: 'keepsake-ring', characterId: id }), /full/);
  assert.strictEqual(store.state.inventory['keepsake-ring'], 1);
});

test('a pack adds three numbered characters', () => {
  const store = owned();
  store.act('buy', { itemId: 'booster-pack', quantity: 1 });
  store.act('useItem', { itemId: 'booster-pack' });
  assert.deepStrictEqual(store.state.characters.map((c) => c.serial), [1, 2, 3, 4]);
});

test('no buying without gold, or a negative amount', () => {
  const store = owned();
  assert.throws(() => store.act('buy', { itemId: 'cake', quantity: -5 }), /how many/);
  store.state.gold = 0;
  assert.throws(() => store.act('buy', { itemId: 'cake', quantity: 1 }), /gold/);
});

test('deals are the same all day and five different items', () => {
  const deals = core.dailyDeals('2026-12-22');
  assert.deepStrictEqual(deals, core.dailyDeals('2026-12-22'));
  assert.strictEqual(new Set(deals).size, 5);
  assert.notDeepStrictEqual(deals, core.dailyDeals('2026-12-23'));
});

test('releasing pays gold and leaves the party', () => {
  const store = owned();
  const { id } = store.state.characters[0];
  store.act('setParty', { slot: 0, characterId: id });
  const gold = store.state.gold;
  store.act('release', { id });
  assert.ok(store.state.gold > gold);
  assert.strictEqual(store.state.party[0], null);
});

test('a stage 1 save still loads', () => {
  const store = owned();
  const old = structuredClone(store.state);
  delete old.inventory;
  for (const c of old.characters) { delete c.xp; delete c.bond; delete c.stats; }
  const loaded = core.normalize(old);
  assert.deepStrictEqual(loaded.characters[0].stats, Array(7).fill(0));
  assert.deepStrictEqual(loaded.inventory, {});
});

const Town = require('../src/town');
const townStore = () => {
  const store = owned({ rng: () => 0.9 });
  store.act('foundTown');
  return store;
};

test('build, upgrade and clear cost and return supplies', () => {
  const store = townStore();
  store.act('build', { index: 0, type: 'house' });
  store.act('upgrade', { index: 0 });
  assert.strictEqual(store.state.town.supplies, 0);
  assert.throws(() => store.act('build', { index: 1, type: 'farm' }), /supplies/);
  store.act('clearPlot', { index: 0 });
  assert.strictEqual(store.state.town.supplies, 10);
});

test('the hall stays, locked and unknown buildings are refused', () => {
  const store = townStore();
  assert.throws(() => store.act('clearPlot', { index: Town.HALL }), /cleared/);
  assert.throws(() => store.act('build', { index: 0, type: 'cafe' }), /science/);
  for (const type of ['hall', 'rock', '__proto__', 'constructor']) {
    assert.throws(() => store.act('build', { index: 0, type }), /built/);
  }
  assert.throws(() => store.act('build', { index: 999, type: 'house' }), /plot/);
});

test('ending a day produces and grows the town', () => {
  const store = townStore();
  store.act('build', { index: 0, type: 'farm' });
  store.act('endDay');
  const town = store.state.town;
  assert.deepStrictEqual([town.day, town.food, town.pop], [2, 24, 3]);
});

test('a mission pays out at the end of the day and opens the next', () => {
  const store = townStore();
  const { id } = store.state.characters[0];
  const gold = store.state.gold;
  store.act('mission', { missionId: 'hall-1', characterId: id });
  assert.throws(() => store.act('mission', { missionId: 'hall-1', characterId: id }), /already/);
  store.act('endDay');
  assert.strictEqual(store.state.gold, gold + 60);
  assert.deepStrictEqual(store.state.town.done, ['hall-1']);
  assert.ok(Town.available(store.state.town).some((m) => m.id === 'hall-2'));
});

test('releasing someone on a mission cancels it', () => {
  const store = townStore();
  const { id } = store.state.characters[0];
  store.act('mission', { missionId: 'hall-1', characterId: id });
  store.act('release', { id });
  assert.deepStrictEqual(store.state.town.missions, []);
});

test('groves give berries once a day', () => {
  const store = townStore();
  store.act('build', { index: 0, type: 'grove' });
  store.act('harvest', {});
  assert.strictEqual(Object.values(store.state.inventory).reduce((a, b) => a + b), 1);
  assert.throws(() => store.act('harvest', {}), /Nothing/);
  store.act('endDay');
  store.act('harvest', { index: 0 });
});

test('finishing every mission raises prestige', () => {
  const store = townStore();
  store.state.town.done = Town.MISSIONS.map((m) => m.id).filter((id) => id !== 'hall-3');
  store.state.characters[0].level = 100;
  store.act('mission', { missionId: 'hall-3', characterId: store.state.characters[0].id });
  store.act('endDay');
  assert.strictEqual(store.state.town.prestige, 1);
  assert.deepStrictEqual(store.state.town.done, []);
});

test('the town survives a save and reload', () => {
  const store = townStore();
  store.act('build', { index: 0, type: 'house' });
  store.act('renameTown', { name: 'Harbor' });
  assert.deepStrictEqual(new Store(store.dir).state.town, store.state.town);
});

const Battle = require('../src/battle');
const Quests = require('../src/quests');
const fighterStore = () => {
  const store = owned({ rng: () => 0.5 });
  store.act('setParty', { slot: 0, characterId: store.state.characters[0].id });
  return store;
};
const fight = (store, move = 'strike') => {
  for (let i = 0; i < 100 && !store.state.battle.over; i++) store.act('battleMove', { move });
  return store.state.battle.over;
};

test('a new character can win stage 1 and is paid once', () => {
  const store = fighterStore();
  store.act('battleStart', { stage: 1 });
  const gold = store.state.gold;
  assert.strictEqual(fight(store), 'won');
  assert.strictEqual(store.state.gold, gold + 40);
  assert.strictEqual(store.state.stage, 1);
  assert.throws(() => store.act('battleMove', { move: 'strike' }), /no fight/);
  assert.strictEqual(store.state.gold, gold + 40);
});

test('stages open one at a time and need a party', () => {
  const store = fighterStore();
  assert.throws(() => store.act('battleStart', { stage: 2 }), /earlier/);
  store.act('setParty', { slot: 0, characterId: null });
  assert.throws(() => store.act('battleStart', { stage: 1 }), /party/);
});

test('losing costs nothing', () => {
  const store = fighterStore();
  store.state.stage = 29;
  store.act('battleStart', { stage: 30 });
  const gold = store.state.gold;
  assert.strictEqual(fight(store), 'lost');
  assert.strictEqual(store.state.gold, gold);
  assert.strictEqual(store.state.characters.length, 1);
});

test('PP runs out, potions heal and are used up', () => {
  const store = fighterStore();
  store.state.stage = 9;
  store.act('buy', { itemId: 'health-potion', quantity: 1 });
  store.act('battleStart', { stage: 10 });
  assert.throws(() => store.act('battleMove', { move: 'item', itemId: 'health-potion' }), /not hurt/);
  assert.strictEqual(store.state.inventory['health-potion'], 1);
  store.act('battleMove', { move: 'guard' });
  store.act('battleMove', { move: 'item', itemId: 'health-potion' });
  assert.strictEqual(store.state.inventory['health-potion'], undefined);
  store.state.battle.team[0].pp = 0;
  assert.throws(() => store.act('battleMove', { move: 'skill' }), /PP/);
});

test('elements and town defense change damage', () => {
  assert.strictEqual(Battle.multiplier('Fire', 'Nature'), 1.5);
  assert.strictEqual(Battle.multiplier('Nature', 'Fire'), 0.75);
  assert.strictEqual(Battle.multiplier('None', 'Fire'), 1);
  const taken = (defense) => {
    const team = [Battle.fighter({ id: 'a', serial: 1, level: 1, stats: Array(7).fill(0) }, { name: 'M', element: 'None' })];
    const battle = Battle.start(team, 9, defense, () => 0.5);
    Battle.move(battle, { move: 'guard' }, () => 0.5);
    return team[0].maxHp - team[0].hp;
  };
  assert.ok(taken(40) < taken(0));
});

test('quests pay once per goal and then ask for more', () => {
  const store = owned();
  assert.throws(() => store.act('claim', { questId: 'cards' }), /not finished/);
  for (let i = 0; i < 4; i++) add(store, { name: `Card ${i}` });
  const gold = store.state.gold;
  store.act('claim', { questId: 'cards' });
  assert.strictEqual(store.state.gold, gold + 200);
  assert.strictEqual(Quests.progress(store.state, Quests.QUESTS[0]).goal, 10);
  assert.throws(() => store.act('claim', { questId: 'cards' }), /not finished/);
  assert.deepStrictEqual(new Store(store.dir).state.claimed, { cards: 1 });
});

const Wheels = require('../src/wheels');
const Items = require('../src/items');

test('a spin costs gold and pays the slice it lands on', () => {
  const store = owned({ rng: () => 0 });
  store.act('spin', { wheelId: 'lucky', times: 1 });
  assert.strictEqual(store.state.gold, 99900);
  assert.strictEqual(store.state.inventory.cookies, 2);
  store.act('spin', { wheelId: 'lucky', times: 10 });
  assert.strictEqual(store.state.inventory.cookies, 22);
  assert.throws(() => store.act('spin', { wheelId: 'lucky', times: -1 }), /spin/);
  store.state.gold = 799;
  assert.throws(() => store.act('spin', { wheelId: 'grand', times: 1 }), /gold/);
});

test('no wheel pays back more than it costs, even with full luck', () => {
  for (const wheel of Wheels.WHEELS) {
    const list = Wheels.weights(wheel, 1000);
    const total = list.reduce((a, b) => a + b, 0);
    const value = wheel.slices.reduce((sum, s, i) =>
      sum + (list[i] / total) * s.quantity * (s.prize === 'gold' ? 1 : Items.byId(s.prize).price), 0);
    assert.ok(value < wheel.cost, `${wheel.id}: ${value}`);
  }
});

test('the daily reward is once a day and a gap does not reset it', () => {
  let now = new Date(2026, 11, 22, 12).getTime();
  const store = owned({ now: () => now });
  store.act('claimDaily');
  assert.throws(() => store.act('claimDaily'), /already/);
  now += 30 * 86400000;
  store.act('claimDaily');
  assert.strictEqual(store.state.daily.count, 2);
  assert.strictEqual(store.state.inventory.cake, 3);
  assert.deepStrictEqual(new Store(store.dir).state.daily, store.state.daily);
});

const { Profiles } = require('../app/profiles');

test('profiles keep their own games', () => {
  const profiles = new Profiles(tmp());
  const a = profiles.open(profiles.create('Ann'));
  const b = profiles.open(profiles.create('Bo'));
  add(a, { name: 'Mira' });
  assert.strictEqual(profiles.open(b.profile.id).state.cards.length, 0);
  assert.strictEqual(profiles.open(a.profile.id).state.cards.length, 1);
  assert.throws(() => profiles.create('ann'), /taken/);
  assert.throws(() => profiles.create(' '), /name/);
  profiles.remove(b.profile.id);
  assert.deepStrictEqual(profiles.list().map((p) => p.name), ['Ann']);
});

test('a profile id cannot point outside the profiles folder', () => {
  const profiles = new Profiles(tmp());
  for (const id of ['..', '../..', '', null]) assert.throws(() => profiles.remove(id), /No such/);
});

test('a guest game is thrown away, or kept with its pictures', () => {
  const profiles = new Profiles(tmp());
  const guest = profiles.guest();
  add(guest, { name: 'Mira' });
  const kept = profiles.keep(guest, 'Cy');
  assert.strictEqual(kept.state.cards[0].name, 'Mira');
  assert.ok(fs.existsSync(path.join(kept.artDir, kept.state.cards[0].art)));
  assert.ok(!fs.existsSync(guest.dir));
  const other = profiles.guest();
  profiles.discard(other);
  assert.ok(!fs.existsSync(other.dir));
  assert.throws(() => profiles.keep(kept, 'Di'), /guest/);
});

test('a game from before profiles becomes Player 1', () => {
  const dir = tmp();
  add(new Store(dir), { name: 'Mira' });
  const profiles = new Profiles(dir);
  const [only] = profiles.list();
  assert.strictEqual(only.name, 'Player 1');
  assert.strictEqual(profiles.open(only.id).state.cards[0].name, 'Mira');
  assert.strictEqual(new Profiles(dir).list().length, 1);
});

test('the screen and a fight in progress are restored', () => {
  const store = fighterStore();
  store.act('battleStart', { stage: 1 });
  store.act('battleMove', { move: 'guard' });
  store.act('setPlace', { view: 'battle' });
  const again = new Store(store.dir);
  assert.deepStrictEqual(again.state.place, { view: 'battle', viewing: '' });
  assert.deepStrictEqual(again.state.battle, store.state.battle);
  store.act('setPlace', { view: 'nonsense' });
  assert.strictEqual(store.state.place.view, 'swiper');
});

test('copying a card leaves it here; moving takes it and its characters', () => {
  const profiles = new Profiles(tmp());
  const a = profiles.open(profiles.create('Ann'));
  const bo = profiles.create('Bo');
  add(a, { name: 'Mira' });
  const card = a.state.cards[0];
  a.act('draw');
  a.act('resolve', { choice: 'keep' });
  a.act('setParty', { slot: 0, characterId: a.state.characters[0].id });

  assert.strictEqual(profiles.send(a, card.id, { id: bo }, false), 'Bo');
  assert.strictEqual(a.state.cards.length, 1);
  let other = profiles.open(bo);
  assert.strictEqual(other.state.cards[0].name, 'Mira');
  assert.strictEqual(other.state.characters.length, 0);
  assert.ok(fs.existsSync(other.artPath(card.art)));
  assert.throws(() => profiles.send(a, card.id, { id: bo }, false), /already/);

  other.act('draw');
  other.act('resolve', { choice: 'keep' });
  profiles.send(a, card.id, { id: bo }, true);
  assert.strictEqual(a.state.cards.length, 0);
  assert.strictEqual(a.state.characters.length, 0);
  assert.ok(a.state.party.every((p) => p === null));
  assert.ok(!fs.existsSync(a.artPath(card.art)));
  other = profiles.open(bo);
  assert.strictEqual(other.state.cards.length, 1);
  assert.deepStrictEqual(other.state.characters.map((c) => c.serial).sort(), [1, 2]);
  assert.strictEqual(other.state.cards[0].minted, 2);
});

test('sending to a new profile, or to nowhere', () => {
  const profiles = new Profiles(tmp());
  const a = profiles.open(profiles.create('Ann'));
  add(a, { name: 'Mira' });
  const { id } = a.state.cards[0];
  assert.throws(() => profiles.send(a, id, { id: a.profile.id }, true), /different/);
  assert.throws(() => profiles.send(a, 'gone', { name: 'Cy' }, true), /no longer/);
  assert.deepStrictEqual(profiles.list().map((p) => p.name), ['Ann']);
  profiles.send(a, id, { name: 'Cy' }, true);
  assert.deepStrictEqual(profiles.list().map((p) => p.name), ['Ann', 'Cy']);
  assert.strictEqual(a.state.cards.length, 0);
});

test('settings are remembered, and nonsense falls back', () => {
  const Settings = require('../app/settings');
  const dir = tmp();
  const plain = { size: 100, fullscreen: false, animations: true, mode: 'dark', color: 'purple' };
  assert.deepStrictEqual(Settings.load(dir), plain);
  Settings.save(dir, { size: 125, fullscreen: true, animations: false, mode: 'light', color: 'blue', extra: 1 });
  assert.deepStrictEqual(Settings.load(dir), { size: 125, fullscreen: true, animations: false, mode: 'light', color: 'blue' });
  assert.deepStrictEqual(Settings.save(dir, { size: 5000, fullscreen: 'yes' }), plain);
});

test('a hidden profile stays hidden, keeps its game and its name', () => {
  const profiles = new Profiles(tmp());
  const id = profiles.create('Ann');
  add(profiles.open(id), { name: 'Mira' });
  profiles.setHidden(id, true);
  assert.strictEqual(profiles.list()[0].hidden, true);
  assert.strictEqual(profiles.open(id).state.cards.length, 1);
  assert.strictEqual(profiles.list()[0].hidden, true);
  assert.throws(() => profiles.create('Ann'), /taken/);
  profiles.setHidden(id, false);
  assert.strictEqual(profiles.list()[0].hidden, false);
});

test('a blurred name stays blurred through hiding, playing and a restart', () => {
  const dir = tmp();
  const profiles = new Profiles(dir);
  const id = profiles.create('Ann');
  profiles.setHidden(id, true);
  profiles.setBlurred(id, true);
  profiles.open(id);
  profiles.setHidden(id, false);
  assert.strictEqual(new Profiles(dir).list()[0].blurred, true);
  profiles.setBlurred(id, false);
  assert.strictEqual(new Profiles(dir).list()[0].blurred, false);
});

test('homes cost gold, hold a few characters and give half back', () => {
  const store = fighterStore();
  store.act('foundTown');
  const empty = store.state.town.tiles.findIndex((t) => !t);
  const other = store.state.town.tiles.findIndex((t, i) => !t && i !== empty);
  const [first] = store.state.characters;
  store.state.gold = 19999;
  assert.throws(() => store.act('build', { index: empty, type: 'castle' }), /20000 gold/);
  store.state.gold = 1000;
  store.act('build', { index: empty, type: 'rv' });
  assert.strictEqual(store.state.gold, 800);
  assert.throws(() => store.act('upgrade', { index: empty }), /cannot/);
  store.act('moveIn', { index: empty, characterId: first.id });
  assert.throws(() => store.act('moveIn', { index: empty, characterId: 'nobody' }), /Choose/);
  store.act('build', { index: other, type: 'cottage' });
  store.act('moveIn', { index: other, characterId: first.id });
  assert.deepStrictEqual(store.state.town.tiles[empty].residents, []);
  assert.deepStrictEqual(new Store(store.dir).state.town.tiles[other].residents, [first.id]);
  store.act('release', { id: first.id });
  assert.deepStrictEqual(store.state.town.tiles[other].residents, []);
  const gold = store.state.gold;
  store.act('clearPlot', { index: other });
  assert.strictEqual(store.state.gold, gold + 300);
});

test('free building costs nothing and stays apart from the town', () => {
  const store = fighterStore();
  store.act('foundTown');
  const before = structuredClone(store.state);
  const [first] = store.state.characters;
  store.act('freePaint', { index: 0, type: 'castle' });
  store.act('freeMoveIn', { index: 0, characterId: first.id });
  store.act('freePaint', { index: 1, type: 'tower' });
  store.act('freePaint', { index: 1, type: 'tower' });
  store.act('freeRename', { name: 'Perfect' });
  assert.strictEqual(store.state.gold, before.gold);
  assert.deepStrictEqual(store.state.town, before.town);
  assert.deepStrictEqual(store.state.tally, before.tally);
  assert.strictEqual(store.state.freeTown.tiles[1].level, 2);
  assert.deepStrictEqual(new Store(store.dir).state.freeTown, store.state.freeTown);
  assert.throws(() => store.act('freePaint', { index: 2, type: 'nonsense' }), /cannot/);
  store.act('freePaint', { index: 0, type: '' });
  assert.strictEqual(store.state.freeTown.tiles[0], null);
  store.act('freeReset');
  assert.strictEqual(store.state.freeTown, null);
});

test('farmhands grow crops that can be sold, eaten or sent to town', () => {
  const store = fighterStore();
  store.act('foundTown');
  const id = store.state.characters[0].id;
  store.act('farmBuild', { index: 0, type: 'rv' });
  assert.strictEqual(store.state.farm.tiles[0].free, true);
  store.act('farmBuild', { index: 1, type: 'field' });
  store.act('farmBuild', { index: 2, type: 'barn' });
  assert.throws(() => store.act('farmBuild', { index: 3, type: 'cafe' }), /cannot/);
  assert.throws(() => store.act('build', { index: 0, type: 'field' }), /cannot/);
  assert.throws(() => store.act('farmWork', { characterId: id, working: true }), /live on the farm/);
  store.act('farmPlant', { crop: 'strawberry' });
  // Nobody works yet, so nothing grows.
  store.act('endDay');
  assert.strictEqual(store.state.farm.tiles[1].age, 0);
  store.act('moveIn', { map: 'farm', index: 0, characterId: id });
  store.act('farmWork', { characterId: id, working: true });
  assert.throws(() => store.act('farmHarvest', {}), /ready/);
  store.act('endDay');
  store.act('endDay');
  assert.deepStrictEqual(new Store(store.dir).state.farm, store.state.farm);
  store.act('farmHarvest', {});
  assert.strictEqual(store.state.farm.store.strawberry, 4);
  const gold = store.state.gold;
  store.act('farmSell', { crop: 'strawberry' });
  assert.strictEqual(store.state.gold, gold + 48);
  assert.throws(() => store.act('farmSell', { crop: 'strawberry' }), /none/);

  // Moving to town ends the farm job.
  const plot = store.state.town.tiles.findIndex((t) => !t);
  store.act('build', { index: plot, type: 'rv' });
  store.act('moveIn', { map: 'town', index: plot, characterId: id });
  assert.deepStrictEqual(store.state.farm.tiles[0].residents, []);
  assert.deepStrictEqual(store.state.farm.workers, []);
});

test('the free farm paints ripe fields for nothing', () => {
  const store = fighterStore();
  store.act('foundTown');
  const gold = store.state.gold;
  store.act('freePaint', { map: 'farm', index: 0, type: 'field', crop: 'chili' });
  assert.deepStrictEqual(store.state.freeFarm.tiles[0], { type: 'field', level: 1, crop: 'chili', age: 3 });
  assert.throws(() => store.act('freePaint', { map: 'farm', index: 1, type: 'cafe' }), /cannot/);
  assert.throws(() => store.act('freePaint', { index: 1, type: 'barn' }), /cannot/);
  assert.strictEqual(store.state.gold, gold);
  assert.strictEqual(store.state.farm, null);
  assert.deepStrictEqual(new Store(store.dir).state.freeFarm, store.state.freeFarm);
  store.act('freeReset', { map: 'farm' });
  assert.strictEqual(store.state.freeFarm, null);
});

test('a player with no gold can farm their way to some', () => {
  const store = fighterStore();
  store.act('foundTown');
  store.state.gold = 0;
  const id = store.state.characters[0].id;
  store.act('farmBuild', { index: 0, type: 'rv' });
  assert.throws(() => store.act('farmBuild', { index: 5, type: 'rv' }), /200 gold/);
  store.act('farmBuild', { index: 1, type: 'field' });
  store.act('moveIn', { map: 'farm', index: 0, characterId: id });
  store.act('farmWork', { characterId: id, working: true });
  store.act('farmPlant', { crop: 'lemon' });
  store.act('endDay');
  store.act('farmHarvest', {});
  store.act('farmSellAll');
  assert.strictEqual(store.state.gold, 16);
  assert.throws(() => store.act('farmSellAll'), /nothing/);
  // The lent RV is worth nothing when it goes back.
  assert.strictEqual(new Store(store.dir).state.farm.tiles[0].free, true);
  store.act('farmClear', { index: 0 });
  assert.strictEqual(store.state.gold, 16);
});

test('blurring is per card and stays after a restart and an edit', () => {
  const store = new Store(tmp());
  add(store, { name: 'Mira' });
  add(store, { name: 'Nova' });
  const [mira] = store.state.cards;
  store.act('blurCard', { id: mira.id });
  store.act('saveCard', { card: { ...mira, name: 'Mira II' } });
  assert.deepStrictEqual(new Store(store.dir).state.cards.map((c) => !!c.blurred), [true, false]);
  store.act('blurCard', { id: mira.id });
  assert.ok(!('blurred' in new Store(store.dir).state.cards[0]));
});

test('skipping decides nothing and can be gone back through', () => {
  const store = new Store(tmp(), { rng: () => 0.5 });
  add(store, { name: 'Mira' });
  store.act('draw');
  assert.throws(() => store.act('back'), /nobody/);
  const first = store.state.encounter;
  store.act('skip');
  const second = store.state.encounter;
  store.act('skip');
  const third = store.state.encounter;
  assert.strictEqual(store.state.characters.length, 0);
  assert.deepStrictEqual(store.state.tally, {});
  store.act('back');
  store.act('back');
  assert.deepStrictEqual(store.state.encounter, first);
  assert.deepStrictEqual(new Store(store.dir).state.ahead, [second, third]);
  // Changing your mind about the first carries on to the one after it.
  store.act('resolve', { choice: 'keep' });
  assert.strictEqual(store.state.characters[0].serial, first.serial);
  assert.deepStrictEqual(store.state.encounter, second);
  store.act('skip');
  assert.deepStrictEqual(store.state.encounter, third);
  for (let i = 0; i < 60; i++) store.act('skip');
  assert.strictEqual(store.state.behind.length, 50);
  store.act('deleteCard', { id: store.state.cards[0].id });
  assert.deepStrictEqual([store.state.behind, store.state.ahead, store.state.encounter], [[], [], null]);
});

// A store with one new game, and `act` calls aimed at it.
const withGame = () => {
  const store = new Store(tmp());
  store.act('storyNew', { title: 'Quest' });
  const id = store.result;
  return { store, id, on: (action, args) => store.act(action, { id, ...args }) };
};

test('a story starts blank and unplayable, then can be built and walked', () => {
  const { store, on } = withGame();
  add(store, { name: 'Mira' });
  const [mira] = store.state.cards;
  const game = () => store.state.stories[0];
  assert.throws(() => on('storyPlay'), /start/);
  on('storyPaint', { index: 0, kind: 'grass' });
  on('storyPaint', { index: 1, kind: 'water' });
  on('storyPaint', { index: 12, kind: 'forest' });
  assert.throws(() => on('storyStart', { index: 1 }), /stand/);
  assert.throws(() => on('storyPaint', { index: 2, kind: 'lava' }), /no such/);
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 12, changes: { cardId: mira.id, text: 'Trees.', lines: 'Hello.\n\nWho are you?' } });
  on('storyPlay');
  assert.throws(() => on('storyStep', { index: 1 }), /cannot/);
  assert.throws(() => on('storyStep', { index: 13 }), /cannot/);
  on('storyStep', { index: 12 });
  assert.deepStrictEqual(game().tiles[12].lines, ['Hello.', 'Who are you?']);
  assert.ok(game().test.seen.includes(24));
  assert.deepStrictEqual(new Store(store.dir).state.stories, store.state.stories);
  on('storyMove', { from: 0, to: 5 });
  assert.strictEqual(game().start, 5);
  store.act('deleteCard', { id: mira.id });
  assert.ok(!('cardId' in game().tiles[12]));
  on('storyPaint', { index: 5, kind: '' });
  assert.strictEqual(game().start, null);
});

test('each game has its own slot, and playtests leave progress alone', () => {
  const { store, id, on } = withGame();
  store.act('storyNew', { title: '' });
  assert.deepStrictEqual(store.state.stories.map((g) => g.title), ['Quest', 'Untitled story']);
  assert.throws(() => on('storyDone', { done: true }), /needs/);
  for (const index of [0, 1, 2]) on('storyPaint', { index, kind: 'grass' });
  on('storyStart', { index: 0 });
  on('storyDone', { done: true });
  assert.throws(() => on('storyPaint', { index: 3, kind: 'grass' }), /development/);
  on('storyPlay');
  on('storyStep', { index: 1 });
  on('storyDone', { done: false });
  on('storyPlay', { restart: true });
  on('storyStep', { index: 1 });
  on('storyStep', { index: 2 });
  on('storyDone', { done: true });
  const again = new Store(store.dir).state.stories.find((g) => g.id === id);
  assert.deepStrictEqual([again.play.at, again.test.at, again.done], [1, 2, true]);
  on('storyPlay');
  assert.strictEqual(store.state.stories[0].play.at, 1);
  on('storyDelete');
  assert.deepStrictEqual(store.state.stories.map((g) => g.title), ['Untitled story']);
  assert.throws(() => on('storyPlay'), /gone/);
});

test('a story saved before there were slots becomes the first one', () => {
  const { store, on } = withGame();
  on('storyPaint', { index: 0, kind: 'grass' });
  const { stories, ...old } = structuredClone(store.state);
  old.story = { title: 'Old one', tiles: stories[0].tiles, start: 0, play: null };
  fs.writeFileSync(store.file, JSON.stringify(old));
  const [game] = new Store(store.dir).state.stories;
  assert.deepStrictEqual([game.id, game.title, game.start, game.done], ['story-1', 'Old one', 0, false]);
});

test('story pictures are kept, backed up and cleared away', () => {
  const { store, on } = withGame();
  const png = fs.readFileSync(path.join(__dirname, 'pixel.png'));
  on('storyPaint', { index: 0, kind: 'grass' });
  on('storyArt', { index: 0, bytes: png });
  const art = store.state.stories[0].tiles[0].art;
  add(store, { name: 'Mira' });
  assert.ok(fs.existsSync(store.artPath(art)));
  const file = path.join(store.dir, 'backup.json');
  store.backup(file);
  const other = new Store(tmp());
  other.restore(file);
  assert.ok(fs.existsSync(other.artPath(art)));
  on('storyDelete');
  assert.ok(!fs.existsSync(store.artPath(art)));
});

test('a shared game keeps its words but not its maker\'s characters', () => {
  const { store, id, on } = withGame();
  add(store, { name: 'Mira' });
  const [mira] = store.state.cards;
  for (const index of [0, 1]) on('storyPaint', { index, kind: 'grass' });
  on('storyStart', { index: 0 });
  on('storyArt', { index: 0, bytes: fs.readFileSync(path.join(__dirname, 'pixel.png')) });
  on('storyEdit', { index: 1, changes: { cardId: mira.id, lines: 'Hi.' } });
  on('storyDone', { done: true });
  on('storyPlay');
  const file = path.join(tmp(), 'quest.owlstory');
  store.exportStory(id, file);

  const other = new Store(tmp());
  assert.strictEqual(other.importStory(file), 'Quest');
  const [game] = other.state.stories;
  assert.deepStrictEqual([game.done, game.play, other.state.cards.length], [true, null, 0]);
  assert.deepStrictEqual(game.tiles[1], { kind: 'grass', lines: ['Hi.'], unknown: true, role: 'r1' });
  const sent = fs.readFileSync(file, 'utf8');
  assert.ok(!sent.includes('Mira') && !sent.includes(mira.id) && !sent.includes(mira.art));
  assert.notStrictEqual(game.tiles[0].art, store.state.stories[0].tiles[0].art);
  assert.ok(fs.existsSync(other.artPath(game.tiles[0].art)));
  assert.deepStrictEqual(new Store(other.dir).state.stories, other.state.stories);
  // The new owner puts their own character in that place.
  add(other, { name: 'Nova' });
  other.act('storyDone', { id: game.id, done: false });
  other.act('storyEdit', { id: game.id, index: 1, changes: { cardId: other.state.cards[0].id } });
  assert.deepStrictEqual(other.state.stories[0].tiles[1], { kind: 'grass', lines: ['Hi.'], cardId: other.state.cards[0].id });
  other.importStory(file);
  assert.strictEqual(new Set(other.state.stories.map((g) => g.id)).size, 2);

  const before = fs.readdirSync(other.artDir).length;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bad = path.join(tmp(), 'bad.owlstory');
  fs.writeFileSync(bad, JSON.stringify({ ...data, art: {} }));
  assert.throws(() => other.importStory(bad), /picture/);
  fs.writeFileSync(bad, 'nonsense');
  assert.throws(() => other.importStory(bad), /not a game/);
  assert.strictEqual(fs.readdirSync(other.artDir).length, before);
});

// A two-card road with one weak enemy on the second card.
const withFight = () => {
  const game = withGame();
  const { store, on } = game;
  add(store, { name: 'Mira' });
  const card = store.state.cards[0];
  for (const index of [0, 1]) on('storyPaint', { index, kind: 'path' });
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 1, changes: { foes: [{ cardId: card.id, name: 'Rival', strength: 1 }, { strength: 0 }] } });
  return { ...game, card, now: () => store.state.stories[0].test };
};

test('landing on a fight card starts a battle that can be won', () => {
  const { store, on, card, now } = withFight();
  assert.throws(() => on('storyPlay'), /heroes/);
  on('storyHeroAdd', { cardId: card.id });
  on('storyPlay');
  on('storyStep', { index: 1 });
  assert.deepStrictEqual([now().battle.foes.length, now().battle.gems], [1, 2]);
  assert.throws(() => on('storyStep', { index: 0 }), /fight first/);
  assert.throws(() => on('storyFight', { move: 'sweep', target: 0 }), /3 gems/);
  assert.deepStrictEqual(new Store(store.dir).state.stories, store.state.stories);
  on('storyFight', { move: 'power', target: 0 });
  assert.strictEqual(now().battle.gems, 1);
  for (let i = 0; i < 20 && now().battle; i++) on('storyFight', { move: 'strike', target: 0 });
  assert.strictEqual(store.result, 'You won the fight.');
  assert.deepStrictEqual([now().at, now().beaten], [1, [1]]);
  on('storyStep', { index: 0 });
  on('storyStep', { index: 1 });
  assert.strictEqual(now().battle, null);
  assert.strictEqual(store.state.characters.length, 0);
});

test('losing or fleeing puts the piece back, with the fight still there', () => {
  const { store, on, card, now } = withFight();
  on('storyHeroAdd', { cardId: card.id });
  on('storyEdit', { index: 1, changes: { foes: [{ strength: 10, name: 'Dragon' }] } });
  on('storyPlay');
  on('storyStep', { index: 1 });
  on('storyFlee');
  assert.deepStrictEqual([now().at, now().battle], [0, null]);
  on('storyStep', { index: 1 });
  for (let i = 0; i < 20 && now().battle; i++) on('storyFight', { move: 'strike', target: 0 });
  assert.match(store.result, /beaten/);
  assert.deepStrictEqual([now().at, now().beaten], [0, []]);
});

test('heroes are the game\'s own and stay behind when it is shared', () => {
  const { store, id, on, card } = withFight();
  assert.throws(() => on('storyBringParty'), /empty/);
  store.act('draw');
  store.act('resolve', { choice: 'keep' });
  store.act('setParty', { slot: 0, characterId: store.state.characters[0].id });
  store.state.characters[0].level = 7;
  on('storyBringParty');
  assert.deepStrictEqual(store.state.stories[0].party, [{ cardId: card.id, level: 7 }]);
  on('storyHeroRemove', { slot: 0 });
  assert.strictEqual(store.state.characters.length, 1);
  on('storyHeroAdd', { cardId: card.id });
  const file = path.join(tmp(), 'fight.owlstory');
  store.exportStory(id, file);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(card.id));
  const other = new Store(tmp());
  other.importStory(file);
  const [game] = other.state.stories;
  assert.deepStrictEqual(game.party, []);
  assert.deepStrictEqual(game.tiles[1].foes, [{ name: 'Rival', strength: 1, unknown: true, role: 'r1' }]);
  store.act('deleteCard', { id: card.id });
  assert.deepStrictEqual([store.state.stories[0].party, store.state.stories[0].tiles[1].foes], [[], [{ name: 'Rival', strength: 1, unknown: true }]]);
});

test('roles keep age and gender and can be auto-filled from another deck', () => {
  const { store, id, on } = withGame();
  add(store, { name: 'Elder', age: '60', gender: 'Male' });
  add(store, { name: 'Kid', age: 9, gender: 'Starfolk' });
  const [elder, kid] = store.state.cards;
  for (const index of [0, 1, 2]) on('storyPaint', { index, kind: 'path' });
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 0, changes: { cardId: elder.id, lines: 'Welcome.' } });
  on('storyEdit', { index: 1, changes: { cardId: kid.id } });
  on('storyEdit', { index: 2, changes: { cardId: elder.id, foes: [{ cardId: elder.id, strength: 2 }] } });
  store.act('cardTraits', { id: kid.id, age: '10', gender: 'Starfolk' });
  assert.strictEqual(new Store(store.dir).state.cards[1].age, 10);
  const file = path.join(tmp(), 'roles.owlstory');
  store.exportStory(id, file);

  const other = new Store(tmp());
  add(other, { name: 'Grown', age: 30, gender: 'starfolk' });
  add(other, { name: 'Sprout', age: 8, gender: 'starfolk' });
  add(other, { name: 'Gramps', age: 70, gender: 'Male' });
  add(other, { name: 'Uncle', age: 40, gender: 'male' });
  other.importStory(file);
  const game = () => other.state.stories[0];
  assert.deepStrictEqual(game().roles, { r1: { age: 60, gender: 'Male' }, r2: { age: 10, gender: 'Starfolk' } });
  other.act('storyAutoCast', { id: game().id });
  assert.match(other.result, /Filled 2 of 2/);
  const nameOf = (cardId) => other.state.cards.find((c) => c.id === cardId).name;
  // The closest age wins, and the child's role gets a child, not the adult of the same gender.
  assert.deepStrictEqual([0, 1, 2].map((i) => nameOf(game().tiles[i].cardId)), ['Gramps', 'Sprout', 'Gramps']);
  assert.strictEqual(nameOf(game().tiles[2].foes[0].cardId), 'Gramps');
  other.act('storyCast', { id: game().id, role: 'r1', cardId: other.state.cards[3].id });
  assert.deepStrictEqual([0, 2].map((i) => nameOf(game().tiles[i].cardId)), ['Uncle', 'Uncle']);
  other.act('deleteCard', { id: other.state.cards[3].id });
  assert.deepStrictEqual([game().tiles[0].unknown, game().tiles[0].role], [true, 'r1']);
  assert.throws(() => other.act('storyCast', { id: game().id, role: 'r9', cardId: '' }), /no such role/);
});

const VN = require('./vnfixture');

test('a visual novel is read out of every kind of export without running it', async () => {
  const dir = tmp();
  for (const [file, bytes] of Object.entries(VN.exports())) {
    fs.writeFileSync(path.join(dir, file), bytes);
    const store = new Store(tmp());
    assert.strictEqual(await store.importVn(path.join(dir, file)), 'Lantern Night', file);
    assert.strictEqual(store.vnStory(store.state.vns[0].id).scenes[0].steps[0].text, 'The lanterns are lit.', file);
  }
  fs.writeFileSync(path.join(dir, 'other.zip'), Buffer.from('PK\u0003\u0004 not really'));
  fs.writeFileSync(path.join(dir, 'other.run'), '#!/bin/sh\ntail -c +50 "$0" | tar xz\nnot an archive at all, just text');
  fs.writeFileSync(path.join(dir, 'other.json'), 'nonsense');
  const store = new Store(tmp());
  for (const file of ['other.zip', 'other.run', 'other.json']) await assert.rejects(store.importVn(path.join(dir, file)), /visual novel/i, file);
  assert.deepStrictEqual(store.state.vns, []);
});

test('each visual novel keeps its own saves through update, export and backup', async () => {
  const dir = tmp();
  const file = path.join(dir, 'story.json');
  fs.writeFileSync(file, VN.json());
  const store = new Store(tmp());
  await store.importVn(file);
  const { id } = store.state.vns[0];
  store.act('vnKeep', { id, key: 'auto', value: '{"scene":"s1"}' });
  assert.throws(() => store.act('vnKeep', { id, key: '__proto__', value: 'x' }), /saved/);
  store.act('vnRename', { id, name: 'Mine' });
  fs.writeFileSync(file, VN.json('A new first line.'));
  await store.importVn(file, id);
  const again = new Store(store.dir);
  assert.deepStrictEqual([again.state.vns[0].name, again.state.vns[0].saves.auto], ['Mine', '{"scene":"s1"}']);
  assert.strictEqual(again.vnStory(id).scenes[0].steps[0].text, 'A new first line.');
  const out = path.join(dir, 'out.json');
  store.exportVn(id, out);
  const other = new Store(tmp());
  await other.importVn(out);
  assert.strictEqual(other.state.vns.length, 1);
  const backup = path.join(dir, 'backup.json');
  store.backup(backup);
  other.restore(backup);
  assert.strictEqual(other.vnStory(id).scenes[0].steps[0].text, 'A new first line.');
  assert.strictEqual(fs.readdirSync(other.vnDir).length, 1);
  store.act('vnDelete', { id });
  assert.deepStrictEqual(fs.readdirSync(store.vnDir), []);
});

test('homes can be decorated, and the gold comes back', () => {
  const Home = require('../src/home');
  const store = owned();
  const who = store.state.characters[0].id;
  store.act('foundTown');
  const index = store.state.town.tiles.findIndex((t) => !t);
  store.act('build', { index, type: 'cottage' });
  const gold = store.state.gold;
  const at = { map: 'town', index, room: 1 };
  store.act('decorate', { ...at, cell: 20, item: 'bed' });
  store.act('decorate', { ...at, cell: 1, item: 'window' });
  store.act('surface', { ...at, wall: 'sage', floor: 'tatami' });
  assert.strictEqual(store.state.gold, gold - 80);
  assert.throws(() => store.act('decorate', { ...at, cell: 2, item: 'bed' }), /floor/);
  assert.throws(() => store.act('decorate', { ...at, room: 2, cell: 20, item: 'bed' }), /room/);
  store.act('decorate', { ...at, cell: 20, item: 'sofa' });
  assert.strictEqual(store.state.gold, gold - 70);
  const again = new Store(store.dir);
  assert.deepStrictEqual(again.state.town.tiles[index].inside[1].items[20], { id: 'sofa', paid: 50 });
  assert.strictEqual(again.state.town.tiles[index].inside[1].wall, 'sage');
  assert.strictEqual(Home.rooms(again.state.town.tiles[index]).length, 2);
  again.act('moveIn', { map: 'town', index, characterId: who });
  again.act('clearPlot', { index });
  assert.strictEqual(again.state.gold, gold - 70 + 300 + 70);

  // Free Build never touches gold.
  again.act('freePaint', { map: 'town', index, type: 'castle' });
  const before = again.state.gold;
  again.act('freeDecorate', { map: 'town', index, room: 7, cell: 30, item: 'piano' });
  assert.strictEqual(again.state.gold, before);
  assert.strictEqual(again.state.freeTown.tiles[index].inside[7].items[30].paid, 0);
});

test('residents have a day of their own that changes nothing', () => {
  const Life = require('../src/life');
  const store = owned();
  const who = store.state.characters[0].id;
  store.act('foundTown');
  const index = store.state.town.tiles.findIndex((t) => !t);
  store.act('build', { index, type: 'cottage' });
  store.act('moveIn', { map: 'town', index, characterId: who });
  const before = JSON.stringify(store.state);
  const days = [0, 1, 2, 3].map((phase) => Life.schedule(store.state.town, 1, phase));
  assert.strictEqual(JSON.stringify(store.state), before);
  assert.deepStrictEqual(Life.schedule(store.state.town, 1, 1), days[1]);
  for (const [phase, lines] of days.entries()) {
    assert.strictEqual(lines.length, 1);
    assert.ok(lines[0].text.length > 3 && lines[0].home === index, `phase ${phase}`);
  }
  assert.strictEqual(days[3][0].at, index);
});

test('a story joins maps with doors, hides items, locks cards and ends', () => {
  const Story = require('../src/story');
  const store = new Store(tmp());
  const id = store.act('storyNew', { title: 'Keys' }) && store.state.stories[0].id;
  const lay = (index, changes) => {
    store.act('storyPaint', { id, index, kind: 'grass' });
    if (changes) store.act('storyEdit', { id, index, changes });
  };
  const story = () => store.state.stories[0];
  const other = Story.SIZE;
  store.act('storyMapAdd', { id, name: 'Cellar' });
  lay(0);
  lay(1, { lines: 'Take this.', chest: 'Brass key' });
  lay(12);
  lay(13, { needs: { item: 'Brass key' }, locked: 'It is locked.' });
  lay(other + 5);
  lay(other + 17, { text: 'A note.' });
  lay(other + 6, { needs: { at: other + 17 } });
  lay(other + 7, { ending: true });
  lay(other + 18);
  store.act('storyEdit', { id, index: 13, changes: { door: other + 5 } });
  assert.strictEqual(story().tiles[other + 5].door, 13);
  store.act('storyStart', { id, index: 0 });
  store.act('storyPlay', { id });
  const go = (index) => {
    store.act('storyStep', { id, index });
    return story().test;
  };
  assert.strictEqual(go(12).at, 12);
  assert.strictEqual(go(13).at, 12);
  go(0);
  assert.deepStrictEqual(go(1).items, ['Brass key']);
  assert.strictEqual(go(13).at, other + 5);
  assert.strictEqual(go(other + 6).at, other + 5);
  go(other + 17);
  go(other + 18);
  go(other + 6);
  assert.strictEqual(go(other + 7).ended, true);
  assert.throws(() => store.act('storyStep', { id, index: other + 6 }), /over/);

  // Shared whole, with its maps and links.
  const file = path.join(tmp(), 'keys.owlstory');
  store.exportStory(id, file);
  const friend = new Store(tmp());
  friend.importStory(file);
  const got = friend.state.stories[0];
  assert.deepStrictEqual(got.maps, ['Map 1', 'Cellar']);
  assert.deepStrictEqual([got.tiles[13].door, got.tiles[13].needs, got.tiles[1].chest, got.tiles[other + 6].needs, got.tiles[other + 7].ending],
    [other + 5, { item: 'Brass key' }, 'Brass key', { at: other + 17 }, true]);
  assert.strictEqual(new Store(store.dir).state.stories[0].test.ended, true);

  // Moving a card takes its links along; deleting a map drops them.
  store.act('storyMove', { id, from: other + 5, to: other + 30 });
  assert.strictEqual(story().tiles[13].door, other + 30);
  store.act('storyMapDelete', { id, map: 1 });
  assert.deepStrictEqual([story().tiles.length, story().tiles[13].door, story().test], [Story.SIZE, undefined, null]);
  assert.throws(() => store.act('storyMapDelete', { id, map: 0 }), /one map/);
});

test('several parties: one active, kept in order, and old saves become one', () => {
  const core = require('../src/core');
  const store = owned();
  const { id } = store.state.characters[0];
  const first = store.state.activeParty;
  store.act('setParty', { slot: 0, characterId: id });
  store.act('partyNew');
  const second = store.state.parties[1].id;
  assert.strictEqual(store.state.parties[1].name, 'Party 2');
  store.act('setParty', { party: second, slot: 2, characterId: id });
  assert.deepStrictEqual(store.state.party[0], id);
  store.act('partyActivate', { id: second });
  assert.deepStrictEqual([store.state.party.indexOf(id), core.partySlots(store.state, first).indexOf(id)], [2, 0]);
  store.act('partySwap', { id: second, from: 2, to: 5 });
  store.act('partyMove', { id: second, to: 0 });
  store.act('partyName', { id: first, name: 'Reserves' });
  assert.throws(() => store.act('partyDelete', { id: second }), /another party active/);
  const again = new Store(store.dir);
  assert.deepStrictEqual(again.state.parties.map((p) => p.name), ['Party 2', 'Reserves']);
  assert.deepStrictEqual([again.state.activeParty, again.state.party.indexOf(id)], [second, 5]);
  again.act('release', { id });
  assert.ok([...again.state.party, ...core.partySlots(again.state, first)].every((p) => p === null));
  again.act('partyDelete', { id: first });
  assert.strictEqual(again.state.parties.length, 1);
  const old = core.normalize({ version: 1, cards: [], characters: [], party: [] });
  assert.deepStrictEqual([old.parties.length, old.activeParty], [1, 'party-1']);
});

test('mini games: rules, payouts and a finished race', () => {
  const Games = require('../src/games');
  const rng = () => 0.5;
  // Twenty opening moves for each side in chess and seven in checkers.
  assert.strictEqual(Games.chessMoves(Games.chessStart()).length, 20);
  assert.strictEqual(Games.checkersMoves(Games.checkersStart()).length, 7);
  assert.strictEqual(Games.HOLES.length, 121);
  // Fool's mate the other way round: the player mates.
  const mate = Games.start('chess', rng);
  mate.pos.board = Array(64).fill('');
  Object.assign(mate.pos.board, { 7: 'k', 14: 'p', 15: 'p', 56: 'R', 60: 'K' });
  mate.pos.castle = '';
  assert.strictEqual(Games.play(mate, { from: 56, to: 0 }, rng).over, 'won');
  assert.throws(() => Games.play(mate, { from: 56, to: 1 }, rng), /not allowed/);
  // A jump has to be taken.
  const jump = Games.start('checkers', rng);
  jump.pos.board = Array(64).fill('');
  Object.assign(jump.pos.board, { 42: 'r', 33: 'b', 46: 'r' });
  assert.deepStrictEqual(Games.checkersMoves(jump.pos).map((m) => [m.from, ...m.path]), [[42, 24]]);
  // The character can carry a race of Chinese checkers to the end.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let pos = Games.chineseStart();
  while (!Games.filled(pos.board, 'r') && !Games.filled(pos.board, 'b') && pos.turns < 600) {
    pos = Games.chineseApply(pos, Games.chineseReply(pos, random));
  }
  assert.ok(pos.turns < 600, 'the race never ended');
  // Solitaire refuses a bad move and always keeps 52 cards.
  const table = Games.start('solitaire', random).pos;
  const drawn = Games.solitaireMove(table, { draw: true });
  assert.strictEqual(drawn.waste.length, 1);
  assert.strictEqual(Games.solitaireMove(table, { from: { pile: 'waste' }, to: { pile: 'home' } }), null);
  assert.strictEqual([drawn.stock, drawn.waste, ...drawn.columns.flatMap((c) => [c.down, c.up])].flat().length, 52);

  const store = owned();
  const { id, bond } = store.state.characters[0];
  const gold = store.state.gold;
  store.act('gameStart', { kind: 'checkers', characterId: id });
  assert.throws(() => store.act('gameLeave'), /give up/);
  const [first] = Games.checkersMoves(store.state.match.pos);
  store.act('gameMove', { move: { from: first.from, path: first.path } });
  assert.strictEqual(new Store(store.dir).state.match.kind, 'checkers');
  store.act('gameResign');
  assert.deepStrictEqual([store.state.gold, store.state.characters[0].bond], [gold, bond]);
  assert.match(store.state.match.line, /oser/);
  // Winning pays gold and affection.
  store.act('gameStart', { kind: 'chess', characterId: id });
  store.state.match.pos = mate.pos;
  store.act('gameMove', { move: { from: 56, to: 0 } });
  assert.deepStrictEqual([store.state.gold, store.state.characters[0].bond], [gold + 150, bond + 3]);
  store.act('release', { id });
  assert.strictEqual(store.state.match, null);
});

test('cards and characters keep a chosen order, folders, tags and a series', () => {
  const core = require('../src/core');
  const store = owned();
  add(store, { name: 'Zed', series: 'Sky Saga' });
  const names = () => store.state.cards.map((c) => c.name);
  const [first, second] = store.state.cards;
  store.act('arrange', { area: 'cards', id: second.id, target: first.id });
  assert.deepStrictEqual(names(), [second.name, first.name]);
  store.act('folderNew', { area: 'cards', name: 'Favourites' });
  const folder = store.state.folders.cards[0].id;
  store.act('folderPut', { area: 'cards', id: second.id, folder });
  store.act('cardTag', { id: first.id, add: 'Cute, hat' });
  store.act('cardTag', { id: first.id, remove: 'hat' });
  store.act('saveCard', { card: { ...store.state.cards[1], series: 'Old Tales' } });
  store.act('draw');
  store.act('resolve', { choice: 'keep' });
  const rows = () => core.collection(store.state, { sort: 'my order' }).map((c) => c.id);
  const [newest, oldest] = rows();
  store.act('arrange', { area: 'characters', id: oldest, target: newest });
  const again = new Store(store.dir).state;
  assert.deepStrictEqual(again.cards.map((c) => c.name), [second.name, first.name]);
  assert.deepStrictEqual(again.folders.cards, [{ id: folder, name: 'Favourites' }]);
  assert.deepStrictEqual([again.cards[0].folder, again.cards[0].series, again.cards[1].series], [folder, 'Sky Saga', 'Old Tales']);
  assert.ok(again.cards[1].tags.includes('cute') && !again.cards[1].tags.includes('hat'));
  const found = (filter) => core.collection(again, filter).length;
  const kept = again.cards.find((c) => c.id === again.characters[0].cardId);
  assert.deepStrictEqual([found({ series: kept.series }) > 0, found({ tag: 'no-such-tag' }), found({ search: kept.series.slice(0, 5) }) > 0], [true, 0, true]);
  assert.deepStrictEqual(again.lineup, [oldest, newest]);
  store.act('folderDelete', { area: 'cards', id: folder });
  assert.strictEqual(store.state.cards[0].folder, undefined);
});

test('a mini game can be saved, left and continued', () => {
  const Games = require('../src/games');
  const store = owned({ rng: () => 0.5 });
  const { id } = store.state.characters[0];
  const move = () => {
    const [first] = Games.checkersMoves(store.state.match.pos);
    store.act('gameMove', { move: { from: first.from, path: first.path } });
  };
  store.act('gameStart', { kind: 'checkers', characterId: id });
  move();
  const board = store.state.match.pos.board;
  store.act('gameSave');
  assert.ok(store.state.match, 'saving keeps you in the game');
  move();
  // Leaving keeps the saved place, not what was played since.
  store.act('gameExit');
  const again = new Store(store.dir);
  again.act('gameResume', { kind: 'checkers', characterId: id });
  assert.deepStrictEqual([again.state.match.pos.board, again.state.saved.length], [board, 1]);
  // A finished game leaves nothing to go back to.
  again.act('gameResign');
  assert.deepStrictEqual(again.state.saved, []);
  again.act('gameStart', { kind: 'chess', characterId: id });
  again.act('gameSave');
  again.act('release', { id });
  assert.deepStrictEqual([again.state.match, again.state.saved], [null, []]);
});

test('Waifu Stack-Off: rows score, the character plays, and only a finished board pays', () => {
  const Stack = require('../src/stack');
  let seed = 5;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pos = Stack.start(rng);
  // A bar completing the bottom row, with a heart already in it.
  pos.you.board.fill(1, 16 * 9, 16 * 9 + 6);
  pos.you.board[16 * 9] = 11;
  pos.you.piece = { kind: 1, heart: -1, rot: 0, x: 6, y: 0 };
  const done = Stack.drop(pos.you, rng);
  assert.deepStrictEqual([done.rows, done.hearts, pos.you.lines], [1, 1, 1]);
  assert.ok(pos.you.score >= 260 && pos.you.board.every((c) => c === 0));
  // Left to themselves they clear rows and last the whole clock out.
  while (!Stack.result(pos)) Stack.tick(pos, 99.7, rng);
  assert.ok(pos.them.lines > 0 && pos.them.score > 0);
  assert.ok(Stack.normalize(pos));
  assert.strictEqual(Stack.normalize({ ...pos, ms: -1 }), null);

  const store = owned({ rng: () => 0.5 });
  const { id } = store.state.characters[0];
  const gold = store.state.gold;
  store.act('gameStart', { kind: 'stack', characterId: id });
  const boards = structuredClone(store.state.match.pos);
  assert.throws(() => store.act('gameMove', { move: { pos: boards } }), /not allowed/);
  boards.you.score = 500;
  boards.ms = 1000;
  store.act('gameSync', { pos: boards });
  store.act('gameSave');
  store.act('gameExit');
  store.act('gameResume', { kind: 'stack', characterId: id });
  assert.deepStrictEqual([store.state.match.pos.you.score, store.state.match.pos.ms], [500, 1000]);
  boards.ms = Stack.LENGTH;
  store.act('gameMove', { move: { pos: boards } });
  assert.deepStrictEqual([store.state.match.over, store.state.gold], ['won', gold + 120]);
});

test('the menu keeps the order it is dragged into', () => {
  const store = owned({ rng: () => 0.5 });
  store.act('menuArrange', { order: ['games', 'swiper', 'games', 'nonsense'] });
  assert.deepStrictEqual(store.state.menu, ['games', 'swiper']);
  assert.deepStrictEqual(new Store(store.dir).state.menu, ['games', 'swiper']);
});

test('cards go to another game in a file, all of them or a chosen few', () => {
  const from = new Store(tmp());
  from.act('folderNew', { area: 'cards', name: 'Favorites' });
  add(from, { name: 'Mira', series: 'Moon', tags: 'blue' });
  add(from, { name: 'Sol' });
  const [mira, sol] = from.state.cards;
  from.act('folderPut', { area: 'cards', id: mira.id, folder: from.state.folders.cards[0].id });
  const dir = tmp(), all = path.join(dir, 'all.owlcards'), one = path.join(dir, 'one.owlcards');
  assert.strictEqual(from.exportCards(all), 2);
  assert.strictEqual(from.exportCards(one, [sol.id]), 1);
  const to = new Store(tmp());
  assert.deepStrictEqual(to.importCards(one), { added: 1, skipped: 0 });
  assert.deepStrictEqual(to.importCards(all), { added: 1, skipped: 1 });
  const got = new Store(to.dir).state;
  const copy = got.cards.find((c) => c.id === mira.id);
  assert.deepStrictEqual([copy.name, copy.series, copy.tags, got.folders.cards[0].name, copy.folder],
    ['Mira', 'Moon', ['blue'], 'Favorites', got.folders.cards[0].id]);
  assert.ok(fs.readFileSync(to.artPath(copy.art)).equals(PNG));
  // A file that is cut short, or is something else, changes nothing.
  const fresh = new Store(tmp());
  fs.writeFileSync(one, `${fs.readFileSync(all, 'utf8').split('\n').slice(0, 2).join('\n')}\n`);
  assert.throws(() => fresh.importCards(one), /cut short/);
  fs.writeFileSync(one, 'not cards');
  assert.throws(() => fresh.importCards(one), /damaged|not a card file/);
  assert.deepStrictEqual([fresh.state.cards.length, fs.readdirSync(fresh.artDir).length], [0, 0]);
});
