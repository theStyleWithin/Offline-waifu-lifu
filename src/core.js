// Game rules. No file, window or network access, so it runs in the app and in tests.
(function (root) {
  'use strict';

  const RARITIES = [
    { name: 'Common', weight: 50, price: 10, color: '#9aa3ad' },
    { name: 'Uncommon', weight: 28, price: 25, color: '#4cc25a' },
    { name: 'Rare', weight: 14, price: 60, color: '#3b8cff' },
    { name: 'Epic', weight: 6, price: 150, color: '#a35bff' },
    { name: 'Legendary', weight: 2, price: 500, color: '#ffb31f' },
  ];
  const ELEMENTS = ['None', 'Fire', 'Water', 'Wind', 'Earth', 'Light', 'Dark', 'Metal', 'Nature', 'Electric', 'Ice', 'Music'];
  const TRAITS = ['Strong', 'Perceptive', 'Enduring', 'Charismatic', 'Intelligent', 'Agile', 'Lucky'];
  const NATURES = ['Bashful', 'Calm', 'Cheerful', 'Docile', 'Impish', 'Jolly', 'Modest', 'Quiet', 'Relaxed', 'Serious', 'Timid'];
  const PARTY_SIZE = 6;
  const MAX_PARTIES = 20;
  const MAX_FOLDERS = 50;
  // Cards and the characters collected from them are each arranged on their own.
  const AREAS = ['cards', 'characters'];
  const STATS = ['Strength', 'Perception', 'Endurance', 'Charisma', 'Intelligence', 'Agility', 'Luck'];
  const MAX_LEVEL = 100;
  const MAX_BOND = 100;
  const MAX_ITEMS = 999;
  const Items = typeof require === 'function' && typeof module !== 'undefined' ? require('./items') : root.Items;
  const Town = typeof require === 'function' && typeof module !== 'undefined' ? require('./town') : root.Town;
  const Home = typeof require === 'function' && typeof module !== 'undefined' ? require('./home') : root.Home;
  const Story = typeof require === 'function' && typeof module !== 'undefined' ? require('./story') : root.Story;
  const Farm = typeof require === 'function' && typeof module !== 'undefined' ? require('./farm') : root.Farm;
  const Battle = typeof require === 'function' && typeof module !== 'undefined' ? require('./battle') : root.Battle;
  const Quests = typeof require === 'function' && typeof module !== 'undefined' ? require('./quests') : root.Quests;
  const Wheels = typeof require === 'function' && typeof module !== 'undefined' ? require('./wheels') : root.Wheels;
  const Games = typeof require === 'function' && typeof module !== 'undefined' ? require('./games') : root.Games;
  // The screens a game can be reopened on.
  const VIEWS = ['swiper', 'party', 'collection', 'character', 'items', 'trader', 'town', 'story', 'vn', 'hotel', 'games', 'battle', 'quests', 'wheels', 'cards', 'backup'];
  const TALLIES = ['met', 'kept', 'sold', 'fed', 'gifted', 'wins', 'missions', 'built', 'picked'];
  // Which stat each trait leans towards.
  const TRAIT_STAT = { Strong: 0, Perceptive: 1, Enduring: 2, Charismatic: 3, Intelligent: 4, Agile: 5, Lucky: 6 };
  const ART_NAME = /^[a-z0-9-]+\.(png|jpg|gif|webp)$/;
  const ID = /^[a-z0-9-]+$/;

  function emptyState() {
    return { version: 1, gold: 0, cards: [], characters: [], party: Array(PARTY_SIZE).fill(null), parties: [{ id: 'party-1', name: 'Party 1', slots: null }], activeParty: 'party-1', encounter: null, behind: [], ahead: [], inventory: {}, town: null, freeTown: null, farm: null, freeFarm: null, stories: [], vns: [], folders: { cards: [], characters: [] }, lineup: [], menu: [], battle: null, match: null, saved: [], stage: 0, tally: {}, claimed: {}, daily: { last: '', count: 0 }, place: { view: 'swiper', viewing: '' } };
  }

  function text(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max);
  }

  function oneOf(value, list) {
    return list.includes(value) ? value : list[0];
  }

  function count(value) {
    return Number.isInteger(value) && value > 0 ? value : 0;
  }

  function tagList(value) {
    const parts = Array.isArray(value) ? value : String(value || '').split(',');
    return [...new Set(parts.map((t) => text(t, 30).toLowerCase()).filter(Boolean))].slice(0, 20);
  }

  function cardFields(input) {
    const name = text(input.name, 60);
    if (!name) throw new Error('A card needs a name.');
    if (!ART_NAME.test(input.art || '')) throw new Error('A card needs a picture.');
    return {
      name,
      artist: text(input.artist, 60),
      rarity: oneOf(input.rarity, RARITIES.map((r) => r.name)),
      element: oneOf(input.element, ELEMENTS),
      trait: oneOf(input.trait, TRAITS),
      nature: oneOf(input.nature, NATURES),
      tags: tagList(input.tags),
      ...(text(input.series, 60) && { series: text(input.series, 60) }),
      art: input.art,
      ...Story.traits(input),
    };
  }

  const findCard = (state, id) => state.cards.find((c) => c.id === id);

  function saveCard(state, input, newId, now) {
    const fields = cardFields(input);
    if (!input.id) {
      state.cards.push({ id: newId(), ...fields, minted: 0, createdAt: now });
      return;
    }
    const card = findCard(state, input.id);
    if (!card) throw new Error('That card no longer exists.');
    // Left out means cleared.
    delete card.age;
    delete card.gender;
    delete card.series;
    Object.assign(card, fields);
    Story.prune(state.stories, state.cards);
  }

  function setTraits(state, id, input) {
    const card = findCard(state, id);
    if (!card) throw new Error('That card no longer exists.');
    delete card.age;
    delete card.gender;
    Object.assign(card, Story.traits(input));
    Story.prune(state.stories, state.cards);
  }

  // Hides one card's art in the Card Maker until it is turned off again.
  function blurCard(state, id) {
    const card = findCard(state, id);
    if (!card) throw new Error('That card no longer exists.');
    if (card.blurred) delete card.blurred;
    else card.blurred = true;
  }

  function deleteCard(state, id) {
    const gone = new Set(state.characters.filter((c) => c.cardId === id).map((c) => c.id));
    state.cards = state.cards.filter((c) => c.id !== id);
    state.characters = state.characters.filter((c) => !gone.has(c.id));
    dropMembers(state, gone);
    Town.prune(state);
    state.battle = null;
    if (state.encounter && state.encounter.cardId === id) state.encounter = null;
    Story.prune(state.stories, state.cards);
    state.behind = state.behind.filter((met) => met.cardId !== id);
    state.ahead = state.ahead.filter((met) => met.cardId !== id);
  }

  // Takes in a card from a card file. One that is already here is left alone.
  // `folder` is the name of the folder it was in, matched by name or made.
  function importCard(state, card, folder, newId, now) {
    const id = ID.test(card.id || '') ? card.id : newId();
    if (findCard(state, id)) return false;
    const fields = cardFields(card);
    const name = text(folder, 40);
    let held = name && state.folders.cards.find((f) => f.name === name);
    if (name && !held && state.folders.cards.length < MAX_FOLDERS) {
      held = { id: newId(), name };
      state.folders.cards.push(held);
    }
    state.cards.push({ id, ...fields, minted: 0, createdAt: count(card.createdAt) || now,
      ...(card.blurred === true && { blurred: true }), ...(held && { folder: held.id }) });
    return true;
  }

  // Sends a card from one game to another. A copy is just the card, so the other
  // player meets it fresh. A move takes the characters collected from it too.
  function sendCard(from, to, id, move) {
    const card = findCard(from, id);
    if (!card) throw new Error('That card no longer exists.');
    let there = findCard(to, id);
    if (there && !move) throw new Error('That profile already has this card.');
    const offset = there ? there.minted : 0;
    if (!there) {
      there = { ...structuredClone(card), minted: 0 };
      // Folders belong to one profile.
      delete there.folder;
      to.cards.push(there);
    }
    if (!move) return;
    for (const ch of from.characters.filter((c) => c.cardId === id)) {
      const moved = { ...structuredClone(ch), serial: ch.serial + offset };
      delete moved.folder;
      to.characters.push(moved);
    }
    there.minted = offset + card.minted;
    deleteCard(from, id);
  }

  // Picks a rarity by weight among those you have cards for, then a card of that rarity.
  // Party luck raises the odds of anything above Common by up to 20%.
  function pickCard(state, rng, rareOnly = false) {
    const boost = 1 + Math.min(partyStats(state).Luck, 20) / 100;
    let present = RARITIES.filter((r) => state.cards.some((c) => c.rarity === r.name));
    const rare = present.filter((r) => r.name !== 'Common' && r.name !== 'Uncommon');
    if (rareOnly && rare.length) present = rare;
    const weight = (r) => (r.name === 'Common' ? r.weight : r.weight * boost);
    let roll = rng() * present.reduce((sum, r) => sum + weight(r), 0);
    const rarity = present.find((r) => (roll -= weight(r)) < 0) || present[present.length - 1];
    const pool = state.cards.filter((c) => c.rarity === rarity.name);
    return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  }

  const HISTORY = 50;

  function draw(state, rng) {
    if (state.encounter || !state.cards.length) return;
    const card = pickCard(state, rng);
    card.minted += 1;
    state.encounter = { cardId: card.id, serial: card.minted };
  }

  // Skipping decides nothing: whoever was passed over can be gone back to.
  function skip(state, rng) {
    if (!state.encounter) throw new Error('There is nobody to skip.');
    state.behind.push(state.encounter);
    if (state.behind.length > HISTORY) state.behind.shift();
    state.encounter = state.ahead.shift() || null;
    draw(state, rng);
  }

  function back(state) {
    if (!state.behind.length) throw new Error('There is nobody to go back to.');
    if (state.encounter) state.ahead.unshift(state.encounter);
    state.encounter = state.behind.pop();
  }

  function newCharacter(card, serial, id, now) {
    return { id, cardId: card.id, serial, level: 1, xp: 0, bond: 0, stats: STATS.map(() => 0), obtainedAt: now };
  }

  const rarityOf = (card) => RARITIES.find((r) => r.name === card.rarity);

  // Party perception raises what a sale pays by up to 50%.
  function sellPrice(state, card) {
    return Math.round(rarityOf(card).price * (1 + Math.min(partyStats(state).Perception, 50) / 100));
  }

  function resolve(state, choice, newId, now) {
    const met = state.encounter;
    if (!met) throw new Error('There is nobody to choose.');
    const card = findCard(state, met.cardId);
    if (choice === 'keep') state.characters.push(newCharacter(card, met.serial, newId(), now));
    else if (choice === 'sell') state.gold += sellPrice(state, card);
    else if (choice !== 'discard') throw new Error('Unknown choice.');
    counted(state, 'met');
    if (choice !== 'discard') counted(state, choice === 'keep' ? 'kept' : 'sold');
    // After going back, carry on with whoever came next.
    state.encounter = state.ahead.shift() || null;
  }

  function findCharacter(state, id) {
    const found = state.characters.find((c) => c.id === id);
    if (!found) throw new Error('That character is not in your collection.');
    return found;
  }

  function release(state, id) {
    const ch = findCharacter(state, id);
    state.gold += sellPrice(state, findCard(state, ch.cardId));
    state.characters = state.characters.filter((c) => c !== ch);
    dropMembers(state, new Set([id]));
    Town.prune(state);
    counted(state, 'sold');
  }

  const xpNeeded = (level) => 20 + level * 10;

  // Half of all points go to the trait's stat, the rest anywhere.
  function dealPoint(ch, card, rng) {
    const stat = rng() < 0.5 ? TRAIT_STAT[card.trait] : Math.floor(rng() * STATS.length);
    ch.stats[Math.min(stat, STATS.length - 1)] += 1;
  }

  function levelUp(ch, card, rng) {
    ch.level += 1;
    dealPoint(ch, card, rng);
  }

  function gainXp(ch, card, amount, rng) {
    if (ch.level >= MAX_LEVEL) return;
    ch.xp += amount;
    while (ch.level < MAX_LEVEL && ch.xp >= xpNeeded(ch.level)) {
      ch.xp -= xpNeeded(ch.level);
      levelUp(ch, card, rng);
    }
    if (ch.level >= MAX_LEVEL) ch.xp = 0;
  }

  const townXp = (state, ch, amount, rng) => gainXp(ch, findCard(state, ch.cardId), amount, rng);

  function freeAction(state, action, args) {
    const onFarm = args.map === 'farm';
    const key = onFarm ? 'freeFarm' : 'freeTown';
    const other = onFarm ? 'freeTown' : 'freeFarm';
    if (action === 'freeReset') {
      state[key] = null;
      return '';
    }
    const map = state[key] || (onFarm ? Farm.blank() : Town.blank());
    if (action === 'freePaint') {
      const info = Object.hasOwn(Town.TYPES, args.type) ? Town.TYPES[args.type] : null;
      if (info && (onFarm ? !info.home && !Farm.BUILDINGS.includes(args.type) : info.farmOnly)) throw new Error('That cannot be built here.');
      Town.paint(map, args.index, args.type);
      if (args.type === 'field' && Farm.crop(args.crop)) Object.assign(map.tiles[args.index], { crop: args.crop, age: Farm.CROPS[args.crop].days });
    }
    else if (action === 'freeRename') Town.rename(map, args.name);
    else if (action === 'freeMoveIn') {
      Town.moveIn(map, args.index, args.characterId, state.characters);
      // One home between the two free maps.
      if (state[other]) Town.moveOut(state[other], args.characterId);
    }
    else if (action === 'freeMoveOut') Town.moveOut(map, args.characterId);
    else if (action === 'freeDecorate') Home.decorate(map.tiles[args.index], args.room, args.cell, args.item, null);
    else if (action === 'freeSurface') Home.surface(map.tiles[args.index], args.room, args.wall, args.floor);
    else throw new Error('Unknown action.');
    state[key] = map;
    return '';
  }

  function farmAction(state, action, args) {
    const farm = state.farm || Farm.blank();
    let said = '';
    if (action === 'farmBuild') {
      Farm.build(state, farm, args.index, args.type);
      counted(state, 'built');
    }
    else if (action === 'farmClear') Farm.clear(state, farm, args.index);
    else if (action === 'farmPlant') said = Farm.plant(state, farm, args.index, args.crop);
    else if (action === 'farmHarvest') said = Farm.harvest(farm, args.index);
    else if (action === 'farmWork') Farm.setWorking(farm, args.characterId, !!args.working);
    else if (action === 'farmSell') said = Farm.sell(state, farm, args.crop);
    else if (action === 'farmSellAll') said = Farm.sellAll(state, farm);
    else if (action === 'farmToItems') said = Farm.toItems(state, farm, args.crop);
    else if (action === 'farmToTown') said = Farm.toTown(state, farm, args.crop);
    else if (action === 'farmRename') Town.rename(farm, args.name);
    else throw new Error('Unknown action.');
    state.farm = farm;
    return said;
  }

  // Moves someone into a home in the town or on the farm; they have one between the two.
  function moveHome(state, action, args) {
    const onFarm = args.map === 'farm';
    const map = onFarm ? state.farm : state.town;
    if (!map) throw new Error('There is no home there.');
    if (action === 'moveIn') {
      Town.moveIn(map, args.index, args.characterId, state.characters);
      const other = onFarm ? state.town : state.farm;
      if (other) Town.moveOut(other, args.characterId);
    } else Town.moveOut(map, args.characterId);
    if (state.farm) Farm.prune(state.farm);
    return '';
  }

  // Furniture, wallpaper and floors in a home in the town or on the farm.
  function insideHome(state, action, args) {
    const map = args.map === 'farm' ? state.farm : state.town;
    if (!map) throw new Error('There is no home there.');
    if (action === 'decorate') Home.decorate(map.tiles[args.index], args.room, args.cell, args.item, state);
    else Home.surface(map.tiles[args.index], args.room, args.wall, args.floor);
    return '';
  }

  // One change to the town. Returns what to tell the player.
  function townAction(state, action, args, rng) {
    if (action === 'foundTown') {
      if (!state.town) state.town = Town.found(rng);
      return '';
    }
    // Free building has a town and a farm of its own: no gold, days, quests or missions.
    if (action.startsWith('free')) return freeAction(state, action, args);
    const town = state.town;
    if (!town) throw new Error('There is no town yet.');
    if (action.startsWith('farm')) return farmAction(state, action, args);
    if (action === 'decorate' || action === 'surface') return insideHome(state, action, args);
    if (action === 'moveIn' || action === 'moveOut') return moveHome(state, action, args);
    if (action === 'build') {
      Town.build(town, args.index, args.type, state);
      counted(state, 'built');
    }
    else if (action === 'upgrade') Town.upgrade(town, args.index);
    else if (action === 'clearPlot') Town.clear(town, args.index, state);
    else if (action === 'harvest') {
      const ripe = Town.ripe(town).length;
      const said = Town.harvest(state, args.index, rng);
      counted(state, 'picked', ripe - Town.ripe(town).length);
      return said;
    }
    else if (action === 'mission') Town.sendOnMission(state, args.missionId, args.characterId, STATS);
    else if (action === 'endDay') {
      counted(state, 'missions', town.missions.length);
      Town.endDay(state, rng, townXp);
      town.log.push(...Farm.endDay(state, rng, townXp));
    }
    else if (action === 'renameTown') Town.rename(town, args.name);
    else throw new Error('Unknown action.');
    return '';
  }

  // One change to one of the games the player is building or playing.
  function storyAction(state, action, args, newId, rng) {
    if (action === 'storyNew') {
      if (state.stories.length >= Story.MAX_GAMES) throw new Error(`There is room for ${Story.MAX_GAMES} games. Delete one first.`);
      const story = Story.blank(newId(), args.title);
      state.stories.push(story);
      return story.id;
    }
    const story = state.stories.find((s) => s.id === args.id);
    if (!story) throw new Error('That game is gone.');
    const building = () => {
      if (story.done) throw new Error('Move it back to development to change it.');
    };
    if (action === 'storyDelete') state.stories = state.stories.filter((s) => s !== story);
    else if (action === 'storyTitle') story.title = Story.name(args.title) || story.title;
    else if (action === 'storyDone') {
      if (args.done && !Story.playable(story)) throw new Error('A finished game needs a card and a start.');
      story.done = !!args.done;
    }
    // Only a finished game keeps real progress; anything else is a playtest.
    else if (action === 'storyPlay') {
      const run = story.done ? 'play' : 'test';
      if (args.restart || !story[run]) Story.begin(story, run);
    }
    else if (action === 'storyStep') return Story.fill(Story.step(story, args.index, story.done ? 'play' : 'test'), story, state.cards);
    else if (action === 'storyFlee') Story.flee(story, story.done ? 'play' : 'test');
    else if (action === 'storyFight') {
      const names = (one) => one.name || (one.unknown ? (one.role ? Story.fill(`[Unknown character ${one.role.slice(1)}]`, story, state.cards).replace(/^\[|\]$/g, '') : 'Unknown character') : (findCard(state, one.cardId) || { name: 'Someone' }).name);
      return Story.fight(story, story.done ? 'play' : 'test', args.move, args.target, rng, names);
    }
    // Heroes are the player's choice, so they can change in a finished game too.
    else if (action === 'storyHeroAdd') Story.addHero(story, args.cardId, 1, state.cards);
    else if (action === 'storyHeroRemove') Story.removeHero(story, args.slot);
    else if (action === 'storyBringParty') Story.bringParty(story, state.party, state.characters);
    else if (action === 'storyCast') Story.assign(story, args.role, args.cardId, state.cards);
    else if (action === 'storyName') Story.call(story, args.role, args.name);
    else if (action === 'storyAutoCast') {
      const { filled, open } = Story.autoCast(story, state.cards);
      // Say what each role still empty is waiting for.
      const left = Story.rolesIn(story).filter((role) => !role.cardId).map((role) => {
        const wants = [role.age === undefined ? '' : role.age < 18 ? 'an age under 18' : 'an age of 18 or more', role.gender && `gender ${role.gender}`]
          .filter(Boolean).join(' and ');
        return `Role ${role.key.slice(1)}${wants ? ` needs a card with ${wants}` : ': pick it yourself'}.`;
      });
      const more = left.length > 3 ? ` And ${left.length - 3} more.` : '';
      return [`Filled ${filled} of ${open} empty ${open === 1 ? 'role' : 'roles'}.`, ...left.slice(0, 3)].join(' ') + more;
    }
    else if (action === 'storyPaint') { building(); Story.paint(story, args.index, args.kind); }
    else if (action === 'storyMove') { building(); Story.move(story, args.from, args.to); }
    else if (action === 'storyEdit') { building(); Story.edit(story, args.index, args.changes, state.cards); }
    else if (action === 'storyStart') { building(); Story.setStart(story, args.index); }
    else if (action === 'storyMapAdd') { building(); Story.addMap(story, args.name); }
    else if (action === 'storyMapName') { building(); Story.renameMap(story, args.map, args.name); }
    else if (action === 'storyMapDelete') { building(); Story.deleteMap(story, args.map); }
    else throw new Error('Unknown action.');
    return '';
  }

  // A cartridge is known by its file's size and a sum over it.
  const CART = /^[0-9]{1,12}-[0-9a-f]{1,8}$/;

  // Visual novels: the story itself is a file beside the save; this is its slot.
  const MAX_VNS = 100;
  const SAVE_KEY = /^(auto|slot[1-6]|speed|vol)$/;
  const MAX_SAVE = 400000;

  function vnAction(state, action, args) {
    const vn = state.vns.find((v) => v.id === args.id);
    if (!vn) throw new Error('That visual novel is gone.');
    if (action === 'vnDelete') state.vns = state.vns.filter((v) => v !== vn);
    else if (action === 'vnRename') vn.name = String(args.name || '').trim().slice(0, 120) || vn.name;
    else if (action === 'vnKeep') {
      if (!SAVE_KEY.test(args.key) || typeof args.value !== 'string' || args.value.length > MAX_SAVE) throw new Error('That could not be saved.');
      vn.saves[args.key] = args.value;
    } else if (action === 'vnName') {
      // The importer's own name for one of the story's placeholders.
      const n = String(args.n);
      const chosen = String(args.name || '').trim().slice(0, 40);
      if (!/^[0-9]{1,4}$/.test(n)) throw new Error('No such character.');
      const names = { ...vn.names };
      if (chosen) names[n] = chosen;
      else delete names[n];
      vn.names = names;
    } else throw new Error('Unknown action.');
  }

  function addVn(state, id, name) {
    if (state.vns.length >= MAX_VNS) throw new Error(`There is room for ${MAX_VNS} visual novels. Delete one first.`);
    state.vns.push({ id, name: String(name).slice(0, 120), saves: {} });
  }

  function setPlace(state, view, viewing) {
    state.place = { view: VIEWS.includes(view) ? view : 'swiper', viewing: state.characters.some((c) => c.id === viewing) ? viewing : '' };
  }

  // A finished mini game pays out once: gold for a win, affection for playing.
  function settle(state, match, mood, rng) {
    const ch = findCharacter(state, match.characterId);
    match.line = Games.line(mood, rng);
    // A finished game cannot be gone back to and won over again.
    state.saved = state.saved.filter((m) => !savedAs(match.kind, match.characterId)(m));
    if (mood === 'quit') return;
    ch.bond = Math.min(MAX_BOND, ch.bond + { won: 3, draw: 2, lost: 1 }[mood]);
    if (mood === 'won') state.gold += Games.KINDS.find((k) => k.id === match.kind).gold;
  }

  // Each character keeps one game of each kind set aside.
  const savedAs = (kind, characterId) => (m) => m.kind === kind && m.characterId === characterId;

  function gameAction(state, action, args, rng) {
    if (action === 'gameSave') {
      const { match } = state;
      if (!match || match.over) throw new Error('There is no game to save.');
      state.saved = [...state.saved.filter((m) => !savedAs(match.kind, match.characterId)(m)), structuredClone(match)];
      return 'Game saved.';
    }
    // Leaving keeps what was last saved, and nothing since.
    if (action === 'gameExit') {
      state.match = null;
      return;
    }
    if (action === 'gameResume') {
      const found = state.saved.find(savedAs(args.kind, args.characterId));
      if (!found) throw new Error('That saved game is gone.');
      if (state.match && !state.match.over) throw new Error('Save or finish the game you are in first.');
      state.match = structuredClone(found);
      return;
    }
    if (action === 'gameStart') {
      findCharacter(state, args.characterId);
      // A new game takes the place of the one set aside.
      state.saved = state.saved.filter((m) => !savedAs(args.kind, args.characterId)(m));
      state.match = { ...Games.start(args.kind, rng), characterId: args.characterId, line: Games.line('start', rng) };
      return;
    }
    if (action === 'gameLeave') {
      if (state.match && !state.match.over) throw new Error('Finish the game, or give up, first.');
      state.match = null;
      return;
    }
    if (action === 'gameSync') {
      // The falling blocks run on screen, which hands the boards back to keep.
      const { match } = state;
      const kept = match && match.kind === 'stack' && !match.over && Games.normalize({ kind: 'stack', pos: args.pos });
      if (kept && kept.pos.stamp === match.pos.stamp) match.pos = kept.pos;
      return;
    }
    if (!state.match) throw new Error('There is no game going.');
    if (action === 'gameResign') {
      if (state.match.over) return;
      state.match.over = 'lost';
      settle(state, state.match, 'quit', rng);
    } else if (action === 'gameMove') {
      state.match = Games.play(state.match, args.move || {}, rng);
      if (state.match.over) settle(state, state.match, state.match.over, rng);
    } else throw new Error('Unknown action.');
  }

  function counted(state, name, by = 1) {
    state.tally[name] = (state.tally[name] || 0) + by;
  }

  function addItem(state, id, quantity = 1) {
    state.inventory[id] = Math.min(MAX_ITEMS, (state.inventory[id] || 0) + quantity);
  }

  // Hands over gold or items and names what was given.
  function give(state, prize, quantity) {
    if (prize === 'gold') {
      state.gold += quantity;
      return `${quantity} gold`;
    }
    addItem(state, prize, quantity);
    return `${quantity} × ${Items.byId(prize).name}`;
  }

  function spin(state, wheelId, times, rng) {
    const wheel = Wheels.WHEELS.find((w) => w.id === wheelId);
    if (!wheel || (times !== 1 && times !== 10)) throw new Error('No such spin.');
    if (state.gold < wheel.cost * times) throw new Error('Not enough gold.');
    state.gold -= wheel.cost * times;
    const luck = partyStats(state).Luck;
    const won = [];
    let last = 0;
    for (let i = 0; i < times; i++) {
      last = Wheels.roll(wheel, luck, rng);
      won.push(give(state, wheel.slices[last].prize, wheel.slices[last].quantity));
    }
    return { last, message: `You won ${won.join(', ')}.` };
  }

  function claimDaily(state, day) {
    if (state.daily.last === day) throw new Error('Today’s reward is already claimed.');
    const prizes = Wheels.DAILY[state.daily.count % Wheels.DAILY.length];
    const won = prizes.map(([prize, quantity]) => give(state, prize, quantity));
    state.daily = { last: day, count: state.daily.count + 1 };
    return `You got ${won.join(' and ')}.`;
  }

  function battleStart(state, stage, rng) {
    if (state.battle) throw new Error('A fight is already going on.');
    if (!Number.isInteger(stage) || stage < 1 || stage > state.stage + 1) throw new Error('Clear the earlier stages first.');
    const team = state.party.map((id) => state.characters.find((c) => c.id === id)).filter(Boolean)
      .map((c) => Battle.fighter(c, findCard(state, c.cardId)));
    state.battle = Battle.start(team, stage, state.town ? Town.defense(state.town) : 0, rng);
  }

  // One round of the fight. Winning pays out straight away.
  function battleMove(state, args, rng) {
    let action = args;
    if (args.move === 'item') {
      const item = Items.byId(args.itemId);
      if (!item || item.kind !== 'combat' || !state.inventory[item.id]) throw new Error('You do not have that potion.');
      action = { move: 'item', item };
    }
    Battle.move(state.battle, action, rng);
    if (action.item) {
      state.inventory[action.item.id] -= 1;
      if (!state.inventory[action.item.id]) delete state.inventory[action.item.id];
    }
    if (state.battle.over !== 'won') return;
    const { stage, team } = state.battle;
    const won = Battle.rewards(stage);
    state.gold += won.gold;
    if (won.item) addItem(state, won.item);
    for (const member of team) {
      const ch = state.characters.find((c) => c.id === member.id);
      if (ch) gainXp(ch, findCard(state, ch.cardId), won.xp, rng);
    }
    state.stage = Math.max(state.stage, stage);
    counted(state, 'wins');
  }

  function claim(state, questId) {
    const quest = Quests.QUESTS.find((q) => q.id === questId);
    const at = quest && Quests.progress(state, quest);
    if (!at || !at.ready) throw new Error('That quest is not finished.');
    state.gold += at.gold;
    if (quest.item) addItem(state, quest.item);
    state.claimed[quest.id] = (state.claimed[quest.id] || 0) + 1;
    return `${quest.name}: ${at.gold} gold claimed.`;
  }

  // Each nature has one favourite flavor, worth double.
  function favoriteFlavor(nature) {
    return Items.FLAVORS[NATURES.indexOf(nature) % Items.FLAVORS.length];
  }

  function partyStats(state) {
    const members = state.party.map((id) => state.characters.find((c) => c.id === id)).filter(Boolean);
    const out = { Level: members.length ? Math.round(members.reduce((n, c) => n + c.level, 0) / members.length) : 0 };
    STATS.forEach((name, i) => { out[name] = members.reduce((n, c) => n + c.stats[i], 0); });
    return out;
  }

  // A small, repeatable shuffle so that each date has its own deals.
  function seeded(text) {
    let h = 2166136261;
    for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
  }

  function dailyDeals(day) {
    const rng = seeded(day);
    const pool = Items.ITEMS.map((i) => i.id);
    return Array.from({ length: 5 }, () => pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }

  // Deals take 35% off; party charisma takes up to 15% more.
  function buyPrice(state, itemId, day) {
    const item = Items.byId(itemId);
    if (!item) throw new Error('The trader does not sell that.');
    const deal = dailyDeals(day).includes(itemId) ? 0.65 : 1;
    const charm = 1 - Math.min(partyStats(state).Charisma, 15) / 100;
    return Math.max(1, Math.round(item.price * deal * charm));
  }

  function buy(state, itemId, quantity, day) {
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Choose how many to buy.');
    const cost = buyPrice(state, itemId, day) * quantity;
    const owned = state.inventory[itemId] || 0;
    if (owned + quantity > MAX_ITEMS) throw new Error(`You can hold ${MAX_ITEMS} of an item.`);
    if (state.gold < cost) throw new Error('Not enough gold.');
    state.gold -= cost;
    state.inventory[itemId] = owned + quantity;
  }

  // Uses one item and says what happened. A use that would do nothing is refused.
  function useItem(state, itemId, characterId, rng, newId, now) {
    const item = Items.byId(itemId);
    if (!item || !state.inventory[itemId]) throw new Error('You do not have that item.');
    if (item.kind === 'combat') throw new Error('Use that during a fight.');
    let message;
    if (item.effect === 'pack' || item.effect === 'rarepack') {
      if (!state.cards.length) throw new Error('Make a card first.');
      const names = [];
      for (let i = 0; i < item.amount; i++) {
        const card = pickCard(state, rng, item.effect === 'rarepack');
        card.minted += 1;
        state.characters.push(newCharacter(card, card.minted, newId(), now));
        names.push(`${card.name} #${card.minted} (${card.rarity})`);
      }
      message = `You got ${names.join(', ')}.`;
    } else {
      const ch = findCharacter(state, characterId);
      const card = findCard(state, ch.cardId);
      const before = ch.level;
      if (item.kind === 'food') {
        if (ch.level >= MAX_LEVEL) throw new Error(`${card.name} is already at the top level.`);
        const loved = item.flavor === favoriteFlavor(card.nature);
        // A close bond adds up to 50% more experience.
        const xp = Math.round(item.xp * (loved ? 2 : 1) * (1 + ch.bond / 200));
        gainXp(ch, card, xp, rng);
        counted(state, 'fed');
        message = `${card.name} ${loved ? 'loved' : 'ate'} the ${item.name}: +${xp} XP.`;
      } else if (item.kind === 'gift') {
        if (ch.bond >= MAX_BOND) throw new Error(`Your bond with ${card.name} is already full.`);
        ch.bond = Math.min(MAX_BOND, ch.bond + item.bond);
        counted(state, 'gifted');
        message = `${card.name} liked the ${item.name}. Bond ${ch.bond}/${MAX_BOND}.`;
      } else if (item.effect === 'level') {
        if (ch.level >= MAX_LEVEL) throw new Error(`${card.name} is already at the top level.`);
        levelUp(ch, card, rng);
        if (ch.level >= MAX_LEVEL) ch.xp = 0;
        message = `${card.name} grew a level.`;
      } else if (item.effect === 'retrain') {
        const points = ch.stats.reduce((a, b) => a + b, 0);
        if (!points) throw new Error(`${card.name} has no stat points yet.`);
        ch.stats = STATS.map(() => 0);
        for (let i = 0; i < points; i++) dealPoint(ch, card, rng);
        message = `${card.name} retrained.`;
      }
      if (ch.level > before) message += ` Now level ${ch.level}!`;
    }
    state.inventory[itemId] -= 1;
    if (!state.inventory[itemId]) delete state.inventory[itemId];
    return message;
  }

  // state.party holds the slots of the active party, which is what the game
  // plays with. Every other party keeps its own in the list.
  function findParty(state, id) {
    const found = state.parties.find((p) => p.id === id);
    if (!found) throw new Error('That party is gone.');
    return found;
  }

  const partySlots = (state, id) => (id === state.activeParty ? state.party : findParty(state, id).slots);

  function keepSlots(state, id, slots) {
    if (id === state.activeParty) state.party = slots;
    else findParty(state, id).slots = slots;
  }

  function dropMembers(state, gone) {
    if (state.match && gone.has(state.match.characterId)) state.match = null;
    state.saved = state.saved.filter((m) => !gone.has(m.characterId));
    for (const party of state.parties) {
      keepSlots(state, party.id, partySlots(state, party.id).map((p) => (gone.has(p) ? null : p)));
    }
  }

  function checkSlot(slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= PARTY_SIZE) throw new Error('No such party slot.');
  }

  // A character stands once in a party, and may be in several parties.
  function setParty(state, slot, characterId, partyId = state.activeParty) {
    checkSlot(slot);
    if (characterId !== null && !state.characters.some((c) => c.id === characterId)) {
      throw new Error('That character is not in your collection.');
    }
    const slots = partySlots(state, partyId).map((p) => (p === characterId ? null : p));
    slots[slot] = characterId;
    keepSlots(state, partyId, slots);
  }

  const partyName = (value, fallback) => String(value || '').trim().slice(0, 40) || fallback;

  function partyAction(state, action, args, newId) {
    if (action === 'partyNew') {
      if (state.parties.length >= MAX_PARTIES) throw new Error(`There is room for ${MAX_PARTIES} parties. Delete one first.`);
      let n = state.parties.length + 1;
      while (state.parties.some((p) => p.name === `Party ${n}`)) n += 1;
      state.parties.push({ id: newId(), name: partyName(args.name, `Party ${n}`), slots: Array(PARTY_SIZE).fill(null) });
    } else if (action === 'partyName') {
      const party = findParty(state, args.id);
      party.name = partyName(args.name, party.name);
    } else if (action === 'partyActivate') {
      const next = findParty(state, args.id);
      if (next.id === state.activeParty) return;
      findParty(state, state.activeParty).slots = state.party;
      state.party = next.slots;
      next.slots = null;
      state.activeParty = next.id;
    } else if (action === 'partyDelete') {
      const party = findParty(state, args.id);
      if (party.id === state.activeParty) throw new Error('Make another party active before deleting this one.');
      state.parties = state.parties.filter((p) => p !== party);
    } else if (action === 'partyMove') {
      const from = state.parties.indexOf(findParty(state, args.id));
      if (!Number.isInteger(args.to) || args.to < 0 || args.to >= state.parties.length) throw new Error('No such place in the list.');
      state.parties.splice(args.to, 0, ...state.parties.splice(from, 1));
    } else if (action === 'partySwap') {
      checkSlot(args.from);
      checkSlot(args.to);
      const slots = [...partySlots(state, args.id)];
      [slots[args.from], slots[args.to]] = [slots[args.to], slots[args.from]];
      keepSlots(state, args.id, slots);
    } else throw new Error('Unknown action.');
  }

  function tagCard(state, id, add, remove) {
    const card = findCard(state, id);
    if (!card) throw new Error('That card no longer exists.');
    card.tags = tagList([...card.tags, ...tagList(add)]).filter((t) => t !== remove);
  }

  // Folders, and the order things are dragged into.
  // The main menu's buttons in the order the player likes them; screens left
  // out keep their usual place after these.
  function arrangeMenu(state, order) {
    state.menu = [...new Set(Array.isArray(order) ? order : [])].filter((name) => VIEWS.includes(name));
  }

  function arrangeAction(state, action, args, newId) {
    const { area } = args;
    if (!AREAS.includes(area)) throw new Error('Unknown action.');
    const folders = state.folders[area];
    const things = state[area];
    const find = (list, id, what) => {
      const found = list.find((x) => x.id === id);
      if (!found) throw new Error(`That ${what} is gone.`);
      return found;
    };
    const what = area === 'cards' ? 'card' : 'character';
    if (action === 'folderNew') {
      const name = text(args.name, 40);
      if (!name) throw new Error('Give the folder a name.');
      if (folders.length >= MAX_FOLDERS) throw new Error(`There is room for ${MAX_FOLDERS} folders.`);
      folders.push({ id: newId(), name });
    } else if (action === 'folderName') {
      const folder = find(folders, args.id, 'folder');
      folder.name = text(args.name, 40) || folder.name;
    } else if (action === 'folderDelete') {
      find(folders, args.id, 'folder');
      state.folders[area] = folders.filter((f) => f.id !== args.id);
      for (const thing of things) if (thing.folder === args.id) delete thing.folder;
    } else if (action === 'folderPut') {
      const thing = find(things, args.id, what);
      if (args.folder) thing.folder = find(folders, args.folder, 'folder').id;
      else delete thing.folder;
    } else if (action === 'arrange') {
      // The one dragged takes the place of the one it is dropped on.
      const order = area === 'cards' ? things.map((x) => x.id) : collection(state, { sort: args.sort || 'my order' }).map((x) => x.id);
      const from = order.indexOf(args.id);
      const to = order.indexOf(args.target);
      if (from < 0 || to < 0) throw new Error(`That ${what} is gone.`);
      order.splice(to, 0, ...order.splice(from, 1));
      if (area === 'cards') state.cards = order.map((id) => find(things, id, what));
      else state.lineup = order;
    } else throw new Error('Unknown action.');
  }

  const inFolder = (thing, folder) => !folder || (folder === 'none' ? !thing.folder : thing.folder === folder);
  const matches = (card, needle) => [card.name, card.artist, card.series || '', ...card.tags].some((v) => v.toLowerCase().includes(needle));

  // Characters joined with their cards, filtered and sorted for the collection screen.
  function collection(state, { search = '', rarity = '', element = '', trait = '', nature = '', series = '', tag = '', folder = '', sort = 'newest' } = {}) {
    const needle = search.trim().toLowerCase();
    const rank = (r) => RARITIES.findIndex((x) => x.name === r);
    const rows = state.characters
      .map((ch, order) => ({ ...ch, order, card: findCard(state, ch.cardId) }))
      .filter(({ card, ...ch }) =>
        inFolder(ch, folder) && (!series || card.series === series) && (!tag || card.tags.includes(tag)) &&
        (!needle || matches(card, needle)) &&
        (!rarity || card.rarity === rarity) &&
        (!element || card.element === element) &&
        (!trait || card.trait === trait) &&
        (!nature || card.nature === nature));
    const place = new Map(state.lineup.map((id, i) => [id, i]));
    const at = (c) => (place.has(c.id) ? place.get(c.id) : -1);
    const by = {
      // Anyone not yet dragged anywhere comes first, newest first.
      'my order': (a, b) => at(a) - at(b) || b.order - a.order,
      newest: (a, b) => b.order - a.order,
      oldest: (a, b) => a.order - b.order,
      level: (a, b) => b.level - a.level || b.order - a.order,
      bond: (a, b) => b.bond - a.bond || b.order - a.order,
      name: (a, b) => a.card.name.localeCompare(b.card.name) || a.serial - b.serial,
      rarity: (a, b) => rank(b.card.rarity) - rank(a.card.rarity) || a.card.name.localeCompare(b.card.name),
    };
    return rows.sort(by[sort] || by.newest);
  }

  // Rebuilds a save from untrusted data (a file on disk or a restored backup).
  function normalize(raw) {
    if (!raw || raw.version !== 1 || !Array.isArray(raw.cards) || !Array.isArray(raw.characters)) {
      throw new Error('This is not a save from this game.');
    }
    const state = emptyState();
    state.gold = count(raw.gold);
    for (const area of AREAS) {
      const list = (raw.folders || {})[area];
      for (const f of Array.isArray(list) ? list.slice(0, MAX_FOLDERS) : []) {
        if (f && ID.test(f.id || '') && text(f.name, 40) && !state.folders[area].some((g) => g.id === f.id)) {
          state.folders[area].push({ id: f.id, name: text(f.name, 40) });
        }
      }
    }
    const filed = (area, thing) => state.folders[area].some((f) => f.id === thing.folder) && { folder: thing.folder };
    for (const c of raw.cards) {
      if (!ID.test(c.id || '') || findCard(state, c.id)) throw new Error('The save has a damaged card.');
      state.cards.push({ id: c.id, ...cardFields(c), minted: count(c.minted), createdAt: count(c.createdAt), ...(c.blurred === true && { blurred: true }), ...filed('cards', c) });
    }
    for (const c of raw.characters) {
      if (!ID.test(c.id || '') || !findCard(state, c.cardId)) continue;
      // Saves from before leveling have no xp, bond or stats.
      state.characters.push({
        id: c.id,
        cardId: c.cardId,
        serial: count(c.serial),
        level: Math.min(count(c.level) || 1, MAX_LEVEL),
        xp: count(c.xp),
        bond: Math.min(count(c.bond), MAX_BOND),
        stats: STATS.map((_, i) => count((c.stats || [])[i])),
        obtainedAt: count(c.obtainedAt),
        ...filed('characters', c),
      });
    }
    const slotsFrom = (list) => {
      const slots = Array(PARTY_SIZE).fill(null);
      (Array.isArray(list) ? list : []).slice(0, PARTY_SIZE).forEach((id, slot) => {
        if (state.characters.some((c) => c.id === id) && !slots.includes(id)) slots[slot] = id;
      });
      return slots;
    };
    state.party = slotsFrom(raw.party);
    // Saves made before there were several parties hold just the one.
    const saved = [];
    for (const p of Array.isArray(raw.parties) ? raw.parties.slice(0, MAX_PARTIES) : []) {
      if (!p || !ID.test(p.id || '') || saved.some((q) => q.id === p.id)) continue;
      saved.push({ id: p.id, name: partyName(p.name, `Party ${saved.length + 1}`), slots: slotsFrom(p.slots) });
    }
    if (saved.length) {
      const active = saved.find((p) => p.id === raw.activeParty) || saved[0];
      active.slots = null;
      state.parties = saved;
      state.activeParty = active.id;
    }
    arrangeMenu(state, raw.menu);
    state.lineup = [...new Set(Array.isArray(raw.lineup) ? raw.lineup : [])].filter((id) => state.characters.some((ch) => ch.id === id));
    for (const item of Items.ITEMS) {
      const owned = Math.min(count((raw.inventory || {})[item.id]), MAX_ITEMS);
      if (owned) state.inventory[item.id] = owned;
    }
    state.town = Town.normalize(raw.town, state.characters.map((c) => c.id));
    state.freeTown = Town.normalizeFree(raw.freeTown, state.characters.map((c) => c.id));
    state.farm = Farm.normalize(raw.farm, state.characters.map((c) => c.id));
    state.freeFarm = Farm.normalize(raw.freeFarm, state.characters.map((c) => c.id));
    // Saves made before there were slots held a single story.
    const games = Array.isArray(raw.stories) ? raw.stories : raw.story ? [raw.story] : [];
    games.slice(0, Story.MAX_GAMES).forEach((game, i) => {
      const id = ID.test((game || {}).id || '') && !state.stories.some((s) => s.id === game.id) ? game.id : `story-${i + 1}`;
      const story = Story.normalize(game, state.cards, id);
      if (story) state.stories.push(story);
    });
    for (const vn of Array.isArray(raw.vns) ? raw.vns.slice(0, MAX_VNS) : []) {
      if (!vn || !ID.test(vn.id || '') || state.vns.some((v) => v.id === vn.id)) continue;
      const saves = Object.fromEntries(Object.entries(vn.saves || {})
        .filter(([key, value]) => SAVE_KEY.test(key) && typeof value === 'string' && value.length <= MAX_SAVE));
      const names = Object.fromEntries(Object.entries(vn.names || {})
        .filter(([n, value]) => /^[0-9]{1,4}$/.test(n) && typeof value === 'string' && value && value.length <= 40));
      const cart = CART.test(vn.cart || '') && { cart: vn.cart };
      state.vns.push({ id: vn.id, name: String(vn.name || 'Visual novel').slice(0, 120), saves, ...(Object.keys(names).length && { names }), ...cart });
    }
    // Cartridges: what was kept for each. The rules check a story's part again when it is put in.
    const carts = (Array.isArray(raw.carts) ? raw.carts.slice(0, 500) : []).filter((r) => r && CART.test(r.key || '') && (r.kind === 'vn' || r.kind === 'story'))
      .map((r) => ({ key: r.key, kind: r.kind, title: String(r.title || '').slice(0, 120), ...(r.in === true && { in: true }),
        ...(r.data && typeof r.data === 'object' && JSON.stringify(r.data).length < 4e6 && { data: r.data }) }));
    if (carts.length) state.carts = carts;
    state.battle = Battle.normalize(raw.battle);
    const loadMatch = (from) => {
      const match = Games.normalize(from);
      if (!match || !state.characters.some((ch) => ch.id === from.characterId)) return null;
      return { ...match, characterId: from.characterId, line: String(from.line || '').slice(0, 200) };
    };
    state.match = loadMatch(raw.match);
    for (const from of Array.isArray(raw.saved) ? raw.saved : []) {
      const match = loadMatch(from);
      if (match && !match.over && !state.saved.some(savedAs(match.kind, match.characterId))) state.saved.push(match);
    }
    if (raw.place) setPlace(state, raw.place.view, raw.place.viewing);
    state.stage = count(raw.stage);
    for (const name of TALLIES) if (count((raw.tally || {})[name])) state.tally[name] = raw.tally[name];
    for (const q of Quests.QUESTS) if (count((raw.claimed || {})[q.id])) state.claimed[q.id] = raw.claimed[q.id];
    const daily = raw.daily || {};
    state.daily = { last: String(daily.last || '').slice(0, 10), count: count(daily.count) };
    const met = raw.encounter;
    if (met && findCard(state, met.cardId)) state.encounter = { cardId: met.cardId, serial: count(met.serial) };
    for (const key of ['behind', 'ahead']) {
      state[key] = (Array.isArray(raw[key]) ? raw[key] : []).filter((m) => m && findCard(state, m.cardId))
        .slice(-HISTORY).map((m) => ({ cardId: m.cardId, serial: count(m.serial) }));
    }
    return state;
  }

  // A game as it is shared: the map and the words, without characters or progress.
  function exportStory(state, id) {
    const story = state.stories.find((s) => s.id === id);
    if (!story) throw new Error('That game is gone.');
    const { title, done, start } = story;
    const { title: heading, ...script } = Story.shared(story, state.cards);
    return structuredClone({ title: heading || title, done, start, ...script });
  }

  // An imported game gets a slot of its own and never touches the player's cards.
  function importStory(state, game, newId) {
    if (state.stories.length >= Story.MAX_GAMES) throw new Error(`There is room for ${Story.MAX_GAMES} games. Delete one first.`);
    const story = Story.normalize({ ...game, party: [], play: null, test: null }, [], newId());
    if (!story) throw new Error('That is not a game from here.');
    state.stories.push(story);
    return story.title;
  }

  // Every picture file the save points at.
  const artNames = (state) => [...new Set([...state.cards.map((c) => c.art), ...Story.pictures(state.stories)])];

  const api = { importCard, arrangeMenu, arrangeAction, tagCard, inFolder, matches, MAX_FOLDERS, gameAction, MAX_PARTIES, partyAction, partySlots, vnAction, addVn, setTraits, exportStory, importStory, storyAction, artNames, sendCard, setPlace, spin, claimDaily, battleStart, battleMove, claim, townAction, STATS, MAX_LEVEL, MAX_BOND, xpNeeded, sellPrice, favoriteFlavor, partyStats, dailyDeals, buyPrice, buy, useItem, release, RARITIES, ELEMENTS, TRAITS, NATURES, PARTY_SIZE, ART_NAME, emptyState, saveCard, blurCard, deleteCard, draw, skip, back, resolve, setParty, collection, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Core = api;
})(this);
