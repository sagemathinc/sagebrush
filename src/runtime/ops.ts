// Operators, comparison, hashing, truthiness, iteration and subscripting.
// Fast paths come first and only perform JS operations on already-checked
// types, so their V8 feedback stays clean when inlined into compiled code.

import * as SP from "./strpos";
import {
  T, markRaised, FloatBox, DONE, NotImplemented, PyDict, PyType, typeOf, typeName, lookupType, isOwnSlot, raise, isType, tuple, callObj, sageLayer, dunderFn, bindsAsDunder, getattr, typeGetattr, isinstance,
  dictGet, dictSet, dictDelete, dictKeyHash, dictKeyOf, isNumericKey, dictMeta, DictMeta, hooks, PyBytes, PyByteArray, checkResizable, unbox, PrimBox, StrLayout, table, handledExceptions,
  type Hash, bucketOf,
} from "./object";
import { raiseCtrlC } from "./ctrlc";
import { glibcPow } from "./libm";

const isInt = Number.isInteger;
const isSafe = Number.isSafeInteger;
const MINB = -9007199254740991n;
const MAXB = 9007199254740991n;

// Instances of Python subclasses of list/tuple/dict carry `$cls` on their
// prototype; plain values take the fast paths.
export const plainArr = (o: any): boolean => o.$cls === undefined;

// Assignment unpacking may read an array layout directly only when Python's
// type-level iterator is still the list/tuple implementation.  This retains
// the namedtuple/layout-equivalent fast path while observing an override.
const plainSubclassUnpackArr = (c: any, tupleLayout: boolean): boolean => {
  if (c.$unpackIterVer !== c.$ver) {
    c.$unpackIterVer = c.$ver;
    c.$unpackIterPlain = isOwnSlot(lookupType(c, "__iter__"), lookupType(tupleLayout ? T.tuple : T.list, "__iter__"));
  }
  return c.$unpackIterPlain;
};

const LAYOUT_DUNDERS = ["__len__", "__getitem__", "__setitem__", "__delitem__", "__iter__", "__contains__", "__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__", "__add__", "__mul__", "__bool__", "__hash__", "__repr__"];
// A subclass of list/tuple/dict/set that overrides none of the base type's
// dunders behaves exactly like its base for the operator fast paths.
export function layoutPlain(t: any): boolean {
  if (t.$lpVer === t.$ver) return t.$lp;
  const base = t.$mro.find((c: any) => c.$ctor === null && c.$jsBase !== undefined && c.$jsBase !== null);
  t.$lpVer = t.$ver;
  t.$lp = base !== undefined && LAYOUT_DUNDERS.every((n) => lookupType(t, n) === lookupType(base, n));
  return t.$lp;
}
export const plainDict = (o: any): boolean => o.$cls === T.dict;
// Sets and frozensets themselves: a subclass's operators may be its own.
const exactSet = (o: any): boolean => o instanceof PySet && (o.$cls === T.set || o.$cls === T.frozenset);
const exactSets = (a: any, b: any): boolean => exactSet(a) && exactSet(b);
// (and in place only into a set: a frozenset's |= makes a new one)
const inplaceSets = (a: any, b: any): boolean => a instanceof PySet && a.$cls === T.set && exactSet(b);

export const normBig = (r: bigint): number | bigint => (r >= MINB && r <= MAXB ? Number(r) : r);
export const mkfloat = (r: number): any => (isInt(r) ? new FloatBox(r) : r);
export const fbox = (v: number) => new FloatBox(v);

const FLOAT_SIGN = 1n << 63n;
const FLOAT_INFINITY = 0x7ff0000000000000n;
const floatBitsView = new DataView(new ArrayBuffer(8));

// A JS number can lose a NaN's sign or quiet its payload. Keep the bits
// alongside the numeric value when the value came from a bitwise operation.
export function floatFromBits(bits: bigint): any {
  floatBitsView.setBigUint64(0, bits);
  const value = floatBitsView.getFloat64(0);
  return (bits & (FLOAT_SIGN - 1n)) > FLOAT_INFINITY ? new FloatBox(value, bits) : mkfloat(value);
}

export function floatNanBits(value: any): bigint | undefined {
  value = unbox(value);
  return value instanceof FloatBox ? value.nanBits : undefined;
}

export function floatBits(value: any, x: number): bigint {
  const bits = floatNanBits(value);
  if (bits !== undefined) return bits;
  floatBitsView.setFloat64(0, x);
  return floatBitsView.getBigUint64(0);
}

const big = (x: any): bigint => (typeof x === "bigint" ? x : BigInt(x));

export function isPyInt(x: any): boolean {
  const t = typeof x;
  return (t === "number" && isInt(x)) || t === "bigint" || t === "boolean";
}
export function isPyFloat(x: any): boolean {
  return (typeof x === "number" && !isInt(x)) || x instanceof FloatBox;
}

// The binary64 value of an int or float, or undefined for other types.
export function fv(x: any): number | undefined {
  const t = typeof x;
  if (t === "number") return x;
  if (x instanceof FloatBox) return x.v;
  if (t === "bigint") return bigToFloat(x);
  if (t === "boolean") return +x;
  if (x instanceof PrimBox) return fv(x.$v); // an int or float subclass
  return undefined;
}

// Both operands as doubles, or [undefined, undefined] unless both are ints
// or floats: a huge int only overflows when it meets a float, not when the
// other operand is an object whose reflected method should run.
const isNumLike = (x: any) => typeof x === "number" || typeof x === "bigint" || typeof x === "boolean" || x instanceof FloatBox;
// np.float64's arithmetic and comparisons with a float64, a Python float or a Python int of at most 2**53 in
// magnitude: an IEEE double operation, the same bits as lib/numpy's own fast methods give (#4191), without the
// dunder dispatch. A non-finite result (an overflow, inf - inf, a NaN operand) takes the ufunc's path, as before. lib/numpy registers the class, its np.True_ and np.False_, once its methods are final; the
// path stays off if the class is changed afterwards (its version) or for a subclass (another constructor).
let f64Cls: any = null;
let f64Ctor: any = null;
let f64Ver = -1;
let f64True: any = null;
let f64False: any = null;
export function registerFloat64Fast(cls: any, t: any, f: any): void {
  f64Cls = cls;
  f64Ctor = cls.$ctor;
  f64Ver = cls.$ver;
  f64True = t;
  f64False = f;
}
// x's double if it is an operand of the fast path, else undefined
function f64Arg(x: any, self: boolean): number | undefined {
  if (typeof x === "number") return isInt(x) && !self && (x > 9007199254740992 || x < -9007199254740992) ? undefined : x;
  if (x instanceof FloatBox) return x.nanBits === undefined ? x.v : undefined;
  if (x !== null && typeof x === "object" && x.constructor === f64Ctor && f64Ctor !== undefined) {
    const v = x.$v;
    return typeof v === "number" ? v : v instanceof FloatBox && v.nanBits === undefined ? v.v : undefined;
  }
  return undefined;
}
// The two doubles when a or b is an np.float64 (the other one too, or a Python float or small int), else undefined
function f64Pair(a: any, b: any): [number, number] | undefined {
  if (f64Cls === null || f64Cls.$ver !== f64Ver || fpWatching.on) return undefined;
  const aSelf = a !== null && typeof a === "object" && a.constructor === f64Ctor;
  const bSelf = b !== null && typeof b === "object" && b.constructor === f64Ctor;
  if (!aSelf && !bSelf) return undefined;
  const x = f64Arg(a, aSelf), y = f64Arg(b, bSelf);
  return x === undefined || y === undefined ? undefined : [x, y];
}
// x's double if it is an exact np.float64 (the registered class, unchanged) or a Python float, else undefined
export function f64Scalar(x: any): number | undefined {
  if (typeof x === "number") return isInt(x) ? undefined : x;
  if (f64Cls === null || f64Cls.$ver !== f64Ver) return undefined;
  if (x instanceof FloatBox) return x.nanBits === undefined ? x.v : undefined;
  return x !== null && typeof x === "object" && x.constructor === f64Ctor ? f64Arg(x, true) : undefined;
}
// (src/jit/rt.ts: whether np.float64's operator fast path holds, its class registered and unchanged; its True and
// False; its class)
export const f64FastOk = (): boolean => f64Cls !== null && f64Cls.$ver === f64Ver && !fpWatching.on;
// (whether np.errstate asks for more than NumPy's default warnings: np.float64's operators go through NumPy's, which
// report the errors, and a function marked for compiling is interpreted, src/jit/dispatch.ts)
export const fpWatching = { on: false };
export const f64Bools = (): [any, any] => [f64True, f64False];
export const f64Class = (): any => f64Ctor;
export const f64Type = (): any => f64Cls;
export function f64Make(r: number): any {
  const o = new f64Ctor();
  o.$v = mkfloat(r);
  return o;
}
// NumPy's integer and bool scalar classes, each with its version when registered (lib/numpy's register_scalar): one of
// them compared with a Python float, complex or bool as NumPy compares them, as doubles, whatever the integer's size
const npInts = new Map<any, number>();
export function registerNpInt(cls: any): void {
  npInts.set(cls, cls.$ver);
}
// (an array's bytes in C order if it is contiguous, else undefined: a bytearray on the left compares them, as CPython's
// buffer comparison does)
let arrayBytes: (x: any) => Uint8Array | null | undefined = () => undefined;
export function registerArrayBytes(f: (x: any) => Uint8Array | null | undefined): void {
  arrayBytes = f;
}
// The comparison of a Python float, complex or bool with a NumPy integer or bool, on either side (undefined for any
// other pair)
function npIntCompare(a: any, b: any, ta: any, tb: any, op: string): any {
  if (npInts.size === 0 || f64True === null) return undefined;
  const pa = ta === T.float || ta === T.bool || ta === T.complex, pb = tb === T.float || tb === T.bool || tb === T.complex;
  if (pa === pb) return undefined;
  const nt = pa ? tb : ta;
  if (npInts.get(nt) !== nt.$ver) return undefined;
  const u = unbox(pa ? b : a), w = pa ? a : b;
  if (typeof u !== "number" && typeof u !== "bigint" && typeof u !== "boolean") return undefined;
  const n = Number(u);
  let r: boolean;
  if (typeOf(w) === T.complex) {
    // (ordered by the real parts, then the imaginary ones, false with a NaN, as NumPy orders complex numbers)
    const xr = pa ? w.re : n, xi = pa ? w.im : 0, yr = pa ? n : w.re, yi = pa ? 0 : w.im, clean = xi === xi && yi === yi;
    switch (op) {
      case "__eq__": r = xr === yr && xi === yi; break;
      case "__ne__": r = xr !== yr || xi !== yi; break;
      case "__lt__": r = (xr < yr && clean) || (xr === yr && xi < yi); break;
      case "__le__": r = (xr < yr && clean) || (xr === yr && xi <= yi); break;
      case "__gt__": r = (xr > yr && clean) || (xr === yr && xi > yi); break;
      default: r = (xr > yr && clean) || (xr === yr && xi >= yi);
    }
    return r ? f64True : f64False;
  }
  const v = w instanceof FloatBox ? w.v : Number(w), x = pa ? v : n, y = pa ? n : v;
  switch (op) {
    case "__eq__": r = x === y; break;
    case "__ne__": r = x !== y; break;
    case "__lt__": r = x < y; break;
    case "__le__": r = x <= y; break;
    case "__gt__": r = x > y; break;
    default: r = x >= y;
  }
  return r ? f64True : f64False;
}
// Whether two dict keys (or set elements) in one hash slot are the same key. The slot's hash is a rounded number, and
// NumPy compares a large integer with a float as doubles: the two may compare equal while their full hashes differ,
// which CPython compares first. Those of an integer and a float (or a complex) are the same only for equal values.
function keyEq(a: any, b: any): boolean {
  if (!eqBool(a, b)) return false;
  if (Array.isArray(a) || npInts.size === 0) return true;
  const an = a !== null && typeof a === "object" && npInts.has(typeOf(a)), bn = b !== null && typeof b === "object" && npInts.has(typeOf(b));
  if (an === bn) return true;
  const n = unbox(an ? a : b);
  if (typeof n !== "bigint" && !(typeof n === "number" && !Number.isSafeInteger(n))) return true;
  const f = unbox(an ? b : a), x = f instanceof FloatBox ? f.v : typeof f === "number" ? f : typeOf(f) === T.complex ? f.re : undefined;
  return x === undefined || BigInt(n) === BigInt(x);
}
function fv2(a: any, b: any): [number | undefined, number | undefined] {
  if (!isNumLike(a) || !isNumLike(b)) return [undefined, undefined];
  return [fv(a), fv(b)];
}

export function bigToFloat(x: bigint): number {
  const r = Number(x);
  if (!Number.isFinite(r)) raise(T.OverflowError, "int too large to convert to float");
  return r;
}

// Dunder lookup with a per-class cache, invalidated by the class version.
function special(o: any, name: string): any {
  const t: any = typeOf(o);
  let c = t.$dc;
  if (c === undefined || t.$dcVer !== t.$ver) {
    c = t.$dc = Object.create(null);
    t.$dcVer = t.$ver;
  }
  const v = c[name];
  if (v !== undefined) return v === MISSING ? undefined : v;
  let f = lookupType(t, name);
  if (f !== null && typeof f === "object" && f.asDunder !== undefined) f = f.asDunder();
  if (f !== undefined) f = typeof f === "function" ? dunderFn(f) : nonFunctionDunder(f, name);
  c[name] = f === undefined ? MISSING : f;
  return f;
}
const MISSING = {};
// special() for the runtime's builtin types: the special method of o's type,
// bound as Python binds one (a descriptor's __get__, a property, a callable
// object), callable as f(o, ...args)
export const lookupSpecial = special;
// lookupSpecial(x, name) for a site that already holds f, the raw
// lookupType(typeOf(x), name): a function bound as special() binds it, with
// no cache lookup; anything else through special()
export function specialOf(x: any, f: any, name: string): any {
  return typeof f === "function" ? dunderFn(f) : special(x, name);
}

// The special method name of type t, normalized as special() does (for the
// lookups made on a type rather than on an object).
function typeDunder(t: any, name: string): any {
  let f = lookupType(t, name);
  if (f !== null && typeof f === "object" && f.asDunder !== undefined) f = f.asDunder();
  if (f !== undefined) f = typeof f === "function" ? dunderFn(f) : nonFunctionDunder(f, name);
  return f;
}

// A special method that is a class attribute but not a function, called as
// CPython calls it: through its __get__ when its type has one, else without
// self (C().__add__ = callable_instance gets only the other operand).  None
// (__iadd__ = None, __add__ = None) raises CPython's TypeError, not a JS
// error; for __contains__ and __iter__, None means the operation is not
// available, with no fallback to iteration or __getitem__.
//
// One wrapper per attribute object and name (WRAPPED), so that a class and
// its subclass inheriting the same attribute see the same wrapper.  The
// descriptor protocol is looked up when the wrapper is called, not when it
// is made: replacing, deleting or adding the type's __get__ takes effect
// (CPython's slot does the same).  The getter is called as Python calls
// any object, so a callable instance works and None raises TypeError.
const WRAPPED = new WeakMap<object, Record<string, any>>();
const NONE_WRAPPED: Record<string, any> = Object.create(null);
function nonFunctionDunder(g: any, name: string): any {
  if (g === null) {
    let w = NONE_WRAPPED[name];
    if (w === undefined) {
      if (name === "__contains__") w = (self: any) => raise(T.TypeError, `'${typeName(self)}' object is not a container`);
      else if (name === "__iter__") w = (self: any) => raise(T.TypeError, `'${typeName(self)}' object is not iterable`);
      else if (name === "__bool__") w = (self: any) => raise(T.TypeError, `'${typeName(self)}' cannot be interpreted as a boolean`);
      else w = () => callObj(null, []);
      NONE_WRAPPED[name] = w;
    }
    return w;
  }
  const isObj = typeof g === "object" || typeof g === "function";
  let byName = isObj ? WRAPPED.get(g) : undefined;
  if (byName !== undefined && byName[name] !== undefined) return byName[name];
  const w = (self: any, ...args: any[]) => {
    const get = lookupType(typeOf(g), "__get__");
    if (get !== undefined) return callObj(callObj(get, [g, self, typeOf(self)]), args);
    return callObj(g, args);
  };
  if (isObj) {
    const m: Record<string, any> = byName ?? Object.create(null);
    if (byName === undefined) WRAPPED.set(g, m);
    m[name] = w;
  }
  return w;
}

// Whether the right operand's type overrides the reflected method name of
// the left operand's (CPython's method_is_overloaded): the optional class
// attribute lookup getattr(type, name), through the metaclass's own
// __getattribute__ (and __getattr__) when it has one, where only an
// AttributeError means absent.  The right type is looked up first: absent
// there means not overridden (the left is not looked up); present there and
// absent on the left means overridden; otherwise the two are compared with
// !=.  For plain classes holding functions (or nothing) the lookup has no
// user code and is just the raw one, compared by identity.  The metaclass's
// hooks are bound as CPython binds them, through their type's __get__ (a
// staticmethod gets the name alone, a classmethod the metaclass).
const ABSENT = {};
function metaHook(meta: any, name: string): any {
  const f = lookupType(meta, name);
  return f === undefined ? f : typeof f === "function" ? dunderFn(f) : nonFunctionDunder(f, name);
}
function classAttrOpt(cls: any, name: string): any {
  const meta = cls.$meta ?? T.type;
  try {
    if (meta !== T.type) {
      const raw = lookupType(meta, "__getattribute__");
      const own = raw !== undefined && raw !== lookupType(T.type, "__getattribute__");
      const gf = metaHook(meta, "__getattr__");
      if (own || gf !== undefined) {
        try {
          return own ? callObj(metaHook(meta, "__getattribute__"), [cls, name]) : typeGetattr(cls, name);
        } catch (e) {
          if (gf === undefined || !isinstance(e, T.AttributeError)) throw e;
          return callObj(gf, [cls, name]);
        }
      }
    }
    return typeGetattr(cls, name);
  } catch (e) {
    if (isinstance(e, T.AttributeError)) return ABSENT;
    throw e;
  }
}
// The class attribute name of t as getattr(t, name) gives it when that
// runs no user code (a plain metaclass, an attribute whose type has no
// __get__: functions, None, callable instances), else NEEDS_GET.  Cached
// per version of t, as special()'s lookups, and, for an attribute that is
// an object, per identity and version of the attribute's own type: that
// type can gain or lose __get__, or the object change its type, without t
// changing.
const NEEDS_GET = {};
type RawAttr = { raw: any; at: any; atVer: number; plain: boolean };
function plainClassAttr(t: any, name: string): any {
  let c = t.$rc;
  if (c === undefined || t.$rcVer !== t.$ver) {
    c = t.$rc = Object.create(null);
    t.$rcVer = t.$ver;
  }
  let e: RawAttr | undefined = c[name];
  if (e === undefined) {
    const raw = lookupType(t, name);
    const at = raw === undefined || raw === null || typeof raw === "function" ? null : typeOf(raw);
    e = c[name] = { raw: raw === undefined ? MISSING : raw, at, atVer: -1, plain: at === null };
  }
  if (e.at !== null) {
    // (the attribute's type itself can change: a.__class__ = Descriptor)
    const at = typeOf(e.raw);
    if (at !== e.at || e.atVer !== at.$ver) {
      e.plain = lookupType(at, "__get__") === undefined;
      e.at = at;
      e.atVer = at.$ver;
    }
  }
  return e.plain ? e.raw : NEEDS_GET;
}
function overloaded(ta: any, tb: any, name: string): boolean {
  if ((ta.$meta ?? T.type) === T.type && (tb.$meta ?? T.type) === T.type) {
    const rb = plainClassAttr(tb, name);
    if (rb === MISSING) return false;
    if (rb !== NEEDS_GET) {
      const ra = plainClassAttr(ta, name);
      if (ra === MISSING) return true;
      // (two functions compare by identity, without user code)
      if (ra !== NEEDS_GET) return ra !== rb && ((typeof ra === "function" && typeof rb === "function") || truth(richCompare(ra, rb, "__ne__")));
    }
  }
  const b = classAttrOpt(tb, name);
  if (b === ABSENT) return false;
  const a = classAttrOpt(ta, name);
  if (a === ABSENT) return true;
  if (a === b) return false;
  return truth(richCompare(a, b, "__ne__"));
}

const OPS: Record<string, [string, string, string]> = table({
  add: ["__add__", "__radd__", "+"],
  sub: ["__sub__", "__rsub__", "-"],
  mul: ["__mul__", "__rmul__", "*"],
  truediv: ["__truediv__", "__rtruediv__", "/"],
  floordiv: ["__floordiv__", "__rfloordiv__", "//"],
  mod: ["__mod__", "__rmod__", "%"],
  pow: ["__pow__", "__rpow__", "** or pow()"],
  divmod: ["__divmod__", "__rdivmod__", "divmod()"],
  lshift: ["__lshift__", "__rlshift__", "<<"],
  rshift: ["__rshift__", "__rrshift__", ">>"],
  and: ["__and__", "__rand__", "&"],
  or: ["__or__", "__ror__", "|"],
  xor: ["__xor__", "__rxor__", "^"],
  matmul: ["__matmul__", "__rmatmul__", "@"],
});

