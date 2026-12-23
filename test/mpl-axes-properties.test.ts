// How the Axes properties act on one another and on the picture: the order they are given in, the view a pending
// autoscale leaves, twins, the color cycle, what is drawn and where, against Matplotlib 3.11.1 (NumPy 2.5.1,
// CPython 3.14.10): each program's output there.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const run = (code: string): string => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 26 });

const PRELUDE = `import io, warnings, matplotlib as mpl
import matplotlib.pyplot as plt, numpy as np
from matplotlib import cycler
from matplotlib.text import Text
warnings.simplefilter("ignore")
R = lambda v: [round(float(x), 5) + 0.0 for x in v]
ax = lambda **k: plt.figure().add_subplot(**k)
rect = lambda **k: plt.figure(figsize=(2, 2)).add_axes([0.2, 0.2, 0.6, 0.6], **k)
def t(name, f):
    try:
        print(name, f())
    except Exception as e:
        print(name, type(e).__name__, str(e).split("\\n")[0])
    plt.close("all")
def px(fig, *points, **k):
    b = io.BytesIO(); fig.savefig(b, format="png", dpi=100, **k); b.seek(0)
    a = plt.imread(b)
    return [[round(float(v), 2) + 0.0 for v in a[y, x]] for x, y in points]
def after(a, *steps):
    for s in steps:
        s(a)
    return a
`;

test("savefig(transparent=True) drops the background, however its color was set, and the next picture has it, as Matplotlib's", () => {
  const out = run(PRELUDE + `def by_set(**k):
    a = rect(); a.set_facecolor("red"); return a
def by_patch(**k):
    a = rect(facecolor="blue"); a.set(facecolor="red"); return a
for name, make in (("facecolor=", lambda: rect(facecolor="red")), ("set_facecolor", by_set), ("set", by_patch)):
    t(name, lambda: (lambda f: (px(f, (100, 100), transparent=True)[0][3], px(f, (100, 100)), px(f, (100, 100), transparent=False)))(make().figure))
def rc():
    with mpl.rc_context({"savefig.transparent": True}):
        return px(by_set().figure, (100, 100))[0][3]
t("rcParams", rc)
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "facecolor= (0.0, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])",
    "set_facecolor (0.0, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])",
    "set (0.0, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])",
    "rcParams 0.0",
  ]);
});

test("the view, the margins, the flags and the limits are taken in the order given, also by the setters called one by one, as Matplotlib's", () => {
  const out = run(PRELUDE + `def seen(k, plots=1):
    a = ax(**k); x, y = R(a.get_xlim()), R(a.get_ylim())
    a.plot([2, 4], [3, 9]); return x, y, R(a.get_xlim()), R(a.get_ylim())
for k in (dict(xmargin=0.3, autoscalex_on=False), dict(autoscalex_on=False, xmargin=0.3), dict(ymargin=0.3, autoscaley_on=False), dict(xmargin=0.3, autoscale_on=False), dict(xmargin=0.3, ymargin=0.1, autoscalex_on=False),
          dict(xmargin=0.3, xlim=(0, 1)), dict(xscale="log", xmargin=0.3, autoscalex_on=False), dict(xmargin=0.3, xinverted=True), dict(xmargin=0.3, xbound=(1, 4)), dict(xlim=(0, 1), autoscalex_on=True), dict(xlim=(3, 1), autoscalex_on=True, xmargin=0.2)):
    t(k, lambda: seen(k))
    t("called", lambda: seen({}) and (lambda a: (after(a, *[lambda a, n=n, v=v: getattr(a, "set_" + n)(v) for n, v in k.items()]), a.plot([2, 4], [3, 9]), R(a.get_xlim()), R(a.get_ylim()))[2:])(ax()))
for k in (dict(xscale="log", xmargin=0.3, xlim=(-1, 8)), dict(xscale="log", xlim=(-1, 8), xmargin=0.3), dict(yscale="log", ymargin=0.3, ylim=(-1, 8)), dict(xscale="log", xmargin=0.3, xlim=(None, 8)), dict(xscale="log", xlim=(0, None), xmargin=0.3)):
    t(k, lambda: (R(ax(**k).get_xlim()), R(ax(**k).get_ylim())))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "{'xmargin': 0.3, 'autoscalex_on': False} ([0.0, 1.0], [0.0, 1.0], [0.0, 1.0], [2.7, 9.3])",
    "called ([0.0, 1.0], [2.7, 9.3])",
    "{'autoscalex_on': False, 'xmargin': 0.3} ([0.0, 1.0], [0.0, 1.0], [0.0, 1.0], [2.7, 9.3])",
    "called ([0.0, 1.0], [2.7, 9.3])",
    "{'ymargin': 0.3, 'autoscaley_on': False} ([0.0, 1.0], [0.0, 1.0], [1.9, 4.1], [0.0, 1.0])",
    "called ([1.9, 4.1], [0.0, 1.0])",
    "{'xmargin': 0.3, 'autoscale_on': False} ([0.0, 1.0], [0.0, 1.0], [0.0, 1.0], [0.0, 1.0])",
    "called ([0.0, 1.0], [0.0, 1.0])",
    "{'xmargin': 0.3, 'ymargin': 0.1, 'autoscalex_on': False} ([0.0, 1.0], [-0.06, 0.06], [0.0, 1.0], [2.4, 9.6])",
    "called ([0.0, 1.0], [2.4, 9.6])",
    "{'xmargin': 0.3, 'xlim': (0, 1)} ([0.0, 1.0], [0.0, 1.0], [0.0, 1.0], [2.7, 9.3])",
    "called ([0.0, 1.0], [2.7, 9.3])",
    "{'xscale': 'log', 'xmargin': 0.3, 'autoscalex_on': False} ([0.89125, 11.22018], [0.0, 1.0], [0.89125, 11.22018], [2.7, 9.3])",
    "called ([0.89125, 11.22018], [2.7, 9.3])",
    "{'xmargin': 0.3, 'xinverted': True} ([0.08, -0.08], [0.0, 1.0], [4.6, 1.4], [2.7, 9.3])",
    "called ([4.6, 1.4], [2.7, 9.3])",
    "{'xmargin': 0.3, 'xbound': (1, 4)} ([1.0, 4.0], [0.0, 1.0], [1.4, 4.6], [2.7, 9.3])",
    "called ([1.4, 4.6], [2.7, 9.3])",
    "{'xlim': (0, 1), 'autoscalex_on': True} ([0.0, 1.0], [0.0, 1.0], [1.9, 4.1], [2.7, 9.3])",
    "called ([1.9, 4.1], [2.7, 9.3])",
    "{'xlim': (3, 1), 'autoscalex_on': True, 'xmargin': 0.2} ([3.0, 1.0], [0.0, 1.0], [4.4, 1.6], [2.7, 9.3])",
    "called ([4.4, 1.6], [2.7, 9.3])",
    "{'xscale': 'log', 'xmargin': 0.3, 'xlim': (-1, 8)} ([0.89125, 8.0], [0.0, 1.0])",
    "{'xscale': 'log', 'xlim': (-1, 8), 'xmargin': 0.3} ([0.89125, 8.0], [0.0, 1.0])",
    "{'yscale': 'log', 'ymargin': 0.3, 'ylim': (-1, 8)} ([0.0, 1.0], [0.89125, 8.0])",
    "{'xscale': 'log', 'xmargin': 0.3, 'xlim': (None, 8)} ([0.89125, 8.0], [0.0, 1.0])",
    "{'xscale': 'log', 'xlim': (0, None), 'xmargin': 0.3} ([0.89125, 11.22018], [0.0, 1.0])",
  ]);
});

