// Takes the hidden details (where and when a photo was taken, comments, file paths) out of a
// picture before it is shared. The picture itself is copied byte for byte, never recompressed.
// The one detail kept is which way up a photo goes.
'use strict';

const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const be32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const le32 = (b, at) => ((b[at + 3] << 24) | (b[at + 2] << 16) | (b[at + 1] << 8) | b[at]) >>> 0;

// The orientation written in an EXIF block, 2 to 8, or 0 when there is none to keep.
function turned(b) {
  const le = text(b, 0, 2) === 'II';
  if (!le && text(b, 0, 2) !== 'MM') return 0;
  const u16 = (at) => (le ? b[at] | (b[at + 1] << 8) : (b[at] << 8) | b[at + 1]);
  const first = le ? le32(b, 4) : be32(b, 4);
  for (let i = 0, count = u16(first); i < count; i++) {
    const at = first + 2 + i * 12;
    if (at + 12 > b.length) break;
    if (u16(at) === 0x112) {
      const way = u16(at + 8);
      return way >= 2 && way <= 8 ? way : 0;
    }
  }
  return 0;
}
// A new EXIF block that holds the orientation and nothing else.
const exifOnly = (way) => [77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, way, 0, 0, 0, 0, 0, 0];
const EXIF_HEAD = [69, 120, 105, 102, 0, 0]; // "Exif\0\0"

function jpeg(b) {
  const out = [b.subarray(0, 2)];
  let way = 0;
  let at = 2;
  while (at < b.length) {
    at = b.indexOf(0xff, at);
    if (at < 0) break;
    while (b[at + 1] === 0xff) at++;
    const mark = b[at + 1];
    if (mark === 0xd9) { out.push(b.subarray(at, at + 2)); break; } // anything after the end is left behind
    if (mark === undefined) break;
    if (mark === 0 || mark === 1 || (mark >= 0xd0 && mark <= 0xd8)) { at += 2; continue; }
    const length = (b[at + 2] << 8) | b[at + 3];
    if (!(length >= 2)) return Buffer.alloc(0); // a block is never shorter than its own length
    const end = Math.min(b.length, at + 2 + length);
    if (mark === 0xe1 && text(b, at + 4, 4) === 'Exif') way = way || turned(b.subarray(at + 10, end));
    // Of the extra blocks only those that change the colours stay.
    if (mark === 0xe0 && text(b, at + 4, 5) === 'JFIF\0') {
      const head = Buffer.from(b.subarray(at, Math.min(end, at + 18)));
      head[2] = 0; head[3] = 16; head[16] = 0; head[17] = 0; // without its thumbnail
      out.push(head);
    } else if ((mark === 0xee && text(b, at + 4, 5) === 'Adobe') ||
      !((mark >= 0xe0 && mark <= 0xef) || mark === 0xfe)) {
      out.push(b.subarray(at, end));
    }
    at = end;
    if (mark === 0xda) {
      // The picture data runs to the next true marker.
      let next = at;
      for (;;) {
        next = b.indexOf(0xff, next);
        if (next < 0 || next + 1 >= b.length) { next = b.length; break; }
        const c = b[next + 1];
        if (c === 0 || (c >= 0xd0 && c <= 0xd7)) next += 2;
        else if (c === 0xff) next += 1;
        else break;
      }
      out.push(b.subarray(at, next));
      at = next;
    }
  }
  if (way) {
    const block = [0xff, 0xe1, 0, 34, ...EXIF_HEAD, ...exifOnly(way)];
    out.splice(1, 0, Buffer.from(block));
  }
  return Buffer.concat(out);
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'pHYs', 'hIST', 'cICP', 'mDCv', 'cLLi', 'acTL', 'fcTL', 'fdAT', 'CgBI']);
function png(b) {
  const out = [b.subarray(0, 8)];
  let way = 0;
  for (let at = 8; at + 8 <= b.length;) {
    const type = text(b, at + 4, 4);
    const end = Math.min(b.length, at + 12 + be32(b, at));
    if (type === 'eXIf') way = way || turned(b.subarray(at + 8, end - 4));
    if (PNG_KEEP.has(type)) out.push(b.subarray(at, end));
    at = end;
    if (type === 'IEND') break;
  }
  if (way) {
    const body = [101, 88, 73, 102, ...exifOnly(way)]; // "eXIf"
    const sum = crc32(body);
    out.splice(2, 0, Buffer.from([0, 0, 0, 26, ...body, sum >>> 24, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255]));
  }
  return Buffer.concat(out);
}

