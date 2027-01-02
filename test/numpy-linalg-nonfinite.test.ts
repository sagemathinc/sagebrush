import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// An Inf or NaN in a matrix or a right-hand side is never skipped by np.linalg's det, slogdet, inv and solve (src/runtime/numpy_linalg.ts
// lu and luSolve): a row whose multiplier is 0 is subtracted too, as 0 times either is NaN. The expected lines are NumPy 2.5.1's.
// The other languages' modes keep their answers.
// Run with: pnpm run build && node --test dist/test/numpy-linalg-nonfinite.test.js
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(__dirname, "..", "..", "test", "numpy_linalg_nonfinite_cases");

for (const [name, env] of [["the engine's elimination", {}], ["the TypeScript elimination", { SAGEBRUSH_NO_WASM: "1" }]] as const)
  test(`an Inf or NaN reaches det, slogdet, inv and solve: ${name}`, () => {
    const r = spawnSync(process.execPath, [CLI, CASES + ".py"], { encoding: "utf8", timeout: 120000, env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trimEnd().split("\n"), readFileSync(CASES + ".out", "utf8").trimEnd().split("\n"));
  });

test("nan where NumPy 2.5.1 gives a number (design/python-deviations.md)", () => {
  const code = "import numpy as np; n, i = np.nan, np.inf; print(np.linalg.solve([[n, 1], [-3, 1]], [1, 2]), np.linalg.det([[1, i, 0], [1, 1, 0], [0, 5, 1]]))";
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout.trim(), "[nan nan] nan", r.stderr);
});

test("the functions the other languages' modes call, and Sage mode over RDF, keep their answers", () => {
  const run = (args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 120000 });
    return r.stdout.trim() || r.stderr;
  };
  // (np.linalg._solve_rounded is what lib/_matlab.py and others solve with)
  assert.equal(run(["-c", "import numpy as np; f = np.linalg._solve_rounded; A = [[1, 2], [0, 1]]; print(f(A, [np.inf, 1]), f(A, [np.nan, 1]), f([[1, np.nan], [0, 1]], [1, 2]))"]),
    "[inf  1.] [nan  1.] [nan  2.]");
  assert.equal(run(["--sage", "-c", "n = RDF('NaN'); A = matrix(RDF, [[1, n, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]); print(A.solve_right(vector(RDF, [1, 2, 3, 4])), A.inverse()[1])"]),
    "(NaN, 2.0, 3.0, 4.0) (0.0, 1.0, 0.0, 0.0)");
});
