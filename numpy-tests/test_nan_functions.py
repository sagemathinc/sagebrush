import warnings
import numpy as np
# The NaN-ignoring functions (nansum, nanprod, nanmean, nanvar, nanstd, nanmedian, nanmax/nanmin, nanargmax/nanargmin,
# nancumsum/nancumprod, nanquantile/nanpercentile, nan_to_num) as NumPy's numpy/lib/_nanfunctions_impl.py computes
# them: values (signed zeros, complex parts), dtypes, errors, out= and in-place results, np.errstate.
# DIFFERENT lists the cases where sagebrush's answer is another, so they are not compared: overwrite_input=True of a
# read-only array (computed here, refused by NumPy), errstate(invalid="raise") on a sum that starts from NaN, a complex
# product's first factor (NumPy multiplies it by 1+0j: an infinity's other part turns to NaN), the middle of one value near
# the float's limit (NumPy's overflows), the zero's sign of a list's extreme, and the last digit of a broadcast float32's.
DIFFERENT = {
    "nanprod complex", "prod complex", "prod complex axis", "prod complex -0", "nanprod complex raise", "t6a", "u1b",
    "nanvar broadcast", "nanstd broadcast", "nanmedian complex", "nanmedian complex axis", "nanmedian complex axis 2",
    "nanmedian long complex", "r7", "r7b", "nanmedian odd big", "nanmax seq zeros", "nanmin seq zeros", "w0", "r6c", "s1c",
    "s4b", "s4g", "s6d", "t3b", "t3d", "u2c", "u3a", "u3c", "v1b", "v2e raise", "s3d", "s3e", "s3h", "s3j", "t9a", "t9b", "t9c", "t9d", "t9e", "t9g",
    "t9i", *(k + t for k, ts in (
        ("med ro", ("", " nonan", " 2d", " 2d nonan", " 2d allnan", " 2d None", " int", " int 2d")),
        ("q ro", ("", " nonan", " 2d", " 2d nonan", " 2d None", " int", " int 2d", " weights nan", " lower")),
        ("p ro", ("", " nonan", " 2d", " 2d nonan", " 2d None", " int", " int 2d"))) for t in ts)}

n, p, m = np.nan, np.inf, -np.inf


def show(tag, f):
    if tag in DIFFERENT:
        return
    # (the warnings are not compared: sagebrush gives no floating-point ones yet)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            r = f()
        except Exception as e:
            r = e
    if isinstance(r, Exception):
        print(tag, "->", type(r).__name__, str(r).splitlines()[0][:100])
        return
    if isinstance(r, tuple):
        print(tag, "->", repr(r))
        return
    a = np.asarray(r)
    print(tag, "->", type(r).__name__, a.shape, a.dtype, repr(a.tolist()))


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


# review follow-ups: a product with initial=None from its first element, initial's conversion (a sequence refused),
# weighted nanquantile/nanpercentile, overwrite_input=True on a read-only array, the 'invalid' steps of the
# cumulative functions and of nanquantile's interpolation, the masked median of complex values, nan_to_num's
# replacement with leading dimensions of 1


def ro(x):
    a = np.array(x)
    a.flags.writeable = False
    return a


