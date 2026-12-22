/* global Story, state, act, el, button, select, render, say, cardById, artClass, game, view */
// The Story screen: building the table of cards, and walking it.

// `brush` is a card kind, '' to erase, 'move' or 'start', or null to just select.
// `id` is the game that is open, or null for the list of games.
const storyUi = { id: null, mode: 'edit', brush: null, at: null, holding: null, line: 0, turned: new Set() };

const storyNow = () => state.stories.find((s) => s.id === storyUi.id);
// Which progress is showing: real progress when finished, else the playtest.
const runOf = (story) => (story.done ? story.play : story.test);

function openStory(id, mode) {
  Object.assign(storyUi, { id, mode, brush: null, at: null, holding: null, line: 0, turned: new Set() });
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

// The front of a map card. A character standing on it is drawn over the land.
function cardFace(tile) {
  const info = Story.KINDS[tile.kind];
  const who = whoIs(tile);
  return [
    tile.art ? picture(tile.art, 'land') : el('span', { className: 'icon', textContent: info.icon }),
    who ? portrait(who, 'who') : null,
    !who && (tile.lines || tile.text) ? el('span', { className: 'note', textContent: '✎' }) : null,
  ];
}

function cardLabel(tile) {
  const who = whoIs(tile);
  return `${Story.KINDS[tile.kind].name}${who ? ` with ${who.name}` : ''}`;
}

function storyGrid(story, draw) {
  return el('div', { className: 'table' }, ...story.tiles.map((tile, i) => {
    const node = draw(tile, i);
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
  storyUi.at = i;
  say('');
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
    ...state.cards.map((c) => el('option', { value: c.id, textContent: c.name })));
  who.value = tile.unknown ? 'unknown' : tile.cardId || '';
  who.onchange = () => act('storyEdit', save({ cardId: who.value }));
  const talk = el('textarea', { value: (tile.lines || []).join('\n'), rows: 5, ariaLabel: 'Dialogue', placeholder: 'What they say, one line per row' });
  talk.onchange = () => storyQuiet('storyEdit', save({ lines: talk.value }));
  const blocks = el('input', { type: 'checkbox', checked: !!tile.blocks });
  blocks.onchange = () => act('storyEdit', save({ blocks: blocks.checked }));
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', ariaLabel: 'Your own picture for this card' });
  file.onchange = async () => {
    if (file.files[0]) act('storyArt', { id: story.id, index, bytes: new Uint8Array(await file.files[0].arrayBuffer()) });
  };
  panel.append(el('h3', { textContent: `${Story.KINDS[tile.kind].name}${story.start === index ? ' · the piece starts here' : ''}` }),
    el('label', { textContent: 'Narrator' }), narration,
    el('label', { textContent: 'Character' }), who,
    ...(state.cards.length ? [] : [el('small', { textContent: 'Make cards in the Card Maker to put characters here.' })]),
    el('label', { textContent: 'Dialogue' }), talk,
    el('label', { className: 'tick' }, blocks, 'Blocks the way'),
    el('label', { textContent: 'Own picture' }), file,
    ...(tile.art ? [button('Remove picture', () => act('storyEdit', save({ art: '' })))] : []));
  return panel;
}

function playStory(id, restart) {
  openStory(id, 'play');
  act('storyPlay', { id, restart });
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
        button('Back to development', () => act('storyDone', { id: story.id, done: false }))]
      : [button('✎ Build', () => { openStory(story.id, 'edit'); render(); }, 'primary'),
        button('Playtest', () => playStory(story.id, true)),
        button('Mark finished', () => act('storyDone', { id: story.id, done: true }))];
    if (!story.done) for (const node of actions.slice(1)) node.disabled = !Story.playable(story);
    actions.push(button('Export', async () => {
      try {
        say('');
        if (await game.exportStory(story.id)) say(`Exported ${story.title}. Share the file with anyone who has the game.`);
      } catch (error) {
        say(error.message);
      }
    }));
    return el('article', { className: 'game' },
      el('div', {}, el('strong', { textContent: story.title }),
        el('small', { textContent: `${story.done ? 'Finished' : 'In development'} · ${cards} ${cards === 1 ? 'card' : 'cards'}` })),
      el('div', { className: 'filters' }, ...actions, button('Delete', () => {
        if (confirm(`Delete ${story.title} and everything in it?`)) act('storyDelete', { id: story.id });
      })));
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
        render();
        say(`Imported ${got.title}.`);
      } catch (error) {
        say(error.message);
      }
    })),
    ...(rows.length ? rows : [el('p', { textContent: 'No games yet. Name one to get a blank table.' })]),
  ];
}

