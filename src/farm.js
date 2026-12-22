// The farm: a second map beside the town. It moves forward on the same End day.
(function (root) {
  'use strict';
  const Town = typeof require === 'function' && typeof module !== 'undefined' ? require('./town') : root.Town;
  const Home = typeof require === 'function' && typeof module !== 'undefined' ? require('./home') : root.Home;

  // Produce is food from the game's item list. `seed` and `sell` are in gold.
  const CROPS = {
    lemon: { name: 'Lemons', icon: '🍋', days: 1, seed: 0, yield: 2, sell: 8 },
    strawberry: { name: 'Strawberries', icon: '🍓', days: 2, seed: 10, yield: 3, sell: 12 },
    chili: { name: 'Chilies', icon: '🌶️', days: 3, seed: 15, yield: 3, sell: 22 },
    watermelon: { name: 'Watermelons', icon: '🍉', days: 4, seed: 20, yield: 2, sell: 50 },
    avocado: { name: 'Avocados', icon: '🥑', days: 5, seed: 30, yield: 3, sell: 45 },
  };
  const BUILDINGS = ['field', 'barn', 'road'];
  const PER_WORKER = 3;
  const MAX_BARN_BONUS = 3;
  const MAX_STORE = 9999;

  const blank = () => ({ name: 'New Farm', tiles: Array(Town.SIZE * Town.SIZE).fill(null), workers: [], store: {} });
  const crop = (id) => (Object.hasOwn(CROPS, id) ? CROPS[id] : null);
  const fields = (farm) => farm.tiles.filter((t) => t && t.type === 'field');
  const ripe = (tile) => !!(tile && tile.type === 'field' && tile.crop && tile.age >= CROPS[tile.crop].days);
  const barnBonus = (farm) => Math.min(MAX_BARN_BONUS, farm.tiles.filter((t) => t && t.type === 'barn').length);
  const residents = (farm) => farm.tiles.flatMap((t) => (t && t.residents) || []);

  // Only someone living on the farm can work on it.
  function prune(farm) {
    const living = new Set(residents(farm));
    farm.workers = farm.workers.filter((id) => living.has(id));
  }

  // A farm with nobody's home on it lends an RV, so farming can start from no gold.
  const freeRv = (farm) => !farm.tiles.some((t) => t && Town.TYPES[t.type].home);

  // Homes are paid for in gold; everything else in the town's supplies.
  function build(state, farm, index, type) {
    const info = Object.hasOwn(Town.TYPES, type) ? Town.TYPES[type] : null;
    if (type === 'rv' && freeRv(farm) && farm.tiles[index] === null) {
      farm.tiles[index] = { type, level: 1, residents: [], free: true };
      return;
    }
    if (info && info.home) return Town.build(farm, index, type, state);
    if (!BUILDINGS.includes(type)) throw new Error('That cannot be built on a farm.');
    if (farm.tiles[index] !== null) throw new Error(farm.tiles[index] ? 'That plot is taken.' : 'No such plot.');
    const price = Town.TYPES[type].cost;
    if (state.town.supplies < price) throw new Error(`You need ${price} supplies.`);
    state.town.supplies -= price;
    farm.tiles[index] = { type, level: 1 };
  }

  function clear(state, farm, index) {
    const tile = farm.tiles[index];
    if (!tile) throw new Error('There is nothing to clear.');
    const info = Town.TYPES[tile.type];
    // The lent RV was never paid for, so there is nothing to give back.
    if (info.home) state.gold += (tile.free ? 0 : Math.floor(info.gold / 2)) + Home.worth(tile);
    else state.town.supplies += Math.floor(info.cost / 2);
    farm.tiles[index] = null;
    prune(farm);
  }

  // Plants one field, or every empty one the gold will cover when no plot is named.
  function plant(state, farm, index, id) {
    const info = crop(id);
    if (!info) throw new Error('No such crop.');
    const open = farm.tiles.filter((t, i) => t && t.type === 'field' && !t.crop && (index === undefined || i === index));
    if (!open.length) throw new Error('There is no empty field.');
    if (state.gold < info.seed) throw new Error(`Seeds cost ${info.seed} gold.`);
    let planted = 0;
    for (const tile of open) {
      if (state.gold < info.seed) break;
      state.gold -= info.seed;
      Object.assign(tile, { crop: id, age: 0 });
      planted += 1;
    }
    return `Planted ${planted} ${planted === 1 ? 'field' : 'fields'} of ${info.name.toLowerCase()}.`;
  }

  function harvest(farm, index) {
    const ready = farm.tiles.filter((t, i) => ripe(t) && (index === undefined || i === index));
    if (!ready.length) throw new Error('Nothing is ready to harvest.');
    let total = 0;
    for (const tile of ready) {
      const got = CROPS[tile.crop].yield + barnBonus(farm);
      farm.store[tile.crop] = Math.min(MAX_STORE, (farm.store[tile.crop] || 0) + got);
      total += got;
      delete tile.crop;
      delete tile.age;
    }
    return `Harvested ${total}. It is in the farm store.`;
  }

  function setWorking(farm, characterId, working) {
    if (working && !residents(farm).includes(characterId)) throw new Error('They need to live on the farm first.');
    farm.workers = farm.workers.filter((id) => id !== characterId);
    if (working) farm.workers.push(characterId);
  }

  // Each farmhand tends a few fields a day. A field nobody tends waits; it never dies.
  function endDay(state, rng, gainXp) {
    const farm = state.farm;
    if (!farm) return [];
    const waiting = fields(farm).filter((t) => t.crop && !ripe(t));
    const tended = waiting.slice(0, farm.workers.length * PER_WORKER);
    for (const tile of tended) tile.age += 1;
    const busy = Math.ceil(tended.length / PER_WORKER);
    for (const id of farm.workers.slice(0, busy)) gainXp(state, state.characters.find((c) => c.id === id), 5, rng);
    const log = [];
    const ready = fields(farm).filter(ripe).length;
    if (ready) log.push(`${ready} farm ${ready === 1 ? 'field is' : 'fields are'} ready to harvest.`);
    if (waiting.length > tended.length) log.push(`${waiting.length - tended.length} fields went untended. The farm needs more farmhands.`);
    return log;
  }

  function stored(farm, id) {
    const amount = (farm.store && farm.store[id]) || 0;
    if (!crop(id) || !amount) throw new Error('There is none in the store.');
    return amount;
  }

  function sell(state, farm, id) {
    const amount = stored(farm, id);
    delete farm.store[id];
    state.gold += amount * CROPS[id].sell;
    return `Sold ${amount} ${CROPS[id].name.toLowerCase()} for ${amount * CROPS[id].sell} gold.`;
  }

  function sellAll(state, farm) {
    const ids = Object.keys(farm.store);
    if (!ids.length) throw new Error('There is nothing in the store.');
    const before = state.gold;
    for (const id of ids) sell(state, farm, id);
    return `Sold the whole store for ${state.gold - before} gold.`;
  }

  // To the items bag, to feed characters. What does not fit stays in the store.
  function toItems(state, farm, id) {
    const amount = stored(farm, id);
    const moved = Math.min(amount, 999 - (state.inventory[id] || 0));
    if (!moved) throw new Error('Your items cannot hold any more of those.');
    state.inventory[id] = (state.inventory[id] || 0) + moved;
    farm.store[id] = amount - moved;
    if (!farm.store[id]) delete farm.store[id];
    return `Moved ${moved} to your items.`;
  }

  function toTown(state, farm, id) {
    const amount = stored(farm, id);
    delete farm.store[id];
    state.town.food += amount * 2;
    return `The town got ${amount * 2} food.`;
  }

  // Rebuilds a farm from untrusted save data.
  function normalize(raw, characterIds) {
    if (!raw || !Array.isArray(raw.tiles) || raw.tiles.length !== Town.SIZE * Town.SIZE) return null;
    const farm = blank();
    farm.name = String(raw.name || 'New Farm').slice(0, 40);
    farm.tiles = Town.normalizeTiles(raw.tiles, characterIds);
    farm.workers = [...new Set(Array.isArray(raw.workers) ? raw.workers : [])];
    prune(farm);
    for (const id of Object.keys(CROPS)) {
      const n = (raw.store || {})[id];
      if (Number.isInteger(n) && n > 0) farm.store[id] = Math.min(n, MAX_STORE);
    }
    return farm;
  }

  const api = { CROPS, BUILDINGS, PER_WORKER, blank, crop, ripe, fields, barnBonus, build, clear, plant, harvest, setWorking, prune, endDay, freeRv, sell, sellAll, toItems, toTown, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Farm = api;
})(this);
