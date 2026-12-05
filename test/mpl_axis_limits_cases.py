# Axes.axis and pyplot.axis as Matplotlib's: the (xmin, xmax, ymin, ymax) limits returned, for no argument, a list
# of four, the keyword form, the string options and a bool; the errors for a list of another length, an unknown
# string and an unknown keyword. test/mpl-axis-limits.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def r(v):
    return tuple(round(float(x), 6) for x in v) if isinstance(v, tuple) else v


def case(label, f):
    fig, ax = plt.subplots()
    ax.plot([0, 2], [0, 4])
    try:
        out = r(f(ax))
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out), r(ax.get_xlim() + ax.get_ylim()))
    plt.close(fig)


case("no argument", lambda ax: ax.axis())
case("list", lambda ax: ax.axis([0, 1, 0, 1]))
case("tuple", lambda ax: ax.axis((-1, 3, 0.5, 2.5)))
case("keywords", lambda ax: ax.axis(xmin=-1, ymax=10))
case("keyword xmax only", lambda ax: ax.axis(xmax=5))
case("off", lambda ax: ax.axis("off"))
case("on", lambda ax: ax.axis("on"))
case("False", lambda ax: ax.axis(False))
case("True", lambda ax: ax.axis(True))
case("OFF uppercase", lambda ax: ax.axis("OFF"))
case("tight", lambda ax: ax.axis("tight"))
case("auto", lambda ax: ax.axis("auto"))
case("auto after set_xlim", lambda ax: (ax.set_xlim(5, 10), ax.axis("auto"))[-1])
case("tight after set_xlim", lambda ax: (ax.set_xlim(5, 10), ax.axis("tight"))[-1])
case("equal", lambda ax: ax.axis("equal"))
case("scaled", lambda ax: ax.axis("scaled"))
case("square", lambda ax: ax.axis("square"))
case("image", lambda ax: ax.axis("image"))
case("list of three", lambda ax: ax.axis([0, 1, 2]))
case("unknown string", lambda ax: ax.axis("middle"))
case("unknown keyword", lambda ax: ax.axis(zmin=1))
case("list and keyword", lambda ax: ax.axis([0, 1, 0, 1], xmin=3))


def tight_then_plot(ax):
    ax.axis("tight")
    ax.plot([0, 5], [0, 1])
    return ax.axis()


case("tight then more data", tight_then_plot)


def list_then_plot(ax):
    ax.axis([0, 1, 0, 1])
    ax.plot([0, 5], [0, 9])
    return ax.axis()


case("list then more data", list_then_plot)
plt.figure()
plt.plot([1, 3], [2, 6])
print("pyplot", repr(r(plt.axis())), repr(r(plt.axis([0, 4, 0, 8]))), repr(r(plt.axis("tight"))))
plt.close("all")
