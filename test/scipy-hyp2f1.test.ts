import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hyp2f1, hyp2f1Array, hyp2f1Tiers } from "../src/runtime/hyp2f1";

test("hyp2f1: SciPy's conventions, mpmath's values and the identities", () => {
  const cases = join(__dirname, "../../test/scipy_hyp2f1");
  const result = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), cases + ".py"], { encoding: "utf8" });
  assert.equal(result, readFileSync(cases + ".out", "utf8"));
});

test("hyp2f1 admits its columns before the kernel starts", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const session = notebookSession(() => {}, { captureStreams: true });
  await session.ready;
  await session.handle({ id: 1, code: `
import numpy as np
import scipy.special as sc
x = np.full(32, .5)
def attempt():
    try:
        sc.hyp2f1(x, x, x + 1, x)
    except MemoryError as exc:
        return str(exc)
    return "ok"
def columns():
    from _numpy import _hyp2f1_array
    out = []
    for cols in ((), (x,), (x, x, x), (x, x, x, x, x), (x, x, x, 1), (x, x, x, x[:5]), (x, x, x, x)):
        try:
            _hyp2f1_array(*cols)
            out.append("ok")
        except TypeError:
            out.append("TypeError")
    return " ".join(out)
` });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const attempt = Obj.callObj(Obj.getattr(main, "__getitem__"), ["attempt"]);
  const saved = ARRAY_LIMITS.bytes, need = 32 * 6 * 16;
  try {
    ARRAY_LIMITS.bytes = need - 1;
    hyp2f1Tiers.fill(0);
    assert.match(Obj.callObj(attempt, []), /^scipy\.special\.hyp2f1 needs .* of working memory/);
    assert.equal(hyp2f1Tiers.reduce((s, v) => s + v, 0), 0);
    ARRAY_LIMITS.bytes = need;
    assert.equal(Obj.callObj(attempt, []), "ok");
    assert.equal(Obj.callObj(Obj.callObj(Obj.getattr(main, "__getitem__"), ["columns"]), []),
      "TypeError ".repeat(6) + "ok"); // (the private helper checks its arguments itself)
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
});

// The tier that gives each value: closed form, doubles, pairs, integers, refused
function tierOf(...t: [number, number, number, number]): number {
  hyp2f1Tiers.fill(0);
  hyp2f1(...t);
  return hyp2f1Tiers.findIndex((v) => v > 0);
}

test("hyp2f1: each region takes its route", () => {
  for (const [t, tier] of [
    [[1.5, 2.25, 2.25, 0.3], 0], [[1.5, 2.25, 4.5, 1], 0], // (1 - x)^-a, Gauss's sum
    [[1.5, 2.25, 3.1, -0.3], 1], [[1.5, 2.25, 3.1, 0.75], 1], [[1.5, 2.25, 3.1, 0.99], 1], // the series, 1 - x
    [[1.5, 2.25, 3.1, -0.9], 1], [[2.1, 5.4, 1.7, -0.7], 1], [[1.5, 2.3, 3.1, -40], 1], // Pfaff, and then 1 - z
    [[1.5, 2.25, 4.75, 0.99], 1], [[1.5, 2.5, 3.1, -40], 1], [[2.5, 3.5, 4, 0.99], 1], // the logarithms, integer differences 1, 1, -2
    [[1.5, 2.25, 4.75 + 1e-6, 0.99], 2], [[1.5, 2.5 + 1e-10, 3.1, -40], 2], [[1.5, 2.25, 4.750000000000002, 0.99], 2], // next to them
    [[-20, 21, 1, 0.3], 2], [[-150, 151, 1, 0.5], 2], [[-7.5, 8.25, 1, 0.45], 2], [[-1000, 1001, 1, 0.3], 2], // cancellation; polynomials by the recurrence in the degree
    [[1e-162, 1e-162, 5e-324, 0.5], 3], [[-2, 1e-300, 3e-310, 0.5], 3], // products that would be subnormal
    [[-77.33172991893437, -266.9868701587384, 362.7837167143655, 0.995028649829881], 2], [[-36.670295488465634, -49.65879888068646, 41.7847903024421, 0.9999999930283656], 2],
    [[24.4, 26.3, -1500.3, 0.9], 4], // too much work
  ] as [[number, number, number, number], number][]) assert.equal(tierOf(...t), tier, t.join(", "));
});

