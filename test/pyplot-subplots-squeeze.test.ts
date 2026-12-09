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

test("a list of row indices (or a boolean mask) picks those rows of a subplots(squeeze=False) grid, as matplotlib's", () => {
  // (the expected lines are what NumPy 2.5.1 prints for the same program on a 3x2 object array, which is what
  // Matplotlib's subplots returns)
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
name = {id(a[r, c]): "%d%d" % (r, c) for r in range(3) for c in range(2)}
def rows(g):
    return [[name[id(x)] for x in row] for row in g]
for k in ([2, 0], [-1, 1], [], [True, False, True]):
    print(k, a[k].shape, rows(a[k]))
print(a[0][[1, 0]].shape, [name[id(x)] for x in a[0][[1, 0]]], a[[2, 0]][[1]].shape, rows(a[[2, 0]][[1]]))
for k in ([3], [-4], [True]):
    try:
        a[k]
    except IndexError as e:
        print("IndexError", e)`);
  assert.equal(out,
    "[2, 0] (2, 2) [['20', '21'], ['00', '01']]\n" +
    "[-1, 1] (2, 2) [['20', '21'], ['10', '11']]\n" +
    "[] (0, 2) []\n" +
    "[True, False, True] (2, 2) [['00', '01'], ['20', '21']]\n" +
    "(2,) ['01', '00'] (1, 2) [['00', '01']]\n" +
    "IndexError index 3 is out of bounds for axis 0 with size 3\n" +
    "IndexError index -4 is out of bounds for axis 0 with size 3\n" +
    "IndexError boolean index did not match indexed array along axis 0; size of axis is 3 but size of corresponding boolean axis is 1\n");
});
