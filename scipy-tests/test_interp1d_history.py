# interp1d built on sorted float64 data (the runtime's one-call construction, #12139: a delay-equation solver's
# history, rebuilt every step) and next to it everything that takes the general path: the data kept (values to the
# bit, dtype, shape, layout, independence from the inputs), the public attributes, the values at points, and the
# errors.
import numpy as np
from scipy.interpolate import interp1d


def arr(a):
    a = np.asarray(a)
    return "%s %s %s %s %s" % (a.dtype, a.shape, a.flags.c_contiguous, a.flags.writeable, a.tobytes().hex())


def show(label, make, points=()):
    try:
        f = make()
    except Exception as e:
        print(label, "->", type(e).__name__, e)
        return
    print(label, "x", arr(f.x))
    print(label, "y", arr(f.y))
    fv = f.fill_value
    print(label, "attrs", f.axis, f.bounds_error, f.copy, fv if isinstance(fv, str) else arr(fv) if not isinstance(fv, tuple) else [arr(v) for v in fv])
    for p in points:
        try:
            print(label, "at", repr(p), arr(f(p)))
        except Exception as e:
            print(label, "at", repr(p), "->", type(e).__name__, e)


# a growing history, rebuilt each step, as the solver does
xs = np.array([-1.0, 0.0]); ys = np.array([[0.5], [0.5]])
for i in range(40):
    xs = np.hstack([xs, [i * 0.25 + 0.25]]); ys = np.vstack([ys, [[np.sin(i * 0.3)]]])
    f = interp1d(xs, ys, kind='linear', bounds_error=False, axis=0, fill_value='extrapolate')
    if i % 8 == 0:
        print("step", i, arr(f(i * 0.25 - 2.0)), arr(f(i * 0.25 + 0.1)), arr(f(np.array([-3.0, 0.1, 100.0]))))

x = np.linspace(0.0, 4.0, 9)
y1 = np.cos(x)
y2 = np.stack([np.cos(x), np.sin(x)], axis=1)
pts = (-1.0, 0.0, 1.3, 4.0, 5.5, np.array([0.25, 3.75]), [1.0, 2.0], np.float64(2.2))
show("1-d default", lambda: interp1d(x, y1, bounds_error=False), pts)
show("1-d bounds error", lambda: interp1d(x, y1), pts)
show("1-d extrapolate", lambda: interp1d(x, y1, fill_value="extrapolate"), pts)
show("1-d fill tuple", lambda: interp1d(x, y1, bounds_error=False, fill_value=(-7.0, 7.0)), pts)
show("1-d fill array", lambda: interp1d(x, y1, bounds_error=False, fill_value=np.array(3.5)), pts)
show("(n, 2) axis 0", lambda: interp1d(x, y2, axis=0, bounds_error=False), pts)
show("(n, 2) axis 0 extrapolate", lambda: interp1d(x, y2, axis=0, fill_value="extrapolate"), pts)
show("(n, 2) axis -2", lambda: interp1d(x, y2, axis=-2, bounds_error=False, fill_value=(1.0, 2.0)), pts)
show("(2, n) axis -1", lambda: interp1d(x, y2.T, bounds_error=False), pts)
show("(2, n) axis 1 extrapolate", lambda: interp1d(x, y2.T, axis=1, fill_value="extrapolate"), pts)
show("(2, n) C copy of a view", lambda: interp1d(x, np.ascontiguousarray(y2.T), fill_value="extrapolate"), pts)
y3 = np.arange(2 * 9 * 3, dtype=float).reshape(2, 9, 3)
show("(2, n, 3) axis 1", lambda: interp1d(x, y3, axis=1, fill_value="extrapolate"), pts[:5])
show("strided x and y", lambda: interp1d(np.linspace(0.0, 8.0, 17)[::2], np.arange(17.0)[::2] ** 2, fill_value="extrapolate"), pts)
show("F-ordered y", lambda: interp1d(x, np.asfortranarray(y2), axis=0, fill_value="extrapolate"), pts)
show("repeated x", lambda: interp1d(np.array([0.0, 1.0, 1.0, 2.0]), np.array([0.0, 1.0, 5.0, 2.0]), bounds_error=False), (0.5, 1.0, 1.5))
show("one point", lambda: interp1d(np.array([1.0]), np.array([2.0]), bounds_error=False), (1.0, 0.5))
show("one point extrapolate", lambda: interp1d(np.array([1.0]), np.array([2.0]), fill_value="extrapolate"), (1.0,))
show("x with -0.0 and 0.0", lambda: interp1d(np.array([-0.0, 0.0, 1.0]), np.array([1.0, 2.0, 3.0]), fill_value="extrapolate"), (0.0, -0.0, 0.5))
show("infinite ends", lambda: interp1d(np.array([-np.inf, 0.0, np.inf]), np.array([1.0, 2.0, 3.0]), bounds_error=False), (0.0, 5.0))
show("nan y", lambda: interp1d(x, np.where(x > 2, np.nan, x), bounds_error=False), (1.0, 3.0))

