import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// find_peaks with distance over equal peaks closer than distance: which one is kept follows argsort's tie order, which
// is NumPy 2.5.1's X86_V3 (AVX2) order, the pinned oracle's (#21962).  SciPy 1.18.1's choice changes with the CPU
// (#11663), so these rows can't be compared with live SciPy on every machine (scipy-tests/test_signal.py keeps only
// ties every order agrees on).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("find_peaks distance ties: of equal peaks closer than distance, the one NumPy's X86_V3 argsort order keeps", () => {
  const got = py(`
import numpy as np
from scipy.signal import find_peaks
for x, d in (([0, 1, 0, 1, 0, 1, 0], 3), ([0, 1, 0, 1, 0, 1, 0, 1, 0], 5), ([0, 2, 0, 2, 0, 1, 0, 1, 0], 3),
             (np.tile([0.0, 1.0], 12), 3), (np.tile([0.0, 1.0, 0.0], 8), 4.5), (np.tile([0.0, 1.0, 1.0, 0.0], 6), 5)):
    print(find_peaks(x, distance=d)[0].tolist())
`);
  assert.equal(got, [
    "[1, 5]",
    "[1, 7]",
    "[1, 5]", // (SciPy on an AVX2 machine, the pinned oracle: [1, 5])
    "[1, 5, 9, 13, 17, 21]",
    "[4, 10, 16, 22]",
    "[5, 13, 21]",
  ].join("\n") + "\n");
});
