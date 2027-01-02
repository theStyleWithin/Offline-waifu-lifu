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
const Safe = require('../app/safe-delete');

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
  assert.deepStrictEqual(game.tiles[0], { kind: 'grass', wantsPicture: true });
  const sent = fs.readFileSync(file, 'utf8');
  assert.ok(!sent.includes('Mira') && !sent.includes(mira.id) && !sent.includes(mira.art));
  assert.deepStrictEqual(JSON.parse(sent).art, {});
  assert.deepStrictEqual(fs.readdirSync(other.artDir), []);
  assert.ok(store.state.stories[0].tiles[0].art);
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
  data.game.tiles[0].art = 'gone.png'; // a file from before, with its picture missing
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

test('a skipped hero choice never blocks, even against the strongest enemies', () => {
  const { store, on } = withGame();
  add(store, { name: 'Mira' });
  for (const index of [0, 1]) on('storyPaint', { index, kind: 'path' });
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 1, changes: { foes: [{ strength: 10 }, { strength: 10 }, { strength: 10 }] } });
  on('storyPlay');
  on('storyStep', { index: 1 });
  for (let turn = 0; turn < 40 && store.state.stories[0].test.battle; turn += 1) on('storyFight', { move: 'strike', target: 0 });
  assert.deepStrictEqual(store.state.stories[0].test.beaten, [1]);
});

test('with no cards, a plain stand-in fights and survives a reload', () => {
  const { store, on } = withGame();
  for (const index of [0, 1]) on('storyPaint', { index, kind: 'path' });
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 1, changes: { foes: [{ strength: 1 }] } });
  on('storyPlay');
  on('storyStep', { index: 1 });
  const [story] = store.state.stories;
  assert.deepStrictEqual(story.party, []);
  assert.deepStrictEqual(Object.keys(story.test.battle.heroes[0]).filter((k) => ['age', 'art', 'name'].includes(k)), []);
  const again = core.normalize(JSON.parse(JSON.stringify(store.state))).stories[0];
  assert.deepStrictEqual([again.test.battle.heroes.length, again.test.battle.heroes[0].unknown], [1, true]);
  for (let turn = 0; turn < 20 && store.state.stories[0].test.battle; turn += 1) on('storyFight', { move: 'strike', target: 0 });
  assert.deepStrictEqual(store.state.stories[0].test.beaten, [1]);
});

