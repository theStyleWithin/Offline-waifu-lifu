#include "js.hpp"
#include "links.hpp"
#include "compat.hpp"
#include <dirent.h>
#include <unistd.h>
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <map>
#include <memory>
#include <new>
#include <random>
#include <stdexcept>
#include <vector>
#include "../third_party/miniz/miniz.h"
#include "../third_party/quickjs/quickjs.h"

namespace js {

static JSRuntime* runtime = nullptr;
static JSContext* ctx = nullptr;
static std::string temp;
static std::map<int, FILE*> files;
static int nextHandle = 1;

struct Gzip {
  FILE* file = nullptr;
  mz_stream stream{};
  unsigned char in[65536];
  bool done = false;
  ~Gzip() {
    mz_inflateEnd(&stream);
    if (file) fclose(file);
  }
};
static std::map<int, std::unique_ptr<Gzip>> gzips;

static std::string textOf(JSValueConst v) {
  size_t n = 0;
  const char* s = JS_ToCStringLen(ctx, &n, v);
  std::string out = s ? std::string(s, n) : std::string();
  if (s) JS_FreeCString(ctx, s);
  return out;
}
static int64_t numberOf(JSValueConst v) {
  int64_t n = 0;
  JS_ToInt64(ctx, &n, v);
  return n;
}
// The bytes named by (buffer, offset, length) arguments.
static unsigned char* bytesOf(JSValueConst* argv, size_t& length) {
  size_t size = 0;
  uint8_t* data = JS_GetArrayBuffer(ctx, &size, argv[0]);
  size_t offset = static_cast<size_t>(numberOf(argv[1]));
  length = static_cast<size_t>(numberOf(argv[2]));
  if (!data || offset + length > size) {
    length = 0;
    return nullptr;
  }
  return data + offset;
}
static JSValue buffer(const void* data, size_t n) { return JS_NewArrayBufferCopy(ctx, static_cast<const uint8_t*>(data), n); }
static JSValue fail(const std::string& what) { return JS_ThrowPlainError(ctx, "%s", what.c_str()); }
static JSValue fileError(const std::string& path) { return fail("Could not use the file " + path + " (" + strerror(errno) + ")."); }

static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

#define HOST(name) static JSValue name(JSContext*, JSValueConst, int argc, JSValueConst* argv)

HOST(hExists) {
  struct stat s;
  return JS_NewBool(ctx, stat(textOf(argv[0]).c_str(), &s) == 0);
}
HOST(hIsDir) {
  struct stat s;
  return JS_NewBool(ctx, stat(textOf(argv[0]).c_str(), &s) == 0 && S_ISDIR(s.st_mode));
}
// 0 nothing there, 1 a folder, 2 a file, 3 a link.
HOST(hKind) { return JS_NewInt32(ctx, static_cast<int>(kindOf(textOf(argv[0])))); }
HOST(hSize) {
  struct stat s;
  std::string p = textOf(argv[0]);
  if (stat(p.c_str(), &s) != 0) return fileError(p);
  return JS_NewInt64(ctx, s.st_size);
}
HOST(hMkdir) {
  std::string p = textOf(argv[0]);
  for (size_t i = 1; i <= p.size(); i++)
    if (i == p.size() || p[i] == '/') mkdir(p.substr(0, i).c_str(), 0777);
  return JS_UNDEFINED;
}
HOST(hReadFile) {
  std::string p = textOf(argv[0]);
  FILE* f = fopen(p.c_str(), "rb");
  if (!f) return fileError(p);
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  fseek(f, 0, SEEK_SET);
  // Whole files read here are saves, backups and visual novels. The engine cannot hold a text of
  // 1 GiB or more anyway, so nothing that could have been used is turned away.
  if (n >= 1l << 30) {
    fclose(f);
    return fail("That file is too big to be used.");
  }
  std::vector<unsigned char> data(n > 0 ? n : 0);
  bool ok = data.empty() || fread(data.data(), 1, data.size(), f) == data.size();
  fclose(f);
  if (!ok) return fileError(p);
  return buffer(data.data(), data.size());
}
HOST(hWriteFile) { // path, buffer, offset, length, append
  std::string p = textOf(argv[0]);
  size_t n = 0;
  unsigned char* data = bytesOf(argv + 1, n);
  FILE* f = fopen(p.c_str(), JS_ToBool(ctx, argv[4]) ? "ab" : "wb");
  if (!f) return fileError(p);
  bool ok = !n || fwrite(data, 1, n, f) == n;
  ok = fclose(f) == 0 && ok;
  return ok ? JS_UNDEFINED : fileError(p);
}
HOST(hRename) {
  std::string from = textOf(argv[0]), to = textOf(argv[1]);
  if (rename(from.c_str(), to.c_str()) == 0) return JS_UNDEFINED;
  // Cards on the consoles will not rename over a file that is there.
  struct stat s;
  if (stat(from.c_str(), &s) == 0 && std::remove(to.c_str()) == 0 && rename(from.c_str(), to.c_str()) == 0) return JS_UNDEFINED;
  return fileError(to);
}
HOST(hCopy) {
  std::string from = textOf(argv[0]), to = textOf(argv[1]);
  FILE* in = fopen(from.c_str(), "rb");
  if (!in) return fileError(from);
  FILE* out = fopen(to.c_str(), "wb");
  if (!out) {
    fclose(in);
    return fileError(to);
  }
  char chunk[65536];
  size_t n;
  bool ok = true;
  while ((n = fread(chunk, 1, sizeof chunk, in)) > 0) ok = ok && fwrite(chunk, 1, n, out) == n;
  fclose(in);
  ok = fclose(out) == 0 && ok;
  return ok ? JS_UNDEFINED : fileError(to);
}
HOST(hFlush) {
  const std::string p = textOf(argv[0]);
  return flushToDisk(p) ? JS_UNDEFINED : fileError(p);
}
HOST(hCreate) {
  const std::string p = textOf(argv[0]);
  return createNew(p) ? JS_UNDEFINED : fileError(p);
}
HOST(hRmdir) {
  const std::string p = textOf(argv[0]);
  return removeEmpty(p) ? JS_UNDEFINED : fileError(p);
}
HOST(hRemove) {
  removeTree(textOf(argv[0]));
  return JS_UNDEFINED;
}
HOST(hReaddir) {
  std::string p = textOf(argv[0]);
  DIR* d = opendir(p.c_str());
  if (!d) return fileError(p);
  JSValue list = JS_NewArray(ctx);
  uint32_t i = 0;
  while (dirent* e = readdir(d))
    if (strcmp(e->d_name, ".") && strcmp(e->d_name, "..")) JS_SetPropertyUint32(ctx, list, i++, JS_NewString(ctx, e->d_name));
  closedir(d);
  return list;
}
HOST(hOpen) {
  std::string p = textOf(argv[0]);
  FILE* f = fopen(p.c_str(), "rb");
  if (!f) return fileError(p);
  files[nextHandle] = f;
  return JS_NewInt32(ctx, nextHandle++);
}
HOST(hRead) { // handle, buffer, offset, length, position
  auto it = files.find(static_cast<int>(numberOf(argv[0])));
  if (it == files.end()) return fail("That file is not open.");
  size_t n = 0;
  unsigned char* data = bytesOf(argv + 1, n);
  int64_t position = numberOf(argv[4]);
  if (position >= 0) fseek(it->second, static_cast<long>(position), SEEK_SET);
  return JS_NewInt64(ctx, n ? static_cast<int64_t>(fread(data, 1, n, it->second)) : 0);
}
HOST(hClose) {
  auto it = files.find(static_cast<int>(numberOf(argv[0])));
  if (it != files.end()) {
    fclose(it->second);
    files.erase(it);
  }
  return JS_UNDEFINED;
}
HOST(hDecode) {
  size_t n = 0;
  unsigned char* data = bytesOf(argv, n);
  return JS_NewStringLen(ctx, data ? reinterpret_cast<char*>(data) : "", n);
}
HOST(hEncode) {
  std::string s = textOf(argv[0]);
  return buffer(s.data(), s.size());
}
HOST(hToBase64) {
  size_t n = 0;
  unsigned char* d = bytesOf(argv, n);
  std::string out;
  out.reserve((n + 2) / 3 * 4);
  for (size_t i = 0; i < n; i += 3) {
    unsigned v = d[i] << 16 | (i + 1 < n ? d[i + 1] << 8 : 0) | (i + 2 < n ? d[i + 2] : 0);
    out += B64[v >> 18];
    out += B64[(v >> 12) & 63];
    out += i + 1 < n ? B64[(v >> 6) & 63] : '=';
    out += i + 2 < n ? B64[v & 63] : '=';
  }
  return JS_NewStringLen(ctx, out.data(), out.size());
}
HOST(hFromBase64) {
  std::string s = textOf(argv[0]);
  std::vector<unsigned char> out;
  out.reserve(s.size() / 4 * 3 + 3);
  unsigned v = 0;
  int bits = 0;
  for (char c : s) {
    const char* at = c ? strchr(B64, c) : nullptr;
    if (!at) continue;
    v = v << 6 | static_cast<unsigned>(at - B64);
    if ((bits += 6) >= 8) out.push_back(static_cast<unsigned char>(v >> (bits -= 8)));
  }
  return buffer(out.data(), out.size());
}
HOST(hRandom) {
  static std::mt19937 rng(static_cast<unsigned>(time(nullptr)) ^ static_cast<unsigned>(clock()) ^ static_cast<unsigned>(reinterpret_cast<uintptr_t>(&rng)));
  std::vector<unsigned char> out(static_cast<size_t>(numberOf(argv[0])));
  for (auto& b : out) b = static_cast<unsigned char>(rng() >> 11);
  return buffer(out.data(), out.size());
}
HOST(hTmpdir) { return JS_NewString(ctx, temp.c_str()); }

// A .tar.gz that starts part way into a file, unpacked a piece at a time.
HOST(hGzipOpen) {
  std::string p = textOf(argv[0]);
  auto gz = std::make_unique<Gzip>();
  gz->file = fopen(p.c_str(), "rb");
  if (!gz->file) return fileError(p);
  fseek(gz->file, static_cast<long>(numberOf(argv[1])), SEEK_SET);
  unsigned char head[10] = {0x1f, 0x8b, 8, 0};
  // Raw: the packed data of a zip entry, with no gzip header.
  if (!(argc > 2 && JS_ToBool(ctx, argv[2])) && fread(head, 1, 10, gz->file) != 10) return fail("No visual novel was found in that file.");
  if ( head[0] != 0x1f || head[1] != 0x8b || head[2] != 8) return fail("No visual novel was found in that file.");
  if (head[3] & 4) {
    int lo = fgetc(gz->file), hi = fgetc(gz->file);
    fseek(gz->file, lo + hi * 256, SEEK_CUR);
  }
  for (int bit : {8, 16})
    if (head[3] & bit)
      for (int c = fgetc(gz->file); c > 0; c = fgetc(gz->file)) {
      }
  if (head[3] & 2) fseek(gz->file, 2, SEEK_CUR);
  if (mz_inflateInit2(&gz->stream, -MZ_DEFAULT_WINDOW_BITS) != MZ_OK) return fail("Out of memory.");
  gzips[nextHandle] = std::move(gz);
  return JS_NewInt32(ctx, nextHandle++);
}
HOST(hGzipRead) {
  auto it = gzips.find(static_cast<int>(numberOf(argv[0])));
  if (it == gzips.end()) return JS_NULL;
  Gzip& gz = *it->second;
  if (gz.done) return JS_NULL;
  static unsigned char out[1 << 18];
  gz.stream.next_out = out;
  gz.stream.avail_out = sizeof out;
  while (gz.stream.avail_out == sizeof out) {
    if (!gz.stream.avail_in) {
      gz.stream.next_in = gz.in;
      gz.stream.avail_in = static_cast<unsigned>(fread(gz.in, 1, sizeof gz.in, gz.file));
      if (!gz.stream.avail_in) return fail("No visual novel was found in that file.");
    }
    int r = mz_inflate(&gz.stream, MZ_SYNC_FLUSH);
    if (r == MZ_STREAM_END) {
      gz.done = true;
      break;
    }
    if (r != MZ_OK) return fail("No visual novel was found in that file.");
  }
  size_t n = sizeof out - gz.stream.avail_out;
  return n ? buffer(out, n) : JS_NULL;
}
HOST(hGzipClose) {
  gzips.erase(static_cast<int>(numberOf(argv[0])));
  return JS_UNDEFINED;
}
// Unpacks in 32 KiB pieces and gives up at the cap, so a zip bomb is never unpacked whole.
static int keepInflated(const void* piece, int length, void* into) {
  auto& out = *static_cast<std::vector<unsigned char>*>(into);
  if (out.size() + length > 210u * 1024 * 1024) return 0;
  try {
    out.insert(out.end(), static_cast<const unsigned char*>(piece), static_cast<const unsigned char*>(piece) + length);
  } catch (const std::bad_alloc&) {
    return 0; // an exception must not pass through the C code that calls this
  }
  return 1;
}
HOST(hInflateRaw) {
  size_t n = 0;
  unsigned char* data = bytesOf(argv, n);
  std::vector<unsigned char> out;
  if (!data || !tinfl_decompress_mem_to_callback(data, &n, keepInflated, &out, 0)) return fail("No visual novel was found in that file.");
  return buffer(out.data(), out.size());
}
// Packs one piece, ending on a full flush, so that pieces can be written one after another.
HOST(hDeflateRaw) {
  size_t n = 0;
  unsigned char* data = bytesOf(argv, n);
  mz_stream s{};
  if (!data || mz_deflateInit2(&s, 6, MZ_DEFLATED, -MZ_DEFAULT_WINDOW_BITS, 9, MZ_DEFAULT_STRATEGY) != MZ_OK) return fail("Out of memory.");
  std::vector<unsigned char> out(mz_deflateBound(&s, n) + 64);
  s.next_in = data;
  s.avail_in = static_cast<unsigned>(n);
  s.next_out = out.data();
  s.avail_out = static_cast<unsigned>(out.size());
  const int r = mz_deflate(&s, MZ_FULL_FLUSH);
  const size_t made = out.size() - s.avail_out;
  mz_deflateEnd(&s);
  if (r != MZ_OK || s.avail_in) return fail("Could not pack the file.");
  return buffer(out.data(), made);
}
HOST(hCrc32) {
  size_t n = 0;
  unsigned char* data = bytesOf(argv, n);
  const auto seed = static_cast<mz_ulong>(numberOf(argv[3]));
  return JS_NewInt64(ctx, static_cast<int64_t>(data && n ? mz_crc32(seed, data, n) : seed));
}

static std::string exceptionText() {
  JSValue e = JS_GetException(ctx);
  JSValue m = JS_GetPropertyStr(ctx, e, "message");
  std::string s = textOf(JS_IsUndefined(m) ? e : m);
  JS_FreeValue(ctx, m);
  JS_FreeValue(ctx, e);
  return s;
}

void start(const std::string& rules, const std::string& tmpDir) {
  stop();
  temp = tmpDir;
  runtime = JS_NewRuntime();
  JS_SetMaxStackSize(runtime, 512 * 1024);
  ctx = JS_NewContext(runtime);
  static const struct { const char* name; JSCFunction* fn; int args; } functions[] = {
      {"exists", hExists, 1}, {"isDir", hIsDir, 1}, {"kind", hKind, 1}, {"flush", hFlush, 1}, {"create", hCreate, 1}, {"rmdir", hRmdir, 1}, {"size", hSize, 1}, {"mkdir", hMkdir, 1}, {"readFile", hReadFile, 1},
      {"writeFile", hWriteFile, 5}, {"rename", hRename, 2}, {"copy", hCopy, 2}, {"remove", hRemove, 1}, {"readdir", hReaddir, 1},
      {"open", hOpen, 1}, {"read", hRead, 5}, {"close", hClose, 1}, {"decode", hDecode, 3}, {"encode", hEncode, 1},
      {"toBase64", hToBase64, 3}, {"fromBase64", hFromBase64, 1}, {"random", hRandom, 1}, {"tmpdir", hTmpdir, 0},
      {"gzipOpen", hGzipOpen, 3}, {"deflateRaw", hDeflateRaw, 3}, {"crc32", hCrc32, 4}, {"gzipRead", hGzipRead, 1}, {"gzipClose", hGzipClose, 1}, {"inflateRaw", hInflateRaw, 3}};
  JSValue global = JS_GetGlobalObject(ctx), host = JS_NewObject(ctx);
  for (const auto& f : functions) JS_SetPropertyStr(ctx, host, f.name, JS_NewCFunction(ctx, f.fn, f.name, f.args));
  JS_SetPropertyStr(ctx, global, "__host", host);
  JS_FreeValue(ctx, global);
  FILE* f = fopen(rules.c_str(), "rb");
  if (!f) throw std::runtime_error("The game's rules are missing: " + rules);
  std::string code;
  char chunk[65536];
  size_t n;
  while ((n = fread(chunk, 1, sizeof chunk, f)) > 0) code.append(chunk, n);
  fclose(f);
  JSValue r = JS_Eval(ctx, code.c_str(), code.size(), "rules.js", JS_EVAL_TYPE_GLOBAL);
  bool bad = JS_IsException(r);
  JS_FreeValue(ctx, r);
  if (bad) throw std::runtime_error(exceptionText());
}

json callWith(const std::string& name, const json& args) {
  if (!ctx) throw std::runtime_error("The game's rules are not loaded.");
  JSValue global = JS_GetGlobalObject(ctx), fn = JS_GetPropertyStr(ctx, global, "__call");
  std::string packed = args.dump(-1, ' ', false, json::error_handler_t::replace);
  JSValue argv[2] = {JS_NewString(ctx, name.c_str()), JS_NewStringLen(ctx, packed.data(), packed.size())};
  JSValue r = JS_Call(ctx, fn, global, 2, argv);
  for (JSValue v : {argv[0], argv[1], fn, global}) JS_FreeValue(ctx, v);
  if (JS_IsException(r)) throw std::runtime_error(exceptionText());
  if (JS_IsPromise(r)) {
    // Run what it is waiting on until it has its answer.
    JSContext* at = nullptr;
    while (JS_PromiseState(ctx, r) == JS_PROMISE_PENDING && JS_ExecutePendingJob(runtime, &at) > 0) {
    }
    int state = JS_PromiseState(ctx, r);
    JSValue value = JS_PromiseResult(ctx, r);
    JS_FreeValue(ctx, r);
    r = value;
    if (state != JS_PROMISE_FULFILLED) {
      JS_Throw(ctx, r);
      throw std::runtime_error(exceptionText());
    }
  }
  std::string out = textOf(r);
  JS_FreeValue(ctx, r);
  return out.empty() || out == "undefined" ? json() : json::parse(out);
}

void stop() {
  for (auto& [n, f] : files) fclose(f);
  files.clear();
  gzips.clear();
  if (ctx) JS_FreeContext(ctx);
  if (runtime) JS_FreeRuntime(runtime);
  ctx = nullptr;
  runtime = nullptr;
}

}
