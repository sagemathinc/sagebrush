// Sage's Integer as a native type of the runtime (design/integer.md, M1b
// phase 2, option (a)).
//
// An Integer is a ZZBox: a boxed int (`$v`, a safe JS number or a bigint, as
// an int's own value) whose Python type, `Integer`, is a subclass of int
// (isinstance(x, int) is True; type(x) is int is False).  Its arithmetic is
// closed (Integer op Integer, int or bool is an Integer), `/` and negative
// powers go to Rational through one hook, and its hash, repr, str, format,
// json, comparisons and conversions are int's.
//
// Two ways in:
// - the type's own dunders (below), which Python-mode code reaches through
//   the shared operators' slow paths (ops.ts, unchanged): an Integer is an
//   int subclass instance there, as any other;
// - the Sage-mode operator functions (zadd, zsub, ..., below), which only
//   code compiled in Sage mode calls (src/emit.ts).  Each tests two plain
//   numbers first, exactly as the shared operator does, then two Integers,
//   then the rest.  Python-mode code never calls them, so plain ints keep the
//   shared operators as they are, by construction.
//
// The fast paths test `instanceof ZZBox`, which is the exact class: a Python
// subclass of Integer gets a box of its own (`$jsBase`, an IntLayout class),
// not a ZZBox, so its own dunders always run.
//
// Hooks for the Sage layer (`_sbinteger.set_hook`, documented there): the
// rational division, rounding with digits, and other parents' operands.

import { T, PyType, FloatBox, NotImplemented, PrimBox, PyDict, ZZBox, objectType, constructPlain, isinstance, tuple, raise, builtin, getattr, callObj, typeOf, unbox, hasInstanceDict, bindArgs, sig, dictGet } from "./object";
import * as O from "./ops";
import { method, allocator } from "./types";
import { newBuiltinModule, importModule, sysModules } from "./modules";

const isInt = Number.isInteger;
const isSafe = Number.isSafeInteger;
const normBig = O.normBig;

// ------------------------------------------------------------------ the box

// (object.ts defines the box, so that ops.ts's slow paths know it too)
export { ZZBox };
// (a local binding: an import is a property of the exports object, read at
// each use, so instanceof could not fold the prototype check)
const ZB = ZZBox;

/** An Integer of the int value v (a normalized number or bigint). */
export const zz = (v: number | bigint): ZZBox => new ZB(v);
/** A Sage-mode integer literal's constant (src/emit.ts hoists one per literal). */
export const zzc = (v: number | bigint): ZZBox => new ZB(typeof v === "bigint" ? normBig(v) : v);
export const isZZ = (x: any): x is ZZBox => x instanceof ZB;

// ------------------------------------------------------------------ the type

// Integer(n) for an int n is that Integer, without the generic construction
// (its __new__ then __init__): 70 ns a call, Sage code's ZZ(i) in a loop.  So
// long as the type's __new__ is its own (the Sage layer may replace it with
// extend_type, which changes the type's version: checked again then).
let fastVer = -1;
function integerCall(x?: any): any {
  if (arguments.length === 1 && (Integer.$ver === fastVer || ownNew())) {
    const v = cv(x);
    if (v !== undefined) return new ZB(v);
  }
  return constructPlain(Integer, Array.prototype.slice.call(arguments));
}
function ownNew(): boolean {
  if ((Integer.$dict.get("__new__") as any)?.$allocator !== Integer) return false;
  fastVer = Integer.$ver;
  return true;
}
export const Integer: PyType = objectType("Integer", [T.int], new Map(), "sage.rings.integer", integerCall);
Integer.$ctor = ZZBox as any;
// (Integer's subclasses keep the IntLayout box objectType made: not ZZBoxes)
Object.defineProperty(ZZBox.prototype, "$cls", { value: Integer, writable: true, configurable: true });
// (no instance __dict__, as Sage's: a Cython type)
(Integer as any).$noDict = true;
// (its name in messages, as CPython names an extension type: 'sage.rings.integer.Integer' object is not iterable)
(Integer as any).$tpName = "sage.rings.integer.Integer";

// Sage mode's integer literals as Integers (src/frontend.ts; src/compile.ts
// asks R.sageIntegerLiterals() for each compile): OFF in this build, until the
// Sage layer's part (M1b-1: Integer's methods and conversions, the library's
// exact int checks, the boundary of section 3) turns it on with
// SAGE_INTEGER_DEFAULT.  Sage mode's operators are Integer-first either way;
// with the literals off they only ever see Python's ints, as before.
// SAGEBRUSH_SAGE_INTEGER=1 (or 0) in the environment sets it for a process;
// _sbinteger.literals(flag) for the code compiled after.
const SAGE_INTEGER_DEFAULT = false;
// (the environment read at the first Sage-mode compile, not at load: a
// sandboxed runtime may refuse it, and then the default stands)
let LITERALS: boolean | undefined;
export function sageIntegerLiterals(): boolean {
  if (LITERALS === undefined) {
    let e: string | undefined;
    try {
      e = typeof process !== "undefined" ? process.env?.SAGEBRUSH_SAGE_INTEGER : undefined;
    } catch {
      e = undefined;
    }
    LITERALS = e === "1" ? true : e === "0" ? false : SAGE_INTEGER_DEFAULT;
  }
  return LITERALS;
}

