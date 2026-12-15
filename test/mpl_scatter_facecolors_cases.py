# scatter's facecolors (and its alias facecolor), as matplotlib 3.11.1's _parse_scatter_color_args takes them: without c
# they are the points' colors (never values to map), a color given then the edges' unless edgecolors are; with c, c
# wins, with matplotlib's warning; both aliases at once refused. Read back through get_facecolor/get_edgecolor (after
# a draw, so mapped colors are matplotlib's too), with the warnings scatter gave.
# test/mpl-scatter-facecolors.test.ts compares the output with test/mpl-oracle.json.
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


def show(label, f):
    fig, ax = plt.subplots()
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            pc = f(ax)
        fig.canvas.draw()
        print(label, rows(pc.get_facecolor()), rows(pc.get_edgecolor()),
              [type(x.message).__name__ + ": " + str(x.message) for x in w])
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")


x, y = [1, 2, 3], [1, 2, 3]
show("facecolors name", lambda ax: ax.scatter(x, y, facecolors="red"))
show("facecolors list", lambda ax: ax.scatter(x, y, facecolors=["r", "g", "b"]))
show("facecolors rgba", lambda ax: ax.scatter(x, y, facecolors=(0.1, 0.2, 0.3, 0.5)))
show("facecolors rgb rows", lambda ax: ax.scatter(x, y, facecolors=[(1, 0, 0), (0, 1, 0), (0, 0, 1)]))
show("facecolors one row", lambda ax: ax.scatter(x, y, facecolors=[(0.2, 0.4, 0.6)]))
show("facecolors none", lambda ax: ax.scatter(x, y, facecolors="none"))
show("facecolors none, edgecolors", lambda ax: ax.scatter(x, y, facecolors="none", edgecolors="k"))
show("facecolors, edgecolors", lambda ax: ax.scatter(x, y, facecolors="red", edgecolors="blue"))
show("facecolor alias", lambda ax: ax.scatter(x, y, facecolor="red"))
show("facecolors and facecolor", lambda ax: ax.scatter(x, y, facecolors="red", facecolor="blue"))
show("facecolors, color", lambda ax: ax.scatter(x, y, facecolors="red", color="blue"))
show("facecolors, color, edgecolors", lambda ax: ax.scatter(x, y, facecolors="red", color="blue", edgecolors="g"))
show("facecolors, bad color", lambda ax: ax.scatter(x, y, facecolors="red", color="notacolor"))
show("facecolors, c name", lambda ax: ax.scatter(x, y, facecolors="red", c="blue"))
show("facecolors, c values", lambda ax: ax.scatter(x, y, facecolors="red", c=[1, 2, 3]))
show("facecolors, alpha", lambda ax: ax.scatter(x, y, facecolors="red", alpha=0.5))
show("facecolors, marker x", lambda ax: ax.scatter(x, y, facecolors="red", marker="x"))
show("facecolors, marker x, color", lambda ax: ax.scatter(x, y, facecolors="red", color="blue", marker="x"))
show("facecolors numbers", lambda ax: ax.scatter(x, y, facecolors=[0.1, 0.5, 0.9]))
show("facecolors too few", lambda ax: ax.scatter(x, y, facecolors=["r", "g"]))
show("facecolors not a color", lambda ax: ax.scatter(x, y, facecolors="notacolor"))
show("facecolors out of range", lambda ax: ax.scatter(x, y, facecolors=(2, 0, 0)))
show("pyplot facecolors", lambda ax: plt.scatter(x, y, facecolors="green"))
