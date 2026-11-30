// repr(), str(), format() and `str % args`.

import { T, markRaised, FloatBox, PyDict, typeOf, lookupType, raise, isType, dictKeyOf, dictGet, hooks, Ellipsis, NotImplemented, PyBytes, PyByteArray, StrLayout, PrimBox, typeName, isinstance, toPyExc } from "./object";
import { PySet, setItems, isPyInt, fv, lookupSpecial, specialOf, intResult, floatResult, bigToFloat, strFormatOpHook, id, index, normBig, PySlice, pollInterrupt, bitLengthSmallCopies, bitLengthSmallCopiesSigned } from "./ops";
import { admitHeap } from "./heap";
import * as AC from "./argconv";
import * as FD from "./fdlibm";
import * as SP from "./strpos";

const isInt = Number.isInteger;

// ------------------------------------------------------------------ floats

export function floatRepr(x: number): string {
  if (x !== x) return "nan";
  if (x === Infinity) return "inf";
  if (x === -Infinity) return "-inf";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const [mant, exp] = x.toExponential().split("e");
  const e = +exp;
  const neg = x < 0;
  const digits = mant.replace("-", "").replace(".", "");
  let out: string;
  if (e < -4 || e >= 16) {
    out = digits[0] + (digits.length > 1 ? "." + digits.slice(1) : "") + "e" + (e < 0 ? "-" : "+") + String(Math.abs(e)).padStart(2, "0");
  } else if (e >= 0) {
    out = digits.length <= e + 1 ? digits + "0".repeat(e + 1 - digits.length) + ".0" : digits.slice(0, e + 1) + "." + digits.slice(e + 1);
  } else {
    out = "0." + "0".repeat(-e - 1) + digits;
  }
  return (neg ? "-" : "") + out;
}

// Exact binary value of a finite double as mant * 2^exp.
function decompose(x: number): [bigint, number] {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, Math.abs(x));
  const hi = buf.getUint32(0), lo = buf.getUint32(4);
  const e = (hi >>> 20) & 0x7ff;
  const m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  if (e === 0) return [m, -1074];
  return [m | (1n << 52n), e - 1075];
}

// CPython's limit on an int's decimal conversions (sys.set_int_max_str_digits;
// 0: none).  Sagebrush's default is 0 in every mode, where CPython's is
// 4300: a large integer's decimal digits (to print it, or save it to a
// file) need no setting, as a user's own computation has no default limits
// (William, Oct 24 2026; Sage, Magma and MATLAB never had this one).  A
// program that sets a limit gets CPython's checks and messages.
export const intDigits = { max: 0 };

// The memory a conversion between an int and its digits needs, admitted
// before it starts, the only bound on its size: its digits must fit in V8's
// longest string, and its peak, about (the digits twice, the pieces and
// their joins, and the value with the powers of the base it is split by,
// four times the value), in this session's heap.  A large conversion runs
// in pieces, testing for Stop between them (HARD-606-1), so one that fits
// can always be stopped.  A large one is admitted against the heap free now,
// not only the session's whole heap (admitHeap, #956).
const MAX_STR = 2 ** 29 - 24;
export function admitDigits(digits: number, valueBytes: number): void {
  if (digits > MAX_STR)
    raise(T.MemoryError, `an int of about ${digits} digits: its string would be longer than the longest this host holds (${MAX_STR} characters)`);
  admitHeap(2 * digits + 4 * valueBytes, `converting an int of about ${digits} digits`);
}

// powers[b] = [b^k, b^2k, b^4k, ...] for the pieces (k digits each at the
// bottom), made as needed.  Only the first SHARED levels (up to 16,000
// digits, a few KB each) are kept between conversions; larger powers are
// one conversion's own (local), so memory doesn't grow with each large
// conversion in a new base (HARD-50F-1).
const PIECE = 1000;
const SHARED = 5;
const powers = new Map<number, bigint[]>();
function powerOf(base: number, level: number, local: bigint[]): bigint {
  if (level < SHARED) {
    let a = powers.get(base);
    if (a === undefined) powers.set(base, (a = [BigInt(base) ** BigInt(PIECE)]));
    while (a.length <= level) a.push(a[a.length - 1] * a[a.length - 1]);
    return a[level];
  }
  while (local.length <= level - SHARED) {
    pollInterrupt();
    const prev = local.length ? local[local.length - 1] : powerOf(base, SHARED - 1, local);
    local.push(prev * prev);
  }
  return local[level - SHARED];
}

// (for tests: the bytes the kept powers take, about)
export function sharedPowerBytes(): number {
  let n = 0;
  for (const a of powers.values()) for (const p of a) n += p.toString(16).length / 2;
  return n;
}

// The decimal digits of 0 <= a < 10^(PIECE * 2^(level+1)), padded to width
// when it is given: natively when small, else split by 10^(PIECE * 2^level).
function decimalPieces(a: bigint, level: number, width: number, local: bigint[]): string {
  if (level < 4) {
    const s = a.toString();
    return width ? s.padStart(width, "0") : s;
  }
  pollInterrupt();
  const p = powerOf(10, level, local);
  const hi = a / p, lo = a - hi * p;
  const w = PIECE * 2 ** level;
  if (hi === 0n && !width) return decimalPieces(lo, level - 1, 0, local);
  return decimalPieces(hi, level - 1, width ? width - w : 0, local) + decimalPieces(lo, level - 1, w, local);
}

function decimalDigits(abs: bigint, bits: number): string {
  // (an upper bound on the digits, from the bits)
  const digits = bits * Math.log10(2) + 1;
  let level = 0;
  while (PIECE * 2 ** (level + 1) < digits) level++;
  return decimalPieces(abs, level, 0, []);
}

// The int of digits t (lowercase, no sign or underscores) in base, by halves.
export function parseDigits(t: string, base: number, local: bigint[] = []): bigint {
  if (t.length <= 4 * PIECE) {
    if (base === 10) return BigInt(t);
    let v = 0n;
    const B = BigInt(base);
    // (in runs that fit a double, so the loop over BigInts is short)
    const run = Math.floor(52 / Math.log2(base));
    for (let i = 0; i < t.length; i += run) {
      const chunk = t.slice(i, i + run);
      v = v * B ** BigInt(chunk.length) + BigInt(parseInt(chunk, base));
    }
    return v;
  }
  pollInterrupt();
  let level = 0;
  while (PIECE * 2 ** (level + 1) < t.length / 2) level++;
  const w = PIECE * 2 ** level;
  return parseDigits(t.slice(0, t.length - w), base, local) * powerOf(base, level, local) + parseDigits(t.slice(t.length - w), base, local);
}

