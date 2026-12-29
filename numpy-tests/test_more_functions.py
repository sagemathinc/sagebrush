# The functions of lib/numpy/_more.py: windows, i0, unwrap, extract, compress, place and putmask, packbits and unpackbits,
# binary_repr and base_repr, histogram2d and histogramdd, and small questions; compared with NumPy by numpy-tests/run.py.
import warnings
import numpy as np

warnings.simplefilter("ignore")
A = np.array


def show(tag, f):
    try:
        r = f()
        r = "%s %s %s" % (type(r).__name__, getattr(r, "dtype", ""), repr(r))
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(tag, "->", r.replace("\n", " "))


def bits(f):
    # (every bit of the result)
    r = np.asarray(f())
    return r.dtype.str, r.shape, r.tobytes().hex()


# ---- windows, i0, unwrap
for w in (np.hanning, np.hamming, np.blackman, np.bartlett):
    for M in (-1, 0, 1, 2, 3, 5, 12, 51, 3.0, 4.5, np.int8(6), A(7), True, [4], None, float("nan")):
        show("%s %r" % (w.__name__, M), lambda: w(M))
    show("%s bits" % w.__name__, lambda: bits(lambda: w(40)))
for M, beta in ((-1, 2), (0, 2), (1, 5), (2, 0), (12, 14), (9, 8.6), (5, 700), (4.5, 1), (12, -3), (3, [1, 2])):
    show("kaiser %r %r" % (M, beta), lambda: np.kaiser(M, beta))
rng = np.random.default_rng(3)
for x in (0, 1.5, -8, 8.5, [0.0, 1 + 0j], [0, 1, 2, 20], [[-3, 30], [700, 720]], True, [], float("inf"), float("nan"), "a"):
    show("i0 %r" % (x,), lambda: np.i0(x))
show("i0 of float32", lambda: np.i0(np.float32([1, 9])).round(3))
show("i0 bits", lambda: bits(lambda: np.i0(rng.uniform(-40, 40, 300))))
for p, kw in (([0, 3.2, 6.4, -1, 2], {}), ([0, 1, 2, -1, 0], {"period": 4}), ([2, 3, 4, 5, 2, 3, 4, 5], {"period": 4}), ([0, np.pi, 0, -np.pi], {}),
              (np.arange(24).reshape(4, 6) * 2.5 % 6, {"axis": 0}), (np.arange(24).reshape(4, 6) * 2.5 % 6, {}), ([0, 5, 1], {"discont": 5}),
              (np.uint8([250, 3, 9]), {"period": 256}), ([1], {}), ([], {}), (3, {}), ([0, 7, 0], {"period": 7}), (np.float32([0, 6, 1]), {}),
              ([1 + 2j, 3], {}), ([True, False], {}), ([0, 1, 5], {"axis": 1})):
    show("unwrap %r %r" % (np.asarray(p).tolist(), kw), lambda: np.unwrap(p, **kw))

# ---- by a mask
B = np.arange(12).reshape(3, 4)
for c, a in ((B % 3 == 0, B), ([1, 0, 1], [5, 6, 7]), ([], B), ([1, 0, 1], B), (True, 5), ([[1, 0], [0, 1]], [[1, 2], [3, 4]]), ([1], []), ([0] * 13 + [1], B),
             ([1, 0], ["a", "b"]), ([1, 0], A([1, None], object)), (["", "x"], [1, 2]), ([0.5, 0], [1, 2])):
    show("extract %r" % (c,), lambda: np.extract(c, a))
for c in ([1, 0, 1], [True], [0, 0, 0, 0], [0, 0, 0, 1], [1] * 5, [[1, 0], [0, 1]], 1, [], [0.5, 0, 2], ["", "a"], [0] * 12 + [1]):
    for ax in (None, 0, 1, -1, 2, (0,), 1.0):
        show("compress %r %r" % (c, ax), lambda: np.compress(c, B, ax))
        show("compress %r %r, method" % (c, ax), lambda: B.compress(c, axis=ax))
