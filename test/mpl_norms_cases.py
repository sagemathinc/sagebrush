# matplotlib.colors' norms as matplotlib's (the Codex audit B36, F8 and F9): Normalize's inverse, autoscale,
# autoscale_None, scaled and process_value; LogNorm, TwoSlopeNorm and BoundaryNorm, with their errors, inverses and
# dtypes; and the norms in ScalarMappable.to_rgba and imshow (get_clim, a norm with vmin, norm='log').  matplotlib
# masks the values a norm can't map (LogNorm's nonpositive ones); Sagebrush has no masked arrays and gives NaN there,
# so the masked results are printed filled with NaN.  test/mpl-oracle.json records what CPython with matplotlib
# prints (test/mpl_oracle_gen.py), which test/mpl-norms.test.ts compares Sagebrush's with.
import warnings
import numpy as np
from matplotlib.colors import Normalize, LogNorm, TwoSlopeNorm, BoundaryNorm
warnings.simplefilter("ignore")
def show(label, f):
    try:
        r = f()
        dt = getattr(r, "dtype", None)
        if hasattr(r, "filled"):
            r = r.astype(float).filled(np.nan) if r.dtype.kind == "f" else r.filled(-999)
        a = np.asarray(r)
        print(label, type(r).__name__ if not hasattr(r, "shape") or a.ndim == 0 and not isinstance(r, np.ndarray) else "ndarray", dt if dt is not None else a.dtype, list(a.shape), np.round(a.astype(float), 12).tolist())
    except Exception as e:
        print(label, type(e).__name__, e)

# Normalize: inverse/autoscale/autoscale_None/scaled
n = Normalize(0, 2)
show("inverse list", lambda: n.inverse([0, 0.5, 1]))
show("inverse scalar", lambda: n.inverse(0.25))
show("inverse unscaled", lambda: Normalize().inverse(0.5))
def auto():
    m = Normalize(); m.autoscale([1, 3]); return (m.vmin, m.vmax, m.scaled())
show("autoscale", auto)
def auto_none():
    m = Normalize(vmin=0); m.autoscale_None([1, 3]); return (m.vmin, m.vmax)
show("autoscale_None", auto_none)
def auto_over():
    m = Normalize(5, 9); m.autoscale([1, 3]); return (m.vmin, m.vmax)
show("autoscale replaces", auto_over)
def auto_empty():
    m = Normalize(); m.autoscale([]); return (m.vmin, m.vmax, m.scaled())
show("autoscale empty", lambda: str(auto_empty()))
show("scaled", lambda: (Normalize().scaled(), Normalize(1).scaled(), Normalize(1, 2).scaled()))
show("process_value", lambda: Normalize.process_value([1, 2])[0])

# LogNorm
show("lognorm", lambda: LogNorm(1, 100)([1, 10, 100]))
show("lognorm scalar", lambda: LogNorm(1, 100)(10))
show("lognorm nonpositive", lambda: LogNorm(1, 100)([0, -1, 1000, 0.1]))
show("lognorm clip", lambda: LogNorm(1, 100, clip=True)([0.1, 1000, 10]))
show("lognorm auto", lambda: LogNorm()([0, -5, 2, 20, 200]))
def lnauto():
    m = LogNorm(); m([0, -5, 2, 20]); return (m.vmin, m.vmax)
show("lognorm auto bounds", lnauto)
show("lognorm all nonpositive", lambda: LogNorm()([-1, 0]))
show("lognorm inverse", lambda: LogNorm(1, 100).inverse([0, 0.5, 1]))
show("lognorm inverse scalar", lambda: LogNorm(1, 100).inverse(0.25))
show("lognorm bad vmin", lambda: LogNorm(0, 10)([1, 5]))
show("lognorm vmin > vmax", lambda: LogNorm(10, 1)([1, 5]))
show("lognorm equal", lambda: LogNorm(5, 5)([1, 5, 9]))
show("lognorm int", lambda: LogNorm(1, 1000)(np.array([1, 10, 100], dtype=np.int64)))
# (the top endpoint in float32 is 1 or 1 + 2**-23 by numpy's CPU dispatch of log10, so it is printed to 6 places)
show("lognorm float32", lambda: LogNorm(1, 100)(np.array([1, 10], dtype=np.float32)))
show("lognorm float32 top", lambda: np.round(LogNorm(1, 100)(np.array([100], dtype=np.float32)).astype(float), 6))

# TwoSlopeNorm
show("twoslope", lambda: TwoSlopeNorm(0, -1, 1)([-1, 0, 1]))
show("twoslope asym", lambda: TwoSlopeNorm(0, -4, 1)([-4, -2, 0, 0.5, 1, 2, -5]))
show("twoslope scalar", lambda: TwoSlopeNorm(0, -1, 1)(0.5))
show("twoslope auto", lambda: TwoSlopeNorm(0)([-2, 1, 4]))
def tsauto():
    m = TwoSlopeNorm(0); m([1, 4]); return (m.vmin, m.vmax)