// The hooks, set from Python by the Sage layer (_sbinteger.set_hook).
const H: { truediv: any; round: any; coerce: any; convert: any; compare: any } = { truediv: null, round: null, coerce: null, convert: null, compare: null };
// Plain ints in Sage-mode operators: false, today's rule (int / int is a
// Rational there, as int op Integer); true, Python's (int / int a float, int
// ** -1 a float, ~int a bitwise not).  The Sage layer turns it on with M1b-1.
let PY_INTS = false;

let intdiv: any = null;
// (the shared operators' slow paths divide an Integer through it too: ops.ts)
O.zzHooks.rational = (a: any, b: any) => rational(a, b);
/** a / b for int values a and b: a Rational, through the truediv hook (by
 * default sage_all._intdiv, Sage mode's division of two ints until now). */
function rational(a: any, b: any): any {
  const f = H.truediv ?? (intdiv ??= getattr(importModule("sage_all"), "_intdiv"));
  return callObj(f, [a, b]);
}

// An int-like operand's value: an int, a bool, an Integer, or an instance of
// another int subclass (NumPy's integers too: int-like to Integer's own
// operators, design/integer.md section 2); undefined otherwise.
function iv(x: any): number | bigint | undefined {
  switch (typeof x) {
    case "number":
      return isInt(x) ? x : undefined;
    case "bigint":
      return x;
    case "boolean":
      return +x;
    case "object":
      if (x instanceof PrimBox && isinstance(x, T.int)) {
        const v = x.$v;
        return typeof v === "boolean" ? +v : v;
      }
  }
  return undefined;
}
// Integer(x)'s own fast path: an int, a bool or an Integer, as itself;
// anything else, another int subclass's instance too (NumPy's bool_ and
// integers, which are int subclasses here), through the convert hook,
// sage_all._int_value: Integer(np.bool_(True)) is Sage's TypeError, as
// there, and Integer(np.int64(5)) is 5 by the hook
function cv(x: any): number | bigint | undefined {
  switch (typeof x) {
    case "number":
      return isInt(x) ? x : undefined;
    case "bigint":
      return x;
    case "boolean":
      return +x;
    case "object":
      return x instanceof ZB ? x.$v : undefined;
  }
  return undefined;
}
// (a float itself, not a float subclass's instance (a FloatLayout box): NumPy's float64 answers for itself)
const exactFloat = (x: any): boolean => (typeof x === "number" && !isInt(x)) || x instanceof FloatBox;
// An Integer's value as a float: infinity past a double's range, not
// OverflowError (Integer owns this conversion, design/integer.md section 2).
const asFloat = (v: number | bigint): any => O.mkfloat(Number(v));

// Another parent's operand: the coerce hook's answer, else NotImplemented
// (the other operand's reflected method then runs, as for any int subclass).
function other(op: string, a: any, b: any, reflected: boolean): any {
  if (H.coerce === null) return NotImplemented;
  return callObj(H.coerce, [op, a, b, reflected]);
}