test("autoscale flags changed after a plot: the view is what it was, or is taken again; None changes nothing, as Matplotlib's", () => {
  const out = run(PRELUDE + `def f(off, *steps):
    a = ax()
    if off:
        a.set_autoscale_on(False)
    a.plot([2, 10], [0, 8])
    for s in steps:
        s(a)
    v = R(a.get_xlim()), R(a.get_ylim())
    a.plot([20, 30], [40, 50])
    return v, R(a.get_xlim()), R(a.get_ylim()), a.get_autoscale_on()
for name, steps in (("x False", (lambda a: a.set_autoscalex_on(False),)), ("x True", (lambda a: a.set_autoscalex_on(True),)), ("y False", (lambda a: a.set_autoscaley_on(False),)), ("y True", (lambda a: a.set_autoscaley_on(True),)),
                    ("on False", (lambda a: a.set_autoscale_on(False),)), ("autoscale(False)", (lambda a: a.autoscale(False),)), ("autoscale(False, 'y')", (lambda a: a.autoscale(False, axis="y"),)), ("autoscale(True)", (lambda a: a.autoscale(True),)), ("autoscale(None)", (lambda a: a.autoscale(None),)),
                    ("x None", (lambda a: a.set_autoscalex_on(None),)), ("off, on", (lambda a: a.autoscale(False), lambda a: a.set_autoscale_on(True))), ("off, margins", (lambda a: a.set_autoscaley_on(False), lambda a: a.set_ymargin(0.5))),
                    ("margins, off", (lambda a: a.set_ymargin(0.5), lambda a: a.set_autoscaley_on(False))), ("read, off", (lambda a: a.get_ylim(), lambda a: a.set_autoscaley_on(False)))):
    t(name, lambda: f(False, *steps)); t(name + ", off before", lambda: f(True, *steps))
for n in ("autoscalex_on", "autoscaley_on", "autoscale_on"):
    t(n, lambda: (lambda a: (a.plot([2, 4], [0, 1]), R(a.get_xlim()), R(a.get_ylim()), a.get_autoscale_on())[1:])(ax(**{n: None})))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "x False (([0.0, 1.0], [-0.4, 8.4]), [0.0, 1.0], [-2.5, 52.5], False)",
    "x False, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "x True (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "x True, off before (([1.6, 10.4], [0.0, 1.0]), [0.6, 31.4], [0.0, 1.0], False)",
    "y False (([1.6, 10.4], [0.0, 1.0]), [0.6, 31.4], [0.0, 1.0], False)",
    "y False, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "y True (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "y True, off before (([0.0, 1.0], [-0.4, 8.4]), [0.0, 1.0], [-2.5, 52.5], False)",
    "on False (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "on False, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "autoscale(False) (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "autoscale(False), off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "autoscale(False, 'y') (([1.6, 10.4], [0.0, 1.0]), [0.6, 31.4], [0.0, 1.0], False)",
    "autoscale(False, 'y'), off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "autoscale(True) (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "autoscale(True), off before (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "autoscale(None) (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "autoscale(None), off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "x None (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "x None, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "off, on (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "off, on, off before (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-2.5, 52.5], True)",
    "off, margins (([1.6, 10.4], [0.0, 1.0]), [0.6, 31.4], [0.0, 1.0], False)",
    "off, margins, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "margins, off (([1.6, 10.4], [0.0, 1.0]), [0.6, 31.4], [0.0, 1.0], False)",
    "margins, off, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "read, off (([1.6, 10.4], [-0.4, 8.4]), [0.6, 31.4], [-0.4, 8.4], False)",
    "read, off, off before (([0.0, 1.0], [0.0, 1.0]), [0.0, 1.0], [0.0, 1.0], False)",
    "autoscalex_on ([1.9, 4.1], [-0.05, 1.05], True)",
    "autoscaley_on ([1.9, 4.1], [-0.05, 1.05], True)",
    "autoscale_on ([1.9, 4.1], [-0.05, 1.05], True)",
  ]);
});

test("a later plt.subplot chooses the Axes plt.subplots or GridSpec.subplots made, whose keywords sharex and sharey are, as Matplotlib's", () => {
  const out = run(PRELUDE + `for name, make, k in (("sharex=None", lambda: plt.subplots()[1], dict(sharex=None, sharey=None)), ("no keyword", lambda: plt.subplots()[1], {}), ("others", lambda: plt.subplots()[1], dict(title="x")),
                      ("subplot_kw", lambda: plt.subplots(subplot_kw=dict(title="x"))[1], dict(title="x")), ("both", lambda: plt.subplots(subplot_kw=dict(title="x"))[1], dict(title="x", sharex=None, sharey=None)), ("gridspec", lambda: np.ravel(plt.figure().add_gridspec(1, 1).subplots())[0], dict(sharex=None, sharey=None)),
                      ("twin's", lambda: (lambda a: (a.twinx(), a)[1])(plt.subplots()[1]), dict(sharex=None, sharey=None))):
    t(name, lambda: (lambda a: (plt.subplot(111, **k) is a, len(plt.gcf().axes)))(make()))
def shared():
    f, (a, b) = plt.subplots(1, 2, sharex=True); return plt.subplot(1, 2, 2, sharex=a, sharey=None) is b, len(f.axes)
t("shared", shared)
t("cleared", lambda: (lambda a: (a.cla(), plt.subplot(111, title="q") is a, len(plt.gcf().axes))[1:])(ax(title="q")))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "sharex=None (True, 1)",
    "no keyword (True, 1)",
    "others (False, 2)",
    "subplot_kw (False, 2)",
    "both (True, 1)",
    "gridspec (True, 1)",
    "twin's (True, 2)",
    "shared (True, 2)",
    "cleared (False, 2)",
  ]);
});

