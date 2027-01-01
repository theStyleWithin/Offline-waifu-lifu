/* global insertCartridgeButton, ejectCartridgeButton, ejectedRows, bar, Story, state, act, el, button, select, render, say, cardById, artClass, game, view */
// The Story screen: building the table of cards, and walking it.

// `brush` is a card kind, '' to erase, 'move' or 'start', or null to just select.
// `id` is the game that is open, or null for the list of games.
const storyUi = { id: null, mode: 'edit', brush: null, at: null, holding: null, line: 0, target: 0, turned: new Set(),
  // The map being built, and the card waiting to be joined to another.
  map: 0, linking: null };

const storyNow = () => state.stories.find((s) => s.id === storyUi.id);
// Which progress is showing: real progress when finished, else the playtest.
const runOf = (story) => (story.done ? story.play : story.test);

function openStory(id, mode) {
  Object.assign(storyUi, { id, mode, brush: null, at: null, holding: null, line: 0, turned: new Set(), map: 0, linking: null });
  say('');
}

// Saves without drawing the page again, which would swallow the click that
// moved the cursor out of a text box.
async function storyQuiet(action, args) {
  try {
    say('');
    ({ state } = await game.act(action, args));
  } catch (error) {
    say(error.message);
  }
}

const picture = (art, className) => el('img', { src: `art://card/${art}`, alt: '', draggable: false, className: `${className} ${artClass(art)}`.trim() });

// Who stands on a card. A shared game arrives with its characters unknown.
const UNKNOWN = { name: 'Unknown character', art: null };
const whoIs = (tile) => (tile.unknown ? UNKNOWN : tile.cardId ? cardById(tile.cardId) : null);
const portrait = (who, className) => (who.art ? picture(who.art, className) : el('span', { className: `${className} unknown`, textContent: '?' }));

// Age and gender boxes. The last gender choice lets the player type their own.
function traitInputs(value, changed = () => {}) {
  const age = el('input', { type: 'number', min: 0, max: 9999, value: value.age ?? '', ariaLabel: 'Age', placeholder: 'Age' });
  const standard = ['', 'Female', 'Male'];
  const custom = !standard.includes(value.gender || '');
  const gender = el('select', { ariaLabel: 'Gender' },
    ...[['', 'Not set'], ['Female', 'Female'], ['Male', 'Male'], ['own', 'Insert your own']]
      .map(([v, label]) => el('option', { value: v, textContent: label })));
  gender.value = custom ? 'own' : value.gender || '';
  const own = el('input', { value: custom ? value.gender : '', maxLength: 30, ariaLabel: 'Your own gender', placeholder: 'Type it here', hidden: !custom });
  const read = () => ({ age: age.value, gender: gender.value === 'own' ? own.value : gender.value });
  const tell = () => changed(read());
  age.onchange = tell;
  own.onchange = tell;
  gender.onchange = () => {
    own.hidden = gender.value !== 'own';
    if (own.hidden) tell();
    else own.focus();
  };
  return { nodes: [el('label', { textContent: 'Age' }), age, el('label', { textContent: 'Gender' }), gender, own], read };
}

const roleTitle = (role) => [`Role ${role.key.slice(1)}`, role.gender, role.age === undefined ? '' : `age ${role.age}`].filter(Boolean).join(' · ');

// Who plays each role of a shared game.
function storyCast() {
  const story = storyNow();
  return [
    el('h2', { textContent: `Cast of ${story.title}` }),
    el('p', { textContent: 'Pick who plays each role; it fills every card that role is on. Auto-fill matches the gender and age set on your cards.' }),
    el('p', { textContent: 'Unknown characters still play, shown as ?. A role with an age only lists cards of a fitting age.' }),
    el('div', { className: 'filters' }, button('◀ Back', () => { openStory(story.done ? null : story.id, 'edit'); render(); }),
      button('Auto-fill roles', () => act('storyAutoCast', { id: story.id }), 'primary')),
    ...Story.rolesIn(story).map((role) => {
      const picker = el('select', { ariaLabel: `Who plays role ${role.key.slice(1)}` }, el('option', { value: '', textContent: UNKNOWN.name }),
        ...state.cards.filter((c) => Story.fits(role, c)).map((c) => el('option', { value: c.id, textContent: c.name })));
      picker.value = role.cardId;
      picker.onchange = () => act('storyCast', { id: story.id, role: role.key, cardId: picker.value });
      const typed = el('input', { value: role.called || '', maxLength: 40, placeholder: 'or type a name', ariaLabel: `Name for role ${role.key.slice(1)}` });
      typed.onchange = () => act('storyName', { id: story.id, role: role.key, name: typed.value });
      const where = role.count ? `${role.count} ${role.count === 1 ? 'place' : 'places'}` : 'named in the story';
      return el('article', { className: 'game' },
        el('div', {}, el('strong', { textContent: roleTitle(role) }),
          el('small', { textContent: role.line ? `${where} · says “${role.line}”` : where })),
        picker, typed);
    }),
  ];
}

