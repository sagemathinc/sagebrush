import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Where Sagebrush's scipy.linalg is right and SciPy 1.18.1 is not, so that scipy-tests/test_linalg_edges.py can't compare
// the two: expm against 80-digit arithmetic (mpmath 1.3.0, scaling and squaring of the Taylor series), and the
// Frobenius norm of a matrix whose squares overflow or underflow.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

// [name, matrix, its exponential, the relative error allowed in each entry, what SciPy gives]
const EXPM: [string, number[][], number[][], number, string][] = [
  ["nearly equal diagonal", [[1, 1e5], [0, 1 + 1e-9]], [[2.718281828459045, 271828.1829818186], [0, 2.718281831177327]], 1e-15,
    "271828.18189893: 9 digits"],
  ["nearly equal diagonal, lower", [[-2, 0, 0], [3e4, -2 + 1e-10, 0], [1, 5e6, 0.25]],
    [[0.1353352832366127, 0, 0], [4060.058497301384, 0.1353352832501462, 0], [25012910998.763695, 2552644.7410858846, 1.2840254166877414]], 1e-14,
    "digits lost to the same cancellation"],
  ["integers", [[1, 2], [3, 4]], [[51.968956198705, 74.73656456700321], [112.10484685050481, 164.07380304920983]], 3e-15, "5e-14 relative error"],
  ["decay", [[-1e3, 1e3], [1e3, -1e3]], [[0.5, 0.5], [0.5, 0.5]], 1e-13, "0.5000000000001"],
  ["badly balanced", [[0, 1e300], [1e-300, 0]], [[1.543080634815244, 1.1752011936438016e300], [1.1752011936438015e-300, 1.543080634815244]], 1e-15, "NaN"],
  ["large above the diagonal", [[-5, 1e300, 2], [0, -3, 1], [0, 0, -700]],
    [[0.006737946999085467, 2.1524560684389237e298, 3.0867813194577866e295], [0, 0.049787068367863944, 7.143051415762403e-5], [0, 0, 9.85967654375977e-305]], 1e-14, "NaN"],
];

test("expm where SciPy loses digits or gives NaN: each entry is right", () => {
  const got: number[][][] = JSON.parse(py(`
import json
from scipy.linalg import expm
print(json.dumps([expm(a).tolist() for a in json.loads('''${JSON.stringify(EXPM.map((c) => c[1]))}''')]))
`));
  EXPM.forEach(([name, , want, tol], c) => want.forEach((row, i) => row.forEach((x, j) => {
    const y = got[c][i][j];
    assert.ok(Math.abs(y - x) <= tol * Math.abs(x), `${name} [${i}, ${j}]: ${y}, not ${x}`);
  })));
});

