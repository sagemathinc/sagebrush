"""numpy.linalg's LU family (solve, inv, det, slogdet) against NumPy (B112):
exact singularity as LAPACK's elimination finds it, Inf and NaN carried
through every term, the float32 result dtype (computed in float64 and cast, as
NumPy does), the floating-point exceptions det and slogdet report, the solve
gufuncs' shapes and errors, input casting errors and SlogdetResult."""
import warnings
import numpy as np

L = np.linalg
nan, inf = np.nan, np.inf


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            if isinstance(r, np.ndarray):
                r = "%s %s %s" % (r.dtype, r.shape, r.tolist())
            elif isinstance(r, tuple):
                r = "%s %r" % (type(r).__name__, [(type(v).__name__, v.tolist() if isinstance(v, np.ndarray) else float(v)) for v in r])
            elif isinstance(r, np.generic):
                r = "%s %r" % (type(r).__name__, float(r))
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(label, "->", r, [(x.category.__name__, str(x.message)) for x in w])


# exact singularity: the audit's matrix (row 3 is row 1 minus row 2), and its inconsistent system
A = [[-1, -1, 0], [-3, 0, 2], [2, -1, -2]]
show("singular solve", lambda: L.solve(A, [0, 0, 1]))
show("singular det", lambda: L.det(A))
show("singular slogdet", lambda: L.slogdet(A))
show("singular inv", lambda: L.inv(A))

# many exactly singular integer matrices (rank deficient by construction), n = 2..4: each is refused or left
# with a determinant at rounding level (at most 1e-12 of Hadamard's bound). Which of the two depends on the last
# pivot's rounding, so on the CPU's BLAS kernels (fused multiply-adds or not): Sagebrush follows OpenBLAS's order
# in plain double arithmetic and gets NumPy's exact verdict on most such matrices (and on the audit's above), but
# the exact verdict is not part of this comparison; test/numpy-b112-lu-known.test.ts lists rows where it differs
# ('singular-verdict differs from OpenBLAS-FMA')
seed = [12345]


def rnd(lo, hi):
    seed[0] = (seed[0] * 1103515245 + 12345) % 2147483648
    return lo + (seed[0] >> 8) % (hi - lo + 1)


verdicts = []
for t in range(600):
    n = rnd(2, 4)
    r = rnd(1, n - 1)
    P = np.array([[rnd(-3, 3) for _ in range(r)] for _ in range(n)], dtype=float)
    Q = np.array([[rnd(-3, 3) for _ in range(n)] for _ in range(r)], dtype=float)
    M = P @ Q
    if t % 3 == 1:
        M = M / 4
    bound = float(np.prod(np.sqrt(np.sum(M * M, axis=1))))
    # (solve: refused with NumPy's message, or a finite vector, no larger than a rounding-level pivot makes it
    # (1e20), with a backward error at rounding level: M @ x - 1 within 1e-12 of |M| |x|; det: at rounding level)
    # (and the same LU's verdict in both: solve refuses exactly where det is 0)
    d = L.det(M)
    try:
        x = L.solve(M, np.ones(n))
        big = float(np.max(np.abs(x))) if x.shape == (n,) and np.all(np.isfinite(x)) else inf
        ok = d != 0 and big <= 1e20 and float(np.max(np.abs(M @ x - 1))) <= 1e-12 * (1 + float(np.max(np.abs(M))) * big * n)
    except L.LinAlgError as e:
        ok = d == 0 and str(e) == "Singular matrix"
    verdicts.append("s" if ok and abs(d) <= 1e-12 * bound else "x")
print("refused or at rounding level", "".join(verdicts))

# nonsingular integer systems: x * det is an integer vector (Cramer), and det rounds to the exact integer
out = []
for t in range(200):
    n = rnd(2, 8)
    M = np.array([[rnd(-4, 4) for _ in range(n)] for _ in range(n)], dtype=float)
    b = np.array([rnd(-5, 5) for _ in range(n)], dtype=float)
    d = L.det(M)
    if abs(d) < 0.5:
        continue
    x = L.solve(M, b)
    out.append("%d:%s" % (round(d), ",".join(str(int(v)) for v in np.rint(x * round(d)))))
print("cramer", len(out), " ".join(out[:60]))