// The integer tier bounds its error: hold the others to it over seeded families, by plain relative error at the
// exact inputs. A large condition number excuses nothing.
test("hyp2f1: doubles and pairs agree with the integer tier", () => {
  let seed = 4242;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const u = (lo: number, hi: number) => lo + (hi - lo) * rnd(), ten = (lo: number, hi: number) => 10 ** u(lo, hi);
  const whole = (lo: number, hi: number) => Math.round(u(lo, hi)), sign = () => (rnd() < 0.5 ? -1 : 1);
  const near = () => sign() * ten(-17, -1), any = () => (rnd() < 0.5 ? u(-1, 1) : -ten(-1, 3));
  type Row = [number, number, number, number];
  const families: Record<string, [number, () => Row]> = {
    box: [1200, () => [u(-10, 10), u(-10, 10), u(-10, 10), u(-1, 1)]],
    far: [1200, () => [u(-10, 10), u(-10, 10), u(-10, 10), -ten(0, 3)]],
    near1: [1200, () => [u(-10, 10), u(-10, 10), u(-10, 10), 1 - ten(-14, -0.3)]],
    halves: [1200, () => [whole(-20, 20) / 2, whole(-20, 20) / 2, whole(-20, 20) / 2, any()]],
    tenths: [1200, () => [whole(-100, 100) / 10, whole(-100, 100) / 10, whole(-100, 100) / 10, any()]],
    sInteger: [1200, () => { const a = u(-10, 10), b = u(-10, 10); return [a, b, a + b + whole(-9, 9), u(0.5, 1)]; }],
    sNear: [1200, () => { const a = u(-10, 10), b = u(-10, 10); return [a, b, a + b + whole(-9, 9) + near(), 1 - ten(-9, -0.3)]; }],
    // (c - a - b half an ulp off an integer, next to a pole of Gamma(a))
    sIntegerPole: [1200, () => { const a = -whole(0, 9) + sign() * ten(-10, -2), b = u(-10, 10); return [a, b, a + b + whole(-9, 9), u(0.76, 1)]; }],
    abInteger: [1200, () => { const a = whole(-640, 640) / 64; return [a, a + whole(-9, 9), u(-10, 10), -ten(0, 4)]; }],
    abNear: [1200, () => { const a = u(-10, 10); return [a, a + whole(-9, 9) + near(), u(-10, 10), -ten(0, 4)]; }],
    // larger parameters, on and next to the integers: F is far below the two terms that cancel
    halvesNearOne: [600, () => { const a = whole(-160, 160) / 2, b = whole(-160, 160) / 2; return [a, b, a + b + whole(-20, 20), u(0.6, 1)]; }],
    abHalves: [600, () => { const a = whole(-160, 160) / 2; return [a, a + whole(-20, 20), whole(-160, 160) / 2, -ten(0, 4)]; }],
    abNearBig: [300, () => { const a = u(-80, 80); return [a, a + whole(-20, 20) + (rnd() < 0.5 ? 0 : near()), u(-80, 80), -ten(0, 4)]; }],
    cPole: [1200, () => [u(-10, 10), u(-10, 10), -whole(0, 12) + near(), u(-4, 1)]],
    aPole: [1200, () => [-whole(0, 9) + near(), u(-10, 10), u(-10, 10), u(-4, 1)]],
    polynomial: [1200, () => [-whole(1, 60), u(-10, 10), u(-10, 10), u(-2, 2)]],
    integers: [300, () => { const a = -whole(10, 300); return [a, -whole(1, 300), a - whole(1, 20), any()]; }],
    integersAndHalf: [300, () => { const a = -whole(10, 300); return [a, -whole(1, 300), a + whole(-20, 20) + 0.5, any()]; }],
    negative: [200, () => [-u(10, 400), -u(10, 400), -u(10, 400), u(-2, 0.95)]],
    negativeNear: [100, () => { const a = -u(10, 300); return [a, a + u(-20, 20), a + u(-20, 20), u(-2, 0.95)]; }],
    negativeC: [200, () => [u(-50, 50), u(-50, 50), -u(10, 400), u(-2, 0.95)]],
    rising: [200, () => [ten(2, 3), -u(20, 350), u(-5, 5), u(-0.9, 0.9)]],
    large: [150, () => [sign() * ten(0, 2.5), sign() * ten(0, 2.5), sign() * ten(0, 2.5), u(-1.5, 0.9)]],
  };
  for (const [name, [count, family]] of Object.entries(families)) {
    let compared = 0;
    for (let i = 0; i < count; i++) {
      hyp2f1Tiers.fill(0);
      const t = family(), y = hyp2f1(...t);
      const tight = hyp2f1Tiers[2] > 0, z = hyp2f1(...t, 2); // (from pairs: the same double, or its neighbour)
      if (typeof y !== "number" || typeof z !== "number") {
        assert.equal(name, "large", `${name} refused ${t}`);
        continue;
      }
      if (!Number.isFinite(z) || z === 0) { // (nothing to compare: SciPy's convention, or an overflow)
        assert.ok(Object.is(y + 0, z + 0), `${name}: ${t.join(", ")}: ${y} for ${z}`);
        continue;
      }
      compared++;
      const e = Math.abs(y - z) / Math.abs(z);
      assert.ok(e <= (tight ? 2.3e-16 : 1e-13), `${name}: ${t.join(", ")}: ${y} for ${z}, relative error ${e}`);
    }
    assert.ok(compared > count / 3, name);
  }
});