const size32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF']);
function webp(b) {
  let way = 0;
  let broken = false;
  const chunks = (from, to, inFrame) => {
    const kept = [];
    for (let at = from; at + 8 <= to;) {
      const type = text(b, at, 4);
      const length = le32(b, at + 4);
      const end = Math.min(to, at + 8 + length);
      if (!length) broken = true;
      if (type === 'EXIF') {
        const skip = text(b, at + 8, 4) === 'Exif' ? 6 : 0;
        way = way || turned(b.subarray(at + 8 + skip, end));
      }
      if (WEBP_KEEP.has(type) && !(inFrame && type === 'ANMF')) { // no frames within frames
        let chunk = b.subarray(at, end);
        if (type === 'ANMF' && end - at > 24) {
          // A frame of an animation: 16 bytes of its own, then chunks like any other.
          const inside = Buffer.concat(chunks(at + 24, end, true));
          chunk = Buffer.concat([Buffer.from([65, 78, 77, 70, ...size32(16 + inside.length)]), b.subarray(at + 8, at + 24), inside]);
        }
        kept.push(chunk);
        if (chunk.length & 1) kept.push(Buffer.from([0]));
      }
      at += 8 + length + (length & 1);
    }
    return kept;
  };
  const kept = chunks(12, Math.min(b.length, 8 + le32(b, 4)));
  if (broken) return Buffer.alloc(0);
  // The first chunk of the extended form says which others follow.
  if (kept.length && text(kept[0], 0, 4) === 'VP8X') {
    const head = Buffer.from(kept[0]);
    head[8] &= ~0x2c;
    if (way) {
      head[8] |= 0x08;
      kept.push(Buffer.from([69, 88, 73, 70, 26, 0, 0, 0, ...exifOnly(way)]));
    }
    kept[0] = head;
  }
  const body = Buffer.concat(kept);
  return Buffer.concat([Buffer.from([82, 73, 70, 70, ...size32(body.length + 4), 87, 69, 66, 80]), body]);
}

function gif(b) {
  const table = (flags) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  // Past a run of sized blocks and the empty one that ends it.
  const past = (at) => {
    while (at < b.length && b[at]) at += b[at] + 1;
    return Math.min(b.length, at + 1);
  };
  let at = 13 + table(b[10]);
  const out = [b.subarray(0, at)];
  while (at < b.length) {
    let end;
    let keep = true;
    if (b[at] === 0x2c) {
      end = past(at + 11 + table(b[at + 9]));
    } else if (b[at] === 0x21) {
      end = past(at + 2);
      // Kept: frame timing, how often to loop, and colours. Comments and other notes go.
      keep = b[at + 1] === 0xf9 || (b[at + 1] === 0xff && ['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012'].includes(text(b, at + 3, 11)));
    } else {
      break;
    }
    if (keep) out.push(b.subarray(at, end));
    at = end;
  }
  out.push(Buffer.from([0x3b]));
  return Buffer.concat(out);
}

// Anything that is not one of the four kinds of picture the game takes is not passed on.
function strip(data) {
  if (data[0] === 0xff && data[1] === 0xd8) return jpeg(data);
  if (data[0] === 0x89 && text(data, 1, 3) === 'PNG') return png(data);
  if (text(data, 0, 4) === 'RIFF' && text(data, 8, 4) === 'WEBP') return webp(data);
  if (text(data, 0, 4) === 'GIF8') return gif(data);
  return Buffer.alloc(0);
}

module.exports = { strip };

