// The zip choice for backups and ejects: one file inside, made a piece at a time so a
// large one does not have to fit in memory. The name inside is never used as a path.
'use strict';
const fs = require('node:fs');
const zlib = require('node:zlib');
const { temp, crc32 } = require('./safe-delete');

const MAX_INSIDE = 3 * 1024 * 1024 * 1024;
const PIECE = 4 * 1024 * 1024;
const ENDINGS = ['.json', '.owlcards', '.owlstory', '.owlprofile'];
const bad = () => new Error('That zip file is damaged or is not from here.');

const isZipName = (file) => /\.zip$/i.test(file);

function read(fd, at, length) {
  const out = Buffer.alloc(length);
  if (fs.readSync(fd, out, 0, length, at) !== length) throw bad();
  return out;
}

function record(fields) {
  const out = Buffer.alloc(fields.reduce((n, [size]) => n + size, 0));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) out.writeUInt16LE(value, at);
    else out.writeUInt32LE(value >>> 0, at);
    at += size;
  }
  return out;
}

function zipFile(source, target, name) {
  const { size } = fs.statSync(source);
  if (size > MAX_INSIDE) throw new Error('This is too large for a zip file. Choose the normal file.');
  const called = Buffer.from(name);
  const from = fs.openSync(source, 'r');
  let crc = 0, packed = 0;
  try {
    // The sizes are not known yet, so they follow the data (flag 8).
    fs.writeFileSync(target, Buffer.concat([record([[4, 0x04034b50], [2, 20], [2, 8], [2, 8], [4, 0x210000], [4, 0], [4, 0], [4, 0], [2, called.length], [2, 0]]), called]));
    const piece = Buffer.alloc(PIECE);
    for (let at = 0; at < size;) {
      const got = fs.readSync(from, piece, 0, Math.min(PIECE, size - at), at);
      if (!got) throw bad();
      at += got;
      const part = piece.subarray(0, got);
      crc = crc32(part, crc);
      const out = zlib.deflateRawSync(part, { finishFlush: 3 }); // 3: a full flush, so pieces join up
      packed += out.length;
      fs.appendFileSync(target, out);
    }
  } finally {
    fs.closeSync(from);
  }
  fs.appendFileSync(target, Buffer.from([3, 0])); // the end of the packed data
  packed += 2;
  const offset = 30 + called.length + packed + 16;
  fs.appendFileSync(target, Buffer.concat([
    record([[4, 0x08074b50], [4, crc], [4, packed], [4, size]]),
    record([[4, 0x02014b50], [2, 20], [2, 20], [2, 8], [2, 8], [4, 0x210000], [4, crc], [4, packed], [4, size], [2, called.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, 0]]),
    called,
    record([[4, 0x06054b50], [2, 0], [2, 0], [2, 1], [2, 1], [4, 46 + called.length], [4, offset], [2, 0]]),
  ]));
}

// The one file of ours inside a zip, or null if the file is not a zip holding just that.
function inside(file) {
  const { size } = fs.statSync(file);
  if (size < 22) return null;
  const fd = fs.openSync(file, 'r');
  try {
    if (read(fd, 0, 4).readUInt32LE(0) !== 0x04034b50) return null;
    const tail = read(fd, Math.max(0, size - 65557), Math.min(size, 65557));
    let end = tail.length - 22;
    while (end >= 0 && tail.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0) return null;
    const length = tail.readUInt32LE(end + 12);
    if (length > 64 * 1024) return null;
    const list = read(fd, tail.readUInt32LE(end + 16), length);
    const files = [];
    for (let p = 0; p + 46 <= list.length && list.readUInt32LE(p) === 0x02014b50;) {
      const names = list.readUInt16LE(p + 28);
      const name = list.toString('utf8', p + 46, p + 46 + names);
      if (!name.endsWith('/')) {
        files.push({ name, method: list.readUInt16LE(p + 10), crc: list.readUInt32LE(p + 16), packed: list.readUInt32LE(p + 20), size: list.readUInt32LE(p + 24), at: list.readUInt32LE(p + 42) });
      }
      p += 46 + names + list.readUInt16LE(p + 30) + list.readUInt16LE(p + 32);
    }
    const one = files.length === 1 ? files[0] : null;
    if (!one || !ENDINGS.some((e) => one.name.endsWith(e))) return null;
    const head = read(fd, one.at, 30);
    one.start = one.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    if ((one.method !== 0 && one.method !== 8) || one.start + one.packed > size) throw bad();
    return one;
  } finally {
    fs.closeSync(fd);
  }
}

// The file inside, in memory: for cartridges, which are limited in size.
function readZip(file, one, max) {
  if (one.size > max || one.packed > max) throw new Error('That file is too big.');
  const fd = fs.openSync(file, 'r');
  try {
    const data = read(fd, one.start, one.packed);
    const out = one.method ? zlib.inflateRawSync(data, { maxOutputLength: max }) : data;
    if (out.length !== one.size || crc32(out) !== one.crc) throw bad();
    return out;
  } finally {
    fs.closeSync(fd);
  }
}

// Unpacks to `target`, never further than the size the zip gives, and checks the sum.
async function unzip(file, target) {
  const one = inside(file);
  if (!one || one.size > MAX_INSIDE) throw bad();
  let total = 0, crc = 0;
  const take = (chunk) => {
    total += chunk.length;
    if (total > one.size) throw bad();
    crc = crc32(chunk, crc);
    fs.appendFileSync(target, chunk);
  };
  try {
    fs.writeFileSync(target, '');
    if (one.method) {
      const stream = fs.createReadStream(file, { start: one.start, end: one.start + one.packed - 1 }).pipe(zlib.createInflateRaw());
      for await (const chunk of stream) take(chunk);
    } else {
      const fd = fs.openSync(file, 'r');
      try {
        for (let at = 0; at < one.size; at += PIECE) take(read(fd, one.start + at, Math.min(PIECE, one.size - at)));
      } finally {
        fs.closeSync(fd);
      }
    }
    if (total !== one.size || crc !== one.crc) throw bad();
  } catch {
    fs.rmSync(target, { force: true });
    throw bad();
  }
}

// Writes with `write`, then packs the result if the target's name asks for a zip.
function asChosen(target, name, write) {
  if (!isZipName(target)) return write(target);
  const plain = temp(target, '.plain'), part = temp(target, '.part');
  try {
    const result = write(plain);
    zipFile(plain, part, name);
    fs.renameSync(part, target);
    return result;
  } finally {
    fs.rmSync(plain, { force: true });
    fs.rmSync(part, { force: true });
  }
}

module.exports = { zipFile, unzip, readZip, inside, asChosen, isZipName, crc32 };