// The decimal digits of an int, or CPython's ValueError past the limit, when
// a program has set one.
export function decimalOf(a: bigint): string {
  const m = intDigits.max;
  // (its bits found with small copies, a negative one's within one, without
  // negating it, and from them a lower bound on its digits: a value past the
  // limit or the memory is refused before it is negated or converted)
  const [lo, bits] = bitLengthSmallCopiesSigned(a);
  const atLeast = lo <= 1 ? 1 : Math.floor((lo - 1) * Math.log10(2)) + 1;
  if (m > 0 && atLeast > m) tooManyDigits();
  admitDigits(atLeast, bits / 8);
  const abs = a < 0n ? -a : a;
  const s = decimalDigits(abs, bits);
  if (m > 0 && s.length > m) tooManyDigits();
  return a < 0n ? "-" + s : s;
}

function tooManyDigits(): never {
  raise(T.ValueError, `Exceeds the limit (${intDigits.max} digits) for integer string conversion; use sys.set_int_max_str_digits() to increase the limit`);
}

// |x| rounded half-even to `p` digits after the point: [integer digits, fraction digits].
function fixedDigits(x: number, p: number): [string, string] {
  // (a double has at most 1074 binary, so as many decimal, fraction digits:
  // past them they're zeros, so a huge precision costs only the padding)
  if (p > 1100) {
    const [i, f] = fixedDigits(x, 1100);
    return [i, f + "0".repeat(p - 1100)];
  }
  const [m, e] = decompose(x);
  let q: bigint;
  if (e >= 0) q = (m << BigInt(e)) * 10n ** BigInt(p);
  else {
    const N = m * 10n ** BigInt(p);
    const D = 1n << BigInt(-e);
    q = N / D;
    const r2 = (N % D) * 2n;
    if (r2 > D || (r2 === D && q % 2n === 1n)) q += 1n;
  }
  const s = q.toString().padStart(p + 1, "0");
  return [s.slice(0, s.length - p), s.slice(s.length - p)];
}

export function formatFixed(x: number, p: number, alt = false): string {
  const [i, f] = fixedDigits(x, p);
  return (x < 0 || Object.is(x, -0) ? "-" : "") + i + (p > 0 || alt ? "." + f : "");
}

// Number of units of 10^places in |x|, rounded half-even from its exact binary value.
function decimalMultiple(x: number, places: number): bigint {
  const [m, e] = decompose(x);
  const scale = 10n ** BigInt(places);
  const num = e >= 0 ? m << BigInt(e) : m;
  const den = e >= 0 ? scale : scale << BigInt(-e);
  const q = num / den, twiceRemainder = 2n * (num % den);
  return twiceRemainder > den || (twiceRemainder === den && q % 2n === 1n) ? q + 1n : q;
}

export function roundToDecimalMultiple(x: number, places: number): number {
  const units = decimalMultiple(x, places);
  // Convert the decimal multiple to binary64 once, preserving a negative zero.
  const r = Number(`${units}e${places}`);
  return x < 0 ? -r : r;
}

// floor(log10(|x|)) exactly, for a finite nonzero x: log10's estimate, corrected by comparing |x| with 10^k exactly
// (1e-7's double is just below 10^-7, where log10 gives -7: from -7, rounding to 17 digits carries to 10^16 and
// looks right, '1e-07'; CPython's is '9.9999999999999995e-08')
function decExp(x: number): number {
  const [m, e] = decompose(x);
  const xn = e >= 0 ? m << BigInt(e) : m, xd = e >= 0 ? 1n : 1n << BigInt(-e);
  // (|x| >= 10^k)
  const atLeast = (k: number) => (k >= 0 ? xn >= 10n ** BigInt(k) * xd : xn * 10n ** BigInt(-k) >= xd);
  let k = Math.floor(FD.log10(Math.abs(x)));
  while (!atLeast(k)) k--;
  while (atLeast(k + 1)) k++;
  return k;
}

// [digits (p+1 significant), decimal exponent]
function sciDigits(x: number, p: number): [string, number] {
  if (x === 0) return ["0".repeat(p + 1), 0];
  // (from the exact exponent: the digits are p+1, or p+2 when rounding carries into the next power of ten)
  let k = decExp(x);
  for (;;) {
    let digits: string;
    if (p - k >= 0) {
      const [i, f] = fixedDigits(x, p - k);
      digits = (i + f).replace(/^0+/, "");
    } else {
      digits = decimalMultiple(x, k - p).toString();
    }
    if (digits.length === p + 1) return [digits, k];
    k += digits.length > p + 1 ? 1 : -1;
  }
}

export function formatExp(x: number, p: number, upper = false, alt = false): string {
  const [d, k] = sciDigits(x, p);
  const sign = x < 0 || Object.is(x, -0) ? "-" : "";
  const m = d[0] + (p > 0 || alt ? "." + d.slice(1) : "");
  const e = (k < 0 ? "-" : "+") + String(Math.abs(k)).padStart(2, "0");
  return sign + m + (upper ? "E" : "e") + e;
}

function formatGeneral(x: number, p: number, upper: boolean, alt: boolean, noneType: boolean): string {
  if (p === 0) p = 1;
  // (a double's exact decimal expansion has at most 767 significant digits: past 800, without '#', the digits
  // beyond are zeros that are dropped, and the notation is the same, so a huge precision costs nothing)
  if (!alt && p > 800) p = 800;
  const [, k] = sciDigits(x, p - 1);
  let s: string;
  // (the omitted type switches to exponent notation one digit sooner than 'g', as CPython's ADD_DOT_0: at k >= p - 1)
  if (-4 <= k && k < (noneType ? p - 1 : p)) {
    s = formatFixed(x, p - 1 - k, alt);
    if (!alt && s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, noneType ? ".0" : "");
  } else {
    s = formatExp(x, p - 1, upper, alt);
    // (trailing zeros after the point dropped, and then a bare point: a mantissa of 0 stays)
    if (!alt) s = s.replace(/(\.\d*?)0+(?=[eE])/, "$1").replace(/\.(?=[eE])/, "");
  }
  return s;
}

// ------------------------------------------------------------------ repr / str

const NONPRINT = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

// The repr of one character of a str, in quotes q.
function strChunk(ch: string, c: number, q: string): string {
  if (ch === q || ch === "\\") return "\\" + ch;
  if (ch === "\n") return "\\n";
  if (ch === "\r") return "\\r";
  if (ch === "\t") return "\\t";
  if (c < 0x20 || c === 0x7f) return "\\x" + c.toString(16).padStart(2, "0");
  if (c < 0x7f || ch === " ") return ch;
  if (NONPRINT.test(ch)) {
    if (c <= 0xff) return "\\x" + c.toString(16).padStart(2, "0");
    if (c <= 0xffff) return "\\u" + c.toString(16).padStart(4, "0");
    return "\\U" + c.toString(16).padStart(8, "0");
  }
  return ch;
}

export function strRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = q;
  for (const ch of s) out += strChunk(ch, ch.codePointAt(0)!, q);
  return out + q;
}