test('landing on a fight card starts a battle that can be won', () => {
  const { store, on, card, now } = withFight();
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
  assert.deepStrictEqual(game.tiles[1].foes, [{ name: '', strength: 1, unknown: true, role: 'r1' }]);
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

test('no way of casting puts a card on the wrong side of 18 in a role', () => {
  const core = require('../src/core');
  const { store, id, on } = withGame();
  add(store, { name: 'Elder', age: 25 });
  add(store, { name: 'Kid', age: 10 });
  const [elder, kid] = store.state.cards;
  for (const index of [0, 1]) on('storyPaint', { index, kind: 'path' });
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 0, changes: { cardId: elder.id } });
  on('storyEdit', { index: 1, changes: { cardId: kid.id, foes: [{ cardId: elder.id, strength: 1 }] } });
  const file = path.join(tmp(), 'ages.owlstory');
  store.exportStory(id, file);

  const other = new Store(tmp());
  add(other, { name: 'Grown', age: 30 });
  add(other, { name: 'Child', age: 12 });
  add(other, { name: 'Blank' });
  other.importStory(file);
  const [grown, child, blank] = other.state.cards.map((c) => c.id);
  const game = () => other.state.stories[0];
  const act = (action, args) => other.act(action, { id: game().id, ...args });
  const adult = game().tiles[0].role;
  const young = game().tiles[1].role;

  // Casting and recasting.
  for (const cardId of [child, blank]) assert.throws(() => act('storyCast', { role: adult, cardId }), /is an adult/);
  for (const cardId of [grown, blank]) assert.throws(() => act('storyCast', { role: young, cardId }), /under 18/);
  act('storyCast', { role: adult, cardId: grown });
  act('storyCast', { role: young, cardId: child });
  assert.throws(() => act('storyCast', { role: adult, cardId: child }), /is an adult/);

  // One place at a time, even after emptying it.
  assert.throws(() => act('storyEdit', { index: 0, changes: { cardId: child } }), /is an adult/);
  act('storyEdit', { index: 0, changes: { cardId: '' } });
  assert.throws(() => act('storyEdit', { index: 0, changes: { cardId: child } }), /is an adult/);
  assert.throws(() => act('storyEdit', { index: 1, changes: { cardId: grown } }), /under 18/);

  // Enemies, whether or not the role is sent back with them.
  const enemy = game().tiles[1].foes[0].role;
  assert.strictEqual(enemy, adult);
  assert.throws(() => act('storyEdit', { index: 1, changes: { foes: [{ cardId: child, strength: 1 }] } }), /is an adult/);

  // A card whose age changes leaves the role it no longer fits.
  act('storyCast', { role: adult, cardId: grown });
  other.act('cardTraits', { id: grown, age: '11' });
  assert.deepStrictEqual([game().tiles[0].cardId, game().tiles[0].unknown, game().tiles[1].foes[0].cardId], [undefined, true, undefined]);

  // A save that was altered by hand is put right when it is read.
  const raw = structuredClone(other.state);
  raw.stories[0].tiles[0].cardId = child;
  delete raw.stories[0].tiles[0].unknown;
  assert.strictEqual(core.normalize(raw).stories[0].tiles[0].cardId, undefined);

  act('storyAutoCast');
  assert.match(other.result, /Filled 0 of 1 empty role\. Role \d needs a card with an age of 18 or more\./);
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

test('shared stories hide names but not ordinary words, and gaps can be filled', async () => {
  const Story = require('../src/story');
  const Names = require('../src/names');
  const { store, id, on } = withGame();
  add(store, { name: 'Mira Vale', age: 20, gender: 'Female' });
  add(store, { name: 'Rook' });
  add(store, { name: 'Will' });
  const mira = store.state.cards.find((c) => c.name === 'Mira Vale');
  for (const index of [0, 1]) on('storyPaint', { index, kind: 'grass' });
  on('storyStart', { index: 0 });
  on('storyArt', { index: 0, bytes: fs.readFileSync(path.join(__dirname, 'pixel.png')) });
  on('storyTitle', { title: "Mira's road" });
  on('storyEdit', { index: 0, changes: { text: "MIRA VALE's key. Rook waits by the rookery for Lord Vex. Will you go? Ask Will, then Zed.", chest: 'Mira Vale key' } });
  on('storyEdit', { index: 1, changes: { cardId: mira.id, lines: 'I am Mira.', foes: [{ name: 'Lord Vex', strength: 2 }], needs: { item: 'Mira Vale key' } } });
  const before = JSON.stringify(store.state);
  const will = store.sharePreview('story', id, ['Zed']).rows.find((r) => r.name === 'Will');
  assert.deepStrictEqual([will.count, will.kept], [1, 1]);
  const file = path.join(tmp(), 'names.owlstory');
  store.exportStory(id, file, ['Zed']);
  assert.strictEqual(JSON.stringify(store.state), before);
  const sent = fs.readFileSync(file, 'utf8');
  assert.ok(!/mira|vale|\brook\b|vex|zed/i.test(sent), sent);

  const friend = new Store(tmp());
  friend.importStory(file);
  const game = () => friend.state.stories[0];
  const text = game().tiles[0].text;
  assert.match(text, /^\[Unknown character 1\]'s key\. \[Unknown character \d\] waits by the rookery for \[Unknown character 2\]\. Will you go\? Ask \[Unknown character \d\], then \[Unknown character \d\]\.$/);
  assert.strictEqual(new Set(text.match(/character \d/g)).size, 5);
  assert.strictEqual(game().title, "[Unknown character 1]'s road");
  assert.strictEqual(game().tiles[0].chest, game().tiles[1].needs.item);
  assert.strictEqual(game().tiles[0].wantsPicture, true);
  assert.deepStrictEqual(game().roles.r1, { age: 20, gender: 'Female' });
  add(friend, { name: 'Nova', age: 22, gender: 'Female' });
  const nova = friend.state.cards[0];
  friend.act('storyCast', { id: game().id, role: 'r1', cardId: nova.id });
  assert.strictEqual(Story.fill(game().tiles[1].lines[0], game(), friend.state.cards), 'I am Nova.');
  const talked = Story.rolesIn(game()).find((r) => r.count === 0);
  friend.act('storyCast', { id: game().id, role: talked.key, cardId: nova.id });
  assert.strictEqual(Story.fill(game().tiles[0].text, game(), friend.state.cards).split('Nova').length, 3);
  // A typed name works without a card, and does not travel either.
  friend.act('storyName', { id: game().id, role: 'r2', name: 'Bramble' });
  assert.ok(Story.fill(game().tiles[0].text, game(), friend.state.cards).includes('Bramble'));
  fs.rmSync(file, { force: true });
  friend.exportStory(game().id, file);
  assert.ok(!/bramble/i.test(fs.readFileSync(file, 'utf8')));
  // Sent on again, the friend's names stay behind too.
  fs.rmSync(file);
  friend.exportStory(game().id, file);
  assert.ok(!/nova/i.test(fs.readFileSync(file, 'utf8')));

  // A visual novel: the speaker's name goes everywhere it is written.
  const vn = JSON.parse(VN.json('Hana, is that you? Hanako is not Hana.'));
  vn.scenes[0].steps.push({ t: 'choice', prompt: "Hana's turn", options: [{ text: 'Call hana', goto: 's2' }] });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify(vn));
  await store.importVn(path.join(dir, 'in.json'));
  const slot = store.state.vns[0].id;
  store.exportVn(slot, path.join(dir, 'out.json'));
  const out = fs.readFileSync(path.join(dir, 'out.json'), 'utf8');
  assert.ok(!/\bhana\b/i.test(out) && out.includes('Hanako'), 'names out');
  const other = new Store(tmp());
  await other.importVn(path.join(dir, 'out.json'));
  const there = other.state.vns[0].id;
  assert.deepStrictEqual(other.vnSlots(there).map((s) => [s.n, s.name, s.line.length > 0]), [[1, '', true]]);
  other.act('vnName', { id: there, n: 1, name: 'Nova' });
  const played = new Store(other.dir).vnStory(there);
  assert.strictEqual(played.chars.c1.name, 'Nova');
  assert.strictEqual(played.scenes[0].steps[0].text, 'Nova, is that you? Hanako is not Nova.');
  other.exportVn(there, path.join(dir, 'again.json'));
  assert.ok(!fs.readFileSync(path.join(dir, 'again.json'), 'utf8').includes('Nova'));
  assert.deepStrictEqual(Names.numbers(other.vnFileStory(there), Names.novelWords), [1]);
  const again = JSON.parse(fs.readFileSync(path.join(dir, 'again.json'), 'utf8'));
  assert.strictEqual(again.chars.c1.name, '[Unknown character 1]');
  assert.deepStrictEqual(other.sharePreview('vn', there).rows, []);
});

test('a story file from before, with its picture, still imports', () => {
  const store = new Store(tmp());
  const file = path.join(tmp(), 'old.owlstory');
  const png = fs.readFileSync(path.join(__dirname, 'pixel.png')).toString('base64');
  fs.writeFileSync(file, JSON.stringify({ format: 'owl-story', version: 1, game: { title: 'Old', done: false, start: 0, maps: ['Map 1'], roles: {}, tiles: [{ kind: 'grass', art: 'a.png', foes: [{ name: 'Wolf', strength: 1 }] }, ...Array(95).fill(null)] }, art: { 'a.png': png } }));
  store.importStory(file);
  const [tile] = store.state.stories[0].tiles;
  assert.ok(fs.existsSync(store.artPath(tile.art)));
  assert.strictEqual(tile.foes[0].name, 'Wolf');
});

const hide = (names, text, added = []) => {
  const Names = require('../src/names');
  const r = Names.replacer([...names.map((name) => ({ name })), ...added.map((name) => ({ name, added: true }))], 1);
  return { out: r.scrub(text), r };
};

test('names match across apostrophe and accent forms', () => {
  assert.strictEqual(hide(["D'Arcy"], 'D’Arcy and D\'Arcy’s').out, '[Unknown character 1] and [Unknown character 1]’s');
  assert.strictEqual(hide(['D’Arcy'], "D'Arcy").out, '[Unknown character 1]');
  assert.strictEqual(hide(['Zo\u00e9'], 'Zoe\u0301 ran').out, '[Unknown character 1] ran');
  assert.strictEqual(hide(['Zoe'], 'Zoe\u0301 ran').out, 'Zoe\u0301 ran');
});

test('titles and common words of a longer name are not hidden alone', () => {
  const names = ['Dr. Kestrel', 'Aunt May', 'Officer Bo', 'Dark Baron', 'Red Riding', 'Mr. Finch'];
  const text = 'Dr. Lee, Mr. Ray, Aunt Flo and an Officer saw Dark clouds and A Red flag.';
  assert.strictEqual(hide(names, text).out, text);
  assert.strictEqual(hide(names, 'Dr. Kestrel met Dark Baron.').out, '[Unknown character 1] met [Unknown character 2].');
});

test('the exporter can force an everyday word, as a capitalised whole word', () => {
  assert.strictEqual(hide(['Will'], 'Will you? I will. Rose rose.').out, 'Will you? I will. Rose rose.');
  assert.strictEqual(hide(['Will'], 'Will you? I will. Willow.', ['Will']).out, '[Unknown character 1] you? I will. Willow.');
  assert.strictEqual(hide([], 'Rose rose.', ['Rose']).out, '[Unknown character 1] rose.');
  assert.strictEqual(hide([], 'V waved. v', ['V']).out, '[Unknown character 1] waved. v');
});

test('surnames are suggested, and join their character when asked for', () => {
  const first = hide(['Mira Stone'], 'Mira sat. Miss Stone left a stone.');
  assert.strictEqual(first.out, '[Unknown character 1] sat. Miss Stone left a stone.');
  assert.deepStrictEqual(first.r.rows().find((row) => row.suggest), { name: 'Stone', as: '', count: 0, kept: 1, suggest: true });
  assert.strictEqual(hide(['Mira Stone'], 'Mira sat. Miss Stone left a stone.', ['Stone']).out, '[Unknown character 1] sat. Miss [Unknown character 1] left a stone.');
});

test('a card named like a placeholder does not break one', () => {
  assert.strictEqual(hide(['character 1', '12'], '[Unknown character 12]').out, '[Unknown character 12]');
});

test('names leave gender text and variable names too', async () => {
  const { store, id, on } = withGame();
  add(store, { name: 'Mira', gender: 'friend of Mira', age: 30 });
  on('storyPaint', { index: 0, kind: 'grass' });
  on('storyStart', { index: 0 });
  on('storyEdit', { index: 0, changes: { cardId: store.state.cards[0].id, lines: 'Hi.' } });
  const file = path.join(tmp(), 'g.owlstory');
  store.exportStory(id, file);
  assert.ok(!/mira/i.test(fs.readFileSync(file, 'utf8')));
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).game.roles.r1.gender, 'friend of someone');

  const vn = JSON.parse(VN.json('Trust is {Hana trust}.'));
  vn.vars = { 'Hana trust': 1 };
  vn.scenes[0].steps.push({ t: 'set', v: 'Hana trust', op: '+', val: '1' },
    { t: 'choice', prompt: '?', options: [{ text: 'Go', goto: 's2', set: { v: 'Hana trust', op: '=', val: '2' }, if: { v: 'Hana trust', op: '>', val: '0' } }] });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify(vn));
  await store.importVn(path.join(dir, 'in.json'));
  store.exportVn(store.state.vns[0].id, path.join(dir, 'out.json'));
  const out = fs.readFileSync(path.join(dir, 'out.json'), 'utf8');
  assert.ok(!/hana/i.test(out), out);
  const sent = JSON.parse(out);
  const [name] = Object.keys(sent.vars);
  assert.match(name, /^person \d+ trust$/);
  const steps = sent.scenes[0].steps;
  assert.ok(steps[0].text.includes(`{${name}}`));
  assert.strictEqual(steps.find((s) => s.t === 'set').v, name);
  const [option] = steps.find((s) => s.prompt === '?').options;
  assert.deepStrictEqual([option.set.v, option.if.v], [name, name]);
});

