import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A NumPy string array compared with a scalar holding NULs (compared as an element is stored), and
// numpy.linalg's result dtypes (float32 in, float32 out, the empty cases too)
// (test/numpy_str_nul_linalg_single_cases.py), compared with CPython's NumPy.
const TEST = __dirname + "/../../test/";
test("string comparison with NULs and linalg result dtypes are NumPy's", () => {
  const name = "numpy_str_nul_linalg_single_cases.py";
  // (NumPy's own float sums differ in the last bits with AVX-512: the oracle without it, as the audit ran it)
  // (and OpenBLAS on its Haswell kernels: on AVX-512 its linalg kernels sum in another order too)
  const env = { ...process.env, NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR", OPENBLAS_CORETYPE: process.env.OPENBLAS_CORETYPE ?? "Haswell" };
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8", env });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
