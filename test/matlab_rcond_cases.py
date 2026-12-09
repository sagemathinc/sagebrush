# MATLAB's rcond and the "close to singular" warning (inv, and A \ B's fallbacks) on the engine's LU
# (engine-bypass audit, Dec 8): lib/_matlab.py _rcond_estimate with _lu_engine(..., divide=True,
# stop=True) and src/runtime/numpy_linalg.ts lu_tri.  The estimate is the Python estimator's, bit for
# bit, at every size (never engine/nd's blocked factors), so the warning's decision is too.  Run
# under the engine by test/matlab-lu.test.ts: each check prints one "ok ..." line, any failure raises.
import struct
import numpy as np
import _matlab

ENGINE = _matlab._lu_engine
EPS = 2.0 ** -52
seed = [99]


def rnd():
    # (a fixed linear congruential generator: the same matrices on every host)
    seed[0] = (seed[0] * 1103515245 + 12345) % 2147483648
    return seed[0] / 2147483648.0


def rc(M, engine):
    _matlab._lu_engine = ENGINE if engine else (lambda *a, **k: None)
    try:
        return _matlab._rcond_estimate(M)
    finally:
        _matlab._lu_engine = ENGINE


def bits(v):
    return struct.pack("d", v)


# below 256 rows: the same estimate, bit for bit (nearly singular, a tiny diagonal, scaled columns, ties)
cases = 0
for n in (16, 17, 25, 40, 64, 100):
    for kind in range(5):
        M = np.array([[rnd() * 2 - 1 for _ in range(n)] for _ in range(n)])
        if kind == 1:
            M[:, 0] = M[:, 1] * (1 + 1e-15)
        if kind == 2:
            M = np.triu(M)
            M[3, 3] = 1e-300
        if kind == 3:
            M = M * np.logspace(0, -16 - rnd() * 2, n)
        if kind == 4:
            M = np.array([[float(int(rnd() * 5) - 2) for _ in range(n)] for _ in range(n)])
        assert ENGINE(M, np.float64, divide=True, stop=True) is not None
        assert bits(rc(M, True)) == bits(rc(M, False)), (n, kind)
        cases += 1
print("ok rcond below 256 rows: %d matrices, the estimate bit for bit" % cases)

# near eps: rcond from eps/4 to 4 eps, the warning's decision the same on both paths, at every size
window = 0
for n in (16, 33, 128, 256, 300):
    for c in np.linspace(0.25, 4.0, 16):
        M = np.triu(np.array([[(rnd() * 2 - 1) * 1e-3 for _ in range(n)] for _ in range(n)]), 1) + np.eye(n)
        M[n - 1, n - 1] = c * EPS
        M = M[np.argsort([rnd() for _ in range(n)])]
        a, b = rc(M, True), rc(M, False)
        window += EPS / 4 <= b <= 4 * EPS
        assert (0 < a < EPS) == (0 < b < EPS), (n, c, a, b)
        assert bits(a) == bits(b), (n, c)
assert window >= 60, window
# (the Codex review's 256-row cases, round 1 on #6699: the estimate, and so the warning, as before, never engine/nd's)
for block in (([6, 1.4654943925052095e-14], [5, 1.4654943925052095e-14]), ([10, 5.960144658514002e-15], [7, 7.946859544685336e-15]), ([10, 10], [7, 7]), ([10, 10], [7, 7.000000000000001])):
    M = np.eye(256)
    M[0:2, 0:2] = block
    assert bits(rc(M, True)) == bits(rc(M, False)), block
print("ok the warning's decision near eps: %d matrices with rcond in [eps/4, 4 eps], the estimate bit for bit at every size" % window)

# MATLAB's own: rcond of a singular A is 0, inv warns for a nearly singular 20-by-20 A and not for a well
# conditioned one
S = np.array([[float(int(rnd() * 5) - 2) for _ in range(3)] for _ in range(20)]) @ np.array([[float(int(rnd() * 5) - 2) for _ in range(20)] for _ in range(3)])
assert _matlab._rcond_estimate(S) == 0.0
seen = []
orig = _matlab.warning_
_matlab.warning_ = lambda msg, ident=None, *a: seen.append(ident)
try:
    W = np.eye(20)
    W[19, 19] = 1e-18
    _matlab.inv_(np.ascontiguousarray(W.T))
    _matlab.inv_(np.ascontiguousarray((np.eye(20) * 2).T))
finally:
    _matlab.warning_ = orig
assert seen == ["MATLAB:nearlySingularMatrix"], seen
print("ok rcond of a singular A is 0; inv warns for a nearly singular A only")

