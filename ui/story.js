/* global Story, state, act, el, button, select, render, say, cardById, artClass, game, view */
// The Story screen: building the table of cards, and walking it.

// `brush` is a card kind, '' to erase, 'move' or 'start', or null to just select.
const storyUi = { mode: 'edit', brush: null, at: null, holding: null, line: 0, turned: new Set() };

const storyNow = () => state.story || Story.blank();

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

// The front of a map card. A character standing on it is drawn over the land.
function cardFace(tile) {
  const info = Story.KINDS[tile.kind];
  const who = tile.cardId ? cardById(tile.cardId) : null;
  return [
    tile.art ? picture(tile.art, 'land') : el('span', { className: 'icon', textContent: info.icon }),
    who ? picture(who.art, 'who') : null,
    !who && (tile.lines || tile.text) ? el('span', { className: 'note', textContent: '✎' }) : null,
  ];
}

function cardLabel(tile) {
  const who = tile.cardId ? cardById(tile.cardId) : null;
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
      if (from !== i) { act('storyMove', { from, to: i }); return; }
    }
  } else if (brush === 'start') { act('storyStart', { index: i }); return; }
  else if (brush !== null) { act('storyPaint', { index: i, kind: brush }); return; }
  render();
}

function cardEditor(story, index) {
  const panel = el('div', { className: 'panel' });
  const tile = index === null ? null : story.tiles[index];
  if (!tile) {
    panel.append(el('p', { textContent: 'Pick a kind of card, then click the table to lay it down. Choose Select and click a card to write on it.' }));
    return panel;
  }
  const save = (changes) => ({ index, changes });
  const narration = el('textarea', { value: tile.text || '', rows: 3, maxLength: 600, ariaLabel: 'Narrator', placeholder: 'What the narrator says here' });
  narration.onchange = () => storyQuiet('storyEdit', save({ text: narration.value }));
  const who = el('select', { ariaLabel: 'Character on this card' }, el('option', { value: '', textContent: 'Nobody' }),
    ...state.cards.map((c) => el('option', { value: c.id, textContent: c.name })));
  who.value = tile.cardId || '';
  who.onchange = () => act('storyEdit', save({ cardId: who.value }));
  const talk = el('textarea', { value: (tile.lines || []).join('\n'), rows: 5, ariaLabel: 'Dialogue', placeholder: 'What they say, one line per row' });
  talk.onchange = () => storyQuiet('storyEdit', save({ lines: talk.value }));
  const blocks = el('input', { type: 'checkbox', checked: !!tile.blocks });
  blocks.onchange = () => act('storyEdit', save({ blocks: blocks.checked }));
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', ariaLabel: 'Your own picture for this card' });
  file.onchange = async () => {
    if (file.files[0]) act('storyArt', { index, bytes: new Uint8Array(await file.files[0].arrayBuffer()) });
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

function storyEditor() {
  const story = storyNow();
  const title = el('input', { value: story.title, maxLength: 60, ariaLabel: 'Story title' });
  title.onchange = () => storyQuiet('storyTitle', { title: title.value });
  const play = button('▶ Play', () => { Object.assign(storyUi, { mode: 'play', line: 0, turned: new Set() }); act('storyPlay', { restart: false }); }, 'primary');
  play.disabled = !Story.playable(story);
  const brush = (label, value) => {
    const node = button(label, () => { Object.assign(storyUi, { brush: value, holding: null }); render(); }, storyUi.brush === value ? 'primary' : '');
    node.ariaPressed = String(storyUi.brush === value);
    return node;
  };
  const empty = !story.tiles.some(Boolean);
  return [
    el('h2', { textContent: 'Story' }),
    el('div', { className: 'filters' }, title, play, button('Erase story', () => {
      if (confirm('Erase this whole story?')) { Object.assign(storyUi, { at: null, holding: null }); act('storyReset'); }
    })),
    el('p', { textContent: play.disabled
      ? `${empty ? 'A blank table. Nothing to play yet: you build the world.' : 'Not playable yet.'} Lay some cards, then use Start to choose where your piece begins.`
      : 'Ready to play.' }),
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
  const { play } = storyNow();
  if (!play || !Story.adjacent(play.at, i) || !Story.walkable(storyNow().tiles[i])) return;
  storyUi.line = 0;
  storyUi.turned = new Set(play.seen);
  act('storyStep', { index: i });
}

// What the card under the piece has to say: the narrator, then the dialogue.
function storyTalk(tile) {
  const who = tile.cardId ? cardById(tile.cardId) : null;
  const said = [...(tile.text ? [['', tile.text]] : []), ...(tile.lines || []).map((line) => [who ? who.name : '', line])];
  const box = el('div', { className: 'talk' });
  if (who) box.append(picture(who.art, 'face'));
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
  const { at, seen } = story.play;
  const out = [
    el('h2', { textContent: story.title }),
    el('div', { className: 'filters' }, button('Back to the editor', () => { storyUi.mode = 'edit'; say(''); render(); }),
      button('Start over', () => { Object.assign(storyUi, { line: 0, turned: new Set() }); act('storyPlay', { restart: true }); })),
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
  if (storyUi.mode === 'play' && storyNow().play) return storyPlay();
  storyUi.mode = 'edit';
  return storyEditor();
}

document.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -Story.WIDTH, ArrowDown: Story.WIDTH }[e.key];
  if (!by || view !== 'story' || storyUi.mode !== 'play' || !state || !state.story || !state.story.play) return;
  e.preventDefault();
  if (!e.repeat) walk(state.story.play.at + by);
});
