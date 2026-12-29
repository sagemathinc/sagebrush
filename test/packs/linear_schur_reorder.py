# scipy.linalg.schur(sort=...) and scipy.linalg.lapack's ?trsen over the kernels of engine/algo-linear-schur-reorder, against
# SciPy 1.18.1, whose output is linear_schur_reorder.expected.  What SciPy hasn't, or does otherwise on purpose, is in the
# last part: there the program itself says what it must be.  (LAPACK's own line on a bad argument, which SciPy's library
# prints, isn't in it.)
import numpy as np
from scipy import linalg as la
from scipy.linalg import lapack

EPS = 2.0**-52
r = np.random.default_rng(7)


def good(a, t, q):
    """q t q* = a, q unitary, t a Schur form in standard form"""
    n, eps = len(a), np.finfo(t.dtype).eps
    sub = np.diag(t, -1)
    at = np.flatnonzero(sub)
    return bool(la.norm(q @ t @ q.conj().T - a) <= 50 * n * eps * la.norm(a) and la.norm(q.conj().T @ q - np.eye(n)) <= 50 * n * eps
                and not np.tril(t, -2).any() and not (sub[1:] * sub[:-1]).any()
                and (t.dtype.kind == "c" and not at.size or t.dtype.kind != "c" and all(t[i, i] == t[i + 1, i + 1] and t[i, i + 1] * sub[i] < 0 for i in at)))


def leads(t, m, f):
    w = la.eigvals(t[:m, :m]), la.eigvals(t[m:, m:])
    return bool(all(f(z) for z in w[0]) and not any(f(z) for z in w[1]))


# (first: a few single eigenvalues are exchanged without the kernel until it is loaded, but not where a difference overflows)
print("huge", la.schur(np.array([[1, .5], [0, -1]]) * 1e308, sort="lhp")[2])
SORTS = {"lhp": lambda z: z.real < 0, "rhp": lambda z: z.real >= 0, "iuc": lambda z: abs(z) <= 1, "ouc": lambda z: abs(z) > 1}
for n, kind in ((1, "d"), (2, "d"), (4, "d"), (7, "z"), (9, "s"), (12, "sym"), (12, "list"), (70, "d")):
    a = r.normal(size=(n, n)) / n**.5 * 1.7
    a = a + 1j * r.normal(size=(n, n)) / n**.5 if kind == "z" else a.astype(np.float32) if kind == "s" else a + a.T if kind == "sym" else a
    for sort in SORTS if n < 70 else ("lhp",):
        t, q, m = la.schur(a.tolist() if kind == "list" else a, sort=sort)
        print(n, kind, sort, m, type(m).__name__, t.dtype, q.dtype, t.flags.f_contiguous, q.flags.f_contiguous, good(a, t, q), leads(t, m, SORTS[sort]))
a = np.array([[1., 2, 0], [-3, 1, 1], [0, 0, -2]])
# (a pair is selected if one of the two is; a function of two arguments, or of one)
print("half a pair", la.schur(a, sort=lambda x, y: y > 0)[2], la.schur(a, sort=lambda x: x > 0)[2], la.schur(a, "complex", sort=lambda z: z.imag > 0)[2])
print("nothing", la.schur(a, sort=lambda x, y: False)[2], "empty", la.schur(np.empty((0, 0)), sort="lhp")[2])


class Fickle:  # another answer once the form is reordered: what rounding does to an eigenvalue at the border
    calls = 0

    def __call__(self, x, y):
        self.calls += 1
        return x < 0 if self.calls <= 2 else x > 0