// ---- The visual novel editor ----

test('a visual novel written here is saved as the player reads it, and shares without names', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owl-vnedit-'));
  const store = new Store(path.join(dir, 'a'));
  add(store, { name: 'Hope', age: '30' });
  const card = store.state.cards[0];
  const id = store.vnNew('Night Walk');
  const edit = (action, args) => store.vnEdit(id, action, args);
  const who = edit('personAdd', { cardId: card.id });
  edit('lineAdd', { scene: 0, text: 'The lanterns are lit.' });
  edit('lineAdd', { scene: 0, who, text: 'Walk with me, said Hope.' });
  edit('choiceAdd', { scene: 0, text: 'Yes' });
  edit('choiceGoto', { scene: 0, choice: 0, goto: 'new' });
  edit('lineAdd', { scene: 1, who, text: 'Thank you.' });
  edit('background', { scene: 1, bytes: fs.readFileSync(path.join(__dirname, 'pixel.png')) });
  edit('personPicture', { who, bytes: fs.readFileSync(path.join(__dirname, 'pixel.png')) });
  assert.throws(() => edit('background', { scene: 0, bytes: Buffer.from('not a picture') }), /PNG/);
  assert.deepStrictEqual(store.vnMade(), [id]);
  edit('title', { title: 'Lantern Walk' });
  assert.strictEqual(store.state.vns[0].name, 'Lantern Walk');

  // Every change is on disk, and the player's own reader keeps all of it.
  const again = new Store(store.dir);
  const view = again.vnOutline(id);
  assert.deepStrictEqual(view.scenes.map((s) => s.lines.map((l) => l.text)), [['The lanterns are lit.', 'Walk with me, said Hope.'], ['Thank you.']]);
  assert.strictEqual(view.scenes[0].choices[0].goto, view.scenes[1].id);
  const played = again.vnStory(id);
  assert.deepStrictEqual(played.scenes[0].steps.map((s) => s.t), ['hide', 'say', 'show', 'say', 'choice', 'end']);
  assert.strictEqual(Object.keys(played.images).length, 2);

  // A story cut short on disk comes back as it was one change ago.
  const whole = fs.readFileSync(store.vnFile(id));
  fs.writeFileSync(store.vnFile(id), '{"app":');
  assert.strictEqual(new Store(store.dir).vnStory(id).scenes.length, 2);
  // Put back as it was: a file changed by anything but the game would be left on delete.
  fs.writeFileSync(store.vnFile(id), whole);

  const out = path.join(dir, 'out.json');
  store.held = null;
  store.exportVn(id, out);
  const text = fs.readFileSync(out, 'utf8');
  assert.ok(!text.includes('Hope') && !text.includes('"made"'), 'no name and not editable in the shared file');
  const other = new Store(path.join(dir, 'b'));
  await other.importVn(out);
  const there = other.state.vns[0].id;
  assert.deepStrictEqual(other.vnMade(), []);
  assert.throws(() => other.vnOutline(there), /written here/);
  // The part was written for an adult, so only adult cards are offered for it.
  for (const [name, age] of [['Kid', '12'], ['Grown', '25'], ['Ageless', '']]) {
    add(other, { name, age });
  }
  const [slot] = other.vnSlots(there);
  assert.strictEqual(slot.age, 30);
  assert.deepStrictEqual(slot.cards, [other.state.cards.find((c) => c.name === 'Grown').id]);

  store.act('vnDelete', { id });
  assert.deepStrictEqual(fs.readdirSync(store.vnDir), []);
});

test('the visual novel editor removes only what it is asked to', () => {
  const VnEdit = require('../src/vnedit');
  const story = VnEdit.blank('A');
  const who = VnEdit.apply(story, 'personAdd', { name: 'Nova' });
  VnEdit.apply(story, 'lineAdd', { scene: 0, who, text: 'one' });
  VnEdit.apply(story, 'lineAdd', { scene: 0, text: 'two' });
  assert.deepStrictEqual(VnEdit.outline(story).scenes[0].lines.map((l) => l.who), [who, who]);
  VnEdit.apply(story, 'lineMove', { scene: 0, line: 1, by: -1 });
  VnEdit.apply(story, 'next', { scene: 0, goto: 'new' });
  assert.throws(() => VnEdit.apply(story, 'lineDelete', { scene: 0, line: 5 }), /gone/);
  VnEdit.apply(story, 'sceneDelete', { scene: 1 });
  VnEdit.apply(story, 'personDelete', { who });
  const [scene] = VnEdit.outline(story).scenes;
  assert.deepStrictEqual([scene.next, scene.lines.map((l) => [l.who, l.text])], ['', [['', 'two'], ['', 'one']]]);
  assert.throws(() => VnEdit.apply(story, 'sceneDelete', { scene: 0 }), /one scene/);
});

