//! The desktop game's own rules and save code, run by a small script engine (QuickJS).
//! The host functions here are the same ones the C++ build gives to js/boot.js.

use crate::files;
use flate2::{Compress, Compression, Decompress, FlushCompress, FlushDecompress, Status};
use rquickjs::context::EvalOptions;
use rquickjs::function::Rest;
use rquickjs::{Array, ArrayBuffer, Context, Ctx, Exception, Function, Object, Runtime, Value};
use serde_json::Value as Json;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};

struct Gzip {
    file: File,
    stream: Decompress,
    input: Vec<u8>,
    from: usize,
    done: bool,
}

#[derive(Default)]
struct Open {
    temp: String,
    files: HashMap<i32, File>,
    gzips: HashMap<i32, Gzip>,
    next: i32,
}

thread_local!(static OPEN: RefCell<Open> = RefCell::new(Open::default()));

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const NOT_A_NOVEL: &str = "No visual novel was found in that file.";

type R<T> = rquickjs::Result<T>;

fn fail<T>(ctx: &Ctx, what: &str) -> R<T> {
    Err(Exception::throw_message(ctx, what))
}
fn file_error<T>(ctx: &Ctx, path: &str, error: std::io::Error) -> R<T> {
    fail(ctx, &format!("Could not use the file {path} ({error})."))
}

/// The bytes named by (buffer, offset, length) arguments, copied out.
fn bytes(buffer: &ArrayBuffer, offset: usize, length: usize) -> Vec<u8> {
    // SAFETY: no script runs while the slice is alive; it is copied at once.
    let all = unsafe { buffer.as_bytes() }.unwrap_or(&[]);
    match offset.checked_add(length) {
        Some(end) if end <= all.len() => all[offset..end].to_vec(),
        _ => Vec::new(),
    }
}
fn buffer<'js>(ctx: Ctx<'js>, data: &[u8]) -> R<ArrayBuffer<'js>> {
    ArrayBuffer::new_copy(ctx, data)
}

