# numpy.linalg and scipy.linalg on matrices that are singular as stored, and on regular ones that are nearly so. What each
# matrix is comes from its determinant in Fractions, here in the program. Prints one line for each row that is wrong.
import random
import warnings
from fractions import Fraction

import _nplinalg
import numpy as np
import scipy.linalg as sl

L = np.linalg
LinAlgError = L.LinAlgError
# (the functions that don't ask: the elimination's own answer)
old_solve = getattr(L, "_solve_rounded", L.solve)
old_inv = getattr(L, "_inv_rounded", L.inv)
old_det = getattr(L, "_det_rounded", L.det)
count = {}


def row(name, ok):
    good, bad = count.get(name, (0, 0))
    count[name] = (good + bool(ok), bad + (not ok))


def refused(f, *args, **kw):
    try:
        f(*args, **kw)
    except LinAlgError:
        return True
    return False


def same(f, g, *args):
    """f and g give the same bits, or both refuse"""
    out = []
    for h in (f, g):
        try:
            out.append(np.asarray(h(*args), dtype=np.float64).tobytes())
        except LinAlgError as e:
            out.append(str(e))
    return out[0] == out[1]


def exact_det(m):
    """of a list of rows of Fractions or of (re, im) pairs' real form"""
    m = [list(r) for r in m]
    n, d = len(m), Fraction(1)
    for i in range(n):
        p = next((r for r in range(i, n) if m[r][i]), None)
        if p is None:
            return Fraction(0)
        if p != i:
            m[i], m[p] = m[p], m[i]
            d = -d
        d *= m[i][i]
        for r in range(i + 1, n):
            f = m[r][i] / m[i][i]
            if f:
                m[r] = [x - f * y for x, y in zip(m[r], m[i])]
    return d


def fractions(a):
    return [[Fraction(x) for x in r] for r in np.asarray(a, dtype=np.float64).tolist()]


def real_form(a):
    return np.block([[a.real, -a.imag], [a.imag, a.real]])


def numpy_singular(name, a):
    n = len(a)
    b = np.arange(1.0, n + 1)
    row(name + ": solve", refused(L.solve, a, b) and refused(L.solve, a, np.eye(n)))
    row(name + ": inv", refused(L.inv, a) and refused(L.matrix_power, a, -1))
    d, (s, l) = L.det(a), L.slogdet(a)
    row(name + ": det", d == 0 and s == 0 and l == -np.inf)
    row(name + ": cond", all(L.cond(a, p) == np.inf for p in (1, -1, np.inf, -np.inf, "fro")))


def scipy_singular(name, a):
    n = len(a)
    b = np.arange(1.0, n + 1)
    row(name + ": scipy solve", refused(sl.solve, a, b) and refused(sl.solve, a, np.eye(n), assume_a="gen"))
    row(name + ": scipy solve, transposed", a.dtype.kind == "c" or refused(sl.solve, a, b, transposed=True))
    row(name + ": scipy solve in place", refused(sl.solve, np.array(a, order="F"), b, assume_a="gen", overwrite_a=True))
    row(name + ": scipy inv", refused(sl.inv, a))
    row(name + ": scipy det", sl.det(a) == 0)


warnings.simplefilter("ignore")
random.seed(157)

fault = np.array([[2, 0, 1], [1, 1, 1], [3, 1, 2]])
for t in (np.int64, np.float64, np.float32):
    numpy_singular("row 3 = row 1 + row 2", fault.astype(t))
    scipy_singular("row 3 = row 1 + row 2", fault.astype(t))
numpy_singular("[[1, 1], [49, 49]]", np.array([[1, 1], [49, 49]]))
scipy_singular("[[1, 1], [49, 49]]", np.array([[1.0, 1], [49, 49]]))
try:
    L.solve(fault, [1, 1, 1])
    row("message", False)
except LinAlgError as e:
    row("message", str(e) == "Singular matrix")

