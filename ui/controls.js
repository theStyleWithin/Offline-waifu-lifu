/* global state, view:writable, session, show, render, storyUi, storyNow, runOf, gamesUi, closeMenu, stackPlaying, stackDo, pauseStack */
'use strict';

// Keyboard and game controller play, shared by every screen.

const CONTROLS = 'button, input, select, textarea, summary, [tabindex="0"], [role="button"]';

const usable = (root) => [...root.querySelectorAll(CONTROLS)].filter((n) => !n.disabled && n.getClientRects().length);

// While something is being played, its screen is as far as the pad can go: a
// mini game, a story, or a visual novel. Gives that screen's selector.
function fence() {
  if (!session) return null;
  if (view === 'games' && state.match && !state.match.over) return '#view .mg';
  const story = view === 'story' && storyUi.mode === 'play' ? storyNow() : null;
  if ((story && runOf(story)) || document.querySelector('#view .vn-screen')) return '#view';
  return null;
}
const gameGoing = () => Boolean(fence());
const outside = (node) => gameGoing() && !node.closest(fence());

// Puts the focus on the board itself, or failing that the first thing on screen.
function focusStart() {
  const home = document.querySelector('#view .mg-table, #view .playing, #view .vnp');
  const first = home && (home.matches(CONTROLS) ? home : usable(home)[0]);
  (first || usable(document.querySelector('#view'))[0] || usable(document.body)[0])?.focus();
}

// Moves the focus to the nearest control in a direction, so that a board is
// walked square by square.
function steer(dx, dy, root = document.body) {
  const all = usable((gameGoing() && document.querySelector(fence())) || root);
  const from = document.activeElement;
  if (!all.includes(from)) {
    focusStart();
    return;
  }
  const middle = (n) => { const b = n.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x, y] = middle(from);
  let best = null, top = Infinity;
  for (const node of all) {
    const [ax, ay] = middle(node);
    const ahead = (ax - x) * dx + (ay - y) * dy;
    if (node === from || ahead < 4) continue;
    const aside = Math.abs((ax - x) * dy) + Math.abs((ay - y) * dx);
    const score = ahead + aside * 3;
    if (score < top) { top = score; best = node; }
  }
  best?.focus();
  best?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// Drawing a screen again replaces what had the focus, so find it afterwards.
function keepFocus(draw) {
  const held = document.activeElement;
  const root = document.querySelector('#view');
  if (!root.contains(held)) { draw(); return; }
  const name = (n) => n.dataset.key || n.ariaLabel || n.textContent;
  const was = name(held);
  const at = usable(root).indexOf(held);
  draw();
  const now = usable(root);
  // Holding on to the focus must not scroll the page away from where it was.
  (now.find((n) => name(n) === was) || now[Math.min(at, now.length - 1)])?.focus({ preventScroll: true });
}

// Puts down whatever is picked up, or closes the menu.
function cancel() {
  closeMenu();
  // From a plot's list, back to the map.
  if (document.activeElement?.closest('#view .panel')) document.querySelector('#view .plot.chosen')?.focus();
  if (session && view === 'games' && gamesUi.picked.length) {
    gamesUi.picked = [];
    render();
  }
}

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

window.addEventListener('keydown', (e) => {
  if (!session) return;
  // While blocks are falling the keys belong to them.
  if (stackPlaying() && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const name = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'turn', ArrowDown: 'down', ' ': 'drop', p: 'pause', P: 'pause', Escape: 'pause' }[e.key];
    if (name) {
      e.preventDefault();
      if (name !== 'drop' || !e.repeat) stackDo(name);
      return;
    }
  }
  if (e.key === 'Escape') { cancel(); return; }
  if (view !== 'games' || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.matches('input, select, textarea')) return;
  if (ARROWS[e.key]) {
    e.preventDefault();
    steer(...ARROWS[e.key], document.querySelector('#view'));
  } else if (e.key === 'd' || e.key === 'D') {
    document.querySelector('[data-key="stock"]')?.click();
  } else if (e.key === 'f' || e.key === 'F') {
    // The same as a double-click: send the card to its foundation.
    document.activeElement?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  }
});

