// Prize wheels and the daily reward. Gold from playing is the only thing they take.
// Slices are drawn at their real odds, and a wheel pays out less than it costs on average.
(function (root) {
  'use strict';
  // [item id or 'gold', quantity, weight, rare]
  const slices = (list) => list.map(([prize, quantity, weight, rare]) => ({ prize, quantity, weight, rare: !!rare }));
  const WHEELS = [
    {
      id: 'lucky', name: 'Lucky Wheel', cost: 100,
      slices: slices([['cookies', 2, 20], ['bread', 3, 18], ['sushi', 1, 14], ['daisy', 2, 12], ['health-potion', 1, 10],
        ['gold', 100, 14], ['gold', 300, 5, true], ['booster-pack', 1, 5, true], ['level-candy', 1, 2, true]]),
    },
    {
      id: 'grand', name: 'Grand Wheel', cost: 800,
      slices: slices([['bouquet', 1, 18], ['level-candy', 2, 18], ['max-potion', 3, 15], ['gold', 500, 18],
        ['rare-pack', 1, 12, true], ['keepsake-ring', 1, 10, true], ['gold', 2000, 5, true], ['level-candy', 5, 4, true]]),
    },
  ];
  // A five-day round. Missing a day changes nothing: you carry on where you were.
  const DAILY = [
    [['gold', 200]],
    [['cake', 3]],
    [['booster-pack', 1]],
    [['health-potion', 3], ['gold', 300]],
    [['rare-pack', 1], ['level-candy', 1]],
  ];

  // Party luck makes the rare slices up to 20% more likely.
  const weights = (wheel, luck) => wheel.slices.map((s) => s.weight * (s.rare ? 1 + Math.min(luck, 20) / 100 : 1));

  function roll(wheel, luck, rng) {
    const list = weights(wheel, luck);
    let at = rng() * list.reduce((a, b) => a + b, 0);
    const index = list.findIndex((w) => (at -= w) < 0);
    return index < 0 ? list.length - 1 : index;
  }

  const api = { WHEELS, DAILY, weights, roll };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Wheels = api;
})(this);
