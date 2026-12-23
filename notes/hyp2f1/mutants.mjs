// node notes/hyp2f1/mutants.mjs: plant each mutant in src/runtime/hyp2f1.ts, build, and expect the suite to
// fail. The source is restored at the end.
import { execSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/runtime/hyp2f1.ts", source = readFileSync(FILE, "utf8");
const MUTANTS = [
  ["wrong region threshold: the interpolation next to integers starts too wide", "const h = 2 ** -(17 +", "const h = 2 ** -(5 +"],
  ["wrong region threshold: near-integers taken for integers", ["abs(off) > 2 ** -54 * abs(c)", "DRIFT = off === 0 ? 0 :"], ["abs(off) > 2 ** -34", "DRIFT = off < 9 ? 0 :"]],
  ["dropped sign: (-w)^m in the logarithmic sum", "* (m & 1 ? 1 : -1)", "* -1"],
  ["missing degenerate case: no interpolation", "if (abs(d) >= h) return reflectPair(", "if (abs(d) >= 0) return reflectPair("],
  ["missing degenerate case: no logarithmic sum", "if (abs(off) > 2 ** -54 * abs(c)) {", "if (abs(off) >= 0) {"],
  ["off by one: the finite sum of the logarithmic case", "for (let k = 0; k < m; k++) {\n      y += t;", "for (let k = 0; k < m - 1; k++) {\n      y += t;"],
  ["off by one: Gamma's recurrence in pairs", "for (let j = n > 0 ? 1 : n; n > 0 ? j < n : j <= 0; j++) {\n    // (the", "for (let j = n > 0 ? 1 : n; n > 0 ? j < n - 1 : j <= 0; j++) {\n    // (the"],
  ["missing pole mask: c a nonpositive integer", "const pole = ends(c, 0) &&", "const pole = false &&"],
  ["skipped slow route: the series' cancellation test", "return M + abs(D) / 4 <= WIDE * abs(S);", "return true;"],
  ["a derivative excuses cancellation", "return M + abs(D) / 4 <= WIDE * abs(S);", "return M <= WIDE * max(abs(S), abs(D));"],
  ["skipped slow route: the pairs' estimate", "return E < SURE && tier(2, true);", "return tier(2, true);"],
  ["skipped slow route: the pairs' estimate near 1", "wl, lw, lwl) && E < SURE;", "wl, lw, lwl);"],
  ["the tail in doubles left out of the estimate", "TAIL = g * 2 ** -51 + abs(t) * r / (1 - r);", "TAIL = 2 ** -200;"],
  ["the drift of c left out of the estimate", "DRIFT = off === 0 ? 0 :", "DRIFT = off < 9 ? 0 :"],
  ["a stop before the ratio's last rise", "const rho = k < k0 ? 1 : ratioBound(a, b, c, z, k + 1);", "const rho = 0;"],
  ["skipped slow route: the reflection's cancellation test", "const WIDE = 20, NARROW = 10;", "const WIDE = 20, NARROW = 1e300;"],
  ["terms that grow back: the doubles' stop before k0", "const far = !tried && rho >= 1 && max(abs(t), TINY) * tail(a, al, b, bl, c, cl, z, k + 1) <= 4e-17 * abs(s);", "const far = !tried && rho >= 1;"],
  ["terms that grow back: the pairs' stop before k0", "if (far <= 2 ** -70 * abs(s)) {\n          TAIL = far;", "if (true) {\n          TAIL = 0;"],
  ["terms that grow back: the integers' stop before k0", "if (T * TW < 1e3 * unit + ed) {", "if (T < 1e3 * unit + ed) {"],
  ["a power taken as a subnormal", "if (p > LOW && p < 1 / LOW) return p;", "return p;"],
  ["a power with a huge exponent", "if (abs(h) > 1e15) h = h > 0 ? 1e15 : -1e15, L[0] = 0;", ""],
  ["c - a - b an integer only as a double", "const whole = Number.isInteger(t) && L[0] === 0, odd", "const whole = Number.isInteger(s) && sl === 0, odd"],
  ["the parity of c - a - b from its first word", "odd = t % 2 !== 0;", "odd = s % 2 !== 0;"],
  ["the second word of c - a - b left out of the power", "powerTimes(o, L[0], s, sl, odd", "powerTimes(o, L[0], s, 0, odd"],
  ["c - a = -n only as a double", "const finite = (v: number, vl: number) => v <= 0 && Number.isInteger(v) && Number.isInteger(vl);", "const finite = ends;"],
  ["products of small factors", "const pairs = abs(c) >= 1e-40;", "const pairs = true;"],
  ["1 - b x / c in plain doubles", "return linear(b, c, x);", "return 1 - b * x / c;"],
  ["the integers' error lost in a change of scale", "e0 = ldexp(e0, again) + unit;\n        e1 = ldexp(e1, again) + unit;", "e0 = e0 * 2 ** again + unit;\n        e1 = e1 * 2 ** again + unit;"],
  ["the recurrence's error estimate", "E = (err / abs(p) + n + 8) * PAIR;", "E = (n + 8) * PAIR;"],
  ["the series' cancellation test, wider", "const WIDE = 20,", "const WIDE = 2000,"],
  ["the reflection's cancellation test, wider", "NARROW = 10;", "NARROW = 300;"],
  ["a and b not exchanged in doubles", "if (bad(b, c - a) < bad(a, c - b)) {", "if (false) {"],
  ["no poll in the integers", "if ((++polled & 1023) === 0) pollInterrupt();", ""],
  ["no poll in the pairs", "if ((++calls & 63) === 0) pollInterrupt();", ""],
  ["no poll in the loop", "if ((i & 1023) === 0) pollInterrupt();", ""],
  ["terms that grow back: settled() without c", "return max(0, -a, -b, -c) + 1;", "return max(0, -a, -b) + 1;"],
  ["the interpolation's error left out of the estimate", "E = (noise + max(d3, d2 * fall, d1 * fall * fall) * fall) / abs(v);", "E = noise / abs(v);"],
  ["the small factor of the series at 1 - x taken from 1 - s", "t1, t1l, w, wl, 2000, ROUGH, n - 1, -d, -dl)", "t1, 0, w, wl, 2000, ROUGH)"],
  ["the integers' bound ignored", "if (rel < 2 ** -72) {", "if (rel < 2 ** 72) {"],
  ["the rounding of c - b dropped", "const o = 1 - x, ol = perr2(1, x), cb = c - b, cbl = perr2(c, b);", "const o = 1 - x, ol = perr2(1, x), cb = c - b, cbl = 0;"],
  ["an underflowed term ends the series in doubles", "if (p !== 0 && q !== 0) { // (else", "if (t !== 0) { // (else"],
  ["an underflowed ratio ends the tail", "if (r === 0 && p !== 0 && q !== 0 && z !== 0) break;", ""],
  ["Gauss's sum: a subnormal factor rounded", "if (j === 0 && abs(f) < 2 ** -500)", "if (false)"],
  ["finiteness by a sum that overflows", "finite = max(abs(a), abs(b), abs(c)) < Infinity;", "finite = abs(a) + abs(b) + abs(c) < Infinity;"],
  ["b = -a at infinity: the sign of (c)_n", "+ below % 2) % 2 ?", "+ 0) % 2 ?"],
];
const only = process.argv.slice(2).map(Number);
let missed = 0;
try {
  MUTANTS.forEach(([name, from, to], i) => {
    if (only.length > 0 && !only.includes(i)) return;
    let text = source;
    [from].flat().forEach((f, j) => {
      if (source.split(f).length !== 2) throw new Error(`mutant ${i} does not apply once: ${name}`);
      text = text.replace(f, () => [to].flat()[j]);
    });
    writeFileSync(FILE, text);
    try { execSync("npx tsc -p .", { stdio: "pipe" }); } catch (e) { console.log(String(e.stdout)); }
    const r = spawnSync("node", ["--test", "dist/test/scipy-hyp2f1.test.js"], { encoding: "utf8" });
    const failed = [...r.stdout.matchAll(/^✖ (hyp2f1.*?) \(/gm)].map((m) => m[1]);
    if (r.status === 0) missed++;
    console.log(`${r.status === 0 ? "MISSED" : "caught"}  ${name}\n        ${[...new Set(failed)].join("; ")}`);
  });
} finally {
  writeFileSync(FILE, source);
  execSync("npx tsc -p .", { stdio: "pipe" });
}
process.exit(missed ? 1 : 0);
