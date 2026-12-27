# Tick length, width, direction and pad, for axes whose ticks are not Matplotlib's usual: where the ink of the marks, the tick labels and the axis labels is, in px.
import io, warnings, matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt, numpy as np

def span(m, axis):
    k = np.nonzero(m.any(axis=axis))[0]
    return "%d-%d" % (k[0], k[-1]) if len(k) else "none"

def picture(f):
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0)
    d = 1 - np.asarray(plt.imread(b)).astype(float)[:, :, :3]
    ink = d.max(axis=2) > .5
    red = (d.max(axis=2) > .25) & (d[:, :, 0] < .12) & (d[:, :, 1] > .25); blue = ink & (d[:, :, 2] < .3) & (d[:, :, 0] > .4)
    lime = ink & (d[:, :, 1] < .3) & (d[:, :, 0] > .4)
    return red, blue, lime

def ink(f, y_too=True):
    # (red marks, blue tick labels, lime axis labels; the left half, below the middle, for the y axis's; the right one for x's)
    out = []
    for name, m in zip(("marks", "labels", "axis labels"), picture(f)):
        y, x, r = m.copy(), m.copy(), m.copy()
        y[:, 300:] = False; y[350:] = False; x[:, :300] = False; x[:300] = False; r[:, :400] = False; r[350:] = False
        out.append(name + (" y " + span(y, 0) if y_too else "") + " x %s right %s" % (span(x, 1), span(r, 0)))
    return "; ".join(out)

def show(name, fn, rc=None, width=False, y_too=True):
    with matplotlib.rc_context(rc or {}):
        f = plt.figure(); a = f.add_axes([.2, .2, .7, .7]); a.set_xlim(0, 1); a.set_ylim(0, 1); a.set_yticks([.3, .5, .75], ["10", "20", "30"]); a.set_xticks([.5, .75], ["10", "20"])
        try: r = fn(a)
        except Exception as e: print(name, "|", type(e).__name__, str(e)[:100]); plt.close(f); return
        for b in f.axes: b.tick_params(which="both", color="red", labelcolor="blue"); b.set_ylabel("yy", color="lime")
        a.set_xlabel("xx", color="lime")
        if width: print(name, "|", ["%.2f" % (p.sum() / n) for p, n in width(picture(f)[0])])
        else: print(name, "|", ink(f, y_too))
        plt.close(f)

def T(**k): return lambda a: a.tick_params(**k)
def seq(*fs): return lambda a: [g(a) for g in fs]
minor = lambda a: (a.set_xticks([.6, .9], ["mm", "nn"], minor=True), a.set_yticks([.1, .4], ["mm", "nn"], minor=True))
for k in (dict(length=10), dict(length=0), dict(length=20, width=3), dict(size=8), dict(direction="in"), dict(direction="inout", length=12), dict(direction="in", length=15), dict(tickdir="in"),
          dict(pad=0), dict(pad=15), dict(pad=-20), dict(length=0, pad=0), dict(axis="x", length=12, pad=8), dict(axis="y", length=12, pad=8), dict(length=np.float64(10)),
          dict(direction="up"), dict(length="long"), dict(which="minor", length=12), dict(which="both", length=12, direction="in", pad=1)):
    n = " ".join("%s=%s" % i for i in k.items()); show(n, T(**k), y_too=k.get("axis") != "x")
    if "which" in k: show("minor ticks, " + n, seq(minor, T(**k)))
show("later wins, others stay", seq(T(length=10, pad=9), T(length=2)))
show("reset", seq(T(length=20, pad=20), T(reset=True, left=True, right=False, top=False, bottom=True)), y_too=False)
show("reset with pad", seq(T(length=20), T(reset=True, pad=10, right=False, top=False)))
show("labels hidden", T(length=20, labelleft=False, labelbottom=False))
show("marks hidden", T(length=20, left=False, bottom=False))
show("large labels", T(length=10, labelsize=20)); show("turned", T(axis="y", length=10, labelrotation=90))
show("twinx", lambda a: a.twinx().tick_params(length=12, pad=10), y_too=False)
def cleared(a):
    a.tick_params(length=15); a.clear(); a.set_xlim(0, 1); a.set_ylim(0, 1); a.set_yticks([.5], ["10"]); a.set_xticks([.75], ["10"])
show("clear", cleared)
show("labels above", T(axis="x", labeltop=True, labelbottom=False, pad=12), y_too=False)
for k in ({"xtick.major.size": 12}, {"ytick.major.pad": 15}, {"xtick.direction": "in", "ytick.direction": "in"}, {"ytick.major.size": 9, "ytick.major.width": 3}):
    show("rc " + " ".join("%s=%s" % i for i in k.items()), T(), rc=k, y_too="xtick.major.size" not in k)
show("rc, tick_params", T(axis="y", pad=1), rc={"ytick.major.size": 12, "ytick.major.pad": 15}); show("rc minor", minor, rc={"xtick.minor.size": 9, "ytick.minor.pad": 14})
# (the marks' thickness: their ink over their length)
thick = lambda m: [(m[:, 105:119], 3 * 14)]
show("width 3", T(length=20, width=3), width=thick); show("width 6", T(length=20, width=6), width=thick)
for name, k in (("plain", {}), ("length=20", dict(length=20)), ("direction=in", dict(direction="in")), ("pad=20", dict(pad=20)), ("inout", dict(length=16, direction="inout"))):
    f, a = plt.subplots(1, 2); a[0].tick_params(**k); a[1].tick_params(axis="x", **k); a[0].set_ylabel("y"); f.tight_layout()
    print("tight_layout", name, "|", *["%.4f" % v for x in a for v in x.get_position().bounds]); plt.close(f)
for name, k in (("length=15", dict(length=15)), ("pad=20", dict(pad=20)), ("in", dict(direction="in")), ("labels hidden", dict(labelright=False)), ("labels hidden, length=12", dict(labelright=False, length=12))):
    f, a = plt.subplots(); cb = f.colorbar(a.imshow(np.arange(12.).reshape(3, 4), cmap="gray")); cb.ax.tick_params(color="red", labelcolor="blue", **k); cb.set_label("yy", color="lime")
    print("colorbar", name, "|", *[span(m, 0) for m in picture(f)]); plt.close(f)
# (ticks pointing in: seen on an image and a filled region, under a line)
def over(name, fn, **k):
    f = plt.figure(); a = f.add_axes([.2, .2, .7, .7]); fn(a); a.set_xlim(0, 1); a.set_ylim(0, 1); a.set_xticks([.5]); a.set_yticks([]); a.tick_params(length=20, width=6, color="red", **k)
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0); p = np.asarray(plt.imread(b))
    print("over", name, "|", *["red" if q[0] > .9 and q[1] < .1 else "other" for q in (p[375, 352], p[362, 352])]); plt.close(f)
for name, fn in (("nothing", lambda a: 0), ("an image", lambda a: a.imshow(np.zeros((2, 2)), extent=(0, 1, 0, 1), aspect="auto")), ("a bar", lambda a: a.bar([.5], [1], width=.5)), ("contourf", lambda a: a.contourf([[0, 1], [1, 2]])),
                 ("a line", lambda a: a.plot([0, 1], [.0655, .0655], lw=8)), ("an image, a line", lambda a: (a.imshow(np.zeros((2, 2)), extent=(0, 1, 0, 1), aspect="auto"), a.plot([0, 1], [.0655, .0655], lw=8)))):
    over(name, fn, direction="in"); over(name + ", inout", fn, direction="inout")
