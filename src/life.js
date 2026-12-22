// What the people living in homes are up to. It is only for watching: nothing
// here changes gold, days or anything else in the game.
(function (root) {
  'use strict';
  const PHASES = ['Morning', 'Day', 'Evening', 'Night'];

  // The same person, day and time always gives the same answer.
  function roll(...parts) {
    let h = 2166136261;
    for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  }
  const pick = (list, n) => list[n % list.length];

  const MORNING = ['made breakfast', 'slept in a little', 'opened the windows to the morning', 'had tea by the door', 'tidied up'];
  const NIGHT = ['is fast asleep', 'is reading in bed', 'is dreaming', 'turned the lights out early'];
  const RESTING = ['had a lazy day at home', 'took a long nap', 'cooked something new', 'rearranged the cushions'];
  const EVENING_HOME = ['made dinner', 'soaked in a warm bath', 'wrote in a diary', 'listened to the rain'];
  const WORK = {
    farm: 'worked the farm', workshop: 'built things at the workshop', school: 'studied at the school', cafe: 'served coffee at the cafe',
    bakery: 'baked at the bakery', gym: 'trained at the gym', field: 'tended the crops', barn: 'stacked hay in the barn',
  };
  const OUT = {
    park: 'strolled through the park', grove: 'picked wildflowers in the grove', cafe: 'had a warm drink at the cafe',
    road: 'went for a walk', tower: 'watched the sunset from the tower', hall: 'chatted with neighbours at the Town Hall',
    barn: 'sat up in the hayloft', field: 'walked between the rows',
  };

  const places = (map, types) => map.tiles.map((t, i) => (t && types[t.type] ? i : -1)).filter((i) => i >= 0);

  // One line for each resident: where they are on the map and what they did.
  function schedule(map, day, phase) {
    const work = places(map, WORK);
    const out = places(map, OUT);
    const farm = Array.isArray(map.workers);
    const list = [];
    map.tiles.forEach((home, index) => {
      for (const id of (home && home.residents) || []) {
        const n = roll(id, day, phase);
        let at = index;
        let text;
        if (phase === 0) text = pick(MORNING, n);
        else if (phase === 3) text = pick(NIGHT, n);
        else if (phase === 1) {
          // On a farm, only those ticked to work the fields go to work.
          const busy = farm ? map.workers.includes(id) : work.length > 0;
          if (busy && work.length && n % 6) {
            at = pick(work, roll(id, 'job'));
            text = WORK[map.tiles[at].type];
          } else if (out.length && n % 2) {
            at = pick(out, n);
            text = OUT[map.tiles[at].type];
          } else text = pick(RESTING, n);
        } else if (out.length && n % 3) {
          at = pick(out, n);
          text = OUT[map.tiles[at].type];
        } else text = pick(EVENING_HOME, n);
        const friends = at !== index ? list.filter((o) => o.at === at) : [];
        if (friends.length) text += ' in good company';
        list.push({ id, home: index, at, text });
      }
    });
    return list;
  }

  const api = { PHASES, schedule, roll };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Life = api;
})(this);