// The first max code points of a str's repr, as CPython's %.<max>R, without
// making the whole repr: its quotes chosen from the whole str (single,
// double: whether it has a ' and a "), then its characters' reprs while
// they fit, a printable character one code point, an escape its characters
// (cut where the whole repr would be cut), and the closing quote if the
// whole str's repr fits.  At most max code points of s are read.
export function strReprPrefix(s: string, max: number, single: boolean, double: boolean): string {
  const q = single && !double ? '"' : "'";
  let out = q, n = 1, i = 0;
  while (i < s.length && n < max) {
    const c = s.codePointAt(i)!, w = c > 0xffff ? 2 : 1;
    const ch = s.slice(i, i + w), r = strChunk(ch, c, q);
    // (an escape is ASCII: its length is its code points; else one character)
    const len = r === ch ? 1 : r.length;
    if (n + len > max) return out + r.slice(0, max - n);
    out += r;
    n += len;
    i += w;
  }
  return i >= s.length && n < max ? out + q : out;
}

// The repr of one byte, in quotes q (a char code).
function byteChunk(c: number, q: number): string {
  if (c === q || c === 92) return "\\" + String.fromCharCode(c);
  if (c === 10) return "\\n";
  if (c === 13) return "\\r";
  if (c === 9) return "\\t";
  if (c < 0x20 || c >= 0x7f) return "\\x" + c.toString(16).padStart(2, "0");
  return String.fromCharCode(c);
}

// (array: a bytearray's, which escapes ' whichever quote it chose, as CPython's bytearray_repr)
export function bytesRepr(a: ArrayLike<number>, array = false): string {
  let hasSingle = false, hasDouble = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 39) hasSingle = true;
    if (a[i] === 34) hasDouble = true;
  }
  const q = hasSingle && !hasDouble ? '"' : "'";
  let out = "b" + q;
  for (let i = 0; i < a.length; i++) out += array && a[i] === 39 ? "\\'" : byteChunk(a[i], q.charCodeAt(0));
  return out + q;
}

// The first max characters of the repr of bytes' first max bytes, as
// CPython's int() error (it reprs PyBytes_FromStringAndSize(s, min(n, 200))
// cut at 200): the quotes chosen from those bytes only.
export function bytesReprPrefix(a: ArrayLike<number>, max: number): string {
  let single = false, double = false;
  for (let i = 0; i < Math.min(a.length, max); i++) {
    if (a[i] === 39) single = true;
    else if (a[i] === 34) double = true;
  }
  const q = single && !double ? '"' : "'";
  let out = "b" + q, i = 0;
  while (i < a.length && out.length < max) {
    const r = byteChunk(a[i], q.charCodeAt(0));
    if (out.length + r.length > max) return out + r.slice(0, max - out.length);
    out += r;
    i++;
  }
  return i >= a.length && out.length < max ? out + q : out;
}

export const hex = (n: number) => "0x" + n.toString(16);

const reprActive = new Set<any>();

// A __repr__ may change the list or dict it is in while that is shown (one
// that appends to its list at every step would never end): the items
// reached past the length each had when its repr began, and their
// characters, counted from the outermost repr (nested ones too), at most
// these; past them, MemoryError. A list or dict that nothing changes is
// never refused. The same limits and error as a notebook's display
// (lib/_pyjs_pretty.py LIMITS).
export const REPR_GROWTH = { steps: 2 ** 23, chars: 2 ** 26 };
let grownSteps = 0, grownChars = 0;
function grown(chars: number): void {
  grownSteps++;
  grownChars += chars;
  if (grownSteps > REPR_GROWTH.steps || grownChars > REPR_GROWTH.chars) {
    raise(T.MemoryError, `displaying this value takes more than Sagebrush's limit of ${REPR_GROWTH.steps} steps or ${REPR_GROWTH.chars} characters (a __repr__ may be changing it as it is shown)`);
  }
}

export function repr(x: any): string {
  switch (typeof x) {
    case "string":
      return strRepr(x);
    case "number":
      return isInt(x) ? String(x) : floatRepr(x);
    case "bigint":
      return decimalOf(x);
    case "boolean":
      return x ? "True" : "False";
    case "function":
      if (isType(x)) {
        const m = (x as any).$meta;
        if (m !== undefined) {
          const f = lookupType(m, "__repr__");
          if (f !== T.type.$dict.get("__repr__")) return lookupSpecial(x, "__repr__")(x);
        }
        // __module__ as CPython reads it: the class dict's (assigned or set
        // in the body), else where the class was made
        const dm = x.$dict?.get("__module__");
        const mod = typeof dm === "string" ? dm : x.$module;
        return `<class '${mod === "builtins" ? "" : mod + "."}${x.$qualname}'>`;
      }
      if (x.$self !== undefined) return `<bound method ${x.$func.__qualname__ ?? x.$func.__name__} of ${repr(x.$self)}>`;
      if (x.$pyfn === true && x.$builtinMethod !== true) return `<function ${x.__qualname__} at ${hex(id(x))}>`;
      return `<built-in function ${x.__name__ ?? x.name}>`;
  }
  if (x === null) return "None";
  if (x instanceof FloatBox) return floatRepr(x.v);
  if (x instanceof PyBytes) {
    const r = bytesRepr(x.a.subarray(0, x.n), x instanceof PyByteArray);
    // (a bytearray subclass's repr has its own name, as CPython's: B(b'xy'))
    return x instanceof PyByteArray ? `${typeOf(x).$name}(${r})` : r;
  }
  if (x === Ellipsis) return "Ellipsis";
  if (x === NotImplemented) return "NotImplemented";
  if (Array.isArray(x) && (x as any).$cls === undefined) return seqRepr(x);
  const f = lookupSpecial(x, "__repr__");
  if (f !== undefined) {
    const r = f(x);
    // a str subclass is a string (CPython accepts it)
    if (r instanceof StrLayout) return r.$v;
    if (typeof r !== "string") raise(T.TypeError, `__repr__ returned non-string (type ${typeOf(r).$name})`);
    return r;
  }
  return defaultRepr(x);
}

export function seqRepr(x: any[]): string {
  {
    if (reprActive.has(x)) return (x as any).$t ? "(...)" : "[...]";
    if (reprActive.size === 0) grownSteps = grownChars = 0;
    reprActive.add(x);
    try {
      if ((x as any).$t) {
        const body = x.map(repr).join(", ");
        return x.length === 1 ? `(${body},)` : `(${body})`;
      }
      // (as CPython's list repr: by index, to the list's length at each
      // step, so that a __repr__ that changes the list is seen)
      const n0 = x.length;
      const parts: string[] = new Array(n0);
      let i = 0;
      for (; i < n0 && i < x.length; i++) parts[i] = repr(x[i]);
      if (i < n0) parts.length = i;
      // (past the length it had: grown while shown, bounded)
      for (; i < x.length; i++) {
        const r = repr(x[i]);
        grown(r.length + 2);
        parts.push(r);
      }
      return `[${parts.join(", ")}]`;
    } finally {
      reprActive.delete(x);
    }
  }
}

