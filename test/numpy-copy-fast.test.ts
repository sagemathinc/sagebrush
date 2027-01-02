import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A float or complex array copied into one of its dtype and shape, both C-contiguous (np.array(copy=True), .copy(),
// concatenate's pieces, a[...] = b), is one copy of the buffer: each result is compared, byte for byte, with the same
// values written element by element (NaN payloads, -0.0 and subnormals kept), for views at an offset, read-only
// sources, an overlapping assignment and zero-size pieces past the end of their buffer.
const run = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" }).trim();

test("same-dtype contiguous copies: the element-by-element copy's bytes, flags and errors", () => {
  const out = run(`
import numpy as np, struct
pay = struct.unpack(">d", bytes.fromhex("fff8000000000042"))[0]
vals = [1.5, -0.0, 5e-324, float("inf"), pay, 1e308, -2.25, 0.0]
def ref(rows, dt):
    # (the values element by element, from Python lists of floats or complexes)
    return np.array(rows, dtype=dt)
bad = n = 0
for dt in (np.float64, np.float32, np.complex128, np.complex64):
    base = np.array(vals, dtype=np.float64).astype(dt)
    if base.dtype.kind == "c":
        base = base + 1j * base[::-1]
    for a in (base, base[3:], base.reshape(2, 4), base.reshape(2, 4)[1:], base[2:2], base.reshape(2, 4)[2:]):
        l = a.tolist()
        h = [r + r for r in l] if a.ndim == 2 else l + l
        for got, rows in ((np.array(a, copy=True), l), (a.copy(), l), (np.concatenate([a, a]), l + l), (np.hstack([a, a]), h)):
            want = ref(rows, a.dtype).reshape(got.shape)
            n += 1
            if got.tobytes() != want.tobytes() or got.dtype != want.dtype or got.shape != want.shape or not got.flags.writeable:
                bad += 1
                print("differs", dt.__name__, a.shape, got.shape)
ro = np.array(vals); ro.flags.writeable = False
c = np.array(ro, copy=True)
print(n, bad, c.flags.writeable, c.tobytes() == ro.tobytes())
o = np.array(vals); o[1:] = o[:-1]
print(o.tobytes().hex()[:48])
e = np.concatenate([np.ones((3, 2), dtype=complex), np.ones((0, 2), dtype=complex)])
print(e.shape, np.concatenate([np.zeros((0, 4), dtype=complex), np.zeros((0, 4), dtype=complex)]).shape)
`);
  assert.equal(out, [
    "96 0 True True",
    "000000000000f83f000000000000f83f0000000000000080",
    "(3, 2) (0, 4)",
  ].join("\n"));
});

// (the same list read many times: which read lost the bits depended on what had run before)
test("a list of complex numbers keeps the bits of its NaNs", () => {
  const out = run(`
import numpy as np, struct
pay = struct.unpack(">d", bytes.fromhex("fff8000000000042"))[0]
l = [complex(pay, 1.5), complex(2, -0.0), 3j]
print({np.array(l, dtype=np.complex128).tobytes()[:8].hex() for _ in range(300)})`);
  assert.equal(out, "{'420000000000f8ff'}");
});
