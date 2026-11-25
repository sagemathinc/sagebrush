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
