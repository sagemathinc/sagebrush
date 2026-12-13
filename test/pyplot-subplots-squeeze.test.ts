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

test("a slice of a 1-D axes array (a grid's row, or a squeezed subplots result) is still one, with a shape, as matplotlib's", () => {
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
print(a[0][:1].shape, a[0][1:].shape, a[0][:0].shape, a[0][::-1].shape, len(a[0][:1]), [type(x).__name__ for x in a[0][:1]], a[0][:1][0] is a[0, 0])
_, b = plt.subplots(1, 3)
print(b[:2].shape, b[::2].shape, b[5:].shape, b[1:][0] is b[1], b[:2][:1].shape, list(b[5:]))`);
  assert.equal(out,
    "(1,) (1,) (0,) (2,) 1 ['Axes'] True\n" +
    "(2,) (2,) (0,) True (1,) []\n");
});

test("a slice of a 1-D axes array converts to numpy, compares, copies and assigns like matplotlib's object array", () => {
  const out = run(`
import numpy as np
import matplotlib.pyplot as plt
_, a = plt.subplots(1, 4)
r = np.asarray(a[::-1])
print(np.asarray(a[::-1]).shape, np.asarray(a[:0]).shape, np.array(a[:2], dtype=object).shape, r[0] is a[3], r[3] is a[0])
print(bool(np.all(a[:2] == a[:2])), bool(np.any(a[:2] != a[:2])), bool(np.all(a[:2] == a[1:3])))
_, a = plt.subplots(1, 3); s = a[:2]; c = s.copy()
print(c is not s, len(c), c[0] is s[0])
x = a[2]; s[0] = x
print(s[0] is x, a[0] is x, c[0] is x)`);
  assert.equal(out,
    "(4,) (0,) (2,) True True\n" +
    "True False False\n" +
    "True 2 True\n" +
    "True True False\n");
});

test("assigning to a slice of a 1-D axes array sets the Axes in the array it views; a boolean index is a mask, as numpy's", () => {
  const out = run(`
import numpy as np
import matplotlib.pyplot as plt
_, a = plt.subplots(1, 4); s = a[:2]; x = a[2]; s[:] = [x, x]
print(s[0] is x, s[1] is x, a[0] is x, a[1] is x)
_, a = plt.subplots(1, 4); s = a[:2]; x = a[2]; s[False] = x
print(s[0] is x, a[0] is x)
_, a = plt.subplots(1, 4); s = a[::-2]; x = a[0]; s[np.bool_(False)] = x; s[1:] = (x,)
print(a[3] is x, a[1] is x, s[1] is x)
_, a = plt.subplots(1, 4); x = a[3]; a[True] = x
print([v is x for v in a])`);
  assert.equal(out,
    "True True True True\n" +
    "False False\n" +
    "False True True\n" +
    "[True, True, True, True]\n");
});

// (expected: the same program on a NumPy 2.5.1 object array of the same shape, which is what matplotlib returns: a 0-d
// selection, a[..., 1, 0], converts, compares, copies and assigns as numpy's 0-d object array)
test("a 0-d selection of a subplots grid converts to numpy, compares, copies and assigns as numpy's 0-d array (#7090)", () => {
  const out = run(`
import numpy as np
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
z = a[..., 1, 0]
r = np.asarray(z)
print(r.shape, r[()] is a[1, 0], bool(z == a[1, 0]), bool(z != a[1, 0]), bool(z == a[0, 0]), z.copy().shape, z.copy()[()] is a[1, 0])
c = z.copy(); c[...] = a[0, 0]; print(a[1, 0] is a[0, 0], c[()] is a[0, 0])
x = a[2, 1]; z[...] = x; print(a[1, 0] is x, z[()] is x)
for k in ["z[0] = x", "z[:] = x", "z[0]"]:
    try:
        exec(k)
    except IndexError as e:
        print(k, e)
s = a[1:, ...]
print(np.asarray(s).shape, np.asarray(a[True]).shape, bool(np.all(s == a[1:])), (a[:, 0] == a[:, 0][::-1]).tolist())
c = a[:, 0].copy(); c[0] = a[0, 1]; print(a[0, 0] is a[0, 1], c[0] is a[0, 1], c.shape)`);
  assert.equal(out,
    "() True True False False () True\n" +
    "False True\n" +
    "True True\n" +
    "z[0] = x too many indices for array: array is 0-dimensional, but 1 were indexed\n" +
    "z[:] = x too many indices for array: array is 0-dimensional, but 1 were indexed\n" +
    "z[0] too many indices for array: array is 0-dimensional, but 1 were indexed\n" +
    "(2, 2) (1, 3, 2) True [False, True, False]\n" +
    "False True (3,)\n");
});

// (expected: the same program on NumPy 2.5.1 object arrays of the same shapes: what ints, slices and '...' pick, in a tuple
// too, is a view, assigning to it sets the array it came from; with a bool it is a copy, and a bool in an assignment is a
// mask, a[True, 1] = x sets row 1)
test("assigning through a tuple-indexed slice of a subplots array sets the array it views, as numpy's (#7090)", () => {
  const out = run(`
import matplotlib.pyplot as plt
_, b = plt.subplots(1, 4); x = b[3]
t = b[1:,]; t[0] = x; u = b[..., :1]; u[0] = x; print([v is x for v in b])
_, a = plt.subplots(3, 2, squeeze=False); x = a[2, 1]
r = a[True, 0]; r[...] = x; print(a[0, 0] is x, r.shape, r[0, 1] is x)
c = a[:, 0]; c[::2] = x; a[True, 1] = x; print([[v is x for v in r] for r in a])`);
  assert.equal(out,
    "[True, True, False, True]\n" +
    "False (1, 2) True\n" +
    "[[True, False], [True, True], [True, True]]\n");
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
          a[::2, ::-1].shape, n[id(a[:, 0][-1])], n[id(a[0, ...][-1])], n[id(a[-1, -1])], a[..., -1, 0].shape,
          n[id(a[..., -1, 0][()])], [n[id(x)] for x in a[..., -1, 0].flat], a[-1, 0, ...][...].shape,
          [n[id(x)] for x in a[:, -1]], a[0][...].shape, a[0][..., 0].shape, n[id(a[0][..., 0][()])])
for k in ["a[0, 0, 0]", "a[..., ...]", "a[0][0, 0]", "a[..., 0, 0][0]", "len(a[..., 0, 0])", "list(a[..., 0, 0])"]:
    try:
        eval(k)
    except (IndexError, TypeError) as e:
        print(k, e)`);
  assert.equal(out,
    "(3, 2) (3,) (3,) (2,) (2,) (3, 2) (3, 1) (2, 2) 20 01 21 () 20 ['20'] () ['01', '11', '21'] (2,) () 00\n" +
    "(1, 1) (1,) (1,) (1,) (1,) (1, 1) (1, 0) (1, 1) 00 00 00 () 00 ['00'] () ['00'] (1,) () 00\n" +
    "(1, 3) (1,) (1,) (3,) (3,) (1, 3) (1, 2) (1, 3) 00 02 02 () 00 ['00'] () ['02'] (3,) () 00\n" +
    "a[0, 0, 0] too many indices for array: array is 2-dimensional, but 3 were indexed\n" +
    "a[..., ...] an index can only have a single ellipsis ('...')\n" +
    "a[0][0, 0] too many indices for array: array is 1-dimensional, but 2 were indexed\n" +
    "a[..., 0, 0][0] too many indices for array: array is 0-dimensional, but 1 were indexed\n" +
    "len(a[..., 0, 0]) len() of unsized object\n" +
    "list(a[..., 0, 0]) iteration over a 0-d array\n");
});

