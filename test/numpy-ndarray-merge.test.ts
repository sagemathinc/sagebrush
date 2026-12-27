import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Regenerate the expected rows by running the program with CPython 3.14.10 and NumPy 2.5.1.
test("ndarray views, flat iteration, layout and ufunc dispatch work together", () => {
  const program = `
import sys
sys.tracebacklimit = 0
import numpy as np

def alignment():
    b = bytearray(32)
    a = np.ndarray((2, 2), '>i2', b, 1, (5, 2))
    v = np.frombuffer(b, '>i2', 2, 1)
    a.flat = [4, 7, 9]
    v[1] = 8
    try:
        a.setflags(align=True)
    except ValueError as e:
        error = str(e)
    return (a.flags.aligned, a[1].flags.aligned, v.flags.aligned,
            a.tolist(), v.tolist(), error)

def overlap():
    a = np.arange(4).reshape(2, 2)
    b = a.copy()
    it = a.T.flat
    a.T.flat = a
    b.T.flat[:] = b
    return a.tolist(), b.tolist(), it.copy().tolist()

def indices():
    a = np.array([1, 0, 2], dtype='i4')
    a.flat[a] = [9, 8, 7]
    f = a.flat
    next(f)
    try:
        f[[True, False, True]]
    except IndexError:
        before = f.index
    return a.tolist(), before, f[range(2)].tolist(), f[1.5].item(), f.index

def layouts():
    a = np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0)[:, ::-1]
    b = np.asarray(a, dtype='>i2', order='A', copy=True)
    c = np.array(b, copy=False, ndmin=4)
    return b.strides, b.transpose(2, 0, 1).tobytes().hex(), c.strides, np.shares_memory(b, c)

def other_types():
    result = []
    for dt in (str, object):
        a = np.array([['a', 'b'], ['c', 'd']], dtype=dt, order='F')
        f = a.flat
        a.flat = ['x','y']
        result.append((type(f) is np.flatiter, f.base is a, f.copy().tolist(),
                       (f == 'x').tolist(), np.asarray(a, copy=True).strides))
    return result

def dispatch():
    class Override:
        def __array_ufunc__(self, op, method, *args, **kw):
            return op.__name__, method
    a = np.array([[1, 2], [3, 4]], order='F')
    return a @ Override(), (a == a).strides, np.equal(a, a, order='C').strides

for case in (alignment, overlap, indices, layouts, other_types, dispatch):
    try:
        print(case())
    except Exception as e:
        print(type(e).__name__, str(e))
`;
  const actual = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });
  assert.equal(actual, `
(False, True, False, [[4, 8], [9, 4]], [4, 8], 'cannot set aligned flag of mis-aligned array to True')
([[0, 2], [1, 3]], [[0, 1], [1, 3]], [0, 1, 2, 3])
([8, 9, 7], 1, [8, 9], 9, 0)
((6, 2, 12), '000200010000000500040003000800070006000b000a0009', (12, 6, 2, 12), True)
[(True, True, ['x', 'y', 'x', 'y'], [True, False, True, False], (4, 8)), (True, True, ['x', 'y', 'x', 'y'], [True, False, True, False], (8, 16))]
(('matmul', '__call__'), (1, 2), (2, 1))
`.slice(1));
});

test("flat iterators, raw bool bytes and buffer storage in every operation match the pinned NumPy rows", () => {
  const stem = __dirname + "/../../test/numpy_flat_cases";
  const want = readFileSync(stem + ".out", "utf8").split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", stem + ".py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `row ${i + 1}`);
});

// (in this process, its byte limit lowered: each copy alone is within it, the index's and the value's together are not)
test("a flat assignment's copies are admitted together, before any is made", async () => {
  const np = require("../src/runtime/numpy");
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.handle({ id: 1, code: "import numpy as np\na = np.zeros(1000, 'i4')\nv = np.ones(1000)\nm = np.zeros((2, 500), 'i4', order='F')" });
  const code = `
for f in (lambda: a.flat.__setitem__(slice(None), v), lambda: a.flat.__setitem__(a, v), lambda: a.flat.__setitem__(a, a),
          lambda: a.flat.__setitem__(slice(None), [1] * 2000), lambda: setattr(m, 'flat', np.zeros((2, 1200), 'i4'))):
    try:
        print(f(), a.sum())
    except MemoryError as e:
        print(str(e).split(', more')[0], a.sum())
`;
  const saved = { ...np.ARRAY_LIMITS };
  Object.assign(np.ARRAY_LIMITS, { bytes: 9600 });
  try {
    await s.handle({ id: 2, code });
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
  assert.equal(msgs.filter((m) => m.id === 2 && m.stream).map((m) => m.text).join(""),
    "None 1000\nflat assignment needs 11.7 KiB of working memory 1000\nNone 1000\nflat assignment needs 23.4 KiB of working memory 1000\nNone 1000\n");
});

test("__array__ of a big-endian array: its own dtype in any spelling is the array itself, the other byte order a copy", () => {
  const program = `
import numpy as np
a = np.arange(3).astype(">i4")
for d in (None, ">i4", "<i4", ">i04", a.dtype):
    r = a.__array__(d)
    print(r.dtype.str, r is a, r.tolist())
try: a.__array__("<i4", copy=False)
except ValueError as e: print(str(e)[:40])
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });
  assert.equal(out, `>i4 True [0, 1, 2]
>i4 True [0, 1, 2]
<i4 False [0, 1, 2]
>i4 True [0, 1, 2]
>i4 True [0, 1, 2]
Unable to avoid copy while creating an a
`);
});
