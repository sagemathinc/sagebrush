"""Arguments that once drew another picture than asked for: bar(log=), Axes properties given where an Axes is made,
figure(num=), plot(drawstyle=), and contourf(origin=, extent=). Run by Matplotlib 3.11.1 for the expected output
(mpl_wrong_5_cases.out), and by Sagebrush."""
import io
import warnings
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm


def plain(v):
    if isinstance(v, (list, tuple)):
        return type(v)(plain(x) for x in v)
    return v.item() if isinstance(v, np.generic) else v


def t(name, f):
    plt.close("all")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            r = plain(f())
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(name, "|", r)


def lim(ax=None):
    ax = ax or plt.gca()
    return [round(float(v), 4) for v in (*ax.get_xlim(), *ax.get_ylim())]


def last(*calls):
    """the calls made in turn, then the limits"""
    def f():
        for c in calls:
            c()
        return lim()
    return f


def full():
    return plt.figure(figsize=(4, 4)).add_axes((0, 0, 1, 1))


def pixels():
    b = io.BytesIO()
    plt.gcf().savefig(b, format="png", dpi=100)
    b.seek(0)
    return plt.imread(b)[:, :, :3]


print("== bar(log=)")
for v in ([1, 10, 1000], [0, 5, 50], [3, 3, 3]):
    for log in (True, False, None, 1):
        for kind in ("bar", "barh"):
            def f():
                a = plt.subplots()[1]
                getattr(a, kind)([1, 2, 3], v, log=log)
                return lim(a), a.get_xscale(), a.get_yscale()
            t("%s %s log=%s" % (kind, v, log), f)
t("bar categories", lambda: (plt.bar(["a", "b"], [1, 1000], log=True), lim(), [x.get_text() for x in plt.gca().get_xticklabels()])[1:])
t("barh categories", lambda: (plt.barh(["a", "b"], [1, 1000], log=True), lim(), [x.get_text() for x in plt.gca().get_yticklabels()])[1:])
t("bar on bars", last(lambda: plt.bar([1, 2], [1, 1000], log=True), lambda: plt.bar([1, 2], [1, 5], bottom=[1, 1000], log=True)))
t("bar then without log", lambda: (plt.bar([1, 2], [1, 1000], log=True), plt.bar([3], [9999]), lim(), plt.gca().get_yscale())[2:])
t("bar bottom", last(lambda: plt.bar([1, 2], np.array([1, 1000]), bottom=.01, log=True)))
t("bar none", lambda: (plt.bar([], [], log=True), plt.gca().get_yscale())[1])


def f():
    a, b = plt.subplots(1, 2, sharey=True)[1]
    a.bar([1, 2], [1, 1000], log=True)
    b.plot([1, 2], [5, 9])
    return lim(a), lim(b), b.get_yscale()


t("bar sharey", f)
for kw in ({}, dict(histtype="step"), dict(stacked=True), dict(density=True), dict(orientation="horizontal")):
    t("hist log %s" % kw, last(lambda: plt.hist([[1, 1, 2, 5], [1, 2, 2, 2]], bins=4, log=True, **kw)))

print("== Axes properties")


def state(a):
    return (lim(a), a.get_xscale(), a.get_yscale(), [round(float(v), 4) for v in a.get_xticks()], [x.get_text() for x in a.get_xticklabels()],
            [round(float(v), 4) for v in a.get_yticks()], a.get_title(), a.get_xlabel(), a.get_ylabel(), a.get_aspect(),
            [round(float(v), 3) for v in a.get_facecolor()], a.get_autoscalex_on(), a.get_autoscaley_on())