{
  const bin = (name: string, f: (x: any, y: any) => any) => {
    method(Integer, `__${name}__`, (a: any, b: any) => {
      const y = iv(b);
      return y === undefined ? other(name, a, b, false) : zz(f(unbox(a), y));
    });
    method(Integer, `__r${name}__`, (a: any, b: any) => {
      const y = iv(b);
      return y === undefined ? other(name, a, b, true) : zz(f(y, unbox(a)));
    });
  };
  bin("add", O.add);
  bin("sub", O.sub);
  bin("mul", O.mul);
  bin("floordiv", O.floordiv);
  bin("mod", O.mod);
  bin("lshift", O.lshift);
  bin("rshift", O.rshift);
  bin("and", O.and);
  bin("or", O.or);
  bin("xor", O.xor);
  method(Integer, "__divmod__", (a: any, b: any) => {
    const y = iv(b);
    if (y === undefined) return other("divmod", a, b, false);
    const x = unbox(a);
    return tuple([zz(O.floordiv(x, y)), zz(O.mod(x, y))]);
  });
  method(Integer, "__rdivmod__", (a: any, b: any) => {
    const y = iv(b);
    if (y === undefined) return other("divmod", a, b, true);
    const x = unbox(a);
    return tuple([zz(O.floordiv(y, x)), zz(O.mod(y, x))]);
  });
  // `/`: a Rational (the hook) with an int-like operand; with a float, the
  // quotient of floats, the Integer converted as Integer converts itself
  method(Integer, "__truediv__", (a: any, b: any) => {
    const y = iv(b);
    if (y !== undefined) return rational(unbox(a), y);
    if (exactFloat(b)) return O.truediv(asFloat(unbox(a)), b);
    return other("truediv", a, b, false);
  });
  method(Integer, "__rtruediv__", (a: any, b: any) => {
    const y = iv(b);
    if (y !== undefined) return rational(y, unbox(a));
    if (exactFloat(b)) return O.truediv(b, asFloat(unbox(a)));
    return other("truediv", a, b, true);
  });
  // `**`: an Integer, a Rational for a negative exponent.  (No __rpow__: an
  // int on the left keeps Python's power, int(2)**Integer(-1) is 0.5.)
  method(Integer, "__pow__", (a: any, b: any, m: any = null) => {
    const y = iv(b);
    if (y === undefined) return m === null ? other("pow", a, b, false) : NotImplemented;
    const x = unbox(a);
    if (m !== null) {
      const z = iv(m);
      return z === undefined ? NotImplemented : zz(O.pow(x, y, z));
    }
    return y < 0 ? rational(1, O.pow(x, O.neg(y))) : zz(O.pow(x, y));
  });
  method(Integer, "__neg__", (a: any) => zz(O.neg(unbox(a))));
  method(Integer, "__pos__", (a: any) => (a instanceof ZB ? a : zz(unbox(a))));
  method(Integer, "__abs__", (a: any) => zz(O.abs(unbox(a))));
  // ~n is the inverse, a Rational (Sage's), not int's bitwise not
  method(Integer, "__invert__", (a: any) => rational(1, unbox(a)));
  method(Integer, "__float__", (a: any) => asFloat(unbox(a)));
  for (const name of ["__trunc__", "__floor__", "__ceil__"]) method(Integer, name, (a: any) => (a instanceof ZB ? a : zz(unbox(a))));
  // round(n) is n; round(n, d) Sage's (the round hook), else int's, as an Integer
  method(Integer, "__round__", (a: any, nd: any = null) => {
    if (nd === null) return a instanceof ZB ? a : zz(unbox(a));
    if (H.round !== null) return callObj(H.round, [a, nd]);
    return zz(unbox(T.int.$dict.get("__round__")(unbox(a), nd)));
  });
  // pickle: as Sage pickles an Integer, sage.rings.integer.make_integer of its
  // digits in base 32 (the same bytes as Sage's pickle, loaded by either), when
  // Sage's module paths are there (_sage_shim, which sage_all installs); else
  // _sbinteger._make_integer of the int.  A subclass's instance as CPython
  // pickles an int subclass's (copyreg.__newobj__).
  method(Integer, "__reduce__", (a: any) => {
    if (a instanceof ZB) return sagePaths() ? tuple([makeInteger, tuple([base32(a.$v)])]) : tuple([makeIntegerPlain, tuple([a.$v])]);
    const state = hasInstanceDict(a) ? getattr(a, "__dict__") : null;
    return tuple([getattr(importModule("copyreg"), "__newobj__"), tuple([typeOf(a), unbox(a)]), state]);
  });
  // Integer(x, base=0): an int's value as it is; anything else (a string, a
  // Rational, a real number, None) as Sage converts it: the convert hook, by
  // default sage_all._int_value
  allocator(
    Integer,
    (cls: any, x: any = 0, base: any = undefined) => newInteger(cls, x, base),
    (pos: any[], names: string[], values: any[]) => newInteger(pos[0], ...(bindArgs("Integer", sig(["x", "base"]), pos.slice(1), names, values) as [any, any])),
  );
}

let intValue: any = null;
function newInteger(cls: any, x: any = 0, base: any = undefined): any {
  let v = base === undefined ? cv(x) : undefined;
  if (v === undefined) {
    const f = H.convert ?? (intValue ??= getattr(importModule("sage_all"), "_int_value"));
    v = iv(callObj(f, base === undefined ? [x] : [x, base]));
    if (v === undefined) raise(T.TypeError, "the convert hook must return an int");
  }
  if (cls === Integer) return new ZB(v);
  const o = new cls.$ctor();
  o.$v = v;
  return o;
}

const base32 = (v: number | bigint): string => v.toString(32);
// (the shim of Sage's module paths installed: lib/_sage_shim.py, which gives sage.rings.integer.make_integer)
function sagePaths(): boolean {
  const shim = dictGet(sysModules, "_sage_shim");
  return shim !== null && shim !== undefined && O.truth(getattr(shim, "_INSTALLED"));
}

// Sage's sage.rings.integer.make_integer(s): the Integer of the digits s in
// base 32, as Sage's pickles have it (an int too)
function makeInteger(s: any): any {
  if (typeof s === "string") return zz(O.normBig(intDigits32(s)));
  const x = iv(s);
  if (x === undefined) raise(T.TypeError, `make_integer() argument must be a str, not '${typeOf(s).$name}'`);
  return zz(x!);
}
function intDigits32(s: string): bigint {
  const neg = s.startsWith("-");
  const t = neg ? s.slice(1) : s;
  if (!/^[0-9a-v]+$/i.test(t)) raise(T.ValueError, `invalid literal for make_integer: '${s}'`);
  let r = 0n;
  for (const c of t.toLowerCase()) r = r * 32n + BigInt(parseInt(c, 32));
  return neg ? -r : r;
}
builtin(makeInteger, "make_integer");
(makeInteger as any).__module__ = "sage.rings.integer";
const makeIntegerPlain = (v: any): any => makeInteger(v);
builtin(makeIntegerPlain, "_make_integer");
(makeIntegerPlain as any).__module__ = "_sbinteger";