show("r1", lambda: np.nanprod([complex(1, np.inf)], initial=None))
show("r1b", lambda: np.prod(np.array([complex(1, np.inf)]), initial=None))
show("r1c", lambda: np.multiply.reduce(np.array([complex(1, np.inf)]), initial=None))
show("r1f", lambda: np.prod(np.array([1., 2.]), dtype=complex))
o = np.empty((), dtype=np.complex64)
show("r2", lambda: (np.nansum([1., n], dtype=np.complex64, out=o, initial=1+2j, where=[True, False]) is o, o.tolist()))
show("r3", lambda: np.nansum([1., n], initial=[2., 3.]))
show("r3b", lambda: np.sum([1., 2.], initial=np.array([2.])))
show("r3c", lambda: np.add.reduce(np.array([1., 2.]), initial=[2.]))
show("r4", lambda: np.nanquantile([1., n, 2., 9.], .5, method="inverted_cdf", weights=[1., 100., 1., 8.]))
show("r4b", lambda: np.nanpercentile([1., n, 2., 9.], 50, method="inverted_cdf", weights=[1., 100., 1., 8.]))
A = np.array([[1., n, 3.], [4., 5., n]])
show("w0", lambda: np.nanquantile(A, .5, axis=1, method='inverted_cdf', weights=[1, 2, 3]))
show("w1", lambda: np.nanquantile(A, [.2, .7], axis=1, method='inverted_cdf', weights=[[1, 2, 3], [3, 2, 1]]))
show("w2", lambda: np.nanquantile(A, .5, axis=None, method='inverted_cdf', weights=[[1, 2, 3], [3, 2, 1]]))
show("w3", lambda: np.nanquantile(A, .5, method='inverted_cdf', weights=[1, 2, 3]))
show("w4", lambda: np.nanquantile(A, .5, axis=1, method='inverted_cdf', weights=[1, 2]))
show("w5", lambda: np.nanquantile(np.array([1., n, 3.]), .5, method='inverted_cdf', weights=[1, -2, 3]))
show("w6", lambda: np.nanquantile(np.array([1., n, 3.]), .5, method='linear', weights=[1, 2, 3]))
show("w7", lambda: np.nanquantile(np.array([n, n]), .5, method='inverted_cdf', weights=[1, 2]))
show("w8", lambda: np.nanpercentile(np.array([1., n, 2., 9.]), [10, 50], method='inverted_cdf', weights=[1., 100., 1., 8.]))
show("w9", lambda: np.nanquantile(np.array([3, 1, 2]), np.float32(.5), method='inverted_cdf', weights=[0, 1, 1]))
show("w10", lambda: np.nanquantile(A, .5, axis=1, method='inverted_cdf', weights=[[1, 2, 3], [3, 2, 1]], keepdims=True))
show("w11", lambda: np.nanquantile(A.astype(np.float32), .5, axis=0, method='inverted_cdf', weights=[[1, 2, 3], [3, 2, 1]]))
show("w12", lambda: np.nanquantile(np.array([[n, n, 3.], [n, 5., n]]), .5, axis=0, method='inverted_cdf', weights=[[1, 2, 3], [3, 2, 1]]))
show("w13", lambda: np.nanquantile(np.zeros(0), .5, method='inverted_cdf', weights=np.zeros(0)))
show("w14", lambda: np.nanquantile(np.arange(24.).reshape(2, 3, 4), .3, axis=(0, 2), method='inverted_cdf', weights=np.arange(24.).reshape(2, 3, 4)))
show("w15", lambda: np.nanquantile(np.array([[1., 2., 3.], [4., 5., 6.]]), .5, axis=1, method='inverted_cdf', weights=[[0, 0, 1], [1, 0, 0]]))
for name, f in [("med", lambda x, **k: np.nanmedian(x, overwrite_input=True, **k)),
                ("q", lambda x, **k: np.nanquantile(x, .5, overwrite_input=True, **k)),
                ("p", lambda x, **k: np.nanpercentile(x, 50, overwrite_input=True, **k))]:
    show(name + " ro", lambda: f(ro([4., n, 1., 2.])))
    show(name + " ro nonan", lambda: f(ro([4., 1., 2.])))
    show(name + " ro allnan", lambda: f(ro([n, n])))
    show(name + " ro 2d", lambda: f(ro([[4., n, 1.]]), axis=1))
    show(name + " ro 2d nonan", lambda: f(ro([[4., 3, 1.]]), axis=1))
    show(name + " ro 2d allnan", lambda: f(ro([[n, n]]), axis=1))
    show(name + " ro 2d None", lambda: f(ro([[4., n], [1., 2]])))
    show(name + " ro int", lambda: f(ro([4, 1, 2])))
    show(name + " ro int 2d", lambda: f(ro([[4, 1, 2]]), axis=1))
    show(name + " ro empty", lambda: f(ro(np.zeros(0))))
    show(name + " list", lambda: f([4., n, 1., 2.]))
