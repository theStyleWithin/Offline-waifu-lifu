// The town. It moves forward only when the player ends a day: no real-time timers.
(function (root) {
  'use strict';
  const SIZE = 12;
  const HALL = 5 * SIZE + 5;
  const MAX_TILE_LEVEL = 3;
  const BERRIES = ['blueberries', 'cherries', 'strawberry', 'kiwi'];
  const BAKED = ['bread', 'cookies', 'pancakes', 'waffle', 'cake'];
  const LIMIT = 999999;

  // cost is in supplies; science is what the town must have reached to build it.
  const TYPES = {
    hall: { name: 'Town Hall', icon: '🏛️', color: '#c9b26b', stat: 'Charisma', about: 'Homes for 4.' },
    house: { name: 'House', icon: '🏠', color: '#d9785b', cost: 20, science: 0, stat: 'Endurance', about: 'Homes for 4 per level.' },
    farm: { name: 'Farm', icon: '🌾', color: '#d8b84a', cost: 20, science: 0, stat: 'Endurance', job: true, about: '+6 food per level each day.' },
    workshop: { name: 'Workshop', icon: '🔨', color: '#8d8f9c', cost: 25, science: 0, stat: 'Strength', job: true, about: '+5 supplies per level each day.' },
    school: { name: 'School', icon: '📚', color: '#5b86c9', cost: 40, science: 0, stat: 'Intelligence', job: true, about: '+3 science per level each day.' },
    tower: { name: 'Watchtower', icon: '🏹', color: '#7a6a58', cost: 30, science: 5, stat: 'Perception', about: '+5 defense per level.' },
    cafe: { name: 'Cafe', icon: '☕', color: '#a96b4f', cost: 40, science: 10, stat: 'Charisma', job: true, about: '+40 gold per level each day.' },
    park: { name: 'Park', icon: '⛲', color: '#4fae8a', cost: 35, science: 15, stat: 'Luck', about: 'Party bond +2 per level each day.' },
    bakery: { name: 'Bakery', icon: '🥐', color: '#e09a5f', cost: 45, science: 20, stat: 'Agility', job: true, about: 'One baked item per level each day.' },
    gym: { name: 'Gym', icon: '🏋️', color: '#a35bd0', cost: 60, science: 30, stat: 'Strength', job: true, about: 'Party +15 XP per level each day.' },
    grove: { name: 'Grove', icon: '🌳', cost: 10, science: 0, about: 'Harvest it for berries once a day.' },
    road: { name: 'Road', icon: '', cost: 2, science: 0, about: 'For looks.' },
    rock: { name: 'Rocks', icon: '🪨', about: 'Clear them for supplies.' },
  };

  // Three missions for each building, done in order.
  const MISSION_NAMES = {
    hall: ['Getting Started', 'Welcome Party', 'Town Charter'],
    house: ['Moving Day', 'Leaky Roof', 'Block Party'],
    farm: ['Pull the Weeds', 'Lost Goat', 'Harvest Fair'],
    workshop: ['Sort the Scrap', 'Mend the Bridge', 'Grand Commission'],
    school: ['Stack the Books', 'Night Class', 'Great Discovery'],
    tower: ['First Watch', 'Strange Tracks', 'Hold the Gate'],
    cafe: ['Morning Shift', 'Secret Recipe', 'Food Critic'],
    park: ['Feed the Ducks', 'Treasure Hunt', 'Lantern Night'],
    bakery: ['Early Ovens', 'Rush Order', 'Wedding Cake'],
    gym: ['Warm Up', 'Sparring Day', 'Town Tournament'],
  };
  const MISSIONS = Object.entries(MISSION_NAMES).flatMap(([building, names]) =>
    names.map((name, i) => ({ id: `${building}-${i + 1}`, building, name, tier: i + 1 })));

  const clamp = (n) => (Number.isInteger(n) && n > 0 ? Math.min(n, LIMIT) : 0);

  function found(rng) {
    const tiles = Array(SIZE * SIZE).fill(null);
    for (let i = 0; i < tiles.length; i++) {
      const roll = rng();
      if (roll < 0.16) tiles[i] = { type: 'grove', level: 1 + Math.min(2, Math.floor(rng() * 3)) };
      else if (roll < 0.22) tiles[i] = { type: 'rock', level: 1 };
    }
    tiles[HALL] = { type: 'hall', level: 1 };
    return { name: 'New Town', day: 1, food: 20, supplies: 60, science: 0, pop: 2, prestige: 0, tiles, harvested: [], missions: [], done: [], log: [] };
  }

  const built = (town, type) => town.tiles.filter((t) => t && t.type === type);
  const levels = (town, type) => built(town, type).reduce((n, t) => n + t.level, 0);
  const capacity = (town) => 4 + levels(town, 'house') * 4;
  const defense = (town) => 5 + levels(town, 'tower') * 5;
  const jobs = (town) => town.tiles.reduce((n, t) => n + (t && TYPES[t.type].job ? t.level : 0), 0);
  // Too few people for the jobs means every workplace makes proportionally less.
  const staffing = (town) => (jobs(town) ? Math.min(1, town.pop / jobs(town)) : 1);
  const make = (town, type, each) => Math.floor(levels(town, type) * each * staffing(town));
  const income = (town) => ({ food: make(town, 'farm', 6) - town.pop, supplies: make(town, 'workshop', 5), science: make(town, 'school', 3), gold: make(town, 'cafe', 40) });

  const cost = (type, level = 0) => TYPES[type].cost * (level + 1);

  function tileAt(town, index) {
    if (!Number.isInteger(index) || index < 0 || index >= SIZE * SIZE) throw new Error('No such plot.');
    return town.tiles[index];
  }

  function pay(town, amount) {
    if (town.supplies < amount) throw new Error(`You need ${amount} supplies.`);
    town.supplies -= amount;
  }

  function build(town, index, type) {
    const info = Object.hasOwn(TYPES, type) ? TYPES[type] : null;
    if (!info || info.cost === undefined) throw new Error('That cannot be built.');
    if (tileAt(town, index)) throw new Error('That plot is taken.');
    if (town.science < info.science) throw new Error(`The ${info.name} needs ${info.science} science.`);
    pay(town, cost(type));
    town.tiles[index] = { type, level: 1 };
  }

  function upgrade(town, index) {
    const tile = tileAt(town, index);
    if (!tile || !TYPES[tile.type].cost || tile.type === 'road') throw new Error('That cannot be upgraded.');
    if (tile.level >= MAX_TILE_LEVEL) throw new Error('That is already at the top level.');
    pay(town, cost(tile.type, tile.level));
    tile.level += 1;
  }

  // Natural things give supplies back; buildings give half of their first price.
  function clear(town, index) {
    const tile = tileAt(town, index);
    if (!tile || tile.type === 'hall') throw new Error('That cannot be cleared.');
    if (tile.type === 'rock') town.supplies += 15;
    else if (tile.type === 'grove') town.supplies += tile.level * 4;
    else town.supplies += Math.floor(cost(tile.type) / 2);
    town.tiles[index] = null;
  }

  function addItem(state, id) {
    state.inventory[id] = Math.min(999, (state.inventory[id] || 0) + 1);
  }

  const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

  const ripe = (town) => town.tiles.map((t, i) => (t && t.type === 'grove' && !town.harvested.includes(i) ? i : -1)).filter((i) => i >= 0);

  // Harvests one grove, or every ripe one when no plot is named.
  function harvest(state, index, rng) {
    const town = state.town;
    const plots = index === undefined ? ripe(town) : ripe(town).filter((i) => i === index);
    if (!plots.length) throw new Error('Nothing is ready to harvest.');
    let total = 0;
    for (const i of plots) {
      for (let n = 0; n < town.tiles[i].level; n++, total++) addItem(state, pick(BERRIES, rng));
      town.harvested.push(i);
    }
    return `Picked ${total} ${total === 1 ? 'berry' : 'berries'}. Find them under Items.`;
  }

  const required = (town, mission) => Math.round([1, 8, 20][mission.tier - 1] * (1 + town.prestige * 0.5));

  // Level plus twice the building's stat.
  const power = (character, mission, stats) => character.level + 2 * character.stats[stats.indexOf(TYPES[mission.building].stat)];

  function available(town) {
    return MISSIONS.filter((m) => built(town, m.building).length && !town.done.includes(m.id) &&
      (m.tier === 1 || town.done.includes(`${m.building}-${m.tier - 1}`)));
  }

  function sendOnMission(state, missionId, characterId, stats) {
    const town = state.town;
    const mission = available(town).find((m) => m.id === missionId);
    const character = state.characters.find((c) => c.id === characterId);
    if (!mission) throw new Error('That mission is not open.');
    if (!character) throw new Error('Choose who to send.');
    if (town.missions.some((m) => m.id === missionId)) throw new Error('Someone is already on that mission.');
    if (town.missions.some((m) => m.characterId === characterId)) throw new Error('They are already on a mission.');
    if (power(character, mission, stats) < required(town, mission)) throw new Error('They are not strong enough yet.');
    town.missions.push({ id: missionId, characterId });
  }

  // Forgets missions whose character has left the collection.
  function prune(state) {
    if (state.town) state.town.missions = state.town.missions.filter((m) => state.characters.some((c) => c.id === m.characterId));
  }

  function endDay(state, rng, gainXp) {
    const town = state.town;
    const made = income(town);
    const fed = town.food + made.food >= 0;
    town.food = clamp(town.food + made.food);
    town.supplies = clamp(town.supplies + made.supplies);
    town.science = clamp(town.science + made.science);
    state.gold += made.gold;
    const log = [];
    if (made.gold) log.push(`The cafes earned ${made.gold} gold.`);
    for (let n = make(town, 'bakery', 1); n > 0; n--) addItem(state, pick(BAKED, rng));
    const party = state.party.map((id) => state.characters.find((c) => c.id === id)).filter(Boolean);
    for (const ch of party) {
      ch.bond = Math.min(100, ch.bond + levels(town, 'park') * 2);
      if (levels(town, 'gym')) gainXp(state, ch, make(town, 'gym', 15), rng);
    }
    for (const run of town.missions) {
      const mission = MISSIONS.find((m) => m.id === run.id);
      const character = state.characters.find((c) => c.id === run.characterId);
      const gold = 60 * mission.tier * (1 + town.prestige);
      state.gold += gold;
      town.supplies = clamp(town.supplies + 10 * mission.tier);
      town.science = clamp(town.science + 2 * mission.tier);
      gainXp(state, character, 40 * mission.tier, rng);
      town.done.push(mission.id);
      log.push(`${mission.name} done: ${gold} gold, ${10 * mission.tier} supplies, ${2 * mission.tier} science.`);
    }
    town.missions = [];
    if (town.done.length === MISSIONS.length) {
      town.done = [];
      town.prestige += 1;
      log.push(`Every mission is done. The town reached prestige ${town.prestige}!`);
    }
    if (!fed) log.push('Food ran short. Build or upgrade a farm.');
    else if (town.food > 0 && town.pop < capacity(town)) {
      town.pop += 1;
      log.push('Someone new moved in.');
    }
    town.harvested = [];
    town.day += 1;
    town.log = log;
  }

  function rename(town, name) {
    const clean = String(name || '').trim().slice(0, 40);
    if (!clean) throw new Error('The town needs a name.');
    town.name = clean;
  }

  // Rebuilds a town from untrusted save data.
  function normalize(raw, characterIds) {
    if (!raw || !Array.isArray(raw.tiles) || raw.tiles.length !== SIZE * SIZE) return null;
    const town = found(() => 1);
    town.name = String(raw.name || 'New Town').slice(0, 40);
    for (const key of ['day', 'food', 'supplies', 'science', 'pop', 'prestige']) town[key] = clamp(raw[key]);
    town.tiles = raw.tiles.map((t) => (t && Object.hasOwn(TYPES, t.type)
      ? { type: t.type, level: Math.min(clamp(t.level) || 1, MAX_TILE_LEVEL) } : null));
    town.tiles[HALL] = { type: 'hall', level: 1 };
    const list = (v) => (Array.isArray(v) ? v : []);
    town.harvested = [...new Set(list(raw.harvested).filter((i) => Number.isInteger(i) && i >= 0 && i < SIZE * SIZE))];
    town.done = [...new Set(list(raw.done).filter((id) => MISSIONS.some((m) => m.id === id)))];
    for (const run of list(raw.missions)) {
      if (run && MISSIONS.some((m) => m.id === run.id) && characterIds.includes(run.characterId) && !town.done.includes(run.id) &&
        !town.missions.some((m) => m.id === run.id || m.characterId === run.characterId)) {
        town.missions.push({ id: run.id, characterId: run.characterId });
      }
    }
    town.log = list(raw.log).slice(0, 40).map((line) => String(line).slice(0, 200));
    return town;
  }

  const api = { SIZE, HALL, TYPES, MISSIONS, MAX_TILE_LEVEL, found, build, upgrade, clear, cost, harvest, ripe, available, required, power, sendOnMission, prune, endDay, rename, normalize, capacity, defense, jobs, staffing, income };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Town = api;
})(this);