# Inf and NaN through every term (no zero multiplier skipped), with det's invalid and overflow warnings
show("det nan", lambda: L.det([[1, nan], [0, 1]]))
show("det nan 1x1", lambda: L.det([[nan]]))
show("det inf", lambda: L.det([[inf, 1], [1, 1]]))
show("det inf col", lambda: L.det([[inf, 1], [inf, 1]]))
show("det 0 nan", lambda: L.det([[0, nan], [nan, 0]]))
show("det nan diag", lambda: L.det(np.diag([nan, 0.0])))
show("slogdet nan", lambda: L.slogdet([[1, nan], [0, 1]]))
show("slogdet inf", lambda: L.slogdet([[inf]]))
show("solve nan", lambda: L.solve(np.eye(2), [nan, 1]))
show("solve inf", lambda: L.solve(np.eye(2), [inf, 1]))
show("solve inf last", lambda: L.solve(np.eye(3), [1, 1, inf]))
show("solve inf mid", lambda: L.solve(np.eye(3), [1, inf, 1]))
show("solve inf cols", lambda: L.solve(np.eye(3), np.array([[1, 1], [inf, 1], [1, 1]])))
show("solve tri inf", lambda: L.solve([[2, 1], [0, 0.5]], [1, inf]))
show("solve nan A", lambda: L.solve([[1, nan], [0, 1]], [1, 1]))
show("solve inf A", lambda: L.solve([[inf, 1], [1, 1]], [1, 1]))
show("inv nan", lambda: L.inv([[1, nan], [0, 1]]))
show("inv inf", lambda: L.inv([[inf]]))
show("inv inf diag", lambda: L.inv([[1, 0], [0, inf]]))
show("inv inf corner", lambda: L.inv([[0, 1], [1, inf]]))
show("inv tiny", lambda: L.inv([[1e-310]]))
show("solve 40 nan", lambda: L.solve(np.eye(40), np.concatenate([[nan], np.ones(39)]))[-3:])
show("solve 40 inf", lambda: L.solve(np.eye(40), np.concatenate([np.ones(39), [inf]]))[:3])
show("det 40 nan", lambda: L.det(np.eye(40) + np.diag(np.concatenate([[nan], np.zeros(39)]))))
show("solve 300 inf", lambda: L.solve(np.eye(300), np.concatenate([[inf], np.ones(299)]))[-3:])
show("det 300 nan", lambda: L.det(np.eye(300) + np.diag(np.concatenate([np.zeros(299), [nan]]))))
show("det overflow", lambda: L.det(np.diag([1e200, 1e200])))
show("det lu overflow", lambda: L.det([[1e308, 1e308], [-1e308, 1e308]]))
show("det underflow", lambda: L.det(np.diag([1e-200, 1e-200])))
show("slogdet big", lambda: L.slogdet(np.diag([1e200, 1e200])))


def raising(f):
    def g():
        with np.errstate(all="raise"):
            return f()
    return g


def ignoring(f):
    def g():
        with np.errstate(all="ignore"):
            return f()
    return g


show("raise det over", raising(lambda: L.det(np.diag([1e200, 1e200]))))
show("raise det under", raising(lambda: L.det(np.diag([1e-200, 1e-200]))))
show("raise det nan", raising(lambda: L.det([[1, nan], [0, 1]])))
show("raise slogdet nan", raising(lambda: L.slogdet([[nan]])))
show("raise inv tiny", raising(lambda: L.inv([[1e-310]])))
show("raise solve nan", raising(lambda: L.solve(np.eye(2), [nan, 1])))
show("ignore det nan", ignoring(lambda: L.det([[1, nan], [0, 1]])))
show("ignore det f32", ignoring(lambda: L.det(np.diag(np.float32([1e20, 1e20])))))