test("the color cycle: cleared with the Axes, empty, and every form set_prop_cycle takes, as Matplotlib's", () => {
  const out = run(PRELUDE + `c = lambda a: [a.plot([1, 2])[0].get_color() for i in range(3)]
t("cla", lambda: (lambda a: (a.cla(), c(a))[1])(ax(prop_cycle=cycler(color=["r"]))))
t("clear", lambda: (lambda a: (a.set_prop_cycle(color=["r"]), a.clear(), c(a))[2])(ax()))
def rc():
    a = ax(prop_cycle=cycler(color=["r"]))
    with mpl.rc_context({"axes.prop_cycle": cycler(color=["g", "k"])}):
        a.cla()
    return c(a)
t("cla in an rc context", rc)
t("None", lambda: (lambda a: (a.set_prop_cycle(None), c(a))[1])(ax(prop_cycle=cycler(color=["r"]))))
for name, args, k in (("color=", (), dict(color=["r", "g"])), ("a string", (), dict(color="rgb")), ("pair", ("color", ["m"]), {}), ("cycler", (cycler(color=["r"]),), {}), ("cycler=", (), {}), ("empty", (cycler(color=[]),), {}),
                      ("C1", (), dict(color=["C1"])), ("bad color", (), dict(color=["nope"])), ("bad name", (), dict(bogus=[1])), ("both", (cycler(color=["r"]),), dict(color=["b"])), ("three", (1, 2, 3), {}), ("not a cycler", (["r"],), {})):
    t(name, lambda: (lambda a: (a.set_prop_cycle(*args, **k), c(a))[1])(ax()))
for name, draw in (("plot", lambda a: a.plot([1, 2])), ("bar", lambda a: a.bar([1], [2])), ("scatter", lambda a: a.scatter([1], [2]))):
    t("empty, " + name, lambda: draw(ax(prop_cycle=cycler(color=[]))))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "cla [(0.12156862745098039, 0.4666666666666667, 0.7058823529411765), (1.0, 0.4980392156862745, 0.054901960784313725), (0.17254901960784313, 0.6274509803921569, 0.17254901960784313)]",
    "clear [(0.12156862745098039, 0.4666666666666667, 0.7058823529411765), (1.0, 0.4980392156862745, 0.054901960784313725), (0.17254901960784313, 0.6274509803921569, 0.17254901960784313)]",
    "cla in an rc context ['g', 'k', 'g']",
    "None [(0.12156862745098039, 0.4666666666666667, 0.7058823529411765), (1.0, 0.4980392156862745, 0.054901960784313725), (0.17254901960784313, 0.6274509803921569, 0.17254901960784313)]",
    "color= ['r', 'g', 'r']",
    "a string ['r', 'g', 'b']",
    "pair ['m', 'm', 'm']",
    "cycler ['r', 'r', 'r']",
    "cycler= TypeError cycler() must have positional OR keyword arguments",
    "empty IndexError list index out of range",
    "C1 ValueError Cannot put cycle reference ('C1') in prop_cycler",
    "bad color ValueError 'nope' does not look like a color arg",
    "bad name TypeError Unknown artist property: bogus",
    "both TypeError Cannot supply both positional and keyword arguments to this method.",
    "three TypeError cycler() takes 0-2 positional arguments but 3 were given",
    "not a cycler TypeError If only one positional argument given, it must be a Cycler instance.",
    "empty, plot IndexError list index out of range",
    "empty, bar IndexError list index out of range",
    "empty, scatter IndexError list index out of range",
  ]);
});

test("a pie hides the background, also of an Axes given frameon=True, and for good, as Matplotlib's", () => {
  const out = run(PRELUDE + `def pie(**k):
    a = rect(facecolor="red", **k); a.pie([1, 2]); return a
t("frameon=True", lambda: (lambda a: (px(a.figure, (45, 45)), a.get_frame_on()))(pie(frameon=True)))
t("none", lambda: (lambda a: (px(a.figure, (45, 45)), a.get_frame_on()))(pie()))
t("then on", lambda: (lambda a: (a.set_frame_on(True), px(a.figure, (45, 45)), a.get_frame_on())[1:])(pie()))
t("cla", lambda: (lambda a: (a.cla(), a.get_frame_on())[1])(pie()))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "frameon=True ([[1.0, 1.0, 1.0, 1.0]], False)",
    "none ([[1.0, 1.0, 1.0, 1.0]], False)",
    "then on ([[1.0, 0.0, 0.0, 1.0]], True)",
    "cla False",
  ]);
});

