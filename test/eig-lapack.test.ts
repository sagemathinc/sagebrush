import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { nrm2x87 } from "../src/runtime/nrm2x87";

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

const run = (src: string, want: string) => {
  for (const env of [{}, { SAGEBRUSH_NO_WASM: "1" }]) {
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(r.stderr, "");
    assert.equal(r.stdout, want);
  }
};

// dgeev scales a matrix of very large entries down, which loses small ones beside them (NumPy gives 0 for each small
// eigenvalue here). An eigenvalue that permutations isolate is a diagonal entry, and Sagebrush gives that entry.
test("eig and eigvals keep a diagonal's small eigenvalues beside very large entries", () => {
  run(`
import numpy as np
for a, want in [(np.diag([1e300, 1e-300]), [1e300, 1e-300]), (np.diag([1e-300, 1e300]), [1e-300, 1e300]),
                ([[1e300, 1, 0], [0, 1e-300, 0], [0, 1, 5]], [1e300, 1e-300, 5]), (np.diag([1e308, 1e-308, 3.0]), [1e308, 1e-308, 3]),
                ([[1e308, 1e308, 0], [0, -1e308, 0], [0, 0, 1e-300]], [1e308, -1e308, 1e-300]),
                ([[1e308, 1e308, 1e308, 0], [0, -1e308, 1e308, 0], [0, 0, 0, 0], [0, 0, 0, 1e-300]], [1e308, -1e308, 0, 1e-300])]:
    a = np.array(a, float)
    w, v = np.linalg.eig(a)
    m = np.abs(a).max()
    print(sorted(w.tolist(), key=abs) == sorted(np.array(want, w.dtype).tolist(), key=abs) or sorted(w.real.tolist()) == sorted(want),
          w.tobytes() == np.linalg.eigvals(a).tobytes(), np.abs((a / m) @ v - v * (w / m)).max() < 1e-15)
w = np.linalg.eigvals(np.array([[1e308, 1e308, 0], [-1e308, 1e308, 0], [0, 0, 1e-300]]))
print(abs(w[0] / 1e308 - (1 + 1j)) < 1e-15, w[1] == w[0].conjugate(), w[2] == 1e-300)
`, "True True True\n".repeat(7));
});

// Iterating on such a matrix unscaled overflows on the way: it took 14 s for 100 rows, and gave finite wrong values.
test("eig of entries near the largest double with tiny ones beside them is scaled, quick and right", () => {
  const start = performance.now();
  run(`
import numpy as np
for n in (8, 100, 200):
    a = np.random.RandomState(3).uniform(-1.7, 1.7, (n, n)) * 1e308
    a[0, n - 1] = 1e-300
    u, w = np.linalg.eigvals(a / 2 ** 20), np.linalg.eigvals(np.ldexp(a, -1000) if hasattr(np, "ldexp") else a * 2.0 ** -1000)
    print(n, bool(np.abs(np.sort(np.abs(u)) / 2.0 ** 980 - np.sort(np.abs(w))).max() < 1e-12 * np.abs(w).max()), len(np.linalg.eigvals(a)))
w = np.linalg.eigvals([[-1.798123900038895e-300, -1.1532553047190774, -4.945357394429918e+299, 2.3092242819578924e+299],
                       [2.0083249638517496e+306, -1.8803015480738619, -1.515881991389924e+307, 1.0525604367575422e+300],
                       [2.89315332596131e+306, 3.0080898376567063e+298, 2.4373883577692852e-301, 3.903421000532331e+306],
                       [1.172521820715184e-300, -1.3389415109974729e-300, 3.971358263481389e+299, 1.1692120410298135e+300]])
print(["%.5e" % z.real for z in w[w.imag == 0]])
`, "8 True 8\n100 True 100\n200 True 200\n['7.26955e+300', '-1.65390e+298']\n");
  assert.ok(performance.now() - start < 40000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1), "each run takes about 1 s");
});

// Skew blocks in a rotated basis: their eigenvalues +-i, each several times, are where dlahqr can fail to converge (about
// one matrix in 100 of order 4 and 5), and dhseqr goes on with dlaqr0 on a copy of 49 rows.
test("eig converges for rotated block matrices of repeated conjugate eigenvalues", () => {
  run(`
import numpy as np
rs = np.random.RandomState(5)
for n in (4, 5, 6, 9, 14):
    good = 0
    for k in range(300):
        b = np.zeros((n, n))
        for i in range(0, n - 1, 2):
            b[i, i + 1], b[i + 1, i] = 1, -1
        q = np.linalg.qr(rs.standard_normal((n, n)))[0]
        a = q @ b @ q.T
        w, v = np.linalg.eig(a)
        good += (w.tobytes() == np.linalg.eigvals(a).tobytes() and np.abs(a @ v - v * w).max() < 1e-13
                 and np.abs(np.sort(np.abs(w.imag))[n % 2:] - 1).max() < 1e-7 and np.abs(w.real).max() < 1e-7)
    print(n, good)
`, "4 300\n5 300\n6 300\n9 300\n14 300\n");
});

// The compiled kernel is a library file of its own, imported by the first eig of 4 rows or more (in the browser a chunk
// of its own, mod-numpy-geev-wasm), so that a start and the other functions of numpy.linalg don't load it.
test("numpy._geev_wasm is imported by the first eig or eigvals of 4 rows or more, and not before", () => {
  for (const f of ["eig", "eigvals"]) {
    const src = `
import sys
import numpy as np
M = "numpy._geev_wasm"
a = np.arange(25.0).reshape(5, 5) + np.eye(5)
seen = [M in sys.modules]
np.linalg.eigvals(a[:3, :3]), np.linalg.eigh(a + a.T), np.linalg.svd(a), np.linalg.solve(a, a), np.linalg.qr(a), a @ a
seen.append(M in sys.modules)
np.linalg.${f}(a)
print(seen, M in sys.modules)
`;
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
    assert.equal(r.stdout, "[False, False] True\n", r.stderr);
  }
});

test("eig and eigvals of a float32 matrix are complex64, in either byte order", () => {
  run(`
import numpy as np
for t in ("<f4", ">f4", "<f8", ">f8"):
    a = np.array([[1, 2], [3, 4]], t)
    w, v = np.linalg.eig(a)
    print(w.dtype, v.dtype, np.linalg.eigvals(a).dtype, w.tobytes() == np.linalg.eigvals(a).tobytes())
`, "complex64 complex64 complex64 True\n".repeat(2) + "complex128 complex128 complex128 True\n".repeat(2));
});