# result dtypes: float32 only when every input is float32 (computed in float64, then cast, with the cast's warnings)
f32 = np.float32([[1, 2], [3, 4]])
show("det f32", lambda: L.det(f32))
show("det f32 overflow", lambda: L.det(np.diag(np.float32([1e20, 1e20]))))
show("det f32 underflow", lambda: L.det(np.diag(np.float32([1e-30, 1e-30]))))
show("raise det f32 under", raising(lambda: L.det(np.diag(np.float32([1e-30, 1e-30])))))
show("det f32 nan", lambda: L.det(np.float32([[1, nan], [0, 1]])))
show("slogdet f32", lambda: L.slogdet(f32))
show("slogdet f32 big", lambda: L.slogdet(np.diag(np.float32([1e30, 1e30, 1e30]))))
show("inv f32", lambda: L.inv(f32))
show("inv f32 2", lambda: L.inv(np.float32([[2]])))
show("inv f32 overflow", lambda: L.inv(np.float32([[1e-39]])))
show("raise inv f32", raising(lambda: L.inv(np.float32([[1e-40]]))))
show("solve f32 f32", lambda: L.solve(f32, np.float32([1, 2])))
show("solve f32 f64", lambda: L.solve(f32, [1.0, 2.0]))
show("solve i32 f32", lambda: L.solve(np.int32(f32), np.float32([1, 2])))
show("solve f32 overflow", lambda: L.solve(np.float32([[1e-30]]), np.float32([1e30])))
show("det int8", lambda: L.det(np.int8(f32)))
show("det bool", lambda: L.det(np.array([[True]])))
show("det empty f32", lambda: L.det(np.zeros((0, 0), np.float32)))
show("det empty stack f32", lambda: L.det(np.zeros((2, 0, 0), np.float32)))
show("slogdet empty f32", lambda: L.slogdet(np.zeros((0, 0), np.float32)))
show("inv empty f32", lambda: L.inv(np.zeros((0, 0), np.float32)))
show("inv empty stack i", lambda: L.inv(np.zeros((2, 0, 0), np.int64)))
show("det stack f32", lambda: L.det(np.float32([[[2]], [[3]]])))
show("slogdet stack", lambda: L.slogdet(np.array([[[2.0]], [[-3.0]], [[0.0]]])))

# uncastable inputs (float16, bytes and timedelta arrays are outside Sagebrush's numpy itself)
show("inv str", lambda: L.inv([["1"]]))
show("inv object", lambda: L.inv(np.array([[1]], dtype=object)))
show("det object", lambda: L.det(np.array([[1.0]], dtype=object)))
show("slogdet str", lambda: L.slogdet([["1"]]))
show("solve object b", lambda: L.solve([[1.0]], np.array([1], dtype=object)))
show("solve str a", lambda: L.solve([["1"]], [1.0]))
show("solve str 2d", lambda: L.solve([[1.0]], [["1"]]))

# the solve gufuncs: b of one dimension is a vector for each matrix; otherwise a stack of matrices
show("solve 2d a, 3d b", lambda: L.solve([[2]], np.ones((2, 1, 1))))
show("solve empty cols", lambda: L.solve([[[1]]], np.empty((1, 0))))
show("solve empty stack mismatch", lambda: L.solve(np.empty((0, 1, 1)), []))
show("solve scalar b", lambda: L.solve([[[1]]], 1))
show("solve wrong length", lambda: L.solve(np.eye(2), [1, 2, 3]))
show("solve wrong rows", lambda: L.solve(np.eye(2), np.ones((3, 2))))
show("solve wrong rows 2", lambda: L.solve(np.eye(3), np.ones((2, 2))))
show("solve stack vec", lambda: L.solve(np.ones((3, 2, 2)) + np.eye(2), np.ones(2)))
show("solve stack vec wrong", lambda: L.solve(np.ones((2, 2, 2)), np.ones(3)))
show("solve stack mat", lambda: L.solve(np.ones((3, 2, 2)) + np.eye(2), np.ones((2, 2))))
show("solve broadcast", lambda: L.solve(np.ones((4, 1, 2, 2)) + np.eye(2), np.ones((3, 2, 5))).shape)
show("solve broadcast fails", lambda: L.solve(np.ones((3, 2, 2)), np.ones((4, 2, 5))))
show("solve broadcast fails empty", lambda: L.solve(np.ones((2, 2, 2)), np.ones((0, 2, 2))))
show("solve broadcast fails 2", lambda: L.solve(np.zeros((2, 1, 1)), np.empty((0, 1, 3))))
show("solve 1 stack", lambda: L.solve(np.eye(2)[None], np.ones(2)))
show("solve 2d b stack", lambda: L.solve(np.eye(2)[None], np.ones((5, 2))))
show("solve 0x0", lambda: L.solve(np.zeros((0, 0)), np.zeros(0)))
show("solve 0x0 cols", lambda: L.solve(np.zeros((0, 0)), np.zeros((0, 3))))
show("solve empty stack", lambda: L.solve(np.zeros((2, 0, 0)), np.zeros((0,))))
show("solve empty batch", lambda: L.solve(np.zeros((0, 1, 1)), np.empty((0, 1, 3))))
show("solve empty batch b", lambda: L.solve(np.zeros((1, 1)), np.zeros((0, 1, 3))))
show("solve singular no cols", lambda: L.solve(np.zeros((1, 1)), np.empty((1, 0))))
show("solve 1d a", lambda: L.solve([1], [1]))
show("solve nonsquare", lambda: L.solve(np.ones((2, 3)), [1, 2]))
show("inv nonsquare", lambda: L.inv(np.ones((2, 3))))
show("inv 1d", lambda: L.inv([1.0]))
show("det 1d", lambda: L.det([1.0]))
show("solve stack", lambda: L.solve(np.array([[[2.0, 0], [0, 4]], [[1, 1], [0, 1]]]), np.array([[1.0, 2], [3, 4]])))