// What is being shared: its names are shown, and more can be added, before the file is written.
const sharing = { kind: null, id: null, extra: [], preview: null };

async function openShare(kind, id) {
  try {
    say('');
    Object.assign(sharing, { kind, id, extra: [], preview: await game.sharePreview(kind, id, []) });
    render();
  } catch (error) {
    say(error.message);
  }
}

// The page may show a picture from its own memory, not from a data address.
const thumbUrl = (src) => {
  const comma = src.indexOf(',');
  const bytes = Uint8Array.from(atob(src.slice(comma + 1)), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: src.slice(5, src.indexOf(';')) }));
};

function sharePanel() {
  const { kind, id, extra, preview } = sharing;
  const close = () => { sharing.kind = null; render(); };
  const tick = async (marks, off) => {
    for (const mark of marks) {
      if (off) extra.splice(extra.indexOf(mark), 1);
      else if (!extra.includes(mark)) extra.push(mark);
    }
    try {
      sharing.preview = await game.sharePreview(kind, id, extra);
      render();
    } catch (error) {
      say(error.message);
    }
  };
  const more = el('input', { maxLength: 60, placeholder: 'A nickname or a name that was missed', ariaLabel: 'A name to hide' });
  const add = el('form', { className: 'filters' }, more, el('button', { textContent: '+ Add' }));
  add.onsubmit = async (e) => {
    e.preventDefault();
    if (!more.value.trim()) return;
    extra.push(more.value.trim());
    try {
      sharing.preview = await game.sharePreview(kind, id, extra);
      render();
    } catch (error) {
      say(error.message);
    }
  };
  return [
    el('h2', { textContent: 'Share' }),
    el('p', { textContent: kind === 'vn' ? 'Character pictures, voices and names stay home. No picture or sound goes unless you include it: check it shows nobody and holds no voice. Your own copy does not change.'
      : 'These names are swapped for [Unknown character] in the file. Your own copy does not change. Nicknames and misspellings are not found: add them here.' }),
    el('ul', {}, ...(preview.rows.length ? preview.rows.map((row) => el('li', {},
      `${row.name}${row.count ? ` → ${row.as} (${row.count})` : ''}${row.kept ? `  ${row.kept} left${row.suggest ? ': part of a name?' : ' as an everyday word'} ` : ''}`,
      ...(row.kept ? [button('Replace too', async () => {
        extra.push(row.name);
        try {
          sharing.preview = await game.sharePreview(kind, id, extra);
          render();
        } catch (error) {
          say(error.message);
        }
      })] : [])))
      : [el('li', { textContent: 'No names were found.' })])),
    el('ul', {}, ...(preview.media || []).map((one) => el('li', {},
      ...(one.thumb ? [el('img', { src: thumbUrl(one.thumb), alt: '', height: 48 }), ' '] : []),
      one.blocked ? `Stays: ${one.label}, ${one.blocked}` : `${one.on ? 'Goes' : 'Stays'}: ${one.label} `,
      ...(one.blocked ? [] : [button(one.on ? 'Remove' : 'Include', () => tick([`keep:${one.id}`], one.on))])))),
    ...(kind === 'vn' ? [button('Include all backgrounds', () => tick(preview.media.filter((one) => one.bg && !one.blocked).map((one) => `keep:${one.id}`)))] : []),
    add,
    el('div', { className: 'filters' }, button('◀ Back', close), button('Export', async () => {
      try {
        say('');
        if (await (kind === 'vn' ? game.vnExport(id, extra) : game.exportStory(id, extra))) {
          close();
          say('Exported.');
        }
      } catch (error) {
        say(error.message);
      }
    }, 'primary')),
  ];
}

