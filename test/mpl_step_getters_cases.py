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
