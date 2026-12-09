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

test("a subplots(squeeze=False) grid takes column slices and '...' as numpy's object array: a[:, 0] a column, a[0, ...] a row", () => {
  // (the expected lines are what NumPy 2.5.1 prints for the same indexing of a 2-D object array of the same shape, which is
  // what Matplotlib's subplots returns)
  const out = run(`
import matplotlib.pyplot as plt
for g in [(3, 2), (1, 1), (1, 3)]:
    _, a = plt.subplots(*g, squeeze=False)
    n = {id(a[r][c]): "%d%d" % (r, c) for r in range(g[0]) for c in range(g[1])}
    print(g, a[:, 0].shape, a[..., 0].shape, a[0, :].shape, a[0, ...].shape, a[...].shape, a[..., 1:].shape,
          a[::2, ::-1].shape, n[id(a[:, 0][-1])], n[id(a[0, ...][-1])], n[id(a[-1, -1])], n[id(a[..., -1, 0])],
          [n[id(x)] for x in a[:, -1]], a[0][...].shape, n[id(a[0][..., 0])])
for k in ["a[0, 0, 0]", "a[..., ...]", "a[0][0, 0]"]:
    try:
        eval(k)
    except IndexError as e:
        print(k, e)`);
  assert.equal(out,
    "(3, 2) (3,) (3,) (2,) (2,) (3, 2) (3, 1) (2, 2) 20 01 21 20 ['01', '11', '21'] (2,) 00\n" +
    "(1, 1) (1,) (1,) (1,) (1,) (1, 1) (1, 0) (1, 1) 00 00 00 00 ['00'] (1,) 00\n" +
    "(1, 3) (1,) (1,) (3,) (3,) (1, 3) (1, 2) (1, 3) 00 02 02 00 ['02'] (3,) 00\n" +
    "a[0, 0, 0] too many indices for array: array is 2-dimensional, but 3 were indexed\n" +
    "a[..., ...] an index can only have a single ellipsis ('...')\n" +
    "a[0][0, 0] too many indices for array: array is 1-dimensional, but 2 were indexed\n");
});
