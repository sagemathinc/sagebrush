# A colorbar's extend= (and a contour set's own extend), as Matplotlib's: cb.extend, the colorbar Axes shortened along
# its length by 5% of it for each extension (the lower one's room below or left of it), an unknown value refused, and
# the extension triangles' colors. test/mpl-colorbar-extend.test.ts compares the output with Matplotlib's.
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
def bar(make, **kw):
    def f():
        fig, ax = plt.subplots()
        cb = fig.colorbar(make(ax), **kw)
        fig.canvas.draw()
        return [cb.extend, [round(float(v), 4) for v in cb.ax.get_position().bounds]]
    return f
image = lambda ax: ax.imshow([[0, 10]])
case("neither", bar(image))
case("both, LogNorm", bar(lambda ax: ax.imshow([[1, 1000]], norm=LogNorm(1, 1000)), extend="both"))
case("min", bar(image, extend="min"))
case("max", bar(image, extend="max"))
case("max, horizontal", bar(image, extend="max", orientation="horizontal"))
case("both, top", bar(image, extend="both", location="top"))
case("both, left", bar(image, extend="both", location="left"))
case("unknown", bar(image, extend="bogus"))
x = np.linspace(0, 1, 5)
z = np.add.outer(x, x)
def contour(extend):
    return lambda ax: ax.contourf(x, x, z, levels=[0.5, 1, 1.5], extend=extend)
case("contourf extend=both", bar(contour("both")))
case("contourf extend=min, colorbar extend=neither", bar(contour("min"), extend="neither"))
case("contourf's extend", lambda: plt.contourf(x, x, z, levels=[0.5, 1, 1.5], extend="max").extend)
for v in ("", 0, False, [], None):
    case("extend=%r" % (v,), lambda v=v: plt.colorbar(plt.imshow([[0, 10]]), extend=v).extend)
case("contourf extend=''", lambda: plt.contourf([[0, 1], [2, 3]], extend="").extend)


def explicit_cax():
    fig, ax = plt.subplots()
    cax = fig.add_axes([.82, .2, .04, .6])
    cb = fig.colorbar(ax.imshow([[0, 10]]), cax=cax, extend="both")
    fig.canvas.draw()
    return [round(float(v), 4) for v in cb.ax.get_position().bounds]


case("explicit cax, both", explicit_cax)


def inverted():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[0, 10]]), location="left", extend="max")
    cb.ax.invert_yaxis()
    fig.canvas.draw()
    return [round(float(v), 4) for v in cb.ax.get_position().bounds]


case("inverted, max: its room at the bottom", inverted)


def log_format():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[1, 1000]], norm=LogNorm(1, 1000)), format="%g", extend="both")
    fig.canvas.draw()
    return [[t.get_text() for t in cb.ax.get_yticklabels()], [round(float(v), 4) for v in cb.ax.get_position().bounds]]


case("LogNorm, format= and extend='both'", log_format)


def contour_over(value):
    def f():
        fig, ax = plt.subplots()
        return fig.colorbar(ax.contourf([[0, 1], [2, 3]], extend="min"), extend=value).extend
    return f


case("a contour set's extend over extend='ignored'", contour_over("ignored"))
case("a contour set's extend over extend=[]", contour_over([]))