MAKE = {
    "add_subplot": lambda k: plt.figure().add_subplot(1, 1, 1, **k),
    "add_subplot(GridSpec)": lambda k: plt.figure().add_subplot(plt.GridSpec(2, 2)[0, 0], **k),
    "add_axes": lambda k: plt.figure().add_axes((.1, .1, .8, .8), **k),
    "subplot": lambda k: plt.subplot(2, 1, 2, **k),
    "axes": lambda k: plt.axes(**k),
    "subplots": lambda k: plt.subplots(subplot_kw=k)[1],
    "set": lambda k: (lambda a: (a.set(**k), a)[1])(plt.subplots()[1]),
}
KW = [dict(xlim=(0, 20)), dict(ylim=(5, 1)), dict(xlim=(None, 3)), dict(xticks=[0, 2]), dict(xticks=[0, 1, 2], xticklabels=["a", "b", "c"]),
      dict(yticks=np.array([1, 2]), yticklabels=["p", "q"]), dict(xticks=[], yticks=[]), dict(xscale="log"), dict(yscale="log", ylim=(1, 100)),
      dict(ylim=(1, 100), yscale="log"), dict(title="T", xlabel="X", ylabel="Y"), dict(aspect="equal"), dict(aspect=2), dict(facecolor="red"),
      dict(fc=(0, 1, 0, .5)), dict(facecolor=None), dict(xinverted=True), dict(xmargin=.5), dict(xbound=(0, 5)), dict(autoscalex_on=False),
      dict(bogus=1), dict(xscale="bad"), dict(facecolor="nope"), dict(xticks=[0, 1], xticklabels=["a"])]
for make, call in MAKE.items():
    for kw in KW:
        def f():
            a = call(kw)
            before = state(a)
            a.plot([1, 2, 3], [2, 30, 4])
            return before, lim(a), a.get_xscale(), a.get_yscale()
        t("%s %s" % (make, kw), f)


def f():
    a = plt.subplot(2, 1, 1, title="a")
    b, c, d = plt.subplot(2, 1, 1, title="a"), plt.subplot(2, 1, 1), plt.subplot(2, 1, 1, title="b")
    return a is b, a is c, a is d, len(plt.gcf().axes), plt.gca() is d


t("subplot again", f)


def f():
    a = plt.subplot(111)
    b = plt.gcf().add_subplot(111, sharex=a, ylim=(0, 7))
    a.plot([1, 2], [1, 2])
    b.plot([5, 9], [100, 200])
    return a is b, lim(a), lim(b), plt.gca() is b


t("one over another", f)
for share in ({}, dict(sharex=True), dict(sharex="col", sharey="row")):
    for kw in (dict(xlim=(0, 9), xlabel="X", ylabel="Y", title="T"), dict(xticks=[1, 2], yticks=[]), dict(yscale="log", ylim=(1, 100))):
        def f():
            ax = plt.subplots(2, 2, subplot_kw=kw, **share)[1]
            ax[0][0].plot([1, 5], [1, 50])
            ax[1][1].plot([2, 7], [3, 9])
            return [(lim(a), a.get_xlabel(), a.get_ylabel(), a.get_title(), len(a.get_xticks()), a.get_yscale()) for r in ax for a in r]
        t("subplots %s %s" % (share, kw), f)
t("3d", lambda: (lambda a: (lim(a), a.elev, a.get_title()))(plt.figure().add_subplot(projection="3d", elev=10, xlim=(0, 5), title="T")))

print("== figure(num=)")


def ids():
    return plt.get_fignums(), plt.get_figlabels(), plt.gcf().number, plt.gcf().get_label()


def f():
    a, b = plt.figure(1), plt.figure(2)
    c = plt.figure(1)
    out = [a is c, a is b, ids()]
    d = plt.figure("name")
    out += [ids(), plt.figure("name") is d]
    plt.figure(7)
    plt.figure()
    out += [ids()]
    for which in (8, "name", "none", 99, a, None):
        plt.close(which)
        out += [ids()]
    out += [plt.fignum_exists(v) for v in (1, 2, 7, "name", "")]
    plt.close("all")
    return out + [plt.get_fignums(), plt.figure().number]


t("numbers and labels", f)


def f():
    plt.figure(1)
    plt.plot([1, 2], [3, 4])
    plt.figure(2)
    plt.plot([5, 6], [7, 8])
    plt.figure(1)
    plt.plot([1, 9], [3, 4])
    return [(plt.figure(n).number, lim()) for n in (1, 2)]


