# matplotlib's colormap extremes (#5201): set_under, set_over and set_bad on ListedColormap,
# LinearSegmentedColormap and matplotlib's own colormaps; get_under, get_over and get_bad; their lookup of values
# below and above the range and NaN, with bytes and alpha (a "bad" color of all zeros kept so, another one taking
# alpha), integers and complex values, an empty table; the setters' errors and their PendingDeprecationWarning.
# test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py), which
# test/mpl-cmap-extremes.test.ts compares Sagebrush's with.
import copy
import warnings
import numpy as np
import matplotlib
from matplotlib.colors import ListedColormap, LinearSegmentedColormap


def show(label, f):
    try:
        r = f()
    except Exception as e:
        print(label, type(e).__name__, e)
        return
    print(label, np.round(np.asarray(r, dtype=float), 6).tolist())


with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    r = ListedColormap(['blue', 'red']).set_under('orange')
    ListedColormap(['blue', 'red']).set_over('orange')
    ListedColormap(['blue', 'red']).set_bad('orange')
    print("setters return", r)
    for x in w:
        print(x.category.__name__, x.message)
warnings.simplefilter("ignore")

for name, make in (("listed", lambda: ListedColormap(['blue', 'red'])),
                   ("segment", lambda: LinearSegmentedColormap.from_list('s', ['blue', 'red'], N=4)),
                   ("viridis", lambda: copy.copy(matplotlib.colormaps['viridis']))):
    c = make()
    show(name + " default under, over, bad", lambda: [c.get_under(), c.get_over(), c.get_bad()])
    show(name + " default lookup", lambda: c([-0.5, 0.0, 1.0, 1.5, np.nan]))
    c.set_under('orange')
    show(name + " under", lambda: c([-0.5, -np.inf, 0.0, 1.5, np.nan]))
    c.set_over('green', alpha=0.5)
    show(name + " over", lambda: c([-0.5, 1.0, 1.5, np.inf, np.nan]))
    show(name + " get_over", c.get_over)
    show(name + " ints", lambda: c(np.array([-1, 0, c.N - 1, c.N, 10**6])))
    show(name + " bytes", lambda: c(np.array([-1.0, 0.5, 2.0, np.nan]), bytes=True))
    show(name + " alpha, bad zeros", lambda: c(np.array([-1.0, 2.0, np.nan]), alpha=0.25))
    c.set_bad((0.1, 0.2, 0.3))
    show(name + " bad", lambda: [c(np.nan), c.get_bad()])
    show(name + " alpha, bad set", lambda: c(np.array([-1.0, 2.0, np.nan]), alpha=0.25))
    show(name + " alpha scalar bad", lambda: c(np.nan, alpha=0.25))
    show(name + " bytes, alpha, bad set", lambda: c(np.array([-1.0, 2.0, np.nan]), alpha=0.25, bytes=True))
    c.set_under()
    show(name + " under default 'k'", lambda: [c(-1.0), c.get_under()])
    c.set_bad((1, 0, 0, 0))
    show(name + " bad transparent red, alpha", lambda: c(np.array([np.nan, 0.5]), alpha=0.5))

C = ListedColormap(['blue', 'red'])
C.set_under('red')
show("complex", lambda: C(np.array([-1 + 0j, 2 + 0j, 2 - 1j, 0 - 1j])))
D = copy.copy(C)
D.set_under('green')
show("a copy's own", lambda: [C(-1.0), D(-1.0)])
show("bad color", lambda: C.set_under('notacolor'))
show("alpha above 1", lambda: C.set_over('red', alpha=2))
show("still", lambda: [C.get_under(), C.get_over()])
for name, make in (("empty listed", lambda: ListedColormap([])),
                   ("empty segment", lambda: LinearSegmentedColormap.from_list('e', ['blue', 'red'], N=0))):
    e = make()
    show(name, lambda: e([0.5, -1, 2, np.nan]))
    e.set_over('red')
    show(name + " over", lambda: e([0.5, -1, 2, np.nan]))
    e.set_under('blue')
    show(name + " under", lambda: e([0.5, -1, 2, np.nan]))

# (review round 1 of #9523: an empty table's over color after a setter, as matplotlib's table keeps it; getters
# reading the extremes, not a subclass's lookup; the setters' checks of a (color, alpha) pair and of booleans and
# array alphas, nothing kept when they refuse)
e = ListedColormap([])
e.set_bad('magenta')
show("empty: over before", e.get_over)
e.set_under('orange')
show("empty: over after set_under", e.get_over)
show("empty: lookup", lambda: e([0.5, 2, np.nan]))


class Half(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        return super().__call__(.5, alpha, bytes)


H = Half(['blue', 'red'])
H.set_under('orange')
H.set_over('green')
H.set_bad('magenta')
show("getters of a subclass", lambda: [H.get_under(), H.get_over(), H.get_bad()])
for w in ("under", "over", "bad"):
    for args in ((('red', .2),), (np.array([True, False, False]),), ('orange', np.array([.4])), ('orange', np.array(.4))):
        F = ListedColormap(['blue', 'red'])
        F.get_under()
        show("set_%s%r" % (w, args), lambda: getattr(F, "set_" + w)(*args))
        show("  then get_" + w, getattr(F, "get_" + w))
