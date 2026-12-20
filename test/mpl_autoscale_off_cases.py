# autoscale(False) after the view was read: plot, a limit read, autoscaling off (both axes, x, y), then more data. The
# view the read resolved is kept on the axes turned off, and the others autoscale to the new data, as Matplotlib's.
# test/mpl-autoscale-off.test.ts compares the output with Matplotlib's. (Turned off with no read since the data came,
# Matplotlib keeps the view last resolved, Sagebrush the data's: design/python-deviations.md, issue #7354.)
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
r = lambda t: tuple(round(float(v), 6) for v in t)
def case(label, read, off, more=lambda ax: ax.plot([1, 10], [1, 20])):
    fig, ax = plt.subplots()
    try:
        ax.plot([0, 5], [0, 5])
        read(ax)
        off(ax)
        more(ax)
        out = [r(ax.get_xlim()), r(ax.get_ylim()), ax.get_autoscalex_on(), ax.get_autoscaley_on()]
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
reads = {"get_xlim": lambda ax: ax.get_xlim(), "get_ylim": lambda ax: ax.get_ylim(), "axis()": lambda ax: ax.axis()}
offs = {"autoscale(False)": lambda ax: ax.autoscale(False), "axis='both'": lambda ax: ax.autoscale(False, axis="both"),
        "axis='x'": lambda ax: ax.autoscale(False, axis="x"), "axis='y'": lambda ax: ax.autoscale(enable=False, axis="y")}
for rn, read in reads.items():
    for on, off in offs.items():
        case(rn + ", " + on, read, off)
case("x off, scatter", reads["get_xlim"], offs["axis='x'"], lambda ax: ax.scatter([-3, 2], [4, 30]))
case("off, two plots", reads["get_xlim"], offs["autoscale(False)"], lambda ax: (ax.plot([2, 3], [9, 9]), ax.plot([-4, 1])))
case("y off, bar", reads["get_ylim"], offs["axis='y'"], lambda ax: ax.bar([7, 8], [40, 2]))