function storyEditor() {
  const story = storyNow();
  const title = el('input', { value: story.title, maxLength: 60, ariaLabel: 'Story title' });
  title.onchange = () => storyQuiet('storyTitle', { id: story.id, title: title.value });
  const play = button('▶ Playtest', () => playStory(story.id, true), 'primary');
  play.disabled = !Story.playable(story);
  const brush = (label, value) => {
    const node = button(label, () => { Object.assign(storyUi, { brush: value, holding: null }); render(); }, storyUi.brush === value ? 'primary' : '');
    node.ariaPressed = String(storyUi.brush === value);
    return node;
  };
  const empty = !story.tiles.some(Boolean);
  return [
    el('h2', { textContent: 'Build' }),
    ...(story.tiles.some((t) => t && t.unknown)
      ? [el('p', { textContent: 'Cards marked ? held someone else\'s character. Select one and choose who takes their place.' })] : []),
    el('div', { className: 'filters' }, button('◀ My games', () => { openStory(null, 'edit'); render(); }), title, play),
    el('p', { textContent: play.disabled
      ? `${empty ? 'A blank table. Nothing to play yet: you build the world.' : 'Not playable yet.'} Lay some cards, then use Start to choose where your piece begins.`
      : 'Ready to playtest. Your work saves as you go.' }),
    el('div', { className: 'filters brushes' }, brush('👆 Select', null), brush('✋ Move', 'move'), brush('🚩 Start', 'start'), brush('🧽 Eraser', ''),
      ...Object.entries(Story.KINDS).map(([id, info]) => brush(`${info.icon} ${info.name}`, id))),
    el('div', { className: 'town' }, storyGrid(story, (tile, i) => slot(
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
  if (!now || !Story.adjacent(now.at, i) || !Story.walkable(story.tiles[i])) return;
  storyUi.line = 0;
  storyUi.turned = new Set(now.seen);
  act('storyStep', { id: story.id, index: i });
}

// What the card under the piece has to say: the narrator, then the dialogue.
function storyTalk(tile) {
  const who = whoIs(tile);
  const said = [...(tile.text ? [['', tile.text]] : []), ...(tile.lines || []).map((line) => [who ? who.name : '', line])];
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

function storyPlay() {
  const story = storyNow();
  const { at, seen } = runOf(story);
  const out = [
    el('h2', { textContent: story.title }),
    el('div', { className: 'filters' },
      button(story.done ? '◀ My games' : 'Back to building', () => { openStory(story.done ? null : story.id, 'edit'); render(); }),
      button('Start over', () => { if (!story.done || confirm('Lose your progress?')) playStory(story.id, true); }),
      el('small', { textContent: story.done ? 'Your progress is saved.' : 'Playtest' })),
    storyGrid(story, (tile, i) => {
      if (!tile) return slot('bare', 'empty', () => {});
      if (!seen.includes(i)) return slot('down', 'face down', () => walk(i));
      const turning = storyUi.turned.size && !storyUi.turned.has(i) ? 'turning' : '';
      const can = Story.adjacent(at, i) && Story.walkable(tile);
      return slot(`laid ${tile.kind} ${turning} ${can ? 'can' : ''} ${at === i ? 'here' : ''}`,
        `${cardLabel(tile)}${at === i ? ', your piece' : ''}`, () => walk(i),
        ...cardFace(tile), at === i ? el('span', { className: 'piece', textContent: '♟' }) : null);
    }),
    storyTalk(story.tiles[at]),
    el('p', { className: 'hint', textContent: 'Click a card next to your piece, or use the arrow keys.' }),
  ];
  out[2].classList.add('playing');
  // Each card turns over once, not again every time the page is redrawn.
  storyUi.turned = new Set(seen);
  return out;
}

// eslint-disable-next-line no-unused-vars
function storyView() {
  const story = storyNow();
  if (!story) return storyLibrary();
  if (storyUi.mode === 'play' && runOf(story)) return storyPlay();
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
