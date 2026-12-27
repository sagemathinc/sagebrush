// Sage's functions of integers, and an integer's methods, as compiled code calls them: a kernel on plain numbers where
// there is one, else the library's own function on the integers it would be given. Each result's type is known here,
// and checked: the call is undone if the function gives anything else, or raises.
import * as Obj from "../runtime/object";
import * as O from "../runtime/ops";
import { R } from "../runtime/index";
import { type Ty, arr, tuple, tyKey } from "./ir";
import { plain, refuse } from "./infer";
import { PY_BOOL, PY_INT } from "./contract-python";
import { QQ_INT, integral } from "./contract-sage";
import { type Ctx, bail, wider } from "./rt";
import type { Direct, Kernel, Resolution } from "./python-ops";

const library = () => Obj.dictGet(R.sysModules, "sage_all");
// ("sage." and the name of a function of sage_all's that this file knows, by identity. One a person put in its place
//  has other globals than a library module's.)
const OBJECTS = ["ZZ", "QQ"];
export function sageKind(value: any): string | undefined {
  const lib = library();
  if (lib === undefined || value === null || value === undefined) return;
  for (const k of OBJECTS) if (lib[k] === value) return "sage." + k;
  const k = typeof value === "function" ? value.__name__ : undefined;
  if (typeof k !== "string" || !(Object.hasOwn(FUNCTIONS, k) || LISTS.has(k) || OTHER.has(k)) || lib[k] !== value) return;
  return /^(sage_all|_sage\w*)$/.test(String(value.$globals?.__name__)) ? "sage." + k : undefined;
}

const INT3 = tuple([PY_INT, PY_INT, PY_INT]), INT2 = tuple([PY_INT, PY_INT]);
// (each with the numbers of arguments it is compiled for)
type Sig = [ty: Ty, ...counts: number[]];
const FUNCTIONS: Record<string, Sig> = {
  gcd: [PY_INT, 2], lcm: [PY_INT, 2], xgcd: [INT3, 2], inverse_mod: [PY_INT, 2], power_mod: [PY_INT, 3], next_prime: [PY_INT, 1],
  previous_prime: [PY_INT, 1], valuation: [PY_INT, 2], euler_phi: [PY_INT, 1], moebius: [PY_INT, 1], sigma: [PY_INT, 1, 2],
  factorial: [PY_INT, 1], binomial: [PY_INT, 2], fibonacci: [PY_INT, 1], isqrt: [PY_INT, 1], nth_prime: [PY_INT, 1], prime_pi: [PY_INT, 1],
  kronecker_symbol: [PY_INT, 2], kronecker: [PY_INT, 2], legendre_symbol: [PY_INT, 2], jacobi_symbol: [PY_INT, 2],
  number_of_divisors: [PY_INT, 1], radical: [PY_INT, 1], crt: [PY_INT, 4],
  is_prime: [PY_BOOL, 1], is_square: [PY_BOOL, 1], is_squarefree: [PY_BOOL, 1], is_prime_power: [PY_BOOL, 1],
};
const METHODS: Record<string, Sig> = {
  gcd: [PY_INT, 1], lcm: [PY_INT, 1], xgcd: [INT3, 1], quo_rem: [INT2, 1], inverse_mod: [PY_INT, 1], powermod: [PY_INT, 2], mod: [PY_INT, 1],
  next_prime: [PY_INT, 0], previous_prime: [PY_INT, 0], valuation: [PY_INT, 1], euler_phi: [PY_INT, 0], moebius: [PY_INT, 0], sigma: [PY_INT, 0, 1],
  factorial: [PY_INT, 0], binomial: [PY_INT, 1], isqrt: [PY_INT, 0], kronecker: [PY_INT, 1], number_of_divisors: [PY_INT, 0],
  radical: [PY_INT, 0], squarefree_part: [PY_INT, 0], nbits: [PY_INT, 0], ndigits: [PY_INT, 0, 1], popcount: [PY_INT, 0], abs: [PY_INT, 0],
  floor: [PY_INT, 0], ceil: [PY_INT, 0],
  is_prime: [PY_BOOL, 0], is_square: [PY_BOOL, 0], is_squarefree: [PY_BOOL, 0], is_prime_power: [PY_BOOL, 0], is_perfect_power: [PY_BOOL, 0],
  is_power_of: [PY_BOOL, 1], is_even: [PY_BOOL, 0], is_odd: [PY_BOOL, 0], is_one: [PY_BOOL, 0], is_zero: [PY_BOOL, 0], is_unit: [PY_BOOL, 0],
  divides: [PY_BOOL, 1],
};
export const isIntMethod = (name: string) => Object.hasOwn(METHODS, name);
// Lists of integers a for loop can go through. (primes() makes them one at a time, perhaps without an end.)
const LISTS = new Set(["prime_range", "divisors", "prime_divisors"]);
const LIST_METHODS = new Set(["divisors", "prime_divisors", "digits", "bits"]);
const OTHER = new Set(["pow", "Integer", "floor", "ceil", "srange", "xsrange", "ellipsis_range", "ellipsis_iter"]);

