/* global applyTheme, settings:writable, settingsScreen, game, session:writable, el, button, say, render, enter */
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

function closeMenu() {
  document.querySelector('.menu')?.remove();
}

// Gives a node a right-click menu of [label, action] pairs. The keyboard's menu
// key opens it too.
function withMenu(node, items) {
  node.oncontextmenu = (event) => {
    event.preventDefault();
    closeMenu();
    const menu = el('div', { className: 'menu', role: 'menu' }, ...items.map(([label, action]) => {
      const item = button(label, () => { closeMenu(); action(); });
      item.role = 'menuitem';
      return item;
    }));
    document.querySelector('#view').append(menu);
    // Opened from the keyboard there is no pointer, so use the node's corner.
    const box = node.getBoundingClientRect();
    const x = event.clientX || box.left + 16;
    const y = event.clientY || box.top + 16;
    menu.style.left = `${Math.min(x, window.innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - menu.offsetHeight - 8)}px`;
    menu.firstChild.focus();
  };
  return node;
}

window.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu')) closeMenu(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);
window.addEventListener('wheel', closeMenu);

// The screen before the game: pick a profile, make one, or play as a guest.
async function startScreen() {
  session = null;
  document.body.classList.add('at-start');
  let profiles = [];
  try {
    ({ settings } = await game.settings());
    applyTheme();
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

  const rows = profiles.filter((p) => !p.hidden).map((p, i) => withMenu(el('div', { className: 'profile', tabIndex: 0 },
    el('div', {}, el('strong', { textContent: p.name }),
      el('small', { textContent: p.lastPlayed ? `Last played ${new Date(p.lastPlayed).toLocaleString()}` : '' })),
    button(i === 0 ? `Continue as ${p.name}` : `Play as ${p.name}`, open(() => game.openProfile(p.id)), i === 0 ? 'primary' : ''),
    button(`Delete ${p.name}`, async () => {
      if (!confirm(`Delete the profile "${p.name}" with all its cards, pictures and progress? This cannot be undone.`)) return;
      try { await game.deleteProfile(p.id); } catch (error) { say(error.message); }
      startScreen();
    }, 'quiet')), [
    ['Open', open(() => game.openProfile(p.id))],
    ['Eject profile', async () => {
      try {
        const done = await game.ejectProfile(p.id);
        if (!done) return;
        await startScreen();
        say(`Ejected to ${done.file}. Keep that file.${done.kept ? ' The damaged save was kept beside it.' : ''}`);
      } catch (error) {
        say(error.message);
      }
    }],
    ['Hide', async () => {
      try {
        await game.setHidden(p.id, true);
        await startScreen();
        say(`${p.name} is hidden. You can bring the profile back in Settings.`);
      } catch (error) {
        say(error.message);
      }
    }],
  ]));

  // An SVG cog, so that it looks the same on every system.
  const cog = button('', () => settingsScreen(), 'cog');
  cog.ariaLabel = 'Settings';
  cog.title = 'Settings';
  cog.append(cogIcon());

  document.querySelector('#view').replaceChildren(cog, el('div', { className: 'start' },
    el('h2', { textContent: 'Who is playing?' }), ...rows, form,
    button('Play as guest', open(() => game.guest()), 'guest'),
    button('Bring back a profile', async () => {
      try {
        const back = await game.bringBackProfile();
        if (!back) return;
        await startScreen();
        say(`Brought back ${back}.`);
      } catch (error) {
        say(error.message);
      }
    }),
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
