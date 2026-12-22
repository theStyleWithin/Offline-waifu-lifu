/* global state, Core, Games, act, el, button, tile, bar, cardById, render, artClass */
'use strict';

// Who was picked to play, and the squares clicked so far.
const gamesUi = { with: '', picked: [], promo: 'q' };

const GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const PIECES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const FILES = 'abcdefgh';
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
const squareName = (i) => `${FILES[i & 7]}${8 - (i >> 3)}`;

const gameMove = (move) => { gamesUi.picked = []; act('gameMove', { move }); };

// An 8 by 8 board; `content` says what stands on a square.
function squares(match, content, targets, onClick) {
  return el('div', { className: `mg-board ${match.kind}` }, ...match.pos.board.map((piece, i) => {
    const [label, node] = content(piece);
    const dark = ((i >> 3) + (i & 7)) % 2 === 1;
    const classes = ['square', dark ? 'dark' : 'light', gamesUi.picked.includes(i) && 'chosen',
      targets.has(i) && 'can', match.last.includes(i) && 'moved'].filter(Boolean).join(' ');
    const square = el('button', { type: 'button', className: classes, ariaLabel: `${squareName(i)} ${label}`.trim(), onclick: () => onClick(i) }, node);
    square.disabled = Boolean(match.over);
    return square;
  }));
}

function chessBoard(match) {
  const moves = match.over ? [] : Games.chessMoves(match.pos);
  const [from] = gamesUi.picked;
  const targets = new Set(moves.filter((m) => m.from === from).map((m) => m.to));
  const board = squares(match, (p) => (p ? [`${p === p.toUpperCase() ? 'white' : 'black'} ${PIECES[p.toLowerCase()]}`,
    // U+FE0E keeps the pawn from being drawn as an emoji.
    el('span', { className: p === p.toUpperCase() ? 'white' : 'black', textContent: `${GLYPHS[p.toLowerCase()]}\uFE0E` })]
    : ['', '']), targets, (i) => {
    if (targets.has(i)) return gameMove({ from, to: i, promo: gamesUi.promo });
    gamesUi.picked = moves.some((m) => m.from === i) ? [i] : [];
    render();
  });
  const promo = el('select', { ariaLabel: 'A pawn that crosses becomes' },
    ...['q', 'r', 'b', 'n'].map((p) => el('option', { value: p, textContent: PIECES[p] })));
  promo.value = gamesUi.promo;
  promo.onchange = () => { gamesUi.promo = promo.value; };
  return [board, el('label', { className: 'filters' }, 'A pawn that crosses becomes a', promo)];
}

function checkersBoard(match) {
  const moves = match.over ? [] : Games.checkersMoves(match.pos);
  const [from, ...path] = gamesUi.picked;
  const open = moves.filter((m) => m.from === from && path.every((s, i) => m.path[i] === s));
  const targets = new Set(open.map((m) => m.path[path.length]));
  const board = squares(match, (p) => (p ? [`${p.toLowerCase() === 'r' ? 'your' : 'their'} ${p === p.toUpperCase() ? 'king' : 'piece'}`,
    el('span', { className: `man ${p.toLowerCase() === 'r' ? 'white' : 'black'}`, textContent: p === p.toUpperCase() ? '★' : '' })]
    : ['', '']), targets, (i) => {
    if (targets.has(i)) {
      const so = [...path, i];
      // A double jump is clicked one landing at a time.
      const done = open.find((m) => m.path.length === so.length && so.every((s, n) => m.path[n] === s));
      if (done) return gameMove({ from, path: so });
      gamesUi.picked = [from, ...so];
    } else gamesUi.picked = moves.some((m) => m.from === i) ? [i] : [];
    render();
  });
  return [board];
}

function starBoard(match) {
  const moves = match.over ? [] : Games.chineseMoves(match.pos);
  const [from] = gamesUi.picked;
  const targets = new Set(moves.filter((m) => m.from === from).map((m) => m.to));
  return [el('div', { className: 'star' }, ...Games.HOLES.map((h, i) => {
    const peg = match.pos.board[i];
    const classes = ['hole', peg === 'r' && 'white', peg === 'b' && 'black', h.z >= 5 && 'home', h.z <= -5 && 'goal',
      from === i && 'chosen', targets.has(i) && 'can', match.last.includes(i) && 'moved'].filter(Boolean).join(' ');
    const hole = el('button', { type: 'button', className: classes,
      ariaLabel: `hole ${i + 1}${peg ? (peg === 'r' ? ' your peg' : ' their peg') : ''}`,
      onclick: () => {
        if (targets.has(i)) return gameMove({ from, to: i });
        gamesUi.picked = moves.some((m) => m.from === i) ? [i] : [];
        render();
      } });
    // Rows are 17 high and pegs sit half a step apart across.
    hole.style.left = `${((h.x - h.y + 12) / 26) * 100}%`;
    hole.style.top = `${((h.z + 8) / 17) * 100}%`;
    hole.disabled = Boolean(match.over);
    return hole;
  }))];
}

