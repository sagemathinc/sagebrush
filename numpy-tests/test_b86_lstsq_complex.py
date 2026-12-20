# numpy.linalg.lstsq with a complex a or b (B86): zgelsd's problem, taken where either input is complex (a real
# a and b keep the real dgelsd path); a real a with a complex b (polyfit's complex y), single precision, an array
# rcond broadcast as the real path's, cutoffs of 0 or less or above 1 (LAPACK's eps, 2^-53), the checks.
# Then the complex KNOWN rows: each side checks its own recorded result and exits 1 on a change (see NUMPY.md).
import math
import sys
import warnings

import numpy as np

warnings.simplefilter("always")
sagebrush = sys.implementation.name == "pyjs"


def r(a, n=10):
    # (rounded, -0.0 made 0.0)
    a = np.asarray(a)
    if a.dtype.kind == "c":
        return repr(np.round(a.real, n) + 0 + 1j * (np.round(a.imag, n) + 0))
    return repr(np.round(a, n) + 0)


def out(t):
    x, res, rank, s = t
    return "x %s %s %s | res %s %s %s | rank %r %s | s %s %s" % (
        r(x), x.dtype, x.shape, r(res), res.dtype, res.shape, rank, np.asarray(rank).dtype, r(s), s.dtype)


def show(f):
    try:
        print(out(f()))
    except Exception as e:
        print(type(e).__name__, e)


A = np.array([[1 + 1j, 2], [3, 4 - 1j], [5j, 6]])
Ar = np.array([[1., 2], [3, 4], [5, 7]])
bc = np.array([1 + 2j, -1j, 3])
# a complex a; a real a with a complex b, vector and matrix b; ints and single precision
show(lambda: np.linalg.lstsq(A, bc))
show(lambda: np.linalg.lstsq(A, bc.real))
show(lambda: np.linalg.lstsq(A, np.stack([bc, 2 * bc.conj()], axis=1)))
show(lambda: np.linalg.lstsq(Ar, bc))
show(lambda: np.linalg.lstsq(Ar, np.stack([bc, bc.real], axis=1)))
show(lambda: np.linalg.lstsq([[1, 2], [3, 4], [5, 7]], [1j, 2, 3]))
show(lambda: np.linalg.lstsq(Ar.astype(np.float32), bc.astype(np.complex64)))
show(lambda: np.linalg.lstsq(A.astype(np.complex64), Ar[:, 0].astype(np.float32)))
show(lambda: np.linalg.lstsq(Ar.astype(np.float32), bc))
show(lambda: np.linalg.lstsq(A[:2], bc[:2]))
show(lambda: np.linalg.lstsq(A.T, bc[:2]))
# rank deficient, cutoffs: the default, 0 or less and above 1 (machine precision, 2^-53: a singular value ratio
# of 1.5 * 2^-53 kept), a NaN one, a Python int and bool
d = np.diag([1, 1.5 * 2.0 ** -53]).astype(complex)
for rc in (None, -1, 0, 1, 2.5, np.nan, 1e-300, True):
    if rc == 1:  # numpy#33427, also True
        x, res, rank, sv = np.linalg.lstsq(d, [1j, 1], rcond=rc)
        assert rank == (1 if sagebrush else 2)
        assert np.allclose(x, [1j, 0 if sagebrush else 1/d[1,1]])
        assert res.size == 0 and np.array_equal(sv, d.diagonal().real)
    else:
        show(lambda: np.linalg.lstsq(d, [1j, 1], rcond=rc))
show(lambda: np.linalg.lstsq(np.diag([1., 1.5 * 2.0 ** -53]), [1j, 1], rcond=-1))
show(lambda: np.linalg.lstsq([[1j, 1j], [2j, 2j], [0, 0]], [1, 2, 3]))
# an array rcond: broadcast as the gufunc's third input (one cutoff: x, residuals and s stacked, rank an array);
# several cutoffs: NumPy's ambiguous truth value; non-real ones refused
for rc in (np.array(0.1), np.array([0.1]), np.array([[1e-20]]), np.array([0.1], np.float32), np.array([2])):
    show(lambda: np.linalg.lstsq(A, bc, rcond=rc))
    show(lambda: np.linalg.lstsq(Ar, bc, rcond=rc))
for rc in (np.array([0.1, 0.2]), np.array([0.1j]), 1j, "x"):
    show(lambda: np.linalg.lstsq(A, bc, rcond=rc))
    show(lambda: np.linalg.lstsq(Ar, bc, rcond=rc))