newBuiltinModule("_sbinteger", (m) => {
  m.__doc__ = "Sage's Integer as a native type of the runtime (design/integer.md, M1b phase 2).";
  m.Integer = Integer;
  // (sage.rings.integer's make_integer: lib/_sage_shim.py gives this one; _make_integer, the pickles' without it)
  m.make_integer = makeInteger;
  m._make_integer = makeIntegerPlain;
  // set_hook(name, f), f None to clear:
  //   "truediv": f(a, b), a and b ints, gives a / b (a Rational) for Integer / Integer, int, bool (either side),
  //              Integer ** negative and ~Integer; by default sage_all._intdiv.
  //   "round":   f(n, ndigits) gives round(n, ndigits) for an Integer n; by default int's, as an Integer.
  //   "coerce":  f(op, a, b, reflected) gives a op b for an Integer a and an operand b that is neither an int
  //              (nor bool, nor int subclass) nor, for / only, a float: op is the dunder's name without
  //              underscores ("add", "truediv", ...), reflected True for b op a.  NotImplemented (or no hook)
  //              lets b's own method answer, as today.
  //   "compare": f(op, a, b) gives a op b, op "__lt__", "__le__", "__gt__", "__ge__", "__eq__" or "__ne__", for a
  //              Sage-mode comparison of an Integer (either side) with an operand that is neither int-like nor a
  //              float or a Fraction (Rational) (a p-adic, as Sage orders them); NotImplemented, or no hook, leaves it
  //              to the operands' own methods, as today.
  //   "convert": f(x) or f(x, base) gives the int value of Integer(x) or Integer(x, base) for an x that is not an
  //              int (a string, a Rational, a real number, None), as Sage converts it; by default
  //              sage_all._int_value.
  const setHook = (name: any, f: any) => {
    if (typeof name !== "string" || !Object.hasOwn(H, name)) raise(T.ValueError, `unknown Integer hook: ${String(name)}`);
    (H as any)[name] = f;
    return null;
  };
  builtin(setHook, "set_hook");
  m.set_hook = setHook;
  const getHook = (name: any) => {
    if (typeof name !== "string" || !Object.hasOwn(H, name)) raise(T.ValueError, `unknown Integer hook: ${String(name)}`);
    return (H as any)[name];
  };
  builtin(getHook, "get_hook");
  m.get_hook = getHook;
  // python_ints(flag): plain ints in Sage-mode operators get Python's semantics (int / int a float); returns the
  // previous setting.  python_ints() only reads it.
  const pyInts = (flag: any = undefined) => {
    const was = PY_INTS;
    if (flag !== undefined) PY_INTS = O.truth(flag);
    return was;
  };
  builtin(pyInts, "python_ints");
  m.python_ints = pyInts;
  // literals(flag): Sage mode's integer literals are Integers in the code compiled after (else Python's ints);
  // returns the previous setting.  literals() only reads it.
  const literals = (flag: any = undefined) => {
    const was = sageIntegerLiterals();
    if (flag !== undefined) LITERALS = O.truth(flag);
    return was;
  };
  builtin(literals, "literals");
  m.literals = literals;
});

// ------------------------------------------------------------------ Sage-mode operators
//
// Each: two plain numbers first, exactly as the shared operator's fast path;
// then two Integers with safe values; then *Slow: an Integer and an int-like
// operand (an int, a bool, an Integer; an Integer result), an Integer and a
// float, plain ints by Sage mode's rule, else the shared operator (an int
// subclass's, a Rational's, a polynomial's ... dunders, unchanged).

// A plain int-like operand's value (an int, a bool or an exact Integer), else undefined.
function pv(x: any): number | bigint | undefined {
  switch (typeof x) {
    case "number":
      return isInt(x) ? x : undefined;
    case "bigint":
      return x;
    case "boolean":
      return +x;
    case "object":
      return x instanceof ZB ? x.$v : undefined;
  }
  return undefined;
}
// A float operand (a JS non-integer number, or an exact FloatBox) beside an Integer with a safe value: the plain
// operator on the value is the same operation (int op float), without the dunder dispatch.
const floatWith = (z: ZZBox, f: any): boolean => typeof z.$v === "number" && exactFloat(f);

