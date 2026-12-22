/* global game, el, button, say, startScreen */
'use strict';

// Loaded once at startup, and again whenever it is changed.
let settings = { size: 100, fullscreen: false, animations: true };

async function settingsScreen(tab = 'general') {
  say('');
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

  const general = () => [
    el('label', { htmlFor: 'set-size', textContent: 'Interface size' }), size,
    tick('fullscreen', 'Full screen'),
    tick('animations', 'Spin the prize wheels'),
    el('h3', { textContent: 'About' }),
    el('small', { textContent: `Offline Waifu Life ${about.version} · REE Open Source License 2.0` }),
    el('small', { textContent: `Your profiles are kept in ${about.folder}` }),
    button('Open that folder', () => game.openDataFolder().catch((error) => say(error.message))),
  ];
  const hiddenUsers = () => (hidden.length ? hidden.map((p) => el('div', { className: 'profile' },
    el('strong', { textContent: p.name }),
    button(`Unhide ${p.name}`, async () => {
      try {
        await game.setHidden(p.id, false);
        await settingsScreen('hidden');
      } catch (error) {
        say(error.message);
      }
    }))) : [el('small', { textContent: 'Nobody is hidden. Right-click a user on the first screen to hide one.' })]);
  const tabs = el('div', { className: 'filters', role: 'tablist' }, ...[['general', 'General'], ['hidden', 'Hidden users']].map(([key, label]) => {
    const node = button(label, () => settingsScreen(key), tab === key ? 'primary' : '');
    node.role = 'tab';
    node.ariaSelected = String(tab === key);
    return node;
  }));

  document.querySelector('#view').replaceChildren(el('div', { className: 'start' },
    el('h2', { textContent: 'Settings' }),
    tabs,
    ...(tab === 'hidden' ? hiddenUsers() : general()),
    button('Back', () => startScreen(), 'primary')));
}