show("twoslope auto all above", tsauto)
show("twoslope order", lambda: TwoSlopeNorm(2, 0, 1))
show("twoslope order 2", lambda: TwoSlopeNorm(0, 0, 1))
show("twoslope inverse", lambda: TwoSlopeNorm(0, -4, 1).inverse([0, 0.25, 0.5, 1, 2]))
show("twoslope vcenter", lambda: TwoSlopeNorm(0.5, 0, 1).vcenter)

# BoundaryNorm
show("boundary", lambda: BoundaryNorm([0, 1, 2], 3)([0, 0.5, 1, 2]))
show("boundary 2 colors", lambda: BoundaryNorm([0, 1, 2], 2)([-1, 0, 0.5, 1, 1.5, 2, 5]))
show("boundary many colors", lambda: BoundaryNorm([0, 1, 2, 3], 256)([0, 1, 2, 2.9, 3]))
show("boundary one region", lambda: BoundaryNorm([0, 1], 5)([0, 0.5, 1]))
show("boundary clip", lambda: BoundaryNorm([0, 1, 2], 4, clip=True)([-1, 0.5, 5]))
show("boundary extend both", lambda: BoundaryNorm([0, 1, 2], 6, extend="both")([-1, 0.5, 1.5, 5]))
show("boundary extend min", lambda: BoundaryNorm([0, 1, 2], 3, extend="min")([-1, 0.5, 1.5, 5]))
show("boundary scalar", lambda: BoundaryNorm([0, 1, 2], 3)(1.5))
show("boundary nan", lambda: BoundaryNorm([0, 1, 2], 3)([np.nan, 1.0]))
show("boundary too few colors", lambda: BoundaryNorm([0, 1, 2, 3], 2))
show("boundary one boundary", lambda: BoundaryNorm([0], 2))
show("boundary clip extend", lambda: BoundaryNorm([0, 1], 2, clip=True, extend="max"))
show("boundary inverse", lambda: BoundaryNorm([0, 1], 2).inverse(0.5))
show("boundary attrs", lambda: (BoundaryNorm([0, 1, 2], 4).N, BoundaryNorm([0, 1, 2], 4).Ncmap, BoundaryNorm([0, 1, 2], 4).vmin, BoundaryNorm([0, 1, 2], 4).vmax))
show("boundary float32 endpoint", lambda: BoundaryNorm([0, 0.5, 0.7], 4)(np.array([0.7], dtype=np.float32)))
show("boundary float32 inner", lambda: BoundaryNorm([0, 0.5, 0.7], 4)(np.array([0.5, 0.6, 0.1], dtype=np.float32)))
show("boundary nonmonotonic", lambda: BoundaryNorm([0, 2, 1, 3], 3)([0.5, 1.5, 2.5]))
show("boundary decreasing", lambda: BoundaryNorm([3, 2, 1, 0], 3)([0.5, 1.5]))
show("boundary int16 overflow", lambda: BoundaryNorm([0, 1], 32768)([0.5, 1]))
show("boundary int16 overflow, none at the top", lambda: BoundaryNorm([0, 1], 32768)([0.5]))
show("boundary 32767", lambda: BoundaryNorm([0, 1], 32767)([0.5, 1]))
show("boundary 2d", lambda: BoundaryNorm([0, 1, 2], 3)(np.array([[0.5, 1.5], [3, -1]])))
show("lognorm equal scalar", lambda: LogNorm(5, 5)(5))
show("lognorm autoscaled scalar", lambda: LogNorm()(5))
show("lognorm equal list", lambda: LogNorm(5, 5)([5, 6]))

# in ScalarMappable and imshow
import matplotlib.pyplot as plt
import matplotlib.cm as cm
from matplotlib.colors import ListedColormap
C = ListedColormap(["red", "blue"])
show("mappable lognorm", lambda: cm.ScalarMappable(norm=LogNorm(1, 100), cmap=C).to_rgba([1, 9, 11, 100]))
show("mappable boundarynorm", lambda: cm.ScalarMappable(norm=BoundaryNorm([0, 1, 2], 2), cmap=C).to_rgba([0.5, 1.5, -1, 3]))
def fresh():
    m = cm.ScalarMappable(cmap="viridis"); out = m.to_rgba([0., 1.]); return np.round(out, 6)
show("mappable autoscaled on use", fresh)
def fresh_clim():
    m = cm.ScalarMappable(cmap="viridis"); m.to_rgba([40., 50.]); return np.array(m.get_clim())
show("mappable autoscaled on use, clim", fresh_clim)
def clim(norm, data, **kw):
    fig, ax = plt.subplots(); im = ax.imshow(data, norm=norm, **kw); out = im.get_clim(); plt.close(fig)
    return "%r" % (out,)