fn exists(p: String) -> bool {
    files::exists(&p)
}
fn is_dir(p: String) -> bool {
    std::path::Path::new(&p).is_dir()
}
/// 0 nothing there, 1 a folder, 2 a file, 3 a link.
fn kind(p: String) -> i32 {
    files::kind_of(&p) as i32
}
fn size(ctx: Ctx, p: String) -> R<f64> {
    match fs::metadata(&p) {
        Ok(m) => Ok(m.len() as f64),
        Err(e) => file_error(&ctx, &p, e),
    }
}
fn mkdir(p: String) {
    files::make_dirs(&p);
}
fn read_file<'js>(ctx: Ctx<'js>, p: String) -> R<ArrayBuffer<'js>> {
    let file = match File::open(&p) {
        Ok(f) => f,
        Err(e) => return file_error(&ctx, &p, e),
    };
    // Whole files read here are saves, backups and visual novels. The engine cannot hold a text of
    // 1 GiB or more anyway, so nothing that could have been used is turned away.
    if file.metadata().map(|m| m.len() >= 1 << 30).unwrap_or(false) {
        return fail(&ctx, "That file is too big to be used.");
    }
    let mut data = Vec::new();
    match file.take(1 << 30).read_to_end(&mut data) {
        Ok(_) => ArrayBuffer::new(ctx, data),
        Err(e) => file_error(&ctx, &p, e),
    }
}
fn write_file<'js>(ctx: Ctx<'js>, p: String, data: ArrayBuffer<'js>, offset: usize, length: usize, append: Value<'js>) -> R<()> {
    let data = bytes(&data, offset, length);
    let append = append.as_bool().unwrap_or(false);
    let mut options = fs::OpenOptions::new();
    if append {
        options.append(true).create(true);
    } else {
        options.write(true).create(true).truncate(true);
    }
    match options.open(&p).and_then(|mut f| f.write_all(&data)) {
        Ok(()) => Ok(()),
        Err(e) => file_error(&ctx, &p, e),
    }
}
fn rename(ctx: Ctx, from: String, to: String) -> R<()> {
    match fs::rename(&from, &to) {
        Ok(()) => Ok(()),
        Err(e) => {
            // Some file systems will not rename over a file that is there.
            if files::exists(&from) && fs::remove_file(&to).is_ok() && fs::rename(&from, &to).is_ok() {
                return Ok(());
            }
            file_error(&ctx, &to, e)
        }
    }
}
fn copy(ctx: Ctx, from: String, to: String) -> R<()> {
    let mut input = match File::open(&from) {
        Ok(f) => f,
        Err(e) => return file_error(&ctx, &from, e),
    };
    match File::create(&to).and_then(|mut out| std::io::copy(&mut input, &mut out)) {
        Ok(_) => Ok(()),
        Err(e) => file_error(&ctx, &to, e),
    }
}
fn flush(ctx: Ctx, p: String) -> R<()> {
    files::flush_to_disk(&p).or_else(|e| file_error(&ctx, &p, e))
}
fn create(ctx: Ctx, p: String) -> R<()> {
    files::create_new(&p).or_else(|e| file_error(&ctx, &p, e))
}
fn rmdir(ctx: Ctx, p: String) -> R<()> {
    fs::remove_dir(&p).or_else(|e| file_error(&ctx, &p, e))
}
fn remove(p: String) {
    files::remove_tree(&p);
}
fn readdir<'js>(ctx: Ctx<'js>, p: String) -> R<Array<'js>> {
    let entries = match fs::read_dir(&p) {
        Ok(e) => e,
        Err(e) => return file_error(&ctx, &p, e),
    };
    let list = Array::new(ctx.clone())?;
    for (i, entry) in entries.flatten().enumerate() {
        list.set(i, entry.file_name().to_string_lossy().into_owned())?;
    }
    Ok(list)
}
fn open(ctx: Ctx, p: String) -> R<i32> {
    let file = match File::open(&p) {
        Ok(f) => f,
        Err(e) => return file_error(&ctx, &p, e),
    };
    Ok(OPEN.with_borrow_mut(|o| {
        o.next += 1;
        o.files.insert(o.next, file);
        o.next
    }))
}
fn read<'js>(ctx: Ctx<'js>, handle: i32, into: ArrayBuffer<'js>, offset: usize, length: usize, position: f64) -> R<f64> {
    let mut data = Vec::new();
    let room = offset.checked_add(length).is_some_and(|end| end <= into.len());
    let read = OPEN.with_borrow_mut(|o| {
        let file = o.files.get_mut(&handle)?;
        if position >= 0.0 {
            let _ = file.seek(SeekFrom::Start(position as u64));
        }
        if room {
            let _ = file.take(length as u64).read_to_end(&mut data);
        }
        Some(data.len())
    });
    let Some(n) = read else { return fail(&ctx, "That file is not open.") };
    if let Some(raw) = into.as_raw() {
        // SAFETY: offset + length was checked against the buffer, and n <= length.
        unsafe { std::ptr::copy_nonoverlapping(data.as_ptr(), raw.as_ptr().cast::<u8>().add(offset), n) };
    }
    Ok(n as f64)
}
fn close(handle: i32) {
    OPEN.with_borrow_mut(|o| o.files.remove(&handle));
}
fn decode<'js>(data: ArrayBuffer<'js>, offset: usize, length: usize) -> String {
    String::from_utf8_lossy(&bytes(&data, offset, length)).into_owned()
}
fn encode<'js>(ctx: Ctx<'js>, s: rquickjs::String<'js>) -> R<ArrayBuffer<'js>> {
    let s = s.to_cstring()?;
    buffer(ctx, s.as_bytes())
}
fn to_base64<'js>(data: ArrayBuffer<'js>, offset: usize, length: usize) -> String {
    let d = bytes(&data, offset, length);
    let mut out = String::with_capacity(d.len().div_ceil(3) * 4);
    for c in d.chunks(3) {
        let v = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(B64[(v >> 18) as usize] as char);
        out.push(B64[(v >> 12 & 63) as usize] as char);
        out.push(if c.len() > 1 { B64[(v >> 6 & 63) as usize] as char } else { '=' });
        out.push(if c.len() > 2 { B64[(v & 63) as usize] as char } else { '=' });
    }
    out
}
fn from_base64<'js>(ctx: Ctx<'js>, s: String) -> R<ArrayBuffer<'js>> {
    let mut out = Vec::with_capacity(s.len() / 4 * 3 + 3);
    let (mut v, mut bits) = (0u32, 0);
    for c in s.bytes() {
        let at = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => continue,
        };
        v = v << 6 | at as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((v >> bits) as u8);
        }
    }
    ArrayBuffer::new(ctx, out)
}
fn random<'js>(ctx: Ctx<'js>, n: usize) -> R<ArrayBuffer<'js>> {
    use std::hash::{BuildHasher, Hasher};
    // Each RandomState is keyed from the system's own randomness.
    let seed = std::collections::hash_map::RandomState::new();
    let mut out = Vec::with_capacity(n);
    let mut i = 0u64;
    while out.len() < n {
        let mut h = seed.build_hasher();
        h.write_u64(i);
        out.extend_from_slice(&h.finish().to_le_bytes());
        i += 1;
    }
    out.truncate(n);
    ArrayBuffer::new(ctx, out)
}
fn tmpdir() -> String {
    OPEN.with_borrow(|o| o.temp.clone())
}