// ---- kernels. An argument or a result that one does not take gives NaN: the library's function is called.

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  // (the remainder of two 32-bit integers is several times faster than one of two doubles)
  while (b > 0x7fffffff || a > 0x7fffffff) {
    if (b === 0) return a;
    const r = a % b;
    a = b;
    b = r;
  }
  let x = a | 0, y = b | 0;
  while (y !== 0) {
    const r = x % y | 0;
    x = y;
    y = r;
  }
  return x;
}
function lcm(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  const r = Math.abs(a / gcd(a, b) * b);
  return r <= Number.MAX_SAFE_INTEGER ? r : NaN;
}
/** The integer square root. Math.sqrt can round up to the next integer: of 94906265^2 - 1 it is 94906265. */
function isqrt(n: number): number {
  if (n < 0) return NaN;
  const r = Math.floor(Math.sqrt(n));
  return r * r > n ? r - 1 : r;
}
const isSquare = (n: number) => n >= 0 && isqrt(n) ** 2 === n;
/** a * b mod m for 0 <= a, b < m <= 2^32, exact: no product or sum passes 2^49. */
function mulmod(a: number, b: number, m: number): number {
  if (m <= 67108864) return a * b % m;
  const hi = Math.floor(b / 65536), lo = b % 65536;
  return ((a * hi % m) * 65536 + a * lo) % m;
}
function powmod(a: number, k: number, m: number): number {
  if (k < 0 || m < 1 || m > 4294967296) return NaN;
  let r = 1 % m;
  a = modulo(a, m);
  for (; k > 0; k = Math.floor(k / 2)) {
    if (k % 2) r = mulmod(r, a, m);
    a = mulmod(a, a, m);
  }
  return r;
}
function inverse(a: number, m: number): number {
  if (m < 2) return NaN;
  let r = a % m, s = 1, r1 = m, s1 = 0;
  if (r < 0) r += m;
  // (every cofactor, and every product here, is at most m)
  while (r !== 0) {
    const rest = r1 % r, q = (r1 - rest) / r;
    [r1, r, s1, s] = [r, rest, s, s1 - q * s];
  }
  return r1 !== 1 ? NaN : s1 < 0 ? s1 + m : s1;
}
function valuation(n: number, p: number): number {
  if (n === 0 || p < 2) return NaN;
  let v = 0;
  for (; n % p === 0; n /= p) v++;
  return v;
}
const FIRST = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];
/** Below 2^32: strong pseudoprimality to 2, 7 and 61 proves primality below 4759123141 (Jaeschke, Math. Comp. 61, 1993). */
function isPrime(n: number): boolean | number {
  if (n < 2) return false;
  if (n > 4294967296) return NaN;
  for (const p of FIRST) if (n % p === 0) return n === p;
  if (n < 1681) return true;
  let d = n - 1, s = 0;
  while (d % 2 === 0) {
    d /= 2;
    s++;
  }
  bases: for (const b of [2, 7, 61]) {
    let x = powmod(b, d, n);
    if (x === 1 || x === n - 1) continue;
    for (let j = 1; j < s; j++) {
      x = mulmod(x, x, n);
      if (x === n - 1) continue bases;
    }
    return false;
  }
  return true;
}
const modulo = (a: number, b: number) => {
  if (b === 0) return NaN;
  const r = a % b;
  return (r !== 0 && r < 0 !== b < 0 ? r + b : r) + 0;
};
const KERNELS: Record<string, Kernel> = {
  "gcd/2": gcd, "lcm/2": lcm, "isqrt/1": isqrt, "is_square/1": isSquare, "power_mod/3": powmod, "inverse_mod/2": inverse,
  "valuation/2": valuation, "is_prime/1": isPrime as Kernel, "powermod/3": powmod, "mod/2": (a, b) => (b > 0 ? modulo(a, b) : NaN),
  "is_even/1": n => n % 2 === 0, "is_odd/1": n => n % 2 !== 0, "is_one/1": n => n === 1, "is_zero/1": n => n === 0,
  "abs/1": Math.abs, "floor/1": n => n, "ceil/1": n => n,
  "divides/2": (a, b) => a === 0 ? b === 0 : b % a === 0,
};