# result classes
s = L.slogdet([[1.0]])
print("slogdet fields", s._fields, type(s).__name__, s.sign, s.logabsdet, repr(s))
sign, logabsdet = L.slogdet([[-2.0]])
print("slogdet unpack", repr(sign), repr(logabsdet))
print("types", type(L.det([[1.0]])).__name__, type(L.inv([[1.0]])).__name__, type(L.solve([[1.0]], [1.0])).__name__)

# (review follow-ups) an infinite pivot above the small-matrix LU, overflow in the substitutions, the
# factorization's own exceptions, pivots below the safe minimum, a float32 cast just below its smallest normal
A = np.eye(34)
A[0, 0] = A[1, 0] = inf
show("inf pivot 34 det", lambda: L.det(A))
show("inf pivot 34 solve", lambda: L.solve(A, np.ones(34))[:3])
A = np.eye(12)
A[-1, -1] = 1e-307
show("substitution overflow", lambda: L.solve(A, np.concatenate([np.ones(11), [1e308]]))[-3:])
A = np.eye(34)
A[:2, :3] = [[1e308, 1e308, 1e308], [-1e308, 1e308, 1e308]]
show("lu overflow 34", lambda: L.det(A))
for M, mode in [([[inf, 0], [nan, 1]], "invalid"), ([[1e308, 0], [1e-300, 1]], "under"),
                ([[inf, 0, 0], [0, 1e308, 1e308], [0, -1e308, 1e308]], "over")]:
    def det_raise(M=M, mode=mode):
        with np.errstate(**{mode: "raise"}):
            return L.det(M)

    def slogdet_raise(M=M, mode=mode):
        with np.errstate(**{mode: "raise"}):
            return L.slogdet(M)
    show("det raise " + mode, det_raise)
    show("slogdet raise " + mode, slogdet_raise)
show("tiny pivot matrix rhs", lambda: L.solve([[1e-310]], [[1e-310, 0.0]]))
show("tiny pivot vector rhs", lambda: L.solve([[1e-310]], [1e-310]))
show("tiny pivot inv", lambda: L.inv([[1e-310, 0], [0, 1]]))
show("tiny pivot inf", lambda: L.solve([[0, inf], [1e-310, -inf]], [1.0, 1.0]))
show("tiny pivots", lambda: L.solve([[8e-323, -4e-323], [4e-323, 8e-323]], [4e-323, 8e-323]))
show("f32 cast underflow", raising(lambda: L.solve(np.float32([[1, 2.0 ** -24], [0, 1]]), np.float32([2.0 ** -126, 2.0 ** -126]))))
print("slogdet asdict", s._asdict(), s._replace(sign=0), type(s)._make([2.0, 3.0]))

