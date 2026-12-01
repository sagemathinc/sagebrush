import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fixtures = join(__dirname, "..", "..", "test");
const cli = join(__dirname, "..", "src", "cli.js");

for (const noWasm of ["", "1"]) {
  test(`FFT edge cases match NumPy 2.5.1 ${noWasm ? "(JavaScript)" : "(WebAssembly enabled)"}`, () => {
    const got = execFileSync(process.execPath, [cli, join(fixtures, "numpy_fft_cases.py")], {
      encoding: "utf8",
      env: { ...process.env, SAGEBRUSH_NO_WASM: noWasm },
    });
    assert.equal(got, readFileSync(join(fixtures, "numpy_fft_cases.out"), "utf8"));
  });
}

test("real FFT kernels that cannot propagate non-finite data refuse before writing out", () => {
  const program = `
import numpy as np
out = np.full(17, 123.)
try:
    np.fft.irfft([0., float("inf")], n=17, out=out)
except NotImplementedError:
    print(bool(np.all(out == 123.)))
`;
  assert.equal(execFileSync(process.execPath, [cli, "-c", program], { encoding: "utf8" }), "True\n");
});
