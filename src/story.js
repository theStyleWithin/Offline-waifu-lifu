// Story: a card RPG the player builds from nothing. The map is a table of cards
// that start face down and turn over as the player's piece walks near them.
(function (root) {
  'use strict';

  const WIDTH = 12;
  const HEIGHT = 8;
  const SIZE = WIDTH * HEIGHT;
  const MAX_TEXT = 600;
  const MAX_LINES = 40;
  const MAX_MAPS = 10;
  const MAX_ITEM = 40;
  const ART = /^[a-z0-9-]+\.(png|jpg|gif|webp)$/;

  // `blocks` is what the kind does until the player says otherwise.
  const KINDS = {
    grass: { name: 'Grass', icon: '🌾' },
    path: { name: 'Path', icon: '🟤' },
    forest: { name: 'Forest', icon: '🌲' },
    village: { name: 'Village', icon: '🏘️' },
    water: { name: 'Water', icon: '🌊', blocks: true },
    mountain: { name: 'Mountain', icon: '⛰️', blocks: true },
  };

  const MAX_GAMES = 50;

  // `play` is the player's progress in a finished game and `test` is a
  // playtest of one still being built, so testing never touches progress.
  const name = (value) => String(value || '').trim().slice(0, 60);
  const blank = (id, title) => ({ id, title: name(title) || 'Untitled story', done: false, party: [], roles: {}, maps: ['Map 1'], tiles: Array(SIZE).fill(null), start: null, play: null, test: null });
  const mapOf = (index) => Math.floor(index / SIZE);
  const kind = (id) => (Object.hasOwn(KINDS, id) ? KINDS[id] : null);
  const walkable = (tile) => !!tile && !tile.blocks;
  const playable = (story) => !!story && story.start !== null && walkable(story.tiles[story.start]);

  function tileAt(story, index) {
    if (!Number.isInteger(index) || index < 0 || index >= story.tiles.length) throw new Error('No such place on the table.');
    return story.tiles[index];
  }

  function cardAt(story, index) {
    const tile = tileAt(story, index);
    if (!tile) throw new Error('Lay a card there first.');
    return tile;
  }

  // Forgets a start, a link or a game in progress that the maps no longer allow.
  function settle(story) {
    story.tiles.forEach((tile, i) => {
      if (!tile) return;
      if (tile.door !== undefined && (tile.door === i || !walkable(story.tiles[tile.door]))) delete tile.door;
      if (tile.needs && tile.needs.at !== undefined && (tile.needs.at === i || !walkable(story.tiles[tile.needs.at]))) delete tile.needs;
    });
    if (story.start !== null && !story.tiles[story.start]) story.start = null;
    for (const run of ['play', 'test']) if (story[run] && !walkable(story.tiles[story[run].at])) story[run] = null;
  }

  // Changing the terrain keeps what is written on the card. No kind lifts it off.
  function paint(story, index, id) {
    const tile = tileAt(story, index);
    if (!id) story.tiles[index] = null;
    else {
      const info = kind(id);
      if (!info) throw new Error('There is no such card.');
      const next = { ...tile, kind: id };
      if (info.blocks) next.blocks = true;
      else delete next.blocks;
      story.tiles[index] = next;
    }
    settle(story);
  }

  // Picks a card up and puts it down elsewhere, swapping with what was there.
  function move(story, from, to) {
    const card = cardAt(story, from);
    const other = tileAt(story, to);
    // Doors and requirements follow the cards they point at.
    relink(story, (at) => (at === from ? to : at === to ? from : at));
    story.tiles[to] = card;
    story.tiles[from] = other;
    if (story.start === from) story.start = to;
    else if (story.start === to) story.start = other ? from : null;
    settle(story);
  }

  function relink(story, where) {
    for (const tile of story.tiles) {
      if (!tile) continue;
      if (tile.door !== undefined) {
        const next = where(tile.door);
        if (next === null) delete tile.door;
        else tile.door = next;
      }
      if (tile.needs && tile.needs.at !== undefined) {
        const next = where(tile.needs.at);
        if (next === null) delete tile.needs;
        else tile.needs = { at: next };
      }
    }
  }

  const mapName = (value, i) => name(value) || `Map ${i + 1}`;

  function addMap(story, title) {
    if (story.maps.length >= MAX_MAPS) throw new Error(`A story holds ${MAX_MAPS} maps.`);
    story.maps.push(mapName(title, story.maps.length));
    story.tiles.push(...Array(SIZE).fill(null));
  }

  function mapAt(story, map) {
    if (!Number.isInteger(map) || map < 0 || map >= story.maps.length) throw new Error('No such map.');
    return map;
  }

  function renameMap(story, map, title) {
    story.maps[mapAt(story, map)] = mapName(title, map);
  }

  function deleteMap(story, map) {
    mapAt(story, map);
    if (story.maps.length === 1) throw new Error('A story needs one map.');
    const where = (at) => (mapOf(at) === map ? null : mapOf(at) > map ? at - SIZE : at);
    relink(story, where);
    story.maps.splice(map, 1);
    story.tiles.splice(map * SIZE, SIZE);
    if (story.start !== null) story.start = where(story.start);
    // Progress counts cards by their place, so it cannot carry over.
    story.play = null;
    story.test = null;
    settle(story);
  }

  const words = (value) => String(value || '').slice(0, MAX_TEXT);
  const lines = (value) => (Array.isArray(value) ? value : String(value || '').split('\n'))
    .map((line) => words(line).trim()).filter(Boolean).slice(0, MAX_LINES);

  function set(tile, key, value) {
    if (value && value.length !== 0) tile[key] = value;
    else delete tile[key];
  }

  const MAX_HEROES = 4;
  const MAX_FOES = 3;
  const MAX_GEMS = 9;
  const START_GEMS = 2;
  // What a hero can do. `cost` is in gems, which the whole party shares.
  const MOVES = {
    strike: { name: 'Strike', cost: 0, about: 'Hit one enemy.' },
    guard: { name: 'Guard', cost: 0, about: 'Take half damage and gain 1 gem.' },
    power: { name: 'Power strike', cost: 2, about: 'Hit one enemy twice as hard.' },
    mend: { name: 'Mend', cost: 2, about: 'Heal whoever is hurt the most.' },
    sweep: { name: 'Sweep', cost: 3, about: 'Hit every enemy.' },
  };

  const count = (value, min, max) => (Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : min);
  const hero = (cardId, level) => ({ cardId, level: count(level, 1, 100) });

  // A character's age and gender, both optional. Gender is whatever is typed.
  function traits(raw) {
    const out = {};
    const age = raw && raw.age !== '' && raw.age !== null ? Number(raw.age) : NaN;
    if (Number.isInteger(age) && age >= 0 && age <= 9999) out.age = age;
    const gender = String((raw && raw.gender) || '').trim().slice(0, 30);
    if (gender) out.gender = gender;
    return out;
  }

  // A role is a character a shared game needs; the places holding one share a key.
  const ROLE = /^r[0-9]{1,4}$/;
  const places = (story) => story.tiles.flatMap((tile) => (tile ? [tile, ...(tile.foes || [])] : []));

  function rolesIn(story) {
    const found = new Map();
    for (const place of places(story)) {
      if (!place.role) continue;
      const role = found.get(place.role) || { key: place.role, count: 0, cardId: '', line: '', ...story.roles[place.role] };
      role.count += 1;
      if (place.cardId) role.cardId = place.cardId;
      if (!role.line && place.lines) [role.line] = place.lines;
      found.set(place.role, role);
    }
    return [...found.values()].sort((a, b) => Number(a.key.slice(1)) - Number(b.key.slice(1)));
  }

  // Puts one card in every place a role appears, or empties them again.
  function assign(story, key, cardId, cards) {
    const held = places(story).filter((place) => place.role === key);
    if (!held.length) throw new Error('This game has no such role.');
    if (cardId && !cards.some((c) => c.id === cardId)) throw new Error('Choose one of your cards.');
    for (const place of held) {
      if (cardId) {
        place.cardId = cardId;
        delete place.unknown;
      } else {
        delete place.cardId;
        place.unknown = true;
      }
    }
  }

  // Fills empty roles with cards of the same gender and the closest age. A card
  // under 18 never goes into an adult's role, nor an adult into a child's.
  function autoCast(story, cards) {
    const open = rolesIn(story).filter((role) => !role.cardId);
    const used = new Set(rolesIn(story).map((role) => role.cardId));
    let filled = 0;
    for (const role of open) {
      if (role.age === undefined && !role.gender) continue;
      const gender = String(role.gender || '').toLowerCase();
      const gap = (card) => (role.age === undefined ? 0 : Math.abs(card.age - role.age));
      const [best] = cards
        .filter((c) => !gender || String(c.gender || '').toLowerCase() === gender)
        .filter((c) => role.age === undefined || (c.age !== undefined && (c.age < 18) === (role.age < 18)))
        .sort((a, b) => used.has(a.id) - used.has(b.id) || gap(a) - gap(b));
      if (!best) continue;
      assign(story, role.key, best.id, cards);
      used.add(best.id);
      filled += 1;
    }
    return { filled, open: open.length };
  }

  // An enemy is a card of the player's, a name, or both.
  function foe(raw, cards) {
    if (!raw) return null;
    const out = { name: name(raw.name), strength: count(raw.strength, 1, 10) };
    if (cards.some((c) => c.id === raw.cardId)) out.cardId = raw.cardId;
    else if (raw.unknown === true || raw.cardId === 'unknown') out.unknown = true;
    if (ROLE.test(raw.role || '')) out.role = raw.role;
    return out.name || out.cardId || out.unknown || count(raw.strength, 0, 10) ? out : null;
  }
  const foes = (value, cards) => (Array.isArray(value) ? value : []).map((raw) => foe(raw, cards)).filter(Boolean).slice(0, MAX_FOES);

  function addHero(story, cardId, level, cards) {
    if (!cards.some((c) => c.id === cardId)) throw new Error('Choose one of your cards.');
    if (story.party.length >= MAX_HEROES) throw new Error(`A party holds ${MAX_HEROES} heroes.`);
    story.party.push(hero(cardId, level));
  }

  function removeHero(story, slot) {
    if (!story.party[slot]) throw new Error('There is no hero there.');
    story.party.splice(slot, 1);
  }

  // Copies the collection's party. The game's heroes are its own from then on.
  function bringParty(story, ids, characters) {
    const chosen = ids.map((id) => characters.find((c) => c.id === id)).filter(Boolean).slice(0, MAX_HEROES);
    if (!chosen.length) throw new Error('My Party is empty.');
    story.party = chosen.map((c) => hero(c.cardId, c.level));
  }

  const hasFights = (story) => story.tiles.some((t) => t && t.foes);
  const unbeaten = (story, now, index) => !!story.tiles[index].foes && !now.beaten.includes(index);

  function startFight(story, now, index) {
    if (!story.party.length) throw new Error('Choose your heroes first.');
    now.battle = {
      index,
      turn: 0,
      gems: START_GEMS,
      heroes: story.party.map((h) => {
        const hp = 60 + 8 * h.level;
        return { cardId: h.cardId, hp, max: hp, attack: 10 + 2 * h.level, guard: false };
      }),
      foes: story.tiles[index].foes.map((f) => {
        const hp = 20 + 18 * f.strength;
        return { ...f, hp, max: hp, attack: 4 + 3 * f.strength };
      }),
      log: ['A fight!'],
    };
  }

  // Back to where the piece came from, with the fight still waiting.
  function retreat(now) {
    now.battle = null;
    now.at = now.from;
  }

  const roll = (power, rng) => Math.max(1, Math.round(power * (0.85 + rng() * 0.3)));
  const standing = (list) => list.filter((one) => one.hp > 0);

  // One hero's turn. `names` says what to call a card. When the last hero has
  // acted the enemies answer.
  function fight(story, run, move, target, rng, names) {
    const now = story[run];
    const battle = now && now.battle;
    if (!battle) throw new Error('There is no fight.');
    const info = Object.hasOwn(MOVES, move) ? MOVES[move] : null;
    if (!info) throw new Error('There is no such move.');
    if (battle.gems < info.cost) throw new Error(`That takes ${info.cost} gems.`);
    const actor = battle.heroes[battle.turn];
    const who = names(actor);
    battle.gems -= info.cost;
    const hit = (enemy, power) => {
      const damage = roll(power, rng);
      enemy.hp = Math.max(0, enemy.hp - damage);
      battle.log.push(`${who} hits ${names(enemy)} for ${damage}.${enemy.hp ? '' : ` ${names(enemy)} falls.`}`);
    };
    if (move === 'guard') {
      actor.guard = true;
      battle.gems = Math.min(MAX_GEMS, battle.gems + 1);
      battle.log.push(`${who} guards.`);
    } else if (move === 'mend') {
      const hurt = standing(battle.heroes).sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
      const healed = Math.min(hurt.max - hurt.hp, roll(actor.attack * 2, rng));
      hurt.hp += healed;
      battle.log.push(`${who} heals ${names(hurt)} for ${healed}.`);
    } else if (move === 'sweep') {
      for (const enemy of standing(battle.foes)) hit(enemy, actor.attack);
    } else {
      const enemy = battle.foes[target] && battle.foes[target].hp > 0 ? battle.foes[target] : standing(battle.foes)[0];
      hit(enemy, actor.attack * (move === 'power' ? 2 : 1));
    }
    if (!standing(battle.foes).length) {
      now.beaten.push(battle.index);
      now.battle = null;
      return ['You won the fight.', arrive(story, now)].filter(Boolean).join(' ');
    }
    let next = battle.turn + 1;
    while (next < battle.heroes.length && battle.heroes[next].hp <= 0) next += 1;
    if (next >= battle.heroes.length) {
      for (const enemy of standing(battle.foes)) {
        const alive = standing(battle.heroes);
        if (!alive.length) break;
        const victim = alive[Math.min(alive.length - 1, Math.floor(rng() * alive.length))];
        const damage = Math.max(1, Math.round(roll(enemy.attack, rng) / (victim.guard ? 2 : 1)));
        victim.hp = Math.max(0, victim.hp - damage);
        battle.log.push(`${names(enemy)} hits ${names(victim)} for ${damage}.${victim.hp ? '' : ` ${names(victim)} falls.`}`);
      }
      if (!standing(battle.heroes).length) {
        retreat(now);
        return 'Your party was beaten and fell back. They are ready to try again.';
      }
      // A new round: guards drop and another gem arrives.
      for (const one of battle.heroes) one.guard = false;
      battle.gems = Math.min(MAX_GEMS, battle.gems + 1);
      next = battle.heroes.findIndex((one) => one.hp > 0);
    }
    battle.turn = next;
    battle.log = battle.log.slice(-6);
    return '';
  }

  function flee(story, run) {
    if (!story[run] || !story[run].battle) throw new Error('There is no fight.');
    retreat(story[run]);
  }

  function edit(story, index, changes, cards) {
    const tile = cardAt(story, index);
    if ('text' in changes) set(tile, 'text', words(changes.text).trim());
    if ('lines' in changes) set(tile, 'lines', lines(changes.lines));
    if ('cardId' in changes) {
      if (changes.cardId && !cards.some((c) => c.id === changes.cardId)) throw new Error('That card no longer exists.');
      set(tile, 'cardId', changes.cardId);
      delete tile.unknown;
      delete tile.role;
    }
    if ('foes' in changes) set(tile, 'foes', foes(changes.foes, cards));
    if ('blocks' in changes) set(tile, 'blocks', !!changes.blocks);
    if ('art' in changes) set(tile, 'art', ART.test(changes.art) ? changes.art : '');
    if ('chest' in changes) set(tile, 'chest', item(changes.chest));
    if ('locked' in changes) set(tile, 'locked', words(changes.locked).trim());
    if ('ending' in changes) set(tile, 'ending', changes.ending === true);
    if ('needs' in changes) {
      const want = changes.needs || {};
      if (item(want.item)) tile.needs = { item: item(want.item) };
      else if (Number.isInteger(want.at)) {
        if (want.at === index || !walkable(tileAt(story, want.at))) throw new Error('Pick another card that can be walked on.');
        tile.needs = { at: want.at };
      } else delete tile.needs;
    }
    if ('door' in changes) {
      if (changes.door === null || changes.door === '') delete tile.door;
      else {
        if (changes.door === index || !walkable(tileAt(story, changes.door)) || tile.blocks) throw new Error('A door joins two cards that can be walked on.');
        tile.door = changes.door;
        // The other side leads back, unless it already goes somewhere.
        const other = story.tiles[changes.door];
        if (other.door === undefined) other.door = index;
      }
    }
    settle(story);
  }

  const item = (value) => String(value || '').trim().slice(0, MAX_ITEM);

  function setStart(story, index) {
    if (!walkable(cardAt(story, index))) throw new Error('The piece cannot stand there.');
    story.start = index;
  }

  // The cards around the piece on its own map, including the corners.
  function around(index) {
    const out = [];
    const first = mapOf(index) * SIZE;
    const x = index % WIDTH;
    const y = Math.floor((index - first) / WIDTH);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (x + dx >= 0 && x + dx < WIDTH && y + dy >= 0 && y + dy < HEIGHT) out.push(first + (y + dy) * WIDTH + x + dx);
      }
    }
    return out;
  }

  const adjacent = (a, b) => mapOf(a) === mapOf(b) && Math.abs((a % WIDTH) - (b % WIDTH)) + Math.abs(Math.floor(a / WIDTH) - Math.floor(b / WIDTH)) === 1;

  // Whether what a card asks for has been done.
  function met(story, now, tile) {
    const needs = tile.needs;
    if (!needs) return true;
    if (needs.item) return now.items.includes(needs.item);
    return now.visited.includes(needs.at) && !unbeaten(story, now, needs.at);
  }

  const lockedWords = (tile) => tile.locked || (tile.needs.item ? `You need the ${tile.needs.item}.` : 'Not yet. Something else needs doing first.');

  // What happens on the card the piece has reached, once any fight there is won.
  function arrive(story, now, through = false) {
    const index = now.at;
    const tile = story.tiles[index];
    const said = [];
    if (!now.visited.includes(index)) now.visited.push(index);
    if (tile.chest && !now.opened.includes(index)) {
      now.opened.push(index);
      if (!now.items.includes(tile.chest)) now.items.push(tile.chest);
      said.push(`You found: ${tile.chest}.`);
    }
    if (tile.ending) now.ended = true;
    else if (!through && tile.door !== undefined && walkable(story.tiles[tile.door])) {
      const to = story.tiles[tile.door];
      if (!met(story, now, to)) said.push(lockedWords(to));
      else {
        now.at = tile.door;
        now.seen = [...new Set([...now.seen, ...around(now.at)])];
        if (unbeaten(story, now, now.at)) startFight(story, now, now.at);
        else said.push(arrive(story, now, true));
      }
    }
    return said.filter(Boolean).join(' ');
  }

  function begin(story, run) {
    if (!playable(story)) throw new Error('Lay a card and choose where the piece starts.');
    if (hasFights(story) && !story.party.length) throw new Error('Choose your heroes first.');
    const now = { at: story.start, from: story.start, seen: around(story.start), beaten: [], visited: [], opened: [], items: [], ended: false, battle: null };
    if (unbeaten(story, now, story.start)) startFight(story, now, story.start);
    else arrive(story, now, true);
    story[run] = now;
  }

  // Returns what to tell the player.
  function step(story, index, run) {
    const now = story[run];
    if (!now) throw new Error('The story has not started.');
    if (now.battle) throw new Error('Finish the fight first.');
    if (now.ended) throw new Error('The story is over.');
    if (!adjacent(now.at, index) || !walkable(story.tiles[index])) throw new Error('The piece cannot go there.');
    if (!met(story, now, story.tiles[index])) return lockedWords(story.tiles[index]);
    const fighting = unbeaten(story, now, index);
    if (fighting) startFight(story, now, index);
    now.from = now.at;
    now.at = index;
    now.seen = [...new Set([...now.seen, ...around(index)])];
    return fighting ? '' : arrive(story, now);
  }

  // Forgets characters whose card has been deleted.
  function prune(stories, cards) {
    for (const story of stories) {
      for (const tile of story.tiles) {
        if (tile && tile.cardId && !cards.some((c) => c.id === tile.cardId)) {
          delete tile.cardId;
          if (tile.role) tile.unknown = true;
        }
        for (const enemy of (tile && tile.foes) || []) {
          if (enemy.cardId && !cards.some((c) => c.id === enemy.cardId)) {
            delete enemy.cardId;
            enemy.unknown = true;
          }
        }
      }
      story.party = story.party.filter((h) => cards.some((c) => c.id === h.cardId));
      // A fight with a card that is gone cannot go on.
      for (const run of ['play', 'test']) {
        const battle = story[run] && story[run].battle;
        if (battle && [...battle.heroes, ...battle.foes].some((one) => one.cardId && !cards.some((c) => c.id === one.cardId))) {
          retreat(story[run]);
        }
      }
    }
  }

  const pictures = (stories) => stories.flatMap((story) => story.tiles.filter((t) => t && t.art).map((t) => t.art));

  // The game as it is shared. A character is someone else's card, so what goes
  // with it is a role: where they stand, what they say, their age and gender.
  function shared(story, cards) {
    const keys = new Map();
    const roles = {};
    const anonymous = ({ cardId, role, ...rest }) => {
      const who = cardId ? `card ${cardId}` : role ? `role ${role}` : null;
      if (!who) return rest;
      if (!keys.has(who)) {
        const key = `r${keys.size + 1}`;
        keys.set(who, key);
        roles[key] = traits(cardId ? cards.find((c) => c.id === cardId) : story.roles[role]);
      }
      return { ...rest, unknown: true, role: keys.get(who) };
    };
    const tiles = story.tiles.map((tile) => {
      if (!tile) return null;
      const out = anonymous(tile);
      if (out.foes) out.foes = out.foes.map(anonymous);
      return out;
    });
    return { maps: [...story.maps], tiles, roles };
  }

  function restoreFight(raw, tile, index, cards) {
    if (!raw || !tile || !tile.foes || raw.index !== index || !Array.isArray(raw.heroes) || !Array.isArray(raw.foes)) return null;
    const body = (one) => ({ hp: count(one.hp, 0, 9999), max: count(one.max, 1, 9999), attack: count(one.attack, 1, 999) });
    const heroes = raw.heroes.slice(0, MAX_HEROES).filter((h) => h && cards.some((c) => c.id === h.cardId))
      .map((h) => ({ cardId: h.cardId, ...body(h), guard: h.guard === true }));
    const enemies = raw.foes.slice(0, MAX_FOES).filter(Boolean).map((f) => ({ ...foe({ ...f, strength: count(f.strength, 1, 10) }, cards), ...body(f) }));
    const turn = count(raw.turn, 0, MAX_HEROES - 1);
    if (!heroes[turn] || !heroes[turn].hp || !enemies.some((f) => f.hp)) return null;
    const log = (Array.isArray(raw.log) ? raw.log : []).slice(-6).map(words);
    return { index, turn, gems: count(raw.gems, 0, MAX_GEMS), heroes, foes: enemies, log };
  }

  // Rebuilds one game from untrusted save data.
  function normalize(raw, cards, id) {
    if (!raw || !Array.isArray(raw.tiles) || !raw.tiles.length || raw.tiles.length % SIZE || raw.tiles.length > SIZE * MAX_MAPS) return null;
    const story = blank(id, raw.title);
    story.maps = Array.from({ length: raw.tiles.length / SIZE }, (_, i) => mapName((raw.maps || [])[i], i));
    story.tiles = Array(raw.tiles.length).fill(null);
    raw.tiles.forEach((t, i) => {
      if (!t || !kind(t.kind)) return;
      story.tiles[i] = { kind: t.kind };
      edit(story, i, {
        text: t.text, lines: t.lines, blocks: t.blocks === true, art: String(t.art || ''),
        cardId: cards.some((c) => c.id === t.cardId) ? t.cardId : '', foes: t.foes,
        chest: t.chest, locked: t.locked, ending: t.ending === true,
      }, cards);
      // A character from someone else's game, waiting to be given one of ours.
      if (t.unknown === true && !story.tiles[i].cardId) story.tiles[i].unknown = true;
      if (ROLE.test(t.role || '')) story.tiles[i].role = t.role;
    });
    // Links come last, when every card they could point at has been laid.
    const inside = (i) => Number.isInteger(i) && i >= 0 && i < story.tiles.length;
    raw.tiles.forEach((t, i) => {
      const tile = story.tiles[i];
      if (!tile) return;
      if (inside(t.door) && !tile.blocks) tile.door = t.door;
      if (t.needs && item(t.needs.item)) tile.needs = { item: item(t.needs.item) };
      else if (t.needs && inside(t.needs.at)) tile.needs = { at: t.needs.at };
    });
    settle(story);
    if (Number.isInteger(raw.start) && walkable(story.tiles[raw.start])) story.start = raw.start;
    for (const [key, value] of Object.entries(raw.roles || {})) {
      if (ROLE.test(key)) story.roles[key] = traits(value);
    }
    for (const h of Array.isArray(raw.party) ? raw.party.slice(0, MAX_HEROES) : []) {
      if (h && cards.some((c) => c.id === h.cardId)) story.party.push(hero(h.cardId, h.level));
    }
    const place = (i) => Number.isInteger(i) && i >= 0 && i < story.tiles.length;
    const places_ = (list) => [...new Set((Array.isArray(list) ? list : []).filter(place))];
    for (const run of ['play', 'test']) {
      const was = raw[run];
      if (!was || !playable(story) || !walkable(story.tiles[was.at]) || !Array.isArray(was.seen)) continue;
      story[run] = {
        at: was.at,
        from: walkable(story.tiles[was.from]) ? was.from : story.start,
        seen: places_(was.seen),
        beaten: places_(was.beaten),
        visited: places_(was.visited),
        opened: places_(was.opened),
        items: [...new Set((Array.isArray(was.items) ? was.items : []).map(item).filter(Boolean))].slice(0, 200),
        ended: was.ended === true,
        battle: restoreFight(was.battle, story.tiles[was.at], was.at, cards),
      };
      // A fight that could not be read starts over when the card is stepped on again.
      if (!story[run].battle && unbeaten(story, story[run], was.at)) story[run].at = story[run].from;
    }
    story.done = raw.done === true && playable(story);
    return story;
  }

  const api = { MAX_MAPS, SIZE, mapOf, addMap, renameMap, deleteMap, traits, rolesIn, assign, autoCast, MAX_HEROES, MAX_FOES, MOVES, addHero, removeHero, bringParty, fight, flee, hasFights, MAX_GAMES, name, shared, WIDTH, HEIGHT, KINDS, blank, walkable, playable, paint, move, edit, setStart, around, adjacent, begin, step, prune, pictures, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Story = api;
})(this);