// The same, for matrices near the ends of float64's range, and exact generators of Markov processes (rows or columns of
// sum 0) of large norm, whose exponentials keep that sum; SciPy gives NaN, or few digits, for most.
const EDGES: [string, number[][], number[][]][] = [
  ["generator of norm 1e16", [[-6000000000000000.0, 6000000000000000.0], [6000000000000000.0, -6000000000000000.0]], [[0.5, 0.5], [0.5, 0.5]]],
  ["generator, 3 x 3", [[-3000000000000.0, 1000000000000.0, 2000000000000.0], [400000.0, -500000.0, 100000.0], [7, 8000000000.0, -8000000007]], [[1.333272048330974e-07, 0.9999540354461839, 4.583122661124932e-05], [1.333272048330974e-07, 0.9999540354461839, 4.583122661124932e-05], [1.333272048330974e-07, 0.9999540354461839, 4.583122661124932e-05]]],
  ["generator by columns", [[-3000000000000.0, 400000.0, 7], [1000000000000.0, -500000.0, 8000000000.0], [2000000000000.0, 100000.0, -8000000007]], [[1.333272048330974e-07, 1.333272048330974e-07, 1.333272048330974e-07], [0.9999540354461839, 0.9999540354461839, 0.9999540354461839], [4.583122661124932e-05, 4.583122661124932e-05, 4.583122661124932e-05]]],
  ["generator beside a number", [[-1e+308, 1e+308, 0], [1e+308, -1e+308, 0], [0, 0, 1]], [[0.5, 0.5, 0.0], [0.5, 0.5, 0.0], [0.0, 0.0, 2.718281828459045]]],
  ["subnormal above the diagonal", [[700, 5e-324], [0, 1]], [[1.0142320547350045e+304, 7.16877274900636e-23], [0.0, 2.718281828459045]]],
  ["decay of 1e300", [[1000, 1e-130], [0, -1e+300]], [[Infinity, 19700.71114017047], [0.0, 0.0]]],
  ["two steps of 1e-300", [[1500, 1e-300, 0], [0, 0, 1e-300], [0, 0, 0]], [[Infinity, Infinity, 1.2289673263337766e+45], [0.0, 1.0, 1e-300], [0.0, 0.0, 1.0]]],
  ["three steps of 1e-300", [[1500, 1e-300, 0, 0], [0, 0, 1e-300, 0], [0, 0, 0, 1e-300], [0, 0, 0, 1]], [[Infinity, Infinity, 1.2289673263337766e+45, 8.198581229711652e-259], [0.0, 1.0, 1e-300, 0.0], [0.0, 0.0, 1.0, 1.7182818284590452e-300], [0.0, 0.0, 0.0, 2.718281828459045]]],
  ["1e308 and -1e308", [[1e+308, 1], [0, -1e+308]], [[Infinity, Infinity], [0.0, 0.0]]],
  ["badly balanced, a diagonal", [[1, 1e+300], [1e-300, 1]], [[4.194528049465325, 3.194528049465325e+300], [3.194528049465325e-300, 4.194528049465325]]],
  ["badly balanced, 3 x 3", [[1, 1e+250, 0], [1e-250, -1, 3], [0, 2, 0.5]], [[3.922740983563868, 2.755786282503002e+250, 3.098482599840877e+250], [2.755786282503002e-250, 4.608133618239618, 6.718117547588567], [2.0656550665605848e-250, 4.478745031725712, 6.934364858753609]]],
  ["badly balanced, turning", [[-1.25, 2e-57, 0], [-3e+57, -1, 0], [0, 0, -1]], [[-0.25991638911105663, 1.7003333295694302e-58, 0.0], [-2.5504999943541453e+56, -0.23866222249143876, 0.0], [0.0, 0.0, 0.36787944117144233]]],
  ["cancelling", [[900, -901], [902, -903]], [[209.89016574045294, -209.5222862992815], [209.75483045721631, -209.3869510160449]]],
  ["all large", [[1.7e+308, 1.7e+308, 1.7e+308], [1.7e+308, 1.7e+308, 1.7e+308], [1.7e+308, 1.7e+308, 1.7e+308]], [[Infinity, Infinity, Infinity], [Infinity, Infinity, Infinity], [Infinity, Infinity, Infinity]]],
  ["negative above the diagonal", [[800, -1], [0, 900]], [[Infinity, -Infinity], [0.0, Infinity]]],
  ["nearly defective", [[0, -1], [25, 10.0000001]], [[-593.6526982491255, -148.41317889099886], [3710.329472274972, 890.4791055021811]]],
  ["equal sums, growing", [[92, -92, 0], [-92, 184, -92], [0, -92, 92]], [[1.2221534973991315e+119, -2.444306994798263e+119, 1.2221534973991315e+119], [-2.444306994798263e+119, 4.888613989596526e+119, -2.444306994798263e+119], [1.2221534973991315e+119, -2.444306994798263e+119, 1.2221534973991315e+119]]],
  ["equal sums, growing, 4 x 4", [[207, -69, -69, -69], [-69, 207, -69, -69], [-69, -69, 207, -69], [-69, -69, -69, 207]], [[5.499690738296092e+119, -1.8332302460986974e+119, -1.8332302460986974e+119, -1.8332302460986974e+119], [-1.8332302460986974e+119, 5.499690738296092e+119, -1.8332302460986974e+119, -1.8332302460986974e+119], [-1.8332302460986974e+119, -1.8332302460986974e+119, 5.499690738296092e+119, -1.8332302460986974e+119], [-1.8332302460986974e+119, -1.8332302460986974e+119, -1.8332302460986974e+119, 5.499690738296092e+119]]],
  ["too large by its small entries", [[2000, 1e-200], [1e-200, 0]], [[Infinity, Infinity], [Infinity, Infinity]]],
  ["too large in one entry", [[1100, 1e-250], [-1e-250, 0]], [[Infinity, 4.814347211078213e+224], [-4.814347211078213e+224, 1.0]]],
  ["a number beside a decay", [[2, 1e+100], [-1, -1e+160]], [[7.38905609893065, 7.389056098930651e-60], [-7.38905609893065e-160, -7.38905609893065e-220]]],
  ["small entries of a third row", [[0, 1e-194, 1e-114], [1e-166, 0, 0], [0, 0, 0]], [[1.0, 1e-194, 1e-114], [1e-166, 1.0, 5.0000000000000004e-281], [0.0, 0.0, 1.0]]],
  ["a block beside a decay", [[1, 1, 0], [1, -1, 0], [0, 0, -1e+90]], [[3.5464824286171615, 1.3682988720085907, 0.0], [1.3682988720085907, 0.8098846845999802, 0.0], [0.0, 0.0, 0.0]]],
];

