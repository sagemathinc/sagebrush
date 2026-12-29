# scipy.linalg.ldl, and solve and inv for assume_a="sym" and "her" (engine/algo-linear-ldl-bk), against SciPy 1.18.1,
# whose output is linear_ldl_bk.expected.  What SciPy hasn't is checked by its definition: under CPython those lines are
# printed as they have to be.
import sys, warnings
import numpy as np
from scipy import linalg

try:
    import _algos, _skltree
except ImportError:
    _algos = None


def shown(x):
    return [[complex(round(v.real, 5) + 0.0, round(v.imag, 5) + 0.0) if x.dtype.kind == "c" else round(v, 5) + 0.0 for v in r] for r in np.atleast_2d(x).tolist()]


def tried(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            r = type(e).__name__ + ": " + str(e)
    return r, [x.category.__name__ + ": " + str(x.message)[:56] for x in w]


rng = np.random.default_rng(3)
k = 0
for n in (1, 2, 3, 5, 9, 40, 113, 130):
    for kind in ("real", "zeros", "float32", "integers", "Fortran", "strided", "complex", "complex64"):
        A = rng.normal(size=(n, n)) * 3
        if kind[0] == "c":
            A = A + 1j * rng.normal(size=(n, n))
        if kind == "zeros":
            A[np.arange(n), np.arange(n)] = 0
        if kind == "integers":
            A = np.round(A * 5).astype(np.int64)
        if kind in ("float32", "complex64"):
            A = A.astype(kind)
        if kind == "Fortran":
            A = np.asfortranarray(A)
        if kind == "strided":
            A = np.repeat(np.repeat(A, 2, 0), 3, 1)[::2, ::3]
            A.flags.writeable = False
        k += 1
        lower, hermitian = k % 2 == 0, k % 3 != 0
        (lu, d, perm), said = tried(lambda: linalg.ldl(A, lower=lower, hermitian=hermitian))
        T = np.tril(A) if lower else np.triu(A)
        full = T + (T.conj() if hermitian else T).T
        full[np.arange(n), np.arange(n)] = np.diag(A).real if hermitian else np.diag(A)
        eps = np.finfo(lu.dtype).eps
        close = np.abs(lu @ d @ (lu.conj() if hermitian else lu).T - full).max() <= 60 * n * eps * np.abs(full).max()
        t = lu[perm]
        print(n, kind, lower, hermitian, lu.dtype, d.dtype, perm.dtype, perm.tolist()[:12], np.flatnonzero(np.diag(d, 1)).tolist()[:8], bool(close),
              bool((t == (np.tril(t) if lower else np.triu(t))).all() and (np.diag(t) == 1).all()), said)
        if n <= 3 and kind not in ("float32", "complex64"):
            print(shown(lu), shown(d))

# what is refused, and the shapes of what isn't
for what in ([], [[1, 2]], np.ones((2, 2, 3)), np.zeros((0, 2, 2)), [[1, np.nan], [0, 1]], np.zeros((0, 0), np.float32), 3.0, np.array([[1, None], [2, 1]], object)):
    r, said = tried(lambda: linalg.ldl(what))
    print(r if type(r) is str else [(x.dtype.name, x.shape) for x in r])
print([x.shape for x in linalg.ldl(np.ones((3, 1, 2, 2)))], type(linalg.ldl(np.ones((3, 2, 2)))).__name__)
print([x.tolist() for x in linalg.ldl([[1, np.nan], [3, 4]], check_finite=False)])

# systems: only the triangle that is named is read; the singular and the nearly singular are told
nan = float("nan")
H = np.array([[2, 1 - 1j, 0], [nan, -1, 3j], [nan, nan, 1]])
for a, b, options in (
        ([[0, 1, 2], [9, 0, 3], [9, 9, 0]], [1, 2, 3], dict(assume_a="sym")),
        ([[0, 9, 9], [1, 0, 9], [2, 3, 0]], [[1, 0], [2, 1], [3, 0]], dict(assume_a="sym", lower=True)),
        ([[0, 1], [1, 0]], [1 + 2j, 3], dict(assume_a="sym")), (H, [1, 2, 3], dict(assume_a="her", check_finite=False)),
        ([[1j, 2], [2, 1]], [1, 1], dict(assume_a="sym")), ([[1, 2], [2, 1]], np.float32([1, 2]), dict(assume_a="her", transposed=True)),
        ([[13, -12, -2], [-12, 13, 3], [-2, 3, 1]], [1, 2, 3], dict(assume_a="sym")), ([[1, 1], [1, 1]], [1, 2], dict(assume_a="her")),
        ([[1, 1], [1, 1 + 4e-16]], [1, 2], dict(assume_a="sym")), (np.float32([[1, 1], [1, 1 + 3e-7]]), np.float32([1, 2]), dict(assume_a="sym"))):
    x, said = tried(lambda: linalg.solve(a, b, **options))
    print(x if type(x) is str else (x.dtype.name, x.shape) if said else (x.dtype.name, shown(x)), said)
A = rng.normal(size=(70, 70)) + 1j * rng.normal(size=(70, 70))
A = A + A.conj().T
print(bool(np.abs(linalg.inv(np.triu(A), assume_a="her") @ A - np.eye(70)).max() < 1e-11))
print(tried(lambda: linalg.inv([[1, 1j], [-1j, 1]], assume_a="her"))[0])
A = rng.normal(size=(320, 320))
A = A + A.T
B = rng.normal(size=(320, 60))
for b in (B, B[:, :3]):
    print(linalg.solve(A, b, assume_a="sym").shape, bool(np.abs(A @ linalg.solve(np.tril(A), b, lower=True, assume_a="sym") - b).max() < 1e-9))

# beyond the doubles: words, where SciPy has inf and nan in the factors
r = tried(lambda: linalg.ldl([[0, 1e-310, 0], [1e-310, 0, 1], [0, 1, 1]]))[0] if _algos else "LinAlgError: the factorization"
print(r[:30])
# entries lost by scaling down after an overflow: a warning
s, t = 2.0 ** 981, 2.0 ** -570
r = tried(lambda: linalg.ldl([[0, -s, -t], [-s, -2.0 ** -990, 2.0 ** -1062], [-t, 2.0 ** -1062, 0]], lower=False))[1] if _algos else ["LinAlgWarning: scipy.linalg.ldl: the entries of the matrix are so far"]
print([x[:60] for x in r])


def matlab():
    # (the identities of MATLAB's page, from either triangle, and its example's D)
    from _packs import linear_ldl_bk as side
    M = rng.normal(size=(50, 50)) + 1j * rng.normal(size=(50, 50))
    M = M + M.conj().T
    good = []
    for lower in (True, False):
        L, D, p = side.matlab_ldl(np.tril(M) if lower else np.triu(M), lower)
        F = L if lower else L.conj().T
        good.append(bool(np.abs(F @ D @ F.conj().T - M[p][:, p]).max() < 1e-12 and np.abs(L).max() < 2.79 and (L == (np.tril(L) if lower else np.triu(L))).all()))
    D = side.matlab_ldl(np.array([[2.0, -1, 0], [-1, 2, -1], [0, -1, 1]]), False)[1]
    return good + [np.round(np.diag(D), 4).tolist()]


def refused():
    # Each call may grow by what its kernel's `need` says and no more; a call that failed gave its instance up, so that
    # the next one has a new one, without room left over.
    from _packs import linear_ldl_bk as side
    count = 0
    _skltree._test_bound(1024 * 1024 * 1024)  # (what was given up stays charged)
    try:
        for n, c, r in ((3, 0, 1), (75, 0, 2), (84, 1, 9), (94, 0, 40), (115, 0, 1), (117, 1, 300), (126, 0, 257), (150, 0, 150), (460, 1, 9), (640, 0, 30), (760, 0, 1)):
            M = rng.normal(size=(n, n)) + 1j * c if c else rng.normal(size=(n, n))
            if n < 300:
                M[0] *= 1e-290  # (so far apart that the factorization is made twice)
            calls = [lambda: side.solve(M, rng.normal(size=(n, r)), True, True), lambda: side.ldl(M, False, True, False), lambda: side.matlab_ldl(M, False)]
            for f in calls[:1] if n > 700 else calls:
                try:
                    _algos.call("linear", "ldl-bk", (), (1, 0, 0, 1, 1))
                except SystemError:
                    pass
                try:
                    f()
                except MemoryError:
                    count += 1
    finally:
        _skltree._test_bound(None)
    return count


print("MATLAB's ldl", matlab() if _algos else [True, True, [2.0, 1.5, 0.3333]])
print("refused after the start", refused() if _algos else 0)

# without the kernels a system is solved as before, by LU
sys.modules["_packs"] = sys.modules["_algos"] = None
print(shown(linalg.solve([[0, 1, 2], [9, 0, 3], [9, 9, 0]], [1, 2, 3], assume_a="sym")))
