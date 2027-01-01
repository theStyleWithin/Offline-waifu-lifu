/* global state:writable, el, button, say, render, game, openShare, vnUi, vnPlay */
// Writing a visual novel of your own. The words and the order of things are those of the
// story builder; the rules are src/vnedit.js, and every change is saved as it is made.

const vnEditUi = { id: null, scene: 0, outline: null, made: [], madeFor: null };

// Which novels were written here, asked again whenever the list of novels changes.
function vnMadeList() {
  const key = state.vns.map((v) => v.id).join(' ');
  if (vnEditUi.madeFor !== key) {
    vnEditUi.madeFor = key;
    game.vnMade().then((ids) => { vnEditUi.made = ids; render(); }).catch((error) => say(error.message));
  }
  return vnEditUi.made;
}

async function vnEditOpen(id) {
  try {
    say('');
    Object.assign(vnEditUi, { id, scene: 0, outline: await game.vnOutline(id) });
    render();
  } catch (error) {
    say(error.message);
  }
}

function vnEditClose() {
  Object.assign(vnEditUi, { id: null, outline: null });
  render();
}

// One change, saved at once. `quiet` leaves the screen as it is, for words being typed.
async function vnChange(action, args = {}, quiet = false) {
  const { id } = vnEditUi;
  try {
    say('');
    const got = await game.vnEdit(id, action, args);
    if (!got) return null;
    state = got.state;
    const outline = await game.vnOutline(id);
    if (vnEditUi.id !== id) return got;
    vnEditUi.outline = outline;
    if (!quiet) render();
    return got;
  } catch (error) {
    say(error.message);
    return null;
  }
}

// A box of words, saved while typing as well as on leaving it. Emptying it is left until then.
function vnWords(value, max, label, save) {
  const box = el('input', { value, maxLength: max, ariaLabel: label, placeholder: label, name: label });
  let timer = null;
  box.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { if (box.value.trim()) save(box.value, true); }, 500); };
  box.onchange = () => { clearTimeout(timer); save(box.value, false); };
  return box;
}

function vnSelect(label, options, value, onchange) {
  const node = el('select', { ariaLabel: label, name: label }, ...options.map(([v, textContent]) => el('option', { value: v, textContent })));
  node.value = value;
  node.onchange = () => onchange(node.value);
  return node;
}

// Asks first, with the answer that loses nothing already chosen.
function vnSure(question, then) {
  const box = el('dialog', { className: 'game' });
  const close = (yes) => { box.close(); box.remove(); if (yes) then(); };
  const no = button('No', () => close(false));
  box.append(el('p', { textContent: question }), el('div', { className: 'filters' }, no, button('Yes', () => close(true))));
  box.oncancel = () => box.remove();
  document.body.append(box);
  box.showModal();
  no.focus();
}

const vnOff = (node, off) => { node.disabled = !!off; return node; };
const vnRow = (...children) => el('div', { className: 'filters' }, ...children);

function vnLine(story, line, i, count) {
  const scene = vnEditUi.scene;
  const people = [['', 'Narrator'], ...story.people.map((p) => [p.id, p.name])];
  return el('article', { className: 'game' }, vnRow(
    vnSelect(`Who says line ${i + 1}`, people, line.who, (who) => vnChange('lineWho', { scene, line: i, who })),
    vnWords(line.text, 600, `Line ${i + 1} (empty to remove)`, (text, quiet) => vnChange('lineText', { scene, line: i, text }, quiet)),
    vnOff(button('Move up', () => vnChange('lineMove', { scene, line: i, by: -1 })), i === 0),
    vnOff(button('Move down', () => vnChange('lineMove', { scene, line: i, by: 1 })), i === count - 1),
    button('+ Add line after this', () => vnChange('lineAdd', { scene, after: i, text: 'New line' })),
    button('Remove line', () => vnSure('Remove this line?', () => vnChange('lineDelete', { scene, line: i })))));
}

