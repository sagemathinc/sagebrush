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

test("real FFTs carry non-finite data through as NumPy's pocketfft does, into out", () => {
  // (NumPy 2.5.1's values: the infinity's sign follows each sample's cosine; once refused here)
  const program = `
import numpy as np
out = np.full(17, 123.)
print(np.fft.irfft([0., float("inf")], n=17, out=out) is out, out.tolist())
`;
  assert.equal(execFileSync(process.execPath, [cli, "-c", program], { encoding: "utf8" }),
    "True [inf, inf, inf, inf, inf, -inf, -inf, -inf, -inf, -inf, -inf, -inf, -inf, inf, inf, inf, inf]\n");
});

test("an oversized length is refused with MemoryError, promptly, before any plan is chosen", () => {
  // (2 n - 1 past exact integers: the length's plan must not be searched for before the length is admitted)
  const program = `
import numpy as np
for name in ("rfft", "ihfft", "fft", "ifft", "irfft", "hfft"):
    try:
        getattr(np.fft, name)([1.], n=18014398509481762)
    except MemoryError:
        print(name, "MemoryError")
`;
  for (const noWasm of ["", "1"]) {
    const got = execFileSync(process.execPath, [cli, "-c", program], {
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, SAGEBRUSH_NO_WASM: noWasm },
    });
    assert.equal(got, ["rfft", "ihfft", "fft", "ifft", "irfft", "hfft"].map((name) => `${name} MemoryError\n`).join(""));
  }
});

test("an empty batch at an oversized length gives NumPy's empty result, promptly, with no plan searched", () => {
  const program = `
import numpy as np
for name in ("rfft", "ihfft", "fft", "irfft"):
    print(name, getattr(np.fft, name)(np.empty((0, 4294980178901882))).shape)
`;
  for (const noWasm of ["", "1"]) {
    const got = execFileSync(process.execPath, [cli, "-c", program], {
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, SAGEBRUSH_NO_WASM: noWasm },
    });
    assert.equal(got, "rfft (0, 2147490089450942)\nihfft (0, 2147490089450942)\nfft (0, 4294980178901882)\nirfft (0, 8589960357803762)\n");
  }
});