t("drawn into", f)
for args, kw in (((1,), dict(figsize=(2, 2))), (("x",), dict(figsize=(2, 2))), ((1.7,), {}), (("all",), {}), ((1,), dict(clear=True)),
                 ((-3,), {}), ((0,), {}), (("",), {})):
    t("figure %s %s" % (args, kw), lambda: (plt.figure(1), plt.figure(*args, **kw), ids())[2])
t("cleared", lambda: (plt.figure(1), plt.plot([1, 2]), len(plt.figure(1).axes), len(plt.figure(1, clear=True).axes))[2:])
for v in (1.0, [1], None, "all", 3):
    t("close %r" % (v,), lambda: ([plt.figure(k) for k in (1, 2, 3)], plt.close(v), plt.get_fignums())[2])
t("the one before is current", lambda: (plt.figure(5), plt.figure(2), plt.figure(5), plt.close(), plt.gcf().number, plt.figure().number)[4:])
t("subplots(num=)", lambda: (plt.subplots(num=4), ids())[1])
t("subplots(num=, clear=)", lambda: (plt.subplots(num="a"), plt.subplots(2, num="a", clear=True), len(plt.gcf().axes), ids())[2:])


def f():
    a = plt.figure(1)
    x = plt.subplot()
    b = plt.figure(2)
    plt.sca(x)
    out = [ids()]
    a.set_label("p")
    b.set_label("q")
    return out + [plt.get_figlabels(), plt.figure("q") is b]


t("sca and labels", f)

print("== figure(frameon=, label=)")
for kw in ({}, dict(frameon=False), dict(frameon=True), dict(frameon=None), dict(frameon=False, facecolor="red"), dict(frameon=False, edgecolor="red")):
    def f():
        g = plt.figure(figsize=(1, 1), **kw)
        g.add_axes((.4, .4, .2, .2))
        b = io.BytesIO()
        g.savefig(b, format="png", dpi=50)
        b.seek(0)
        return [round(float(v), 2) for v in plt.imread(b)[2, 2]]
    t("corner %s" % kw, f)
t("close np.str_", lambda: (plt.figure("n"), plt.figure("m"), plt.fignum_exists(np.str_("n")), plt.close(np.str_("n")), plt.get_figlabels())[2:])


def corner(g, **kw):
    b = io.BytesIO()
    g.savefig(b, format="png", dpi=50, **kw)
    b.seek(0)
    return [round(float(v), 2) for v in plt.imread(b)[2, 2]]


for kw in ({}, dict(facecolor="red"), dict(facecolor=(0, 0, 1, .5)), dict(facecolor="none")):
    def f():
        g = plt.figure(figsize=(1, 1), frameon=False, **kw)
        first = g.get_facecolor(), g.patch.get_visible(), corner(g), corner(g, facecolor="blue")
        g.patch.set_visible(True)
        return first, g.get_facecolor(), corner(g), corner(g, facecolor="blue")
    t("hidden, then shown %s" % kw, f)


def f():
    g = plt.figure(figsize=(1, 1), frameon=False)
    g.set_facecolor("green")
    first = corner(g)
    g.patch.set_visible(True)
    return first, corner(g)


t("hidden, colored, then shown", f)
for kw in (dict(label="A"), dict(num="n", label="A"), dict(label=None), dict(label=3), dict(num=7, label="s")):
    t("label %s" % kw, lambda: (plt.figure(**kw).get_label(), plt.get_figlabels()))

print("== drawstyle=")
X, Y = [1, 2, 3, 4], [2, 1, 4, 3]
# (points on the horizontals and the verticals of every kind of step, with limits 0 to 5)
AT = [(x, y) for y in (1, 2, 3, 4) for x in (1.25, 1.75, 2.25, 2.75, 3.25, 3.75)] + [(x, y) for x in (1, 1.5, 2, 2.5, 3, 3.5, 4) for y in (1.25, 1.75, 2.5, 3.5)]


def drawn(call):
    def f():
        a = full()
        line = call(a)[0]
        a.set(xlim=(0, 5), ylim=(0, 5))
        im = pixels()
        n = im.shape[0]
        at = [(int(round((1 - y / 5) * (n - 1))), int(round(x / 5 * (n - 1)))) for x, y in AT]
        return ("".join("#" if (im[r - 4:r + 5, c - 4:c + 5] < .8).any() else "." for r, c in at), line.get_drawstyle(),
                [float(v) for v in line.get_xdata()], [float(v) for v in line.get_ydata()], line.get_marker())
    return f


