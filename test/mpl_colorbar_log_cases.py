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