export function defaultRepr(x: any): string {
  const t = typeOf(x);
  // (the module as CPython's object.__repr__ reads it, type_module: the class dict's __module__, assigned in
  // the body or later, else where the class was made; a non-str one shows no module)
  const dm = t.$dict?.get("__module__");
  const mod = dm === undefined ? t.$module : typeof dm === "string" ? dm : "builtins";
  return `<${mod === "builtins" ? "" : mod + "."}${t.$qualname} object at ${hex(id(x))}>`;
}

export function dictRepr(d: PyDict): string {
  if (reprActive.has(d)) return "{...}";
  if (reprActive.size === 0) grownSteps = grownChars = 0;
  reprActive.add(d);
  try {
    const parts: string[] = [];
    // (the dict's entries as they are when reached: one a __repr__ adds is
    // reached too, past the size the dict had, bounded)
    const n0 = d.$m.size;
    for (const [k, v] of d.$m) {
      const r = repr(dictKeyOf(d, k)) + ": " + repr(v);
      if (parts.length >= n0) grown(r.length + 2);
      parts.push(r);
    }
    return "{" + parts.join(", ") + "}";
  } finally {
    reprActive.delete(d);
  }
}

export function setRepr(s: PySet): string {
  const items = setItems(s);
  const name = s.$frozen ? "frozenset" : "set";
  if (items.length === 0) return name + "()";
  const body = "{" + items.map(repr).join(", ") + "}";
  return s.$frozen ? `frozenset(${body})` : body;
}

export function str(x: any): string {
  switch (typeof x) {
    case "string":
      return x;
    case "number":
      return isInt(x) ? String(x) : floatRepr(x);
    case "bigint":
      return decimalOf(x);
    case "boolean":
      return x ? "True" : "False";
  }
  if (x === null) return "None";
  if (x instanceof FloatBox) return floatRepr(x.v);
  const f = lookupSpecial(x, "__str__");
  if (f !== undefined) {
    const r = f(x);
    // a str subclass is a string (CPython accepts it)
    if (r instanceof StrLayout) return r.$v;
    if (typeof r !== "string") raise(T.TypeError, `__str__ returned non-string (type ${typeOf(r).$name})`);
    return r;
  }
  return repr(x);
}

hooks.repr = repr;

// ------------------------------------------------------------------ format()

interface Spec {
  fill: string;
  align: string;
  sign: string;
  z: boolean;
  alt: boolean;
  zero: boolean;
  width: number;
  grouping: string;
  precision: number;
  // (Python 3.14's grouping of the fraction's digits: ',' or '_' after the precision)
  frac: string;
  type: string;
  // (a sign written in the spec, '-' too: refused where CPython refuses any, for str and 'c')
  explicitSign?: boolean;
}

// (a run of decimal digits, Unicode ones too (CPython's Py_UNICODE_TODECIMAL), as its value: each digit's value is
// its distance from the start of its run of ten)
// (Unicode 16's decimal digits, CPython 3.14's: the engine's, but for Unicode 17's U+11DE0..U+11DE9, as types.ts's ND)
const ND_ONE = "(?![\\u{11DE0}-\\u{11DE9}])\\p{Nd}";
export const ND_RUN = new RegExp(`^(?:${ND_ONE})+$`, "u");

export function decimalValue(ds: string): number {
  return Number(decimalInt(ds));
}

// (the same as a Python int, exact: a str.format index or key)
export function decimalInt(ds: string): any {
  let v = 0n;
  for (const c of ds) {
    const k = c.codePointAt(0)!;
    let z = k;
    if (k >= 48 && k <= 57) z = 48;
    else while (/\p{Nd}/u.test(String.fromCodePoint(z - 1))) z--;
    v = v * 10n + BigInt((k - z) % 10);
    if (v > 0x7fffffffffffffffn) raise(T.ValueError, "Too many decimal digits in format string");
  }
  return normBig(v);
}

// (tn: the type named in an invalid spec's error, as CPython 3.14's; the grouping checked against the
// presentation type, or the object's default one, as its parse_internal_render_format_spec checks it: ',' with
// decimal and float types only, '_' with those and b, o, x, X)
const SPEC = new RegExp(`^(?:(.)?([<>=^]))?([-+ ])?(z)?(#)?(0)?((?:${ND_ONE})+)?([,_])?(?:\\.((?:${ND_ONE})*)([,_])?)?([bcdeEfFgGnosxX%])?$`, "su");
function parseSpec(spec: string, tn: string): Spec {
  const m = SPEC.exec(spec);
  if (m === null) raise(T.ValueError, `Invalid format specifier '${spec}' for object of type '${tn}'`);
  if (m[9] === "" && m[10] === undefined) raise(T.ValueError, "Format specifier missing precision");
  const t = m[11] ?? (tn === "str" ? "s" : tn === "int" || tn === "bool" ? "d" : "");
  if (m[8] && !("defgEG%F".includes(t) || (m[8] === "_" && "boxX".includes(t)))) raise(T.ValueError, `Cannot specify '${m[8]}' with '${t}'.`);
  if (m[10] && t === "n") raise(T.ValueError, `Cannot specify '${m[10]}' with 'n'.`);
  return {
    fill: m[1] ?? (m[6] ? "0" : " "),
    align: m[2] ?? (m[6] ? "=" : ""),
    sign: m[3] ?? "-",
    z: !!m[4],
    alt: !!m[5],
    zero: !!m[6],
    width: m[7] ? decimalValue(m[7]) : 0,
    grouping: m[8] ?? "",
    precision: m[9] ? decimalValue(m[9]) : -1,
    frac: m[10] ?? "",
    type: m[11] ?? "",
    explicitSign: !!m[3],
  };
}

// Zero padding with a grouping separator pads the digits themselves, so the
// zeros get separators too ('{:07,}'.format(0) == '000,000'): the fewest digits
// whose grouped length reaches the width, found by count, then grouped once
// (around: the sign, prefix and fraction written beside the digits)
function zeroGroup(digits: string, sep: string, n: number, need: number, around: number): string {
  // (a width past the longest string refused first, as a str's padding is (allocStr): past 2**53 the count below
  // could not advance)
  AC.allocStr(need + around);
  // (L(d) = d + floor((d - 1) / n) grows by 1 or 2 a step: start just below the width's share of digits)
  let d = Math.max(digits.length, need - Math.ceil(need / (n + 1)) - 1);
  while (d + Math.floor((d - 1) / n) < need) d++;
  // (then the result's own length, which can pass the width by one where a separator would lead
  // ('{:04,}'.format(0) == '0,000'): refused at the same limit)
  AC.allocStr(d + Math.floor((d - 1) / n) + around);
  // (the groups the digits reach grouped, the zeros before them repeated whole: one piece per group would not fit
  // the heap near the longest string)
  const k = Math.ceil(digits.length / n) * n;
  if (d <= k) return group(digits.padStart(d, "0"), sep, n);
  const r = d - k;
  return (r % n ? "0".repeat(r % n) + sep : "") + ("0".repeat(n) + sep).repeat(Math.floor(r / n)) + group(digits.padStart(k, "0"), sep, n);
}