test("expm at the ends of float64's range: each entry is right, infinite and 0 only where it should be", () => {
  // (json's NaN and Infinity aren't JavaScript's: strings)
  const got: string[][][] = JSON.parse(py(`
import json
from scipy.linalg import expm
print(json.dumps([[[repr(x) for x in r] for r in expm(a).tolist()] for a in json.loads('''${JSON.stringify(EDGES.map((c) => c[1]))}''')]))
`));
  EDGES.forEach(([name, , want], c) => want.forEach((row, i) => row.forEach((x, j) => {
    const y = Number(got[c][i][j].replace("inf", "Infinity"));
    if (Number.isFinite(x) && x !== 0) assert.ok(Math.abs(y - x) <= 1e-13 * Math.abs(x), `${name} [${i}, ${j}]: ${y}, not ${x}`);
    else assert.ok(y === x, `${name} [${i}, ${j}]: ${y}, not ${x}`);
  })));
});

test("eigenvalues of matrices with entries of very different sizes (SciPy loses the small ones of these)", () => {
  const got = py(`
import numpy as np
from scipy.linalg import eig, eigvals, eigh, eigvalsh
def near(got, want):
    got = np.sort(np.asarray(got).real).tolist()
    return all(abs(x - y) <= 1e-14 * abs(y) for x, y in zip(got, want)) and len(got) == len(want)
print(near(eigvals([[0, 1e300], [1e-300, 0]]), [-1, 1]))
print(near(eigvals([[1, 1e200, 0], [4e-200, 1, 0], [0, 1e300, 1e-250]]), [-1, 1e-250, 3]))
a = [[1e200, 0, 0], [0, 2e-200, 1e-200], [0, 1e-200, 3e-200]]
w = [1.381966011250105e-200, 3.618033988749895e-200, 1e200]
print(near(eigvalsh(a), w), near(eigh(a)[0], w), near(eigvals(a), w))
v = eigh(a)[1]
print(np.abs(v[1:, :2].T @ v[1:, :2] - np.eye(2)).max() < 1e-15, np.abs(v[0]).tolist())
w, v = eig([[1e300, 5], [0, 2]])
print(w.real.tolist(), (v[0, 1] / v[1, 1]).item())
`);
  assert.equal(got, "True\nTrue\nTrue True True\nTrue [0.0, 0.0, 1.0]\n[1e+300, 2.0] -5e-300\n");
});

test("expm of a matrix whose powers overflow decays to 0, and one too large is inf (SciPy: NaN)", () => {
  assert.equal(py(`
from scipy.linalg import expm
print(expm([[-1e100, 0], [1, -1e100]]).tolist())
print(expm([[-2e200, 1e200], [1e200, -2e200]]).tolist())
print(expm([[1, 1e308], [0, 1]]).tolist())
`), "[[0.0, 0.0], [0.0, 0.0]]\n[[0.0, 0.0], [0.0, 0.0]]\n[[2.718281828459045, inf], [0.0, 2.718281828459045]]\n");
});

