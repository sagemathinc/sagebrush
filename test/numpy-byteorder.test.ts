import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("ndarray, dtype, frombuffer and the array protocols match the pinned NumPy rows", () => {
  const stem = __dirname + "/../../test/numpy_ndarray_cases";
  const want = readFileSync(stem + ".out", "utf8").split("\n");
  const got = py(readFileSync(stem + ".py", "utf8")).split("\n");
  // The declared deviation (design/python-deviations.md, "A NumPy array never pins its buffer's size"): NumPy refuses to
  // re-size a buffer while an array of it is alive. The rows file keeps NumPy's answers.
  const unpinned: Record<string, string> = {
    "resize": "[1, 2, 3]",
    "resize view": "[1, 2, 3]",
    "array resize": "([2, 3, 4], [2, 3])",
    "array lock": "([], [9, 5, 9, 5], [5, 9, 5])",
    "bytearray release": "UnboundLocalError \"cannot access local variable 'held' where it is not associated with a value\"",
    "array release": "UnboundLocalError \"cannot access local variable 'held' where it is not associated with a value\"",
  };
  for (const [label, value] of Object.entries(unpinned)) {
    const i = want.findIndex((row) => row.startsWith(label + " ") && /BufferError|re-size|cannot resize/.test(row));
    assert.notEqual(i, -1, label);
    want[i] = label + " " + value;
  }
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `row ${i + 1}`);
});

// CPython 3.14.10, NumPy 2.5.1. A single swapped input still needs native
// order, while folding the three dtypes pairwise would give float64.
test("non-native arrays keep sequence promotion and object comparisons", () => {
  const out = py(`
import numpy as np
from decimal import Decimal
from fractions import Fraction
a = np.array([1, 2], '>i2')
f = a.flat
next(f)
print((a == Decimal(1)).tolist(), (f < Fraction(3, 2)).tolist())
print(np.concatenate([a]).dtype.str, np.stack([a]).dtype.str)
print(np.stack([np.array([1], 'i1'), np.array([2], '>u2'), np.array([3], '>f4')]).dtype.str)
`);
  assert.equal(out, "[True, False] [True, False]\n<i2 <i2\n<f4\n");
});

test("asarray shares live buffers, checks copies and casts wide integers once", () => {
  const out = py(`
import numpy as np
b = bytearray([1, 2])
v = np.asarray(b, copy=False)
b[0] = 3
r = memoryview(b'ab')
r.release()
print(v.tolist(), np.asarray(r).shape, np.asarray(r).dtype.str)
m = memoryview(bytearray(16)).cast('q')
m[1] = 2**62 + 2**38 + 1
print(np.asarray(m[::-1], dtype='>f4').tobytes().hex())
for a, kw in ((b, dict(dtype='>u2')), (np.arange(4).reshape(2, 2), dict(order='F'))):
    try:
        np.asarray(a, copy=False, **kw)
    except ValueError as e:
        print(type(e).__name__)
`);
  assert.equal(out, "[3, 2] () |O\n5e80000100000000\nValueError\nValueError\n");
});