test("a subplots(squeeze=False) grid checks an int index against its axis even when another axis is empty, and reads each index once, as numpy's", () => {
  // (the expected lines are what NumPy 2.5.1 prints for the same indexing of a 2-D object array of the same shape)
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
for k in ["a[:0, 2]", "a[:0, -3]", "a[:0, :0][:, 0]", "a[3:, 5]", "a[0][..., 5]"]:
    try:
        eval(k)
    except IndexError as e:
        print(k, e)
class Once:
    def __init__(self):
        self.it = iter([0, 1, 0, 1])
    def __index__(self):
        return next(self.it)
b = a[:, :Once()]
print(b.shape, [r.shape for r in b])`);
  assert.equal(out,
    "a[:0, 2] index 2 is out of bounds for axis 1 with size 2\n" +
    "a[:0, -3] index -3 is out of bounds for axis 1 with size 2\n" +
    "a[:0, :0][:, 0] index 0 is out of bounds for axis 1 with size 0\n" +
    "a[3:, 5] index 5 is out of bounds for axis 1 with size 2\n" +
    "a[0][..., 5] index 5 is out of bounds for axis 0 with size 2\n" +
    "(3, 0) [(0,), (0,), (0,)]\n");
});

test("a 0-d selection of a subplots(squeeze=False) grid is true, as numpy's: bool(a[0, 0, ...]) is its Axes' truth", () => {
  // (the expected line is what NumPy 2.5.1 prints for the same program on a 2-D object array of the same shape)
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
print(bool(a[0, 0, ...]), bool(a[..., -1, 0]), bool(a[0][..., 1]), bool(a[0, 0, ...][...]), "yes" if a[..., 2, 1] else "no")`);
  assert.equal(out, "True True True True yes\n");
});