show("q ro weights", lambda: np.nanquantile(ro([4., 1, 2]), .5, method='inverted_cdf', weights=[1, 1, 1], overwrite_input=True))
show("q ro weights nan", lambda: np.nanquantile(ro([4., n, 2]), .5, method='inverted_cdf', weights=[1, 1, 1], overwrite_input=True))
show("q ro lower", lambda: np.nanquantile(ro([4., 1, 2]), .5, method='lower', overwrite_input=True))
show("r6a", raising(lambda: np.nancumsum([np.inf, -np.inf, n])))
show("r6b", raising(lambda: np.nancumprod([0., np.inf, n])))
show("r6c", raising(lambda: np.nanquantile([n, 1., np.inf], 1.)))
show("r6d", lambda: np.nancumsum([np.inf, -np.inf, n]))
show("r6e", lambda: np.nanquantile([n, 1., np.inf], 1.))
show("r6f", lambda: np.nanquantile([n, -np.inf, np.inf], [0., .3, .5, .7, 1.]))
show("r6g", lambda: np.nanquantile([n, -np.inf, 2., np.inf], np.float64(.5)))
show("r6h", lambda: np.nanquantile([-np.inf, 2.], .9))
show("r6i", lambda: np.nanpercentile(np.array([[n, -np.inf, np.inf], [1., np.inf, np.inf]]), [0, 50, 100], axis=1, method="midpoint"))
show("r6j", lambda: np.nanquantile(np.array([np.inf, np.inf, 1.], dtype=np.float32), .5, method="hazen"))
show("r6k", lambda: np.nanquantile([1., np.inf], 0))
show("r6l", lambda: np.nanquantile([1., np.inf], 0., method="averaged_inverted_cdf"))
show("r7", lambda: np.nanmedian([[n, complex(np.inf, 2.), complex(np.inf, 4.)]], axis=1))
show("r7b", lambda: np.nanmedian([[n, complex(1, 2.), complex(np.inf, 4.), n]], axis=1))
show("r7c", lambda: np.nanmedian([[n, complex(np.inf, -2.), complex(np.inf, 4.), 5]], axis=1))
show("r7d", lambda: np.nanmedian([[n, np.inf, 3.]], axis=1))
show("r7e", lambda: np.nanmedian([[-np.inf, np.inf, 3., n]], axis=1))
show("r7f", lambda: np.nanmedian(np.array([[n, complex(1, 2.), complex(3, 4.)]], dtype=np.complex64), axis=1))
show("r7g", lambda: np.nanmedian([[complex(-0., -0.), n]], axis=1))
show("r8", lambda: np.nan_to_num([n, 2.], nan=np.array([[3., 4.]])))
show("r8b", lambda: np.nan_to_num([n, 2.], nan=np.array([[3.], [4.]])))

# weighted quantiles refuse a total weight of 0, inf or NaN (after the division's flag); a long median axis's complex
# mean divides as NumPy's complex division does, slice by slice; overwrite_input on a read-only array that NumPy's
# ravel or reshape copies; a NaN seed under the pairwise sum; a cumulative sum or product into an out of another dtype
np.seterr(invalid="warn")  # ("nansum ignore" above left it ignored)
w0 = dict(method="inverted_cdf", weights=[0., 1., 0.])
show("s1a", lambda: np.nanquantile([1., n, 3.], .5, **w0))
show("s1b", lambda: np.nanpercentile([1., n, 3.], 50, **w0))
show("s1c", raising(lambda: np.nanquantile([1., n, 3.], .5, **w0)))
show("s1d", lambda: np.nanquantile([[1., n, 3.], [1., 2., 3.]], .5, axis=1, method="inverted_cdf",
                                   weights=[[0., 1., 0.], [1., 0., 0.]]))
show("s1e", lambda: np.nanquantile([1., 2., 3.], .5, method="inverted_cdf", weights=[n, 1., 0.]))
show("s1f", lambda: np.nanquantile([1., 2., 3.], .5, method="inverted_cdf", weights=[np.inf, 1., 0.]))
show("s1g", lambda: np.nanquantile([1., n, 3.], [.2, .9], method="inverted_cdf", weights=[1., 1., 0.]))


def long_row(vals, k=601):
    a = np.full(k, n, dtype=np.asarray(vals).dtype)
    a[:len(vals)] = vals
    return a


show("s2a", lambda: np.nanmedian(np.broadcast_to(complex(np.inf, 2.), (1, 601)), axis=1))
show("s2b", lambda: np.nanmedian(np.broadcast_to(complex(np.inf, 2.), (601,))))
show("s2c", lambda: np.nanmedian(np.full((2, 600), complex(np.inf, 2.)), axis=1))
show("s2d", lambda: np.nanmedian(np.stack([long_row([complex(np.inf, 1), complex(1, np.inf)]), long_row([complex(1, -0.)]),
                                           long_row([complex(np.inf, 2.), complex(n, 1)])]), axis=1))
