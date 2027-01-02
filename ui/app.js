/* global KEEP_PUT, settingsScreen, stackStop, keepFocus, gamesView, vnView, vnStop, traitInputs, storyView, storyUi, Town, Core, Items, townView, battleView, questView, wheelView, startScreen, saveGame, townUi, stopWatching, battleUi, wheelUi, game */
'use strict';

let state = null;
// The card being copied or moved, while its destination is being picked.
let sending = null;
// Who is playing, or null on the start screen.
let session = null;
let day;
let viewing = null;
let tab = 'food';
let view = 'swiper';
let editing = null;
const filters = { search: '', rarity: '', element: '', trait: '', nature: '', series: '', tag: '', sort: 'my order' };
const cardFilters = { search: '', series: '' };
// The folder being looked in: '' is everything, 'none' is what is in no folder.
const openFolder = { cards: '', characters: '' };
const hotelFilters = { ...filters, sort: 'level' };
// The cards ticked for export, or null when not choosing.
let exporting = null;
const $ = (selector) => document.querySelector(selector);

// Builds elements with textContent only, so card text is never read as markup.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== ''));
  return node;
}

const button = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
const say = (message) => { $('#message').textContent = message; };
const cardById = (id) => state.cards.find((c) => c.id === id);

function select(name, options, value, blank) {
  const node = el('select', { name, ariaLabel: name });
  if (blank) node.append(el('option', { value: '', textContent: blank }));
  for (const option of options) node.append(el('option', { value: option, textContent: option }));
  node.value = value;
  return node;
}

async function act(action, args, file) {
  try {
    say('');
    const reply = await game.act(action, args, file);
    ({ state, day } = reply);
    render();
    say(reply.result);
    return true;
  } catch (error) {
    say(error.message);
    return false;
  }
}

const bar = (label, value, max) => el('div', { className: 'meter' },
  el('small', { textContent: label }), el('progress', { value, max, ariaLabel: label }));

const tabs = (kinds = [['food', 'Food'], ['gift', 'Gifts'], ['combat', 'Combat'], ['usable', 'Usable']]) => el('div', { className: 'filters' },
  ...kinds.map(([kind, label]) =>
    button(label, () => { tab = kind; render(); }, tab === kind ? 'primary' : '')));

const describe = (item) => {
  if (item.kind === 'food') return `${item.flavor} · ${item.xp} XP`;
  return item.kind === 'gift' ? `+${item.bond} bond` : item.about;
};

const row = (item, detail, ...controls) => el('div', { className: 'item' },
  el('span', { className: 'icon', textContent: item.icon }),
  el('div', {}, el('strong', { textContent: item.name }), el('small', { textContent: detail })),
  ...controls);

async function pickDestination(cardId, move) {
  try {
    say('');
    const others = (await game.profiles()).filter((p) => p.id !== session.id && !p.hidden);
    sending = { cardId, move, others };
    editing = null;
    render();
    $('main').scrollTop = 0;
  } catch (error) {
    say(error.message);
  }
}

function sendPanel() {
  const card = sending && cardById(sending.cardId);
  if (!card) return '';
  const { move, others } = sending;
  const verb = move ? 'Move' : 'Copy';
  const send = async (target) => {
    try {
      say('');
      const reply = await game.sendCard(card.id, target, move);
      state = reply.state;
      sending = null;
      render();
      say(`${move ? 'Moved' : 'Copied'} ${card.name} to ${reply.to}.`);
    } catch (error) {
      say(error.message);
    }
  };
  const name = el('input', { placeholder: 'New profile name', maxLength: 30, required: true, ariaLabel: 'New profile name' });
  const form = el('form', { className: 'new-profile' }, name, el('button', { textContent: `${verb} to new profile` }));
  form.onsubmit = (e) => { e.preventDefault(); send({ name: name.value }); };
  return el('div', { className: 'send' },
    el('h3', { textContent: `${verb} ${card.name} to which profile?` }),
    el('small', { textContent: move
      ? 'It leaves this profile, along with every character you collected from it, levels and all.'
      : 'This profile keeps it. The other gets the card only, not the characters you collected.' }),
    el('div', { className: 'filters' }, ...others.map((p) => button(`${verb} to ${p.name}`, () => send({ id: p.id }), 'primary'))),
    form,
    button('Cancel', () => { sending = null; render(); }, 'quiet'));
}

const isPack = (item) => item.effect === 'pack' || item.effect === 'rarepack';

function livesIn(id) {
  for (const map of [state.town, state.farm]) {
    const at = map ? Town.homeOf(map, id) : -1;
    if (at >= 0) return `Lives in the ${Town.TYPES[map.tiles[at].type].name} ${map === state.farm ? 'on' : 'in'} ${map.name}.`;
  }
  return 'No home yet. Build one in Town or on the Farm.';
}

