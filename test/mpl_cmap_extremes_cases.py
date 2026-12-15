# matplotlib's colormap extremes (issues #4056 and #5201): with_extremes, set_bad, set_under and set_over, and the
# bad, under and over arguments of the constructors and from_list; get_bad, get_under and get_over, set or not; NaN,
# values below and above the range and an empty table taking them, with alpha and bytes; the copy with_extremes makes
# leaving the colormap it came from as it was.  test/mpl-oracle.json records what CPython with matplotlib prints
# (test/mpl_oracle_gen.py), which test/mpl-colormap.test.ts compares Sagebrush's with.
import numpy as np
import matplotlib
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap, LinearSegmentedColormap


def show(label, f):
    try:
        r = f()
        a = np.asarray(r)
        print(label, type(r).__name__, a.dtype, list(a.shape), np.round(a.astype(float), 6).tolist())
    except Exception as e:
        print(label, type(e).__name__, e)


X = [np.nan, -1.0, -0.0, 0.5, 1.0, 2.0, np.inf, -np.inf]
V = plt.get_cmap("viridis")
W = V.with_extremes(bad="magenta")
show("viridis bad magenta", lambda: W(X))
show("viridis bad magenta scalar", lambda: W(np.nan))
show("viridis itself after", lambda: V(X))
show("viridis get_bad", lambda: V.get_bad())
show("viridis get_under", lambda: V.get_under())
show("viridis get_over", lambda: V.get_over())
show("copy get_bad", lambda: W.get_bad())
print("copy is new", W is not V, W.name, W.N)
A = matplotlib.colormaps["plasma"].with_extremes(bad=(0, 1, 0, 0.5), under="red", over="#0000ff")
show("all three", lambda: A(X))
show("all three alpha", lambda: A(X, alpha=0.25))
show("all three bytes", lambda: A(X, bytes=True))
show("all three bytes alpha", lambda: A(X, alpha=0.5, bytes=True))
show("default bad alpha", lambda: V([np.nan, 0.5], alpha=0.5))
show("all three getters", lambda: [A.get_bad(), A.get_under(), A.get_over()])
show("ints", lambda: A(np.array([-1, 0, 255, 256, 1000])))
C = ListedColormap(["red", "green", "blue"])
C.set_bad("k", alpha=0.5)
C.set_under("yellow")
C.set_over((0.1, 0.2, 0.3))
show("listed set_*", lambda: C(X))
show("listed getters", lambda: [C.get_bad(), C.get_under(), C.get_over()])
show("listed with_extremes over", lambda: C.with_extremes(over="white")(X))
show("listed constructor", lambda: ListedColormap(["red", "blue"], bad="cyan", under="k", over="w")(X))
show("segment constructor", lambda: LinearSegmentedColormap(
    "s", {"red": [(0, 0, 0), (1, 1, 1)], "green": [(0, 0, 0), (1, 0, 0)], "blue": [(0, 1, 1), (1, 0, 0)]}, N=4,
    under="orange")(X))
show("from_list", lambda: LinearSegmentedColormap.from_list("f", ["red", "blue"], N=3, bad="gray", over="lime")(X))
show("from_list getters", lambda: [LinearSegmentedColormap.from_list("f", ["red", "blue"], N=3).get_under(),
                                    LinearSegmentedColormap.from_list("f", ["red", "blue"], N=3).get_over()])
E = ListedColormap(["red", "blue"]).resampled(0)
show("empty", lambda: E(X))
show("empty with extremes", lambda: E.with_extremes(under="red", over="blue", bad="green")(X))
show("set_bad default", lambda: (V.copy().set_bad(), )[0])
D = V.copy()
D.set_bad()
show("set_bad default color", lambda: D.get_bad())
show("bad color invalid", lambda: V.with_extremes(bad="notacolor"))