export function zadd(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") {
    const r = a + b;
    if (isInt(a) && isInt(b)) return isSafe(r) ? r : normBig(BigInt(a) + BigInt(b));
    return isInt(r) ? new FloatBox(r) : r;
  }
  if (a instanceof ZB && b instanceof ZB) {
    const x = a.$v, y = b.$v;
    if (typeof x === "number" && typeof y === "number") {
      const r = x + y;
      if (isSafe(r)) return new ZB(r);
    }
  }
  return zaddSlow(a, b);
}
function zaddSlow(a: any, b: any): any {
  // (an Integer and a Python int, both safe: Sage code's s += i over range())
  if (a instanceof ZB) {
    const x = a.$v;
    if (typeof b === "number" && typeof x === "number" && isInt(b)) {
      const r = x + b;
      if (isSafe(r)) return new ZB(r);
    }
  } else if (b instanceof ZB) {
    const y = b.$v;
    if (typeof a === "number" && typeof y === "number" && isInt(a)) {
      const r = a + y;
      if (isSafe(r)) return new ZB(r);
    }
  }
  if (a instanceof ZB) {
    const y = pv(b);
    if (y !== undefined) return zz(O.add(a.$v, y));
    if (floatWith(a, b)) return O.add(a.$v, b);
  } else if (b instanceof ZB) {
    const x = pv(a);
    if (x !== undefined) return zz(O.add(x, b.$v));
    if (floatWith(b, a)) return O.add(a, b.$v);
  }
  return O.add(a, b);
}

export function zsub(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") {
    const r = a - b;
    if (isInt(a) && isInt(b)) return isSafe(r) ? r : normBig(BigInt(a) - BigInt(b));
    return isInt(r) ? new FloatBox(r) : r;
  }
  if (a instanceof ZB && b instanceof ZB) {
    const x = a.$v, y = b.$v;
    if (typeof x === "number" && typeof y === "number") {
      const r = x - y;
      if (isSafe(r)) return new ZB(r);
    }
  }
  return zsubSlow(a, b);
}
function zsubSlow(a: any, b: any): any {
  // (an Integer and a Python int, both safe: Sage code's s -= i over range())
  if (a instanceof ZB) {
    const x = a.$v;
    if (typeof b === "number" && typeof x === "number" && isInt(b)) {
      const r = x - b;
      if (isSafe(r)) return new ZB(r);
    }
  } else if (b instanceof ZB) {
    const y = b.$v;
    if (typeof a === "number" && typeof y === "number" && isInt(a)) {
      const r = a - y;
      if (isSafe(r)) return new ZB(r);
    }
  }
  if (a instanceof ZB) {
    const y = pv(b);
    if (y !== undefined) return zz(O.sub(a.$v, y));
    if (floatWith(a, b)) return O.sub(a.$v, b);
  } else if (b instanceof ZB) {
    const x = pv(a);
    if (x !== undefined) return zz(O.sub(x, b.$v));
    if (floatWith(b, a)) return O.sub(a, b.$v);
  }
  return O.sub(a, b);
}

export function zmul(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") {
    const r = a * b;
    if (isInt(a) && isInt(b)) return isSafe(r) ? r + 0 : normBig(BigInt(a) * BigInt(b));
    return isInt(r) ? new FloatBox(r) : r;
  }
  if (a instanceof ZB && b instanceof ZB) {
    const x = a.$v, y = b.$v;
    if (typeof x === "number" && typeof y === "number") {
      const r = x * y;
      if (isSafe(r)) return new ZB(r + 0);
    }
  }
  return zmulSlow(a, b);
}
function zmulSlow(a: any, b: any): any {
  // (an Integer and a Python int, both safe: Sage code's s *= i over range())
  if (a instanceof ZB) {
    const x = a.$v;
    if (typeof b === "number" && typeof x === "number" && isInt(b)) {
      const r = x * b;
      if (isSafe(r)) return new ZB(r + 0);
    }
  } else if (b instanceof ZB) {
    const y = b.$v;
    if (typeof a === "number" && typeof y === "number" && isInt(a)) {
      const r = a * y;
      if (isSafe(r)) return new ZB(r + 0);
    }
  }
  if (a instanceof ZB) {
    const y = pv(b);
    if (y !== undefined) return zz(O.mul(a.$v, y));
    if (floatWith(a, b)) return O.mul(a.$v, b);
  } else if (b instanceof ZB) {
    const x = pv(a);
    if (x !== undefined) return zz(O.mul(x, b.$v));
    if (floatWith(b, a)) return O.mul(a, b.$v);
  }
  return O.mul(a, b);
}

// (as the shared floordiv and mod: outside int32 a float quotient corrected by one)
const TWO53 = 9007199254740992;
function floorQuot(a: number, b: number): number {
  let q = Math.floor(a / b);
  const r = a - q * b;
  if (b > 0 ? r < 0 : r > 0) q -= 1;
  else if (b > 0 ? r >= b : r <= b) q += 1;
  return q;
}

export function zfloordiv(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b !== 0) {
    if (Math.abs(a) + Math.abs(b) < TWO53) return floorQuot(a, b) + 0;
    const r = a % b;
    const q = (a - r) / b;
    return (r !== 0 && r < 0 !== b < 0 ? q - 1 : q) + 0;
  }
  if (a instanceof ZB && b instanceof ZB) {
    const x = a.$v, y = b.$v;
    if (typeof x === "number" && typeof y === "number" && y !== 0 && Math.abs(x) + Math.abs(y) < TWO53) return new ZB(floorQuot(x, y) + 0);
  }
  return zfloordivSlow(a, b);
}
function zfloordivSlow(a: any, b: any): any {
  if (a instanceof ZB) {
    const y = pv(b);
    if (y !== undefined) return zz(O.floordiv(a.$v, y));
    if (floatWith(a, b)) return O.floordiv(a.$v, b);
  } else if (b instanceof ZB) {
    const x = pv(a);
    if (x !== undefined) return zz(O.floordiv(x, b.$v));
    if (floatWith(b, a)) return O.floordiv(a, b.$v);
  }
  return O.floordiv(a, b);
}

