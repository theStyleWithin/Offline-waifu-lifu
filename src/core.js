// Game rules. No file, window or network access, so it runs in the app and in tests.
(function (root) {
  'use strict';

  const RARITIES = [
    { name: 'Common', weight: 50, price: 10, color: '#9aa3ad' },
    { name: 'Uncommon', weight: 28, price: 25, color: '#4cc25a' },
    { name: 'Rare', weight: 14, price: 60, color: '#3b8cff' },
    { name: 'Epic', weight: 6, price: 150, color: '#a35bff' },
    { name: 'Legendary', weight: 2, price: 500, color: '#ffb31f' },
  ];
  const ELEMENTS = ['None', 'Fire', 'Water', 'Wind', 'Earth', 'Light', 'Dark', 'Metal', 'Nature', 'Electric', 'Ice', 'Music'];
  const TRAITS = ['Strong', 'Perceptive', 'Enduring', 'Charismatic', 'Intelligent', 'Agile', 'Lucky'];
  const NATURES = ['Bashful', 'Calm', 'Cheerful', 'Docile', 'Impish', 'Jolly', 'Modest', 'Quiet', 'Relaxed', 'Serious', 'Timid'];
  const PARTY_SIZE = 6;
  const ART_NAME = /^[a-z0-9-]+\.(png|jpg|gif|webp)$/;
  const ID = /^[a-z0-9-]+$/;

  function emptyState() {
    return { version: 1, gold: 0, cards: [], characters: [], party: Array(PARTY_SIZE).fill(null), encounter: null };
  }

  function text(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max);
  }

  function oneOf(value, list) {
    return list.includes(value) ? value : list[0];
  }

  function count(value) {
    return Number.isInteger(value) && value > 0 ? value : 0;
  }

  function tagList(value) {
    const parts = Array.isArray(value) ? value : String(value || '').split(',');
    return [...new Set(parts.map((t) => text(t, 30).toLowerCase()).filter(Boolean))].slice(0, 20);
  }

  function cardFields(input) {
    const name = text(input.name, 60);
    if (!name) throw new Error('A card needs a name.');
    if (!ART_NAME.test(input.art || '')) throw new Error('A card needs a picture.');
    return {
      name,
      artist: text(input.artist, 60),
      rarity: oneOf(input.rarity, RARITIES.map((r) => r.name)),
      element: oneOf(input.element, ELEMENTS),
      trait: oneOf(input.trait, TRAITS),
      nature: oneOf(input.nature, NATURES),
      tags: tagList(input.tags),
      art: input.art,
    };
  }

  const findCard = (state, id) => state.cards.find((c) => c.id === id);

  function saveCard(state, input, newId, now) {
    const fields = cardFields(input);
    if (!input.id) {
      state.cards.push({ id: newId(), ...fields, minted: 0, createdAt: now });
      return;
    }
    const card = findCard(state, input.id);
    if (!card) throw new Error('That card no longer exists.');
    Object.assign(card, fields);
  }

  function deleteCard(state, id) {
    const gone = new Set(state.characters.filter((c) => c.cardId === id).map((c) => c.id));
    state.cards = state.cards.filter((c) => c.id !== id);
    state.characters = state.characters.filter((c) => !gone.has(c.id));
    state.party = state.party.map((p) => (gone.has(p) ? null : p));
    if (state.encounter && state.encounter.cardId === id) state.encounter = null;
  }

  // Picks a rarity by weight among those you have cards for, then a card of that rarity.
  function draw(state, rng) {
    if (state.encounter || !state.cards.length) return;
    const present = RARITIES.filter((r) => state.cards.some((c) => c.rarity === r.name));
    let roll = rng() * present.reduce((sum, r) => sum + r.weight, 0);
    const rarity = present.find((r) => (roll -= r.weight) < 0) || present[present.length - 1];
    const pool = state.cards.filter((c) => c.rarity === rarity.name);
    const card = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
    card.minted += 1;
    state.encounter = { cardId: card.id, serial: card.minted };
  }

  function resolve(state, choice, newId, now) {
    const met = state.encounter;
    if (!met) throw new Error('There is nobody to choose.');
    if (choice === 'keep') {
      state.characters.push({ id: newId(), cardId: met.cardId, serial: met.serial, level: 1, obtainedAt: now });
    } else if (choice === 'sell') {
      const card = findCard(state, met.cardId);
      state.gold += RARITIES.find((r) => r.name === card.rarity).price;
    } else if (choice !== 'discard') {
      throw new Error('Unknown choice.');
    }
    state.encounter = null;
  }

  function setParty(state, slot, characterId) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= PARTY_SIZE) throw new Error('No such party slot.');
    if (characterId !== null && !state.characters.some((c) => c.id === characterId)) {
      throw new Error('That character is not in your collection.');
    }
    state.party = state.party.map((p) => (p === characterId ? null : p));
    state.party[slot] = characterId;
  }

  // Characters joined with their cards, filtered and sorted for the collection screen.
  function collection(state, { search = '', rarity = '', element = '', trait = '', nature = '', sort = 'newest' } = {}) {
    const needle = search.trim().toLowerCase();
    const rank = (r) => RARITIES.findIndex((x) => x.name === r);
    const rows = state.characters
      .map((ch, order) => ({ ...ch, order, card: findCard(state, ch.cardId) }))
      .filter(({ card }) =>
        (!needle || [card.name, card.artist, ...card.tags].some((v) => v.toLowerCase().includes(needle))) &&
        (!rarity || card.rarity === rarity) &&
        (!element || card.element === element) &&
        (!trait || card.trait === trait) &&
        (!nature || card.nature === nature));
    const by = {
      newest: (a, b) => b.order - a.order,
      oldest: (a, b) => a.order - b.order,
      name: (a, b) => a.card.name.localeCompare(b.card.name) || a.serial - b.serial,
      rarity: (a, b) => rank(b.card.rarity) - rank(a.card.rarity) || a.card.name.localeCompare(b.card.name),
    };
    return rows.sort(by[sort] || by.newest);
  }

  // Rebuilds a save from untrusted data (a file on disk or a restored backup).
  function normalize(raw) {
    if (!raw || raw.version !== 1 || !Array.isArray(raw.cards) || !Array.isArray(raw.characters)) {
      throw new Error('This is not a save from this game.');
    }
    const state = emptyState();
    state.gold = count(raw.gold);
    for (const c of raw.cards) {
      if (!ID.test(c.id || '') || findCard(state, c.id)) throw new Error('The save has a damaged card.');
      state.cards.push({ id: c.id, ...cardFields(c), minted: count(c.minted), createdAt: count(c.createdAt) });
    }
    for (const c of raw.characters) {
      if (!ID.test(c.id || '') || !findCard(state, c.cardId)) continue;
      state.characters.push({ id: c.id, cardId: c.cardId, serial: count(c.serial), level: count(c.level) || 1, obtainedAt: count(c.obtainedAt) });
    }
    (Array.isArray(raw.party) ? raw.party : []).slice(0, PARTY_SIZE).forEach((id, slot) => {
      if (state.characters.some((c) => c.id === id)) setParty(state, slot, id);
    });
    const met = raw.encounter;
    if (met && findCard(state, met.cardId)) state.encounter = { cardId: met.cardId, serial: count(met.serial) };
    return state;
  }

  const api = { RARITIES, ELEMENTS, TRAITS, NATURES, PARTY_SIZE, ART_NAME, emptyState, saveCard, deleteCard, draw, resolve, setParty, collection, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Core = api;
})(this);
