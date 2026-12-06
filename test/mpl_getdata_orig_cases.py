# Line2D.get_xdata/get_ydata with the orig keyword, as Matplotlib's: orig=True the data as plotted or set, orig=False
# the same values (no unit conversion here), positional and keyword, after plot and after the setters, NaN and
# infinities kept. test/mpl-getdata-orig.test.ts compares the output with Matplotlib's.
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


def both(l):
    return (vals(l.get_xdata(orig=True)), vals(l.get_ydata(orig=True)), vals(l.get_xdata(orig=False)),
            vals(l.get_ydata(orig=False)), vals(l.get_xdata(True)), vals(l.get_ydata(False)))


case("nonfinite y", lambda ax: both(ax.plot([0, 1], [float("nan"), float("inf")])[0]))
case("plain", lambda ax: both(ax.plot([1, 2, 3], [4, 5, 6])[0]))
case("y only", lambda ax: both(ax.plot([7, 8])[0]))
case("after set_ydata", lambda ax: (lambda l: (l.set_ydata([float("-inf"), 2]), both(l))[1])(ax.plot([0, 1], [0, 1])[0]))
case("after set_data", lambda ax: (lambda l: (l.set_data([5, 6], [7, float("nan")]), both(l))[1])(ax.plot([0, 1], [0, 1])[0]))
case("default unchanged", lambda ax: (lambda l: (vals(l.get_xdata()), vals(l.get_ydata())))(ax.plot([0, 1], [2, 3])[0]))
case("axhline orig", lambda ax: (lambda l: (vals(l.get_xdata(orig=True)), vals(l.get_ydata(orig=False))))(ax.axhline(0.5)))


# orig=False is the processed data: x and y broadcast against each other (a single value repeated), or Matplotlib's
# broadcast error; orig=True keeps each as set
def bcast(setter):
    fig, ax = plt.subplots()
    (l,) = ax.plot([0, 1, 2], [3, 4, 5])
    setter(l)
    out = []
    for f in (lambda: l.get_xdata(orig=True), lambda: l.get_ydata(orig=True), lambda: l.get_xdata(orig=False),
              lambda: l.get_ydata(False)):
        try:
            out.append(vals(f()))
        except Exception as e:
            out.append("%s: %s" % (type(e).__name__, e))
    plt.close(fig)
    return out


print("orig=False one x", repr(bcast(lambda l: l.set_xdata([7]))))
print("orig=False one y", repr(bcast(lambda l: l.set_data([1, 2, 3], [9]))))
print("orig=False lengths 3 and 2", repr(bcast(lambda l: l.set_data([1, 2, 3], [9, 10]))))
import numpy as np
case("orig an array", lambda ax: ax.plot([0, 1, 2], [3, 4, 5])[0].get_ydata(orig=np.array([True, False])))
print("cached x after a new y", repr(bcast(lambda l: (l.set_data([7], [3]), l.get_xdata(orig=False), l.set_ydata([3, 4, 5])))))


def order(ax):
    (l,) = ax.plot([7], [3])
    l.set_ydata([3, 4, 5])
    first = vals(l.get_xdata(orig=False))
    y = vals(l.get_ydata(orig=False))
    return [first, y, vals(l.get_xdata(orig=False))]


case("x read before and after y", order)


def swapped(ax):
    (l,) = ax.plot([3], [7])
    l.set_xdata([3, 4, 5])
    return [vals(l.get_ydata(orig=False)), vals(l.get_xdata(orig=False)), vals(l.get_ydata(orig=False))]


case("swapped", swapped)
case("x after an incompatible y", lambda ax: (lambda l: (l.set_ydata([9, 10]), vals(l.get_xdata(orig=False))))(ax.plot([1, 2, 3], [4, 5, 6])[0]))


# a draw remakes the processed data: after a new y and a draw, x is read broadcast
def after_draw(ax, draw):
    (l,) = ax.plot([7], [3])
    l.set_ydata([3, 4, 5])
    draw(ax.figure)
    return vals(l.get_xdata(orig=False))


def save(fig):
    import io
    fig.savefig(io.BytesIO(), format="svg")


case("x after a new y and savefig", lambda ax: after_draw(ax, save))
case("x after a new y and canvas.draw", lambda ax: after_draw(ax, lambda f: f.canvas.draw()))