window.addEventListener('contextmenu', (e) => {
  if (session && view === 'games' && gamesUi.picked.length) { e.preventDefault(); cancel(); }
});

// ---- Controllers. Any pad the system knows about is read, whoever made it. ----

// Standard buttons: A, B, X, left and right shoulder, then the direction pad.
const PAD = { 0: 'press', 1: 'back', 2: 'draw', 3: 'home', 4: 'previous', 5: 'next', 9: 'pause', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

// What a pad is asking for right now.
function padHeld(pad) {
  const held = new Set();
  pad.buttons.forEach((b, i) => { if (b.pressed && PAD[i]) held.add(PAD[i]); });
  // The left stick, and the direction pad of pads that report it as axes 6 and 7.
  for (const [x, y] of pad.mapping === 'standard' ? [[0, 1]] : [[0, 1], [6, 7]]) {
    if (pad.axes[x] < -0.6) held.add('left');
    if (pad.axes[x] > 0.6) held.add('right');
    if (pad.axes[y] < -0.6) held.add('up');
    if (pad.axes[y] > 0.6) held.add('down');
  }
  return held;
}

function padPress() {
  const node = document.activeElement;
  if (!node || node === document.body || outside(node)) return focusStart();
  // A novel's page is turned the way a keyboard turns it.
  if (node.classList.contains('vnp')) node.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  else if (node.tagName === 'SELECT') {
    // A pad cannot open the list, so each press takes the next choice.
    node.selectedIndex = (node.selectedIndex + 1) % node.options.length;
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  // Plots and room spots are drawings, which have no click() of their own.
  } else {
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    // What can be done with a plot is listed away from the map, too far to walk to.
    if (node.classList.contains('plot')) document.querySelector('#view .panel :is(button, select):not(:disabled)')?.focus();
  }
}

function padDo(name) {
  document.body.classList.add('pad');
  // While blocks are falling the pad moves them; start pauses, to reach the buttons.
  if (stackPlaying()) {
    const act = { left: 'left', right: 'right', down: 'down', up: 'turn', press: 'turn', draw: 'drop', back: 'pause', pause: 'pause' }[name];
    if (act && !(document.querySelector('.stack-clock').textContent.includes('paused') && name !== 'pause' && name !== 'draw')) return stackDo(act);
  }
  if (name === 'press') padPress();
  else if (name === 'back') cancel();
  else if (name === 'draw') document.querySelector('[data-key="stock"]')?.click();
  else if (name === 'home') document.activeElement?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  else if (name === 'previous' || name === 'next') {
    if (!session || gameGoing()) return;
    const screens = [...document.querySelectorAll('nav button[data-view]')].map((n) => n.dataset.view);
    const at = Math.max(0, screens.indexOf(view));
    show(screens[(at + (name === 'next' ? 1 : screens.length - 1)) % screens.length]);
  } else {
    const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[name];
    steer(dx, dy);
  }
}

// When each held button next repeats.
const due = new Map();
let polling = false;

function poll(now) {
  const pads = [...navigator.getGamepads()].filter(Boolean);
  if (!pads.length) { polling = false; due.clear(); return; }
  // Asked for first, so that one press going wrong cannot stop the pad being read.
  requestAnimationFrame(poll);
  const held = new Set(pads.flatMap((p) => [...padHeld(p)]));
  for (const name of [...due.keys()]) if (!held.has(name)) due.delete(name);
  for (const name of held) {
    const moves = ['up', 'down', 'left', 'right'].includes(name);
    if (!due.has(name)) { due.set(name, now + 400); padDo(name); }
    else if (moves && now >= due.get(name)) { due.set(name, now + 130); padDo(name); }
  }
  // The right stick scrolls.
  const tilt = pads[0].mapping === 'standard' ? pads[0].axes[3] : 0;
  if (Math.abs(tilt) > 0.3) document.querySelector('main').scrollTop += tilt * 14;
}

window.addEventListener('gamepadconnected', () => {
  if (!polling) { polling = true; requestAnimationFrame(poll); }
});
window.addEventListener('mousemove', () => document.body.classList.remove('pad'));
