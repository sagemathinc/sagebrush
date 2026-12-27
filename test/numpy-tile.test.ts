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
