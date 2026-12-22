// Story: a card RPG the player builds from nothing. The map is a table of cards
// that start face down and turn over as the player's piece walks near them.
(function (root) {
  'use strict';

  const WIDTH = 12;
  const HEIGHT = 8;
  const SIZE = WIDTH * HEIGHT;
  const MAX_TEXT = 600;
  const MAX_LINES = 40;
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
  const blank = (id, title) => ({ id, title: name(title) || 'Untitled story', done: false, cast: [], tiles: Array(SIZE).fill(null), start: null, play: null, test: null });
  const kind = (id) => (Object.hasOwn(KINDS, id) ? KINDS[id] : null);
  const walkable = (tile) => !!tile && !tile.blocks;
  const playable = (story) => !!story && story.start !== null && walkable(story.tiles[story.start]);

  function tileAt(story, index) {
    if (!Number.isInteger(index) || index < 0 || index >= SIZE) throw new Error('No such place on the table.');
    return story.tiles[index];
  }

  function cardAt(story, index) {
    const tile = tileAt(story, index);
    if (!tile) throw new Error('Lay a card there first.');
    return tile;
  }

  // Forgets a start or a game in progress that the map no longer allows.
  function settle(story) {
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
    story.tiles[to] = card;
    story.tiles[from] = other;
    if (story.start === from) story.start = to;
    else if (story.start === to) story.start = other ? from : null;
    settle(story);
  }

  const words = (value) => String(value || '').slice(0, MAX_TEXT);
  const lines = (value) => (Array.isArray(value) ? value : String(value || '').split('\n'))
    .map((line) => words(line).trim()).filter(Boolean).slice(0, MAX_LINES);

  function set(tile, key, value) {
    if (value && value.length !== 0) tile[key] = value;
    else delete tile[key];
  }

  // A character comes from the player's own cards, or from the cast an imported
  // game brought with it. The cast wins, so a shared game looks as its maker made it.
  const person = (story, cards, id) => story.cast.find((c) => c.id === id) || cards.find((c) => c.id === id);

  function edit(story, index, changes, cards) {
    const tile = cardAt(story, index);
    if ('text' in changes) set(tile, 'text', words(changes.text).trim());
    if ('lines' in changes) set(tile, 'lines', lines(changes.lines));
    if ('cardId' in changes) {
      if (changes.cardId && !person(story, cards, changes.cardId)) throw new Error('That card no longer exists.');
      set(tile, 'cardId', changes.cardId);
    }
    if ('blocks' in changes) set(tile, 'blocks', !!changes.blocks);
    if ('art' in changes) set(tile, 'art', ART.test(changes.art) ? changes.art : '');
    settle(story);
  }

  function setStart(story, index) {
    if (!walkable(cardAt(story, index))) throw new Error('The piece cannot stand there.');
    story.start = index;
  }

  // The cards around the piece, including the corners.
  function around(index) {
    const out = [];
    const x = index % WIDTH;
    const y = Math.floor(index / WIDTH);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (x + dx >= 0 && x + dx < WIDTH && y + dy >= 0 && y + dy < HEIGHT) out.push((y + dy) * WIDTH + x + dx);
      }
    }
    return out;
  }

  const adjacent = (a, b) => Math.abs((a % WIDTH) - (b % WIDTH)) + Math.abs(Math.floor(a / WIDTH) - Math.floor(b / WIDTH)) === 1;

  function begin(story, run) {
    if (!playable(story)) throw new Error('Lay a card and choose where the piece starts.');
    story[run] = { at: story.start, seen: around(story.start) };
  }

  function step(story, index, run) {
    const now = story[run];
    if (!now) throw new Error('The story has not started.');
    if (!adjacent(now.at, index) || !walkable(story.tiles[index])) throw new Error('The piece cannot go there.');
    now.at = index;
    now.seen = [...new Set([...now.seen, ...around(index)])];
  }

  // Forgets characters whose card has been deleted.
  function prune(stories, cards) {
    for (const story of stories) {
      for (const tile of story.tiles) {
        if (tile && tile.cardId && !person(story, cards, tile.cardId)) delete tile.cardId;
      }
    }
  }

  const pictures = (stories) => stories.flatMap((story) => [
    ...story.tiles.filter((t) => t && t.art).map((t) => t.art), ...story.cast.map((c) => c.art)]);

  // Rebuilds one game from untrusted save data.
  function normalize(raw, cards, id) {
    if (!raw || !Array.isArray(raw.tiles) || raw.tiles.length !== SIZE) return null;
    const story = blank(id, raw.title);
    for (const c of Array.isArray(raw.cast) ? raw.cast.slice(0, SIZE) : []) {
      if (c && /^[A-Za-z0-9-]{1,64}$/.test(c.id || '') && ART.test(c.art || '') && !story.cast.some((o) => o.id === c.id)) {
        story.cast.push({ id: c.id, name: name(c.name) || 'Someone', art: c.art });
      }
    }
    raw.tiles.forEach((t, i) => {
      if (!t || !kind(t.kind)) return;
      story.tiles[i] = { kind: t.kind };
      edit(story, i, {
        text: t.text, lines: t.lines, blocks: t.blocks === true, art: String(t.art || ''),
        cardId: person(story, cards, t.cardId) ? t.cardId : '',
      }, cards);
    });
    if (Number.isInteger(raw.start) && walkable(story.tiles[raw.start])) story.start = raw.start;
    for (const run of ['play', 'test']) {
      const was = raw[run];
      if (was && playable(story) && walkable(story.tiles[was.at]) && Array.isArray(was.seen)) {
        story[run] = { at: was.at, seen: [...new Set(was.seen.filter((i) => Number.isInteger(i) && i >= 0 && i < SIZE))] };
      }
    }
    story.done = raw.done === true && playable(story);
    return story;
  }

  const api = { MAX_GAMES, name, person, WIDTH, HEIGHT, KINDS, blank, walkable, playable, paint, move, edit, setStart, around, adjacent, begin, step, prune, pictures, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Story = api;
})(this);
