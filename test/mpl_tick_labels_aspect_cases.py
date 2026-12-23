"""Tick labels set by position under a fixed aspect, and set_yinverted where one limit was given; the .out file is Matplotlib 3.11.1's."""
import warnings
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt

warnings.simplefilter("ignore")


def show(name, ax):
    lim = lambda v: tuple(round(float(x), 4) + 0.0 for x in v)
    print(name, lim(ax.get_xlim()), lim(ax.get_ylim()))


def labels(ax):
    ax.figure.canvas.draw()
    print("  labels", [t.get_text() for t in ax.get_xticklabels()][:3], [t.get_text() for t in ax.get_yticklabels()][:3])


# The limits asked for, or the figure drawn, after labels set by position and aspect="equal"
f, a = plt.subplots()
a.set_xticklabels(["a", "b"])
a.set_aspect("equal")
show("labels, aspect", a)
f.canvas.draw()

f, a = plt.subplots()
a.set_aspect("equal")
a.set_xticklabels(["a", "b"])
f.canvas.draw()
show("aspect, labels, draw", a)

f, a = plt.subplots()
a.set_xticklabels(["a", "b"])
a.set_yticklabels(["p", "q"])
a.imshow([[1, 2], [3, 4]])
show("labels, imshow", a)
f.canvas.draw()

a = plt.figure().add_subplot(111, xticklabels=["a", "b"], aspect="equal")
show("add_subplot", a)
a.figure.canvas.draw()

f, a = plt.subplots()
a.imshow([[1, 2, 3], [4, 5, 6]])
a.set_xticks([0, 1, 2])
a.set_xticklabels(["u", "v", "w"])
show("imshow, ticks, labels", a)
labels(a)

f, a = plt.subplots()
a.plot([1, 100], [1, 100])
a.set_xscale("log")
a.set_yscale("log")
a.set_xticks([1, 10, 100])
a.set_xticklabels(["one", "ten", "hundred"])
a.set_aspect("equal")
show("log, labels, aspect", a)
f.canvas.draw()

# Inverted where only one limit was given
a = plt.figure().add_subplot(111, ylim=(1, None), yinverted=True)
show("ylim=(1, None), yinverted", a)
print("  inverted", a.get_yinverted())
a.autoscale()
show("autoscale", a)
print("  inverted", a.get_yinverted())

f, a = plt.subplots()
a.plot([1, 2], [3, 5])
a.set_xlim(None, 2)
a.set_xinverted(True)
show("xlim=(None, 2), xinverted", a)
a.set_xinverted(False)
show("and back", a)

f, a = plt.subplots()
a.set_ylim(1, None)
a.invert_yaxis()
show("ylim(1, None), invert_yaxis", a)