// Sage 10.10 converts 1/2 to float64 here. Python complex objects cannot be ordered.
test("ndarray and flat comparisons convert Sage rationals", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
import numpy as np
a = np.array([1j, 2j, 1+1j])
print(a < 1/2)
print(a.flat < 1/2)
`], { encoding: "utf8" });
  assert.equal(out, "[ True  True False]\n[ True  True False]\n");
});

test("refuse pointer and out-of-bounds interfaces before accessing storage", () => {
  const out = py(`
import numpy as np
class A:
    def __array__(self, dtype=None, copy=None):
        raise AssertionError("must not fall back")

for data in ((1234, True), 1234, b'x'):
    A.__array_interface__ = dict(shape=(2,), typestr='>i2', data=data, version=3)
    for f in (np.array, np.asarray):
        try:
            f(A())
        except NotImplementedError as e:
            print(e)
`);
  assert.equal(out, "__array_interface__ integer data pointers are not supported\n".repeat(4) +
    "__array_interface__ outside the supplied buffer is not supported\n".repeat(2));
});

test("unsupported storage and element representations are named", () => {
  const out = py(`
import numpy as np
class Missing:
    __array_interface__ = dict(shape=(1,), typestr='<i2', version=3)

for f in (lambda: np.asarray([1], like=object()), lambda: np.asarray(Missing()), lambda: np.ndarray(1, 'u1', bytes(4), -1),
          lambda: np.frombuffer(b'hello world', dtype='S1', count=5, offset=6),
          lambda: np.dtype('S2'), lambda: np.array([(1, 2), (3, 4)], dtype=[('a', '<i4'), ('b', '<i4')]),
          lambda: np.array([(1., 2), (3., 4)], dtype='f4,i4'),
          lambda: np.array([[1, 2], [3, 4]], dtype=np.object_, ndmax=1),
          lambda: np.ndarray(2, 'u1', np.arange(4, dtype='i8'))):
    try:
        f()
    except NotImplementedError as e:
        print(e)
`);
  assert.match(out, /^asarray\(like=\) is not supported\n__array_interface__ without a data buffer.*\nnegative buffer offset.*\n.*S1.*\n.*S2.*\nstructured dtype is not.*\nstructured dtype is not.*\n.*ndmax.*\nreinterpreting native int64.*\n$/);
});

test("the byte-order descriptor and bytes survive frombuffer and load", () => {
  const out = py(`
import numpy as np, io
b = bytes.fromhex('0000000100000002fffffffe')
a = np.frombuffer(b, '>i4')
print(a.tolist(), a.dtype, a.tobytes().hex())
print(np.frombuffer(bytes.fromhex('3ff8000000000000'), '>f8').tolist(), np.frombuffer(b'\\x00\\x01', dtype='>u2').tolist())
# (np.load of a big-endian .npy file: the header's '>i4' read through frombuffer)
hdr = "{'descr': '>i4', 'fortran_order': False, 'shape': (3,), }"
hdr = hdr + " " * (63 - len(hdr)) + "\\n"
f = io.BytesIO(b"\\x93NUMPY\\x01\\x00" + bytes([len(hdr), 0]) + hdr.encode() + b)
print(np.load(f).tolist())
`);
  assert.equal(out, "[1, 2, -2] >i4 0000000100000002fffffffe\n[1.5] [1]\n[1, 2, -2]\n");
});

// Sagebrush's shapes are doubles: a dimension a double doesn't hold exactly (2**53 + 1, 2**63 - 1) is refused, never
// rounded (NumPy makes these views, of size 9007199254740993 or 9223372036854775807), once NumPy's own checks on the
// exact values have passed: a shape NumPy refuses gets NumPy's error, not the refusal. Exact 64-bit dimensions wait on
// the int64 storage project (#2637).
test("a dimension a double doesn't hold is refused after NumPy's checks, never rounded", () => {
  const out = py(`
import numpy as np
i8 = np.zeros((), 'int8')
for f in (lambda: np.broadcast_to(i8, (2**53 + 1,)), lambda: np.broadcast_to(i8, (2**63 - 1,)),
          lambda: np.broadcast_to(i8, (2**63 - 1, 1)), lambda: np.broadcast_to(i8, (2**53 + 1, 0)),
          lambda: np.broadcast_to(np.zeros((), 'float64'), (2**53 + 1,)), lambda: np.broadcast_to(np.zeros((), 'int16'), (2**62 - 1,)),
          lambda: np.empty((2**53 + 1, 0), 'int8'), lambda: np.zeros(0, 'int8').reshape((2**53 + 1, 0)),
          lambda: np.broadcast_arrays(np.broadcast_to(i8, (2**53 + 1, 1)), np.zeros((1, 1)))):
    try:
        print("made", f())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is ")[0])
# (NumPy's errors where NumPy refuses, the exact values checked first)
for f in (lambda: np.broadcast_to(i8, (2**53 + 1, 2**20)), lambda: np.broadcast_to(np.zeros((), 'int16'), (2**62 + 1,)),
          lambda: np.empty((2**53 + 1,), 'int8'), lambda: np.zeros(0, 'int8').reshape((2**53 + 1,)), lambda: np.broadcast_to(i8, (2**63,))):
    try:
        f()
    except (ValueError, MemoryError) as e:
        print(type(e).__name__, e)
`);
  const refused = ["9007199254740993", "9223372036854775807", "9223372036854775807", "9007199254740993", "9007199254740993", "4611686018427387903",
    "9007199254740993", "9007199254740993", "9007199254740993"].map((d) => `NotImplementedError the dimension ${d}\n`).join("");
  assert.equal(out, refused + [
    "ValueError iterator is too large",
    "ValueError array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.",
    "MemoryError Unable to allocate 8.00 PiB for an array with shape (9007199254740993,) and data type int8",
    "ValueError cannot reshape array of size 0 into shape (9007199254740993,)",
    "ValueError Maximum allowed dimension exceeded",
  ].map((s) => s + "\n").join(""));
});

test("the refusal names the int64 storage project", () => {
  const out = py(`
import numpy as np
try:
    np.broadcast_to(np.int8(1), (2**53 + 1,))
except NotImplementedError as e:
    print(e)
`);
  assert.equal(out, "the dimension 9007199254740993 is past 2**53 and not a double's integer: exact 64-bit dimensions are not supported yet (the int64 storage project, #2637)\n");
});

// More refusals of what a double doesn't hold, where NumPy succeeds: a reshape to a dimension past 2**53 (d * d), and
// a str or object array's shape that passes NumPy's size limit with such a dimension. (Strides past 2**53 keep their
// exact values through reshapes, new arrays, transposes and basic indexing: shown exact.)
test("reshape, str and object shapes refused where a double doesn't hold a dimension", () => {
  const out = py(`
import numpy as np
d = 1000000001
for f in (lambda: np.broadcast_to(np.array(7, 'int8'), (d, d)).reshape(d * d), lambda: np.empty((0, 2**60 + 1), 'U1'),
          lambda: np.zeros((2**53 + 1, 0), 'object'), lambda: np.full((0, 2**60 + 1), 'a', 'U1')):
    try:
        print("made", f())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is ")[0].split(",")[0])
print(np.zeros(0, 'int8').reshape((0, d, d))[None].strides, np.zeros(0, 'int8').reshape((0, d, d)).strides, np.broadcast_to(np.array(7, 'int8'), (d, d)).reshape(-1, d).size)
`);
  assert.equal(out, [
    "NotImplementedError the dimension 1000000002000000001",
    "NotImplementedError the dimension 1152921504606846977",
    "NotImplementedError the dimension 9007199254740993",
    "NotImplementedError the dimension 1152921504606846977",
    "(0, 1000000002000000001, 1000000001, 1) (1000000002000000001, 1000000001, 1) 1000000002000000001",
  ].map((s) => s + "\n").join(""));
});

test("direct array.array buffers follow replacement storage and reject a short buffer", () => {
  const out = py(`
import array, numpy as np
b = array.array('B', [1, 2])
a = np.ndarray(2, 'u1', b)
b.extend(array.array('B', range(20)))
b[1] = 6
a[0] = 9
print(b[0], a.tolist())
del b[1:]
try:
    print(a[1])
except BufferError as e:
    print(e)
`);
  assert.equal(out, "9 [9, 6]\nbuffer has been resized below the size of the array view\n");
});

// 64-bit integers in a buffer's bytes are read in bulk, not element by element through a proxy: before, about 30 times
// the native array's time. The bound is loose, for a loaded machine.
test("a sum of 64-bit integers over a buffer takes a native array's time, and reads later writes", () => {
  const out = py(`
import numpy as np, time
n = 1000000
b = bytearray(np.ones(n, 'i8').tobytes())
def best(a):
    times = []
    for i in range(7):
        t = time.perf_counter()
        assert a.sum() == n
        times.append(time.perf_counter() - t)
    return min(times)
own = best(np.ones(n, 'i8'))
print(all(best(np.frombuffer(t, 'i8')) < 10 * own for t in (b, bytes(b))))
a = np.frombuffer(b, 'i8')
b[0] = 5
a[1] = -3
print(a.sum(), b[8:16].hex())
`);
  assert.equal(out, "True\n1000000\nfdffffffffffffff\n".replace("\nfd", " fd"));
});

// A native int64 array holds doubles, so its bytes aren't there to be read the other way: refused, where NumPy
// reads them. (numpy-tests/test_view_byteorder.py has the other dtypes.)
test("a view of a native int64 or uint64 array in the other byte order is refused, not renamed", () => {
  const out = py(`
import numpy as np
for d in ('i8', 'u8'):
    a = np.arange(3).astype(d)
    try:
        a.view('>' + d)
    except NotImplementedError as e:
        print('int64 or uint64' in str(e), a.view('<' + d).tolist(), a.astype('>' + d).tolist())
`);
  assert.equal(out, "True [0, 1, 2] [0, 1, 2]\n".repeat(2));
});

// (a native int64 array can't hold the value: refused before anything is stored)
test("a 64-bit integer no double holds is refused by a native array with nothing written", () => {
  const out = py(`
import numpy as np
big = np.array([1, -2], '>i8').view('<i8')
for write in (lambda a: a.__setitem__(slice(None), big), lambda a: a.flat.__setitem__(slice(None), big), lambda a: a.__setitem__([0, 1], big),
              lambda a: setattr(a, 'flat', big)):
    a = np.array([5, 6])
    try:
        write(a)
    except NotImplementedError:
        print(a.tolist())
`);
  assert.equal(out, "[5, 6]\n".repeat(4));
});

test("views of a buffer's array made again and again keep nothing of the ones before", () => {
  const held = (n: number) => Number(execFileSync(process.execPath, ["-e", `
require("v8").setFlagsFromString("--expose-gc");
const gc = require("vm").runInNewContext("gc");
process.argv.splice(1, process.argv.length, "node", ${JSON.stringify(__dirname + "/../src/cli.js")}, "-c", ${JSON.stringify(`
import numpy as np
v = np.frombuffer(bytearray(8), '<i4')
for i in range(${n}): v = v.view('>i4').view('<i4')
`)});
process.on("exit", () => { gc(); gc(); process.stdout.write(String(process.memoryUsage().heapUsed)); });
require(process.argv[1]);`], { encoding: "utf8" }));
  // (20,000 pairs kept 37 MB)
  assert.ok(held(20000) - held(100) < 10e6);
});