for style in ("steps", "steps-pre", "steps-mid", "steps-post", "default", None):
    t("ds=%s" % style, drawn(lambda a: a.plot(X, Y, ds=style)))
    t("format, drawstyle=%s" % style, drawn(lambda a: a.plot(X, Y, "r-o", drawstyle=style)))
    t("set_drawstyle(%s)" % style, drawn(lambda a: (lambda q: (q[0].set_drawstyle(style), q)[1])(a.plot(X, Y))))
    t("step, set_drawstyle(%s)" % style, drawn(lambda a: (lambda q: (q[0].set_drawstyle(style), q)[1])(a.step(X, Y))))
t("arrays", drawn(lambda a: a.plot(np.array(X), np.array(Y), drawstyle="steps-mid")))
t("y only", drawn(lambda a: a.plot(Y, drawstyle="steps-post")))
t("a None", drawn(lambda a: a.plot(X, [2, None, 4, 3], drawstyle="steps-mid")))
t("a NaN", drawn(lambda a: a.plot(X, [2, 1, float("nan"), 3], drawstyle="steps-post")))
t("one point", drawn(lambda a: a.plot([1], [2], "o", drawstyle="steps-mid")))
t("no line", drawn(lambda a: a.plot(X, Y, ls="", marker="o", drawstyle="steps-mid")))
t("data set later", drawn(lambda a: (lambda q: (q[0].set_data(X, [1, 1, 3, 3]), q)[1])(a.plot(X, Y, ds="steps-post"))))
t("two groups", lambda: [(q.get_drawstyle(), list(q.get_ydata())) for q in plt.plot(X, Y, X, [1, 1, 1, 2], "k:", drawstyle="steps-mid")])
t("columns", lambda: [(q.get_drawstyle(), list(q.get_ydata())) for q in plt.plot(np.array([[1, 2], [3, 4], [5, 6]]), drawstyle="steps-mid")])
t("semilogy", lambda: (plt.semilogy(X, Y, drawstyle="steps-post")[0].get_drawstyle(), lim()))
t("empty", lambda: len(plt.plot([], [], drawstyle="steps-mid")))
t("not a style", lambda: plt.plot([1, 2], [1, 2], drawstyle="stepz"))
t("both", lambda: plt.plot([1, 2], [1, 2], drawstyle="steps", ds="steps"))
t("step's", lambda: [plt.step(X, Y, where=w)[0].get_drawstyle() for w in ("pre", "post", "mid")])
t("step's where first", drawn(lambda a: a.step(X, Y, drawstyle="steps-mid", where="post")))
t("step(ds=)", lambda: plt.step(X, Y, ds="steps-mid"))
for ls in ("steps", "steps-pre", "steps-mid", "steps-post", "steps--", "bogus", "dashed", "", None):
    t("linestyle %r" % (ls,), lambda: plt.plot(X, Y, linestyle=ls)[0].get_linestyle())

print("== contourf(origin=, extent=)")
Z = np.add.outer(np.arange(5.), 2 * np.arange(6.))
POINTS = [(x, y) for y in (.05, .3, .55, .8, .95) for x in (.05, .3, .55, .8, .95)]


def filled(*args, before=None, **kw):
    def f():
        a = full()
        if before:
            a.set(**before)
        a.contourf(*args, **kw)
        im = pixels()
        n = im.shape[0]
        return lim(a), " ".join("%02x%02x%02x" % tuple(int(round(float(v) * 255)) for v in im[int((1 - y) * (n - 1)), int(x * (n - 1))])
                                for x, y in POINTS)
    return f


for origin in (None, "lower", "upper", "image"):
    for extent in (None, (0, 1, 0, 1), (-3, 3, 10, 20), (1, 0, 0, 1), np.array([0, 1, 1, 0])):
        t("%s %s" % (origin, extent), filled(Z, origin=origin, extent=extent))
