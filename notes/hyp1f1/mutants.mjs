// node notes/hyp1f1/mutants.mjs, after building. Each mutant changes one
// place in the kernel, compiles, runs the committed tests and puts the file back.
// Expected to survive, being below 2e-13 in the value: those marked (=). Their
// safeguards are not needed for the value or the estimates send it on.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const K = "hyp1f1", B = "hyp1f1-big";
const mutants = [
  ["series: mass ignored", K, ["return result(s + err, EPS * (2 + 3 * mass / abs(s)), e);", "return result(s + err, s + err ? EPS * (2 + 3 * mass / abs(s)) : Infinity, e);"], ["return result(s + err, EPS * 2, e);", "return result(s + err, EPS * 2, e);"]],
  ["series: tail bound ignores the sign change of b", K, "  if (!(w > 0) || !(size < goal)) return false;", "  if (!(size < goal)) return false;\n  if (!(w > 0)) return n > z;"],
  ["series: tail ratio not bounded", K, "return q <= .5 || (q < .99 && size < .01 * goal);", "return true;"],
  ["series: low word dropped", K, "t *= termRatio(u + low, x, n, w);", "t *= termRatio(u, x, n, w);"],
  ["series: later hump ignored", K, "return (v + log(m + 2)) / LN2[0];", "return -Infinity;"],
  ["two-word series: low word of a dropped", K, "const ul = tail(a, j, u) + low, uu", "const ul = tail(a, j, u), uu"],
  ["two-word series: error estimate dropped", K, "pair.err = 16 * EPS2 * mass + goal * abs(y);", "pair.err = 0;"],
  ["asymptotic M: neglected part ignored", K, ["if (left > -29) return result(NaN, Infinity);", "base + exp(left) / abs(s) * 2"], ["", "base"]],
  ["asymptotic M, short form: neglected part ignored", K, ["if (left < 1e-13 * abs(s) && ", " + 2 * left / abs(s));"], ["if (", ");"]],
  ["asymptotic M: mass ignored", K, "base = EPS * (4 + 4 * mass / abs(s));", "base = EPS * 4;"],
  ["asymptotic M: truncated early", K, "if (abs(t) < 3e-17 * abs(s) && later", "if (abs(t) < 3e-7 * abs(s) && later"],
  ["asymptotic U: truncated early", K, "if ((abs(next) < 1e-17 * abs(s) && later", "if ((abs(next) < 1e-7 * abs(s) && later"],
  ["asymptotic U: remainder and mass ignored", K, "begin(s, 0, EPS * (2 + 4 * mass / abs(s)) + 3 * abs(next / s));", "begin(s, 0, EPS);"],
  ["descent in b: propagation ignored", K, "return result(y, sigma.v / abs(y) + EPS, e - Math.log2(s) + pair.e);\n}\nconst", "return result(y, EPS, e - Math.log2(s) + pair.e);\n}\nconst"],
  ["(=) descent in b: low word dropped", K, "r = p + low * y + d;", "r = p + d;"],
  ["two-word descent: low word dropped", K, "(a * yl + low * y)", "a * yl"],
  ["Laguerre: propagation ignored", K, "return result(q, SIGMA * sqrt(qq) / abs(q) + EPS, e);", "return result(q, EPS, e);"],
  ["Taylor steps: one word", K, "fl = ((p - q - lost(f, k, q)) + pl) / k;", "fl = 0;"],
  ["terminating U: mass ignored", K, "EPS * (2 + 5 * mass / abs(s)) : Infinity, e);", "EPS : Infinity, e);"],
  ["U recurrence: propagation ignored", K, "return result(t, sigma.v / abs(t) + 100 * EPS, e);", "return result(t, EPS, e);"],
  ["two-word U recurrence: low word dropped", K, "add2(two(q[0], i), [q[1], 0])", "[q[0] + i, 0]"],
  ["connection: cancellation ignored", K, "return result(s, (abs(u) * (em + g) + abs(v) * (en + g)) / abs(s));", "return result(s, EPS);"],
  ["connection: low word dropped", K, "const u = gamma(d, dl) / gamma(c, cl) * m;", "const u = gamma(d, dl) / gamma(c) * m;"],
  ["integral: coarser mesh", K, ["let h = min(.18, 1.35 / (4 + width), .68 / width);", "if (mesh > 5e-15 || (both && meshO > 5e-15 && trial < 2)) continue;"], ["let h = min(.72, 5.4 / (4 + width), 2.7 / width);", ""]],
  ["integral: left tail truncated", K, "for (let n = 0; n <= 6; ++n) {", "for (let n = 0; n <= 0; ++n) {"],
  ["(=) integral: low words dropped", K, "(Al * u + Cl * delta)", "0"],
  ["(=) integral: node errors ignored", K, "state.err = EPS * (2 + noise / total) + mesh;", "state.err = 0;"],
  ["U: reflection skipped", K, "const flip = a <= 0 && (c[0] > 0 || b < 1);", "const flip = false;"],
  ["U: reflected exponent", K, "if (flip) powerFactor(x, d[0], d[1]);", "if (flip) powerFactor(x, d[0] + 1, d[1]);"],
  ["(=) gamma: last coefficient", K, "7.782263439905071e-12", "7.8e-10"],
  ["gamma: sign below zero", K, "return 1 / (p * v);", "return 1 / abs(p * v);"],
  ["gamma: Stirling correction cut", K, "r * (1 / 12 - q * (1 / 360 - ", "r * (1 / 12 - 0 * (1 / 360 - "],
  ["log: low word dropped", K, "return add2(mul2(LN2, [k, 0]), [2 * r[0], 2 * r[1]]);", "return [k * LN2[0] + 2 * r[0], 0];"],
  ["scaling: overflow of a finite value", K, "while (e < -1000 && v) {", "while (e < -1e9 && v) {"],
  ["fallback: accept any estimate", K, "if (err > ACCEPT) return result(NaN, Infinity);", ""],
  ["goal: 1e-6", K, "const GOAL = 1e-13", "const GOAL = 1e-6"],
  ["infinity: sign of a polynomial", K, "(x > 0 && a % 2 ? -1 : 1) * leading", "leading"],
  ["Laguerre: scale lost", K, "if (abs(q) > 1e60) { q *= 2 ** -200; d *= 2 ** -200; e += 200;", "if (abs(q) > 1e60) { q *= 2 ** -200; d *= 2 ** -200;"],
  ["U recurrence: scale lost", K, "e -= Math.log2(k);\n    }\n  };", "}\n  };"],
  ["(=) two-word U recurrence: scale lost", K, "o = [o[0] * k, o[1] * k];\n      e -= Math.log2(k);", "o = [o[0] * k, o[1] * k];"],
  ["terminating U: sign", K, "t *= -termRatio(a + j,", "t *= termRatio(a + j,"],
  ["U at zero: low word dropped", K, "gammaFactor(c0, cl, -1);\n  } else {", "gammaFactor(c0, 0, -1);\n  } else {"],
  ["U at zero: large b by logarithms, estimate ignored", K, ["if (z > 1e15 && a * a < 1e-8 * z) {", "return out.err <= ACCEPT ? scaleB(v, out.e) : NaN;"], ["if (false) {", "return scaleB(v, out.e);"]],
  ["U at zero: estimate ignored", K, "return out.err <= ACCEPT ? scaleB(v, out.e) : NaN;", "return scaleB(v, out.e);"],
  ["U at zero: large b without the correction", K, "product.m *= 1 - (b < 1", "product.m *= 1 - 0 * (b < 1"],
  ["U at zero: pole only where c is a double", K, "if (Number.isInteger(f) && !tail(p, -q, f)) return 0;", "if (!cl && pole(c0)) return 0;"],
  ["U at zero: pole wherever two words of c are integers", K, "if (Number.isInteger(f) && !tail(p, -q, f)) return 0;", "if (Number.isInteger(c0) && Number.isInteger(cl)) return 0;"],
  ["U at zero: side of the third word ignored", K, "!== (tail(u, sl, rl) < 0) ?", "?"],
  ["Gamma: the parity of the low word ignored", K, "(n % 2 + k % 2) % 2 ? -1 : 1", "n % 2 ? -1 : 1"],
  ["U: subnormal a not scaled", K, "if (a < 0 && a > -TINY) return tinyA(a, b, x);", ""],
  ["U: subnormal a, cancellation with 1 ignored", K, "return err * abs(w) <= ACCEPT * abs(u) ? u : NaN;", "return u;"],
  ["steps of the two-word series not counted", K, "if ((j & 255) === 255) status.steps += 1024;", ""],
  ["steps of the recurrences for U not counted", K, ["status.steps += n + s;", "status.steps += 8 * n;"], ["", ""]],
  ["steps not looked at", "numpy", "confluent.steps > 50000 || ", ""],
  ["infinity: sign of the gamma function", K, "a < 0 && floor(a) % 2 !== 0 ? -1 : 1", "a < 0 && floor(a) % 2 !== 0 ? 1 : 1"],
  ["(=) asymptotic M tried from x = 12", K, "if (x > 28 && !ends", "if (x > 12 && !ends"],
  ["(=) asymptotic U tried from x = 12", K, "if (x > 25 && abs(a * c[0])", "if (x > 12 && abs(a * c[0])"],
  ["integral: mesh wider by a quarter", K, "let h = min(.18, 1.35 / (4 + width), .68 / width);", "let h = min(.225, 1.7 / (4 + width), .85 / width);"],
  ["integral: right side cut for a small A", K, "(side > 0 ? f * z < 1e-19 * other : f", "(side > 0 ? true : f"],
  ["(=) connection: low word of the exponent dropped", K, "dl ? pow(x, d) * (1 + dl * log(x)) : pow(x, d)", "pow(x, d)"],
  ["U recurrence: rounding of c dropped", K, "const cl = tail(x, r, c) + (tail(q[0], s + i, r) + q[1]);", "const cl = 0;"],
  ["(=) U recurrence: rounded 1/x", K, "g = o / x, bj", "g = o * y, bj"],
  ["pole of M", K, "if (pole(b) && !(ends && b <= a)) return Infinity;", "if (pole(b)) return Infinity;"],
  ["term ratio: overflowing products", K, "if (abs(u) < Infinity && abs(v) < Infinity) return u / v;", "return u / v;"],
  ["(=) two-word series: overflowing products", K, "if (max(abs(a), 1) * max(z, 1) > 1e280 || abs(b) > 1e280) return false;", ""],
  ["recurrences: the variances' own rounding ignored", K, "NOISE = 2 ** -50;", "NOISE = 0;"],
  ["infinity: a polynomial at b = -inf", K, "|| x === 0 || pole(a) ? 1 : NaN;", "|| x === 0 ? 1 : NaN;"],
  ["U at zero: polynomial by gammas", K, "if (pole(a) && a >= -30) {", "if (false) {"],
  ["asymptotic M: exponent not normalized", K, "[p, pl] = two(p0, tail(a, -b, p0) + low)", "[p, pl] = [p0, tail(a, -b, p0) + low]"],
  ["big: cancellation not measured", B, "const size = lg(S) - F, got = size - err;", "const size = lg(S) - F, got = prec;"],
  ["big: tail bound ignores the sign change of b", B, "if (!(bv[0] + j > 0)) return late", "if (!(bv[0] + j > 0)) return true || late"],
  ["big: exact zero not recognized", B, "return { m: 0n, e: 0 };\n    F +=", "return null;\n    F +="],
  ["big: cancellation of the two solutions not measured", B, "if (got >= want) return r;", "return r;"],
  ["big: integer b too far away, neighbors not compared", B, ["for (let h = 80; h < 500; h += 70) {", "if (s.m && (!d.m || size(d) < size(s) - 60))"], ["for (let h = 20; h < 500; h += 70) {", "if (true)"]],
  ["big: powers in Stirling's series lose digits", B, "r = mul(r, r2, W);", "r = mul(r, r2, 40);"],
  ["big: work cap removed", B, "export const WORK_MAX = 150000;", "export const WORK_MAX = 1e12;"],
];
let survived = 0;
for (const [name, file, from, to] of mutants) {
  const path = "src/runtime/" + file + ".ts", source = readFileSync(path, "utf8");
  let text = source;
  for (const [i, f] of [from].flat().entries()) {
    assert.equal(source.split(f).length, 2, "does not apply once: " + name);
    text = text.replace(f, () => [to].flat()[i]);
  }
  try {
    writeFileSync(path, text);
    // (a type error is no fault caught: the file is written all the same)
    spawnSync("node_modules/.bin/tsc", ["-p", "."], { encoding: "utf8" });
    const r = spawnSync(process.execPath, ["--test", "dist/test/scipy-hyp1f1.test.js"], { encoding: "utf8", timeout: 120000 });
    const failed = [...new Set(r.stdout.split("\n").filter(l => /^✖/.test(l) && !/failing/.test(l)).map(l => l.slice(0, 70)))];
    if (!/^ℹ tests/m.test(r.stdout)) failed.push("NO TESTS RAN");
    if (!r.status) ++survived;
    console.log(r.status ? "caught  " : "SURVIVED", name, "|", failed.slice(0, 2).join(" | "));
  } finally {
    writeFileSync(path, source);
  }
}
spawnSync("node_modules/.bin/tsc", ["-p", "."], { stdio: "inherit" });
console.log(mutants.length, "mutants,", survived, "survived");
