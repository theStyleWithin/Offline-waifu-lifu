/* global Home, Life, artClass, Farm, Items, cardById, openCharacter, Town, Core, state, act, button, el, say, render, select */
'use strict';

// The town screen: an angled map, the missions and the farms.
// `sim` is which town is shown; `brush` is what a click paints in Free Build.
const townUi = { sim: 'town', tab: 'map', plot: null, brush: null, freeMap: 'town', crop: 'lemon',
  // The home being looked into, and what a click puts there.
  inside: null, room: 0, piece: 'bed',
  // The time of day being watched, and where everyone was last drawn.
  phase: 1, freeDay: 1, watching: null, seen: {} };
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

function townMap(town, key) {
  // Back to front, so nearer buildings cover farther ones.
  const order = town.tiles.map((_, i) => i).sort((a, b) =>
    (Math.floor(a / Town.SIZE) + (a % Town.SIZE)) - (Math.floor(b / Town.SIZE) + (b % Town.SIZE)));
  return svg('svg', { viewBox: `0 0 ${Town.SIZE * 64} ${Town.SIZE * 32 + 50}`, class: 'map' }, ...order.map((i) => drawTile(town, town.tiles[i], i)), ...figures(town, key));
}

const characterName = (c) => `${cardById(c.cardId).name} #${c.serial}`;

// Furniture drawn in a 64 by 64 space.
const PIECE_ART = {
  bed: [['rect', 6, 26, 52, 30, '#7a5236'], ['rect', 8, 30, 48, 22, '#e8e4f0'], ['rect', 26, 30, 30, 22, '#6c7fd1'], ['rect', 11, 34, 13, 14, '#fff']],
  sofa: [['rect', 6, 24, 52, 18, '#b4546a'], ['rect', 4, 36, 56, 18, '#c96a80'], ['rect', 4, 30, 9, 24, '#9d4459'], ['rect', 51, 30, 9, 24, '#9d4459']],
  chair: [['rect', 20, 12, 24, 26, '#9a6b42'], ['rect', 18, 36, 28, 8, '#b98455'], ['rect', 20, 44, 4, 14, '#6e4a2d'], ['rect', 40, 44, 4, 14, '#6e4a2d']],
  table: [['rect', 6, 30, 52, 9, '#b98455'], ['rect', 11, 39, 6, 19, '#8a5d3a'], ['rect', 47, 39, 6, 19, '#8a5d3a'], ['circle', 32, 25, 6, '#e8e4f0']],
  desk: [['rect', 6, 30, 52, 7, '#8a5d3a'], ['rect', 8, 37, 18, 21, '#73492c'], ['rect', 50, 37, 5, 21, '#73492c'], ['rect', 30, 18, 18, 12, '#cfd4de']],
  books: [['rect', 10, 6, 44, 54, '#6e4a2d'], ...[10, 27, 44].flatMap((y) => [['rect', 15, y, 7, 13, '#b4546a'], ['rect', 23, y + 2, 6, 11, '#5b86c9'],
    ['rect', 30, y, 8, 13, '#d8b84a'], ['rect', 40, y + 1, 9, 12, '#4fae8a']])],
  wardrobe: [['rect', 10, 4, 44, 56, '#8a5d3a'], ['rect', 31, 8, 2, 48, '#4f321e'], ['circle', 27, 32, 2, '#f0d88a'], ['circle', 37, 32, 2, '#f0d88a']],
  stove: [['rect', 12, 22, 40, 38, '#cfd4de'], ['rect', 18, 34, 28, 20, '#2b2933'], ['rect', 14, 18, 14, 5, '#2b2933'], ['rect', 36, 18, 14, 5, '#2b2933']],
  fridge: [['rect', 14, 4, 36, 56, '#e4e8ef'], ['rect', 14, 24, 36, 2, '#9ba3b4'], ['rect', 19, 10, 3, 10, '#7b8396'], ['rect', 19, 31, 3, 14, '#7b8396']],
  sink: [['rect', 14, 34, 36, 8, '#e4e8ef'], ['rect', 26, 42, 12, 18, '#cfd4de'], ['rect', 30, 22, 4, 12, '#9ba3b4'], ['rect', 30, 20, 12, 4, '#9ba3b4']],
  bath: [['rect', 4, 32, 56, 20, '#eef0f4'], ['rect', 9, 34, 46, 7, '#8cc6e8'], ['circle', 12, 55, 4, '#d8b84a'], ['circle', 52, 55, 4, '#d8b84a']],
  plant: [['poly', '22,42 42,42 38,60 26,60', '#b96a45'], ['circle', 32, 28, 14, '#3f8a64'], ['circle', 22, 34, 9, '#4fae7c'], ['circle', 43, 34, 9, '#2f6b4f']],
  lamp: [['poly', '20,26 44,26 38,8 26,8', '#ffd978'], ['rect', 30, 26, 4, 30, '#6e6a80'], ['rect', 22, 56, 20, 4, '#6e6a80']],
  rug: [['poly', '8,44 56,44 63,60 1,60', '#a4485c'], ['poly', '14,47 50,47 55,57 9,57', '#d8a0ad']],
  tv: [['rect', 6, 16, 52, 32, '#2b2933'], ['rect', 9, 19, 46, 26, '#5b86c9'], ['rect', 20, 48, 24, 4, '#2b2933'], ['rect', 14, 52, 36, 8, '#73492c']],
  piano: [['rect', 6, 14, 52, 44, '#23212b'], ['rect', 10, 34, 44, 9, '#f4f1e8'], ...[14, 20, 30, 36, 42].map((x) => ['rect', x, 34, 3, 5, '#23212b'])],
  kotatsu: [['rect', 8, 30, 48, 7, '#8a5d3a'], ['poly', '10,37 54,37 62,58 2,58', '#6c7fd1'], ['circle', 32, 25, 5, '#e8933f']],
  fire: [['rect', 6, 12, 52, 48, '#8d877c'], ['rect', 14, 28, 36, 32, '#23212b'], ['poly', '20,58 27,38 32,50 37,34 45,58', '#f08a3c'],
    ['poly', '26,58 32,46 38,58', '#ffd978'], ['rect', 3, 8, 58, 7, '#6e6a80']],
  window: [['rect', 8, 6, 48, 52, '#73492c'], ['rect', 12, 10, 40, 44, '#9fd0f0'], ['rect', 31, 10, 3, 44, '#73492c'], ['rect', 12, 31, 40, 3, '#73492c']],
  picture: [['rect', 10, 14, 44, 36, '#d8b84a'], ['rect', 14, 18, 36, 28, '#9cc0da'], ['poly', '14,46 28,28 38,40 43,34 50,46', '#3f8a64'], ['circle', 41, 25, 4, '#ffd978']],
  clock: [['circle', 32, 30, 18, '#6e4a2d'], ['circle', 32, 30, 14, '#f4f1e8'], ['rect', 31, 19, 2, 12, '#23212b'], ['rect', 32, 29, 9, 2, '#23212b']],
  mirror: [['rect', 18, 6, 28, 50, '#d8b84a'], ['rect', 21, 9, 22, 44, '#cfe6f2'], ['poly', '25,30 37,13 40,13 25,35', '#fff']],
  shelf: [['rect', 6, 40, 52, 6, '#8a5d3a'], ['rect', 12, 24, 8, 16, '#b4546a'], ['rect', 22, 28, 7, 12, '#4fae8a'], ['circle', 44, 33, 7, '#d8b84a']],
  banner: [['rect', 14, 6, 36, 4, '#6e4a2d'], ['poly', '18,10 46,10 46,56 32,46 18,56', '#8b3f5c'], ['circle', 32, 26, 7, '#f0d88a']],
};

