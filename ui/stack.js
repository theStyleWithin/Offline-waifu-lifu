/* global state:writable, session, game, Stack, gamesUi, el, button, say, act, cardById */
'use strict';

// The board being played. It lives here while it runs and is handed back to be
// saved every couple of seconds, and on the way out.
let live = null;

const COLOURS = ['#000', '#ff6fa8', '#ffb84d', '#ffe45c', '#63d98a', '#4fc3e8', '#8f8bff', '#d27bff'];

// Picks up what was written down, without drawing the screen again.
async function stackSync() {
  if (!live || !session || live.done) return;
  try {
    ({ state } = await game.act('gameSync', { pos: live.pos }));
  } catch (error) {
    say(error.message);
  }
}

// Stops the clock and saves, before the screen or the profile changes.
function stackStop() {
  if (!live) return Promise.resolve();
  const saved = stackSync();
  cancelAnimationFrame(live.frame);
  live = null;
  return saved;
}

const stackPlaying = () => Boolean(live && live.canvas.isConnected && !live.done);

function pauseStack(paused) {
  if (!stackPlaying()) return;
  live.paused = paused;
  live.start.textContent = paused ? (live.pos.ms ? 'Resume' : 'Start') : 'Pause';
  live.paint();
}

// One thing the player does, from whichever of mouse, keys or pad.
function stackDo(name) {
  if (!stackPlaying()) return;
  if (name === 'pause') { pauseStack(!live.paused); return; }
  if (live.paused) { pauseStack(false); return; }
  const side = live.pos.you;
  if (name === 'left') Stack.nudge(side, -1);
  else if (name === 'right') Stack.nudge(side, 1);
  else if (name === 'turn') Stack.nudge(side, 0, 1);
  else if (name === 'down') live.heard([Stack.fall(side, Math.random)]);
  else if (name === 'drop') live.heard([Stack.drop(side, Math.random)]);
  live.paint();
}

function paintSide(canvas, side, name, ghost) {
  const size = canvas.width / Stack.WIDE;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  const square = (x, y, value, alpha = 1) => {
    g.globalAlpha = alpha;
    g.fillStyle = COLOURS[value % Stack.HEART];
    g.beginPath();
    g.roundRect(x * size + 1, y * size + 1, size - 2, size - 2, size * 0.28);
    g.fill();
    if (value > Stack.HEART) {
      g.fillStyle = '#fff';
      g.font = `${size * 0.7}px system-ui`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('♥', x * size + size / 2, y * size + size / 2 + 1);
    }
    g.globalAlpha = 1;
  };
  side.board.forEach((value, i) => { if (value) square(i % Stack.WIDE, Math.floor(i / Stack.WIDE), value); });
  if (side.dead) return;
  const draw = (piece, alpha) => Stack.cells(piece).forEach(([x, y], i) => square(x, y, piece.kind + 1 + (i === piece.heart ? Stack.HEART : 0), alpha));
  if (ghost) {
    let low = side.piece;
    while (Stack.fits(side.board, { ...low, y: low.y + 1 })) low = { ...low, y: low.y + 1 };
    draw(low, 0.25);
  }
  draw(side.piece, 1);
}

function paintNext(canvas, next) {
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  Stack.cells({ ...next, rot: 0, x: 0, y: 0 }).forEach(([x, y], i) => {
    g.fillStyle = COLOURS[next.kind + 1];
    g.beginPath();
    g.roundRect(x * 16 + 1, y * 16 + 1, 14, 14, 4);
    g.fill();
    if (i === next.heart) { g.fillStyle = '#fff'; g.font = '12px system-ui'; g.fillText('♥', x * 16 + 4, y * 16 + 12); }
  });
}

