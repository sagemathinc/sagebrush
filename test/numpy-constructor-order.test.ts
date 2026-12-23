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

// NumPy shares a same-dtype buffer here. Until that is supported, refuse
// explicitly, including when order or copy selects the array constructor.
test("copy=False distinguishes unsupported buffer sharing from a required cast", () => {
  const program = `
import numpy as np
for make in (np.asarray, np.array):
    for dt in (np.uint8, np.int16):
        try:
            make(memoryview(bytearray([1])), dtype=dt, copy=False, order="C")
        except Exception as e:
            print(type(e).__name__)
`;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });
  assert.equal(got, "NotImplementedError\nValueError\n".repeat(2));
});
