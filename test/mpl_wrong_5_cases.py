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
