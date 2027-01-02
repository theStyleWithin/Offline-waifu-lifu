// Finds the story inside what Sudo Make Visual Novel exports. The file is only
// read, never run: a Linux program, a Windows zip, a web page or the story itself.
'use strict';
const fs = require('node:fs');
const zlib = require('node:zlib');
const Zip = require('./zip');

const MAX_FILE = 600 * 1024 * 1024;
const MAX_PAGE = 210 * 1024 * 1024;

const refuse = () => new Error('No visual novel was found in that file.');

function storyFromPage(html) {
  const found = /<script type="application\/json" id="story">([\s\S]*?)<\/script>/.exec(html);
  if (!found) throw refuse();
  return found[1];
}

const read = (fd, position, length) => {
  const out = Buffer.alloc(length);
  if (fs.readSync(fd, out, 0, length, position) !== length) throw refuse();
  return out;
};

// Only the page holding the story is unpacked from the Windows zip.
function fromZip(fd, size) {
  const tail = read(fd, Math.max(0, size - 65557), Math.min(size, 65557));
  let end = tail.length - 22;
  while (end >= 0 && tail.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw refuse();
  const length = tail.readUInt32LE(end + 12);
  if (length > 20 * 1024 * 1024) throw refuse();
  const list = read(fd, tail.readUInt32LE(end + 16), length);
  for (let p = 0; p + 46 <= list.length && list.readUInt32LE(p) === 0x02014b50;) {
    const names = list.readUInt16LE(p + 28);
    const name = list.toString('utf8', p + 46, p + 46 + names);
    if (/(^|\/)resources\/app\/game\.html$/.test(name)) {
      const method = list.readUInt16LE(p + 10);
      const packed = list.readUInt32LE(p + 20);
      const at = list.readUInt32LE(p + 42);
      if (packed > MAX_PAGE || (method !== 0 && method !== 8)) throw refuse();
      const head = read(fd, at, 30);
      const data = read(fd, at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), packed);
      return (method ? zlib.inflateRawSync(data, { maxOutputLength: MAX_PAGE }) : data).toString('utf8');
    }
    p += 46 + names + list.readUInt16LE(p + 30) + list.readUInt16LE(p + 32);
  }
  throw refuse();
}

// The Linux program is a shell script with a .tar.gz after it. The runtime in it
// is large, so the archive is read as it unpacks and only the page is kept.
async function fromProgram(file, start) {
  const stream = fs.createReadStream(file, { start }).pipe(zlib.createGunzip());
  let held = Buffer.alloc(0);
  let skip = 0;
  let want = null;
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > 1024 * 1024 * 1024) throw refuse();
    held = held.length ? Buffer.concat([held, chunk]) : chunk;
    for (;;) {
      if (skip) {
        const n = Math.min(skip, held.length);
        held = held.subarray(n);
        skip -= n;
        if (skip) break;
      }
      if (want !== null) {
        if (held.length < want) break;
        return held.subarray(0, want).toString('utf8');
      }
      if (held.length < 512) break;
      const name = held.toString('utf8', 0, 100).replace(/\0[\s\S]*$/, '');
      const size = parseInt(held.toString('latin1', 124, 135), 8) || 0;
      held = held.subarray(512);
      if (name === 'resources/app/game.html') {
        if (size > MAX_PAGE) throw refuse();
        want = size;
      } else skip = Math.ceil(size / 512) * 512;
    }
  }
  throw refuse();
}

// The text of the story's JSON, or, for the Linux program, where its archive starts.
function textOrStart(file) {
  const { size } = fs.statSync(file);
  if (size > MAX_FILE) throw new Error('That file is too big.');
  const fd = fs.openSync(file, 'r');
  try {
    const head = read(fd, 0, Math.min(size, 4096));
    if (head.length >= 4 && head.readUInt32LE(0) === 0x04034b50) {
      // One file of ours, packed by the zip choice; otherwise the Windows program.
      const one = Zip.inside(file);
      return one ? Zip.readZip(file, one, MAX_PAGE).toString('utf8') : storyFromPage(fromZip(fd, size));
    }
    const text = head.toString('latin1');
    const offset = text.startsWith('#!/bin/sh') && /tail -c \+(\d+) /.exec(text);
    if (offset) return Number(offset[1]) - 1;
    if (size > MAX_PAGE) throw refuse();
    const all = fs.readFileSync(fd, 'utf8');
    return all.trimStart().startsWith('<') ? storyFromPage(all) : all;
  } catch (error) {
    if (error.code === 'Z_DATA_ERROR' || error.code === 'Z_BUF_ERROR') throw refuse();
    throw error;
  } finally {
    fs.closeSync(fd);
  }
}

// Returns the story as the text of its JSON.
async function storyText(file) {
  const found = textOrStart(file);
  if (typeof found === 'string') return found;
  try {
    return storyFromPage(await fromProgram(file, found));
  } catch (error) {
    if (error.code === 'Z_DATA_ERROR' || error.code === 'Z_BUF_ERROR') throw refuse();
    throw error;
  }
}

// The same at once, for everything but the Linux program, which is read as it unpacks.
function storyTextNow(file) {
  const found = textOrStart(file);
  return typeof found === 'string' ? found : null;
}

module.exports = { storyText, storyTextNow, MAX_PAGE };