function vnEnding(story, view) {
  const scene = vnEditUi.scene;
  const places = [['', 'The story ends'], ...story.scenes.map((s) => [s.id, s.name]), ['new', '+ New scene']];
  const add = vnWords('', 200, 'Type a choice to add it', () => {});
  add.oninput = null;
  add.onchange = () => vnChange('choiceAdd', { scene, text: add.value });
  return [
    el('h3', { textContent: 'After the last line' }),
    ...(view.choices.length ? view.choices.map((choice, i) => vnRow(
      vnWords(choice.text, 200, `Choice ${i + 1} (empty to remove)`, (text, quiet) => vnChange('choiceText', { scene, choice: i, text }, quiet)),
      el('span', { textContent: 'Go to' }),
      vnSelect(`Choice ${i + 1} goes to`, places, choice.goto, (goto) => vnChange('choiceGoto', { scene, choice: i, goto }))))
      : [vnRow(el('span', { textContent: 'Then' }), vnSelect('Then', places, view.next, (goto) => vnChange('next', { scene, goto })))]),
    vnRow(vnOff(add, view.choices.length >= 6)),
  ];
}

function vnPeople(story) {
  const typed = vnWords('', 40, 'Type a name to add a character', () => {});
  typed.oninput = null;
  typed.onchange = () => { if (typed.value.trim()) vnChange('personAdd', { name: typed.value }); };
  const cards = vnSelect('Add one of your cards', [['', '+ From my cards'], ...state.cards.map((c) => [c.id, c.name])], '',
    (cardId) => { if (cardId) vnChange('personAdd', { cardId }); });
  return [
    el('h3', { textContent: 'Characters' }),
    el('p', { textContent: 'Your own names are left out when you export. A character without a picture is shown as a plain shape.' }),
    vnRow(typed, cards),
    ...story.people.map((p) => el('article', { className: 'game' }, vnRow(
      vnWords(p.name, 40, `Name of ${p.name}`, (name, quiet) => vnChange('personName', { who: p.id, name }, quiet)),
      button('Own picture...', () => vnChange('personPicture', { who: p.id, pick: true })),
      vnOff(button('Remove picture', () => vnChange('personPicture', { who: p.id })), !p.picture),
      button('Remove', () => vnSure(`Remove ${p.name}? Their lines stay, read by the narrator.`, () => vnChange('personDelete', { who: p.id })))))),
  ];
}

// eslint-disable-next-line no-unused-vars
function vnEditor() {
  const story = vnEditUi.outline;
  const scene = Math.max(0, Math.min(vnEditUi.scene, story.scenes.length - 1));
  vnEditUi.scene = scene;
  const view = story.scenes[scene];
  const go = (to) => { vnEditUi.scene = to; render(); };
  const written = story.scenes.some((s) => s.lines.length || s.choices.length);
  return [
    vnRow(button('My stories', vnEditClose),
      vnWords(story.title, 60, 'Story title', (title, quiet) => vnChange('title', { title }, quiet)),
      vnOff(button('Playtest', () => vnPlay(vnEditUi.id, true), 'primary'), !written),
      button('Export', () => openShare('vn', vnEditUi.id))),
    vnRow(vnOff(button('◀', () => go(scene - 1)), scene === 0),
      vnSelect('Scene', story.scenes.map((s, i) => [String(i), `${s.name}  (${i + 1}/${story.scenes.length})`]), String(scene), (i) => go(Number(i))),
      vnOff(button('▶', () => go(scene + 1)), scene >= story.scenes.length - 1),
      button('+ Add scene', async () => { const got = await vnChange('sceneAdd'); if (got) go(got.result); }),
      vnOff(button('Delete scene', () => vnSure(`Delete ${view.name} and its lines?`, async () => {
        vnEditUi.scene = 0;
        await vnChange('sceneDelete', { scene });
      })), story.scenes.length < 2)),
    vnRow(el('span', { textContent: 'Scene name' }),
      vnWords(view.name, 60, 'Scene name', (name, quiet) => vnChange('sceneName', { scene, name }, quiet)),
      el('span', { textContent: view.bg ? 'Background: picture added' : 'Background: keeps the last one' }),
      button('Own picture...', () => vnChange('background', { scene, pick: true })),
      vnOff(button('Remove picture', () => vnChange('background', { scene })), !view.bg),
      vnOff(button(`Story starts here: ${story.start === scene ? 'yes' : 'no'}`, () => vnChange('sceneStart', { scene })), story.start === scene)),
    ...view.lines.map((line, i) => vnLine(story, line, i, view.lines.length)),
    vnRow(button('+ Add line', () => vnChange('lineAdd', { scene, text: 'New line' }), 'primary')),
    ...vnEnding(story, view),
    ...vnPeople(story),
  ];
}