// c < 0 with |c| large: the terms fall below the smallest double and grow back past k = -c, to 1e226. And a term is
// small, but not yet the last large one, just after a factor a + k has turned positive. Values: Arb's.
test("hyp2f1: terms that grow back, tails that count, and a near-integer", () => {
  for (const [t, ref] of [
    [[-5.98194551679879, -11.881520879215005, -738.6312722964366, 0.7061230870523487], -6.030084707437667e226],
    [[1.8452062671731695, -8.795652396541612, -867.1502147158601, 0.562556349344089], -1.4038675252080022e74],
    // (the pairs' tail in doubles dominates the error here: its part of the estimate decides)
    [[952.2689342205772, -60.66746711730957, -4.409417808055878, -0.4975357174873352], -1.13058121768761e91],
    [[18.51149871945381, 44.71583366394043, -365.06786823272705, -0.47959885597229013], 3.123253397520503],
    // (a - b is 1.9e-6 from an integer: its digits below that must survive)
    [[-21.730806471885096, -5.730804578674671, 68.09145529831707, -12.55322560286083], 68.35319269043498],
  ] as [[number, number, number, number], number][]) {
    const y = hyp2f1(...t);
    assert.ok(typeof y === "number" && Math.abs(y / ref - 1) < 1e-14, `${String(y)} for ${ref}`);
  }
});

// Every factor of a value can leave the range of a double, or lose digits as a subnormal, where the value does not:
// (1 - x)^-a, the gammas, b x / c, the terms. Values: Arb's.
test("hyp2f1: factors far smaller and larger than the value", () => {
  for (const [t, ref] of [
    // x < -0.3 with (1 - x)^-a below 1e-290
    [[1.75, 0.25, 1.25, -4.864415030613246e183], 1.0465580198798573e-46],
    [[1.5, 0.25, 2, -3e214], 2.6739345356236046e-54],
    [[3, 0.25, 1.5, -5e106], 1.6627787580880184e-27],
    [[2.986388152031415, 0.6273893405538666, 7.759015937105184, -2.24078291007262e108], 2.1750969786770518e-68],
    [[7.828902317239366, 37.49267073047176, 13.691883234562416, -427760757.3849725], 1.0180612294952028e-72],
    [[39.5, 30.25, 12.7, -100000000], 2.6038560659878736e-260],
    [[1.0181847042654713, 3.208135929877646, 1.2074989509009812, -2.954701743525713e100], 4.2562216986539427e-104],
    [[650.5, 640.25, 600.5, -1.75], 6.169248915431825e-307],
    // a - b an integer there: the interpolation next to it is all that is left
    [[-2.5, 1.5, 9, -4e100], 7.340926999303926e249],
    // b x and c far below 1
    [[-1, 1e-160, 5e-324, 1e-160], -2023.0225330731062],
    [[-1, 1.7739892932710565e-300, 2.1169897946881692e-305, 1.193349814859736e-5], 8.143994494988055e-18],
    [[-1, 1e200, 1e305, -3e110], 300001],
    [[1e-162, 1e-162, 5e-324, 0.5], 1.1402945512189422],
    [[-2, 1e-300, 3e-310, 0.5], -2499999999.0000076],
    [[0.75, -0.5, -0.25, -1e300], -1e150],
    // large c, high degrees and x next to 1, computed without the integers
    [[1, 0.5, 1000, 0.95], 1.0004756778069037],
    [[1, 0.5, 241, 0.9999], 1.0020874725910913],
    [[-700, 701, 1, 0.9], -0.028762888788256873],
    [[-1000, 1001, 1, 0.3], -0.025950888594086036],
    [[-36.670295488465634, -49.65879888068646, 41.7847903024421, 0.9999999930283656], 6800803204.132269],
    // the limits on what is added, in doubles
    [[6.627207335740287, 8.830677287828443, 24.480720257569534, 0.917386437914378], 24.918307688890497],
    [[9.82872859586529, 4.143231364307759, -9.679809626168565, -1.0000000000000004], 5.313531860783892],
  ] as [[number, number, number, number], number][]) {
    const y = hyp2f1(...t);
    assert.ok(typeof y === "number" && Math.abs(y / ref - 1) < 1e-14, `${t.join(", ")}: ${String(y)} for ${ref}`);
  }
  // (a result that is itself subnormal has only its own digits)
  assert.ok(Math.abs((hyp2f1(1.5, 2, 3.5, -2.223303210895207e215) as number) / 5e-324 - 11.37) < 0.5);
  assert.equal(Math.abs(hyp2f1(-39, 31.5, 26.5, 0.9999999999999999) as number), 0); // (about 1e-540)
  // the integers' error bound itself passes through 2^-1074 on the way to these, and must not be lost there: refused, or right
  for (const [t, ref] of [
    [[-143.23519600589447, -65.43033722333175, -909.7011551227444, 0.9541201635112309], Infinity],
    [[-71.91050810205178, 19.66001647489576, -997.3844456960621, 0.9324413185303841], Infinity],
    [[-10.76440791422036, -934.6321474964496, -1725.9271415174321, -18.54137894732487], -Infinity],
    [[-647.6410169052941, -10.282197419624175, -2399.376421643702, -223.2068912786961], -Infinity],
  ] as [[number, number, number, number], number][]) {
    const y = hyp2f1(...t);
    assert.ok(typeof y !== "number" || y === ref, `${t.join(", ")}: ${String(y)} for ${ref}`);
  }
});

