# plot that makes no line (no arguments, arrays with no columns) still asks each axis it scales to autoscale, as
# Matplotlib's: from no data that is -0.055 to 0.055; an axis set, not scaled (scalex=False), or later given data is
# not; a fresh Axes stays 0 to 1. test/mpl-plot-empty-limits.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
def case(label, f):
    fig, ax = plt.subplots()
    try:
        f(ax); out = [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())]
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
case("fresh", lambda ax: None)
case("plot()", lambda ax: ax.plot())
case("plot([], [])", lambda ax: ax.plot([], []))
case("plot([])", lambda ax: ax.plot([]))
case("no columns", lambda ax: ax.plot(np.zeros((3, 0)), np.zeros((3, 0))))
case("plot() then data", lambda ax: (ax.plot(), ax.plot([1, 2], [3, 4])))
case("data then plot()", lambda ax: (ax.plot([1, 2], [3, 4]), ax.plot()))
case("plot(scalex=False)", lambda ax: ax.plot(scalex=False))
case("plot() then set_xlim", lambda ax: (ax.plot(), ax.set_xlim(2, 3)))
case("plot(nan)", lambda ax: ax.plot([np.nan], [np.nan]))
case("scatter empty", lambda ax: ax.scatter([], []))
case("plot() log", lambda ax: (ax.set_xscale("log"), ax.plot()))
case("plot() twice", lambda ax: (ax.plot(), ax.plot()))
