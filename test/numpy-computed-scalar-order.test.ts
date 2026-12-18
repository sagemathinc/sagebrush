import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A computed complex64 scalar (a 0-d arithmetic result) converted by np.asarray / np.array with an explicit order
// (C, F, A, K) or copy=None is a new array, as NumPy's: writing to it leaves the scalar unchanged, and its value is the
// scalar's (no float32 re-rounding of the stored parts); copy=False is NumPy's ValueError. Compared with the runner's
// NumPy.
test("computed complex64 scalars convert to new arrays under every order and copy=None", () => {
  const src = `import numpy as np
for order in ["C", "F", "A", "K"]:
    s = np.array(4097+4097j, dtype=np.complex64) + 0
    y = np.asarray(s, order=order)
    print("product", order, (y*y).item())
    a = np.array(1+2j, dtype=np.complex64)
    s = a + a
    b = np.asarray(s, order=order)
    b[()] = 9
    print("asarray alias", order, s.item(), b.item())
    s = np.square(np.array(2+1j, dtype=np.complex64))
    r = np.array(s, order=order, copy=None)
    r[()] = 0
    print("array copy=None alias", order, s.item(), r.item())
try:
    np.array(np.array(1+2j, dtype=np.complex64) + 0, copy=False)
    print("copy=False", "no error")
except ValueError:
    print("copy=False", "ValueError")`;
  const want = execFileSync("python3", ["-c", src], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got, want);
});
