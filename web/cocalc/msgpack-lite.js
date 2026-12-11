// A small MessagePack codec: exactly what CoCalc's conat wire needs (wire spec v1, web/cocalc/conat-wire-spec-v1.md), and
// nothing else. Dependency-free and environment-neutral: Uint8Array and DataView only (TextEncoder/TextDecoder from
// globalThis), so it runs in a browser, Node, Bun or a native app's JS engine alike.
//
// Format: the MessagePack specification (https://github.com/msgpack/msgpack/blob/master/spec.md), the same encoding
// @msgpack/msgpack produces with {ignoreUndefined: true}, which conat uses (cocalc-ai @ 88f576c170,
// src/packages/conat/core/codec.ts):
//   - nil, true/false; integers in the smallest format (positive/negative fixint, uint8..uint64, int8..int64);
//     non-integers and unsafe integers as float64; a bigint as int64/uint64;
//   - strings as UTF-8 str (fixstr, str8, str16, str32); Uint8Array / ArrayBuffer / typed-array views as bin;
//   - arrays; plain objects as maps with string keys (undefined values left out: ignoreUndefined; an undefined
//     inside an array is nil, as the spec says);
//   - Date as the timestamp extension (type -1: timestamp 32, 64 or 96).
// Decoding gives Uint8Array for bin, Date for timestamp -1, a Number for an integer within 2^53 and a bigint beyond it,
// and plain objects for maps. Any other extension type is refused.

/** @typedef {null | boolean | number | bigint | string | Uint8Array | Date | MsgValue[] | {[key: string]: MsgValue}} MsgValue */

const enc = new globalThis.TextEncoder();
// (ignoreBOM: a leading U+FEFF is part of the string, e.g. a file name, never stripped)
const dec = new globalThis.TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const TWO32 = 0x100000000;

/**
 * Encode one value.
 * @param {unknown} value
 * @returns {Uint8Array}
 */
export function encode(value) {
  const w = writer();
  put(w, value);
  return w.done();
}

/**
 * Decode one value. Throws on trailing bytes, truncation or an unsupported type.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} bytes
 * @returns {MsgValue}
 */
export function decode(bytes) {
  const u8 = asBytes(bytes);
  const r = { u8, dv: new DataView(u8.buffer, u8.byteOffset, u8.byteLength), pos: 0 };
  const v = get(r);
  if (r.pos !== u8.length) throw new Error("msgpack: trailing bytes");
  return v;
}

/** @param {Uint8Array | ArrayBuffer | ArrayBufferView} b @returns {Uint8Array} */
function asBytes(b) {
  if (b instanceof Uint8Array) return b;
  if (b instanceof ArrayBuffer) return new Uint8Array(b);
  if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  throw new TypeError("msgpack: not bytes");
}

// ---- encoding

function writer() {
  let buf = new Uint8Array(256), dv = new DataView(buf.buffer), n = 0;
  const room = (k) => {
    if (n + k <= buf.length) return;
    let size = buf.length * 2;
    while (size < n + k) size *= 2;
    const next = new Uint8Array(size);
    next.set(buf.subarray(0, n));
    buf = next; dv = new DataView(buf.buffer);
  };
  return {
    u8(x) { room(1); buf[n++] = x; },
    u16(x) { room(2); dv.setUint16(n, x); n += 2; },
    u32(x) { room(4); dv.setUint32(n, x); n += 4; },
    i8(x) { room(1); dv.setInt8(n, x); n += 1; },
    i16(x) { room(2); dv.setInt16(n, x); n += 2; },
    i32(x) { room(4); dv.setInt32(n, x); n += 4; },
    f64(x) { room(8); dv.setFloat64(n, x); n += 8; },
    u64(x) { room(8); dv.setBigUint64(n, x); n += 8; },
    i64(x) { room(8); dv.setBigInt64(n, x); n += 8; },
    bytes(b) { room(b.length); buf.set(b, n); n += b.length; },
    done() { return buf.slice(0, n); },
  };
}

