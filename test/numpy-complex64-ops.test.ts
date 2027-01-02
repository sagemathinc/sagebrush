import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { NO_AVX512, numpyOracle } from "./numpy-oracle";

// complex64 arithmetic as NumPy's single-precision loops, each step rounded to float32 (division, product,
// integer powers, reciprocal), np.complex64's parts rounded to float32 on construction, and its repr and str
// in float32's shortest digits (audit B1517 #5): test/numpy_complex64_ops_cases.py against CPython's NumPy.
const TEST = __dirname + "/../../test/";
test("complex64 division, product, powers and reciprocal are NumPy's to the bit; its parts and repr are float32's", () => {
  const name = "numpy_complex64_ops_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// The live arithmetic rows above already exercise square on arrays. Use a
// fresh process for NumPy 2.5.1's first scalar call and its cached repeat.
test("complex64 scalar square changes loops after the first bare call", () => {
  const src = `
import sys
sys.tracebacklimit = 0
import numpy as np
s = np.complex64(4097+4097j)
try:
    print(float(np.square(s).real), float(np.square(s).real))
except Exception as e:
    print(type(e).__name__, str(e))
`;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got.trim(), "1.0 0.0");
});

test("explicit dtype leaves scalar square cold on either side of the cast block boundary", () => {
  const cases = readFileSync(TEST + "numpy_complex64_ops_cases.py", "utf8");
  const probe = cases.slice(cases.indexOf("def cast_cache("), cases.indexOf("def dispatch_cases("));
  for (const n of [65536, 65537]) {
    const src = probe + `cast_cache(${n})\n`;
    const env = { ...process.env, NPY_DISABLE_CPU_FEATURES: NO_AVX512 };
    const want = execFileSync("python3", ["-c", src], { encoding: "utf8", env });
    const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
    assert.equal(want.trim(), `cast-cache ${n} 1.0 0.0`);
    assert.equal(got, want);
  }
});

// (the zeros' signs, infinite and NaN parts, small numbers, views, out=, where= and dtype= too)
test("sign of complex numbers is z / |z|, as NumPy 2.5.1's to the bit", () => {
  const name = "numpy_complex_sign_cases";
  const want = readFileSync(TEST + name + ".out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name + ".py"], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `complex sign row ${i + 1}`);
});
