// The inside of a home: rooms, wallpaper, floors and furniture.
(function (root) {
  'use strict';
  const COLS = 8;
  const ROWS = 5;
  const WALL_ROWS = 2; // the top two rows are wall, the rest floor
  const ROOMS = { rv: 1, cottage: 2, american: 4, japanese: 4, mansion: 6, castle: 8 };

  const WALLS = { cream: ['Cream', '#e9ddc2'], rose: ['Rose', '#d8a0ad'], sage: ['Sage', '#9fb596'], sky: ['Sky', '#9cc0da'],
    lilac: ['Lilac', '#b7a5d4'], timber: ['Timber', '#8d6a4c'], stone: ['Stone', '#9ba0ab'], paper: ['Paper screen', '#efe9da'], night: ['Night blue', '#333c63'] };
  const FLOORS = { oak: ['Oak boards', '#a8784c'], dark: ['Dark boards', '#6a4a34'], tatami: ['Tatami', '#b9bc7c'], tile: ['White tile', '#d5d8de'],
    flag: ['Flagstone', '#8b8d94'], red: ['Red carpet', '#8e3b46'], blue: ['Blue carpet', '#41577f'] };

  // `on` is where it can go; `price` is gold, given back in full when it is taken out.
  const item = (name, on, price) => ({ name, on, price });
  const ITEMS = {
    bed: item('Bed', 'floor', 60), sofa: item('Sofa', 'floor', 50), chair: item('Chair', 'floor', 15), table: item('Table', 'floor', 25),
    desk: item('Desk', 'floor', 35), books: item('Bookcase', 'floor', 40), wardrobe: item('Wardrobe', 'floor', 45), stove: item('Stove', 'floor', 55),
    fridge: item('Fridge', 'floor', 55), sink: item('Sink', 'floor', 30), bath: item('Bath', 'floor', 70), plant: item('Plant', 'floor', 10),
    lamp: item('Lamp', 'floor', 15), rug: item('Rug', 'floor', 20), tv: item('Television', 'floor', 80), piano: item('Piano', 'floor', 150),
    kotatsu: item('Kotatsu', 'floor', 45), fire: item('Fireplace', 'floor', 90),
    window: item('Window', 'wall', 20), picture: item('Picture', 'wall', 15), clock: item('Clock', 'wall', 15), mirror: item('Mirror', 'wall', 20),
    shelf: item('Shelf', 'wall', 15), banner: item('Banner', 'wall', 25),
  };

  const bare = () => ({ wall: 'cream', floor: 'oak', items: {} });
  const count = (tile) => ROOMS[tile && tile.type] || 0;
  // Every room the home has, decorated or not.
  const rooms = (tile) => Array.from({ length: count(tile) }, (_, i) => (tile.inside && tile.inside[i]) || bare());

  function open(tile, room) {
    if (!count(tile)) throw new Error('That is not a home.');
    if (!Number.isInteger(room) || room < 0 || room >= count(tile)) throw new Error('No such room.');
    if (!tile.inside) tile.inside = rooms(tile);
    return tile.inside[room];
  }

  // Puts a piece in a cell, or takes it out when `id` is empty. No wallet means it is free.
  function decorate(tile, room, cell, id, wallet) {
    const info = id && Object.hasOwn(ITEMS, id) ? ITEMS[id] : null;
    if (id && !info) throw new Error('There is no such furniture.');
    const here = open(tile, room);
    if (!Number.isInteger(cell) || cell < 0 || cell >= COLS * ROWS) throw new Error('No such spot.');
    if (info && (Math.floor(cell / COLS) < WALL_ROWS) !== (info.on === 'wall')) throw new Error(`The ${info.name.toLowerCase()} goes on the ${info.on}.`);
    const before = here.items[cell];
    if ((before ? before.id : '') === (id || '')) return;
    const back = before ? before.paid : 0;
    const price = info && wallet ? info.price : 0;
    if (wallet) {
      if (wallet.gold + back < price) throw new Error(`You need ${price} gold.`);
      wallet.gold += back - price;
    }
    if (info) here.items[cell] = { id, paid: price };
    else delete here.items[cell];
  }

  function surface(tile, room, wall, floor) {
    const here = open(tile, room);
    if (wall !== undefined) {
      if (!Object.hasOwn(WALLS, wall)) throw new Error('There is no such wallpaper.');
      here.wall = wall;
    }
    if (floor !== undefined) {
      if (!Object.hasOwn(FLOORS, floor)) throw new Error('There is no such floor.');
      here.floor = floor;
    }
  }

  // The gold paid for everything inside, for when the home is sold.
  const worth = (tile) => (tile.inside || []).reduce((sum, r) => sum + Object.values(r.items).reduce((n, p) => n + p.paid, 0), 0);

  // Rebuilds the rooms from untrusted save data.
  function normalize(raw, type) {
    if (!Array.isArray(raw)) return undefined;
    return Array.from({ length: ROOMS[type] || 0 }, (_, i) => {
      const from = raw[i] || {};
      const room = bare();
      if (Object.hasOwn(WALLS, from.wall)) room.wall = from.wall;
      if (Object.hasOwn(FLOORS, from.floor)) room.floor = from.floor;
      for (const [key, piece] of Object.entries(from.items || {})) {
        const cell = Number(key);
        if (!Number.isInteger(cell) || cell < 0 || cell >= COLS * ROWS || !piece || !Object.hasOwn(ITEMS, piece.id)) continue;
        const info = ITEMS[piece.id];
        if ((Math.floor(cell / COLS) < WALL_ROWS) !== (info.on === 'wall')) continue;
        const paid = Number.isInteger(piece.paid) ? Math.max(0, Math.min(piece.paid, info.price)) : 0;
        room.items[cell] = { id: piece.id, paid };
      }
      return room;
    });
  }

  const api = { COLS, ROWS, WALL_ROWS, ROOMS, WALLS, FLOORS, ITEMS, rooms, decorate, surface, worth, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Home = api;
})(this);