# a stack: one singular matrix refuses it, det tells which one
stack = np.array([[[2, 0, 1], [1, 1, 1], [3, 1, 3]], fault, np.eye(3)], dtype=float)
row("stack: solve, inv", refused(L.solve, stack, np.ones(3)) and refused(L.inv, stack) and refused(sl.inv, stack))
row("stack: det", L.det(stack)[1] == 0 and (L.det(stack)[[0, 2]] != 0).all() and sl.det(stack)[1] == 0)
row("stack: slogdet", L.slogdet(stack)[1].tolist()[1] == -np.inf and L.slogdet(stack)[0].tolist()[1] == 0)
row("stack: cond", np.isinf(L.cond(stack, 1)).tolist() == [False, True, False])

# both null vectors are orthogonal to the vectors that an estimate of the condition number starts with
u = np.array([[1, 0, 0, 0], [0, 1, 0, 0], [2, 0, 1, 0], [0, 0, 0, 1], [3, 0, 2, 0]])
v = np.array([[1, 0, 2, 0, 3], [0, 1, 0, 0, 0], [0, 0, 1, 0, 2], [0, 0, 0, 1, 0]])
for _ in range(20):
    w = np.array([[random.randint(-9, 9) for _ in range(4)] for _ in range(4)])
    a = (u @ w @ v).astype(float)
    numpy_singular("null vectors (1, 0, -2, 0, 1)", a)
    scipy_singular("null vectors (1, 0, -2, 0, 1)", a)

# random matrices: a row that is a combination of others, rows and columns scaled by powers of 2, and the same with one number moved
# by one rounding, which mostly makes it regular
kinds = [0, 0]
for case in range(150):
    n = random.randint(2, 7)
    a = np.array([[random.randint(-9, 9) for _ in range(n)] for _ in range(n)], dtype=float)
    c = [random.choice([-3, -2, -1, 1, 2, 3, 0]) for _ in range(n - 1)]
    a[n - 1] = sum(x * r for x, r in zip(c, a))
    a = a[random.sample(range(n), n)]
    if case % 3 == 0:
        a = a * np.array([2.0 ** random.randint(-40, 40) for _ in range(n)])[:, None]
    if case % 3 == 1:
        a = a.T.copy()
    if case % 2:
        i, j = random.randrange(n), random.randrange(n)
        a[i, j] = np.nextafter(a[i, j], 100.0)
    b = np.array([float(random.randint(-9, 9)) for _ in range(n)])
    singular = exact_det(fractions(a)) == 0
    kinds[singular] += 1
    if singular:
        numpy_singular("random singular", a)
        scipy_singular("random singular", a)
    else:
        with warnings.catch_warnings(record=True) as seen:
            warnings.simplefilter("always")
            row("nearly singular: solve", same(L.solve, old_solve, a, b))
            row("nearly singular: inv", same(L.inv, old_inv, a))
            row("nearly singular: det", same(L.det, old_det, a))
            row("nearly singular: no warning", not seen)
        # (SciPy's refuses a regular matrix only where its elimination has a pivot of 0, code 2, or for a small rcond where
        # NumPy's has one; never with code 5, singular as stored)
        _x, code, _column, _structure, rc = _nplinalg.mldivide(a, b[:, None])
        row("nearly singular: scipy's question", _nplinalg.mldivide(a, b[:, None], True)[1] == code)
        zero = code == 2 or rc < 1e-10 and sl._triangle(a) is None and refused(old_solve, a, b)
        row("nearly singular: scipy solve", refused(sl.solve, a, b) == zero)
row("random: both kinds", min(kinds) > 40)

# complex numbers: SciPy's functions take them, NumPy's refuse them here
for case in range(60):
    n = random.randint(2, 5)
    a = np.array([[complex(random.randint(-5, 5), random.randint(-5, 5)) for _ in range(n)] for _ in range(n)])
    a[n - 1] = sum(complex(random.randint(-2, 2), random.randint(-2, 2)) * r for r in a[: n - 1])
    if case % 2:
        a[0, 0] = complex(np.nextafter(a[0, 0].real, 100.0), a[0, 0].imag)
    if exact_det(fractions(real_form(a))) == 0:
        scipy_singular("complex", a)
        scipy_singular("complex64", a.astype(np.complex64))
    else:
        row("complex, nearly singular", refused(sl.solve, a, np.ones(n)) == bool((np.diag(sl.lu_factor(a)[0]) == 0).any()))
