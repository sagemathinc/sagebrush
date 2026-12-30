import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hyp1f1 as M, hyperu as U, status } from "../src/runtime/hyp1f1";
import { WORK_MAX, bigM, bigTerminating, bigU, dyadic, plus } from "../src/runtime/hyp1f1-big";
import { tgamma, erf, erfc } from "../src/runtime/fdlibm";

// (the polls of the kernels' module, whichever test made its instance)
let polls = 0, stopAt = Infinity;
const S = require("../src/runtime/skltree"), algoInstance = S.algoInstance;
S.algoInstance = (of: any, host: any, beside: bigint) => algoInstance(of, (...a: number[]) => {
  if (++polls === stopAt) require("../src/runtime/interrupt").requestCtrlC();
  return host(...a);
}, beside);

function close(x: number, y: number, tol = 5e-13, what: any = "") {
  assert.ok(x === y || (Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= tol * Math.abs(y)), `${what} ${x} versus ${y}`);
}

test("loops, shapes, values and special points as SciPy 1.18.1", () => {
  const file = join(__dirname, "../../test/scipy_hyp1f1");
  const result = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), file + ".py"], { encoding: "utf8" });
  assert.equal(result, readFileSync(file + ".out", "utf8"));
});

async function session(code: string) {
  const { notebookSession } = require("../src/notebook-session");
  const Obj = require("../src/runtime/object");
  const s = notebookSession(() => {}, { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, code });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  return (name: string, ...args: any[]) => Obj.callObj(Obj.callObj(Obj.getattr(main, "__getitem__"), [name]), args);
}

