# imshow and log round_numbers: what Sagebrush's matplotlib refuses by name, where matplotlib draws or keeps a view
# this one doesn't reproduce (expected output: test/mpl-imshow-geometry.test.ts)
import matplotlib
import matplotlib.pyplot as plt
def case(name, f):
    try:
        out = f()
    except Exception as e:
        out = "!! %s: %s" % (type(e).__name__, e)
    print(name, out)
    plt.close("all"); matplotlib.rcdefaults()
def other_axes():
    fig = plt.figure(); a = fig.add_axes([.05, .1, .4, .8]); b = fig.add_axes([.55, .1, .4, .8])
    a.imshow([[1]], transform=b.transAxes, extent=(0, 1, 0, 1), clip_on=False)
case("transform of another Axes", other_axes)
def underflow():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    fig, ax = plt.subplots(); ax.set_xscale("log"); ax.plot([5e-324, 1e-321], [0, 1]); return ax.get_xlim()
case("round_numbers decade below the doubles", underflow)
