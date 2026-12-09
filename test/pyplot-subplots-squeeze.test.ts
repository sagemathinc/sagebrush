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