// The front of a map card. A character standing on it is drawn over the land.
function cardFace(tile) {
  const info = Story.KINDS[tile.kind];
  const who = whoIs(tile);
  return [
    tile.art ? picture(tile.art, 'land') : el('span', { className: 'icon', textContent: tile.wantsPicture ? `${info.icon}🖼` : info.icon }),
    who ? portrait(who, 'who') : null,
    !who && (tile.lines || tile.text) ? el('span', { className: 'note', textContent: '✎' }) : null,
    tile.foes ? el('span', { className: 'swords', textContent: '⚔' }) : null,
    el('span', { className: 'marks', textContent: `${tile.door === undefined ? '' : '🚪'}${tile.chest ? '🎁' : ''}${tile.needs ? '🔒' : ''}${tile.ending ? '🏁' : ''}` }),
  ];
}

function cardLabel(tile) {
  const who = whoIs(tile);
  const marks = [[tile.foes, 'fight'], [tile.door !== undefined, 'door'], [tile.chest, 'treasure'], [tile.needs, 'locked'], [tile.ending, 'ending'], [tile.wantsPicture, 'needs a picture']]
    .filter(([on]) => on).map(([, word]) => `, ${word}`).join('');
  return `${Story.KINDS[tile.kind].name}${who ? ` with ${who.name}` : ''}${marks}`;
}

// One map of the story. Cards are known by their place among all the maps.
function storyGrid(story, map, draw) {
  return el('div', { className: 'table' }, ...story.tiles.slice(map * Story.SIZE, (map + 1) * Story.SIZE).map((tile, i) => {
    const node = draw(tile, map * Story.SIZE + i);
    const name = `Card ${Math.floor(i / Story.WIDTH) + 1},${(i % Story.WIDTH) + 1}`;
    node.ariaLabel = `${name}: ${node.dataset.label}`;
    return node;
  }));
}

function slot(className, label, onclick, ...children) {
  const node = el('button', { type: 'button', className: `slot ${className}`, onclick }, ...children);
  node.dataset.label = label;
  return node;
}

function editClick(i) {
  const story = storyNow();
  const { brush } = storyUi;
  say('');
  if (storyUi.linking) {
    const { kind, from } = storyUi.linking;
    storyUi.linking = null;
    if (i !== from) {
      act('storyEdit', { id: story.id, index: from, changes: kind === 'door' ? { door: i } : { needs: { at: i } } });
      return;
    }
  }
  storyUi.at = i;
  if (brush === 'move') {
    if (storyUi.holding === null) {
      if (story.tiles[i]) storyUi.holding = i;
    } else {
      const from = storyUi.holding;
      storyUi.holding = null;
      if (from !== i) { act('storyMove', { id: story.id, from, to: i }); return; }
    }
  } else if (brush === 'start') { act('storyStart', { id: story.id, index: i }); return; }
  else if (brush !== null) { act('storyPaint', { id: story.id, index: i, kind: brush }); return; }
  render();
}

const placeName = (story, i) => `card ${Math.floor((i % Story.SIZE) / Story.WIDTH) + 1},${(i % Story.WIDTH) + 1} of ${story.maps[Story.mapOf(i)]}`;

// Doors, treasure, locks and the ending.
function eventEditor(story, index, tile, save) {
  const link = (kind) => { storyUi.linking = { kind, from: index }; render(); };
  const chest = el('input', { value: tile.chest || '', maxLength: 40, ariaLabel: 'Treasure', placeholder: 'An item found here' });
  chest.onchange = () => act('storyEdit', save({ chest: chest.value }));
  const need = el('input', { value: (tile.needs && tile.needs.item) || '', maxLength: 40, ariaLabel: 'Item needed', placeholder: 'An item needed to come here' });
  need.onchange = () => act('storyEdit', save({ needs: { item: need.value } }));
  const locked = el('input', { value: tile.locked || '', maxLength: 600, ariaLabel: 'Words while locked', placeholder: 'What to say while locked' });
  locked.onchange = () => storyQuiet('storyEdit', save({ locked: locked.value }));
  const ending = el('input', { type: 'checkbox', checked: !!tile.ending });
  ending.onchange = () => act('storyEdit', save({ ending: ending.checked }));
  const after = tile.needs && tile.needs.at !== undefined ? tile.needs.at : null;
  return [
    el('h3', { textContent: 'Door' }),
    el('small', { textContent: tile.door === undefined ? 'Joins this card to another, on any map. It leads both ways.' : `Leads to ${placeName(story, tile.door)}.` }),
    button('Pick where it leads', () => link('door')),
    ...(tile.door === undefined ? [] : [button('Remove door', () => act('storyEdit', save({ door: null })))]),
    el('h3', { textContent: 'Treasure' }), chest,
    el('h3', { textContent: 'Locked until' }),
    need,
    el('small', { textContent: after === null ? 'Or ask for another card to be visited first: someone to talk to, or a fight to win.' : `Visit ${placeName(story, after)} first.` }),
    button('Pick a card to visit first', () => link('need')),
    ...(tile.needs ? [button('Remove lock', () => act('storyEdit', save({ needs: null })))] : []),
    ...(tile.needs ? [locked] : []),
    el('label', { className: 'tick' }, ending, 'The story ends here'),
  ];
}