// (the fraction's digits in a float's body grouped in threes from the point, as Python 3.14's: up to an exponent
// or a percent sign)
function groupFrac(body: string, sep: string): string {
  if (!sep) return body;
  return body.replace(/\.(\d+)/, (_m, f: string) => "." + (f.match(/\d{1,3}/g) ?? []).join(sep));
}

function group(digits: string, sep: string, n: number): string {
  if (!sep) return digits;
  let out = "";
  for (let i = digits.length; i > 0; i -= n) out = digits.slice(Math.max(0, i - n), i) + (out ? sep + out : "");
  return out;
}

function pad(body: string, sign: string, s: Spec, defaultAlign: string): string {
  const align = s.align || defaultAlign;
  // (counted in place: the body can be near the longest string)
  const len = SP.cpLen(body) + sign.length;
  if (len >= s.width) return sign + body;
  const fill = s.fill.repeat(s.width - len);
  // (the fill meets the body: no lone surrogates joined, SP.glue)
  const G = SP.glue;
  switch (align) {
    case "<":
      return G(sign + body, fill);
    case "^": {
      const half = Math.floor((s.width - len) / 2);
      return G(G(s.fill.repeat(half), sign + body), s.fill.repeat(s.width - len - half));
    }
    case "=":
      return G(G(sign, fill), body);
    default:
      return G(fill, sign + body);
  }
}

function signOf(neg: boolean, s: Spec): string {
  return neg ? "-" : s.sign === "+" ? "+" : s.sign === " " ? " " : "";
}

// (CPython's format_long_internal: a float presentation type converts it;
// otherwise no precision, no z, and for 'c' no sign or #, and a code point
// in range(0x110000), a C long first)
const LONG_MAX = 9223372036854775807n;
function formatInt(v: bigint, s: Spec): string {
  if ("eEfFgG%".includes(s.type) && s.type !== "") {
    // (as float(v): an int past the largest float is an OverflowError, never inf)
    const x = Number(v);
    if (!Number.isFinite(x)) raise(T.OverflowError, "int too large to convert to float");
    return formatFloat(x, s);
  }
  if (!"bcdoxXn".includes(s.type)) raise(T.ValueError, `Unknown format code '${s.type}' for object of type 'int'`);
  if (s.precision >= 0) raise(T.ValueError, "Precision not allowed in integer format specifier");
  if (s.z) raise(T.ValueError, "Negative zero coercion (z) not allowed in integer format specifier");
  const neg = v < 0n;
  // (|v| only for the non-decimal types: a decimal one is admitted before
  // anything is negated, in decimalOf)
  let digits: string, prefix = "";
  switch (s.type) {
    case "b": digits = (neg ? -v : v).toString(2); prefix = "0b"; break;
    case "o": digits = (neg ? -v : v).toString(8); prefix = "0o"; break;
    case "x": digits = (neg ? -v : v).toString(16); prefix = "0x"; break;
    case "X": digits = (neg ? -v : v).toString(16).toUpperCase(); prefix = "0X"; break;
    case "c":
      if (s.explicitSign || s.alt) raise(T.ValueError, `${s.alt && !s.explicitSign ? "Alternate form (#)" : "Sign"} not allowed with integer format specifier 'c'`);
      if (v > LONG_MAX || v < -LONG_MAX - 1n) raise(T.OverflowError, "Python int too large to convert to C long");
      if (neg || v >= 0x110000n) raise(T.OverflowError, "%c arg not in range(0x110000)");
      return pad(String.fromCodePoint(Number(v)), "", s, ">");
    default:
      digits = decimalOf(v);
      if (neg) digits = digits.slice(1);
  }
  const sign = signOf(neg, s) + (s.alt ? prefix : "");
  const gn = s.type === "" || s.type === "d" || s.type === "n" ? 3 : 4;
  // (zero fill with '=' alignment, written or by the 0 flag: the padding zeros grouped too, as CPython's)
  digits = s.grouping && s.fill === "0" && s.align === "=" ? zeroGroup(digits, s.grouping, gn, s.width - sign.length, sign.length) : group(digits, s.grouping, gn);
  return pad(digits, sign, s, ">");
}

// A float's digits for spec s, without its sign or grouping, and whether it
// is negative (not a z-coerced zero): the presentation type checked first,
// for infinities and NaNs too (CPython's format_float_internal: "INF" for
// F, E and G, "inf%" for %). complex: a complex's component, whose omitted
// type is repr's digits without ".0" ('r'), or 'g' with a precision.
function floatBody(x: number, s: Spec, tn: string, complex = false): [boolean, string] {
  const neg = x < 0 || Object.is(x, -0);
  const a = Math.abs(x);
  const p = s.precision;
  if (!(complex ? "eEfFgGn" : "eEfFgGn%").includes(s.type)) raise(T.ValueError, `Unknown format code '${s.type}' for object of type '${tn}'`);
  // (CPython 3.14.10's: a precision past INT_MAX - 1024 refused, before anything is allocated)
  if (p > 2147482623) raise(T.ValueError, "precision too big");
  let body: string;
  if (!Number.isFinite(a)) {
    body = a !== a ? "nan" : "inf";
    if (s.type === "F" || s.type === "E" || s.type === "G") body = body.toUpperCase();
    if (s.type === "%") body += "%";
    return [neg, body];
  }
  switch (s.type) {
    case "f":
    case "F":
      body = formatFixed(a, p < 0 ? 6 : p, s.alt);
      break;
    case "e":
    case "E":
      body = formatExp(a, p < 0 ? 6 : p, s.type === "E", s.alt);
      break;
    case "g":
    case "G":
    case "n":
      body = formatGeneral(a, p < 0 ? 6 : p, s.type === "G", s.alt, false);
      break;
    case "%": {
      // (times 100 in double precision, as CPython: past the largest float that is inf, shown "inf%")
      const h = a * 100;
      body = (Number.isFinite(h) ? formatFixed(h, p < 0 ? 6 : p, s.alt) : "inf") + "%";
      break;
    }
    default:
      if (!complex) {
        body = p < 0 ? floatRepr(a) : formatGeneral(a, p, false, s.alt, true);
        // ('#' with neither type nor precision: repr's digits, a decimal point always, '1.e+20')
        if (p < 0 && s.alt && Number.isFinite(a) && !body.includes(".")) body = body.replace(/(?=e)|$/, ".");
      } else if (p >= 0) body = formatGeneral(a, p, false, s.alt, false);
      else {
        body = floatRepr(a).replace(/\.0(?=e|$)/, "");
        if (s.alt && !body.includes(".")) body = body.replace(/(?=e)|$/, ".");
      }
  }
  if (s.type === "F" || s.type === "E" || s.type === "G") body = body.toUpperCase();
  // (z: a negative value that shows as zero is shown as zero)
  // (only a body of digits, all zero: inf% has none, and stays negative)
  const negZero = s.z && neg && /\d/.test(body) && !/[1-9]/.test(body.replace(/e.*$/i, ""));
  return [neg && !negZero, body];
}

