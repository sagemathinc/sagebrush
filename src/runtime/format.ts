// repr(), str(), format() and `str % args`.

import { T, markRaised, FloatBox, PyDict, typeOf, lookupType, raise, isType, dictKeyOf, dictGet, hooks, Ellipsis, NotImplemented, PyBytes, PyByteArray, StrLayout, PrimBox, unbox, typeName, isinstance, toPyExc } from "./object";
import { PySet, setItems, isPyInt, fv, lookupSpecial, specialOf, intResult, floatResult, bigToFloat, strFormatOpHook, id, index, normBig, shimName, PySlice, pollInterrupt, bytesHooks, bitLengthSmallCopies, bitLengthSmallCopiesSigned, plainDict } from "./ops";
import { admitHeap } from "./heap";
import * as FD from "./fdlibm";
import * as SP from "./strpos";
import { isPrintable } from "./str-unicode";
import { ndValue } from "./types";
import { allocStr } from "./argconv";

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

// float("%.<p>g" % x), 1 <= p <= 20, without the bigint digits (a 3D scene's coordinates, lib/sage_plot3d.py):
// toPrecision's p digits are the nearest ones, but at a tie it goes away from zero where Python goes to even, so a
// value that may be a tie (its p+1 digits ending in 5: an exact tie shows exactly so) takes formatGeneral's exact
// path; Number() parses correctly rounded, as float() does
export function roundSignificant(x: number, p: number): number {
  // (a NaN as float("nan") gives it, whatever its sign and payload)
  if (x !== x) return NaN;
  if (x === Infinity || x === -Infinity || x === 0) return x;
  const a = Math.abs(x);
  const s = a.toPrecision(p + 1);
  const e = s.indexOf("e");
  const r = s.charCodeAt((e < 0 ? s.length : e) - 1) === 53 ? Number(formatGeneral(a, p, false, false, false)) : Number(a.toPrecision(p));
  return x < 0 ? -r : r;
}

// "%.1f" % x, a trailing ".0" dropped and "-0" made "0" (an SVG coordinate, lib/sage_plot3d.py's _f1): toFixed's
// digits, but its ties go away from zero where Python's go to even, and the only ties of one decimal a double can be
// are the odd multiples of 1/4 (4|x| odd, exact), which, and |x| >= 1e21 (toFixed's exponent form), take formatFixed
export function formatFixed1Short(x: number): string {
  if (x !== x) return "nan";
  if (x === Infinity) return "inf";
  if (x === -Infinity) return "-inf";
  const a = Math.abs(x);
  let s = a < 1e21 && (a * 4) % 2 !== 1 ? a.toFixed(1) : formatFixed(a, 1);
  if (s.endsWith(".0")) s = s.slice(0, -2);
  return x < 0 && s !== "0" ? "-" + s : s;
}

// ------------------------------------------------------------------ repr / str

