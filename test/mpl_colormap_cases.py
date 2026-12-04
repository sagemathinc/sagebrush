# matplotlib's custom colormaps as matplotlib's (the Codex audit R02b): ListedColormap and
# LinearSegmentedColormap.from_list from named, hex and RGBA colors; their lookup of floats, integer indices, values
# out of range and NaN; bytes, alpha, the source colors' alpha and the input's shape; N (cycled or cut) and gamma;
# LinearSegmentedColormap from segment data (rows or callables), with its errors; set_gamma, resampled and reversed.
# test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py), which
# test/mpl-colormap.test.ts compares Sagebrush's with.
import warnings
import numpy as np
import matplotlib
from matplotlib.colors import Colormap, ListedColormap, LinearSegmentedColormap

warnings.simplefilter("ignore")


def show(label, f):
    try:
        r = f()
    except Exception as e:
        print(label, type(e).__name__, e)
        return
    a = np.asarray(r)
    vals = [round(float(v), 12) for v in a.ravel().tolist()]
    print(label, type(r).__name__ if not isinstance(r, np.ndarray) else "ndarray", a.dtype, list(a.shape), vals)


# named CSS colors, hex, RGB and RGBA tuples
for label, colors in [("named", ["red", "blue", "green"]), ("hex", ["#ff0000", "#00ff00", "#0000ff"]),
                      ("rgb tuples", [(1.0, 0.0, 0.0), (0.0, 0.5, 1.0)]), ("rgba", [(1.0, 0.0, 0.0, 0.25), "blue"]),
                      ("array", np.array([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0]]))]:
    c = ListedColormap(colors)
    show("listed %s N" % label, lambda: c.N)
    for x in (0.0, 0.5, 0.999, 1.0, -0.5, 1.5, float("nan"), 0, 1, 2, -1, 7):
        show("listed %s %r" % (label, x), lambda: c(x))
    show("listed %s bytes" % label, lambda: c(0.0, bytes=True))
    show("listed %s alpha" % label, lambda: c(0.0, alpha=0.5))
    show("listed %s nan alpha" % label, lambda: c(float("nan"), alpha=0.5))
    show("listed %s shape" % label, lambda: c([[0.0, 1.0], [0.4, 0.6]]))
    show("listed %s ints" % label, lambda: c(np.array([0, 1, 2])))
# (alpha clipped to [0, 1]; a bool an index, True the second entry, not the last as 1.0 would be)
three = ListedColormap(["red", "#00ff00", "blue"])
show("alpha 2", lambda: three(0.5, alpha=2))
show("alpha -1", lambda: three(0.5, alpha=-1))
show("True", lambda: three(True))
show("False", lambda: three(False))
show("bools", lambda: three(np.array([True, False])))
show("listed N=5", lambda: ListedColormap(["red", "blue"], N=5)(np.array([0, 1, 2, 3, 4])))
show("listed N=2", lambda: ListedColormap(["red", "blue", "green"], N=2)(np.linspace(0, 1, 4)))

# from_list: each channel interpolated at linspace(0, 1, N) ** gamma
for label, colors, kw in [("named", ["red", "blue"], {}), ("three", ["red", "#00ff00", (0.0, 0.0, 1.0)], {}),
                          ("N=4", ["red", "blue"], {"N": 4}), ("N=1", ["red", "blue"], {"N": 1}),
                          ("gamma 2", ["red", "blue"], {"N": 5, "gamma": 2.0}), ("rgba", [(1.0, 0.0, 0.0, 0.5), "blue"], {"N": 3}),
                          ("rgba gamma 2", [(1.0, 0.0, 0.0, 0.0), (0.0, 0.0, 1.0, 1.0)], {"N": 3, "gamma": 2.0}),
                          ("rgba gamma 0.5", [(1.0, 0.0, 0.0, 0.2), (0.0, 1.0, 0.0, 0.9), "blue"], {"N": 6, "gamma": 0.5})]:
    m = LinearSegmentedColormap.from_list("m", colors, **kw)
    show("from_list %s N" % label, lambda: m.N)
    show("from_list %s floats" % label, lambda: m(np.array([0.0, 0.3, 0.5, 0.7, 1.0])))
    show("from_list %s ints" % label, lambda: m(np.array([0, 1, 2])))
    show("from_list %s nan" % label, lambda: m(float("nan")))
    show("from_list %s bytes" % label, lambda: m(0.25, bytes=True))