test('a shared visual novel takes only what was ticked, and never character or card art', async () => {
  const { store } = withGame();
  const png = fs.readFileSync(path.join(__dirname, 'pixel.png'));
  // Other pictures: the same one with a different size written in its header.
  const sized = (n) => { const b = Buffer.from(png); b[19] = n; return b; };
  const src = (bytes) => `data:image/png;base64,${bytes.toString('base64')}`;
  const tagged = Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 7]), Buffer.from('tEXtMira\0xx\0\0\0\0', 'latin1'), png.subarray(33)]);
  const chunk = (id, body) => { const head = Buffer.alloc(8); head.write(id); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body]); };
  const wave = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', Buffer.alloc(16, 1)), chunk('LIST', Buffer.from('SECRETTAG!')), chunk('data', Buffer.alloc(4, 2))]);
  const wav = chunk('RIFF', wave).toString('base64');
  const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413, 5)]);
  const ape = Buffer.alloc(32);
  ape.write('APETAGEX');
  ape.writeUInt32LE(32 + 9, 12);
  const mp3 = Buffer.concat([Buffer.from('ID3\x04\0\0\0\0\0\x0aSECRETTAG!'), frame, frame, Buffer.from('SECRETTAG'), ape, Buffer.from(`TAG${'SECRETTAG'.padEnd(125)}`)]).toString('base64');
  const sound = (name, data, extra) => ({ name, kind: 'sfx', data, ...extra });

  add(store, { name: 'Mira Stone' });
  store.state.cards[0].art = store.addArt(sized(9));
  const vn = JSON.parse(VN.json('Hello.'));
  vn.images = {
    mira_stone: { name: 'mira_face', src: src(png) }, mira_room: { name: 'same', src: src(tagged) }, cardbg: { name: 'card', src: src(sized(9)) },
    cgface: { name: 'closeup', src: src(png) }, sky: { name: 'street', src: src(sized(3)) }, sea: { name: 'sea', src: src(sized(4)) },
  };
  vn.chars.c1.sprites = { calm: 'mira_stone' };
  vn.chars.c1.age = 25;
  vn.sounds = {
    vo_mira_stone: sound('a', wav), s2: sound('mira_hello', wav), s3: sound('MiraHello', wav), s4: sound('dialogue_1', wav), s5: sound('line01', wav),
    o1: sound('wind', Buffer.from('OggSxxxxARTIST=Mira').toString('base64')), m4: sound('bell', Buffer.from('\0\0\0\x18ftypM4A Mira').toString('base64')),
    rain: sound('rain', wav, { from: 'rain.wav' }), tune: sound('tune', mp3),
  };
  vn.scenes[0].id = 'mira_intro';
  vn.start = 'mira_intro';
  vn.scenes[0].steps = [...['mira_room', 'cardbg', 'sky', 'sea'].map((img) => ({ t: 'bg', img })), { t: 'cg', img: 'cgface' },
    ...Object.keys(vn.sounds).map((snd) => ({ t: 'sfx', snd })), { t: 'show', ch: 'c1', sp: 'calm' }, { t: 'say', who: 'c1', text: 'Hi.', sprite: 'calm' }, { t: 'goto', scene: 's2' }];
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify(vn));
  await store.importVn(path.join(dir, 'in.json'));
  const slot = store.state.vns[0].id;
  const mine = fs.readFileSync(store.vnFile(slot), 'utf8');
  const out = path.join(dir, 'out.json');
  const sent = (added) => { fs.rmSync(out, { force: true }); store.exportVn(slot, out, added); return JSON.parse(fs.readFileSync(out, 'utf8')); };

  // Nothing ticked: nothing goes.
  const none = sent();
  assert.deepStrictEqual([none.images, none.sounds], [{}, {}]);
  // Everything ticked, by hand: only what is nobody's goes.
  const media = store.sharePreview('vn', slot).media;
  assert.deepStrictEqual(media.filter((m) => !m.blocked).map((m) => m.id), ['i:sky', 'i:sea', 's:rain', 's:tune']);
  assert.match(media.find((m) => m.id === 's:o1').blocked, /cannot be removed/);
  const all = sent(media.map((m) => `keep:${m.id}`));
  assert.deepStrictEqual([Object.keys(all.images), Object.keys(all.sounds), all.chars.c1.sprites], [['p1', 'p2'], ['a1', 'a2'], {}]);
  assert.deepStrictEqual(all.scenes[0].steps.filter((s) => s.t === 'bg').map((s) => s.img), ['', '', 'p1', 'p2']);
  assert.deepStrictEqual([all.start, all.scenes[0].id, all.scenes[0].steps.at(-1).scene], ['s1', 's1', 's2']);
  assert.ok(!/mira|stone|street|rain|voice|dialog/i.test(JSON.stringify(all)));
  for (const one of Object.values(all.sounds)) assert.ok(!/SECRETTAG|APETAGEX/.test(Buffer.from(one.data, 'base64').toString('latin1')));
  assert.deepStrictEqual(Buffer.from(all.sounds.a2.data, 'base64'), Buffer.concat([frame, frame]));
  assert.strictEqual(fs.readFileSync(store.vnFile(slot), 'utf8'), mine);
  sent(media.map((m) => `keep:${m.id}`));

  // The importer's own card fills the gap, if its age fits.
  const other = new Store(tmp());
  await other.importVn(out);
  const there = other.state.vns[0].id;
  add(other, { name: 'Nova', age: 30 });
  add(other, { name: 'Kid', age: 9 });
  other.act('vnName', { id: there, n: 1, name: 'Nova' });
  const played = other.vnStory(there);
  assert.ok(played.images[played.chars.c1.sprites.main].src.startsWith('data:image/'));
  other.act('vnName', { id: there, n: 1, name: 'Kid' });
  assert.deepStrictEqual(other.vnStory(there).chars.c1.sprites, {});
});

test('a save over 300 MB backs up and restores, and no story game is taken past the limit', () => {
  const store = new Store(tmp());
  add(store, { name: 'Nova' });
  const say = 'x'.repeat(600);
  const tile = { kind: 'grass', text: say, lines: Array(40).fill(say) };
  const game = { title: 'Long', maps: Array(10).fill('m'), tiles: Array(960).fill(tile) };
  const story = core.normalize({ ...core.emptyState(), stories: [{ ...game, id: 'a' }] }).stories[0];
  store.state.stories = Array.from({ length: 14 }, (_, i) => ({ ...story, id: `s${i}` }));
  store.write();
  assert.ok(fs.statSync(store.file).size > 310 * 1024 * 1024);
  const dir = tmp();
  store.backup(path.join(dir, 'big.json'));
  const other = new Store(tmp());
  other.restore(path.join(dir, 'big.json'));
  assert.strictEqual(other.state.stories.length, 14);
  assert.strictEqual(other.state.cards[0].name, 'Nova');

  // One more of the largest games would pass the limit: refused, and nothing changes.
  fs.writeFileSync(path.join(dir, 'one.json'), JSON.stringify({ format: 'owl-story', version: 1, game: { ...game, tiles: Array(960).fill(tile) }, art: {} }));
  fs.truncateSync(other.file, 390 * 1024 * 1024);
  assert.throws(() => other.importStory(path.join(dir, 'one.json')), /not room for this game/);
  assert.strictEqual(other.state.stories.length, 14);
  fs.truncateSync(other.file, 501 * 1024 * 1024);
  assert.throws(() => other.backup(path.join(dir, 'no.json')), /too large for a backup/);
  assert.ok(!fs.existsSync(path.join(dir, 'no.json')));
  for (const d of [dir, store.dir, other.dir]) fs.rmSync(d, { recursive: true, force: true });
});

test('a picked picture is read where the player keeps it, and no copy is made', () => {
  const store = new Store(tmp());
  const home = tmp();
  const pictures = path.join(home, 'pictures');
  fs.mkdirSync(pictures);
  const mine = ['a.png', 'b.png'].map((name) => path.join(pictures, name));
  for (const file of mine) fs.writeFileSync(file, PNG);
  for (const [i, file] of mine.entries()) store.act('saveCard', { card: { name: `C${i}` }, picked: file });
  assert.deepStrictEqual(fs.readdirSync(store.artDir), []);
  assert.strictEqual(store.artPath(store.state.cards[0].art), mine[0]);

  // Backups and shared files carry the picture and no path; deleting a card leaves the file.
  const dir = tmp();
  store.backup(path.join(dir, 'b.json'));
  store.exportCards(path.join(dir, 'c.owlcards'));
  for (const name of ['b.json', 'c.owlcards']) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.ok(text.includes(PNG.toString('base64')) && !text.includes(home));
  }
  assert.ok(!fs.readFileSync(store.file, 'utf8').includes(home));
  store.restore(path.join(dir, 'b.json'));
  assert.deepStrictEqual(fs.readdirSync(store.artDir), []);

  // Moved together: a stand-in, a backup that says so and still restores, then found at once.
  const moved = path.join(home, 'moved');
  fs.renameSync(pictures, moved);
  assert.deepStrictEqual(store.missingArt(), ['a.png', 'b.png']);
  assert.throws(() => store.exportCards(path.join(dir, 'd.owlcards')), /C0 is missing/);
  assert.deepStrictEqual(store.backup(path.join(dir, 'e.json')), ['C0', 'C1']);
  store.restore(path.join(dir, 'e.json'));
  assert.deepStrictEqual(store.findArt(path.join(moved, 'a.png')), { found: 2, left: 0 });
  store.act('deleteCard', { id: store.state.cards[0].id });
  assert.ok(fs.existsSync(path.join(moved, 'a.png')));

  // A file from elsewhere cannot name a file of ours to be read.
  const secret = path.join(home, 'secret.png');
  fs.writeFileSync(secret, PNG);
  const other = new Store(tmp());
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'b.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify({ ...data, links: { [data.state.cards[0].art]: { path: secret, size: PNG.length } } }));
  other.restore(path.join(dir, 'bad.json'));
  assert.deepStrictEqual(other.links, {});
});

