import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Matrices over GF(p^n) by the engine's matrices over GF(p): the cases of test/ffmat_ext.py in pyjs.
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(__dirname, "..", "..", "test", "ffmat_ext.py");

for (const c of ["route", "loops", "small"]) {
  test(`matrices over GF(p^n) by the engine: ${c}`, () => {
    const r = spawnSync(process.execPath, [CLI, "--sage", CASES, c], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`^ok ${c}\\b`));
  });
}