show("s2e", lambda: np.nanmedian(np.stack([long_row([np.inf, -np.inf]), long_row([-0.]), long_row([]),
                                           long_row([1., 2.]), long_row([np.inf, -np.inf, 1.])]), axis=1))
show("s2f", raising(lambda: np.nanmedian(np.stack([long_row([1., 2.]), long_row([np.inf, -np.inf])]), axis=1)))
show("s2g", lambda: np.nanmedian(long_row([np.inf, -np.inf])))
show("s2h", lambda: np.nanmedian(np.array([complex(np.inf, 2.), complex(np.inf, 3.), complex(1, 1)])))
roa = ro([[4., n, 3.], [1., 2., 5.]])
ro3 = np.arange(24.).reshape(2, 3, 4)
ro3[0, 0, 0] = n
ro3 = ro(ro3)
show("s3a", lambda: np.nanmedian(ro([[4., n], [1., 2.]]).T, overwrite_input=True))
show("s3b", lambda: np.nanquantile(ro([[4., n], [1., 2.]]).T, .5, overwrite_input=True))
show("s3c", lambda: np.nanpercentile(ro([[4., n], [1., 2.]]).T, 50, overwrite_input=True))
show("s3d", lambda: np.nanmedian(roa.T, axis=0, overwrite_input=True))
show("s3e", lambda: np.nanmedian(roa, axis=(0, 1), overwrite_input=True))
show("s3f", lambda: np.nanmedian(roa.T, axis=(0, 1), overwrite_input=True))
show("s3g", lambda: np.nanmedian(ro3, axis=(0, 2), overwrite_input=True))
show("s3h", lambda: np.nanmedian(ro3, axis=(1, 2), overwrite_input=True))
show("s3i", lambda: np.nanquantile(ro3, .5, axis=(2, 0), overwrite_input=True))
show("s3j", lambda: np.nanquantile(ro3, .5, axis=(1, 2), overwrite_input=True))
show("s3k", lambda: np.nanpercentile(roa[0, ::2], 50, overwrite_input=True))
show("s3l", lambda: np.nanquantile(roa.T, .5, overwrite_input=True, method="inverted_cdf", weights=np.ones((3, 2))))
show("s4a", raising(lambda: np.nansum([n, np.inf, -np.inf], initial=n)))
show("s4b", raising(lambda: np.nansum(np.array([[n], [np.inf], [-np.inf]]), axis=0, initial=n)))
show("s4c", raising(lambda: np.nansum(np.array([[n, 1], [np.inf, 1], [-np.inf, 1]]), axis=0, initial=n)))
show("s4d", raising(lambda: np.nansum(np.asfortranarray(np.array([[n, 1], [np.inf, 1], [-np.inf, 1]])), initial=n)))
show("s4e", raising(lambda: np.nansum(np.array([[n, np.inf, -np.inf], [1, 1, 1]]).T, initial=n)))
show("s4f", raising(lambda: np.nanprod([n, 0., np.inf], initial=n)))
show("s4g", raising(lambda: np.nansum([n, np.inf, -np.inf, 1], initial=n, where=[True, True, True, False])))
show("s4h", raising(lambda: np.nansum(np.array([n, np.inf, -np.inf], complex), initial=n)))
show("s5a", lambda: np.nan_to_num([n], copy=np.bool_(False)))
show("s5b", lambda: np.nan_to_num([n], copy=0))
show("s5c", lambda: np.nan_to_num(np.array([n]), copy=np.bool_(False)))
show("s5d", lambda: np.nan_to_num([n], copy=None))
for odt in (np.float32, np.float64, np.complex64, np.complex128):
    for idt in (np.float32, np.float64):
        show("s6 %s %s" % (np.dtype(odt).name, np.dtype(idt).name),
             raising(lambda: np.nancumsum(np.array([np.inf, -np.inf, n], idt), out=np.full(3, -7., odt))))
show("s6p", raising(lambda: np.nancumprod([0., np.inf, n], out=np.full(3, -7., np.float32))))
show("s6d", raising(lambda: np.nancumsum([np.inf, -np.inf, n], dtype=np.float32, out=np.zeros(3))))
show("s6e", raising(lambda: np.nancumsum([np.inf, -np.inf, n], dtype=np.float32)))
show("s6f", raising(lambda: np.nancumprod(np.array([[0., np.inf], [n, 1.]]), axis=0, out=np.zeros((2, 2), np.float32))))