test("expm of a triangular matrix, an exponential out of range: the entries that are in range (SciPy: NaN)", () => {
  const got = py(`
from scipy.linalg import expm
for a, i, j, x in (([[800, 1e-300], [0, 801]], 0, 1, 4.684679884833828e47), ([[715, 1e-10], [0, 712]], 0, 1, 1.050157026709317e300),
                   ([[-800, 1e300], [0, -800]], 0, 1, 3.6678745841776874e-48), ([[800, 0, 1], [0, 801, 0], [0, 0, 1]], 0, 1, 0),
                   ([[2000, 1], [0, 1]], 1, 0, 0), ([[800, 1], [0, 900]], 0, 1, float("inf"))):
    y = float(expm(a)[i, j])
    print(y == x or x not in (0, float("inf")) and abs(y - x) <= 1e-13 * x, y)
print(any(expm([[-1.7e308, 1.7e308, 1.7e308], [0, -1.7e308, 1.7e308], [0, 0, -1.7e308]]).ravel().tolist()))
print(expm([[-1.7e308, 1.7e308], [0, -1.7e308]]).tolist())
`);
  assert.equal(got.match(/^True /gm)?.length, 6, got);
  assert.ok(got.endsWith("False\n[[0.0, 0.0], [0.0, 0.0]]\n"), got);
});

test("norm of a matrix whose squares overflow or underflow (SciPy: inf, 0)", () => {
  const got: number[] = JSON.parse(py(`
import json
from scipy.linalg import norm
print(json.dumps([float(norm([[3 * s, 0], [0, 4 * s]], o) / s) for s in (1e200, 1e-170, 1e-300) for o in (None, "fro")]))
`));
  assert.equal(got.length, 6);
  for (const r of got) assert.ok(Math.abs(r - 5) < 1e-14, String(r));
  assert.equal(py(`
import numpy as np
from scipy.linalg import norm
print([bool(abs(float(norm(np.array([[3 * s, 0], [0, 4 * s]], "f"))) / s - 5) < 1e-6) for s in (1e20, 1e30, 1e-22, 1e-30)])
`), "[True, True, True, True]\n");
});

test("eigenvalues of a diagonal matrix with very large and very small entries are its entries (SciPy: 1.2e-200)", () => {
  assert.equal(py(`
from scipy.linalg import eigvalsh
print(eigvalsh([[1e200, 0], [0, 1e-200]]).tolist())
`), "[1e-200, 1e+200]\n");
});

test("solve: a 1 x 1 matrix divides a stack of right-hand sides (SciPy: ValueError)", () => {
  assert.equal(py(`
from scipy.linalg import solve
print(solve([[2.0]], [[[1.0, 2.0]], [[3.0, 4.0]]]).tolist())
`), "[[[0.5, 1.0]], [[1.5, 2.0]]]\n");
});

test("expm keeps the entries many small steps from the diagonal", () => {
  // (80-digit arithmetic: 8.22047083560...e-113, which a polynomial of A of low degree leaves 0)
  assert.equal(py(`
import numpy as np
from scipy.linalg import expm
b = np.diag(np.ones(59), 1)
x = expm(1e-5 * (b + b.T - 2 * np.eye(60)))[0, 19].item()
print(abs(x / 8.2204708356e-113 - 1) < 1e-10)
`), "True\n");
});

test("expm where float64 determines no digit of an entry: NaN, not a number (SciPy: NaN, or a wrong number)", () => {
  assert.equal(py(`
import numpy as np
from scipy.linalg import expm
print(np.isnan(expm([[1, 1e61, 0], [1, -1e90, 1], [0, 1, 1]])).all())
print(np.isnan(expm([[1, 1e10, 0], [1, -1e18, 1], [0, 1, 1]])).all())
print(np.isnan(expm([[1, 1e60], [-1e60, 2]])).all())
# what is certain all the same: a decay, a block that is small by itself, growth
print(expm(-1e60 * np.array([[2, 1, .5], [1, 1.5, .5], [.5, .5, 3]])).any())
print(expm([[1, 1, 1], [0, -1e60, 1e30], [0, 1e30, -1e60]])[0, 0] == np.exp(1), np.isinf(expm(np.full((3, 3), 1e307))).all())
`), "True\nTrue\nTrue\nFalse\nTrue True\n");
});