// Reusing temporaries, as NumPy does (where the reference count is 1): in
// `a*2 + 1` the array from `a*2` exists only for the `+`, which can write
// its result into it instead of allocating another.  numpy's operator
// methods are tagged $fresh and record what they return in FRESH.v; any
// other dunder that returns that array (a Python __mul__ that stored it, say)
// clears FRESH.v.  The compiler emits addT/subT/mulT/truedivT for operators
// whose operand is itself an operator expression, and those may reuse the
// operand only while it is still FRESH.v: it then can only be on the JS stack.
export const FRESH: { v: any; inplace: ((op: string, t: any, o: any, tLeft: boolean) => any) | null } = { v: null, inplace: null };
function settle(f: any, r: any): any {
  if (r === FRESH.v && f.$fresh !== true) FRESH.v = null;
  return r;
}
function reuse(op: string, a: any, b: any, w: number): any {
  const f = FRESH.v;
  if (f === null) return undefined;
  if (w & 1 && a === f) return FRESH.inplace!(op, a, b, true);
  if (w & 2 && b === f) return FRESH.inplace!(op, b, a, false);
  return undefined;
}
export const addT = (a: any, b: any, w: number): any => reuse("add", a, b, w) ?? add(a, b);
export const subT = (a: any, b: any, w: number): any => reuse("sub", a, b, w) ?? sub(a, b);
export const mulT = (a: any, b: any, w: number): any => reuse("mul", a, b, w) ?? mul(a, b);
export const truedivT = (a: any, b: any, w: number): any => reuse("truediv", a, b, w) ?? truediv(a, b);

// (a builtin sequence's own __mul__, __rmul__ or __imul__: in CPython its
// sequence slot, sq_repeat or sq_inplace_repeat, not a numeric one, so
// left out of the numeric multiply and tried after it, unless a subclass
// has a __mul__ or __rmul__ of its own, below)
function seqBase(x: any): PyType | undefined {
  if (typeof x === "string" || (x instanceof PrimBox && typeof x.$v === "string")) return T.str;
  if (Array.isArray(x)) return (x as any).$t ? T.tuple : T.list;
  if (x instanceof PyByteArray) return T.bytearray;
  if (x instanceof PyBytes) return T.bytes;
  if (arrayHooks.cls !== null && x instanceof arrayHooks.cls) return (T as any).$arrayType;
  return undefined;
}
// Whether t's method name is base's own: inherited, or assigned in a class body
// (`__iter__ = dict.__iter__` holds base's self-checking form, CORR-57F-1).
export function inheritsNative(t: PyType, base: PyType, name: string): boolean {
  const m = lookupType(t, name), b = lookupType(base, name);
  return m === b || (b !== undefined && m === b.$selfChecked);
}
function nativeSeqMethod(x: any, name: string): boolean {
  const base = seqBase(x);
  if (base === undefined) return false;
  // (a str subclass's: str's, or the unboxing proxy's wrapper of it; a
  // class body's `__mul__ = list.__mul__`: the self-checking form Python
  // holds of it, the same descriptor, CORR-57F-1)
  const m = lookupType(typeOf(x), name), b = lookupType(base, name);
  return m === b || (b !== undefined && m === b.$selfChecked) || m?.$unboxing === true;
}
// Has a builtin sequence's type CPython's sequence repeat, sq_repeat? Only
// if it keeps the builtin's __mul__ and __rmul__: one of its own instead
// makes its multiply numeric, nb_multiply, that calls the two methods it
// has (the builtin's among them), and no repeat after
export function seqRepeats(x: any): boolean {
  return nativeSeqMethod(x, "__mul__") && nativeSeqMethod(x, "__rmul__");
}
// CPython's sequence_repeat: the count an index (else "can't multiply
// sequence by non-int"), index-sized (else OverflowError, naming its
// type), then the sequence's own repeat, without going back to the
// operator's dispatch (CORR-72B-3)
function seqCount(n: any): Count {
  if (lookupType(typeOf(n), "__index__") === undefined) raise(T.TypeError, `can't multiply sequence by non-int of type '${typeName(n)}'`);
  return ssizeCount(n);
}
// The count a builtin sequence's own __mul__, __rmul__ or __imul__ takes,
// as CPython's wrapper of its slot: an index (else "cannot be interpreted
// as an integer"), index-sized, below 0 none
export function ssizeCount(n: any): Count {
  const k = index(n);
  if (typeof k === "bigint" && (k > 9223372036854775807n || k < -9223372036854775808n)) raise(T.OverflowError, `cannot fit '${typeName(n)}' into an index-sized integer`);
  return exactCount(k);
}
// A repeat count, never below 0: a number while it is exact, else the
// bigint itself, so a length past Py_ssize_t is told from one within it
// exactly (sys.maxsize as a number is 2**63; the hardening review's LIMIT-51B-2)
export type Count = number | bigint;
function exactCount(k: number | bigint): Count {
  if (k < 0) return 0;
  return typeof k === "bigint" && k <= 9007199254740991n ? Number(k) : k;
}
// s * n as CPython's unicode_repeat: a length past Py_ssize_t an
// OverflowError, one past what a JS string holds a MemoryError, both
// before anything is made
export function strRepeat(s: string, n: Count): string {
  if (s.length === 0 || n <= 0) return "";
  if (n === 1) return s;
  if (BigInt(SP.cpLen(s)) * BigInt(n) > SSIZE_MAX) raise(T.OverflowError, "repeated string is too long");
  if (typeof n === "bigint" || s.length * n > 536870888) raise(T.MemoryError);
  return SP.repeatChecked(s, n);
}
function seqRepeat(seq: any, n: any): any {
  const c = seqCount(n);
  if (seq instanceof PrimBox) seq = seq.$v;
  if (typeof seq === "string") return strRepeat(seq, c);
  if (Array.isArray(seq)) return repeatArray(seq, c);
  if (seq instanceof PyBytes) return repeatBytes(seq, c);
  return lookupType((T as any).$arrayType, "__mul__")(seq, c);
}
export function binaryDunder(a: any, b: any, op: string): any {
  const [name, rname, bsym] = OPS[op];
  // (an in-place operator's fallback names its own symbol, "+=" or "**=", as
  // CPython's binary_iop: taken here, for these operands, before any method
  // runs, so that an operator a method runs names its own, #3473)
  // (Object.is: a NaN operand is the same operand, #8790)
  const sym = iopOp === op && Object.is(iopA, a) && Object.is(iopB, b) ? (op === "pow" ? "**" : bsym) + "=" : bsym;
  iopOp = iopA = iopB = undefined;
  const ta = typeOf(a), tb = typeOf(b);
  const r = binaryNumeric(a, b, op);
  if (r !== NotImplemented) return r;
  // (then a sequence's repeat, if its type keeps the builtin sequence's
  // __mul__ and __rmul__: the left operand's, else the right's, as
  // CPython's PyNumber_Multiply; a subclass that overrides either has none)
  if (op === "mul") {
    if (seqRepeats(a)) return seqRepeat(a, b);
    if (seqRepeats(b)) return seqRepeat(b, a);
  }
  // (then the left operand's sequence concat, if its type keeps the builtin
  // sequence's __add__, as CPython's PyNumber_Add: what it can't add it
  // refuses in its own words, naming str, list or tuple, or the bytes
  // types' own name)
  if (op === "add" && nativeSeqMethod(a, "__add__")) {
    const base = seqBase(a)!;
    if (base === (T as any).$arrayType) raise(T.TypeError, `can only append array (not "${tb.$name}") to array`);
    if (base === T.bytes || base === T.bytearray) {
      // (an ndarray adds its items in NumPy, never its bytes)
      if (ndarrayBytes.of?.(b, true) !== undefined) raise(T.TypeError, `can't concat ${typeName(b)} to ${typeName(a)}`);
      return lookupType(base, "__add__")(a, b);
    }
    raise(T.TypeError, `can only concatenate ${base.$name} (not "${tb.$name}") to ${base.$name}`);
  }
  // (a type's own sq_concat after both operands' numeric methods: it concatenates or refuses in its own words)
  if (op === "add" && typeof (ta as any).$sqConcat === "function") return (ta as any).$sqConcat(a, b);
  if (op === "add" && (ta as any).$sqConcat === true) return lookupType(ta, "__add__")(a, b);
  raise(T.TypeError, `unsupported operand type(s) for ${sym}: '${typeName(a)}' and '${typeName(b)}'`);
}
// Two operands of an operator of Sage source, one a NumPy number or array and the other on a side of a literal of Sage's
// (1 the left, 2 the right, 3 both), as Sage reads them (numpy.ts; null until NumPy is loaded): what to give the operator;
// null for the operands as they are
export const SAGE_NP: { read: ((a: any, b: any, side: number, inplace: boolean) => [any, any] | null) | null } = { read: null };
// NumPy's bool and float32 classes, once it is loaded, and its check of what stands on the left of one of them in a
// binary operator: it raises for an operation NumPy refuses, before any method of the left operand is asked
export const NP_RIGHT: { bool: any; float32: any; check: (a: any, b: any, op: string) => void } = { bool: null, float32: null, check: () => {} };
// The numeric part of a binary operator: the methods, in CPython's order,
// NotImplemented if they all decline
function binaryNumeric(a: any, b: any, op: string): any {
  const [name, rname] = OPS[op];
  const ta = typeOf(a), tb = typeOf(b);
  if (tb === NP_RIGHT.bool || tb === NP_RIGHT.float32) NP_RIGHT.check(a, b, op);
  if (sageLayer.integer !== null && SAGE_NP.read !== null && (ta === sageLayer.integer || tb === sageLayer.integer)) {
    // (a Python program with Sage's names: its Integers beside NumPy's numbers count as in Sage source)
    const l = ta === sageLayer.integer, r = tb === sageLayer.integer, x = l ? a.$v : a, y = r ? b.$v : b;
    const p = SAGE_NP.read(x, y, (l ? 1 : 0) | (r ? 2 : 0), false);
    if (p !== null) return BIN[op](p[0] === x && l ? a : p[0], p[1] === y && r ? b : p[1]);
  }
  const seqMul = op === "mul";
  // (a type whose + is CPython's sq_concat (string.templatelib.Template, $sqConcat) has no nb_add: binaryDunder's)
  const left = (x: any) => {
    if ((seqMul && seqRepeats(x)) || (op === "add" && x instanceof PyBytes && nativeSeqMethod(x, name))) return undefined;
    if (op === "add" && (typeOf(x) as any).$sqConcat === true) return undefined;
    return special(x, name);
  };
  const right = (x: any) => (seqMul && seqRepeats(x) ? undefined : special(x, rname));
  // (NumPy's scalar types subclass int here, and np.float32 float, where NumPy's do not, only np.float64 being a
  // float: a builtin bool, float or complex on the left took such a scalar as one of its own, True - np.uint8(3)
  // the int -2, where NumPy's declines it and the scalar's reflected method answers, np.uint8(254); so that
  // method goes first, as there. A builtin int on the left already gives way, to its subclass)
  // (np.float64 and np.complex128 are real float and complex subclasses in NumPy too, and opt out)
  const npFirst = (ta === T.bool || ta === T.float || ta === T.complex) && tb !== ta && lookupType(tb, "_pyjs_numpy_scalar") === true;
  // As CPython's slot: the override test first (it may run user code that
  // replaces a method), then each method fetched when it is called.
  if (npFirst || (ta !== tb && tb.$mro.includes(ta) && (lookupType(tb, rname) !== undefined || lookupType(tb, name) !== undefined)
      && overloaded(ta, tb, rname))) {
    // A subclass's reflected method gets priority.
    const fb = right(b);
    if (fb !== undefined) {
      const r = settle(fb, fb(b, a));
      if (r !== NotImplemented) return r;
    }
    const fa = left(a);
    if (fa !== undefined) {
      const r2 = settle(fa, fa(a, b));
      if (r2 !== NotImplemented) return r2;
    }
  } else {
    const fa = left(a);
    if (fa !== undefined) {
      const r = settle(fa, fa(a, b));
      if (r !== NotImplemented) return r;
    }
    if (ta !== tb) {
      const fb = right(b);
      if (fb !== undefined) {
        const r = settle(fb, fb(b, a));
        if (r !== NotImplemented) return r;
      }
    }
  }
  return NotImplemented;
}

// Is x a builtin int, bool or float held as a JS primitive (a bigint past
// 2^53 among them)? Their types have no in-place methods and no subclass
// to give way to, so between two of them an in-place operator is the binary
// one, its fast path included (#3445)
function numPrim(x: any): boolean {
  const t = typeof x;
  return t === "number" || t === "bigint" || t === "boolean";
}
// The in-place operator whose binary fallback is running, and its operands,
// for binaryDunder's message (#3473)
let iopOp: string | undefined, iopA: any, iopB: any;
function inplace(a: any, b: any, op: string, iname: string): any {
  if ((numPrim(a) || a instanceof FloatBox) && (numPrim(b) || b instanceof FloatBox)) {
    // (two builtin numbers, an integral float's box too: the binary operator at once, every `x += 1`, no method of
    // theirs being Python code; only its TypeError (True @= 1) runs it again below, under the in-place operator's
    // name for binaryDunder's message, numbers having no side effect to repeat)
    try {
      return BIN[op](a, b);
    } catch (e) {
      if (!(e !== null && typeof e === "object" && isinstance(e, T.TypeError))) throw e;
    }
  } else {
    const f = special(a, iname);
    if (f !== undefined) {
      const r = f(a, b);
      if (r !== NotImplemented) return r;
    }
  }
  iopOp = op;
  iopA = a;
  iopB = b;
  try {
    return BIN[op](a, b);
  } finally {
    iopOp = iopA = iopB = undefined;
  }
}

// ------------------------------------------------------------------ arithmetic

export function add(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") {
    const r = a + b;
    if (isInt(a) && isInt(b)) return isSafe(r) ? r : normBig(BigInt(a) + BigInt(b));
    return isInt(r) ? new FloatBox(r) : r;
  }
  if (typeof a === "string" && typeof b === "string") return SP.glue(a, b);
  return addSlow(a, b);
}
// Does x, an instance of a Python subclass of list or tuple, define its own
// version of the dunder `name`?
function overrides(x: any, name: string): boolean {
  if (x.$cls === undefined) return false;
  const base = x.$t ? T.tuple : T.list;
  return lookupType(typeOf(x), name) !== lookupType(base, name);
}
// A bool beside a plain number is the int 0 or 1 (counting: n += x > 0).
function bools(a: any, b: any): boolean {
  return (typeof a === "boolean" && (typeof b === "number" || typeof b === "boolean")) || (typeof b === "boolean" && typeof a === "number");
}
function addSlow(a: any, b: any): any {
  if (bools(a, b)) return add(+a, +b);
  const p = f64Pair(a, b);
  if (p !== undefined) {
    const r = p[0] + p[1];
    if (Number.isFinite(r)) return f64Make(r);
  }
  if (isPyInt(a) && isPyInt(b)) return normBig(big(a) + big(b));
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) return mkfloat(x + y);
  // (instances of Python subclasses of list/tuple that define __add__ or
  // __radd__ go through it)
  if (Array.isArray(a) && Array.isArray(b) && (a as any).$t === (b as any).$t && !overrides(a, "__add__") && !overrides(b, "__radd__")) {
    const r = a.concat(b);
    return (a as any).$t ? tuple(r) : r;
  }
  if (a instanceof PyBytes && typeOf(a) === seqBase(a) && b instanceof PyBytes && typeOf(b) === seqBase(b)) return concatBytes(a, b);
  return binaryDunder(a, b, "add");
}

export function concatBytes(a: PyBytes, b: any): PyBytes {
  const got = whileHeld(a, () => takeOrNone(b)) ?? raise(T.TypeError, `can't concat ${typeName(b)} to ${typeName(a)}`);
  try {
    // (nothing added to an exact bytes: that object itself)
    if (got[0].length === 0 && typeOf(a) === T.bytes) return a;
    if (a.n === 0 && typeOf(a) === T.bytes && typeOf(b) === T.bytes) return b;
    const r = new Uint8Array(a.n + got[0].length);
    r.set(a.a.subarray(0, a.n), 0);
    r.set(got[0], a.n);
    return a instanceof PyByteArray ? new PyByteArray(r) : new PyBytes(r);
  } finally {
    got[1]();
  }
}

export function sub(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") {
    const r = a - b;
    if (isInt(a) && isInt(b)) return isSafe(r) ? r : normBig(BigInt(a) - BigInt(b));
    return isInt(r) ? new FloatBox(r) : r;
  }
  return subSlow(a, b);
}
function subSlow(a: any, b: any): any {
  if (bools(a, b)) return sub(+a, +b);
  const p = f64Pair(a, b);
  if (p !== undefined) {
    const r = p[0] - p[1];
    if (Number.isFinite(r)) return f64Make(r);
  }
  if (isPyInt(a) && isPyInt(b)) return normBig(big(a) - big(b));
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) return mkfloat(x - y);
  if (exactSets(a, b)) return setOp(a, b, "sub");
  return binaryDunder(a, b, "sub");
}

export function mul(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") {
    const r = a * b;
    if (isInt(a) && isInt(b)) return isSafe(r) ? r + 0 : normBig(BigInt(a) * BigInt(b));
    return isInt(r) ? new FloatBox(r) : r;
  }
  return mulSlow(a, b);
}
function repeatCount(n: any): Count | undefined {
  // (an int subclass that keeps int's __mul__ and __rmul__ repeats by its
  // own value, as CPython's sequence repetition: [0] * J(2) is [0, 0])
  // (int's own: int's, or the unboxing proxy's wrapper of it, types.ts)
  const intsOwn = (t: any, name: string) => {
    const m = lookupType(t, name);
    return m === lookupType(T.int, name) || m?.$unboxing === true;
  };
  const orig = n;
  if (n instanceof PrimBox && typeOf(n).$mro.includes(T.int) && shimName(n, "int") === null && intsOwn(typeOf(n), "__mul__") && intsOwn(typeOf(n), "__rmul__")) n = n.$v;
  if (!isPyInt(n)) return undefined;
  // (an index-sized count, as CPython's sequence repeat takes it: past it
  // an OverflowError, before anything is made, LIMIT-COL-1)
  if (typeof n === "bigint" && (n > 9223372036854775807n || n < -9223372036854775808n)) raise(T.OverflowError, `cannot fit '${typeName(orig)}' into an index-sized integer`);
  return exactCount(typeof n === "boolean" ? +n : n);
}
function mulSlow(a: any, b: any): any {
  if (bools(a, b)) return mul(+a, +b);
  const p = f64Pair(a, b);
  if (p !== undefined) {
    const r = p[0] * p[1];
    if (Number.isFinite(r)) return f64Make(r);
  }
  if (isPyInt(a) && isPyInt(b)) return normBig(big(a) * big(b));
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) return mkfloat(x * y);
  if (typeof a === "string" && repeatCount(b) !== undefined) return strRepeat(a, repeatCount(b)!);
  if (typeof b === "string" && repeatCount(a) !== undefined) return strRepeat(b, repeatCount(a)!);
  if (Array.isArray(a) && seqRepeats(a) && repeatCount(b) !== undefined) return repeatArray(a, repeatCount(b)!);
  // (a sequence's repeat only if its type keeps the builtin's __mul__ and
  // __rmul__, its sequence slot; a subclass's own either goes through
  // dispatch)
  if (Array.isArray(b) && seqRepeats(b) && repeatCount(a) !== undefined) return repeatArray(b, repeatCount(a)!);
  if (a instanceof PyBytes && seqRepeats(a) && repeatCount(b) !== undefined) return repeatBytes(a, repeatCount(b)!);
  if (b instanceof PyBytes && seqRepeats(b) && repeatCount(a) !== undefined) return repeatBytes(b, repeatCount(a)!);
  return binaryDunder(a, b, "mul");
}
export function repeatArray(a: any[], n: Count): any[] {
  const len = a.length;
  // (nothing to repeat, or no copies: no loop over the count, an empty
  // sequence repeated 2**62 times is empty at once; a result past what an
  // array holds is a MemoryError before it is made, as CPython's)
  if (len === 0 || n <= 0) return (a as any).$t ? tuple([]) : [];
  if (typeof n === "bigint" || len * n > 4294967295) raise(T.MemoryError);
  const r = new Array(len * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < len; j++) r[i * len + j] = a[j];
  return (a as any).$t ? tuple(r) : r;
}

export function repeatBytes(a: PyBytes, n: Count): PyBytes {
  // (a result past what a buffer holds: a MemoryError before it is made;
  // past an index-sized length, bytes's OverflowError, as CPython's, the
  // length exact)
  if (n < 0) n = 0;
  if (n === 1 && typeOf(a) === T.bytes) return a;
  if (a.n > 0 && (typeof n === "bigint" || n > Math.floor(4294967295 / a.n))) {
    if (!(a instanceof PyByteArray) && BigInt(a.n) * BigInt(n) > SSIZE_MAX) raise(T.OverflowError, "repeated bytes are too long");
    raise(T.MemoryError);
  }
  n = Number(n);
  const total = a.n * n;
  const r = new Uint8Array(total);
  if (total > 0) {
    r.set(a.a.subarray(0, a.n), 0);
    for (let filled = a.n; filled < total; filled *= 2) r.copyWithin(filled, 0, Math.min(filled, total - filled));
  }
  return a instanceof PyByteArray ? new PyByteArray(r) : new PyBytes(r);
}

export function truediv(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && b !== 0) return mkfloat(a / b);
  return truedivSlow(a, b);
}
function truedivSlow(a: any, b: any): any {
  const p = f64Pair(a, b);
  if (p !== undefined && p[1] !== 0) {
    const r = p[0] / p[1];
    if (Number.isFinite(r)) return f64Make(r);
  }
  if (isPyInt(a) && isPyInt(b)) {
    if (big(b) === 0n) raise(T.ZeroDivisionError, "division by zero");
    return mkfloat(intTrueDiv(big(a), big(b)));
  }
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) {
    if (y === 0) raise(T.ZeroDivisionError, "division by zero");
    return mkfloat(x / y);
  }
  return binaryDunder(a, b, "truediv");
}

const absBig = (x: bigint) => (x < 0n ? -x : x);
const BIG = 1n << 1024n;
// The bit length of x, without a string of its digits once it is large:
// shifts bracket the length, then halve the bracket (each shift's result is
// no bigger than x, and soon small).  With max, a known bound on the length,
// the bracket starts there, so no shift copies more than half of x.
export function bitLength(x: bigint, max?: number): number {
  x = absBig(x);
  if (x < BIG) return x === 0n ? 0 : x.toString(2).length;
  let lo = 1024, hi = max ?? 2048; // x >> lo is nonzero, x >> hi is zero
  while (max === undefined && x >> BigInt(hi) !== 0n) {
    lo = hi;
    hi *= 2;
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (x >> BigInt(mid) !== 0n) lo = mid;
    else hi = mid;
  }
  return hi;
}

