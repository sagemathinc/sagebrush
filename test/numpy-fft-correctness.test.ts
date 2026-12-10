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

test("irfft and hfft refuse an output length past the engine's limit before rebuilding the half spectrum (#3700)", () => {
  // (the half spectrum, N // 2 + 1 points, fits where the N-point work buffer does not: that buffer is admitted
  // first, so these are refused at once rather than after filling tens of GB)
  const program = `
import numpy as np
for name in ("irfft", "hfft"):
    for n in (6442450946, 6442450945, 2**32 + 1):
        try:
            getattr(np.fft, name)(np.ones(4), n=n)
        except MemoryError:
            print(name, n, "MemoryError")
for name in ("irfft2", "irfftn"):
    try:
        getattr(np.fft, name)(np.ones((2, 4)), s=(2, 2**31 + 2))
    except MemoryError:
        print(name, "MemoryError")
`;
  const want = ["irfft", "hfft"].flatMap((name) => [6442450946, 6442450945, 2 ** 32 + 1].map((n) => `${name} ${n} MemoryError\n`))
    .concat(["irfft2 MemoryError\n", "irfftn MemoryError\n"]).join("");
  for (const noWasm of ["", "1"]) {
    const got = execFileSync(process.execPath, [cli, "-c", program], {
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, SAGEBRUSH_NO_WASM: noWasm },
    });
    assert.equal(got, want);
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
