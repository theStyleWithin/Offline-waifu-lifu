// From Sudo Make Visual Novel (github.com/theStyleWithin/sudo-make-art), Copyright (C) 2026 by Gamehopper,
// used under its licence: "Permission to use, copy, modify, and/or distribute this software for any purpose with or
// without fee is hereby granted." Provided "as is", without warranty. Adapted for Offline Waifu Life.
//
// Reads a "sudo-make-vn" story and rebuilds it from checked parts, so a file from anyone is safe to play.
(function (root) {
'use strict';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), numv = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? clamp(v, lo, hi) : d; };
const str = (v, max) => String(v == null ? '' : v).slice(0, max), colr = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
const ID = /^[A-Za-z0-9_-]{1,24}$/, B64 = /^[A-Za-z0-9+/=]*$/, newId = p => p + Math.random().toString(36).slice(2, 8);
const SIZES = { '1280x720': [1280, 720, 'Widescreen HD (1280×720)'], '1920x1080': [1920, 1080, 'Widescreen Full HD (1920×1080)'], '1024x576': [1024, 576, 'Widescreen small (1024×576)'], '1024x768': [1024, 768, 'Classic 4:3 (1024×768)'] };
const FONTS = [['sans-serif', 'Clean (sans-serif)'], ['serif', 'Book (serif)'], ['monospace', 'Typewriter'], ['cursive', 'Handwriting']];

function cleanStep(o, k) {
  const t = o && o.t, id = (v, d = '') => (ID.test(v) ? v : d);
  switch (t) {
    case 'say': return { t, who: id(o.who), text: str(o.text, 2000), sprite: str(o.sprite, 40) };
    case 'bg': return { t, img: id(o.img), fx: ['fade', 'cut', 'black', 'flash'].includes(o.fx) ? o.fx : 'fade' };
    case 'cg': return { t, img: id(o.img) };
    case 'show': return { t, ch: id(o.ch), sp: str(o.sp, 40), at: ['far-left', 'left', 'center', 'right', 'far-right'].includes(o.at) ? o.at : 'center' };
    case 'hide': return { t, ch: id(o.ch) };
    case 'music': return { t, snd: id(o.snd), fade: numv(o.fade, 0, 20, 1) };
    case 'sfx': return { t, snd: id(o.snd) };
    case 'movie': return { t, vid: id(o.vid) };
    case 'wait': return { t, s: numv(o.s, 0, 30, 1) };
    case 'shake': case 'flash': return { t };
    case 'end': return { t, text: str(o.text, 80) };
    case 'goto': return { t, scene: id(o.scene) };
    case 'set': return { t, v: str(o.v, 30).replace(/[^\w ]/g, ''), op: ['=', '+', '-'].includes(o.op) ? o.op : '=', val: str(o.val, 60) };
    case 'if': return { t, v: str(o.v, 30).replace(/[^\w ]/g, ''), op: ['==', '!=', '>', '<', '>=', '<='].includes(o.op) ? o.op : '==', val: str(o.val, 60), then: id(o.then), else: id(o.else) };
    case 'choice': { const cc = c => (c && c.v ? { v: str(c.v, 30).replace(/[^\w ]/g, ''), op: ['==', '!=', '>', '<', '>=', '<='].includes(c.op) ? c.op : '==', val: str(c.val, 60) } : undefined); return { t, prompt: str(o.prompt, 200), options: (Array.isArray(o.options) ? o.options : []).slice(0, 12).map(p => { const r = { text: str(p && p.text, 200), goto: id(p && p.goto) }; if (p && p.set && p.set.v) r.set = { v: str(p.set.v, 30).replace(/[^\w ]/g, ''), op: ['=', '+', '-'].includes(p.set.op) ? p.set.op : '=', val: str(p.set.val, 60) }; const f = cc(p && p.if); if (f) r.if = f; return r; }) }; }
  }
  return null;
}
function parse(json) {
  const o = JSON.parse(json), bad = () => { throw new Error('Damaged visual novel file'); }; if (!o || o.app !== 'sudo-make-vn' || o.v !== 1) throw new Error('Not a Sudo Make Visual Novel file');
  const images = {}, sounds = {}, chars = {};
  for (const [k, a] of Object.entries(o.images || {})) { if (!ID.test(k) || !a || typeof a.src !== 'string') bad(); const m = /^data:(image\/(?:png|jpeg|gif|webp)|video\/(?:mp4|webm));base64,/.exec(a.src); if (!m || !B64.test(a.src.slice(m[0].length))) bad(); images[k] = { name: str(a.name, 80), src: a.src, thumb: typeof a.thumb === 'string' && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]{0,300000}$/.test(a.thumb) ? a.thumb : '', video: m[1].startsWith('video/') }; }
  for (const [k, a] of Object.entries(o.sounds || {})) { if (!ID.test(k) || !a || typeof a.data !== 'string' || !B64.test(a.data)) bad(); sounds[k] = { name: str(a.name, 80), kind: a.kind === 'sfx' ? 'sfx' : 'music', data: a.data, secs: numv(a.secs, 0, 36000, 0), from: str(a.from, 40) }; }
  for (const [k, c] of Object.entries(o.chars || {})) { if (!ID.test(k) || !c) bad(); const sp = {}; for (const [n, im] of Object.entries(c.sprites || {})) if (ID.test(im) && images[im] && !images[im].video) sp[str(n, 40)] = im; chars[k] = { name: str(c.name, 40) || 'Character', color: colr(c.color, '#7c6cff'), scale: numv(c.scale, 0.3, 2, 1), sprites: sp }; if (Number.isInteger(c.age) && c.age >= 0 && c.age <= 9999) chars[k].age = c.age; }
  if (!Array.isArray(o.scenes) || !o.scenes.length || o.scenes.length > 500) bad(); const seen = new Set();
  const scenes = o.scenes.map(s => { if (!s || !ID.test(s.id) || seen.has(s.id) || !Array.isArray(s.steps) || s.steps.length > 5000) bad(); seen.add(s.id); return { id: s.id, name: str(s.name, 60) || 'Scene', steps: s.steps.map(cleanStep).filter(Boolean) }; });
  const th = o.theme || {}, ti = o.title || {}, vars = {}; for (const [k, v] of Object.entries(o.vars || {})) { const kk = str(k, 30).replace(/[^\w ]/g, ''); if (kk) vars[kk] = typeof v === 'number' ? v : str(v, 60); }
  const sz = SIZES[o.w + 'x' + o.h] ? [o.w, o.h] : [1280, 720];
  return { ...(o.made === true && { made: true }), name: str(o.name, 120) || 'Untitled visual novel', w: sz[0], h: sz[1], theme: { accent: colr(th.accent, '#7c6cff'), box: colr(th.box, '#101424'), boxAlpha: numv(th.boxAlpha, 0.2, 1, 0.82), text: colr(th.text, '#ffffff'), font: FONTS.some(f => f[0] === th.font) ? th.font : 'sans-serif' }, title: { text: str(ti.text, 80), subtitle: str(ti.subtitle, 120), bg: ID.test(ti.bg) ? ti.bg : '', music: ID.test(ti.music) ? ti.music : '' }, vars, start: seen.has(o.start) ? o.start : scenes[0].id, images, sounds, chars, scenes };
}
if (typeof module !== 'undefined') module.exports = { parse };
else root.VnStory = { parse };
})(this);