function formatFloat(x: number, s: Spec): string {
  let [neg, body] = floatBody(x, s, "float");
  if (Number.isFinite(x)) body = groupFrac(body, s.frac);
  if (s.grouping && Number.isFinite(x)) {
    const [ip] = body.split(/(?=[.eE%])/, 2);
    const signLen = signOf(neg, s).length;
    const rest = body.slice(ip.length);
    body = (s.fill === "0" && s.align === "=" && /^\d+$/.test(ip) ? zeroGroup(ip, s.grouping, 3, s.width - signLen - rest.length, signLen + rest.length) : group(ip, s.grouping, 3)) + rest;
  }
  return pad(body, signOf(neg, s), s, ">");
}

// format(z, spec), as CPython's format_complex_internal: no zero padding
// and no '=' alignment; each component formatted without width (the
// imaginary one always signed, but alone), then the width, fill and
// alignment (right by default) applied to the whole; an omitted type
// as str(), in parentheses unless the real part is +0.0 and omitted
export function formatComplex(re: number, im: number, spec: string): string {
  const s = parseSpec(spec, "complex");
  if (s.fill === "0") raise(T.ValueError, "Zero padding is not allowed in complex format specifier");
  if (s.align === "=") raise(T.ValueError, "'=' alignment flag is not allowed in complex format specifier");
  const skipRe = s.type === "" && re === 0 && !Object.is(re, -0);
  const parens = s.type === "" && !skipRe;
  const part = (x: number, sign: string): string => {
    const ps: Spec = { ...s, sign, width: 0, fill: " ", align: "" };
    const [neg, body] = floatBody(x, ps, "complex", true);
    let b = Number.isFinite(x) ? groupFrac(body, s.frac) : body;
    if (s.grouping && Number.isFinite(x)) {
      const [ip] = b.split(/(?=[.eE])/, 2);
      b = group(ip, s.grouping, 3) + b.slice(ip.length);
    }
    return signOf(neg, ps) + b;
  };
  const reStr = skipRe ? "" : part(re, s.sign);
  const imStr = part(im, skipRe ? s.sign : "+");
  return pad(`${parens ? "(" : ""}${reStr}${imStr}j${parens ? ")" : ""}`, "", s, ">");
}

export function format(v: any, specArg: string): string {
  // (a str subclass's spec by its payload for the builtin formatting; a __format__ gets the object itself, as CPython's)
  const spec: string = (specArg as any) instanceof StrLayout ? (specArg as any).$v : specArg;
  if (typeof v === "string") {
    if (spec === "") return v;
    const s = parseSpec(spec, "str");
    if (s.type !== "" && s.type !== "s") raise(T.ValueError, `Unknown format code '${s.type}' for object of type 'str'`);
    if (s.explicitSign) raise(T.ValueError, "Sign not allowed in string format specifier");
    if (s.z) raise(T.ValueError, "Negative zero coercion (z) not allowed in string format specifier");
    if (s.alt) raise(T.ValueError, "Alternate form (#) not allowed in string format specifier");
    if (s.grouping) raise(T.ValueError, "Cannot specify ',' with 's'.");
    if (s.align === "=") {
      if (!s.zero || /^(.)?=/su.test(spec)) raise(T.ValueError, "'=' alignment not allowed in string format specifier");
      s.align = "<";
    }
    return pad(s.precision >= 0 ? [...v].slice(0, s.precision).join("") : v, "", s, "<");
  }
  if (typeof v === "boolean" && spec === "") return v ? "True" : "False";
  if (isPyInt(v)) {
    if (spec === "") return typeof v === "bigint" ? decimalOf(v) : String(+v);
    return formatInt(typeof v === "bigint" ? v : BigInt(+v), parseSpec(spec, typeof v === "boolean" ? "bool" : "int"));
  }
  if (typeof v === "number" || v instanceof FloatBox) {
    const x = fv(v)!;
    if (spec === "") return floatRepr(x);
    return formatFloat(x, parseSpec(spec, "float"));
  }
  const f = lookupSpecial(v, "__format__");
  if (f !== undefined) {
    const r = f(v, specArg);
    // (a str subclass's instance too, by its payload here; the builtin format() keeps it: formatObj)
    if (r instanceof StrLayout) return r.$v as string;
    if (typeof r !== "string") raise(T.TypeError, "__format__ must return a str");
    return r;
  }
  if (spec !== "") raise(T.TypeError, `unsupported format string passed to ${typeOf(v).$name}.__format__`);
  return str(v);
}

// The builtin format(v, spec): format()'s result, but a __format__'s str subclass result kept as returned (str's own
// __format__ returns a str subclass's instance itself where it pads and cuts nothing, as CPython's)
export function formatObj(v: any, spec: any): any {
  if ((typeof v === "object" || typeof v === "function") && v !== null && !(v instanceof FloatBox) && !isPyInt(v)) {
    const f = lookupSpecial(v, "__format__");
    if (f !== undefined) {
      const r = f(v, spec);
      if (typeof r === "string" || r instanceof StrLayout) return r;
      raise(T.TypeError, "__format__ must return a str");
    }
  }
  return format(v, spec instanceof StrLayout ? (spec.$v as string) : spec);
}

// f"{x!r:>10}"
// An f-string's pieces, joined without joining lone surrogates (CORR-C4D-1).
export function fcat(...parts: any[]): string {
  return SP.joinChecked(parts.map((p) => (p instanceof StrLayout ? p.$v : p)), "");
}

// ascii(x): repr(x), its non-ASCII code points escaped
export function ascii(x: any): string {
  return asciiEscape(repr(x));
}
function asciiEscape(s: string): string {
  return s.replace(/[^\x00-\x7f]/gu, (c) => {
    const n = c.codePointAt(0)!;
    return n <= 0xff ? "\\x" + n.toString(16).padStart(2, "0") : n <= 0xffff ? "\\u" + n.toString(16).padStart(4, "0") : "\\U" + n.toString(16).padStart(8, "0");
  });
}

// (an f-string's field: its format result, a str subclass's instance kept as the builtin format() keeps it, which an
// f-string of that one field gives, as CPython's FORMAT_WITH_SPEC; fcat joins the payloads)
export function fmt(v: any, conv: string | null, spec: any): any {
  if (conv !== null) v = convert(v, conv);
  else if (spec === "" && typeof v === "string") return v;
  return formatObj(v, spec);
}