/// A .tar.gz that starts part way into a file, unpacked a piece at a time.
/// `rest[0]` true: the packed data of a zip entry, with no gzip header.
fn gzip_open<'js>(ctx: Ctx<'js>, p: String, start: f64, rest: Rest<Value<'js>>) -> R<i32> {
    let mut file = match File::open(&p) {
        Ok(f) => f,
        Err(e) => return file_error(&ctx, &p, e),
    };
    let _ = file.seek(SeekFrom::Start(start as u64));
    let raw = rest.0.first().and_then(|v| v.as_bool()).unwrap_or(false);
    let mut head = [0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0];
    if !raw && file.read_exact(&mut head).is_err() {
        return fail(&ctx, NOT_A_NOVEL);
    }
    if head[..3] != [0x1f, 0x8b, 8] {
        return fail(&ctx, NOT_A_NOVEL);
    }
    let byte = |file: &mut File| {
        let mut b = [0u8];
        file.read_exact(&mut b).ok().map(|_| b[0])
    };
    if head[3] & 4 != 0 {
        let lo = byte(&mut file).unwrap_or(0) as i64;
        let hi = byte(&mut file).unwrap_or(0) as i64;
        let _ = file.seek(SeekFrom::Current(lo + hi * 256));
    }
    for bit in [8, 16] {
        if head[3] & bit != 0 {
            while byte(&mut file).is_some_and(|c| c > 0) {}
        }
    }
    if head[3] & 2 != 0 {
        let _ = file.seek(SeekFrom::Current(2));
    }
    Ok(OPEN.with_borrow_mut(|o| {
        o.next += 1;
        o.gzips.insert(o.next, Gzip { file, stream: Decompress::new(false), input: Vec::new(), from: 0, done: false });
        o.next
    }))
}
fn gzip_read<'js>(ctx: Ctx<'js>, handle: i32) -> R<Value<'js>> {
    let piece = OPEN.with_borrow_mut(|o| -> Result<Option<Vec<u8>>, ()> {
        let Some(gz) = o.gzips.get_mut(&handle) else { return Ok(None) };
        if gz.done {
            return Ok(None);
        }
        let mut out = vec![0u8; 1 << 18];
        let mut made = 0;
        while made == 0 {
            if gz.from >= gz.input.len() {
                gz.input.resize(65536, 0);
                let n = gz.file.read(&mut gz.input).map_err(|_| ())?;
                gz.input.truncate(n);
                gz.from = 0;
                if n == 0 {
                    return Err(());
                }
            }
            let (before_in, before_out) = (gz.stream.total_in(), gz.stream.total_out());
            let status = gz.stream.decompress(&gz.input[gz.from..], &mut out, FlushDecompress::Sync).map_err(|_| ())?;
            gz.from += (gz.stream.total_in() - before_in) as usize;
            made = (gz.stream.total_out() - before_out) as usize;
            match status {
                Status::StreamEnd => {
                    gz.done = true;
                    break;
                }
                Status::BufError if made == 0 && gz.from < gz.input.len() => return Err(()),
                _ => {}
            }
        }
        out.truncate(made);
        Ok(Some(out))
    });
    match piece {
        Err(()) => fail(&ctx, NOT_A_NOVEL),
        Ok(Some(out)) if !out.is_empty() => Ok(ArrayBuffer::new(ctx, out)?.into_value()),
        Ok(_) => Ok(Value::new_null(ctx)),
    }
}
fn gzip_close(handle: i32) {
    OPEN.with_borrow_mut(|o| o.gzips.remove(&handle));
}
/// Unpacks a piece at a time and gives up at the cap, so a zip bomb is never unpacked whole.
fn inflate_raw<'js>(ctx: Ctx<'js>, data: ArrayBuffer<'js>, offset: usize, length: usize) -> R<ArrayBuffer<'js>> {
    const MOST: u64 = 210 * 1024 * 1024;
    let data = bytes(&data, offset, length);
    let mut out = Vec::new();
    let read = flate2::read::DeflateDecoder::new(&data[..]).take(MOST + 1).read_to_end(&mut out);
    // A stream cut short is refused, as in the C++ build.
    let mut check = Decompress::new(false);
    let whole = read.is_ok() && out.len() as u64 <= MOST && ends(&mut check, &data);
    if !whole {
        return fail(&ctx, NOT_A_NOVEL);
    }
    ArrayBuffer::new(ctx, out)
}
fn ends(stream: &mut Decompress, data: &[u8]) -> bool {
    let mut out = vec![0u8; 1 << 16];
    loop {
        let from = stream.total_in() as usize;
        let before = stream.total_out();
        match stream.decompress(&data[from..], &mut out, FlushDecompress::None) {
            Ok(Status::StreamEnd) => return true,
            Ok(_) if stream.total_in() as usize > from || stream.total_out() > before => {}
            _ => return false,
        }
    }
}
/// Packs one piece, ending on a full flush, so that pieces can be written one after another.
fn deflate_raw<'js>(ctx: Ctx<'js>, data: ArrayBuffer<'js>, offset: usize, length: usize) -> R<ArrayBuffer<'js>> {
    let data = bytes(&data, offset, length);
    let mut stream = Compress::new(Compression::new(6), false);
    let mut out = Vec::with_capacity(data.len() + data.len() / 1000 + 128);
    loop {
        let from = stream.total_in() as usize;
        if stream.compress_vec(&data[from..], &mut out, FlushCompress::Full).is_err() {
            return fail(&ctx, "Could not pack the file.");
        }
        if stream.total_in() as usize == data.len() && out.len() < out.capacity() {
            break;
        }
        out.reserve(65536);
    }
    ArrayBuffer::new(ctx, out)
}
fn crc32<'js>(data: ArrayBuffer<'js>, offset: usize, length: usize, seed: f64) -> f64 {
    let mut h = crc32fast::Hasher::new_with_initial(seed as i64 as u32);
    h.update(&bytes(&data, offset, length));
    h.finalize() as f64
}