// The bit length of x with no copy of more than about 1/64 of it, for an x
// of any size up to V8's largest BigInt (2^30 bits): shifts from that size
// down by 1/64 at a time, a shift past x's bits being 0 at once, until one is
// not; its result has fewer bits than the step, and x's length is the shift
// plus that result's.
// The bit length of |x| within one, [lo, hi], with small copies only: a
// negative x is not negated (its limbs are not copied).  Its shifts round
// towards minus infinity, so -(x >> t) is ceil(|x| / 2^t), whose length is
// that of floor(|x| / 2^t) or one more.
export function bitLengthSmallCopiesSigned(x: bigint): [number, number] {
  if (x >= 0n || x > -BIG) {
    const b = bitLengthSmallCopies(x);
    return [b, b];
  }
  for (let s = 2 ** 30; s > 1024; ) {
    const t = s - Math.max(1, s >> 6);
    const r = x >> BigInt(t);
    // (r is -1 while |x| <= 2^t)
    if (r < -1n) {
      const b = t + bitLength(-r);
      return [b - 1, b];
    }
    s = t;
  }
  const b = bitLength(x);
  return [b, b];
}

export function bitLengthSmallCopies(x: bigint): number {
  x = absBig(x);
  if (x < BIG) return x === 0n ? 0 : x.toString(2).length;
  for (let s = 2 ** 30; s > 1024; ) {
    const t = s - Math.max(1, s >> 6);
    const r = x >> BigInt(t);
    if (r !== 0n) return t + bitLength(r);
    s = t;
  }
  return bitLength(x);
}

// Correctly rounded int / int, subnormal results included, following the
// scheme of CPython's long_true_divide (Objects/longobject.c; see
// NOTICE.md): the quotient is formed with at least two bits beyond
// the result's precision (53 bits, or fewer below 2^-1022, where the last
// representable bit is 2^-1074) plus a sticky bit, rounded once to that
// precision (ties to even), then scaled by an exact power of 2.
export function intTrueDiv(a: bigint, b: bigint): number {
  if (absBig(a) <= MAXB && absBig(b) <= MAXB) return Number(a) / Number(b);
  const neg = a < 0n !== b < 0n;
  a = absBig(a);
  b = absBig(b);
  if (a === 0n) return neg ? -0 : 0;
  const diff = bitLength(a) - bitLength(b); // (a/b lies in [2^(diff-1), 2^(diff+1)))
  if (diff > 1025) raise(T.OverflowError, "integer division result too large for a float");
  if (diff < -1080) return neg ? -0 : 0; // (below half of 2^-1074)
  const shift = Math.max(diff, -1021) - 55;
  let q: bigint, r: bigint;
  if (shift >= 0) {
    const d = b << BigInt(shift);
    q = a / d;
    r = a % d;
  } else {
    const n = a << BigInt(-shift);
    q = n / b;
    r = n % b;
  }
  // (a/b = (q + r/b') 2^shift; drop the bits below the result's precision)
  const extra = Math.max(bitLength(q) - 53, -1074 - shift);
  const half = 1n << BigInt(extra - 1);
  const low = q & ((1n << BigInt(extra)) - 1n);
  q >>= BigInt(extra);
  if (low > half || (low === half && (r !== 0n || (q & 1n) === 1n))) q += 1n;
  const result = Number(q) * Math.pow(2, shift + extra);
  if (!Number.isFinite(result)) raise(T.OverflowError, "integer division result too large for a float");
  return neg ? -result : result;
}

// Python floor division and modulo on safe-integer numbers.  JS `%` on
// values outside int32 compiles to a slow fmod call, so outside int32 we
// divide in floating point and correct by one: with |a| + |b| < 2^53 the
// product q * b is exact, so r = a - q * b is exact.
const TWO53 = 9007199254740992;
function floorQuot(a: number, b: number): number {
  let q = Math.floor(a / b);
  const r = a - q * b;
  if (b > 0 ? r < 0 : r > 0) q -= 1;
  else if (b > 0 ? r >= b : r <= b) q += 1;
  return q;
}

export function floordiv(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b !== 0) {
    if (Math.abs(a) + Math.abs(b) < TWO53) return floorQuot(a, b) + 0;
    const r = a % b; // exact for safe integers, so (a - r) / b is exact too
    const q = (a - r) / b;
    return (r !== 0 && r < 0 !== b < 0 ? q - 1 : q) + 0;
  }
  return floordivSlow(a, b);
}
function floordivSlow(a: any, b: any): any {
  if (isPyInt(a) && isPyInt(b)) {
    const x = big(a), y = big(b);
    if (y === 0n) raise(T.ZeroDivisionError, "division by zero");
    // One BigInt division; flooring only matters when the signs differ.
    let q = x / y;
    if (x < 0n !== y < 0n && q * y !== x) q -= 1n;
    return normBig(q);
  }
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) {
    if (y === 0) raise(T.ZeroDivisionError, "division by zero");
    return mkfloat(floatDivmod(x, y)[0]);
  }
  return binaryDunder(a, b, "floordiv");
}

// CPython's _float_div_mod.  (C's `if (mod)` is true for a nan, which JS's
// `if (mod)` is not: the tests are `!== 0`, so an infinite or nan operand
// gives nan, as in CPython, not 0.0.)
export function floatDivmod(vx: number, wx: number): [number, number] {
  let mod = vx % wx;
  let div = (vx - mod) / wx;
  if (mod !== 0) {
    if (wx < 0 !== mod < 0) {
      mod += wx;
      div -= 1.0;
    }
  } else {
    mod = wx < 0 ? -0.0 : 0.0;
  }
  let floordiv: number;
  if (div !== 0) {
    floordiv = Math.floor(div);
    if (div - floordiv > 0.5) floordiv += 1.0;
  } else {
    const q = vx / wx;
    floordiv = q < 0 || Object.is(q, -0) ? -0.0 : 0.0;
  }
  return [floordiv, mod];
}

export function mod(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b !== 0) {
    if ((a | 0) === a && (b | 0) === b) {
      const r = a % b;
      return (r !== 0 && r < 0 !== b < 0 ? r + b : r) + 0;
    }
    if (Math.abs(a) + Math.abs(b) < TWO53) {
      let r = a - Math.floor(a / b) * b;
      if (b > 0) {
        if (r < 0) r += b;
        else if (r >= b) r -= b;
      } else if (r > 0) r += b;
      else if (r <= b) r -= b;
      return r + 0;
    }
    const r = a % b;
    return (r !== 0 && r < 0 !== b < 0 ? r + b : r) + 0;
  }
  if (typeof a === "string") return strFormatOpHook.f(a, b);
  return modSlow(a, b);
}
function modSlow(a: any, b: any): any {
  if (isPyInt(a) && isPyInt(b)) {
    const x = big(a), y = big(b);
    if (y === 0n) raise(T.ZeroDivisionError, "division by zero");
    let r = x % y;
    if (r !== 0n && r < 0n !== y < 0n) r += y;
    return normBig(r);
  }
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) {
    if (y === 0) raise(T.ZeroDivisionError, "division by zero");
    return mkfloat(floatDivmod(x, y)[1]);
  }
  return binaryDunder(a, b, "mod");
}

export function divmod(a: any, b: any): any {
  if (isPyInt(a) && isPyInt(b)) return tuple([floordiv(a, b), mod(a, b)]);
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) {
    if (y === 0) raise(T.ZeroDivisionError, "division by zero");
    const [q, r] = floatDivmod(x, y);
    return tuple([mkfloat(q), mkfloat(r)]);
  }
  // (the binary protocol: a subclass's __rdivmod__ first, then __divmod__,
  // then the other operand's __rdivmod__)
  return binaryDunder(a, b, "divmod");
}

export function pow(a: any, b: any, m?: any): any {
  if (m !== undefined && m !== null) return powMod(a, b, m);
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b >= 0) {
    const r = Math.pow(a, b);
    if (isSafe(r)) return r + 0;
    return normBig(BigInt(a) ** BigInt(b));
  }
  return powSlow(a, b);
}
function powSlow(a: any, b: any): any {
  const p = f64Pair(a, b);
  if (p !== undefined) {
    // (glibc's pow, as NumPy's scalar power calls it; a zero base to a negative power, a non-finite or subnormal
    // result, the ufunc's)
    const [x, y] = p;
    // (only where the result can't be a NaN, whose sign glibc's pow may leave to the JIT: no NaN operand, no negative
    // base to a non-integer power)
    const r = Number.isNaN(x) || Number.isNaN(y) || (x < 0 && !Number.isInteger(y)) ? NaN : glibcPow(x, y);
    if (Number.isFinite(r) && !(x === 0 && y < 0) && (r === 0 ? x === 0 || y === 0 : Math.abs(r) >= 2 ** -1022)) return f64Make(r);
  }
  if (isPyInt(a) && isPyInt(b)) {
    if (big(b) >= 0n) return normBig(big(a) ** big(b));
    // (both converted to float first, as CPython's int power: an operand past
    // float's range is its OverflowError, before zero's ZeroDivisionError)
    return floatPow(fv(a)!, fv(b)!);
  }
  const [x, y] = fv2(a, b);
  if (x !== undefined && y !== undefined) return floatPow(x, y);
  return binaryDunder(a, b, "pow");
}
function floatPow(x: number, y: number): any {
  // glibc handles the nonfinite cases before the finite-only Python guards.
  if (!Number.isFinite(x) || !Number.isFinite(y)) return mkfloat(glibcPow(x, y));
  if (x === 0 && y < 0) raise(T.ZeroDivisionError, "zero to a negative power");
  if (x < 0 && !isInt(y)) return complexHooks.pow(x, y);
  const r = glibcPow(x, y); // (glibc's, in every engine: Math.pow is the platform's)
  if (!Number.isFinite(r)) raise(T.OverflowError, "(34, 'Numerical result out of range')");
  return mkfloat(r);
}
// A type's nb_power slot, as CPython's: int's, float's or complex's own
// (a subclass that defines neither __pow__ nor __rpow__ inherits it), or
// a class's slot_nb_power ("py") when its __pow__ or __rpow__ is another
// (the runtime's hidden layout classes, which carry their base's dunders,
// skipped)
function powDunder(t: any, name: string): any {
  for (const c of t.$mro) if (!c.$hidden && c.$dict.has(name)) return c.$dict.get(name);
  return undefined;
}
function powSlot(t: any): string | undefined {
  const p = powDunder(t, "__pow__"), r = powDunder(t, "__rpow__");
  if (p === undefined && r === undefined) return undefined;
  for (const [name, bt] of [["int", T.int], ["float", T.float], ["complex", T.complex]] as const) {
    if (p === bt.$dict.get("__pow__") && r === bt.$dict.get("__rpow__")) return name;
  }
  return "py";
}
// One slot's call with a modulus: float's refuses before anything (its
// float_pow); complex's once both convert to complex ("complex modulo");
// int's passes on (not all three are ints here); a class's as CPython
// 3.14's slot_nb_power: the exponent's __rpow__ first only when its type
// is a subtype of the base's that overrides it (method_is_overloaded),
// then the base's __pow__, then the exponent's __rpow__
function powSlotCall(slot: string, a: any, b: any, m: any): any {
  // (an int, float or complex subclass's instance counts as its base's)
  const isA = (x: any, t: any) => typeOf(x).$mro.includes(t);
  const intLike = (x: any) => isPyInt(x) || isA(x, T.int);
  if (slot === "float") raise(T.TypeError, "pow() 3rd argument not allowed unless all arguments are integers");
  // Call the complex slot itself. The complex operand can be the modulus,
  // so neither of the first two operands is necessarily a complex receiver.
  if (slot === "complex") return T.complex.$dict.get("__pow__")(a, b, m);
  if (slot === "int") {
    const v = (x: any) => (x instanceof PrimBox ? x.$v : x);
    return intLike(a) && intLike(b) && intLike(m) ? powMod(v(a), v(b), v(m)) : NotImplemented;
  }
  const ta = typeOf(a), tb = typeOf(b);
  let other = ta !== tb && powSlot(tb) === "py";
  // (an inherited int, float or complex method is that type's own slot:
  // float's refuses, as its wrapper's float_pow)
  const call = (o: any, name: string, x: any) => {
    const f = special(o, name);
    if (f === undefined) return NotImplemented;
    for (const [bs, bt] of [["int", T.int], ["float", T.float], ["complex", T.complex]] as const) if (powDunder(typeOf(o), name) === bt.$dict.get(name)) return powSlotCall(bs, a, b, m);
    return settle(f, f(o, x, m));
  };
  if (powSlot(ta) === "py") {
    if (other && tb.$mro.includes(ta) && powDunder(tb, "__rpow__") !== powDunder(ta, "__rpow__")) {
      const r = call(b, "__rpow__", a);
      if (r !== NotImplemented) return r;
      other = false;
    }
    const r = call(a, "__pow__", b);
    if (r !== NotImplemented || ta === tb) return r;
  }
  return other ? call(b, "__rpow__", a) : NotImplemented;
}
function powMod(a: any, b: any, m: any): any {
  if (!(isPyInt(a) && isPyInt(b) && isPyInt(m))) {
    // CPython 3.14's ternary_op over each type's nb_power slot (powSlot):
    // the base's, then the exponent's when it differs (first when the
    // exponent's type is a subtype of the base's), then the modulus's when
    // it differs from both, each NotImplemented passing on
    const ta = typeOf(a), tb = typeOf(b), tm = typeOf(m);
    const sv = powSlot(ta);
    let sw = tb !== ta ? powSlot(tb) : undefined;
    if (sw === sv) sw = undefined;
    if (sv !== undefined) {
      if (sw !== undefined && tb.$mro.includes(ta)) {
        const r = powSlotCall(sw, a, b, m);
        if (r !== NotImplemented) return r;
        sw = undefined;
      }
      const r = powSlotCall(sv, a, b, m);
      if (r !== NotImplemented) return r;
    }
    if (sw !== undefined) {
      const r = powSlotCall(sw, a, b, m);
      if (r !== NotImplemented) return r;
    }
    const sz = powSlot(tm);
    if (sz !== undefined && sz !== sv && sz !== sw) {
      const r = powSlotCall(sz, a, b, m);
      if (r !== NotImplemented) return r;
    }
    raise(T.TypeError, `unsupported operand type(s) for ** or pow(): '${typeName(a)}', '${typeName(b)}', '${typeName(m)}'`);
  }
  let base = big(a), e = big(b), n = big(m);
  if (n === 0n) raise(T.ValueError, "pow() 3rd argument cannot be 0");
  const neg = n < 0n;
  if (neg) n = -n;
  if (e < 0n) {
    base = modInverse(base, n);
    e = -e;
  }
  let r = 1n % n;
  base %= n;
  if (base < 0n) base += n;
  while (e > 0n) {
    if (e & 1n) r = (r * base) % n;
    base = (base * base) % n;
    e >>= 1n;
  }
  if (neg && r !== 0n) r -= n;
  return normBig(r);
}
function modInverse(a: bigint, n: bigint): bigint {
  let [r0, r1, s0, s1] = [((a % n) + n) % n, n, 1n, 0n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  if (r0 !== 1n) raise(T.ValueError, "base is not invertible for the given modulus");
  return ((s0 % n) + n) % n;
}

const I32 = (x: any) => typeof x === "number" && (x | 0) === x;

export function lshift(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b >= 0 && b < 53) {
    const r = a * Math.pow(2, b);
    if (isSafe(r)) return r + 0;
  }
  if (isPyInt(a) && isPyInt(b)) {
    if (big(b) < 0n) raise(T.ValueError, "negative shift count");
    return normBig(big(a) << big(b));
  }
  return binaryDunder(a, b, "lshift");
}
export function rshift(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b >= 0) {
    return b > 60 ? (a < 0 ? -1 : 0) : Math.floor(a / Math.pow(2, b)) + 0;
  }
  if (isPyInt(a) && isPyInt(b)) {
    if (big(b) < 0n) raise(T.ValueError, "negative shift count");
    return normBig(big(a) >> big(b));
  }
  return binaryDunder(a, b, "rshift");
}
export function and(a: any, b: any): any {
  if (I32(a) && I32(b)) return a & b;
  if (typeof a === "boolean" && typeof b === "boolean") return a && b;
  if (isPyInt(a) && isPyInt(b)) return normBig(big(a) & big(b));
  if (exactSets(a, b)) return setOp(a, b, "and");
  return binaryDunder(a, b, "and");
}
export function or(a: any, b: any): any {
  if (I32(a) && I32(b)) return a | b;
  if (typeof a === "boolean" && typeof b === "boolean") return a || b;
  if (isPyInt(a) && isPyInt(b)) return normBig(big(a) | big(b));
  if (exactSets(a, b)) return setOp(a, b, "or");
  if (a instanceof PyDict && b instanceof PyDict && plainDict(a) && plainDict(b)) {
    const r = dictCopy(a);
    dictUpdate(r, b);
    return r;
  }
  return binaryDunder(a, b, "or");
}
export function xor(a: any, b: any): any {
  if (I32(a) && I32(b)) return a ^ b;
  if (typeof a === "boolean" && typeof b === "boolean") return a !== b;
  if (isPyInt(a) && isPyInt(b)) return normBig(big(a) ^ big(b));
  if (exactSets(a, b)) return setOp(a, b, "xor");
  return binaryDunder(a, b, "xor");
}
export function matmul(a: any, b: any): any {
  return binaryDunder(a, b, "matmul");
}

const BIN: Record<string, (a: any, b: any) => any> = { add, sub, mul, truediv, floordiv, mod, pow: (a, b) => pow(a, b), lshift, rshift, and, or, xor, matmul };

export function iadd(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return add(a, b);
  if (typeof a === "string" && typeof b === "string") return SP.glue(a, b);
  // (a Python subclass of list with its own __iadd__ goes through it)
  if (Array.isArray(a) && (a as any).$t !== true && !overrides(a, "__iadd__")) {
    listExtend(a, b);
    return a;
  }
  // (a bytearray has no number slots: the right operand's __radd__ first, then its own in-place concat, which is a
  // subclass's nb_inplace_add, so asked first there)
  if (a instanceof PyByteArray && nativeSeqMethod(a, "__iadd__")) {
    const tb = typeOf(b), f = tb === T.bytes || tb === T.bytearray || typeOf(a) !== T.bytearray ? undefined : special(b, "__radd__");
    if (f !== undefined) {
      const r = f(b, a);
      if (r !== NotImplemented) return r;
    }
    return lookupType(T.bytearray, "__iadd__")(a, b);
  }
  return inplace(a, b, "add", "__iadd__");
}
export function isub(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return sub(a, b);
  if (inplaceSets(a, b)) return setInplace(a, b, "sub");
  return inplace(a, b, "sub", "__isub__");
}
// list *= n as CPython's list_inplace_repeat: n an index-sized integer
// (OverflowError past it, naming n's type); below 1 the list is emptied;
// an empty list, or n of 1, is left as it is; else the repeat, a
// MemoryError past what an array holds, before anything is copied
// (the hardening review's LIMIT-COL-1)
// (the count converted first: what its __index__ does to the list is
// then repeated, CORR-72B-1; list.__imul__ called itself converts it as
// its slot's wrapper, "cannot be interpreted as an integer")
export function listInplaceRepeat(a: any[], n: any, direct = false): any[] {
  const c = direct ? ssizeCount(n) : seqCount(n);
  if (c < 1) {
    a.length = 0;
    return a;
  }
  if (a.length === 0 || c === 1) return a;
  const r = repeatArray(a, c);
  a.length = 0;
  for (const v of r) a.push(v);
  return a;
}
// bytearray *= n as CPython's bytearray_irepeat: in place, the count
// converted first; a length past Py_ssize_t a MemoryError; then a resize
// refused under an export, before the new contents are made (a size it
// already has is no resize, so no export check; the hardening review's LIMIT-51B-1)
export function bytearrayInplaceRepeat(b: PyByteArray, n: any, direct = false): PyByteArray {
  const c = direct ? ssizeCount(n) : seqCount(n);
  if (c === 1) return b;
  const size = BigInt(b.n) * BigInt(c);
  if (size > SSIZE_MAX) raise(T.MemoryError);
  if (size !== BigInt(b.n)) checkResizable(b);
  const r = repeatBytes(b, c);
  b.a = r.a;
  b.n = r.n;
  return b;
}
// x *= n as CPython's PyNumber_InPlaceMultiply: an __imul__ of x's own
// (not a builtin sequence's), then the numeric multiply (a list
// subclass's own __mul__, CORR-970-1, the right operand's __rmul__,
// CORR-72B-2), then list's or bytearray's in-place repeat, else a
// sequence's repeat, of
// the left operand, else of the right one
export function imul(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return mul(a, b);
  return imulSlow(a, b);
}
function imulSlow(a: any, b: any): any {
  // (a big int, a bool, or one with a float: the binary multiply, not
  // int's __mul__ through dispatch)
  if (numPrim(a) && numPrim(b)) return mul(a, b);
  // (an exact list by an int: no method can intervene)
  if (Array.isArray(a) && (a as any).$cls === undefined && (a as any).$t !== true && typeof b === "number") return listInplaceRepeat(a, b);
  if (!nativeSeqMethod(a, "__imul__")) {
    const f = special(a, "__imul__");
    if (f !== undefined) {
      const r = f(a, b);
      if (r !== NotImplemented) return r;
    }
  }
  const r = binaryNumeric(a, b, "mul");
  if (r !== NotImplemented) return r;
  if (Array.isArray(a) && (a as any).$t !== true && nativeSeqMethod(a, "__imul__")) return listInplaceRepeat(a, b);
  if (a instanceof PyByteArray && nativeSeqMethod(a, "__imul__")) return bytearrayInplaceRepeat(a, b);
  if (seqBase(a) === (T as any).$arrayType && nativeSeqMethod(a, "__imul__")) {
    return lookupType((T as any).$arrayType, "__imul__")(a, seqCount(b));
  }
  if (seqRepeats(a)) return seqRepeat(a, b);
  // A heap type's inplace slot does not fall back to repeating the right sequence.
  if (seqRepeats(b) && (typeOf(a) as any).$heap !== true) return seqRepeat(b, a);
  raise(T.TypeError, `unsupported operand type(s) for *=: '${typeName(a)}' and '${typeName(b)}'`);
}
export const itruediv = (a: any, b: any) => inplace(a, b, "truediv", "__itruediv__");
export const ifloordiv = (a: any, b: any) => (typeof a === "number" && typeof b === "number" ? floordiv(a, b) : inplace(a, b, "floordiv", "__ifloordiv__"));
export const imod = (a: any, b: any) => (typeof a === "number" && typeof b === "number" ? mod(a, b) : inplace(a, b, "mod", "__imod__"));
export const ipow = (a: any, b: any) => inplace(a, b, "pow", "__ipow__");
export const ilshift = (a: any, b: any) => inplace(a, b, "lshift", "__ilshift__");
export const irshift = (a: any, b: any) => inplace(a, b, "rshift", "__irshift__");
export const imatmul = (a: any, b: any) => inplace(a, b, "matmul", "__imatmul__");
export const iand = (a: any, b: any) => (inplaceSets(a, b) ? setInplace(a, b, "and") : inplace(a, b, "and", "__iand__"));
export const ixor = (a: any, b: any) => (inplaceSets(a, b) ? setInplace(a, b, "xor") : inplace(a, b, "xor", "__ixor__"));
export const ior = (a: any, b: any) => {
  if (inplaceSets(a, b)) return setInplace(a, b, "or");
  if (a instanceof PyDict && plainDict(a)) {
    dictUpdate(a, b);
    return a;
  }
  return inplace(a, b, "or", "__ior__");
};

