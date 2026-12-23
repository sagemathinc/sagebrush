# MATLAB's dense lu, det and eigs' shift-invert on the engine's LU (engine-bypass audit, Dec 8):
# lib/_matlab.py _lu_engine and src/runtime/numpy_linalg.ts lu_factors / lu_solve.  Below 256 rows
# the factors are lu_'s own elimination's, bit for bit, in every output form (ties, zero and
# subnormal pivots, signed zeros, rectangular A); from 256 rows (engine/nd's blocked dgetrf,
# the coordinator's ruling of Dec 8) the row order and det's sign are exact and the factors agree
# normwise within 1e-13.  Run under the engine by test/matlab-lu.test.ts: each check prints one
# "ok ..." line, and any failure raises.
import struct
import numpy as np
import _matlab
import _matlab_linalg

ENGINE = _matlab._lu_engine
seed = [2026]


def rnd():
    # (a fixed linear congruential generator: the same matrices on every host)
    seed[0] = (seed[0] * 1103515245 + 12345) % 2147483648
    return seed[0] / 2147483648.0


def matrix(m, n, kind):
    if kind == "uniform":
        return np.array([[rnd() * 2 - 1 for _ in range(n)] for _ in range(m)])
    if kind == "ties":
        # (small integers: many equal magnitudes in a column, the first largest is the pivot)
        return np.array([[float(int(rnd() * 7) - 3) for _ in range(n)] for _ in range(m)])
    if kind == "rankdef":
        B = np.array([[float(int(rnd() * 5) - 2) for _ in range(3)] for _ in range(m)])
        C = np.array([[float(int(rnd() * 5) - 2) for _ in range(n)] for _ in range(3)])
        return B @ C
    if kind == "subnormal":
        M = np.triu(matrix(m, n, "uniform"))
        k = min(m, n)
        M[np.arange(k), np.arange(k)] = 1.0
        M[0, 0] = 1e-309
        return M
    # (signed zeros: -0 in place of every 0)
    M = np.array([[float(int(rnd() * 3) - 1) for _ in range(n)] for _ in range(m)])
    M[M == 0] = -0.0
    return M


def bits(a):
    # (bit for bit, but a NaN's sign: an overflow's Inf - Inf is NaN of either sign by the arithmetic that formed it,
    # and MATLAB shows every NaN alike)
    a = np.array(a, dtype=np.float64).ravel()
    a[np.isnan(a)] = np.nan
    return a.shape, struct.pack("%dd" % a.size, *a.tolist())


def outputs(M, engine):
    _matlab._lu_engine = ENGINE if engine else (lambda *a, **k: None)
    try:
        x = np.ascontiguousarray(M.T)  # (MATLAB's M as the runtime stores it)
        out = [_matlab_linalg.lu_(1, x)] + list(_matlab_linalg.lu_(2, x)) + list(_matlab_linalg.lu_(3, x)) + list(_matlab_linalg.lu_(3, x, _matlab.Char("vector")))
        return [bits(o) for o in out]
    finally:
        _matlab._lu_engine = ENGINE


# below 256 rows: every output form identical, bit for bit
n_cases = 0
for (m, n) in [(16, 16), (17, 17), (23, 23), (31, 31), (64, 64), (16, 29), (29, 16), (40, 70), (70, 40)]:
    for kind in ("uniform", "ties", "rankdef", "subnormal", "negzero"):
        M = matrix(m, n, kind)
        assert _matlab._lu_engine(M, np.float64) is not None, (m, n, kind)
        assert outputs(M, True) == outputs(M, False), (m, n, kind)
        n_cases += 1
print("ok lu below 256 rows: %d matrices, every output form identical bit for bit" % n_cases)

