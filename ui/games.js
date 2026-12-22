/* global state, Core, Games, act, el, button, tile, bar, cardById, render, artClass, dragSource, dropZone, stackTable, stackStop, stackSync, pauseStack */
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

// Lets a piece be dragged to any of `ends`. The board is marked where it stands:
// drawing it again would drop what is being dragged.
function dragPiece(node, key, ends, picture) {
  dragSource(node, { kind: 'piece', from: key, ends }, picture || node);
  node.addEventListener('dragstart', () => {
    const board = node.closest('.mg-table');
    for (const other of board.querySelectorAll('.can, .chosen')) other.classList.remove('can', 'chosen');
    node.classList.add('chosen');
    for (const end of ends) board.querySelector(`[data-key="${end}"]`)?.classList.add('can');
  });
}

const dropPiece = (node, key, dropped) => dropZone(node, (what) => what.kind === 'piece' && what.ends.includes(key), dropped);

// An 8 by 8 board; `content` says what stands on a square.
// `drag` is where a piece can be dragged, and what a drop there does.
function squares(match, content, targets, onClick, drag) {
  return el('div', { className: `mg-board ${match.kind}` }, ...match.pos.board.map((piece, i) => {
    const [label, node] = content(piece);
    const dark = ((i >> 3) + (i & 7)) % 2 === 1;
    const classes = ['square', dark ? 'dark' : 'light', gamesUi.picked.includes(i) && 'chosen',
      targets.has(i) && 'can', match.last.includes(i) && 'moved'].filter(Boolean).join(' ');
    const square = el('button', { type: 'button', className: classes, ariaLabel: `${squareName(i)} ${label}`.trim(), onclick: () => onClick(i) }, node);
    square.disabled = Boolean(match.over);
    square.dataset.key = `s${i}`;
    const ends = drag.ends(i);
    if (ends.length) dragPiece(square, `s${i}`, ends.map((e) => `s${e}`), square.firstChild);
    dropPiece(square, `s${i}`, (what) => drag.drop(Number(what.from.slice(1)), i));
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
  }, {
    ends: (i) => moves.filter((m) => m.from === i).map((m) => m.to),
    drop: (start, to) => gameMove({ from: start, to, promo: gamesUi.promo }),
  });
  const promo = el('select', { ariaLabel: 'A pawn that crosses becomes' },
    ...['q', 'r', 'b', 'n'].map((p) => el('option', { value: p, textContent: PIECES[p] })));
  promo.value = gamesUi.promo;
  promo.onchange = () => { gamesUi.promo = promo.value; };
  return [board, el('label', { className: 'filters' }, 'A pawn that crosses becomes a', promo)];
}

// A landing on the way is remembered; the end of a chain makes the move.
function land(open, path, from, to) {
  const so = [...path, to];
  const done = open.find((m) => m.path.length === so.length && so.every((s, n) => m.path[n] === s))
    || (!open.some((m) => m.path[path.length] === to) && open.find((m) => m.path[m.path.length - 1] === to));
  if (done) return gameMove({ from, path: done.path });
  gamesUi.picked = [from, ...so];
  return render();
}

function checkersBoard(match) {
  const moves = match.over ? [] : Games.checkersMoves(match.pos);
  const [from, ...path] = gamesUi.picked;
  const open = moves.filter((m) => m.from === from && path.every((s, i) => m.path[i] === s));
  // A jump chain can be finished in one go as well as landing by landing.
  const targets = new Set(open.flatMap((m) => [m.path[path.length], m.path[m.path.length - 1]]));
  const board = squares(match, (p) => (p ? [`${p.toLowerCase() === 'r' ? 'your' : 'their'} ${p === p.toUpperCase() ? 'king' : 'piece'}`,
    el('span', { className: `man ${p.toLowerCase() === 'r' ? 'white' : 'black'}`, textContent: p === p.toUpperCase() ? '★' : '' })]
    : ['', '']), targets, (i) => {
    if (targets.has(i)) return land(open, path, from, i);
    gamesUi.picked = moves.some((m) => m.from === i) ? [i] : [];
    render();
  }, {
    ends: (i) => (i === from ? [...targets]
      : moves.filter((m) => m.from === i).flatMap((m) => [m.path[0], m.path[m.path.length - 1]])),
    drop: (start, to) => (start === from ? land(open, path, start, to) : land(moves.filter((m) => m.from === start), [], start, to)),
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
    hole.dataset.key = `h${i}`;
    const ends = moves.filter((m) => m.from === i).map((m) => `h${m.to}`);
    if (ends.length) dragPiece(hole, `h${i}`, ends);
    dropPiece(hole, `h${i}`, (what) => gameMove({ from: Number(what.from.slice(1)), to: i }));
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
  const pileKey = (p) => `p-${p.pile}-${p.i ?? 0}-${p.count || 1}`;
  const froms = [{ pile: 'waste' }, ...pos.home.map((_, i) => ({ pile: 'home', i })),
    ...pos.columns.flatMap((c, i) => c.up.map((_, n) => ({ pile: 'column', i, count: n + 1 })))];
  const places = [{ pile: 'home' }, ...pos.columns.map((_, i) => ({ pile: 'column', i }))];
  const placeKey = (to) => `${to.pile}${to.i ?? ''}`;
  const takes = (node, to) => {
    dropZone(node, (what) => what.kind === 'piece' && what.ends.includes(placeKey(to)),
      (what) => gameMove({ from: froms.find((f) => pileKey(f) === what.from), to }));
  };
  // Cards are marked where they stand; where they can go is found by the rules.
  const lift = (node, from) => {
    node.dataset.key = pileKey(from);
    const ends = places.filter((to) => Games.solitaireMove(pos, { from, to })).map(placeKey);
    if (ends.length) dragPiece(node, pileKey(from), ends);
  };
  const face = (card, from, to) => {
    const red = Games.suitOf(card) === 1 || Games.suitOf(card) === 2;
    const node = button(`${RANKS[Games.rankOf(card)]}${SUITS[Games.suitOf(card)]}`, click(from, to),
      `pc ${red ? 'red' : ''} ${from && is(from) ? 'chosen' : ''}`);
    node.ondblclick = () => {
      const move = { from, to: { pile: 'home' } };
      if (from && Games.solitaireMove(pos, move)) gameMove(move);
    };
    if (from) lift(node, from);
    if (to) takes(node, to);
    return node;
  };
  const gap = (label, to) => {
    const node = button('', click(null, to), 'pc gap');
    if (to) takes(node, to);
    return node;
  };
  const named = (node, label) => { node.ariaLabel = label; return node; };
  const stock = named(button(pos.stock.length ? String(pos.stock.length) : '↻', () => gameMove({ draw: true }), 'pc back'), 'Draw a card');
  stock.dataset.key = 'stock';
  const waste = pos.waste.length ? face(pos.waste[pos.waste.length - 1], { pile: 'waste' }) : named(gap(), 'No card drawn');
  const home = pos.home.map((pile, i) => (pile.length ? face(pile[pile.length - 1], { pile: 'home', i }, { pile: 'home' })
    : named(Object.assign(gap('', { pile: 'home' }), { textContent: SUITS[i] }), `Foundation ${SUITS[i]}`)));
  const columns = pos.columns.map((column, i) => el('div', { className: 'column' },
    ...column.down.map(() => el('span', { className: 'pc back' })),
    ...column.up.map((card, n) => face(card, { pile: 'column', i, count: column.up.length - n }, { pile: 'column', i })),
    column.up.length ? null : named(gap('', { pile: 'column', i }), `Empty column ${i + 1}`)));
  const table = el('div', { className: 'solitaire' }, el('div', { className: 'top' }, stock, waste, el('span'), ...home),
    el('div', { className: 'columns' }, ...columns));
  if (match.over) for (const node of table.querySelectorAll('button')) { node.disabled = true; node.draggable = false; }
  return [table, el('p', { className: 'hint', textContent: 'Drag a card, or click it and then where it goes. Double-click sends it to its foundation. You win once every card is face up.' })];
}

const BOARDS = { chess: chessBoard, checkers: checkersBoard, chinese: starBoard, solitaire: solitaireTable };

function opponent(ch) {
  const card = cardById(ch.cardId);
  return el('div', { className: `opponent ${artClass(card.art)}`.trim() },
    el('img', { src: `art://card/${card.art}`, alt: card.name }),
    el('strong', { textContent: card.name }),
    bar(`Affection ${ch.bond}/${Core.MAX_BOND}`, ch.bond, Core.MAX_BOND));
}

// Leaves the game. Anything not saved is lost, so that is asked about first.
function exitButton(match) {
  const node = button('Exit', async () => {
    if (match.kind === 'stack') { pauseStack(true); await stackSync(); }
    const kept = state.saved.find((m) => m.kind === match.kind && m.characterId === match.characterId);
    if (!node.dataset.sure && (!kept || JSON.stringify(kept.pos) !== JSON.stringify(state.match.pos))) {
      node.dataset.sure = 'yes';
      node.textContent = 'Exit without saving?';
      return null;
    }
    gamesUi.picked = [];
    // The board on screen is let go, so what was not saved is not kept.
    if (match.kind === 'stack') await stackStop();
    return act('gameExit');
  });
  node.dataset.key = 'exit';
  node.addEventListener('blur', () => { delete node.dataset.sure; node.textContent = 'Exit'; });
  return node;
}

// Asked twice in the page itself: a controller cannot answer a pop-up.
function giveUp() {
  const node = button('Give up', () => {
    if (node.dataset.sure) return act('gameResign');
    node.dataset.sure = 'yes';
    node.textContent = 'Really give up?';
    return null;
  });
  node.dataset.key = 'give-up';
  node.addEventListener('blur', () => { delete node.dataset.sure; node.textContent = 'Give up'; });
  return node;
}

function gamesView() {
  const { match } = state;
  if (match) {
    const ch = state.characters.find((c) => c.id === match.characterId);
    const kind = Games.KINDS.find((k) => k.id === match.kind);
    const verdict = { won: `You won ${kind.gold} gold.`, lost: 'You lost.', draw: 'A draw.' }[match.over];
    const quote = el('blockquote', { textContent: match.line });
    const stacking = match.kind === 'stack';
    // Falling blocks stop, and are written down, before they are saved.
    const save = async () => { if (stacking) { pauseStack(true); await stackSync(); } act('gameSave'); };
    return [el('h2', { textContent: kind.name }),
      el('div', { className: 'mg' },
        el('div', { className: 'mg-side' }, opponent(ch), quote,
          verdict ? el('strong', { className: 'verdict', textContent: verdict }) : null,
          ...(match.over
            ? [button('Play again', () => act('gameStart', { kind: match.kind, characterId: ch.id }), 'primary'),
              button('Back to games', () => act('gameLeave'))]
            : [button('Save', save, 'primary'), exitButton(match), giveUp()])),
        el('div', { className: 'mg-table' }, ...(stacking ? stackTable(match, quote) : BOARDS[match.kind](match)),
          el('p', { className: 'hint', textContent: stacking
            ? 'Mouse: move to steer, click to drop, right-click or wheel to turn. Keyboard: arrows (up turns), Space drops, P pauses. Controller: direction pad, A turns, X drops, B pauses. Clear rows with hearts for more points.'
            : `Mouse: click or drag, right-click to put down. Keyboard: arrows, Enter, Esc${match.kind === 'solitaire' ? ', D to draw, F to foundation' : ''}. Controller (stays on this screen until you exit or finish): direction pad, A, B${match.kind === 'solitaire' ? ', X to draw, Y to foundation' : ''}.` })))];
  }
  const owned = Core.collection(state, { sort: 'bond' });
  const out = [el('h2', { textContent: 'Games' })];
  if (!owned.length) return [...out, el('p', { textContent: 'Keep a character first, then they can play with you.' })];
  const resume = (kind, characterId) => () => { gamesUi.picked = []; act('gameResume', { kind, characterId }); };
  if (state.saved.length) {
    out.push(el('h3', { textContent: 'Saved games' }), el('div', { className: 'filters' }, ...state.saved.map((m) => {
      const who = owned.find((c) => c.id === m.characterId);
      return button(`Continue ${Games.KINDS.find((k) => k.id === m.kind).name} with ${who.card.name} #${who.serial}`, resume(m.kind, m.characterId));
    })));
  }
  const chosen = owned.find((c) => c.id === gamesUi.with);
  if (chosen) {
    out.push(el('p', { textContent: `What will you play with ${chosen.card.name}?` }),
      el('div', { className: 'menu-games' }, ...Games.KINDS.map((k) => {
        const kept = state.saved.some((m) => m.kind === k.id && m.characterId === chosen.id);
        const start = () => { gamesUi.picked = []; act('gameStart', { kind: k.id, characterId: chosen.id }); };
        const node = button(k.name, kept ? resume(k.id, chosen.id) : start, 'primary');
        return el('div', { className: 'item' }, node,
          el('small', { textContent: kept ? 'Saved game: press to continue.' : `${k.about} Win: ${k.gold} gold.` }),
          kept ? button(`Start ${k.name} over`, () => {
            if (confirm(`Throw away the saved game of ${k.name} and start a new one?`)) start();
          }) : null);
      })));
  } else out.push(el('p', { textContent: 'Pick who to play with. Playing raises their affection.' }));
  out.push(el('div', { className: 'grid' }, ...owned.map((c) => tile(c.card, `${c.card.name} #${c.serial}`,
    el('small', { textContent: `Affection ${c.bond}/${Core.MAX_BOND}` }),
    button(c.id === gamesUi.with ? 'Picked' : `Pick ${c.card.name}`, () => { gamesUi.with = c.id; render(); document.querySelector('main').scrollTop = 0; },
      c.id === gamesUi.with ? 'primary' : '')))));
  return out;
}
