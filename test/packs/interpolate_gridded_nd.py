# scipy.interpolate.RegularGridInterpolator and interpn over the kernels of engine/algo-interpolate-gridded-nd, against
# SciPy 1.18.1, whose output is interpolate_gridded_nd.expected.  'cubic' and 'quintic' have SciPy solve their equations
# directly (solver=), as we always do: its default solver misses the data by up to 1e-4.
import numpy as np
from scipy.interpolate import RegularGridInterpolator, interpn
try:
    from scipy.sparse.linalg import spsolve as solver
except ImportError:  # (Sagebrush takes a solver and doesn't use it)
    solver = len


def show(tag, f):
    try:
        v = np.asarray(f())
    except Exception as e:
        print(tag, type(e).__name__, str(e).split(" {")[0])  # (a set in no fixed order)
        return
    w = v.reshape(-1)
    w = np.stack([w.real, w.imag], axis=-1).reshape(-1) if w.dtype.kind == "c" else w
    big = float(np.nanmax(np.abs(w))) if w.size and not np.isnan(w).all() else 1.0
    big = big or 1.0
    # (nine digits of the largest)
    print(tag, v.dtype, v.shape, " ".join("%.9g" % (round(float(t) / big, 9) + 0.0) for t in w[:12]), "%.8g" % big)


def noise(*shape):
    n = np.arange(float(np.prod(shape)))
    return (np.sin(n * n + 1) * 5).reshape(shape)


x, y, z = np.array([0, 0.4, 1, 2, 2.3, 3.1, 4, 5.5]), np.arange(7.0) - 2, np.array([9, 8, 6.5, 6, 5, 3, 2.0])
V = noise(8, 7, 7)
q = np.array([[0.1, 0.2, 7.7], [2, -1.5, 5], [5.5, 4, 2], [0.7, 3.9, 3.3], [4.9, 2.5, 8.25]])
far = np.array([[-1, 0.2, 7.7], [2, 5.5, 1], [1, 1, 5.5], [np.nan, 1, 5]])


def make(method, values=V, points=(x, y, z), **k):
    if method in ("cubic", "quintic"):
        k["solver"] = solver
    return RegularGridInterpolator(points, values, method=method, **k)


for m in ("linear", "nearest", "slinear", "cubic", "quintic", "pchip", "cubic_legacy"):
    f = make(m)
    show(m, lambda: f(q))
    show(m + " grid points", lambda: abs(f([[x[3], y[2], z[1]], [x[7], y[0], z[6]]]) - [V[3, 2, 1], V[7, 0, 6]]) < 1e-9)
    show(m + " out of bounds", lambda: f(far))
    show(m + " filled", lambda: make(m, bounds_error=False, fill_value=-1.5)(far[:3]))
    show(m + " nan outside", lambda: make(m, bounds_error=False)(far[:3]))
    show(m + " extrapolated", lambda: make(m, bounds_error=False, fill_value=None)(far[:3]))
    show(m + " data sets", lambda: make(m, noise(8, 7, 7, 2, 3))(q[:2]))
    show(m + " float32", lambda: make(m, V.astype(np.float32))(q))
    show(m + " complex", lambda: make(m, V + 1j * V[::-1])(q))
    show(m + " integers", lambda: make(m, np.arange(56).reshape(8, 7) ** 2 % 23, (x, y))([[0.2, 0.1], [3, 3]]))
    show(m + " one row", lambda: f(q[0]))
    show(m + " no rows", lambda: f(np.zeros((0, 3))))
    show(m + " nan data", lambda: RegularGridInterpolator((x, y, z), np.where(V == V[4, 4, 4], np.nan, V), method=m)(q[:1]))
    show(m + " derivative", lambda: f(q, nu=[1, 0, 2]))
    show(m + " two points", lambda: make(m, noise(2, 2), ([0, 1], [0, 1]))([0.3, 0.6]))
    show(m + " asked for", lambda: abs(make("linear")(q, method=m) - f(q)) < 0.1)

