import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Outputs from NumPy 2.5.1, including the conversion and integer-loop errors.
test("NumPy integer true division converts Python integers to float64", () => {
  const rows = [
    ["129 / np.int8(3)", "np.float64(43.0)"],
    ["np.int8(3) / 129", "np.float64(0.023255813953488372)"],
    ["-3 / np.uint8(2)", "np.float64(-1.5)"],
    ["2**64 / np.int8(2)", "np.float64(9.223372036854776e+18)"],
    ["(2**53 + 1) / np.int8(3)", "np.float64(3002399751580330.5)"],
    ["np.true_divide(129, np.int8(3))", "np.float64(43.0)"],
    ["129 / np.array([3], dtype=np.int8)", "array([43.])"],
    ["129 / np.float32(3)", "np.float32(43.0)"],
    ["129 / np.bool_(True)", "np.float64(129.0)"],
    ["10**400 / np.int8(3)", "OverflowError int too large to convert to float"],
    ["np.int8(3) / 10**400", "OverflowError int too large to convert to float"],
    ["129 // np.int8(3)", "OverflowError Python integer 129 out of bounds for int8"],
    ["129 + np.int8(3)", "OverflowError Python integer 129 out of bounds for int8"],
  ];
  const src = "import numpy as np\n" + rows.map(([expr]) =>
    `try:\n    print(repr(${expr}))\nexcept Exception as e:\n    print(type(e).__name__, str(e))`).join("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, rows.length);
  rows.forEach(([expr, want], i) => assert.equal(got[i], want, expr));
});
