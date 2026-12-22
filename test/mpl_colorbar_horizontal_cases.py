# A horizontal colorbar (orientation='horizontal', location='bottom' or 'top'), as Matplotlib's: its orientation, where
# it and its Axes are once drawn, its values along x with ticks there, a contour set's bands, its label and set_ticks
# on x; location and orientation together refused. test/mpl-colorbar-horizontal.test.ts compares the output with
# Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
def r6(b): return [round(float(v), 4) for v in (b.x0, b.y0, b.x1, b.y1)]
def lim(ax): return [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())]
def case(label, f):
    plt.close("all")
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
img = np.arange(6).reshape(2, 3)
def horiz(**kw):
    def f():
        fig, ax = plt.subplots()
        cb = fig.colorbar(ax.imshow(img), **kw)
        fig.canvas.draw()
        return [cb.orientation, r6(ax.get_position()), r6(cb.ax.get_position())] + lim(cb.ax) + [[float(t) for t in cb.ax.get_xticks()], list(cb.ax.get_yticks())]
    return f
case("orientation horizontal", horiz(orientation="horizontal"))
case("location bottom", horiz(location="bottom"))
case("location top", horiz(location="top"))
case("vertical", lambda: (lambda fig, ax: (lambda cb: [cb.orientation, list(cb.ax.get_xticks())] + lim(cb.ax))(fig.colorbar(ax.imshow(img))))(*plt.subplots()))
def contour():
    fig, ax = plt.subplots()
    x = np.linspace(0, 1, 5)
    cs = ax.contourf(x, x, np.add.outer(x, x), levels=[0, 0.5, 1, 1.5, 2])
    cb = fig.colorbar(cs, orientation="horizontal")
    return [cb.orientation] + lim(cb.ax)
case("contourf horizontal", contour)
def label():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(img), orientation="horizontal", label="value")
    return [cb.ax.get_xlabel(), cb.ax.get_ylabel()]
case("label", label)
def ticks():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(img), orientation="horizontal")
    cb.set_ticks([1, 3])
    return [[float(t) for t in cb.ax.get_xticks()]]
case("set_ticks", ticks)
case("both refused", lambda: plt.colorbar(plt.imshow(img), orientation="horizontal", location="left"))


def short():
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[0, 5]]), orientation="horizontal", shrink=.2)
    fig.canvas.draw()
    return [float(t) for t in cb.ax.get_xticks()]


case("shrink=.2: ticks for its length", short)


def widened():
    fig, ax = plt.subplots()
    fig.subplots_adjust(left=.45, right=.55)
    cb = fig.colorbar(ax.imshow([[0, 5]]), orientation="horizontal")
    fig.canvas.draw()
    narrow = [float(t) for t in cb.ax.get_xticks()]
    fig.subplots_adjust(left=.125, right=.9)
    fig.canvas.draw()
    return [narrow, [float(t) for t in cb.ax.get_xticks()]]


case("ticks for its length after the subplot widens", widened)