# the caller changes his array of values: a spline keeps its coefficients
for m in ("slinear", "cubic", "quintic"):
    at = np.arange(6.0)
    u = at % 4
    f = make(m, u, (at,))
    u[1] = 10
    show(m + " values changed", lambda: f([[1.0], [1.5], [4.2]]))
    show(m + " values changed, derivative", lambda: f([[1.0], [1.5], [4.2]], nu=(1,)))
f = make("linear")
show("columns", lambda: f((1.5, y[:, None], np.array([3.0, 4.0]))))
show("one point axis", lambda: make("linear", [[1.0, 2, 4]], ([5], [0, 1, 3]), bounds_error=False, fill_value=None)([[5, 2], [6, 2]]))
show("complex fill", lambda: make("nearest", V + 0j, bounds_error=False, fill_value=2 - 1j)(far))
# a large grid, of which a few pieces are read; all of it; read-only and not contiguous
W = noise(1, 90, 80)[0]
W.flags.writeable = False
a, b = np.arange(90.0) ** 1.1, np.arange(80.0)[::-1]
p = np.stack([np.linspace(70, 75, 9), np.linspace(50.3, 45, 9)], axis=-1)
wide = np.stack([np.linspace(0, a[-1], 2000), np.linspace(79, 0, 2000) ** 2 / 79], axis=-1)
for m in ("linear", "nearest", "slinear", "cubic", "quintic", "pchip"):
    g = make(m, W, (a, b))
    show(m + " a part", lambda: g(p))
    show(m + " the ends", lambda: make(m, W.T, (b, a), bounds_error=False, fill_value=None)([[-1.5, 0.2], [80.5, a[-1] + 1]]))
    if m != "pchip":
        show(m + " all", lambda: g(wide)[::199])
for nu in ([1, 0], [0, 2], [3, 1], [0, 6]):
    show("cubic derivative %s" % nu, lambda: make("cubic", W, (a, b))(p, nu=nu))

for m in ("linear", "nearest", "pchip", "splinef2d"):
    show("interpn " + m, lambda: interpn((x, y), V[:, :, 0], q[:, :2], method=m))
    show("interpn filled " + m, lambda: interpn((x, y), V[:, :, 0], [[9, 9], [1, 1.5]], method=m, bounds_error=False, fill_value=4))
show("interpn columns", lambda: interpn((x, y), V[:, :, 0], (1.5, 2.5), method="splinef2d"))
show("interpn 3-D", lambda: interpn((x, y, z), V, q, method="splinef2d"))
show("interpn extrapolated", lambda: interpn((x, y), V[:, :, 0], q[:, :2], method="splinef2d", bounds_error=False, fill_value=None))
show("interpn method", lambda: interpn((x, y), V[:, :, 0], q[:, :2], method="spline"))
show("interpn points", lambda: interpn((x, y), V[:, 0, 0], q[:, :2]))
show("interpn xi", lambda: interpn((x, y), V[:, :, 0], q))
show("interpn bounds", lambda: interpn((x, y), V[:, :, 0], [[1, 9]]))

wrong = {
    "method": lambda: make("spline"),
    "method asked for": lambda: f(q, method="spline"),
    "order": lambda: RegularGridInterpolator(([0, 2, 1], [0, 1]), np.zeros((3, 2))),
    "lengths": lambda: make("linear", np.zeros((8, 6, 7))),
    "dimensions": lambda: make("linear", np.zeros((8, 7))),
    "2-D points": lambda: RegularGridInterpolator(([[0, 1]], [0, 1]), np.zeros((1, 2))),
    "fill": lambda: make("linear", fill_value=1j),
    "xi": lambda: f([[1, 2]]),
    "derivatives": lambda: make("cubic")(q, nu=[1]),
    "negative derivative": lambda: make("cubic")(q, nu=[1, -1, 0]),
    "complex pchip": lambda: make("pchip", V + 0j),
    "few points asked for": lambda: make("linear", np.zeros((2, 2)), ([0, 1], [0, 1]))([0, 0], method="cubic"),
}
for tag, g in wrong.items():
    show(tag, g)
g = make("linear", V[:, :, 0], (x[::-1], y))
print(g.method, g.bounds_error, g.fill_value, [p.tolist() for p in g.grid], np.array_equal(g.values, V[::-1, :, 0]))