t("levels", filled(Z, [0, 3, 6, 14], origin="upper"))
t("x and y given", filled(np.arange(6) * 2., np.arange(5) * 3., Z, origin="upper", extent=(0, 1, 0, 1)))
t("log", filled(Z + 1, origin="upper", norm=LogNorm()))
t("limits before", filled(Z, origin="upper", extent=(0, 1, 0, 1), before=dict(xlim=(-1, 2))))
t("inverted", filled(Z, extent=(0, 1, 0, 1), before=dict(yinverted=True)))
with plt.rc_context({"image.origin": "lower"}):
    t("rcParams", filled(Z, origin="image"))
for kw in (dict(origin="bad"), dict(origin=3), dict(extent=(1, 2))):
    t(str(kw), filled(Z, **kw))
fill = lambda **kw: lambda: plt.contourf(Z, **kw)
t("then a line", last(fill(extent=(0, 1, 0, 1)), lambda: plt.plot([0, 2], [0, 3])))
t("after a line", last(lambda: plt.plot([-1, 2], [0, 9]), fill(extent=(0, 1, 0, 1))))
t("twice", last(fill(extent=(0, 1, 0, 1)), fill(extent=(1, 2, 0, 3))))
t("over an image", last(lambda: plt.imshow(Z), fill(origin="image")))
t("under an image", last(fill(), lambda: plt.imshow(Z)))
t("then limits", last(fill(origin="lower"), lambda: plt.xlim(1, 2)))


def f():
    a, b = plt.subplots(1, 2, sharex=True, sharey=True)[1]
    a.contourf(Z, extent=(0, 1, 0, 1))
    b.plot([0, 9], [1, 2])
    return lim(a), lim(b)


t("shared", f)

# ---------------------------------------------------------------- what the review found
def png(f):
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); return np.asarray(plt.imread(b))[:, :, :3]
def r(v):
    if isinstance(v, (tuple, list)): return type(v)(r(x) for x in v)
    return round(float(v), 4) if isinstance(v, (float, np.floating)) else v
