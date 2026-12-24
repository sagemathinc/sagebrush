"""Tick labels set by position under a fixed aspect, and set_yinverted where one limit was given; the .out file is Matplotlib 3.11.1's."""
import io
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

# The ticks of an axis a fixed aspect makes shorter, and the labels set by position on them: chosen for the whole box until
# the figure is drawn, or get_position called, for the shrunk one from then on; and limits given equal, widened at once on
# the scale of that moment
def go(shape, asp, fs, axis, eq, own):
    f, a = plt.subplots(figsize=fs)
    if own:
        getattr(a, "set_%sticklabels" % axis)(list("ABCDEFGHIJ"))
    if eq:
        a.plot([0, shape[1]], [0, shape[0]])
        a.set_aspect(asp)
    else:
        a.imshow([[i + j for j in range(shape[1])] for i in range(shape[0])], aspect=asp)
    f.canvas.draw()
    t, l = getattr(a, "get_%sticks" % axis)(), getattr(a, "get_%sticklabels" % axis)()
    return [round(float(v), 4) + 0.0 for v in t], [q.get_text() for q in l]


def one(name, f):
    try: print(name, f())
    except Exception as e: print(name, type(e).__name__, e)
    plt.close("all")
for sh in ((3, 1), (1, 3), (10, 2), (4, 4)):
    for asp in ("equal", 3, "auto"):
        for ax in "xy":
            for eq in (False, True):
                for own in (False, True):
                    one("ticks %s %s %s %s %s" % (sh, asp, ax, eq, own), lambda: go(sh, asp, (6.4, 4.8), ax, eq, own))
def drawn(asp, axis):
    import io, re
    f, a = plt.subplots()
    getattr(a, "set_%sticklabels" % axis)(["LEFT", "MIDDLE", "RIGHT"])
    a.imshow([[1], [2], [3]] if axis == "x" else [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10] * 3], aspect=asp)
    b = io.StringIO()
    with matplotlib.rc_context({"svg.fonttype": "none"}):
        f.savefig(b, format="svg")
    return [w for w in ("LEFT", "MIDDLE", "RIGHT") if re.search(">%s<" % w, b.getvalue())]
for ax in "xy":
    one("drawn " + ax, lambda: drawn("equal", ax))
lm = lambda a: [round(float(v), 4) for v in a.get_xlim() + a.get_ylim()]
def twice(sc, back, args, n):
    f, a = plt.subplots(); 
    if sc: a.set_yscale(sc)
    a.set_ylim(*args); r = [lm(a)]
    a.set_yscale(back); r.append(lm(a))
    for _ in range(n): a.invert_yaxis()
    r.append(lm(a)); a.set_yscale(sc or "linear"); return r + [lm(a)]
for sc, back in ((None, "log"), ("log", "linear")):
    for args in ((1, None), (2, 2), (.5, .5), (3, 7), (1, 1 + 1e-16)):
        for n in (0, 1, 2): one("inv %s %s %d" % (sc, args, n), lambda: twice(sc, back, args, n))
one("set", lambda: lm((lambda a: (a.set(ylim=(1, None), yscale="log", yinverted=True), a)[1])(plt.gca())))
one("set2", lambda: lm((lambda a: (a.set(ylim=(4, 4), yscale="log"), a)[1])(plt.gca())))
def loglab(asp, dr, sub):
    f, a = plt.subplots(figsize=(4, 6)); a.plot([1, 1e9], [1, 1e4]); a.set_xscale("log"); a.set_yscale("log"); a.set_xticklabels(list("ABCDEFGHIJKLMN")); a.set_yticklabels(list("abcdefghijkl")); a.set_aspect(asp)
    if sub: f.subplots_adjust(left=.3)
    if dr: f.canvas.draw()
    return [[round(float(v), 12) for v in a.get_xticks()], [float(v) for v in a.get_yticks()], [t.get_text() for t in a.get_xticklabels()], [t.get_text() for t in a.get_yticklabels()], lm(a)]
def linlab(asp, dr, sub, pos):
    f, a = plt.subplots(figsize=(4, 6)); a.plot([0, 1], [0, 5]); a.set_aspect(asp)
    if sub: f.subplots_adjust(left=.3)
    if pos: a.get_position()
    if dr: f.canvas.draw()
    return [[float(v) for v in a.get_xticks()], [float(v) for v in a.get_yticks()], lm(a)]
