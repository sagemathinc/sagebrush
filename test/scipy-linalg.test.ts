import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// scipy-tests/test_linalg.py's output under Sagebrush, pinned to the bit (scipy-tests/run.py compares the same
// program with SciPy itself: its values within the check() lines' tolerances, everything else exactly)
test("scipy.linalg's dense direct solvers: Sagebrush's pinned output of scipy-tests/test_linalg.py", () => {
  const cli = join(__dirname, "../src/cli.js");
  const dir = join(__dirname, "../../scipy-tests");
  const got = execFileSync(process.execPath, [cli, "test_linalg.py"], { cwd: dir, encoding: "utf8" });
  assert.equal(got, readFileSync(join(dir, "linalg.out"), "utf8"));
});
