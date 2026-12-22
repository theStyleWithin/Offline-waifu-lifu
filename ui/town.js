/* global Town, Core, state, act, button, el, say, render, select */
'use strict';

// The town screen: an angled map, the missions and the farms.
const townUi = { tab: 'map', plot: null };
const SVG = 'http://www.w3.org/2000/svg';

function svg(tag, attributes, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

function drawTile(tile, index) {
  const row = Math.floor(index / Town.SIZE);
  const column = index % Town.SIZE;
  const x = (column - row) * 32 + Town.SIZE * 32;
  const y = (column + row) * 16 + 40;
  const points = (list) => list.map(([dx, dy]) => `${x + dx},${y + dy}`).join(' ');
  const info = tile && Town.TYPES[tile.type];
  const label = `Plot ${row + 1},${column + 1}: ${info ? `${info.name} level ${tile.level}` : 'empty'}`;
  const group = svg('g', { class: `plot${townUi.plot === index ? ' chosen' : ''}`, tabindex: 0, role: 'button', 'aria-label': label });
  group.append(svg('polygon', { points: points([[0, 0], [32, 16], [0, 32], [-32, 16]]), class: tile && tile.type === 'road' ? 'road' : 'grass' }));
  if (info && info.color) {
    const height = 12 + tile.level * 7;
    group.append(
      svg('polygon', { points: points([[-20, 16], [0, 26], [0, 26 - height], [-20, 16 - height]]), fill: info.color }),
      svg('polygon', { points: points([[0, 26], [20, 16], [20, 16 - height], [0, 26 - height]]), fill: info.color, class: 'shade' }),
      svg('polygon', { points: points([[0, 6 - height], [20, 16 - height], [0, 26 - height], [-20, 16 - height]]), fill: info.color, class: 'lit' }),
      svg('text', { x, y: y + 16 - height }, info.icon));
  } else if (info && info.icon) {
    const faded = tile.type === 'grove' && state.town.harvested.includes(index);
    group.append(svg('text', { x, y: y + 18, class: `size-${tile.level}${faded ? ' picked' : ''}` }, info.icon));
  }
  const choose = () => { townUi.plot = index; say(''); render(); };
  group.addEventListener('click', choose);
  group.addEventListener('keydown', (e) => { if (e.key === 'Enter') choose(); });
  return group;
}

function townMap() {
  const town = state.town;
  // Back to front, so nearer buildings cover farther ones.
  const order = town.tiles.map((_, i) => i).sort((a, b) =>
    (Math.floor(a / Town.SIZE) + (a % Town.SIZE)) - (Math.floor(b / Town.SIZE) + (b % Town.SIZE)));
  return svg('svg', { viewBox: `0 0 ${Town.SIZE * 64} ${Town.SIZE * 32 + 50}`, class: 'map' }, ...order.map((i) => drawTile(town.tiles[i], i)));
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
      if (info.cost === undefined) continue;
      const locked = town.science < info.science;
      const node = button(`${info.icon} ${info.name} · ${info.cost} supplies`, () => act('build', { index, type }));
      node.disabled = locked || town.supplies < info.cost;
      panel.append(node, el('small', { textContent: locked ? `Unlocks at ${info.science} science.` : info.about }));
    }
    return panel;
  }
  const info = Town.TYPES[tile.type];
  panel.append(el('h3', { textContent: `${info.name}${info.cost === undefined || tile.type === 'road' ? '' : ` · level ${tile.level}`}` }), el('p', { textContent: info.about }));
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

function townView() {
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
    map: () => [el('div', { className: 'town' }, townMap(), plotPanel())],
    missions: missionList,
    farms: farmList,
  }[townUi.tab]();
  return [
    el('div', { className: 'filters' }, nameBox, el('strong', { textContent: `Day ${town.day}` }), button('End day ▸', () => act('endDay'), 'primary')),
    el('div', { className: 'stats' }, ...resources.map(([label, value]) => el('div', {}, el('b', { textContent: value }), el('small', { textContent: label })))),
    el('div', { className: 'filters' }, ...[['map', 'Map'], ['missions', 'Missions'], ['farms', 'Farms']].map(([id, label]) =>
      button(label, () => { townUi.tab = id; render(); }, townUi.tab === id ? 'primary' : ''))),
    ...(town.log.length ? [el('ul', { className: 'log' }, ...town.log.map((line) => el('li', { textContent: line })))] : []),
    ...body,
  ];
}