for asp in ("auto", "equal", .3, 4):
    for dr in (0, 1):
        for sub in (0, 1):
            one("log %s %d%d" % (asp, dr, sub), lambda: loglab(asp, dr, sub))
            for pos in (0, 1): one("lin %s %d%d%d" % (asp, dr, sub, pos), lambda: linlab(asp, dr, sub, pos))
def cb():
    f, a = plt.subplots(); i = a.imshow([[1], [2], [3]]); c = f.colorbar(i); f.canvas.draw(); return [float(v) for v in a.get_xticks()], [float(v) for v in c.ax.get_yticks()]
one("cb", cb)
def grid():
    f, ax = plt.subplots(2, 3); [q.imshow([[1, 2]] * 5) for q in ax.flat]; f.canvas.draw(); return [[float(v) for v in q.get_xticks()] for q in ax.flat][:2]
one("grid", grid)
one("add_axes", lambda: (lambda a: (a.imshow([[1], [2], [3]]), a.figure.canvas.draw(), [float(v) for v in a.get_xticks()])[2])(plt.figure().add_axes([0, 0, .5, 1])))
tk = lambda *axs: [[[float(v) for v in t] for t in (a.get_xticks(), a.get_yticks())] for a in axs]
def shared(sh, k, ratios, which, asp, lim, order):
    # (the locator's axis is the first of the Axes sharing it: its box, whichever Axes has the aspect)
    f = plt.figure(); g = f.add_gridspec(*sh, **ratios); a = f.add_subplot(g[0]); b = f.add_subplot(g[1], **{"share" + k: a}); a.plot([0, 4], [1, 2]); b.plot([0, 4], [0, 10])
    for w in which: (a, b)[w].set_aspect(asp)
    if lim: b.set_xlim(0, 4)
    if order: b.get_position(); r = tk(a, b); a.get_position(); return r + tk(a, b)
    f.canvas.draw(); return tk(b, a)
for sh in ((2, 1), (1, 2)):
    for k in "xy":
        for ratios in ({}, {"height_ratios": [1, 3]} if sh == (2, 1) else {"width_ratios": [1, 4]}):
            for which in ((), (0,), (1,), (0, 1)):
                for asp in ("equal", 4):
                    for lim in (0, 1):
                        for order in (0, 1): one("shared %s %s %s %s %s %d%d" % (sh, k, ratios, which, asp, lim, order), lambda: shared(sh, k, ratios, which, asp, lim, order))
def since(first, do, sub, log):
    # (the box the aspect left when last applied, until it is applied again or the Axes is placed anew)
    f, a = plt.subplots(); a.plot([1, 4], [1, 10]); a.set_xlim(1, 4)
    if log: a.set_xscale("log"); a.set_yscale("log"); a.set_xlim(1, 1e9); a.set_ylim(1, 1e4)
    if sub: f.subplots_adjust(left=.2)
    if first: a.set_aspect(first)
    f.canvas.draw(); r = tk(a); do(f, a); r += tk(a)
    a.set_xticks(a.get_xticks()[::2]); f.canvas.draw(); return r + tk(a) + [lm(a)]
for nm, do in (("equal", lambda f, a: a.set_aspect("equal")), ("auto", lambda f, a: a.set_aspect("auto")), ("lim", lambda f, a: a.set_ylim(1, 300)),
               ("xlim", lambda f, a: a.set_xlim(1, 90)), ("adjust", lambda f, a: f.subplots_adjust(right=.8)), ("place", lambda f, a: a.set_position([.1, .1, .5, .8])),
               ("same", lambda f, a: a.set_position(a.get_position(True))), ("size", lambda f, a: f.set_size_inches(12, 4)), ("pos", lambda f, a: (a.set_aspect(3), a.get_position())),
               ("box", lambda f, a: a.set_box_aspect(4)), ("cla", lambda f, a: (a.cla(), a.plot([0, 7], [0, 9]))), ("adj", lambda f, a: (a.set_aspect(1), a.set_adjustable("datalim")))):
    for first in (None, "equal", 5):
        for sub in (0, 1):
            for log in (0, 1): one("since %s %s %d%d" % (nm, first, sub, log), lambda: since(first, do, sub, log))