// The repr of one character of a str, in quotes q.
function strChunk(ch: string, c: number, q: string): string {
  if (ch === q || ch === "\\") return "\\" + ch;
  if (ch === "\n") return "\\n";
  if (ch === "\r") return "\\r";
  if (ch === "\t") return "\\t";
  if (c < 0x20 || c === 0x7f) return "\\x" + c.toString(16).padStart(2, "0");
  if (c < 0x7f || ch === " ") return ch;
  if (!isPrintable(ch)) {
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
  return unbox(reprValue(x));
}

function checkedRepr(v: any): string | StrLayout {
  if (typeof v !== "string" && !(v instanceof StrLayout)) raise(T.TypeError, `__repr__ returned non-string (type ${typeName(v)})`);
  return v;
}

// Python keeps a str subclass returned by __repr__; internal text consumers use repr().
export function reprValue(x: any): string | StrLayout {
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
          if (f !== T.type.$dict.get("__repr__")) return checkedRepr(lookupSpecial(x, "__repr__")(x));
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
    const base = x instanceof PyByteArray ? T.bytearray : T.bytes;
    if (lookupType(typeOf(x), "__repr__") !== base.$dict.get("__repr__")) return checkedRepr(lookupSpecial(x, "__repr__")(x));
    const r = bytesRepr(x.a.subarray(0, x.n), x instanceof PyByteArray);
    // (a bytearray subclass's repr has its own name, as CPython's: B(b'xy'))
    return x instanceof PyByteArray ? `${typeOf(x).$name}(${r})` : r;
  }
  if (x === Ellipsis) return "Ellipsis";
  if (x === NotImplemented) return "NotImplemented";
  if (Array.isArray(x) && (x as any).$cls === undefined) return seqRepr(x);
  const f = lookupSpecial(x, "__repr__");
  if (f !== undefined) {
    return checkedRepr(f(x));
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
  signed: string; // (the sign as written, "" for none: '-' too is refused for a str and 'c')
  z: boolean;
  alt: boolean;
  zero: boolean;
  width: number;
  grouping: string;
  precision: number;
  // (Python 3.14's grouping of the fraction's digits: ',' or '_' after the precision)
  frac: string;
  type: string;
  name?: string; // (the type named in its errors: Py_TYPE(obj)->tp_name)
}

// (tn: the type named in an invalid spec's error, as CPython 3.14's; the grouping checked against the
// presentation type, or the object's default one, as its parse_internal_render_format_spec checks it: ',' with
// decimal and float types only, '_' with those and b, o, x, X)
const SSIZE_MAX = "9223372036854775807";

function specNumber(digits: string | undefined, fallback: number): number {
  if (!digits) return fallback;
  const ascii = digits.replace(/[^0-9]/gu, (ch) => {
    const v = ndValue(ch);
    return v < 0 ? ch : String(v);
  }).replace(/^0+/, "");
  if (/[^0-9]/.test(ascii)) return NaN;
  if (ascii.length > SSIZE_MAX.length || (ascii.length === SSIZE_MAX.length && ascii > SSIZE_MAX)) {
    raise(T.ValueError, "Too many decimal digits in format string");
  }
  return Number(ascii);
}

// (a presentation type in an error: printable ASCII as it is, any other as \x and its hex code point, as
// CPython's unknown_presentation_type and invalid_thousands_separator_type)
function codeText(t: string): string {
  const c = t.codePointAt(0)!;
  return c > 32 && c < 128 ? t : `\\x${c.toString(16)}`;
}

// (the start of a specifier up to its width, the fill and alignment as CPython takes them: a second character that is an
// alignment makes the first one the fill, whatever it is)
const SPEC_START = "^(?:.[<>=^]|(?!.[<>=^])[<>=^]?)[-+ ]?z?#?0?\\p{Nd}*";
const BOTH_SEPARATORS = new RegExp(`${SPEC_START}(?:[,_]?\\.\\p{Nd}*)?(?:,_|_,)`, "su");
const NO_PRECISION = new RegExp(`${SPEC_START}[,_]?\\.(?![\\p{Nd},_])`, "su");
function parseSpec(spec: string, tn: string, name = tn): Spec {
  const invalid = () => raise(T.ValueError, `Invalid format specifier '${spec}' for object of type '${name}'`);
  const m = /^(?:(.)?([<>=^]))?([-+ ])?(z)?(#)?(0)?(\p{Nd}+)?([,_])?(?:\.(\p{Nd}*)([,_])?)?(.)?$/su.exec(spec);
  // (a . that no digit, comma or underscore follows: refused before the rest is read)
  // (both separators, one after the other: refused first, as CPython's parser, which reads left to right)
  if (m === null || m[11] === "," || m[11] === "_") {
    if (BOTH_SEPARATORS.test(spec)) raise(T.ValueError, "Cannot specify both ',' and '_'.");
    if (m === null && NO_PRECISION.test(spec)) raise(T.ValueError, "Format specifier missing precision");
  }
  if (m === null) return invalid();
  const width = specNumber(m[7], 0);
  const precision = specNumber(m[9], -1);
  if (Number.isNaN(width) || Number.isNaN(precision)) return invalid();
  const type = m[11] === "\0" && (tn === "float" || tn === "complex") ? "" : m[11];
  if (m[9] === "" && m[10] === undefined) raise(T.ValueError, "Format specifier missing precision");
  const t = type ?? (tn === "str" ? "s" : tn === "int" || tn === "bool" ? "d" : "");
  if (m[8] && !("defgEG%F\0".includes(t) || (m[8] === "_" && "boxX".includes(t)))) raise(T.ValueError, `Cannot specify '${m[8]}' with '${codeText(t)}'.`);
  if (m[10] && t === "n") raise(T.ValueError, `Cannot specify '${m[10]}' with 'n'.`);
  return {
    fill: m[1] ?? (m[6] ? "0" : " "),
    align: m[2] ?? (m[6] ? "=" : ""),
    sign: m[3] ?? "-",
    signed: m[3] ?? "",
    z: !!m[4],
    alt: !!m[5],
    zero: !!m[6],
    width,
    grouping: m[8] ?? "",
    precision,
    frac: m[10] ?? "",
    type: type ?? "",
    name,
  };
}

// Zero padding with a grouping separator pads the digits themselves, so the
// zeros get separators too ('{:07,}'.format(0) == '000,000').
function zeroGroup(digits: string, sep: string, n: number, need: number): string {
  // A run of n digits contributes n + 1 characters including its separator,
  // except for the leftmost group. Compute the minimum digit count directly.
  const count = need - Math.floor((need - 1) / (n + 1));
  if (count > digits.length) {
    allocStr(count);
    admitHeap(2 * count, "zero padding a format result");
    digits = digits.padStart(count, "0");
  }
  return group(digits, sep, n);
}

// (the fraction's digits in a float's body grouped in threes from the point, as Python 3.14's: up to an exponent
// or a percent sign)
function groupFrac(body: string, sep: string): string {
  if (!sep) return body;
  return body.replace(/\.(\d+)/, (_m, f: string) => "." + (f.match(/\d{1,3}/g) ?? []).join(sep));
}

function group(digits: string, sep: string, n: number): string {
  if (!sep || digits.length <= n) return digits;
  // Each group can hold a slice and a pair of concatenation nodes.
  allocStr(digits.length + Math.floor((digits.length - 1) / n));
  admitHeap(96 * Math.ceil(digits.length / n), "grouping a format result");
  let out = "";
  let groups = 0;
  for (let i = digits.length; i > 0; i -= n) {
    if ((++groups & 1023) === 0) pollInterrupt();
    out = digits.slice(Math.max(0, i - n), i) + (out ? sep + out : "");
  }
  return out;
}

function pad(body: string, sign: string, s: Spec, defaultAlign: string): string {
  const align = s.align || defaultAlign;
  const len = SP.cpLen(body) + sign.length;
  if (len >= s.width) return sign + body;
  const extra = s.width - len;
  const units = body.length + sign.length + extra * s.fill.length;
  allocStr(units);
  admitHeap(2 * units, "padding a format result");
  const fill = align === "^" ? "" : s.fill.repeat(extra);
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
function formatInt(v: bigint, s: Spec, original: any): string {
  if ("eEfFgG%".includes(s.type) && s.type !== "") {
    // (as float(v): an int past the largest float is an OverflowError, never inf)
    if (intSubclassFloat(original)) return formatFloat(floatOfArg(original), s);
    const x = Number(v);
    if (!Number.isFinite(x)) raise(T.OverflowError, "int too large to convert to float");
    return formatFloat(x, s);
  }
  if (!"bcdoxXn".includes(s.type)) raise(T.ValueError, `Unknown format code '${codeText(s.type)}' for object of type '${s.name ?? "int"}'`);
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
      if (s.signed !== "" || s.alt) raise(T.ValueError, `${s.signed === "" ? "Alternate form (#)" : "Sign"} not allowed with integer format specifier 'c'`);
      if (v > LONG_MAX || v < -LONG_MAX - 1n) raise(T.OverflowError, "Python int too large to convert to C long");
      if (neg || v >= 0x110000n) raise(T.OverflowError, "%c arg not in range(0x110000)");
      return pad(String.fromCodePoint(Number(v)), "", s, ">");
    default:
      digits = decimalOf(v);
      if (neg) digits = digits.slice(1);
  }
  const sign = signOf(neg, s) + (s.alt ? prefix : "");
  const gn = s.type === "" || s.type === "d" || s.type === "n" ? 3 : 4;
  digits = s.grouping && s.fill === "0" && s.align === "=" ? zeroGroup(digits, s.grouping, gn, s.width - sign.length) : group(digits, s.grouping, gn);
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
  if (!(complex ? "eEfFgGn" : "eEfFgGn%").includes(s.type)) raise(T.ValueError, `Unknown format code '${codeText(s.type)}' for object of type '${s.name ?? tn}'`);
  if (p > 0x7fffffff) raise(T.ValueError, "precision too big");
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
      if (!Number.isFinite(h)) return [neg, "inf%"];
      body = formatFixed(h, p < 0 ? 6 : p, s.alt) + "%";
      break;
    }
    default:
      if (p >= 0) body = formatGeneral(a, p, false, s.alt, !complex);
      else {
        body = floatRepr(a);
        if (complex) body = body.replace(/\.0(?=e|$)/, "");
        // (# keeps a point in 1.e+16 too)
        if (s.alt && !body.includes(".")) body = body.replace(/(?=e)|$/, ".");
      }
  }
  if (s.type === "F" || s.type === "E" || s.type === "G") body = body.toUpperCase();
  // (z: a negative value that shows as zero is shown as zero)
  const negZero = s.z && neg && !/[1-9]/.test(body.replace(/e.*$/i, ""));
  return [neg && !negZero, body];
}

