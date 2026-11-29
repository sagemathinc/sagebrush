import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Complex multiply and square are computed unfused, as NumPy's loops are written (complex64 in float32, each
// operation rounded). NumPy's x86-64 build fuses the products of its SIMD loop on FMA hardware (re = fma(a, c,
// -(b d)), im = fma(a, d, b c)), so there its results can differ in the last bit, and at overflow: for
// z = complex64(1e20 + 1e20j), that NumPy's multiply(z, z) is -inf+infj, Sagebrush's nan+infj (inf - inf).
// Which one NumPy gives depends on its build and CPU dispatch, so these are Sagebrush's own values, pinned
// (NUMPY.md), not compared with NumPy (numpy-tests/test_b113_dtypes.py keeps the cases both agree on).
const program = [
  "import numpy as np, warnings",
  "warnings.simplefilter('always')",
  "def show(f):",
  "    with warnings.catch_warnings(record=True) as w:",
  "        warnings.simplefilter('always')",
  "        r = f()",
  "    print([(float(v.real).hex(), float(v.imag).hex()) for v in r.ravel()], [str(x.message) for x in w])",
  "z = np.array([1e20 + 1e20j], np.complex64)",
  "show(lambda: np.multiply(z, z))",
  "show(lambda: np.square(z))",
  "y = np.array([1e200 + 1e200j])",
  "show(lambda: np.multiply(y, y))",
  "show(lambda: np.multiply(np.array([0.1 + 0.7j], np.complex64), np.array([0.3 - 0.2j], np.complex64)))",
  "show(lambda: np.multiply(np.array([0.1 + 0.7j]), np.array([0.3 - 0.2j])))",
].join("\n");

test("complex multiply and square are unfused (complex64 in float32), whatever NumPy's dispatch fuses", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" }).split("\n");
  // (complex64: ac = bd = inf in float32, inf - inf = nan; ad + bc = inf; NumPy's flags for the products)
  assert.equal(out[0], "[('nan', 'inf')] ['overflow encountered in multiply', 'invalid value encountered in multiply']");
  assert.equal(out[1], "[('nan', 'inf')] ['overflow encountered in square', 'invalid value encountered in square']");
  assert.equal(out[2], "[('nan', 'inf')] ['overflow encountered in multiply', 'invalid value encountered in multiply']");
  // (finite values: each product and sum rounded once, to float32 for complex64)
  const f = Math.fround;
  const re32 = f(f(f(0.1) * f(0.3)) - f(f(0.7) * f(-0.2))), im32 = f(f(f(0.1) * f(-0.2)) + f(f(0.7) * f(0.3)));
  assert.equal(out[3], `[('${hex(re32)}', '${hex(im32)}')] []`);
  assert.equal(out[4], `[('${hex(0.1 * 0.3 - 0.7 * -0.2)}', '${hex(0.1 * -0.2 + 0.7 * 0.3)}')] []`);
});

// Python's float.hex of a finite nonzero double (13 hex digits)
function hex(x: number): string {
  if (x === 0) return Object.is(x, -0) ? "-0x0.0p+0" : "0x0.0p+0";
  const b = new DataView(new ArrayBuffer(8));
  b.setFloat64(0, x);
  const hi = b.getUint32(0), lo = b.getUint32(4);
  const sign = hi >>> 31 ? "-" : "", e = (hi >>> 20) & 0x7ff;
  const mant = ((BigInt(hi & 0xfffff) << 32n) | BigInt(lo)).toString(16).padStart(13, "0");
  return e === 0 ? `${sign}0x0.${mant}p-1022` : `${sign}0x1.${mant}p${e - 1023 >= 0 ? "+" : ""}${e - 1023}`;
}
