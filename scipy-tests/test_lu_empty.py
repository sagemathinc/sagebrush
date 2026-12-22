"""scipy.linalg's lu, lu_factor and lu_solve of matrices with no rows, no columns or no matrices in the stack, against
SciPy (scipy-tests/run.py): shapes, types and errors, exactly."""
import warnings
import numpy as np
from scipy import linalg as L

warnings.simplefilter("ignore")


def describe(v):
    if isinstance(v, (tuple, list)):
        return "(" + ", ".join(describe(x) for x in v) + ")"
    return "%s%s%s" % (v.dtype, list(v.shape), v.ravel().tolist())


def s(label, f):
    try:
        r = describe(f())
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(label, "|", r)


for dt in ("f8", "f4", "i4"):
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
