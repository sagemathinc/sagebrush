import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Every value is compared with one reckoned here in plain Python from the definition; the error messages are SciPy 1.18.1's, but for
// that of invres for r and p of different lengths, which is ours.
const cli = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [cli, "-c", `
import cmath, math, random
import numpy as np
from scipy import signal as s

def refused(call, kind=ValueError):
    try:
        call()
    except kind as e:
        return str(e)
    raise AssertionError("not refused")
` + code], { encoding: "utf8" });

test("correlation_lags gives the lag of each value that correlate returns", () => {
  assert.equal(run(`
rng = random.Random(1)
n = 0
for a in range(1, 9):
    for b in range(1, 9):
        x, y = [rng.randint(1, 99) for _ in range(a)], [rng.randint(1, 99) for _ in range(b)]
        for mode in "full", "same", "valid":
            lags = s.correlation_lags(a, b, mode).tolist()
            for method in "direct", "fft":
                got = s.correlate(np.array(x), np.array(y), mode, method).tolist()
                assert got == [sum(x[j + k] * y[j] for j in range(b) if 0 <= j + k < a) for k in lags], (a, b, mode, method)
                n += 1
x = np.zeros(50); x[20] = 1; y = np.zeros(40); y[13] = 1
print(n, s.correlation_lags(50, 40)[s.correlate(x, y).argmax()], refused(lambda: s.correlation_lags(3, 2, "most")))
`), "384 7 Mode most is invalid\n");
});

test("deconvolve: the quotient and the remainder of polynomials", () => {
  assert.equal(run(`
rng = random.Random(2)
for trial in range(60):
    den = [rng.choice([1, -1, 2])] + [rng.randint(-3, 3) for _ in range(rng.randint(0, 4))]
    quot = [rng.randint(-9, 9) for _ in range(rng.randint(1, 6))]
    rest = [rng.randint(-9, 9) for _ in range(len(den) - 1)]
    num = [0] * (len(den) + len(quot) - 1)
    for i, u in enumerate(den):
        for j, v in enumerate(quot):
            num[i + j] += u * v
    for i, v in enumerate(rest):
        num[len(num) - len(rest) + i] += v
    q, r = s.deconvolve(num, den)
    assert np.allclose(q, quot, atol=1e-9) and np.allclose(r, [0] * len(quot) + rest, atol=1e-9), (num, den)
q, r = s.deconvolve([1, 2], [1, 2, 3])
print(type(q).__name__, q, r.tolist())
print(refused(lambda: s.deconvolve([[1, 2]], [1])), refused(lambda: s.deconvolve([1, 2], [])))
`), "list [] [1, 2]\nParameter signal must be non-empty 1d array, but its shape is (1, 2)! "
  + "Parameter divisor must be non-empty 1d array, but its shape is (0,)!\n");
});

test("medfilt2d and order_filter sort each neighbourhood, with zeros outside", () => {
  assert.equal(run(`
rng = random.Random(3)
def rank(a, mask, k):
    h, w = len(mask) // 2, len(mask[0]) // 2
    return [[sorted(a[i + p - h][j + q - w] if 0 <= i + p - h < len(a) and 0 <= j + q - w < len(a[0]) else 0
                    for p in range(len(mask)) for q in range(len(mask[0])) if mask[p][q])[k]
             for j in range(len(a[0]))] for i in range(len(a))]
for trial in range(40):
    rows, columns = rng.randint(1, 7), rng.randint(1, 7)
    p, q = rng.choice([1, 3, 5]), rng.choice([1, 3, 5])
    a = [[rng.randint(0, 250) for _ in range(columns)] for _ in range(rows)]
    for dtype in "uint8", "float32", "float64", "int64":
        m = s.medfilt2d(np.array(a, dtype), (p, q))
        assert m.dtype == dtype and m.tolist() == rank(a, [[1] * q] * p, p * q // 2), (a, p, q)
    a = [[v - 100 for v in row] for row in a]
    mask = [[rng.randint(0, 1) for _ in range(q)] for _ in range(p)]
    mask[p // 2][q // 2] = 1
    k = rng.randrange(sum(map(sum, mask)))
    for dtype in "int64", "float64":
        got = s.order_filter(np.array(a, dtype), mask, k)
        assert got.dtype == dtype and got.tolist() == rank(a, mask, k), (a, mask, k)
a = np.arange(20.).reshape(4, 5) % 7
print((s.medfilt2d(a) == s.medfilt2d(a, 3)).all(), s.order_filter(np.array([3, 1, 4, 1, 5]), [1, 0, 1], 0).tolist())
print(refused(lambda: s.medfilt2d(a, 2)), refused(lambda: s.medfilt2d(a.astype(complex))), refused(lambda: s.order_filter(a > 1, [[1]], 0)))
print(refused(lambda: s.order_filter(a, np.ones((2, 3)), 1)))
# without values there is nothing to sort, but the rank is still looked at; and the results have this machine's byte order
for shape in ((3, 0), (0, 3), (0, 0)):
    for domain, most in ((np.eye(3), 3), (np.ones((3, 3)), 9), ([[0, 1, 0]], 1)):
        for rank in range(-most, most):
            got = s.order_filter(np.zeros(shape, "f4"), domain, rank)
            assert got.shape == shape and got.dtype == np.float32, (shape, domain, rank)
for dtype in (">f8", ">f4", ">i4", ">u2"):
    big = np.arange(12).reshape(3, 4).astype(dtype)
    for f in (lambda x: s.medfilt2d(x), lambda x: s.medfilt2d(x, [1, 3])) + ((lambda x: s.order_filter(x, np.eye(3), 1),) if dtype[1] in "iu" else ()):
        got, want = f(big), f(big.astype(dtype[1:]))
        assert got.dtype.isnative and got.dtype == want.dtype and got.tolist() == want.tolist(), dtype
`), `True [0, 3, 1, 4, 0]
Each element of kernel_size should be odd. dtype=complex128 is not supported by medfilt dtype=bool is not supported by order_filter
Each dimension of domain argument should have an odd number of elements.
`);
});

