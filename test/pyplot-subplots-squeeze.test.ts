import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// subplots(squeeze=False) against matplotlib itself: the expected lines are what CPython 3.14.10's Matplotlib 3.11.1
// prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("subplots(squeeze=False) is always a 2-D grid: axes[0] is a row (one Axes long for a 1x1 or 2x1 grid), as matplotlib's", () => {
  const out = run(`
import matplotlib.pyplot as plt
for r, c in [(1, 1), (2, 1), (1, 2), (2, 2)]:
    fig, axes = plt.subplots(r, c, squeeze=False)
    row = axes[0]
    print(r, c, tuple(axes.shape), len(axes), len(row), [type(a).__name__ for a in row], [type(a).__name__ for a in axes[-1]], axes[0][0] is axes[0, 0], len(axes[0:1]))`);
  assert.equal(out,
    "1 1 (1, 1) 1 1 ['Axes'] ['Axes'] True 1\n" +
    "2 1 (2, 1) 2 1 ['Axes'] ['Axes'] True 1\n" +
    "1 2 (1, 2) 1 2 ['Axes', 'Axes'] ['Axes', 'Axes'] True 1\n" +
    "2 2 (2, 2) 2 2 ['Axes', 'Axes'] ['Axes', 'Axes'] True 1\n");
});

test("a slice of a subplots(squeeze=False) grid keeps its column count, empty, stepped and nested too, as matplotlib's", () => {
  const out = run(`
import matplotlib.pyplot as plt
for g in [(1, 1), (3, 2), (1, 3)]:
    _, a = plt.subplots(*g, squeeze=False)
    print(g, a[:0].shape, a[5:].shape, a[::2].shape, a[::-1].shape, a[1:][:0].shape, a[::2][1:].shape, len(a[:0]), list(a[:0]))`);
  assert.equal(out,
    "(1, 1) (0, 1) (0, 1) (1, 1) (1, 1) (0, 1) (0, 1) 0 []\n" +
    "(3, 2) (0, 2) (0, 2) (2, 2) (3, 2) (0, 2) (1, 2) 0 []\n" +
    "(1, 3) (0, 3) (0, 3) (1, 3) (1, 3) (0, 3) (0, 3) 0 []\n");
});

// (matplotlib 3.11's documentation of subplots: several Axes are a numpy.ndarray of Axes objects, squeezed to 1-D for a
// single row or column unless squeeze=False)
test("subplots' grid of several Axes is a NumPy object array: ndim, size, T, reshape, flatten and isinstance (#4035)", () => {
  const out = run(`
import numpy as np
import matplotlib.pyplot as plt
for g in [(2, 2), (1, 3), (3, 1)]:
    for sq in (True, False):
        _, a = plt.subplots(*g, squeeze=sq)
        f = a.flatten()
        print(g, sq, isinstance(a, np.ndarray), a.dtype, a.ndim, a.shape, a.size, a.T.shape, a.reshape(-1).shape,
              type(f).__name__, f.shape, all(type(x).__name__ == "Axes" for x in a.flat), f[-1] is a.flat[-1])
_, a = plt.subplots(2, 3)
print(type(a[0]).__name__, a[0].shape, a[:, 1].shape, a[1, 2] is a.T[2, 1], [r.shape for r in a])`);
  assert.equal(out,
    "(2, 2) True True object 2 (2, 2) 4 (2, 2) (4,) ndarray (4,) True True\n" +
    "(2, 2) False True object 2 (2, 2) 4 (2, 2) (4,) ndarray (4,) True True\n" +
    "(1, 3) True True object 1 (3,) 3 (3,) (3,) ndarray (3,) True True\n" +
    "(1, 3) False True object 2 (1, 3) 3 (3, 1) (3,) ndarray (3,) True True\n" +
    "(3, 1) True True object 1 (3,) 3 (3,) (3,) ndarray (3,) True True\n" +
    "(3, 1) False True object 2 (3, 1) 3 (1, 3) (3,) ndarray (3,) True True\n" +
    "ndarray (3,) (2,) True [(3,), (3,)]\n");
});