// A replacement field's conversion, as CPython's do_conversion: !r and !s their hook's result as returned (a str
// subclass's instance kept, so its own __format__ formats it), !a that result if it is all ASCII, else the escaped
// text; a builtin value's as repr(), str() and ascii() give it
export function convert(v: any, conv: string): any {
  if (conv !== "r" && conv !== "s" && conv !== "a") raise(T.ValueError, `Unknown conversion specifier ${conv}`);
  // (a str subclass's instance too: !s calls its class's own __str__, as CPython's PyObject_Str)
  if ((typeof v === "object" || typeof v === "function") && v !== null && !(v instanceof FloatBox)) {
    // (object's own __str__ is the repr, its result as returned; only a hook a class defines can return a str
    // subclass's instance: a builtin type's is repr()'s and str()'s, which know its forms)
    const t = typeOf(v);
    const name = conv === "s" && lookupType(t, "__str__") !== lookupType(T.object, "__str__") ? "__str__" : "__repr__";
    const hook = lookupType(t, name);
    const f = hook === undefined || hook === null || (typeof hook === "function" && hook.$builtinMethod === true) ? undefined : lookupSpecial(v, name);
    if (f !== undefined) {
      const r = f(v);
      if (r instanceof StrLayout) return conv === "a" && /[^\x00-\x7f]/.test(r.$v as string) ? asciiEscape(r.$v as string) : r;
      if (typeof r !== "string") raise(T.TypeError, `${name} returned non-string (type ${typeName(r)})`);
      return conv === "a" ? asciiEscape(r) : r;
    }
  }
  return conv === "r" ? repr(v) : conv === "s" ? str(v) : ascii(v);
}

// str(v) as CPython's format_obj writes it for an empty spec: a str subclass's instance that a class's own __str__
// returns kept when nonempty, as the writer hands back the one string it was given; an empty one is ''
export function strOfSelf(v: any): any {
  const o = convert(v, "s");
  return typeof o === "string" || o.$v !== "" ? o : "";
}

// ------------------------------------------------------------------ str % args

// Follows CPython's unicode_format_arg_parse: a non-tuple mapping (anything
// with __getitem__) is both the single positional argument and the source
// of %(key) lookups; after a key lookup the looked-up value is the argument.
// A %e/%f/%g argument that is not a number: CPython's PyFloat_AsDouble, its
// special method called once and the result checked (__float__'s a float, a
// subclass with its DeprecationWarning; __index__'s an int, converted)
// (an exception raised by Python code or the runtime, not a JS failure)
const isPyException = (e: any): boolean => e !== null && typeof e === "object" && e.$cls !== undefined && isinstance(e, T.BaseException);
// An int subclass whose __float__ is its own, not int's (None too: called,
// it is CPython's TypeError)
function intSubclassFloat(v: any): boolean {
  if (!(v instanceof PrimBox) || !isPyInt(v.$v)) return false;
  const f = lookupType(typeOf(v), "__float__");
  return f !== undefined && (f === null || (f.$unboxing !== true && f !== T.int.$dict.get("__float__")));
}
function floatOfArg(v: any): number {
  let name = "__float__";
  let f = lookupType(typeOf(v), name);
  if (f === undefined) f = lookupType(typeOf(v), (name = "__index__"));
  if (f === undefined) raise(T.TypeError, `must be real number, not ${typeOf(v).$name}`);
  const r = specialOf(v, f, name)(v);
  if (name === "__float__") return floatResult(v, r);
  const k = intResult(name, r);
  return typeof k === "bigint" ? bigToFloat(k) : k;
}