export function zmod(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b !== 0) {
    if ((a | 0) === a && (b | 0) === b) {
      const r = a % b;
      return (r !== 0 && r < 0 !== b < 0 ? r + b : r) + 0;
    }
    return O.mod(a, b);
  }
  if (a instanceof ZB && b instanceof ZB) {
    const x = a.$v, y = b.$v;
    if (typeof x === "number" && typeof y === "number" && y !== 0 && (x | 0) === x && (y | 0) === y) {
      const r = x % y;
      return new ZB((r !== 0 && r < 0 !== y < 0 ? r + y : r) + 0);
    }
  }
  return zmodSlow(a, b);
}
function zmodSlow(a: any, b: any): any {
  if (a instanceof ZB) {
    const y = pv(b);
    if (y !== undefined) return zz(O.mod(a.$v, y));
    if (floatWith(a, b)) return O.mod(a.$v, b);
  } else if (b instanceof ZB) {
    const x = pv(a);
    if (x !== undefined) return zz(O.mod(x, b.$v));
    if (floatWith(b, a)) return O.mod(a, b.$v);
  }
  return O.mod(a, b);
}

// `**` (Sage's `^` too).  An Integer base: an Integer, a Rational for a
// negative exponent.  Plain ints: Sage mode's rule until now (a negative
// exponent a Rational) or, under python_ints, Python's; an int base with an
// Integer exponent likewise.
export function zpow(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b >= 0) {
    const r = Math.pow(a, b);
    if (isSafe(r)) return r + 0;
    return normBig(BigInt(a) ** BigInt(b));
  }
  if (a instanceof ZB && b instanceof ZB) {
    const x = a.$v, y = b.$v;
    if (typeof x === "number" && typeof y === "number" && y >= 0) {
      const r = Math.pow(x, y);
      if (isSafe(r)) return new ZB(r + 0);
    }
  }
  return zpowSlow(a, b);
}
function zpowSlow(a: any, b: any): any {
  // (a Python int to an Integer power, both safe: Sage code's i^2 over range(): Python's int, as int ** int)
  if (typeof a === "number" && b instanceof ZB) {
    const y = b.$v;
    if (typeof y === "number" && y >= 0 && isInt(a)) {
      const r = Math.pow(a, y);
      if (isSafe(r)) return r + 0;
    }
  }
  if (a instanceof ZB) {
    const y = pv(b);
    if (y !== undefined) return y < 0 ? rational(1, O.pow(a.$v, O.neg(y))) : zz(O.pow(a.$v, y));
    if (floatWith(a, b)) return O.pow(a.$v, b);
    return O.pow(a, b);
  }
  const x = pv(a), y = pv(b);
  if (x !== undefined && y !== undefined) {
    // (an int base, an int or Integer exponent: an int, or by Sage mode's rule a Rational for a negative one)
    if (!PY_INTS && y < 0) return rational(1, O.pow(x, O.neg(y)));
    return O.pow(x, y);
  }
  if (b instanceof ZB && floatWith(b, a)) return O.pow(a, b.$v);
  return O.pow(a, b);
}

// `/` (Sage mode's): an Integer and an int-like operand, a Rational; two
// plain ints, a Rational by Sage mode's rule until now, Python's float under
// python_ints.
export function zdiv(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && b !== 0 && (PY_INTS || !isInt(a) || !isInt(b))) return O.mkfloat(a / b);
  return zdivSlow(a, b);
}
function zdivSlow(a: any, b: any): any {
  const x = pv(a), y = pv(b);
  if (x !== undefined && y !== undefined) {
    if (!PY_INTS || a instanceof ZB || b instanceof ZB) return rational(x, y);
    return O.truediv(x, y);
  }
  if (a instanceof ZB) {
    if (exactFloat(b)) return O.truediv(asFloat(a.$v), b);
  } else if (b instanceof ZB) {
    if (exactFloat(a)) return O.truediv(a, asFloat(b.$v));
  }
  return O.truediv(a, b);
}

function shiftOrBits(op: (x: any, y: any) => any, a: any, b: any): any {
  if (a instanceof ZB || b instanceof ZB) {
    const x = pv(a), y = pv(b);
    if (x !== undefined && y !== undefined) return zz(op(x, y));
  }
  return op(a, b);
}
export function zlshift(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b >= 0 && b < 53) {
    const r = a * Math.pow(2, b);
    if (isSafe(r)) return r + 0;
  }
  return shiftOrBits(O.lshift, a, b);
}
export function zrshift(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number" && isInt(a) && isInt(b) && b >= 0) {
    return b > 60 ? (a < 0 ? -1 : 0) : Math.floor(a / Math.pow(2, b)) + 0;
  }
  return shiftOrBits(O.rshift, a, b);
}
const I32 = (x: any) => typeof x === "number" && (x | 0) === x;
export function zand(a: any, b: any): any {
  if (I32(a) && I32(b)) return a & b;
  return shiftOrBits(O.and, a, b);
}
export function zor(a: any, b: any): any {
  if (I32(a) && I32(b)) return a | b;
  return shiftOrBits(O.or, a, b);
}
export function zxor(a: any, b: any): any {
  if (I32(a) && I32(b)) return a ^ b;
  return shiftOrBits(O.xor, a, b);
}

