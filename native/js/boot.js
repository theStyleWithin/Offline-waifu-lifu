// What the desktop game's code expects from Node, made from the few functions the C++ host gives.
(function (g) {
  'use strict';
  const host = g.__host;

  class Buffer extends Uint8Array {
    static from(value, encoding, length) {
      if (typeof value === 'string') {
        if (encoding === 'base64') return new Buffer(host.fromBase64(value));
        if (encoding === 'latin1') return Buffer.from(Array.from(value, (c) => c.charCodeAt(0) & 255));
        return new Buffer(host.encode(value));
      }
      if (value instanceof ArrayBuffer) return new Buffer(value, encoding || 0, length === undefined ? value.byteLength - (encoding || 0) : length);
      const out = new Buffer(value.length);
      out.set(value);
      return out;
    }

    static alloc(n) {
      return new Buffer(n);
    }

    static concat(list) {
      const out = new Buffer(list.reduce((n, b) => n + b.length, 0));
      let at = 0;
      for (const b of list) {
        out.set(b, at);
        at += b.length;
      }
      return out;
    }

    toString(encoding, start = 0, end = this.length) {
      const part = this.subarray(start, end);
      if (encoding === 'base64') return host.toBase64(part.buffer, part.byteOffset, part.length);
      if (encoding === 'latin1') {
        let s = '';
        for (let i = 0; i < part.length; i += 4096) s += String.fromCharCode.apply(null, part.subarray(i, i + 4096));
        return s;
      }
      return host.decode(part.buffer, part.byteOffset, part.length);
    }

    equals(other) {
      return this.length === other.length && this.every((v, i) => v === other[i]);
    }

    readUInt16LE(at) {
      return this[at] + this[at + 1] * 256;
    }

    writeUInt16LE(v, at) {
      this[at] = v & 255;
      this[at + 1] = (v >>> 8) & 255;
    }

    writeUInt32LE(v, at) {
      this.writeUInt16LE(v & 65535, at);
      this.writeUInt16LE(v >>> 16, at + 2);
    }

    readUInt32LE(at) {
      return this.readUInt16LE(at) + this.readUInt16LE(at + 2) * 65536;
    }
  }

  const bytes = (data) => (typeof data === 'string' ? Buffer.from(data) : data);
  const write = (file, data, append) => {
    const b = bytes(data);
    host.writeFile(file, b.buffer, b.byteOffset, b.length, append);
  };

  const fs = {
    existsSync: (p) => host.exists(p),
    flushSync: (p) => host.flush(p),
    mkdirSync: (p) => host.mkdir(p),
    readFileSync(p, encoding) {
      const data = new Buffer(host.readFile(typeof p === 'number' ? fs.fdPaths[p] : p));
      return encoding ? data.toString(encoding) : data;
    },
    writeFileSync(p, data, options) {
      // 'wx': only a new file, made in one step.
      if (options && options.flag === 'wx') host.create(p);
      write(p, data, false);
    },
    rmdirSync: (p) => host.rmdir(p),
    appendFileSync: (p, data) => write(p, data, true),
    renameSync: (a, b) => host.rename(a, b),
    copyFileSync: (a, b) => host.copy(a, b),
    rmSync: (p) => host.remove(p),
    readdirSync: (p) => host.readdir(p),
    statSync: (p) => ({ size: host.size(p) }),
    lstatSync(p) {
      const kind = host.kind(p);
      if (!kind) throw new Error(`Nothing at ${p}`);
      return { isDirectory: () => kind === 1, isFile: () => kind === 2, isSymbolicLink: () => kind === 3 };
    },
    cpSync(a, b) {
      if (!host.isDir(a)) return host.copy(a, b);
      host.mkdir(b);
      for (const name of host.readdir(a)) fs.cpSync(`${a}/${name}`, `${b}/${name}`);
    },
    mkdtempSync(prefix) {
      const dir = prefix + g.crypto.randomUUID().slice(0, 8);
      host.mkdir(dir);
      return dir;
    },
    fdPaths: {},
    openSync(p) {
      const fd = host.open(p);
      fs.fdPaths[fd] = p;
      return fd;
    },
    // Reading with no position carries on where the last read stopped.
    readSync(fd, out, offset = 0, length = out.length - offset, position = null) {
      return host.read(fd, out.buffer, out.byteOffset + offset, length, position === null ? -1 : position);
    },
    closeSync(fd) {
      delete fs.fdPaths[fd];
      host.close(fd);
    },
    createReadStream(p, options) {
      return {
        pipe: (unpack) => ({
          async *[Symbol.asyncIterator]() {
            const handle = host.gzipOpen(p, (options && options.start) || 0, unpack === 'raw');
            try {
              for (;;) {
                const chunk = host.gzipRead(handle);
                if (!chunk) return;
                yield new Buffer(chunk);
              }
            } finally {
              host.gzipClose(handle);
            }
          },
        }),
      };
    },
  };

  const path = {
    join: (...parts) => parts.filter(Boolean).join('/').replace(/([^:])\/{2,}/g, '$1/'),
    basename: (p) => p.slice(p.lastIndexOf('/') + 1),
  };

  g.Buffer = Buffer;
  g.crypto = {
    randomUUID() {
      const b = new Uint8Array(host.random(16));
      b[6] = (b[6] & 15) | 64;
      b[8] = (b[8] & 63) | 128;
      const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    },
  };
  if (!g.structuredClone) g.structuredClone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  g.process = { env: {} };

  const builtin = {
    'node:fs': fs,
    'node:path': path,
    'node:os': { tmpdir: () => host.tmpdir() },
    'node:crypto': g.crypto,
    'node:zlib': {
      createGunzip: () => null,
      createInflateRaw: () => 'raw',
      deflateRawSync: (data) => new Buffer(host.deflateRaw(data.buffer, data.byteOffset, data.length)),
      crc32: (data, seed = 0) => host.crc32(data.buffer, data.byteOffset, data.length, seed),
      inflateRawSync: (data) => new Buffer(host.inflateRaw(data.buffer, data.byteOffset, data.length)),
    },
  };

  const factories = {};
  const loaded = {};
  g.__define = (name, factory) => {
    factories[name] = factory;
  };
  const resolve = (from, id) => {
    const parts = from.split('/').slice(0, -1);
    for (const part of id.split('/')) {
      if (part === '..') parts.pop();
      else if (part !== '.') parts.push(part);
    }
    const full = parts.join('/');
    return full.endsWith('.js') ? full : `${full}.js`;
  };
  const load = (name) => {
    if (!loaded[name]) {
      if (!factories[name]) throw new Error(`Missing part of the game: ${name}`);
      const module = { exports: {} };
      loaded[name] = module;
      factories[name].call(module.exports, module, module.exports, (id) => builtin[id] || load(resolve(name, id)));
    }
    return loaded[name].exports;
  };
  g.__require = load;
  g.__node = builtin;
})(globalThis);
