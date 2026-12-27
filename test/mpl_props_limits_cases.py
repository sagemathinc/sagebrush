# Axes properties given to add_subplot, add_axes, plt.subplot, plt.axes and Axes.set, then errorbar, fill_between, quiver and
# other data: the limits, whether each axis autoscales, its margins and its ticks, read in several orders.
import io
import warnings

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

warnings.simplefilter("ignore")


def fmt(t):
    if not hasattr(t, "__iter__"):
        return "%.4g" % t if isinstance(t, float) else str(bool(t))
    return "(" + ", ".join("%.5g" % (float(v) if abs(float(v)) > 1e-9 else 0) for v in t) + ")"


CASES = '''a = f.add_subplot(xlim=(0, 5)); a.errorbar([1, 9], [2, 3], yerr=1)
a = f.add_subplot(xlim=(5, 0), autoscalex_on=True); R(a.get_xlim()); a.errorbar([1, 9], [2, 3], xerr=1)
a = f.add_subplot(autoscalex_on=False); a.plot([3, 9], [2, 30]); R(a.get_xlim()); a.set(autoscalex_on=True); R(a.get_xlim())
a = f.add_subplot(autoscale_on=False); a.fill_between([3, 9], [2, 30]); a.autoscale_view(); a.set_autoscaley_on(True); a.autoscale_view()
a = f.add_subplot(xmargin=.2, ymargin=0); a.fill_between([1, 9], [2, 3], 1); R(a.get_xmargin()); R(a.get_ymargin())
a = f.add_subplot(xinverted=True); a.quiver([1, 9], [2, 30], [1, 1], [2, 3])
a = f.add_subplot(xinverted=True, xlim=(1, 4)); a.set_xbound(2); R(a.get_xbound()); a.plot([1, 9], [2, 3])
a = f.add_subplot(ylim=(1, 4), yinverted=True); R(a.get_ylim()); a.set_yinverted(False); R(a.get_ylim()); R(a.get_autoscaley_on())
a = f.add_subplot(xbound=(3, 8)); R(a.get_xlim()); a.errorbar([1, 20], [2, 3], xerr=2)
a = f.add_subplot(xticks=[0, 50]); R(a.get_xlim()); a.plot([10, 20], [1, 2]); R(a.get_xlim()); a.set_xticks([0, 50])
a = f.add_subplot(xlim=(1, 100), xscale='log'); a.quiver([3, 900], [2, 3], [1, 1], [1, 1]); a.set_autoscalex_on(True); a.plot([5], [4])
a = f.add_subplot(yscale='log', ymargin=.3); a.errorbar([1, 2], [30, 400], yerr=[3, 5])
a = f.add_subplot(yscale='log', yinverted=True, yticks=[1, 1000]); a.fill_between([1, 2], [30, 400], 2)
a = f.add_subplot(211, xlim=(0, 5)); b = f.add_subplot(212, sharex=a); b.plot([1, 9], [2, 3]); R(b.get_xlim()); b.set_autoscalex_on(True); b.plot([1, 20], [2, 3]); R(b.get_xlim())
a = f.add_subplot(211); a.plot([1, 9], [2, 3]); b = f.add_subplot(212, sharex=a, xlim=(2, 3)); a.plot([1, 40], [2, 3])
a = f.add_subplot(211); a.plot([1, 9], [2, 3]); b = f.add_subplot(212, sharex=a, xinverted=True); b.errorbar([1, 40], [2, 3], yerr=1); R(b.get_xlim())
a = f.add_subplot(211); b = f.add_subplot(212, sharex=a, xmargin=.3); a.plot([0, 10], [1, 2]); R(b.get_xlim()); a.plot([0, 20], [1, 2]); R(a.get_xlim())
a = f.add_subplot(211); b = f.add_subplot(212, sharex=a); a.plot([0, 10], [1, 2]); b.set_xmargin(.3); R(a.get_xlim()); b.set(xmargin=.2); R(b.get_xlim())
a = f.add_subplot(211); b = f.add_subplot(212, sharex=a, sharey=a, autoscale_on=False); a.plot([0, 10], [1, 2]); R(b.get_xlim()); a.plot([0, 20], [1, 2]); R(a.get_xlim())
a = f.add_subplot(211, xscale='log'); a.plot([2, 30], [1, 2]); b = f.add_subplot(212, sharex=a, xscale='linear'); b.quiver([4, 90], [1, 2], [1, 1], [1, 1])
a = f.add_axes([.1, .1, .8, .3], ylim=(0, 50)); b = f.add_axes([.1, .5, .8, .4], sharey=a, autoscaley_on=True); b.fill_between([1, 2], [30, 80]); R(b.get_ylim())
a = f.add_axes([.1, .1, .8, .3], ylim=(0, 50)); b = f.add_axes([.1, .5, .2, .4], sharex=a); a.plot([0, 137], [1, 2])
a = f.add_axes([.1, .1, .2, .3]); b = f.add_axes([.1, .5, .8, .4], sharex=a); b.plot([0, 137], [1, 2]); f.canvas.draw()
a = plt.subplot(121, xlim=(0, 5)); a.plot([1, 9], [2, 3]); R(plt.subplot(121, xlim=(0, 5)) is a); R(plt.subplot(121) is a); b = plt.subplot(122, sharey=a); b.scatter([1], [90])
a = plt.axes([.1, .1, .5, .5], xlim=(4, 2), ymargin=.5); a.fill_between([1, 9], [2, 30], 4); a.margins(x=.1); R(a.get_xlim()); a.autoscale(axis='x')
a = f.add_subplot(box_aspect=2); a.plot([0, 137], [1, 2]); R(a.get_xticks()); R(a.get_position().bounds); R(a.get_xticks())
a = f.add_subplot(aspect='equal'); a.plot([0, 13], [0, 137]); R(a.get_xticks()); f.canvas.draw()
a = f.add_subplot(aspect=2); a.quiver([0, 13], [0, 137], [1, 1], [1, 1]); a.autoscale(False); R(a.get_xticks())
a = f.add_subplot(aspect=1, adjustable='datalim', xlim=(0, 4)); a.plot([0, 13], [0, 7]); f.canvas.draw()
a = f.add_subplot(xlim=(0, 5)); a.plot([1, 9], [2, 3]); a.cla(); R(a.get_xlim()); a.quiver([1, 9], [2, 3], [1, 1], [1, 1], angles='xy', scale_units='xy', scale=1)
a = f.add_subplot(xlim=(0, 5), visible=False); a.plot([1, 9], [2, 3]); S(); a.autoscale(False)
a = f.add_subplot(211, visible=False); b = f.add_subplot(212, sharex=a); a.plot([1, 9], [2, 3]); S(); b.autoscale(False)
a = f.add_subplot(); a.errorbar([1, 9], [2, 3], yerr=1, uplims=True); a.autoscale(False); R(a.get_ylim())
a = f.add_subplot(); a.errorbar([1, 9], [2, 3], yerr=1); a.autoscale(False); R(a.get_ylim())
a = f.add_subplot(); a.plot([1, 9], [2, 3]); a.quiver([1, 40], [2, 3], [1, 1], [1, 1]); a.autoscale(False)
a = f.add_subplot(); a.plot([1, 9], [2, 3]); a.fill_between([1, 40], [2, 3]); a.autoscale(False)
a = f.add_subplot(xlim=(0, 5)); b = a.twinx(); b.errorbar([1, 9], [20, 30], yerr=1); b.set(ylim=(4, 1), autoscalex_on=True); a.plot([1, 9], [2, 3])'''