// (1 - x)^p far outside the range of a double: b = c or a = c, and Euler's transformation (c - a = -n). The logarithm
// of each value is past +-5e15.
test("hyp2f1: a power with a huge exponent is 0 or infinite", () => {
  for (const [t, ref] of [
    [[1.876278893315569e17, 6.29, 6.29, 0.9], Infinity], [[-5.230107250513096e19, 6.85, 6.85, -0.5], Infinity],
    [[1e31, 1, 1, 0.5], Infinity], [[1e40, 2.5, 2.5, 0.5], Infinity], [[-1e40, 2.5, 2.5, 0.5], 0], [[3, 1e40, 3, -0.5], 0],
    [[3, -1e89, 3, -0.5], Infinity], [[1e16, 2.5, 2.5, 0.75], Infinity], [[1e16, 2.5, 2.5, -0.75], 0],
    [[26, 6.18534948433884e17, 18, 0.6295835647597463], Infinity], [[2, 1.4631053840996403e19, 1, 0.2710879154948498], Infinity],
    [[10.5, 1.3245614609026185e21, 6.5, -0.7811232931660705], 0], [[26.5, 1.9556198378034906e39, 17.5, 0.014958485727611937], Infinity],
  ] as [[number, number, number, number], number][]) assert.equal(Math.abs(hyp2f1(...t) as number), ref, t.join(", "));
});

// x > 1 where c - a or c - b is -n and c - a - b an integer past 2^53, which may need two words: the integer powers of
// 1 - x are not infinite. Values from mpmath, 6000 bits;
// at a pole of 1/Gamma(c) the sign rule for smaller b.
test("hyp2f1: x > 1 with an integer c - a - b that is no double", () => {
  for (const [t, ref] of [
    [[4, 1e16, 3, 2], -6666666666666665.7], [[1e16, 4, 3, 2], -6666666666666665.7], [[5, 1e16, 3, 2], 3.3333333333333323e31],
    [[1.5728814227785376e17, 12, 3, 2], -1.5114997716755649e150], [[25, 1.4709179453043885e17, 16, 2], -3.4782429996257064e145],
    [[4, 1e16, 3, 2.00000000000005], -7.689556634389604e-203], [[4, 1e16, 3, 1.99999999999995], -6.274638579777736e232],
    [[4, 1e16, 3, 3], 0], [[4, 1e17, 3, 1.5], -Infinity], [[3.5, 1e16, 2.5, 1.000000000000002], -Infinity],
    [[4, 1e15, -3, 2], -Infinity], [[4, 1e16, -3, 2], -Infinity], [[4, 1e16, -2, 2], Infinity],
  ] as [[number, number, number, number], number][]) {
    const y = hyp2f1(...t) as number;
    assert.ok(Number.isFinite(ref) && ref ? Math.abs(y / ref - 1) < 1e-14 : y === ref, `${t.join(", ")}: ${String(y)} for ${ref}`);
  }
  // 1e16 - 3 terms, and also no double: refused, not infinite
  for (const t of [[1e16, 2, 3, 2], [2, 1e16, 3, 2]] as [number, number, number, number][]) assert.equal(typeof hyp2f1(...t), "symbol", t.join(", "));
});