// The two boards. `quote` is where the character's banter goes.
function stackTable(match, quote) {
  if (!live || live.stamp !== match.pos.stamp || live.characterId !== match.characterId) {
    if (live) cancelAnimationFrame(live.frame);
    live = { stamp: match.pos.stamp, characterId: match.characterId, pos: structuredClone(match.pos), paused: true, spoke: 0, chat: 0, synced: 0, said: match.line };
  }
  const run = live;
  run.done = Boolean(match.over);
  if (run.done) { cancelAnimationFrame(run.frame); run.pos = structuredClone(match.pos); }
  const board = (label) => el('canvas', { width: 9 * 30, height: 17 * 30, className: 'stack-board', ariaLabel: label, role: 'img' });
  const mine = board('Your board'), theirs = board(`${cardById(state.characters.find((c) => c.id === match.characterId).cardId).name}'s board`);
  const next = el('canvas', { width: 48, height: 48, ariaLabel: 'Your next piece' });
  const clock = el('strong', { className: 'stack-clock' });
  const myScore = el('strong'), theirScore = el('strong');
  run.canvas = mine;
  run.start = button(!run.paused ? 'Pause' : run.pos.ms ? 'Resume' : 'Start', () => stackDo('pause'), 'primary');
  run.start.dataset.key = 'stock';
  run.start.disabled = run.done;
  quote.textContent = run.done ? match.line : run.said;
  run.paint = () => {
    paintSide(mine, run.pos.you, 'you', true);
    paintSide(theirs, run.pos.them);
    paintNext(next, run.pos.you.next);
    const left = Math.ceil((Stack.LENGTH - run.pos.ms) / 1000);
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}${run.paused && !run.done ? ' · paused' : ''}`;
    myScore.textContent = `You: ${run.pos.you.score}${run.pos.you.dead ? ' (out)' : ''}`;
    theirScore.textContent = `Them: ${run.pos.them.score}${run.pos.them.dead ? ' (out)' : ''}`;
  };
  const talk = (mood, gap) => {
    if (run.pos.ms - run.spoke < gap) return;
    run.spoke = run.pos.ms;
    run.said = Stack.line(mood, Math.random);
    quote.textContent = run.said;
  };
  run.heard = (events) => {
    for (const e of events) if (e && e.rows) talk(e.who === 'them' ? 'theirClear' : 'yourClear', 3000);
  };
  // The mouse steers: the piece follows the pointer, a click drops it.
  const follow = (e) => {
    if (run.paused || run.done) return;
    const box = mine.getBoundingClientRect();
    const column = Math.floor(((e.clientX - box.left) / box.width) * Stack.WIDE);
    const wide = Math.max(...Stack.cells({ ...run.pos.you.piece, x: 0 }).map((c) => c[0])) + 1;
    const goal = Math.max(0, Math.min(Stack.WIDE - wide, column - Math.floor((wide - 1) / 2)));
    while (run.pos.you.piece.x !== goal && Stack.nudge(run.pos.you, Math.sign(goal - run.pos.you.piece.x)));
    run.paint();
  };
  mine.onmousemove = follow;
  mine.onclick = (e) => { if (!run.paused) follow(e); stackDo('drop'); };
  mine.oncontextmenu = (e) => { e.preventDefault(); stackDo('turn'); };
  mine.onwheel = (e) => { e.preventDefault(); stackDo('turn'); };

  let last = performance.now();
  const loop = (now) => {
    // Left the screen: write the board down and let it go.
    if (live !== run) return;
    if (!mine.isConnected) { if (run.shown) { stackStop(); return; } } else run.shown = true;
    const dt = Math.min(100, now - last);
    last = now;
    if (!run.paused && mine.isConnected) {
      run.heard(Stack.tick(run.pos, dt, Math.random));
      if (Stack.height(run.pos.you) > 11) talk('yourDanger', 9000);
      else if (Stack.height(run.pos.them) > 11) talk('theirDanger', 9000);
      else if (run.pos.you.score !== run.pos.them.score) talk(run.pos.them.score > run.pos.you.score ? 'ahead' : 'behind', 18000);
      run.paint();
      if (Stack.result(run.pos)) {
        run.done = true;
        act('gameMove', { move: { pos: run.pos } });
        return;
      }
      if (run.pos.ms - run.synced > 2000) { run.synced = run.pos.ms; stackSync(); }
    }
    run.frame = requestAnimationFrame(loop);
  };
  cancelAnimationFrame(run.frame);
  if (!run.done) run.frame = requestAnimationFrame(loop);
  run.paint();

  const press = (label, name, aria) => {
    const node = button(label, () => stackDo(name));
    node.ariaLabel = aria;
    node.disabled = run.done;
    return node;
  };
  return [el('div', { className: 'stack' },
    el('div', {}, myScore, mine),
    el('div', { className: 'stack-middle' }, clock, el('small', { textContent: 'Next' }), next, run.start),
    el('div', {}, theirScore, theirs)),
  el('div', { className: 'filters' }, press('◀', 'left', 'Move left'), press('⟳', 'turn', 'Turn'), press('▶', 'right', 'Move right'),
    press('▼', 'down', 'Move down'), press('⤓', 'drop', 'Drop'))];
}

window.addEventListener('blur', () => pauseStack(true));
