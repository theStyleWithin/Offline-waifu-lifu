/* global state, el, button, say, render, game, view, SMA_vnplayer */
// Visual novels made with Sudo Make Visual Novel, each in a slot of its own.

// `id` is the one being played, or null for the list.
const vnUi = { id: null, player: null, root: null };

function vnStop() {
  if (vnUi.player) vnUi.player.destroy();
  Object.assign(vnUi, { player: null, root: null, id: null });
}

// Runs a call that hands back the new state, and says what happened.
async function vnAsk(call, done) {
  try {
    say('');
    const got = await call();
    if (!got) return null;
    state = got.state || state;
    render();
    say(done ? done(got) : '');
    return got;
  } catch (error) {
    say(error.message);
    return null;
  }
}

async function vnPlay(id) {
  let story;
  try {
    say('');
    story = await game.vnStory(id);
  } catch (error) {
    say(error.message);
    return;
  }
  vnStop();
  const root = el('div', { className: 'vn-screen' });
  Object.assign(vnUi, { id, root });
  render();
  const slot = () => state.vns.find((v) => v.id === id);
  // What the player remembers goes into this slot of the save file.
  const store = {
    get: (key) => (slot() ? slot().saves[key] || null : null),
    set: (key, value) => {
      const held = slot();
      if (!held) return false;
      held.saves[key] = String(value);
      game.act('vnKeep', { id, key, value: String(value) }).catch((error) => say(error.message));
      return true;
    },
  };
  vnUi.player = SMA_vnplayer.create(root, story, { store, quit: () => { vnStop(); render(); } });
}

function vnLibrary() {
  const rows = state.vns.map((vn) => {
    const started = Object.values(vn.saves).some(Boolean);
    const name = el('input', { value: vn.name, maxLength: 120, ariaLabel: `Name of ${vn.name}` });
    name.onchange = () => vnAsk(async () => ({ state: (await game.act('vnRename', { id: vn.id, name: name.value })).state }));
    return el('article', { className: 'game' }, name,
      el('div', { className: 'filters' },
        button(started ? '▶ Continue' : '▶ Play', () => vnPlay(vn.id), 'primary'),
        button('Update', () => vnAsk(() => game.vnImport(vn.id), (got) => `Updated ${got.name}. Your saves are kept.`)),
        button('Export', async () => {
          try {
            say('');
            if (await game.vnExport(vn.id)) say(`Exported ${vn.name}.`);
          } catch (error) {
            say(error.message);
          }
        }),
        button('Delete', () => {
          if (confirm(`Delete ${vn.name} and its saves?`)) vnAsk(async () => ({ state: (await game.act('vnDelete', { id: vn.id })).state }));
        })));
  });
  return [
    el('h2', { textContent: 'Visual Novel' }),
    el('p', { textContent: 'Play visual novels made with Sudo Make Visual Novel. Import the .run or .zip it exports; nothing in the file is ever run.' }),
    el('div', { className: 'filters' }, button('Import a visual novel', () => vnAsk(() => game.vnImport(null), (got) => `Imported ${got.name}.`), 'primary')),
    ...(rows.length ? rows : [el('p', { textContent: 'Nothing here yet. It stays blank until you import one.' })]),
  ];
}

// eslint-disable-next-line no-unused-vars
function vnView() {
  if (!vnUi.root) return vnLibrary();
  const name = (state.vns.find((v) => v.id === vnUi.id) || { name: '' }).name;
  return [el('div', { className: 'filters' }, button('◀ Visual novels', () => { vnStop(); render(); }), el('strong', { textContent: name })), vnUi.root];
}