function openCharacter(id) {
  viewing = id;
  show('character');
  $('main').scrollTop = 0;
}

// A blurred card stays blurred wherever its picture shows.
const artClass = (art) => (state.cards.some((c) => c.blurred && c.art === art) ? 'blurred' : '');

// What is being dragged on the My Party screen.
let dragged = null;

// Lets `node` take a drop of one kind of thing.
function dropZone(node, accepts, dropped) {
  node.addEventListener('dragover', (e) => {
    if (!dragged || !accepts(dragged)) return;
    e.preventDefault();
    e.stopPropagation();
    node.classList.add('drop');
  });
  node.addEventListener('dragleave', () => node.classList.remove('drop'));
  node.addEventListener('drop', (e) => {
    node.classList.remove('drop');
    if (!dragged || !accepts(dragged)) return;
    e.preventDefault();
    e.stopPropagation();
    const what = dragged;
    dragged = null;
    dropped(what);
  });
}

function dragSource(node, what, picture = node) {
  node.draggable = true;
  node.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    dragged = what;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', what.kind);
    e.dataTransfer.setDragImage(picture, 20, 20);
  });
  node.addEventListener('dragend', () => { dragged = null; });
}

// One party: its name and buttons, then its six slots.
function partyBlock(party, index, owned) {
  const active = party.id === state.activeParty;
  const slots = Core.partySlots(state, party.id).map((id, slot) => {
    const picker = el('select', { ariaLabel: `${party.name} slot ${slot + 1}` }, el('option', { value: '', textContent: 'Empty' }),
      ...owned.map((c) => el('option', { value: c.id, textContent: `${c.card.name} #${c.serial}` })));
    picker.value = id || '';
    picker.onchange = () => act('setParty', { party: party.id, slot, characterId: picker.value || null });
    const member = owned.find((c) => c.id === id);
    const node = member
      ? tile(member.card, `${member.card.name} #${member.serial} · Lv.${member.level}`, picker, button('Open', () => openCharacter(id)))
      : el('article', { className: 'card empty' }, el('div', { className: 'body' }, el('strong', { textContent: `Slot ${slot + 1}` }), picker));
    if (member) dragSource(node, { kind: 'slot', party: party.id, slot });
    dropZone(node, (what) => what.kind === 'slot' && what.party === party.id && what.slot !== slot,
      (what) => act('partySwap', { id: party.id, from: what.slot, to: slot }));
    return node;
  });
  const name = el('input', { value: party.name, maxLength: 40, ariaLabel: `Name of ${party.name}` });
  name.onchange = () => act('partyName', { id: party.id, name: name.value });
  const handle = el('span', { className: 'handle', textContent: '⠿', title: 'Drag to reorder' });
  const block = el('section', { className: `party ${active ? 'active' : 'inactive'}`, ariaLabel: party.name });
  dragSource(handle, { kind: 'party', id: party.id }, block);
  block.append(el('div', { className: 'filters' }, handle, name,
    ...(active ? [el('strong', { className: 'badge', textContent: 'Active' })]
      : [el('small', { textContent: 'Inactive' }), button('Make active', () => act('partyActivate', { id: party.id }), 'primary'),
        button('Delete', () => { if (confirm(`Delete ${party.name}? Your characters stay in your collection.`)) act('partyDelete', { id: party.id }); })])),
  el('div', { className: 'grid' }, ...slots));
  dropZone(block, (what) => what.kind === 'party' && what.id !== party.id, (what) => act('partyMove', { id: what.id, to: index }));
  return block;
}

function tile(card, title, ...extra) {
  const node = el('article', { className: `card ${artClass(card.art)}`.trim() },
    el('img', { src: `art://card/${card.art}`, alt: card.name }),
    el('div', { className: 'body' },
      el('strong', { textContent: title }),
      el('small', { textContent: `${card.rarity} · ${card.element} · ${card.trait} · ${card.nature}` }),
      el('small', { textContent: card.artist ? `Art: ${card.artist}` : '' }),
      card.series ? el('small', { textContent: `Series: ${card.series}` }) : null,
      card.tags.length ? el('small', { textContent: card.tags.map((t) => `#${t}`).join(' ') }) : null,
      ...extra));
  node.style.setProperty('--rarity', Core.RARITIES.find((r) => r.name === card.rarity).color);
  return node;
}