test('a crafted tag or block size is refused, never looped over', () => {
  // Run apart, so that a loop fails the test instead of stopping it.
  const script = `
    const p = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'picmeta'))});
    const le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
    const sized = (id, n) => Buffer.concat([Buffer.from(id), le(n)]);
    const ape = (size, flags = 0) => Buffer.concat([Buffer.alloc(40, 1), Buffer.from('APETAGEX'), le(2000), le(size), le(0), le(flags), Buffer.alloc(8)]);
    const sounds = {
      apeZero: ape(0), apeShort: ape(31), apeLong: ape(5000), apeNegative: ape(0xffffffff), apeHeader: ape(60, 0x80000000),
      id3Zero: Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, 0]), Buffer.alloc(20)]),
      id3Long: Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 127, 127, 127, 127]), Buffer.alloc(20)]),
      wavZero: Buffer.concat([sized('RIFF', 20), Buffer.from('WAVE'), sized('LIST', 0)]),
      flacZero: Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(8)]),
    };
    const pictures = {
      jpegZero: Buffer.from([255, 216, 255, 224, 0, 0, 255, 217]),
      jpegOne: Buffer.from([255, 216, 255, 254, 0, 1, 255, 217]),
      webpZero: Buffer.concat([sized('RIFF', 12), Buffer.from('WEBP'), sized('VP8 ', 0)]),
    };
    for (const [name, data] of Object.entries(sounds)) if (p.sound(data) !== null) throw new Error(name);
    for (const [name, data] of Object.entries(pictures)) if (p.strip(data).length) throw new Error(name);
    // Frames inside frames are not followed down.
    let deep = Buffer.alloc(0);
    for (let i = 0; i < 5000; i++) deep = Buffer.concat([sized('ANMF', 16 + deep.length), Buffer.alloc(16), deep]);
    p.strip(Buffer.concat([sized('RIFF', 4 + deep.length), Buffer.from('WEBP'), deep]));
    p.strip(Buffer.from('89504e470d0a1a0a00000000', 'hex'));
    process.stdout.write('ok');`;
  assert.strictEqual(require('node:child_process').execFileSync(process.execPath, ['-e', script], { timeout: 20000 }).toString(), 'ok');
});

const aGame = () => {
  const game = { title: 'Quest', done: true, start: 0, maps: ['M'], tiles: Array(96).fill(null), roles: {} };
  game.tiles[0] = { kind: 'grass', text: 'WORDS-OF-THE-STORY' };
  game.tiles[1] = { kind: 'grass', role: 'r1', unknown: true, lines: ['hi'] };
  return JSON.stringify({ format: 'owl-story', version: 1, game, art: {} });
};

test('a cartridge is played from its own file and leaves only what the player did', async () => {
  const store = new Store(tmp());
  const dir = tmp();
  add(store, { name: 'Nova', age: 30 });
  const card = store.state.cards[0].id;
  const file = path.join(dir, 'quest.owlstory');
  fs.writeFileSync(file, aGame());

  const { id } = await store.insertCart(file);
  store.act('storyCast', { id, role: 'r1', cardId: card });
  store.act('storyPlay', { id });
  store.act('storyStep', { id, index: 1 });
  assert.throws(() => store.act('storyTitle', { id, title: 'x' }), /cartridge/);
  const saved = () => fs.readFileSync(store.file, 'utf8');
  assert.ok(!saved().includes('WORDS-OF-THE-STORY') && !saved().includes(dir));
  // Closing and opening the game puts it back where it was.
  assert.strictEqual(new Store(store.dir).state.stories[0].play.at, 1);
  store.backup(path.join(dir, 'b.json'));
  assert.ok(!fs.readFileSync(path.join(dir, 'b.json'), 'utf8').includes('WORDS-OF-THE-STORY'));

  store.ejectCart('story', id);
  assert.deepStrictEqual([store.state.stories, store.cartList().map((c) => c.title)], [[], ['Quest']]);
  assert.ok(fs.existsSync(file));
  await store.insertCart(file);
  assert.deepStrictEqual([store.state.stories[0].play.at, store.state.stories[0].tiles[1].cardId, store.cartList()], [1, card, []]);

  // Moved away: it waits, nothing kept is lost.
  fs.renameSync(file, `${file}.away`);
  const later = new Store(store.dir);
  assert.deepStrictEqual([later.state.stories, later.cartList().length], [[], 1]);
  later.write();
  fs.renameSync(`${file}.away`, file);
  assert.strictEqual(new Store(store.dir).state.stories[0].play.at, 1);

  // A visual novel: nothing is copied, saves come back, and an imported copy is written out first.
  const vn = { app: 'sudo-make-vn', kind: 'vn', v: 1, name: 'Novel', start: 's', chars: {}, images: {}, sounds: {}, vars: [], scenes: [{ id: 's', name: 's', steps: [{ t: 'say', who: '', text: 'Hi.' }] }] };
  const novel = path.join(dir, 'n.json');
  fs.writeFileSync(novel, JSON.stringify(vn));
  const got = await store.insertCart(novel);
  assert.deepStrictEqual(fs.readdirSync(store.vnDir), []);
  store.act('vnKeep', { id: got.id, key: 'slot1', value: 'SAVE' });
  await store.vnLoad(got.id);
  assert.strictEqual(store.vnStory(got.id).name, 'Novel');
  store.ejectCart('vn', got.id);
  await store.insertCart(novel);
  assert.strictEqual(store.state.vns[0].saves.slot1, 'SAVE');
  store.act('vnDelete', { id: store.state.vns[0].id });
  assert.ok(fs.existsSync(novel));

  await store.importVn(novel);
  const copied = store.state.vns[0].id;
  store.act('vnKeep', { id: copied, key: 'auto', value: 'HERE' });
  assert.throws(() => store.ejectCart('vn', copied), /new file/);
  assert.throws(() => store.ejectCart('vn', copied, novel), /new file/);
  store.ejectCart('vn', copied, path.join(dir, 'out.json'));
  assert.deepStrictEqual(fs.readdirSync(store.vnDir), []);
  await store.insertCart(path.join(dir, 'out.json'));
  assert.strictEqual(store.state.vns[0].saves.auto, 'HERE');
});

test('one profile ejecting a cartridge leaves another that uses the same file alone', async () => {
  const root = tmp();
  const profiles = new Profiles(root);
  const file = path.join(root, 'quest.owlstory');
  fs.writeFileSync(file, aGame());
  const a = profiles.create('A');
  const b = profiles.create('B');
  for (const id of [a, b]) {
    const store = profiles.open(id);
    const got = await store.insertCart(file);
    store.act('storyPlay', { id: got.id });
    profiles.discard(store); // switching away ejects nothing
  }
  const one = profiles.open(a);
  assert.strictEqual(one.state.stories.length, 1);
  one.ejectCart('story', one.state.stories[0].id);
  const two = profiles.open(b);
  assert.deepStrictEqual([two.state.stories.length, two.state.stories[0].play.at, two.cartList()], [1, 0, []]);
  assert.strictEqual(profiles.open(a).state.stories.length, 0);
  assert.ok(fs.existsSync(file));
});

const ONE_PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('backups, card files and cartridges can be zips, and come back the same', async () => {
  const store = new Store(tmp());
  const dir = tmp();
  add(store, { name: 'Nova', age: 30 });
  const zip = path.join(dir, 'b.zip');
  store.backup(zip);
  assert.strictEqual(fs.readFileSync(zip).readUInt32LE(0), 0x04034b50);
  const other = new Store(tmp());
  await other.fromZip(zip, (file) => other.restore(file));
  assert.strictEqual(other.state.cards[0].name, 'Nova');
  store.exportCards(path.join(dir, 'c.zip'));
  const third = new Store(tmp());
  assert.strictEqual((await third.fromZip(path.join(dir, 'c.zip'), (file) => third.importCards(file))).added, 1);

  // A damaged one is refused and leaves nothing behind.
  const bytes = fs.readFileSync(zip);
  bytes[60] ^= 255;
  fs.writeFileSync(path.join(dir, 'bad.zip'), bytes);
  await assert.rejects(other.fromZip(path.join(dir, 'bad.zip'), (file) => other.restore(file)), /zip file/);
  assert.ok(!fs.existsSync(path.join(other.dir, 'unzip.tmp')));

  const file = path.join(dir, 'quest.owlstory');
  fs.writeFileSync(file, aGame());
  const { id } = await store.insertCart(file);
  store.ejectCart('story', id);
  const vn = { app: 'sudo-make-vn', kind: 'vn', v: 1, name: 'Novel', start: 's', chars: {}, images: {}, sounds: {}, vars: [], scenes: [{ id: 's', name: 's', steps: [{ t: 'say', who: '', text: 'Hi.' }] }] };
  fs.writeFileSync(path.join(dir, 'n.json'), JSON.stringify(vn));
  await store.importVn(path.join(dir, 'n.json'));
  store.ejectCart('vn', store.state.vns[0].id, path.join(dir, 'novel.zip'));
  await store.insertCart(path.join(dir, 'novel.zip'));
  assert.strictEqual(store.state.vns[0].name, 'Novel');
});