o = np.zeros((2, 4), int)
show("compress out", lambda: (np.compress([1, 0, 1], B, 0, o) is o, o))
show("compress out, wrong", lambda: np.compress([1, 0], B, 0, o))
show("compress of a list", lambda: np.compress([0, 1], [[1, 2], [3, 4]], axis=1))
show("compress of a number", lambda: np.compress([1], 5))
for f in (np.place, np.putmask):
    for a in (np.arange(6), np.arange(6).reshape(2, 3), np.arange(6).reshape(2, 3).T, np.arange(12)[::2], np.zeros(6, "f4"), np.zeros(6, bool), A(list("abcdef")),
              np.arange(6).astype(object), A(5), [1, 2], 5):
        for m in ("a", [1, 0, 1, 0, 1, 1], [1, 0], False):
            for v in ([44, 55], 7, [], 2.5, [1.5], A([1.5]), A([3], "i4"), "x", A([1, 2, 3, 4, 5, 6, 7])):
                def run():
                    c = a.copy() if isinstance(a, np.ndarray) else a
                    if isinstance(a, np.ndarray) and a.strides and not a.flags.c_contiguous:
                        c = np.zeros((2,) + a.shape, a.dtype)
                        c[0] = a
                        c = c[0] if a.ndim == 2 else c[0]
                    mask = m
                    if m == "a":
                        mask = np.arange(np.size(a)).reshape(np.shape(a)) % 2 == 0
                    return f(c, mask, v), c
                show("%s %r %r %r" % (f.__name__, a, m, v), run)
x = np.arange(6)
show("putmask of a part of itself", lambda: (np.putmask(x[1:], [True] * 5, x[:-1]), x))
x.flags.writeable = False
show("putmask, read-only", lambda: np.putmask(x, x > 2, 0))

# ---- bits
for a in ([1, 0, 1], [[1, 0, 1], [0, 1, 0]], np.arange(20), np.ones((2, 9, 2), bool), [], 1, True, [1.5], ["a"], np.zeros((0, 3), int), np.arange(18).reshape(2, 9).T):
    for ax in (None, 0, 1, -1, 5, 1.0):
        for order in ("big", "little"):
            show("packbits %r %r %s" % (np.asarray(a).tolist(), ax, order), lambda: np.packbits(a, axis=ax, bitorder=order))
u = np.uint8([[2, 7], [23, 200]])
for a in (u, u.T, u[0], np.uint8(9), np.uint8([]), np.zeros((0, 2), "u1")):
    for ax in (None, 0, 1, -1, 3):
        # (more bits than an empty array has are uninitialized memory in NumPy, zeros here)
        for n in (None, 0, 3, 8, 11, 40, -1, -8, -100) if a.size else (None, 0, -1):
            show("unpackbits %r %r %r" % (a.tolist(), ax, n), lambda: np.unpackbits(a, axis=ax, count=n))
        show("unpackbits %r %r little" % (a.tolist(), ax), lambda: np.unpackbits(a, axis=ax, bitorder="little"))
for f in (lambda: np.packbits([1], bitorder="x"), lambda: np.packbits([1], bitorder=1), lambda: np.unpackbits([1]), lambda: np.unpackbits(u, count=1.5),
          lambda: np.packbits([1], None, "little"), lambda: np.packbits(a=[1]), lambda: np.unpackbits(u, bitorder="b")):
    show("bits", f)
for n in (0, 1, 3, -3, 10, -10, 127, -128, 255, -129, 2**70, -2**70, True, np.int8(-5), np.uint8(200), 3.0, "3"):
    for w in (None, 0, 1, 3, 4, 8, 9, 80):
        show("binary_repr %r %r" % (n, w), lambda: np.binary_repr(n, w))
for n in (0, 5, -5, 255, 2**70, 6.7, np.int8(-128), True):
    for b in (2, 5, 16, 36, 1, 37):
        for p in (0, 3):
            show("base_repr %r %r %r" % (n, b, p), lambda: np.base_repr(n, b, p))
show("shifts", lambda: (np.bitwise_left_shift is np.left_shift, np.bitwise_right_shift is np.right_shift, np.bitwise_left_shift([1, 2], 3)))