// The eye in a card's corner. It changes the picture in place: drawing the page
// again would wipe whatever is half typed into the Card Maker.
function blurButton(node, card) {
  const eye = el('button', { type: 'button', className: 'eye' },
    svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
      svg('path', { d: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z' }),
      svg('circle', { cx: 12, cy: 12, r: 3 }),
      svg('path', { class: 'slash', d: 'M4 20L20 4' })));
  const show = (blurred) => {
    node.classList.toggle('blurred', blurred);
    eye.ariaPressed = String(blurred);
    eye.ariaLabel = eye.title = `${blurred ? 'Show' : 'Blur'} the art of ${card.name}`;
  };
  eye.onclick = async () => {
    try {
      ({ state } = await game.act('blurCard', { id: card.id }));
      show(!!cardById(card.id).blurred);
    } catch (error) {
      say(error.message);
    }
  };
  show(!!card.blurred);
  return eye;
}

// The search, filter and sort controls with a count. `draw` gets the matching
// characters now and after every change.
const seriesList = () => [...new Set(state.cards.map((c) => c.series).filter(Boolean))].sort((a, b) => a.localeCompare(b));

function seriesFilter(chosen) {
  const all = seriesList();
  if (!all.includes(chosen.series)) chosen.series = '';
  return all.length ? select('series', all, chosen.series, 'Any series') : null;
}

// One change to how things are arranged, redrawing only the list so that a half
// filled form stays as it is.
async function arrange(action, args, redraw) {
  try {
    say('');
    ({ state } = await game.act(action, args));
    redraw();
  } catch (error) {
    say(error.message);
  }
}

// The row of folders above a list. Things are dragged onto a folder to file them.
function folderBar(area, redraw) {
  const folders = state.folders[area];
  if (openFolder[area] && openFolder[area] !== 'none' && !folders.some((f) => f.id === openFolder[area])) openFolder[area] = '';
  if (!folders.length) openFolder[area] = '';
  const count = (id) => state[area].filter((thing) => Core.inFolder(thing, id)).length;
  const chip = (id, label) => {
    const node = button(`${label} (${count(id)})`, () => { openFolder[area] = id; redraw(); }, openFolder[area] === id ? 'primary' : '');
    node.ariaPressed = String(openFolder[area] === id);
    if (id) {
      dropZone(node, (what) => what.kind === area, (what) => arrange('folderPut', { area, id: what.id, folder: id === 'none' ? null : id }, redraw));
    }
    return node;
  };
  const name = el('input', { placeholder: 'New folder name', maxLength: 40, required: true, ariaLabel: 'New folder name' });
  const add = el('form', { className: 'new-folder' }, name, el('button', { textContent: '+ Folder' }));
  add.onsubmit = (e) => { e.preventDefault(); arrange('folderNew', { area, name: name.value }, redraw); };
  const bar = el('div', { className: 'folders' },
    el('div', { className: 'filters' }, chip('', 'All'), ...folders.map((f) => chip(f.id, `📁 ${f.name}`)),
      folders.length ? chip('none', 'No folder') : null, add));
  const current = folders.find((f) => f.id === openFolder[area]);
  if (current) {
    const rename = el('input', { value: current.name, maxLength: 40, ariaLabel: 'Folder name' });
    rename.onchange = () => arrange('folderName', { area, id: current.id, name: rename.value }, redraw);
    bar.append(el('div', { className: 'filters' }, rename, button('Delete folder', () => {
      if (confirm(`Delete the folder "${current.name}"? What is in it is kept.`)) arrange('folderDelete', { area, id: current.id }, redraw);
    })));
  }
  return bar;
}

// Lets a card be dragged onto another to reorder, or onto a folder to file it.
function movable(node, area, thing, redraw, label, sort) {
  dragSource(node, { kind: area, id: thing.id });
  dropZone(node, (what) => what.kind === area && what.id !== thing.id, (what) => {
    if (area === 'characters') filters.sort = 'my order';
    arrange('arrange', { area, id: what.id, target: thing.id, sort }, redraw);
  });
  const folders = state.folders[area];
  if (folders.length) {
    const picker = el('select', { ariaLabel: `Folder for ${label}` }, el('option', { value: '', textContent: 'No folder' }),
      ...folders.map((f) => el('option', { value: f.id, textContent: f.name })));
    picker.value = thing.folder || '';
    picker.onchange = () => arrange('folderPut', { area, id: thing.id, folder: picker.value || null }, redraw);
    node.querySelector('.body').append(picker);
  }
  // Text in a box inside something draggable cannot be selected with the mouse.
  node.addEventListener('focusin', (e) => { if (e.target.matches('input')) node.draggable = false; });
  node.addEventListener('focusout', () => { node.draggable = true; });
  return node;
}

function tagFilter(chosen) {
  const all = [...new Set(state.cards.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b));
  if (!all.includes(chosen.tag)) chosen.tag = '';
  return all.length ? select('tag', all, chosen.tag, 'Any tag') : null;
}

function roster(chosen, draw) {
  const total = el('p');
  const series = seriesFilter(chosen);
  const tag = tagFilter(chosen);
  const fill = () => {
    const rows = Core.collection(state, chosen);
    total.textContent = `${rows.length} of ${state.characters.length}`;
    draw(rows);
  };
  const controls = el('div', { className: 'filters' },
    el('input', { name: 'search', placeholder: 'Search name, artist, tag or series', value: chosen.search }),
    series,
    tag,
    select('rarity', Core.RARITIES.map((r) => r.name), chosen.rarity, 'Any rarity'),
    select('element', Core.ELEMENTS, chosen.element, 'Any element'),
    select('trait', Core.TRAITS, chosen.trait, 'Any trait'),
    select('nature', Core.NATURES, chosen.nature, 'Any nature'),
    select('sort', ['my order', 'newest', 'oldest', 'name', 'rarity', 'level', 'bond'], chosen.sort));
  controls.oninput = (e) => { chosen[e.target.name] = e.target.value; fill(); };
  fill();
  return Object.assign([controls, total], { fill });
}

// One of your cards on the Card Maker.
const makerCard = (redraw) => (c) => {
  const tag = el('input', { placeholder: 'Add a tag', maxLength: 30, ariaLabel: `Add a tag to ${c.name}` });
  const add = el('form', { className: 'add-tag' }, tag, el('button', { textContent: 'Add' }));
  add.onsubmit = (e) => { e.preventDefault(); if (tag.value.trim()) arrange('cardTag', { id: c.id, add: tag.value }, redraw); };
  const chips = el('div', { className: 'tags' }, ...c.tags.map((t) => {
    const chip = button(`${t} ✕`, () => arrange('cardTag', { id: c.id, remove: t }, redraw));
    chip.ariaLabel = `Remove the tag ${t} from ${c.name}`;
    return chip;
  }));
  const node = tile({ ...c, tags: [] }, c.name, chips, add, el('div', { className: 'row' },
    button('Edit', () => { editing = c.id; sending = null; render(); $('main').scrollTop = 0; }),
    button('Move', () => pickDestination(c.id, true)),
    button('Copy', () => pickDestination(c.id, false)),
    button('Delete', () => {
      if (confirm(`Delete ${c.name} and every copy you own?`)) { editing = null; act('deleteCard', { id: c.id }); }
    })));
  node.append(blurButton(node, c));
  return movable(node, 'cards', c, redraw, c.name);
};

// Saves the chosen cards, or all of them, to one file.
async function exportCards(ids) {
  try {
    say('');
    const sent = await game.exportCards(ids);
    if (sent === null) return;
    exporting = null;
    render();
    say(`Exported ${sent} card${sent === 1 ? '' : 's'}.`);
  } catch (error) {
    say(error.message);
  }
}

async function importCards() {
  try {
    say('');
    const got = await game.importCards();
    if (!got) return;
    ({ state } = got);
    render();
    say([`Imported ${got.added} card${got.added === 1 ? '' : 's'}.`,
      got.skipped ? `${got.skipped} already here.` : '', ...got.failed].filter(Boolean).join(' '));
  } catch (error) {
    say(error.message);
  }
}

const views = {
  // Settings draws itself; drawing again leaves it as it is.
  settings: () => [...$('#view').children],
  swiper() {
    const out = [el('h2', { textContent: 'Swiper' })];
    if (!state.cards.length) {
      return [...out, el('p', { textContent: 'You have no cards yet. Make your first one and someone will show up here.' }),
        button('Make a card', () => show('cards'), 'primary')];
    }
    const met = state.encounter;
    if (!met) return out;
    const card = cardById(met.cardId);
    const node = tile(card, `${card.name} #${met.serial}`);
    node.classList.add('swiper');
    let start = null;
    node.onpointerdown = (e) => { start = e.clientX; node.setPointerCapture(e.pointerId); };
    node.onpointermove = (e) => {
      if (start !== null) node.style.transform = `translateX(${e.clientX - start}px) rotate(${(e.clientX - start) / 25}deg)`;
    };
    node.onpointercancel = () => { start = null; node.style.transform = ''; };
    node.onpointerup = (e) => {
      if (start === null) return;
      const moved = e.clientX - start;
      start = null;
      node.style.transform = '';
      if (Math.abs(moved) > 120) choose(moved > 0 ? 'keep' : 'discard');
    };
    const price = Core.sellPrice(state, card);
    const earlier = button('◀', () => act('back'));
    earlier.ariaLabel = earlier.title = 'Previous card';
    earlier.disabled = !state.behind.length;
    const later = button('▶', () => act('skip'));
    later.ariaLabel = later.title = 'Next card';
    later.disabled = !state.ahead.length;
    out.push(el('div', { className: 'browse' }, earlier, node, later), el('div', { className: 'choices' },
      button('🗑 Discard (Del)', () => choose('discard')),
      button(`$ Sell for ${price} (↓)`, () => choose('sell')),
      button('⏭ Skip (S)', () => act('skip')),
      button('♥ Keep (↑)', () => choose('keep'), 'primary')),
    el('p', { className: 'hint', textContent: '← and → look back through skipped cards.' }));
    return out;
  },

  party() {
    const owned = Core.collection(state, { sort: 'name' });
    const boxes = el('div', { className: 'stats' }, ...Object.entries(Core.partyStats(state)).map(([name, value]) =>
      el('div', {}, el('b', { textContent: value }), el('small', { textContent: name }))));
    const add = button('+ New party', () => act('partyNew'));
    add.disabled = state.parties.length >= Core.MAX_PARTIES;
    return [el('h2', { textContent: 'My Party' }), boxes,
      el('p', { textContent: 'The active party is the one you play with. Luck finds rarer characters, Perception raises sale prices and Charisma lowers shop prices.' }),
      el('p', { className: 'hint', textContent: 'Drag ⠿ to reorder your parties, and drag a character onto another slot to swap them.' }),
      ...state.parties.map((party, index) => partyBlock(party, index, owned)),
      el('div', { className: 'filters' }, add)];
  },

  games: () => gamesView(),

  character() {
    const ch = state.characters.find((c) => c.id === viewing);
    if (!ch) return views.collection();
    const card = cardById(ch.cardId);
    const need = Core.xpNeeded(ch.level);
    const top = ch.level >= Core.MAX_LEVEL;
    const info = el('div', { className: 'info' },
      bar(top ? 'Top level' : `XP ${ch.xp}/${need}`, top ? 1 : ch.xp, top ? 1 : need),
      bar(`Bond ${ch.bond}/${Core.MAX_BOND}`, ch.bond, Core.MAX_BOND),
      el('div', { className: 'stats' }, ...Core.STATS.map((name, i) =>
        el('div', {}, el('b', { textContent: ch.stats[i] }), el('small', { textContent: name })))),
      el('p', { textContent: `Favorite flavor: ${Core.favoriteFlavor(card.nature)}` }),
      el('p', { textContent: livesIn(ch.id) }),
      button(`Release for ${Core.sellPrice(state, card)} gold`, () => {
        if (confirm(`Release ${card.name} #${ch.serial}? This cannot be undone.`)) act('release', { id: ch.id });
      }));
    if (tab === 'combat') tab = 'food';
    const owned = Items.ITEMS.filter((i) => i.kind === tab && !isPack(i) && state.inventory[i.id]);
    return [
      el('h2', { textContent: `${card.name} #${ch.serial} · Lv.${ch.level}` }),
      el('div', { className: 'detail' }, tile(card, card.name), info),
      el('h3', { textContent: 'Give something' }),
      tabs([['food', 'Food'], ['gift', 'Gifts'], ['usable', 'Usable']]),
      ...(owned.length
        ? owned.map((item) => row(item, `${describe(item)} · you have ${state.inventory[item.id]}`,
          button(`Give ${item.name}`, () => act('useItem', { itemId: item.id, characterId: ch.id }))))
        : [el('p', { textContent: 'You have none of these.' }), button('Visit the trader', () => show('trader'))]),
    ];
  },

  items() {
    const owned = Items.ITEMS.filter((i) => i.kind === tab && state.inventory[i.id]);
    return [el('h2', { textContent: 'Items' }), tabs(),
      el('p', { textContent: { usable: 'Packs open here. Use everything else from a character’s page.', combat: 'Use these during a fight.' }[tab] || 'Open a character from your collection to use these.' }),
      ...(owned.length
        ? owned.map((item) => row(item, `${describe(item)} · you have ${state.inventory[item.id]}`,
          isPack(item) ? button(`Open ${item.name}`, () => act('useItem', { itemId: item.id }), 'primary') : null))
        : [el('p', { textContent: 'Nothing here yet.' })])];
  },

  trader() {
    const deals = Core.dailyDeals(day);
    const stock = Items.ITEMS.filter((i) => i.kind === tab)
      .sort((a, b) => deals.includes(b.id) - deals.includes(a.id));
    return [el('h2', { textContent: 'Trader' }),
      el('p', { textContent: 'Gold only comes from playing. Five items are 35% off each day, and nothing runs out.' }),
      tabs(),
      ...stock.map((item) => {
        const price = Core.buyPrice(state, item.id, day);
        const buyButton = (quantity) => {
          const node = button(`Buy ${quantity} · ${price * quantity}g`, () => act('buy', { itemId: item.id, quantity }));
          node.ariaLabel = `Buy ${quantity} ${item.name}`;
          node.disabled = state.gold < price * quantity;
          return node;
        };
        const detail = `${deals.includes(item.id) ? 'Today’s deal · ' : ''}${describe(item)} · you have ${state.inventory[item.id] || 0}`;
        return row(item, detail, buyButton(1), buyButton(10));
      })];
  },

  collection() {
    const holder = el('div');
    const draw = () => {
      const grid = el('div', { className: 'grid' });
      const bar = folderBar('characters', draw);
      const shown = roster(Object.assign(filters, { folder: openFolder.characters }), (rows) => grid.replaceChildren(...rows.map((c) => {
        // The filters can change the sort, so read it at the time of the drop.
        const node = tile(c.card, `${c.card.name} #${c.serial} · Lv.${c.level}`, button('Open', () => openCharacter(c.id)));
        return movable(node, 'characters', state.characters.find((x) => x.id === c.id), draw, `${c.card.name} #${c.serial}`, filters.sort);
      })));
      holder.replaceChildren(bar, ...shown, grid);
    };
    draw();
    return [el('h2', { textContent: 'Collection' }),
      el('p', { className: 'hint', textContent: 'Drag a card onto another to reorder, or onto a folder to file it.' }), holder];
  },

  town: () => townView(),

  // Where the characters you have kept rest, one to a row.
  hotel() {
    if (!state.characters.length) {
      return [el('h2', { textContent: 'Hotel' }),
        el('p', { textContent: 'Nobody is staying yet. Keep someone from the Swiper and they will rest here.' }),
        button('Go to the Swiper', () => show('swiper'), 'primary')];
    }
    const list = el('div', { className: 'hotel' });
    const guest = (c) => {
      const rarity = Core.RARITIES.find((r) => r.name === c.card.rarity);
      const label = (text) => el('b', { textContent: `${text}: ` });
      const row = el('button', { type: 'button', className: 'guest', onclick: () => openCharacter(c.id) },
        el('img', { src: `art://card/${c.card.art}`, alt: '', className: artClass(c.card.art) }),
        el('span', {},
          el('strong', {}, `${c.card.name} #${c.serial}`, el('span', { className: 'level', textContent: `Lv.${c.level}` })),
          el('small', {}, ...Core.STATS.flatMap((stat, i) => [label(stat[0]), `${c.stats[i]} `])),
          el('small', {}, label('Element'), `${c.card.element} `, label('Trait'), `${c.card.trait} `, label('Nature'), c.card.nature)));
      row.style.setProperty('--rarity', rarity.color);
      return row;
    };
    const shown = roster(hotelFilters, (rows) => list.replaceChildren(...rows.map(guest)));
    return [el('h2', { textContent: 'Hotel' }), ...shown, list];
  },
  story: () => storyView(),
  vn: () => vnView(),
  battle: () => battleView(),
  quests: () => questView(),
  wheels: () => wheelView(),

  cards() {
    const card = cardById(editing) || {};
    const fields = {
      name: el('input', { name: 'name', value: card.name || '', required: true, maxLength: 60 }),
      picture: el('input', { name: 'picture', type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', required: !card.id }),
      artist: el('input', { name: 'artist', value: card.artist || '', maxLength: 60 }),
      rarity: select('rarity', Core.RARITIES.map((r) => r.name), card.rarity || 'Common'),
      element: select('element', Core.ELEMENTS, card.element || 'None'),
      trait: select('trait', Core.TRAITS, card.trait || 'Strong'),
      nature: select('nature', Core.NATURES, card.nature || 'Bashful'),
      tags: el('input', { name: 'tags', value: (card.tags || []).join(', '), placeholder: 'comma, separated' }),
      series: el('input', { name: 'series', value: card.series || '', maxLength: 60, placeholder: 'Which series is this from?' }),
    };
    const form = el('form');
    for (const [label, input] of Object.entries(fields)) {
      input.id = `field-${label}`;
      form.append(el('label', { htmlFor: input.id, textContent: label[0].toUpperCase() + label.slice(1) }), input);
    }
    const who = traitInputs(card);
    form.append(...who.nodes);
    form.append(el('button', { className: 'primary', textContent: card.id ? 'Save changes' : 'Create card' }));
    if (card.id) form.append(button('Cancel', () => { editing = null; render(); }));
    form.onsubmit = async (e) => {
      e.preventDefault();
      const file = fields.picture.files[0];
      const values = Object.fromEntries(Object.entries(fields).filter(([k]) => k !== 'picture').map(([k, v]) => [k, v.value]));
      const submit = form.querySelector('button.primary');
      submit.disabled = true;
      const previous = editing;
      editing = null;
      const saved = await act('saveCard', { card: { ...values, ...who.read(), id: card.id, art: card.art } }, file);
      if (saved) say(`Saved ${values.name}.`);
      else { editing = previous; submit.disabled = false; }
    };
    fields.series.setAttribute('list', 'series-names');
    form.append(el('datalist', { id: 'series-names' }, ...seriesList().map((s) => el('option', { value: s }))));
    const holder = el('div');
    // What the search, series and folder leave on screen.
    let shown = [];
    const tools = el('div', { className: 'filters' });
    const drawTools = () => {
      if (!exporting) {
        const all = button('Export all cards', () => exportCards(null));
        const some = button('Choose cards to export', () => { exporting = new Set(); draw(); drawTools(); });
        all.disabled = some.disabled = !state.cards.length;
        tools.replaceChildren(all, some, button('Import cards', importCards));
        return;
      }
      const send = button(`Export ${exporting.size} chosen`, () => exportCards([...exporting]), 'primary');
      send.disabled = !exporting.size;
      tools.replaceChildren(send,
        button('Choose all shown', () => { for (const c of shown) exporting.add(c.id); draw(); drawTools(); }),
        button('Choose none', () => { exporting.clear(); draw(); drawTools(); }),
        button('Cancel export', () => { exporting = null; draw(); drawTools(); }));
    };
    // While choosing, each card gets a tick box.
    const choosable = (make) => (c) => {
      const node = make(c);
      if (!exporting) return node;
      const tick = el('input', { type: 'checkbox', checked: exporting.has(c.id), ariaLabel: `Export ${c.name}` });
      tick.dataset.key = `export-${c.id}`;
      tick.onchange = () => { if (tick.checked) exporting.add(c.id); else exporting.delete(c.id); drawTools(); };
      node.querySelector('.body').prepend(el('label', { className: 'tick' }, tick, 'Export this card'));
      return node;
    };
    const draw = () => {
      const grid = el('div', { className: 'grid' });
      const bar = folderBar('cards', draw);
      const fill = () => {
        const needle = cardFilters.search.trim().toLowerCase();
        shown = state.cards.filter((c) => Core.inFolder(c, openFolder.cards)
          && (!cardFilters.series || c.series === cardFilters.series) && (!needle || Core.matches(c, needle)));
        grid.replaceChildren(...shown.map(choosable(makerCard(draw))));
      };
      const search = el('input', { name: 'search', placeholder: 'Search your cards', value: cardFilters.search, ariaLabel: 'Search your cards' });
      const controls = el('div', { className: 'filters' }, search, seriesFilter(cardFilters));
      controls.oninput = (e) => { cardFilters[e.target.name] = e.target.value; fill(); };
      fill();
      holder.replaceChildren(bar, controls, grid);
    };
    if (state.cards.length) draw();
    drawTools();
    return [el('h2', { textContent: card.id ? `Edit ${card.name}` : 'Card Maker' }), sendPanel(), form, tools, holder];
  },

  backup() {
    return [
      el('h2', { textContent: 'Backup' }),
      el('p', { textContent: 'Your game stays on this computer. A backup is one file with your progress and pictures. Cartridge files are not inside it.' }),
      el('p', { className: 'warn', textContent: KEEP_PUT }),
      el('div', { className: 'filters' },
        button('Save a backup', async () => {
          try {
            const done = await game.backup();
            if (done) say(done.away.length ? `Backup saved, without pictures that were not found: ${done.away.join(', ')}` : 'Backup saved.');
          } catch (error) { say(error.message); }
        }, 'primary'),
        button('Find missing pictures', async () => {
          try {
            const away = await game.missingArt();
            if (!away.length) return say('No pictures are missing.');
            say(`Choose ${away[0]} where it is now.`);
            const got = await game.findArt();
            if (got) { render(); say(`Found ${got.found}. Still missing: ${got.left}.`); }
          } catch (error) { say(error.message); }
        }),
        button('Restore a backup', async () => {
          if (!confirm('Replace your current game with a backup?')) return;
          try {
            const restored = await game.restore();
            if (restored) { state = restored; editing = null; render(); say('Backup restored.'); }
          } catch (error) { say(error.message); }
        })),
      el('h3', { textContent: 'Cards only' }),
      el('p', { textContent: 'One file with the cards you made and their pictures, for another profile, game or computer. Importing adds them to the cards already here. To export only some, choose them in the Card Maker.' }),
      el('div', { className: 'filters' }, button('Export all cards', () => exportCards(null)), button('Import cards', importCards)),
    ];
  },
};

let choosing = false;
async function choose(choice) {
  if (choosing || !state.encounter) return;
  choosing = true;
  await act('resolve', { choice });
  choosing = false;
}

const menuButtons = () => [...document.querySelectorAll('nav button[data-view]')];
const usualMenu = menuButtons().map((n) => n.dataset.view);

// Puts the menu in this player's order.
function orderMenu() {
  const nodes = new Map(menuButtons().map((n) => [n.dataset.view, n]));
  const order = [...new Set([...state.menu, ...usualMenu])];
  // Only moved when it differs, so that a button keeps the focus.
  if (menuButtons().some((n, i) => n.dataset.view !== order[i])) for (const name of order) if (nodes.has(name)) $('#who').before(nodes.get(name));
}

// Any menu button can be dragged onto another to take its place.
for (const node of menuButtons()) {
  const name = node.dataset.view;
  node.title = 'Drag to reorder';
  dragSource(node, { kind: 'menu', id: name });
  dropZone(node, (what) => what.kind === 'menu' && what.id !== name, (what) => {
    const order = menuButtons().map((n) => n.dataset.view);
    order.splice(order.indexOf(name), 0, ...order.splice(order.indexOf(what.id), 1));
    act('menuArrange', { order });
  });
}

function render() {
  if (!session) { vnStop(); return; }
  orderMenu();
  $('#settings').classList.toggle('active', view === 'settings');
  if (view !== 'vn') vnStop();
  if (view === 'swiper' && !state.encounter && state.cards.length) { act('draw'); return; }
  if (view === 'town' && !state.town) { act('foundTown'); return; }
  keepFocus(() => $('#view').replaceChildren(...views[view]()));
  $('#gold').textContent = `${state.gold} gold`;
  $('#who').textContent = session.guest ? 'Guest (not saved)' : session.name;
  for (const node of document.querySelectorAll('nav button[data-view]')) node.classList.toggle('active', node.dataset.view === view);
}

// Remembered so that the game reopens on the same screen.
function remember() {
  game.act('setPlace', { view, viewing }).then((reply) => { if (session) state.place = reply.state.place; }).catch(() => {});
}

function show(name) {
  stackStop();
  view = name;
  exporting = null;
  editing = null;
  sending = null;
  say('');
  render();
  remember();
}

// Shows a game that has just been opened.
function enter(loaded) {
  ({ state, day } = loaded);
  session = loaded.profile;
  exporting = null;
  editing = null;
  sending = null;
  tab = 'food';
  Object.assign(filters, { search: '', rarity: '', element: '', trait: '', nature: '', series: '', tag: '', sort: 'my order' });
  Object.assign(cardFilters, { search: '', series: '' });
  Object.assign(openFolder, { cards: '', characters: '' });
  Object.assign(hotelFilters, { ...filters, sort: 'level' });
  vnStop();
  Object.assign(storyUi, { id: null, mode: 'edit', brush: null, at: null, holding: null, line: 0, turned: new Set() });
  stopWatching();
  Object.assign(townUi, { sim: 'town', tab: 'map', plot: null, brush: null, freeMap: 'town', crop: 'lemon', inside: null, room: 0, piece: 'bed', phase: 1, freeDay: 1, seen: {} });
  battleUi.stage = null;
  wheelUi.angle = {};
  view = state.place.view;
  viewing = state.place.viewing || null;
  document.body.classList.remove('at-start');
  say(loaded.notice);
  render();
}

$('#save').onclick = () => saveGame();
$('#settings').onclick = () => settingsScreen();
$('#switch').onclick = async () => {
  if (session && session.guest && state.cards.length && !confirm('Leave the guest game? It will be thrown away.')) return;
  try {
    await stackStop();
    await game.leave();
    say('');
    startScreen();
  } catch (error) {
    say(error.message);
  }
};

for (const node of document.querySelectorAll('nav button[data-view]')) node.onclick = () => show(node.dataset.view);

// A picture that has moved or gone leaves a stand-in, not a broken image.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.src.startsWith('art:')) return;
  img.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260"><rect width="200" height="260" fill="#333"/><text x="100" y="135" fill="#ccc" font-size="16" text-anchor="middle">Picture not found</text></svg>')}`;
}, true);

document.addEventListener('keydown', (e) => {
  if (!session || view !== 'swiper' || e.repeat || !state.encounter) return;
  const choice = { Delete: 'discard', ArrowUp: 'keep', ArrowDown: 'sell' }[e.key];
  let run = choice && (() => choose(choice));
  if (e.key === 's' || e.key === 'S') run = () => act('skip');
  if (e.key === 'ArrowLeft' && state.behind.length) run = () => act('back');
  if (e.key === 'ArrowRight' && state.ahead.length) run = () => act('skip');
  if (run) { e.preventDefault(); run(); }
});

startScreen();
