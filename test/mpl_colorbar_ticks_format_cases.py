# A colorbar's ticks= and format= arguments and its minor tick setters, as Matplotlib's: ticks= its FixedLocator on the
# long axis, format= a string (%-style, its hyphen kept; else str.format with x, its minus signs U+2212), for the
# locator's ticks or those set, after set_ticks too; set_ticks/set_ticklabels(minor=True) the minor ticks, the major ones
# kept. test/mpl-colorbar-ticks-format.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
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
