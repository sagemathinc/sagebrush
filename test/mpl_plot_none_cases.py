# plot with None among the coordinates, as Matplotlib (its object array): the line reads back the None as given, and the
# axis limits leave it out, for y, x, a y alone, markers, a NumPy object array, a 2-D y and tuples; a ragged x or y and an
# x given as None refused with Matplotlib's ValueError (raggedness at any depth, before any line is drawn); a 0-d array
# a value, alone or in a list.
# test/mpl-plot-none.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
def r(v): return [None if t is None else repr(float(t)) for t in v]
def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)
def lim(ax): return [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())]
def one(ax, *a, **k):
    ls = ax.plot(*a, **k)
    return [(r(l.get_xdata()), r(l.get_ydata())) for l in ls] + lim(ax)
case("y None inf", lambda ax: one(ax, [0, 1, 2], [0, None, float("inf")]))
case("y None first", lambda ax: one(ax, [0, 1, 2], [None, 1, 2]))
case("y all None", lambda ax: one(ax, [0, 1], [None, None]))
case("x None", lambda ax: one(ax, [0, None, 2], [1, 2, 3]))
case("y only", lambda ax: one(ax, [3, None, 5]))
case("marker only", lambda ax: one(ax, [0, 1, 2], [1, None, 3], "o"))
case("object array", lambda ax: one(ax, np.array([0, 1, 2]), np.array([1, None, 3], dtype=object)))
case("2-D y", lambda ax: one(ax, [0, 1], [[1, None], [2, 3]]))
case("tuple", lambda ax: one(ax, (0, 1, 2), (1, None, 2)))


# a ragged x or y (a None among sequences, rows of different lengths): NumPy's ValueError, nothing drawn
def refused(ax, *a):
    try:
        ax.plot(*a)
        return "drawn"
    except ValueError as e:
        return ["ValueError: %s" % e] + lim(ax)


case("ragged y", lambda ax: refused(ax, [None, [1, 2]]))
case("ragged y pair", lambda ax: refused(ax, [0, 1], [None, [1, 2]]))
case("ragged x pair", lambda ax: refused(ax, [None, [1, 2]], [0, 1]))
case("ragged numbers", lambda ax: refused(ax, [0, 1], [1, [1, 2]]))
case("ragged tuple", lambda ax: refused(ax, (None, (1, 2))))
case("ragged object array", lambda ax: refused(ax, np.array([None, [1, 2]], dtype=object)))
case("rows of different lengths", lambda ax: refused(ax, [[1, None], [2]]))
case("ragged second group", lambda ax: refused(ax, [0, 1], [1, 2], [0, 1], [None, [1, 2]]))
# an x given as None: matplotlib's ValueError, not the indices
case("x None", lambda ax: refused(ax, None, [1, None, 3]))
case("x None second group", lambda ax: refused(ax, [0, 1], [1, 2], None, [1, 2]))
# a 0-d object array holding None: one point, missing
case("0-d None", lambda ax: one(ax, np.array(None, dtype=object)))
case("0-d None x", lambda ax: one(ax, np.array(None, dtype=object), [5]))
case("0-d None y", lambda ax: one(ax, [5], np.array(None, dtype=object)))
# a 0-d array among the coordinates is a value, not a sequence
case("0-d array in a list", lambda ax: one(ax, [np.array(1), 2]))
case("0-d arrays in a list", lambda ax: one(ax, [np.array(1), np.array(2)]))
# raggedness deeper down, refused before any line is drawn (the limits as they were)
case("nested ragged", lambda ax: refused(ax, [[None, 1], [2, [3, 4]]]))
case("nested ragged pair", lambda ax: refused(ax, [0, 1], [[None, 1], [2, [3, 4]]]))
case("ragged at depth 3", lambda ax: refused(ax, [0, 1], [[[1, 2], [3, 4]], [[1, 2], [3]]]))
case("ragged 1-d arrays", lambda ax: refused(ax, [0, 1], [np.array([1, 2]), np.array([3])]))


# a list subclass NumPy reads through its __array__ (rectangular there), drawn; a list holding itself refused
class ArrayLike(list):
    def tolist(self):
        return [1, 2]

    def __array__(self, dtype=None, copy=None):
        return np.array([1, 2])


cyclic = [1]
cyclic.append(cyclic)
case("array-like list", lambda ax: one(ax, ArrayLike([[1, [9]], [2, 3]])))
case("array-like list pair", lambda ax: one(ax, [0, 1], ArrayLike([[1, [9]], [2, 3]])))
case("list holding itself", lambda ax: refused(ax, cyclic))
case("list holding itself pair", lambda ax: refused(ax, [0, 1], cyclic))


# rows sharing nested rows (29 lists, 2**26 leaves): refused at once, each shared row looked at once
deep = [1]
for _ in range(26):
    deep = [deep, deep]
case("shared rows, depth 26", lambda ax: refused(ax, [[], deep]))
case("shared rows, depth 26 pair", lambda ax: refused(ax, [0, 1], [[], deep]))
