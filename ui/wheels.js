/* global Wheels, Core, Items, game, state:writable, day:writable, view, act, button, el, say, render, svg, settings */
'use strict';

const wheelUi = { busy: false, angle: {} };
const SLICE_COLORS = ['#8f6fd1', '#4a89d9', '#e0588f', '#4fae8a', '#d99a3d'];

const prizeIcon = (prize) => (prize === 'gold' ? '🪙' : Items.byId(prize).icon);
const prizeName = (prize, quantity) => (prize === 'gold' ? `${quantity} gold` : `${quantity} × ${Items.byId(prize).name}`);

// The wheel as drawn, with where each slice starts and how wide it is, in degrees.
function wheelShape(wheel) {
  const list = Wheels.weights(wheel, Core.partyStats(state).Luck);
  const total = list.reduce((a, b) => a + b, 0);
  let start = 0;
  return list.map((weight) => {
    const slice = { start, width: (weight / total) * 360 };
    start += slice.width;
    return slice;
  });
}

function drawWheel(wheel) {
  const shape = wheelShape(wheel);
  const point = (degrees, radius) => {
    const a = ((degrees - 90) * Math.PI) / 180;
    return `${(Math.cos(a) * radius).toFixed(2)},${(Math.sin(a) * radius).toFixed(2)}`;
  };
  const turning = svg('g', { class: 'turning' });
  shape.forEach(({ start, width }, i) => {
    const middle = point(start + width / 2, 72).split(',');
    turning.append(
      svg('path', { d: `M0,0 L${point(start, 100)} A100,100 0 0 1 ${point(start + width, 100)} Z`, fill: SLICE_COLORS[i % SLICE_COLORS.length] }),
      svg('text', { x: middle[0], y: Number(middle[1]) + 5 }, prizeIcon(wheel.slices[i].prize)));
  });
  turning.style.transform = `rotate(${wheelUi.angle[wheel.id] || 0}deg)`;
  return svg('svg', { viewBox: '-105 -112 210 217', class: 'wheel', 'aria-label': wheel.name, id: `wheel-${wheel.id}` },
    turning, svg('path', { d: 'M-9,-110 L9,-110 L0,-92 Z', class: 'pointer' }));
}

// The game has already decided and saved the prize; the spin only shows it.
async function spin(wheel, times) {
  if (wheelUi.busy) return;
  wheelUi.busy = true;
  try {
    say('');
    const reply = await game.act('spin', { wheelId: wheel.id, times });
    const shape = wheelShape(wheel)[reply.result.last];
    ({ state, day } = reply);
    const turned = wheelUi.angle[wheel.id] || 0;
    const stop = turned - (turned % 360) + 1800 - (shape.start + shape.width / 2);
    wheelUi.angle[wheel.id] = stop;
    const node = document.querySelector(`#wheel-${wheel.id} .turning`);
    const still = !settings.animations || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (node && times === 1 && !still) {
      for (const b of document.querySelectorAll('.spin')) b.disabled = true;
      await node.animate([{ transform: `rotate(${turned}deg)` }, { transform: `rotate(${stop}deg)` }],
        { duration: 2200, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished.catch(() => {});
    }
    wheelUi.busy = false;
    render();
    if (view === 'wheels') say(reply.result.message);
  } catch (error) {
    say(error.message);
  } finally {
    wheelUi.busy = false;
  }
}

function wheelView() {
  const next = state.daily.count % Wheels.DAILY.length;
  const claimed = state.daily.last === day;
  const days = el('div', { className: 'days' }, ...Wheels.DAILY.map((prizes, i) => el('div', { className: i === next ? 'next' : '' },
    el('small', { textContent: `Day ${i + 1}` }),
    ...prizes.map(([prize, quantity]) => el('b', { textContent: `${prizeIcon(prize)} ${prizeName(prize, quantity)}` })))));
  const claim = button(claimed ? 'Claimed today' : `Claim day ${next + 1}`, () => act('claimDaily'), 'primary');
  claim.disabled = claimed;

  const wheels = Wheels.WHEELS.map((wheel) => {
    const list = Wheels.weights(wheel, Core.partyStats(state).Luck);
    const total = list.reduce((a, b) => a + b, 0);
    const spins = [1, 10].map((times) => {
      const node = button(`Spin ${times} · ${wheel.cost * times}g`, () => spin(wheel, times), 'primary spin');
      node.ariaLabel = `Spin ${wheel.name} ${times} time${times > 1 ? 's' : ''}`;
      node.disabled = wheelUi.busy || state.gold < wheel.cost * times;
      return node;
    });
    return el('article', { className: 'wheel-box' }, el('h3', { textContent: wheel.name }), drawWheel(wheel),
      el('div', { className: 'filters' }, ...spins),
      el('ul', { className: 'odds' }, ...wheel.slices.map((s, i) =>
        el('li', { textContent: `${prizeIcon(s.prize)} ${prizeName(s.prize, s.quantity)}: ${((list[i] / total) * 100).toFixed(1)}%` }))));
  });

  return [el('h2', { textContent: 'Prize Wheels' }),
    el('p', { textContent: 'One free reward a day. Missing days costs you nothing.' }), days, claim,
    el('p', { textContent: 'The odds are listed below each wheel. Party Luck raises the rare ones. On average a spin pays back less than it costs.' }),
    el('div', { className: 'wheels' }, ...wheels)];
}
