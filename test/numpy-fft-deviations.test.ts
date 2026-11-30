import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Where numpy.fft deliberately differs from NumPy 2.5.1 (numpy-tests/test_b86_fft.py compares the rest with NumPy
// itself). rfft given only out=(o,) with o's transformed axis of length 0: NumPy's rfft loop takes a length of -1 or -2
// from it and crashes the interpreter; here, as NumPy's fft and irfft do for such an out, o is given back untouched.
const CLI = __dirname + "/../src/cli.js";
test("rfft into out=(o,) whose transformed axis has length 0 gives o, as fft and irfft do", () => {
  const code = [
    "import numpy as np",
    "for x in ([1.0, 2.0], [1.0, 2.0, 3.0]):",
    "    o = np.empty((0, 3), complex)",
    "    r = np.fft.rfft(x, out=(o,))",
    "    print(r is o, r.shape)",
    "o = np.empty((0, 3), complex)",
    "print(np.fft.ihfft([1.0, 2.0], out=(o,)) is o)",
  ].join("\n");
  const out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim();
  assert.equal(out, "True (0, 3)\nTrue (0, 3)\nTrue");
});