# (second review) a zero U_ii past a skipped tiny pivot: no zero-pivot verdict, so the logs (divide by zero, and
# invalid for -inf + inf); the kernels' results with a tiny pivot recomputed; exceptions in the larger loop; an exact
# subnormal multiplier raises no underflow; malformed named-tuple calls
show("tiny pivot zero diag det", lambda: L.det([[0, 0], [1e-310, inf]]))
show("tiny pivot zero diag slogdet", lambda: L.slogdet([[0, 0], [1e-310, inf]]))
show("tiny pivot zero diag det 2", lambda: L.det([[0, 0], [1e-310, 1]]))
show("tiny pivot zero diag slogdet 2", lambda: L.slogdet([[0, 0], [1e-310, 1.0]]))
A = np.eye(256)
A[:2, :2] = [[0, 0], [1e-310, 1]]
show("tiny pivot 256 solve", lambda: L.solve(A, np.ones(256))[:2])
show("tiny pivot 256 inv", lambda: L.inv(A)[:2, :2])
A = np.eye(34)
A[0, 0], A[1, 0] = 1e308, 1e-300
show("underflow 34 slogdet", raising(lambda: L.slogdet(A)))
show("underflow 34 det", raising(lambda: L.det(A)))
A = np.eye(34)
A[0, 0] = inf
A[1:3, 1:3] = [[1e308, 1e308], [-1e308, 1e308]]
show("overflow 34 det", raising(lambda: L.det(A)))
show("overflow 34 slogdet", raising(lambda: L.slogdet(A)))
show("exact subnormal det", raising(lambda: L.det([[2, 0], [2.0 ** -1022, 1]])))
show("exact subnormal slogdet", raising(lambda: L.slogdet([[2, 0], [2.0 ** -1022, 1]])))
show("make short", lambda: type(s)._make([1]))
show("replace unknown", lambda: s._replace(foo=0))

# (third review) every product and sum of the factorization notes its exceptions (an underflowing product in the
# update, an overflowing one masked by a NaN after it); the pivot's reciprocal only where there are rows below;
# SlogdetResult's constructor and read-only fields as NumPy's named tuple
for n in (2, 33, 34, 256):
    A = np.eye(n)
    A[:2, :2] = [[1, 2.0 ** -600], [2.0 ** -600, 1]]
    show("update underflow det %d" % n, raising(lambda: L.det(A)))
    show("update underflow slogdet %d" % n, raising(lambda: L.slogdet(A)))
for n in (1, 2, 3, 34):
    D = np.diag([1e308] + [1.0] * (n - 1))
    show("reciprocal underflow det %d" % n, raising(lambda: L.det(D)))
    show("reciprocal underflow slogdet %d" % n, raising(lambda: L.slogdet(D)))
    show("reciprocal last det %d" % n, raising(lambda: L.det(D[::-1, ::-1])))
show("masked overflow det", raising(lambda: L.det([[nan, 1e308], [1e308, inf]])))
show("masked overflow slogdet", raising(lambda: L.slogdet([[nan, 1e308], [1e308, inf]])))
show("masked overflow warn", lambda: L.det([[nan, 1e308], [1e308, inf]]))
show("subnormal multiplier", raising(lambda: L.det([[-7, inf], [1e-310, 5e-324]])))


def warning(f):
    def g():
        with np.errstate(all="warn"):
            return f()
    return g


show("subnormal multiplier warn", warning(lambda: L.det([[-7, 1], [1e-310, 5e-324]])))
show("masked overflow all warn", warning(lambda: L.slogdet([[nan, 1e308], [1e308, inf]])))
show("update underflow warn", warning(lambda: L.det([[1, 2.0 ** -600], [2.0 ** -600, 1]])))
show("result one field", lambda: type(s)(1))
show("result three fields", lambda: type(s)(1, 2, 3))
show("result keywords", lambda: type(s)(sign=1, logabsdet=2))
show("result mixed", lambda: type(s)(1, logabsdet=2))
show("result twice", lambda: type(s)(1, sign=2))
show("result unknown keyword", lambda: type(s)(1, 2, foo=3))
show("result no fields", lambda: type(s)())


def assign():
    s.sign = 2


show("result assign", assign)
print("result unchanged", s)