h = np.array([[1, 1j, 1 + 1j], [-1j, 2, 1 - 1j], [1 - 1j, 1 + 1j, 3]])
row("complex, regular", np.allclose(h @ sl.solve(h, [1, 2, 3]), [1, 2, 3]) and abs(sl.det(h) - 1) < 1e-14)
try:
    L.solve(fault.astype(complex), np.ones(3))
    row("numpy, complex", False)
except NotImplementedError:
    row("numpy, complex", True)

# a determinant whose product overflows before it comes to a pivot of 0
big = np.array([[0, 1e200, 1e200], [1e200, 1, 1], [0, 1e200, 1e200]])
row("det: overflow before a pivot of 0", L.det(big) == 0 and sl.det(big) == 0 and sl.det(big + 0j) == 0 and L.slogdet(big)[1] == -np.inf)

# the same for a regular matrix, whose elimination has a pivot of 0 only by rounding: no 0
s = 2.0 ** 600
big = np.array([[s, 0, 0], [0, 3 * s, s], [0, s, s / 3]])
row("det: overflow before a pivot of 0, regular", exact_det(fractions(big)) != 0 and sl.det(big) != 0 and sl.det(big + 0j) != 0)

# positive semidefinite, also in place
g = np.array([[1.0, 2, 3], [4, 5, 6]])
g = g.T @ g
row("semidefinite", refused(sl.solve, g, np.ones(3)) and refused(sl.solve, g, np.ones(3), assume_a="sym"))
row("semidefinite in place", refused(sl.solve, np.array(g, order="F"), np.ones(3), overwrite_a=True))

# regular, whatever the condition number: today's answer
for n in (5, 12, 13, 20):
    a = np.array([[1.0 / (i + j + 1) for j in range(n)] for i in range(n)])
    row("Hilbert's matrices", exact_det(fractions(a)) != 0 and same(L.solve, old_solve, a, np.ones(n)) and same(L.inv, old_inv, a)
        and same(L.det, old_det, a))
row("tiny determinant", np.allclose(L.solve(np.eye(3) * 1e-300, np.ones(3)) / 1e300, 1) and L.det(np.eye(2) * 1e-100) != 0)
a = np.array([[1e-310, 1e-10, 0], [1, 1e300, 1], [1, 1, 2]])
row("a multiplier below the normal numbers", exact_det(fractions(a)) != 0 and same(L.solve, old_solve, a, np.ones(3)))
row("tiny row", same(L.inv, old_inv, np.array([[1e-320, 0], [3.0, 1.0]])))

# a pivot of exactly 0 for a regular matrix (its determinant is 1/281474976710656): refused, as before and as in NumPy
z = np.array([[-3, -5, 4], [1, -4, 0], [-1.9999999999999998, -9, 4]])
row("a pivot of 0", exact_det(fractions(z)) == Fraction(1, 281474976710656) and refused(L.solve, z, np.ones(3)) and refused(L.inv, z)
    and same(L.det, old_det, z))

# an Inf or NaN isn't asked
for x in (np.inf, -np.inf, np.nan):
    a = fault.astype(float)
    a[0, 1] = x
    row("Inf and NaN", same(L.solve, old_solve, a, np.ones(3)) and same(L.inv, old_inv, a) and same(L.det, old_det, a))
a = fault.astype(float)
row("Inf in b", refused(L.solve, a, [np.inf, 1, 1]))

# small and odd input
row("0 x 0 and 1 x 1", L.det(np.empty((0, 0))) == 1 and L.solve([[4]], [8]).tolist() == [2] and refused(L.inv, [[0]]) and L.det([[0.0]]) == 0)
row("bool", refused(L.inv, np.array([[True, True], [True, True]])) and L.det(np.array([[True, False], [True, True]])) == 1)
# (0.1, 0.2, 0.3 as float32: the stored numbers are asked, here twice a row that isn't twice the other in float64)
t = np.array([[0.1, 0.2, 0.3], [0.2, 0.4, 0.6], [1, 5, 2]])
for m in (t, t.astype(np.float32)):
    row("the stored numbers", refused(L.solve, m, np.ones(3)) == (exact_det(fractions(m)) == 0 or refused(old_solve, m, np.ones(3))))

