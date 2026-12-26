# interp1d's spline kinds.  scipy_interp1d_cases.expected is SciPy 1.18.1's output
import numpy as np
from scipy.interpolate import interp1d


def show(what, f):
    try:
        v = f()
    except (TypeError, ValueError, NotImplementedError) as e:
        print(what, type(e).__name__, str(e).split(".")[0][:90])
        return
    print(what, v.shape, v.dtype, " ".join("%.10g" % (t + 0.0) for t in (np.stack([np.ravel(v).real, np.ravel(v).imag], 1).ravel() if np.iscomplexobj(v) else np.ravel(v))))


x = np.array([0.0, 0.7, 1.1, 2.0, 3.5, 4.0, 5.2])
y = np.array([1.0, -2.0, 0.5, 3.0, 2.0, -1.0, 4.0])
at = np.array([0.0, 0.3, 0.7, 1.9, 2.0, 3.7, 5.2])
for kind in ("zero", "slinear", "quadratic", "cubic", 0, 1, 2, 3, 4, 5):
    show(kind, lambda: interp1d(x, y, kind=kind)(at))
    show(kind, lambda: interp1d(x, y, kind=kind, fill_value="extrapolate")([-0.5, 5.5]))
for kind in ("zero", "quadratic", "cubic"):
    show(kind, lambda: interp1d(x, y, kind=kind, bounds_error=False)([-1.0, 1.0, 6.0]))
    show(kind, lambda: interp1d(x, y, kind=kind, bounds_error=False, fill_value=(-9.0, 9.0))([[-1.0, 1.0], [2.5, 6.0]]))
    show(kind, lambda: interp1d(x, y, kind=kind)([1.0, 6.0]))
    show(kind, lambda: interp1d(x[::-1], y[::-1], kind=kind)(at))
    show(kind, lambda: interp1d(x, y + 1j * y[::-1], kind=kind)([0.3, 3.7]))
    show(kind, lambda: interp1d(x, np.stack([y, y * y]), kind=kind)([0.3, 3.7]))
    show(kind, lambda: interp1d(x, np.stack([y, y * y], axis=1), kind=kind, axis=0)([[0.3], [3.7]]))
    show(kind, lambda: interp1d(np.arange(7), np.arange(7) ** 2, kind=kind)(2.5))
    show(kind, lambda: interp1d(x, np.where(x == 2, np.nan, y), kind=kind)([0.3, 3.7]))
    show(kind, lambda: interp1d(np.where(x == 2, np.nan, x), y, kind=kind)([0.3, 3.7]))
    show(kind, lambda: interp1d(x[:3], y[:3], kind=kind)([0.3, 1.0]))
    show(kind, lambda: interp1d(np.array([0.0, 1.0, 1.0, 2.0, 3.0]), y[:5], kind=kind)([0.3, 1.0]))
    show(kind, lambda: interp1d(x.astype(np.float32), y.astype(np.float32), kind=kind)(at))
show("long", lambda: interp1d(np.linspace(0, 9, 300), np.sin(np.linspace(0, 9, 300)), kind="cubic")(np.linspace(0.01, 8.99, 5)))
show("a bool", lambda: interp1d(x, y, kind=True)([0.3, 3.7]))
show("-1", lambda: interp1d(x, y, kind=-1)([0.3, 3.7]))
show("4.0", lambda: interp1d(x, y, kind=4.0)([0.3, 3.7]))
show("7", lambda: interp1d(x, y, kind=7)([0.3, 3.7]))
show("nan", lambda: interp1d(np.full(5, np.nan), y[:5], kind="cubic")([0.3, 3.7]))