function cardEditor(story, index) {
  const panel = el('div', { className: 'panel' });
  const tile = index === null ? null : story.tiles[index];
  if (!tile) {
    panel.append(el('p', { textContent: 'Pick a kind of card, then click the table to lay it down. Choose Select and click a card to write on it.' }));
    return panel;
  }
  const save = (changes) => ({ id: story.id, index, changes });
  const narration = el('textarea', { value: tile.text || '', rows: 3, maxLength: 600, ariaLabel: 'Narrator', placeholder: 'What the narrator says here' });
  narration.onchange = () => storyQuiet('storyEdit', save({ text: narration.value }));
  const who = el('select', { ariaLabel: 'Character on this card' }, el('option', { value: '', textContent: 'Nobody' }),
    ...(tile.unknown ? [el('option', { value: 'unknown', textContent: UNKNOWN.name })] : []),
    ...state.cards.filter((c) => Story.fits(story.roles[tile.role], c)).map((c) => el('option', { value: c.id, textContent: c.name })));
  who.value = tile.unknown ? 'unknown' : tile.cardId || '';
  who.onchange = () => act('storyEdit', save({ cardId: who.value }));
  const talk = el('textarea', { value: (tile.lines || []).join('\n'), rows: 5, ariaLabel: 'Dialogue', placeholder: 'What they say, one line per row' });
  talk.onchange = () => storyQuiet('storyEdit', save({ lines: talk.value }));
  const blocks = el('input', { type: 'checkbox', checked: !!tile.blocks });
  blocks.onchange = () => act('storyEdit', save({ blocks: blocks.checked }));
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', ariaLabel: 'Your own picture for this card' });
  file.onchange = async () => {
    if (file.files[0]) act('storyArt', { id: story.id, index }, file.files[0]);
  };
  const enemies = Array.from({ length: Story.MAX_FOES }, (_, i) => {
    const foe = (tile.foes || [])[i];
    const label = `Enemy ${i + 1}`;
    const card = el('select', { ariaLabel: `${label} card` }, el('option', { value: '', textContent: 'No card' }),
      ...(foe && foe.unknown ? [el('option', { value: 'unknown', textContent: UNKNOWN.name })] : []),
      ...state.cards.filter((c) => Story.fits(story.roles[foe && foe.role], c)).map((c) => el('option', { value: c.id, textContent: c.name })));
    card.value = foe ? (foe.unknown ? 'unknown' : foe.cardId || '') : '';
    const named = el('input', { value: foe ? foe.name : '', maxLength: 60, placeholder: 'Name (optional)', ariaLabel: `${label} name` });
    const strength = el('select', { ariaLabel: `${label} strength` }, el('option', { value: '0', textContent: 'No enemy' }),
      ...Array.from({ length: 10 }, (__, n) => el('option', { value: String(n + 1), textContent: `Strength ${n + 1}` })));
    strength.value = foe ? String(foe.strength) : '0';
    return { card, named, strength, was: foe };
  });
  // An enemy left as it was stays in its role.
  const allFoes = () => enemies.map((e) => {
    const same = e.was && e.card.value === (e.was.unknown ? 'unknown' : e.was.cardId || '');
    return { cardId: e.card.value, name: e.named.value, strength: Number(e.strength.value), role: same ? e.was.role : undefined };
  });
  for (const enemy of enemies) {
    // Choosing who, before how strong, still makes an enemy.
    enemy.card.onchange = () => {
      if (enemy.card.value && enemy.strength.value === '0') enemy.strength.value = '1';
      act('storyEdit', save({ foes: allFoes() }));
    };
    enemy.named.onchange = () => {
      if (enemy.named.value && enemy.strength.value === '0') enemy.strength.value = '1';
      storyQuiet('storyEdit', save({ foes: allFoes() }));
    };
    enemy.strength.onchange = () => {
      if (enemy.strength.value === '0') { enemy.card.value = ''; enemy.named.value = ''; }
      act('storyEdit', save({ foes: allFoes() }));
    };
  }
  panel.append(el('h3', { textContent: `${Story.KINDS[tile.kind].name}${story.start === index ? ' · the piece starts here' : ''}` }),
    el('label', { textContent: 'Narrator' }), narration,
    el('label', { textContent: 'Character' }), who,
    ...(tile.cardId && cardById(tile.cardId)
      ? traitInputs(cardById(tile.cardId), (values) => act('cardTraits', { id: tile.cardId, ...values })).nodes : []),
    ...(tile.unknown && tile.role ? [el('small', { textContent: roleTitle({ key: tile.role, ...story.roles[tile.role] }) })] : []),
    ...(state.cards.length ? [] : [el('small', { textContent: 'Make cards in the Card Maker to put characters here.' })]),
    el('label', { textContent: 'Dialogue' }), talk,
    el('label', { className: 'tick' }, blocks, 'Blocks the way'),
    el('label', { textContent: 'Own picture' }), file,
    ...(tile.wantsPicture ? [el('small', { textContent: 'This shared story had a picture here. Choose one of your own.' })] : []),
    ...(tile.art ? [button('Remove picture', () => act('storyEdit', save({ art: '' })))] : []),
    el('h3', { textContent: 'Fight' }), el('small', { textContent: 'Landing on this card starts a battle with these.' }),
    ...enemies.flatMap((e) => [el('div', { className: 'foe-row' }, e.card, e.strength, e.named)]),
    ...eventEditor(story, index, tile, save));
  return panel;
}