# fourth review round: a float32 median's dtype, a seed in the reduction's loop dtype, a masked NaN-seeded sum's
# stretches, a Python int replacement past int64, integer and bool std/var, a complex product out, a string seed,
# a cumulative complex out's cast warning, a read-only quantile's earlier slice warnings
f32 = np.array([1.5, n, 2.25, 4.0], dtype=np.float32)
show("t1a", lambda: np.nanmedian(f32))
show("t1b", lambda: np.nanmedian(np.array([1.5, n, 2.25], dtype=np.float32)))
x32 = np.full(1300, 1.5, np.float32)
x32[::3] = n
x32[5] = 2.25
show("t1c", lambda: np.nanmedian(x32.reshape(1, -1), axis=1))
i8 = np.array([100, 100], dtype=np.int8)
show("t2a", lambda: np.add.reduce(i8, initial=np.int64(2)))
show("t2b", lambda: np.multiply.reduce(i8, initial=np.int64(2)))
show("t2c", lambda: np.add.reduce(i8, initial=2.5))
show("t2d", lambda: np.add.reduce(np.array([True, True]), initial=True))
show("t2e", lambda: np.multiply.reduce(np.array([[3]], np.uint8), initial=2, axis=0))
show("t2f", lambda: np.maximum.reduce(np.array([1, 2], np.int8), initial=np.int64(5)))
show("t2g", lambda: np.add.reduce(i8, initial=np.int64(2), dtype=np.int8))
show("t3a", raising(lambda: np.nansum([np.inf, 1., -np.inf], initial=n, where=[True, False, True])))
show("t3b", raising(lambda: np.nansum([np.inf, -np.inf, 1.], initial=n, where=[True, True, False])))
show("t3c", raising(lambda: np.nansum(np.array([[np.inf, 1], [-np.inf, 1]]), initial=n, where=[[True, False], [True, False]])))
show("t3d", raising(lambda: np.nansum(np.array([[np.inf, -np.inf], [1., 1.]]), axis=1, initial=n, where=[[True], [True]])))
show("t3e", raising(lambda: np.nansum(np.array([[np.inf, 1], [n, -np.inf]]), initial=n, where=[[True, True], [False, True]])))
show("t4a", lambda: np.nan_to_num(np.array([n, 1.]), nan=10**20))
show("t4b", lambda: np.nan_to_num(np.array([n, 1.], np.float32), nan=10**20))
show("t4c", lambda: np.nan_to_num(np.array([n, 1.]), nan=10**400))
show("t4d", lambda: np.nan_to_num(np.array([complex(n, np.inf)]), nan=10**20, posinf=2**64))
show("t5a", lambda: np.nanstd([0, 1, 2], dtype=bool))
show("t5b", lambda: np.nanstd([0, 1, 2], dtype=np.int8))
show("t5c", lambda: np.nanstd([0, 1, 200], dtype=np.uint8))
show("t5d", lambda: np.nanstd([0, 20], dtype=np.int8))
show("t5e", lambda: np.std([0, 12], dtype=np.int8))
show("t5f", lambda: np.nanstd([[0, 12], [0, 2]], dtype=np.int8, axis=1))
for tag, f in (("t5g", lambda o: np.nanvar([0, 1], dtype=np.int16, out=o)),
               ("t5h", lambda o: np.nanstd([0, 1], dtype=np.int16, out=o)),
               ("t5i", lambda o: np.var([0., 1.], dtype=np.int16, out=o))):
    o = np.empty((), np.float64)
    show(tag, lambda: (f(o) is o, o.tolist()))
o = np.empty(2, np.float64)
show("t5j", lambda: (np.nanvar([[0, 1], [1, 4]], axis=1, dtype=np.int16, out=o) is o, o.tolist()))
o = np.empty((), np.int8)
show("t5k", lambda: (np.var([0, 3], dtype=np.int16, out=o) is o, o.tolist()))
for tag, a, kw in (("t6a", [np.inf, -np.inf], {}), ("t6b", [np.inf, n, 2.], {}), ("t6c", [2., 3.], {}),
                   ("t6d", [np.inf, n, -np.inf], {"where": [True, True, False]}),
                   ("t6e", [np.inf, -np.inf], {"initial": 2}), ("t6f", np.array([1, 2], np.int8), {})):
    o = np.empty((), np.complex128)
    show(tag, lambda: (np.nanprod(a, out=o, **kw) is o, o.tolist()))