function solitaireTable(match) {
  const { pos } = match;
  const [picked] = gamesUi.picked;
  const is = (from) => picked && picked.pile === from.pile && picked.i === from.i && (picked.count || 1) === (from.count || 1);
  const click = (from, to) => () => {
    if (picked && to && Games.solitaireMove(pos, { from: picked, to })) return gameMove({ from: picked, to });
    gamesUi.picked = from && !is(from) ? [from] : [];
    render();
  };
  const face = (card, from, to) => {
    const red = Games.suitOf(card) === 1 || Games.suitOf(card) === 2;
    const node = button(`${RANKS[Games.rankOf(card)]}${SUITS[Games.suitOf(card)]}`, click(from, to),
      `pc ${red ? 'red' : ''} ${from && is(from) ? 'chosen' : ''}`);
    node.ondblclick = () => {
      const move = { from, to: { pile: 'home' } };
      if (from && Games.solitaireMove(pos, move)) gameMove(move);
    };
    return node;
  };
  const gap = (label, to) => button('', click(null, to), 'pc gap');
  const named = (node, label) => { node.ariaLabel = label; return node; };
  const stock = named(button(pos.stock.length ? String(pos.stock.length) : '↻', () => gameMove({ draw: true }), 'pc back'), 'Draw a card');
  const waste = pos.waste.length ? face(pos.waste[pos.waste.length - 1], { pile: 'waste' }) : named(gap(), 'No card drawn');
  const home = pos.home.map((pile, i) => (pile.length ? face(pile[pile.length - 1], { pile: 'home', i }, { pile: 'home' })
    : named(el('button', { type: 'button', className: 'pc gap', textContent: SUITS[i], onclick: click(null, { pile: 'home' }) }), `Foundation ${SUITS[i]}`)));
  const columns = pos.columns.map((column, i) => el('div', { className: 'column' },
    ...column.down.map(() => el('span', { className: 'pc back' })),
    ...column.up.map((card, n) => face(card, { pile: 'column', i, count: column.up.length - n }, { pile: 'column', i })),
    column.up.length ? null : named(gap('', { pile: 'column', i }), `Empty column ${i + 1}`)));
  const table = el('div', { className: 'solitaire' }, el('div', { className: 'top' }, stock, waste, el('span'), ...home),
    el('div', { className: 'columns' }, ...columns));
  if (match.over) for (const node of table.querySelectorAll('button')) node.disabled = true;
  return [table, el('p', { className: 'hint', textContent: 'Click a card, then where it goes. Double-click sends it to its foundation. You win once every card is face up.' })];
}

const BOARDS = { chess: chessBoard, checkers: checkersBoard, chinese: starBoard, solitaire: solitaireTable };

function opponent(ch) {
  const card = cardById(ch.cardId);
  return el('div', { className: `opponent ${artClass(card.art)}`.trim() },
    el('img', { src: `art://card/${card.art}`, alt: card.name }),
    el('strong', { textContent: card.name }),
    bar(`Affection ${ch.bond}/${Core.MAX_BOND}`, ch.bond, Core.MAX_BOND));
}

function gamesView() {
  const { match } = state;
  if (match) {
    const ch = state.characters.find((c) => c.id === match.characterId);
    const kind = Games.KINDS.find((k) => k.id === match.kind);
    const verdict = { won: `You won ${kind.gold} gold.`, lost: 'You lost.', draw: 'A draw.' }[match.over];
    return [el('h2', { textContent: kind.name }),
      el('div', { className: 'mg' },
        el('div', { className: 'mg-side' }, opponent(ch), el('blockquote', { textContent: match.line }),
          verdict ? el('strong', { className: 'verdict', textContent: verdict }) : null,
          ...(match.over
            ? [button('Play again', () => act('gameStart', { kind: match.kind, characterId: ch.id }), 'primary'),
              button('Back to games', () => act('gameLeave'))]
            : [button('Give up', () => { if (confirm('Give up this game?')) act('gameResign'); })])),
        el('div', { className: 'mg-table' }, ...BOARDS[match.kind](match)))];
  }
  const owned = Core.collection(state, { sort: 'bond' });
  const out = [el('h2', { textContent: 'Games' })];
  if (!owned.length) return [...out, el('p', { textContent: 'Keep a character first, then they can play with you.' })];
  const chosen = owned.find((c) => c.id === gamesUi.with);
  if (chosen) {
    out.push(el('p', { textContent: `What will you play with ${chosen.card.name}?` }),
      el('div', { className: 'menu-games' }, ...Games.KINDS.map((k) => {
        const node = button(k.name, () => { gamesUi.picked = []; act('gameStart', { kind: k.id, characterId: chosen.id }); }, 'primary');
        return el('div', { className: 'item' }, node, el('small', { textContent: `${k.about} Win: ${k.gold} gold.` }));
      })));
  } else out.push(el('p', { textContent: 'Pick who to play with. Playing raises their affection.' }));
  out.push(el('div', { className: 'grid' }, ...owned.map((c) => tile(c.card, `${c.card.name} #${c.serial}`,
    el('small', { textContent: `Affection ${c.bond}/${Core.MAX_BOND}` }),
    button(c.id === gamesUi.with ? 'Picked' : `Pick ${c.card.name}`, () => { gamesUi.with = c.id; render(); document.querySelector('main').scrollTop = 0; },
      c.id === gamesUi.with ? 'primary' : '')))));
  return out;
}