test("axisbelow= places the grid among what is drawn, and is the one of its making, not of its drawing, as Matplotlib's", () => {
  const out = run(PRELUDE + `RC = {"grid.color": "r", "grid.linewidth": 5}
def bar(v, rc, how):
    with mpl.rc_context({"axes.axisbelow": rc, **RC}):
        a = rect(xlim=(0, 1), ylim=(0, 1), xticks=[0.5], yticks=[], **({"axisbelow": v} if how == "ctor" else {}))
        if how == "set":
            a.set_axisbelow(v)
        a.grid(True); a.bar([0.5], [0.75], color="b"); a.plot([0, 1], [0.8, 0.8], color="g", linewidth=8)
        return px(a.figure, (100, 100), (100, 64)), a.get_axisbelow()
for v in ("line", True, False):
    for rc in (False, "line", True):
        for how in ("ctor", "set", "rc"):
            t((v, rc, how), lambda: bar(v, rc, how))
def made(**r):
    with mpl.rc_context(r):
        a = ax()
    return a
t("axisbelow", lambda: [made(**{"axes.axisbelow": v}).get_axisbelow() for v in (False, True, "line")])
t("others", lambda: (lambda a: (R(a.get_facecolor()), a.get_xmargin(), (a.plot([0, 10], [0, 1]), R(a.get_xlim()))[1]))(made(**{"axes.facecolor": "y", "axes.xmargin": 0.2})))
t("cla", lambda: (lambda a: (a.cla(), a.get_axisbelow())[1])(made(**{"axes.axisbelow": False})))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "('line', False, 'ctor') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', False, 'set') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', False, 'rc') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "('line', 'line', 'ctor') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', 'line', 'set') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', 'line', 'rc') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', True, 'ctor') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', True, 'set') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "('line', True, 'rc') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, False, 'ctor') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, False, 'set') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, False, 'rc') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(True, 'line', 'ctor') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, 'line', 'set') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, 'line', 'rc') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "(True, True, 'ctor') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, True, 'set') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(True, True, 'rc') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "(False, False, 'ctor') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, False, 'set') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, False, 'rc') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, 'line', 'ctor') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, 'line', 'set') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, 'line', 'rc') ([[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0]], 'line')",
    "(False, True, 'ctor') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, True, 'set') ([[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]], False)",
    "(False, True, 'rc') ([[0.0, 0.0, 1.0, 1.0], [0.0, 0.5, 0.0, 1.0]], True)",
    "axisbelow [False, True, 'line']",
    "others ([0.75, 0.75, 0.0, 1.0], 0.2, [-2.0, 12.0])",
    "cla False",
  ]);
});

test("setters take Matplotlib's own argument names, and refuse others, as Matplotlib's", () => {
  const out = run(PRELUDE + `a = ax()
for name, k in (("visible", dict(b=False)), ("gid", dict(gid="g")), ("url", dict(url="u")), ("picker", dict(picker=True)), ("animated", dict(b=True)), ("snap", dict(snap=True)), ("in_layout", dict(in_layout=False)), ("rasterized", dict(rasterized=True)), ("clip_on", dict(b=False)), ("navigate", dict(b=False)),
                ("mouseover", dict(mouseover=True)), ("alpha", dict(alpha=0.5)), ("zorder", dict(level=3)), ("label", dict(s="L")), ("axisbelow", dict(b=True)), ("frame_on", dict(b=False)), ("anchor", dict(anchor="N")), ("box_aspect", dict(aspect=2)), ("rasterization_zorder", dict(z=1)), ("forward_navigation_events", dict(forward=True)),
                ("autoscalex_on", dict(b=False)), ("autoscaley_on", dict(b=False)), ("autoscale_on", dict(b=False)), ("xmargin", dict(m=0.1)), ("ymargin", dict(m=0.1)), ("facecolor", dict(color="r"))):
    t(name, lambda: (getattr(a, "set_" + name)(**k), [round(v, 3) if isinstance(v, float) else v for v in [getattr(a, "get_" + name)()]]))
for name, args, k in (("clip_path", (None,), dict(transform=None)), ("clip_path", (), dict(path=None)), ("sketch_params", (), {}), ("sketch_params", (), dict(scale=None, length=None, randomness=None)), ("clip_box", (), dict(clipbox=None)), ("agg_filter", (), dict(filter_func=None)), ("axes_locator", (), dict(locator=None)), ("path_effects", (), dict(path_effects=[])),
                      ("visible", (), dict(value=False)), ("gid", (), {}), ("clip_on", (), dict(clip_on=False)), ("alpha", (), dict(a=1)), ("zorder", (), dict(zorder=1))):
    try:
        print(name, sorted(k), getattr(a, "set_" + name)(*args, **k))
    except TypeError as e:
        print(name, sorted(k), str(e).split(".", 1)[1])  # (after the class that has it)
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "visible (None, [False])",
    "gid (None, ['g'])",
    "url (None, ['u'])",
    "picker (None, [True])",
    "animated (None, [True])",
    "snap (None, [True])",
    "in_layout (None, [False])",
    "rasterized (None, [True])",
    "clip_on (None, [False])",
    "navigate (None, [False])",
    "mouseover (None, [True])",
    "alpha (None, [0.5])",
    "zorder (None, [3])",
    "label (None, ['L'])",
    "axisbelow (None, [True])",
    "frame_on (None, [False])",
    "anchor (None, ['N'])",
    "box_aspect (None, [2.0])",
    "rasterization_zorder (None, [1])",
    "forward_navigation_events (None, [True])",
    "autoscalex_on (None, [False])",
    "autoscaley_on (None, [False])",
    "autoscale_on (None, [False])",
    "xmargin (None, [0.1])",
    "ymargin (None, [0.1])",
    "facecolor (None, [(1.0, 0.0, 0.0, 1)])",
    "clip_path ['transform'] None",
    "clip_path ['path'] None",
    "sketch_params [] None",
    "sketch_params ['length', 'randomness', 'scale'] None",
    "clip_box ['clipbox'] None",
    "agg_filter ['filter_func'] None",
    "axes_locator ['locator'] None",
    "path_effects ['path_effects'] None",
    "visible ['value'] set_visible() got an unexpected keyword argument 'value'",
    "gid [] set_gid() missing 1 required positional argument: 'gid'",
    "clip_on ['clip_on'] set_clip_on() got an unexpected keyword argument 'clip_on'",
    "alpha ['a'] set_alpha() got an unexpected keyword argument 'a'",
    "zorder ['zorder'] set_zorder() got an unexpected keyword argument 'zorder'",
  ]);
});

