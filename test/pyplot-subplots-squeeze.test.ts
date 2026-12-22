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

// (expected: what Matplotlib 3.11.1 prints for the same program: a bool is numpy's 0-d mask, a[True] of a 3x2 grid has
// shape (1, 3, 2), a[False] is empty, as print shows numpy's object arrays of Axes)
test("a bool key is numpy's 0-d mask, not read as row 0 or 1 (matplotlib's a[True] has shape (1, 3, 2))", () => {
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
  assert.equal(out,
    "[[[<Axes: > <Axes: >]\n  [<Axes: > <Axes: >]\n  [<Axes: > <Axes: >]]]\n" +
    "[]\n" +
    "[[<Axes: > <Axes: >]]\n" +
    "[]\n" +
    "[[<Axes: > <Axes: > <Axes: >]]\n" +
    "[[[<Axes: > <Axes: >]\n  [<Axes: > <Axes: >]\n  [<Axes: > <Axes: >]]]\n" +
    "(2,) True True (2, 2)\n");
});

test("an int subclass or __index__ object named bool or bool_ is still an index, as matplotlib's (only real bools are masks)", () => {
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
  assert.equal(out, "(2,) True\n[[[<Axes: > <Axes: >]\n  [<Axes: > <Axes: >]\n  [<Axes: > <Axes: >]]]\n[]\n");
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

test("a row-index list is read as numpy.asarray reads it: numpy bools, uint64 wrapping, non-integer entries, a list subclass", () => {
  // (the expected lines are what NumPy 2.5.1 prints for the same program on a 3x2 object array, which is what
  // Matplotlib's subplots returns)
  const out = run(`
import numpy as np
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
name = {id(a[r, c]): "%d%d" % (r, c) for r in range(3) for c in range(2)}
class Row(list):
    def __index__(self):
        return 1
class Mask(list):
    def __bool__(self):
        return False
class I:
    def __index__(self):
        return 1
def show(label, k):
    try:
        v = a[k]
        print(label, tuple(v.shape), [[name[id(x)] for x in r] for r in v] if len(v.shape) == 2 else [name[id(x)] for x in v])
    except IndexError as e:
        print(label, "IndexError", e)
for label, k in [("Row", Row([0])), ("npbool", list(np.array([True, False, True]))), ("npbool+0", [np.bool_(True), 0]),
                 ("True,False,1", [True, False, 1]), ("Mask", Mask([True, False, True])), ("u64+0", [np.uint64(0), 0]),
                 ("u64+True", [np.uint64(1), True]), ("1.0", [1.0]), ("I", [I()]), ("None", [None]),
                 ("2**63", [2**63]), ("2**64-1", [2**64 - 1]), ("2**64", [2**64]), ("-2**63-1", [-2**63 - 1]),
                 ("2**63,1", [2**63, 1]), ("int8,uint8", [np.int8(-1), np.uint8(0)])]:
    show(label, k)`);
  assert.equal(out,
    "Row (2,) ['10', '11']\n" +
    "npbool (2, 2) [['00', '01'], ['20', '21']]\n" +
    "npbool+0 (2, 2) [['10', '11'], ['00', '01']]\n" +
    "True,False,1 (3, 2) [['10', '11'], ['00', '01'], ['10', '11']]\n" +
    "Mask (2, 2) [['00', '01'], ['20', '21']]\n" +
    "u64+0 IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "u64+True (2, 2) [['10', '11'], ['10', '11']]\n" +
    "1.0 IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "I IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "None IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "2**63 IndexError index -9223372036854775808 is out of bounds for axis 0 with size 3\n" +
    "2**64-1 (1, 2) [['20', '21']]\n" +
    "2**64 IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "-2**63-1 IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "2**63,1 IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n" +
    "int8,uint8 (2, 2) [['20', '21'], ['00', '01']]\n");
});

test("a row-index list ignores a dtype attribute on an int subclass or other object, as numpy.asarray does", () => {
  // (the expected lines are what NumPy 2.5.1 prints for the same program on a 3x2 object array, which is what
  // Matplotlib's subplots returns)
  const out = run(`
import numpy as np
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
name = {id(a[r, c]): "%d%d" % (r, c) for r in range(3) for c in range(2)}
class BoolTagged(int):
    dtype = np.dtype("bool")
class StrTagged(int):
    dtype = "int64"
class U64Tagged(int):
    dtype = np.dtype("uint64")
class Tagged:
    dtype = np.dtype("int64")
    def __index__(self):
        return 1
for label, k in [("BoolTagged(2),0", [BoolTagged(2), 0]), ("BoolTagged 1,0,1", [BoolTagged(1), BoolTagged(0), BoolTagged(1)]),
                 ("StrTagged(0)", [StrTagged(0)]), ("U64Tagged(2),-1", [U64Tagged(2), -1]), ("Tagged", [Tagged()])]:
    try:
        print(label, tuple(a[k].shape), [[name[id(x)] for x in r] for r in a[k]])
    except IndexError as e:
        print(label, "IndexError", e)`);
  assert.equal(out,
    "BoolTagged(2),0 (2, 2) [['20', '21'], ['00', '01']]\n" +
    "BoolTagged 1,0,1 (3, 2) [['10', '11'], ['00', '01'], ['10', '11']]\n" +
    "StrTagged(0) (1, 2) [['00', '01']]\n" +
    "U64Tagged(2),-1 (2, 2) [['20', '21'], ['20', '21']]\n" +
    "Tagged IndexError only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices\n");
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

// (expected: the same program on NumPy 2.5.1 object arrays of the same shapes, which is what matplotlib returns: a bool is
// a 0-d mask, an axis of length 1 (True) or 0 (False) where the ints and bools are, or first when a slice is between
// them; the result is a copy, never the row 0 or 1)
test("a bool in a subplots array's index is numpy's 0-d mask, a new axis, not the row 0 or 1 (#7087)", () => {
  const out = run(`
import matplotlib.pyplot as plt, numpy as np
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
n = {id(a[r, c]): "%d%d" % (r, c) for r in range(3) for c in range(2)}
n.update({id(x): "b%d" % k for k, x in enumerate(b)})
for k in ["a[True]", "a[False]", "a[True,]", "a[np.True_,]", "a[True, 0]", "a[0, True]", "a[True, :, 1]", "a[False, 0]",
          "a[..., True]", "a[True, 2, 1]", "b[True]", "b[False]", "b[True, 0]", "b[1, np.True_]", "b[..., True]", "a[..., 0, 0][True]"]:
    r = eval(k)
    print(k, r.shape, [n[id(x)] for x in r.flat])
print(len(a[True]), a[True][0].shape, [r.shape for r in a[True, 0]], a[False, 0].shape)
r = a[True, 0]; r[0, 0] = b[0]; print(a[0, 0] is b[0])`);
  assert.equal(out,
    "a[True] (1, 3, 2) ['00', '01', '10', '11', '20', '21']\n" +
    "a[False] (0, 3, 2) []\n" +
    "a[True,] (1, 3, 2) ['00', '01', '10', '11', '20', '21']\n" +
    "a[np.True_,] (1, 3, 2) ['00', '01', '10', '11', '20', '21']\n" +
    "a[True, 0] (1, 2) ['00', '01']\n" +
    "a[0, True] (1, 2) ['00', '01']\n" +
    "a[True, :, 1] (1, 3) ['01', '11', '21']\n" +
    "a[False, 0] (0, 2) []\n" +
    "a[..., True] (3, 2, 1) ['00', '01', '10', '11', '20', '21']\n" +
    "a[True, 2, 1] (1,) ['21']\n" +
    "b[True] (1, 3) ['b0', 'b1', 'b2']\n" +
    "b[False] (0, 3) []\n" +
    "b[True, 0] (1,) ['b0']\n" +
    "b[1, np.True_] (1,) ['b1']\n" +
    "b[..., True] (3, 1) ['b0', 'b1', 'b2']\n" +
    "a[..., 0, 0][True] (1,) ['00']\n" +
    "1 (3, 2) [(2,)] (0, 2)\n" +
    "False\n");
});

// (expected: the same program on NumPy 2.5.1 object arrays of the same shapes: what ints, slices and '...' pick is a view,
// assigning to it sets the array it came from; one with a bool is a copy; a value is broadcast to what it is assigned to)
test("a subplots array assigns as numpy's: through views, to bool-picked items, broadcast (#7087)", () => {
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
nm = {id(a[r, c]): "%d%d" % (r, c) for r in range(3) for c in range(2)}
nm.update({id(x): "b%d" % k for k, x in enumerate(b)})
show = lambda: print(" ".join(nm[id(x)] for x in a.flat), "|", " ".join(nm[id(x)] for x in b.flat))
x, y = b[0], b[1]
c = a[:, 0]; c[1] = x; show()
a[()][2, 1] = y; show()
r = a[True, 1]; r[0, 0] = x; show()
a[True, 1] = x; show()
a[0] = [y, x]; show()
a[:, 1] = y; show()
a[1:,] = [[x, y]]; show()
t = b[1:,]; t[0] = a[2, 0]; show()
z = b[..., 2]; z[()] = a[1, 1]; show()
b[:] = b[::-1]; show()
b[False] = x; b[True] = a[2, 0]; show()
for k in ["b[:] = [x, y]", "a[1:] = [x, y, x]", "a[0, 0, 0] = x", "b[3] = x", "a[..., 0, 0][0] = x"]:
    try:
        exec(k)
    except Exception as e:
        print(type(e).__name__, e)`);
  assert.equal(out,
    "00 01 b0 11 20 21 | b0 b1 b2\n" +
    "00 01 b0 11 20 b1 | b0 b1 b2\n" +
    "00 01 b0 11 20 b1 | b0 b1 b2\n" +
    "00 01 b0 b0 20 b1 | b0 b1 b2\n" +
    "b1 b0 b0 b0 20 b1 | b0 b1 b2\n" +
    "b1 b1 b0 b1 20 b1 | b0 b1 b2\n" +
    "b1 b1 b0 b1 b0 b1 | b0 b1 b2\n" +
    "b1 b1 b0 b1 b0 b1 | b0 b0 b2\n" +
    "b1 b1 b0 b1 b0 b1 | b0 b0 b1\n" +
    "b1 b1 b0 b1 b0 b1 | b1 b0 b0\n" +
    "b1 b1 b0 b1 b0 b1 | b0 b0 b0\n" +
    "ValueError could not broadcast input array from shape (2,) into shape (3,)\n" +
    "ValueError could not broadcast input array from shape (3,) into shape (2,2)\n" +
    "IndexError too many indices for array: array is 2-dimensional, but 3 were indexed\n" +
    "IndexError index 3 is out of bounds for axis 0 with size 3\n" +
    "IndexError too many indices for array: array is 0-dimensional, but 1 were indexed\n");
});

// (a[[0, 1]] and b[[0]], a list as the whole index, are what Matplotlib 3.11.1 prints (#4214); the other lines are
// sagebrush's own refusal, not a reference output: numpy's fancy indexing, a list, tuple or array inside the index, picks
// rows by position; it is refused with a TypeError here rather than read as a[0, 1] or another wrong row)
test("a subplots array refuses numpy's fancy indexing instead of picking a wrong row (#7087)", () => {
  const out = run(`
import matplotlib.pyplot as plt
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
for k in ["a[((0, 1),)]", "a[((),)]", "b[(1,),]", "a[[0, 1]]", "a[0, [1]]", "b[[0]]"]:
    try:
        print(eval(k))
    except TypeError as e:
        print(k, "TypeError", "fancy indexing isn't supported" in str(e))`);
  assert.equal(out,
    "a[((0, 1),)] TypeError True\n" +
    "a[((),)] TypeError True\n" +
    "b[(1,),] TypeError True\n" +
    "[[<Axes: > <Axes: >]\n [<Axes: > <Axes: >]]\n" +
    "a[0, [1]] TypeError True\n" +
    "[<Axes: >]\n");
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

// (expected: what Matplotlib 3.11.1 prints for the same program: print shows numpy's object array of Axes, each Axes'
// repr, rows wrapped at 75 columns, [] when empty)
test("print shows a subplots array as matplotlib's numpy object array of Axes, wrapped rows and empty ones too", () => {
  const out = run(`
import matplotlib.pyplot as plt
for g in [(1, 9), (2, 9), (4, 1)]:
    _, w = plt.subplots(*g, squeeze=False)
    print(w)
    print(w[0])
    print(w[True])
_, a = plt.subplots(3, 2, squeeze=False)
_, b = plt.subplots(1, 3)
print(a[:0], b[:0], a[None, :, :1], b)
print("%s|%s" % (a[2], b[1:]))`);
  assert.equal(out,
    "[[<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n  <Axes: >]]\n" +
    "[<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n <Axes: >]\n" +
    "[[[<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n   <Axes: > <Axes: >]]]\n" +
    "[[<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n  <Axes: >]\n [<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n  <Axes: >]]\n" +
    "[<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n <Axes: >]\n" +
    "[[[<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n   <Axes: > <Axes: >]\n  [<Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: > <Axes: >\n   <Axes: > <Axes: >]]]\n" +
    "[[<Axes: >]\n [<Axes: >]\n [<Axes: >]\n [<Axes: >]]\n" +
    "[<Axes: >]\n" +
    "[[[<Axes: >]\n  [<Axes: >]\n  [<Axes: >]\n  [<Axes: >]]]\n" +
    "[] [] [[[<Axes: >]\n  [<Axes: >]\n  [<Axes: >]]] [<Axes: > <Axes: > <Axes: >]\n" +
    "[<Axes: > <Axes: >]|[<Axes: > <Axes: >]\n");
});
