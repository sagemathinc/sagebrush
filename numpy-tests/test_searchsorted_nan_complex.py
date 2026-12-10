# np.searchsorted in NumPy's sort order (a NaN after every number; complex values by their real parts, then their
# imaginary parts, NaNs last), and complex arrays compared with <, <=, > and >= (#3814: interp1d's NaN and
# complex points)
import numpy as np
nan = np.nan
def show(name, f):
    try:
        r = f()
        print(name, repr(r.tolist() if hasattr(r, "tolist") else r))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)
for side in ("left", "right"):
    show("nan query " + side, lambda: np.searchsorted(np.array([0.5]), nan, side=side))
    show("nan queries " + side, lambda: np.searchsorted(np.array([0.5, 1.0, 2.0]), np.array([nan, 1.0, 0.2, 3.0]), side=side))
    show("nan knots " + side, lambda: np.searchsorted(np.array([0.5, nan, nan]), np.array([nan, 1.0, 0.2]), side=side))
    show("int knots " + side, lambda: np.searchsorted(np.array([1, 2, 3]), np.array([nan, 2.5, 2.0]), side=side))
    show("float32 " + side, lambda: np.searchsorted(np.array([0.5, 1.5], dtype=np.float32), np.float32(nan), side=side))
    show("sorter " + side, lambda: np.searchsorted(np.array([3., nan, 1.]), np.array([nan, 2.]), side=side,
                                                   sorter=np.array([2, 0, 1])))
    show("complex query " + side, lambda: np.searchsorted(np.array([0.5, 1.0]), np.array(
        [0.5 + 1j, 0.5 - 1j, complex(nan, 0), complex(1, nan), 1.0 + 0j]), side=side))
    show("complex knots " + side, lambda: np.searchsorted(
        np.array([0.5 + 0j, 1 + 1j, complex(1, nan), complex(nan, 0), complex(nan, nan)]),
        np.array([0.5 + 1j, 1 + 1j, complex(2, nan), complex(nan, -5), complex(nan, nan), 3.0]), side=side))
c = np.array([1 + 1j, complex(1, nan), complex(nan, 1), 2 + 0j, complex(nan, nan), 1 + 2j, 1 + 0j, -1 + 5j])
with np.errstate(invalid="ignore"):
    for op in (np.less, np.less_equal, np.greater, np.greater_equal):
        show(op.__name__, lambda: op(c[:, None], c[None, :]).astype(int))
    show("real < complex", lambda: np.array([1, 2]) < 1.5 + 0j)
    show("real >= complex", lambda: np.array([1.0, 2.0]) >= np.array([1 + 0j, 2 + 1j]))
    show("complex64", lambda: np.array([1 + 1j, 2 - 1j], dtype=np.complex64) > np.array([1 + 0.5j, 2 - 1j], dtype=np.complex64))
show("interp complex points", lambda: np.interp(np.array([0.5 + 0j]), np.array([0., 1.]), np.array([2., 4.])))
show("interp complex point", lambda: np.interp(0.5 + 0j, np.array([0., 1.]), np.array([2., 4.])))
show("interp complex knots", lambda: np.interp(0.5, np.array([0., 1. + 0j]), np.array([2., 4.])))
show("interp complex values", lambda: np.interp(np.array([0.5, 2.]), np.array([0., 1.]), np.array([2., 4. + 1j])))