test('an ejected profile leaves only a file, and comes back as a new one', async () => {
  const root = tmp();
  const dir = tmp();
  const profiles = new Profiles(root);
  for (const ending of ['owlprofile', 'zip']) {
    const id = profiles.create(ending);
    const store = profiles.open(id);
    add(store, { name: 'Nova', age: 30 });
    const art = store.state.cards[0].art;
    // A missing picture, or a file already there, removes nothing.
    const kept = fs.readFileSync(path.join(store.artDir, art));
    fs.rmSync(path.join(store.artDir, art));
    await assert.rejects(profiles.ejectProfile(id, path.join(dir, `a.${ending}`)), /Nothing was removed/);
    fs.writeFileSync(path.join(store.artDir, art), kept);
    fs.writeFileSync(path.join(dir, `taken.${ending}`), 'x');
    await assert.rejects(profiles.ejectProfile(id, path.join(dir, `taken.${ending}`)), /Nothing was removed/);

    const out = path.join(dir, `a.${ending}`);
    await profiles.ejectProfile(id, out);
    assert.ok(!profiles.info(id) && fs.existsSync(out));
    profiles.create(ending); // the name has been taken since
    assert.strictEqual(await profiles.bringBackProfile(out), `${ending} (2)`);
    const back = profiles.open(profiles.list().find((p) => p.name === `${ending} (2)`).id);
    assert.strictEqual(back.state.cards[0].name, 'Nova');
    assert.ok(fs.existsSync(back.artPath(art)) && fs.existsSync(out));
  }
  const plain = path.join(dir, 'plain.json');
  profiles.open(profiles.list()[0].id).backup(plain);
  const count = profiles.list().length;
  await assert.rejects(profiles.bringBackProfile(plain), /Restore a backup/);
  assert.strictEqual(profiles.list().length, count);
});

test('missing pictures are looked for in the folders inside, never through a link or very deep', () => {
  const store = new Store(tmp());
  const home = tmp();
  const outside = tmp();
  const mine = ['a.png', 'b.png', 'c.png', 'd.png'].map((name) => path.join(home, name));
  for (const file of mine) fs.writeFileSync(file, PNG);
  for (const [i, file] of mine.entries()) store.act('saveCard', { card: { name: `C${i}` }, picked: file });
  const put = path.join(home, 'new');
  const inside = path.join(put, 'x', 'y');
  const deep = path.join(put, '1', '2', '3', '4', '5', '6');
  fs.mkdirSync(inside, { recursive: true });
  fs.mkdirSync(deep, { recursive: true });
  fs.renameSync(mine[0], path.join(put, 'a.png'));
  fs.renameSync(mine[1], path.join(inside, 'b.png'));
  fs.renameSync(mine[2], path.join(outside, 'c.png'));
  fs.symlinkSync(outside, path.join(put, 'link'));
  fs.renameSync(mine[3], path.join(deep, 'd.png'));
  assert.deepStrictEqual(store.findArt(path.join(put, 'a.png')), { found: 2, left: 2 });
  assert.strictEqual(store.artPath(store.state.cards[1].art), path.join(inside, 'b.png'));
});

test('a damaged save is never ejected, and is kept', async () => {
  const profiles = new Profiles(tmp());
  const dir = tmp();
  const id = profiles.create('Hurt');
  add(profiles.open(id), { name: 'Nova', age: 30 });
  const save = path.join(profiles.dir(id), 'save.json');
  for (const bad of ['{"cards":[', '{"cards":[{}]}']) {
    fs.writeFileSync(save, bad);
    for (let i = 0; i < 2; i++) await assert.rejects(profiles.ejectProfile(id, path.join(dir, 'x.owlprofile')), /Nothing was removed/);
    assert.strictEqual(fs.readFileSync(save, 'utf8'), bad);
  }
  fs.writeFileSync(save, '{');
  profiles.open(id); // playing it moves the bad file aside
  for (let i = 0; i < 2; i++) await assert.rejects(profiles.ejectProfile(id, path.join(dir, 'x.owlprofile')), /damaged/);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  assert.ok(profiles.info(id));
});

test('deleting never follows a link, and takes only what the game made', () => {
  const profiles = new Profiles(tmp());
  const theirs = tmp();
  const precious = ['11111111-1111-4111-8111-111111111111.png', '22222222-2222-4222-8222-222222222222.json', 'diary.txt'];
  for (const name of precious) fs.writeFileSync(path.join(theirs, name), PNG);
  const id = profiles.create('Linked');
  const store = profiles.open(id);
  const at = profiles.dir(id);
  for (const name of ['art', 'vn']) {
    fs.rmSync(path.join(at, name), { recursive: true });
    fs.symlinkSync(theirs, path.join(at, name));
  }
  fs.symlinkSync(theirs, path.join(at, 'vn-cache'));
  store.removeUnusedArt();
  store.removeUnusedVns();
  fs.writeFileSync(path.join(at, 'note.txt'), 'mine');
  profiles.remove(id);
  assert.deepStrictEqual(fs.readdirSync(theirs).sort(), precious.sort());
  assert.ok(!profiles.info(id) && fs.existsSync(path.join(at, 'note.txt')));
  // A file beside a backup is not written over.
  const out = path.join(tmp(), 'b.zip');
  for (const end of ['.plain', '.part']) fs.writeFileSync(out + end, 'mine');
  new Store(tmp()).backup(out);
  for (const end of ['.plain', '.part']) assert.strictEqual(fs.readFileSync(out + end, 'utf8'), 'mine');
});

const twin = () => JSON.stringify({ app: 'sudo-make-vn', kind: 'vn', v: 1, name: 'Twin', start: 's', chars: {}, images: {}, sounds: {}, vars: [], scenes: [{ id: 's', name: 's', steps: [{ t: 'say', who: '', text: 'TWIN-WORDS' }] }] });

test('two identical novels ejected as cartridges each keep their own saves, and can be cast', async () => {
  const store = new Store(tmp());
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'n.json'), twin());
  const ends = ['json', 'json', 'zip'];
  for (const [i, end] of ends.entries()) {
    await store.importVn(path.join(dir, 'n.json'));
    const slot = store.state.vns[0].id;
    store.act('vnKeep', { id: slot, key: 'auto', value: `SAVE${i}` });
    store.ejectCart('vn', slot, path.join(dir, `out${i}.${end}`));
  }
  for (const [i, end] of ends.entries()) await store.insertCart(path.join(dir, `out${i}.${end}`));
  assert.deepStrictEqual(store.state.vns.map((v) => v.saves.auto), ['SAVE0', 'SAVE1', 'SAVE2']);
  await store.vnLoad(store.state.vns[1].id);
  assert.deepStrictEqual(store.vnSlots(store.state.vns[1].id), []);
});

test('eject means eject: nothing of the cartridge stays, and a crash leaves nothing either', async () => {
  const root = tmp();
  const profiles = new Profiles(root);
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'n.json'), twin());
  const store = profiles.open(profiles.create('One'));
  await store.importVn(path.join(dir, 'n.json'));
  const cache = path.join(store.dir, 'vn-cache');
  fs.mkdirSync(path.join(cache, 'share'), { recursive: true });
  Safe.keepScratch(cache, 'picture', 'x');
  store.ejectCart('vn', store.state.vns[0].id, path.join(dir, 'out.json'));
  assert.ok(!fs.existsSync(cache));
  const held = [store.file, `${store.file}.bak`].map((f) => fs.readFileSync(f, 'utf8')).join('');
  assert.ok(!held.includes('TWIN-WORDS') && fs.readdirSync(store.vnDir).length === 0);
  fs.mkdirSync(cache);
  Safe.keepScratch(cache, 'picture', 'x');
  new Profiles(root); // started again after a crash, before any profile is opened
  assert.ok(!fs.existsSync(cache));
});

