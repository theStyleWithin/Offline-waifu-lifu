// What of a visual novel may be shared. A friend's characters stay home, so nothing with a
// picture or a sound in it goes unless the exporter ticks it, and what is character or card art
// cannot be ticked. What goes loses its file name, its ids and its hidden details.
'use strict';
const picmeta = require('./picmeta');

const VOICE = /voice|speech|dialog|(^|[^a-z])(vo|line)([^a-z]|$)/i;
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const says = (words, name) => new RegExp(`(^|[^\\p{L}])${escape(name)}($|[^\\p{L}])`, 'iu').test(words);

// A picture as it would be sent, which is also how two copies of one picture are known.
const picture = (src) => picmeta.strip(Buffer.from(String(src).slice(String(src).indexOf(',') + 1), 'base64')).toString('base64');

// Changes `story` in place. `keep` holds "i:<picture>" and "s:<sound>" that were ticked,
// `names` the names of characters, and `art` the pictures (as data or base64) of every character
// and card. Answers with everything the story has, for the exporter to choose from.
function strip(story, keep, names, art) {
  const steps = story.scenes.flatMap((scene) => scene.steps.map((step) => ({ step, scene: scene.name })));
  const taken = new Set([...art, ...Object.values(story.chars).flatMap((c) => Object.values(c.sprites))
    .map((id) => story.images[id] && story.images[id].src)].filter(Boolean).map(picture).filter(Boolean));
  const calls = [...new Set(names.flatMap((name) => [name, name.split(' ')[0]]).filter((name) => name.length > 2))];
  const media = [];
  const offer = (entry) => {
    entry.on = !entry.blocked && keep.has(entry.id);
    media.push(entry);
    return entry.on;
  };

  const images = {};
  const pictures = new Map();
  for (const [id, image] of Object.entries(story.images)) {
    const use = steps.find(({ step }) => (step.t === 'bg' || step.t === 'cg') && step.img === id);
    const where = use ? use.scene : story.title.bg === id ? 'title screen' : '';
    if (image.video) {
      offer({ id: `i:${id}`, kind: 'picture', label: `Video "${image.name}"`, blocked: 'videos are not shared' });
      continue;
    }
    const clean = picture(image.src);
    const head = image.src.slice(0, image.src.indexOf(','));
    const blocked = !clean ? 'its hidden details cannot be removed' : taken.has(clean) ? 'it is character or card art' : !where ? 'no scene shows it' : '';
    const bg = story.title.bg === id || steps.some(({ step }) => step.t === 'bg' && step.img === id);
    const entry = { id: `i:${id}`, kind: 'picture', bg, label: `Picture "${image.name}"${where ? ` (${where})` : ''}`, blocked, thumb: clean ? `${head},${clean}` : '' };
    if (!offer(entry)) continue;
    const fresh = `p${pictures.size + 1}`;
    pictures.set(id, fresh);
    images[fresh] = { name: `Picture ${pictures.size}`, src: `${head},${clean}`, thumb: '', video: false };
  }

  const sounds = {};
  const heard = new Map();
  for (const [id, sound] of Object.entries(story.sounds)) {
    const use = steps.find(({ step }) => step.snd === id);
    const where = use ? use.scene : story.title.music === id ? 'title screen' : '';
    // Capitals run together ("MiraHello") are words of their own.
    const words = `${sound.name} ${sound.from} ${id}`.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
    const clean = picmeta.sound(Buffer.from(sound.data, 'base64'));
    const blocked = VOICE.test(words) ? 'it is named as a voice' : calls.some((name) => says(words, name)) ? 'it is named after a character'
      : !clean ? 'its hidden details cannot be removed (use MP3, WAV or FLAC)' : !where ? 'no scene plays it' : '';
    const what = sound.kind === 'sfx' ? 'Effect' : 'Music';
    if (!offer({ id: `s:${id}`, kind: 'sound', label: `${what} "${sound.name}"${where ? ` (${where})` : ''}`, blocked })) continue;
    const fresh = `a${heard.size + 1}`;
    heard.set(id, fresh);
    sounds[fresh] = { name: `Sound ${heard.size}`, kind: sound.kind, data: clean.toString('base64'), secs: sound.secs, from: '' };
  }

  // Every id is a plain number: the old ones can be file names.
  const people = new Map(Object.keys(story.chars).map((id, i) => [id, `c${i + 1}`]));
  const scenes = new Map(story.scenes.map((scene, i) => [scene.id, `s${i + 1}`]));
  const move = (thing, key, table) => {
    if (thing && key in thing) thing[key] = table.get(thing[key]) || '';
  };
  story.images = images;
  story.sounds = sounds;
  move(story.title, 'bg', pictures);
  move(story.title, 'music', heard);
  move(story, 'start', scenes);
  for (const scene of story.scenes) {
    scene.id = scenes.get(scene.id);
    scene.steps = scene.steps.filter((step) => step.t !== 'movie');
    for (const step of scene.steps) {
      move(step, 'img', pictures);
      move(step, 'snd', heard);
      move(step, 'who', people);
      move(step, 'ch', people);
      for (const key of ['scene', 'then', 'else']) move(step, key, scenes);
      for (const option of step.options || []) move(option, 'goto', scenes);
      if (step.t === 'say') step.sprite = '';
      if (step.t === 'show') step.sp = '';
    }
  }
  story.chars = Object.fromEntries(Object.entries(story.chars).map(([id, c]) => [people.get(id), { ...c, sprites: {} }]));
  return media;
}

module.exports = { strip };
