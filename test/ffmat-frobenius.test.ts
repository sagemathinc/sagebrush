import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { SLOW } from "./slow-tests";

// Minimal polynomials and rational canonical forms over prime fields in Sage mode: the engine's nmod_frobenius route
// against the Python paths it replaces, and certificates at larger sizes: the cases of test/ffmat_frobenius_cases.sage
// (each prints "ok CASE ..." lines and raises on a failure).  Seeded matrices over each of GF(2), GF(3), GF(5), GF(7),
// GF(101), GF(65537) and GF(2^61 - 1) agree: 18 over each (two of every family) here, 150 over each (1050) in CI's long
// tier, with the certificates (n to 200, whose checks evaluate m(A) by matrix products in Python: 6 to 8 minutes a
// prime) and the planted factors (n to 240).
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(__dirname, "..", "..", "test", "ffmat_frobenius_cases.sage");
const P61 = "2305843009213693951";

function run(c: string, timeout = 1200000) {
  return spawnSync(process.execPath, [CLI, "--sage", CASES, c], { encoding: "utf8", timeout, maxBuffer: 1 << 24 });
}

const FULL = SLOW || process.env.SAGEBRUSH_FULL === "1";
const cases: string[] = ["shapes", "planted:2"];
for (const p of ["2", "3", "5", "7", "101", "65537", P61]) cases.push(`agree:${p}:${FULL ? 150 : 18}`);
if (FULL) {
  for (const p of ["2", "3", "7", "65537", P61]) cases.push(`cert:${p}`);
  for (const p of ["3", "65537", P61]) cases.push(`planted:${p}`);
}

for (const c of cases) {
  test(`frobenius ${c}`, () => {
    const r = run(c);
    assert.equal(r.status, 0, `${c}: exit ${r.status}\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, new RegExp(`^ok ${c} `, "m"), r.stdout);
  });
}
