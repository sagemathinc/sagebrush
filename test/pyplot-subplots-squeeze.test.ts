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

test("a grid's rows and columns by (row, col) indices with slices: a[:, 0] the first column, a[-1, :] the last row, as matplotlib's", () => {
  // (a[:, 0] was the first row: FacetGrid's left column labelled every Axes)
  const out = run(`
import matplotlib.pyplot as plt
for g in [(1, 2), (2, 3), (3, 1)]:
    _, a = plt.subplots(*g, squeeze=False)
    at = {id(a[i, j]): "%d%d" % (i, j) for i in range(g[0]) for j in range(g[1])}
    name = lambda x: [at[id(v)] for v in x.flat]
    print(g, a[:, 0].shape, name(a[:, 0]), a[0, :].shape, name(a[0, :]), a[-1, :].shape, name(a[-1, :]), a[:, -1].shape, name(a[:, -1]), a[:, 1:].shape, name(a[:, 1:]), a[::-1, :1].shape, name(a[::-1, :1]))
_, b = plt.subplots(1, 3)
for k in [(0, 0), (0,)]:
    try:
        print(type(b[k]).__name__)
    except IndexError as e:
        print("IndexError:", e)`);
  assert.equal(out,
    "(1, 2) (1,) ['00'] (2,) ['00', '01'] (2,) ['00', '01'] (1,) ['01'] (1, 1) ['01'] (1, 1) ['00']\n" +
    "(2, 3) (2,) ['00', '10'] (3,) ['00', '01', '02'] (3,) ['10', '11', '12'] (2,) ['02', '12'] (2, 2) ['01', '02', '11', '12'] (2, 1) ['10', '00']\n" +
    "(3, 1) (3,) ['00', '10', '20'] (1,) ['00'] (1,) ['20'] (3,) ['00', '10', '20'] (3, 0) [] (3, 1) ['20', '10', '00']\n" +
    "IndexError: too many indices for array: array is 1-dimensional, but 2 were indexed\n" +
    "Axes\n");
});
