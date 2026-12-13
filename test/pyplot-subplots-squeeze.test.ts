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

test("a bool key is refused with an IndexError, not read as row 0 or 1 (matplotlib's a[True] has shape (1, 3, 2))", () => {
  const out = run(`
import matplotlib.pyplot as plt
import numpy as np
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
for g, k in [(a, True), (a, False), (a, (True, 0)), (a, (0, False)), (b, True), (a, np.True_)]:
    try:
        print(g[k])
    except IndexError as e:
        print("IndexError")
print(a[1].shape, a[1, 0] is a[1][0], b[2] is b[-1], a[0:2].shape)`);
  assert.equal(out, "IndexError\n".repeat(6) + "(2,) True True (2, 2)\n");
});

test("an int subclass or __index__ object named bool or bool_ is still an index, as matplotlib's (only real bools are refused)", () => {
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
class bool(int): pass
class bool_:
    def __index__(self): return 1
print(a[bool(1)].shape, a[bool(1), 0] is a[1][0], a[bool_()].shape, a[bool_(), 0] is a[1][0])`);
  assert.equal(out, "(2,) True (2,) True\n");
});

test("an __index__ key whose class has no __module__ is still an index, as matplotlib's (bools are found by identity)", () => {
  const out = run(`
import matplotlib.pyplot as plt
import numpy as np
class PrivateType(type):
    @property
    def __module__(cls):
        raise AttributeError("__module__")
class Index(metaclass=PrivateType):
    def __index__(self): return 1
_, a = plt.subplots(3, 2, squeeze=False)
k = Index()
print(a[k].shape, a[k, 0] is a[1][0])
for key in [np.True_, (np.False_, 0)]:
    try:
        print(a[key])
    except IndexError:
        print("IndexError")`);
  assert.equal(out, "(2,) True\nIndexError\nIndexError\n");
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