function playStory(id, restart) {
  const story = state.stories.find((s) => s.id === id);
  const none = Story.hasFights(story) && !story.party.length;
  openStory(id, 'play');
  Promise.resolve(act('storyPlay', { id, restart })).then((ok) => {
    if (ok && none) say('No heroes chosen: an Unknown character fights for you. Pick your own under Heroes.');
  });
}

function showHeroes(id) {
  openStory(id, 'heroes');
  render();
}

const heroName = (hero) => (cardById(hero.cardId) || { name: 'Someone' }).name;

// The game's own party. Nothing done with it touches the collection.
function storyHeroes() {
  const story = storyNow();
  const picker = el('select', { ariaLabel: 'Card to add' }, ...state.cards.map((c) => el('option', { value: c.id, textContent: c.name })));
  const full = story.party.length >= Story.MAX_HEROES;
  const add = button('Add hero', () => act('storyHeroAdd', { id: story.id, cardId: picker.value }));
  add.disabled = full || !state.cards.length;
  return [
    el('h2', { textContent: `Heroes of ${story.title}` }),
    el('div', { className: 'filters' }, button('◀ Back', () => { openStory(story.done ? null : story.id, 'edit'); render(); }),
      button('▶ Play', () => playStory(story.id, !story.done), 'primary')),
    el('p', { textContent: `Up to ${Story.MAX_HEROES}. This party belongs to this game: nothing here changes My Party or your collection.` }),
    el('div', { className: 'filters' }, button('Bring in My Party', () => act('storyBringParty', { id: story.id })), picker, add),
    ...(story.party.length ? story.party.map((hero, slot) => el('article', { className: 'game' },
      el('div', { className: 'resident' }, portrait(cardById(hero.cardId), 'face'),
        el('div', {}, el('strong', { textContent: heroName(hero) }), el('small', { textContent: `Level ${hero.level}` }))),
      button(`Remove ${heroName(hero)}`, () => act('storyHeroRemove', { id: story.id, slot }))))
      : [el('p', { textContent: 'No heroes yet: an Unknown character fights for you.' })]),
  ];
}