// a polynomial with b = -a at an infinite x: the sign of its last term (SciPy has nan, or the same infinity)
test("hyp2f1: b = -a at infinity", () => {
  for (const [a, c, up, down] of [[3, -1.5, -1, 1], [3, 0.5, -1, 1], [4, 2.5, 1, 1], [4, -0.5, -1, -1], [5, -2.5, 1, -1]]) {
    for (const t of [[a, -a, c], [-a, a, c]] as [number, number, number][]) {
      assert.equal(hyp2f1(...t, Infinity), up * Infinity, t.join(", "));
      assert.equal(hyp2f1(...t, -Infinity), down * Infinity, t.join(", "));
    }
  }
  // of any degree, and with the sign of the factors c + k < 0
  for (const [a, c, up, down] of [[9999, 0.5, -1, 1], [10000, 10001.5, 1, 1], [10000, 0.5, 1, 1], [10001, 0.5, -1, 1], [10001, -3.5, -1, 1], [10001, -4.5, 1, -1], [1e17, 2.5, 1, 1]])
    for (const t of [[a, -a, c], [-a, a, c]] as [number, number, number][])
      assert.deepEqual([hyp2f1(...t, Infinity), hyp2f1(...t, -Infinity)], [up * Infinity, down * Infinity], t.join(", "));
  assert.ok(Number.isNaN(hyp2f1(3, -3, Infinity, Infinity))); // (no limit)
});

// Values from Arb. A first term that underflows and grows back; 1/Gamma(c) at a subnormal c; parameters whose sum
// overflows, where the value is a polynomial of degree 1 or refused.
test("hyp2f1: factors past the ends of the doubles", () => {
  for (const [t, ref] of [
    [[1e-200, 1e-125, -750.5, 0.75], -3.7689234595121774e30], [[-1.63429139967244e-151, 3.1587014853196676e-197, -1062.7151194892267, 0.7004372908328003], 1.420928852781172e42],
    [[8.237707549790993e-191, -8.192470360852541e-148, -1012.5283953763571, 0.7435776382172978], 2.2755935854003707e128],
    [[1e-200, 1e-125, 2.5, 0.75], 1], [[233, -233.5, 5e-324, 1], -27.069852370267346], [[-1, 1e308, 9e307, 0.9], 1.9680384109101405e-17],
  ] as [[number, number, number, number], number][])
    for (const mode of [0, 1]) {
      const y = hyp2f1(...t, mode) as number;
      assert.ok(Math.abs(y / ref - 1) < 1e-13, `${t.join(", ")}: ${String(y)} for ${ref}`);
    }
  for (const t of [[2, 1e308, 9e307, 0.5], [1e308, 1e308, 1e308, 0.5]] as [number, number, number, number][]) assert.equal(typeof hyp2f1(...t), "symbol", t.join(", "));
});

// An interrupt is seen between elements, and inside one that takes long in the integers.
test("hyp2f1 polls for interruption", () => {
  const ops = require("../src/runtime/ops"), saved = ops.pollInterrupt;
  const polls = (n: number, t: [number, number, number, number], stop = Infinity): number => {
    let count = 0;
    ops.pollInterrupt = () => { if (++count >= stop) throw new Error("interrupted"); };
    const [a, b, c, x] = t.map((v) => new Float64Array(n).fill(v)), out = new Float64Array(n);
    try { hyp2f1Array(a, b, c, x, out); } finally { ops.pollInterrupt = saved; }
    return count;
  };
  assert.equal(polls(8192, [1.5, 2.25, 3.1, 0.3]), 8); // every 1024 elements in doubles
  assert.ok(polls(512, [-100, 101, 1, 0.4]) >= 8); // every 64 in pairs
  assert.ok(polls(1, [-143.23519600589447, -65.43033722333175, -909.7011551227444, 0.9541201635112309]) >= 5); // and every 1024 terms of the integers
  assert.throws(() => polls(8192, [1.5, 2.25, 3.1, 0.3], 3), /interrupted/);
  assert.throws(() => polls(1, [-143.23519600589447, -65.43033722333175, -909.7011551227444, 0.9541201635112309], 3), /interrupted/);
});