test("only visible Axes and artists are drawn, in zorder order; an Axes that has no subplot place is not added as one, as Matplotlib's", () => {
  const out = run(PRELUDE + `class Seen(Text):
    log = []
    def draw(self, renderer):
        Seen.log.append(self.get_text()); super().draw(renderer)
def drawn(*ks, zs=(None,), more=lambda f: None):
    Seen.log = []; f = plt.figure()
    for i, k in enumerate(ks):
        a = f.add_subplot(1, len(ks), i + 1, **k)
        for z in zs:
            a.add_artist(Seen(0.5, 0.5, "%d %s" % (i, z), **({} if z is None else {"zorder": z})))
    more(f); f.savefig(io.BytesIO(), format="png"); return Seen.log
t("one", lambda: drawn({})); t("hidden", lambda: drawn(dict(visible=False))); t("hidden after", lambda: drawn({}, {}, more=lambda f: f.axes[0].set_visible(False))); t("animated", lambda: drawn(dict(animated=True)))
t("zorder", lambda: drawn(dict(zorder=2), dict(zorder=1))); t("three", lambda: drawn(dict(zorder=2), dict(zorder=3), dict(zorder=-1))); t("artists", lambda: drawn({}, zs=(5, 4))); t("both", lambda: drawn(dict(zorder=1), {}, zs=(5, None, 4)))
def add():
    f = plt.figure(); a = f.add_axes([0.1, 0.1, 0.4, 0.4]); b = f.add_subplot(111)
    try:
        f.add_subplot(a)
    except ValueError as e:
        return str(e), f.gca() is b, len(f.axes)
t("add_subplot of an add_axes", add)
for args in ((2, 1, 3), (2, 1, 0), (2, 2, 5), (1, 1, 2), (213,), (2, 1, 2), (212,)):
    t(args, lambda: (plt.figure().add_subplot(*args), "added")[1]); t(("plt",) + args, lambda: (plt.figure(), plt.subplot(*args), "added")[2])
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "one ['0 None']",
    "hidden []",
    "hidden after ['1 None']",
    "animated []",
    "zorder ['1 None', '0 None']",
    "three ['2 None', '0 None', '1 None']",
    "artists ['0 4', '0 5']",
    "both ['1 None', '1 4', '1 5', '0 None', '0 4', '0 5']",
    "add_subplot of an add_axes ('Single argument to subplot must be a three-digit integer, not <Axes: >', True, 2)",
    "(2, 1, 3) ValueError num must be an integer with 1 <= num <= 2, not 3",
    "('plt', 2, 1, 3) ValueError num must be an integer with 1 <= num <= 2, not 3",
    "(2, 1, 0) ValueError num must be an integer with 1 <= num <= 2, not 0",
    "('plt', 2, 1, 0) ValueError num must be an integer with 1 <= num <= 2, not 0",
    "(2, 2, 5) ValueError num must be an integer with 1 <= num <= 4, not 5",
    "('plt', 2, 2, 5) ValueError num must be an integer with 1 <= num <= 4, not 5",
    "(1, 1, 2) ValueError num must be an integer with 1 <= num <= 1, not 2",
    "('plt', 1, 1, 2) ValueError num must be an integer with 1 <= num <= 1, not 2",
    "(213,) ValueError num must be an integer with 1 <= num <= 2, not 3",
    "('plt', 213) ValueError num must be an integer with 1 <= num <= 2, not 3",
    "(2, 1, 2) added",
    "('plt', 2, 1, 2) added",
    "(212,) added",
    "('plt', 212) added",
  ]);
});

test("twins: one box, one background, each its own layout flag; position= leaves the layout, as Matplotlib's", () => {
  const out = run(PRELUDE + `B = lambda *axes: [R(a.get_position().bounds) for a in axes]
def twins(change, first=False):
    a = ax(); b = a.twinx(); change(a if first else b)
    return a.get_box_aspect(), b.get_box_aspect(), B(a, b), a.get_in_layout(), b.get_in_layout(), a.get_anchor(), b.get_anchor()
for first in (True, False):
    t("box aspect", lambda: twins(lambda a: a.set_box_aspect(2), first)); t("position", lambda: twins(lambda a: a.set_position([0.1, 0.1, 0.3, 0.3]), first)); t("anchor", lambda: twins(lambda a: a.set_anchor("N", share=True), first))
t("placed", lambda: (lambda a: (lambda b: (B(a, b), a.get_in_layout(), b.get_in_layout()))(a.twinx()))(ax(position=[0.1, 0.1, 0.3, 0.3])))
t("a twin's twin", lambda: (lambda a: (lambda b: (lambda c: (c.set_box_aspect(1), a.get_box_aspect(), b.get_box_aspect(), B(a, b, c))[1:])(b.twinx()))(a.twinx()))(ax()))
t("aspect of a placed one", lambda: (lambda a: (a.plot([2, 3, 4], [3, 5, 7]), a.twinx(), R(a.get_xlim()), R(a.get_ylim()))[2:])(ax(aspect="equal", position=[0.2, 0.2, 0.3, 0.4])))
def look(z, which, **k):
    a = rect(facecolor="red", **k); b = a.twinx(); b.set_facecolor("y"); b.fill_between([0, 1], 0, 1, color="b"); (a if which == "host" else b).set_zorder(z); a.set(xlim=(0, 2), ylim=(0, 1)); b.set_ylim(0, 1)
    return px(a.figure, (60, 100), (130, 100)), float(a.get_zorder()), float(b.get_zorder())
for z in (-1, 0, 1):
    for which in ("host", "twin"):
        for k in ({}, dict(frameon=False), dict(visible=False)):
            t((z, which, k), lambda: look(z, which, **k))
t("in_layout", lambda: (ax(position=[0.1, 0.1, 0.5, 0.5]).get_in_layout(), ax(position=[0.1, 0.1, 0.5, 0.5], in_layout=True).get_in_layout(), ax().get_in_layout(), rect().get_in_layout(), after(ax(), lambda a: a.set_position([0.1, 0.1, 0.2, 0.2])).get_in_layout()))
def tight(**k):
    f = plt.figure(); a = f.add_subplot(121, ylabel="y", **k); b = f.add_subplot(122); f.tight_layout(); return B(a, b)
for k in ({}, dict(in_layout=False), dict(position=[0.1, 0.2, 0.3, 0.4]), dict(position=[0.1, 0.2, 0.3, 0.4], in_layout=True), dict(position=[0, 0, 0.9, 0.9])):
    t(("tight_layout", k), lambda: tight(**k))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "box aspect (2.0, 2.0, [[0.36813, 0.11, 0.28875, 0.77], [0.36813, 0.11, 0.28875, 0.77]], True, True, 'C', 'C')",
    "position (None, None, [[0.1, 0.1, 0.3, 0.3], [0.1, 0.1, 0.3, 0.3]], False, True, 'C', 'C')",
    "anchor (None, None, [[0.125, 0.11, 0.775, 0.77], [0.125, 0.11, 0.775, 0.77]], True, True, 'N', 'N')",
    "box aspect (2.0, 2.0, [[0.36813, 0.11, 0.28875, 0.77], [0.36813, 0.11, 0.28875, 0.77]], True, True, 'C', 'C')",
    "position (None, None, [[0.1, 0.1, 0.3, 0.3], [0.1, 0.1, 0.3, 0.3]], True, False, 'C', 'C')",
    "anchor (None, None, [[0.125, 0.11, 0.775, 0.77], [0.125, 0.11, 0.775, 0.77]], True, True, 'N', 'N')",
    "placed ([[0.1, 0.1, 0.3, 0.3], [0.1, 0.1, 0.3, 0.3]], False, True)",
    "a twin's twin (1.0, 1.0, [[0.22375, 0.11, 0.5775, 0.77], [0.22375, 0.11, 0.5775, 0.77], [0.22375, 0.11, 0.5775, 0.77]])",
    "aspect of a placed one ([1.9, 4.1], [3.9, 6.1])",
    "(-1, 'host', {}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 0.0, 0.0, 1.0]], -1.0, 0.0)",
    "(-1, 'host', {'frameon': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], -1.0, 0.0)",
    "(-1, 'host', {'visible': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], -1.0, 0.0)",
    "(-1, 'twin', {}) ([[0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]], 0.0, -1.0)",
    "(-1, 'twin', {'frameon': False}) ([[0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]], 0.0, -1.0)",
    "(-1, 'twin', {'visible': False}) ([[0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]], 0.0, -1.0)",
    "(0, 'host', {}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 0.0, 0.0, 1.0]], 0.0, 0.0)",
    "(0, 'host', {'frameon': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], 0.0, 0.0)",
    "(0, 'host', {'visible': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], 0.0, 0.0)",
    "(0, 'twin', {}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 0.0, 0.0, 1.0]], 0.0, 0.0)",
    "(0, 'twin', {'frameon': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], 0.0, 0.0)",
    "(0, 'twin', {'visible': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], 0.0, 0.0)",
    "(1, 'host', {}) ([[0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]], 1.0, 0.0)",
    "(1, 'host', {'frameon': False}) ([[0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]], 1.0, 0.0)",
    "(1, 'host', {'visible': False}) ([[0.0, 0.0, 1.0, 1.0], [0.75, 0.75, 0.0, 1.0]], 1.0, 0.0)",
    "(1, 'twin', {}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 0.0, 0.0, 1.0]], 0.0, 1.0)",
    "(1, 'twin', {'frameon': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], 0.0, 1.0)",
    "(1, 'twin', {'visible': False}) ([[0.0, 0.0, 1.0, 1.0], [1.0, 1.0, 1.0, 1.0]], 0.0, 1.0)",
    "in_layout (False, True, True, True, False)",
    "('tight_layout', {}) [[0.10339, 0.08044, 0.3829, 0.87732], [0.57648, 0.08044, 0.3829, 0.87732]]",
    "('tight_layout', {'in_layout': False}) [[0.10339, 0.08044, 0.3829, 0.87732], [0.57648, 0.08044, 0.3829, 0.87732]]",
    "('tight_layout', {'position': [0.1, 0.2, 0.3, 0.4]}) [[0.12839, 0.08044, 0.40552, 0.87732], [0.55385, 0.08044, 0.40552, 0.87732]]",
    "('tight_layout', {'position': [0.1, 0.2, 0.3, 0.4], 'in_layout': True}) [[0.12839, 0.08044, 0.40552, 0.87732], [0.55385, 0.08044, 0.40552, 0.87732]]",
    "('tight_layout', {'position': [0, 0, 0.9, 0.9]}) [[0.22839, 0.19044, 0.10904, 0.74732], [0.85034, 0.19044, 0.10904, 0.74732]]",
  ]);
});