fn give_host(ctx: &Ctx) -> R<()> {
    let host = Object::new(ctx.clone())?;
    macro_rules! give {
        ($($name:literal $f:expr),* $(,)?) => { $( host.set($name, Function::new(ctx.clone(), $f)?)?; )* };
    }
    give!(
        "exists" exists, "isDir" is_dir, "kind" kind, "flush" flush, "create" create, "rmdir" rmdir, "size" size,
        "mkdir" mkdir, "readFile" read_file, "writeFile" write_file, "rename" rename, "copy" copy, "remove" remove,
        "readdir" readdir, "open" open, "read" read, "close" close, "decode" decode, "encode" encode,
        "toBase64" to_base64, "fromBase64" from_base64, "random" random, "tmpdir" tmpdir, "gzipOpen" gzip_open,
        "deflateRaw" deflate_raw, "crc32" crc32, "gzipRead" gzip_read, "gzipClose" gzip_close, "inflateRaw" inflate_raw,
    );
    ctx.globals().set("__host", host)
}

/// The message of what a script threw.
fn why(ctx: &Ctx, error: rquickjs::Error) -> String {
    if !matches!(error, rquickjs::Error::Exception) {
        return error.to_string();
    }
    let thrown = ctx.catch();
    if let Some(message) = thrown.as_object().and_then(|o| o.get::<_, Option<String>>("message").ok().flatten()) {
        return message;
    }
    thrown.get::<rquickjs::Coerced<String>>().map(|s| s.0).unwrap_or_else(|_| "Something went wrong.".into())
}

