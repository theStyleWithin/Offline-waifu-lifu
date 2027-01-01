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

async function vnPlay(id, test = false) {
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
      if (test && key === 'auto') return true; // trying a story out is not reading it
      held.saves[key] = String(value);
      game.act('vnKeep', { id, key, value: String(value) }).catch((error) => say(error.message));
      return true;
    },
  };
  vnUi.player = SMA_vnplayer.create(root, story, { store, skipTitle: test, quit: () => { vnStop(); render(); } });
}

// Names for the characters a shared novel came without.
const vnNaming = { id: null, slots: [] };

async function openNames(id, quiet) {
  try {
    const slots = await game.vnSlots(id);
    if (quiet && !slots.length) return;
    Object.assign(vnNaming, { id, slots });
    render();
  } catch (error) {
    say(error.message);
  }
}

function vnCharacters() {
  const back = () => { vnNaming.id = null; render(); };
  const call = async (slot, name) => {
    try {
      ({ state } = await game.act('vnName', { id: vnNaming.id, n: slot.n, name }));
      slot.name = name;
      render();
    } catch (error) {
      say(error.message);
    }
  };
  return [
    el('h2', { textContent: 'Who are they?' }),
    el('p', { textContent: 'This novel came without names. Pick one of your cards or type a name; it is used everywhere. You can come back later.' }),
    el('div', { className: 'filters' }, button('Done / skip for now', back)),
    ...(vnNaming.slots.length ? vnNaming.slots.map((slot) => {
      const picker = el('select', { ariaLabel: `Card for unknown character ${slot.n}` }, el('option', { value: '', textContent: 'Pick a card' }),
        ...state.cards.filter((c) => !slot.cards || slot.cards.includes(c.id)).map((c) => el('option', { value: c.name, textContent: c.name })));
      picker.onchange = () => call(slot, picker.value);
      const box = el('input', { value: slot.name, maxLength: 40, ariaLabel: `Name for unknown character ${slot.n}`, placeholder: 'or type a name' });
      box.onchange = () => call(slot, box.value);
      return el('article', { className: 'game' }, el('div', {}, el('strong', { textContent: `Unknown character ${slot.n}` }),
        el('small', { textContent: slot.line ? `“${slot.line}”` : '' })), picker, box);
    }) : [el('p', { textContent: 'This novel has no unknown characters.' })]),
  ];
}

// Shown wherever something is backed up or ejected.
const KEEP_PUT = 'Keep your art and story folders where they are. Moving or renaming them after you back up or eject can interrupt your game.';

// Cartridges: the same buttons on the Story and Visual Novel screens.
async function cartAsk(call, done) {
  try {
    say('');
    const got = await call();
    if (!got) return;
    ({ state } = got);
    cartsAway = null;
    render();
    say(done ? done(got) : '');
  } catch (error) {
    say(error.message);
  }
}

const insertCartridge = () => cartAsk(() => game.insertCart(), (got) => `Inserted ${got.title}.`);
const insertCartridgeButton = () => button('Insert a cartridge', insertCartridge);
const ejectCartridgeButton = (kind, id, title, cartridge) => button('Eject cartridge', () => {
  if (confirm(`Eject ${title}? ${cartridge ? '' : 'It is written to a file of your own, then leaves the game. '}Your saves are kept.\n${KEEP_PUT}`)) {
    cartAsk(() => game.ejectCart(kind, id), (got) => (got.file ? `Ejected to ${got.file}. Your saves are kept.` : 'Ejected. Your saves are kept; the file is still yours.'));
  }
});

let cartsAway = null;
function ejectedRows(kind) {
  const holder = el('div', {});
  const fill = (all) => {
    cartsAway = all;
    holder.replaceChildren(...all.filter((cart) => cart.kind === kind).map((cart) => el('article', { className: 'game' },
      el('div', {}, el('strong', { textContent: cart.title }), el('small', { textContent: 'Ejected. Your saves are kept.' })),
      el('div', { className: 'filters' }, button('Insert again', insertCartridge, 'primary'), button('Forget', () => {
        if (confirm(`Forget your saves for ${cart.title}? Its file is not touched.`)) cartAsk(() => game.forgetCart(cart.key));
      })))));
  };
  if (cartsAway) fill(cartsAway);
  game.cartList().then(fill).catch(() => {});
  return holder;
}

function vnLibrary() {
  const made = vnMadeList();
  const rows = state.vns.map((vn) => {
    const started = Object.values(vn.saves).some(Boolean);
    const name = el('input', { value: vn.name, maxLength: 120, ariaLabel: `Name of ${vn.name}` });
    name.onchange = () => vnAsk(async () => ({ state: (await game.act('vnRename', { id: vn.id, name: name.value })).state }));
    return el('article', { className: 'game' }, name,
      el('div', { className: 'filters' },
        button(started ? '▶ Continue' : '▶ Play', () => vnPlay(vn.id), 'primary'),
        ...(vn.cart ? [ejectCartridgeButton('vn', vn.id, vn.name, true)] : made.includes(vn.id) ? [button('Build', () => vnEditOpen(vn.id))] : [
          button('Update', () => vnAsk(() => game.vnImport(vn.id), (got) => `Updated ${got.name}. Your saves are kept.`)),
          button('Characters', () => openNames(vn.id)),
          ejectCartridgeButton('vn', vn.id, vn.name, false)]),
        ...(vn.cart ? [] : [button('Export', () => openShare('vn', vn.id))]),
        ...(vn.cart ? [] : [button('Delete', () => {
          if (confirm(`Delete ${vn.name} and its saves?`)) vnAsk(async () => ({ state: (await game.act('vnDelete', { id: vn.id })).state }));
        })])));
  });
  return [
    el('h2', { textContent: 'Visual Novel' }),
    el('p', { textContent: 'Write your own visual novel, or play one made with Sudo Make Visual Novel: import the .run, .zip or .json it exports. Nothing in a file is ever run.' }),
    el('div', { className: 'filters' }, (() => {
      const title = el('input', { maxLength: 60, placeholder: 'Name your new story', ariaLabel: 'Name your new story' });
      const add = async () => {
        const got = await vnAsk(() => game.vnNew(title.value));
        if (got) await vnEditOpen(got.id);
      };
      title.onkeydown = (event) => { if (event.key === 'Enter') add(); };
      return el('span', {}, title, button('+ New story', add, 'primary'));
    })(), button('Import a visual novel', async () => {
      if (await vnAsk(() => game.vnImport(null), (got) => `Imported ${got.name}.`)) await openNames(state.vns[state.vns.length - 1].id, true);
    }, 'primary'), insertCartridgeButton()),
    ...(rows.length ? rows : [el('p', { textContent: 'Nothing here yet. It stays blank until you import one.' })]),
    ejectedRows('vn'),
  ];
}

// eslint-disable-next-line no-unused-vars
function vnView() {
  if (sharing.kind === 'vn') return sharePanel();
  if (vnNaming.id) return vnCharacters();
  if (vnEditUi.id && !state.vns.some((v) => v.id === vnEditUi.id)) Object.assign(vnEditUi, { id: null, outline: null });
  if (!vnUi.root) return vnEditUi.id ? vnEditor() : vnLibrary();
  const name = (state.vns.find((v) => v.id === vnUi.id) || { name: '' }).name;
  return [el('div', { className: 'filters' }, button(vnEditUi.id ? '◀ Back to building' : '◀ Visual novels', () => { vnStop(); render(); }), el('strong', { textContent: name })), vnUi.root];
}