test('nothing is removed until the written file is on the disk', async () => {
  const profiles = new Profiles(tmp());
  const dir = tmp();
  const id = profiles.create('Kept');
  const store = profiles.open(id);
  add(store, { name: 'Nova', age: 30 });
  fs.writeFileSync(path.join(dir, 'n.json'), twin());
  await store.importVn(path.join(dir, 'n.json'));
  const vn = store.state.vns[0].id;
  const real = fs.fsyncSync;
  fs.fsyncSync = () => { throw new Error('disk gone'); };
  try {
    assert.throws(() => store.ejectCart('vn', vn, path.join(dir, 'c.json')), /disk gone/);
    await assert.rejects(profiles.ejectProfile(id, path.join(dir, 'p.owlprofile')), /disk gone/);
  } finally {
    fs.fsyncSync = real;
  }
  assert.ok(profiles.info(id) && fs.existsSync(store.vnFile(vn)) && store.state.vns.length === 1);
});

test('a cartridge file changed without changing its size is not taken for the same one', async () => {
  const store = new Store(tmp());
  const file = path.join(tmp(), 'n.json');
  const long = twin().replace('TWIN-WORDS', 'a'.repeat(500000));
  fs.writeFileSync(file, long);
  const { id } = await store.insertCart(file);
  const changed = Buffer.from(long);
  changed[long.indexOf('aaaa') + 5000] = 98;
  fs.writeFileSync(file, changed);
  await assert.rejects(store.vnLoad(id), /moved or changed/);
});

test('only files the game recorded making are removed, whatever they are called', () => {
  const profiles = new Profiles(tmp());
  const id = profiles.create('Mine');
  const store = profiles.open(id);
  add(store, { name: 'Nova', age: 30 });
  const mine = ['my-holiday.png', '33333333-3333-4333-8333-333333333333.png'].map((n) => path.join(store.artDir, n));
  for (const file of mine) fs.writeFileSync(file, PNG);
  const art = store.state.cards[0].art;
  store.act('deleteCard', { id: store.state.cards[0].id });
  assert.ok(!fs.existsSync(path.join(store.artDir, art)) && mine.every((f) => fs.existsSync(f)));
  profiles.remove(id);
  assert.ok(!profiles.info(id) && mine.every((f) => fs.existsSync(f)));
});

test('eject keeps a profile with a damaged character, and gets past an old damaged file by keeping it', async () => {
  const profiles = new Profiles(tmp());
  const dir = tmp();
  const id = profiles.create('Old');
  const store = profiles.open(id);
  add(store, { name: 'Nova', age: 30 });
  const good = fs.readFileSync(store.file, 'utf8');
  const raw = JSON.parse(good);
  raw.characters.push({ id: 'x', cardId: 'gone' });
  fs.writeFileSync(store.file, JSON.stringify(raw));
  await assert.rejects(profiles.ejectProfile(id, path.join(dir, 'a.owlprofile')), /characters.*Nothing was removed/);
  fs.writeFileSync(store.file, good);
  fs.writeFileSync(`${store.file}.damaged-5`, 'OLD-BYTES');
  assert.strictEqual(await profiles.ejectProfile(id, path.join(dir, 'a.owlprofile')), 1);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'a.owlprofile.save.json.damaged-5'), 'utf8'), 'OLD-BYTES');
  assert.ok(!profiles.info(id));
});

test('nothing the player keeps is deleted, moved or written over, whatever the game does', async () => {
  const theirs = tmp();
  const root = tmp();
  const out = tmp();
  fs.mkdirSync(path.join(theirs, 'moved'));
  for (const name of ['a.png', 'b.png', 'moved/c.png']) fs.writeFileSync(path.join(theirs, name), PNG);
  fs.writeFileSync(path.join(theirs, 'notes.txt'), 'mine');
  fs.writeFileSync(path.join(theirs, 'novel.json'), twin());
  fs.writeFileSync(path.join(theirs, 'quest.owlstory'), aGame());
  const snapshot = () => fs.readdirSync(theirs, { recursive: true }).sort().map((n) => {
    const at = path.join(theirs, n);
    return fs.statSync(at).isDirectory() ? n : `${n} ${fs.statSync(at).mtimeMs} ${fs.readFileSync(at).toString('base64')}`;
  });
  const before = snapshot();

  const profiles = new Profiles(root);
  const id = profiles.create('Player');
  const store = profiles.open(id);
  const link = (name) => {
    store.act('saveCard', { card: { name, age: 30 }, picked: path.join(theirs, name) });
    return store.state.cards.find((c) => c.name === name).id;
  };
  const card = link('a.png');
  link('b.png');
  profiles.send(store, link('moved/c.png'), { name: 'Other' }, true);
  store.act('deleteCard', { id: card });
  await store.importVn(path.join(theirs, 'novel.json'));
  store.act('vnDelete', { id: store.state.vns[0].id });
  for (const file of ['novel.json', 'quest.owlstory']) await store.insertCart(path.join(theirs, file));
  const vn = store.state.vns[0].id;
  await store.vnLoad(vn);
  store.ejectCart('vn', vn);
  store.ejectCart('story', store.state.stories[0].id);
  await store.insertCart(path.join(theirs, 'quest.owlstory'));
  store.act('storyDelete', { id: store.state.stories[0].id });
  for (const record of store.cartList()) store.forgetCart(record.key);
  // Saving or exporting onto a file of theirs is refused.
  const theirFile = path.join(theirs, 'a.png');
  assert.throws(() => store.backup(theirFile), /already there/);
  assert.throws(() => store.exportCards(theirFile), /already there/);
  await store.insertCart(path.join(theirs, 'quest.owlstory'));
  assert.throws(() => store.exportStory(store.state.stories[0].id, theirFile), /already there/);
  await assert.rejects(profiles.ejectProfile(id, theirFile), /Nothing was removed/);
  const backup = path.join(out, 'b.zip');
  store.backup(backup);
  await store.fromZip(backup, (file) => store.restore(file));
  assert.throws(() => store.findArt(theirFile), /missing pictures/);
  await profiles.ejectProfile(id, path.join(out, 'p.owlprofile'));
  await profiles.bringBackProfile(path.join(out, 'p.owlprofile'));
  for (const one of profiles.list()) profiles.remove(one.id);
  const guest = profiles.guest();
  guest.act('saveCard', { card: { name: 'G', age: 30 }, picked: theirFile });
  profiles.discard(guest);
  new Profiles(root);
  assert.deepStrictEqual(snapshot(), before);
});

test('a restore never writes over a file the game did not make, and old pictures alone move to a profile', () => {
  const store = new Store(tmp());
  add(store, { name: 'Nova', age: 30 });
  const out = path.join(tmp(), 'b.json');
  store.backup(out);
  const other = new Store(tmp());
  const at = path.join(other.artDir, store.state.cards[0].art);
  fs.writeFileSync(at, 'theirs');
  assert.throws(() => other.restore(out), /in the way/);
  assert.strictEqual(fs.readFileSync(at, 'utf8'), 'theirs');

  const root = tmp();
  fs.copyFileSync(store.file, path.join(root, 'save.json'));
  fs.cpSync(store.artDir, path.join(root, 'art'), { recursive: true });
  fs.writeFileSync(path.join(root, 'art', 'holiday.png'), PNG);
  new Profiles(root);
  assert.deepStrictEqual(fs.readdirSync(path.join(root, 'art')), ['holiday.png']);
});