test("the array kernel admits its memory, refuses by name and can be interrupted", async () => {
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  const { requestCtrlC, takeCtrlC } = require("../src/runtime/interrupt");
  const call = await session(`
import numpy as np
from scipy.special import hyp1f1, hyperu
def attempt(which, a, b, x, n):
    try:
        (hyp1f1 if which else hyperu)(np.full(n, a), np.full(n, b), np.full(n, x))
    except (MemoryError, NotImplementedError, KeyboardInterrupt) as exc:
        return type(exc).__name__ + " " + str(exc)
    return "ok"
def beyond():
    try:
        hyp1f1([1, 1.5], 2.5, [1j, 1e30 + 1e30j])
    except NotImplementedError as exc:
        return "NotImplementedError " + str(exc)
`);
  const saved = ARRAY_LIMITS.bytes;
  try {
    for (const which of [0, 1]) {
      ARRAY_LIMITS.bytes = 32 * 5 * 16 - 1;
      assert.match(call("attempt", which, 2, 2, 2, 32), /^MemoryError scipy\.special\.(hyperu|hyp1f1) needs .* of working memory/);
      ++ARRAY_LIMITS.bytes;
      assert.equal(call("attempt", which, 2, 2, 2, 32), "ok");
    }
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
  // An element that this kernel refuses goes to the pack's (lib/_packs/kummer_hyp1f1.py), which names what no arithmetic here reaches.
  assert.equal(call("attempt", 1, 3916.2421847431883, -6278.4961874587425, 989.055980931676, 2), "ok");
  assert.match(call("beyond"), /^NotImplementedError scipy\.special\.hyp1f1\(1\.5, 2\.5, \(1e\+30\+1e\+30j\)\): /);
  try {
    requestCtrlC();
    assert.match(call("attempt", 0, 1.5, 2.5, 20, 2048), /^KeyboardInterrupt/);
  } finally {
    takeCtrlC();
  }
});

// Hard elements that no slow route flags: an interrupt must be seen between
// them. Cheap elements in the same call give the polls that are not the loop's.
test("an array of long series or recurrences can be interrupted", async () => {
  const ops = require("../src/runtime/ops"), saved = ops.pollInterrupt;
  const { requestCtrlC, takeCtrlC } = require("../src/runtime/interrupt");
  const call = await session(`
import numpy as np
from scipy.special import hyp1f1, hyperu
def attempt(which, a, b, x, n):
    try:
        (hyp1f1 if which else hyperu)(np.full(n, a), np.full(n, b), np.full(n, x))
    except KeyboardInterrupt:
        return "interrupted"
    return "ok"
`);
  let count = 0, stop = Infinity;
  ops.pollInterrupt = () => {
    if (++count === stop) requestCtrlC();
    return saved();
  };
  const polls = (...args: number[]) => { count = 0; return [call("attempt", ...args), count]; };
  try {
    for (const [which, a, b, x] of [[1, 117.05718084705734, 6905.152436300493, -301424.8382771317], [1, 57629.17236437109, -72716.6068841228, 84023.66610843962],
      [0, -12218, 1.0750371932041982, 8.40176845832565]]) {
      const n = 60, [, base] = polls(which, 1.5, 2.5, 2, n) as [string, number];
      status.steps = 0;
      const [done, all] = polls(which, a, b, x, n) as [string, number];
      assert.equal(done, "ok");
      assert.ok(all - base >= n / 3, `${[a, b, x]}: ${all - base} polls in ${n} elements`);
      stop = base + 5;
      const [end, seen] = polls(which, a, b, x, n) as [string, number];
      stop = Infinity;
      takeCtrlC();
      assert.equal(end, "interrupted", String([a, b, x]));
      assert.ok(seen < all, String([a, b, x]));
    }
  } finally {
    ops.pollInterrupt = saved;
    takeCtrlC();
  }
});

// One point that takes seconds, and many that take microseconds: the pack's kernel asks in both, and the next call works.
test("the pack's kernel can be interrupted, within a point and between points", async () => {
  const { requestCtrlC, takeCtrlC } = require("../src/runtime/interrupt");
  try {
    const call = await session(`
import numpy as np
from scipy.special import hyp0f1, hyp1f1
def attempt(which):
    try:
        if which == 0:
            hyp1f1(-31106.731149210405, 26250.179433327165, 4458.281585845564)
        else:
            hyp0f1(np.linspace(1, 2, 20000), 2j)
    except KeyboardInterrupt:
        return "interrupted"
    return "ok"
`);
    // (each point of the array asks once as it begins)
    for (const [which, at] of [[0, 1], [0, 500], [1, 5], [1, 20000]]) {
      polls = 0, stopAt = at;
      const t = Date.now();
      assert.equal(call("attempt", which), "interrupted", `${which} ${at}`);
      assert.ok(polls <= at + 1 && Date.now() - t < 5000, `${which} ${at}: ${polls} polls, ${Date.now() - t} ms`);
      takeCtrlC();
    }
    stopAt = Infinity;
    assert.equal(call("attempt", 1), "ok");
  } finally {
    stopAt = Infinity;
    takeCtrlC();
  }
});

// Values from mpmath: exact products or gammas at 900 digits.
test("hyperu at zero with a large b", () => {
  for (const [a, b, r] of [
    [-1, 1e22, -1e22], [-1, 1e30, -1e30], [-3, 1e100, -1e300], [-2, -1e25, 1e50], [-20, 1e15, 1.00000000000019e300],
    [.5, -1e30, 1e-15], [-.5, -1e40, 1e20], [3, -6.681873004423212e21, 3.352010330783332379e-66],
    [-7.5, -5.22233189574728e32, 2.4209371712012775245e245], [-14, 8447041181200915, 9.415959038820138004e222],
    [12.25, -1.5e15, 1.2384602633207130937e-186], [-9000, 3e10, Infinity], [2500.5, -3e15, 0], [-1, 1e300, -1e300], [2, -1e300, 0],
  ]) close(U(a, b, 0), r, 2e-14, [a, b]);
  // Neither the leading term nor the logarithms decide these.
  for (const [a, b] of [[1.5768853658104372e26, -1.1943161274097093e60], [-9.389005103207144e29, -2.3542990601511135e64]]) assert.ok(Number.isNaN(U(a, b, 0)), String([a, b]));
});

// c = a - b + 1 past 2^53, in two words: 1/Gamma(c) is 0 at an integer c <= 0, and next to one it is infinite with the
// sign of the side that c is on.
test("hyperu at zero where a - b + 1 is no double", () => {
  for (const [a, b] of [[-1e16, -4], [-1e16, 0], [-1e16, -3], [-1e17, -4], [-1e300, -3], [-3.553831955789966e17, -1.566651094110988e17]]) assert.equal(U(a, b, 0), 0, String([a, b]));
  for (const [a, b, r] of [
    [-1e16, -1e-20, -Infinity], [-1e16, 1e-20, Infinity], [-10000000000000002, -1e-20, -Infinity], [-10000000000000002, 1e-20, Infinity],
    [-1e16, -.5, -Infinity], [-1e17, -1e-16, -Infinity], [-1e17, 1e-16, Infinity],
  ]) assert.equal(U(a, b, 0), r, String([a, b]));
});

// Values from mpmath at 2400 digits.
test("hyperu with a subnormal negative a", () => {
  for (const [a, b, x, r] of [
    [-1.04e-322, 6, 7.924333143503526e-66, -79688.585363631166038], [-1.033e-321, 76, 5.201608112710199e-5, -6.6555214370565355616e107],
    [-1.31003e-318, 5, 1.9772784000782744e-80, -50.423444535798165631], [-4.9367306e-317, 48, 3.1997314324405513e-6, .50605937748464648772],
    [-1.75003496696e-313, 5, 3.4779553863168636e-82, -71763225361705.38815], [-2.1e-322, 258.0516068742685, 1.8300869225145804, -5.1773919978015214097e118],
    [-5e-324, 33, 9.987940683428963e-34, -Infinity], [-5e-324, 3, 1e-170, -49406564584124655.063], [-5e-324, 3.5, 2, 1], [-1e-290, 3, 1e-146, -99.000000000000001703],
  ]) close(U(a, b, x), r, 2e-13, [a, b, x]);
  // The doubles next to a zero: 1 cancels, and the digits left do not suffice.
  for (const [a, b, x] of [[-3e-310, 3, 1.7320508075688744e-155], [-7e-320, 6, 2.786511818344368e-64]]) assert.ok(Number.isNaN(U(a, b, x)), String([a, b, x]));
});

// Exact values: rational sums, mpmath at 60 digits, and the integral of U at 110.
test("hyp1f1 where b - a is no double", () => {
  // (the asymptotic series at 80 digits)
  close(M(-0.27206504589981506, -382640033666.1719, -1.9613633058053493e113), -2.827497692159036669e27);
  close(M(4.177561210549111, -718574554116129.5, -6142148710060744), 1.8259307973174208e-4);
  close(M(.3949903836075279, -970034880.3956184, -578379242987.3748), .051775576363849526);
});

test("parameters near the largest and smallest doubles, and a polynomial next to its zero", () => {
  close(M(-2, 1e18, 1.000000001e18), -2e-27, 1e-12); // (the recurrence's variances cancel too)
  close(M(-5, 1.8609030492616086e25, 1.8609030492616088e25), -4.998616400713285e-66, 1e-12);
  close(M(-11, 1.4796464214396868e29, 1.4796464214397069e29), -7.055284117101561e-156, 1e-12);
  close(M(-20, 4.364501131377262e17, 4.36450113550109e17), -2.7372671400078057e-168, 1e-12);
  close(M(5e307, 1e308, 1), 1.6487212707001281468);
  close(M(5e307, 1e308, -1), .60653065971263342360);
  close(M(1e308, 1.5e308, 30), Math.exp(20));
  close(U(.5, -1e307, 1e308), 9.534625892455923e-155);
  close(U(-1, 1e307, 1.5e308), 1.4e308);
  for (const [a, b, r] of [[-2, 1e-310, 1e-310], [-1, 5e-324, -5e-324], [-3, -1e-300, 2e-300], [-2, -1 + 2 ** -53, -1.1102230246251564e-16], [-30, .5, 2.720915374483277e31]])
    close(U(a, b, 0), r, 2e-14, [a, b]);
  for (const x of [-2, 2, 1e300]) assert.equal(M(-1, -Infinity, x), 1);
  assert.equal(M(-7, -Infinity, 2), 1);
  assert.ok(Number.isNaN(M(-1.5, -Infinity, 2)));
  assert.throws(() => close(0, Infinity));
  assert.throws(() => close(0, -Infinity));
});

test("Kummer transformations, contiguous relations and Wronskian", () => {
  for (const a of [-2.25, -.5, .75, 2.25]) for (const b of [.75, 2, 3.5]) for (const x of [.03125, 1.25, 8]) {
    const m = M(a, b, x), u = U(a, b, x);
    close(m, Math.exp(x) * M(b - a, b, -x));
    close(u, x ** (1 - b) * U(1 + a - b, 2 - b, x));
    close((b - a) * M(a - 1, b, x) + (2 * a - b + x) * m, a * M(a + 1, b, x), 2e-11);
    close((b - 1) * M(a, b - 1, x) + x * (b - a) / b * M(a, b + 1, x), (b - 1 + x) * m);
    close(U(a - 1, b, x) + a * (1 + a - b) * U(a + 1, b, x), (x + 2 * a - b) * u);
    close(x * U(a, b + 1, x) - (1 + a - b) * U(a, b - 1, x), (x + b - 1) * u);
    const w = -a * (m * U(a + 1, b + 1, x) + u * M(a + 1, b + 1, x) / b);
    close(w, -tgamma(b) / tgamma(a) * Math.exp(x) * x ** -b, 2e-11);
  }
});

test("erf, upper incomplete gamma and modified Bessel identities", () => {
  for (const x of [.125, 1, 3]) {
    close(M(.5, 1.5, -x), Math.sqrt(Math.PI / x) * erf(Math.sqrt(x)) / 2);
    close(U(.5, .5, x), Math.sqrt(Math.PI) * Math.exp(x) * erfc(Math.sqrt(x)));
  }
  // I0(1) and K0(1) rounded from mpmath.
  close(M(.5, 1, 2), Math.E * 1.2660658777520084);
  close(U(.5, 1, 2), Math.E * .42102443824070834 / Math.sqrt(Math.PI));
});

// Exact rational arithmetic: numerator and denominator as integers.
function ratio(n: bigint, d: bigint): number {
  if (!n) return 0;
  const bits = (v: bigint) => (v < 0n ? -v : v).toString(2).length;
  const s = 64 - bits(n) + bits(d), q = s >= 0 ? (n << BigInt(s)) / d : n / (d << BigInt(-s));
  let v = Number(q), e = -s;
  while (e < -1000) { v *= 2 ** -500; e += 500; }
  while (e > 900) { v *= 2 ** 500; e -= 500; }
  return v * 2 ** e;
}

test("terminating cases against exact rational sums", () => {
  // b = B/4 and x = X/128 are exact.
  let count = 0;
  for (const n of [1, 2, 3, 5, 9, 12, 20, 30, 47]) for (const B of [-376, -190, -120, -74, -48, -37, -36, -13, -4, 1, 2, 4, 6, 9, 30, 120, 401])
    for (const X of [1, 13, 32, 64, 128, 333, 640, 2560, 12800]) {
      const b = B / 4, x = X / 128;
      // U(-n,b,x) = (-1)^n sum C(n,s) (b+s)(b+s+1)...(b+n-1) (-x)^s over 128^n
      let u = 0n, binom = 1n;
      for (let s = 0; s <= n; ++s) {
        let t = binom * BigInt(-X) ** BigInt(s);
        for (let i = s; i < n; ++i) t *= BigInt(32 * (B + 4 * i));
        u += t;
        binom = binom * BigInt(n - s) / BigInt(s + 1);
      }
      close(U(-n, b, x), ratio(n % 2 ? -u : u, 128n ** BigInt(n)), 1e-13, [-n, b, x]);
      if (Number.isInteger(b) && b <= 0 && b > -n) continue;
      for (const y of [X, -X]) {
        // M: Horner's rule on t(j+1)/t(j) = (j-n) x / ((b+j)(j+1))
        let p = 1n, q = 1n;
        for (let j = n - 1; j >= 0; --j) {
          const r = BigInt(j - n) * BigInt(y) * 4n, d = BigInt(B + 4 * j) * BigInt(j + 1) * 128n;
          p = d * q + r * p; q *= d;
        }
        close(M(-n, b, y / 128), q < 0n ? ratio(-p, -q) : ratio(p, q), 1e-13, [-n, b, y / 128]);
        ++count;
      }
    }
  assert.ok(count > 2000);
});

test("conventions at poles, zero and infinity", () => {
  const inf = Infinity, same = (x: number, y: number, z: any) => assert.ok(Object.is(x + 0, y), `${z}: ${x} versus ${y}`);
  // The limit in the infinite argument (or x -> 0+) if there is one, else
  // NaN. SciPy: * other value or NaN, ** does not return.
  for (const [a, b, x, r] of [
    [0, -2, 3, 1] /* inf* */, [1, 0, 0, inf], [-3, -2, 1, inf], [-2, -2, 1.5, 3.625],
    [-1, 2, inf, -inf] /* * */, [-1, 3, inf, -inf] /* * */, [-2, 2, inf, inf], [-2, 2, -inf, inf], [-1, -1, inf, inf], [-1, -1, -inf, -inf] /* * */,
    [-3, -2.5, inf, inf], [-3, -.5, inf, inf], [-3, -.5, -inf, -inf],
    [.5, 2, inf, inf] /* ** */, [-2.5, 2, inf, -inf] /* ** */, [2, -2.5, inf, -inf] /* ** */, [2, 2, -inf, 0], [3, 3, -inf, 0], [.5, 2, -inf, 0],
    [-.5, 2, -inf, inf], [-1.5, -.25, -inf, -inf], [0, 2, inf, 1], [0, 2, -inf, 1],
    [inf, 2, 1, inf] /* * */, [inf, -.5, 1, -inf] /* * */, [inf, 2, -1, 0] /* * */, [inf, .25, -1, NaN], [-inf, 2, -1, inf] /* * */, [-inf, 2, 1, 0] /* * */,
    [-.5, 2, 800, -inf] /* inf* */, [2, inf, 3, 1], [2, -inf, 3, NaN] /* * */, [inf, inf, 1, NaN], [1, inf, inf, NaN], [0, inf, inf, 1],
  ] as number[][]) same(M(a, b, x), r, ["M", a, b, x]);
  for (const [a, b, x, r] of [
    [0, 1, 0, 1], [-1, 1, 0, -1], [-2, 1, 0, 2], [-3, 2, 0, -24] /* inf* */, [-2, 3, 0, 12] /* inf* */, [2, 1, 0, inf], [-.5, 2, 0, -inf] /* inf* */,
    [-.5, 1, 0, -inf] /* inf* */, [-1, 0, 0, 0], [-2, -3, 0, 6], [2, 3, -1, NaN], [2, 3, -inf, NaN], [0, 2, inf, 1],
    [1, 2, inf, 0], [.5, 2, inf, 0] /* * */, [-1, 1, inf, inf], [-.5, 1, inf, inf] /* * */, [inf, 2, 1, 0] /* * */, [-inf, 2, 1, NaN],
    [2, inf, 1, inf], [-.5, inf, 1, -inf] /* * */, [-3, inf, 1, -inf], [2, -inf, 1, 0] /* * */, [-2, -inf, 1, inf], [inf, inf, 1, NaN],
  ] as number[][]) same(U(a, b, x), r, ["U", a, b, x]);
  close(U(2, -1, 0), 1 / 6);
  close(U(-2.9999999999999996, 1e-16, 0), 6.8817841970012505773e-16);
  close(U(-20.25, -19.250000000000004, 0), 909.6372839979938772);
  close(U(-1000, 1.5, 0) / 1e300, inf);
  // Exact zeros, also after Kummer's reflection.
  same(M(-1, -.5, -.5), 0, "zero");
  same(M(-1, 7, 7), 0, "zero");
  same(U(-1, 7, 7), 0, "zero");
});

test("reference values in every region", () => {
  const rows = JSON.parse(readFileSync(join(__dirname, "../../test/scipy_hyp1f1_values.json"), "utf8"));
  assert.ok(rows.length > 100);
  for (const [f, a, b, x, ref] of rows) close((f === "M" ? M : U)(a, b, x), Number(ref), 2e-13, [f, a, b, x]);
});

test("adaptive precision alone, its zeros, and its limit of work", () => {
  const value = (r: [number, number] | null) => r![0] * 2 ** r![1];
  const big = (a: number, b: number, x: number) => value(bigM(dyadic(a), dyadic(b), x));
  close(big(-40.25, .5, 60), -6413846282681.891, 1e-15);
  close(big(-3.5, -245.5, 74), 11.954124061139085, 1e-15);
  assert.deepEqual(bigM(dyadic(-1), dyadic(7), 7), [0, 0]);
  for (const [a, b, x] of [[-2.25, 1.5, 3], [.75, 2, 1.5], [-3.5, 4, 6], [2.5, -3, .5], [-20.75, 8, 11], [.3, 7.000000001, 20]])
    close(value(bigU(a, b, x)), U(a, b, x), 1e-13, [a, b, x]);
  const a = dyadic(-20), b = dyadic(-12);
  close(value(bigTerminating(a, plus(plus(a, b, -1), dyadic(1)), .01)) * .01 ** 20, U(-20, -12, .01), 1e-14);
  // Far outside, a refusal comes after bounded work, not after seconds.
  assert.equal(WORK_MAX, 150000);
  for (const [a, b, x] of [[26.10260941841582, -9685.637171044247, 3395.392312241716], [-3.6485136865080148, -6583.47748548619, 2350.065363181212]])
    assert.ok(Number.isNaN(M(a, b, x)));
  assert.ok(Number.isNaN(U(-1464.0200252624156, -5.185351053300844, 1098.7502288530277)));
});

test("ordinary arguments stay off the slow routes", () => {
  const slow: number[][] = [];
  for (const a of [-20.5, -7.25, -3, -.5, .75, 6, 25]) for (const b of [-29.25, -15.5, -8.25, -2.5, .5, 1, 3, 12.5, 30]) for (const x of [.01, .5, 3.25, 10, 31, 90]) {
    for (const [f, y] of [[M, x], [M, -x], [U, x]] as [typeof M, number][]) {
      status.slow = false;
      f(a, b, y);
      if (status.slow) slow.push([f === M ? 1 : 0, a, b, y]);
    }
  }
  assert.ok(slow.length <= 4, slow.join(" ; "));
  // b < a < 0: Kummer's reflection avoids any recurrence.
  status.slow = false;
  for (const a of [-39.5, -69.5, -127.5]) for (let x = 1; x < 40; ++x) U(a, a - .25, x);
  assert.equal(status.slow, false);
});

test("adjacent doubles at changes of representation", () => {
  function neighbor(x: number, direction: bigint) {
    const v = new Float64Array([x]);
    new BigUint64Array(v.buffer)[0] += direction;
    return v[0];
  }
  function across(f: (z: number) => number, cuts: number[]) {
    for (const x of cuts) {
      close(f(neighbor(x, -1n)), f(x), 2e-11, x);
      close(f(neighbor(x, 1n)), f(x), 2e-11, x);
    }
  }
  across(x => M(.75, 6, x), [-150, -85, -60, -28, 28, 60, 85]);
  across(x => M(-3, 3, x), [-1, 1]);
  across(x => M(-2.5, 3, x), [2, 28, 80]);
  across(b => M(.25, b, -80), [20, 30, 32, 40]);
  across(a => M(a, 3, 4), [-100, -12, -3, .05, 2, 3, 30, 40]);
  across(x => U(.75, 1.25, x), [1e-9, .3, 1, 25]);
  across(b => U(.75, b, .125), [-30, -10, 2, 10, 30]);
  across(b => U(-3.25, b, .5), [-2.25, 1, 2, 3, 4]);
  across(x => U(-1.75, 5, x), [.3, 1, 5, 25]);
  across(a => U(a, 2.25, .125), [-30, -10, -2, .25, 10, 30]);
  across(a => U(a, 2.25, 130), [-40, 40]);
});