export function neg(a: any): any {
  if (typeof a === "number") {
    if (isInt(a)) return a === 0 ? 0 : -a;
    return Number.isNaN(a) ? floatFromBits(floatBits(a, a) ^ FLOAT_SIGN) : -a;
  }
  if (typeof a === "bigint") return normBig(-a);
  if (typeof a === "boolean") return a ? -1 : 0;
  if (a instanceof FloatBox) return a.nanBits === undefined ? mkfloat(-a.v) : floatFromBits(a.nanBits ^ FLOAT_SIGN);
  if (f64Cls !== null && a !== null && typeof a === "object" && a.constructor === f64Ctor && f64Cls.$ver === f64Ver) {
    const v = f64Arg(a, true);
    if (v !== undefined && !Number.isNaN(v)) return f64Make(-v);
  }
  return unaryDunder(a, "__neg__", "-");
}
export function pos(a: any): any {
  if (typeof a === "number" || typeof a === "bigint" || a instanceof FloatBox) return a;
  if (typeof a === "boolean") return +a;
  return unaryDunder(a, "__pos__", "+");
}
export function invert(a: any): any {
  if (typeof a === "number" && isInt(a)) return -a - 1;
  if (typeof a === "boolean") deprecationWarning("Bitwise inversion '~' on bool is deprecated and will be removed in Python 3.16. This returns the bitwise inversion of the underlying int object and is usually not what you expect from negating a bool. Use the 'not' operator for boolean negation or ~int(x) if you really want the bitwise inversion of the underlying int.");
  if (isPyInt(a)) return normBig(-big(a) - 1n);
  return unaryDunder(a, "__invert__", "~");
}
function unaryDunder(a: any, name: string, sym: string): any {
  const f = special(a, name);
  if (f !== undefined) return settle(f, f(a));
  // (abs() is a function, not an operator, in CPython 3.14's message)
  raise(T.TypeError, sym === "abs()" ? `bad operand type for abs(): '${typeName(a)}'` : `bad operand type for unary ${sym}: '${typeName(a)}'`);
}

export function abs(a: any): any {
  if (typeof a === "number") return isInt(a) ? Math.abs(a) : Math.abs(a);
  if (typeof a === "bigint") return a < 0n ? -a : a;
  if (typeof a === "boolean") return +a;
  if (a instanceof FloatBox) return a.nanBits === undefined ? new FloatBox(Math.abs(a.v)) : floatFromBits(a.nanBits & (FLOAT_SIGN - 1n));
  return unaryDunder(a, "__abs__", "abs()");
}

// ------------------------------------------------------------------ comparison

const REFLECT: Record<string, string> = table({ __lt__: "__gt__", __le__: "__ge__", __gt__: "__lt__", __ge__: "__le__", __eq__: "__eq__", __ne__: "__ne__" });
const SYM: Record<string, string> = table({ __lt__: "<", __le__: "<=", __gt__: ">", __ge__: ">=" });

// -1, 0, 1 or NaN (unordered) when both are numbers, else undefined.
function numCmp(a: any, b: any): number | undefined {
  let x = a, y = b;
  if (x instanceof FloatBox) x = x.v;
  if (y instanceof FloatBox) y = y.v;
  const tx = typeof x, ty = typeof y;
  if ((tx === "number" || tx === "bigint" || tx === "boolean") && (ty === "number" || ty === "bigint" || ty === "boolean")) {
    if (tx === "boolean") x = +x;
    if (ty === "boolean") y = +y;
    return x < y ? -1 : x > y ? 1 : x == y ? 0 : NaN;
  }
  return undefined;
}

function cmpResult(c: number, op: string): boolean {
  switch (op) {
    case "__lt__": return c < 0;
    case "__le__": return c <= 0;
    case "__gt__": return c > 0;
    case "__ge__": return c >= 0;
    case "__eq__": return c === 0;
    default: return c !== 0;
  }
}

// (identity false: items made fresh at each read, as an array's, compared by value alone, so a NaN is never equal)
export function seqCmp(a: any[], b: any[], op: string, identity = true): any {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (identity ? a[i] === b[i] || eqBool(a[i], b[i]) : truth(eq(a[i], b[i]))) continue;
    if (op === "__eq__") return false;
    if (op === "__ne__") return true;
    return richCompare(a[i], b[i], op);
  }
  return cmpResult(a.length - b.length, op);
}

// Strings compare by code point, as in Python, not by UTF-16 unit as in
// JavaScript: U+10000 and up (a surrogate pair) is past U+E000..U+FFFF
// (REACT-DEEF-1), while a lone surrogate, which Python allows, is its own
// code point (REACT-71F5-1).  At the first unit that differs, the code
// points there: a pair's (stepping back to its first unit when the second
// differs), or the unit itself.
export function strCmp(a: string, b: string): number {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (i === n) return a.length - b.length;
  const low = (u: number) => u >= 0xdc00 && u <= 0xdfff;
  const p = i > 0 ? a.charCodeAt(i - 1) : 0;
  if (p >= 0xd800 && p <= 0xdbff && (low(a.charCodeAt(i)) || low(b.charCodeAt(i)))) i--;
  return a.codePointAt(i)! - b.codePointAt(i)!;
}

export function richCompare(a: any, b: any, op: string): any {
  const c = numCmp(a, b);
  if (c !== undefined) return cmpResult(c, op);
  if (typeof a === "string" && typeof b === "string") return cmpResult(strCmp(a, b), op);
  if (Array.isArray(a) && Array.isArray(b) && (a as any).$t === (b as any).$t && (a as any).$cls === undefined && (b as any).$cls === undefined) return seqCmp(a, b, op);
  if (a instanceof PySet && b instanceof PySet && (a.$cls === T.set || a.$cls === T.frozenset) && (b.$cls === T.set || b.$cls === T.frozenset)) {
    const na = a.$d.$m.size, nb = b.$d.$m.size;
    switch (op) {
      case "__eq__": return na === nb && setSubset(a, b);
      case "__ne__": return !(na === nb && setSubset(a, b));
      case "__le__": return setSubset(a, b);
      case "__lt__": return na < nb && setSubset(a, b);
      case "__ge__": return setSubset(b, a);
      default: return na > nb && setSubset(b, a);
    }
  }
  // (exact bytes and bytearrays: a subclass's instance goes through its type's methods, its own override first)
  if (a instanceof PyBytes && b instanceof PyBytes && (typeOf(a) === T.bytes || typeOf(a) === T.bytearray) && (typeOf(b) === T.bytes || typeOf(b) === T.bytearray)) {
    const n = Math.min(a.n, b.n);
    let c = 0;
    for (let i = 0; i < n && c === 0; i++) c = a.a[i] - b.a[i];
    return cmpResult(c !== 0 ? c : a.n - b.n, op);
  }
  if (a instanceof PyDict && b instanceof PyDict && a.$cls === T.dict && b.$cls === T.dict && (op === "__eq__" || op === "__ne__")) {
    const same = dictEquals(a, b);
    return op === "__eq__" ? same : !same;
  }
  const ta = typeOf(a), tb = typeOf(b);
  // (an int past 2^53 beside an element of Sage's RR: rounded into RR first, RR(2^53) == 2^53 + 1. One past every
  // double is compared as it is)
  // (a Python program's Integer, object.ts sageLayer, is its int here)
  const whole = (x: any, t: any): boolean => typeof x === "bigint" || (t === sageLayer.integer && t !== null && typeof x.$v === "bigint");
  const big = whole(b, tb);
  if ((big && ta !== T.float && lookupType(ta, "_rounds_integers") === true) || (whole(a, ta) && tb !== T.float && lookupType(tb, "_rounds_integers") === true)) {
    const x = Number(unbox(a) instanceof FloatBox ? unbox(a).v : unbox(a)), y = Number(unbox(b) instanceof FloatBox ? unbox(b).v : unbox(b));
    if (Number.isFinite(big ? y : x)) return cmpResult(x < y ? -1 : x > y ? 1 : x === y ? 0 : NaN, op);
  }
  // Sage Integer is represented by int. As for Rational in sage_all,
  // coerce a left integer before ordering number field elements: in an
  // unordered field x > y need not be equivalent to y < x.
  if (ta === T.int && (tb.$module === "_sage_nf" || tb.$module === "_sage_nf_ideal") && op !== "__eq__" && op !== "__ne__") {
    const cmp = typeDunder(tb, "_cmp_scalar_left");
    if (cmp !== undefined) return cmpResult(cmp(b, a), op);
  }
  const ni = npIntCompare(a, b, ta, tb, op);
  if (ni !== undefined) return ni;
  // (a bytearray, or a subclass's instance that keeps its comparison)
  if ((op === "__eq__" || op === "__ne__") && a instanceof PyBytes && (ta === T.bytearray || (ta.$mro.includes(T.bytearray) && lookupType(ta, op) === lookupType(T.bytearray, op)))) {
    const m = arrayBytes(b);
    if (m !== undefined && m !== null) {
      let same = m.length === a.n;
      for (let i = 0; same && i < m.length; i++) same = a.a[i] === m[i];
      return same === (op === "__eq__");
    }
  }
  const rop = REFLECT[op];
  // (the right operand's type a proper subtype of the left's: its reflected method first, overridden or inherited,
  // as CPython's do_richcompare, which asks only that the subtype have a tp_richcompare)
  // (and a NumPy scalar's, a subclass's too, for a builtin bool, float or complex on the left, as in binaryNumeric)
  const reflectedFirst = ta !== tb && (tb.$mro.includes(ta)
    || ((ta === T.bool || ta === T.float || ta === T.complex) && lookupType(tb, "_pyjs_numpy_scalar") === true)) && typeDunder(tb, rop) !== undefined;
  const left = () => {
    const f = typeDunder(ta, op);
    return f === undefined ? NotImplemented : f(a, b);
  };
  const right = () => {
    // (Sage's symbolic expressions keep a relation's sides as typed, 2 == x and 1/2 < x: the class gets the
    // comparison itself, not its mirror image, and answers NotImplemented to have the usual one)
    if (tb.$mro.length > 1 && lookupType(tb, "_sage_rel_from_left_") !== undefined) {
      const v = typeDunder(tb, "_sage_rel_from_left_")(b, a, op);
      if (v !== NotImplemented) return v;
    }
    const f = typeDunder(tb, rop);
    return f === undefined ? NotImplemented : f(b, a);
  };
  let r = reflectedFirst ? right() : left();
  if (r !== NotImplemented) return r;
  r = reflectedFirst ? left() : right();
  if (r !== NotImplemented) return r;
  if (op === "__eq__") return a === b;
  if (op === "__ne__") return a !== b;
  raise(T.TypeError, `'${SYM[op]}' not supported between instances of '${ta.$name}' and '${tb.$name}'`);
}

export function dictEquals(a: PyDict, b: PyDict): boolean {
  if (a.$m.size !== b.$m.size) return false;
  for (const [k, v] of a.$m) {
    const w = dictGet(b, dictKeyOf(a, k));
    if (w === undefined || !eqBool(v, w)) return false;
  }
  return true;
}

export function lt(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a < b;
  if (bools(a, b)) return +a < +b;
  const p = f64Pair(a, b);
  if (p !== undefined) return p[0] < p[1] ? f64True : f64False;
  return richCompare(a, b, "__lt__");
}
export function le(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a <= b;
  if (bools(a, b)) return +a <= +b;
  const p = f64Pair(a, b);
  if (p !== undefined) return p[0] <= p[1] ? f64True : f64False;
  return richCompare(a, b, "__le__");
}
export function gt(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a > b;
  if (bools(a, b)) return +a > +b;
  const p = f64Pair(a, b);
  if (p !== undefined) return p[0] > p[1] ? f64True : f64False;
  return richCompare(a, b, "__gt__");
}
export function ge(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a >= b;
  if (bools(a, b)) return +a >= +b;
  const p = f64Pair(a, b);
  if (p !== undefined) return p[0] >= p[1] ? f64True : f64False;
  return richCompare(a, b, "__ge__");
}
export function eq(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a === b;
  if (typeof a === "string" && typeof b === "string") return a === b;
  if (a === null && b === null) return true;
  if (identityEq(a, b)) return a === b;
  if (bools(a, b)) return +a === +b;
  return richCompare(a, b, "__eq__");
}
export function ne(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a !== b;
  if (typeof a === "string" && typeof b === "string") return a !== b;
  if (a === null && b === null) return false;
  if (identityEq(a, b)) return a !== b;
  if (bools(a, b)) return +a !== +b;
  return richCompare(a, b, "__ne__");
}

// True when == between a and b reduces to identity: both are instances of
// Python classes (or None) whose __eq__/__ne__ are object's.
function identityEq(a: any, b: any): boolean {
  if (a === null || typeof a !== "object" || (b !== null && typeof b !== "object")) return false;
  const ta = a.$cls;
  if (ta === undefined || ta.$ctor === null || ta.$jsBase !== null || !defaultEq(ta)) return false;
  if (b === null) return true;
  const tb = b.$cls;
  return tb !== undefined && tb.$ctor !== null && tb.$jsBase === null && defaultEq(tb);
}
function defaultEq(t: any): boolean {
  if (t.$eqVer === t.$ver) return t.$eqDefault;
  t.$eqVer = t.$ver;
  t.$eqDefault = lookupType(t, "__eq__") === objectEq && lookupType(t, "__ne__") === objectNe;
  return t.$eqDefault;
}
// Equality as a JS boolean, with Python's identity shortcut for containers: identity as `is` has it, so a NaN is
// itself ([x] == [x], math.nan in [math.nan], a shared NaN in tuple ordering, as CPython's). Unboxed NaNs
// still share an identity (design/python-deviations.md).
export function eqBool(a: any, b: any): boolean {
  if (a === b || (a !== a && b !== b && typeof a === "number" && typeof b === "number")) return true;
  return truth(eq(a, b));
}
export function is(a: any, b: any): boolean {
  return a === b || (a !== a && b !== b);
}

// `x in c`
export function arrContains(c: any[], x: any): boolean {
  for (let i = 0; i < c.length; i++) if (c[i] === x || eqBool(c[i], x)) return true;
  return false;
}
// (types.ts's: a PyObject_GetBuffer of any exporter, as [its bytes, its release], undefined for what is none; apart: one
// whose bytes are not together is copied, not refused)
// (pin: x's memory held where it is until the release)
export const bytesHooks: { take: (x: any, apart?: boolean) => [Uint8Array, () => void] | undefined; cleared: (e: any) => boolean; pin: (x: any) => () => void } = {
  take: () => undefined,
  cleared: () => false,
  pin: () => () => {},
};
// (f run while b, when it is a bytearray, may not be re-sized: a buffer's own code run in the middle of b's method)
export function whileHeld<R>(b: any, f: () => R): R {
  if (!(b instanceof PyByteArray)) return f();
  b.$exports++;
  try {
    return f();
  } finally {
    b.$exports--;
  }
}
// (take, where CPython puts an error of its own in place of whatever PyObject_GetBuffer raised)
export function takeOrNone(x: any): [Uint8Array, () => void] | undefined {
  try {
    return bytesHooks.take(x);
  } catch (e: any) {
    if (!bytesHooks.cleared(e)) throw e;
    return undefined;
  }
}
const holds = (c: PyBytes, b: Uint8Array): boolean => Buffer.from(c.a.buffer, c.a.byteOffset, c.n).includes(Buffer.from(b.buffer, b.byteOffset, b.length));
// (CPython's _Py_bytes_contains: an int, or an object whose __index__ gives one, is a byte; anything else, one whose
// __index__ raises too, a buffer)
export function bytesContains(c: PyBytes, x: any): boolean {
  if (isPyInt(x)) return c.a.subarray(0, c.n).includes(byteValue(x));
  const t = typeOf(x);
  if (t === T.bytes || t === T.bytearray) return holds(c, x.a.subarray(0, x.n));
  if (special(x, "__index__") !== undefined) {
    let v: any = null;
    try {
      v = index(x);
    } catch (e: any) {
      if (!bytesHooks.cleared(e)) throw e;
    }
    if (v !== null) return c.a.subarray(0, c.n).includes(byteValue(v));
  }
  const b = whileHeld(c, () => bytesHooks.take(x)) ?? raise(T.TypeError, `a bytes-like object is required, not '${typeName(x)}'`);
  try {
    return holds(c, b[0]);
  } finally {
    b[1]();
  }
}
export function contains(c: any, x: any): boolean {
  if (Array.isArray(c) && ((c as any).$cls === undefined || layoutPlain((c as any).$cls))) return arrContains(c, x);
  if (typeof c === "string") {
    // (a str subclass's instance by its payload)
    if (x instanceof StrLayout) x = x.$v;
    if (typeof x !== "string") raise(T.TypeError, `'in <string>' requires string as left operand, not ${typeName(x)}`);
    return SP.indexOf(c, x, 0) >= 0;
  }
  if (c instanceof PyDict && c.$cls === T.dict) return dictGet(c, x) !== undefined;
  if (c instanceof PySet && (c.$cls === T.set || c.$cls === T.frozenset)) return setLookup(c, x);
  if (c instanceof PyBytes && ((c as any).$cls === T.bytes || (c as any).$cls === T.bytearray || nativeSeqMethod(c, "__contains__"))) return bytesContains(c, x);
  const f = special(c, "__contains__");
  if (f !== undefined) return truth(f(c, x));
  // (no __contains__: a search of its iterator; a TypeError getting that
  // iterator becomes CPython's _PySequence_IterSearch message)
  let it;
  try {
    it = iter(c);
  } catch (e) {
    if (!isinstance(e, T.TypeError)) throw e;
    raise(T.TypeError, `argument of type '${typeName(c)}' is not a container or iterable`);
  }
  for (let v = it.$next(); v !== DONE; v = it.$next()) if (eqBool(v, x)) return true;
  return false;
}

// ------------------------------------------------------------------ truth, len, hash

export function truth(x: any): boolean {
  if (x === true) return true;
  if (x === false) return false;
  if (typeof x === "number") return x !== 0;
  return truthSlow(x);
}
function truthSlow(x: any): boolean {
  if (x === null) return false;
  // (Python 3.14's: NotImplemented has no truth value)
  if (x === NotImplemented) raise(T.TypeError, "NotImplemented should not be used in a boolean context");
  if (typeof x === "string") return x.length !== 0;
  if (typeof x === "bigint") return x !== 0n;
  if (x instanceof FloatBox) return x.v !== 0;
  if (Array.isArray(x) && ((x as any).$cls === undefined || layoutPlain((x as any).$cls))) return x.length !== 0;
  if (x instanceof PyDict && (x.$cls === T.dict || layoutPlain(x.$cls))) return x.$m.size !== 0;
  if (x instanceof PyBytes) return x.n !== 0;
  // (a function or class is true unless its type says otherwise: a class's
  // metaclass may define __bool__ or __len__)
  let f = special(x, "__bool__");
  if (f !== undefined) {
    const r = f(x);
    if (typeof r !== "boolean") raise(T.TypeError, `__bool__ should return bool, returned ${typeName(r)}`);
    return r;
  }
  f = special(x, "__len__");
  if (f !== undefined) {
    // (the length as CPython's slot_sq_length takes it: through the index
    // protocol, an int subclass as its own value, the result's own __bool__
    // never called; a negative length a ValueError)
    const r = f(x);
    const n = isPyInt(r) ? r : index(r);
    if (n < 0) raise(T.ValueError, "__len__() should return >= 0");
    return truth(n);
  }
  return true;
}

export function len(x: any): number {
  if (typeof x === "string") return SP.cpLen(x);
  if (Array.isArray(x) && ((x as any).$cls === undefined || layoutPlain((x as any).$cls))) return x.length;
  if (x instanceof PyDict && (x.$cls === T.dict || layoutPlain(x.$cls))) return x.$m.size;
  if (x instanceof PySet && (x.$cls === T.set || x.$cls === T.frozenset)) return x.$d.$m.size;
  if (x instanceof PyBytes) return x.n;
  const f = special(x, "__len__");
  if (f !== undefined) {
    // (the result as CPython's slot_sq_length takes it: through the index
    // protocol, an int subclass as its own value)
    const r = f(x);
    const n = isPyInt(r) ? r : index(r);
    if (n < 0) raise(T.ValueError, "__len__() should return >= 0");
    if (typeof n === "bigint") {
      if (n > 9223372036854775807n) raise(T.OverflowError, "cannot fit 'int' into an index-sized integer");
      return n as any; // exact, for lengths beyond 2**53 (big ranges)
    }
    return Number(n);
  }
  raise(T.TypeError, `object of type '${typeName(x)}' has no len()`);
}