test("a 3-D Axes has no set_frame_on, as Matplotlib's", () => {
  const out = run(PRELUDE + `t("frame_on=", lambda: ax(projection="3d", frame_on=False)); t("set_frame_on", lambda: ax(projection="3d").set_frame_on)
t("autoscale_on", lambda: after(ax(projection="3d"), lambda a: a.set_zlim(1, 2)).get_autoscale_on())
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "frame_on= AttributeError Axes3D.set() got an unexpected keyword argument 'frame_on'",
    "set_frame_on None",
    "autoscale_on False",
  ]);
});

test("each Axes is where Matplotlib draws it, to the 2 pixels of its frame: anchors, box aspects, aspects, in grids", () => {
  const out = run(PRELUDE + `KS = [dict(box_aspect=1), dict(box_aspect=0.4, anchor="N"), dict(box_aspect=2, anchor="W"), dict(box_aspect=1, anchor="SE"), dict(box_aspect=2, anchor=(0.25, 0.8)), dict(aspect="equal", anchor="W"),
      dict(aspect=0.3, anchor="NE"), dict(aspect=4, anchor=(0.1, 0.1)), dict(anchor="NE"), dict(aspect=2, box_aspect=1, anchor="E")]
COLORS = ["red", "lime", "blue", "yellow"]
def boxes(fig):
    b = io.BytesIO(); fig.savefig(b, format="png", dpi=100); b.seek(0)
    im = (plt.imread(b)[:, :, :3] * 255).round().astype(int); out = []
    for i, a in enumerate(fig.axes):
        m = abs(im - np.array([[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]][i])).sum(axis=2) < 6
        ys, xs = np.nonzero(m)
        out.append([int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())])
    return out
import json
for size in ((3, 2), (4, 4)):
    for k in KS:
        for make in (lambda f: f.add_subplot(111, **k), lambda f: (f.add_subplot(121, **k), f.add_subplot(122)), lambda f: [f.add_subplot(2, 2, i + 1, **(k if i in (0, 3) else {})) for i in range(4)],
                     lambda f: f.add_axes([0.1, 0.15, 0.7, 0.6], **k)):
            f = plt.figure(figsize=size); make(f)
            for a, c in zip(f.axes, COLORS):
                a.set(facecolor=c, xticks=[], yticks=[])
            print(json.dumps(boxes(f))); plt.close("all")
`);
  const want: number[][][] = [
    [[79, 26, 229, 176]],
    [[40, 50, 141, 152], [166, 26, 268, 176]],
    [[57, 26, 123, 92], [166, 26, 268, 92], [40, 110, 141, 176], [184, 110, 250, 176]],
    [[77, 52, 193, 168]],
    [[40, 26, 268, 115]],
    [[40, 26, 141, 64], [166, 26, 268, 176]],
    [[40, 26, 141, 64], [166, 26, 268, 92], [40, 110, 141, 176], [166, 110, 268, 148]],
    [[32, 52, 238, 132]],
    [[40, 26, 113, 176]],
    [[40, 26, 113, 176], [166, 26, 268, 176]],
    [[40, 26, 70, 92], [166, 26, 268, 92], [40, 110, 141, 176], [166, 110, 197, 176]],
    [[32, 52, 88, 168]],
    [[118, 26, 268, 176]],
    [[40, 74, 141, 176], [166, 26, 268, 176]],
    [[75, 26, 141, 92], [166, 26, 268, 92], [40, 110, 141, 176], [202, 110, 268, 176]],
    [[122, 52, 238, 168]],
    [[78, 26, 151, 176]],
    [[47, 26, 120, 176], [166, 26, 268, 176]],
    [[57, 26, 88, 92], [166, 26, 268, 92], [40, 110, 141, 176], [184, 110, 215, 176]],
    [[70, 52, 126, 168]],
    [[40, 26, 190, 176]],
    [[40, 50, 141, 152], [166, 26, 268, 176]],
    [[40, 26, 105, 92], [166, 26, 268, 92], [40, 110, 141, 176], [166, 110, 232, 176]],
    [[32, 52, 148, 168]],
    [[40, 26, 268, 92]],
    [[40, 26, 141, 54], [166, 26, 268, 176]],
    [[40, 26, 141, 54], [166, 26, 268, 92], [40, 110, 141, 176], [166, 110, 268, 138]],
    [[32, 52, 238, 111]],
    [[59, 26, 93, 176]],
    [[46, 26, 81, 176], [166, 26, 268, 176]],
    [[48, 26, 62, 92], [166, 26, 268, 92], [40, 110, 141, 176], [175, 110, 189, 176]],
    [[50, 52, 76, 168]],
    [[40, 26, 268, 176]],
    [[40, 26, 141, 176], [166, 26, 268, 176]],
    [[40, 26, 141, 92], [166, 26, 268, 92], [40, 110, 141, 176], [166, 110, 268, 176]],
    [[32, 52, 238, 168]],
    [[118, 26, 268, 176]],
    [[40, 50, 141, 152], [166, 26, 268, 176]],
    [[75, 26, 141, 92], [166, 26, 268, 92], [40, 110, 141, 176], [202, 110, 268, 176]],
    [[122, 52, 238, 168]],
    [[53, 50, 357, 354]],
    [[52, 134, 189, 270], [221, 50, 358, 354]],
    [[52, 50, 188, 186], [221, 50, 358, 186], [52, 218, 189, 354], [222, 218, 358, 354]],
    [[62, 102, 298, 338]],
    [[52, 50, 358, 170]],
    [[52, 50, 189, 102], [221, 50, 358, 354]],
    [[52, 50, 189, 102], [221, 50, 358, 186], [52, 218, 189, 354], [221, 218, 358, 270]],
    [[42, 102, 318, 210]],
    [[52, 50, 202, 354]],
    [[52, 63, 189, 341], [221, 50, 358, 354]],
    [[52, 50, 118, 186], [221, 50, 358, 186], [52, 218, 189, 354], [221, 218, 287, 354]],
    [[42, 102, 158, 338]],
    [[54, 50, 358, 354]],
    [[52, 217, 189, 354], [221, 50, 358, 354]],
    [[53, 50, 189, 186], [221, 50, 358, 186], [52, 218, 189, 354], [222, 218, 358, 354]],
    [[82, 102, 318, 338]],
    [[91, 50, 241, 354]],
    [[52, 55, 189, 333], [221, 50, 358, 354]],
    [[70, 50, 136, 186], [221, 50, 358, 186], [52, 218, 189, 354], [239, 218, 305, 354]],
    [[82, 102, 198, 338]],
    [[52, 50, 356, 354]],
    [[52, 134, 189, 270], [221, 50, 358, 354]],
    [[52, 50, 188, 186], [221, 50, 358, 186], [52, 218, 189, 354], [221, 218, 357, 354]],
    [[42, 102, 278, 338]],
    [[52, 50, 358, 139]],
    [[52, 50, 189, 88], [221, 50, 358, 354]],
    [[52, 50, 189, 88], [221, 50, 358, 186], [52, 218, 189, 354], [221, 218, 358, 256]],
    [[42, 102, 318, 182]],
    [[75, 50, 148, 354]],
    [[58, 50, 131, 354], [221, 50, 358, 354]],
    [[63, 50, 94, 186], [221, 50, 358, 186], [52, 218, 189, 354], [232, 218, 263, 354]],
    [[64, 102, 120, 338]],
    [[52, 50, 358, 354]],
    [[52, 50, 189, 354], [221, 50, 358, 354]],
    [[52, 50, 189, 186], [221, 50, 358, 186], [52, 218, 189, 354], [221, 218, 358, 354]],
    [[42, 102, 318, 338]],
    [[54, 50, 358, 354]],
    [[52, 134, 189, 270], [221, 50, 358, 354]],
    [[53, 50, 189, 186], [221, 50, 358, 186], [52, 218, 189, 354], [222, 218, 358, 354]],
    [[82, 102, 318, 338]],
  ];
  const got = out.trimEnd().split("\n").map((l) => JSON.parse(l) as number[][]);
  assert.deepEqual(got.map((g) => g.length), want.map((w) => w.length));
  const off = want.flatMap((w, i) => w.flatMap((box, j) => box.some((v, n) => Math.abs(v - got[i][j][n]) > 2) ? [[i, j, box, got[i][j]]] : []));
  assert.deepEqual(off, []);
});

test("what Sagebrush doesn't place or autoscale as Matplotlib is refused by name, never drawn elsewhere", () => {
  const out = run(PRELUDE + `
t("twins, box aspects", lambda: (lambda a: (a.set_box_aspect(1), a.twinx(), a.get_position())[2])(ax()))
t("twins, anchors", lambda: (lambda a: (a.twinx(), a.set_box_aspect(1), a.set_anchor("N"), a.get_position())[3])(ax()))
def shared(**k):
    f = plt.figure(); a = f.add_subplot(121); f.add_subplot(122, sharex=a); a.set(**k)
t("shared xmargin", lambda: shared(xmargin=0.3)); t("shared ymargin", lambda: shared(ymargin=0.3))
for k in (dict(xmargin=0.3), dict(zmargin=0.2), dict(autoscalez_on=False), dict(zbound=(1, 2)), dict(xinverted=True), dict(anchor="N"), dict(axisbelow=True)):
    t(sorted(k), lambda: ax(projection="3d", **k))
f = plt.figure(); a = f.add_subplot()
for name, v in (("agg_filter", 1), ("axes_locator", 1), ("clip_box", 1), ("path_effects", [1]), ("transform", 1)):
    t(name, lambda: getattr(a, "set_" + name)(v))
t("clip_path", lambda: a.set_clip_path(1, transform=2)); t("sketch_params", lambda: a.set_sketch_params(length=2))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "twins, box aspects NotImplementedError twinned Axes with different box aspects or anchors are not in Sagebrush's matplotlib yet: set them once twinx has made the twin, on each",
    "twins, anchors NotImplementedError twinned Axes with different box aspects or anchors are not in Sagebrush's matplotlib yet: set them once twinx has made the twin, on each",
    "shared xmargin NotImplementedError Axes.set_xmargin on a shared axis is not in Sagebrush's matplotlib yet: set the margin before the axis is shared",
    "shared ymargin None",
    "['xmargin'] NotImplementedError Axes3D.set_xmargin: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "['zmargin'] NotImplementedError Axes3D.set_zmargin: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "['autoscalez_on'] NotImplementedError Axes3D.set_autoscalez_on: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "['zbound'] NotImplementedError Axes3D.set_zbound: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "['xinverted'] NotImplementedError Axes3D.set_xinverted: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "['anchor'] NotImplementedError Axes3D.set_anchor: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "['axisbelow'] NotImplementedError Axes3D.set_axisbelow: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far",
    "agg_filter NotImplementedError Axes.set_agg_filter(1) is not in Sagebrush's matplotlib yet",
    "axes_locator NotImplementedError Axes.set_axes_locator(1) is not in Sagebrush's matplotlib yet",
    "clip_box NotImplementedError Axes.set_clip_box(1) is not in Sagebrush's matplotlib yet",
    "path_effects NotImplementedError Axes.set_path_effects([1]) is not in Sagebrush's matplotlib yet",
    "transform NotImplementedError Axes.set_transform(1) is not in Sagebrush's matplotlib yet",
    "clip_path NotImplementedError Axes.set_clip_path(1) is not in Sagebrush's matplotlib yet",
    "sketch_params None",
  ]);
});

