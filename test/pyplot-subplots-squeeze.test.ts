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

// (expected: a NumPy object array of the same shape run through the same indexing, which is what matplotlib returns)
test("a subplots grid indexed by an empty or one-entry tuple is the grid or a[k], as numpy's (#4213)", () => {
  const out = run(`
import matplotlib.pyplot as plt
for g in [(3, 2), (1, 1), (2, 1)]:
    _, a = plt.subplots(*g, squeeze=False)
    print(g, a[0,].shape, a[()].shape, a[1:,].shape, a[-1,].shape, a[0,][0] is a[0, 0], a[()] is a)
_, b = plt.subplots(1, 3)
print(b[()].shape, b[1,] is b[1])`);
  assert.equal(out,
    "(3, 2) (2,) (3, 2) (2, 2) (2,) True False\n" +
    "(1, 1) (1,) (1, 1) (0, 1) (1,) True False\n" +
    "(2, 1) (1,) (2, 1) (1, 1) (1,) True False\n" +
    "(3,) True\n");
});

// (expected: a NumPy 2.5.1 object array of 3 objects run through the same indexing, which is what matplotlib returns)
test("a slice of a squeezed subplots array, one-entry tuple too, is a 1-D array, not a list, as numpy's (#7087)", () => {
  const out = run(`
import matplotlib.pyplot as plt
_, b = plt.subplots(1, 3)
r = b[::-2,]
print(r.shape, r[0] is b[2], r[1] is b[0], b[1:,][()].shape, b[1:].shape, b[5:].shape, b[::-1][0] is b[2], b[1:][1:,].shape, len(b[:0]))`);
  assert.equal(out, "(2,) True True (2,) (2,) (0,) True (1,) 0\n");
});

// (numpy's boolean and fancy indexing give arrays this one can't hold, a[True,].shape == (1, 3, 2), a[((0, 1),)] rows 0
// and 1: refused with a TypeError rather than reading True as row 1 or (0, 1) as a[0, 1])
test("a subplots array refuses boolean and nested-tuple selectors instead of picking a wrong row (#7087)", () => {
  const out = run(`
import matplotlib.pyplot as plt, numpy as np
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
for f in [lambda: a[np.True_,], lambda: a[((0, 1),)], lambda: a[((),)], lambda: a[False,], lambda: a[True,], lambda: a[True], lambda: b[True,], lambda: b[(1,),]]:
    try:
        print(f())
    except TypeError as e:
        print("TypeError", "isn't supported" in str(e))`);
  assert.equal(out, "TypeError True\n".repeat(8));
});

// (expected: the same program on NumPy 2.5.1 object arrays of the same shapes, which is what matplotlib returns: an int
// subclass indexes by its own value, not its __index__, and one item of a 1-D array or a grid's row can be assigned)
test("a subplots array takes an int subclass as its value and assigns one item of a 1-D array (#7087)", () => {
  const out = run(`
import matplotlib.pyplot as plt
class Row(int):
    def __index__(self):
        return 2
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
print(a[Row(1)][0] is a[1, 0], a[Row(1),][1] is a[1, 1], a[Row(1), 0] is a[1, 0])
x = b[0]; r = a[0]; r[1] = x; print(a[0, 1] is x)
tail = b[1:]; tail[0] = b[0]; print(tail[0] is b[0])
c = b[::-1]; c[Row(0),] = b[2]; print(c[0] is b[2])`);
  assert.equal(out, "True True True\nTrue\nTrue\nTrue\n");
});