function put(w, v) {
  if (v === null || v === undefined) return w.u8(0xc0); // (undefined in a map is skipped by the caller)
  switch (typeof v) {
    case "boolean": return w.u8(v ? 0xc3 : 0xc2);
    case "number": return putNumber(w, v);
    case "bigint": return putBigInt(w, v);
    case "string": return putStr(w, v);
    case "object": break;
    default: throw new TypeError(`msgpack: can't encode ${typeof v}`);
  }
  if (v instanceof Date) return putDate(w, v);
  if (v instanceof Uint8Array || v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return putBin(w, asBytes(v));
  if (Array.isArray(v)) {
    header(w, v.length, 0x90, 0xdc, 0xdd);
    for (const x of v) put(w, x);
    return;
  }
  const keys = Object.keys(v).filter((k) => v[k] !== undefined);
  header(w, keys.length, 0x80, 0xde, 0xdf);
  for (const k of keys) { putStr(w, k); put(w, v[k]); }
}

// (fix form below 16, then 16- and 32-bit lengths: arrays and maps)
function header(w, len, fix, h16, h32) {
  if (len < 16) w.u8(fix | len);
  else if (len < 0x10000) { w.u8(h16); w.u16(len); }
  else { w.u8(h32); w.u32(len); }
}

function putNumber(w, x) {
  if (!Number.isInteger(x) || !Number.isSafeInteger(x)) { w.u8(0xcb); return w.f64(x); }
  if (x >= 0) {
    if (x < 0x80) return w.u8(x);
    if (x < 0x100) { w.u8(0xcc); return w.u8(x); }
    if (x < 0x10000) { w.u8(0xcd); return w.u16(x); }
    if (x < TWO32) { w.u8(0xce); return w.u32(x); }
    w.u8(0xcf); return w.u64(BigInt(x));
  }
  if (x >= -32) return w.u8(0xe0 | (x + 32));
  if (x >= -0x80) { w.u8(0xd0); return w.i8(x); }
  if (x >= -0x8000) { w.u8(0xd1); return w.i16(x); }
  if (x >= -0x80000000) { w.u8(0xd2); return w.i32(x); }
  w.u8(0xd3); return w.i64(BigInt(x));
}

function putBigInt(w, x) {
  if (x >= 0n) {
    if (x > 0xffffffffffffffffn) throw new RangeError("msgpack: bigint over uint64");
    w.u8(0xcf); return w.u64(x);
  }
  if (x < -0x8000000000000000n) throw new RangeError("msgpack: bigint under int64");
  w.u8(0xd3); return w.i64(x);
}

function putStr(w, s) {
  const b = enc.encode(s);
  if (b.length < 32) w.u8(0xa0 | b.length);
  else if (b.length < 0x100) { w.u8(0xd9); w.u8(b.length); }
  else if (b.length < 0x10000) { w.u8(0xda); w.u16(b.length); }
  else { w.u8(0xdb); w.u32(b.length); }
  w.bytes(b);
}

function putBin(w, b) {
  if (b.length < 0x100) { w.u8(0xc4); w.u8(b.length); }
  else if (b.length < 0x10000) { w.u8(0xc5); w.u16(b.length); }
  else { w.u8(0xc6); w.u32(b.length); }
  w.bytes(b);
}

// (the timestamp extension, type -1: 32-bit seconds when it fits with no nanoseconds; 64-bit with nanoseconds
//  when the seconds fit in 34 bits; else 96-bit)
function putDate(w, d) {
  const ms = d.getTime();
  if (!Number.isFinite(ms)) throw new RangeError("msgpack: invalid Date");
  const sec = Math.floor(ms / 1000), nsec = (ms - sec * 1000) * 1e6;
  if (nsec === 0 && sec >= 0 && sec < TWO32) { w.u8(0xd6); w.i8(-1); return w.u32(sec); }
  if (sec >= 0 && sec < 2 ** 34) {
    w.u8(0xd7); w.i8(-1);
    w.u32(nsec * 4 + Math.floor(sec / TWO32)); // (nsec in the top 30 bits, the seconds' top 2 bits below)
    return w.u32(sec % TWO32);
  }
  w.u8(0xc7); w.u8(12); w.i8(-1); w.u32(nsec); w.i64(BigInt(sec));
}

// ---- decoding

function need(r, k) { if (r.pos + k > r.u8.length) throw new Error("msgpack: truncated"); }
function u8(r) { need(r, 1); return r.u8[r.pos++]; }
function u16(r) { need(r, 2); const v = r.dv.getUint16(r.pos); r.pos += 2; return v; }
function u32(r) { need(r, 4); const v = r.dv.getUint32(r.pos); r.pos += 4; return v; }
function take(r, k) { need(r, k); const b = r.u8.subarray(r.pos, r.pos + k); r.pos += k; return b; }
// (a 64-bit integer: a Number when it's safe, else a bigint)
const safe = (b) => (b >= BigInt(Number.MIN_SAFE_INTEGER) && b <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(b) : b);

function get(r) {
  const t = u8(r);
  if (t < 0x80) return t;
  if (t >= 0xe0) return t - 0x100;
  if (t >= 0x80 && t <= 0x8f) return map(r, t & 0x0f);
  if (t >= 0x90 && t <= 0x9f) return arr(r, t & 0x0f);
  if (t >= 0xa0 && t <= 0xbf) return str(r, t & 0x1f);
  switch (t) {
    case 0xc0: return null;
    case 0xc2: return false;
    case 0xc3: return true;
    case 0xc4: return take(r, u8(r)).slice();
    case 0xc5: return take(r, u16(r)).slice();
    case 0xc6: return take(r, u32(r)).slice();
    case 0xc7: return ext(r, u8(r));
    case 0xc8: return ext(r, u16(r));
    case 0xc9: return ext(r, u32(r));
    case 0xca: { need(r, 4); const v = r.dv.getFloat32(r.pos); r.pos += 4; return v; }
    case 0xcb: { need(r, 8); const v = r.dv.getFloat64(r.pos); r.pos += 8; return v; }
    case 0xcc: return u8(r);
    case 0xcd: return u16(r);
    case 0xce: return u32(r);
    case 0xcf: { need(r, 8); const v = r.dv.getBigUint64(r.pos); r.pos += 8; return safe(v); }
    case 0xd0: { need(r, 1); const v = r.dv.getInt8(r.pos); r.pos += 1; return v; }
    case 0xd1: { need(r, 2); const v = r.dv.getInt16(r.pos); r.pos += 2; return v; }
    case 0xd2: { need(r, 4); const v = r.dv.getInt32(r.pos); r.pos += 4; return v; }
    case 0xd3: { need(r, 8); const v = r.dv.getBigInt64(r.pos); r.pos += 8; return safe(v); }
    case 0xd4: return ext(r, 1);
    case 0xd5: return ext(r, 2);
    case 0xd6: return ext(r, 4);
    case 0xd7: return ext(r, 8);
    case 0xd8: return ext(r, 16);
    case 0xd9: return str(r, u8(r));
    case 0xda: return str(r, u16(r));
    case 0xdb: return str(r, u32(r));
    case 0xdc: return arr(r, u16(r));
    case 0xdd: return arr(r, u32(r));
    case 0xde: return map(r, u16(r));
    case 0xdf: return map(r, u32(r));
    default: throw new Error(`msgpack: unsupported type 0x${t.toString(16)}`);
  }
}

function str(r, k) { return dec.decode(take(r, k)); }
function arr(r, k) { const a = new Array(k); for (let i = 0; i < k; i++) a[i] = get(r); return a; }
function map(r, k) {
  const o = {};
  for (let i = 0; i < k; i++) {
    const key = get(r);
    if (typeof key !== "string" && typeof key !== "number") throw new Error("msgpack: map key isn't a string");
    // (a "__proto__" key is a data property here, never the prototype)
    Object.defineProperty(o, String(key), { value: get(r), enumerable: true, writable: true, configurable: true });
  }
  return o;
}

function ext(r, k) {
  need(r, 1);
  const type = r.dv.getInt8(r.pos); r.pos += 1;
  const body = take(r, k);
  if (type !== -1) throw new Error(`msgpack: unsupported extension type ${type}`);
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (k === 4) return new Date(dv.getUint32(0) * 1000);
  if (k === 8) {
    const hi = dv.getUint32(0), lo = dv.getUint32(4);
    const nsec = Math.floor(hi / 4), sec = (hi % 4) * TWO32 + lo;
    return new Date(sec * 1000 + nsec / 1e6);
  }
  if (k === 12) {
    const nsec = dv.getUint32(0), sec = Number(dv.getBigInt64(4));
    return new Date(sec * 1000 + nsec / 1e6);
  }
  throw new Error("msgpack: bad timestamp length");
}
