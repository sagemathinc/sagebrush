import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// np.interp is NumPy 2.5.1's arr_interp and arr_interp_complex (its search with the previous value's index as the
// guess, the slopes, the retry from the right knot, a final NaN's bits): _numpy.interp_f64 and interp_c128 for every
// call, _numpy.interp_float for one float.  Their values are pinned bit for bit against NumPy's own, recorded in
// test/numpy_interp_oracle.json by test/numpy_interp_cases.py under the reference interpreter: the ends, exact knots,
// NaN and unsorted knots, both NaN signs and a payload, errors and endpoint conversions, and a generated grid of
// real and complex fp, left and right, int, bool, float32 and strided arrays, scalar and n-d x.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim();
const ROOT = join(__dirname, "../..");

test("np.interp: every case's type, dtype, shape and bytes are NumPy 2.5.1's, as recorded", () => {
  const oracle = JSON.parse(readFileSync(join(ROOT, "test/numpy_interp_oracle.json"), "utf8"));
  const got = execFileSync(process.execPath, [CLI, join(ROOT, "test/numpy_interp_cases.py")], { encoding: "utf8" }).trimEnd().split("\n");
  const want: string[] = oracle.lines;
  const bad = want.flatMap((w, i) => (got[i] === w ? [] : [`want ${w}\n got ${got[i]}`]));
  assert.equal(got.length, want.length, "line count");
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} lines differ`);
});

test("np.interp of one float takes _numpy.interp_float exactly where it may, and only there", () => {
  // (each call's runtime calls recorded: a float x without left, right or period on float64 xp and float32 or
  // float64 fp takes it and gets its value; a left, an int x, a list xp or a complex fp either do not call it or get
  // None; the values are NumPy's)
  const out = run(`
import numpy as np, _numpy
orig = _numpy.interp_float
seen = []
def spy(*a):
    r = orig(*a)
    seen.append(r is not None)
    return r
_numpy.interp_float = spy
xp = np.array([0.0, 1.0, 2.0]); fp = np.array([1.0, 2.0, 3.0])
for args, kw in [((0.25, xp, fp), {}), ((0.25, xp, fp.astype(np.float32)), {}), ((0.25, xp, fp), {"left": 0.0}),
                 ((1, xp, fp), {}), ((0.25, [0.0, 1.0], [1.0, 2.0]), {}), ((0.25, xp, fp.astype(complex)), {}),
                 ((0.0, np.array([0.0, np.nan]), np.array([3.0, 4.0])), {})]:
    seen.clear()
    r = np.interp(*args, **kw)
    print(type(r).__name__, r, seen)
`);
  assert.equal(out, [
    "float64 1.25 [True]",
    "float64 1.25 [True]",
    "float64 1.25 []",
    "float64 2.0 []",
    "float64 1.25 [False]",
    "complex128 (1.25+0j) [False]",
    "float64 3.0 [True]",
  ].join("\n"));
});

test("np.interp admits NumPy's copies of broadcast knots and reads them in place", () => {
  // (NumPy copies xp and fp to contiguous float64 arrays first: that copy is admitted, so 2**32 broadcast knots (no
  // byte cap on the CLI) give NumPy's 4.0 at once, and 2**53 + 2 are NumPy's MemoryError, promptly)
  const out = run(`
import numpy as np
print(np.interp(0., np.broadcast_to(0., (2 ** 32,)), np.broadcast_to(4., (2 ** 32,))))
try:
    np.interp(1.0, np.broadcast_to(0., (2 ** 53 + 2,)), np.broadcast_to(4., (2 ** 53 + 2,)))
    print("computed")
except MemoryError:
    print("MemoryError")
`);
  assert.equal(out, "4.0\nMemoryError");
});
