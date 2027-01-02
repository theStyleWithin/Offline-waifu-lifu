// The rules of the visual novel editor, shared by both versions of the game. What is built
// here is an ordinary visual novel story, the same kind the player reads from an export.
//
// A beginner sees scenes. Each has a background, lines (said by someone, or narration) and
// an ending: the story stops, goes on to a scene, or asks for a choice.
(function (root) {
'use strict';
const MAX_SCENES = 100, MAX_LINES = 200, MAX_CHOICES = 6, MAX_PEOPLE = 24;
const MAX_PICTURE = 5 * 1024 * 1024, MAX_PICTURES = 60 * 1024 * 1024; // of the file, as base64
const COLORS = ['#7c6cff', '#c8437a', '#2f8f6f', '#b86a1e', '#2f74b5', '#8a4fb0', '#a8443c', '#5c7a1f'];
const newId = (p) => p + Math.random().toString(36).slice(2, 10);
const tidy = (value, max) => String(value == null ? '' : value).trim().slice(0, max);
const refuse = (message) => { throw new Error(message); };

const emptyScene = (n) => ({ id: newId('s'), name: `Scene ${n}`, steps: [{ t: 'end', text: '' }] });

function blank(title) {
  const scene = emptyScene(1);
  return {
    made: true, name: tidy(title, 60) || 'My story', w: 1280, h: 720, theme: {}, title: {}, vars: {},
    start: scene.id, images: {}, sounds: {}, chars: {}, scenes: [scene],
  };
}

// A scene's steps as the editor shows them.
function read(scene) {
  const out = { id: scene.id, name: scene.name, bg: '', lines: [], choices: [], next: '' };
  for (const step of scene.steps) {
    if (step.t === 'bg') out.bg = step.img;
    else if (step.t === 'say') out.lines.push({ who: step.who || '', text: step.text });
    else if (step.t === 'choice') out.choices = step.options.map((o) => ({ text: o.text, goto: o.goto || '' }));
    else if (step.t === 'goto') out.next = step.scene;
  }
  return out;
}

// And back into steps the player follows. Who is on stage is worked out from who speaks.
function write(story, view) {
  const steps = [];
  if (view.bg) steps.push({ t: 'bg', img: view.bg, fx: 'fade' });
  for (const ch of Object.keys(story.chars)) steps.push({ t: 'hide', ch });
  const speakers = [...new Set(view.lines.map((l) => l.who).filter((who) => story.chars[who]))];
  const places = [['center'], ['left', 'right'], ['left', 'center', 'right']][speakers.length - 1]
    || ['far-left', 'left', 'center', 'right', 'far-right'];
  const shown = new Set();
  for (const { who, text } of view.lines) {
    if (story.chars[who] && !shown.has(who)) {
      shown.add(who);
      steps.push({ t: 'show', ch: who, sp: 'main', at: places[speakers.indexOf(who) % places.length] });
    }
    steps.push({ t: 'say', who: story.chars[who] ? who : '', text, sprite: '' });
  }
  if (view.choices.length) {
    steps.push({ t: 'choice', prompt: '', options: view.choices.map((c) => ({ text: c.text, goto: c.goto })) });
    steps.push({ t: 'end', text: '' }); // a choice that leads nowhere ends the story
  } else if (view.next) steps.push({ t: 'goto', scene: view.next });
  else steps.push({ t: 'end', text: '' });
  return { id: view.id, name: view.name, steps };
}

// What a screen draws: no pictures' contents, which are large.
function outline(story) {
  return {
    title: story.name,
    start: Math.max(0, story.scenes.findIndex((s) => s.id === story.start)),
    scenes: story.scenes.map(read),
    people: Object.entries(story.chars).map(([id, c]) => ({ id, name: c.name, color: c.color, picture: !!Object.keys(c.sprites).length })),
  };
}

// Pictures are told apart by what they are for, never by the name of the player's file.
// Characters' pictures hang only from `chars` (ids "face…"), backgrounds only from `bg`
// steps (ids "back…"), and no picture is ever both: an export can drop the characters'.
function addPicture(story, name, src, kind) {
  if (!src || !/^data:image\/(png|jpeg|gif|webp);base64,/.test(src)) refuse('Use a PNG, JPG, GIF or WebP picture.');
  if (src.length > MAX_PICTURE * 4 / 3) refuse('That picture is over 5 MB. Make it smaller first.');
  const held = Object.values(story.images).reduce((n, i) => n + i.src.length, 0);
  if (held + src.length > MAX_PICTURES * 4 / 3) refuse('This story has no room for more pictures.');
  const id = newId(kind);
  story.images[id] = { name, src, thumb: '', video: false };
  return id;
}

function prune(story) {
  const used = new Set([story.title && story.title.bg]);
  for (const c of Object.values(story.chars)) for (const id of Object.values(c.sprites)) used.add(id);
  for (const scene of story.scenes) for (const step of scene.steps) if (step.img) used.add(step.img);
  for (const id of Object.keys(story.images)) if (!used.has(id)) delete story.images[id];
}

// One change to a story. Answers with the scene, line or person it made, if any.
// `args.picture` is a data address of a picture file, or empty to take one away.
function apply(story, action, args = {}) {
  let answer = '';
  if (action === 'title') {
    story.name = tidy(args.title, 60) || story.name;
    return answer;
  }
  if (action === 'personAdd') {
    const name = tidy(args.name, 40);
    if (!name) refuse('Type a name.');
    const same = Object.entries(story.chars).find(([, c]) => c.name.toLowerCase() === name.toLowerCase());
    if (same) return same[0];
    const n = Object.keys(story.chars).length;
    if (n >= MAX_PEOPLE) refuse(`A story holds ${MAX_PEOPLE} characters.`);
    const id = newId('c');
    // A card's age goes along, so that whoever is given the role later keeps to the age rule.
    story.chars[id] = { name, color: COLORS[n % COLORS.length], scale: 1, sprites: {}, ...(Number.isInteger(args.age) && { age: args.age }) };
    // Nobody is on stage until a line of theirs is written.
    story.scenes = story.scenes.map((s) => write(story, read(s)));
    return id;
  }
  const views = story.scenes.map(read);
  const at = () => {
    const view = views[args.scene];
    if (!view) refuse('That scene is gone.');
    return view;
  };
  const line = () => at().lines[args.line] || refuse('That line is gone.');
  const choice = () => at().choices[args.choice] || refuse('That choice is gone.');
  const person = () => (Object.hasOwn(story.chars, args.who) ? story.chars[args.who] : refuse('That character is gone.'));
  const target = (id) => (views.some((v) => v.id === id) ? id : '');
  const addScene = () => {
    if (views.length >= MAX_SCENES) refuse(`A story holds ${MAX_SCENES} scenes.`);
    let n = views.length + 1;
    while (views.some((v) => v.name === `Scene ${n}`)) n++;
    views.push(read(emptyScene(n)));
    return views[views.length - 1].id;
  };

  if (action === 'sceneAdd') {
    addScene();
    answer = views.length - 1;
  } else if (action === 'sceneName') at().name = tidy(args.name, 60) || at().name;
  else if (action === 'sceneStart') story.start = at().id;
  else if (action === 'sceneDelete') {
    const gone = at().id;
    if (views.length < 2) refuse('A story needs one scene.');
    views.splice(args.scene, 1);
    for (const v of views) {
      if (v.next === gone) v.next = '';
      for (const c of v.choices) if (c.goto === gone) c.goto = '';
    }
    if (story.start === gone) story.start = views[0].id;
  } else if (action === 'lineAdd') {
    const view = at(), text = tidy(args.text, 600);
    if (!text) return answer;
    if (view.lines.length >= MAX_LINES) refuse(`A scene holds ${MAX_LINES} lines. Start a new scene.`);
    const where = Number.isInteger(args.after) && args.after >= 0 && args.after < view.lines.length ? args.after + 1 : view.lines.length;
    const who = args.who !== undefined ? args.who : (view.lines[where - 1] || {}).who || '';
    view.lines.splice(where, 0, { who: story.chars[who] ? who : '', text });
    answer = where;
  } else if (action === 'lineText') {
    line().text = tidy(args.text, 600);
    if (!line().text) at().lines.splice(args.line, 1);
  } else if (action === 'lineWho') line().who = args.who ? (person(), args.who) : '';
  else if (action === 'lineMove') {
    const lines = at().lines, moved = line(), to = args.line + (args.by < 0 ? -1 : 1);
    if (to < 0 || to >= lines.length) return args.line;
    lines[args.line] = lines[to];
    lines[to] = moved;
    answer = to;
  } else if (action === 'lineDelete') {
    line();
    at().lines.splice(args.line, 1);
  } else if (action === 'choiceAdd') {
    const view = at(), text = tidy(args.text, 200);
    if (!text) return answer;
    if (view.choices.length >= MAX_CHOICES) refuse(`A scene offers ${MAX_CHOICES} choices at most.`);
    // The first choice takes over where the scene already led.
    view.choices.push({ text, goto: view.choices.length ? '' : view.next });
    view.next = '';
  } else if (action === 'choiceText') {
    choice().text = tidy(args.text, 200);
    if (!choice().text) at().choices.splice(args.choice, 1);
  } else if (action === 'choiceDelete') {
    choice();
    at().choices.splice(args.choice, 1);
  } else if (action === 'choiceGoto' || action === 'next') {
    const holder = action === 'next' ? at() : choice();
    const to = args.goto === 'new' ? addScene() : target(args.goto);
    if (action === 'next') holder.next = to;
    else holder.goto = to;
  } else if (action === 'background') at().bg = args.picture ? addPicture(story, 'Background', args.picture, 'back') : '';
  else if (action === 'personName') {
    const name = tidy(args.name, 40);
    if (name) person().name = name;
    // A typed name is not the card's any more, but the age it stood for stays.
  } else if (action === 'personPicture') {
    const one = person();
    one.sprites = args.picture ? { main: addPicture(story, 'Character picture', args.picture, 'face') } : {};
  } else if (action === 'personDelete') {
    person();
    delete story.chars[args.who];
    for (const v of views) for (const l of v.lines) if (l.who === args.who) l.who = '';
  } else refuse('The editor does not know how to do that.');

  story.scenes = views.map((v) => write(story, v));
  prune(story);
  return answer;
}

const api = { blank, outline, apply, MAX_SCENES, MAX_LINES, MAX_CHOICES, MAX_PEOPLE };
if (typeof module !== 'undefined') module.exports = api;
else root.VnEdit = api;
})(this);