function storyLibrary() {
  const box = el('input', { maxLength: 60, placeholder: 'Name your new game', ariaLabel: 'Name of the new game' });
  const form = el('form', { className: 'filters' }, box, el('button', { className: 'primary', textContent: '+ New game' }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      say('');
      let result;
      ({ state, result } = await game.act('storyNew', { title: box.value }));
      openStory(result, 'edit');
      render();
    } catch (error) {
      say(error.message);
    }
  };
  const rows = state.stories.map((story) => {
    const cards = story.tiles.filter(Boolean).length;
    const actions = story.done
      ? [button(story.play ? '▶ Continue' : '▶ Play', () => playStory(story.id, false), 'primary'),
        ...(story.play ? [button('Start over', () => { if (confirm(`Lose your progress in ${story.title}?`)) playStory(story.id, true); })] : []),
        ...(story.cart ? [] : [button('Back to development', () => act('storyDone', { id: story.id, done: false }))])]
      : [button('✎ Build', () => { openStory(story.id, 'edit'); render(); }, 'primary'),
        button('Playtest', () => playStory(story.id, true)),
        button('Mark finished', () => act('storyDone', { id: story.id, done: true }))];
    if (!story.done) for (const node of actions.slice(1)) node.disabled = !Story.playable(story);
    if (story.cart && !story.done) actions.splice(0, actions.length, actions[1]);
    actions.push(button('Heroes', () => showHeroes(story.id)));
    if (Story.rolesIn(story).length) actions.push(button('Cast', () => { openStory(story.id, 'cast'); render(); }));
    if (!story.cart) actions.push(button('Export', () => openShare('story', story.id)));
    if (story.cart || story.done) actions.push(ejectCartridgeButton('story', story.id, story.title, !!story.cart));
    return el('article', { className: 'game' },
      el('div', {}, el('strong', { textContent: story.title }),
        el('small', { textContent: `${story.done ? 'Finished' : 'In development'} · ${cards} ${cards === 1 ? 'card' : 'cards'}` })),
      el('div', { className: 'filters' }, ...actions, ...(story.cart ? [] : [button('Delete', () => {
        if (confirm(`Delete ${story.title} and everything in it?`)) act('storyDelete', { id: story.id });
      })])));
  });
  return [
    el('h2', { textContent: 'Story' }),
    el('p', { textContent: 'Build your own card RPGs. Each game has its own slot and saves as you make it.' }),
    form,
    el('div', { className: 'filters' }, button('Import a game', async () => {
      try {
        say('');
        const got = await game.importStory();
        if (!got) return;
        state = got.state;
        const added = state.stories[state.stories.length - 1];
        const roles = Story.rolesIn(added).length;
        if (roles) openStory(added.id, 'cast');
        render();
        say(`Imported ${got.title}.${roles ? ' Choose who plays its roles.' : ''}`);
      } catch (error) {
        say(error.message);
      }
    }), insertCartridgeButton()),
    ...(rows.length ? rows : [el('p', { textContent: 'No games yet. Name one to get a blank table.' })]),
    ejectedRows('story'),
  ];
}

function storyEditor() {
  const story = storyNow();
  const title = el('input', { value: story.title, maxLength: 60, ariaLabel: 'Story title' });
  title.onchange = () => storyQuiet('storyTitle', { id: story.id, title: title.value });
  const play = button('▶ Playtest', () => playStory(story.id, true), 'primary');
  play.disabled = !Story.playable(story);
  const heroes = button(`Heroes (${story.party.length})`, () => showHeroes(story.id));
  const brush = (label, value) => {
    const node = button(label, () => { Object.assign(storyUi, { brush: value, holding: null }); render(); }, storyUi.brush === value ? 'primary' : '');
    node.ariaPressed = String(storyUi.brush === value);
    return node;
  };
  const empty = !story.tiles.some(Boolean);
  if (storyUi.map >= story.maps.length) storyUi.map = 0;
  const { map } = storyUi;
  const mapTitle = el('input', { value: story.maps[map], maxLength: 60, ariaLabel: 'Map name' });
  mapTitle.onchange = () => act('storyMapName', { id: story.id, map, name: mapTitle.value });
  const show = (i) => { Object.assign(storyUi, { map: i, at: null }); render(); };
  const remove = button('Delete map', () => {
    if (!confirm(`Delete ${story.maps[map]} and every card on it?`)) return;
    Object.assign(storyUi, { map: 0, at: null, holding: null, linking: null });
    act('storyMapDelete', { id: story.id, map });
  });
  remove.disabled = story.maps.length === 1;
  const add = button('+ Add map', () => {
    Object.assign(storyUi, { map: story.maps.length, at: null });
    act('storyMapAdd', { id: story.id });
  });
  add.disabled = story.maps.length >= Story.MAX_MAPS;
  return [
    el('h2', { textContent: 'Build' }),
    ...(story.tiles.some((t) => t && t.unknown)
      ? [el('p', { textContent: 'Cards marked ? held someone else\'s character. Select one and choose who takes their place.' })] : []),
    el('div', { className: 'filters' }, button('◀ My games', () => { openStory(null, 'edit'); render(); }), title, play, heroes),
    el('p', { textContent: play.disabled
      ? `${empty ? 'A blank table. Nothing to play yet: you build the world.' : 'Not playable yet.'} Lay some cards, then use Start to choose where your piece begins.`
      : 'Ready to playtest. Your work saves as you go.' }),
    el('div', { className: 'filters brushes' }, brush('👆 Select', null), brush('✋ Move', 'move'), brush('🚩 Start', 'start'), brush('🧽 Eraser', ''),
      ...Object.entries(Story.KINDS).map(([id, info]) => brush(`${info.icon} ${info.name}`, id))),
    el('div', { className: 'filters maps' }, ...story.maps.map((name, i) => button(name, () => show(i), i === map ? 'primary' : '')), add, mapTitle, remove),
    ...(storyUi.linking ? [el('p', { textContent: `Now click the card ${storyUi.linking.kind === 'door' ? 'the door leads to' : 'to visit first'}. You can switch maps first.` })] : []),
    el('div', { className: 'town' }, storyGrid(story, map, (tile, i) => slot(
      `${tile ? `laid ${tile.kind}` : 'bare'} ${storyUi.at === i || storyUi.holding === i ? 'chosen' : ''}`,
      tile ? `${cardLabel(tile)}${story.start === i ? ', start' : ''}` : 'empty',
      () => editClick(i),
      ...(tile ? cardFace(tile) : []), story.start === i ? el('span', { className: 'flag', textContent: '🚩' }) : null)),
    cardEditor(story, storyUi.at)),
  ];
}

