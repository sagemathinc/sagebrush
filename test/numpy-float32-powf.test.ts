import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// float32 power was pow in double rounded to float, which differs from
// NumPy's float32 loop, glibc's powf (not correctly rounded), in a few
// results; it is that powf now (src/runtime/libm.ts, glibcPowf). Compared
// with CPython's NumPy without AVX-512 (glibc's loops; test/numpy-oracle.ts):
// test/numpy_float32_powf_cases.py.
const TEST = __dirname + "/../../test/";
test("float32 power is glibc's powf, as NumPy's, to the bit", () => {
  const name = "numpy_float32_powf_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// (np.power of two float32 scalars was pow rounded to float; NumPy's value, and the array loop's)
test("np.power of two float32 scalars is the array loop's powf", () => {
  const code = `import numpy as np
x, y = np.float32(0.976555347442627), np.float32(-3579.42431640625)
print(float(np.power(x, y)).hex(), float(x ** y).hex())
r = np.random.RandomState(1)
a, b = r.uniform(0.5, 2, 300).astype(np.float32), r.uniform(-120, 120, 300).astype(np.float32)
print(all(np.power(p, q) == np.power(np.array([p, p]), np.array([q, q]))[0] for p, q in zip(a, b)))
print(all(np.power(p, np.float32(e)) == np.power(a, np.float32(e))[i] for e in (-1, 0, 0.5, 1, 2, 3) for i, p in enumerate(a)))
`;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  assert.equal(got, "0x1.6ca7860000000p+122 0x1.6ca7860000000p+122\nTrue\nTrue\n");
});