for case in CASES.split("\n"):
    f = plt.figure()
    out = []
    env = {"plt": plt, "f": f, "R": lambda t: out.append(fmt(t)), "S": lambda: f.savefig(io.BytesIO(), format="svg")}
    exec(case, env)
    print(case)
    print("  ", *out)
    for name in "ab":
        ax = env.get(name)
        if ax is not None:
            print("  ", name, *(fmt(getattr(ax, "get_" + k)()) for k in ("xlim", "ylim", "autoscalex_on", "autoscaley_on", "xinverted")),
                  "" if ax.get_xscale() == "log" else fmt(ax.get_xticks()))
    plt.close(f)


# a 3-D Axes' limits, set by ticks or with autoscaling left on, are not autoscaled again by a draw
def drawn(f):
    f.savefig(io.StringIO(), format="svg")


def lims3(a):
    return [[round(float(v), 3) for v in g()] for g in (a.get_xlim, a.get_ylim, a.get_zlim)]


for op in ("a.set_xticks([1, 2])", "a.set_zticks([0, 9])", "a.set(xticks=[1, 20])", "a.set_xlim(0, 3, auto=True)",
           "a.set_xlim(0, 3, auto=None)", "a.set_zlim(0, 3, auto=True)", "a.set_xticks([0, 20]); f.tight_layout()"):
    f = plt.figure()
    a = f.add_subplot(projection="3d")
    a.scatter([5, 9], [1, 2], [3, 4])
    exec(op)
    before = lims3(a)
    drawn(f)
    print(op, before, lims3(a) == before)