// The temporaries' forms (emit.ts's addT, ...: NumPy's arrays reuse an
// operand): two numbers or an Integer are never a reusable temporary, so
// those go straight to the operator (two numbers first, as everywhere here)
export function zaddT(a: any, b: any, w: number): any {
  if ((typeof a === "number" && typeof b === "number") || a instanceof ZB || b instanceof ZB) return zadd(a, b);
  return O.addT(a, b, w);
}
export function zsubT(a: any, b: any, w: number): any {
  if ((typeof a === "number" && typeof b === "number") || a instanceof ZB || b instanceof ZB) return zsub(a, b);
  return O.subT(a, b, w);
}
export function zmulT(a: any, b: any, w: number): any {
  if ((typeof a === "number" && typeof b === "number") || a instanceof ZB || b instanceof ZB) return zmul(a, b);
  return O.mulT(a, b, w);
}

// Unary operators.
export function zneg(a: any): any {
  if (typeof a === "number") return O.neg(a);
  if (a instanceof ZB) {
    const v = a.$v;
    return new ZB(typeof v === "number" ? (v === 0 ? 0 : -v) : normBig(-(v as bigint)));
  }
  return O.neg(a);
}
export function zpos(a: any): any {
  if (typeof a === "number" || a instanceof ZB) return a;
  return O.pos(a);
}
export function zinvert(a: any): any {
  if (typeof a === "number" && isInt(a)) return -a - 1;
  if (a instanceof ZB) return rational(1, a.$v);
  return O.invert(a);
}
export function ztruth(x: any): boolean {
  if (x === true) return true;
  if (x === false) return false;
  if (typeof x === "number") return x !== 0;
  if (x instanceof ZB) return x.$v != 0;
  return O.truth(x);
}

// Comparisons: an Integer and an int-like operand compare their values (JS
// compares a number and a bigint exactly); anything else is the shared
// comparison (int's methods, or the other operand's).
export function zlt(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a < b;
  if (a instanceof ZB && b instanceof ZB) return a.$v < b.$v;
  return zcmpSlow(a, b, 0);
}
export function zle(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a <= b;
  if (a instanceof ZB && b instanceof ZB) return a.$v <= b.$v;
  return zcmpSlow(a, b, 1);
}
export function zgt(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a > b;
  if (a instanceof ZB && b instanceof ZB) return a.$v > b.$v;
  return zcmpSlow(a, b, 2);
}
export function zge(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a >= b;
  if (a instanceof ZB && b instanceof ZB) return a.$v >= b.$v;
  return zcmpSlow(a, b, 3);
}
export function zeq(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a === b;
  if (a instanceof ZB && b instanceof ZB) return a.$v === b.$v;
  return zcmpSlow(a, b, 4);
}
export function zne(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return a !== b;
  if (a instanceof ZB && b instanceof ZB) return a.$v !== b.$v;
  return zcmpSlow(a, b, 5);
}
// Whether the compare hook is asked about an Integer's comparison with x (not
// int-like): not for an int, float, complex or Fraction (Rational), nor an
// instance of a subclass of one (RR's and RDF's elements are floats): by x's
// type, decided once from its MRO and kept on the type (a class whose bases
// change later keeps its first answer).
function hookOperand(x: any): boolean {
  const t: any = typeOf(x);
  const r = t.$zzHook;
  return r !== undefined ? r : hookType(t);
}
function hookType(t: any): boolean {
  const r = !t.$mro.some((c: any) => c === T.int || c === T.float || c === T.complex || (c.$name === "Fraction" && c.$module === "fractions"));
  Object.defineProperty(t, "$zzHook", { value: r, writable: true, configurable: true });
  return r;
}
const CMPS = [O.lt, O.le, O.gt, O.ge, O.eq, O.ne];
const CMP_NAMES = ["__lt__", "__le__", "__gt__", "__ge__", "__eq__", "__ne__"];
function zcmpSlow(a: any, b: any, op: number): any {
  if (a instanceof ZB || b instanceof ZB) {
    const x = pv(a), y = pv(b);
    if (x !== undefined && y !== undefined) {
      switch (op) {
        case 0: return x < y;
        case 1: return x <= y;
        case 2: return x > y;
        case 3: return x >= y;
        case 4: return x == y;
        default: return x != y;
      }
    }
    // (the compare hook first, for another parent's element: not for a float,
    // a Fraction or Rational, whose answers stay the shared comparison's)
    if (H.compare !== null) {
      const o = a instanceof ZB ? b : a;
      if (typeof o === "number" || o instanceof PrimBox || o instanceof FloatBox) {
        // (a number, or an int or float subclass's instance (RR's, RDF's
        // elements): never the hook's; by value, as the rich comparison's
        // first step would, when it compares as its base)
        const c = O.numCompare(a, b, CMP_NAMES[op]);
        if (c !== undefined) return c;
      } else if (hookOperand(o)) {
        const r = callObj(H.compare, [CMP_NAMES[op], a, b]);
        if (r !== NotImplemented) return r;
      }
    }
    // (an Integer and anything else: the shared comparison's rich-comparison
    // dispatch itself, which is all the shared operator would come to here:
    // its fast paths need two numbers, two strs or two Nones, and its identity
    // shortcut a type of no layout, which an Integer never is)
    return O.richCompare(a, b, CMP_NAMES[op]);
  }
  return CMPS[op](a, b);
}

