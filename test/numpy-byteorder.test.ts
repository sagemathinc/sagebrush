import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Byte order: Sagebrush's arrays are native (little-endian). An explicit big-endian order on a multi-byte type ('>')
// is refused where an array would claim it, never silently read as native (whose tobytes would then be
// little-endian where NumPy's are big-endian). np.frombuffer reads big-endian data into a native array: its values
// are NumPy's, its dtype and tobytes native, a documented deviation (NumPy's result keeps the '>' order). np.load of
// a big-endian .npy reads through it.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("an explicit big-endian multi-byte dtype is refused, not read as native", () => {
  const out = py(`
import numpy as np
for f in (lambda: np.array([1, 2], dtype='>i4'), lambda: np.zeros(2, '>f8'), lambda: np.arange(3).astype('>i8'),
          lambda: np.dtype('>u2'), lambda: np.empty(1, '>c8'), lambda: np.ones(2, dtype='>f4')):
    try:
        f()
        print("accepted")
    except NotImplementedError as e:
        print(e)
`);
  assert.equal(out, [">i4", ">f8", ">i8", ">u2", ">c8", ">f4"].map((s) => `non-native byte order dtype '${s}' is not supported yet\n`).join(""));
});

test("np.frombuffer reads big-endian data into a native array: NumPy's values, native dtype and tobytes (a documented deviation)", () => {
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
  assert.equal(out, "[1, 2, -2] int32 0100000002000000feffffff\n[1.5] [1]\n[1, 2, -2]\n");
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

// More refusals of what a double doesn't hold, where NumPy succeeds: a reshape to a dimension past 2**53 (d * d), a str
// or object array's shape that passes NumPy's size limit with such a dimension, and a stride past 2**53 whose exact
// value isn't known (a new axis's view of an array whose strides were rounded: strides a reshape or a new array
// computes keep their exact values, and a transpose carries them)
test("reshape, str and object shapes, and strides past 2**53 refused where a double may not hold them", () => {
  const out = py(`
import numpy as np
d = 1000000001
for f in (lambda: np.broadcast_to(np.array(7, 'int8'), (d, d)).reshape(d * d), lambda: np.empty((0, 2**60 + 1), 'U1'),
          lambda: np.zeros((2**53 + 1, 0), 'object'), lambda: np.full((0, 2**60 + 1), 'a', 'U1'),
          lambda: np.zeros(0, 'int8').reshape((0, d, d))[None].strides):
    try:
        print("made", f())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is ")[0].split(",")[0])
print(np.zeros(0, 'int8').reshape((0, d, d)).strides, np.broadcast_to(np.array(7, 'int8'), (d, d)).reshape(-1, d).size)
`);
  assert.equal(out, [
    "NotImplementedError the dimension 1000000002000000001",
    "NotImplementedError the dimension 1152921504606846977",
    "NotImplementedError the dimension 9007199254740993",
    "NotImplementedError the dimension 1152921504606846977",
    "NotImplementedError a stride past 2**53",
    "(1000000002000000001, 1000000001, 1) 1000000002000000001",
  ].map((s) => s + "\n").join(""));
});
