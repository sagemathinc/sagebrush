// What the vendored PDF.js (6.5) calls without checking that the browser has it, defined here only where it is
// missing: Map's and WeakMap's getOrInsert and getOrInsertComputed (the "upsert" proposal, ES2026) and Math.sumPrecise
// (ES2026).  A browser from before them (Chromium 143, issue #6415) threw "getOrInsertComputed is not a function" on
// every page.  Imported by web/pdf/view.ts before PDF.js, and put by web/build.ts in front of the vendored worker
// (sagebrush-pdf-worker.js), which needs them too.  Written from the proposals' specification text (tc39.es).
const define = (o: object, name: string, value: Function) => {
  if (!(name in o)) Object.defineProperty(o, name, { value, writable: true, configurable: true, enumerable: false });
};
// (IsCallable: a function, or document.all, the one object whose typeof is "undefined" (it is callable); the message
// never converts the value, whose toString could throw something else or have effects)
const callable = (f: unknown) => {
  if (!(typeof f === "function" || (typeof f === "undefined" && ![undefined].includes(f as undefined)))) throw new TypeError("The callback is not a function");
};
// (a key a WeakMap can hold: an object (document.all included, by Object(k) === k rather than its typeof), or a symbol
// that isn't registered (Symbol.for's))
const weakKey = (k: unknown) => {
  if (!(Object(k) === k || (typeof k === "symbol" && Symbol.keyFor(k) === undefined))) throw new TypeError("Invalid value used as weak map key");
};
for (const [C, weak] of [[Map, false], [WeakMap, true]] as const) {
  const { has, get, set } = C.prototype as any;
  define(C.prototype, "getOrInsert", {
    getOrInsert(this: any, key: unknown, value: unknown) {
      if (weak) { has.call(this, key); weakKey(key); }
      if (has.call(this, key)) return get.call(this, key);
      set.call(this, key, value);
      return value;
    },
  }.getOrInsert);
  define(C.prototype, "getOrInsertComputed", {
    getOrInsertComputed(this: any, key: unknown, callbackfn: (key: any) => unknown) {
      has.call(this, key); // (a TypeError first when this isn't one)
      callable(callbackfn);
      if (weak) weakKey(key);
      if (key === 0) key = 0; // (-0 as +0, as the callback is given it)
      if (has.call(this, key)) return get.call(this, key);
      const value = callbackfn(key);
      // (set again, as the specification does, if the callback put the key in meanwhile)
      set.call(this, key, value);
      return value;
    },
  }.getOrInsertComputed);
}

// Math.sumPrecise: the exact sum of the finite values, rounded once (to nearest, ties to even).  Each double is an
// integer number of 2^-1074 (the smallest subnormal), so the sum is kept as a BigInt of those units: exact whatever
// the magnitudes or cancellation, and an intermediate past Number.MAX_VALUE isn't an overflow.
const view = new DataView(new ArrayBuffer(8));
const units = (x: number): bigint => {
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0), e = Number((bits >> 52n) & 0x7ffn), frac = bits & 0xfffffffffffffn;
  const u = e === 0 ? frac : (frac | 0x10000000000000n) << BigInt(e - 1);
  return x < 0 ? -u : u;
};
const fromUnits = (s: bigint): number => {
  const a = s < 0n ? -s : s, bits = a.toString(2).length;
  let r: number;
  if (bits <= 53) r = Number(a) * Number.MIN_VALUE; // (exact: fewer than 54 bits of 2^-1074 is always a double)
  else {
    const shift = bits - 53, rem = a & ((1n << BigInt(shift)) - 1n), half = 1n << BigInt(shift - 1);
    let m = a >> BigInt(shift);
    if (rem > half || (rem === half && (m & 1n) === 1n)) m += 1n;
    // (exact, as a power of two times at most 2^53 that is a double; Infinity exactly when the rounded sum is past
    // Number.MAX_VALUE)
    r = Number(m) * 2 ** (shift - 1074);
  }
  return s < 0n ? -r : r;
};
define(Math, "sumPrecise", {
  sumPrecise(items: Iterable<unknown>) {
    // (not == null, which document.all is, though it is an iterable; written so that no minifier makes it == null)
    if ([null, undefined].includes(items)) throw new TypeError("Math.sumPrecise called on null or undefined");
    // (state: -0 until a value other than -0, then "finite" (the sum in sum), or an infinity or NaN, which stay)
    let state: "minus-zero" | "finite" | number = "minus-zero", sum = 0n, count = 0;
    for (const x of items) {
      if (count >= 2 ** 53) throw new RangeError("Math.sumPrecise: more than 2^53 values");
      count++;
      if (typeof x !== "number") throw new TypeError(`Math.sumPrecise: ${typeof x} is not a number`);
      if (Number.isNaN(state as number)) continue;
      if (Number.isNaN(x)) state = NaN;
      else if (x === Infinity) state = state === -Infinity ? NaN : Infinity;
      else if (x === -Infinity) state = state === Infinity ? NaN : -Infinity;
      else if (!Object.is(x, -0) && (state === "minus-zero" || state === "finite")) { state = "finite"; sum += units(x); }
    }
    if (state === "minus-zero") return -0;
    if (state !== "finite") return state;
    return sum === 0n ? 0 : fromUnits(sum);
  },
}.sumPrecise);

// (a module, so that the bundler runs it where it is imported and in its own function in front of the worker)
export {};
