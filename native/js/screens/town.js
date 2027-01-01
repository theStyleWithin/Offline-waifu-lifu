// Sums for the town, farm and homes.
(function (g) {
  'use strict';
  const { state, need } = g.__game;
  const core = need('src/core.js');
  const Town = need('src/town.js');
  const Farm = need('src/farm.js');
  const Home = need('src/home.js');
  const Life = need('src/life.js');

  const mapNamed = (which) => {
    const s = state();
    if (which === 'town') return s.town;
    if (which === 'farm') return s.farm || Farm.blank();
    if (which === 'freeFarm') return s.freeFarm || Farm.blank();
    return s.freeTown || Town.blank();
  };
  const nameOf = (c) => `${state().cards.find((card) => card.id === c.cardId).name} #${c.serial}`;

  Object.assign(g.__api, {
    map: (which) => mapNamed(which),
    townInfo() {
      const t = state().town;
      return { made: Town.income(t), defense: Town.defense(t), capacity: Town.capacity(t), staffing: Math.round(Town.staffing(t) * 100),
        ripe: Town.ripe(t), costs: Object.fromEntries(Object.keys(Town.TYPES).filter((k) => Town.TYPES[k].cost)
          .map((k) => [k, [1, 2, 3].map((level) => Town.cost(k, level))])) };
    },
    farmInfo() {
      const farm = mapNamed('farm');
      const fields = Farm.fields(farm);
      return { freeRv: Farm.freeRv(farm), ripe: fields.map(Farm.ripe).filter(Boolean).length,
        growing: fields.filter((t) => t.crop && !Farm.ripe(t)).length, empty: fields.filter((t) => !t.crop).length,
        worth: Object.entries(farm.store).reduce((sum, [id, n]) => sum + n * Farm.CROPS[id].sell, 0) };
    },
    ripePlots: (which) => mapNamed(which).tiles.map((t, i) => (Farm.ripe(t) ? i : -1)).filter((i) => i >= 0),
    missions() {
      const town = state().town;
      const s = state();
      const busy = new Set(town.missions.map((m) => m.characterId));
      return { prestige: town.prestige, done: town.done.length, total: Town.MISSIONS.length,
        open: Town.available(town).map((m) => {
          const info = Town.TYPES[m.building];
          const needed = Town.required(town, m);
          const run = town.missions.find((x) => x.id === m.id);
          return { id: m.id, name: m.name, building: info.name, icon: info.icon, stat: info.stat, need: needed,
            running: run ? nameOf(s.characters.find((c) => c.id === run.characterId)) : '',
            able: run ? [] : s.characters.filter((c) => !busy.has(c.id) && Town.power(c, m, core.STATS) >= needed)
              .map((c) => ({ id: c.id, name: `${nameOf(c)} (${Town.power(c, m, core.STATS)})` })) };
        }) };
    },
    residents(which, index) {
      const map = mapNamed(which);
      const tile = map.tiles[index];
      if (!tile || !tile.residents) return null;
      const s = state();
      return { living: tile.residents.map((id) => ({ id, name: nameOf(s.characters.find((c) => c.id === id)),
        works: !!(map.workers && map.workers.includes(id)) })),
        others: s.characters.filter((c) => !tile.residents.includes(c.id)).map((c) => {
          const at = Town.homeOf(map, c.id);
          return { id: c.id, name: `${nameOf(c)}${at < 0 ? '' : ` (from the ${Town.TYPES[map.tiles[at].type].name})`}` };
        }) };
    },
    rooms: (which, index) => Home.rooms(mapNamed(which).tiles[index]),
    // Where everyone is at a time of day, and the room they are in if at home.
    life(which, day, phase) {
      const map = mapNamed(which);
      const s = state();
      return Life.schedule(map, day, phase).map((line) => {
        const c = s.characters.find((x) => x.id === line.id);
        const count = Home.ROOMS[map.tiles[line.home].type] || 1;
        return { ...line, name: nameOf(c), cardId: c.cardId, room: Life.roll(line.id, day, phase, 'room') % count,
          spot: Life.roll(line.id, phase) };
      });
    },
  });
})(globalThis);
