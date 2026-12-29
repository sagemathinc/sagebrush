# The generalized eigenproblem: scipy.linalg.eig(a, b) and eigvals over the kernels of engine/algo-linear-qz, and those kernels
# through lib/_packs/linear_qz.py, against SciPy 1.18.1, whose output is linear_qz.expected.
import warnings

import numpy as np
from scipy import linalg

try:
    import _algos, _skltree
    from _packs import linear_qz as side
except ImportError:
    # (the reference: SciPy's functions in place of the kernels)
    side = None


def rows(z, digits=9):
    """complex numbers in an order that rounding can't change, rounded"""
    z = [(float("%.*e" % (digits, x.real)), float("%.*e" % (digits, x.imag))) for x in np.ravel(z).tolist()]
    return sorted(((0. if abs(x) < 1e-11 else x) + 0., (0. if abs(y) < 1e-11 else y) + 0.) for x, y in z)


def show(tag, a, b, digits=9, **k):
    """the eigenvalues, the results' types and shapes, and whether the vectors belong to them"""
    try:
        got = linalg.eig(a, b, **k)
    except Exception as e:
        return print(tag, type(e).__name__, e)
    got = got if isinstance(got, tuple) else (got,)
    a, b, w = np.asarray(a), np.asarray(b), got[0]
    if k.get("homogeneous_eigvals"):
        alpha, beta = w
        w = np.where(beta == 0, np.inf, alpha / np.where(beta == 0, 1, beta))
    else:
        alpha, beta = np.where(np.isfinite(w), w, 1), np.isfinite(w) * 1.
    size = np.maximum(abs(alpha), abs(beta))
    alpha, beta, tol = alpha / size, beta / size, 1e-5 if w.dtype == np.complex64 else 1e-13
    fine, vectors = [], list(got[1:])
    if k.get("left"):
        v = vectors.pop(0).conj().T
        fine.append(abs((v @ a) * beta[:, None] - (v @ b) * alpha[:, None]).max() < tol * (abs(a).max() + abs(b).max()))
    if k.get("right", True):
        v = vectors.pop(0)
        fine.append(abs((a @ v) * beta - (b @ v) * alpha).max() < tol * (abs(a).max() + abs(b).max()))
    fine += [abs(linalg.norm(v, axis=0) - 1).max() < 1e-6 for v in got[1:]]
    print(tag, [(x.dtype.name, x.shape) for x in got], [bool(x) for x in fine])
    print("  ", rows(w, digits))


r = np.random.default_rng(0)
a, b = np.round(5 * r.normal(size=(2, 5, 5)))
c, d = np.round(5 * r.normal(size=(2, 5, 5)))
singular = b.copy()
singular[:, 1] = 2 * singular[:, 0]
both = dict(left=True, right=True)
show("regular", a, b, **both)
show("singular b", a, singular, **both)
show("singular b, two rows", [[1, 2], [3, 4]], [[1, 2], [2, 4]])
show("pairs", a, singular, homogeneous_eigvals=True, **both)
show("complex", a + 1j * c, b + 1j * d, **both)
show("complex, singular b", a + 1j * c, singular, left=True, right=False)
show("one of them complex", a, b + 1j * d, right=False)
show("float32", a.astype(np.float32), singular.astype(np.float32), digits=4, **both)
show("uint8", np.array([[1, 2], [3, 4]], np.uint8), np.array([[1, 2], [2, 5]], np.uint8), digits=4)
show("scales", a * 1e200, b * 1e-90, right=False)
print("no rows", linalg.eigvals(np.empty((0, 0)), np.empty((0, 0))))
fixed = singular.T.copy(order="F")
fixed.flags.writeable = False
show("by columns, read only", a[::-1], fixed, right=False)
print("a stack", rows(linalg.eigvals(np.stack([a, c]), singular)))
# a nearly singular b: the eigenproblem of b^-1 a alone is 8 % off here
r35 = np.random.default_rng(35)
p, q = np.round(9 * r35.normal(size=(2, 5, 5)))
q[-1] = q[0] + q[1]
q[-1, 0] += 1e-9
print("nearly singular b", rows(linalg.eigvals(p, q), 4))
# 40 rows, more than `eig` solves with b^-1 for left vectors
big = r.normal(size=(2, 40, 40))
show("40 rows", big[0], big[1], digits=6, **both)
for tag, x, y in (("NaN", [[np.nan, 1], [1, 2]], np.eye(2) + 1), ("shapes", np.eye(2), np.eye(3)), ("wide", np.eye(2), np.ones((2, 3)))):
    show(tag, x, y)