// The size list(x) presizes for, as CPython's PyObject_LengthHint after
// taking x's iterator: len(x), or, where x has no __len__ or it raises
// TypeError, __length_hint__ (looked up only then; TypeError and
// NotImplemented: no guess). Called for its errors: anything else either
// raises, len's result through the index protocol (len()), a hint that is
// not an int (an int subclass is its own value), negative or past a C
// ssize_t, and a guess too large to allocate (a MemoryError: past a JS
// array's length here). A type whose __len__ and __length_hint__ are both
// absent or builtin types' (which cannot raise there) is not asked.
const builtinSlot = (t: any, name: string): boolean => {
  for (const c of t.$mro) if (c.$dict?.has(name)) return c.$ctor === null;
  return true;
};
export function lengthHint(x: any): void {
  if (x === null || (typeof x !== "object" && typeof x !== "function")) return;
  const t: any = typeOf(x);
  if (builtinSlot(t, "__len__") && builtinSlot(t, "__length_hint__")) return;
  let n: number | bigint | undefined;
  if (special(x, "__len__") !== undefined) {
    try {
      n = len(x);
    } catch (e: any) {
      if (!isExc(e, T.TypeError)) throw e;
    }
  }
  if (n === undefined) {
    // (looked up and bound as CPython's _PyObject_LookupSpecial: a
    // function as itself, any other value through its type's __get__,
    // whose errors are raised; then called without arguments, where a
    // TypeError, from the call alone, means no guess)
    // (x's type now: __len__ may have changed x's __class__)
    const tn: any = typeOf(x);
    let f = lookupType(tn, "__length_hint__");
    if (f === undefined) return;
    // (a Python function: $pyfn, but not a builtin type's method, which has
    // $pyfn too, with $builtinMethod and its $owner)
    const pyfn = typeof f === "function" && f.$pyfn === true && f.$builtinMethod !== true && f.$owner === undefined && bindsAsDunder(f);
    let method = builtinSlot(tn, "__length_hint__") || pyfn;
    if (f !== null && typeof f === "object" && f.asDunder !== undefined) {
      f = f.asDunder();
      method = true;
    }
    let call: () => any;
    // (a Python function, a staticmethod or classmethod, or a builtin type's
    // method found on that type, bound without fail; a builtin type's method
    // put on another class, bound with its receiver check (CPython's method
    // descriptor's: a wrong receiver is a TypeError then); anything else (a
    // class, a builtin function, a callable object, a descriptor) as CPython
    // binds it)
    if (method) call = () => f(x);
    else if (typeof f === "function" && f.$owner !== undefined) {
      if (!isinstance(x, f.$owner)) raise(T.TypeError, `descriptor '${f.__name__}' for '${f.$owner.$tpName ?? f.$owner.$name}' objects doesn't apply to a '${typeName(x)}' object`);
      call = () => f(x);
    } else {
      const get = lookupType(typeOf(f), "__get__");
      const bound = get !== undefined ? callObj(get, [f, x, tn]) : f;
      call = () => callObj(bound, []);
    }
    let v: any;
    try {
      v = call();
    } catch (e: any) {
      if (isExc(e, T.TypeError)) return;
      throw e;
    }
    if (v === NotImplemented) return;
    let b: bigint;
    if (isPyInt(v)) b = BigInt(v);
    else if (v instanceof PrimBox && typeOf(v).$mro.includes(T.int) && shimName(v, "int") === null) b = BigInt(v.$v);
    else raise(T.TypeError, `__length_hint__ must be an integer, not ${typeName(v)}`);
    if (b > 9223372036854775807n || b < -9223372036854775808n) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
    if (b < 0n) raise(T.ValueError, "__length_hint__() should return >= 0");
    n = b;
  }
  if (BigInt(n) > 4294967295n) raise(T.MemoryError);
}

const HASH_MOD = (1n << 61n) - 1n;

// (for dict and set buckets: a double doesn't hold 64 bits, and hashes that follow each other would share a bucket)
const bucketHash = (b: bigint): number => b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : bucketOf(b);

function hashInt(x: number | bigint): number {
  if (typeof x === "number" && x >= -1073741824 && x < 1073741824) return x === -1 ? -2 : x;
  return bucketHash(hashIntExact(x));
}
function hashIntExact(x: number | bigint): bigint {
  const b = big(x);
  const neg = b < 0n;
  let h = (neg ? -b : b) % HASH_MOD;
  if (neg) h = -h;
  return h === -1n ? -2n : h;
}

// hash() as CPython computes it, exactly (dict internals use hashAny,
// which may round large values to doubles).
// special(x, "__hash__") for x of type t, cached in two fields of t for the
// class version (hash() and every dict key; special()'s by-name cache costs a
// dictionary lookup more).  __hash__ = None is special()'s None wrapper;
// object's __hash__ binds, so it is objectHash itself.
function hashSlot(x: any, t: any): any {
  const v = t.$hashVer;
  if (v !== undefined && v === t.$ver) return t.$hashFn;
  const f = special(x, "__hash__");
  t.$hashFn = f;
  t.$hashVer = t.$ver;
  return f;
}

export function hashExact(x: any): any {
  if (typeof x === "boolean") return +x;
  if (isPyInt(x)) return normBig(hashIntExact(x));
  if (typeof x === "number" || x instanceof FloatBox) {
    const v = fv(x)!;
    if (!Number.isFinite(v) || (isInt(v) && Math.abs(v) < 2 ** 52)) return hashFloat(v);
    if (isInt(v)) return normBig(hashIntExact(BigInt(v)));
    return normBig(hashFloatExact(v));
  }
  // (an instance of a Python class, or a class whose metaclass is one: its __hash__, exactly; the test review's
  // TYPE-HASH-ROUND-1, a metaclass's result was rounded)
  const cls = x !== null && typeof x === "object" && x.$cls !== undefined ? x.$cls : typeof x === "function" && x.$dict !== undefined && x.$meta !== undefined ? x.$meta : undefined;
  if (cls !== undefined) {
    // (cls is typeOf(x))
    const f = hashSlot(x, cls);
    if (f !== undefined && f !== objectHash && f !== NONE_WRAPPED.__hash__) {
      let r = f(x);
      // (an int subclass's instance by its value: CPython's slot_tp_hash takes any int)
      if (r instanceof PrimBox && typeof r.$v !== "string" && typeOf(r).$mro.includes(T.int)) r = r.$v;
      // (as CPython's slot_tp_hash: a result in the hash's 64-bit range is the hash, -1 made -2; a larger one is hashed)
      if (typeof r === "bigint") return inHash64(r) ? normBig(r === -1n ? -2n : r) : normBig(hashIntExact(r));
      if (typeof r === "boolean") return +r;
      if (typeof r === "number" && isInt(r)) return r === -1 ? -2 : r;
      raise(T.TypeError, "__hash__ method should return an integer");
    }
  }
  if (Array.isArray(x) && (x as any).$cls === undefined && (x as any).$t === true) return normBig(hashTupleExact(x));
  return x !== null && typeof x === "object" && !Array.isArray(x) ? hashObject(x) : hashAny(x);
}

// CPython's _Py_HashDouble.
function hashFloat(v: number): number {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? 0 : v > 0 ? 314159 : -314159;
  if (isInt(v)) return hashInt(isSafe(v) ? v : BigInt(v));
  return bucketHash(hashFloatExact(v));
}
function hashFloatExact(v: number): bigint {
  let m = Math.abs(v);
  let e = 0;
  while (m >= 1) {
    m /= 2;
    e++;
  }
  while (m < 0.5) {
    m *= 2;
    e--;
  }
  let x = 0n;
  while (m) {
    x = ((x << 28n) & HASH_MOD) | (x >> 33n);
    m *= 268435456.0;
    e -= 28;
    const y = Math.floor(m);
    m -= y;
    x += BigInt(y);
    if (x >= HASH_MOD) x -= HASH_MOD;
  }
  const ee = ((e % 61) + 61) % 61;
  x = ((x << BigInt(ee)) & HASH_MOD) | (x >> BigInt(61 - ee));
  if (v < 0) x = -x;
  return x === -1n ? -2n : x;
}

// FNV-1a.  CPython randomizes str hashes per process, so programs cannot
// depend on their values.
function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h === -1 ? -2 : h;
}

let idCounter = 0x7f0000001000;
const ids = new WeakMap<object, number>();
export function id(x: any): number {
  if (x === null || (typeof x !== "object" && typeof x !== "function")) return 0x7e0000000000 + (hashAny(x) & 0xffffff) * 32;
  let v = ids.get(x);
  if (v === undefined) {
    v = idCounter += 32;
    ids.set(x, v);
  }
  return v;
}

export function hashAny(x: any): number {
  switch (typeof x) {
    case "number":
      return isInt(x) ? hashInt(x) : hashFloat(x);
    case "bigint":
      return hashInt(x);
    case "string":
      return hashStr(x);
    case "boolean":
      return x ? 1 : 0;
  }
  // (None's hash: CPython 3.12+'s constant 0xFCA86420, as tuples and sets of None mix it)
  if (x === null) return 0xfca86420;
  if (x instanceof FloatBox) return hashFloat(x.v);
  if (Array.isArray(x) && (x as any).$cls === undefined) {
    if ((x as any).$t !== true) raise(T.TypeError, "unhashable type: 'list'");
    return hashTuple(x);
  }
  return bucketOf(hashObject(x));
}
// (the hash of an object with a type's __hash__, exact)
function hashObject(x: any): Hash {
  const f = hashSlot(x, typeOf(x));
  if (f !== undefined && f !== objectHash) {
    if (f === NONE_WRAPPED.__hash__) raise(T.TypeError, `unhashable type: '${typeName(x)}'`);
    let r = f(x);
    if (r instanceof PrimBox && typeof r.$v !== "string" && typeOf(r).$mro.includes(T.int)) r = r.$v;
    // (-1 made -2, as hash() gives it: a set or dict finds the key by the same hash)
    if (typeof r === "number" && isInt(r)) return r === -1 ? -2 : r;
    if (typeof r === "boolean") return +r;
    if (typeof r === "bigint") return normBig(inHash64(r) ? (r === -1n ? -2n : r) : hashIntExact(r));
    raise(T.TypeError, "__hash__ method should return an integer");
  }
  return id(x) / 32;
}

// Exact hashes (numbers or bigints, as hashExact gives) xored on one 64-bit lane, as CPython's Py_hash_t xor
// (GenericAlias's origin ^ args; a union's members): a signed hash, -1 made -2
export function hashXor(hs: any[]): any {
  let h = 0n;
  for (const x of hs) h ^= BigInt.asUintN(64, BigInt(x));
  const r = BigInt.asIntN(64, h);
  return normBig(r === -1n ? -2n : r);
}
// tuple.__hash__: the exact value, as hash() gives for a tuple (a subclass's, struct_time's, equal to its tuple's)
export function hashTupleOf(a: any[]): any {
  return normBig(hashTupleExact(a));
}
const inHash64 = (r: bigint) => r >= -(1n << 63n) && r < 1n << 63n;
function hashTuple(a: any[]): number {
  return bucketHash(hashTupleExact(a));
}
// An element's hash as a 64-bit lane, exactly as CPython's: what tuples and frozensets mix
const hashLane = (v: any): bigint => BigInt.asUintN(64, BigInt(hashExact(v)));
const M64 = (1n << 64n) - 1n;
// CPython's tuplehash (xxHash-based) on 64-bit lanes, computed once per tuple: CPython 3.14 caches a tuple's hash
// (an element's __hash__ is called the first time only). The mix runs on 32-bit halves, not BigInt: the same
// value, about 4x faster per element.
function hashTupleExact(a: any[]): bigint {
  const cached = (a as any).$hx;
  if (cached !== undefined) return cached;
  // P1 0x9E3779B1_85EBCA87, P2 0xC2B2AE3D_27D4EB4F, P5 0x27D4EB2F_165667C5 (CPython's _PyHASH_XXPRIME_*)
  let ah = 0x27d4eb2f, al = 0x165667c5;
  for (let i = 0; i < a.length; i++) {
    const h = hashExact(a[i]);
    let lh: number, ll: number;
    if (typeof h === "number") {
      ll = h >>> 0;
      lh = Math.floor(h / 4294967296) >>> 0;
    } else {
      const u = BigInt.asUintN(64, BigInt(h));
      lh = Number(u >> 32n);
      ll = Number(u & 0xffffffffn);
    }
    // acc += lane * P2; acc = rotl(acc, 31); acc *= P1 (mod 2**64)
    mul64(lh, ll, 0xc2b2ae3d, 0x27d4eb4f);
    const lo = al + MUL_LO;
    al = lo >>> 0;
    ah = (ah + MUL_HI + (lo >= 4294967296 ? 1 : 0)) >>> 0;
    const rh = ((ah << 31) | (al >>> 1)) >>> 0, rl = ((al << 31) | (ah >>> 1)) >>> 0;
    mul64(rh, rl, 0x9e3779b1, 0x85ebca87);
    ah = MUL_HI;
    al = MUL_LO;
  }
  // acc += len ^ (P5 ^ 3527539), the constant's low half 0x165667C5 ^ 0x0035D373
  const lo = al + (((0x165667c5 ^ 0x0035d373) ^ a.length) >>> 0);
  al = lo >>> 0;
  ah = (ah + 0x27d4eb2f + (lo >= 4294967296 ? 1 : 0)) >>> 0;
  const r = ah === 0xffffffff && al === 0xffffffff ? 1546275796n : BigInt.asIntN(64, (BigInt(ah) << 32n) | BigInt(al));
  (a as any).$hx = r;
  return r;
}
// The low 64 bits of (ah:al) * (bh:bl), in MUL_HI:MUL_LO, by 16-bit limbs (every partial product exact in a double)
let MUL_HI = 0, MUL_LO = 0;
function mul64(ah: number, al: number, bh: number, bl: number): void {
  const a48 = ah >>> 16, a32 = ah & 0xffff, a16 = al >>> 16, a00 = al & 0xffff;
  const b48 = bh >>> 16, b32 = bh & 0xffff, b16 = bl >>> 16, b00 = bl & 0xffff;
  let c48 = 0, c32 = 0, c16 = 0, c00 = a00 * b00;
  c16 += c00 >>> 16; c00 &= 0xffff;
  c16 += a16 * b00; c32 += c16 >>> 16; c16 &= 0xffff;
  c16 += a00 * b16; c32 += c16 >>> 16; c16 &= 0xffff;
  c32 += a32 * b00; c48 += c32 >>> 16; c32 &= 0xffff;
  c32 += a16 * b16; c48 += c32 >>> 16; c32 &= 0xffff;
  c32 += a00 * b32; c48 += c32 >>> 16; c32 &= 0xffff;
  c48 += a48 * b00 + a32 * b16 + a16 * b32 + a00 * b48; c48 &= 0xffff;
  MUL_HI = ((c48 << 16) | c32) >>> 0;
  MUL_LO = ((c16 << 16) | c00) >>> 0;
}
// CPython's slice_hash (3.12+): tuplehash's lanes over (start, stop, step), without its length term. A slice nested
// in a slice is hashed on an explicit stack, not by recursion, so a deep chain (slice(1, s, 3) thousands deep) still
// hashes, as in CPython
export function hashSliceOf(a: any[]): any {
  const P1 = 11400714785074694791n, P2 = 14029467366897019727n, P5 = 2870177450012600261n;
  const mix = (acc: bigint, lane: bigint): bigint => {
    acc = (acc + lane * P2) & M64;
    acc = ((acc << 31n) | (acc >> 33n)) & M64;
    return (acc * P1) & M64;
  };
  const stack: { items: any[]; acc: bigint; i: number }[] = [{ items: a, acc: P5, i: 0 }];
  for (;;) {
    const f = stack[stack.length - 1];
    if (f.i < f.items.length) {
      const v = f.items[f.i];
      if (v instanceof PySlice) stack.push({ items: [v.start, v.stop, v.step], acc: P5, i: 0 });
      else { f.acc = mix(f.acc, hashLane(v)); f.i++; }
      continue;
    }
    const h = f.acc === M64 ? 1546275796 : normBig(BigInt.asIntN(64, f.acc));
    stack.pop();
    if (stack.length === 0) return h;
    const p = stack[stack.length - 1];
    p.acc = mix(p.acc, BigInt.asUintN(64, BigInt(h)));
    p.i++;
  }
}
// CPython's frozenset_hash on 64-bit lanes: each element's hash shuffled and xored (order-free), then the size
// factored in and the bits dispersed
export function hashFrozensetExact(x: PySet): bigint {
  return hashOfLanes(Array.from(setItems(x), hashLane));
}
// (a frozenset's hash from its members' own (hashLane), already computed, as CPython's frozenset_hash: what a union
// with its members' hashes kept hashes as, without hashing them again)
export const memberLane = (v: any): bigint => hashLane(v);
export function hashOfLanes(lanes: Iterable<bigint>): bigint {
  const shuffle = (h: bigint) => ((((h ^ 89869747n) ^ (h << 16n)) & M64) * 3644798167n) & M64;
  let h = 0n;
  let n = 0n;
  for (const lane of lanes) {
    h ^= shuffle(lane);
    n++;
  }
  h ^= ((n + 1n) * 1927868237n) & M64;
  h ^= (h >> 11n) ^ (h >> 25n);
  h = (h * 69069n + 907133923n) & M64;
  if (h === M64) return 590923713n;
  return BigInt.asIntN(64, h);
}

function markPy(f: any, name: string) {
  f.$pyfn = true;
  f.__name__ = name;
  f.__qualname__ = name;
  return f;
}
export const objectHash = markPy(function __hash__(self: any) {
  return id(self) / 32;
}, "__hash__");
export const objectEq = markPy(function __eq__(self: any, other: any) {
  return self === other ? true : NotImplemented;
}, "__eq__");
export const objectNe = markPy(function __ne__(self: any, other: any) {
  const eq = typeDunder(typeOf(self), "__eq__");
  const r = eq === undefined ? NotImplemented : eq(self, other);
  return r === NotImplemented ? r : !truth(r);
}, "__ne__");

// A dict key's hash (a set element's): hash()'s own value, a number where it is a safe integer, so that two keys meet
// only if their hashes are the same
export function hashKey(x: any): Hash {
  if (typeof x === "string") return hashStr(x);
  if (typeof x === "number" && x >= -1073741824 && x < 1073741824 && isInt(x)) return x === -1 ? -2 : x;
  if (Array.isArray(x) && (x as any).$cls === undefined && (x as any).$t !== true) return hashAny(x); // (its TypeError)
  return hashExact(x);
}
hooks.hash = hashKey;
hooks.special = special;
hooks.eq = keyEq;

// ------------------------------------------------------------------ iteration
//
// Every iterator answers $next(), returning DONE when exhausted.  Compiled
// for-loops call $next() directly; no {value, done} objects are allocated.