test("argrelextrema, argrelmin and argrelmax compare with each neighbour on both sides", () => {
  assert.equal(run(`
rng = random.Random(4)
tests = (s.argrelmax, np.greater, lambda u, v: u > v), (s.argrelmin, np.less, lambda u, v: u < v), (None, np.greater_equal, lambda u, v: u >= v)
for trial in range(60):
    n, order, mode = rng.randint(1, 12), rng.randint(1, 4), rng.choice(["clip", "wrap"])
    x = [rng.randint(0, 5) for _ in range(n)]
    at = (lambda i: min(max(i, 0), n - 1)) if mode == "clip" else (lambda i: i % n)
    for f, ufunc, holds in tests:
        want = [i for i in range(n) if all(holds(x[i], x[at(i + d)]) for d in range(-order, order + 1) if d)]
        got = s.argrelextrema(np.array(x), ufunc, order=order, mode=mode)
        assert len(got) == 1 and got[0].tolist() == want, (x, order, mode, ufunc)
        if f:
            assert f(np.array(x), order=order, mode=mode)[0].tolist() == want
y = np.array([[4, 7, 4, 9], [6, 6, 1, 3], [2, 8, 5, 5]])
print([v.tolist() for v in s.argrelmax(y, axis=1)], [v.tolist() for v in s.argrelmin(y)])
print(refused(lambda: s.argrelmax(y, order=0)), "|", refused(lambda: s.argrelmin(y, order=1.5)))
`), "[[0, 2], [1, 1]] [[1, 1, 1], [1, 2, 3]]\nOrder must be an int >= 1 | Order must be an int >= 1\n");
});

