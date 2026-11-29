import warnings
import numpy as np
# The NaN-ignoring functions (nansum, nanprod, nanmean, nanvar, nanstd, nanmedian, nanmax/nanmin, nanargmax/nanargmin,
# nancumsum/nancumprod, nanquantile/nanpercentile, nan_to_num) as NumPy's numpy/lib/_nanfunctions_impl.py computes
# them: values (signed zeros, complex parts), dtypes, warnings, errors, out= and in-place results, np.errstate.

n, p, m = np.nan, np.inf, -np.inf


def show(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            print(tag, "->", type(e).__name__, str(e).splitlines()[0][:100])
            return
    ws = [(x.category.__name__, str(x.message)) for x in w]
    if isinstance(r, tuple):
        print(tag, "->", repr(r), ws)
        return
    a = np.asarray(r)
    print(tag, "->", type(r).__name__, a.shape, a.dtype, repr(a.tolist()), ws)


def raising(f):
    def g():
        with np.errstate(invalid="raise"):
            return f()
    return g


# nan_to_num: complex parts, copy=False in place, scalars, broadcast and refused replacements
show("ntn complex", lambda: np.nan_to_num(np.array([complex(n, p)])))
show("ntn complex parts", lambda: np.nan_to_num(np.array([complex(p, m), complex(m, n), 1 + 2j]), nan=7, posinf=8, neginf=-9))
show("ntn complex64", lambda: np.nan_to_num(np.array([complex(p, m)], dtype=np.complex64)))
a = np.array([n, p, 1.0])
r = np.nan_to_num(a, copy=False)
print("ntn in place", r is a, a.tolist())
a = np.array([n, 2.0])
r = np.nan_to_num(a)
print("ntn copy", r is a, a.tolist(), r.tolist())
show("ntn read-only", lambda: np.nan_to_num(np.broadcast_to(n, (2,)), copy=False))
show("ntn list copy=False", lambda: np.nan_to_num([n], copy=False))
show("ntn scalar", lambda: np.nan_to_num(n))
show("ntn scalar inf", lambda: np.nan_to_num(p))
show("ntn int", lambda: np.nan_to_num(1))
show("ntn bool", lambda: np.nan_to_num(True))
show("ntn 0-d", lambda: np.nan_to_num(np.array(m)))
show("ntn broadcast nan", lambda: np.nan_to_num([n, 2], nan=[3, 4]))
show("ntn broadcast posinf", lambda: np.nan_to_num(np.array([[p, 1], [2, p]]), posinf=np.array([10, 20])))
show("ntn complex nan refused", lambda: np.nan_to_num(np.array([n]), nan=1j))
show("ntn complex array refused", lambda: np.nan_to_num(np.array([n]), nan=np.array([1j])))
show("ntn too wide", lambda: np.nan_to_num(np.array([n]), nan=[1, 2]))
show("ntn float32", lambda: np.nan_to_num(np.array([n, p, m], dtype=np.float32), posinf=1e30))
show("ntn int array", lambda: np.nan_to_num(np.array([1, 2])))

# nansum: initial in the reduction's dtype
show("nansum bool initial", lambda: np.nansum([0.], dtype=bool, initial=-1))
show("nansum f32 initial", lambda: np.nansum(np.array([1.], dtype=np.float32), initial=np.float64(1), dtype=np.float32))
show("nansum f32 nan initial", lambda: np.nansum(np.array([n, 1.], dtype=np.float32), initial=np.float64(1), dtype=np.float32))
show("nansum int8 initial", lambda: np.nansum(np.array([1.5, n]), dtype=np.int8, initial=2.7))
show("nansum axis keepdims", lambda: np.nansum(np.array([[1., n], [n, n]]), axis=1, keepdims=True))
show("nansum initial nan", lambda: np.nansum(np.array([1.]), initial=n))
o = np.zeros(2, dtype=np.float32)
show("nansum out", lambda: (np.nansum(np.array([[1., n], [2., 3.]]), axis=0, out=o) is o, o.tolist()))
show("sum bool initial", lambda: np.sum(np.array([0.]), dtype=bool, initial=-1))
show("add.reduce f32 initial", lambda: np.add.reduce(np.array([1.], dtype=np.float32), initial=np.float64(1)))

# nanprod: complex products from the identity 1
show("nanprod complex", lambda: np.nanprod([complex(1, p)]))
# (np.prod itself: the same values; its own invalid-value warning is not given)
show("prod complex", lambda: np.errstate(invalid="ignore")(np.prod)([complex(1, p)]))
show("prod complex axis", lambda: np.errstate(invalid="ignore")(np.prod)(np.array([[complex(1, p)], [2]]), axis=1))
show("prod complex -0", lambda: np.prod(np.array([complex(-0., -0.)])))
show("nanprod complex nan", lambda: np.nanprod(np.array([complex(n, 0), 2 + 1j])))

# nanvar/nanstd: an integer dtype, layouts, warnings
show("nanvar int16", lambda: np.nanvar(np.array([0, 1, 2]), dtype=np.int16))
show("nanvar int16 b", lambda: np.nanvar(np.array([0, 5, 9]), dtype=np.int16))
show("nanstd int16", lambda: np.nanstd(np.array([0, 1]), dtype=np.int16))
show("var int8 axis", lambda: np.var(np.array([[0, 5, 9], [1, 2, 4]]), dtype=np.int8, axis=1))
show("var bool", lambda: np.var(np.array([0, 5, 9]), dtype=bool))
show("std int16 axis refused", lambda: np.std(np.array([[0, 5]]), dtype=np.int16, axis=1))
B = np.broadcast_to(np.array([0, 1, 0], dtype="float32"), (2, 3))
show("nanvar broadcast", lambda: np.nanvar(B, axis=(0, 1), ddof=.5))
show("nanvar dense", lambda: np.nanvar(np.array([[0, 1, 0], [0, 1, 0]], dtype="float32"), axis=(0, 1), ddof=.5))
show("nanvar F", lambda: np.nanvar(np.asfortranarray(np.array([[1e-8, 1.25], [2.25, 1.25]])), axis=(1, 0), keepdims=True, ddof=.5))
show("nanvar T", lambda: np.nanvar(np.array([[1e-8, 2.25], [n, 1.25], [1.25, 1.25]]).T, axis=(1, 0), ddof=.5))
show("nanvar C", lambda: np.nanvar(np.array([[1e-8, 1.25], [2.25, 1.25]], order="C"), axis=(1, 0), keepdims=True, ddof=.5))
show("nanstd broadcast", lambda: np.nanstd(np.broadcast_to(np.array([-2.5, 1e-8, 0.], dtype=np.float32), (2, 3)), axis=(0, 1), ddof=.5))
show("nanvar c128", lambda: np.nanvar(np.array([0, .3 + .4j], dtype="complex128")))
show("nanvar dof", lambda: np.nanvar([1.0], ddof=1))
show("nanstd dof", lambda: np.nanstd([1.0], correction=1))
show("nanvar dof axis", lambda: np.nanvar(np.array([[1., n], [1., 2.]]), axis=1, ddof=1))
show("nanvar all nan", lambda: np.nanvar(np.array([n, n])))
show("nanvar mean", lambda: np.nanvar(np.array([1., n, 3.]), mean=np.array(2.)))
show("nanvar where", lambda: np.nanvar(np.array([[1., n, 3.], [4., 5., 9.]]), axis=1, where=np.array([True, True, False])))
show("nanvar int dtype refused", lambda: np.nanvar(np.array([1., n]), dtype=int))
show("nanvar both", lambda: np.nanvar(np.array([1., n]), ddof=1, correction=1))
o = np.zeros(2)
show("nanvar out", lambda: (np.nanvar(np.array([[1., n, 3.], [4., 5., 9.]]), axis=1, out=o) is o, o.tolist()))

# nanmedian: an all-NaN complex slice keeps its own NaN (one axis or none), or is NaN (a short axis), warned
show("nanmedian complex", lambda: np.nanmedian([complex(n, 0.0)]))
show("nanmedian complex axis", lambda: np.nanmedian([[complex(n, 0.0)], [2j]], axis=1))
show("nanmedian complex axis 2", lambda: np.nanmedian(np.array([[complex(n, 3.0), complex(n, 1)], [2j, n]]), axis=1))
show("nanmedian empty", lambda: np.nanmedian([n]))
show("nanmedian rows", lambda: np.nanmedian(np.array([[1., n, 3., 2.], [n, n, n, n], [5., 4., n, n]]), axis=1))
show("nanmedian rows 0", lambda: np.nanmedian(np.array([[1., n, 3., 2.], [n, n, n, n], [5., 4., n, n]]), axis=0))
show("nanmedian odd big", lambda: np.errstate(over="ignore")(np.nanmedian)(np.array([[1e308, n]]), axis=1))
show("nanmedian odd big 1-d", lambda: np.nanmedian(np.array([1e308, n])))
show("nanmedian f32", lambda: np.nanmedian(np.array([[1.5, n, 2.25]], dtype=np.float32), axis=1))
show("nanmedian keepdims", lambda: np.nanmedian(np.array([[1., n], [3., 4.]]), axis=0, keepdims=True))
show("nanmedian axes", lambda: np.nanmedian(np.arange(24.).reshape(2, 3, 4), axis=(0, 2)))
show("nanmedian int", lambda: np.nanmedian(np.array([[1, 2, 4]]), axis=1))
show("nanmedian zero-size", lambda: np.nanmedian(np.zeros((0, 2)), axis=0))
o = np.zeros(2)
show("nanmedian out", lambda: (np.nanmedian(np.array([[1., n], [3., 4.]]), axis=0, out=o) is o, o.tolist()))
L = np.full((2, 700), n)
L[0, :3] = [3., 1., 2.]
show("nanmedian long", lambda: np.nanmedian(L, axis=1))
LC = np.full((2, 700), complex(n, 5))
LC[0, :2] = [3., 1.]
show("nanmedian long complex", lambda: np.nanmedian(LC, axis=1))

# nanmax/nanmin: a sequence's signed zeros, all-NaN warnings
show("nanmax seq zeros", lambda: np.nanmax([0., -0.]))
show("nanmin seq zeros", lambda: np.nanmin([-0., 0.]))
show("nanmax array zeros", lambda: np.nanmax(np.array([0., -0.])))
show("nanmin array zeros", lambda: np.nanmin(np.array([0., -0.])))
show("nanmax array zeros 2", lambda: np.nanmax(np.array([-0., 0.])))
show("nanmin empty", lambda: np.nanmin([n]))
show("nanmax empty", lambda: np.nanmax([n]))
show("nanmax array empty", lambda: np.nanmax(np.array([n])))
show("nanmax array rows", lambda: np.nanmax(np.array([[n, 1.], [n, n]]), axis=1))
show("nanmax seq rows", lambda: np.nanmax([[n, 1.], [n, n]], axis=1))
show("nanmin seq keepdims", lambda: np.nanmin([[n, 1.], [n, n]], axis=1, keepdims=True))
show("nanmax seq initial", lambda: np.nanmax([n, 1.], initial=5))
show("nanmax ints", lambda: np.nanmax([1, 3, 2]))
show("nanmax no identity", lambda: np.nanmax(np.zeros(0)))

# nanargmax/nanargmin: keepdims and out
show("nanargmax keepdims", lambda: np.nanargmax([[n, 2]], axis=1, keepdims=True))
o = np.zeros(1, dtype=int)
show("nanargmin out", lambda: (np.nanargmin([[n, 2]], axis=1, out=o) is o, o.tolist()))
show("nanargmax all nan", lambda: np.nanargmax([n, n]))
show("nanargmin all nan axis", lambda: np.nanargmin(np.array([[n, 1.], [n, n]]), axis=1))
show("nanargmax plain", lambda: np.nanargmax(np.array([[1., n, 3.]])))

# nancumsum/nancumprod, nanquantile/nanpercentile
show("nancumsum", lambda: np.nancumsum([n, 2, n, 3]))
show("nancumprod", lambda: np.nancumprod([n, 2, n, 3]))
show("nancumsum axis", lambda: np.nancumsum(np.array([[n, 1.], [2., n]]), axis=0))
show("nanquantile", lambda: np.nanquantile([n, 2, 3], .5))
show("nanpercentile", lambda: np.nanpercentile([n, 2, 3], 50))
show("nanquantile q list", lambda: np.nanquantile(np.array([[n, 2., 3.], [4., n, n]]), [.25, .75], axis=1))
show("nanquantile keepdims", lambda: np.nanquantile(np.array([[n, 2., 3.], [4., n, 8.]]), .5, axis=1, keepdims=True))
show("nanquantile all nan", lambda: np.nanquantile(np.array([[n, n], [1., 2.]]), .5, axis=1))
show("nanquantile f32", lambda: np.nanquantile(np.array([n, 1.5, 2.25], dtype=np.float32), .5))
show("nanquantile method", lambda: np.nanquantile(np.array([n, 1., 2., 7.]), .4, method="lower"))
show("nanquantile range", lambda: np.nanquantile([1., 2.], 1.5))
show("nanpercentile range", lambda: np.nanpercentile([1., 2.], -1))
show("nanquantile complex", lambda: np.nanquantile([1j], .5))
show("nanquantile empty", lambda: np.nanquantile(np.zeros(0), .5))
o = np.zeros(2)
show("nanpercentile out", lambda: (np.nanpercentile(np.array([[n, 2., 3.], [4., n, 8.]]), 50, axis=1, out=o) is o, o.tolist()))
show("nanpercentile 0-d keepdims", lambda: np.nanpercentile(np.array(-0.75), 100, axis=(), keepdims=True))
show("nanquantile holes", lambda: np.nanquantile(np.array([n, 5., n, 1., 3., 2.]), [.2, .6], method="lower"))
show("nanmedian holes", lambda: np.nanmedian(np.array([n, 5., n, 1., 3., 2., 7.])))
show("nanpercentile axes", lambda: np.nanpercentile(np.arange(24.).reshape(2, 3, 4), 30, axis=(0, 2)))

# warnings, and np.errstate(invalid='raise')
show("nanmean empty", lambda: np.nanmean([n]))
show("nanmean rows", lambda: np.nanmean(np.array([[n, 1.], [n, n]]), axis=1))
show("nansum invalid", lambda: np.nansum([p, m]))
show("nansum raise", raising(lambda: np.nansum([p, m])))
show("nanprod raise", raising(lambda: np.nanprod([0., p])))
show("nanprod complex raise", raising(lambda: np.nanprod([complex(1, p)])))
show("nanvar raise", raising(lambda: np.nanvar([p])))
show("nanvar invalid", lambda: np.nanvar([p, 1.]))
show("nanvar sum raise", raising(lambda: np.nanvar([p, m])))
show("nanmean raise", raising(lambda: np.nanmean([p, m])))
show("nanmean empty raise", raising(lambda: np.nanmean([n])))
show("nanvar empty raise", raising(lambda: np.nanvar([n])))
show("nansum ignore", lambda: (lambda: [np.errstate(invalid="ignore").__enter__(), np.nansum([p, m])][1])())
np.seterr(invalid="warn")
