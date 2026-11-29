import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Byte order: Sagebrush's arrays are native (little-endian). An explicit big-endian order on a multi-byte type ('>'
// or '!') is refused where an array would claim it, never silently read as native (whose tobytes would then be
// little-endian where NumPy's are big-endian). np.frombuffer reads big-endian data into a native array: its values
// are NumPy's, its dtype and tobytes native, a documented deviation (NumPy's result keeps the '>' order). np.load of
// a big-endian .npy reads through it.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("an explicit big-endian multi-byte dtype is refused, not read as native", () => {
  const out = py(`
import numpy as np
for f in (lambda: np.array([1, 2], dtype='>i4'), lambda: np.zeros(2, '>f8'), lambda: np.arange(3).astype('>i8'),
          lambda: np.dtype('>u2'), lambda: np.empty(1, '!c8'), lambda: np.ones(2, dtype='>f4')):
    try:
        f()
        print("accepted")
    except NotImplementedError as e:
        print(e)
`);
  assert.equal(out, [">i4", ">f8", ">i8", ">u2", "!c8", ">f4"].map((s) => `non-native byte order dtype '${s}' is not supported yet\n`).join(""));
});

test("np.frombuffer reads big-endian data into a native array: NumPy's values, native dtype and tobytes (a documented deviation)", () => {
  const out = py(`
import numpy as np, io
b = bytes.fromhex('0000000100000002fffffffe')
a = np.frombuffer(b, '>i4')
print(a.tolist(), a.dtype, a.tobytes().hex())
print(np.frombuffer(bytes.fromhex('3ff8000000000000'), '>f8').tolist(), np.frombuffer(b'\\x00\\x01', dtype='!u2').tolist())
# (np.load of a big-endian .npy file: the header's '>i4' read through frombuffer)
hdr = "{'descr': '>i4', 'fortran_order': False, 'shape': (3,), }"
hdr = hdr + " " * (63 - len(hdr)) + "\\n"
f = io.BytesIO(b"\\x93NUMPY\\x01\\x00" + bytes([len(hdr), 0]) + hdr.encode() + b)
print(np.load(f).tolist())
`);
  assert.equal(out, "[1, 2, -2] int32 0100000002000000feffffff\n[1.5] [1]\n[1, 2, -2]\n");
});