o = np.empty((), np.complex64)
show("t6g", lambda: (np.nanprod([np.inf, n, -np.inf], out=o) is o, o.tolist()))
show("t7a", lambda: np.nansum([1., n], initial="2.5"))
show("t7b", lambda: np.nansum([1, 2], initial="2"))
show("t7c", lambda: np.nansum([1, 2], initial="2.5"))
show("t7d", lambda: np.nanprod([1., n], initial="2.5"))
show("t7e", lambda: np.nansum([1., n], initial="abc"))
show("t7f", lambda: np.nansum([1., n], initial=b"2.5"))
show("t7g", lambda: np.nansum([1., n], initial="1+2j", dtype=complex))
show("t7h", lambda: np.nansum([True], initial="0"))
show("t7i", lambda: np.nansum(np.array([1., n], np.float32), initial="0.1"))
for f in (np.nancumsum, np.nancumprod):
    for dt, odt in ((np.float64, np.complex64), (np.float32, np.complex128), (None, np.complex64), (np.int64, np.complex128)):
        o = np.zeros(3, odt)
        show("t8 %s %s %s" % (f.__name__, dt and np.dtype(dt).name, np.dtype(odt).name),
             lambda: (f([2., n, 3.], dtype=dt, out=o) is o, o.tolist()))
o = np.zeros((2, 3), np.complex64)
show("t8b", lambda: (np.nancumprod([[2., n, 3.], [1, 2, 3]], axis=1, dtype=np.float64, out=o) is o, o.tolist()))
show("t9a", lambda: np.nanquantile(ro([[n, n], [4., 1.]]), .5, axis=1, overwrite_input=True))
show("t9b", lambda: np.nanquantile(ro([[n, n], [n, n], [4., n]]), .5, axis=1, overwrite_input=True))
show("t9c", lambda: np.nanpercentile(ro([[n, n], [4., 1.]]), 50, axis=1, overwrite_input=True))
show("t9d", lambda: np.nanmedian(ro([[n, n], [4., 1.]]), axis=1, overwrite_input=True))
show("t9e", lambda: np.nanmedian(ro(np.concatenate([np.full((1, 700), n), np.ones((1, 700))])), axis=1, overwrite_input=True))
show("t9f", lambda: np.nanmedian(ro(np.concatenate([np.full((700, 1), n), np.ones((700, 1))], axis=1)), axis=0,
                                 overwrite_input=True))
show("t9g", lambda: np.nanquantile(ro([[n, n], [4., n]]), .5, axis=1, overwrite_input=True, method="inverted_cdf",
                                   weights=np.ones((2, 2))))
show("t9h", lambda: np.nanquantile(ro([[n, 4.], [n, 1.]]), .5, axis=0, overwrite_input=True))
show("t9i", lambda: np.nanquantile(ro([[[n, n], [1., 2.]], [[n, n], [3., n]]]), .5, axis=2, overwrite_input=True))

# fifth review round: a product into a complex out in the promoted loop, a masked NaN-seeded sum's stretches summed
# pairwise in the data's dtype, a cumulative cast warning after the arguments are checked, a bytes seed, a replacement
# cast past float32's range; the warnings before an error are shown (show)
def raising_quiet(f):
    def g():
        with np.errstate(invalid="raise", over="ignore"):  # (the overflow warnings: not reproduced)
            return f()
    return g


for tag, a, odt in (("u1a", [1e40, 1e-40], np.complex64), ("u1b", np.array([np.inf, -np.inf], np.float32), np.complex64),
                    ("u1c", np.array([True, True]), np.complex64), ("u1d", np.array([2, 3], np.int64), np.complex64)):
    o = np.empty((), odt)
    show(tag, lambda: (np.nanprod(a, out=o) is o, o.tolist()))