f, (a, b) = plt.subplots(1, 2, subplot_kw=dict(projection="3d"), sharex=True)
a.scatter([5, 9], [1, 2], [3, 4])
b.set_xticks([0, 20])
drawn(f)
print(lims3(a), lims3(b))

f = plt.figure()
b = f.add_subplot(121, projection="3d")
a = f.add_subplot(122, sharex=b)
a.plot([1, 50], [3, 4])
f.tight_layout()
print([round(float(v), 3) for v in a.get_xlim()])
f, a = plt.subplots()
a.plot([0, 330], [-7, 27])
plt.xticks(fontsize=28)
print([round(float(v), 4) for v in a.get_xticks()])

# each axis's tick count comes from its own labels' size, on the Axes whose locator it is
for op in ("b.tick_params(axis='y', labelsize=5)", "b.tick_params(axis='x', labelsize=5)", "d.tick_params(labelsize=5)",
           "b.tick_params(axis='y', labelsize=20)", "a.tick_params(which='minor', labelsize=28)",
           "d.tick_params(which='minor', labelsize=28)", "b.tick_params(which='both', labelsize=28)"):
    f, ((a, b), (c, d)) = plt.subplots(2, 2, sharex="col", sharey="row")
    exec(op)
    d.plot([0, 330], [-7, 27])
    print(op, [[round(float(v), 4) for v in t] for t in (b.get_xticks(), d.get_xticks(), c.get_yticks(), d.get_yticks())])
f, a = plt.subplots()
b = a.twinx()
a.tick_params(axis="y", labelsize=25)
b.plot([0, 330], [-7, 27])
print([[round(float(v), 4) for v in t] for t in (a.get_xticks(), b.get_xticks(), b.get_yticks())])

# the tick count reads the box as an aspect was last applied to it
for mode in ("data", "round_numbers"):
    with plt.rc_context({"axes.autolimit_mode": mode}):
        for op in ("f.tight_layout(); b.set_aspect('equal'); b.plot(*xy)", "b.set_aspect('equal'); f.canvas.draw(); b.plot(*xy)",
                   "b.plot(*xy); b.set_aspect('equal'); f.canvas.draw(); f.tight_layout()"):
            f, (a, b) = plt.subplots(2, 1)
            xy = [-11, 21, 68], [19, -13, 182]
            exec(op)
            print(mode, op, [[round(float(v), 3) for v in g()] for g in (b.get_xlim, b.get_ylim, b.get_yticks, b.get_xticks)])
