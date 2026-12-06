# The lines step returns read back their data as given, as Matplotlib's (its drawstyle draws the steps): get_xdata and
# get_ydata for where='pre' and 'post', a format string, NaN and infinities, and after set_xdata, set_ydata and
# set_data. test/mpl-step-getters.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def vals(v):
    return [repr(float(x)) for x in v]


def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


def data(l):
    return (vals(l.get_xdata()), vals(l.get_ydata()))


case("post", lambda ax: data(ax.step([0, 1, 2], [5, 4, 3], where="post")[0]))
case("pre", lambda ax: data(ax.step([0, 1, 2], [5, 4, 3])[0]))
case("pre explicit", lambda ax: data(ax.step([0, 1, 2], [5, 4, 3], where="pre")[0]))
case("nonfinite", lambda ax: data(ax.step([0, 1, 2], [1, float("nan"), float("inf")], where="post")[0]))
case("format string", lambda ax: data(ax.step([0, 1, 2, 3], [1, 2, 1, 2], "r--")[0]))
case("lines returned", lambda ax: len(ax.step([0, 1], [1, 2])))
case("set_ydata", lambda ax: (lambda l: (l.set_ydata([9, 8, 7]), data(l))[1])(ax.step([0, 1, 2], [5, 4, 3])[0]))
case("set_xdata", lambda ax: (lambda l: (l.set_xdata([10, 20, 30]), data(l))[1])(ax.step([0, 1, 2], [5, 4, 3], where="post")[0]))
case("set_data", lambda ax: (lambda l: (l.set_data([1, 2], [3, 4]), data(l))[1])(ax.step([0, 1, 2], [5, 4, 3])[0]))
plt.figure()
print("pyplot", repr(data(plt.step([0, 1, 2], [2, 1, 0], where="post")[0])))


# a 2-D y: one line per column, each reading back its own column; a setter on one leaves the limits computable
def two_d(ax):
    lines = ax.step([0, 1, 2], [[1, 10], [2, 20], [3, 30]], where="post")
    out = [data(l) for l in lines]
    lines[0].set_xdata([0.25, 1.25, 2.25])
    out.append(data(lines[0]))
    out.append(tuple(round(float(v), 6) for v in ax.get_ylim()))
    return out


case("2-D y", two_d)


# a 2-D x and y: each line its own columns; set_ydata on one leaves the x limits computable
def two_d_xy(ax):
    lines = ax.step([[0, 10], [1, 20], [2, 30]], [[1, 10], [2, 20], [3, 30]], where="post")
    out = [data(l) for l in lines]
    lines[0].set_ydata([4, 5, 6])
    out.append(data(lines[0]))
    try:
        out.append(tuple(round(float(v), 6) for v in ax.get_xlim()))
    except Exception as e:
        out.append(type(e).__name__)
    return out


case("2-D x and y", two_d_xy)


# a one-column x broadcast against a two-column y: two lines, both through the one x column
case("one-column x", lambda ax: [data(l) for l in ax.step([[0], [1], [2]], [[1, 10], [2, 20], [3, 30]], where="post")])


# a non-finite value in one column of a 2-D y: a gap, out of the y limits
def two_d_nonfinite(ax, y):
    lines = ax.step([0, 1, 2], y, where="post")
    return [data(l) for l in lines] + [tuple(round(float(v), 6) for v in ax.get_ylim())]


case("2-D y inf", lambda ax: two_d_nonfinite(ax, [[1, 10], [2, float("inf")], [3, 30]]))
case("2-D y nan", lambda ax: two_d_nonfinite(ax, [[float("nan"), 10], [2, 20], [3, 30]]))


# a boolean in a 2-D column: the column read back as floats, an infinity kept
case("2-D y bool", lambda ax: data(ax.step([0, 1], [[True], [float("inf")]], where="post")[0]))


# new data on a step line plotted with no finite value: the Axes' limits stay those of the data as plotted
def held(ax, how):
    (l,) = ax.step([0, 1], [float("nan")] * 2, where="post")
    getattr(l, how)([1, float("inf")])
    return tuple(round(float(v), 6) for v in (ax.get_ylim() if how == "set_ydata" else ax.get_xlim()))


case("held ylim", lambda ax: held(ax, "set_ydata"))
case("held xlim", lambda ax: held(ax, "set_xdata"))


# values that aren't plain numbers in a 2-D array (dates, Decimals: NumPy's object array) read back as given, by repr
from datetime import date
from decimal import Decimal


def dates(ax):
    (l,) = ax.step([[date(2025, 1, j)] for j in (1, 2, 3)], [[10], [20], [30]], where="post")
    out = [repr(v) for v in l.get_xdata()] + [repr(float(v)) for v in l.get_ydata()]
    l.set_data([1, 2, 3], [4, 5, 6])
    return out + [repr(float(v)) for v in l.get_ydata()]


def decimal_nan(ax):
    lines = ax.step([0, 1, 2], [[1, 10], [2, Decimal("NaN")], [3, 30]], where="post")
    lines[1].set_ydata([40, 50, 60])
    return [repr(float(v)) for v in lines[1].get_ydata()]


case("2-D date column", dates)
case("2-D Decimal column", lambda ax: [repr(v) for v in ax.step([[Decimal("0.10000000000000000002")]], [[2]], where="post")[0].get_xdata()])
case("2-D Decimal NaN, set_ydata", decimal_nan)