# the route itself (Codex round 2 on #6699): rcond asks for division and the stop, never the blocked route, and
# solves through lu_tri (all four kinds); a Python-only estimator would pass the checks above too
import _nplinalg
asked, kinds = [], set()
tri = _nplinalg.lu_tri


def recording(A, dt, **k):
    asked.append(k)
    return ENGINE(A, dt, **k)


def tri_recording(LU, x, kind):
    kinds.add(int(kind))
    return tri(LU, x, kind)


_matlab._lu_engine = recording
_nplinalg.lu_tri = tri_recording
try:
    D = np.diag(np.concatenate([np.ones(15), [0.25]]))
    r = _matlab._rcond_estimate(D)
finally:
    _matlab._lu_engine = ENGINE
    _nplinalg.lu_tri = tri
assert r == 0.25 and asked == [{"divide": True, "stop": True}] and kinds == {0, 1, 2, 3}, (r, asked, kinds)
print("ok rcond's route: the engine's factors (division, stop, never blocked) and all four triangular solves")

# a scaled identity near realmax (#6712): est is near 1/realmax and 1/est overflowed to Inf; rcond is exactly 1
# (NumPy 2.5.1's 1/cond(A, 1) is 1.0000000000000002), never above 1, on both paths
for n in (2, 20):
    for s in (1.7976931348623157e308, 1e308, 1.0, 1e-300):
        for engine in (True, False):
            r = rc(np.eye(n) * s, engine)
            assert r == 1.0, (n, s, engine, r)
    D = np.diag(np.concatenate([np.full(n - 1, 1.7976931348623157e308), [1.7976931348623157e308 / 4]]))
    a, b = rc(D, True), rc(D, False)
    assert bits(a) == bits(b) and abs(a - 0.25) < 1e-15, (n, a, b)
print("ok rcond of a scaled identity near realmax is 1, not Inf")

# a 1-norm whose floating-point column sum overflows though the entries are finite (Codex round 1 on #7716):
# ||A||_1 is taken scaled by a power of two, so rcond is the estimate of A scaled to unit size, never 0 or NaN
t = 2.0 ** 970
R = 1.7976931348623157e308
A1 = np.eye(4) * R
A1[0, 0] = R - 4 * t
A1[1:4, 0] = [t, t + 2.0 ** 918, t]  # (2^918 is eps(t))
A2 = np.array([[R, 0.0], [1e292, R]])
for M in (A1, A2, np.array([[R, 0.0], [R, R]])):
    a, b = rc(M, True), rc(M, False)
    u = rc(M * 2.0 ** -1000, False)
    # (near realmax the estimate of ||A^-1||_1 is subnormal, so it agrees with unit scale to a few ulps only)
    assert bits(a) == bits(b) and abs(a - u) < 1e-14 and 0 < a <= 1, (M, a, b, u)
a, b = rc(np.array([[1e308, 0.0], [1e308, 1e308]]), True), rc(np.array([[1e308, 0.0], [1e308, 1e308]]), False)
assert bits(a) == bits(b) and abs(a - rc(np.array([[1.0, 0.0], [1.0, 1.0]]), False)) < 1e-15, (a, b)
# (Codex round 2 on #7716: est * 2^ex past realmax raised OverflowError, in rcond and in inv's warning; the
# exact rcond of [R 0 0; R R 0; 0 0 1], R = 2^1023, is 2^-1024, and with R = realmax and 1.5 it rounds to
# 4.172013484701003e-309, both subnormal)
P = 2.0 ** 1023
for M, want in ((np.array([[P, 0, 0], [P, P, 0], [0, 0, 1.0]]), 2.0 ** -1024),
                (np.array([[R, 0, 0], [R, R, 0], [0, 0, 1.5]]), 4.172013484701003e-309)):
    pad = np.eye(16)
    pad[:3, :3] = M
    for big in (M, pad):
        a, b = rc(big, True), rc(big, False)
        # (padded, the realmax case's subnormal LU entries leave only an estimate of the same order)
        assert bits(a) == bits(b) and (a == want if big is M or want == 2.0 ** -1024 else want / 2 < a < 2 * want), (big.shape, a, b, want)
orig = _matlab.warning_
_matlab.warning_ = lambda *a: None
try:
    V = _matlab.inv_(np.ascontiguousarray(np.array([[P, 0, 0], [P, P, 0], [0, 0, 1.0]]).T))
finally:
    _matlab.warning_ = orig
assert np.array_equal(np.asarray(V).T, [[1 / P, 0, 0], [-1 / P, 1 / P, 0], [0, 0, 1]]), V
print("ok rcond where the 1-norm's column sum overflows: the estimate at unit scale, not 0 or NaN")
