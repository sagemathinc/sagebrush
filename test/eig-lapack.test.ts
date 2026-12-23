import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { nrm2x87 } from "../src/runtime/geev";

// The norm of LAPACK's reflectors as NumPy's OpenBLAS computes it, in the x87's 80-bit registers: scipy.linalg.blas.dnrm2's
// values (SciPy 1.18.1). In the first five the exact norm rounds to the other neighbouring double.
test("nrm2x87 is OpenBLAS's dnrm2 to the bit", () => {
  const cases: [number[], number][] = [
    [[-243089, 2256550, -314357, 527736, 1004081, 495238, -128955, -25298], 2607516.9195232466],
    [[609960, 489687], 782204.9345082145],
    [[-747233, 419452, 999905, 597175], 1445933.9978861413],
    [[840723, -145965, -870932, 2091723, -1278484, 1689097, -1609831, -1151280, 1633482, -2095241, 1343919], 4809463.241662109],
    [[-867555, -84563, 1539246, 1365270, 1975804, -1605103], 3387211.255212022],
    [[3, 4], 5],
    [[0, 0, 0], 0],
    [[5e-324], 5e-324],
    [[5e-324, 5e-324], 5e-324],
    [[1e-310, 2e-310, -3e-310], 3.74165738677395e-310],
    [[1e+308, 1e+308], 1.4142135623730951e+308],
    [[1e+200, 1e-200], 1e+200],
    [[0.1, 0.2, 0.3], 0.3741657386773941],
    [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 4.123105625617661],
  ];
  for (const [x, want] of cases) {
    assert.equal(nrm2x87(Float64Array.from(x), 0, x.length, 1), want, `[${x}]`);
    const y = new Float64Array(2 + 3 * x.length); // (from an offset, every third element)
    x.forEach((v, i) => { y[2 + 3 * i] = v; });
    assert.equal(nrm2x87(y, 2, x.length, 3), want, `[${x}], strided`);
  }
});

// Where dgeev scales a matrix of very large entries down it loses the small ones (NumPy gives 0 for each small eigenvalue
// here); Sagebrush keeps them. The values are the exact ones: a triangular matrix's diagonal, and for the others
// lambda^2 - (a + d) lambda + (a d - b c) = 0, whose small root is d - b c / a and, in the last, +-sqrt(b c).
test("eig and eigvals keep small eigenvalues beside very large entries", () => {
  const src = `
import numpy as np
for a, want in [(np.diag([1e300, 1e-300]), [1e300, 1e-300]), (np.diag([1e-300, 1e300]), [1e-300, 1e300]),
                ([[1e300, 1], [1, 1e-170]], [1e300, 1e-170]), ([[1e300, 1, 0], [0, 1e-300, 0], [0, 1, 5]], [1e300, 1e-300, 5]),
                ([[0, 1e286], [1e-227, 1e-131]], [-(1e59 ** 0.5), 1e59 ** 0.5])]:
    a = np.array(a, float)
    for w in (np.linalg.eigvals(a), np.linalg.eig(a)[0]):
        print(not np.any(w.imag) and all(abs(x / y - 1) < 1e-15 for x, y in zip(sorted(w.real.tolist()), sorted(want))))
`;
  for (const env of [{}, { SAGEBRUSH_NO_WASM: "1" }]) {
    const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(out, "True\n".repeat(10));
  }
});