# the copies are the interpolator's own
xa = np.array([0.0, 1.0, 2.0]); ya = np.array([[0.0], [10.0], [20.0]])
g = interp1d(xa, ya, axis=0, fill_value="extrapolate")
xa[1] = 1.5; ya[1, 0] = -100.0
print("after the inputs changed", arr(g(1.0)), g.x is xa, g.y is ya, arr(g.x), arr(g.y))
h = interp1d(xa, ya, axis=0, copy=False, fill_value="extrapolate")
print("copy=False", h.x is xa, h.y is ya)

# next to it: the general path
show("unsorted x", lambda: interp1d(np.array([2.0, 0.0, 1.0]), np.array([20.0, 0.0, 10.0]), fill_value="extrapolate"), (0.5, 1.5))
show("nan x", lambda: interp1d(np.array([0.0, np.nan, 1.0]), np.array([0.0, 1.0, 2.0]), bounds_error=False), (0.5,))
show("assume_sorted", lambda: interp1d(x, y1, assume_sorted=True, bounds_error=False), (1.3,))
show("int x", lambda: interp1d(np.arange(5), np.arange(5.0) ** 2, fill_value="extrapolate"), (1.5, 7.0))
show("int y", lambda: interp1d(x, np.arange(9), fill_value="extrapolate"), (1.3,))
show("float32 y", lambda: interp1d(x, y1.astype(np.float32), bounds_error=False), (1.3,))
show("complex y", lambda: interp1d(x, y1 + 1j, bounds_error=False), (1.3,))
show("list x and y", lambda: interp1d([0.0, 1.0, 2.0], [0.0, 1.0, 4.0], fill_value="extrapolate"), (1.5,))
show("kind nearest", lambda: interp1d(x, y1, kind="nearest", bounds_error=False), (1.3, 9.0))
show("kind previous extrapolate", lambda: interp1d(x, y1, kind="previous", fill_value="extrapolate"), (1.3, 9.0))
show("axis bool", lambda: interp1d(x, y1, axis=True), (1.3,))
show("x 2-d", lambda: interp1d(np.ones((2, 2)), np.ones((2, 2))), ())
show("lengths differ", lambda: interp1d(np.arange(3.0), np.arange(4.0)), ())
show("axis out of range", lambda: interp1d(x, y2, axis=2), ())
show("0-d y", lambda: interp1d(x, np.array(1.0)), ())
show("empty", lambda: interp1d(np.zeros(0), np.zeros(0)), ())
show("extrapolate with bounds_error", lambda: interp1d(x, y1, bounds_error=True, fill_value="extrapolate"), ())
show("bad fill shape", lambda: interp1d(x, y2, axis=0, bounds_error=False, fill_value=np.ones(3)), ())
# (a broadcast x too big to copy: the copy's MemoryError at once, before any scan of its order)
huge = np.broadcast_to(np.array([0.0]), (2**53 + 2,))
show("broadcast x past 2**53", lambda: interp1d(huge, huge), ())
big = np.broadcast_to(np.array([0.0]), (2**40,))
show("broadcast x of 2**40", lambda: interp1d(big, big), ())
