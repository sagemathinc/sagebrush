import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// np.zeros, ones, empty and full in C or Fortran order (#3881: order was ignored), and NumPy's errors for any
// other order: compared with CPython's NumPy, line by line, test/numpy_constructor_order_cases.py.
const TEST = __dirname + "/../../test/";
test("np.zeros, ones, empty and full with order, as NumPy's", () => {
  const name = "numpy_constructor_order_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8", timeout: 120_000 }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// A same-dtype buffer is shared, so a write shows in it; a cast needs a copy.
test("copy=False shares a buffer of the same dtype and refuses a cast", () => {
  const program = `
import numpy as np
for make in (np.asarray, np.array):
    for dt in (np.uint8, np.int16):
        try:
            b = bytearray([1, 2])
            make(memoryview(b), dtype=dt, copy=False, order="C")[1] = 7
            print(list(b))
        except Exception as e:
            print(type(e).__name__)
`;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });
  assert.equal(got, "[1, 7]\nValueError\n".repeat(2));
});