# (fourth review) above the small-matrix LU the multipliers are the entries times the pivot's reciprocal, as
# OpenBLAS's (1e308 * (1 / 1e308) is not 1, so det is not 0), and an exact multiplier from a quotient still raises
# the reciprocal product's underflow; a tiny product that rounds up to the smallest normal float64 underflows (an
# exact one doesn't); copy, pickle and _field_defaults of the named tuple
for n in (34, 256):
    A = np.eye(n)
    A[:2, :2] = [[1e308, 1], [1e308, 1]]
    show("reciprocal multiplier det %d" % n, lambda: L.det(A))
    show("reciprocal multiplier slogdet %d" % n, lambda: L.slogdet(A))
    if n == 256:
        # (at n = 34..255 solve still runs the WebAssembly kernel, which divides by the pivot: backlog)
        show("reciprocal multiplier solve %d" % n, lambda: L.solve(A, np.ones(n))[:2])
    A = np.eye(n)
    A[:2, :2] = [[7, 0], [7 * 2.0 ** -1025, 1]]
    show("multiplier underflow det %d" % n, raising(lambda: L.det(A)))
    show("multiplier underflow slogdet %d" % n, raising(lambda: L.slogdet(A)))
for n in (2, 34):
    for c in ([[1, 1 - 2.0 ** -53], [2.0 ** -1022, 1]], [[1, 1], [2.0 ** -1022, 2]], [[2.0 ** 1022 * (1 + 2.0 ** -52), 1], [1, 1]]):
        A = np.eye(n)
        A[:2, :2] = c
        show("smallest normal det %d %r" % (n, c), raising(lambda: L.det(A)))
        show("smallest normal slogdet %d %r" % (n, c), raising(lambda: L.slogdet(A)))
import copy, pickle  # noqa: E402
show("result copy", lambda: copy.copy(s))
show("result deepcopy", lambda: copy.deepcopy(s))
show("result pickle", lambda: pickle.loads(pickle.dumps(s)))
print("result field defaults", s._field_defaults)

# (fifth review) the larger matrices' loop sums a column's updates before subtracting them, as getf2 (OpenBLAS's
# panels): an exactly singular corner (row 3 the sum of rows 1 and 2) with a tiny last pivot, which sends the matrix
# to the loop, is singular; each result type has its own _field_defaults
for n in (34, 65, 256):
    A = np.eye(n)
    A[:3, :3] = [[-4, -14, 4], [5, -1, 5], [1, -15, 9]]
    A[-1, -1] = 2.0 ** -1023
    show("singular corner det %d" % n, ignoring(lambda: L.det(A)))
    show("singular corner slogdet %d" % n, ignoring(lambda: L.slogdet(A)))
    show("singular corner solve %d" % n, ignoring(lambda: L.solve(A, np.ones(n))[:3]))
    show("singular corner inv %d" % n, ignoring(lambda: L.inv(A)[0, :3]))
q = L.qr([[1.0]])
s2 = L.slogdet([[1.0]])
s2._field_defaults["sign"] = 7
print("field defaults per class", q._field_defaults, type(q)._field_defaults is type(s2)._field_defaults)

# (sixth review) above n = 33, where getf2's grouping of a sum is an Inf or NaN and the sum in column order (getrf's
# matrix products) is finite, the loop takes the latter: 1e308 - 1e308 + 1e308 - 1e308 is 0, below the diagonal and
# above it; a subclass of a result type keeps the _field_defaults it declares, one that declares none its base's
for above in (False, True):
    A = np.eye(34)
    A[30, :4] = 1
    A[:4, 31 if above else 30] = [1e308, -1e308, 1e308, -1e308]
    A[31 if above else 30, 31 if above else 30] = 1e308
    b = np.zeros(34)
    b[30] = 1e308
    show("cancelling updates det %s" % above, lambda: L.det(A))
    show("cancelling updates slogdet %s" % above, lambda: L.slogdet(A))
    show("cancelling updates solve %s" % above, lambda: L.solve(A, b)[29:32])
    show("cancelling updates inv %s" % above, lambda: L.inv(A)[30, 29:32])
class Custom(type(s2)):
    _field_defaults = {"sign": 0}
class Plain(type(s2)):
    pass
print("subclass field defaults", Custom._field_defaults, Plain._field_defaults is type(s2)._field_defaults)

# (seventh review) the cancelling updates across two of getf2's 4-column groups: the column-order sum of the whole row
A = np.eye(34)
A[30, 30], A[30, 13:18], A[13:18, 30] = 0, 1, [1e308, -1e308, 1e308, -1e308, 1]
b = np.zeros(34)
b[30] = -1
show("cancelling updates across groups", lambda: (L.det(A), L.slogdet(A)[1], L.solve(A, b)[30], L.inv(A)[30, 30]))
