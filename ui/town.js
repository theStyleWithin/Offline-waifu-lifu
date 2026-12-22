/* global artClass, Farm, Items, cardById, openCharacter, Town, Core, state, act, button, el, say, render, select */
'use strict';

// The town screen: an angled map, the missions and the farms.
// `sim` is which town is shown; `brush` is what a click paints in Free Build.
const townUi = { sim: 'town', tab: 'map', plot: null, brush: null, freeMap: 'town', crop: 'lemon' };
const SVG = 'http://www.w3.org/2000/svg';

function svg(tag, attributes, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

// Homes are little front-on drawings, standing on the middle of their plot.
const HOME_ART = {
  rv: [['rect', -22, -20, 38, 18, '#eef0f4'], ['rect', 16, -15, 9, 13, '#cfd4de'], ['rect', -22, -11, 38, 3, '#e0588f'],
    ['rect', -18, -18, 9, 6, '#5b86c9'], ['rect', -6, -18, 9, 6, '#5b86c9'], ['rect', 17, -13, 6, 5, '#5b86c9'],
    ['circle', -13, -1, 4, '#2b2933'], ['circle', 14, -1, 4, '#2b2933']],
  cottage: [['poly', '16,0 23,-34 30,0', '#2f6b4f'], ['poly', '22,0 27,-24 32,0', '#3f8a64'], ['rect', -20, -16, 34, 16, '#b9b2a4'],
    ['poly', '-25,-14 -12,-32 7,-32 19,-14', '#b08a45'], ['rect', -7, -11, 8, 11, '#6b4a2f'], ['rect', -17, -11, 6, 6, '#ffd978'],
    ['rect', 5, -11, 6, 6, '#ffd978'], ['rect', 6, -37, 5, 9, '#8d877c']],
  american: [['rect', -20, -24, 40, 24, '#f3efe6'], ['poly', '-24,-23 0,-40 24,-23', '#b34b42'], ['rect', 10, -40, 5, 11, '#8d4a3a'],
    ['rect', -23, -12, 46, 3, '#b34b42'], ['rect', -18, -10, 2, 10, '#fff'], ['rect', 16, -10, 2, 10, '#fff'], ['rect', -4, -10, 8, 10, '#4a6b8a'],
    ['rect', -15, -21, 7, 7, '#5b86c9'], ['rect', 8, -21, 7, 7, '#5b86c9']],
  japanese: [['rect', -18, -12, 36, 12, '#efe6d2'], ['poly', '-28,-10 -18,-20 18,-20 28,-10', '#2f3d55'], ['rect', -13, -28, 26, 8, '#efe6d2'],
    ['poly', '-22,-27 -13,-36 13,-36 22,-27', '#2f3d55'], ['rect', -9, -43, 18, 7, '#efe6d2'], ['poly', '-17,-42 0,-53 17,-42', '#2f3d55'],
    ['rect', -5, -10, 10, 10, '#8a5a3b'], ['rect', -15, -9, 7, 6, '#8a5a3b'], ['rect', 8, -9, 7, 6, '#8a5a3b']],
  mansion: [['rect', -30, -26, 60, 26, '#e9dcc0'], ['poly', '-33,-25 -28,-34 28,-34 33,-25', '#6d5a7d'], ['poly', '-12,-26 0,-42 12,-26', '#f6efdd'],
    ['rect', -10, -25, 3, 25, '#fff'], ['rect', 7, -25, 3, 25, '#fff'], ['rect', -4, -12, 8, 12, '#6b4a2f'],
    ...[-26, -18, 14, 22].flatMap((x) => [['rect', x, -22, 5, 6, '#5b86c9'], ['rect', x, -11, 5, 6, '#5b86c9']])],
  castle: [['rect', -20, -28, 40, 28, '#a9adba'], ...[-30, 18].flatMap((x) => [['rect', x, -44, 12, 44, '#969aa8'],
    ['poly', `${x - 2},-43 ${x + 6},-57 ${x + 14},-43`, '#8b3f5c'], ['rect', x + 4, -34, 4, 7, '#2b2933']]),
    ...[-18, -9, 0, 9].map((x) => ['rect', x + 1, -34, 6, 6, '#a9adba']), ['poly', '-7,0 -7,-13 0,-19 7,-13 7,0', '#5a3d28']],
};

function homeShape(type, x, y) {
  const parts = HOME_ART[type].map((part) => {
    const [kind] = part;
    if (kind === 'rect') return svg('rect', { x: part[1], y: part[2], width: part[3], height: part[4], fill: part[5] });
    if (kind === 'circle') return svg('circle', { cx: part[1], cy: part[2], r: part[3], fill: part[4] });
    return svg('polygon', { points: part[1], fill: part[2] });
  });
  return svg('g', { class: 'home', transform: `translate(${x} ${y + 24})` }, ...parts);
}

function drawTile(town, tile, index) {
  const row = Math.floor(index / Town.SIZE);
  const column = index % Town.SIZE;
  const x = (column - row) * 32 + Town.SIZE * 32;
  const y = (column + row) * 16 + 40;
  const points = (list) => list.map(([dx, dy]) => `${x + dx},${y + dy}`).join(' ');
  const info = tile && Town.TYPES[tile.type];
  const growing = tile && tile.crop ? Farm.CROPS[tile.crop] : null;
  const what = growing ? `, ${growing.name.toLowerCase()} ${Farm.ripe(tile) ? 'ready' : 'growing'}` : '';
  const label = `Plot ${row + 1},${column + 1}: ${info ? `${info.name} level ${tile.level}${what}` : 'empty'}`;
  const group = svg('g', { class: `plot${townUi.plot === index ? ' chosen' : ''}`, tabindex: 0, role: 'button', 'aria-label': label });
  group.append(svg('polygon', { points: points([[0, 0], [32, 16], [0, 32], [-32, 16]]), class: tile && tile.type === 'road' ? 'road' : tile && tile.type === 'field' ? 'soil' : 'grass' }));
  if (tile && tile.type === 'field') {
    if (growing) group.append(svg('text', { x, y: y + 22, class: Farm.ripe(tile) ? 'size-2' : 'size-1' }, Farm.ripe(tile) ? growing.icon : '🌱'));
  } else if (info && info.home) {
    group.append(homeShape(tile.type, x, y));
  } else if (info && info.color) {
    const height = 12 + tile.level * 7;
    group.append(
      svg('polygon', { points: points([[-20, 16], [0, 26], [0, 26 - height], [-20, 16 - height]]), fill: info.color }),
      svg('polygon', { points: points([[0, 26], [20, 16], [20, 16 - height], [0, 26 - height]]), fill: info.color, class: 'shade' }),
      svg('polygon', { points: points([[0, 6 - height], [20, 16 - height], [0, 26 - height], [-20, 16 - height]]), fill: info.color, class: 'lit' }),
      svg('text', { x, y: y + 16 - height }, info.icon));
  } else if (info && info.icon) {
    const faded = tile.type === 'grove' && (town.harvested || []).includes(index);
    group.append(svg('text', { x, y: y + 18, class: `size-${tile.level}${faded ? ' picked' : ''}` }, info.icon));
  }
  const choose = () => {
    say('');
    townUi.plot = index;
    if (townUi.sim === 'free' && townUi.brush !== null) {
      const [type, crop] = townUi.brush.split(':');
      act('freePaint', { map: townUi.freeMap, index, type, crop });
    } else render();
  };
  group.addEventListener('click', choose);
  group.addEventListener('keydown', (e) => { if (e.key === 'Enter') choose(); });
  return group;
}

function townMap(town) {
  // Back to front, so nearer buildings cover farther ones.
  const order = town.tiles.map((_, i) => i).sort((a, b) =>
    (Math.floor(a / Town.SIZE) + (a % Town.SIZE)) - (Math.floor(b / Town.SIZE) + (b % Town.SIZE)));
  return svg('svg', { viewBox: `0 0 ${Town.SIZE * 64} ${Town.SIZE * 32 + 50}`, class: 'map' }, ...order.map((i) => drawTile(town, town.tiles[i], i)));
}

const characterName = (c) => `${cardById(c.cardId).name} #${c.serial}`;

// Who lives in a home, and a way to move someone in. `map` is 'town' or 'farm';
// Free Build uses its own actions.
function residentList(town, index, free, map) {
  const tile = town.tiles[index];
  const info = Town.TYPES[tile.type];
  const living = tile.residents.map((id) => state.characters.find((c) => c.id === id));
  const out = [el('small', { textContent: `${living.length} of ${info.room} living here` })];
  for (const c of living) {
    out.push(el('div', { className: 'resident' },
      el('img', { src: `art://card/${cardById(c.cardId).art}`, alt: '', className: artClass(cardById(c.cardId).art) }),
      button(characterName(c), () => openCharacter(c.id), 'quiet'),
      button(`Move ${characterName(c)} out`, () => act(free ? 'freeMoveOut' : 'moveOut', { map, characterId: c.id }), 'quiet')));
    if (map === 'farm' && !free) {
      const box = el('input', { type: 'checkbox', checked: town.workers.includes(c.id) });
      box.onchange = () => act('farmWork', { characterId: c.id, working: box.checked });
      out.push(el('label', { className: 'tick' }, box, `${characterName(c)} works the fields`));
    }
  }
  if (living.length >= info.room) return out;
  const others = state.characters.filter((c) => !tile.residents.includes(c.id));
  if (!others.length) {
    out.push(el('p', { textContent: state.characters.length ? 'Everyone you have is already here.' : 'Keep someone from the Swiper to move them in.' }));
    return out;
  }
  const picker = el('select', { ariaLabel: 'Who moves in' }, ...others.map((c) => {
    const at = Town.homeOf(town, c.id);
    return el('option', { value: c.id, textContent: `${characterName(c)}${at < 0 ? '' : ` (from the ${Town.TYPES[town.tiles[at].type].name})`}` });
  }));
  out.push(picker, button('Move in', () => act(free ? 'freeMoveIn' : 'moveIn', { map, index, characterId: picker.value }), 'primary'));
  return out;
}

function plotPanel() {
  const town = state.town;
  const index = townUi.plot;
  if (index === null) return el('div', { className: 'panel' }, el('p', { textContent: 'Pick a plot to build, upgrade or clear it.' }));
  const tile = town.tiles[index];
  const panel = el('div', { className: 'panel' });
  if (!tile) {
    panel.append(el('h3', { textContent: 'Empty plot' }));
    for (const [type, info] of Object.entries(Town.TYPES)) {
      if (info.cost === undefined || info.farmOnly) continue;
      const locked = town.science < info.science;
      const node = button(`${info.icon} ${info.name} · ${info.cost} supplies`, () => act('build', { index, type }));
      node.disabled = locked || town.supplies < info.cost;
      panel.append(node, el('small', { textContent: locked ? `Unlocks at ${info.science} science.` : info.about }));
    }
    panel.append(el('h3', { textContent: 'Homes for your characters' }));
    for (const [type, info] of Object.entries(Town.TYPES)) {
      if (!info.home) continue;
      const node = button(`${info.icon} ${info.name} · ${info.gold} gold`, () => act('build', { index, type }));
      node.disabled = state.gold < info.gold;
      panel.append(node, el('small', { textContent: `Room for ${info.room}. ${info.about}` }));
    }
    return panel;
  }
  const info = Town.TYPES[tile.type];
  panel.append(el('h3', { textContent: `${info.name}${info.cost === undefined || tile.type === 'road' ? '' : ` · level ${tile.level}`}` }), el('p', { textContent: info.about }));
  if (info.home) {
    panel.append(...residentList(town, index, false, 'town'), button(`Sell home for ${Math.floor(info.gold / 2)} gold`, () => {
      if (confirm(`Sell the ${info.name}? Anyone living there moves out.`)) act('clearPlot', { index });
    }));
    return panel;
  }
  if (info.cost !== undefined && tile.type !== 'road' && tile.level < Town.MAX_TILE_LEVEL) {
    const price = Town.cost(tile.type, tile.level);
    const node = button(`Upgrade · ${price} supplies`, () => act('upgrade', { index }), 'primary');
    node.disabled = town.supplies < price;
    panel.append(node);
  }
  if (Town.ripe(town).includes(index)) panel.append(button('Harvest', () => act('harvest', { index }), 'primary'));
  if (tile.type !== 'hall') panel.append(button('Clear plot', () => act('clearPlot', { index })));
  return panel;
}

function missionList() {
  const town = state.town;
  const open = Town.available(town);
  const busy = new Set(town.missions.map((m) => m.characterId));
  const name = (c) => `${state.cards.find((card) => card.id === c.cardId).name} #${c.serial}`;
  const rows = open.map((mission) => {
    const info = Town.TYPES[mission.building];
    const need = Town.required(town, mission);
    const run = town.missions.find((m) => m.id === mission.id);
    const able = state.characters.filter((c) => !busy.has(c.id) && Town.power(c, mission, Core.STATS) >= need);
    let control;
    if (run) {
      control = el('span', { textContent: `${name(state.characters.find((c) => c.id === run.characterId))} is on it. Back at day's end.` });
    } else if (!able.length) {
      control = el('span', { textContent: 'Nobody free is strong enough.' });
    } else {
      const picker = el('select', { ariaLabel: `Who goes on ${mission.name}` },
        ...able.map((c) => el('option', { value: c.id, textContent: `${name(c)} (${Town.power(c, mission, Core.STATS)})` })));
      control = el('span', { className: 'send' }, picker, button(`Send on ${mission.name}`, () => act('mission', { missionId: mission.id, characterId: picker.value })));
    }
    return el('div', { className: 'item' },
      el('span', { className: 'icon', textContent: info.icon }),
      el('div', {}, el('strong', { textContent: mission.name }), el('small', { textContent: `${info.name} · needs ${need} power (level + 2 × ${info.stat})` })),
      control);
  });
  return [
    el('p', { textContent: `Prestige ${town.prestige} · ${town.done.length} of ${Town.MISSIONS.length} missions done. Finish them all for the next prestige.` }),
    el('progress', { value: town.done.length, max: Town.MISSIONS.length, ariaLabel: 'Prestige progress' }),
    ...(rows.length ? rows : [el('p', { textContent: 'No missions open. Build something new.' })]),
  ];
}

function farmList() {
  const town = state.town;
  const plots = town.tiles.map((t, i) => [t, i]).filter(([t]) => t && t.type === 'grove');
  const all = button('Harvest everything', () => act('harvest', {}), 'primary');
  all.disabled = !Town.ripe(town).length;
  return [all, ...plots.map(([tile, i]) => el('div', { className: 'item' },
    el('span', { className: 'icon', textContent: '🌳' }),
    el('div', {}, el('strong', { textContent: `Grove · level ${tile.level}` }),
      el('small', { textContent: town.harvested.includes(i) ? 'Picked today' : 'Ready' }))))];
}

function homeButtons(farm, build) {
  return Object.entries(Town.TYPES).filter(([, info]) => info.home).flatMap(([type, info]) => {
    const price = type === 'rv' && Farm.freeRv(farm) ? 0 : info.gold;
    const node = button(`${info.icon} ${info.name} · ${price ? `${price} gold` : 'free'}`, () => build(type));
    node.disabled = state.gold < price;
    return [node, el('small', { textContent: `Room for ${info.room}.` })];
  });
}

const cropLine = (c) => `${c.icon} ${c.name} · ${c.days} ${c.days === 1 ? 'day' : 'days'} · ${c.seed ? `seeds ${c.seed}g` : 'free seeds'} · sells ${c.sell}g each`;

function farmPanel(farm) {
  const index = townUi.plot;
  const panel = el('div', { className: 'panel' });
  if (index === null) {
    panel.append(el('p', { textContent: 'Earn gold by farming: pick a plot, put down your free RV, move someone in and tick "works the fields". Then plant, End day, harvest and sell.' }));
    return panel;
  }
  const tile = farm.tiles[index];
  if (!tile) {
    panel.append(el('h3', { textContent: 'Empty plot' }));
    for (const type of Farm.BUILDINGS) {
      const info = Town.TYPES[type];
      const node = button(`${info.icon || '🛣️'} ${info.name} · ${info.cost} supplies`, () => act('farmBuild', { index, type }));
      node.disabled = state.town.supplies < info.cost;
      panel.append(node, el('small', { textContent: info.about }));
    }
    panel.append(el('h3', { textContent: 'Homes for your farmhands' }), ...homeButtons(farm, (type) => act('farmBuild', { index, type })));
    return panel;
  }
  const info = Town.TYPES[tile.type];
  panel.append(el('h3', { textContent: info.name }), el('p', { textContent: info.about }));
  if (info.home) panel.append(...residentList(farm, index, false, 'farm'));
  if (tile.type === 'field' && !tile.crop) {
    for (const [id, c] of Object.entries(Farm.CROPS)) {
      const node = button(`Plant ${c.name.toLowerCase()}`, () => { townUi.crop = id; act('farmPlant', { index, crop: id }); });
      node.disabled = state.gold < c.seed;
      panel.append(node, el('small', { textContent: cropLine(c) }));
    }
  } else if (tile.type === 'field') {
    const c = Farm.CROPS[tile.crop];
    panel.append(el('p', { textContent: `${c.icon} ${c.name}: ${Farm.ripe(tile) ? 'ready' : `${tile.age} of ${c.days} ${c.days === 1 ? 'day' : 'days'} grown`}` }));
    if (Farm.ripe(tile)) panel.append(button('Harvest', () => act('farmHarvest', { index }), 'primary'));
  }
  const sellLabel = tile.free ? 'Send the RV back' : `Sell home for ${Math.floor(info.gold / 2)} gold`;
  panel.append(button(info.home ? sellLabel : 'Clear plot', () => {
    if (!info.home && !tile.crop) act('farmClear', { index });
    else if (confirm(info.home ? `${tile.free ? 'Send back' : 'Sell'} the ${info.name}? Anyone living there moves out.` : 'Clear this field and lose the crop?')) act('farmClear', { index });
  }));
  return panel;
}

function farmStore(farm) {
  const rows = Object.entries(farm.store).map(([id, amount]) => {
    const c = Farm.CROPS[id];
    return el('div', { className: 'item' },
      el('span', { className: 'icon', textContent: c.icon }),
      el('div', {}, el('strong', { textContent: c.name }), el('small', { textContent: `${amount} in the store` })),
      el('span', { className: 'filters' },
        button(`Sell for ${amount * c.sell}g`, () => act('farmSell', { crop: id }), 'primary'),
        button('To my items', () => act('farmToItems', { crop: id })),
        button(`Town food +${amount * 2}`, () => act('farmToTown', { crop: id }))));
  });
  const worth = Object.entries(farm.store).reduce((sum, [id, amount]) => sum + amount * Farm.CROPS[id].sell, 0);
  return [el('h3', { textContent: 'Farm store' }),
    ...(rows.length ? [button(`Sell everything for ${worth}g`, () => act('farmSellAll'), 'primary'), ...rows]
      : [el('p', { textContent: 'Nothing harvested yet. Selling what you grow earns gold.' })])];
}

function farmView() {
  const farm = state.farm || Farm.blank();
  const town = state.town;
  const nameBox = el('input', { value: farm.name, ariaLabel: 'Farm name', maxLength: 40 });
  nameBox.onchange = () => act('farmRename', { name: nameBox.value });
  const crop = select('crop', Object.keys(Farm.CROPS), townUi.crop);
  crop.onchange = () => { townUi.crop = crop.value; };
  const all = button('Harvest everything', () => act('farmHarvest', {}), 'primary');
  all.disabled = !Farm.fields(farm).some(Farm.ripe);
  const growing = Farm.fields(farm).filter((t) => t.crop && !Farm.ripe(t)).length;
  return [
    el('div', { className: 'filters' }, nameBox, el('strong', { textContent: `Day ${town.day}` }), button('End day ▸', () => act('endDay'), 'primary')),
    el('p', { textContent: `${farm.workers.length} farmhands can tend ${farm.workers.length * Farm.PER_WORKER} fields a day · ${growing} growing · ${town.supplies} supplies` }),
    el('div', { className: 'filters' }, crop, button('Plant every empty field', () => act('farmPlant', { crop: crop.value })), all),
    ...(town.log.length ? [el('ul', { className: 'log' }, ...town.log.map((line) => el('li', { textContent: line })))] : []),
    el('div', { className: 'town' }, townMap(farm), farmPanel(farm)),
    ...farmStore(farm),
  ];
}

function freePanel(map) {
  const index = townUi.plot;
  const tile = index === null ? null : map.tiles[index];
  const panel = el('div', { className: 'panel' });
  if (townUi.brush === null && tile && Town.TYPES[tile.type].home) {
    panel.append(el('h3', { textContent: Town.TYPES[tile.type].name }), ...residentList(map, index, true, townUi.freeMap));
  }
  if (!panel.childNodes.length) panel.append(el('p', { textContent: 'With Look / move in chosen, click a home to see who lives there.' }));
  return panel;
}

// The brushes sit above the map, so changing one never means scrolling away from it.
function brushRow() {
  const pick = (label, brush) => {
    const node = button(label, () => { townUi.brush = brush; render(); }, townUi.brush === brush ? 'primary' : '');
    node.ariaPressed = String(townUi.brush === brush);
    return node;
  };
  const farm = townUi.freeMap === 'farm';
  const types = Object.entries(Town.TYPES).filter(([type, info]) => (farm ? info.home || type === 'barn' || type === 'road' : !info.farmOnly));
  return el('div', { className: 'filters brushes' }, pick('👆 Look / move in', null), pick('🧽 Eraser', ''),
    ...(farm ? [pick('🟫 Empty field', 'field'), ...Object.entries(Farm.CROPS).map(([id, c]) => pick(`${c.icon} ${c.name}`, `field:${id}`))] : []),
    ...types.map(([type, info]) => pick(`${info.icon || '🛣️'} ${info.name}`, type)));
}

function freeView() {
  const farm = townUi.freeMap === 'farm';
  const map = (farm ? state.freeFarm : state.freeTown) || (farm ? Farm.blank() : Town.blank());
  const which = farm ? 'farm' : 'town';
  const nameBox = el('input', { value: map.name, ariaLabel: `Free Build ${which} name`, maxLength: 40 });
  nameBox.onchange = () => act('freeRename', { map: which, name: nameBox.value });
  const maps = [['town', 'Free town'], ['farm', 'Free farm']].map(([key, label]) =>
    button(label, () => { Object.assign(townUi, { freeMap: key, plot: null, brush: null }); render(); }, townUi.freeMap === key ? 'primary' : ''));
  return [
    el('div', { className: 'filters' }, ...maps, nameBox, button('Clear everything', () => {
      if (confirm(`Erase the whole Free Build ${which}?`)) { townUi.plot = null; act('freeReset', { map: which }); }
    })),
    el('p', { textContent: 'Everything is free and unlocked, and apart from your main town and farm. Pick a brush, then click plots.' }),
    brushRow(),
    el('div', { className: 'town' }, townMap(map), freePanel(map)),
  ];
}

function townView() {
  const sims = el('div', { className: 'filters', role: 'tablist' }, ...[['town', 'Town'], ['farm', 'Farm'], ['free', 'Free Build']].map(([sim, label]) => {
    const node = button(label, () => { Object.assign(townUi, { sim, plot: null }); say(''); render(); }, townUi.sim === sim ? 'primary' : '');
    node.role = 'tab';
    node.ariaSelected = String(townUi.sim === sim);
    return node;
  }));
  if (townUi.sim === 'free') return [sims, ...freeView()];
  if (townUi.sim === 'farm') return [sims, ...farmView()];
  const town = state.town;
  const made = Town.income(town);
  const sign = (n) => (n >= 0 ? `+${n}` : String(n));
  const resources = [
    ['Food', `${town.food} (${sign(made.food)})`], ['Supplies', `${town.supplies} (${sign(made.supplies)})`],
    ['Science', `${town.science} (${sign(made.science)})`], ['Defense', Town.defense(town)],
    ['People', `${town.pop} / ${Town.capacity(town)}`], ['Staffed', `${Math.round(Town.staffing(town) * 100)}%`],
  ];
  const nameBox = el('input', { value: town.name, ariaLabel: 'Town name', maxLength: 40 });
  nameBox.onchange = () => act('renameTown', { name: nameBox.value });
  const body = {
    map: () => [el('div', { className: 'town' }, townMap(town), plotPanel())],
    missions: missionList,
    farms: farmList,
  }[townUi.tab]();
  return [
    sims,
    el('div', { className: 'filters' }, nameBox, el('strong', { textContent: `Day ${town.day}` }), button('End day ▸', () => act('endDay'), 'primary')),
    el('div', { className: 'stats' }, ...resources.map(([label, value]) => el('div', {}, el('b', { textContent: value }), el('small', { textContent: label })))),
    el('div', { className: 'filters' }, ...[['map', 'Map'], ['missions', 'Missions'], ['farms', 'Farms']].map(([id, label]) =>
      button(label, () => { townUi.tab = id; render(); }, townUi.tab === id ? 'primary' : ''))),
    ...(town.log.length ? [el('ul', { className: 'log' }, ...town.log.map((line) => el('li', { textContent: line })))] : []),
    ...body,
  ];
}