# rows and columns of very different sizes
for e in (200, 400, 900):
    d = np.array([1.0, 2.0 ** -e, 2.0 ** (e // 2)])
    numpy_singular("graded", fault * d[:, None])
    numpy_singular("graded", fault * d)
    a = (fault + np.diag([0, 0, 1])) * d[:, None]
    row("graded, regular", same(L.solve, old_solve, a, np.ones(3)) and same(L.inv, old_inv, a))
# a triangle without a small pivot, regular and with a relation between its rows as nearly as doubles have one
n = 40
a = np.array([[0.75 ** i * (1.0 if i == j else -0.65 if j > i else 0.0) for j in range(n)] for i in range(n)])
row("triangle", same(L.solve, old_solve, a, np.ones(n)))

# past the sizes where the blocked elimination takes over
for n in (40, 100, 300):
    a = np.array([[float(random.randint(-9, 9)) for _ in range(n)] for _ in range(n)])
    a[n // 2] = a[1] + a[n - 1]
    row("%d rows" % n, refused(L.solve, a, np.ones(n)) and L.det(a) == 0 and refused(sl.solve, a, np.ones(n)))
    if n < 300:
        row("%d rows, more" % n, refused(L.inv, a) and L.slogdet(a)[1] == -np.inf and sl.det(a) == 0)
    a[n // 2, 0] += 1
    row("%d rows, regular" % n, same(L.solve, old_solve, a, np.ones(n)) and same(L.det, old_det, a))
    a[n // 2, 0] += 2.0 ** -40 - 1
    row("%d rows, nearly singular" % n, same(L.solve, old_solve, a, np.ones(n)) and same(L.det, old_det, a))

# every function on both sides of 256 rows, where NumPy's go to engine/nd (SciPy's solve does at every size): a singular matrix is refused;
# one that isn't near one gets the elimination's answer, tested but never decided exactly
functions = {
    "solve": lambda a: L.solve(a, np.ones(len(a))), "inv": L.inv, "det": L.det, "slogdet": lambda a: L.slogdet(a)[1],
    "scipy solve": lambda a: sl.solve(a, np.ones(len(a))), "scipy inv": sl.inv, "scipy det": sl.det}
for n in (2, 255, 256, 300):
    a = np.array([[float(random.randint(-9, 9)) for _ in range(n)] for _ in range(n)])
    regular = a + np.diag([99.0 * n] * n)
    a[n // 2] = a[0] + a[n - 1] if n > 2 else 49 * a[0]
    if n == 2:
        a = np.array([[1.0, 1], [49, 49]])
    for name, f in functions.items():
        ok = refused(f, a) if name.endswith(("solve", "inv")) else f(a) == (-np.inf if name == "slogdet" else 0)
        row("%d rows, singular: %s" % (n, name), ok)
        tested, exactly = _nplinalg._singular_asked()
        f(regular)
        now = _nplinalg._singular_asked()
        row("%d rows, well-conditioned: %s" % (n, name), now[0] == tested + 1 and now[1] == exactly)
    # (SciPy would take a symmetric one for positive definite)
    g = a @ a.T
    row("%d rows, semidefinite: scipy solve" % n, refused(functions["scipy solve"], g))
    row("%d rows, well-conditioned: same" % n, same(L.solve, old_solve, regular, np.ones(n)) and same(L.inv, old_inv, regular)
        and same(L.det, old_det, regular))

# polyfit with too few different points: the coefficients come with the warning; their covariance is an inverse
with warnings.catch_warnings(record=True) as seen:
    warnings.simplefilter("always")
    c = np.polyfit([-2, 6, 6], [0, 1, 2], 2)
    row("polyfit", np.allclose(np.polyval(c, [-2, 6]), [0, 1.5]) and [w.category for w in seen] == [np.exceptions.RankWarning])
row("polyfit, cov", refused(np.polyfit, [1, 1], [0, 1], 1, cov="unscaled"))
c, k = np.polyfit([-2, 6, 6], [0, 1, 2], 2, cov="unscaled")
row("polyfit, cov of a matrix that rounding made regular", np.allclose(np.polyval(c, [-2, 6]), [0, 1.5]) and k.shape == (3, 3))

for name, (good, bad) in count.items():
    if bad:
        print("wrong: %s (%d of %d)" % (name, bad, good + bad))
print("%d rows" % len(count))