# ---- histograms
x, y = rng.standard_normal(200), rng.standard_normal(200)
for kw in ({}, {"bins": 4}, {"bins": [3, 5]}, {"bins": [[-1, 0, 1], [-2, 0.5, 1, 3]]}, {"bins": [-1, 0, 0.5, 2]}, {"bins": [3, [-1, 0, 1]]},
           {"bins": 3, "range": [[-1, 1], [0, 2]]}, {"bins": 3, "density": True}, {"bins": 3, "weights": x}, {"bins": 3, "weights": np.arange(200)},
           {"bins": 0}, {"bins": 2.5}, {"bins": [[1, 0], [0, 1]]}, {"bins": 3, "range": [[1, -1], [0, 2]]}, {"bins": 3, "range": [[0, np.inf], [0, 2]]},
           {"bins": [2, 3, 4]}, {"bins": 3, "weights": [1, 2]}, {"bins": 3, "weights": x * 1j}, {"bins": 3, "range": [None, [0, 2]]}, {"bins": [[[1]], 2]}):
    show("histogram2d %r" % (sorted(kw),), lambda: np.histogram2d(x, y, **kw))
show("histogram2d of two lengths", lambda: np.histogram2d(x, y[:5]))
show("histogram2d of integers", lambda: np.histogram2d([1, 2, 2, 5], [0, 1, 1, 9], bins=2))
show("histogram2d of nothing", lambda: np.histogram2d([], [], bins=2))
show("histogram2d with NaN", lambda: np.histogram2d([1, np.nan], [0, 1], bins=2))
S = rng.integers(0, 5, (60, 3))
for s, kw in ((S, {"bins": 2}), (S, {"bins": (2, 3, 4)}), (S * 0.5, {"bins": 2, "density": True}), (S, {"bins": 2, "range": [None, (0, 3), (1, 2)]}),
              ([S[:, 0], S[:, 1]], {"bins": 3}), (S[:, 0], {"bins": 3}), (S, {"bins": (2, 3)}), (S, {"bins": 2, "range": [(0, 1)]}),
              (S, {"bins": [[0, 2, 4], [0, 1, 5], 2]}), (S, {"bins": 2, "weights": np.arange(60.0)}), (S[:0], {"bins": 2}), (S, {"bins": "auto"})):
    show("histogramdd %r %r" % (np.shape(s), kw.get("bins")), lambda: np.histogramdd(s, **kw))

# ---- arrays
for a, b in (([1, 2, 3], [2, 3, 5]), ([1, 1, 2], [3, 3]), ([[1, 2], [3, 4]], [4, 9]), ([], []), ([], [1]), ([1.5], [1]), (["a", "b"], ["b", "c"]), ([np.nan], [np.nan]), (3, 4), ([1], ["a"])):
    show("setxor1d %r %r" % (a, b), lambda: np.setxor1d(a, b))
show("setxor1d, unique", lambda: np.setxor1d([1, 1, 2], [2, 3], assume_unique=True))
for a in ([0, 0, 1, 2, 0, 3, 0], (0, 1, 0), A([0, 0.0, 1, 0]), [0, 0], [], A([[0, 0, 0], [0, 1, 0], [0, 0, 0]]), ["", "a", ""], A([None, 0, 1, 0, None], object), 5, A(0), np.zeros((2, 2)),
          [[0, 1], [0, 0]], "a"):
    for t in ("fb", "f", "b", "B", "x"):
        show("trim_zeros %r %s" % (a, t), lambda: np.trim_zeros(a, t))
    for ax in (0, 1, -1, (0, 1), (), (0, 0)):
        show("trim_zeros %r axis %r" % (a, ax), lambda: np.trim_zeros(a, axis=ax))
C = np.arange(24).reshape(2, 3, 4)
for ax in (0, 1, 2, -1, 3):
    for st in (0, 1, 2, 3, -1, 4, -4):
        show("rollaxis %d %d" % (ax, st), lambda: (lambda r: (r.shape, r.base is C.base, r.ravel().tolist()))(np.rollaxis(C, ax, st)))
for a in (C, B, [1, 2], 3, [[1, 2]]):
    show("matrix_transpose %r" % (np.shape(a),), lambda: np.matrix_transpose(a))
for ax in (0, 1, -1, 3):
    show("unstack %d" % ax, lambda: np.unstack(C, axis=ax))
