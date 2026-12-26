# The colors tick marks and tick labels are drawn in: which of a few colors have ink left of, below, right of and above
# the Axes, tick marks (within 4 px of the frame) and labels (from 9 px on) apart. (After reset=True Matplotlib marks the top and
# right sides too, which Sagebrush does not: those cases look left and below only.)
import io, warnings, matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt, numpy as np
INK = {"red": (1, 0, 0), "blue": (0, 0, 1), "lime": (0, 1, 0), "magenta": (1, 0, 1), "black": (0, 0, 0)}

def ink(f, sides):
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0); p = np.asarray(plt.imread(b)).astype(float)[:, :, :3]
    out = []
    for side, m, l in (("left", p[60:420, 76:79], p[60:420, 20:71]), ("below", p[429:431, 90:566], p[437:470, 60:600]),
                       ("right", p[60:420, 578:580], p[60:420, 585:640]), ("above", p[54:56, 90:566], p[20:52, 80:570])):
        if side not in sides: continue
        for part, q in (("marks", m), ("labels", l)):
            # (thin lines and small letters are drawn paler: the hue of what is not white, at least a third of full ink)
            d = 1 - q[(1 - q).max(axis=2) > .34]
            d = d / d.max(axis=1, keepdims=True) if len(d) else d.reshape(0, 3)
            seen = [n for n, c in INK.items() if (np.abs(d - (1 - np.array(c))).sum(axis=1) < .3).any()]
            if seen: out.append("%s %s %s" % (side, part, "+".join(seen)))
    return "; ".join(out)

def show(name, fn, lim=(0, 1), rc=None):
    sides = ("left", "below") if "reset" in name else ("left", "below", "right", "above")
    with matplotlib.rc_context(rc or {}):
        f = plt.figure(); a = f.add_axes([.125, .11, .775, .77]); a.set_xlim(*lim); a.set_ylim(*lim)
        try: fn(a, f)
        except Exception as e: print(name, "|", type(e).__name__, str(e)[:60]); plt.close(f); return
        print(name, "|", ink(f, sides)); plt.close(f)

def T(**k): return lambda a, f: a.tick_params(**k)
def seq(*fs): return lambda a, f: [g(a, f) for g in fs]
minor = lambda a, f: (a.set_xticks([.1, .5], ["mm", "nn"], minor=True), a.set_yticks([.1, .5], ["mm", "nn"], minor=True), a.set_xticks([.3, .8]), a.set_yticks([.3, .8]))
show("plain", T())
for k in (dict(color="red"), dict(labelcolor="red"), dict(colors="red"), dict(colors="red", labelcolor="blue"), dict(colors="red", color="blue"),
          dict(axis="x", color="red", labelcolor="blue"), dict(axis="y", labelcolor="red"), dict(which="minor", colors="red"), dict(which="both", colors="red")):
    n = " ".join("%s=%s" % i for i in k.items()); show(n, T(**k)); show("minor ticks, " + n, seq(minor, T(**k)))
for c in ((1, 0, 0), [0, 0, 1, 1], "#f00", "r", ("red", 1.0), np.array([1., 0, 0]), "none", "nocolor", None, 3): show("labelcolor=%r" % (c,), T(labelcolor=c))
for c in ("none", "nocolor", None): show("color=%r" % (c,), T(color=c))
show("major red, minor blue", seq(minor, T(colors="red"), T(which="minor", colors="blue")))
show("minor back to black", seq(minor, T(which="both", colors="red"), T(which="minor", colors="black")))
show("later wins", seq(T(labelcolor="red"), T(labelcolor="blue")))
show("reset", seq(minor, T(which="both", colors="red"), T(reset=True)))
show("reset minor", seq(minor, T(which="both", colors="red"), T(reset=True, which="minor")))
show("reset with a color", seq(T(colors="red"), T(reset=True, labelcolor="blue")))
show("offset", T(axis="y", labelcolor="red"), (0, 1e-9)); show("offset, minor only", T(which="minor", labelcolor="red"), (0, 1e-9))
show("offset, marks only", T(color="red"), (0, 1e-9)); show("offset, reset", seq(T(labelcolor="red"), T(reset=True)), (0, 1e-9))
show("set_xticks(color=)", lambda a, f: a.set_xticks([.2, .6], ["aa", "bb"], color="red"))
show("set_yticks(c=)", lambda a, f: a.set_yticks([.2, .6], ["aa", "bb"], c="red"))
show("set_xticklabels(color=)", lambda a, f: (a.set_xticks([.2, .6]), a.set_xticklabels(["aa", "bb"], color="red")))
show("set_xticklabels(fontdict=)", lambda a, f: (a.set_xticks([.2, .6]), a.set_xticklabels(["aa", "bb"], fontdict={"color": "red"})))
show("set_xticks minor", lambda a, f: (a.set_xticks([.3]), a.set_xticks([.2, .6], ["aa", "bb"], minor=True, color="red")))
show("plt.xticks(color=)", lambda a, f: plt.xticks(color="red")); show("plt.yticks(..., color=)", lambda a, f: plt.yticks([.2, .6], ["aa", "bb"], color="red"))
show("plt.xticks(color='nocolor')", lambda a, f: plt.xticks(color="nocolor"))
show("labels' color, then tick_params", seq(lambda a, f: a.set_xticks([.2, .6], ["aa", "bb"], color="red"), T(labelcolor="blue")))
show("labels' color, then reset of minor", seq(T(labelcolor="blue"), lambda a, f: a.set_xticks([.2, .6], ["aa", "bb"], color="red"), T(which="minor", reset=True)))
show("turned", seq(T(labelcolor="red", labelrotation=45)))
show("twinx", lambda a, f: (a.tick_params(axis="y", labelcolor="red"), a.twinx().tick_params(axis="y", labelcolor="blue", color="magenta")))
show("clear", lambda a, f: (minor(a, f), a.tick_params(colors="red"), a.set_xticks([.2], ["aa"], color="blue"), a.clear()))
show("clear, offset", lambda a, f: (a.tick_params(axis="y", labelcolor="red"), a.clear(), a.set_ylim(0, 1e-9)))
show("labels above", T(axis="x", labeltop=True, labelcolor="red"))
show("rc color", T(), rc={"xtick.color": "red"}); show("rc labelcolor", T(), rc={"ytick.labelcolor": "red"}); show("rc both", T(axis="x", color="blue"), rc={"xtick.color": "red", "xtick.labelcolor": "lime"})
show("rc color, tick_params", T(labelcolor="blue"), rc={"xtick.color": "red"}); show("rc offset", T(), (0, 1e-9), rc={"ytick.labelcolor": "red"})