// (exhausted for good once it has said so, as CPython's listiterator drops its list)
const NO_ITEMS: any[] = [];
export class ListIter {
  i = 0;
  constructor(public a: any[]) {}
  $next(): any {
    const a = this.a;
    if (this.i < a.length) return a[this.i++];
    this.a = NO_ITEMS;
    this.i = 0;
    return DONE;
  }
}
// (a tuple's iterator: a list's, typed tuple_iterator as CPython's)
export class TupleIter extends ListIter {}
export class RangeIter {
  constructor(public cur: number, public stop: number, public step: number) {}
  $next(): any {
    const c = this.cur;
    if (this.step > 0 ? c < this.stop : c > this.stop) {
      this.cur = c + this.step;
      return c;
    }
    return DONE;
  }
}
export class StrIter {
  i = 0;
  constructor(public s: string) {}
  $next(): any {
    const s = this.s;
    if (this.i >= s.length) return DONE;
    const cp = s.codePointAt(this.i)!;
    const ch = String.fromCodePoint(cp);
    this.i += ch.length;
    return ch;
  }
}
// kind: 0 keys, 1 values, 2 items. A dict's iterator, as CPython's: a
// changed size raises at every step after; it gives at most as many items
// as the dict had (so a loop that replaces each key it is given with a new
// one ends: "dictionary keys changed during iteration", and then no more);
// after clear(), it goes on in the new entries from the position it had
// reached.
// (an exhausted dict iterator's dict: empty, never changed, so the checks
// at each step pass and it gives no more, whatever its dict does after)
const ENDED = new PyDict();
const ENDED_META = dictMeta(ENDED);
const NOTHING: Iterator<any> = [][Symbol.iterator]();
// The number of entries the dict has more than when the iterator began (or this was last asked), if they are names that
// a first use loaded (Sage mode's globals(), where Sage has them from the start); any other change of its size is an error
function onlyLoads(it: DictIter | DictRevIter): number {
  const n = it.d.$m.size - it.size;
  if (n <= 0 || n !== it.x.loads - it.loads) {
    it.size = -1;
    raise(T.RuntimeError, "dictionary changed size during iteration");
  }
  it.size += n;
  it.loads += n;
  return n;
}
export class DictIter {
  it: Iterator<any>;
  size: number;
  left: number;
  x: DictMeta;
  clears: number;
  loads: number;
  constructor(public d: PyDict, public kind: number = 0) {
    const m = d.$m;
    this.it = kind === 1 ? m.values() : kind === 0 ? m.keys() : m.entries();
    this.size = this.left = m.size;
    this.x = dictMeta(d);
    this.clears = this.x.clears;
    this.loads = this.x.loads;
  }
  // (each kind's $next has the checks written out: the hot path)
  $next(): any {
    const d = this.d;
    // (one branch for both: the size changed, or the dict was cleared)
    if (((d.$m.size !== this.size) as any) | ((this.x.clears !== this.clears) as any)) this.changed();
    const r = this.it.next();
    if (r.done) return this.end();
    if (--this.left < 0) this.keysChanged();
    return dictKeyOf(d, r.value);
  }
  // (the rest at once, for list(d), tuple(d), sorted(d) and the like: no
  // user code runs as it goes, so the same items, checks and errors as one
  // $next at a time)
  rest(): any[] {
    const d = this.d;
    if (((d.$m.size !== this.size) as any) | ((this.x.clears !== this.clears) as any)) this.changed();
    const it = this.it;
    const out: any[] = [];
    if (this.kind === 0) for (let r = it.next(); !r.done; r = it.next()) out.push(dictKeyOf(d, r.value));
    else if (this.kind === 1) for (let r = it.next(); !r.done; r = it.next()) out.push(r.value);
    else for (let r = it.next(); !r.done; r = it.next()) out.push(tuple([dictKeyOf(d, r.value[0]), r.value[1]]));
    // (more than it may give: the same error one $next at a time meets)
    if (out.length > this.left) this.keysChanged();
    this.end();
    return out;
  }
  // (exhausted: no more, as CPython's, whatever the dict does after)
  end(): any {
    this.d = ENDED;
    this.x = ENDED_META;
    this.size = this.left = 0;
    this.clears = 0;
    this.it = NOTHING;
    return DONE;
  }
  keysChanged(): never {
    this.end();
    return raise(T.RuntimeError, "dictionary keys changed during iteration");
  }
  changed(): void {
    const d = this.d, m = d.$m;
    if (m.size !== this.size) {
      this.left += onlyLoads(this);
      if (this.x.clears === this.clears) return;
    }
    // (cleared: on in the new entries, from the position it had reached)
    this.clears = this.x.clears;
    this.it = this.kind === 1 ? m.values() : this.kind === 0 ? m.keys() : m.entries();
    for (let i = this.size - this.left; i > 0; i--) this.it.next();
  }
}
export class DictValueIter extends DictIter {
  constructor(d: PyDict) {
    super(d, 1);
  }
  $next(): any {
    const d = this.d;
    if (((d.$m.size !== this.size) as any) | ((this.x.clears !== this.clears) as any)) this.changed();
    const r = this.it.next();
    if (r.done) return this.end();
    if (--this.left < 0) this.keysChanged();
    return r.value;
  }
}
export class DictItemIter extends DictIter {
  constructor(d: PyDict) {
    super(d, 2);
  }
  $next(): any {
    const d = this.d;
    if (((d.$m.size !== this.size) as any) | ((this.x.clears !== this.clears) as any)) this.changed();
    const r = this.it.next();
    if (r.done) return this.end();
    if (--this.left < 0) this.keysChanged();
    return tuple([dictKeyOf(d, r.value[0]), r.value[1]]);
  }
}
// kind: 0 keys, 1 values, 2 items
export function dictIter(d: PyDict, kind: number): DictIter {
  return kind === 0 ? new DictIter(d) : kind === 1 ? new DictValueIter(d) : new DictItemIter(d);
}
// A set's: a changed size raises at every step after, in a set's words
export class SetIter {
  it: Iterator<any>;
  size: number;
  m: any;
  done = false;
  pos = 0;
  constructor(public d: PyDict) {
    this.m = d.$m;
    this.it = d.$m.keys();
    this.size = d.$m.size;
  }
  $next(): any {
    // (an exhausted iterator stays so, whatever the set does after, as CPython's; the set's table replaced (an
    // in-place intersection) counts as its size having changed unless the size is the same)
    if (this.done) return DONE;
    if (this.d.$m !== this.m) {
      // (the same position in the new table, as CPython's si_pos after set_swap_bodies: the entries before it, as many
      // as were yielded, skipped)
      this.m = this.d.$m;
      if (this.m.size === this.size) {
        this.it = this.m.keys();
        for (let j = 0; j < this.pos; j++) this.it.next();
      }
    }
    if (this.d.$m.size !== this.size) {
      this.size = -1;
      raise(T.RuntimeError, "Set changed size during iteration");
    }
    const r = this.it.next();
    if (r.done) {
      this.done = true;
      return DONE;
    }
    this.pos++;
    return dictKeyOf(this.d, r.value);
  }
}
// reversed() of a dict or its views: from the last entry back, as CPython's;
// a changed size raises; an entry deleted since is passed over; a value is
// read as it is when reached; after clear(), it goes on in the new entries
// from the same position. What it needs is taken at the start, the keys
// and, for the values and items, the values (LIMIT-PR66-2); a plain dict
// counts, once it has had an iterator, the changes that leave its size as
// it was (ver: a deletion, a clear(), a value stored over one there), and
// while its size and that are as they were, what was taken is the dict's,
// and nothing is looked up. After a change, each key is looked up as it is
// reached, and each value read from the dict, for good (one-way).
// reversed() of the values takes no keys: told just before a key is
// deleted (rev), it takes them then, as they were; after only values were
// stored, the dict's keys are in the order they had. A dict of attributes,
// globals or a class, or one sharing its Map (a function's __dict__), can
// change without the dict: for it, each is always looked up.
export class DictRevIter {
  keys: any[] | null;
  vals: any[] | null;
  x: DictMeta;
  size: number;
  i: number;
  clears: number;
  ver: number;
  live: boolean;
  loads: number;
  constructor(public d: PyDict, public kind: number) {
    const m = d.$m;
    const x = (this.x = dictMeta(d));
    this.size = m.size;
    this.i = m.size - 1;
    this.clears = x.clears;
    this.ver = x.ver;
    this.loads = x.loads;
    this.live = m.constructor !== Map || x.shared;
    if (kind === 1 && !this.live) {
      this.keys = null;
      this.vals = [...m.values()];
      // (the reversed() of its values before this one takes its keys now)
      x.rev?.deref()?.keep();
      x.rev = new WeakRef(this);
    } else {
      this.keys = [...m.keys()];
      this.vals = kind === 2 && !this.live ? [...m.values()] : null;
    }
  }
  // (the keys as they are now: before a deletion, or after only stores)
  keep(): void {
    if (this.keys === null) this.keys = [...this.d.$m.keys()];
  }
  $next(): any {
    const d = this.d;
    if (((d.$m.size !== this.size) as any) | ((this.x.ver !== this.ver) as any)) this.changed();
    if (!this.live) {
      const i = this.i;
      if (i < 0) return this.end();
      this.i = i - 1;
      if (this.kind === 1) return this.vals![i];
      const k = this.keys![i];
      if (this.kind === 0) return dictKeyOf(d, k);
      return tuple([dictKeyOf(d, k), this.vals![i]]);
    }
    const keys = this.keys!;
    while (this.i >= 0) {
      const k = keys[this.i--];
      if (!d.$m.has(k)) continue;
      if (this.kind === 0) return dictKeyOf(d, k);
      if (this.kind === 1) return d.$m.get(k);
      return tuple([dictKeyOf(d, k), d.$m.get(k)]);
    }
    return this.end();
  }
  changed(): void {
    const d = this.d, x = this.x;
    if (d.$m.size !== this.size) {
      onlyLoads(this);
      if (x.ver === this.ver) return;
    }
    this.ver = x.ver;
    if (x.rev?.deref() === this) x.rev = null;
    if (x.clears !== this.clears) {
      // (cleared: the new entries, from the same position)
      this.clears = x.clears;
      this.keys = [...d.$m.keys()];
    } else {
      // (a key deleted (its keys were taken just before), or values stored
      // (its keys are in the order they had))
      this.keep();
    }
    this.vals = null;
    this.live = true;
  }
  // (exhausted: no more, whatever the dict does after)
  end(): any {
    if (this.x.rev?.deref() === this) this.x.rev = null;
    this.d = ENDED;
    this.x = ENDED_META;
    this.size = 0;
    this.clears = 0;
    this.ver = 0;
    this.keys = [];
    this.vals = null;
    return DONE;
  }
}

export class BytesIter {
  i = 0;
  constructor(public b: PyBytes) {}
  $next(): any {
    if (this.i < this.b.n) return this.b.a[this.i++];
    // (at its end for good, whatever a bytearray gets later)
    this.i = Infinity;
    return DONE;
  }
}
export class GenIter {
  constructor(public g: Generator) {}
  $next(): any {
    const r = genStep(this.g, false, null);
    if (!r.done) return r.value;
    // (a return value kept as the StopIteration a wrapper (enumerate, zip, map) passes on, as CPython's: yield from
    // enumerate(g()) gets g's return value; none, a fall-through's, clears what a loop inside the generator left)
    lastStop.e = r.value !== undefined && r.value !== null ? stopIteration(r.value) : null;
    return DONE;
  }
}

// The GeneratorExit being thrown into a generator by close(), if any.
export const closing: { e: any } = { e: null };

// One step of a generator (next/send, or throw), with Python's rules: a
// StopIteration escaping the body becomes RuntimeError (PEP 479), re-entry is
// a ValueError, and a just-started generator only accepts None.
export function genStep(g: any, isThrow: boolean, arg: any): IteratorResult<any> {
  // (a body that can run: started and not finished; an exception thrown into a new or finished generator comes
  // back as it is, its StopIteration never PEP 479's RuntimeError, as CPython's)
  const live = g.$started === true && g.$finished !== true;
  // (a step into a generator that is running, a re-entrant next() from its own body: refused before anything about
  // it changes, so the running step's state stays its own)
  if (g.$running === true) raise(T.ValueError, "generator already executing");
  if (g.$started !== true) {
    if (!isThrow && arg !== undefined && arg !== null) raise(T.TypeError, "can't send non-None value to a just-started generator");
    g.$started = true;
  }
  // The generator's own handled exceptions go above its caller's while it
  // runs, and come off with it when it pauses (CPython's per-frame exc_info).
  const base = handledExceptions.length;
  if (g.$exc !== undefined) resumeOwn(g);
  let paused = false;
  g.$running = true;
  try {
    // (next() resumes the paused yield with None, as CPython's: `sent = yield 1` is None, never undefined)
    const r = isThrow ? thrown(g, arg) : g.next(arg === undefined ? null : arg);
    if (r.done && r.value === undefined) r.value = null;
    paused = !r.done;
    return r;
  } catch (e: any) {
    if (isExc(e, T.StopIteration) && (live || !isThrow)) throw genStopped(e, g.$async ? "coroutine" : "generator");
    if (e instanceof TypeError && /already running|is executing/.test(e.message)) raise(T.ValueError, "generator already executing");
    throw e;
  } finally {
    g.$running = false;
    if (!paused) g.$finished = true;
    if (handledExceptions.length > base) {
      const own = handledExceptions.splice(base);
      if (paused) g.$exc = own;
    }
  }
}
// PEP 479: a StopIteration raised inside a generator (or a generator expression run eagerly, R.genStopped) leaves it
// as RuntimeError("generator raised StopIteration"), the StopIteration its __cause__; anything else unchanged
export function genStopped(e: any, what: "generator" | "coroutine" = "generator"): any {
  if (!isExc(e, T.StopIteration)) return e;
  hooks.genRaised(e);
  const err = markRaised(T.RuntimeError(`${what} raised StopIteration`));
  err.__cause__ = e;
  return err;
}
// (out of genStep's line, the rare work: a generator resuming with its own
// handled exceptions, their tracebacks' new outer frames; an exception
// thrown into one)
function resumeOwn(g: any) {
  for (const e of g.$exc) hooks.excResumed(e);
  handledExceptions.push(...g.$exc);
  g.$exc = undefined;
}
function thrown(g: any, arg: any): IteratorResult<any> {
  hooks.excThrown(arg);
  return g.throw(arg);
}
// A generator's return(v) (JS's, when the frame delegating to it is
// returned from), with its own handled exceptions around it, as genStep.
export function genReturn(g: any, v: any): IteratorResult<any> {
  const base = handledExceptions.length;
  if (g.$exc !== undefined) resumeOwn(g);
  let paused = false;
  try {
    const r = g.return(v);
    paused = !r.done;
    return r;
  } finally {
    if (handledExceptions.length > base) {
      const own = handledExceptions.splice(base);
      if (paused) g.$exc = own;
    }
  }
}

// What a `yield from` or `await` of a generator or coroutine delegates to
// (JS's yield*): its every step a step of its own frame, through genStep, so
// it keeps its own handled exceptions however it is resumed (CORR-B7F-1).
class Delegate {
  constructor(public g: any) {}
  [Symbol.iterator]() {
    return this;
  }
  next(v: any) {
    return genStep(this.g, false, v);
  }
  throw(e: any) {
    return genStep(this.g, true, e);
  }
  return(v: any) {
    return genReturn(this.g, v);
  }
}
export function delegateTo(g: any): any {
  return new Delegate(g);
}

// The StopIteration a ProtoIter swallowed most recently, so wrappers such as
// enumerate and map can re-raise it with its value.
export const lastStop: { e: any } = { e: null };

// Any object implementing __next__.
// (its __next__ looked up again when its class has changed since, or it has another class, as CPython's
// slot_tp_iternext finds the current one: a __next__ replaced mid-iteration is the one called next, one deleted
// CPython's AttributeError)
export class ProtoIter {
  nx: any;
  t: any;
  ver: number;
  constructor(public o: any) {
    this.t = typeOf(o);
    this.ver = this.t.$ver;
    const f = lookupType(this.t, "__next__");
    if (f === undefined) raise(T.TypeError, `iter() returned non-iterator of type '${typeName(o)}'`);
    this.nx = specialOf(o, f, "__next__");
  }
  $next(): any {
    const t = typeOf(this.o);
    if (t !== this.t || t.$ver !== this.ver) {
      this.t = t;
      this.ver = t.$ver;
      const f = lookupType(t, "__next__");
      if (f === undefined) raise(T.AttributeError, "__next__");
      this.nx = specialOf(this.o, f, "__next__");
    }
    try {
      return this.nx(this.o);
    } catch (e: any) {
      if (isExc(e, T.StopIteration)) {
        lastStop.e = e;
        return DONE;
      }
      throw e;
    }
  }
}
// (CPython's seqiter: the index advanced only past an item it got, so an error is raised again at the same index;
// an IndexError or StopIteration ends it for good)
export class GetitemIter {
  i = 0;
  done = false;
  constructor(public o: any, public gi: any) {}
  $next(): any {
    if (this.done) return DONE;
    let v: any;
    try {
      v = this.gi(this.o, this.i);
    } catch (e: any) {
      if (isExc(e, T.IndexError) || isExc(e, T.StopIteration)) {
        this.done = true;
        return DONE;
      }
      throw e;
    }
    this.i++;
    return v;
  }
}
// (an object of a builtin iterator type (zip, map, enumerate...) as a Python subclass's instance: its own __next__
// used when the subclass overrides it, as CPython's slot does; the native iterator itself otherwise)
function builtinBase(t: any): any {
  for (const c of t.$mro) if (c.$heap !== true) return c;
  return t;
}
const sameSlot = (a: any, b: any) => a === b || (b != null && a !== undefined && a === b.$selfChecked);
function nativeNext(it: any): any {
  const t = typeOf(it);
  if (t === undefined || (t as any).$heap !== true || it instanceof SlotIter) return it;
  return new SlotIter(it);
}
// (a builtin iterator's subclass instance, its class's __next__ looked up again whenever a class on its MRO changes, as
// CPython's tp_iternext slot follows an assignment: the native step while it is the base's, else the override)
export class SlotIter {
  t: any = undefined;
  ver = -1;
  over: ProtoIter | null = null;
  constructor(public it: any) {}
  $next(): any {
    const t: any = typeOf(this.it);
    if (t !== this.t || t.$ver !== this.ver) {
      this.t = t;
      this.ver = t.$ver;
      this.over = sameSlot(lookupType(t, "__next__"), lookupType(builtinBase(t), "__next__")) ? null : new ProtoIter(this.it);
    }
    return this.over === null ? this.it.$next() : this.over.$next();
  }
}
function isExc(e: any, cls: PyType): boolean {
  return e !== null && typeof e === "object" && e.$cls !== undefined && e.$cls.$mro.includes(cls);
}
const isGen = (x: any) => x !== null && typeof x === "object" && x[Symbol.toStringTag] === "Generator";

export function iter(x: any): any {
  return iterOrNull(x) ?? raise(T.TypeError, `'${typeName(x)}' object is not iterable`);
}
// (x's iterator, or null where x has neither __iter__ nor __getitem__: unpacking words that case as CPython's
// unpack_iterable does, "cannot unpack non-iterable X object"; an __iter__ that raises is its own error)
export function iterOrNull(x: any): any {
  if (Array.isArray(x) && ((x as any).$cls === undefined || layoutPlain((x as any).$cls))) return (x as any).$t === true ? new TupleIter(x) : new ListIter(x);
  if (typeof x === "string") return new StrIter(x);
  const isObj = x !== null && typeof x === "object";
  if (isObj) {
    // (a subclass's own __iter__ called below, as CPython's; its own __next__ through ProtoIter)
    if (typeof x.$next === "function") {
      const t = typeOf(x);
      if (t === undefined || (t as any).$heap !== true || sameSlot(lookupType(t, "__iter__"), lookupType(builtinBase(t), "__iter__"))) return nativeNext(x);
    }
    if (x instanceof PyDict && x.$cls === T.dict) return new DictIter(x);
    if (x instanceof PySet && (x.$cls === T.set || x.$cls === T.frozenset)) return new SetIter(x.$d);
    if (x instanceof PyBytes) return new BytesIter(x);
    if (isGen(x)) return new GenIter(x);
  }
  // (a class iterates by its metaclass's __iter__ or __getitem__, as an
  // Enum does: classes are functions here)
  if (isObj || typeof x === "function") {
    const f = special(x, "__iter__");
    if (f !== undefined) {
      const it = f(x);
      if (it !== null && typeof it === "object" && typeof it.$next === "function") return nativeNext(it);
      if (isGen(it)) return new GenIter(it);
      return new ProtoIter(it);
    }
    // (a NumPy scalar's subscript is a mapping's, as its C type's: no sequence to iterate, CPython's TypeError; a
    // subclass's own __getitem__ is a sequence's)
    const gi = special(x, "__getitem__"), t = typeOf(x);
    if (gi !== undefined && lookupType(t, "__getitem__") !== lookupType(t, "_pyjs_numpy_subscript")) return new GetitemIter(x, gi);
  }
  return null;
}
const unpackIter = (x: any) => iterOrNull(x) ?? raise(T.TypeError, `cannot unpack non-iterable ${typeName(x)} object`);

export function next(it: any, dflt?: any): any {
  if (it !== null && typeof it === "object" && typeof it.$next === "function") {
    it = nativeNext(it);
    lastStop.e = null;
    const v = it.$next();
    if (v !== DONE) return v;
    if (dflt !== undefined) return dflt;
    throw lastStop.e ?? markRaised(T.StopIteration());
  }
  if (isGen(it)) {
    const r = genStep(it, false, undefined);
    if (!r.done) return r.value;
    if (dflt !== undefined) return dflt;
    throw stopIteration(r.value);
  }
  const f = special(it, "__next__");
  if (f === undefined) raise(T.TypeError, `'${typeName(it)}' object is not an iterator`);
  if (dflt === undefined) return f(it);
  try {
    return f(it);
  } catch (e: any) {
    if (isExc(e, T.StopIteration)) return dflt;
    throw e;
  }
}

export function stopIteration(value: any): any {
  return markRaised(T.StopIteration(...(value === undefined || value === null ? [] : [value])));
}

// (Stop is polled every 1024 items: a builtin consuming a long iterable,
// math.fsum(range(10**12)) say, can be interrupted)
// (an array: by its items when it is an exact list or tuple, or a subclass keeping the base __iter__; a subclass with
// its own __iter__ through the iteration protocol, as CPython's PySequence_Fast and PySequence_Tuple iterate it)
export const arrayByItems = (x: any): boolean => Array.isArray(x) && ((x as any).$cls === undefined || plainSubclassUnpackArr((x as any).$cls, (x as any).$t === true));
export function forEach(x: any, f: (v: any) => void) {
  if (arrayByItems(x)) {
    for (let i = 0; i < x.length; i++) {
      if ((i & 1023) === 1023) pollInterrupt();
      f(x[i]);
    }
    return;
  }
  const it = iter(x);
  // (polled before the next item is taken: an iterator stopped here resumes
  // with the item after the last one used, none lost)
  for (let n = 1; ; n++) {
    if ((n & 1023) === 0) pollInterrupt();
    const v = it.$next();
    if (v === DONE) return;
    f(v);
  }
}

// forEach as CPython's PyObject_GetIter loops: a list or tuple subclass's own __iter__ is called (math.fsum,
// statistics.fmean). (forEach itself now does too, for a subclass with its own __iter__; callers that read stored
// items as CPython's PySequence_Fast or PySequence_GetItem do, math.dist's tuples and __all__, read them directly)
export function forEachIterated(x: any, f: (v: any) => void) {
  if (Array.isArray(x) && (x as any).$cls !== undefined && !layoutPlain((x as any).$cls)) {
    const it = iter(x);
    for (let i = 1; ; i++) {
      if ((i & 1023) === 0) pollInterrupt();
      const v = next(it, ITER_DONE);
      if (v === ITER_DONE) return;
      f(v);
    }
  }
  forEach(x, f);
}
const ITER_DONE = {};

export function pollInterrupt() {
  raiseCtrlC();
}