test("autoscale_view on one axis takes the autoscale pending on the other, so autoscale(False) after it keeps both, as Matplotlib's", () => {
  const out = run(PRELUDE + `def view(*steps, **k):
    a = plt.subplots(**k)[1]; a = a if hasattr(a, "plot") else a.flat[0]
    a.plot([2, 10], [3, 9], color="red")
    for s in steps:
        s(a)
    return R(a.get_xlim()), R(a.get_ylim()), a.get_autoscalex_on(), a.get_autoscaley_on()
av = lambda x, y: lambda a: a.autoscale_view(scalex=x, scaley=y)
off = lambda axis="both": lambda a: a.autoscale(False, axis=axis)
for x, y in ((True, False), (False, True), (True, True), (False, False)):
    t((x, y, "off"), lambda: view(av(x, y), off()))
t("offx", lambda: view(av(False, True), off("x")))
t("offy", lambda: view(av(True, False), lambda a: a.set_autoscaley_on(False)))
t("shared", lambda: view(av(True, False), off(), nrows=2, sharex=True))
t("bound", lambda: view(lambda a: a.set_xbound(1, 4), av(True, False), off()))
t("empty", lambda: (lambda a: (a.autoscale_view(scaley=False), R(a.get_xlim()), R(a.get_ylim())))(ax()))
t("empty margin", lambda: (lambda a: (a.autoscale_view(), a.set_ymargin(0.3), R(a.get_ylim())))(ax()))
def red():
    f = plt.figure(figsize=(2, 2)); a = f.add_axes([0, 0, 1, 1]); a.set_axis_off(); a.plot([2, 10], [3, 9], color="red", linewidth=9)
    a.autoscale_view(scaley=False); a.autoscale(False)
    return px(f, (100, 100))
t("drawn", red)
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "(True, False, 'off') ([1.6, 10.4], [2.7, 9.3], False, False)",
    "(False, True, 'off') ([1.6, 10.4], [2.7, 9.3], False, False)",
    "(True, True, 'off') ([1.6, 10.4], [2.7, 9.3], False, False)",
    "(False, False, 'off') ([0.0, 1.0], [0.0, 1.0], False, False)",
    "offx ([1.6, 10.4], [2.7, 9.3], False, True)",
    "offy ([1.6, 10.4], [2.7, 9.3], True, False)",
    "shared ([1.6, 10.4], [2.7, 9.3], False, False)",
    "bound ([1.6, 10.4], [2.7, 9.3], False, False)",
    "empty (None, [-0.055, 0.055], [0.0, 1.0])",
    "empty margin (None, None, [-0.055, 0.055])",
    "drawn [[1.0, 0.0, 0.0, 1.0]]",
  ]);
});

test("a plain plot loads none of the modules quiver, errorbar, fill_between and the Axes properties load when first used", () => {
  const out = run(`import sys, io, matplotlib.pyplot as plt
f, a = plt.subplots(2, 2)
a[0, 0].plot([1, 2]); a[0, 1].bar([1, 2], [3, 4]); a[1, 0].scatter([1, 2], [3, 4]); a[1, 1].hist([1, 2, 2])
a[0, 0].set(title="t", xlabel="x", xlim=(0, 1)); a[0, 0].legend(["q"]); a[0, 0].grid(True); f.tight_layout(); f.savefig(io.BytesIO()); plt.show()
late = ("_axes_props", "_errorbar", "_fill_between", "_quiver")
seen = lambda: [m for m in late if "matplotlib." + m in sys.modules]
print(seen())
a[0, 0].errorbar([1, 2], [1, 2], yerr=1); a[0, 0].fill_between([1, 2], [1, 2]); a[0, 0].quiver([1, 2], [1, 2]); a[0, 0].set_xmargin(0.1)
print(seen())`);
  assert.deepEqual(out.trimEnd().split("\n").slice(-2), ["[]", "['_axes_props', '_errorbar', '_fill_between', '_quiver']"]);
});

test("autoscale(False) keeps the view last resolved, data added since not in it, as Matplotlib's (#7354)", () => {
  const mpl = (body: string) => run("import matplotlib.pyplot as plt\nr = lambda t: tuple(round(float(v), 6) for v in t)\n" + body).trimEnd();
  // (the issue's rows: a shared x axis, its other Axes' limits set with emit=False in between)
  assert.equal(mpl("_, (a, b) = plt.subplots(2, sharex=True)\nb.plot([0, 5], [0, 5])\nb.get_xlim()\na.set_xlim(1, 2, emit=False)\nb.plot([1, 10], [1, 5])\nb.autoscale(False, axis='x')\nprint(r(b.get_xlim()), r(a.get_xlim()))"), "(-0.25, 5.25) (1.0, 2.0)");
  // (no read since the data came: Matplotlib keeps the view never resolved)
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.autoscale(False)\na.plot([1, 10], [1, 20])\nprint(r(a.get_xlim()), r(a.get_ylim()))"), "(0.0, 1.0) (0.0, 1.0)");
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.autoscale(False, axis='x')\na.plot([1, 10], [1, 20])\nprint(r(a.get_xlim()), r(a.get_ylim()))"), "(0.0, 1.0) (-1.0, 21.0)");
  // (a view set (auto=True) or expanded by ticks, then read)
  assert.equal(mpl("a = plt.subplots()[1]\na.set_xlim(2, 4, auto=True)\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(2.0, 4.0)");
  assert.equal(mpl("a = plt.subplots()[1]\na.set_xticks([-2, 2])\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-2.0, 2.0)");
  // (tight margins pending when the view was read)
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.get_xlim()\na.autoscale(tight=True)\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-0.25, 5.25)");
  // (an image's view read)
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.imshow([[1, 2], [3, 4]])\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-0.5, 1.5)");
  // (both Axes sharing x turned off, the second one's data pending)
  assert.equal(mpl("_, (a, b) = plt.subplots(2, sharex=True)\na.plot([0, 5], [0, 5])\na.get_xlim()\nb.plot([1, 10], [1, 10])\na.autoscale(False, 'x')\nb.autoscale(False, 'x')\nprint(r(a.get_xlim()), r(b.get_xlim()))"), "(-0.25, 5.25) (-0.25, 5.25)");
  // (an inverted axis made logarithmic, then read)
  assert.equal(mpl("a = plt.subplots()[1]\na.invert_xaxis()\na.set_xscale('log')\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(1.0, 0.0)");
});
