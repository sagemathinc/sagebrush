// node notes/hyp2f1/cross.mjs SEED N [FAMILY...]: the kernel against its integer tier (which bounds its error), over random
// families, by plain relative error at the exact inputs. Two infinities or zeros count as unchecked.
import { createRequire } from "node:module";
const h = createRequire(import.meta.url)("../../dist/src/runtime/hyp2f1.js");
let sd = BigInt(+process.argv[2] * 7919 + 1);
const rnd = () => { sd = (sd * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return Number(sd >> 11n) / 2 ** 53; };
const u = (lo, hi) => lo + (hi - lo) * rnd(), R = (r) => [u(-r, r), u(-r, r), u(-r, r)], sg = () => (rnd() < 0.5 ? -1 : 1);
const W = (l, h) => Math.round(u(l, h)), H = (l, h) => W(2 * l, 2 * h) / 2, ten = (l, h) => 10 ** u(l, h), X = () => (rnd() < 0.5 ? u(-1, 1) : -ten(-1, 3));
const near = () => sg() * ten(-17, -1), dec = () => W(-100, 100) / 10;
const F = {
  box: () => [...R(10), u(-1, 1)], far: () => [...R(10), -ten(0, 3)], near1: () => [...R(10), 1 - ten(-14, -0.3)],
  half: () => [H(-10, 10), H(-10, 10), H(-10, 10), X()], tenths: () => [dec(), dec(), dec(), rnd() < 0.5 ? W(-99, 99) / 100 : -W(1, 500) / 10],
  halfBig: () => [H(-80, 80), H(-80, 80), H(-80, 80), X()],
  sInteger: () => { const a = u(-10, 10), b = u(-10, 10); return [a, b, a + b + W(-9, 9), u(0.5, 1)]; },
  sIntegerPole: () => { const a = -W(0, 9) + sg() * ten(-10, -2), b = u(-10, 10); return [a, b, a + b + W(-9, 9), u(0.76, 1)]; },
  sHalves: () => { const a = H(-80, 80), b = H(-80, 80); return [a, b, a + b + W(-20, 20), u(0.6, 1)]; },
  sNearBig: () => { const a = u(-80, 80), b = u(-80, 80); return [a, b, a + b + W(-20, 20) + (rnd() < 0.5 ? 0 : near()), rnd() < 0.5 ? u(0.6, 1) : 1 - ten(-9, -0.5)]; },
  abHalves: () => { const a = H(-80, 80); return [a, a + W(-20, 20), H(-80, 80), -ten(0, 4)]; },
  abNearBig: () => { const a = u(-80, 80); return [a, a + W(-20, 20) + (rnd() < 0.5 ? 0 : near()), u(-80, 80), -ten(0, 4)]; },
  sNear: () => { const a = u(-10, 10), b = u(-10, 10); return [a, b, a + b + W(-9, 9) + near(), 1 - ten(-9, -0.3)]; },
  abNear: () => { const a = u(-10, 10); return [a, a + W(-9, 9) + near(), u(-10, 10), -ten(0, 4)]; },
  cPole: () => [u(-10, 10), u(-10, 10), -W(0, 12) + near(), u(-4, 1)],
  caPole: () => { const c = u(-10, 10); return [c + W(0, 9) + near(), u(-10, 10), c, u(-4, 1)]; },
  aPole: () => [-W(0, 9) + near(), u(-10, 10), u(-10, 10), u(-4, 1)],
  mid: () => [...R(60), u(-1.5, 1)], tiny: () => [near(), near(), near(), u(-3, 1)],
  polynomial: () => [-W(1, 60), u(-10, 10), u(-10, 10), u(-2, 2)], polyInteger: () => [-W(1, 60), W(-60, 60), H(-60, 60) + 0.5 * W(0, 1), H(-4, 4) / 8],
  negative: () => [-u(10, 400), -u(10, 400), -u(10, 400), u(-2, 1)], negativeAC: () => { const a = -u(10, 400); return [a, u(-20, 20), a + u(-20, 20), X()]; },
  negativeC: () => [u(-50, 50), u(-50, 50), -u(10, 400), X()], negativeABC: () => { const a = -u(10, 400); return [a, a + u(-9, 9), a + u(-9, 9), X()]; },
  integers: () => { const a = -W(10, 400); return [a, rnd() < 0.5 ? -W(1, 400) : W(1, 100), a - W(1, 20), X()]; },
  integersC: () => { const a = -W(10, 400); return [a, -W(1, 400), a + W(-20, 20) + 0.5, X()]; },
  // factors out of a double's range
  farPower: () => [u(0, 40), u(0, 40), u(0, 40), -ten(6, 12)], farthest: () => [...R(10), -ten(6, 300)],
  tinyAll: () => [u(0.1, 5), u(0.1, 5), sg() * ten(-323, -280), sg() * ten(-323, -280)], small: () => [sg() * ten(-70, 1), sg() * ten(-70, 1), sg() * ten(-45, 1), X()],
  // x next to 1, polynomials of high degree, large c
  clustered: () => [...R(50), 1 - ten(-15, -1)], legendre: () => { const n = W(1, 400); return [-n, n + 1, W(1, 3), u(-1, 1)]; },
  jacobi: () => { const n = W(1, 300), p = u(-5, 50); return [-n, n + p + u(-5, 50), p + 1, u(0, 1)]; }, polyWide: () => [-W(1, 300), u(-300, 300), u(-300, 300), sg() * ten(-3, 3)],
  eulerPoly: () => { const c = u(-30, 30); return [c + W(1, 200), u(-30, 30), c, X()]; }, largeC: () => [sg() * ten(-1, 2), sg() * ten(-1, 2), ten(2, 6), 1 - ten(-12, 0)],
  risingRatio: () => [ten(2, 3), -u(20, 350), u(-5, 5), u(-0.9, 0.9)], large: () => [sg() * ten(0, 3), sg() * ten(0, 3), sg() * ten(0, 3), u(-1.5, 1)],
};
const only = process.argv.slice(4);
for (const n of only.length ? only : Object.keys(F)) {
  const N = +process.argv[3], bad = [];
  let refused = 0, skip = 0, over = 0, worst = 0, at = "", slow = 0, slowAt = "", total = 0;
  h.hyp2f1Tiers.fill(0);
  const tiers = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const t = F[n](), t0 = performance.now(), y = h.hyp2f1(...t), ms = performance.now() - t0;
    h.hyp2f1Tiers.forEach((v, j) => (tiers[j] += v));
    h.hyp2f1Tiers.fill(0);
    total += ms;
    if (ms > slow) slow = ms, slowAt = t.join(" ");
    if (typeof y !== "number") { refused++; continue; }
    const z = h.hyp2f1(...t, 2);
    h.hyp2f1Tiers.fill(0);
    if (typeof z !== "number" || (y === z && (y === 0 || Math.abs(y) === Infinity))) { skip++; continue; }
    const e = y === z ? 0 : Math.abs(y - z) / Math.abs(z);
    if (!(e <= worst)) worst = e, at = [...t, y, z].join(" ");
    if (!(e <= 1e-13)) over++;
    if (!(e <= 1e-10)) bad.push([...t, y, z].join(" "));
  }
  console.log(n.padEnd(12), N, "refused", refused, "unchecked", skip, "above 1e-13:", over, "above 1e-10:", bad.length, "worst", worst.toExponential(1), "tiers", tiers.join("/"),
    "mean us", (total * 1000 / N).toFixed(1), "slowest ms", slow.toFixed(1), slowAt, "| worst at", at);
  for (const b of bad.slice(0, 3)) console.log("   BAD", b);
}
