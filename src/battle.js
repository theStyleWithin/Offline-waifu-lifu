// Turn-based fights: your party, one at a time, against wild creatures.
// Everyone is back to full health afterwards, so there is nothing to wait for or pay for.
(function (root) {
  'use strict';
  const PP = 5;

  // Each element hits these for half as much again.
  const STRONG = {
    None: [], Fire: ['Nature', 'Ice', 'Metal'], Water: ['Fire', 'Earth'], Nature: ['Water', 'Earth'], Electric: ['Water', 'Wind'],
    Earth: ['Fire', 'Electric'], Wind: ['Nature', 'Music'], Ice: ['Wind', 'Nature'], Metal: ['Ice', 'Light'], Light: ['Dark'],
    Dark: ['Light', 'Music'], Music: ['Dark'],
  };
  const FOES = [
    { name: 'Puddle Slime', icon: '💧', element: 'Water' },
    { name: 'Cinder Imp', icon: '👺', element: 'Fire' },
    { name: 'Bramble Beast', icon: '🌿', element: 'Nature' },
    { name: 'Dust Golem', icon: '🗿', element: 'Earth' },
    { name: 'Spark Beetle', icon: '🪲', element: 'Electric' },
    { name: 'Gale Bat', icon: '🦇', element: 'Wind' },
    { name: 'Frost Wisp', icon: '❄️', element: 'Ice' },
    { name: 'Rust Knight', icon: '🤖', element: 'Metal' },
    { name: 'Night Shade', icon: '👻', element: 'Dark' },
    { name: 'Venom Toad', icon: '🐸', element: 'Nature', venom: true },
    { name: 'Marsh Serpent', icon: '🐍', element: 'Water', venom: true },
  ];
  const BOSSES = [
    { name: 'Elder Drake', icon: '🐉', element: 'Fire' },
    { name: 'Tide Kraken', icon: '🐙', element: 'Water' },
    { name: 'Storm Roc', icon: '🦅', element: 'Wind' },
    { name: 'Hollow King', icon: '💀', element: 'Dark' },
  ];

  const multiplier = (from, to) => (STRONG[from].includes(to) ? 1.5 : STRONG[to].includes(from) ? 0.75 : 1);
  const isBoss = (stage) => stage % 5 === 0;

  // stats: Strength, Perception, Endurance, Charisma, Intelligence, Agility, Luck
  function fighter(character, card) {
    const [strength, , endurance, , intelligence, agility, luck] = character.stats;
    const maxHp = 30 + character.level * 6 + endurance * 4;
    return {
      id: character.id, name: `${card.name} #${character.serial}`, art: card.art, element: card.element,
      level: character.level, hp: maxHp, maxHp, pp: PP, poisoned: false,
      attack: 8 + Math.floor(character.level * 1.5) + strength * 2,
      skill: intelligence, dodge: Math.min(agility, 30), crit: Math.min(5 + luck, 40),
    };
  }

  function foe(kind, stage, boss) {
    const maxHp = (20 + stage * 10) * (boss ? 2 : 1);
    return { ...kind, hp: maxHp, maxHp, attack: Math.floor((4 + stage * 2) * (boss ? 1.3 : 1)) };
  }

  const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

  function start(team, stage, defense, rng) {
    if (!team.length) throw new Error('Put someone in your party first.');
    const boss = isBoss(stage);
    const size = boss ? 1 : Math.min(3, 1 + Math.floor((stage - 1) / 3));
    const foes = boss ? [foe(BOSSES[(stage / 5 - 1) % BOSSES.length], stage, true)]
      : Array.from({ length: size }, () => foe(pick(FOES, rng), stage, false));
    // Town defense takes the same percentage off every hit your team takes.
    return { stage, team, foes, active: 0, target: 0, guard: Math.min(defense, 40), over: null, log: [`A ${foes[0].name} appears!`] };
  }

  const vary = (amount, rng) => amount * (0.9 + rng() * 0.2);

  function foeTurn(battle, guarding, rng) {
    const you = battle.team[battle.active];
    const them = battle.foes[battle.target];
    if (rng() * 100 < you.dodge) battle.log.push(`${you.name} dodged.`);
    else {
      const hit = Math.max(1, Math.round(vary(them.attack, rng) * multiplier(them.element, you.element) * (1 - battle.guard / 100) * (guarding ? 0.5 : 1)));
      you.hp = Math.max(0, you.hp - hit);
      battle.log.push(`${them.name} hits ${you.name} for ${hit}.`);
      if (them.venom && !you.poisoned && rng() < 0.25) {
        you.poisoned = true;
        battle.log.push(`${you.name} is poisoned.`);
      }
    }
    if (you.poisoned && you.hp > 0) {
      you.hp = Math.max(0, you.hp - Math.ceil(you.maxHp * 0.05));
      battle.log.push(`Poison hurts ${you.name}.`);
    }
    if (you.hp === 0) {
      battle.log.push(`${you.name} is out.`);
      const next = battle.team.findIndex((f) => f.hp > 0);
      if (next < 0) battle.over = 'lost';
      else battle.active = next;
    }
  }

  // One round. `item` is the potion being used, if the move is an item.
  function move(battle, action, rng) {
    if (!battle || battle.over) throw new Error('There is no fight going on.');
    const you = battle.team[battle.active];
    const them = battle.foes[battle.target];
    const before = battle.log.length;
    let guarding = false;
    if (action.move === 'flee') {
      battle.over = 'fled';
      battle.log.push('You got away.');
      return;
    }
    if (action.move === 'strike' || action.move === 'skill') {
      let amount = vary(you.attack, rng);
      let strength = 1;
      if (action.move === 'skill') {
        if (!you.pp) throw new Error('No PP left. Guard to get one back.');
        you.pp -= 1;
        strength = multiplier(you.element, them.element);
        amount = (amount * 1.6 + you.skill * 2) * strength;
      }
      const crit = rng() * 100 < you.crit;
      const hit = Math.max(1, Math.round(amount * (crit ? 1.5 : 1)));
      them.hp = Math.max(0, them.hp - hit);
      const note = strength > 1 ? ' It hits hard!' : strength < 1 ? ' It barely lands.' : '';
      battle.log.push(`${you.name} deals ${hit}${crit ? ' (critical)' : ''}.${note}`);
    } else if (action.move === 'guard') {
      guarding = true;
      you.pp = Math.min(PP, you.pp + 1);
      battle.log.push(`${you.name} guards.`);
    } else if (action.move === 'switch') {
      const next = battle.team[action.index];
      if (!next || next === you || !next.hp) throw new Error('They cannot step in.');
      battle.active = action.index;
      battle.log.push(`${next.name} steps in.`);
    } else if (action.move === 'item') {
      const { effect, amount, name } = action.item;
      if (effect === 'heal') {
        if (you.hp === you.maxHp) throw new Error(`${you.name} is not hurt.`);
        you.hp = Math.min(you.maxHp, you.hp + amount);
      } else if (effect === 'pp') {
        if (you.pp === PP) throw new Error(`${you.name} has full PP.`);
        you.pp = PP;
      } else if (effect === 'antidote') {
        if (!you.poisoned) throw new Error(`${you.name} is not poisoned.`);
        you.poisoned = false;
      } else throw new Error('That is no use in a fight.');
      battle.log.push(`${you.name} used ${name}.`);
    } else throw new Error('Unknown move.');

    if (them.hp === 0) {
      battle.log.push(`${them.name} is beaten.`);
      const next = battle.foes.findIndex((f) => f.hp > 0);
      if (next < 0) battle.over = 'won';
      else {
        battle.target = next;
        battle.log.push(`A ${battle.foes[next].name} appears!`);
      }
    } else foeTurn(battle, guarding, rng);
    battle.log = battle.log.slice(Math.min(before, Math.max(0, battle.log.length - 12)));
  }

  const rewards = (stage) => ({ gold: 30 + stage * 10, xp: 20 + stage * 8, item: isBoss(stage) ? 'level-candy' : null });

  // Rebuilds a fight from untrusted save data, or drops it.
  function normalize(raw) {
    if (!raw || !Array.isArray(raw.team) || !Array.isArray(raw.foes) || !Array.isArray(raw.log)) return null;
    const whole = (n, max = 1000000) => (Number.isInteger(n) && n > 0 ? Math.min(n, max) : 0);
    const element = (e) => (Object.hasOwn(STRONG, e) ? e : 'None');
    const word = (v) => String(v == null ? '' : v).slice(0, 100);
    const body = (f) => ({ name: word(f.name), element: element(f.element), maxHp: whole(f.maxHp) || 1, hp: Math.min(whole(f.hp), whole(f.maxHp) || 1), attack: whole(f.attack) });
    const team = raw.team.slice(0, 6).filter(Boolean).map((f) => ({
      ...body(f), id: word(f.id), art: /^[a-z0-9-]+\.(png|jpg|gif|webp)$/.test(f.art) ? f.art : '', level: whole(f.level, 100),
      pp: whole(f.pp, PP), poisoned: !!f.poisoned, skill: whole(f.skill), dodge: whole(f.dodge, 30), crit: whole(f.crit, 40),
    }));
    const foes = raw.foes.slice(0, 3).filter(Boolean).map((f) => ({ ...body(f), icon: word(f.icon), ...(f.venom ? { venom: true } : {}) }));
    const active = whole(raw.active, team.length - 1);
    const target = whole(raw.target, foes.length - 1);
    const stage = whole(raw.stage);
    const over = ['won', 'lost', 'fled'].includes(raw.over) ? raw.over : null;
    if (!stage || !team[active] || !foes[target] || (!over && (!team[active].hp || !foes[target].hp))) return null;
    return { stage, team, foes, active, target, guard: whole(raw.guard, 40), over, log: raw.log.slice(-20).map(word) };
  }

  const api = { normalize, PP, STRONG, multiplier, isBoss, fighter, start, move, rewards };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Battle = api;
})(this);