export function toArray(x: any): any[] {
  if (arrayByItems(x)) return x.slice();
  const it = iter(x);
  if (it instanceof DictIter) return it.rest();
  const out: any[] = [];
  // (Stop polled as the items come, as the loops over a long iterable poll)
  for (let v = it.$next(), n = 1; v !== DONE; v = it.$next(), n++) {
    if ((n & 65535) === 0) pollInterrupt();
    out.push(v);
  }
  return out;
}
// (a.extend(b), a += b and list.__iadd__, as CPython's list_extend: an exact list or tuple, or a subclass keeping the
// base __iter__, by its items; anything else item by item, so the items before an error stay appended)
export function listExtend(a: any[], b: any): void {
  // (the list extended by itself: list_extend's fast path by its items, whatever its class, its own __iter__ and
  // length hint never asked)
  if (b === a) {
    const n = a.length;
    for (let i = 0; i < n; i++) a.push(a[i]);
    return;
  }
  if (arrayByItems(b)) {
    // (a subclass keeping the base __iter__ is asked its length hint too: only an exact list or tuple is list_extend's
    // fast path)
    if ((b as any).$cls !== undefined) lengthHint(b);
    const n = b.length;
    for (let i = 0; i < n; i++) a.push(b[i]);
    return;
  }
  // (its iterator taken first, then its length hint asked, as list_extend's order; no other consumer asks one)
  const it = iter(b);
  lengthHint(b);
  forEach(it, (v) => void a.push(v));
}
// (a list or tuple display's starred item, [*x] or (*x,): CPython's LIST_EXTEND, so list_extend's iterator and
// length hint)
export function listItems(x: any): any[] {
  const a: any[] = [];
  listExtend(a, x);
  return a;
}

// `a, b = x`. Too many values: CPython 3.14 says how many only for an
// exact list, tuple or dict, whose length it knows
const tooMany = (x: any, n: number) => {
  const t = typeOf(x);
  const known = t === T.list || t === T.tuple || t === T.dict ? `, got ${len(x)}` : "";
  return raise(T.ValueError, `too many values to unpack (expected ${n}${known})`);
};
// (numpy.ts: `x, y, z = a` of an exact 1-d ndarray of a plain real numeric dtype (bool, int, uint, float; never str,
// object or complex) of exactly that length, its elements made as ndarray's __iter__ makes them, without the
// iterator and its list; undefined for anything else, which iterates as before)
let ndUnpack: ((x: any, n: number) => any[] | undefined) | null = null;
export function registerNdUnpack(f: (x: any, n: number) => any[] | undefined): void {
  ndUnpack = f;
}
export function unpack(x: any, n: number): any[] {
  if (Array.isArray(x)) {
    const c = (x as any).$cls;
    if (c === undefined || plainSubclassUnpackArr(c, (x as any).$t === true)) {
      if (x.length === n) return x;
      if (x.length < n) raise(T.ValueError, `not enough values to unpack (expected ${n}, got ${x.length})`);
      tooMany(x, n);
    }
  } else if (ndUnpack !== null && x !== null && typeof x === "object") {
    const r = ndUnpack(x, n);
    if (r !== undefined) return r;
  }
  const it = unpackIter(x);
  const out: any[] = [];
  for (let i = 0; i < n; i++) {
    const v = it.$next();
    if (v === DONE) raise(T.ValueError, `not enough values to unpack (expected ${n}, got ${i})`);
    out.push(v);
  }
  if (it.$next() !== DONE) tooMany(x, n);
  return out;
}
// `a, *b, c = x` -> [a, [b...], c]
export function unpackEx(x: any, before: number, after: number): any[] {
  let all: any[];
  if (Array.isArray(x)) {
    const c = (x as any).$cls;
    if (c === undefined || plainSubclassUnpackArr(c, (x as any).$t === true)) all = x.slice();
    else {
      const it = iter(x);
      all = [];
      for (let v = it.$next(); v !== DONE; v = it.$next()) all.push(v);
    }
  } else {
    const it = unpackIter(x);
    all = [];
    for (let v = it.$next(); v !== DONE; v = it.$next()) all.push(v);
  }
  if (all.length < before + after) raise(T.ValueError, `not enough values to unpack (expected at least ${before + after}, got ${all.length})`);
  return [...all.slice(0, before), all.slice(before, all.length - after), ...all.slice(all.length - after)];
}

// ------------------------------------------------------------------ sets

// A set is a dict whose values are all `true`.
// (a set's elements: a dict's keys, marked for the unhashable-element
// message, object.ts keyHash)
const elemDict = (): PyDict => {
  const d = new PyDict();
  (d as any).$elem = true;
  return d;
};
export class PySet {
  declare $cls: any;
  $d = elemDict();
  $frozen = false;
}
export function newSet(items?: any, frozen = false): PySet {
  const s = new PySet();
  s.$frozen = frozen;
  if (items !== undefined) forEach(items, (v) => dictSet(s.$d, v, true));
  return s;
}
export function setAdd(s: PySet, v: any) {
  dictSet(s.$d, v, true);
}
// (each stored member of `from` added to `into` with its stored hash, never hashed again, an equal member already in
// `into` kept, as CPython's set_merge)
// Containment, discard, and remove retry an unhashable mutable set as a frozenset, as CPython's set_contains and
// set_discard_key. Insertion still requires a hashable element.
export function setLookup(s: PySet, key: any, remove = false): boolean {
  let h: Hash | undefined;
  if (key instanceof PySet && !key.$frozen) {
    try {
      h = dictKeyHash(s.$d, key);
    } catch (e) {
      if (!isExc(e, T.TypeError)) throw e;
      const frozen = new PySet();
      frozen.$frozen = true;
      frozen.$d = key.$d;
      key = frozen;
    }
  }
  return remove ? dictDelete(s.$d, key, h) : dictGet(s.$d, key, h) !== undefined;
}

export function setMergeInto(into: PySet, from: PySet): void {
  const fd = from.$d, td = into.$d;
  if (fd.$buckets === null && td.$buckets === null) {
    const tm = td.$m, fo = fd.$orig;
    for (const k of fd.$m.keys()) {
      if (tm.has(k)) continue;
      tm.set(k, true);
      const o = fo?.get(k);
      if (o !== undefined) (td.$orig ??= new Map()).set(k, o);
      if (isNumericKey(k)) {
        td.$hasNum = true;
        td.$nidx = null;
      }
    }
    return;
  }
  for (const mk of [...fd.$m.keys()]) {
    if (mk !== null && typeof mk === "object") dictSet(td, mk.k, true, mk.h);
    else dictSet(td, dictKeyOf(fd, mk), true);
  }
}
export function setCopy(s: PySet, frozen = s.$frozen): PySet {
  const r = new PySet();
  r.$frozen = frozen;
  setMergeInto(r, s);
  return r;
}
// (the stored members of s, each with its stored hash where it has one: [key, hash | undefined])
export function setEntries(s: PySet): [any, Hash | undefined][] {
  const out: [any, Hash | undefined][] = [];
  for (const mk of s.$d.$m.keys()) out.push(mk !== null && typeof mk === "object" ? [mk.k, mk.h] : [dictKeyOf(s.$d, mk), undefined]);
  return out;
}
// (a's contents replaced by r's, a's own table object swapped in place, as CPython's set_swap_bodies: an iterator over
// a sees the change)
export function setReplace(a: PySet, r: PySet): void {
  // (the same members, the very same objects: the table kept, so an iterator over a goes on where it was, as over
  // CPython's swapped table of the same layout (an intersection with an equal set, |= set()); here a table's order
  // is its insertion order, which a rebuilt one would not keep)
  if (sameMembers(a, r)) return;
  const d = a.$d, n = r.$d;
  d.$m = n.$m;
  d.$orig = n.$orig;
  d.$buckets = n.$buckets;
  d.$nidx = n.$nidx;
  d.$hasNum = n.$hasNum;
}
export function setItems(s: PySet): any[] {
  const out: any[] = [];
  for (const k of s.$d.$m.keys()) out.push(dictKeyOf(s.$d, k));
  return out;
}
// Sets whose keys all normalize to JS primitives share one key space, so
// set algebra can work on the underlying Map keys directly.
const flat = (s: PySet) => s.$d.$buckets === null;

export function setSubset(a: PySet, b: PySet): boolean {
  if (a.$d.$m.size > b.$d.$m.size) return false;
  if (flat(a) && flat(b)) {
    const bm = b.$d.$m;
    for (const k of a.$d.$m.keys()) if (!bm.has(k)) return false;
    return true;
  }
  // (a's stored members with their stored hashes, never hashed again, as CPython's set_issubset)
  return setEntries(a).every(([k, h]) => dictGet(b.$d, k, h) !== undefined);
}

export function setOp(a: PySet, b: PySet, op: string): PySet {
  const r = new PySet();
  r.$frozen = a.$frozen;
  if (flat(a) && flat(b)) {
    const am = a.$d.$m, bm = b.$d.$m, rm = r.$d.$m;
    // Equal keys keep the version CPython keeps: union and difference take
    // a's, intersection takes the smaller (iterated) set's.
    const ao = a.$d.$orig, bo = b.$d.$orig;
    let ro: Map<any, any> | null = null;
    // (a numeric key marks the result, as dictSet does, so a key of another numeric type equal to it, 1+0j for 1,
    // still finds it)
    const add = (k: any, orig: Map<any, any> | null) => {
      rm.set(k, true);
      if (isNumericKey(k)) r.$d.$hasNum = true;
      const o = orig?.get(k);
      if (o !== undefined) (ro ??= new Map()).set(k, o);
    };
    if (op === "or") {
      for (const k of am.keys()) add(k, ao);
      for (const k of bm.keys()) if (!am.has(k)) add(k, bo);
    } else if (op === "and") {
      // (the second set iterated unless it is the larger, its member kept, as CPython's set_intersection)
      const bIter = bm.size <= am.size;
      const [x, y, xo] = bIter ? [bm, am, bo] : [am, bm, ao];
      for (const k of x.keys()) if (y.has(k)) add(k, xo);
    } else if (op === "sub") {
      for (const k of am.keys()) if (!bm.has(k)) add(k, ao);
    } else {
      for (const k of am.keys()) if (!bm.has(k)) add(k, ao);
      for (const k of bm.keys()) if (!am.has(k)) add(k, bo);
    }
    r.$d.$orig = ro;
    return r;
  }
  // (stored members with their stored hashes, never hashed again; which set is iterated, and so whose equal member is
  // kept and whose __eq__ is asked, as CPython's set_intersection, set_difference and set_symmetric_difference)
  const sizeA = a.$d.$m.size, sizeB = b.$d.$m.size;
  if (op === "or") {
    setMergeInto(r, a);
    setMergeInto(r, b);
  } else if (op === "and") {
    const [x, y] = sizeB <= sizeA ? [b, a] : [a, b];
    for (const [k, h] of setEntries(x)) if (dictGet(y.$d, k, h) !== undefined) dictSet(r.$d, k, true, h);
  } else if (op === "sub") {
    if (sizeA >> 2 > sizeB) {
      setMergeInto(r, a);
      for (const [k, h] of setEntries(b)) dictDelete(r.$d, k, h);
    } else for (const [k, h] of setEntries(a)) if (dictGet(b.$d, k, h) === undefined) dictSet(r.$d, k, true, h);
  } else if (op === "ixor") {
    // (set_symmetric_difference_update: b's members looked up among a's, a's stored member asked)
    setMergeInto(r, a);
    for (const [k, h] of setEntries(b)) if (!dictDelete(r.$d, k, h)) dictSet(r.$d, k, true, h);
  } else {
    // (set_symmetric_difference: a copy of b, then a's members looked up among b's, b's stored member asked)
    setMergeInto(r, b);
    for (const [k, h] of setEntries(a)) if (!dictDelete(r.$d, k, h)) dictSet(r.$d, k, true, h);
  }
  return r;
}
export function setInplace(a: PySet, b: PySet, op: string): PySet {
  setReplace(a, setOp(a, b, op === "xor" ? "ixor" : op));
  return a;
}

// ------------------------------------------------------------------ dict helpers

// A copy of a dict, as CPython 3.14's dict.copy (copy_lock_held). A compact
// dict, one whose keys are at least two thirds of its entries counting the
// deleted ones, has its table cloned: each entry keeps the hash stored with
// it, so no key's __hash__ or __eq__ runs again. Any other is rebuilt by
// inserting each key with its stored hash, in order (dict_dict_merge): no
// __hash__ runs, but colliding keys are compared with __eq__, so a key made
// equal to an earlier one since it was stored merges into it (the earlier
// key, the later value). Deleted entries are counted since the dict was
// made, cleared or copied compactly; CPython's resizes on growth, which also
// drop them, are not modelled.
export function dictCopy(d: PyDict): PyDict {
  const used = d.$m.size;
  if (d.$dead > 0 && d.$m.constructor === Map && used < Math.floor(((used + d.$dead) * 2) / 3)) {
    const r = new PyDict();
    for (const [k, v] of [...d.$m]) {
      if (k !== null && typeof k === "object") dictSet(r, k.k, v, k.h);
      else dictSet(r, dictKeyOf(d, k), v);
      if (d.$m.size !== used) raise(T.RuntimeError, "dict mutated during update");
    }
    return r;
  }
  const r = new PyDict();
  r.$dead = d.$dead;
  const m = r.$m;
  let buckets: Map<number, any[]> | null = null;
  for (const [k, v] of d.$m) {
    if (k !== null && typeof k === "object") {
      // (an object key's entry {k, h}: a new one, so that the two dicts'
      // buckets stay apart)
      const e = { k: k.k, h: k.h };
      buckets ??= new Map();
      const b = bucketOf(e.h);
      const list = buckets.get(b);
      if (list === undefined) buckets.set(b, [e]);
      else list.push(e);
      m.set(e, v);
    } else m.set(k, v);
  }
  r.$buckets = buckets;
  if (d.$orig !== null && d.$orig.size > 0) r.$orig = new Map(d.$orig);
  r.$hasNum = d.$hasNum;
  return r;
}
const NO_KEYS = {};
export function dictUpdate(d: PyDict, other: any, merge = false) {
  // (by its table only when its type keeps dict's __iter__, as CPython's dict_merge; a subclass with its own goes
  // through keys() and [])
  if (other instanceof PyDict && (typeOf(other) === T.dict || isOwnSlot(lookupType(typeOf(other), "__iter__"), lookupType(T.dict, "__iter__")))) {
    for (const [k, v] of other.$m) dictSet(d, dictKeyOf(other, k), v);
    return;
  }
  // (a dict subclass with its own __iter__: its keys() found as any attribute, an instance's own too, as CPython's
  // PyMapping_Keys calls it, every key taken first, then each looked up)
  // (one with no keys attribute at all, an AttributeError from looking it up included, is an iterable of pairs, as
  // dict_update_arg's PyObject_GetOptionalAttr and fallback; merging, as PyDict_Copy's dict_merge, keys() is required,
  // its lookup's error raised, as PyMapping_Keys)
  if (other instanceof PyDict) {
    const keysFn = merge ? getattr(other, "keys") : optionalAttr(other, "keys");
    if (keysFn !== NO_KEYS) {
      for (const k of toArray(callObj(keysFn, []))) dictSet(d, k, getitem(other, k));
      return;
    }
  } else {
    const keys = special(other, "keys");
    if (keys !== undefined) {
      // (every key taken first, as CPython's PyMapping_Keys, then each looked up)
      for (const k of toArray(keys(other))) dictSet(d, k, getitem(other, k));
      return;
    }
  }
  let i = 0;
  forEach(other, (item) => {
    const kv = toArray(item);
    if (kv.length !== 2) raise(T.ValueError, `dictionary update sequence element #${i} has length ${kv.length}; 2 is required`);
    dictSet(d, kv[0], kv[1]);
    i++;
  });
}

// ------------------------------------------------------------------ subscripting

export class PySlice {
  constructor(public start: any, public stop: any, public step: any) {}
}

export function index(x: any): number | bigint {
  if (typeof x === "number" && isInt(x)) return x;
  if (typeof x === "bigint") return x;
  if (typeof x === "boolean") return +x;
  // (an int subclass is its own value, its __index__ not called, as
  // CPython's PyNumber_Index; numpy's shims, no int subclasses there, are not)
  if (x instanceof PrimBox && typeOf(x).$mro.includes(T.int) && shimName(x, "int") === null) return x.$v;
  const notIndex = lookupType(typeOf(x), "_pyjs_not_an_index");
  const f = typeof notIndex === "string" ? undefined : special(x, "__index__");
  if (f !== undefined) return intResult("__index__", f(x));
  // (a NumPy scalar named as CPython names NumPy's C types, 'numpy.complex64', shimName)
  raise(T.TypeError, `'${typeof notIndex === "string" ? notIndex : (shimName(x, "index") ?? typeName(x))}' object cannot be interpreted as an integer`);
}

// A conversion hook's result, as CPython checks it: an int (for __index__
// and __int__) or a float (__float__); an instance of a strict subclass
// (bool among them) with a DeprecationWarning, as CPython 3.14's; anything
// else a TypeError
// (numpy's scalar types are shims here, Python subclasses of int and float;
// NumPy's are not, but for float64, a float subclass there too: a shim's
// result is refused, as CPython refuses NumPy's, and named as CPython names
// it, "numpy.int64")
// (Sage's RR, RDF and CC elements, Python float and complex subclasses
// here, are none in Sage: refused alike, named as Sage's types)
const SAGE_SHIMS: Record<string, string> = {
  "_sage_lang.RealNumber": "sage.rings.real_mpfr.RealNumber",
  "_sage_rdf.RealDoubleElement": "sage.rings.real_double.RealDoubleElement",
  "sage.rings.integer.Integer": "sage.rings.integer.Integer",
  "_sage_matrix.ComplexNumber": "sage.rings.complex_mpfr.ComplexNumber",
};
export function shimName(r: any, base: string): string | null {
  for (const c of typeOf(r).$mro) {
    const sage = SAGE_SHIMS[`${c.$module}.${c.$name}`];
    if (sage !== undefined) return c === typeOf(r) ? sage : typeName(r);
    if (c.$module !== "numpy") continue;
    if ((base === "float" && c.$name === "float64") || (base === "complex" && c.$name === "complex128")) return null;
    return c === typeOf(r) ? `numpy.${c.$name}` : typeName(r);
  }
  return null;
}
const resultTypeName = (r: any) => (typeOf(r).$module === "numpy" ? `numpy.${typeName(r)}` : typeName(r));
export function deprecationWarning(msg: string): void {
  // (stacklevel 1, as CPython's builtins' PyErr_WarnEx(..., 1): a builtin has no frame of its own, so the
  // warning belongs to the Python code that called it)
  callObj(getattr(hooks.importModule("warnings"), "warn"), [msg, T.DeprecationWarning, 1]);
}
export function deprecatedSubclass(what: string, r: any, base: string): void {
  deprecationWarning(`${what} returned non-${base} (type ${resultTypeName(r)}).  The ability to return an instance of a strict subclass of ${base} is deprecated, and may be removed in a future version of Python.`);
}
export function intResult(what: string, r: any): number | bigint {
  if ((typeof r === "number" && isInt(r)) || typeof r === "bigint") return r;
  if (typeof r === "boolean" || (r instanceof PrimBox && typeOf(r).$mro.includes(T.int) && shimName(r, "int") === null)) {
    deprecatedSubclass(what, r, "int");
    return typeof r === "boolean" ? +r : r.$v;
  }
  return raise(T.TypeError, `${what} returned non-int (type ${shimName(r, "int") ?? typeName(r)})`);
}
export function floatResult(x: any, r: any): number {
  if ((typeof r === "number" && !isInt(r)) || r instanceof FloatBox) return fv(r)!;
  if (r instanceof PrimBox && typeOf(r).$mro.includes(T.float) && shimName(r, "float") === null) {
    deprecatedSubclass(`${typeName(x)}.__float__`, r, "float");
    return fv(r)!;
  }
  return raise(T.TypeError, `${typeName(x)}.__float__ returned non-float (type ${shimName(r, "float") ?? typeName(r)})`);
}

// CPython's PySlice_GetIndicesEx: [start, step, count].
// slice.indices(len): CPython's PySlice_AdjustIndices.
// A slice index's value, as CPython checks one (_PyEval_SliceIndex,
// evaluate_slice_index): None is null; an object with __index__ (an int
// subclass by its own value) is that exact integer; anything else (a str, a
// float) is TypeError, before any conversion
export function sliceIndexExact(v: any): number | bigint | null {
  if (v === null || v === undefined) return null;
  const ok = isPyInt(v) || (v instanceof PrimBox && typeOf(v).$mro.includes(T.int) && shimName(v, "int") === null) || special(v, "__index__") !== undefined;
  if (!ok) raise(T.TypeError, "slice indices must be integers or None or have an __index__ method");
  return index(v);
}
// ...for a concrete container's bounds: clamped to +-sys.maxsize, as
// PyNumber_AsSsize_t(v, NULL) does, so always finite (dflt for None)
const SSIZE_MAX = 9223372036854775807n;
export function sliceIndex(v: any, dflt: number): number {
  const r = sliceIndexExact(v);
  if (r === null) return dflt;
  if (typeof r !== "bigint") return r;
  return Number(r > SSIZE_MAX ? SSIZE_MAX : r < -SSIZE_MAX ? -SSIZE_MAX : r);
}

// (a concrete container's slice: start, stop and step clamped, as
// PySlice_Unpack and PySlice_AdjustIndices do)
// (len: the sequence's length, or a function giving it, read after the slice's start, stop and step are converted,
// as CPython's PySlice_Unpack then PySlice_AdjustIndices: an __index__ that changes the sequence is seen)
export function sliceAdjust(s: PySlice, len: number | (() => number)): [number, number, number] {
  const step = s.step === null ? 1 : sliceIndex(s.step, 1);
  if (step === 0) raise(T.ValueError, "slice step cannot be zero");
  const rs = s.start === null ? null : sliceIndex(s.start, 0);
  const re = s.stop === null ? null : sliceIndex(s.stop, 0);
  const n0 = typeof len === "function" ? len() : len;
  const lo = step < 0 ? -1 : 0, hi = step < 0 ? n0 - 1 : n0;
  const fix = (n: number | null, dflt: number) => {
    if (n === null) return dflt;
    if (n < 0) return Math.max(n + n0, lo);
    return Math.min(n, hi);
  };
  return [fix(rs, step < 0 ? hi : lo), fix(re, step < 0 ? lo : hi), step];
}

