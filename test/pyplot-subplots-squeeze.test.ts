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