show("unstack of a number", lambda: np.unstack(A(3)))
show("permute_dims", lambda: (np.permute_dims is np.transpose, np.permute_dims(C, (2, 0, 1)).shape))
for v in ([1, 2], [[1, 2], [3, 4]], 5, [], ["a", "bc"], [1.5j], [None], (1, 2)):
    for k in (0, 1, -2):
        show("diagflat %r %d" % (v, k), lambda: np.diagflat(v, k))
for f in (np.sum, np.max, np.mean, lambda a, ax: a.sum(ax, keepdims=True), lambda a, ax: a.sum()):
    for ax in (0, [0, 2], (1,), -1, [0, 0], 5):
        show("apply_over_axes %r" % (ax,), lambda: np.apply_over_axes(f, C, ax))
for f in (np.triu, np.tril, lambda m, k: m * k, lambda m, k: m[:, :1]):
    for k in (0, 1, -1):
        show("mask_indices %d" % k, lambda: np.mask_indices(3, f, k))
for a in ([1, 2], [1, np.nan], [np.inf], ["a"], [1 + 1j], [complex(np.nan, 0)], A([np.nan], object), 5):
    show("asarray_chkfinite %r" % (a,), lambda: np.asarray_chkfinite(a))
show("asarray_chkfinite of a type", lambda: np.asarray_chkfinite([1, 2], float, order="F"))
show("astype", lambda: (np.astype(B, "f4"), np.astype(B, B.dtype, copy=False) is B, np.astype(np.float64(2.5), int)))
for f in (lambda: np.astype([1], int), lambda: np.astype(B, int, device="gpu"), lambda: np.astype(B, int, device="cpu").sum(), lambda: np.astype(1.5, int), lambda: np.astype("1", int)):
    show("astype", f)
F = np.asfortranarray(B)
for a in (B, F, [[1, 2], [3, 4]], B.T, np.broadcast_to(1, (2, 2))):
    for r in (None, "C", "F", ["F", "W"], ["C", "O", "A"], "E", ["C", "F"], ["X"], ["writeable"], [], "fortran"):
        show("require %r" % (r,), lambda: (lambda q: (q is a, q.dtype.str, q.flags.c_contiguous, q.flags.f_contiguous, q.flags.writeable, q.tolist()))(np.require(a, None, r)))
show("require a type", lambda: np.require(B, "f4", "F").flags.f_contiguous)

# ---- questions
for x in (3, 1 + 0j, 1j, [1 + 1j, 1, 4.5, 2j], [1, 2], ["a"], True, [], A([1j, 2], object), None, [[1j]], np.complex64(2)):
    show("iscomplex %r" % (x,), lambda: np.iscomplex(x))
    show("isreal %r" % (x,), lambda: np.isreal(x))
for a in (B, F, C.T, np.arange(3), A(3), [1]):
    show("isfortran", lambda: np.isfortran(a))
for a, b in ((B, B), (B, B[1:]), (B[:1], B[2:]), (B[:, ::2], B[:, 1::2]), (B, B.copy()), (B, [1]), (B.T, B[::-1]), (B[:0], B)):
    show("may_share_memory", lambda: np.may_share_memory(a, b))
for w in (A(["a", "b", "c", "d"]), A([1, None, "x", 2.5], object)):
    for a, b in ((w, w), (w, w[1:]), (w[:2], w[2:]), (w[::-1], w), (w, w.copy()), (w, B), (B, w), (w.reshape(2, 2).T, w[3:]), (w[:0], w)):
        show("may_share_memory %s" % w.dtype.kind, lambda: np.may_share_memory(a, b))
for v in (0, 10, 255, 256, 70000, 2**33, 2**63, 2**64, -1, -128, -129, -40000, -2**40, 65000.0, 1e5, 3.3e38, 3.5e38, 1e50, True, "a", "", None, 1j, 1e50j, complex(1, 1e39),
          np.int64(5), np.uint8(3), np.arange(4), np.arange(4, dtype="f8"), [1, 2], np.float32(1e30), np.complex64(1)):
    show("min_scalar_type %r" % (v,), lambda: repr(np.min_scalar_type(v)))
for c in ("S1", "?", "b", "l", "q", "f", "d", "D", "U", "O", "V", "x", 1):
    show("typename %r" % (c,), lambda: np.typename(c))