// The exact (start, stop, step) of slice.indices(len) and of a range's
// slice, as CPython's _PySlice_GetLongIndices: arbitrary integers, never
// clamped to sys.maxsize
export function sliceLongIndices(s: PySlice, len: bigint): [bigint, bigint, bigint] {
  const st = sliceIndexExact(s.step);
  const step = st === null ? 1n : BigInt(st);
  if (step === 0n) raise(T.ValueError, "slice step cannot be zero");
  const lo = step < 0n ? -1n : 0n, hi = step < 0n ? len - 1n : len;
  const fix = (v: any, dflt: bigint) => {
    const r = sliceIndexExact(v);
    if (r === null) return dflt;
    let x = BigInt(r);
    if (x < 0n) {
      x += len;
      return x < lo ? lo : x;
    }
    return x > hi ? hi : x;
  };
  return [fix(s.start, step < 0n ? hi : lo), fix(s.stop, step < 0n ? lo : hi), step];
}

export function sliceIndices(s: PySlice, len: number | (() => number)): [number, number, number] {
  const [start, stop, step] = sliceAdjust(s, len);
  let n = 0;
  if (step > 0 ? start < stop : start > stop) n = Math.floor((stop - start - (step > 0 ? 1 : -1)) / step) + 1;
  return [start, step, n];
}

export function seqIndex(i: any, len: number, what: string): number {
  return seqIndexIn(seqIndexRaw(i, what), len, what);
}
// seqIndex in two steps: the index converted (a user __index__ called, once), then range-checked against a
// length read after it, as CPython's PyNumber_AsSsize_t and then the bounds check do
export function seqIndexIn(j: number, len: number, what: string): number {
  if (j < 0) j += len;
  if (j < 0 || j >= len) raise(T.IndexError, `${what} index out of range`);
  return j;
}
export function seqIndexRaw(i: any, what: string): number {
  let j: number;
  if (typeof i === "number" && isInt(i)) j = i;
  else if (typeof i === "boolean") j = +i;
  else if (typeof i === "bigint") j = hugeIndex(i, i, what);
  else if (i instanceof PrimBox && typeOf(i).$mro.includes(T.int) && shimName(i, "int") === null) {
    // (an int subclass: its own value, as O.index)
    const v = i.$v;
    j = typeof v === "bigint" ? hugeIndex(v, i, what) : v;
  } else {
    const f = special(i, "__index__");
    if (f === undefined) raise(T.TypeError, what === "string" ? `string indices must be integers, not '${typeName(i)}'` : `${what === "range object" ? "range" : what} indices must be integers or slices, not ${typeName(i)}`);
    const r = intResult("__index__", f(i));
    j = typeof r === "bigint" ? hugeIndex(r, i, what) : r;
  }
  return j;
}
// (an index past 2^53: out of any sequence's range; past a C ssize_t CPython's PyNumber_AsSsize_t refuses it first, by
// its type's name, but for a range's, which takes any int)
function hugeIndex(v: bigint, i: any, what: string): number {
  if ((v > 9223372036854775807n || v < -9223372036854775808n) && what !== "range object") raise(T.IndexError, `cannot fit '${typeName(i)}' into an index-sized integer`);
  return v < 0n ? -Infinity : Infinity;
}

function strGetitemPairs(o: string, p: SP.Pos, k: any): string {
  const len = o.length - p.n;
  if (!(k instanceof PySlice)) return SP.charAt(o, p, seqIndex(k, len, "string"));
  const [start, step, n] = sliceIndices(k, len);
  if (step === 1) return o.slice(SP.unitOf(p, start), SP.unitOf(p, start + n));
  let r = "";
  for (let i = 0, j = start; i < n; i++, j += step) r = SP.glue(r, SP.charAt(o, p, j));
  return r;
}
const LONE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/;
export function getitem(o: any, k: any): any {
  if (Array.isArray(o) && (o as any).$cls === undefined) {
    if (typeof k === "number" && k >= 0 && k < o.length && isInt(k)) return o[k];
    return arrGet(o, k);
  }
  if (o instanceof PyDict && o.$cls === T.dict) {
    const v = dictGet(o, k);
    if (v !== undefined) return v;
    throw markRaised(T.KeyError(k));
  }
  return getitemSlow(o, k);
}
// The Sage layer's own o[k], iter(x), a*b and ~a in a Python program that imports sage (object.ts sageLayer)
const plainSpecial = (o: any, name: string): any => (o !== null && typeof o === "object" && o.$cls !== undefined && o.$cls.$ctor !== null ? special(o, name)?.$plain : undefined);
export function getitemPlain(o: any, k: any): any {
  if (Array.isArray(o) && (o as any).$cls === undefined) return getitem(o, k);
  const f = plainSpecial(o, "__getitem__");
  return f === undefined ? getitem(o, k) : f(o, k);
}
export function iterPlain(x: any): any {
  if (Array.isArray(x) && (x as any).$cls === undefined) return iter(x);
  const f = plainSpecial(x, "__iter__");
  return f === undefined ? iter(x) : iter(f(x));
}
export function mulPlain(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return mul(a, b);
  const r = mul(a, b);
  return r instanceof PrimBox && (r as any).$cls === sageLayer.integer && plainSpecial(a, "__mul__") !== undefined ? (r as any).$v : r;
}
export function invertPlain(a: any): any {
  const f = plainSpecial(a, "__invert__");
  return f === undefined ? invert(a) : f(a);
}
export function arrGet(o: any[], k: any): any {
  {
    if (typeof k === "number" && k >= 0 && k < o.length && isInt(k)) return o[k];
    if (k instanceof PySlice) {
      const [start, step, n] = sliceIndices(k, () => o.length);
      const r = new Array(n);
      for (let i = 0, j = start; i < n; i++, j += step) r[i] = o[j];
      return (o as any).$t === true ? tuple(r) : r;
    }
    const what = (o as any).$t === true ? "tuple" : "list";
    return o[seqIndexIn(seqIndexRaw(k, what), o.length, what)];
  }
}
export function dictGetitem(o: PyDict, k: any): any {
  const v = dictGet(o, k);
  if (v !== undefined) return v;
  return dictMissing(o, k);
}
// complex.ts: a negative float to a fractional power is complex.
export const complexHooks: { pow: (x: number, y: number) => any } = { pow: () => raise(T.ValueError, "math domain error") };
export const arrayHooks: { cls: any; get: any; set: any } = { cls: null, get: null, set: null };

// The bytes of an object supporting the buffer protocol (bytes, bytearray,
// array.array, memoryview), or undefined.
export const bufferHooks: ((x: any) => Uint8Array | undefined)[] = [];
// The bytes of a bytes-like object as a view where it has one (a
// contiguous memoryview's, not a copy of them), else as bufferOf: for a
// reader that reads them once and keeps nothing (int()).  A hook's null:
// an object whose bytes have no such view (a non-contiguous or released
// memoryview), not bytes-like for this reader, never copied (CPython's
// int() refuses it too, the hardening review PR134-MEM-1).
export const bufferViewHooks: ((x: any) => Uint8Array | null | undefined)[] = [];
// The raw bytes of an ndarray in C order, a copy, for bytes(), bytearray()
// and bytearray.extend (numpy.ts; null until it is loaded): undefined, x is
// not an ndarray.  An ndarray is not bytes-like elsewhere in the runtime, so
// it is not in bufferHooks.  `simple`: only a C-contiguous one has them, as
// NumPy exports a simple buffer.
// (ofStr: np.str_'s own __buffer__)
export const ndarrayBytes: { of: ((x: any, simple: boolean) => Uint8Array | null | undefined) | null; ofStr: any } = { of: null, ofStr: null };
export function bufferViewOf(x: any): Uint8Array | undefined {
  for (const h of bufferViewHooks) {
    const r = h(x);
    if (r === null) return undefined;
    if (r !== undefined) return r;
  }
  return bufferOf(x);
}

export function bufferOf(x: any): Uint8Array | undefined {
  if (x instanceof PyBytes) return x.a.subarray(0, x.n);
  if (arrayHooks.cls !== null && x instanceof arrayHooks.cls) return x.bytes();
  for (const h of bufferHooks) {
    const r = h(x);
    if (r !== undefined) return r;
  }
  return undefined;
}

const NO_ATTR = {};
function getitemSlow(o: any, k: any): any {
  if (o !== null && typeof o === "object") {
    const c = o.$cls;
    // Instances of Python classes: straight to the (cached) __getitem__.
    if (c !== undefined && c.$ctor !== null && c.$jsBase === null) {
      const f = special(o, "__getitem__");
      if (f !== undefined) return f(o, k);
    }
  }
  if (arrayHooks.cls !== null && o instanceof arrayHooks.cls) return arrayHooks.get(o, k);
  if (Array.isArray(o) || o instanceof PyDict) {
    const f = special(o, "__getitem__");
    return f(o, k);
  }
  if (o instanceof PyBytes) {
    if (typeof k === "number" && k >= 0 && k < o.n && isInt(k)) return o.a[k];
    if (k instanceof PySlice) {
      const [start, step, n] = sliceIndices(k, () => o.n);
      // (the whole of an exact bytes: that object itself)
      if (step === 1 && n === o.n && typeOf(o) === T.bytes) return o;
      const r = new Uint8Array(n);
      for (let i = 0, j = start; i < n; i++, j += step) r[i] = o.a[j];
      return o instanceof PyByteArray ? new PyByteArray(r) : new PyBytes(r);
    }
    // (named "byte" in the TypeError, and by nothing in the IndexError, for a bytes; "bytearray" in both for one)
    const j = seqIndexRaw(k, o instanceof PyByteArray ? "bytearray" : "byte"), i = j < 0 ? j + o.n : j;
    return i >= 0 && i < o.n ? o.a[i] : raise(T.IndexError, o instanceof PyByteArray ? "bytearray index out of range" : "index out of range");
  }
  if (typeof o === "string") {
    // (positions are code points: a string with surrogate pairs converts)
    const p = SP.pairs(o);
    if (p !== null) return strGetitemPairs(o, p, k);
    if (k instanceof PySlice) {
      const [start, step, n] = sliceIndices(k, () => o.length);
      if (step === 1) return o.slice(start, start + n);
      let r = "";
      for (let i = 0, j = start; i < n; i++, j += step) r += o[j];
      // (o has no pairs, so a pair here is two lone surrogates joined: SP.glue)
      if (LONE_PAIR.test(r)) SP.refuseMerge();
      return r;
    }
    return o[seqIndex(k, o.length, "string")];
  }
  const f = special(o, "__getitem__");
  if (f !== undefined) return f(o, k);
  // (a class: its metaclass's __getitem__ first, then its own
  // __class_getitem__ as an attribute, bound as a classmethod is, as
  // CPython's PyObject_GetItem; one without either isn't generic: CPython's
  // TypeError, never the class itself)
  if (isType(o)) {
    // (type[X] itself, as CPython's special case: type has no __class_getitem__)
    if (o === T.type) return callObj(T.GenericAlias, [o, k]);
    // (an attribute lookup, the metaclass's __getattribute__ too; None or
    // none, not subscriptable)
    const cg = getattr(o, "__class_getitem__", NO_ATTR);
    if (cg !== NO_ATTR && cg !== null) return callObj(cg, [k]);
    raise(T.TypeError, `type '${o.$name}' is not subscriptable`);
  }
  raise(T.TypeError, `'${typeName(o)}' object is not subscriptable`);
}

function dictMissing(d: PyDict, k: any): any {
  const t = typeOf(d);
  if (t !== T.dict) {
    const m = typeDunder(t, "__missing__");
    if (m !== undefined) return m(d, k);
  }
  throw markRaised(T.KeyError(k));
}

// (a bytearray's item: an int, or an object with __index__)
export function byteValue(v: any): number {
  const n = Number(index(v));
  if (n < 0 || n > 255) raise(T.ValueError, "byte must be in range(0, 256)");
  return n;
}

function bytearraySetSlice(o: PyByteArray, k: PySlice, v: any) {
  // (otherwise bytearray(v), as CPython's: each item converted as the iteration yields it, so a bad item raises
  // before the iterator's later error)
  // (the slice itself first; read again, as CPython's, when v is made a bytearray of its own: anything but another one)
  let at = sliceIndices(k, () => o.n);
  const refuse = () => raise(T.TypeError, "can assign only bytes, buffers, or iterables of ints in range(0, 256)");
  if (ndarrayBytes.of?.(v, true) !== undefined) refuse(); // (NumPy's arrays are numbers here, and refused)
  if (typeof v === "string" || v instanceof StrLayout) refuse();
  let src: Uint8Array;
  const b = bytesHooks.take(v, true);
  if (b !== undefined) {
    src = b[0].slice();
    b[1]();
  } else {
    if (["__index__", "__int__", "__float__"].some((n) => special(v, n) !== undefined) || (v !== null && typeOf(v) === T.complex)) refuse();
    const it = iterOrNull(v) ?? raise(T.TypeError, `cannot convert '${typeName(v)}' object to bytearray`);
    const out: number[] = [];
    for (let x = it.$next(); x !== DONE; x = it.$next()) out.push(byteValue(x));
    src = Uint8Array.from(out);
  }
  if (v === o || !(v instanceof PyByteArray)) at = sliceIndices(k, () => o.n);
  const [start, step, n] = at;
  if (step === 1) {
    if (src.length === n) {
      // (the same length: in place, so a loop of small writes into a large buffer is linear)
      o.a.set(src, start);
      return;
    }
    checkResizable(o);
    if (start === o.n && o.n + src.length <= o.a.length) {
      // (at the end, where there is room: as extend)
      o.a.set(src, start);
      o.n += src.length;
      return;
    }
    // (at the end, room to grow into, as extend's: a loop of appends is linear)
    const m = o.n - n + src.length;
    const r = new Uint8Array(start + n === o.n && src.length > n ? Math.max(16, m * 2) : m);
    r.set(o.a.subarray(0, start), 0);
    r.set(src, start);
    r.set(o.a.subarray(start + n, o.n), start + src.length);
    o.a = r;
    o.n = m;
    return;
  }
  // (an extended slice given nothing is deleted)
  if (src.length === 0) return deleteBytes(o, start, step, n);
  if (src.length !== n) raise(T.ValueError, `attempt to assign bytes of size ${src.length} to extended slice of size ${n}`);
  const a = o.a;
  for (let i = 0, j = start; i < n; i++, j += step) a[j] = src[i];
}

export function arrSet(o: any[], k: any, v: any): void {
  if (typeof k === "number" && k >= 0 && k < o.length && isInt(k)) o[k] = v;
  else if (k instanceof PySlice) setSlice(o, k, v);
  else o[seqIndexIn(seqIndexRaw(k, "list"), o.length, "list assignment")] = v;
}

export function setitem(o: any, k: any, v: any): void {
  if (o !== null && typeof o === "object" && !Array.isArray(o)) {
    const c = o.$cls;
    if (c !== undefined && c.$ctor !== null && c.$jsBase === null) {
      const f = special(o, "__setitem__");
      if (f !== undefined) {
        f(o, k, v);
        return;
      }
    }
  }
  if (Array.isArray(o) && (o as any).$t !== true && (o as any).$cls === undefined) {
    if (typeof k === "number" && k >= 0 && k < o.length && isInt(k)) {
      o[k] = v;
      return;
    }
    if (k instanceof PySlice) return setSlice(o, k, v);
    o[seqIndexIn(seqIndexRaw(k, "list"), o.length, "list assignment")] = v;
    return;
  }
  if (o instanceof PyDict && o.$cls === T.dict) {
    dictSet(o, k, v);
    return;
  }
  if (arrayHooks.cls !== null && o instanceof arrayHooks.cls) return arrayHooks.set(o, k, v);
  if (o instanceof PyByteArray) {
    if (k instanceof PySlice) return bytearraySetSlice(o, k, v);
    // (the index's type, then the value, then the index's range, as CPython's)
    const j = seqIndexRaw(k, "bytearray"), b = byteValue(v);
    o.a[seqIndexIn(j, o.n, "bytearray")] = b;
    return;
  }
  const f = special(o, "__setitem__");
  if (f !== undefined) {
    f(o, k, v);
    return;
  }
  raise(T.TypeError, `'${typeName(o)}' object does not support item assignment`);
}

// (o[k] = v, in list_ass_subscript's order: the slice's step, start and stop converted, the new items collected, then
// the slice adjusted to o's length as it is now)
function setSlice(o: any[], k: PySlice, v: any) {
  const by = k.step === null ? null : sliceIndex(k.step, 1);
  if (by === 0) raise(T.ValueError, "slice step cannot be zero");
  const from = k.start === null ? null : sliceIndex(k.start, 0), to = k.stop === null ? null : sliceIndex(k.stop, 0);
  const items = sliceItems(o, v);
  const [start, step, n] = sliceIndices(new PySlice(from, to, by), o.length);
  if (step === 1) {
    if (items.length < 10000) o.splice(start, n, ...items);
    else {
      // (each argument of a JS call takes stack: 130,000 items were a RecursionError)
      const tail = o.slice(start + n);
      o.length = start;
      for (let i = 0; i < items.length; i++) o.push(items[i]);
      for (let i = 0; i < tail.length; i++) o.push(tail[i]);
    }
    return;
  }
  if (items.length !== n) raise(T.ValueError, `attempt to assign sequence of size ${items.length} to extended slice of size ${n}`);
  for (let i = 0, j = start; i < n; i++, j += step) o[j] = items[i];
}

// The new items of a slice of o, always a new array: o's own for o itself, whatever its __iter__; else as
// PySequence_Fast, whose iterator is asked its length hint before o changes
function sliceItems(o: any[], v: any): any[] {
  if (v === o) return o.slice();
  if (arrayByItems(v)) return toArray(v);
  let it: any;
  try {
    it = iter(v);
  } catch (e) {
    if (!isExc(e, T.TypeError)) throw e;
    raise(T.TypeError, "must assign iterable to extended slice");
  }
  // (the iterator's own object, itself iterated: its __iter__, then its length hint)
  return listItems(it instanceof ProtoIter ? it.o : it instanceof SlotIter ? it.it : it);
}

export function delitem(o: any, k: any): void {
  if (Array.isArray(o) && (o as any).$t !== true && (o as any).$cls === undefined) return arrDel(o, k);
  if (o instanceof PyDict && o.$cls === T.dict) {
    if (!dictDelete(o, k)) throw markRaised(T.KeyError(k));
    return;
  }
  if (o instanceof PyByteArray && (o as any).$cls === undefined) return bytearrayDel(o, k);
  const f = special(o, "__delitem__");
  if (f !== undefined) {
    f(o, k);
    return;
  }
  raise(T.TypeError, `'${typeName(o)}' object does not support item deletion`);
}
// (the n bytes of a slice deleted)
function deleteBytes(o: PyByteArray, start: number, step: number, n: number): void {
  // (an extended slice is refused under an export even when it is empty, as CPython's; a linear one only
  // when it deletes something)
  if (step !== 1) checkResizable(o);
  if (n === 0) return;
  checkResizable(o);
  const r = new Uint8Array(o.n - n);
  if (step === 1) {
    r.set(o.a.subarray(0, start), 0);
    r.set(o.a.subarray(start + n, o.n), start);
  } else {
    // (the kept bytes, in order: i is deleted when (i - start) / step is an integer q in [0, n), either sign
    // of step; no set of the deleted indices)
    for (let i = 0, j = 0; i < o.n; i++) {
      const d = i - start;
      const q = d / step;
      if (d % step === 0 && q >= 0 && q < n) continue;
      r[j++] = o.a[i];
    }
  }
  o.a = r;
  o.n = r.length;
}
// del b[k] of a bytearray, an index or a slice (CPython's bytearray_ass_subscript with no value): a deletion
// re-sizes, so an export of the buffer refuses it (BufferError); deleting nothing doesn't
export function bytearrayDel(o: PyByteArray, k: any): void {
  if (k instanceof PySlice) {
    // (each of the slice's parts a user __index__ that may re-size o: adjusted to o's length after them)
    const [start, step, n] = sliceIndices(k, () => o.n);
    return deleteBytes(o, start, step, n);
  }
  // (the index converted first, a user __index__ that may re-size o; then checked against o's length now)
  const i = seqIndexIn(seqIndexRaw(k, "bytearray"), o.n, "bytearray");
  checkResizable(o);
  const r = new Uint8Array(o.n - 1);
  r.set(o.a.subarray(0, i), 0);
  r.set(o.a.subarray(i + 1, o.n), i);
  o.a = r;
  o.n = r.length;
}
export function arrDel(o: any[], k: any): void {
  {
    if (k instanceof PySlice) {
      const [start, step, n] = sliceIndices(k, () => o.length);
      if (step === 1) o.splice(start, n);
      else if (n > 0) {
        // (the items kept move down in place, from the first one deleted on)
        const first = step > 0 ? start : start + (n - 1) * step, by = Math.abs(step);
        let j = first;
        for (let i = first; i < o.length; i++) {
          const d = i - first;
          if (d % by !== 0 || d / by >= n) o[j++] = o[i];
        }
        o.length = j;
      }
      return;
    }
    o.splice(seqIndexIn(seqIndexRaw(k, "list"), o.length, "list assignment"), 1);
    return;
  }
}

// `str % args`, filled in by format.ts.
export const strFormatOpHook: { f: (s: string, args: any) => string } = { f: () => "" };

// (an attribute or NO_KEYS where looking it up raises AttributeError, as PyObject_GetOptionalAttr: a property's or
// __getattribute__'s AttributeError too)
function optionalAttr(o: any, name: string): any {
  try {
    return getattr(o, name);
  } catch (e) {
    if (e !== null && typeof e === "object" && isinstance(e, T.AttributeError)) return NO_KEYS;
    throw e;
  }
}

// (r's members the very objects of a's, as many: a set op that changed nothing)
function sameMembers(a: PySet, r: PySet): boolean {
  const am = a.$d.$m, rm = r.$d.$m;
  if (am.size !== rm.size) return false;
  const mine = new Set<any>();
  for (const mk of am.keys()) mine.add(dictKeyOf(a.$d, mk));
  for (const mk of rm.keys()) if (!mine.has(dictKeyOf(r.$d, mk))) return false;
  return true;
}