# LinearSegmentedColormap from segment data: rows (x, y0, y1), a value between x[i-1] and x[i] interpolated from
# y1[i-1] to y0[i] (a jump where y0 and y1 differ), or a callable; red, green and blue at linspace(0, 1, N) ** gamma,
# alpha at gamma 1 (1 without one)
CD = {"red": [(0.0, 0.0, 0.0), (0.5, 1.0, 1.0), (1.0, 1.0, 1.0)],
      "green": [(0.0, 0.0, 0.0), (0.25, 0.0, 0.0), (0.75, 1.0, 1.0), (1.0, 1.0, 1.0)],
      "blue": [(0.0, 0.0, 0.0), (0.5, 0.0, 1.0), (1.0, 0.5, 0.5)]}
CDA = dict(CD, alpha=[(0.0, 1.0, 1.0), (1.0, 0.2, 0.2)])
CDF = {"red": lambda x: x ** 2, "green": lambda x: 1 - x, "blue": np.array([(0.0, 0.3, 0.3), (1.0, 0.7, 0.7)])}
X9 = np.linspace(0, 1, 9)
for N in (1, 2, 5, 256):
    for g in (1.0, 2.0, 0.5):
        for label, cd in (("rows", CD), ("alpha", CDA), ("callables", CDF)):
            show("segments %s N=%d gamma %g" % (label, N, g), lambda: LinearSegmentedColormap("s", cd, N, g)(X9))
# (a callable's values outside [0, 1] clipped)
show("segments callable clipped", lambda: LinearSegmentedColormap("c", {"red": lambda x: 2 * x - 0.5, "green": lambda x: x, "blue": lambda x: x}, 5)(X9))
seg = LinearSegmentedColormap("s", CDA, 5)
show("segments scalar", lambda: seg(0.4))
show("segments bytes", lambda: seg(np.array([0.1, 0.9]), bytes=True))
show("segments alpha=", lambda: seg(np.array([0.1, 0.9]), alpha=0.5))
show("segments monochrome", lambda: seg.monochrome)
# (the data checked when the table is first made, with matplotlib's errors)
for label, rows in [("two columns", [[0, 1], [1, 0]]), ("not ending at 1", [[0, 0, 0], [0.5, 1, 1]]),
                    ("not starting at 0", [[0.1, 0, 0], [1, 1, 1]]),
                    ("decreasing", [[0, 0, 0], [0.6, 1, 1], [0.4, 0, 0], [1, 1, 1]]), ("a string", "abc")]:
    show("segments %s" % label, lambda: LinearSegmentedColormap("b", dict(CD, red=rows))(0.5))
show("segments missing green", lambda: LinearSegmentedColormap("b", {"red": CD["red"]})(0.5))
show("segments None", lambda: LinearSegmentedColormap("b", None)(0.5))

# from_list of (value, color) pairs, and its errors
show("from_list pairs", lambda: LinearSegmentedColormap.from_list("p", [(0.0, "red"), (0.3, "green"), (1.0, "blue")], N=8)(X9))
show("from_list pairs not increasing", lambda: LinearSegmentedColormap.from_list("p", [(0.0, "red"), (0.5, "green"), (0.3, "blue")]))
show("from_list not iterable", lambda: LinearSegmentedColormap.from_list("p", 5))


# set_gamma remakes the table; resampled keeps the segments at a new N (not the gamma); reversed reverses the
# segments (the callables at 1 - x), named name + "_r"; ListedColormap's resampled samples its colors, reversed
# reverses them; matplotlib's own reversed by name, or under the name given
def described(c):
    return (type(c).__name__, c.name, c.N, np.round(np.asarray(c(X9)), 12).tolist())


m = LinearSegmentedColormap("s", CDA, 6, 2.0)


def set_gamma():
    k = LinearSegmentedColormap("s", CD, 6)
    k(0.3)
    k.set_gamma(3.0)
    return described(k)


