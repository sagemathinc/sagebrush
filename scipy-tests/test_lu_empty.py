"""scipy.linalg's lu, lu_factor and lu_solve of matrices with no rows, no columns or no matrices in the stack, against
SciPy (scipy-tests/run.py): shapes, types and errors, exactly."""
import warnings
import numpy as np
from scipy import linalg as L

warnings.simplefilter("ignore")


def describe(v):
    if isinstance(v, (tuple, list)):
        return type(v).__name__ + "(" + ", ".join(describe(x) for x in v) + ")"
    return "%s%s%s" % (v.dtype, list(v.shape), v.ravel().tolist())


def s(label, f):
    try:
        r = describe(f())
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(label, "|", r)


for dt in ("f8", "f4", "i4", "i2"):
    for sh in ((0, 0), (0, 3), (3, 0), (2, 0, 0), (0, 3, 3), (0, 2, 3), (2, 3, 0), (2, 0, 3), (0, 0, 0), (0,), (1, 1)):
        A = np.zeros(sh, dt)
        for k in ({}, {"permute_l": True}, {"p_indices": True}):
            s("lu(%s %s, %r)" % (dt, sh, k), lambda: L.lu(A, **k))
        s("lu_factor(%s %s)" % (dt, sh), lambda: L.lu_factor(A))
    for sh in ((0,), (0, 1), (0, 2), (0, 0), (2, 0), (3,), (2, 0, 2)):
        for trans in (0, 1, 2):
            s("lu_solve(%s 0x0, %s, %d)" % (dt, sh, trans),
              lambda: L.lu_solve((np.zeros((0, 0), dt), np.zeros(0, "i4")), np.zeros(sh, dt), trans=trans))
s("lu_solve(lu_factor)", lambda: L.lu_solve(L.lu_factor(np.zeros((0, 0))), np.zeros(0)))
for sh in ((2, 0), (2, 2, 0), (0, 2, 2), (0, 2)):
    s("lu_solve(2x2, %s)" % (sh,), lambda: L.lu_solve(L.lu_factor(np.array([[2.0, 1], [1, 3]])), np.zeros(sh)))
s("lu []", lambda: L.lu([]))
s("lu [[]]", lambda: L.lu([[]]))
s("lu_factor [[]]", lambda: L.lu_factor([[]]))

# the types: single precision only when both are bool, 8 or 16 bits, float32 or complex64
TYPES = "?", "i1", "u1", "i2", "u2", "i4", "i8", "f4", "f8", "c8", "c16"
for dt in TYPES:
    for sh in ((0, 0), (2, 0, 0), (0, 3), (3, 0)):
        s("lu type %s %s" % (dt, sh), lambda: L.lu(np.zeros(sh, dt)))
        s("lu_factor type %s %s" % (dt, sh), lambda: L.lu_factor(np.zeros(sh, dt)))
    if dt[0] != "c":
        s("lu type %s of ones" % dt, lambda: L.lu(np.ones((1, 1), dt)))
        s("lu_factor type %s of ones" % dt, lambda: L.lu_factor(np.ones((1, 1), dt)))
    for d2 in TYPES:
        s("lu_solve types %s %s" % (dt, d2), lambda: L.lu_solve((np.zeros((0, 0), dt), np.zeros(0, "i4")), np.zeros(0, d2)))
        s("lu_solve types %s %s, no columns" % (dt, d2), lambda: L.lu_solve((np.eye(2, dtype=dt), np.array([0, 1], "i4")), np.zeros((2, 0), d2)))
        if "c" not in dt + d2:
            s("lu_solve types %s %s, ones" % (dt, d2), lambda: L.lu_solve((np.eye(2, dtype=dt), np.array([0, 1], "i4")), np.ones(2, d2)))

# stacks: of factors, of interchanges and of right-hand sides, broadcast together
for fs in ((0, 0), (2, 0, 0), (1, 0, 0), (0, 2, 2), (2, 2), (2, 2, 2), (3, 2, 2), (1, 2, 2), (2, 1, 2, 2), (0, 3), (3, 0), (2, 0, 3), (0, 0, 0)):
    A = np.zeros(fs)
    if fs[-2:] == (2, 2):
        A = A + np.array([[2.0, 1], [2, 3]])  # (its factors and solutions are exact)
        s("lu_factor of %s" % (fs,), lambda: L.lu_factor(A))
        if 0 not in fs:
            F = L.lu_factor(A * 2.0 ** np.arange(A[..., 0, 0].size).reshape(fs[:-2] + (1, 1)))
            for bs in ((2,), (2, 3), (1, 2, 1), (3, 2, 1), (2, 1, 2, 2)):
                for trans in (0, 1):
                    s("solve %s %s %d" % (fs, bs, trans), lambda: L.lu_solve(F, np.arange(1.0, 1 + np.prod(bs)).reshape(bs), trans=trans))
    for ps in sorted({(fs[-1],), fs[:-1], (2, fs[-1]), (3, fs[-1]), (1, fs[-1])}):
        for bs in ((0,), (2,), (3,), (0, 0), (2, 0), (2, 1), (1, 0), (0, 2), (0, 2, 1), (3, 2, 0), (2, 2, 0), (2, 0, 1), (0, 1, 1), (1, 2, 0), (3, 2, 1)):
            # (factors that are not square, with something to solve, are not in Sagebrush)
            if 0 in fs + bs and not (fs[-1] != fs[-2] == bs[-2:][0] and 0 not in bs):
                s("lu_solve %s %s %s" % (fs, ps, bs), lambda: L.lu_solve((A, np.zeros(ps, "i4")), np.zeros(bs)))
s("lu_solve(lu_factor of a stack)", lambda: L.lu_solve(L.lu_factor(np.zeros((2, 0, 0))), np.zeros(0)))

# what is converted, and what is not looked at when there is nothing to solve
for name, A in (("''", np.array([[""]])), ("'1'", np.array([["1"]])), ("nan", np.array([[np.nan]])), ("object", np.array([[1.0]], object)), ("None", np.array([[None]]))):
    for bs in ((1, 0), (1, 1)):
        s("lu_solve(%s, %s)" % (name, bs), lambda: L.lu_solve((A, np.array([0], "i4")), np.ones(bs)))
s("lu_factor of objects", lambda: L.lu_factor(np.zeros((0, 0), object)))
s("lu_solve trans=3", lambda: L.lu_solve(L.lu_factor(np.eye(2)), np.zeros((2, 0)), trans=3))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    L.lu_factor(np.array([[1.0, 2], [2, 4]]))
    L.lu_factor(np.zeros((2, 2, 2)))
    print([(x.category.__name__, str(x.message)) for x in w])

# a singular matrix in single precision: a pivot that is only rounding error is 0, with the warning, and no finite
# "solution" comes back
for dt in ("i1", "u1", "i2", "u2", "f4"):
    for k in (0, 1, 5):
        A = np.arange(1 + k, 10 + k).astype(dt).reshape(3, 3)
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            F = L.lu_factor(A)
        x = L.lu_solve(F, A[:, 0].copy())
        print("singular", dt, k, [(c.category.__name__, str(c.message)) for c in w], F[0].dtype, F[0][2, 2].tolist(), F[1].tolist(),
              x.dtype, bool(np.isfinite(x).all()))
