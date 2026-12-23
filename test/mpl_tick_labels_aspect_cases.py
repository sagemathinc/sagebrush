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