show("u2a", raising(lambda: np.nansum([0., 1e308, 1e308, -1e308, 0., 0., 0., -np.inf, n], initial=n, where=[True] * 8 + [False])))
show("u2b", raising_quiet(lambda: np.nansum([1e308] * 9 + [-np.inf] + [0.] * 6, initial=n, where=[True] * 9 + [False] + [True] * 6)))
show("u2c", raising_quiet(lambda: np.nansum([1e308] * 9 + [-np.inf] + [0.] * 6, initial=n, where=[True] * 15 + [False])))
show("u3a", raising_quiet(lambda: np.nansum(np.array([3e38, 3e38, -np.inf, n], np.float32), initial=n, where=[True, True, True, False])))
show("u3b", raising(lambda: np.nansum(np.array([[3e38, 3e38], [-np.inf, n]], np.float32).T, axis=1, initial=n, where=[True, False])))
show("u3c", raising(lambda: np.nansum(np.array([complex(np.inf, 1), complex(-np.inf, 0), n, 1j]), initial=n, where=[True, True, False, True])))
for f in (np.nancumsum, np.nancumprod):
    o = np.full(3, 7 + 1j, np.complex64)
    show("u4 " + f.__name__, lambda: f([2., n, 3.], axis=1, dtype=np.float64, out=o))
for tag, s, dt in (("u5a", b"\xa02.5", None), ("u5b", b" 2.5 ", None), ("u5c", b"1_0", None), ("u5d", b"\x1c2", None),
                   ("u5e", b"2.5", int), ("u5f", b"\xa02", int)):
    show(tag, lambda: np.nansum([1., n] if dt is None else [1, 2], initial=s, dtype=dt))
for mode in ("raise", "warn"):
    with np.errstate(over=mode, invalid=mode):
        show("u6a " + mode, lambda: np.nan_to_num(np.array([n], np.float32), nan=10**40))
        show("u6b " + mode, lambda: np.nan_to_num(np.array([1.], np.float32), nan=1e40))
        show("u6c " + mode, lambda: np.nan_to_num(np.array([p], np.float32), posinf=np.float64(1e40)))
        show("u6d " + mode, lambda: np.nan_to_num(np.array([n, 1], np.float32), nan=[1e40, 1]))
        show("u6e " + mode, lambda: np.nan_to_num(np.array([n, 1], np.float32), nan=[1, 1e40]))
        show("u6f " + mode, lambda: np.nan_to_num(np.array([complex(n, n)], np.complex64), nan=1e40, neginf=-1e40))
        show("u6g " + mode, lambda: np.nan_to_num(np.array([n], np.float32), nan=np.inf))
        show("u6h " + mode, lambda: np.nan_to_num(np.array([n]), nan=1e300))

# sixth review round: a masked NaN-seeded sum's stretches summed in the loop's dtype (dtype=); nan_to_num's cast flag:
# a NumPy scalar only where used, after the read-only check; an array's after its copy
show("v1a", raising_quiet(lambda: np.nansum(np.array([3e38, 3e38, -np.inf, n], np.float32), dtype=np.float64, initial=n,
                                            where=[True, True, True, False])))
show("v1b", raising_quiet(lambda: np.nansum(np.array([3e38, 3e38, -np.inf, n]), dtype=np.float32, initial=n,
                                            where=[True, True, True, False])))
show("v1c", raising_quiet(lambda: np.nansum(np.array([3e38, 3e38, -np.inf, n], np.float32), out=np.empty((), np.float64),
                                            initial=n, where=[True, True, True, False])))
for mode in ("raise", "warn"):
    with np.errstate(over=mode):
        for tag, data, val, ro_ in (("v2a", [2.], np.float64(1e40), False), ("v2b", [n, 2.], np.float64(1e40), False),
                                    ("v2c", [n, 2.], np.array(1e40), False), ("v2d", [n], np.float64(1e40), True),
                                    ("v2e", [n], 1e40, True), ("v3a", [n, n], [1e40, 5.], False),
                                    ("v3b", [n, n], np.array([1e40, 5.]), True), ("v3c", [2., n], 1e40, False)):
            a = np.array(data, np.float32)
            a.flags.writeable = not ro_
            show(tag + " " + mode, lambda: np.nan_to_num(a, copy=False, nan=val))
            if (tag, mode) != ("v3a", "raise"):  # (sagebrush raises before it writes, NumPy after)
                print(tag, mode, a.tolist())
    with np.errstate(over=mode):
        a = np.array([complex(n, n), p], np.complex64)
        show("v3d " + mode, lambda: np.nan_to_num(a, copy=False, nan=[1e40, 5.], posinf=1e40))
        if mode == "warn":
            print("v3d", mode, a.tolist())