// Sounds keep their sound and lose their tags. Only MP3, WAV and FLAC can be vouched for;
// for anything else the answer is null, and the file is not shared.
function untagged(b) {
  let from = 0;
  let to = b.length;
  while (to - from > 10 && text(b, from, 3) === 'ID3') {
    const size = ((b[from + 6] & 127) << 21) + ((b[from + 7] & 127) << 14) + ((b[from + 8] & 127) << 7) + (b[from + 9] & 127);
    if (!size || size > to - from - 10) return null;
    from += 10 + size + (b[from + 5] & 16 ? 10 : 0);
  }
  for (;;) {
    if (to - from >= 128 && text(b, to - 128, 3) === 'TAG') to -= 128;
    else if (to - from >= 32 && text(b, to - 32, 8) === 'APETAGEX') {
      // The size counts this footer, so under 32 would never move on, and over the file goes back past it.
      const size = le32(b, to - 20);
      const whole = size + (b[to - 9] & 128 ? 32 : 0);
      if (size < 32 || whole > to - from) return null;
      to -= whole;
    } else break;
  }
  return b.subarray(Math.min(from, b.length), Math.max(Math.min(from, b.length), to));
}

// The length of the MPEG sound frame starting here, or 0 when there is none.
const RATES = [44100, 48000, 32000];
const BITS = {
  11: [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 12: [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  13: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 23: [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  22: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
function frame(b, at) {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return 0;
  const version = (b[at + 1] >> 3) & 3;
  const layer = 4 - ((b[at + 1] >> 1) & 3);
  const rate = RATES[(b[at + 2] >> 2) & 3];
  const index = b[at + 2] >> 4;
  if (version === 1 || layer === 4 || !rate || !index || index === 15) return 0;
  const first = version === 3;
  const bits = BITS[first ? `1${layer}` : layer === 1 ? '23' : '22'][index - 1] * 1000;
  const hz = rate / (first ? 1 : version === 2 ? 2 : 4);
  const pad = (b[at + 2] >> 1) & 1;
  if (layer === 1) return (Math.floor((12 * bits) / hz) + pad) * 4;
  return Math.floor(((layer === 3 && !first ? 72 : 144) * bits) / hz) + pad;
}

// Only whole sound frames are passed on, so a tag of any kind, anywhere, is left behind.
function mp3(b) {
  const out = [];
  let from = -1;
  let to = -1;
  for (let at = 0; at + 4 <= b.length;) {
    const size = frame(b, at);
    // A lone look-alike inside a tag is not followed by another frame.
    if (size && at + size <= b.length && (at === to || at + size === b.length || frame(b, at + size))) {
      if (at !== to) {
        if (from >= 0) out.push(b.subarray(from, to));
        from = at;
      }
      at += size;
      to = at;
    } else at++;
  }
  if (from >= 0) out.push(b.subarray(from, to));
  return out.length ? Buffer.concat(out) : null;
}

function wav(b) {
  const out = [];
  for (let at = 12; at + 8 <= b.length;) {
    const size = b.readUInt32LE(at + 4);
    if (!size) return null;
    const end = at + 8 + size + (size & 1);
    if (['fmt ', 'data', 'fact'].includes(text(b, at, 4))) out.push(b.subarray(at, Math.min(end, b.length)));
    at = end;
  }
  const body = Buffer.concat(out);
  const size = body.length + 4;
  return Buffer.concat([b.subarray(0, 4), Buffer.from([size & 255, (size >> 8) & 255, (size >> 16) & 255, (size >>> 24) & 255]), b.subarray(8, 12), body]);
}

function flac(b) {
  const out = [];
  let at = 4;
  for (let last = false; !last && at + 4 <= b.length;) {
    last = !!(b[at] & 128);
    const type = b[at] & 127;
    const length = (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
    if (!length) return null;
    const end = at + 4 + length;
    // The stream's own facts and its seek table stay.
    if (type === 0 || type === 3) out.push(Buffer.from([type]), b.subarray(at + 1, end));
    at = end;
  }
  if (!out.length) return null;
  out[out.length - 2] = Buffer.from([out[out.length - 2][0] | 128]);
  return Buffer.concat([b.subarray(0, 4), ...out, b.subarray(at)]);
}

function sound(data) {
  const b = untagged(data);
  if (!b) return null;
  if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WAVE') return wav(b);
  if (text(b, 0, 4) === 'fLaC') return flac(b);
  if (text(b, 0, 4) === 'OggS' || text(b, 4, 4) === 'ftyp') return null;
  return mp3(b);
}

module.exports.sound = sound;
