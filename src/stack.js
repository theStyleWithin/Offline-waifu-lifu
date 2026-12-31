// Waifu Stack-Off: falling blocks, you against a character, two boards and one
// clock. No file, window or network access.
(function (root) {
  'use strict';

  const WIDE = 9;
  const TALL = 17;
  const LENGTH = 120000;
  // The pieces, each as the squares it covers.
  const SHAPES = [
    [[0, 0], [1, 0]], // pair
    [[0, 0], [1, 0], [2, 0]], // bar
    [[0, 0], [1, 0], [0, 1]], // corner
    [[0, 0], [1, 0], [0, 1], [1, 1]], // block
    [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]], // cup
    [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]], // plus
    [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]], // stairs
  ];
  // A square with a heart in it is its colour plus this.
  const HEART = 10;

  const pick = (rng, n) => Math.floor(rng() * n);
  const deal = (rng) => {
    const kind = pick(rng, SHAPES.length);
    return { kind, heart: rng() < 0.16 ? pick(rng, SHAPES[kind].length) : -1 };
  };

  // The squares of a piece after `rot` quarter turns, kept against the top left.
  function cells({ kind, rot, x, y }) {
    let shape = SHAPES[kind];
    for (let i = 0; i < rot % 4; i++) shape = shape.map(([cx, cy]) => [-cy, cx]);
    const left = Math.min(...shape.map((c) => c[0])), top = Math.min(...shape.map((c) => c[1]));
    return shape.map(([cx, cy]) => [x + cx - left, y + cy - top]);
  }

  const fits = (board, piece) => cells(piece).every(([x, y]) => x >= 0 && x < WIDE && y >= 0 && y < TALL && !board[y * WIDE + x]);
  const enter = ({ kind, heart }) => ({ kind, heart, rot: 0, x: 3, y: 0 });

  function newSide(rng) {
    return { board: Array(WIDE * TALL).fill(0), score: 0, lines: 0, piece: enter(deal(rng)), next: deal(rng), dead: false };
  }

  const start = (rng) => ({ you: newSide(rng), them: newSide(rng), ms: 0, fall: 0, think: 0, plan: null, stamp: pick(rng, 1e9) });

  // Moves or turns the piece if there is room. A turn may nudge it off a wall.
  function nudge(side, dx, turn = 0) {
    if (side.dead) return false;
    for (const shift of turn ? [0, -1, 1, -2, 2] : [0]) {
      const piece = { ...side.piece, x: side.piece.x + dx + shift, rot: (side.piece.rot + turn) % 4 };
      if (fits(side.board, piece)) { side.piece = piece; return true; }
    }
    return false;
  }

  // Sets the piece down, clears full rows and brings in the next one.
  function lock(side, rng) {
    cells(side.piece).forEach(([x, y], i) => { side.board[y * WIDE + x] = side.piece.kind + 1 + (i === side.piece.heart ? HEART : 0); });
    const kept = [];
    let rows = 0, hearts = 0;
    for (let y = 0; y < TALL; y++) {
      const row = side.board.slice(y * WIDE, (y + 1) * WIDE);
      if (row.every(Boolean)) { rows += 1; hearts += row.filter((c) => c > HEART).length; } else kept.push(...row);
    }
    side.board = [...Array(WIDE * TALL - kept.length).fill(0), ...kept];
    // Rows cleared together are worth more, and each heart in them adds to it.
    side.score += 10 + 100 * rows * rows + 150 * hearts;
    side.lines += rows;
    side.piece = enter(side.next);
    side.next = deal(rng);
    if (!fits(side.board, side.piece)) side.dead = true;
    return { rows, hearts };
  }

  // One square down, or set down if it cannot go.
  function fall(side, rng) {
    if (side.dead) return null;
    const lower = { ...side.piece, y: side.piece.y + 1 };
    if (fits(side.board, lower)) { side.piece = lower; return null; }
    return lock(side, rng);
  }

  function drop(side, rng) {
    if (side.dead) return null;
    for (let lower = { ...side.piece, y: side.piece.y + 1 }; fits(side.board, lower); lower = { ...lower, y: lower.y + 1 }) {
      side.piece = lower;
      side.score += 2;
    }
    return lock(side, rng);
  }

  // Where the character would like the piece: every turn and column is tried.
  function plan(side, rng) {
    let best = null, top = -Infinity;
    for (let rot = 0; rot < 4; rot++) {
      for (let x = 0; x < WIDE; x++) {
        let piece = { ...side.piece, rot, x, y: 0 };
        if (!fits(side.board, piece)) continue;
        while (fits(side.board, { ...piece, y: piece.y + 1 })) piece = { ...piece, y: piece.y + 1 };
        const board = side.board.slice();
        for (const [cx, cy] of cells(piece)) board[cy * WIDE + cx] = 1;
        let rows = 0, holes = 0, height = 0, rough = 0, last = null;
        for (let y = 0; y < TALL; y++) if (board.slice(y * WIDE, (y + 1) * WIDE).every(Boolean)) rows += 1;
        for (let cx = 0; cx < WIDE; cx++) {
          let first = TALL;
          for (let y = 0; y < TALL; y++) {
            if (board[y * WIDE + cx]) first = Math.min(first, y);
            else if (y > first) holes += 1;
          }
          height += TALL - first;
          if (last !== null) rough += Math.abs(TALL - first - last);
          last = TALL - first;
        }
        // The spread of chance is what makes them beatable.
        const score = rows * 8 - holes * 6 - height * 0.5 - rough * 0.35 + rng() * 6;
        if (score > top) { top = score; best = { rot, x }; }
      }
    }
    return best || { rot: 0, x: side.piece.x };
  }

  const gravity = (ms) => Math.max(260, 800 - Math.floor(ms / 15000) * 70);

  // The character makes one move of the hand: turn, step across, or push down.
  function act(pos, rng) {
    const side = pos.them;
    pos.plan = pos.plan || plan(side, rng);
    const { rot, x } = pos.plan;
    if (side.piece.rot !== rot && nudge(side, 0, 1)) return null;
    if (side.piece.x !== x && nudge(side, Math.sign(x - side.piece.x))) return null;
    const done = fall(side, rng);
    if (done) pos.plan = null;
    return done;
  }

  // Lets `dt` milliseconds pass. Returns what happened, for the banter.
  function tick(pos, dt, rng) {
    const events = [];
    const note = (who, done) => { if (done && done.rows) events.push({ who, ...done }); };
    // The clock is kept in whole milliseconds, which is all a save accepts.
    dt = Math.round(dt);
    pos.ms = Math.min(LENGTH, pos.ms + dt);
    pos.fall += dt;
    while (pos.fall >= gravity(pos.ms)) {
      pos.fall -= gravity(pos.ms);
      note('you', fall(pos.you, rng));
      const done = fall(pos.them, rng);
      if (done) pos.plan = null;
      note('them', done);
    }
    pos.think += dt;
    while (pos.think >= 210 && !pos.them.dead) {
      pos.think -= 210;
      note('them', act(pos, rng));
    }
    return events;
  }

  // '' while it is going, else how it ended for the player.
  function result(pos) {
    const { you, them } = pos;
    const ahead = you.score - them.score;
    const over = pos.ms >= LENGTH || (you.dead && them.dead) || (you.dead && ahead < 0) || (them.dead && ahead > 0);
    if (!over) return '';
    return ahead > 0 ? 'won' : ahead < 0 ? 'lost' : 'draw';
  }

  // A saved board that does not look right is refused.
  function normalize(raw) {
    const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
    const piece = (p) => p && whole(p.kind, SHAPES.length - 1) && Number.isInteger(p.heart) && p.heart >= -1 && p.heart < 6;
    const side = (s) => s && Array.isArray(s.board) && s.board.length === WIDE * TALL && s.board.every((c) => whole(c, HEART + SHAPES.length))
      && whole(s.score, 1e9) && whole(s.lines, 1e6) && piece(s.next) && piece(s.piece) && whole(s.piece.rot, 3)
      && whole(s.piece.x, WIDE - 1) && whole(s.piece.y, TALL - 1) && typeof s.dead === 'boolean';
    if (!raw || !side(raw.you) || !side(raw.them) || !whole(raw.ms, LENGTH)) return null;
    const pos = structuredClone({ you: raw.you, them: raw.them, ms: raw.ms, stamp: raw.stamp });
    return { ...pos, fall: 0, think: 0, plan: null };
  }

  const LINES = {
    yourClear: ['Hey! Who said you could do that?', 'Okay, that was... fine. Just fine.', 'Show-off.'],
    theirClear: ['Did you see that? Take notes, loser.', 'Another one! Keep up!', 'Too easy.'],
    yourDanger: ['Your tower is getting awfully tall, loser.', 'Timberrr!', 'Want me to close my eyes? Ha!'],
    theirDanger: ['Don\'t look at my side!', 'This is a strategy. Obviously.', 'Stop smirking!'],
    ahead: ['I am winning. As usual.', 'Look at that score gap. Embarrassing.', 'You may surrender whenever you like.'],
    behind: ['I am only warming up!', 'You are cheating. Somehow.', 'Enjoy it while it lasts.'],
  };
  const line = (mood, rng) => LINES[mood][pick(rng, LINES[mood].length)];
  const height = (side) => {
    const first = side.board.findIndex(Boolean);
    return first < 0 ? 0 : TALL - Math.floor(first / WIDE);
  };

  const api = { WIDE, TALL, LENGTH, HEART, SHAPES, start, cells, fits, nudge, fall, drop, plan, tick, result, normalize, line, height };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Stack = api;
})(this);
