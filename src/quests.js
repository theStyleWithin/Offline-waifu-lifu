// Quests never expire and have no timers. Claim one and it comes back with a bigger goal.
(function (root) {
  'use strict';
  // counter, name, goal per step, gold per step, item
  const QUESTS = [
    ['cards', 'Make cards', 5, 200, 'booster-pack'],
    ['met', 'Meet characters in the swiper', 20, 100, null],
    ['kept', 'Keep characters', 10, 150, null],
    ['sold', 'Sell or release characters', 10, 100, null],
    ['fed', 'Share food', 10, 100, 'cake'],
    ['gifted', 'Give gifts', 5, 150, 'ribbon'],
    ['wins', 'Win fights', 5, 250, 'health-potion'],
    ['stage', 'Reach a battle stage', 5, 300, 'level-candy'],
    ['missions', 'Finish town missions', 5, 250, 'level-candy'],
    ['built', 'Build in town', 5, 150, null],
    ['picked', 'Harvest groves', 10, 100, null],
  ].map(([id, name, step, gold, item]) => ({ id, name, step, gold, item }));

  // How far along a quest is, given what the game has counted.
  function progress(state, quest) {
    const claimed = state.claimed[quest.id] || 0;
    const have = quest.id === 'cards' ? state.cards.length : quest.id === 'stage' ? state.stage : state.tally[quest.id] || 0;
    const goal = quest.step * (claimed + 1);
    return { have: Math.min(have, goal), goal, gold: quest.gold * (claimed + 1), ready: have >= goal };
  }

  const api = { QUESTS, progress };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Quests = api;
})(this);