test("eigenvectors across blocks of different sizes; an infinity or NaN with check_finite=False; empty complex matrices", () => {
  assert.equal(py(`
import numpy as np
from scipy.linalg import eig, eigvals, eigvalsh, expm
v = eig([[0, 1e200, 1], [1e-200, 0, 0], [0, 0, 2]])[1][:, 2]
print(np.abs(v / [0.5547001962252291, 2.7735009811261457e-201, 0.8320502943378437] - 1).max() < 1e-14)
for a in ([[np.inf, 1], [1, 0]], [[1e200, 1, 0], [1, np.nan, 1], [0, 1, 2]]):
    try:
        print(np.isnan(eigvals(a, check_finite=False)).all())
    except np.linalg.LinAlgError as e:
        print("LinAlgError")
    print(np.isnan(eigvalsh(a, check_finite=False)).all())
print(eig(np.zeros((0, 0), complex))[1].dtype, expm(np.zeros((0, 3, 3), complex)).dtype, expm(np.zeros((0, 3, 3), "F")).dtype)
`), "True\nLinAlgError\nTrue\nLinAlgError\nTrue\ncomplex128 complex128 complex64\n");
});

test("complex matrices of very large or small entries: eigh, eig with left vectors, and a rotation's expm", () => {
  assert.equal(py(`
import numpy as np
from scipy.linalg import eig, eigh, eigvalsh, expm
H = np.array([[2, 1j, .5], [-1j, 3, 1+1j], [.5, 1-1j, 4]])
C = np.array([[1+2j, 2, 0], [3, 4j, 1], [1j, 2, 5]])
w = eigvalsh(H)
for s in (1e200, 1e-200):
    x, v = eigh(H * s)
    print(np.abs(x / s - w).max() < 1e-14, np.abs(H @ v - v * (x / s)).max() < 1e-13, eigh(H * s, subset_by_index=[1, 1])[0].shape)
    x, vl, vr = eig(C * s, left=True)
    print(np.abs(C @ vr - vr * (x / s)).max() < 1e-13, np.abs(vl.conj().T @ C - (x / s)[:, None] * vl.conj().T).max() < 1e-13)
print(np.abs(expm(1j * H) @ expm(-1j * H) - np.eye(3)).max() < 1e-14)
`), "True True (1,)\nTrue True\nTrue True (1,)\nTrue True\nTrue\n");
});