function walk(i) {
  const story = storyNow();
  const now = story && runOf(story);
  if (!now || now.battle || now.ended || !Story.adjacent(now.at, i) || !Story.walkable(story.tiles[i])) return;
  storyUi.line = 0;
  storyUi.turned = new Set(now.seen);
  act('storyStep', { id: story.id, index: i });
}

// What the card under the piece has to say: the narrator, then the dialogue.
function storyTalk(tile) {
  const who = whoIs(tile);
  const filled = (line) => Story.fill(line, storyNow(), state.cards);
  const speaker = who && tile.unknown && tile.role ? filled(`[Unknown character ${tile.role.slice(1)}]`).replace(/^\[|\]$/g, '') : who ? who.name : '';
  const said = [...(tile.text ? [['', filled(tile.text)]] : []), ...(tile.lines || []).map((line) => [speaker, filled(line)])];
  const box = el('div', { className: 'talk' });
  if (who) box.append(portrait(who, 'face'));
  if (!said.length) {
    box.append(el('p', { textContent: 'Nothing stirs here.' }));
    return box;
  }
  const at = Math.min(storyUi.line, said.length - 1);
  const [name, line] = said[at];
  box.append(el('div', {}, name ? el('strong', { textContent: name }) : null, el('p', { textContent: line })));
  if (at < said.length - 1) box.append(button('Next ▸', () => { storyUi.line = at + 1; render(); }, 'primary'));
  return box;
}