test('a file is deleted only if the game listed it and it still holds what the game wrote', async () => {
  const root = tmp();
  const profiles = new Profiles(root);
  const id = profiles.create('Mine');
  const store = profiles.open(id);
  const at = (name) => path.join(store.dir, name);
  const card = (name) => { add(store, { name, age: 30 }); return store.state.cards.find((c) => c.name === name); };
  card('Keep');
  // A retired picture name, and a picture of ours the player changed.
  const gone = card('Gone');
  store.act('deleteCard', { id: gone.id });
  fs.writeFileSync(at(`art/${gone.art}`), 'theirs');
  const changed = card('Changed');
  fs.writeFileSync(at(`art/${changed.art}`), 'theirs now');
  store.act('deleteCard', { id: changed.id });
  // A picture picked from the art folder stays with its card.
  const first = card('First');
  store.act('saveCard', { card: { name: 'Second', age: 30 }, picked: at(`art/${first.art}`) });
  store.act('deleteCard', { id: first.id });
  assert.ok(fs.existsSync(store.artPath(store.state.cards.find((c) => c.name === 'Second').art)));
  // Names the game uses itself.
  const mine = ['settings.json', 'before-restore.json', 'unzip.tmp', 'save.json.tmp', 'save.json.damaged-9', `art/${gone.art}`, `art/${changed.art}`];
  for (const name of mine.slice(0, 5)) fs.writeFileSync(at(name), 'theirs');
  fs.writeFileSync(path.join(root, 'bring-back.tmp'), 'theirs');
  store.write();
  await assert.rejects(profiles.bringBackProfile(at('settings.json')));
  profiles.remove(id);
  assert.deepStrictEqual(mine.filter((n) => !fs.existsSync(at(n)) || !fs.readFileSync(at(n), 'utf8').startsWith('theirs')), []);
  assert.strictEqual(fs.readFileSync(path.join(root, 'bring-back.tmp'), 'utf8'), 'theirs');
  assert.ok(!profiles.info(id));
});

test('a profile from before the list is removed whole, and a cartridge can be cast straight away', async () => {
  const profiles = new Profiles(tmp());
  const id = profiles.create('Old');
  const store = profiles.open(id);
  add(store, { name: 'Nova', age: 30 });
  fs.rmSync(path.join(store.dir, 'made.txt'));
  profiles.remove(id);
  assert.ok(!fs.existsSync(store.dir));

  const other = new Store(tmp());
  const file = path.join(tmp(), 'n.json');
  fs.writeFileSync(file, twin());
  const got = await other.insertCart(file);
  assert.deepStrictEqual(new Store(other.dir).vnSlots(got.id), []);
});

test('power lost during a save leaves no half-removed profile behind', () => {
  const real = fs.renameSync;
  // Lost just before, and just after, the new save takes its place.
  for (const after of [false, true]) {
    const profiles = new Profiles(tmp());
    const id = profiles.create('Cut');
    const store = profiles.open(id);
    add(store, { name: 'Nova', age: 30 });
    let dead = false;
    fs.renameSync = (from, to) => {
      if (dead) throw new Error('power lost');
      if (to === store.file) {
        dead = true;
        if (!after) throw new Error('power lost');
      }
      return real(from, to);
    };
    try {
      assert.throws(() => add(store, { name: 'Vega', age: 31 }), /power lost/);
    } finally {
      fs.renameSync = real;
    }
    profiles.remove(id);
    assert.deepStrictEqual(profiles.list(), []);
    assert.ok(!fs.existsSync(store.file) && !fs.existsSync(`${store.file}.bak`));
  }
});

test('Export and Eject work for cartridges and for stories written here', async () => {
  const store = new Store(tmp());
  const dir = tmp();
  add(store, { name: 'Nova', age: 30 });

  const mine = store.vnNew('Written');
  store.vnEdit(mine, 'lineAdd', { scene: 0, text: 'Nova waves.' });
  const out = path.join(dir, 'mine.json');
  store.ejectCart('vn', mine, out);
  assert.deepStrictEqual([store.state.vns, store.cartList().length], [[], 1]);
  // Inserted again it is the writer's own once more, and can be built on.
  await store.insertCart(out);
  const slot = store.state.vns[0].id;
  assert.deepStrictEqual([store.vnMade(), store.cartList()], [[slot], []]);
  store.vnEdit(slot, 'lineAdd', { scene: 0, text: 'More.' });
  await store.shareLoad(slot);
  store.exportVn(slot, path.join(dir, 'shared.json'));
  assert.ok(!fs.readFileSync(path.join(dir, 'shared.json'), 'utf8').includes('Nova'));
  // The ejected file can still be imported to go on building.
  await store.importVn(out);
  assert.strictEqual(store.vnMade().length, 2);

  // Another cartridge's character pictures are known before anything is shared.
  const src = 'data:image/png;base64,iVBORw0KGgo=';
  const novel = (name, chars) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify({ app: 'sudo-make-vn', kind: 'vn', v: 1, name, start: 's', chars, images: { i: { name: 'i', src } }, sounds: {}, vars: [],
      scenes: [{ id: 's', name: 's', steps: [{ t: 'bg', img: 'i' }] }] }));
    return file;
  };
  const theirs = await store.insertCart(novel('a.json', { c: { name: 'Zed', sprites: { d: 'i' } } }));
  const plain = await store.insertCart(novel('b.json', {}));
  await store.shareLoad(plain.id);
  assert.match(store.sharePreview('vn', plain.id, ['keep:i:i']).media[0].blocked, /character/);
  assert.ok(theirs.id);

  const quest = path.join(dir, 'quest.owlstory');
  fs.writeFileSync(quest, aGame());
  const { id } = await store.insertCart(quest);
  store.act('storyCast', { id, role: 'r1', cardId: store.state.cards[0].id });
  store.exportStory(id, path.join(dir, 'shared.owlstory'));
  assert.ok(!fs.readFileSync(path.join(dir, 'shared.owlstory'), 'utf8').includes('Nova'));
});

test('a story with its own pictures ejects, and comes back with them', async () => {
  const store = new Store(tmp());
  const dir = tmp();
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  const picture = path.join(dir, 'mine.png');
  fs.writeFileSync(picture, png);
  const words = JSON.parse(aGame()).game;
  words.done = false;
  words.tiles[0].art = 'given.png';
  const theirs = path.join(dir, 'given.owlstory');
  fs.writeFileSync(theirs, JSON.stringify({ format: 'owl-story', version: 1, game: words, art: { 'given.png': png.toString('base64') } }));
  store.importStory(theirs);
  const { id } = store.state.stories[0];
  store.act('storyArt', { id, index: 1, picked: picture }); // stays in the player's folder
  const linked = store.state.stories[0].tiles[1].art;

  for (const done of [false, true]) {
    if (done) store.act('storyDone', { id: store.state.stories[0].id, done: true });
    const out = path.join(dir, `${done}.owlstory`);
    store.ejectCart('story', store.state.stories[0].id, out);
    assert.deepStrictEqual([store.state.stories, fs.readdirSync(store.artDir)], [[], []]);
    assert.ok(!fs.readFileSync(out, 'utf8').includes(dir));
    assert.deepStrictEqual(fs.readFileSync(picture), png);
    await store.insertCart(out);
    const [back] = store.state.stories;
    assert.strictEqual(back.cart, undefined); // your own, finished or not, comes back to be written on
    assert.strictEqual(back.done, done);
    assert.strictEqual(back.tiles[1].art, linked);
    assert.deepStrictEqual(fs.readFileSync(store.artPath(back.tiles[0].art)), png);
    assert.strictEqual(fs.readdirSync(store.artDir).length, 1); // the linked one is not copied
  }
  // Closing and opening again, and ejecting the cartridge once more, keeps both.
  const again = new Store(store.dir);
  assert.strictEqual(again.state.stories[0].tiles[1].art, linked);
  const last = path.join(dir, 'last.owlstory');
  again.ejectCart('story', again.state.stories[0].id, last);
  assert.deepStrictEqual(fs.readdirSync(again.artDir), []);
  await again.insertCart(last);
  assert.strictEqual(again.state.stories[0].tiles[1].art, linked);
});