const isInt = (r: any) => typeof r === "bigint" || Number.isSafeInteger(r);
function checked(ty: Ty, r: any): any {
  if (ty.k === "tuple" ? Array.isArray(r) && r.length === ty.els.length && r.every(isInt) : ty === PY_BOOL ? typeof r === "boolean" : isInt(r)) return r;
  return bail("unexpected runtime result");
}
const small = (x: any) => typeof x === "number" || (x < 1n << 1024n && x > -(1n << 1024n));
/** A call of a function of Sage's, or of the method `name` of the first argument. */
export function sageCall(name: string, value: any, ts: Ty[]): Resolution {
  const method = value === null;
  const table = method ? METHODS : FUNCTIONS;
  const n = method ? ts.length - 1 : ts.length;
  if (!Object.hasOwn(table, name) || !table[name].slice(1).includes(n)) return refuse(`a call of ${name} like this one is not supported`);
  const [ty] = table[name];
  // (in QQ the gcd and lcm of whole numbers are theirs in ZZ, as Rationals)
  const inQQ = !method && (name === "gcd" || name === "lcm") && ts.some(t => tyKey(t) === "int:qq");
  if (!ts.every(t => tyKey(t) === "int:py" || (inQQ && tyKey(t) === "int:qq"))) return refuse(`${name} of ${ts.map(plain).join(" and ")} is not supported`);
  if (method) {
    try { Obj.getattr(0, name); } catch { return refuse(`the method ${name} is not supported`); }
  }
  // Of two integers Sage's gcd and lcm are math's, unless they are large enough for the engine.
  const ofMath = !method && (name === "gcd" || name === "lcm") ? library()._math?.[name] : undefined;
  const call: Direct = (c: Ctx, ...xs: any[]) => {
    const r = checked(ty, method ? Obj.callObj(Obj.getattr(xs[0], name), xs.slice(1)) : Obj.callObj(ofMath && xs.every(small) ? ofMath : value, xs));
    if (typeof r === "bigint") wider(c);
    return r;
  };
  call.kernel = KERNELS[`${name}/${ts.length}`];
  return { ty: inQQ ? QQ_INT : ty, imm: call };
}

/** ZZ(x), Integer(x) and QQ(x) of an integral x: the same number, of the other type. */
export function convert(name: string, ts: Ty[]): Resolution {
  if (ts.length !== 1 || !integral(ts[0])) return refuse(`${name} of ${ts.map(plain).join(" and ")} is not supported`);
  return { op: "cast", ty: name === "QQ" ? QQ_INT : PY_INT };
}

/** floor(a/b), ceil(a/b) and int(a/b) of integers: the quotient need not be whole. */
export function quotient(how: string, ts: Ty[]): Resolution {
  if (!ts.every(integral)) return refuse(`${how} of a quotient of ${ts.map(plain).join(" and ")} is not supported`);
  const run: Direct = (c: Ctx, a: any, b: any) => {
    a = typeof a === "boolean" ? +a : a;
    b = typeof b === "boolean" ? +b : b;
    if (b === 0) return bail("integer division by zero");
    if (typeof a === "number" && typeof b === "number") {
      const r = a % b, q = (a - r) / b;
      const up = r !== 0 && (r < 0) === (b < 0);
      return (r === 0 || how === "int" ? q : how === "floor" ? (up ? q : q - 1) : up ? q + 1 : q) + 0;
    }
    wider(c);
    const x = BigInt(a), y = BigInt(b), q = x / y, r = x - q * y;
    const up = r !== 0n && r < 0n === y < 0n;
    return O.normBig(r === 0n || how === "int" ? q : how === "floor" ? (up ? q : q - 1n) : up ? q + 1n : q);
  };
  run.union = true;
  return { ty: PY_INT, imm: run };
}

/** a^b of two ints: a Rational for a negative exponent, which is whole only where a is 1 or -1. */
export const power: Direct = (c: Ctx, a: any, b: any) => {
  if (b < 0) return bail("a negative power");
  if (a === -1 && typeof b === "number") return b % 2 ? -1 : 1;
  const r = O.pow(a, b);
  if (typeof r === "bigint") wider(c);
  return r;
};

/** The list a for loop goes through, as an array of ints that only the loop sees. */
export function listed(name: string, value: any, ts: Ty[]): Resolution {
  const method = value === null;
  if (!(method ? LIST_METHODS : LISTS).has(name) || !ts.length || ts.length > 2 || !ts.every(t => tyKey(t) === "int:py")) return refuse(`a loop over ${name} of ${ts.map(plain).join(" and ")} is not supported`);
  if (method) {
    try { Obj.getattr(0, name); } catch { return refuse(`the method ${name} is not supported`); }
  }
  return { ty: arr(PY_INT, 1), imm: (_: Ctx, ...xs: any[]) => {
    const r = method ? Obj.callObj(Obj.getattr(xs[0], name), xs.slice(1)) : Obj.callObj(value, xs);
    if (!Array.isArray(r) || !r.every(Number.isSafeInteger)) return bail("a list of other values than small integers");
    return { data: r, offset: 0, shape: [r.length], strides: [1] };
  } };
}
export const isList = (name: string, method: boolean) => (method ? LIST_METHODS : LISTS).has(name);