function pieceShapes(id) {
  return PIECE_ART[id].map((part) => {
    const [kind] = part;
    if (kind === 'rect') return svg('rect', { x: part[1], y: part[2], width: part[3], height: part[4], fill: part[5] });
    if (kind === 'circle') return svg('circle', { cx: part[1], cy: part[2], r: part[3], fill: part[4] });
    return svg('polygon', { points: part[1], fill: part[2] });
  });
}

// A character shown small: their picture in a frame, with what they are doing as a tooltip.
function figure(character, x, y, width, note) {
  const card = cardById(character.cardId);
  const height = width * 1.3;
  const picture = svg('svg', { x: 1, y: 1, width: width - 2, height: height - 2 },
    svg('image', { href: `art://card/${card.art}`, width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid slice', class: artClass(card.art) }));
  return svg('g', { class: 'figure', transform: `translate(${x} ${y})`, 'data-who': character.id },
    svg('title', {}, `${characterName(character)} ${note}`),
    svg('rect', { width, height, rx: 3, fill: '#fff' }), picture);
}

const dayOf = () => (townUi.sim === 'free' ? townUi.freeDay : state.town.day);
const happening = (map) => Life.schedule(map, dayOf(), townUi.phase);

// Draws everyone who is out, and walks them from where they were last.
function figures(map, key) {
  const spots = new Map();
  return happening(map).map((line) => {
    const character = state.characters.find((c) => c.id === line.id);
    const here = spots.get(line.at) || 0;
    spots.set(line.at, here + 1);
    const column = line.at % Town.SIZE;
    const row = Math.floor(line.at / Town.SIZE);
    const x = (column - row) * 32 + Town.SIZE * 32 - 8 + [0, -16, 16, -8, 8][here % 5];
    const y = (column + row) * 16 + 40 + 12 + (here % 3) * 4;
    // At night everyone at home is indoors.
    if (townUi.phase === 3 && line.at === line.home) return here ? '' : svg('text', { x: x + 16, y: y - 8, class: 'asleep' }, '💤');
    const node = figure(character, x, y, 15, line.text);
    const before = townUi.seen[`${key}:${line.id}`];
    townUi.seen[`${key}:${line.id}`] = [x, y];
    if (before && (before[0] !== x || before[1] !== y)) {
      node.animate([{ transform: `translate(${before[0]}px, ${before[1]}px)` }, { transform: `translate(${x}px, ${y}px)` }], { duration: 1400, easing: 'ease-in-out' });
    }
    return node;
  });
}

function nextPhase() {
  townUi.phase = (townUi.phase + 1) % Life.PHASES.length;
  if (townUi.phase === 0 && townUi.sim === 'free') townUi.freeDay += 1;
}

function stopWatching() {
  clearInterval(townUi.watching);
  townUi.watching = null;
}

// The clock, and short notes about the people living here.
function daily(map) {
  if (!map.tiles.some((t) => t && t.residents && t.residents.length)) return [];
  const times = Life.PHASES.map((name, i) => button(name, () => { townUi.phase = i; render(); }, townUi.phase === i ? 'primary' : ''));
  const watch = button(townUi.watching ? '⏸ Stop watching' : '▶ Watch the day', () => {
    if (townUi.watching) stopWatching();
    else {
      townUi.watching = setInterval(() => {
        // Leaving the screen ends it.
        if (!document.querySelector('.daily')) return stopWatching();
        nextPhase();
        return render();
      }, 3500);
    }
    render();
  });
  const notes = happening(map).map((line) => {
    const c = state.characters.find((x) => x.id === line.id);
    return el('li', { textContent: `${characterName(c)} ${line.text}.` });
  });
  return [el('div', { className: 'daily' }, el('div', { className: 'filters' }, ...times, watch), el('ul', { className: 'log' }, ...notes))];
}

// One room of a home, to look at and to decorate.
function insideView(map, free, which) {
  const index = townUi.inside;
  const tile = map.tiles[index];
  const info = Town.TYPES[tile.type];
  const rooms = Home.rooms(tile);
  if (townUi.room >= rooms.length) townUi.room = 0;
  const room = rooms[townUi.room];
  const size = 64;
  const width = Home.COLS * size;
  const height = Home.ROWS * size;
  const wallHeight = Home.WALL_ROWS * size;
  const change = (action, more) => act(free ? `free${action[0].toUpperCase()}${action.slice(1)}` : action, { map: which, index, room: townUi.room, ...more });

  const cells = [];
  for (let cell = 0; cell < Home.COLS * Home.ROWS; cell++) {
    const x = (cell % Home.COLS) * size;
    const y = Math.floor(cell / Home.COLS) * size;
    const piece = room.items[cell];
    const label = `Spot ${Math.floor(cell / Home.COLS) + 1},${(cell % Home.COLS) + 1}: ${piece ? Home.ITEMS[piece.id].name : 'empty'}`;
    const spot = svg('g', { class: 'spot', transform: `translate(${x} ${y})`, tabindex: 0, role: 'button', 'aria-label': label },
      svg('rect', { width: size, height: size, class: 'hit' }), ...(piece ? pieceShapes(piece.id) : []));
    const put = () => { say(''); change('decorate', { cell, item: townUi.piece }); };
    spot.addEventListener('click', put);
    spot.addEventListener('keydown', (e) => { if (e.key === 'Enter') put(); });
    cells.push(spot);
  }

  // Whoever is at home just now is somewhere in one of the rooms.
  const free_ = [...Array(Home.COLS * (Home.ROWS - Home.WALL_ROWS)).keys()].map((i) => i + Home.COLS * Home.WALL_ROWS).filter((i) => !room.items[i]);
  const home = happening(map).filter((line) => line.home === index && line.at === index);
  const people = home.filter((line) => Life.roll(line.id, dayOf(), townUi.phase, 'room') % rooms.length === townUi.room).map((line) => {
    if (!free_.length) return '';
    const cell = free_.splice(Life.roll(line.id, townUi.phase) % free_.length, 1)[0];
    return figure(state.characters.find((c) => c.id === line.id), (cell % Home.COLS) * size + 10, Math.floor(cell / Home.COLS) * size - 4, 44, line.text);
  });

  const picture = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'room' },
    svg('rect', { width, height: wallHeight, fill: Home.WALLS[room.wall][1] }),
    svg('rect', { y: wallHeight, width, height: height - wallHeight, fill: Home.FLOORS[room.floor][1] }),
    ...[1, 2].map((n) => svg('rect', { y: wallHeight + n * size, width, height: 1, class: 'seam' })),
    svg('rect', { y: wallHeight - 3, width, height: 6, class: 'trim' }),
    ...cells, ...people);

  const pickPiece = (label, id) => {
    const node = button(label, () => { townUi.piece = id; render(); }, townUi.piece === id ? 'primary' : '');
    node.ariaPressed = String(townUi.piece === id);
    return node;
  };
  const chooser = (label, list, value, key) => {
    const node = el('select', { ariaLabel: label }, ...Object.entries(list).map(([id, [name]]) => el('option', { value: id, textContent: `${label}: ${name}` })));
    node.value = value;
    node.onchange = () => change('surface', { [key]: node.value });
    return node;
  };
  return [
    el('div', { className: 'filters' }, button('◀ Back to the map', () => { townUi.inside = null; render(); }),
      el('strong', { textContent: `Inside the ${info.name}` }),
      ...rooms.map((_, i) => button(`Room ${i + 1}`, () => { townUi.room = i; render(); }, townUi.room === i ? 'primary' : ''))),
    el('div', { className: 'filters' }, chooser('Wallpaper', Home.WALLS, room.wall, 'wall'), chooser('Floor', Home.FLOORS, room.floor, 'floor')),
    el('p', { textContent: free ? 'Pick a piece, then click a spot. Everything is free here.'
      : 'Pick a piece, then click a spot. You get its gold back when you take it out. Wall pieces go on the wall.' }),
    el('div', { className: 'filters brushes' }, pickPiece('🧽 Remove', ''),
      ...Object.entries(Home.ITEMS).map(([id, piece]) => pickPiece(free ? piece.name : `${piece.name} ${piece.price}g`, id))),
    picture,
    ...daily(map),
  ];
}

const goInside = (index) => button('Go inside', () => { Object.assign(townUi, { inside: index, room: 0 }); render(); }, 'primary');

// Who lives in a home, and a way to move someone in. `map` is 'town' or 'farm';
// Free Build uses its own actions.
function residentList(town, index, free, map) {
  const tile = town.tiles[index];
  const info = Town.TYPES[tile.type];
  const living = tile.residents.map((id) => state.characters.find((c) => c.id === id));
  const out = [goInside(index), el('small', { textContent: `${living.length} of ${info.room} living here` })];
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
    el('div', { className: 'town' }, townMap(farm, 'farm'), farmPanel(farm)),
    ...daily(farm),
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
    button(label, () => { Object.assign(townUi, { freeMap: key, plot: null, brush: null, inside: null }); render(); }, townUi.freeMap === key ? 'primary' : ''));
  return [
    el('div', { className: 'filters' }, ...maps, nameBox, button('Clear everything', () => {
      if (confirm(`Erase the whole Free Build ${which}?`)) { townUi.plot = null; act('freeReset', { map: which }); }
    })),
    el('p', { textContent: 'Everything is free and unlocked, and apart from your main town and farm. Pick a brush, then click plots.' }),
    brushRow(),
    el('div', { className: 'town' }, townMap(map, `free-${which}`), freePanel(map)),
    ...daily(map),
  ];
}

function townView() {
  const sims = el('div', { className: 'filters', role: 'tablist' }, ...[['town', 'Town'], ['farm', 'Farm'], ['free', 'Free Build']].map(([sim, label]) => {
    const node = button(label, () => { stopWatching();
      Object.assign(townUi, { sim, plot: null, inside: null }); say(''); render(); }, townUi.sim === sim ? 'primary' : '');
    node.role = 'tab';
    node.ariaSelected = String(townUi.sim === sim);
    return node;
  }));
  if (townUi.inside !== null) {
    const free = townUi.sim === 'free';
    const which = free ? townUi.freeMap : townUi.sim;
    const map = state[free ? (which === 'farm' ? 'freeFarm' : 'freeTown') : which];
    const tile = map && map.tiles[townUi.inside];
    if (tile && Town.TYPES[tile.type].home) return [sims, ...insideView(map, free, which)];
    townUi.inside = null;
  }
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
    map: () => [el('div', { className: 'town' }, townMap(town, 'town'), plotPanel()), ...daily(town)],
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
