# The style getters of the Line2D objects plot returns, as Matplotlib's: get_linestyle/get_ls, get_marker,
# get_color/get_c, get_linewidth/get_lw, get_markersize/get_ms, get_alpha and get_label, from a format string,
# keywords (names and their aliases) and the defaults (the cycle's color, rcParams' line width and marker size).
# test/mpl-line2d-style.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def style(l):
    return (l.get_linestyle(), l.get_ls(), l.get_marker(), l.get_color(), l.get_c(), l.get_linewidth(), l.get_lw(),
            l.get_markersize(), l.get_ms(), l.get_alpha(), l.get_label())


def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = [style(l) for l in f(ax)]
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


case("format r--o", lambda ax: ax.plot([1, 2, 3], [4, 1, 9], "r--o"))
case("keywords", lambda ax: ax.plot([0, 1], [0, 1], linewidth=3, alpha=0.5, label="a"))
case("defaults", lambda ax: ax.plot([0, 1], [0, 1]))
case("second default", lambda ax: (ax.plot([0, 1]), ax.plot([1, 0]))[1])
case("aliases", lambda ax: ax.plot([0, 1], ls=":", lw=2.5, c="g", ms=9, marker="s"))
case("long linestyle names", lambda ax: ax.plot([0, 1], linestyle="dashed") + ax.plot([0, 1], linestyle="dotted")
     + ax.plot([0, 1], linestyle="dashdot") + ax.plot([0, 1], linestyle="solid"))
case("no line", lambda ax: ax.plot([0, 1], "o") + ax.plot([0, 1], linestyle="None", marker="x")
     + ax.plot([0, 1], linestyle=""))
case("marker only format with color", lambda ax: ax.plot([0, 1], "g^"))
case("color names and tuples", lambda ax: ax.plot([0, 1], color="red") + ax.plot([0, 1], color=(0.1, 0.2, 0.3))
     + ax.plot([0, 1], color="#ff8800") + ax.plot([0, 1], color="C3") + ax.plot([0, 1], color="0.5"))
case("format and color keyword", lambda ax: ax.plot([0, 1], "r-", color="b"))
case("int linewidth", lambda ax: ax.plot([0, 1], lw=2) + ax.plot([0, 1], ms=4))
case("label underscore", lambda ax: ax.plot([0, 1], label="_hidden") + ax.plot([0, 1], label=3))
case("2-D y", lambda ax: ax.plot([[0, 1], [1, 0]], "--"))


def setters(ax):
    (l,) = ax.plot([0, 1])
    l.set_color("m")
    l.set_linewidth(4)
    l.set_alpha(0.25)
    l.set_label("s")
    return [l]


case("after setters", setters)
with matplotlib.rc_context({"lines.linewidth": 2.0, "lines.markersize": 8.0, "lines.linestyle": "--"}):
    case("rc defaults", lambda ax: ax.plot([0, 1]))
with matplotlib.rc_context({"lines.marker": "s"}):
    case("rc marker", lambda ax: ax.plot([0, 1]))


# a label cleared after the line is made reads back as set; an empty label at creation is the default one
def cleared(ax):
    (l,) = ax.plot([0, 1], label="a")
    (m,) = ax.plot([0, 1])
    l.set_label(None)
    m.set_label(None)
    return [l.get_label(), m.get_label()]


def labels_only(label, f):
    fig, ax = plt.subplots()
    print(label, repr(f(ax)))
    plt.close(fig)


labels_only("label cleared", cleared)
labels_only("empty label", lambda ax: [ax.plot([0, 1], label="")[0].get_label(), ax.plot([0, 1], label="")[0].get_label()])
labels_only("empty label set later", lambda ax: (lambda l: (l.set_label(""), l.get_label())[1])(ax.plot([0, 1])[0]))
# a list color as given, its type kept
labels_only("list color", lambda ax: (lambda c: (type(c).__name__, c))(ax.plot([0, 1], color=[0.1, 0.2, 0.3])[0].get_color()))
plt.figure()
(l,) = plt.plot([0, 1], "k:")
print("pyplot", repr(style(l)))
