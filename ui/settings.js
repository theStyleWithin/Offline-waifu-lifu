/* global game, el, button, say, startScreen, enter, session, show, view:writable, vnStop, stackStop, state */
'use strict';

// Loaded once at startup, and again whenever it is changed.
let settings = { size: 100, fullscreen: false, animations: true, mode: 'dark', color: 'purple' };

// The dot shown beside each colour's name.
const SWATCHES = { purple: '#7b68b8', pink: '#d6498f', red: '#c73a46', orange: '#d9701f', green: '#2f8f57', teal: '#1f8a93', blue: '#2f74c9', gray: '#888c94' };

function applyTheme() {
  document.documentElement.dataset.mode = settings.mode;
  document.documentElement.dataset.color = settings.color;
}

// The screen that was open when Settings was picked from the menu.
let settingsFrom = 'swiper';

async function settingsScreen(tab = 'general') {
  say('');
  // With a game open the same screen is shown beside the menu.
  if (session && view !== 'settings') {
    settingsFrom = view;
    await stackStop();
    vnStop();
    view = 'settings';
    document.querySelector('#settings').classList.add('active');
    for (const node of document.querySelectorAll('nav button[data-view]')) node.classList.remove('active');
  }
  let about;
  let hidden;
  try {
    ({ settings, ...about } = await game.settings());
    hidden = (await game.profiles()).filter((p) => p.hidden);
  } catch (error) {
    say(error.message);
    return;
  }
  const change = async (part) => {
    try {
      say('');
      settings = await game.setSettings({ ...settings, ...part });
      applyTheme();
    } catch (error) {
      say(error.message);
    }
  };
  const size = el('select', { id: 'set-size' }, ...about.sizes.map((s) => el('option', { value: s, textContent: `${s}%` })));
  size.value = settings.size;
  size.onchange = () => change({ size: Number(size.value) });
  const tick = (key, label) => {
    const box = el('input', { type: 'checkbox', checked: settings[key] });
    box.onchange = () => change({ [key]: box.checked });
    return el('label', { className: 'tick' }, box, label);
  };

  const mode = el('select', { id: 'set-mode' },
    el('option', { value: 'dark', textContent: 'Dark' }), el('option', { value: 'light', textContent: 'Light' }));
  mode.value = settings.mode;
  mode.onchange = () => change({ mode: mode.value });
  const swatches = Object.entries(SWATCHES).map(([name, dot]) => {
    const node = button('', async () => {
      await change({ color: name });
      for (const other of node.parentNode.children) other.ariaPressed = String(other.dataset.color === settings.color);
    });
    const mark = el('i');
    mark.style.background = dot;
    node.append(mark, name[0].toUpperCase() + name.slice(1));
    node.dataset.color = name;
    node.ariaPressed = String(settings.color === name);
    return node;
  });

  const general = () => [
    el('label', { htmlFor: 'set-mode', textContent: 'Background' }), mode,
    el('div', { className: 'swatches', role: 'group', ariaLabel: 'Color' }, ...swatches),
    el('label', { htmlFor: 'set-size', textContent: 'Interface size' }), size,
    tick('fullscreen', 'Full screen'),
    tick('animations', 'Spin the prize wheels'),
    el('h3', { textContent: 'About' }),
    el('small', { textContent: `Offline Waifu Life ${about.version} · REE Open Source License 2.0` }),
    el('small', { textContent: `Your profiles are kept in ${about.folder}` }),
    button('Open that folder', () => game.openDataFolder().catch((error) => say(error.message))),
  ];
  const redo = (call) => async () => {
    try {
      await call();
      await settingsScreen('hidden');
    } catch (error) {
      say(error.message);
    }
  };
  const hiddenRow = (p, i) => {
    // A blurred name must not be given away by a button label or a screen reader.
    const who = p.blurred ? `hidden user ${i + 1}` : p.name;
    const name = el('strong', { textContent: p.name, className: p.blurred ? 'blurred' : '' });
    if (p.blurred) name.ariaHidden = 'true';
    const unhide = button('Unhide', redo(() => game.setHidden(p.id, false)));
    unhide.ariaLabel = `Unhide ${who}`;
    const blur = button(p.blurred ? 'Show name' : 'Blur name', redo(() => game.setBlurred(p.id, !p.blurred)));
    blur.ariaLabel = `${p.blurred ? 'Show the name of' : 'Blur the name of'} ${who}`;
    // Opening leaves the user hidden.
    const open = button('Open', async () => {
      try {
        say('');
        if (session) {
          if (session.guest && state.cards.length && !confirm('Leave the guest game? It will be thrown away.')) return;
          await game.leave();
        }
        enter(await game.openProfile(p.id));
      } catch (error) {
        say(error.message);
      }
    }, 'primary');
    open.ariaLabel = `Open ${who}`;
    return el('div', { className: 'profile hidden-user' }, name, open, blur, unhide);
  };
  const hiddenUsers = () => (hidden.length ? hidden.map(hiddenRow)
    : [el('small', { textContent: 'Nobody is hidden. Right-click a user on the first screen to hide one.' })]);
  const tabs = el('div', { className: 'filters', role: 'tablist' }, ...[['general', 'General'], ['hidden', 'Hidden users']].map(([key, label]) => {
    const node = button(label, () => settingsScreen(key), tab === key ? 'primary' : '');
    node.role = 'tab';
    node.ariaSelected = String(tab === key);
    return node;
  }));

  // Another screen may have been picked while this one was being read.
  if (session && view !== 'settings') return;
  document.querySelector('#view').replaceChildren(el('div', { className: 'start' },
    el('h2', { textContent: 'Settings' }),
    tabs,
    ...(tab === 'hidden' ? hiddenUsers() : general()),
    button('Back', () => (session ? show(settingsFrom) : startScreen()), 'primary')));
}
