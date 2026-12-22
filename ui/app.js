/* global Core, game */
'use strict';

let state;
let view = 'swiper';
let editing = null;
const filters = { search: '', rarity: '', element: '', trait: '', nature: '', sort: 'newest' };
const $ = (selector) => document.querySelector(selector);

// Builds elements with textContent only, so card text is never read as markup.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== ''));
  return node;
}

const button = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
const say = (message) => { $('#message').textContent = message; };
const cardById = (id) => state.cards.find((c) => c.id === id);

function select(name, options, value, blank) {
  const node = el('select', { name, ariaLabel: name });
  if (blank) node.append(el('option', { value: '', textContent: blank }));
  for (const option of options) node.append(el('option', { value: option, textContent: option }));
  node.value = value;
  return node;
}

async function act(action, args) {
  try {
    say('');
    state = await game.act(action, args);
    render();
    return true;
  } catch (error) {
    say(error.message);
    return false;
  }
}

function tile(card, title, ...extra) {
  const node = el('article', { className: 'card' },
    el('img', { src: `art://card/${card.art}`, alt: card.name }),
    el('div', { className: 'body' },
      el('strong', { textContent: title }),
      el('small', { textContent: `${card.rarity} · ${card.element} · ${card.trait} · ${card.nature}` }),
      el('small', { textContent: card.artist ? `Art: ${card.artist}` : '' }),
      ...extra));
  node.style.setProperty('--rarity', Core.RARITIES.find((r) => r.name === card.rarity).color);
  return node;
}