print("set_gamma", set_gamma())
print("segments reversed", described(m.reversed()))
print("segments reversed named", described(m.reversed("zz")))
print("segments resampled", described(m.resampled(4)))
print("callables reversed", described(LinearSegmentedColormap("f", CDF, 5).reversed()))
print("from_list reversed", described(LinearSegmentedColormap.from_list("p", ["red", "blue"], N=5, gamma=2.0).reversed()))
L = ListedColormap(["red", (0.0, 1.0, 0.0, 0.5), "blue"])
print("listed name", L.name)
print("listed reversed", described(L.reversed()))
print("listed resampled", described(L.resampled(5)))
print("listed resampled 1", described(L.resampled(1)))
for name in ("viridis", "jet", "viridis_r"):
    r = matplotlib.colormaps[name].reversed()
    print("own reversed %s" % name, r.name, r.N, np.round(np.asarray(r(X9)), 12).tolist())
r = matplotlib.colormaps["jet"].reversed("jj")
print("own reversed named", r.name, r.N, np.round(np.asarray(r(X9)), 12).tolist())
show("bare reversed", lambda: Colormap("foo").reversed())

# a map of no colors (resampled to 0): only matplotlib's extremes, every value but NaN its starting fill, a list's
# (0, 0, 0, 0), a segment map's (1, 1, 1, 1); NaN (0, 0, 0, 0); alpha for all but NaN; segment rows can't fill no
# entries (matplotlib's ValueError)
L0 = ListedColormap(["red", "blue"]).resampled(0)
print("listed resampled 0 N", L0.N, np.asarray(L0.colors).shape)
for x in (0.0, 0.5, 1.0, -1.0, 2.0, float("nan"), 0, 1, -1, 5, True, False):
    show("listed resampled 0 %r" % (x,), lambda: L0(x))
show("listed resampled 0 array", lambda: L0(np.array([[0.0, 0.5], [np.nan, 2.0]])))
show("listed resampled 0 alpha", lambda: L0(np.array([np.nan, 0.5]), alpha=0.5))
show("listed resampled 0 bytes alpha", lambda: L0(np.array([np.nan, 0.5]), alpha=0.5, bytes=True))
show("listed resampled 0 then 3", lambda: L0.resampled(3)(X9))
show("listed resampled 0 reversed", lambda: L0.reversed()(0.5))
show("listed resampled 1", lambda: ListedColormap(["red", "blue"]).resampled(1)(X9))
C0 = LinearSegmentedColormap("c", {"red": lambda x: x, "green": lambda x: x, "blue": lambda x: x}, 0)
for x in (0.5, float("nan"), 0, 3, -2):
    show("callables N=0 %r" % (x,), lambda: C0(x))
show("callables N=0 alpha", lambda: C0(np.array([np.nan, 0.5, 4]), alpha=0.3))
show("segments resampled 0", lambda: LinearSegmentedColormap("s", CD).resampled(0)(0.5))
show("from_list N=0", lambda: LinearSegmentedColormap.from_list("f", ["red", "blue"], N=0)(0.5))
show("listed of no colors", lambda: ListedColormap([])(np.array([0.5, np.nan])))
show("listed resampled 0 alpha 2", lambda: L0(np.array([0.5, np.nan]), alpha=2))
show("listed resampled 0 alpha -0.5", lambda: L0(0.5, alpha=-0.5))

# the colors' forms, as matplotlib's: one color string is that color len(string) times (N given: N times); an
# iterator has no length (TypeError) unless N cycles it; a number with N is refused as a color
for label, mk in [("string", lambda: ListedColormap("red")), ("hex string", lambda: ListedColormap("#00ff00")),
                  ("string N=2", lambda: ListedColormap("red", N=2)), ("iterator", lambda: ListedColormap(iter(["red", "blue"]))),
                  ("generator", lambda: ListedColormap(c for c in ["red", "blue"])),
                  ("iterator N=3", lambda: ListedColormap(iter(["red", "blue"]), N=3)), ("number N=2", lambda: ListedColormap(0.5, N=2))]:
    show("listed %s N" % label, lambda: mk().N)
    show("listed %s" % label, lambda: mk()(X9))