function formatFloat(x: number, s: Spec): string {
  let [neg, body] = floatBody(x, s, "float");
  if (Number.isFinite(x)) body = groupFrac(body, s.frac);
  if (s.grouping && /^[0-9]/.test(body)) {
    const [ip] = body.split(/(?=[.eE%])/, 2);
    const signLen = signOf(neg, s).length;
    const rest = body.slice(ip.length);
    body = (s.fill === "0" && s.align === "=" && /^\d+$/.test(ip) ? zeroGroup(ip, s.grouping, 3, s.width - signLen - rest.length) : group(ip, s.grouping, 3)) + rest;
  }
  return pad(body, signOf(neg, s), s, ">");
}

// format(z, spec), as CPython's format_complex_internal: no zero padding
// and no '=' alignment; each component formatted without width (the
// imaginary one always signed, but alone), then the width, fill and
// alignment (right by default) applied to the whole; an omitted type
// as str(), in parentheses unless the real part is +0.0 and omitted
export function formatComplex(re: number, im: number, spec: string, name = "complex"): string {
  const s = parseSpec(spec, "complex", name);
  if (!"eEfFgGn".includes(s.type)) raise(T.ValueError, `Unknown format code '${codeText(s.type)}' for object of type '${name}'`);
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

export function formatNative(v: any, specArg: any): string | StrLayout {
  const spec = formatSpecText(specArg, "__format__");
  if (spec === "") return T.str(v);
  const payload = unbox(v);
  const kind = typeof payload === "string" ? "str" : typeof payload === "boolean" ? "bool" : isPyInt(payload) ? "int" : "float";
  // (a NumPy or Sage scalar formats as the Python value it converts to, so its errors name that type)
  const name = typeOf(v).$mro.some((c: any) => c.$module === "numpy") || shimName(v, kind) !== null ? kind : typeName(v);
  if (typeof payload === "string") {
    const s = parseSpec(spec, "str", name);
    if (s.type !== "" && s.type !== "s") raise(T.ValueError, `Unknown format code '${codeText(s.type)}' for object of type '${name}'`);
    if (s.signed !== "") raise(T.ValueError, `${s.signed === " " ? "Space" : "Sign"} not allowed in string format specifier`);
    if (s.z) raise(T.ValueError, "Negative zero coercion (z) not allowed in string format specifier");
    if (s.alt) raise(T.ValueError, "Alternate form (#) not allowed in string format specifier");
    if (s.grouping) raise(T.ValueError, "Cannot specify ',' with 's'.");
    if (s.align === "=") {
      if (!s.zero || /^(.)?=/su.test(spec)) raise(T.ValueError, "'=' alignment not allowed in string format specifier");
      s.align = "<";
    }
    return pad(s.precision >= 0 ? [...payload].slice(0, s.precision).join("") : payload, "", s, "<");
  }
  if (isPyInt(payload)) {
    return formatInt(typeof payload === "bigint" ? payload : BigInt(+payload), parseSpec(spec, kind, name), v);
  }
  return formatFloat(fv(payload)!, parseSpec(spec, "float", name));
}

export function formatSpecText(spec: any, name: string): string {
  if (spec instanceof StrLayout) return spec.$v;
  if (typeof spec === "string") return spec;
  const argument = name === "format" ? "argument 2" : "argument";
  // (None by its name, as CPython's _PyArg_BadArgument)
  raise(T.TypeError, `${name}() ${argument} must be str, not ${spec === null ? "None" : typeName(spec)}`);
}

export function format(v: any, specArg: any): string | StrLayout {
  const spec = formatSpecText(specArg, "format");
  if (typeof v === "string" || isPyInt(v) || typeof v === "number" || v instanceof FloatBox) return formatNative(v, spec);
  const f = lookupSpecial(v, "__format__");
  if (f !== undefined) {
    const r = f(v, specArg);
    if (typeof r !== "string" && !(r instanceof StrLayout)) raise(T.TypeError, `__format__ must return a str, not ${typeName(r)}`);
    return r;
  }
  if (spec !== "") raise(T.TypeError, `unsupported format string passed to ${typeOf(v).$name}.__format__`);
  return str(v);
}

// f"{x!r:>10}"
// An f-string's pieces, joined without joining lone surrogates (CORR-C4D-1).
export function fcat(...parts: (string | StrLayout)[]): string {
  return SP.joinChecked(parts.map(unbox), "");
}

// Conversion precedes evaluation of a nested format specification.
export function formatConvert(v: any, conv: string | null): any {
  if (conv === "r") return reprValue(v);
  if (conv === "s") return str(v);
  if (conv === "a") return asciiValue(v);
  return v;
}

export function asciiValue(v: any): string | StrLayout {
  const r = reprValue(v), text: string = unbox(r);
  if (!/[^\x00-\x7f]/u.test(text)) return r;
  return text.replace(/[^\x00-\x7f]/gu, (c) => {
    const n = c.codePointAt(0)!;
    return n <= 0xff ? "\\x" + n.toString(16).padStart(2, "0") : n <= 0xffff ? "\\u" + n.toString(16).padStart(4, "0") : "\\U" + n.toString(16).padStart(8, "0");
  });
}

export function fmt(v: any, conv: string | null, spec: string): string | StrLayout {
  v = formatConvert(v, conv);
  if (spec === "" && typeof v === "string") return v;
  return format(v, spec);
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
  const dict = !isTuple && typeof args !== "string" &&
    (!bytesMode || (!(args instanceof PyBytes) && !(args instanceof StrLayout))) && (args instanceof PyDict || Array.isArray(args) || (args !== null && typeof args === "object" && lookupType(typeOf(args), "__getitem__") !== undefined)) ? args : null;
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
    if (!needIndex && fv(v) !== undefined && !(v instanceof PrimBox)) {
      const x = fv(v)!;
      if (Number.isNaN(x)) raise(T.ValueError, "cannot convert float NaN to integer");
      if (!Number.isFinite(x)) raise(T.OverflowError, "cannot convert float infinity to integer");
      return BigInt(Math.trunc(x));
    }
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
      // (a bytes format's key is bytes, as CPython's: b'%(x)s' looks up b'x')
      const key = fmtStr.slice(ks, i - 1);
      cur = getitemMapping(dict, bytesMode ? new PyBytes(Uint8Array.from(key, (c) => c.charCodeAt(0))) : key);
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
            if (f === undefined) {
              // (a buffer: its bytes, a strided one's too)
              const b = bytesHooks.take(v, true) ?? raise(T.TypeError, `%b requires a bytes-like object, or an object that implements __bytes__, not '${typeOf(v).$name}'`);
              try {
                body = Buffer.from(b[0]).toString("latin1");
              } finally {
                b[1]();
              }
            } else {
              const r = lookupSpecial(v, "__bytes__")(v);
              body = Buffer.from(r.a.subarray(0, r.n)).toString("latin1");
            }
          }
        } else if (type === "b") raise(T.ValueError, `unsupported format character 'b' (0x62) at index ${i - 1}`);
        else body = type === "s" ? str(v) : type === "r" && !bytesMode ? repr(v) : unbox(asciiValue(v));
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
        let x: number;
        try {
          x = intSubclassFloat(v) ? floatOfArg(v) : fv(v) ?? floatOfArg(v);
        } catch (e: any) {
          if (!bytesMode || !isPyException(e)) throw e;
          // bytes formats every Python conversion exception as a TypeError.
          raise(T.TypeError, `float argument required, not ${typeName(v)}`);
        }
        const sp: Spec = { fill: zero ? "0" : " ", align: left ? "<" : zero ? "=" : ">", sign: sign || "-", signed: "", z: false, alt: flags.includes("#"), zero: false, width, grouping: "", precision: precision < 0 ? 6 : precision, frac: "", type };
        body = formatFloat(x, sp);
        break;
      }
      default: {
        // (a str's: code points, one outside ASCII's printable characters shown as ?)
        const c = bytesMode ? type.charCodeAt(0) : fmtStr.codePointAt(i - 1)!;
        // (CPython's own error for a byte past ASCII right after the %)
        if (bytesMode && c > 127 && fmtStr[i - 2] === "%") raise(T.OverflowError, "character argument not in range(0x110000)");
        const at = bytesMode ? i - 1 : [...fmtStr.slice(0, i - 1)].length;
        raise(T.ValueError, `unsupported format character '${bytesMode || (c >= 31 && c <= 126) ? type : "?"}' (0x${c.toString(16)}) at index ${at}`);
      }
    }
    seams.push(out.length);
    out += body;
    seams.push(out.length);
  }
  if (argidx < arglen && dict === null) {
    raise(T.TypeError, `not all arguments converted during ${bytesMode ? "bytes" : "string"} formatting`);
  }
  return SP.checkSeams(out, seams);
}

// (a dict's own lookup only for a plain dict: a subclass's __getitem__, and dict's with its __missing__, as
// CPython's PyObject_GetItem)
function getitemMapping(m: any, k: any): any {
  if (m instanceof PyDict && typeOf(m) === T.dict) {
    const v = dictGet(m, k);
    if (v === undefined) throw markRaised(T.KeyError(k));
    return v;
  }
  return lookupSpecial(m, "__getitem__")(m, k);
}

strFormatOpHook.f = percentFormat;

export { index, normBig, PySlice };
