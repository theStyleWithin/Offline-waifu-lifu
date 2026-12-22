/* global settings:writable, settingsScreen, game, session:writable, el, button, say, render, enter */
'use strict';

function cogIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  const teeth = document.createElementNS(ns, 'path');
  // Eight teeth around a ring, with a hole in the middle.
  const points = [];
  for (let i = 0; i < 32; i++) {
    const a = ((i - 0.5) / 32) * 2 * Math.PI;
    const r = i % 4 < 2 ? 11 : 8.2;
    points.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  teeth.setAttribute('d', `M${points.join('L')}Z M15.5,12a3.5,3.5 0 1,0 -7,0a3.5,3.5 0 1,0 7,0Z`);
  teeth.setAttribute('fill-rule', 'evenodd');
  icon.append(teeth);
  return icon;
}

// The screen before the game: pick a profile, make one, or play as a guest.
async function startScreen() {
  session = null;
  document.body.classList.add('at-start');
  let profiles = [];
  try {
    ({ settings } = await game.settings());
    profiles = await game.profiles();
  } catch (error) {
    say(error.message);
  }
  const open = (call) => async () => {
    try {
      say('');
      enter(await call());
    } catch (error) {
      say(error.message);
    }
  };

  const name = el('input', { name: 'profile', placeholder: 'New profile name', maxLength: 30, required: true, ariaLabel: 'New profile name' });
  const form = el('form', { className: 'new-profile' }, name, el('button', { className: 'primary', textContent: 'Create profile' }));
  form.onsubmit = (e) => { e.preventDefault(); open(() => game.createProfile(name.value))(); };

  const rows = profiles.map((p, i) => el('div', { className: 'profile' },
    el('div', {}, el('strong', { textContent: p.name }),
      el('small', { textContent: p.lastPlayed ? `Last played ${new Date(p.lastPlayed).toLocaleString()}` : '' })),
    button(i === 0 ? `Continue as ${p.name}` : `Play as ${p.name}`, open(() => game.openProfile(p.id)), i === 0 ? 'primary' : ''),
    button(`Delete ${p.name}`, async () => {
      if (!confirm(`Delete the profile "${p.name}" with all its cards, pictures and progress? This cannot be undone.`)) return;
      try { await game.deleteProfile(p.id); } catch (error) { say(error.message); }
      startScreen();
    }, 'quiet')));

  // An SVG cog, so that it looks the same on every system.
  const cog = button('', settingsScreen, 'cog');
  cog.ariaLabel = 'Settings';
  cog.title = 'Settings';
  cog.append(cogIcon());

  document.querySelector('#view').replaceChildren(cog, el('div', { className: 'start' },
    el('h2', { textContent: 'Who is playing?' }), ...rows, form,
    button('Play as guest', open(() => game.guest()), 'guest'),
    el('small', { textContent: 'A guest game is thrown away when you leave, unless you save it as a profile.' })));
}

// "Save game": the game already saves every change, so this confirms it and
// remembers this screen. A guest is asked for a profile name first.
async function saveGame() {
  if (!session) return;
  if (!session.guest) {
    try {
      await game.save();
      say(`Game saved for ${session.name}. You will start here next time.`);
    } catch (error) {
      say(error.message);
    }
    return;
  }
  const name = el('input', { placeholder: 'Profile name', maxLength: 30, required: true, ariaLabel: 'Profile name' });
  const form = el('form', { className: 'new-profile' }, name, el('button', { className: 'primary', textContent: 'Save as profile' }),
    button('Cancel', () => render()));
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      enter(await game.keepGuest(name.value));
      say(`Saved. ${session.name} is now a profile.`);
    } catch (error) {
      say(error.message);
    }
  };
  document.querySelector('#view').replaceChildren(el('h2', { textContent: 'Save this guest game' }), form);
  name.focus();
}