test("czt and zoom_fft are the sums of x[j] z^-j, on circles and on spirals", () => {
  assert.equal(run(`
rng = random.Random(5)
def near(got, x, z):
    """each sum, beside the sum of its terms' sizes"""
    for g, v in zip(got.tolist(), z, strict=True):
        terms = [c * v ** -j for j, c in enumerate(x)]
        assert abs(g - complex(math.fsum(t.real for t in terms), math.fsum(t.imag for t in terms))) <= 2e-12 * sum(map(abs, terms)), (len(x), len(z))
for n, m in ((1, 1), (1, 4), (5, 1), (4, 4), (7, 3), (6, 13), (37, 20)):
    x = [rng.uniform(-1, 1) for _ in range(n)]
    c = [complex(rng.uniform(-1, 1), rng.uniform(-1, 1)) for _ in range(n)]
    for v in x, c:
        near(s.czt(v, m), v, [cmath.exp(2j * cmath.pi * k / m) for k in range(m)])
        for w, a in ((cmath.exp(-.3j), 1), (cmath.exp(-.1j), cmath.exp(.5j)), (.999 * cmath.exp(-.05j), 1.01), (.9 * cmath.exp(-.2j), .9), (1.2, 1.1j), (-1, 1)):
            z = [a * w ** -k for k in range(m)]
            near(s.czt(v, m, w, a), v, z)
            assert np.allclose(s.czt_points(m, w, a), z, rtol=1e-13, atol=0) and np.allclose(s.CZT(n, m, w, a).points(), z, rtol=1e-13, atol=0)
        for band, fs, end in (([.1, .4], 2, False), ([.1, .4], 2, True), (.7, 3, False), ([-50, 40], 100, True)):
            lo, hi = band if isinstance(band, list) else (0, band)
            f = [lo + (hi - lo) * k / (max(m - 1, 1) if end else m) for k in range(m)]
            near(s.zoom_fft(v, band, m, fs=fs, endpoint=end), v, [cmath.exp(2j * cmath.pi * u / fs) for u in f])
# far along a spiral the chirp w**(k*k/2) is beyond a double (0.9**(1000**2/2) is 1e-22879)
near(s.czt([1.] * 1000, 1000, .9, 1)[:50], [1.] * 1000, [.9 ** -k for k in range(50)])
near(s.czt([1.] * 50, 1000, .99, 1), [1.] * 50, [.99 ** -k for k in range(1000)])
a = np.arange(24.).reshape(2, 3, 4)
assert np.allclose(s.czt(a, axis=1), np.fft.fft(a, axis=1)) and np.allclose(s.CZT(2, 5)(a, axis=0)[:, 1, 2], s.czt(a[:, 1, 2], 5))
x = np.array([rng.uniform(-1, 1) for _ in range(3001)])
assert abs(s.czt(x) - np.fft.fft(x)).max() < 1e-11
print(refused(lambda: s.CZT(4)([1, 2])), "|", refused(lambda: s.czt([1, 2], 2.0)), "|", refused(lambda: s.czt([])), "|", refused(lambda: s.zoom_fft([1, 2], [1, 2, 3])))
`), "CZT defined for length 4, not 2 | Invalid number of CZT output points (2.0) specified. m must be positive and integer type. | "
  + "Invalid number of CZT data points (0) specified. n must be positive and integer type. | fn must be a scalar or 2-length sequence\n");
});

test("savgol_coeffs leaves a window that is no integer as it is", () => {
  run(`
got, parts = s.savgol_coeffs(5.5, 2, deriv=1, use="dot"), s.savgol_coeffs(5.5, 2, deriv=0, use="dot")
t = np.arange(-2., 5.5 - 2)
assert len(got) == len(t) and np.allclose([got @ t ** k for k in range(3)], [0, 1, 0], atol=1e-12) and abs(parts.sum() - 1) < 1e-12
`);
});

test("envelope: the size of the band, and what it leaves out, by the sums of a Fourier transform", () => {
  assert.equal(run(`
rng = random.Random(6)
calls = 0
for n in range(1, 9):
    for real in True, False:
        x = [rng.uniform(-1, 1) if real else complex(rng.uniform(-1, 1), rng.uniform(-1, 1)) for _ in range(n)]
        Z = {k: sum(v * cmath.exp(-2j * cmath.pi * k * j / n) for j, v in enumerate(x)) / n for k in range(-(n // 2), (n + 1) // 2)}
        if real:  # the analytic signal: no negative frequency, but for -n/2, which stands for both
            Z = {k: v * (2 if k > 0 else 1 if k == 0 or 2 * k == -n else 0) for k, v in Z.items()}
        for lo in range(-(n // 2), (n + 1) // 2):
            for hi in range(lo + 1, (n + 1) // 2 + 1):
                for more in sorted({max(1, n // 2), max(1, n - 1), n, n + 1, 2 * n + 1}):
                    for rest in "lowpass", "all":
                        size, left = s.envelope(np.array(x), (lo, hi), n_out=more, residual=rest)
                        wave = lambda k, t: cmath.exp(2j * cmath.pi * k * t / more)
                        want = [abs(sum(Z[k] * wave(k, t) for k in range(lo, min(hi, lo + more)))) for t in range(more)]
                        # (fewer samples hold the frequencies up to half their number, that one included)
                        out = [k for k in Z if (k < lo or k >= hi and rest == "all") and (more >= n or 2 * abs(k) <= more)]
                        also = [sum(Z[k] * (wave(k, t).real if 2 * k == -n else wave(k, t)) for k in out) for t in range(more)]
                        assert np.allclose(size, want, atol=1e-12) and np.allclose(left, [v.real for v in also] if real else also, atol=1e-12), (n, real, lo, hi, more, rest)
                        calls += 1
z = np.array([[rng.uniform(-1, 1) for _ in range(6)] for _ in range(4)])
e = s.envelope(z, axis=0, residual=None, n_out=9)
assert e.shape == (9, 6) and all(np.allclose(e[:, j], s.envelope(z[:, j], residual=None, n_out=9)) for j in range(6))
assert np.allclose(s.envelope(z, squared=True)[0], s.envelope(z)[0] ** 2) and s.envelope(z)[1].shape == z.shape
print(calls, "|", refused(lambda: s.envelope(np.ones(4), (1, 1))), "|", refused(lambda: s.envelope(np.ones(4), (0, 2.))), "|", refused(lambda: s.envelope(np.ones(4), n_out=0)))
`), "2380 | `-n//2 <= bp_in[0] < bp_in[1] <= (n+1)//2` does not hold for n=z.shape[axis]=4 and bp_in=(1, 1)! | "
  + "bp_in=(0, 2.0) isn't a 2-tuple of type (int | None, int | None)! | n_out=0 is not a positive integer or None!\n");
});

