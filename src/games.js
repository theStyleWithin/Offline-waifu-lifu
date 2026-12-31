// The mini games: their rules and the character's side of play. No file, window
// or network access. The player always moves first and plays up the board.
(function (root) {
  'use strict';

  const Stack = typeof require === 'function' && typeof module !== 'undefined' ? require('./stack') : root.Stack;

  const KINDS = [
    { id: 'chess', name: 'Chess', gold: 150, about: 'You play white.' },
    { id: 'checkers', name: 'Checkers', gold: 100, about: 'Jumps must be taken.' },
    { id: 'solitaire', name: 'Solitaire', gold: 80, about: 'Draw one, while they watch.' },
    { id: 'chinese', name: 'Chinese Checkers', gold: 100, about: 'Race your pegs to the far point.' },
    { id: 'stack', name: 'Waifu Stack-Off', gold: 120, about: 'Stack blocks against them for the high score.' },
  ];

  const pick = (list, rng) => list[Math.floor(rng() * list.length)];
  const onBoard = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  // ---- Chess. Upper case is the player's side. Square 0 is a8. ----

  const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const DIAGONAL = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const STRAIGHT = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const AROUND = [...DIAGONAL, ...STRAIGHT];
  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

  const isMine = (piece, white) => piece !== '' && (piece === piece.toUpperCase()) === white;

  function chessStart() {
    const back = 'rnbqkbnr';
    const board = [...back, ...'pppppppp', ...Array(32).fill(''), ...'PPPPPPPP', ...back.toUpperCase()];
    const pos = { board, white: true, castle: 'KQkq', passant: -1, quiet: 0, seen: [] };
    pos.seen.push(chessKey(pos));
    return pos;
  }

  const chessKey = (pos) => `${pos.board.map((p) => p || '.').join('')}${pos.white}${pos.castle}${pos.passant}`;

  function attacked(board, square, byWhite) {
    const r = square >> 3, c = square & 7;
    const is = (y, x, kinds) => {
      if (!onBoard(y, x)) return false;
      const p = board[y * 8 + x];
      return isMine(p, byWhite) && kinds.includes(p.toLowerCase());
    };
    const pawnRow = byWhite ? r + 1 : r - 1;
    if (is(pawnRow, c - 1, 'p') || is(pawnRow, c + 1, 'p')) return true;
    if (KNIGHT.some(([dy, dx]) => is(r + dy, c + dx, 'n'))) return true;
    if (AROUND.some(([dy, dx]) => is(r + dy, c + dx, 'k'))) return true;
    for (const [rays, kinds] of [[DIAGONAL, 'bq'], [STRAIGHT, 'rq']]) {
      for (const [dy, dx] of rays) {
        for (let y = r + dy, x = c + dx; onBoard(y, x); y += dy, x += dx) {
          if (!board[y * 8 + x]) continue;
          if (is(y, x, kinds)) return true;
          break;
        }
      }
    }
    return false;
  }

  const inCheck = (board, white) => attacked(board, board.indexOf(white ? 'K' : 'k'), !white);

  function pseudoMoves(pos) {
    const { board, white } = pos;
    const moves = [];
    const add = (from, to, extra) => moves.push({ from, to, ...extra });
    for (let from = 0; from < 64; from++) {
      const piece = board[from];
      if (!isMine(piece, white)) continue;
      const kind = piece.toLowerCase(), r = from >> 3, c = from & 7;
      const free = (y, x) => onBoard(y, x) && !isMine(board[y * 8 + x], white);
      if (kind === 'p') {
        const dy = white ? -1 : 1, y = r + dy;
        const pawn = (to) => {
          if (to >> 3 === 0 || to >> 3 === 7) for (const promo of 'qrbn') add(from, to, { promo });
          else add(from, to);
        };
        if (onBoard(y, c) && !board[y * 8 + c]) {
          pawn(y * 8 + c);
          if (r === (white ? 6 : 1) && !board[(y + dy) * 8 + c]) add(from, (y + dy) * 8 + c);
        }
        for (const x of [c - 1, c + 1]) {
          if (!onBoard(y, x)) continue;
          if (isMine(board[y * 8 + x], !white)) pawn(y * 8 + x);
          else if (y * 8 + x === pos.passant) add(from, y * 8 + x, { taken: r * 8 + x });
        }
      } else if (kind === 'n' || kind === 'k') {
        for (const [dy, dx] of kind === 'n' ? KNIGHT : AROUND) if (free(r + dy, c + dx)) add(from, (r + dy) * 8 + c + dx);
      } else {
        for (const [dy, dx] of kind === 'b' ? DIAGONAL : kind === 'r' ? STRAIGHT : AROUND) {
          for (let y = r + dy, x = c + dx; free(y, x); y += dy, x += dx) {
            add(from, y * 8 + x);
            if (board[y * 8 + x]) break;
          }
        }
      }
    }
    // Castling: the king may not leave, cross or land on an attacked square.
    const home = white ? 60 : 4;
    if (board[home] === (white ? 'K' : 'k') && !attacked(board, home, !white)) {
      const rook = white ? 'R' : 'r';
      if (pos.castle.includes(white ? 'K' : 'k') && board[home + 3] === rook && !board[home + 1] && !board[home + 2]
        && !attacked(board, home + 1, !white)) add(home, home + 2, { rook: [home + 3, home + 1] });
      if (pos.castle.includes(white ? 'Q' : 'q') && board[home - 4] === rook && !board[home - 1] && !board[home - 2] && !board[home - 3]
        && !attacked(board, home - 1, !white)) add(home, home - 2, { rook: [home - 4, home - 1] });
    }
    return moves;
  }

  function chessApply(pos, move) {
    const board = pos.board.slice();
    let piece = board[move.from];
    const pawn = piece.toLowerCase() === 'p';
    const taking = board[move.to] !== '' || move.taken !== undefined;
    board[move.from] = '';
    if (move.taken !== undefined) board[move.taken] = '';
    if (move.promo) piece = pos.white ? move.promo.toUpperCase() : move.promo;
    board[move.to] = piece;
    if (move.rook) { board[move.rook[1]] = board[move.rook[0]]; board[move.rook[0]] = ''; }
    let { castle } = pos;
    for (const [square, lost] of [[60, 'KQ'], [63, 'K'], [56, 'Q'], [4, 'kq'], [7, 'k'], [0, 'q']]) {
      if (move.from === square || move.to === square) castle = [...castle].filter((f) => !lost.includes(f)).join('');
    }
    return {
      board, white: !pos.white, castle,
      passant: pawn && Math.abs(move.to - move.from) === 16 ? (move.to + move.from) / 2 : -1,
      quiet: pawn || taking ? 0 : pos.quiet + 1,
      seen: pawn || taking ? [] : pos.seen,
    };
  }

  const chessMoves = (pos) => pseudoMoves(pos).filter((m) => !inCheck(chessApply(pos, m).board, pos.white));

  // How good the position is for the side to move.
  function chessScore(pos) {
    let score = 0;
    pos.board.forEach((p, i) => {
      if (!p) return;
      const kind = p.toLowerCase(), white = p !== kind;
      const r = i >> 3, c = i & 7;
      const centre = 6 - Math.abs(r - 3.5) - Math.abs(c - 3.5);
      let worth = VALUE[kind];
      if (kind === 'p') worth += (white ? 6 - r : r - 1) * 8 + centre * 2;
      else if (kind === 'n' || kind === 'b') worth += centre * 6;
      else if (kind === 'k') worth -= centre * 4;
      score += white === pos.white ? worth : -worth;
    });
    return score;
  }

  const captures = (pos, m) => (pos.board[m.to] ? VALUE[pos.board[m.to].toLowerCase()] + 1000 - VALUE[pos.board[m.from].toLowerCase()] / 10 : 0);

  function chessSearch(pos, depth, alpha, beta) {
    // Below the set depth only captures are followed, so trades are seen through.
    if (depth <= 0) {
      const stand = chessScore(pos);
      if (stand >= beta || depth <= -4) return stand;
      alpha = Math.max(alpha, stand);
    }
    let moves = pseudoMoves(pos);
    if (depth <= 0) moves = moves.filter((m) => pos.board[m.to]);
    moves.sort((a, b) => captures(pos, b) - captures(pos, a));
    let legal = false;
    for (const move of moves) {
      const next = chessApply(pos, move);
      if (inCheck(next.board, pos.white)) continue;
      legal = true;
      const score = -chessSearch(next, depth - 1, -beta, -alpha);
      if (score >= beta) return score;
      alpha = Math.max(alpha, score);
    }
    if (!legal && depth > 0) return inCheck(pos.board, pos.white) ? -100000 - depth : 0;
    return alpha;
  }

  function chessReply(pos, rng) {
    let best = null, top = -Infinity;
    for (const move of chessMoves(pos)) {
      // A little chance, so that no two games go the same way.
      const next = chessApply(pos, move);
      const repeats = next.seen.includes(chessKey(next)) ? 30 : 0;
      const score = -chessSearch(next, 2, -Infinity, Infinity) - repeats + rng() * 20;
      if (score > top) { top = score; best = move; }
    }
    return best;
  }

  // 'mate' and 'draw' are seen by the side about to move.
  function chessEnd(pos) {
    if (!chessMoves(pos).length) return inCheck(pos.board, pos.white) ? 'mate' : 'draw';
    const left = pos.board.filter((p) => p && p.toLowerCase() !== 'k');
    const bare = left.length === 0 || (left.length === 1 && 'bn'.includes(left[0].toLowerCase()));
    const thrice = pos.seen.filter((k) => k === chessKey(pos)).length >= 3;
    return bare || thrice || pos.quiet >= 100 ? 'draw' : '';
  }

  // ---- Checkers. 'r' is the player's side, 'b' the other; capitals are kings. ----

  function checkersStart() {
    const board = Array.from({ length: 64 }, (_, i) => {
      const r = i >> 3, c = i & 7;
      if ((r + c) % 2 === 0) return '';
      return r < 3 ? 'b' : r > 4 ? 'r' : '';
    });
    return { board, side: 'r', quiet: 0 };
  }

  const directions = (piece) => (piece === 'r' ? [[-1, -1], [-1, 1]] : piece === 'b' ? [[1, -1], [1, 1]] : DIAGONAL);
  const crowned = (piece, to) => (piece === 'r' && to >> 3 === 0) || (piece === 'b' && to >> 3 === 7);

  // Each move is the squares it lands on, and the pieces it takes on the way.
  function checkersMoves({ board, side }) {
    const jumps = [], steps = [];
    for (let from = 0; from < 64; from++) {
      const piece = board[from];
      if (piece.toLowerCase() !== side) continue;
      const hop = (at, path, taken) => {
        let went = false;
        for (const [dy, dx] of directions(piece)) {
          const y = (at >> 3) + dy, x = (at & 7) + dx;
          const to = (y + dy) * 8 + x + dx;
          if (!onBoard(y + dy, x + dx)) continue;
          const over = board[y * 8 + x];
          if (!over || over.toLowerCase() === side || taken.includes(y * 8 + x) || (board[to] && to !== from)) continue;
          went = true;
          // A piece that reaches the far row is crowned and stops there.
          if (crowned(piece, to)) jumps.push({ from, path: [...path, to], taken: [...taken, y * 8 + x] });
          else hop(to, [...path, to], [...taken, y * 8 + x]);
        }
        if (!went && path.length) jumps.push({ from, path, taken });
      };
      hop(from, [], []);
      for (const [dy, dx] of directions(piece)) {
        const y = (from >> 3) + dy, x = (from & 7) + dx;
        if (onBoard(y, x) && !board[y * 8 + x]) steps.push({ from, path: [y * 8 + x], taken: [] });
      }
    }
    return jumps.length ? jumps : steps;
  }

  function checkersApply(pos, move) {
    const board = pos.board.slice();
    let piece = board[move.from];
    const to = move.path[move.path.length - 1];
    const quiet = piece === piece.toUpperCase() && !move.taken.length ? pos.quiet + 1 : 0;
    board[move.from] = '';
    for (const square of move.taken) board[square] = '';
    if (crowned(piece, to)) piece = piece.toUpperCase();
    board[to] = piece;
    return { board, side: pos.side === 'r' ? 'b' : 'r', quiet };
  }

  function checkersScore({ board, side }) {
    let score = 0;
    board.forEach((p, i) => {
      if (!p) return;
      const r = i >> 3;
      const king = p === p.toUpperCase();
      const worth = king ? 180 : 100 + (p === 'r' ? 7 - r : r) * 4 + (r === (p === 'r' ? 7 : 0) ? 10 : 0);
      score += p.toLowerCase() === side ? worth : -worth;
    });
    return score;
  }

  function checkersSearch(pos, depth, alpha, beta) {
    const moves = checkersMoves(pos);
    if (!moves.length) return -100000 - depth;
    // Never stop in the middle of an exchange.
    if (depth <= 0 && (!moves[0].taken.length || depth <= -6)) return checkersScore(pos);
    for (const move of moves) {
      const score = -checkersSearch(checkersApply(pos, move), depth - 1, -beta, -alpha);
      if (score >= beta) return score;
      alpha = Math.max(alpha, score);
    }
    return alpha;
  }

  function checkersReply(pos, rng) {
    let best = null, top = -Infinity;
    for (const move of checkersMoves(pos)) {
      const score = -checkersSearch(checkersApply(pos, move), 4, -Infinity, Infinity) + rng() * 8;
      if (score > top) { top = score; best = move; }
    }
    return best;
  }

  const checkersEnd = (pos) => (!checkersMoves(pos).length ? 'mate' : pos.quiet >= 80 ? 'draw' : '');

  // ---- Chinese checkers: a six-pointed star of 121 holes, ten pegs a side. ----

  // Holes in cube coordinates. z is the row, from -8 at the top to 8.
  const HOLES = [];
  for (let z = -8; z <= 8; z++) {
    for (let x = -8; x <= 8; x++) {
      const y = -x - z;
      if ((x <= 4 && y <= 4 && z <= 4) || (x >= -4 && y >= -4 && z >= -4)) HOLES.push({ x, y, z });
    }
  }
  const indexAt = new Map(HOLES.map((h, i) => [`${h.x},${h.z}`, i]));
  const TURNS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  const NEAR = HOLES.map((h) => TURNS.map(([dx, dz]) => [indexAt.get(`${h.x + dx},${h.z + dz}`), indexAt.get(`${h.x + 2 * dx},${h.z + 2 * dz}`)]));
  const POINT = {
    r: HOLES.map((h, i) => (h.z <= -5 ? i : -1)).filter((i) => i >= 0),
    b: HOLES.map((h, i) => (h.z >= 5 ? i : -1)).filter((i) => i >= 0),
  };
  const apart = (a, b) => (Math.abs(HOLES[a].x - HOLES[b].x) + Math.abs(HOLES[a].y - HOLES[b].y) + Math.abs(HOLES[a].z - HOLES[b].z)) / 2;

  function chineseStart() {
    const board = HOLES.map((h) => (h.z >= 5 ? 'r' : h.z <= -5 ? 'b' : ''));
    return { board, side: 'r', turns: 0, last: [] };
  }

  // Where one peg can go: one step, or any chain of hops.
  function reach(board, from) {
    const found = new Set();
    for (const [next] of NEAR[from]) if (next !== undefined && !board[next]) found.add(next);
    const queue = [from];
    const hopped = new Set(queue);
    while (queue.length) {
      for (const [over, to] of NEAR[queue.pop()]) {
        if (to === undefined || over === from || !board[over] || (board[to] && to !== from) || hopped.has(to)) continue;
        hopped.add(to);
        queue.push(to);
        if (to !== from) found.add(to);
      }
    }
    return [...found];
  }

  const chineseMoves = ({ board, side }) => board.flatMap((p, from) => (p === side ? reach(board, from).map((to) => ({ from, to })) : []));

  // How far one side still has to go. Stragglers count for more, so none are left.
  function toGo(board, side) {
    const target = POINT[side];
    const tip = side === 'r' ? indexAt.get('4,-8') : indexAt.get('-4,8');
    const open = target.filter((h) => board[h] !== side);
    let total = 0;
    board.forEach((p, i) => {
      if (p !== side) return;
      if (target.includes(i)) total += apart(i, tip) * 0.5;
      else {
        const far = Math.min(...open.map((h) => apart(i, h)));
        total += far + far * far * 0.15 + 4;
      }
    });
    return total;
  }

  function chineseReply(pos, rng) {
    let best = null, top = -Infinity;
    const before = toGo(pos.board, pos.side);
    for (const move of chineseMoves(pos)) {
      const board = pos.board.slice();
      board[move.to] = board[move.from];
      board[move.from] = '';
      // Do not just take the last move back.
      const back = pos.last.includes(`${move.to}-${move.from}`) ? 6 : 0;
      const score = before - toGo(board, pos.side) - back + rng() * 1.5;
      if (score > top) { top = score; best = move; }
    }
    return best;
  }

  function chineseApply(pos, move) {
    const board = pos.board.slice();
    board[move.to] = board[move.from];
    board[move.from] = '';
    return { board, side: pos.side === 'r' ? 'b' : 'r', turns: pos.turns + 1, last: [...pos.last, `${move.from}-${move.to}`].slice(-8) };
  }

  // Won when the far point is full and holds at least one of your own, so that a
  // peg left behind by the other side cannot block the game for ever.
  const filled = (board, side) => POINT[side].every((h) => board[h]) && POINT[side].some((h) => board[h] === side);

  // ---- Solitaire (Klondike, drawing one). A card is 0 to 51: suit * 13 + rank. ----

  const suitOf = (card) => Math.floor(card / 13);
  const rankOf = (card) => card % 13;
  const redSuit = (card) => suitOf(card) === 1 || suitOf(card) === 2;

  function solitaireStart(rng) {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const columns = Array.from({ length: 7 }, (_, i) => ({ down: deck.splice(0, i), up: deck.splice(0, 1) }));
    return { stock: deck, waste: [], home: [[], [], [], []], columns };
  }

  // Applies a move to a copy, or returns null when it is against the rules.
  function solitaireMove(pos, move) {
    const next = structuredClone(pos);
    if (move.draw) {
      if (next.stock.length) next.waste.push(next.stock.pop());
      else if (next.waste.length) next.stock = next.waste.splice(0).reverse();
      else return null;
      return next;
    }
    const from = move.from || {}, to = move.to || {};
    let source, cards;
    if (from.pile === 'waste') source = next.waste;
    else if (from.pile === 'home') source = next.home[from.i];
    else if (from.pile === 'column') source = next.columns[from.i]?.up;
    if (!source || !source.length) return null;
    const count = from.pile === 'column' && Number.isInteger(from.count) ? from.count : 1;
    if (count < 1 || count > source.length) return null;
    cards = source.slice(-count);
    const card = cards[0];
    if (to.pile === 'home') {
      const pile = next.home[suitOf(card)];
      if (count !== 1 || from.pile === 'home' || rankOf(card) !== pile.length) return null;
      source.pop();
      pile.push(card);
    } else if (to.pile === 'column') {
      const column = next.columns[to.i];
      if (!column || (from.pile === 'column' && from.i === to.i)) return null;
      const under = column.up[column.up.length - 1];
      const fits = under === undefined ? !column.down.length && rankOf(card) === 12
        : redSuit(under) !== redSuit(card) && rankOf(under) === rankOf(card) + 1;
      if (!fits) return null;
      source.splice(source.length - count, count);
      column.up.push(...cards);
    } else return null;
    for (const column of next.columns) if (!column.up.length && column.down.length) column.up.push(column.down.pop());
    return next;
  }

  // With nothing left face down the game can always be finished.
  const solitaireWon = (pos) => pos.columns.every((c) => !c.down.length);

  // ---- One match of any of them. ----

  function start(kind, rng) {
    if (kind === 'chess') return { kind, pos: chessStart(), over: '', last: [] };
    if (kind === 'checkers') return { kind, pos: checkersStart(), over: '', last: [] };
    if (kind === 'chinese') return { kind, pos: chineseStart(), over: '', last: [] };
    if (kind === 'solitaire') return { kind, pos: solitaireStart(rng), over: '', last: [] };
    if (kind === 'stack') return { kind, pos: Stack.start(rng), over: '', last: [] };
    throw new Error('No such game.');
  }

  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const refuse = () => { throw new Error('That move is not allowed.'); };

  // The player's move and, unless it ends the game, the character's answer.
  // Sets `over` to 'won', 'lost' or 'draw', as the player sees it.
  function play(match, move, rng) {
    if (match.over) throw new Error('That game is over.');
    const next = { ...match, last: [] };
    if (match.kind === 'stack') {
      // It is played out on screen; this takes the finished boards.
      const pos = Stack.normalize(move.pos);
      next.over = (pos && pos.stamp === match.pos.stamp && Stack.result(pos)) || refuse();
      next.pos = pos;
    } else if (match.kind === 'solitaire') {
      next.pos = solitaireMove(match.pos, move) || refuse();
      if (solitaireWon(next.pos)) next.over = 'won';
    } else if (match.kind === 'chess') {
      const mine = chessMoves(match.pos).find((m) => m.from === move.from && m.to === move.to && (!m.promo || m.promo === (move.promo || 'q'))) || refuse();
      let pos = chessApply(match.pos, mine);
      pos.seen = [...pos.seen, chessKey(pos)];
      let end = chessEnd(pos);
      if (end) next.over = end === 'mate' ? 'won' : 'draw';
      else {
        const reply = chessReply(pos, rng);
        pos = chessApply(pos, reply);
        pos.seen = [...pos.seen, chessKey(pos)];
        next.last = [reply.from, reply.to];
        end = chessEnd(pos);
        if (end) next.over = end === 'mate' ? 'lost' : 'draw';
      }
      next.pos = pos;
    } else if (match.kind === 'checkers') {
      const mine = checkersMoves(match.pos).find((m) => m.from === move.from && same(m.path, move.path || [])) || refuse();
      let pos = checkersApply(match.pos, mine);
      let end = checkersEnd(pos);
      if (end) next.over = end === 'mate' ? 'won' : 'draw';
      else {
        const reply = checkersReply(pos, rng);
        pos = checkersApply(pos, reply);
        next.last = [reply.from, ...reply.path];
        end = checkersEnd(pos);
        if (end) next.over = end === 'mate' ? 'lost' : 'draw';
      }
      next.pos = pos;
    } else {
      const mine = chineseMoves(match.pos).find((m) => m.from === move.from && m.to === move.to) || refuse();
      let pos = chineseApply(match.pos, mine);
      if (filled(pos.board, 'r')) next.over = 'won';
      else {
        const reply = chineseReply(pos, rng);
        if (reply) {
          pos = chineseApply(pos, reply);
          next.last = [reply.from, reply.to];
        } else pos.side = 'r';
        if (filled(pos.board, 'b')) next.over = 'lost';
        else if (!chineseMoves(pos).length || pos.turns >= 600) next.over = 'draw';
      }
      next.pos = pos;
    }
    return next;
  }

  // A saved match that does not look right is dropped rather than repaired.
  function normalize(raw, rng = Math.random) {
    if (!raw || !KINDS.some((k) => k.id === raw.kind) || !raw.pos) return null;
    const { kind, pos } = raw;
    if (kind === 'stack') {
      const boards = Stack.normalize(pos);
      return boards && { kind, pos: boards, over: ['won', 'lost', 'draw'].includes(raw.over) ? raw.over : '', last: [] };
    }
    const board = (size, pieces) => Array.isArray(pos.board) && pos.board.length === size && pos.board.every((p) => pieces.includes(p));
    const cards = (list) => Array.isArray(list) && list.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
    let good = false;
    if (kind === 'chess') {
      good = board(64, ['', ...'pnbrqkPNBRQK']) && pos.board.filter((p) => p === 'K').length === 1
        && pos.board.filter((p) => p === 'k').length === 1 && typeof pos.castle === 'string'
        && Array.isArray(pos.seen) && Number.isInteger(pos.passant) && Number.isInteger(pos.quiet);
    } else if (kind === 'checkers') good = board(64, ['', 'r', 'R', 'b', 'B']) && Number.isInteger(pos.quiet);
    else if (kind === 'chinese') good = board(HOLES.length, ['', 'r', 'b']) && Array.isArray(pos.last) && Number.isInteger(pos.turns);
    else {
      good = Array.isArray(pos.home) && pos.home.length === 4 && Array.isArray(pos.columns) && pos.columns.length === 7
        && [pos.stock, pos.waste, ...pos.home, ...pos.columns.flatMap((c) => [c && c.down, c && c.up])].every(cards);
    }
    if (!good) return null;
    const over = ['won', 'lost', 'draw'].includes(raw.over) ? raw.over : '';
    const last = Array.isArray(raw.last) ? raw.last.filter(Number.isInteger) : [];
    return { ...start(kind, rng), pos: structuredClone(pos), over, last };
  }

  // What the character says. `lost` is what they say when the player loses.
  const LINES = {
    start: [
      'You want to play me? Bold.', 'Fine, one game. Try to keep up.', 'I hope you practised. You will need it.',
      'Ooh, this one! I never lose this one.',
    ],
    lost: [
      'I win! You are such a loser!', 'Ha! Loser! Did you even try?', 'Too easy. What a loser.',
      'Say it with me: "I am a loser." Good job!', 'You lose, loser! I want that in writing.',
    ],
    won: [
      'Hmph. You got lucky. Here, take your stupid gold.', 'I LET you win. Obviously. Take it and stop smiling.',
      'No fair! Ugh, fine, a deal is a deal.', 'Whatever. It is only gold. I wasn\'t even looking.',
      'You cheated. You must have. ...Here.',
    ],
    draw: ['A draw? That means I almost beat you.', 'Nobody wins. Rematch, right now.'],
    quit: ['Giving up? Loser!', 'Running away already? Total loser.'],
  };
  const line = (mood, rng) => pick(LINES[mood], rng);

  const api = { KINDS, HOLES, start, play, normalize, line, chessMoves, chessStart, checkersMoves, checkersStart, chineseMoves, chineseStart, chineseReply, chineseApply, filled, solitaireMove, suitOf, rankOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Games = api;
})(this);