const views = {
  swiper() {
    const out = [el('h2', { textContent: 'Swiper' })];
    if (!state.cards.length) {
      return [...out, el('p', { textContent: 'You have no cards yet. Make your first one and someone will show up here.' }),
        button('Make a card', () => show('cards'), 'primary')];
    }
    const met = state.encounter;
    if (!met) return out;
    const card = cardById(met.cardId);
    const node = tile(card, `${card.name} #${met.serial}`);
    node.classList.add('swiper');
    let start = null;
    node.onpointerdown = (e) => { start = e.clientX; node.setPointerCapture(e.pointerId); };
    node.onpointermove = (e) => {
      if (start !== null) node.style.transform = `translateX(${e.clientX - start}px) rotate(${(e.clientX - start) / 25}deg)`;
    };
    node.onpointercancel = () => { start = null; node.style.transform = ''; };
    node.onpointerup = (e) => {
      if (start === null) return;
      const moved = e.clientX - start;
      start = null;
      node.style.transform = '';
      if (Math.abs(moved) > 120) choose(moved > 0 ? 'keep' : 'discard');
    };
    const price = Core.RARITIES.find((r) => r.name === card.rarity).price;
    out.push(node, el('div', { className: 'choices' },
      button('🗑 Discard (←)', () => choose('discard')),
      button(`$ Sell for ${price} (↓)`, () => choose('sell')),
      button('♥ Keep (→)', () => choose('keep'), 'primary')));
    return out;
  },

  party() {
    const owned = Core.collection(state, { sort: 'name' });
    const slots = state.party.map((id, slot) => {
      const picker = el('select', { ariaLabel: `Slot ${slot + 1}` }, el('option', { value: '', textContent: 'Empty' }),
        ...owned.map((c) => el('option', { value: c.id, textContent: `${c.card.name} #${c.serial}` })));
      picker.value = id || '';
      picker.onchange = () => act('setParty', { slot, characterId: picker.value || null });
      const member = owned.find((c) => c.id === id);
      return member
        ? tile(member.card, `${member.card.name} #${member.serial} · Lv.${member.level}`, picker)
        : el('article', { className: 'card empty' }, el('div', { className: 'body' }, el('strong', { textContent: `Slot ${slot + 1}` }), picker));
    });
    return [el('h2', { textContent: 'My Party' }), el('div', { className: 'grid' }, ...slots)];
  },

  collection() {
    const grid = el('div', { className: 'grid' });
    const total = el('p');
    const fill = () => {
      const rows = Core.collection(state, filters);
      total.textContent = `${rows.length} of ${state.characters.length}`;
      grid.replaceChildren(...rows.map((c) => tile(c.card, `${c.card.name} #${c.serial} · Lv.${c.level}`)));
    };
    const bar = el('div', { className: 'filters' },
      el('input', { name: 'search', placeholder: 'Search name, artist or tag', value: filters.search }),
      select('rarity', Core.RARITIES.map((r) => r.name), filters.rarity, 'Any rarity'),
      select('element', Core.ELEMENTS, filters.element, 'Any element'),
      select('trait', Core.TRAITS, filters.trait, 'Any trait'),
      select('nature', Core.NATURES, filters.nature, 'Any nature'),
      select('sort', ['newest', 'oldest', 'name', 'rarity'], filters.sort));
    bar.oninput = (e) => { filters[e.target.name] = e.target.value; fill(); };
    fill();
    return [el('h2', { textContent: 'Collection' }), bar, total, grid];
  },

  cards() {
    const card = cardById(editing) || {};
    const fields = {
      name: el('input', { name: 'name', value: card.name || '', required: true, maxLength: 60 }),
      picture: el('input', { name: 'picture', type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', required: !card.id }),
      artist: el('input', { name: 'artist', value: card.artist || '', maxLength: 60 }),
      rarity: select('rarity', Core.RARITIES.map((r) => r.name), card.rarity || 'Common'),
      element: select('element', Core.ELEMENTS, card.element || 'None'),
      trait: select('trait', Core.TRAITS, card.trait || 'Strong'),
      nature: select('nature', Core.NATURES, card.nature || 'Bashful'),
      tags: el('input', { name: 'tags', value: (card.tags || []).join(', '), placeholder: 'comma, separated' }),
    };
    const form = el('form');
    for (const [label, input] of Object.entries(fields)) {
      input.id = `field-${label}`;
      form.append(el('label', { htmlFor: input.id, textContent: label[0].toUpperCase() + label.slice(1) }), input);
    }
    form.append(el('button', { className: 'primary', textContent: card.id ? 'Save changes' : 'Create card' }));
    if (card.id) form.append(button('Cancel', () => { editing = null; render(); }));
    form.onsubmit = async (e) => {
      e.preventDefault();
      const file = fields.picture.files[0];
      const values = Object.fromEntries(Object.entries(fields).filter(([k]) => k !== 'picture').map(([k, v]) => [k, v.value]));
      const submit = form.querySelector('button.primary');
      submit.disabled = true;
      const previous = editing;
      editing = null;
      const saved = await act('saveCard', {
        card: { ...values, id: card.id, art: card.art },
        bytes: file ? new Uint8Array(await file.arrayBuffer()) : null,
      });
      if (saved) say(`Saved ${values.name}.`);
      else { editing = previous; submit.disabled = false; }
    };
    const list = state.cards.map((c) => tile(c, c.name, el('div', { className: 'row' },
      button('Edit', () => { editing = c.id; render(); $('main').scrollTop = 0; }),
      button('Delete', () => {
        if (confirm(`Delete ${c.name} and every copy you own?`)) { editing = null; act('deleteCard', { id: c.id }); }
      }))));
    return [el('h2', { textContent: card.id ? `Edit ${card.name}` : 'Card Maker' }), form, el('div', { className: 'grid' }, ...list)];
  },

  backup() {
    return [
      el('h2', { textContent: 'Backup' }),
      el('p', { textContent: 'Your game stays on this computer. A backup is one file with your progress and pictures.' }),
      el('div', { className: 'filters' },
        button('Save a backup', async () => {
          try { if (await game.backup()) say('Backup saved.'); } catch (error) { say(error.message); }
        }, 'primary'),
        button('Restore a backup', async () => {
          if (!confirm('Replace your current game with a backup?')) return;
          try {
            const restored = await game.restore();
            if (restored) { state = restored; editing = null; render(); say('Backup restored.'); }
          } catch (error) { say(error.message); }
        })),
    ];
  },
};

let choosing = false;
async function choose(choice) {
  if (choosing || !state.encounter) return;
  choosing = true;
  await act('resolve', { choice });
  choosing = false;
}

function render() {
  if (view === 'swiper' && !state.encounter && state.cards.length) { act('draw'); return; }
  $('#view').replaceChildren(...views[view]());
  $('#gold').textContent = `${state.gold} gold`;
  for (const node of document.querySelectorAll('nav button')) node.classList.toggle('active', node.dataset.view === view);
}

function show(name) {
  view = name;
  editing = null;
  say('');
  render();
}

for (const node of document.querySelectorAll('nav button')) node.onclick = () => show(node.dataset.view);

document.addEventListener('keydown', (e) => {
  const choice = { ArrowLeft: 'discard', ArrowRight: 'keep', ArrowDown: 'sell' }[e.key];
  if (view === 'swiper' && choice && !e.repeat) { e.preventDefault(); choose(choice); }
});

game.load().then((loaded) => {
  state = loaded.state;
  render();
  say(loaded.notice);
});
