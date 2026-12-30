# scipy.interpolate.RBFInterpolator (engine/algo-scattered-rbf) against SciPy 1.18.1, which wrote scattered_rbf.expected up to
# the line "Sagebrush"; what follows is refused here and answered in SciPy, or about the kernel's memory.
import copy, warnings
import numpy as np
from scipy.interpolate import RBFInterpolator

g = np.random.RandomState(8)
y, x = g.random_sample((40, 2)), g.random_sample((4, 2))
d = np.sin(4 * y[:, 0]) + y[:, 1] ** 2


def show(name, f):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            r = f()
    except Exception as e:
        print(name, type(e).__name__, e)
        return
    if isinstance(r, np.ndarray):
        r = (r.dtype.name, r.shape, " ".join(f"{v:.7f}" for v in (r + 0).ravel()[:6]) or "-")
    print(name, *(r if isinstance(r, tuple) else (r,)))


def bad(a, v=np.nan):
    a = a.copy()
    a.flat[0] = v
    return a


R = RBFInterpolator
for kernel in ("linear", "thin_plate_spline", "cubic", "quintic", "multiquadric", "inverse_multiquadric", "inverse_quadratic", "gaussian"):
    e = None if kernel in ("linear", "thin_plate_spline", "cubic", "quintic") else 6
    show(kernel, lambda: R(y, d, kernel=kernel, epsilon=e)(x))
    show("  smoothing, degree 2", lambda: R(y, d, smoothing=np.arange(40) / 9, kernel=kernel.upper(), epsilon=2, degree=2)(x))
    show("  neighbors", lambda: R(y, d, neighbors=9, kernel=kernel, epsilon=e)(x))
show("no polynomial", lambda: R(y, d, kernel="gaussian", epsilon=-6, degree=-1)(x))
# shapes and types
show("values of three axes", lambda: R(y, np.arange(240).reshape((40, 2, 3)))(x))
show("complex", lambda: R(y, d + 2j * d ** 2, neighbors=20)(x))
show("complex64", lambda: R(y, (d + 2j * d ** 2).astype(np.complex64))(x))
show("float32", lambda: R(y.astype("f4"), d.astype("f4"))(x.astype("f4")))
show("lists, integers", lambda: R([[0], [1], [3], [4]], [1, 0, 2, 5])([[2], [5]]))
y0, d0 = y.copy(), d.copy()
y0.flags.writeable = d0.flags.writeable = False
show("read-only, strided", lambda: R(y0[::-1], d0[::-1])(np.repeat(x, 2, 1)[:, ::2]))
show("one point", lambda: R([[1, 2]], [5], kernel="linear")(x))
show("nothing to evaluate", lambda: R(y, d, neighbors=5)(x[:0]))
show("no values", lambda: R(y, np.zeros((40, 0)))(x))
show("30 coordinates", lambda: R(np.sin(np.arange(1200) ** 2).reshape((40, 30)), d, kernel="linear")(np.ones((2, 30))))
show("a copy", lambda: copy.deepcopy(R(y, d))(x))
show("attributes", lambda: (lambda r: (r.y.shape, r.d.shape, r.d_shape, r.neighbors, r.smoothing.shape, r.kernel, r.epsilon,
                                       r.powers.tolist(), r.powers.dtype.name))(R(y, np.stack([d, d], 1), neighbors=99.5, kernel="Quintic")))
# NaN and infinity
show("NaN value", lambda: R(y, np.stack([bad(d), d], 1))(x))
show("NaN in x", lambda: R(y, d)(bad(x)))
show("infinity in x", lambda: R(y, d, kernel="gaussian", epsilon=6)(bad(x, np.inf)))
show("NaN in x, neighbors", lambda: R(y, d, neighbors=5)(bad(x)))
# wrong arguments
show("1-D y", lambda: R(d, d))
show("d too short", lambda: R(y, d[1:]))
show("smoothing's shape", lambda: R(y, d, smoothing=d[1:]))
show("degree -2", lambda: R(y, d, degree=-2))
show("too few points", lambda: R(y, d, degree=8))
show("too few neighbors", lambda: R(y, d, neighbors=2))
show("epsilon not a number", lambda: R(y, d, epsilon="q"))
show("1-D x", lambda: R(y, d)(x[0]))
show("x with 3 columns", lambda: R(y, d)(np.ones((2, 3))))
line = np.stack([np.arange(9.0), 2 * np.arange(9.0)], 1)
show("points on a line", lambda: R(line, d[:9]))
show("points on a line, neighbors", lambda: R(line, d[:9], neighbors=4)(x))

try:
    import _skltree
except ImportError:
    raise SystemExit
print("Sagebrush")
twice, values = np.concatenate([y, y[:1]]), np.append(d, 7.0)
show("equal points", lambda: R(twice, values))
show("equal points, far away", lambda: R(np.concatenate([y, [[9, 9], [9, 9]]]), np.append(d, [1, 2]), neighbors=9)(x))
show("equal points, near", lambda: R(twice, values, neighbors=9)(y[:1]))
show("flat kernel", lambda: R(y, d, kernel="gaussian", epsilon=0.1))
line = np.linspace(0, 1, 10)  # (SciPy misses these ten values by up to 0.077)
show("flat kernel on a line", lambda: R(line[:, None], np.sin(7 * line), kernel="gaussian", epsilon=0.3))
show("degree too small", lambda: R(y, d, degree=0))
show("no polynomial", lambda: R(y, d, degree=-1))
show("negative smoothing", lambda: R(y, d, smoothing=-1))
show("epsilon 0", lambda: R(y, d, epsilon=0))
show("NaN value, neighbors", lambda: R(y, bad(d), neighbors=5)(x))
show("out of range", lambda: R(y, d, kernel="cubic")(x * 1e200))

# memory: every call is let grow to what the kernel's `need` says, in a new instance: the refusal of a call of another area
# gives the idle ones back (one of this area would keep its own, one without an instance yet gives back nothing).  Each kind
# of array is the largest in some shape.
from scipy.cluster.hierarchy import linkage
refused = 0
for n, k, q, more in [(5, 1, 1, {}), (60, 5000, 1, {}), (300, 2, 5, dict(degree=14)), (900, 1, 1, {}), (20, 40, 20000, {}),
                      (30, 1, 3000, dict(neighbors=9)), (3000, 40, 9, dict(neighbors=30)), (150000, 1, 1, dict(neighbors=4)),
                      (40, 2000, 2, dict(neighbors=20)), (400, 1, 1, dict(neighbors=250, degree=9))]:
    a, b, c = g.random_sample((n, 2)), g.random_sample((n, k)), g.random_sample((q, 2))
    held = []
    for f in (lambda: held.append(R(a, b, **more)), lambda: held[0](c)):
        _skltree._test_bound(None)
        linkage(y)
        _skltree._test_bound(1)
        try:
            linkage(y)
            print("not refused")
        except MemoryError:
            pass
        _skltree._test_bound(2 ** 30)
        try:
            f()
        except MemoryError:
            refused += 1
            break
_skltree._test_bound(None)
print("refused after the start:", refused)