show("imshow lognorm clim, ints", lambda: clim(LogNorm(), [[-1, 1, 10, 100]]))
show("imshow lognorm clim, floats", lambda: clim(LogNorm(), [[-1., 1., 10., 100.]]))
show("imshow normalize clim", lambda: clim(Normalize(), [[1., 3.]]))
show("imshow twoslope clim", lambda: clim(TwoSlopeNorm(0), [[-2., 1., 4.]]))
show("imshow boundary clim", lambda: clim(BoundaryNorm([0, 1, 2], 256), [[0.5, 1.5]]))
show("imshow norm with vmin", lambda: clim(Normalize(), [[1., 3.]], vmin=0))
show("imshow norm 'log'", lambda: clim("log", [[1., 3.]]))
show("imshow norm 'log' with bounds", lambda: clim("log", [[1., 10.]], vmin=1, vmax=100))
show("imshow norm 'linear' with bounds", lambda: clim("linear", [[1., 10.]], vmin=0, vmax=100))
show("imshow every value masked, TwoSlopeNorm", lambda: clim(TwoSlopeNorm(0), [[np.nan, -np.inf]]))
def live_clim():
    n = LogNorm(1, 10); fig, ax = plt.subplots(); im = ax.imshow([[1, 10]], norm=n); n.vmax = 100; out = "%r" % (im.get_clim(),); plt.close(fig)
    return out
show("imshow get_clim after the norm changes", live_clim)
show("boundary repeated infinities", lambda: BoundaryNorm([-np.inf, -np.inf, 0, np.inf], 3)([-1., 1.]))


# a custom norm given an array; set_array of values none finite (and of none); NaN in BoundaryNorm's values and
# boundaries; an RGB image with a norm and vmin
class TenthNorm(Normalize):
    def __call__(self, values, clip=None):
        return values.astype(float) / 10
show("custom norm array", lambda: cm.ScalarMappable(norm=TenthNorm(0, 10), cmap=ListedColormap(["red", "blue"])).to_rgba([1, 6]))
def nonfinite(norm):
    def f():
        m = cm.ScalarMappable(norm=norm); m.set_array([np.inf, -np.inf]); return np.array(m.get_clim(), dtype=float)
    return f
show("set_array nonfinite twoslope", nonfinite(TwoSlopeNorm(0)))
show("set_array nonfinite normalize", nonfinite(Normalize()))
def none_at_all():
    m = cm.ScalarMappable(); m.set_array([]); return m.get_clim()
print("set_array empty", none_at_all())
show("boundary nan decreasing", lambda: BoundaryNorm([2, 1, 0], 2)(np.nan))
show("boundary nan boundary", lambda: BoundaryNorm([0, 1, np.nan], 3)(np.array([0.5, 1.5, np.nan])))
show("boundary nan values", lambda: BoundaryNorm([2, 1, 0], 5, extend="both")(np.array([-1, 0, 1, 1.5, 2, 3, np.nan])))
import matplotlib.pyplot as plt
show("rgb imshow norm and vmin", lambda: plt.imshow([[[1., 0., 0.]]], norm=LogNorm(1, 10), vmin=1, vmax=10).get_clim())
# set_array of values none finite through TwoSlopeNorm's own autoscaling; of no values through LogNorm
show("set_array nonfinite twoslope center 1", nonfinite(TwoSlopeNorm(1)))
def log_empty():
    m = cm.ScalarMappable(norm=LogNorm()); m.set_array([]); return np.array(m.get_clim(), dtype=float)
show("set_array empty lognorm", log_empty)
# a custom norm's autoscale_None given the array in its shape (empty, none finite, all finite)
class RowMean(Normalize):
    def autoscale_None(self, A):
        super().autoscale_None(np.mean(A, axis=1))
def row_mean(v):
    def f():
        m = cm.ScalarMappable(norm=RowMean()); m.set_array(v); return m.get_clim()
    return f
for label, v in (("empty", np.empty((0, 2))), ("none finite", [[np.nan, np.inf], [-np.inf, np.nan]]), ("finite", [[1.0, 3.0], [5.0, 7.0]])):
    try:
        print("custom norm set_array, " + label, row_mean(v)())
    except Exception as e:
        print("custom norm set_array, " + label, type(e).__name__, e)
# values none finite through a subclass's own autoscale_None (filling 1 to 10), and a TwoSlopeNorm subclass
class Filling(Normalize):
    def autoscale_None(self, A):
        if self.vmin is None:
            self.vmin = 1.0
        if self.vmax is None:
            self.vmax = 10.0
class TwoSlopeSub(TwoSlopeNorm):
    pass
for label, n in (("filling subclass", Filling()), ("TwoSlopeNorm subclass", TwoSlopeSub(1))):
    m = cm.ScalarMappable(norm=n); m.set_array([[np.nan, np.inf], [-np.inf, np.nan]]); print("none finite, " + label, m.get_clim())
# values none finite in float32: the subclass's autoscale_None given float32
class Eps32(Normalize):
    def autoscale_None(self, A):
        if A.dtype != np.float32:
            raise TypeError("expected float32")
        e = float(np.finfo(A.dtype).eps)
        self.vmin, self.vmax = -e, e
m = cm.ScalarMappable(norm=Eps32()); m.set_array(np.array([[np.nan, np.inf]], dtype=np.float32)); print("none finite float32", m.get_clim())