def boxasp(v, dr):
    f, a = plt.subplots(); a.plot([0, 4], [0, 10]); a.set_box_aspect(v)
    if dr: f.canvas.draw()
    return tk(a)
for v in (.2, 1, 5):
    for dr in (0, 1): one("boxasp %s %d" % (v, dr), lambda: boxasp(v, dr))
def owner(sc, share, do, asp):
    # (the locator's axis moves to an Axes cleared, or to the last of them once a scale is set)
    f, ax = plt.subplots(1, 3, **{share: True}); [q.plot([1, 4], [1, 9]) for q in ax]; ax[asp].set_aspect(6)
    getattr(ax[do], sc)(*(("linear",) if sc != "cla" else ())); [q.plot([1, 4], [1, 9]) for q in ax]
    f.canvas.draw(); return tk(*ax)
for sc in ("cla", "set_xscale", "set_yscale"):
    for share in ("sharex", "sharey"):
        for do in range(3):
            for i in range(3): one("owner %s %s %d %d" % (sc, share, do, i), lambda: owner(sc, share, do, i))
def moved(pars, size):
    f, a = plt.subplots(); a.set_aspect("equal"); a.set_xlim(1, 900); a.set_ylim(1, 30)
    if pars: f.subplots_adjust(left=.3)
    a.set_position([.2, .2, .3, .7]); r = tk(a); f.set_size_inches(*size); f.canvas.draw(); return r + tk(a)
for pars in (0, 1):
    for size in ((9, 3), (4, 9)): one("moved %d %s" % (pars, size), lambda: moved(pars, size))
def sized(share, who, size, log, asp, n, on):
    # (the tick count goes by the length and the label size of the locator's own axis, not of the Axes asked)
    f, ax = plt.subplots(*((n, 1) if share == "sharex" else (1, n)), **{share: True}); a = share[-1]
    for i, q in enumerate(ax): q.plot([1, 1e6 if log else 5], [1, 1e6 if log else 5]); q.set_box_aspect(1 + i)
    if asp: ax[0].set_aspect(asp)
    if log: getattr(ax[on], "set_%sscale" % a)("log")
    ax[who].tick_params(axis=a, labelsize=size); f.canvas.draw(); r = tk(*ax)
    ax[1].set_xticks(ax[1].get_xticks()[::2]); f.canvas.draw(); return r + tk(*ax)
for share in ("sharex", "sharey"):
    for who in (0, 1):
        for size in (6, 14, 24):
            for asp in (None, "equal"): one("sized %s %d %d %s" % (share, who, size, asp), lambda: sized(share, who, size, 0, asp, 2, 0))
            for n in (2, 3):
                for on in range(n): one("sized log %s %d %d %d %d" % (share, who, size, n, on), lambda: sized(share, who, size, 1, None, n, on))
def size_of(how, v, log):
    # (tick_params' size of the major ticks, or the rcParams of now; one given to the labels alone doesn't count)
    f, a = plt.subplots(); a.plot([1, 700], [1, 1e5]); f.canvas.draw()
    if log: a.set_yscale("log")
    if how == "rc": plt.rcParams["xtick.labelsize"] = plt.rcParams["ytick.labelsize"] = v
    elif how == "labels": plt.xticks(fontsize=v); plt.yticks(fontsize=v)
    else: a.tick_params(labelsize=v, which=how)
    r = tk(a); a.tick_params(reset=True); r += tk(a); plt.rcdefaults(); return r
for how in ("rc", "labels", "major", "minor", "both"):
    for v in (5, 30, "xx-large"):
        for log in (0, 1): one("size of %s %s %d" % (how, v, log), lambda: size_of(how, v, log))
def six():
    f, (a, b) = plt.subplots(2, 1, sharex=True); a.plot([0, 5], [0, 3]); b.plot([0, 5], [1, 2]); a.set_aspect("equal"); b.set_xlim(0, 5)
    b.tick_params(axis="x", labelsize=14); b.set_xticklabels(list("uvwxyz")); s = io.StringIO(); f.savefig(s, format="svg")
    return [t.get_text() for t in b.get_xticklabels()] + [[c for c in "uvwxyz" if "<!-- %s -->" % c in s.getvalue() or ">%s</text>" % c in s.getvalue()]]
one("six labels", six)
