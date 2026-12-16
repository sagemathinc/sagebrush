# The axis argument of median, nanmedian, quantile, percentile and average, read as NumPy's normalize_axis_tuple
# reads it: one axis or several, a list, an array or a range taken; a Python bool an index, np.bool_ not; a float
# refused in NumPy's words; an axis out of range an AxisError; an int too large for a C int an OverflowError
# (numpy-tests/run.py compares this with NumPy).
import warnings
import numpy as np

warnings.simplefilter("ignore")  # (NumPy warns of the NaN slices)


def show(name, f):
    try:
        r = f()
        print(name, "->", repr(r))
    except Exception as e:
        print(name, "->", type(e).__name__, e)


x = np.arange(24.0).reshape(2, 3, 4)
x[1, 1, 2] = np.nan
axes = [(0, 2), [0, 2], (2, 0), (1,), (0, 1, 2), (), [], (0, 0), (0, 3), (-1,), (np.int64(1),), (True,), (np.True_,),
        np.array([0, 1]), range(2), np.array(1), (1, 1.0), 1.0, True, np.True_, np.int64(1), np.array([True]), [0.0],
        2 ** 31 - 1, 2 ** 31, -2 ** 40, 2 ** 63, (2 ** 40,)]
for name, f in [("median", np.median), ("nanmedian", np.nanmedian), ("average", np.average),
                ("quantile", lambda a, axis, **k: np.quantile(a, 0.3, axis=axis, **k)),
                ("percentile", lambda a, axis, **k: np.percentile(a, 30, axis=axis, **k))]:
    for ax in axes:
        show("%s %r" % (name, ax), lambda: f(x, axis=ax))
        show("%s %r keepdims" % (name, ax), lambda: np.shape(f(x, axis=ax, keepdims=True)))
z = np.array(5.0)
for name, f in [("median", np.median), ("nanmedian", np.nanmedian), ("average", np.average)]:
    for ax in [0, -1, (0,), np.True_, True, (), None]:
        show("0-d %s %r" % (name, ax), lambda: f(z, axis=ax))
o = np.zeros(3)
show("nanmedian out (0, 2)", lambda: (np.nanmedian(x, axis=(0, 2), out=o) is o, o))
o = np.zeros((1, 3, 1))
show("nanmedian out (0, 2) keepdims", lambda: (np.nanmedian(x, axis=(0, 2), keepdims=True, out=o) is o, o))
o = np.zeros(4)
show("median out range(2)", lambda: (np.median(x, axis=range(2), out=o) is o, o))
o = np.zeros((1, 1, 4))
show("median out np.array([0, 1]) keepdims", lambda: (np.median(x, axis=np.array([0, 1]), keepdims=True, out=o) is o, o))
show("nanmedian 1-d axis 0", lambda: np.nanmedian(np.array([1.0, np.nan, 3.0]), axis=0))
show("nanmedian 1-d axis (0,)", lambda: np.nanmedian(np.array([1.0, np.nan, 3.0]), axis=(0,)))

# (average with weights: weights of a's shape, or of a's shape along the axes, one or several, set to broadcast
# along them, as NumPy's _weights_are_valid; returned= gives the sum of the weights too)
B = np.arange(60.0).reshape(3, 4, 5)
for ax, w in [(1, [1, 2, 3, 4]), (-1, [1, 2, 3, 4, 5]), (2, [5, 4, 3, 2, 1]), (0, [1, 2, 3]), ([1], [1, 2, 3, 4]),
              ((1,), [1, 2, 3, 4]), ((0, 1), np.arange(1.0, 13.0).reshape(3, 4)), ((1, 0), np.arange(1.0, 13.0).reshape(4, 3)),
              ((2, 0), np.arange(1.0, 16.0).reshape(5, 3)), (np.array([0, 2]), np.arange(1.0, 16.0).reshape(3, 5)),
              (range(1, 3), np.ones((4, 5))), ((0, 1, 2), np.arange(60.0).reshape(3, 4, 5) + 1)]:
    for ret in (False, True):
        show("average weights axis %r returned=%s" % (ax, ret), lambda: np.average(B, axis=ax, weights=w, returned=ret))
    show("average weights axis %r keepdims" % (ax,), lambda: np.average(B, axis=ax, weights=w, keepdims=True))