# seventh review round: a cast (buffered) NaN-seeded sum's runs are cut at NumPy's 8192-element buffer
show("w1a", raising_quiet(lambda: np.nansum(np.array([0.] * 8191 + [1e40, -1e40, n]), dtype=np.float32, initial=n,
                                            where=[True] * 8193 + [False])))

# (Codex's reviews of #26170: arrays of objects, copyto's casts, outputs with kept dimensions, a refused replacement)
for a in ([2, 1, 3], [1., n, 2.], [n, 3, 1], [[1., n], [4, 2.]], [[n, n], [1., 2.]], [n, n]):
    a = np.array(a, object)
    for ax in (None, 0, -1):
        for f in ("nanargmax nanargmin nancumsum nancumprod nansum nanprod nanmean nanvar nanstd nanmin nanmax" if a.shape != (2,) else
                  "nanargmax nanargmin nancumsum nancumprod nansum nanprod nanmean nanvar nanstd").split():
            show("object %s %r %r" % (f, a.tolist(), ax), lambda: getattr(np, f)(a, axis=ax))
        if a.ndim == 1:
            for q in (.5, 0, 1):
                for how in ("linear", "lower", "nearest"):
                    show("object q %r %r %r %s" % (a.tolist(), ax, q, how), lambda: np.nanquantile(a, q, axis=ax, method=how))
            show("object qs %r" % a.tolist(), lambda: np.nanquantile(a, [.25, .5], axis=ax, method="lower"))
            show("object p %r" % a.tolist(), lambda: np.nanpercentile(a, 50, axis=ax))


def copied(d, src, **k):
    a = np.array(["zz"] * 2) if d == "U2" else np.ones(2, d)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            np.copyto(a, src, **k)
    except Exception as e:
        return "%s %s" % (type(e).__name__, a.tolist())
    return repr(a)


for c in "no equiv safe same_kind unsafe".split():
    for d in "? i1 i8 u1 u8 f4 f8 c8 c16 U2 O".split():
        for s in (True, 5, 300, -1, 2.5, 2 + 3j, "ab", "5", None, np.int8(3), np.array(3), np.float64(300.2), np.array([1, 2]),
                  np.array([1.5, 2]), [3, 4], [1.5], np.bool_(1), np.float32(1.5), np.array(None), 2**40, np.complex64(1)):
            print("copyto", c, d, repr(s), copied(d, s, casting=c))
for k, (src, where) in enumerate(((1, True), ([[1., 2.]], [[True, False]]))):
    a = np.matrix([[0., 5.]])
    np.copyto(a, src, where=where)
    print("copyto matrix", k, a.tolist())
x26 = np.array([[1., n, 2.], [4., 5., 6.]])
for sh in ((2,), (1, 1), (1,), (), (2, 1), (1, 3), (3,), (3, 1), (2, 3), (2, 2)):
    for ax in (None, 0, 1, (0, 1)):
        for kd in (True, False):
            for q in (.5, [.25, .5]):
                o = np.full(sh, -9.)
                try:
                    r = np.nanquantile(x26, q, axis=ax, keepdims=kd, out=o) is o
                except Exception as e:
                    r = type(e).__name__
                print("q out", sh, ax, kd, q, r, o.tolist())
for f in (np.nancumsum, np.nancumprod, np.cumsum, np.cumprod):
    for v in (n, 3., 2):
        for ax in (0, None, -1):
            show("%s 0-d %r %r" % (f.__name__, v, ax), lambda: f(np.array(v), axis=ax, out=np.full(1, -1.)))
for how in ("lower", "linear", "nearest"):
    try:
        np.nanquantile(["a", "b", "c"], .5, method=how)
    except TypeError:
        print("q of strings", how, "TypeError")


def over_raises(f):
    def g():
        with np.errstate(over="raise"):
            return f()
    return g


a = np.array([n], "f")
a.flags.writeable = False
for v in (1e40, 1.):
    show("read-only %r" % v, over_raises(lambda: np.nan_to_num(a, copy=False, nan=v)))
for v in (1e40, np.float64(1e40)):
    a = np.array([n, n], "f")
    show("copyto over", over_raises(lambda: np.copyto(a, v)))
    print("copyto over leaves", a.tolist())