test("expm of a decay chain whose rates span many powers of ten: every entry right, not only their sums", () => {
  // [rates up to, order, seed, entries from 420-digit arithmetic: row, column, value] (#26110: column sums off by up to 1.3e-3)
  const chains: [number, number, number, [number, number, number][]][] = [
    [1e5, 62, 2, [[61, 0, 3.6295480647087544e-48], [61, 31, 3.812636025468732e-13], [31, 3, 2.762290204011464e-23], [60, 1, 1.306270357664259e-49]]],
    [1e7, 52, 1, [[51, 0, 1.287979908056925e-36], [51, 26, 1.5360165953563762e-17], [26, 3, 9.377324739959826e-11], [50, 1, 2.798748564180268e-33]]],
    [1e9, 42, 2, [[41, 0, 1.3625365140210755e-17], [41, 21, 1.6074436873207432e-8], [21, 3, 0.0005015627177099159], [40, 1, 4.774055093560447e-25]]],
    [1e5, 100, 1, [[99, 0, 1.3415956517217087e-89], [99, 50, 4.60955411586442e-32], [50, 3, 1.5185996982184812e-39], [98, 1, 5.1422122410100104e-85]]],
  ];
  assert.equal(py(`
import json
import numpy as np
from scipy.linalg import expm, _expm_wide
from scipy.sparse.linalg import expm_multiply
for top, n, seed, want in json.loads('''${JSON.stringify(chains)}'''):
    k = 10.0 ** np.random.RandomState(seed).uniform(-2, np.log10(top), n)
    k[-1] = 0
    A = np.diag(-k) + np.diag(k[:-1], -1)
    E = expm(A)
    ok = [all(abs(F[i, j] / x - 1) < 1e-12 for i, j, x in want) for F in (E, expm(A.T).T if n < 60 else E)]
    ok.append(abs(E.sum(axis=0) - 1).max() < 1e-14)
    b = np.arange(1.0, n + 1)
    # (each column's sum is 1, so the product's sum is b's)
    ok.append(abs(expm_multiply(A, b).sum() / b.sum() - 1) < 1e-13)
    # (the way for entries out of float64's range by itself, and with the chain closed to a cycle: a full matrix)
    if n < 60:
        A[0, -1], A[-1, -1] = 1, -1
        ok.append(abs(_expm_wide(A, True).sum(axis=0) - 1).max() < 1e-14)
    print(*ok)
for seed in range(1, 6):
    k = 10.0 ** np.random.RandomState(seed).uniform(-2, 7, 16)
    k[-1] = 0
    print(abs(_expm_wide(np.diag(-k) + np.diag(k[:-1], 1), False).sum(axis=1) - 1).max() < 1e-14, end=" ")
`), "True True True True\nTrue True True True True\nTrue True True True True\nTrue True True True\nTrue True True True True ");
});

test("expm of a heat equation of order 200, where parts of the way are out of float64's range: small entries too", () => {
  // (from the eigenvectors, sines, in 1500-bit arithmetic; expm took 7 s here, #26117)
  assert.equal(py(`
import numpy as np
from scipy.linalg import expm
n = 200
D = n * n * (np.diag(-2 * np.ones(n)) + np.diag(np.ones(n - 1), 1) + np.diag(np.ones(n - 1), -1))
for t, want in ((0.01, [(0, 0, 3.5245313516317491e-5), (0, 119, 5.2815887861150595e-7), (0, 199, 4.2317026031285066e-14), (99, 119, 0.010984924509540888)]),
                (0.0005, [(0, 0, 0.0031241114537221029), (0, 119, 1.3227410861454456e-58), (0, 199, 6.2106460608956046e-131), (99, 199, 2.712906879187448e-44)])):
    E = expm(t * D)
    print(all(abs(E[i, j] / x - 1) < 1e-9 and abs(E[j, i] / x - 1) < 1e-9 for i, j, x in want), end=" ")
`), "True True ");
});

test("expm: a small entry beside large terms that cancel; no parts are made of entries of too many sizes", () => {
  // (A @ A is 0, so expm(A) is I + A; and a triangular matrix whose exponentials reach from 1 to exp(-8.7e6): its squares
  // once were split in 3,915 matrices each before the product of the counts was looked at)
  assert.equal(py(`
import numpy as np
from scipy import linalg
A = np.zeros((9, 9))
A[:-1, -1] = 2.0 ** 560
A[0, -1] = A[0, 2] = A[0, 3] = 1
A[2:4, -1] = [2.0 ** 300, -2.0 ** 300]
print((linalg.expm(A) == np.eye(9) + A).all())
parts, part = [], linalg._Wide.part
linalg._Wide.part = lambda self, p: parts.append(p) or part(self, p)
times = linalg._Wide.times
def counted(self, *args):
    n = len(parts)
    r = times(self, *args)
    most.append(len(parts) - n)
    return r
most, linalg._Wide.times = [], counted
n = 88
R = linalg.expm(np.diag(np.full(n - 1, 1e-200), 1) - np.diag(1e5 * np.arange(n)) + 1e10 * np.outer(np.eye(n)[0], np.eye(n)[1]))
print(np.allclose(R[0, :3], [1, 1e5, 5e-201], 1e-12, 0), len(most) > 9, max(most) <= n + 1)
`), "True\nTrue True True\n");
});
