# A colorbar's ticks= and format= arguments and its minor tick setters, as Matplotlib's: ticks= its FixedLocator on the
# long axis, format= a string (%-style, its hyphen kept; else str.format with x, its minus signs U+2212), for the
# locator's ticks or those set, after set_ticks too; set_ticks/set_ticklabels(minor=True) the minor ticks, the major ones
# kept. test/mpl-colorbar-ticks-format.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import LogNorm
def case(label, f):
    plt.close("all")
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
def bar(data=[[0, 10]], minor=False, draw=True, **kw):
    def f():
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow(data, **({"norm": kw.pop("norm")} if "norm" in kw else {})), **kw)
        if draw: fig.canvas.draw()
        x = cb.orientation == "horizontal"
        locs = cb.ax.get_xticks() if x else cb.ax.get_yticks()
        labs = cb.ax.get_xticklabels() if x else cb.ax.get_yticklabels()
        return [[float(t) for t in locs], [t.get_text() for t in labs]]
    return f
case("ticks=[0,5,10]", bar(ticks=[0, 5, 10]))
case("ticks + format %.2f horizontal", bar([[0, 5]], ticks=[1, 3], format="%.2f", orientation="horizontal"))
case("format %.1f auto", bar(format="%.1f"))
case("format {x:.0f} auto", bar(format="{x:.0f} u"))
case("format %.1f negative", bar([[-10, 10]], format="%.1f"))
case("format {x:.1f} negative", bar([[-10, 10]], format="{x:.1f}"))
case("ticks LogNorm", bar([[1, 1000]], ticks=[2, 20, 200], norm=LogNorm(1, 1000)))
case("format LogNorm", bar([[1, 1000]], format="%g", norm=LogNorm(1, 1000)))
case("ticks=None", bar(ticks=None))
case("format=None", bar(format=None))
def minor():
    fig, ax = plt.subplots(); cb = fig.colorbar(ax.imshow([[0, 5]]))
    cb.set_ticks([.25, 1.25], minor=True); cb.set_ticklabels(["lo", "hi"], minor=True)
    fig.canvas.draw()
    return [[float(t) for t in cb.ax.get_yticks()], [float(t) for t in cb.ax.get_yticks(minor=True)],
            [t.get_text() for t in cb.ax.get_yticklabels(minor=True)]]
case("minor setters", minor)
def setfmt():
    fig, ax = plt.subplots(); cb = fig.colorbar(ax.imshow([[0, 5]]), format="%.1f")
    cb.set_ticks([1, 2]); fig.canvas.draw()
    return [t.get_text() for t in cb.ax.get_yticklabels()]
case("format then set_ticks", setfmt)


def labels_of(cb):
    x = cb.orientation == "horizontal"
    return [t.get_text() for t in (cb.ax.get_xticklabels() if x else cb.ax.get_yticklabels())]


def limits(data, **kw):
    def f():
        import io
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow(data, **({"norm": kw.pop("norm")} if "norm" in kw else {})), **kw)
        fig.savefig(io.StringIO(), format="svg")
        return [[round(float(v), 6) for v in cb.ax.get_ylim()], [float(t) for t in cb.ax.get_yticks()], labels_of(cb)]
    return f


case("ticks beyond the limits, format T%g", limits([[0, 10]], ticks=[-5, 5, 15], format="T%g"))
case("LogNorm ticks with 0, saved", limits([[1, 100]], norm=LogNorm(1, 100), ticks=[0, 1, 10, 100]))
case("integer ticks, format {x:d}", bar(ticks=[0, 5, 10], format="{x:d}"))
case("integer ticks, format %s", bar(ticks=[0, 5, 10], format="%s"))
def set_ticks_int():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[0, 10]]), format="{x:d}")
    cb.set_ticks([0, 5, 10])
    fig.canvas.draw()
    return labels_of(cb)
case("format {x:d} then set_ticks", set_ticks_int)
case("LogNorm format T{pos}:{x:g}", bar([[1, 1000]], norm=LogNorm(1, 1000), format="T{pos}:{x:g}"))
def no_unicode_minus():
    with matplotlib.rc_context({"axes.unicode_minus": False}):
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow([[-2, 2]]), ticks=[-2, 2], format="T{x:.1f}")
        fig.canvas.draw()
        return labels_of(cb)
case("axes.unicode_minus False, format T{x:.1f}", no_unicode_minus)
def reused_none():
    fig, ax = plt.subplots()
    cax = fig.add_axes([.85, .1, .05, .8])
    fig.colorbar(ax.imshow([[0, 10]]), cax=cax, format="T%g")
    cb = fig.colorbar(ax.imshow([[0, 10]]), cax=cax, format=None)
    fig.canvas.draw()
    return labels_of(cb)
case("cax reused, format=None", reused_none)
def reused_labels():
    fig, ax = plt.subplots()
    cax = fig.add_axes([.85, .1, .05, .8])
    cax.set_yticks([0, 5, 10], ["A", "B", "C"])
    cb = fig.colorbar(ax.imshow([[0, 10]]), cax=cax, ticks=[0, 5, 10], format="T%g")
    fig.canvas.draw()
    return labels_of(cb)
case("cax with labels A B C, ticks and format T%g", reused_labels)
def shared():
    fig, (ax, cax) = plt.subplots(1, 2, sharey=True)
    fig.colorbar(ax.imshow([[0, 10]]), cax=cax, ticks=[0., 5., 10.], format="T%.1f")
    fig.canvas.draw()
    return [t.get_text() for t in ax.get_yticklabels()]
case("sharey: the other Axes' labels", shared)
case("2-D ticks", bar(ticks=np.array([[1], [5]])))


def ticks_later(orientation):
    def f():
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow([[0, 10]]), orientation=orientation)
        cb.set_ticks([-5, 5, 20])
        fig.canvas.draw()
        lim = cb.ax.get_xlim() if orientation == "horizontal" else cb.ax.get_ylim()
        return [[float(v) for v in lim], labels_of(cb)]
    return f


case("set_ticks after the constructor widens the view", ticks_later("vertical"))
case("set_ticks after the constructor widens the view, horizontal", ticks_later("horizontal"))


def labels_moved():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[0, 10]]), ticks=[0, 5, 10], format="T%g")
    cb.set_ticks([0, 5, 10], labels=["lo", "mid", "hi"])
    cb.set_ticks([5, 2, 0])
    fig.canvas.draw()
    return labels_of(cb)


case("explicit labels kept when the ticks move", labels_moved)


def reused_fixed():
    out = []
    for second in (None, "U%g"):
        fig, ax = plt.subplots()
        cax = fig.add_axes([.85, .1, .05, .8])
        fig.colorbar(ax.imshow([[0, 10]]), cax=cax, ticks=[0, 5, 10], format="T%g")
        cb = fig.colorbar(ax.imshow([[0, 10]]), cax=cax, format=second)
        fig.canvas.draw()
        out.append(labels_of(cb))
    return out


case("cax reused after fixed ticks and a format", reused_fixed)
