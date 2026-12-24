import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fixtures = join(__dirname, "..", "..", "test");
const cli = join(__dirname, "..", "src", "cli.js");

for (const noWasm of ["", "1"]) {
  test(`FFT edge cases against NumPy 2.5.1 with corrected resizing ${noWasm ? "(JavaScript)" : "(WebAssembly enabled)"}`, () => {
    const got = execFileSync(process.execPath, [cli, join(fixtures, "numpy_fft_cases.py")], {
      encoding: "utf8",
      env: { ...process.env, SAGEBRUSH_NO_WASM: noWasm },
    });
    // numpy#28890. Keep the oracle recording intact. A singleton axis
    // pads with zeros, and resizing a longer axis now succeeds too.
    const pin = readFileSync(join(fixtures, "numpy_fft_cases.out"), "utf8");
    const resized = [
      "2 True [[1.0], [1.0]] [[0.0], [0.0]]",
      "2 True [[1.0], [1.0]]",
      "2 returned",
    ];
    assert.equal(got, pin.replace(/^2 .*$/gm, () => resized.shift()!));
    assert.equal(resized.length, 0);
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

test("irfft and hfft refuse an output length past the engine's limit before any work, as NumPy's MemoryError (#3700)", () => {
  // (the half spectrum, N // 2 + 1 points, fits where the output does not: NumPy's float64 output is admitted first,
  // before the input is converted or any buffer is filled, so each is refused at once with NumPy 2.5.1's message,
  // which names that output; a refusal of an intermediate buffer would name another size or dtype)
  const program = `
import numpy as np
def show(label, f):
    try:
        f()
    except MemoryError as e:
        print(label, "MemoryError", e)
    except Exception as e:
        print(label, type(e).__name__, e)
for name in ("irfft", "hfft"):
    for n in (6442450946, 6442450945, 2**32 + 1, 2**59):
        show(name, lambda: getattr(np.fft, name)(np.ones(4), n=n))
for name in ("irfft2", "irfftn"):
    show(name, lambda: getattr(np.fft, name)(np.ones((2, 4)), s=(2, 2**31 + 2)))
    show(name, lambda: getattr(np.fft, name)(np.ones((2, 4)), s=(2, 2**58), axes=(0, 1)))
show("broadcast", lambda: np.fft.irfft(np.broadcast_to(np.ones(1), (2**31 + 1,)), n=2**32 + 1))
show("axis 0", lambda: np.fft.irfft(np.ones((4, 3)), n=2**31, axis=0))
`;
  const msg = (size: string, shape: string) => `MemoryError Unable to allocate ${size} for an array with shape ${shape} and data type float64\n`;
  const want = ["irfft", "hfft"].flatMap((name) => [
    `${name} ${msg("48.0 GiB", "(6442450946,)")}`,
    `${name} ${msg("48.0 GiB", "(6442450945,)")}`,
    `${name} ${msg("32.0 GiB", "(4294967297,)")}`,
    `${name} ${msg("4.00 EiB", "(576460752303423488,)")}`,
  ]).concat(["irfft2", "irfftn"].flatMap((name) => [
    `${name} ${msg("32.0 GiB", "(2, 2147483650)")}`,
    `${name} ${msg("4.00 EiB", "(2, 288230376151711744)")}`,
  ])).concat([`broadcast ${msg("32.0 GiB", "(4294967297,)")}`, `axis 0 ${msg("48.0 GiB", "(2147483648, 3)")}`]).join("");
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
