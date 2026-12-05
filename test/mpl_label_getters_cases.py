# Axes.get_xlabel, Axes.get_ylabel and Axes.get_title as Matplotlib's: the text set (str() of a non-string, '' for
# None or none set), the title per location (loc='left', 'center', 'right'; rcParams['axes.titlelocation'] the
# default), the pyplot forms, Axes.set and the ValueError for an unknown loc.
# test/mpl-label-getters.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


def labels(ax):
    return (ax.get_xlabel(), ax.get_ylabel(), ax.get_title(), ax.get_title("left"), ax.get_title("right"))


case("none set", labels)
case("set", lambda ax: (ax.set_xlabel("x"), ax.set_ylabel("y"), ax.set_title("t"), labels(ax))[-1])
case("non-string", lambda ax: (ax.set_xlabel(5), ax.set_ylabel(2.5), ax.set_title(("a", 1)), labels(ax))[-1])
case("None", lambda ax: (ax.set_xlabel("x"), ax.set_xlabel(None), ax.set_title("t"), ax.set_title(None), labels(ax))[-1])
case("newline", lambda ax: (ax.set_xlabel("a\nb"), ax.get_xlabel())[-1])
case("three titles", lambda ax: (ax.set_title("L", loc="left"), ax.set_title("C"), ax.set_title("R", loc="right"),
                                 labels(ax))[-1])
case("title replaced", lambda ax: (ax.set_title("a"), ax.set_title("b", loc="center"), ax.get_title())[-1])
case("left only", lambda ax: (ax.set_title("L", loc="left"), labels(ax))[-1])
case("bad get_title loc", lambda ax: ax.get_title("middle"))
case("bad set_title loc", lambda ax: (ax.set_title("t", loc="middle"), labels(ax))[-1])
case("Axes.set", lambda ax: (ax.set(xlabel="X", ylabel="Y", title="T"), labels(ax))[-1])


def rc_left(ax):
    with matplotlib.rc_context({"axes.titlelocation": "left"}):
        ax.set_title("Z")
    return labels(ax)


case("rc titlelocation", rc_left)
plt.figure()
plt.xlabel("px")
plt.ylabel("py")
plt.title("pt")
ax = plt.gca()
print("pyplot", repr(labels(ax)))
plt.close("all")
fig, (a, b) = plt.subplots(1, 2)
a.set_xlabel("first")
b.set_title("second")
print("two axes", repr((labels(a), labels(b))))