show("average integer data, weights, axis 1", lambda: np.average(np.arange(12).reshape(3, 4), axis=1, weights=[1, 0, 2, 1]))
show("average weights of a's shape, no axis", lambda: np.average(B, weights=B + 1))
show("average weights of another shape, no axis", lambda: np.average(B, weights=[1, 2, 3, 4]))
show("average weights of the wrong length", lambda: np.average(B, axis=1, weights=[1, 2, 3]))
show("average weights in the wrong axis order", lambda: np.average(B, axis=(0, 1), weights=np.ones((4, 3))))
show("average weights 1-D for two axes", lambda: np.average(B, axis=(0, 1), weights=[1, 2, 3]))
show("take axis 1.0", lambda: np.take(B, [0, 1], axis=1.0))
show("stack axis 1.0", lambda: np.stack([B, B], axis=1.0))
show("insert axis 1.0", lambda: np.insert(B, 0, 1.0, axis=1.0))

# (the axis read once, as NumPy's _ureduce reads it: a one-shot iterator, with out= and keepdims too)
x = np.arange(24.0).reshape(2, 3, 4)
for name, f in [("median", np.median), ("nanmedian", np.nanmedian), ("average", np.average),
                ("quantile", lambda a, **k: np.quantile(a, 0.5, **k))]:
    show("%s iter([1])" % name, lambda: f(x, axis=iter([1])))
    show("%s iter([1]) keepdims" % name, lambda: f(x, axis=iter([1]), keepdims=True))
    if name != "average":
        o = np.zeros((2, 1, 4))
        show("%s iter([1]) out keepdims" % name, lambda: (f(x, axis=iter([1]), out=o, keepdims=True) is o, o))
        o = np.zeros(4)
        show("%s iter([0, 1]) out" % name, lambda: (f(x, axis=iter([0, 1]), out=o) is o, o))
show("average weights iter([1])", lambda: np.average(np.arange(6.0).reshape(2, 3), axis=iter([1]), weights=[1.0, 2.0, 3.0]))
show("average weights np.int64(1)", lambda: np.average(np.arange(6.0).reshape(2, 3), axis=np.int64(1), weights=[1.0, 2.0, 3.0]))
show("average weights axis -1 keepdims returned", lambda: np.average(np.arange(6.0).reshape(2, 3), axis=-1, weights=[1.0, 2.0, 3.0], keepdims=True, returned=True))

# (nanmedian of an empty array is nanmean's, given the axis as it came; an array axis is left out: nanmean, a C
# reduction, refuses it in other words than NumPy's)
e = np.empty((0, 2))
for ax in [0, 1, (0,), [0], range(1), True, 1.0, None]:
    show("nanmedian empty axis %r" % (ax,), lambda: np.nanmedian(e, axis=ax))
    show("nanmean empty axis %r" % (ax,), lambda: np.nanmean(e, axis=ax))
try:
    np.nanmedian(e, axis=np.array([0]))
    print("nanmedian empty axis np.array([0]) -> no error")
except Exception as err:
    print("nanmedian empty axis np.array([0]) ->", type(err).__name__)

# (a 0-d array axis that is no integer refused in the 0-d array's own words, as NumPy's iter() refuses it, #3973)
show("moveaxis destination np.array(1.0)", lambda: np.moveaxis(np.arange(3), 0, np.array(1.0)))
show("moveaxis source np.array(0.0)", lambda: np.moveaxis(np.arange(3), np.array(0.0), 0))
show("median axis np.array(1.0)", lambda: np.median(x, axis=np.array(1.0)))
