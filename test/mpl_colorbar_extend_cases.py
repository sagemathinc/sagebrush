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
