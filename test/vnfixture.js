// A tiny visual novel, wrapped the ways Sudo Make Visual Novel exports one.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const picture = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'pixel.png')).toString('base64')}`;

const json = (first = 'The lanterns are lit.') => JSON.stringify({
  app: 'sudo-make-vn', kind: 'vn', v: 1, name: 'Lantern Night', w: 1280, h: 720, theme: {}, title: {}, vars: {}, start: 's1',
  images: { i1: { name: 'sky', src: picture } }, sounds: {}, chars: { c1: { name: 'Hana', color: '#c8437a', sprites: { calm: 'i1' } } },
  scenes: [{ id: 's1', name: 'Start', steps: [
    { t: 'say', who: '', text: first }, { t: 'bg', img: 'i1' }, { t: 'show', ch: 'c1', sp: 'calm', at: 'center' },
    { t: 'say', who: 'c1', text: 'Will you walk with me?' },
    { t: 'choice', options: [{ text: 'Yes', goto: 's2' }, { text: 'No', goto: 's2' }] },
  ] }, { id: 's2', name: 'After', steps: [{ t: 'say', who: 'c1', text: 'Thank you.' }, { t: 'end', text: 'The End' }] }],
});

const page = () => `<!doctype html>\n<html><body><div id="r"></div>\n<script type="application/json" id="story">${json().replace(/</g, '\\u003c')}</script>\n</body></html>`;

function tarEntry(name, data) {
  const head = Buffer.alloc(512);
  head.write(name, 0);
  head.write(data.length.toString(8).padStart(11, '0'), 124);
  return Buffer.concat([head, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}

// The Linux program: a shell header, then a .tar.gz with the runtime and the page.
function program() {
  const tar = Buffer.concat([tarEntry('lantern-night', Buffer.alloc(200000, 7)), tarEntry('resources/app/game.html', Buffer.from(page())), Buffer.alloc(1024)]);
  const header = '#!/bin/sh\nset -e\ntail -c +@@@@@@@ "$0" | tar xz -C "$D"\nexit 1\n';
  return Buffer.concat([Buffer.from(header.replace('@@@@@@@', String(header.length + 1).padStart(7, '0'))), zlib.gzipSync(tar)]);
}

// The Windows zip: only the parts a reader looks at.
function zip() {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, data] of [['Lantern-Night/Lantern-Night.exe', Buffer.alloc(5000, 1)], ['Lantern-Night/resources/app/game.html', Buffer.from(page())]]) {
    const packed = zlib.deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

const exportsOf = () => ({ 'lantern-linux.run': program(), 'Lantern-windows.zip': zip(), 'game.html': Buffer.from(page()), 'story.json': Buffer.from(json()) });

module.exports = { json, exports: exportsOf };