test("invres and invresz are the quotient that the partial fractions add up to", () => {
  assert.equal(run(`
from fractions import Fraction as Q
rng = random.Random(7)
def value(c, x):
    v = Q(0)
    for a in c:
        v = v * x + a
    return v
for trial in range(80):
    poles = [v for v in rng.sample(range(-4, 5), rng.randint(1, 3)) for _ in range(rng.randint(1, 3))]
    r, k = [rng.randint(-9, 9) for _ in poles], [rng.randint(-5, 5) for _ in range(rng.randint(0, 3))]
    power = [poles[:i + 1].count(v) for i, v in enumerate(poles)]
    for f in s.invres, s.invresz:
        b, a = [[Q(v) for v in c.tolist()] for c in f(r, poles, k)]
        assert a[0] == 1 and len(a) == len(poles) + 1
        for x in Q(1, 7), Q(-9, 2), Q(11, 3):  # x is s, or 1/z
            if f is s.invres:
                assert value(b, x) / value(a, x) == sum(c / (x - v) ** m for c, v, m in zip(r, poles, power)) + value(k, x)
            else:
                assert value(b[::-1], x) / value(a[::-1], x) == sum(c / (1 - v * x) ** m for c, v, m in zip(r, poles, power)) + value(k[::-1], x)
print(s.invres([1, 1], [1, 1.0005], [], rtype="max")[1].tolist() == np.polymul([1, -1.0005], [1, -1.0005]).tolist())
print([v.tolist() for v in s.invres([], [], [2, 1])], [v.tolist() for v in s.invresz(2, 3, 4)], refused(lambda: s.invres([1, 2], [1], [])))
for back, there in (s.invres, s.residue), (s.invresz, s.residuez):
    b, a = [1., 2., 0., 3.], [1., -.5, -.25, .125]
    got = back(*there(b, a))
    assert np.allclose(got[0], b) and np.allclose(got[1], a)
`), "True\n[[2, 1], [1]] [[6.0, -12.0], [1.0, -3.0]] r and p must have the same length\n");
});

test("sweep_poly and vectorstrength", () => {
  assert.equal(run(`
rng = random.Random(8)
for trial in range(20):
    c, phi = [rng.uniform(-2, 2) for _ in range(rng.randint(1, 4))], rng.uniform(-180, 180)
    t = [rng.uniform(-1, 2) for _ in range(5)]
    turns = [sum(v * u ** (len(c) - i) / (len(c) - i) for i, v in enumerate(c)) for u in t]
    want = [math.cos(2 * math.pi * v + math.radians(phi)) for v in turns]
    assert np.allclose(s.sweep_poly(np.array(t), c, phi), want, atol=1e-12) and np.allclose(s.sweep_poly(np.array(t), np.poly1d(c), phi), want, atol=1e-12)
    events, periods = [rng.uniform(0, 9) for _ in range(rng.randint(1, 6))], [rng.uniform(.5, 3) for _ in range(3)]
    mean = [sum(cmath.exp(2j * cmath.pi * e / p) for e in events) / len(events) for p in periods]
    strength, phase = s.vectorstrength(events, periods)
    assert np.allclose(strength * np.exp(1j * phase), mean, atol=1e-12) and (strength >= 0).all()
    one = s.vectorstrength(events, periods[1])
    assert np.ndim(one[0]) == np.ndim(one[1]) == 0 and one == (strength[1], phase[1])
print(refused(lambda: s.vectorstrength([1, 2], [1, 0])), "|", refused(lambda: s.vectorstrength([[1]], 1)), "|", refused(lambda: s.vectorstrength([1], [[1]])))
`), "periods must be positive | events cannot have dimensions more than 1 | period cannot have dimensions more than 1\n");
});