# ---- matrices
M = np.matrix([[1, 0], [0, 4]])
for f in (lambda: np.extract(M > 0, M), lambda: np.compress([1, 0], M, 0), lambda: M.compress([1, 0], 1), lambda: np.diagflat(M), lambda: np.iscomplex(M), lambda: np.isreal(M),
          lambda: np.unwrap(M), lambda: np.matrix_transpose(M), lambda: np.rollaxis(M, 1), lambda: np.asarray_chkfinite(M), lambda: np.packbits(M), lambda: np.require(M, None, "F"),
          lambda: np.require(M, None, "E"), lambda: np.trim_zeros(M), lambda: np.astype(M, float), lambda: np.apply_over_axes(np.sum, M, 0), lambda: np.setxor1d(M, M), lambda: np.isfortran(M),
          lambda: np.unstack(M), lambda: (np.place(M, M > 1, 9), M), lambda: (np.putmask(M, M == 0, 3), M), lambda: np.histogramdd(M, 2)):
    show("matrix", f)

# ---- place and putmask: values that lie in the array itself, values that aren't arrays; what is refused changes nothing
for f in (np.place, np.putmask):
    for s, t in ((slice(1, None), slice(None, -1)), (slice(None, -1), slice(1, None)), (slice(1, 5), slice(0, 2)), (slice(None, None, -1), slice(None))):
        for m in ([1] * 9, [1, 0, 1, 1, 0, 1, 1, 0, 1]):
            x = np.arange(9.0)
            m = m[:len(x[s])]
            show("%s overlapping %r %r" % (f.__name__, s, t), lambda: (f(x[s], m, x[t]), x))
    for T in (lambda x: (x, x.T), lambda x: (x.T, x), lambda x: (x, x), lambda x: (x, x[1:])):
        x = np.arange(12).reshape(3, 4)
        a, v = T(x)
        show("%s two dimensions" % f.__name__, lambda: (f(a, a > 3, v), x))
    for dt in (np.complex64, np.float32, np.float64, np.int8, np.uint8, np.int64, np.bool_, "U3", object):
        for v in (1j, 1, 1.5, range(2), None, "7", "x", [1, None], [], 300, 2**70, -1, [1j, 2], np.arange(2), np.float64(2.5), [[1, 2], [3, 4]], True,
                  b"q", 1e300, [1, [2]], np.array(3j), np.array([2.5, 3]), "nan", np.array(["1", "2"]), np.array([1, 2], object)):
            a = np.zeros(4, dt)
            show("%s %s %r" % (f.__name__, np.dtype(dt), v), lambda: f(a, [1, 0, 1, 1], v))
            show("  left", lambda: a)
a = np.arange(3)
for f in (lambda: np.putmask(a=a, mask=[1, 0, 1], values=9), lambda: np.putmask(a, mask=[1, 0, 1], values=7), lambda: np.putmask(a, [1, 0, 1]), lambda: np.putmask(a, 1, 2, 3)):
    show("putmask's arguments", f)
    show("  left", lambda: a)

# ---- bits: the memory order of the result, which owns its memory; axes, counts and orders that are refused
for shape in ((9, 2), (2, 9), (3, 4, 5), (16,), (1, 3)):
    for o in "CF":
        a = (np.arange(int(np.prod(shape))).reshape(shape) % 3 == 0).astype("u1").copy(o)
        for ax in (None,) + tuple(range(-1, len(shape))):
            for g in (np.packbits, np.unpackbits):
                for b in (a, a[::-1], a.T):
                    show("%s %r %s %r" % (g.__name__, shape, o, ax), lambda: (lambda r: (r, r.strides, r.flags.owndata))(g(b, axis=ax)))
for ax in (False, True, np.True_, 0, -1, 1, 1.0, np.int64(0), "a", [0], 2**70):
    for f in (lambda: np.compress([1], [3], axis=ax), lambda: np.packbits([1], axis=ax), lambda: np.unpackbits(np.uint8([1]), axis=ax), lambda: np.unpackbits(np.uint8([1]), count=ax)):
        show("an axis or a count %r" % (ax,), f)
for bo in ("big", "little", "l", "b", "x", "", 1, None, b"big", "Big", "bigger"):
    show("bitorder %r" % (bo,), lambda: np.packbits([1, 0, 0], bitorder=bo))
    show("bitorder %r" % (bo,), lambda: np.unpackbits(np.uint8([1]), bitorder=bo))

