# The rows of the x tick labels' ink (black) and of the axis label's (lime) under an Axes, for turned tick labels.
import io, warnings, matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt, numpy as np
rows = lambda m: "%d-%d" % tuple(np.nonzero(m.any(axis=1))[0][[0, -1]]) if m.any() else "none"
def show(name, change, labels=("a long label", "another label"), box=(.2, .5, .7, .4), size=None, xlabel="xx", **kw):
    f = plt.figure(); a = f.add_axes(box) if box else f.add_subplot()
    a.set_xticks([.2, .6], list(labels)); a.set_xlim(0, 1); change(a); a.set_xlabel(xlabel, color="lime", **kw)
    if box is None: f.tight_layout()
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0); d = 1 - np.asarray(plt.imread(b)).astype(float)[:, :, :3]
    d[:int(480 * (1 - a.get_position().y0)) + 7] = 0
    print(name, "|", rows(d.min(axis=2) > .4), rows((d.max(axis=2) > .5) & (d[:, :, 1] < .3) & (d[:, :, 0] > .4))); plt.close(f)
R = lambda r, **k: lambda a: a.tick_params(axis="x", labelrotation=r, **k)
for r in (0, 30, 45, 90, 180, 270, -45, 10): show("labelrotation %s" % r, R(r))
show("set_xticklabels", lambda a: a.set_xticklabels(["2026-01-01", "2026-02-01"], rotation=45)); show("plt.xticks", lambda a: plt.xticks(rotation=60))
show("short", R(90), ("a", "bb")); show("labelpad 20", R(90), labelpad=20)
show("one out of view", lambda a: (a.set_xticks([.2, .6], ["a", "a very long label"], rotation=90), a.set_xlim(0, .5)))
show("hidden", lambda a: a.tick_params(axis="x", labelrotation=90, labelbottom=False, length=4)); show("math", R(90), ("$10^{12}$", "$x_1$"))
show("minor", lambda a: (a.set_xticks([.4], ["minor label"], minor=True), a.tick_params(axis="x", which="minor", labelrotation=90)))
show("minor, major turned", lambda a: (a.set_xticks([.4], ["mm"], minor=True), a.tick_params(axis="x", labelrotation=90)))
show("both turned", lambda a: (a.set_xticks([.4], ["a longer minor label"], minor=True), a.tick_params(axis="x", which="both", labelrotation=45)))
show("pad and length", R(90, pad=12, length=9)); show("bold", lambda a: a.set_xticklabels(["bold label", "b"], rotation=90, fontweight="bold"))
show("tight_layout", R(90), box=None); show("tight_layout, 45", R(45), box=None)
