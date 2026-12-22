/* global game, session:writable, el, button, say, render, enter */
'use strict';

// The screen before the game: pick a profile, make one, or play as a guest.
async function startScreen() {
  session = null;
  document.body.classList.add('at-start');
  let profiles = [];
  try {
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

  document.querySelector('#view').replaceChildren(el('div', { className: 'start' },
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
