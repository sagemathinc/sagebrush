import test from "node:test";
import assert from "node:assert/strict";
import { glibcPow, longPow } from "../src/runtime/libm";

// x ** n for n = 2 ... 16 is found by multiplying in twice the precision (src/runtime/libm.ts wholePow). It has to give the
// bits of glibc's own steps (longPow, which test/fdlibm.test.ts compares with glibc). 600 million more cases of these kinds
// were compared by hand when it was written.
test("x ** n for small whole n has the bits of glibc's pow", () => {
  const f = new Float64Array(1), u = new Uint32Array(f.buffer);
  let t = 20261224;
  const next = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let z = Math.imul(t ^ (t >>> 15), t | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return (z ^ (z >>> 14)) >>> 0;
  };
  const check = (x: number, n: number) => {
    const a = glibcPow(x, n), b = longPow(x, n);
    if (!Object.is(a, b)) assert.fail(`${x} ** ${n}: ${a}, glibc's steps ${b}`);
  };
  for (let k = 0; k < 400000; k++) {
    const n = 2 + (next() % 15);
    f[0] = 1;
    u[0] = next();
    u[1] = k % 4 === 0 ? next() : ((next() & 0x800fffff) | ((993 + (next() % 60)) << 20)) >>> 0;
    if (f[0] === f[0]) check(f[0], n);
    check((next() % 2000001 - 1000000) / 1000, n);
  }
  const edges = [0, -0, 1, -1, 2, -2, 3, 10, 0.1, 1 / 3, 5e-324, 2.2250738585072014e-308, 1.7976931348623157e308, 1e-135, 1e135, 1e-140, 1e140, Infinity, -Infinity, NaN,
    94906265.62425156, 94906267, 1.5e-154, 1.4916681462400413e-154, 1.3407807929942597e154, 1 + 2 ** -52, 1 - 2 ** -53, 1 + 2 ** -26, 1 + 2 ** -27];
  for (const x of edges) for (let n = 0; n < 20; n++) for (const y of [n, n + 0.5, -n]) { check(x, y); check(-x, y); }
});