# ---- questions once more
for v in (complex(np.inf, 1), complex(1, np.inf), complex(np.nan, 1), complex(1, np.nan), np.complex64(3.401e38), np.complex64(complex(np.inf, 1)), 3.401e38 + 0j, 3.4e38 + 0j, 3.39e38 + 0j, 1e300j,
          np.float32(3.401e38), 2**53 + 1, 2**64 - 1, -2**53 - 1, -2**63, -2**63 - 1):
    show("min_scalar_type %r" % (v,), lambda: repr(np.min_scalar_type(v)))
for v in (A(1j, object), A(1, object), A(None, object), A("a", object), A([[1j]], object), A(1j), A(0j)):
    show("isreal %r" % (v,), lambda: np.isreal(v))
a, S, O = np.arange(24), A(["a", "b", "c", "d"]), A([1, None, "x", 2.5], object)
two = a[:6].reshape(2, 3)
for x, y in ((a[::2], a[1::2]), (a, a), (a[:3], a[3:]), (a[:4], a[3:]), (S, S), (S[:1], S[1:]), (S[::2], S[1::2]), (O, O), (O[::2], O[1::2]), (O[::3], O[::-1]), (S, O), (a, [1]), (1, 1), (a[:0], a),
             (two[:, :1], two[:, 1:2]), (two[:, :2], two[:, 1:]), (a.reshape(4, 6)[:, ::3], a.reshape(4, 6)[:, 1::3]), (a.reshape(2, 3, 4)[:, ::2, ::-2], a.reshape(2, 3, 4)[:, 1:, 1]),
             (a[::5], a[1::3]), (a[::6], a[1::9])):
    for w in ((), (None,), (0,), (-1,), (1,), (1.0,), ("a",), (True,), (False,), (10**30,), (np.int64(0),)):
        show("may_share_memory %r" % (w,), lambda: np.may_share_memory(x, y, *w))
        show("shares_memory %r" % (w,), lambda: np.shares_memory(x, y, *w))
for w in (np.hamming, np.hanning, np.bartlett, np.blackman):
    for m in (0j, 1 + 0j, 0, 1, 3):
        show("%s %r" % (w.__name__, m), lambda: w(m))

# ---- into an array that isn't contiguous; numbers below zero; an odd period; two equal edges
for f in (np.place, np.putmask):
    for T in (lambda x: x.T, lambda x: x[:, ::2], lambda x: x[::-1], lambda x: x[1:, 1:]):
        x = np.arange(12.0).reshape(3, 4)
        show("%s into a view" % f.__name__, lambda: (f(T(x), T(x) % 3 > 0, [-1, -2, -3]), x))
for b in ("big", "little"):
    show("packbits of integers", lambda: np.packbits([[-1, 0, 256, -128, 0, 3, 0, 0, -7]], axis=1, bitorder=b))
    R = rng.integers(0, 256, (3, 5, 4)).astype(np.uint8)
    for ax in (None, 0, 1, 2):
        for c in (None, 1, 9, 17, -3, 100):
            show("unpackbits %s %r %r" % (b, ax, c), lambda: np.unpackbits(R, axis=ax, count=c, bitorder=b))
        show("packbits %s %r" % (b, ax), lambda: np.packbits(R > 99, axis=ax, bitorder=b))
show("unpackbits of nothing", lambda: (np.unpackbits(np.zeros((0, 3), np.uint8), axis=1), np.unpackbits(np.zeros((2, 0), np.uint8), axis=0), np.packbits(np.zeros((0, 9)) > 0, axis=1), np.packbits([])))
show("iscomplex", lambda: np.iscomplex([1 - 1j, 1 + 0j]))
show("unwrap", lambda: (np.unwrap([0, 2, 5, 7, 11, 14], period=5), np.unwrap([0, 3, 6, 9], period=6), np.unwrap([0, 2, 4, 7], period=5, discont=1)))
show("histogramdd", lambda: np.histogramdd([[1, 2], [3, 2], [2, 3]], bins=[[1, 2, 2, 3], 2]))
show("min_scalar_type", lambda: repr(np.min_scalar_type(-1e5)))
