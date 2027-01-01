// Sums for the card, character and shop screens.
(function (g) {
  'use strict';
  const { state, today, need } = g.__game;
  const core = need('src/core.js');
  const Town = need('src/town.js');
  const Items = need('src/items.js');
  const Quests = need('src/quests.js');
  const Wheels = need('src/wheels.js');

  Object.assign(g.__api, {
    // Characters in the order to show them, as ids.
    collection: (chosen) => core.collection(state(), chosen).map((c) => c.id),
    // The player's own cards that match, as ids.
    cardList({ search = '', series = '', folder = '' }) {
      const needle = search.trim().toLowerCase();
      return state().cards.filter((c) => core.inFolder(c, folder) && (!series || c.series === series) && (!needle || core.matches(c, needle)))
        .map((c) => c.id);
    },
    folderCount: (area, id) => state()[area].filter((thing) => core.inFolder(thing, id)).length,
    sellPrice: (cardId) => core.sellPrice(state(), state().cards.find((c) => c.id === cardId)),
    character(id) {
      const s = state();
      const ch = s.characters.find((c) => c.id === id);
      if (!ch) return null;
      const card = s.cards.find((c) => c.id === ch.cardId);
      let home = 'No home yet. Build one in Town or on the Farm.';
      for (const map of [s.town, s.farm]) {
        const at = map ? Town.homeOf(map, id) : -1;
        if (at >= 0) {
          home = `Lives in the ${Town.TYPES[map.tiles[at].type].name} ${map === s.farm ? 'on' : 'in'} ${map.name}.`;
          break;
        }
      }
      return { need: core.xpNeeded(ch.level), flavor: core.favoriteFlavor(card.nature), price: core.sellPrice(s, card), home };
    },
    party() {
      const s = state();
      return { stats: core.partyStats(s), slots: Object.fromEntries(s.parties.map((p) => [p.id, core.partySlots(s, p.id)])) };
    },
    shop() {
      const s = state();
      const day = today();
      return { deals: core.dailyDeals(day), prices: Object.fromEntries(Items.ITEMS.map((i) => [i.id, core.buyPrice(s, i.id, day)])) };
    },
    quests: () => Quests.QUESTS.map((q) => ({ ...q, ...Quests.progress(state(), q), gold: Quests.progress(state(), q).gold })),
    rewards: (stage) => need('src/battle.js').rewards(stage),
    wheels() {
      const luck = core.partyStats(state()).Luck;
      return Wheels.WHEELS.map((w) => Wheels.weights(w, luck));
    },
  });
})(globalThis);