// The battle takes the table's place until it is over.
function storyBattle(story, battle) {
  const name = (one) => one.name || (one.unknown ? UNKNOWN.name : (cardById(one.cardId) || { name: 'Someone' }).name);
  const art = (one) => {
    const card = one.cardId ? cardById(one.cardId) : null;
    return card ? picture(card.art, 'face') : el('span', { className: 'face unknown', textContent: one.unknown ? '?' : '👾' });
  };
  if (!battle.foes[storyUi.target] || !battle.foes[storyUi.target].hp) storyUi.target = battle.foes.findIndex((f) => f.hp > 0);
  const fighter = (one, className, onclick) => {
    const node = el(onclick ? 'button' : 'div', { className: `fighter ${className} ${one.hp ? '' : 'down'}`, ...(onclick ? { type: 'button', onclick } : {}) },
      art(one), el('strong', { textContent: name(one) }), bar(`${one.hp}/${one.max} HP`, one.hp, one.max));
    return node;
  };
  const actor = battle.heroes[battle.turn];
  return [
    el('h2', { textContent: `Battle · ${story.title}` }),
    el('p', { className: 'side-name', textContent: 'Enemies' }),
    el('div', { className: 'fighters' }, ...battle.foes.map((f, i) => {
      const node = fighter(f, i === storyUi.target ? 'chosen' : '', () => { storyUi.target = i; render(); });
      node.disabled = !f.hp;
      node.ariaLabel = `Target ${name(f)}, ${f.hp} of ${f.max} HP`;
      return node;
    })),
    el('p', { className: 'side-name', textContent: 'Your heroes' }),
    el('div', { className: 'fighters' }, ...battle.heroes.map((h, i) => fighter(h, i === battle.turn ? 'turn' : ''))),
    el('div', { className: 'talk' }, el('div', {},
      el('strong', { textContent: `${name(actor)}'s turn · Gems ${'◆'.repeat(battle.gems) || 'none'}` }),
      el('div', { className: 'filters' }, ...Object.entries(Story.MOVES).map(([move, info]) => {
        const node = button(`${info.name}${info.cost ? ` ◆${info.cost}` : ''}`,
          () => act('storyFight', { id: story.id, move, target: storyUi.target }), move === 'strike' ? 'primary' : '');
        node.title = info.about;
        node.disabled = battle.gems < info.cost;
        return node;
      }), button('Flee', () => act('storyFlee', { id: story.id }))),
      el('ul', { className: 'log' }, ...battle.log.map((line) => el('li', { textContent: line }))))),
    el('p', { className: 'hint', textContent: 'Click an enemy to aim at it.' }),
  ];
}

function storyPlay() {
  const story = storyNow();
  const { at, seen, beaten, opened, items, ended, battle } = runOf(story);
  if (battle) return storyBattle(story, battle);
  const map = Story.mapOf(at);
  const out = [
    el('h2', { textContent: story.maps.length > 1 ? `${story.title} · ${story.maps[map]}` : story.title }),
    el('div', { className: 'filters' },
      button(story.done ? '◀ My games' : 'Back to building', () => { openStory(story.done ? null : story.id, 'edit'); render(); }),
      button('Start over', () => { if (!story.done || confirm('Lose your progress?')) playStory(story.id, true); }),
      el('small', { textContent: story.done ? 'Your progress is saved.' : 'Playtest' })),
    storyGrid(story, map, (tile, i) => {
      if (!tile) return slot('bare', 'empty', () => {});
      if (!seen.includes(i)) return slot('down', 'face down', () => walk(i));
      const turning = storyUi.turned.size && !storyUi.turned.has(i) ? 'turning' : '';
      const can = !ended && Story.adjacent(at, i) && Story.walkable(tile);
      return slot(`laid ${tile.kind} ${turning} ${can ? 'can' : ''} ${at === i ? 'here' : ''}`,
        `${cardLabel(tile)}${at === i ? ', your piece' : ''}`, () => walk(i),
        // Only the maker sees where the locks and the ending are.
        ...cardFace({ ...tile, foes: beaten.includes(i) ? undefined : tile.foes, needs: undefined, ending: false, chest: opened.includes(i) ? '' : tile.chest }), at === i ? el('span', { className: 'piece', textContent: '♟' }) : null);
    }),
    storyTalk(story.tiles[at]),
    ...(items.length ? [el('p', { textContent: `Carrying: ${items.map((one) => Story.fill(one, story, state.cards)).join(', ')}` })] : []),
    ended ? el('div', { className: 'ending' }, el('h2', { textContent: 'The End' }))
      : el('p', { className: 'hint', textContent: 'Click a card next to your piece, or use the arrow keys.' }),
  ];
  out[2].classList.add('playing');
  // Each card turns over once, not again every time the page is redrawn.
  storyUi.turned = new Set(seen);
  return out;
}

// eslint-disable-next-line no-unused-vars
function storyView() {
  if (sharing.kind === 'story') return sharePanel();
  const story = storyNow();
  if (!story) return storyLibrary();
  if (storyUi.mode === 'play' && runOf(story)) return storyPlay();
  if (storyUi.mode === 'heroes') return storyHeroes();
  if (storyUi.mode === 'cast') return storyCast();
  // A finished game is played, not edited.
  if (story.done) return storyLibrary();
  storyUi.mode = 'edit';
  return storyEditor();
}

document.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -Story.WIDTH, ArrowDown: Story.WIDTH }[e.key];
  const story = view === 'story' && storyUi.mode === 'play' && state ? storyNow() : null;
  if (!by || !story || !runOf(story)) return;
  e.preventDefault();
  if (!e.repeat) walk(runOf(story).at + by);
});
