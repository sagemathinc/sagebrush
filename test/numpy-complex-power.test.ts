import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// Complex powers of integer exponents, 0 ** b, np.reciprocal and the `**`
// operator's routes as NumPy's (npy_cpow; its reciprocal loop;
// fast_scalar_power): powers began from 1 + 0j (signed zeros and infinities
// lost), squared with 2 a b, and refused nothing NumPy does but differed in
// the last bits; reciprocal was Smith's division, which NumPy's loop is not.
// Compared with CPython's NumPy without AVX-512 (glibc's loops;
// test/numpy-oracle.ts): test/numpy_complex_power_cases.py.
const TEST = __dirname + "/../../test/";
test("complex powers, reciprocal and z ** -1 are NumPy's to the bit", () => {
  const name = "numpy_complex_power_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// Powers of bases near the largest and smallest doubles and floats, by class, as NumPy 2.5.1's (an intermediate
// e^x past the double range made (1.7e308+1.7e308j) ** (1+1j) inf+nan j, NumPy's finite; log|z| from an overflowing
// hypot made ** (-2+1e308j) 0, NumPy's NaN); complex64 integer powers of the ufunc as its scalar math's (1e-40 **
// -1 is inf+nan j in both); np.multiply of complex64 as NumPy's fused loop (np.multiply(z, z) for z = 1e20+1e20j
// -inf+inf j, z * z nan+inf j); np.complex64's arguments (an imag of a NumPy complex its real part, with
// ComplexWarning; None nan+nan j; bytes parsed as numbers; no keywords): test/numpy_cpow_extremes_cases.py.
test("complex powers near the double and float range's ends, complex64 products and the complex64 constructor, as NumPy", () => {
  const name = "numpy_cpow_extremes_cases.py";
  const want = numpyOracle(TEST + name);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 150, "the oracle printed every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// The same witnesses' values against mpmath 1.3.0 at 400 bits, each part within 2^-42 relative (an ulp of log|z| =
// 710.1 in the angle is 1.1e-13): on the first, Sagebrush's errors are 9e-15 and 1.0e-13, NumPy 2.5.1's 7.6e-14 and
// 1.0e-13; on 0.999, 5.5e-14 and 5.5e-14 here (half an ulp of log|z|), NumPy's 9.8e-15 and 9.7e-15
test("complex128 powers of a base near the largest double: finite and subnormal results within 2^-42 of mpmath's", () => {
  const code = "import numpy as np\nz = np.complex128(1.7e308+1.7e308j)\nfor w in (1+1j, -1.01, 0.999):\n    r = z ** np.complex128(w)\n    print(repr(float(r.real)), repr(float(r.imag)))\n";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" }).trim().split("\n").map((l) => l.split(" ").map(Number));
  const want = [
    [7.161081989644096e307, 8.29899390699471e307],
    [2.405877840296e-312, -2.443969233366e-312],
    [8.363899077592003e307, 8.350771403395172e307],
  ];
  for (let i = 0; i < want.length; i++) {
    for (let j = 0; j < 2; j++) {
      const w = want[i][j], g = got[i][j];
      // (a subnormal part to its own spacing, 2^-1074)
      const tol = Math.max(Math.abs(w) * 2 ** -42, 2 ** -1074);
      assert.ok(Math.abs(g - w) <= tol, `row ${i} part ${j}: got ${g}, mpmath ${w}`);
    }
  }
});

// The final review round's witnesses, each NumPy 2.5.1's exact output (also compared live in the oracle test above):
// a complex64 product with a reversed operand is each operation rounded to float, not fused (no real part 2.8e30,
// and nan+inf j for 1e20+1e20j); np.complex64(x, 2) keeps x's __complex__ value; a 0-d real array as the real part
// gives the imaginary part +0 whatever imag's zero sign, so the phase of np.complex64(np.array(-1.), -0.) is +pi;
// reversed inputs into a reversed out= (or in place) are read forward, fused: at length 3 each part differs from the
// per-operation rounding, and 2^64+2^62 j squared stays finite; a 0-d object array's complex element is kept; with a
// forward where= mask they are not flipped (per operation: no real part 2.8e30)
test("complex64 reversed products, a __complex__ real part and a 0-d array's zero sign, as NumPy 2.5.1", () => {
  const code =
    "import cmath, warnings\nimport numpy as np\nwarnings.simplefilter(\"ignore\")\nclass X:\n    def __complex__(self): return 3+4j\n    def __float__(self): return 3.0\n" +
    "for v in (1e19+1e19j, 1e20+1e20j):\n    a = np.full(3, v, dtype=np.complex64)\n    r = np.multiply(a, a[::-1])[0]\n    print(repr(r), repr(float(r.real)), repr(float(r.imag)))\n" +
    "print(repr(np.complex64(X(), 2)))\nprint(repr(cmath.phase(np.complex64(np.array(-1.), -0.))))\n" +
    "a = np.array([2915571597312-1892666572800j, -3651000074240-1508666638336j, 597285732352-718666661888j], dtype=np.complex64)\n" +
    "b = np.array([-1836363677696+2556153823232j, -210818170880+173692305408j, -786545442816-271230779392j], dtype=np.complex64)\n" +
    "o = np.empty(3, np.complex64)\nnp.multiply(a[::-1], b[::-1], out=o[::-1])\nprint([repr(complex(v)) for v in o])\n" +
    "x = np.full(3, complex(2**64, 2**62), dtype=np.complex64)\nprint(repr(np.multiply(x[::-1], x[::-1], out=np.empty_like(x)[::-1])[0]))\n" +
    "y = x.copy()\nyv = y[::-1]\nyv *= x[::-1]\nprint(repr(y[0]))\n" +
    "print(repr(np.complex64(np.array(np.complex64(3+4j), dtype=object), 2)))\n" +
    "w = np.full(3, 1e19+1e19j, dtype=np.complex64)\nwo = np.zeros_like(w)\nnp.multiply(w[::-1], w[::-1], out=wo[::-1], where=[True, False, True])\n" +
    "print(repr(wo[0]), repr(float(wo[0].real)), repr(float(wo[0].imag)))\n";
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "np.complex64(2e+38j) 0.0 1.9999999360571385e+38",
    "np.complex64(nan+infj) nan inf",
    "np.complex64(3+6j)",
    "3.141592653589793",
    "['(-5.161029336366518e+23+1.092827431145773e+25j)', '(1.0317409516765709e+24-3.160962727452771e+23j)', '(-6.647168934810776e+23+4.0326171415077616e+23j)']",
    "np.complex64(3.1901472e+38+1.7014118e+38j)",
    "np.complex64(3.1901472e+38+1.7014118e+38j)",
    "np.complex64(3+6j)",
    "np.complex64(2e+38j) 0.0 1.9999999360571385e+38",
  ]);
});
