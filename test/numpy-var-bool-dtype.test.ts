import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// var/std with dtype=bool follow the pinned NumPy, 2.5.1, which computes them in float64
// (np.var([True, False, True], dtype=bool) is 0.3333333333333333); NumPy 2.5.5 raises
// TypeError on the boolean subtraction instead, so numpy-tests (run against a local NumPy)
// leaves this case out (B74). Any other dtype computes in it (int16 var of [0, 2, 3] is 2).
const CLI = __dirname + "/../src/cli.js";
test("var and std with dtype=bool as NumPy 2.5.1", () => {
  const code = [
    "import numpy as np",
    "print(repr(np.var([True, False, True], dtype=np.bool_)))",
    "print(repr(np.std([True, False, True], dtype=np.bool_)))",
    "print(repr(np.var([0, 2, 3], dtype='int16')))",
  ].join("\n");
  const got = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" });
  assert.equal(got, "np.float64(0.3333333333333333)\nnp.float64(0.5773502691896257)\nnp.int16(2)\n");
});
