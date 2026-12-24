import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// scipy.integrate's explicit Runge-Kutta arithmetic is native (_numpy._rk_*, #4220): the same float
// operations in the same order as lib/scipy/integrate.py's Python loops, so every result is master's,
// bit for bit (test/scipy_rk_native_cases.expected is master bca0d763's output, but for the complex rows: complex y0
// integrates now that float() of a NumPy complex scalar is NumPy's, its final y SciPy 1.18.1's bits), and an input the native
// code does not take falls back to those loops. The lin50 rows' right-hand side A @ y is a matrix-vector
// product whose bits are NumPy 2.5.1's dgemv since #9311, so those rows are that product's, not bca0d763's.
const TEST = __dirname + "/../../test/";
const run = (f: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + f], { encoding: "utf8" });
// odeint now uses LSODA. Keep its six historical RK lines frozen, but compare
// only the RK callers here; the original odeint inputs are checked below.
const rkLines = (lines: string[]) => {
  const tags = ["odeint/lorenz", "odeint/lorenz-tight", "odeint/decay"];
  for (const tag of tags) {
    assert.equal(lines.filter(line => line.startsWith(tag + " (")).length, 1, tag + " row line");
    assert.equal(lines.filter(line => line.startsWith(tag + " nfe ")).length, 1, tag + " count line");
    assert.equal(lines.filter(line => line.startsWith(tag + " ")).length, 2, tag + " line count");
  }
  return lines.filter(line => !tags.some(tag => line.startsWith(tag + " ")));
};
test("RK23, RK45 and DOP853 give master's bits through solve_ivp and ode", () => {
  const want = rkLines(readFileSync(TEST + "scipy_rk_native_cases.expected", "utf8").split("\n"));
  const got = rkLines(run("scipy_rk_native_cases.py").split("\n"));
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `scipy_rk_native_cases.py line ${i + 1}`);
});
test("the native arithmetic's contract: results, fallbacks, every stage row written, tables unchanged", () => {
  assert.equal(run("scipy_rk_native_contract.py").trim(), "rk native contract: ok");
});


test("LSODA preserves the original Lorenz and decay inputs against pinned SciPy", () => {
  const code = `
import json, warnings
warnings.formatwarning = lambda message, category, *args, **kwargs: str(message) + "\\n"
import numpy as np
from scipy.integrate import odeint

def lorenz(y, t):
    x, y, z = y
    return [10.0 * (y - x), x * (28.0 - z) - y, x * y - (8/3) * z]

cases = [
    ("lorenz", lorenz, [1.0, 1.0, 1.0], np.linspace(0, 3, 31), {}),
    ("lorenz-tight", lorenz, [1.0, 1.0, 1.0], np.linspace(0, 1, 11), dict(rtol=1e-9, atol=1e-11)),
    ("decay", lambda y, t: -0.5 * y, [1.0, 3.0], np.linspace(0, 5, 6), {}),
]
rows = []
for name, rhs, y0, times, options in cases:
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        result, info = odeint(rhs, y0, times, full_output=True, **options)
    rows.append(dict(name=name, shape=list(result.shape), dtype=str(result.dtype), values=result.tolist(),
                     message=info["message"], warnings=[str(w.message) for w in caught]))
print(json.dumps(rows))
`;
  const pin = `import sys, importlib.metadata as md
if sys.implementation.name != "cpython" or sys.version_info[:3] != (3, 14, 10) or md.version("numpy") != "2.5.1" or md.version("scipy") != "1.18.1":
    raise RuntimeError("Expected CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1")
`;
  const want = JSON.parse(execFileSync(process.env.PYTHON_ORACLE ?? "python3", ["-c", pin + code], { encoding: "utf8" }));
  const got = JSON.parse(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" }));
  assert.equal(got.length, 3);
  assert.equal(want.length, 3);
  const shapes = [[31, 3], [11, 3], [6, 2]];
  for (let k = 0; k < 3; k++) {
    assert.equal(got[k].name, ["lorenz", "lorenz-tight", "decay"][k]);
    assert.equal(want[k].name, got[k].name);
    for (const row of [got[k], want[k]]) {
      assert.deepEqual(row.shape, shapes[k]);
      assert.equal(row.dtype, "float64");
      assert.equal(row.message, "Integration successful.");
      assert.deepEqual(row.warnings, []);
      assert.equal(row.values.length, shapes[k][0]);
      for (const value of row.values) {
        assert.equal(value.length, shapes[k][1]);
        for (const v of value) assert.ok(typeof v === "number" && Number.isFinite(v));
      }
    }
    // The existing decay ceiling (design/odeint-lsoda.md section 3.1),
    // also stricter than that section's Lorenz ceiling. No count rebaseline.
    for (let i = 0; i < shapes[k][0]; i++) for (let j = 0; j < shapes[k][1]; j++)
      assert.ok(Math.abs(got[k].values[i][j] - want[k].values[i][j]) <= 3e-7, `${got[k].name} row ${i} column ${j}`);
  }
});