/// The running rules. Dropped in this order: context first, then the runtime.
pub struct Js {
    context: Context,
    _runtime: Runtime,
}

impl Js {
    /// `rules` is the packed script file.
    pub fn start(rules: &str, tmp: &str) -> Result<Js, String> {
        OPEN.with_borrow_mut(|o| {
            *o = Open { temp: tmp.to_string(), ..Open::default() };
        });
        let code = fs::read(rules).map_err(|_| format!("The game's rules are missing: {rules}"))?;
        let runtime = Runtime::new().map_err(|e| e.to_string())?;
        runtime.set_max_stack_size(512 * 1024);
        let context = Context::full(&runtime).map_err(|e| e.to_string())?;
        context.with(|ctx| {
            give_host(&ctx).map_err(|e| why(&ctx, e))?;
            let mut options = EvalOptions::default();
            options.strict = false;
            options.filename = Some("rules.js".into());
            ctx.eval_with_options::<(), _>(code, options).map_err(|e| why(&ctx, e))
        })?;
        Ok(Js { context, _runtime: runtime })
    }

    /// Calls one function of the bridge. A refusal by the game is thrown with its message.
    pub fn call(&self, name: &str, args: Json) -> Result<Json, String> {
        let out = self.context.with(|ctx| -> Result<String, String> {
            let call: Function = ctx.globals().get("__call").map_err(|e| why(&ctx, e))?;
            let mut r: Value = call.call((name, args.to_string())).map_err(|e| why(&ctx, e))?;
            if let Some(promise) = r.as_promise() {
                // Runs what it is waiting on until it has its answer.
                r = promise.finish::<Value>().map_err(|e| why(&ctx, e))?;
            }
            Ok(r.as_string().and_then(|s| s.to_string_lossy().ok()).unwrap_or_default())
        })?;
        if out.is_empty() || out == "undefined" {
            return Ok(Json::Null);
        }
        serde_json::from_str(&out).map_err(|e| e.to_string())
    }

    /// A moment in milliseconds as "2027-01-02 13:05" in the device's own time.
    pub fn local_time(&self, ms: f64) -> String {
        self.context.with(|ctx| {
            let code = format!(
                "(d => {{ const p = n => String(n).padStart(2, '0'); return `${{d.getFullYear()}}-${{p(d.getMonth() + 1)}}-${{p(d.getDate())}} ${{p(d.getHours())}}:${{p(d.getMinutes())}}`; }})(new Date({ms}))"
            );
            ctx.eval::<String, _>(code).unwrap_or_default()
        })
    }
}

impl Drop for Js {
    fn drop(&mut self) {
        OPEN.with_borrow_mut(|o| {
            o.files.clear();
            o.gzips.clear();
        });
    }
}
