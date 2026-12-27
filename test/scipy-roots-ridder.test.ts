import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// ridder's tolerance is xtol + rtol*|x|.  SciPy 1.18.1's leaves out the absolute value, so for a negative root it is too
// small, or below 0 and never met (scipy/optimize/Zeros/ridder.c): these calls raise "Failed to converge after 100
// iterations." there, and can't be compared with it in scipy-tests/test_roots_edges.py.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("ridder finds a negative root as it does the positive one it mirrors", () => {
  assert.equal(py(`
from scipy.optimize import ridder
for kw in ({"rtol": 1e-6}, {"xtol": 1e-12, "rtol": 1e-3}):
    x, r = ridder(lambda x: x ** 3 + 50, -9, 1, full_output=True, **kw)
    y, s = ridder(lambda x: x ** 3 - 50, 9, -1, full_output=True, **kw)
    print(x == -y, r.iterations == s.iterations, r.converged, abs(x + 50 ** (1 / 3)) <= kw.get("xtol", 2e-12) + kw["rtol"] * abs(x))
`), "True True True True\n".repeat(2));
});