export function percentFormat(fmtStr: string, args: any, bytesMode = false): string {
  const isTuple = Array.isArray(args) && (args as any).$t === true;
  const dict = !isTuple && typeof args !== "string" && (args instanceof PyDict || Array.isArray(args) || (args !== null && typeof args === "object" && lookupType(typeOf(args), "__getitem__") !== undefined)) ? args : null;
  let cur: any = args;
  let arglen = isTuple ? args.length : -1;
  let argidx = isTuple ? 0 : -2;
  const nextArg = () => {
    if (argidx < arglen) {
      if (arglen < 0) {
        argidx = -1;
        return cur;
      }
      return cur[argidx++];
    }
    raise(T.TypeError, "not enough arguments for format string");
  };
  const intOf = (v: any, type: string, needIndex: boolean): bigint => {
    if (typeof v === "boolean") return BigInt(+v);
    if (isPyInt(v)) return BigInt(v);
    // an int subclass: its exact value (fv would round it through a double,
    // changing 2^53 + 1: the fifth review's V1)
    if (v instanceof PrimBox && isPyInt(v.$v)) return BigInt(v.$v);
    // (an exact float; a float subclass's own __index__ or __int__ is used, as
    // mainformatlong's PyNumber_Index / PyNumber_Long)
    if (!needIndex && fv(v) !== undefined && !(v instanceof PrimBox)) return BigInt(Math.trunc(fv(v)!));
    // (%o %x %X %c: PyNumber_Index; %d %i %u: PyNumber_Long, __int__ before __index__)
    for (const name of needIndex ? ["__index__"] : ["__int__", "__index__"]) {
      // (special()'s per-class cache: a miss, __int__ before __index__, is not an MRO walk)
      const f = lookupSpecial(v, name);
      if (f !== undefined) {
        // (as CPython's mainformatlong: the result checked as PyNumber_Index's
        // or PyNumber_Long's, a bool or int subclass with its DeprecationWarning,
        // and any TypeError on the way is the format's own)
        try {
          return BigInt(intResult(name, f(v)));
        } catch (e) {
          if (!isinstance(toPyExc(e), T.TypeError)) throw e;
        }
        break;
      }
    }
    raise(T.TypeError, `%${type} format: ${needIndex ? "an integer" : "a real number"} is required, not ${typeOf(v).$name}`);
  };
  let out = "";
  const seams: number[] = []; // (a field's ends: no lone surrogates joined, SP.checkSeams)
  const n = fmtStr.length;
  let i = 0;
  while (i < n) {
    const k = fmtStr.indexOf("%", i);
    if (k < 0) {
      out += fmtStr.slice(i);
      break;
    }
    out += fmtStr.slice(i, k);
    i = k + 1;
    if (i < n && fmtStr[i] === "%") {
      out += "%";
      i++;
      continue;
    }
    if (i < n && fmtStr[i] === "(") {
      if (dict === null) raise(T.TypeError, "format requires a mapping");
      let depth = 1;
      const ks = ++i;
      while (i < n && depth > 0) {
        if (fmtStr[i] === "(") depth++;
        else if (fmtStr[i] === ")") depth--;
        i++;
      }
      if (depth > 0) raise(T.ValueError, "incomplete format key");
      cur = getitemMapping(dict, fmtStr.slice(ks, i - 1));
      arglen = -1;
      argidx = -2;
    }
    let flags = "";
    while (i < n && "-+ #0".includes(fmtStr[i])) flags += fmtStr[i++];
    let width = 0, precision = -1;
    const num = (): number => {
      if (fmtStr[i] === "*") {
        i++;
        const v = nextArg();
        if (!isPyInt(v)) raise(T.TypeError, "* wants int");
        return Number(v);
      }
      const m = /^\d+/.exec(fmtStr.slice(i, i + 20));
      if (m === null) return -1;
      i += m[0].length;
      return parseInt(m[0]);
    };
    width = num();
    let left = flags.includes("-");
    if (width < -1 || (width < 0 && fmtStr[i - 1] === "*")) {
      left = true;
      width = -width;
    }
    if (width < 0) width = 0;
    if (fmtStr[i] === ".") {
      i++;
      precision = Math.max(0, num());
    }
    while (i < n && "hlL".includes(fmtStr[i])) i++;
    if (i >= n) raise(T.ValueError, "incomplete format");
    const type = fmtStr[i++];
    const zero = flags.includes("0") && !left;
    const sign = flags.includes("+") ? "+" : flags.includes(" ") ? " " : "";
    const padW = (body: string, numeric: boolean, signPart = ""): string => {
      const len = [...body].length + signPart.length;
      if (len >= width) return signPart + body;
      if (left) return signPart + body + " ".repeat(width - len);
      if (zero && numeric) return signPart + "0".repeat(width - len) + body;
      return " ".repeat(width - len) + signPart + body;
    };
    let body: string;
    switch (type) {
      case "b":
      case "s":
      case "r":
      case "a": {
        const v = nextArg();
        if (bytesMode && (type === "s" || type === "b")) {
          if (v instanceof PyBytes) body = Buffer.from(v.a.subarray(0, v.n)).toString("latin1");
          else {
            const f = lookupType(typeOf(v), "__bytes__");
            if (f === undefined) raise(T.TypeError, `%b requires a bytes-like object, or an object that implements __bytes__, not '${typeOf(v).$name}'`);
            const r = lookupSpecial(v, "__bytes__")(v);
            body = Buffer.from(r.a.subarray(0, r.n)).toString("latin1");
          }
        } else if (type === "b") raise(T.ValueError, `unsupported format character 'b' (0x62) at index ${i - 1}`);
        // (%a, and bytes' %r: ascii(v)'s text, as CPython's PyObject_ASCII; no __format__ is called)
        else body = type === "s" ? str(v) : type === "r" && !bytesMode ? repr(v) : ascii(v);
        if (precision >= 0) body = [...body].slice(0, precision).join("");
        body = padW(body, false);
        break;
      }
      case "c": {
        const v = nextArg();
        let c: string;
        if (bytesMode) {
          if (v instanceof PyBytes && v.n === 1) c = String.fromCharCode(v.a[0]); // (a bytearray too: PyByteArray extends PyBytes)
          else {
            // (CPython's byte_converter: a 1-byte bytes, else PyNumber_Index,
            // whose errors are raised, then the range)
            let k: number | bigint;
            if (isPyInt(v) || typeof v === "boolean") k = typeof v === "boolean" ? +v : (v as any);
            else if (v instanceof PrimBox && isPyInt(v.$v)) k = v.$v;
            else {
              const f = lookupType(typeOf(v), "__index__");
              if (f === undefined) {
                const what = v instanceof PyBytes ? `a ${typeName(v)} object of length ${v.n}` : typeName(v);
                raise(T.TypeError, `%c requires an integer in range(256) or a single byte, not ${what}`);
              }
              k = intResult("__index__", specialOf(v, f, "__index__")(v));
            }
            if (!(Number(k) >= 0 && Number(k) < 256)) raise(T.OverflowError, "%c arg not in range(256)");
            c = String.fromCharCode(Number(k));
          }
        } else if (typeof v === "string") {
          if ([...v].length !== 1) raise(T.TypeError, `%c requires an int or a unicode character, not a string of length ${[...v].length}`);
          c = v;
        } else {
          // (an int or an __index__ object, else CPython's formatchar message)
          let x: bigint;
          try {
            x = intOf(v, "c", true);
          } catch (e: any) {
            if (!isinstance(toPyExc(e), T.TypeError)) throw e;
            raise(T.TypeError, `%c requires an int or a unicode character, not ${typeName(v)}`);
          }
          if (x < 0n || x >= 0x110000n) raise(T.OverflowError, "%c arg not in range(0x110000)");
          c = String.fromCodePoint(Number(x));
        }
        body = padW(c, false);
        break;
      }
      case "d": case "i": case "u": case "o": case "x": case "X": {
        const v = intOf(nextArg(), type, "oxX".includes(type));
        const neg = v < 0n;
        // (a decimal one admitted before anything is negated, in decimalOf)
        let digits: string;
        if ("oxX".includes(type)) {
          const a = neg ? -v : v;
          digits = type === "o" ? a.toString(8) : type === "x" ? a.toString(16) : a.toString(16).toUpperCase();
        } else {
          digits = decimalOf(v);
          if (neg) digits = digits.slice(1);
        }
        if (precision > digits.length) digits = "0".repeat(precision - digits.length) + digits;
        const prefix = flags.includes("#") && "oxX".includes(type) ? "0" + type : "";
        body = padW(digits, true, (neg ? "-" : sign) + prefix);
        break;
      }
      case "e": case "E": case "f": case "F": case "g": case "G": {
        const v = nextArg();
        // (an int subclass with its own __float__ is converted through it, as
        // PyFloat_AsDouble; a float subclass is its value)
        let x = intSubclassFloat(v) ? undefined : fv(v);
        if (x === undefined) {
          if (isPyInt(v) || typeof v === "boolean") x = Number(v);
          else if (bytesMode) {
            // (bytes' formatfloat: PyFloat_AsDouble, any Python exception
            // replaced, BaseException's too; an internal failure is not one)
            try {
              x = floatOfArg(v);
            } catch (e: any) {
              if (!isPyException(e)) throw e;
              raise(T.TypeError, `float argument required, not ${typeName(v)}`);
            }
          } else x = floatOfArg(v);
        }
        const sp: Spec = { fill: zero ? "0" : " ", align: left ? "<" : zero ? "=" : ">", sign: sign || "-", z: false, alt: flags.includes("#"), zero: false, width, grouping: "", precision: precision < 0 ? 6 : precision, frac: "", type };
        body = formatFloat(x, sp);
        break;
      }
      default:
        raise(T.ValueError, `unsupported format character '${type}' (0x${type.charCodeAt(0).toString(16)}) at index ${i - 1}`);
    }
    seams.push(out.length);
    out += body;
    seams.push(out.length);
  }
  if (argidx < arglen && dict === null) raise(T.TypeError, "not all arguments converted during string formatting");
  return SP.checkSeams(out, seams);
}

function getitemMapping(m: any, k: string): any {
  if (m instanceof PyDict) {
    const v = dictGet(m, k);
    if (v === undefined) throw markRaised(T.KeyError(k));
    return v;
  }
  return lookupSpecial(m, "__getitem__")(m, k);
}

strFormatOpHook.f = percentFormat;

export { index, normBig, PySlice };