# the checks, before the complex path
show(lambda: np.linalg.lstsq(A, bc[:2]))
show(lambda: np.linalg.lstsq(A, np.ones((3, 1, 1), complex)))
show(lambda: np.linalg.lstsq(A[0], bc))
show(lambda: np.linalg.lstsq([[np.inf + 0j, 1], [1, 1]], [1, 1]))
show(lambda: np.linalg.lstsq(np.zeros((0, 2), complex), np.zeros(0)))
show(lambda: np.linalg.lstsq(np.zeros((2, 0)), np.ones(2, complex)))
# polyfit's complex y (a real Vandermonde matrix and a complex b), and complex x
print(r(np.polyfit([0, 1, 2, 3], [1j, 2 + 1j, 5, 10 - 2j], 2)))
c, res, rank, s, rc = np.polyfit([0, 1, 2, 3], [1j, 2 + 1j, 5, 10 - 2j], 1, full=True)
print(r(c), r(res), rank, r(s), rc)
print(r(np.polyfit([1j, 2, 3 - 1j, 4], [1, 2, 3, 5], 2)))

# The complex KNOWN rows: (inputs, rcond, which result, NumPy 2.5.1's, Sagebrush's, NumPy's tolerance). Sagebrush's
# checked exactly; NumPy's to the tolerance (its BLAS may round differently), NaN where recorded. Both sides print
# the same line.
nan, inf = float("nan"), float("inf")
known = [
    # an x beyond float64's range: zgelsd's order of operations gives inf + nan j, Sagebrush inf + 0j
    ("overflow", [[1e-100j], [0j]], [1e300j, 0j], None, 0, [complex(inf, nan)], [complex(inf, 0)], 1e-12),
    # a residual at b's rounding level (the minimum about 2.1e30 isn't computable from b's rounding; NumPy's
    # depends on its BLAS: 5.07e30 and 5.22e30 seen)
    ("noise residual", [[6 + 6j], [7 + 7j]], [7.605903601369376e+30j, 8.873554201597608e+30j], None, 1,
     [5.070602400912918e+30], [1.2676506002282294e+30], 0.5),
    # a NaN cutoff keeps a zero singular value: x along its null direction is LAPACK's arithmetic's (any x with the
    # same a x is a least squares solution: the residuals agree)
    ("NaN cutoff", [[1j, 1j], [0j, 0j], [0j, 0j]], [1j, 2, 3j], nan, 0,
     [-0.9142135623730949, 1.9142135623730945], [1.914213562373095, -0.914213562373095], 1e-12),
    ("NaN cutoff", [[1j, 0j], [0j, 0j], [0j, 0j]], [1j, 2, 3], nan, 0, [1, 2], [1, -2 - 3j], 1e-12),
    ("NaN cutoff", [[1 + 1j, 0j], [2 - 1j, 0j], [1j, 0j]], [1, 2j, 3 - 1j], nan, 0,
     [-0.25000000000000006 - 2.943923360032078e-17j, -0.044027990376325286 + 0.7456556097683068j],
     [-0.24999999999999994, -1.4433756729740648 + 1.1902380714238086j], 1e-12),
]


def quiet(f):
    # (OpenBLAS's xerbla prints LAPACK's illegal-value message (for a zero singular value at a NaN cutoff) to the
    # C stdout: kept out of the compared output)
    if sagebrush:
        return f()
    import ctypes, os
    sys.stdout.flush()
    fd, nul = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(nul, 1)
    try:
        return f()
    finally:
        ctypes.CDLL(None).fflush(None)
        os.dup2(fd, 1)
        os.close(fd)
        os.close(nul)


def same(g, w, tol):
    if sagebrush:
        return g == w and math.copysign(1, g) == math.copysign(1, w) or (g != g and w != w)
    return (math.isnan(w) and math.isnan(g)) or g == w or (math.isfinite(w) and abs(g - w) <= tol * abs(w))


changed = []
for i, (what, a, b, rc, k, numpy_v, sagebrush_v, tol) in enumerate(known):
    t = quiet(lambda: np.linalg.lstsq(np.array(a), np.array(b), rcond=rc))
    got = [complex(v) for v in np.asarray(t[k]).ravel()]
    want = [complex(v) for v in (sagebrush_v if sagebrush else numpy_v)]
    if len(got) != len(want) or not all(same(g.real, w.real, tol) and same(g.imag, w.imag, tol) for g, w in zip(got, want)):
        changed.append((i, got))
    print("KNOWN row", i, what, "rank", int(t[2]), "dtype", t[0].dtype, t[1].dtype, "shape", t[k].shape)
if changed:
    for i, got in changed:
        print("%s's result changed for complex lstsq KNOWN row %d: %r" % ("Sagebrush" if sagebrush else "NumPy", i, got),
              file=sys.stderr)
    sys.exit(1)
print(len(known), "complex lstsq KNOWN rows as recorded")
