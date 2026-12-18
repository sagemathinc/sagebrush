# A colorbar of a log norm (LogNorm, or norm="log"), as Matplotlib's: its long axis log, ticked at decades, for an image
# and a 3-D surface; a linear norm's colorbar linear as before. test/mpl-colorbar-log.test.ts compares the output with
# Matplotlib's.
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
def bar(cb):
    cb.ax.figure.canvas.draw()
    return [cb.ax.get_yscale(), [float(t) for t in cb.ax.get_yticks()], [round(float(v), 6) for v in cb.ax.get_ylim()],
            [t.get_text() for t in cb.ax.get_yticklabels()]]
def image(data, **kw):
    def f():
        fig, ax = plt.subplots()
        return bar(fig.colorbar(ax.imshow(np.array(data), **kw)))
    return f
case("LogNorm(1, 1000)", image([[1, 10], [100, 1000]], norm=LogNorm(1, 1000)))
case("LogNorm autoscaled", image([[3, 50]], norm=LogNorm()))
case("norm='log'", image([[3, 50]], norm="log"))
case("LogNorm(0.01, 5)", image([[0.01, 5]], norm=LogNorm(0.01, 5)))
case("linear", image([[1, 10], [100, 1000]]))
case("the image's norm", lambda: type(plt.imshow([[1, 10]], norm=LogNorm()).norm).__name__)
def surface():
    fig, ax = plt.subplots(subplot_kw={"projection": "3d"})
    x, y = np.meshgrid(np.linspace(1, 10, 5), np.linspace(1, 10, 5))
    return bar(fig.colorbar(ax.plot_surface(x, y, x * y * 10, cmap="viridis", norm=LogNorm(1, 1000))))
case("3-D surface LogNorm(1, 1000)", surface)


def drawn(data, kw={}, **ikw):
    def f():
        import io
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow(np.array(data), **ikw), **kw)
        fig.savefig(io.StringIO(), format="svg")
        return [cb.ax.get_yscale(), [round(float(v), 6) for v in cb.ax.get_ylim()]]
    return f


case("one value 0.01, saved", drawn([[0.01, 0.01]], norm=LogNorm()))
case("one value 10, saved", drawn([[10, 10]], norm=LogNorm()))
case("no positive value", drawn([[0, -1]], norm=LogNorm()))
case("no value", drawn(np.zeros((1, 0)), norm=LogNorm()))
case("boundaries, proportional", drawn([[1, 1000]], {"boundaries": [1, 10, 100, 1000], "spacing": "proportional"},
                                       norm=LogNorm()))


def reused():
    fig, ax = plt.subplots()
    cax = fig.add_axes([.85, .1, .05, .8])
    fig.colorbar(ax.imshow([[1, 1000]], norm=LogNorm()), cax=cax)
    return fig.colorbar(ax.imshow([[1, 1000]]), cax=cax).ax.get_yscale()


case("a log bar's cax reused for a linear one", reused)


def renormed():
    im = plt.imshow([[1, 100]], norm=LogNorm(1, 100))
    im.norm = LogNorm(2, 200)
    cb = plt.colorbar(im)
    return [im.get_clim(), [round(float(v), 6) for v in cb.ax.get_ylim()]]


case("im.norm replaced", renormed)


def surface_log():
    fig, ax = plt.subplots(subplot_kw={"projection": "3d"})
    x, y = np.meshgrid(np.linspace(1, 10, 3), np.linspace(1, 10, 3))
    cb = fig.colorbar(ax.plot_surface(x, y, 10 * x * y, cmap="viridis", norm="log", vmin=2, vmax=2000))
    return [cb.ax.get_yscale(), [round(float(v), 6) for v in cb.ax.get_ylim()]]


case("3-D surface norm='log' (vmin, vmax dropped)", surface_log)


def unscaled():
    import matplotlib.cm as cm
    fig, ax = plt.subplots()
    return bar(fig.colorbar(cm.ScalarMappable(norm=LogNorm(), cmap="viridis"), ax=ax))


case("an unscaled LogNorm's ScalarMappable", unscaled)


def across(**kw):
    def f():
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow([[1, 1000]], norm=LogNorm()), **kw)
        fig.canvas.draw()
        return [cb.ax.get_xscale(), cb.ax.get_yscale(), [float(t) for t in cb.ax.get_xticks()],
                [round(float(v), 6) for v in cb.ax.get_xlim()], list(cb.ax.get_yticks())]
    return f


case("horizontal: log along x, the short axis linear", across(orientation="horizontal"))
case("location='top': log along x", across(location="top"))
