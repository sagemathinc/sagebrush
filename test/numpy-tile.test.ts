import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// np.tile (lib/numpy/__init__.py) makes many copies from copies of 64, not from a list as long as the count
const CLI = __dirname + "/../src/cli.js";
const run = (code: string, ...node: string[]) => {
  const r = spawnSync(process.execPath, [...node, CLI, "-c", code], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.trim();
};

test("np.tile: a count of a million doesn't need a list of that length", () => {
  // (the heap was used up before)
  assert.equal(run("import numpy as np; print(np.tile(1.0, 1048576).sum(), np.tile(np.ones((1, 1)), (1048576, 1)).shape)", "--max-old-space-size=80"), "1048576.0 (1048576, 1)");
});

test("np.tile: counts around the size of a piece, along one axis and several, with the values that indexing gives", () => {
  assert.equal(run(`import numpy as np
bad = 0
for a in (np.arange(3), np.arange(6).reshape(2, 3), np.array(5.0), np.arange(4, dtype='>i2').reshape(1, 4), np.array([['ab', 'c']]), np.array([1, 'x', None], dtype=object), np.zeros((0, 2))):
    for r in (2, 64, 65, 127, 128, 129, 4097, (65, 1), (1, 130), (3, 70, 2)):
        t = np.tile(a, r)
        rr = (r,) if isinstance(r, int) else r
        n = max(len(rr), a.ndim)
        b, rr = a.reshape((1,) * (n - a.ndim) + a.shape), (1,) * (n - len(rr)) + tuple(rr)
        w = b[np.ix_(*[np.arange(s * k) % s if s else np.arange(0) for s, k in zip(b.shape, rr)])]
        bad += not (t.shape == w.shape and t.dtype == a.dtype and t.tolist() == w.tolist())
print(bad)`), "0");
});

test("np.tile: what can't be made is refused before anything is copied, and empty arrays have the exact lengths (NumPy 2.5.1)", () => {
  assert.deepEqual(run(`import numpy as np
def t(a, r):
    try: print(np.tile(a, r).shape)
    except Exception as e: print(type(e).__name__, e)
e = lambda *d: np.empty(d, 'u1')
t("x", 2**66); t(np.ones(2), (0, 2**66)); t(np.ones(2), (2**66, 0))
t("abc", 2**60); t(np.ones(3), 2**62); t(np.ones((2, 2), 'u1'), (2**62, 1)); t(np.ones(2), (2**62, 2**62)); t(e(0, 2), (2**62, 2**61))
t(e(0, 3), (2**63 + 1)//3); t(e(0, 3), 2**66); t(e(0, 2), (2**66, 0)); t(e(0, 2**48 + 3), 160); t(np.ones((2, 1), '>i2'), (3, 0))
print(np.tile(np.ones(2, '>i2'), 0).dtype, np.tile([], 3).dtype, np.tile(5, ()).shape)
try: np.tile(np.ones(1), 2**45)
except MemoryError: print("no room")`, "--max-old-space-size=96").split("\n"), [
    ...Array(3).fill("OverflowError Python int too large to convert to C long"),
    ...Array(4).fill("ValueError array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size."), "(0, 4611686018427387904)",
    ...Array(2).fill("ValueError Maximum allowed dimension exceeded"), "(0, 0)", "(0, 45035996273705440)", "(6, 0)", ">i2 float64 ()", "no room"]);
});

test("np.tile: a result without elements is a reshape, with a base and writable (NumPy 2.5.1)", () => {
  assert.deepEqual(run(`import numpy as np
a, z = np.arange(6).reshape(2, 3), np.zeros((0, 3))
r = np.broadcast_to(np.ones(3), (2, 3))
for t in (np.tile(a, 0), np.tile(a, (0, 2)), np.tile(a, (2, 1, 0)), np.tile(5, 0), np.tile(r, 0), np.tile(z, 2), np.tile(z, (2, 1, 2))):
    print(t.shape, t.base is None, t.flags.writeable, t.flags.owndata, t.base is z)`).split("\n"), ["(2, 0) False True False False", "(0, 6) False True False False", "(2, 2, 0) False True False False", "(0,) False True False False", "(2, 0) False True False False", "(0, 6) False True False True", "(2, 0, 6) False True False True"]);
});