def said(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__ + ": " + str(e)


def fickle(x, y, f=Fickle()):
    return f(x, y)


print(said(lambda: la.schur(np.diag([1., -2]), sort=lambda x, y: fickle(x, y))))
print(said(lambda: la.schur(a, sort="left")))
print(said(lambda: la.schur(a, sort=lambda x, y: 1 / 0)))


def form(n, z):
    t = np.triu(r.normal(size=(n, n)))
    if z:
        return t + 1j * np.triu(r.normal(size=(n, n)))
    for i in range(0, n - 1, 3):
        t[i + 1, i + 1], t[i, i + 1], t[i + 1, i] = t[i, i], 1.25, -.75
    return t


for name, n, job in (("dtrsen", 5, "B"), ("dtrsen", 8, "E"), ("ztrsen", 6, "B"), ("ztrsen", 4, "V"), ("dtrsen", 3, "N"), ("strsen", 6, "B"), ("ctrsen", 5, "B")):
    t, sel = form(n, name[0] in "zc"), [i % 2 for i in range(n)]
    if name[0] in "sc":
        t = t.astype(np.float32 if name[0] == "s" else np.complex64)
    space = getattr(lapack, name + "_lwork")(sel, t, job)
    q0 = np.eye(n)
    out = getattr(lapack, name)(sel, t, q0, job, 1, int(space[0].real), *([space[1]] if name[0] in "ds" else []))
    ts, qs, w, (m, s, sep, info) = out[0], out[1], out[2] + 1j * out[3] if name[0] in "ds" else out[2], out[-4:]
    digits = 2 if name[0] in "sc" else 5
    print(name, job, space, m, [round(float(x), digits) for x in (s, sep)], info, good(t, ts, qs), [type(x).__name__ for x in out[2:]], ts.dtype)
    if name[0] in "dz":
        print("  ", (np.round(w, 5) + 0).tolist())
    if name == "ztrsen":
        print("  ", (np.round(ts, 4) + 0).tolist()[0])
t = form(4, False)
print("too little work space", lapack.dtrsen([0, 0, 1, 1], t, np.eye(4))[-4:], lapack.dtrsen([0, 0, 0, 1], t, np.eye(4), lwork=20)[-1])
q = np.arange(16.).reshape(4, 4)  # (any matrix, which the exchanges multiply)
x = lapack.dtrsen([0, 0, 0, 1], t, q, "N")
print("another q", bool(la.norm(x[1] @ x[0] @ la.inv(lapack.dtrsen([0, 0, 0, 1], t, np.eye(4), "N")[1]) - q @ t) < 1e-10))
print("no q", bool((lapack.dtrsen([0, 0, 0, 1], t, q, "N", wantq=0)[1] == q).all()))
print(said(lambda: lapack.dtrsen([0, 1], t, q)))
print(said(lambda: lapack.dtrsen([0] * 4, t, q, "X")))

# ---------------------------------------------------------------- Sagebrush's own
try:
    import _algos
    import _skltree
    import _matlab
    from _packs import linear_schur_reorder as side
except ImportError:
    print("""a common eigenvalue: sep 0 to rounding True
a swap that can't be made: 1 True 0.0 0.0
no Schur form ValueError: T is not a Schur form (upper triangular; for a real one, with 2-by-2 blocks on the diagonal)
clusters [3.0, 4.0, 2.0, 1.0] True
with and without the kernel True True
MATLAB [-1.0, -3.0, 1.0, 2.0] [2.0, 1.0, -1.0, -3.0] True [1.0, -1.0, 2.0, -3.0]
memory: 12 ran where they were just let start, refused after the start 0""")
    raise SystemExit

t = np.array([[1., 1, 1, 0, 0, 0], [0, 0, -1, 0, -1, -1], [0, 0, 1, -1, 0, 0], [0, 0, 0, -1, 0, -1], [0, 0, 0, 0, -1, 0], [0] * 6])
print("a common eigenvalue: sep 0 to rounding", lapack.dtrsen([1] * 5 + [0], t, np.eye(6), lwork=20, liwork=20)[-2] <= 2 * EPS)
t = np.array([1.579850771307889, -2.0507253020882444e39, 0, 0, 9.028392135812485e-51, 1.579850771307889, 0, 0, -1.3693465440419616e38,
              3.08057160334748e-43, 1.5798507713078893, -1.5511437242927795e-37, 3.1305142864504573e-48, -8.736366477266253e-31,
              1.1936193854974149e26, 1.5798507713078893]).reshape(4, 4).T
x = lapack.dtrsen([0, 0, 1, 1], t, np.eye(4), lwork=20, liwork=20)
print("a swap that can't be made:", x[-1], bool((x[0] == t).all() and (x[1] == np.eye(4)).all()), x[-3], x[-2])
print("no Schur form", said(lambda: lapack.dtrsen([0, 1, 0], np.ones((3, 3)), np.eye(3), "N")))
t = np.diag([1., 2, 3, 4]) + np.triu(np.ones((4, 4)), 1)
ts, u, w, m = side.reorder(t, None, [1, 2, 5, 5], True)
print("clusters", np.diag(ts).tolist(), good(t, ts, u))
# (LAPACK's signs, whether the kernel or, for a few single eigenvalues, the Python loop makes the exchanges)
same = []
for z in (False, True):
    t = form(9, True) if z else np.triu(r.normal(size=(9, 9)))
    keys = [i % 3 == 2 for i in range(9)]
    ts, u, w, m = side.reorder(t, np.eye(9), keys)
    t0, u0 = t.copy(), np.eye(9, dtype=t.dtype)
    la._exchange(t0, u0, keys)
    same.append(bool(abs(ts - t0).max() < 1e-12 and abs(u - u0).max() < 1e-12))
print("with and without the kernel", *same)
M = lambda x: _matlab._unmat(np.array(x, dtype=float))
t = np.array([[1., 2, 3, 4], [0, -1, 5, 6], [0, 0, 2, 7], [0, 0, 0, -3]])
f = lambda key: [_matlab._mat(x) for x in _matlab._B["ordschur"].f(2, M(np.eye(4)), M(t), key)]
(u, a), (v, b) = f(_matlab.Char("lhp")), f(M([[1, 2, 3, 0]]))
print("MATLAB", np.round(np.diag(a), 9).tolist(), np.round(np.diag(f(M([[2, 1, 3, 0]]))[1]), 9).tolist(), good(t, a, u) and good(t, b, v),
      _matlab._mat(_matlab._B["ordeig"].f(1, M(t))).ravel().tolist())

# What a call needs is what its kernel says, or more would be asked for halfway: each runs at the smallest bound that lets it
# start.
late = ran = 0
for k in range(12):
    n, z, kind = (40, 66, 67, 90, 130, 180)[k % 6], k % 4 > 1, k % 3
    t, m = form(n, z), 3 * (n // 6)
    size, keys = n * n * (1 + z), np.arange(n) % 2
    call = [lambda: side.reorder(t, None, keys), lambda: side.reorder(t, np.eye(n), keys, True), lambda: side.condition(t, m)][kind]
    asks = [("schur-reorder", (size, 0, n), (n, z, 0)), ("schur-reorder", (size, size, n), (n, z, 1)), ("schur-reorder-condition", (size,), (n, z, m))][kind]
    low, high = 0, 1 << 28
    while high - low > 65536:
        _skltree._test_bound((low + high) // 2)
        try:
            _algos.room("linear", *asks)
            high = (low + high) // 2
        except MemoryError:
            low = (low + high) // 2
    _skltree._test_bound(high)
    try:
        call()
        ran += 1
    except MemoryError:
        late += 1
    finally:
        _skltree._test_bound(None)
print("memory:", ran, "ran where they were just let start, refused after the start", late)