val = lambda name, fn: t(name, lambda: r(fn()))
P = plt
def f2(**k): f, a = P.subplots(); return len(P.figure(f, **k).axes)
val("2 clear", lambda: f2(clear=True)); val("2 plain", lambda: f2()); val("2 num", lambda: (lambda f: len(P.figure(f.number, clear=True).axes))(P.subplots()[0])); val("2 subplots", lambda: (lambda f: len(P.subplots(num=f.number, clear=True)[0].axes))(P.subplots()[0]))
val("2 size", lambda: (lambda f: P.figure(f, figsize=(2, 2)).get_size_inches())(P.subplots()[0]))
for ds in ("steps", "steps-mid", None): val("3 %s" % ds, lambda: (P.plot(ds=ds), P.xlim(), P.ylim())[1:]); val("3e %s" % ds, lambda: (P.plot([], [], ds=ds), P.xlim(), P.ylim())[1:]); val("3n %s" % ds, lambda: len(P.plot(ds=ds)))
def red(f):
    a = png(f); m = (a[:, :, 0] > .9) & (a[:, :, 1] < .3); ys, xs = np.nonzero(m.any(axis=1))[0], np.nonzero(m.any(axis=0))[0]; return [int(v) // 12 for v in (xs[0], ys[0], xs[-1], ys[-1])] if m.any() else None
def f5(ds0, ds1, fmt="ro"):
    f = P.figure(figsize=(4, 4), dpi=100); a = f.add_axes([0, 0, 1, 1]); l, = a.plot([1, 2, 3], [1, 1, 1], fmt, ds=ds0); l.set_drawstyle(ds1); l.set_ydata([3, 3, 3]); a.axis([0, 4, 0, 4]); return red(f)
for d0 in ("steps", "steps-mid", "default"):
    for d1 in ("default", "steps-post"):
        for fmt in ("ro", "r-", "ro-"): val("5 %s %s %s" % (d0, d1, fmt), lambda: f5(d0, d1, fmt))
val("6 a", lambda: (lambda f: (P.get_figlabels(), P.figure('A') is f, f.get_label()))(P.figure(4, label='A'))); val("6 b", lambda: (P.subplots(num=8, label='A'), P.get_figlabels())[1]); val("6 c", lambda: (P.figure("B", label="A"), P.get_figlabels(), P.get_fignums())[1:]); val("6 d", lambda: (lambda f: (f.set_label("Z"), P.get_figlabels(), P.figure("Z") is f))(P.figure())[1:]); val("6 e", lambda: P.figure(label=3).get_label()); val("6 f", lambda: P.figure("q").get_label()); val("6 g", lambda: P.figure().get_label())
for v in (np.int64(1), 1, 1.0, np.float64(1), True, "1", None): val("7 exists %r" % type(v).__name__, lambda: (P.figure(1), P.fignum_exists(v))[1]); val("7 close %r" % type(v).__name__, lambda: (P.figure(1), P.close(v), P.get_fignums())[1:])
def close_kept():
    P.figure(1)
    try: P.close(np.int64(1))
    except TypeError: pass
    return P.get_fignums()
val("7 kept", close_kept); val("7 fig np", lambda: (P.figure(np.int64(3)), P.get_fignums())[1])
val("8 a", lambda: (lambda a: (a.plot([1, 2], [1, 3]), a.set_xlim(20, 30), a.set(autoscalex_on=True), a.get_xlim(), a.get_autoscalex_on()))(P.gca())[3:]); val("8 b", lambda: (lambda a: (a.plot([1, 2]), a.set(autoscalex_on=False), a.get_xlim(), a.get_ylim()))(P.gca())[2:])
val("8 c", lambda: (lambda a: (a.plot([1, 2], [1, 3]), a.set_xlim(20, 30), a.set(autoscalex_on=True), a.plot([5], [6]), a.get_xlim()))(P.gca())[-1]); val("8 d", lambda: (lambda a: (a.plot([1, 2]), a.get_xlim(), a.set(autoscalex_on=False), a.plot([9, 10]), a.get_xlim(), a.get_ylim()))(P.gca())[-2:]); val("8 e", lambda: (lambda a: (a.plot([1, 2]), a.set(autoscale_on=False), a.get_xlim(), a.get_ylim()))(P.gca())[-2:])
for sc, m, lim in (("log", .3, (None, 100)), ("log", .3, (1, None)), ("log", None, (None, 100)), ("linear", .3, (None, 100)), ("log", .3, None)):
    k = {"xscale": sc}
    if m is not None: k["xmargin"] = m
    if lim is not None: k["xlim"] = lim
    val("9 %s %s %s" % (sc, m, lim), lambda: P.subplot(111, **k).get_xlim())
val("9 order", lambda: P.subplot(111, xlim=(None, 100), xscale="log").get_xlim()); val("9 y", lambda: P.subplot(111, yscale='log', ymargin=.3, ylim=(None, 100)).get_ylim())
def f10a(): f, a = P.subplots(subplot_kw={'title': 'A'}); a.set_title('edited'); b = P.subplot(111, title='A'); return b is a, len(f.axes), b.get_title()
val("10 a", f10a); val("10 b", lambda: (P.subplot(111, title='A'), P.subplot(111, projection='rectilinear').get_title())[1]); val("10 c", lambda: (lambda a: (P.subplot(111, title='A') is a, P.subplot(111) is a, P.subplot(111, title="B") is a, len(P.gcf().axes)))(P.subplot(111, title='A'))); val("10 d", lambda: (lambda a: (P.subplot(111) is a, P.subplot(111, title="A") is a, len(P.gcf().axes)))(P.gcf().add_subplot(111))); val("10 e", lambda: (lambda a: (P.subplot(111, projection="rectilinear") is a, P.subplot(111, polar=False) is a, len(P.gcf().axes)))(P.subplot(111)))
val("10 f", lambda: (lambda a: (P.subplot(111, projection="3d") is a, len(P.gcf().axes)))(P.subplot(111, projection="3d")))
for v in (None, False, True):
    val("4 x %r" % (v,), lambda: (lambda a: (a.plot([3, 8], [2, 7]), a.get_xlim(), a.get_ylim(), a.get_autoscalex_on()))(P.subplot(111, autoscalex_on=v))[1:]); val("4 on %r" % (v,), lambda: (lambda a: (a.plot([3, 8], [2, 7]), a.get_xlim(), a.get_ylim()))(P.subplot(111, autoscale_on=v))[1:])
for k, v in (("label", "one"), ("gid", "one"), ("url", "one")):
    val("11 " + k, lambda: getattr(P.subplot(111, **{k: v}), "get_" + k)()); val("11 set " + k, lambda: (lambda a: (a.set(**{k: v}), getattr(a, "get_" + k)())[1])(P.gca()))
def col(kind, setup, ext=None, ys=(200,), xs=(5, 40, 100, 160, 200, 250, 300, 320, 350, 395), z=[[0, 2], [0, 2]], xy=None, before=False, save=False):
    f = P.figure(figsize=(4, 4), dpi=100); a = f.add_axes([0, 0, 1, 1])
    if before: setup(a)
    k = {} if ext is None else {"extent": ext}
    a.contourf(*([] if xy is None else xy), z, levels=[0, .5, 1, 1.5, 2], colors=['red', 'blue', 'lime', 'yellow'], **k)
    if save: png(f)
    if not before: setup(a)
    p = png(f); return " ".join("%02x%02x%02x" % tuple(int(round(float(c) * 255)) for c in p[y, x]) for y in ys for x in xs), r(a.get_xlim()), r(a.get_ylim())
lx, ly = (lambda a: a.set_xscale("log")), (lambda a: a.set_yscale("log")); lb = lambda a: (lx(a), ly(a)); grid = np.add.outer(np.linspace(0, 1, 5), np.linspace(0, 1, 6)); rows = (5, 60, 150, 200, 260, 390)
for b in (False, True):
    val("c x %s" % b, lambda: col("x", lx, (1, 100, 0, 2), before=b)); val("c y %s" % b, lambda: col("y", ly, (0, 2, 1, 1000), rows, z=[[0, 0], [2, 2]], before=b))
    val("c zero %s" % b, lambda: col("0", lx, (0, 100, 0, 2), before=b)); val("c index %s" % b, lambda: col("i", lx, None, z=grid, before=b)); val("c neg %s" % b, lambda: col("n", lx, (-5, 100, 0, 2), before=b))
val("c saved", lambda: col("x", lx, (1, 100, 0, 2), save=True)); val("c lim", lambda: col("x", lambda a: (lx(a), a.set_xlim(10, 50)), (1, 100, 0, 2))); val("c zero lim", lambda: col("x", lambda a: (lx(a), a.set_xlim(.01, 50)), (0, 100, 0, 2)))
val("c inv", lambda: col("x", lambda a: (lx(a), a.invert_xaxis()), (1, 100, 0, 2))); val("c back", lambda: col("x", lambda a: (lx(a), a.set_xscale("linear")), (1, 100, 0, 2), save=True)); val("c XY", lambda: col("x", lx, None, z=grid, xy=([1, 2, 5, 9, 30, 100], [0, 1, 2, 3, 4])))
def au(*steps):
    def go():
        a = P.gca(); out = []
        for s in steps:
            v = s(a)
            if isinstance(v, tuple) and len(v) == 2 and isinstance(v[0], float): out.append(v)
        return out + [a.get_xlim(), a.get_ylim(), a.get_autoscalex_on()]
    return go
pl = lambda *v: (lambda a: a.plot(*v)); gx = lambda a: a.get_xlim(); on, off = (lambda a: a.set(autoscalex_on=True)), (lambda a: a.set(autoscalex_on=False)); lim = lambda a: a.set_xlim(20, 30); lg = lambda a: a.set_xscale("log")
for n, st in enumerate(((pl([1, 2]), gx, pl([9, 10, 11]), off), (pl([1, 2]), off, gx, on), (pl([1, 2]), off, on), (lim, pl([5, 6], [1, 2]), on), (lim, pl([5, 6], [1, 2]), gx, on), (lim, pl([5, 6], [1, 2]), gx, on, pl([7, 8], [1, 2])),
        (off, pl([1, 2, 3]), gx, on), (off, pl([1, 2, 3]), on), (off, on, pl([1, 2, 3])), (lg, off, pl([1, 2, 3])), (lg, pl([1, 20], [1, 2]), off), (lg, pl([1, 20], [1, 2]), gx, off, pl([100, 200], [1, 2])),
        (pl([1, 2]), lambda a: a.invert_xaxis(), off), (pl([1, 2]), lambda a: a.invert_xaxis(), off, on, pl([5, 6, 7])), (lim, on, lg), (pl([1, 2, 3]), gx, off, lg), (pl([1, 2, 3]), gx, off, on, lg), (off, lambda a: a.bar([1, 2], [3, 4]), on, gx), (pl([1, 2, 3]), lambda a: a.figure.savefig(io.BytesIO())))):
    val("a %d" % n, au(*st))
def share(k):
    f, (a, b) = P.subplots(1, 2, sharex=True); a.plot([1, 2]); b.plot([5, 6, 7, 8]); k(a, b); return a.get_xlim(), b.get_xlim(), a.get_autoscalex_on(), b.get_autoscalex_on()
val("s 0", lambda: share(lambda a, b: a.set(autoscalex_on=False))); val("s 1", lambda: share(lambda a, b: (a.get_xlim(), a.set(autoscalex_on=False), b.plot(range(20))))); val("s 2", lambda: share(lambda a, b: (a.set_xlim(2, 3), a.set(autoscalex_on=True)))); val("s 3", lambda: share(lambda a, b: (a.set_xlim(2, 3), a.set(autoscalex_on=True), a.plot(range(9)))))
for m in (.3, 0, -.2):
    val("m %s" % m, lambda: (lambda a: (a.set(xmargin=m), a.get_xlim(), a.set(xmargin=.1), a.get_xlim(), a.plot([1, 2]), a.get_xlim()))(P.gca())[1::2]); val("m log %s" % m, lambda: (lambda a: (a.set(xscale="log", xmargin=m, ymargin=m), a.get_xlim(), a.get_ylim()))(P.gca())[1:])
def mk(d1, me=None, d0="steps"):
    f = P.figure(figsize=(4, 4), dpi=100); a = f.add_axes([0, 0, 1, 1]); l, = a.step([1, 2, 3], [1, 1, 1], "ro", markevery=me, linewidth=0); l.set_drawstyle(d1); png(f); l.set_ydata([3, 2, 1]); l.set_xdata([1, 2, 3.5]); a.axis([0, 4, 0, 4])
    p = png(f); return [bool(p[400 - int(100 * y), int(100 * x), 1] < .5) for x, y in ((1, 3), (2, 2), (3.5, 1), (1, 1), (2, 1), (3, 1))]
for d in ("default", "steps-mid"): val("d %s" % d, lambda: mk(d)); val("d every %s" % d, lambda: mk(d, 2))
val("l", lambda: (P.figure(1, label="A"), P.figure(1, label="B").get_label(), P.get_figlabels())[1:]); val("l none", lambda: P.figure(label=None).get_label()); val("l sub", lambda: (P.subplots(label="Q"), P.get_figlabels())[1])
val("k", lambda: (lambda a: (a.set_label(3), a.get_label(), a.set_label(None), a.get_label(), a.set_gid(4), a.get_gid(), a.cla(), a.get_gid()))(P.gca())[1::2]); val("k 3d", lambda: P.figure().add_subplot(projection="3d", label="z", gid="q").get_label())
def f10(mk0, **k): a = mk0(); b = P.subplot(111, **k); return b is a, len(P.gcf().axes)
for n, m0 in (("subplots", lambda: P.subplots()[1]), ("subplot", lambda: P.subplot(111)), ("gca", lambda: P.gca()), ("add", lambda: P.figure().add_subplot(111)), ("axes", lambda: P.axes()), ("title", lambda: P.axes(title="A")), ("3d", lambda: P.subplot(111, projection="3d")), ("3d el", lambda: P.subplot(111, projection="3d", elev=3)), ("kw", lambda: P.subplots(subplot_kw={"projection": "3d"})[1])):
    for k in ({}, {"projection": "rectilinear"}, {"title": "A"}, {"projection": "3d"}, {"projection": "3d", "elev": 3}): val("r %s %s" % (n, k), lambda: f10(m0, **k))