# det below 256 rows: the sign and the diagonal's product in order, exactly; 0 at a zero pivot; a
# subnormal pivot's det as LAPACK's (1e-309, never 0 * Inf = NaN)
for (n, kind) in [(16, "uniform"), (31, "ties"), (40, "negzero")]:
    M = matrix(n, n, kind)
    x = np.ascontiguousarray(M.T)
    L, U, P = [np.asarray(v) for v in _matlab_linalg.lu_(3, np.ascontiguousarray(M.T))]
    perm = [int(i) for i in np.argmax(P, axis=1)]
    sign = 1.0
    seen = list(range(n))
    for i in range(n):
        j = seen.index(perm[i])
        if j != i:
            seen[i], seen[j] = seen[j], seen[i]
            sign = -sign
    d = sign
    for k in range(n):
        d = d * U[k, k]
    assert _matlab_linalg.det_(x) == d, (n, kind)
assert _matlab_linalg.det_(np.ascontiguousarray(matrix(20, 20, "rankdef").T)) == 0.0
assert _matlab_linalg.det_(np.ascontiguousarray(matrix(20, 20, "subnormal").T)) == 1e-309
print("ok det below 256 rows: the sign times the diagonal in order, 0 when singular, 1e-309 at a subnormal pivot")

# from 256 rows: engine/nd's blocked LU, the row order and det's sign exact, the factors within 1e-13
worst = 0.0
for n in (256, 300):
    M = matrix(n, n, "uniform")
    x = np.ascontiguousarray(M.T)
    _matlab._lu_engine = lambda *a, **k: None
    L0, U0, P0 = [np.asarray(v) for v in _matlab_linalg.lu_(3, x, _matlab.Char("vector"))]
    d0 = _matlab_linalg.det_(x)
    _matlab._lu_engine = ENGINE
    L1, U1, P1 = [np.asarray(v) for v in _matlab_linalg.lu_(3, x, _matlab.Char("vector"))]
    d1 = _matlab_linalg.det_(x)
    assert np.array_equal(P0, P1), n
    assert np.sign(d0) == np.sign(d1), n
    for a, b in ((L1, L0), (U1, U0)):
        assert np.linalg.norm(a - b) / np.linalg.norm(b) <= 1e-13, n
    # (and the backward error, in MATLAB's orientation: norm(P*A - L*U, 1) / (n * eps * norm(A, 1)) below 10)
    L, U, P = [_matlab._mat(v) for v in _matlab_linalg.lu_(3, x)]
    be = np.max(np.sum(np.abs(P @ M - L @ U), axis=0)) / (n * 2.0 ** -52 * np.max(np.sum(np.abs(M), axis=0)))
    worst = max(worst, be)
    assert be < 10, (n, be)
print("ok lu from 256 rows: the row order and det's sign exact, the factors within 1e-13 normwise, backward error below 10 (worst %.3f)" % worst)

# eigs' shift-invert on the engine's factors: the eigenvalues nearest sigma of a 40-by-40 tridiagonal
n = 40
T = np.diag(np.full(n, 2.0)) - np.diag(np.ones(n - 1), 1) - np.diag(np.ones(n - 1), -1)
lu = __import__("_matlab_eigs")._dense_lu(T - 0.5 * np.eye(n))
assert lu is not None and len(lu) == 3, "eigs uses the engine's factors"
x = __import__("_matlab_eigs")._lu_solve(lu, np.ones(n))
assert np.linalg.norm((T - 0.5 * np.eye(n)) @ x - np.ones(n)) <= 1e-10
want = np.sort(np.linalg.eigvalsh(T)[np.argsort(np.abs(np.linalg.eigvalsh(T) - 0.5))[:3]])
got = np.sort(np.real(np.asarray(__import__("_matlab_eigs").eigs_(1, np.ascontiguousarray(T.T), 3.0, 0.5))).ravel())
assert np.max(np.abs(got - want)) <= 1e-10, (got, want)
print("ok eigs shift-invert: the engine's factors and substitutions, the 3 eigenvalues nearest sigma")

# the Codex review's cases (round 1 on #6690), each as the old elimination gives it, bit for bit: det, rcond and
# eigs keep their own elimination at every size (only lu itself goes blocked from 256)
import _nplinalg
import _matlab_eigs as E


