import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// numpy.linalg and scipy.linalg on matrices that are singular as stored, where elimination in doubles leaves a last pivot near 1e-16
// (src/runtime/exact_singular.ts, design/python-deviations.md), and on regular ones near them, whose answers stay to the last bit.
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(__dirname, "..", "..", "test", "numpy_exact_singular_cases.py");
const run = (args: string[], env = {}) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 600000, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test("a matrix that is singular as stored is refused, a regular one keeps its answer", () => {
  assert.match(run([CASES]), /^\d+ rows$/);
});

test("the same with the TypeScript elimination at every size", () => {
  assert.match(run([CASES], { SAGEBRUSH_NO_WASM: "1" }), /^\d+ rows$/);
});

test("MATLAB mode's inv and Sage mode's determinant over RDF stay as they are", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-singular-"));
  try {
    // (MATLAB gives numbers and a warning for such a matrix)
    writeFileSync(join(dir, "main.m"), "A = [2 0 1; 1 1 1; 3 1 2]; B = inv(A); disp(all(isfinite(B(:))) && max(abs(B(:))) > 1e14)\n");
    assert.match(run(["--matlab", join(dir, "main.m")]), /^\s*1$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // (4 rows: up to 3 Sage mode multiplies out)
  assert.equal(run(["--sage", "-c", "d = matrix(RDF, [[2, 0, 1, 0], [1, 1, 1, 0], [3, 1, 2, 0], [0, 0, 0, 1]]).det(); print(d != 0, abs(d) < 1e-15)"]), "True True");
});
