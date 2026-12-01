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

// rfft into out=(o,) with o of length 0 along the axis, a single row: NumPy's rfft crashes; here NumPy's fft's error.
// And a transform of length 0 in single precision with 2 or 3 rows: NumPy's wheels raise that error (their
// single-precision loops vectorize from 4 rows, a vector of floats; their double-precision ones from 2, and give o
// back as here), a build-dependent choice not followed: o is given back as in double precision.
test("a transform of length 0 from out: one row is NumPy's error, more give o back in either precision", () => {
  const code = [
    "import numpy as np",
    "for f in (np.fft.rfft, np.fft.ihfft):",
    "    try:",
    "        f([1.0, 2.0], out=(np.empty(0, complex),))",
    "    except RuntimeError as e:",
    "        print(e)",
    "for rows in (2, 3):",
    "    o = np.empty((rows, 0), np.complex64)",
    "    print(np.fft.fft(np.ones((rows, 2), np.complex64), norm='forward', out=(o,)) is o)",
  ].join("\n");
  const out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim();
  assert.equal(out, "zero-length FFT requested\nzero-length FFT requested\nTrue\nTrue");
});

// hfft of an object array: the conjugate's result is admitted as any object array is, before any element's
// conjugate() is called (NumPy has no such limit; with it lowered to one element, MemoryError and no call made)
test("hfft's object conjugate is admitted before conjugate() is called (elements lowered to 1)", async () => {
  const np = require("../src/runtime/numpy");
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  const run = async (code: string) => {
    const n = ++id;
    await s.handle({ id: n, code });
    return msgs.filter((m) => m.id === n && m.stream).map((m) => m.text).join("");
  };
  await run("import numpy as np\nseen = []\nclass C:\n    def conjugate(self):\n        seen.append(1)\n        return 0\na = np.array([C(), C()], object)");
  const saved = { ...np.ARRAY_LIMITS };
  try {
    np.ARRAY_LIMITS.elements = 1;
    const out = await run("try:\n    np.fft.hfft(a)\nexcept MemoryError:\n    print('refused', len(seen))");
    assert.equal(out, "refused 0\n");
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
});