def old(f, *a):
    _matlab._lu_engine = lambda *x, **k: None
    try:
        return f(*a)
    finally:
        _matlab._lu_engine = ENGINE


# (eigs' singular-shift decision and its solve: d = 49 is exactly singular, 49 - eps(49) is not)
for d in (49.0, 49.0 - 2.0 ** -47):
    M = np.diag(np.arange(1.0, 25.0))
    M[0:2, 0:2] = [[49, 49], [49, d]]
    f0, f1 = old(E._dense_lu, M), E._dense_lu(M)
    assert (f0 is None) == (f1 is None), d
    if f1 is not None:
        b = np.arange(1.0, 25.0)
        assert bits(E._lu_solve(f1, b)) == bits(old(E._lu_solve, f0, b)), d
# (an overflowing substitution with a finite solution)
M = np.eye(16)
M[0, 1:3] = [1e308, -1e308]
b = np.ones(16)
b[0] = -1e308
x = E._lu_solve(E._dense_lu(M), b)
assert bits(x) == bits(old(E._lu_solve, old(E._dense_lu, M), b)) and x[0] == -1e308, x[:3]
# (lu's pivot after an intermediate overflow: numpy's argmax, the first NaN)
M = np.eye(16)
M[0:4, 0:4] = [[1, 1e308, 0, 0], [-1, 1e308, 1, 0], [0, 0, 1, 0], [-1, 1e308, 1, 1]]
assert outputs(M, True) == outputs(M, False)
# (det at 256 rows with extreme pivots: the unblocked elimination's 0 and -1)
for top, piv, want in (([2.0 ** 53, 1, -1], 2.0 ** 53, 0.0), ([2.0 ** 54, 1], 2.0 ** 54, -1.0)):
    M = np.eye(256)
    M[0:len(top), 128] = top
    M[128, 0:len(top)] = 1
    M[128, 128] = piv
    x = np.ascontiguousarray(M.T)
    assert _matlab_linalg.det_(x) == old(_matlab_linalg.det_, x) == want, (top, _matlab_linalg.det_(x))
# (det stops at the first zero pivot: nothing after it is factored)
M = np.eye(255)
M[:, 0] = 0
LU, _p, _s, info, blocked = _nplinalg.lu_factors(M, False, False, True)
assert info == 1 and np.array_equal(LU, M) and not blocked
# (only lu itself takes engine/nd's blocked route, from 256 rows)
R = matrix(256, 256, "uniform")
assert _nplinalg.lu_factors(R, False, True)[4] is True
assert _nplinalg.lu_factors(R[:255, :255], False, True)[4] is False
assert _nplinalg.lu_factors(R, False, False)[4] is False and _nplinalg.lu_factors(R, True, False, True)[4] is False
print("ok the review's cases: eigs' shift decision and solve, an overflowing solve, NaN pivots, det at 256 and its early stop, the blocked route lu's only")

# the public routes (Codex round 2 on #6690): lu asks for the blocked route, det for its own elimination's
# diagonal (stopping at a zero pivot), eigs for division; an Inf or NaN leaves each to its own Python
calls = []


def recording(A, dt, **k):
    calls.append(k)
    return ENGINE(A, dt, **k)


_matlab._lu_engine = recording
try:
    R = matrix(256, 256, "uniform")
    _matlab_linalg.lu_(3, np.ascontiguousarray(R.T))
    _matlab_linalg.det_(np.ascontiguousarray(R.T))
    E._dense_lu(R[:40, :40])
finally:
    _matlab._lu_engine = ENGINE
assert calls == [{"blocked": True}, {"stop": True, "diag_only": True}, {"divide": True, "stop": True}], calls
N = matrix(20, 20, "uniform")
N[3, 5] = np.nan
assert ENGINE(N, np.float64) is None and ENGINE(N, np.float64, blocked=True) is None
print("ok the public routes: lu blocked, det its diagonal, eigs by division; an Inf or NaN left to the Python")
