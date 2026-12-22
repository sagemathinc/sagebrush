# fig.colorbar and plt.colorbar keep the current Axes current, as Matplotlib's Figure.colorbar restores it with sca:
# plt.gca() and fig.gca() after it, where the next plt.plot goes (its limits), with a colorbar Axes made or given, ax=
# another Axes, two colorbars. test/mpl-colorbar-gca.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

img = np.arange(6).reshape(2, 3)


def lim(ax):
    return [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())]


def case(label, f):
    plt.close("all")
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))


def made():
    fig, ax = plt.subplots()
    fig.colorbar(ax.imshow(img))
    plt.plot([0, 10], [0, 20])
    return [plt.gca() is ax, fig.gca() is ax, len(fig.axes)] + lim(ax)


def pyplot_made():
    fig, ax = plt.subplots()
    plt.colorbar(ax.imshow(img))
    plt.plot([0, 10], [0, 20])
    return [plt.gca() is ax, len(fig.axes)] + lim(ax)


def given_cax():
    fig, (ax, cax) = plt.subplots(1, 2)
    plt.axes(ax)
    fig.colorbar(ax.imshow(img), cax=cax)
    return [plt.gca() is ax, plt.gca() is cax]


def other_ax():
    fig, (a1, a2) = plt.subplots(1, 2)
    im = a1.imshow(img)
    plt.axes(a2)
    fig.colorbar(im, ax=a1)
    return [plt.gca() is a2, plt.gca() is a1, len(fig.axes)]


def two():
    fig, ax = plt.subplots()
    im = ax.imshow(img)
    fig.colorbar(im)
    fig.colorbar(im)
    return [plt.gca() is ax, len(fig.axes)]


def subplot_after():
    fig = plt.figure()
    ax = plt.subplot(1, 2, 1)
    fig.colorbar(ax.imshow(img))
    b = plt.subplot(1, 2, 2)
    return [plt.gca() is b, plt.gca() is ax]


case("colorbar Axes made", made)
case("pyplot colorbar", pyplot_made)
case("colorbar Axes given", given_cax)
case("ax= another Axes", other_ax)
case("two colorbars", two)
case("subplot after", subplot_after)