// In place: an Integer is immutable, so its in-place operators are the
// binary ones; anything else is the shared in-place operator (a list's +=,
// a set's |=, an array's own).
export function izadd(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return zadd(a, b);
  if (a instanceof ZB || (b instanceof ZB && pv(a) !== undefined)) return zadd(a, b);
  return O.iadd(a, b);
}
export function izsub(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return zsub(a, b);
  if (a instanceof ZB || (b instanceof ZB && pv(a) !== undefined)) return zsub(a, b);
  return O.isub(a, b);
}
export function izmul(a: any, b: any): any {
  if (typeof a === "number" && typeof b === "number") return zmul(a, b);
  if (a instanceof ZB || (b instanceof ZB && pv(a) !== undefined)) return zmul(a, b);
  return O.imul(a, b);
}
export function izfloordiv(a: any, b: any): any {
  if ((typeof a === "number" && typeof b === "number") || a instanceof ZB || (b instanceof ZB && pv(a) !== undefined)) return zfloordiv(a, b);
  return O.ifloordiv(a, b);
}
export function izmod(a: any, b: any): any {
  if ((typeof a === "number" && typeof b === "number") || a instanceof ZB || (b instanceof ZB && pv(a) !== undefined)) return zmod(a, b);
  return O.imod(a, b);
}
export function izpow(a: any, b: any): any {
  if (a instanceof ZB || (pv(a) !== undefined && pv(b) !== undefined)) return zpow(a, b);
  return O.ipow(a, b);
}
export function izdiv(a: any, b: any): any {
  if (a instanceof ZB || (pv(a) !== undefined && pv(b) !== undefined)) return zdiv(a, b);
  return O.itruediv(a, b);
}
const inplaceBits = (z: (a: any, b: any) => any, i: (a: any, b: any) => any) => (a: any, b: any): any =>
  a instanceof ZB || (pv(a) !== undefined && pv(b) !== undefined) ? z(a, b) : i(a, b);
export const izlshift = inplaceBits(zlshift, O.ilshift);
export const izrshift = inplaceBits(zrshift, O.irshift);
export const izand = inplaceBits(zand, O.iand);
export const izor = inplaceBits(zor, O.ior);
export const izxor = inplaceBits(zxor, O.ixor);

/** An exact Integer's value, anything else itself: Sage mode's `for i in range(...)` (src/emit.ts), which counts in
 *  JS numbers when the builtin range has int arguments. */
export const zint = (x: any): any => (x instanceof ZB ? x.$v : x);

// Subscripts with an Integer index: an exact list's, tuple's or str's item,
// or an exact dict's (a lookup only: an Integer's hash and equality are
// int's), at the Integer's value, as with an int (l[1] with its literal, 55
// ns by the index protocol, 16 ns so); anything else gets the Integer.  A
// dict's store keeps its Integer key.
export function zgetitem(o: any, k: any): any {
  if (typeof k === "number") return O.getitem(o, k);
  if (k instanceof ZB) {
    if ((Array.isArray(o) && (o as any).$cls === undefined) || typeof o === "string") return O.getitem(o, k.$v);
    if (o instanceof PyDict && o.$cls === T.dict) {
      // (a miss raises with the Integer, as without this)
      const v = dictGet(o, k.$v);
      if (v !== undefined) return v;
    }
  }
  return O.getitem(o, k);
}
export function zsetitem(o: any, k: any, v: any): any {
  if (k instanceof ZB && Array.isArray(o) && (o as any).$cls === undefined) return O.setitem(o, k.$v, v);
  return O.setitem(o, k, v);
}

/** The names compiled Sage-mode code takes from R (src/emit.ts). */
export const SAGE_OPS = {
  zadd, zsub, zmul, zfloordiv, zmod, zpow, zdiv, zlshift, zrshift, zand, zor, zxor,
  zaddT, zsubT, zmulT,
  izadd, izsub, izmul, izfloordiv, izmod, izpow, izdiv, izlshift, izrshift, izand, izor, izxor,
  zneg, zpos, zinvert, ztruth, zlt, zle, zgt, zge, zeq, zne, zzc, zint, zgetitem, zsetitem,
};