# every number is an eigenvalue of a singular pencil: SciPy returns some, without a word; here a warning says it
with warnings.catch_warnings(record=True) as said:
    warnings.simplefilter("always")
    linalg.eigvals([[1., 2, 1], [2, 4, 2], [1, 0, 3]], [[2., 1, 5], [4, 2, 10], [0, 1, 1]])
print("a singular pencil is announced", side is None or [w.category.__name__ for w in said] == ["LinAlgWarning"])


def close(x, y):
    return bool(abs(x - y).max() < 1e-12 * max(1, abs(y).max()))


def lower(m, k):
    return not np.tril(m, -k).any()


for tag, x, y in (("real", a, singular), ("complex", a + 1j * c, singular + 0j)):
    kind = "complex" if tag == "complex" else "real"
    if side is None:
        s, t, q, z = linalg.qz(x, y, output=kind)
        w = linalg.eigvals(x, y)
        s2, t2, al, be, q2, z2 = linalg.ordqz(x, y, output=kind, sort=lambda al, be: (al.real < 0) & (abs(be) > 1e-12))
        chosen, refused = al[:3] / be[:3], False
        diagonal = w
    else:
        (s, t, q, z), al, be, w, _ = side.schur(x, y)
        diagonal = side.ordeig(s, t)[2]
        assert np.allclose(diagonal, w, equal_nan=True)
        (s2, t2, q2, z2), al, be, w2, _, refused = side.reorder(s, t, q, z, (al.real < 0) & (be != 0))
        chosen = w2[:3]
    k = 1 if tag == "complex" else 2
    n = int(((w.real < 0) & np.isfinite(w)).sum())
    print(tag, "form", close(q @ s @ z.conj().T, x), close(q @ t @ z.conj().T, y), lower(s, k), lower(t, 1), rows(diagonal))
    print(tag, "sorted", close(q2 @ s2 @ z2.conj().T, x), close(q2 @ t2 @ z2.conj().T, y), refused, n, rows(chosen[:n]))

# what a call says it needs is enough: a new instance of the module may grow by just that, and none is refused halfway
halfway = 0
if side is not None:
    k = np.random.default_rng(3)
    one = lambda x: np.eye(len(x)) + 0 * x
    _algos.call("text", "difflib", [np.zeros(m, np.uint32) for m in (1, 1, 0)], (0,))
    calls = [lambda x, y: side.eig(x, y), lambda x, y: side.eig(x, y, False, True), lambda x, y: side.eig(x, y, True, False),
             lambda x, y: side.eig(x, y, True, True), side.schur, side.ordeig,
             lambda x, y: side.reorder(x, y, one(x), one(x), np.arange(len(x)) % 2)]
    for f in calls:
        for n, is_complex in ((3, 0), (600, 0)) if f is side.ordeig else ((3, 0), (240, 0), (170, 1)):
            x, y = np.triu(k.normal(size=(2, n, n)) + (1j * k.normal(size=(2, n, n)) if is_complex else 0))
            # (another module's call is refused: that gives up the instances of the calls before)
            _skltree._test_bound(1)
            try:
                _algos.room("text", "difflib", (9, 9, 0), (0,))
                raise AssertionError("not refused")
            except MemoryError:
                _skltree._test_bound(None)
            try:
                f(x, y)
            except MemoryError:
                halfway += 1
print("refused after the start:", halfway)
