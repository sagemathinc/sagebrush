// The Axes properties given to what makes an Axes (Figure.add_subplot, Figure.add_axes, plt.subplot, plt.axes,
// plt.subplots(subplot_kw=)), against Matplotlib 3.11.1 (NumPy 2.5.1, CPython 3.14.10): each program's output there.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";


const run = (code: string): string => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

const PRELUDE = `import io, warnings
import matplotlib.pyplot as plt, numpy as np
from matplotlib.gridspec import GridSpec
nan = float("nan")
R = lambda v: [round(float(x), 6) + 0.0 for x in v]
def t(name, f):
    try:
        print(name, f())
    except Exception as e:
        print(name, type(e).__name__, str(e).split("\\n")[0])
    plt.close("all")
paths = {"add_subplot": lambda **k: plt.figure().add_subplot(111, **k), "gridspec": lambda **k: plt.figure().add_subplot(GridSpec(2, 2)[0, 1], **k),
         "add_axes": lambda **k: plt.figure().add_axes([0.1, 0.1, 0.8, 0.8], **k), "plt.subplot": lambda **k: plt.subplot(111, **k),
         "plt.axes": lambda **k: plt.axes(**k), "plt.axes(rect)": lambda **k: plt.axes([0.1, 0.1, 0.8, 0.8], **k),
         "subplot_kw": lambda **k: plt.subplots(subplot_kw=k)[1]}
`;

test("a valid constructor keyword is taken on every path that makes an Axes, none raises (facecolor=, frameon=, ...), as Matplotlib's", () => {
  const out = run(PRELUDE + `for name, make in paths.items():
    a = lambda **k: make(**k)
    t(name, lambda: (R(a(facecolor="red").get_facecolor()), R(a(fc="blue").get_facecolor()), a(facecolor=None).get_facecolor()[:3] == (1, 1, 1), a(frameon=False).get_frame_on(), a().get_frame_on()))
    t(name, lambda: [getattr(a(**{k: v}), "get_" + k)() for k, v in dict(alpha=0.5, visible=False, zorder=3, gid="g", url="u", picker=True, animated=True, snap=True,
        in_layout=False, rasterized=True, clip_on=False, navigate=False, mouseover=1, axisbelow=False, anchor="NE", box_aspect=2, rasterization_zorder=1).items()])
    t(name, lambda: (R(a(xlim=(0, 5)).get_xlim()), R(a(xbound=(1, 4)).get_xlim()), a(xmargin=0.2).get_xmargin(), R(a(xinverted=True).get_xlim()), a(autoscaley_on=False).get_autoscaley_on(), a(aspect=2).get_aspect(), R(a(position=[0.2, 0.2, 0.3, 0.3]).get_position().bounds)))
    for bad in (dict(facecolor="nocolor"), dict(alpha=2), dict(alpha="x"), dict(anchor="bad"), dict(xmargin=-1), dict(axisbelow="bad"), dict(xscale="linaer"), dict(xscale="zzzz"), dict(prop_cycle="r"), dict(bogus=1), dict(projection="bogus")):
        t(name, lambda: a(**bad))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "add_subplot ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "add_subplot [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "add_subplot ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.2, 0.2, 0.3, 0.3])",
    "add_subplot ValueError Invalid RGBA argument: 'nocolor'",
    "add_subplot ValueError alpha (2) is outside 0-1 range",
    "add_subplot TypeError alpha must be numeric or None, not <class 'str'>",
    "add_subplot ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "add_subplot ValueError margin must be greater than -0.5",
    "add_subplot ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "add_subplot ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "add_subplot ValueError 'zzzz' is not a valid value for scale.",
    "add_subplot TypeError If only one positional argument given, it must be a Cycler instance.",
    "add_subplot AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "add_subplot ValueError 'bogus' is not a valid value for projection.",
    "gridspec ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "gridspec [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "gridspec ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.2, 0.2, 0.3, 0.3])",
    "gridspec ValueError Invalid RGBA argument: 'nocolor'",
    "gridspec ValueError alpha (2) is outside 0-1 range",
    "gridspec TypeError alpha must be numeric or None, not <class 'str'>",
    "gridspec ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "gridspec ValueError margin must be greater than -0.5",
    "gridspec ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "gridspec ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "gridspec ValueError 'zzzz' is not a valid value for scale.",
    "gridspec TypeError If only one positional argument given, it must be a Cycler instance.",
    "gridspec AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "gridspec ValueError 'bogus' is not a valid value for projection.",
    "add_axes ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "add_axes [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "add_axes ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.2, 0.2, 0.3, 0.3])",
    "add_axes ValueError Invalid RGBA argument: 'nocolor'",
    "add_axes ValueError alpha (2) is outside 0-1 range",
    "add_axes TypeError alpha must be numeric or None, not <class 'str'>",
    "add_axes ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "add_axes ValueError margin must be greater than -0.5",
    "add_axes ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "add_axes ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "add_axes ValueError 'zzzz' is not a valid value for scale.",
    "add_axes TypeError If only one positional argument given, it must be a Cycler instance.",
    "add_axes AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "add_axes ValueError 'bogus' is not a valid value for projection.",
    "plt.subplot ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "plt.subplot [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "plt.subplot ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.2, 0.2, 0.3, 0.3])",
    "plt.subplot ValueError Invalid RGBA argument: 'nocolor'",
    "plt.subplot ValueError alpha (2) is outside 0-1 range",
    "plt.subplot TypeError alpha must be numeric or None, not <class 'str'>",
    "plt.subplot ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "plt.subplot ValueError margin must be greater than -0.5",
    "plt.subplot ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "plt.subplot ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "plt.subplot ValueError 'zzzz' is not a valid value for scale.",
    "plt.subplot TypeError If only one positional argument given, it must be a Cycler instance.",
    "plt.subplot AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "plt.subplot ValueError 'bogus' is not a valid value for projection.",
    "plt.axes ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "plt.axes [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "plt.axes ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.2, 0.2, 0.3, 0.3])",
    "plt.axes ValueError Invalid RGBA argument: 'nocolor'",
    "plt.axes ValueError alpha (2) is outside 0-1 range",
    "plt.axes TypeError alpha must be numeric or None, not <class 'str'>",
    "plt.axes ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "plt.axes ValueError margin must be greater than -0.5",
    "plt.axes ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "plt.axes ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "plt.axes ValueError 'zzzz' is not a valid value for scale.",
    "plt.axes TypeError If only one positional argument given, it must be a Cycler instance.",
    "plt.axes AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "plt.axes ValueError 'bogus' is not a valid value for projection.",
    "plt.axes(rect) ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "plt.axes(rect) [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "plt.axes(rect) ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.1, 0.1, 0.8, 0.8])",
    "plt.axes(rect) ValueError Invalid RGBA argument: 'nocolor'",
    "plt.axes(rect) ValueError alpha (2) is outside 0-1 range",
    "plt.axes(rect) TypeError alpha must be numeric or None, not <class 'str'>",
    "plt.axes(rect) ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "plt.axes(rect) ValueError margin must be greater than -0.5",
    "plt.axes(rect) ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "plt.axes(rect) ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "plt.axes(rect) ValueError 'zzzz' is not a valid value for scale.",
    "plt.axes(rect) TypeError If only one positional argument given, it must be a Cycler instance.",
    "plt.axes(rect) AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "plt.axes(rect) ValueError 'bogus' is not a valid value for projection.",
    "subplot_kw ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0], True, False, True)",
    "subplot_kw [0.5, False, 3, 'g', 'u', True, True, True, False, True, False, False, True, False, 'NE', 2.0, 1]",
    "subplot_kw ([0.0, 5.0], [1.0, 4.0], 0.2, [1.0, 0.0], False, 2.0, [0.2, 0.2, 0.3, 0.3])",
    "subplot_kw ValueError Invalid RGBA argument: 'nocolor'",
    "subplot_kw ValueError alpha (2) is outside 0-1 range",
    "subplot_kw TypeError alpha must be numeric or None, not <class 'str'>",
    "subplot_kw ValueError argument must be among C, SW, S, SE, E, NE, N, NW, W",
    "subplot_kw ValueError margin must be greater than -0.5",
    "subplot_kw ValueError 'bad' cannot be interpreted as True, False, or \"line\"",
    "subplot_kw ValueError 'linaer' is not a valid value for scale. Did you mean: 'linear'?",
    "subplot_kw ValueError 'zzzz' is not a valid value for scale.",
    "subplot_kw TypeError If only one positional argument given, it must be a Cycler instance.",
    "subplot_kw AttributeError Axes.set() got an unexpected keyword argument 'bogus'",
    "subplot_kw ValueError 'bogus' is not a valid value for projection.",
  ]);
});

test("the defaults of an Axes given none of them, and what clearing keeps, as Matplotlib's", () => {
  const out = run(PRELUDE + `a = plt.figure().add_subplot()
print([getattr(a, "get_" + k)() for k in "label alpha visible zorder gid url picker animated snap in_layout rasterized clip_on navigate mouseover forward_navigation_events frame_on axisbelow anchor box_aspect xmargin ymargin xinverted agg_filter axes_locator clip_box clip_path path_effects sketch_params".split() if k != "xinverted"])
a = plt.figure().add_subplot(label="L", facecolor="red", frameon=False, visible=False, zorder=4, alpha=0.5, title="T", box_aspect=2, anchor="N")
a.cla()
print(plt.figure().add_subplot(path_effects=None).get_path_effects())
print(a.get_label(), a.get_facecolor(), a.get_frame_on(), a.get_visible(), a.get_zorder(), a.get_alpha(), repr(a.get_title()), a.get_box_aspect(), a.get_anchor())
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "['', None, True, 0, None, None, None, False, None, True, False, True, True, False, 'auto', True, 'line', 'C', None, 0.05, 0.05, None, None, None, None, [], None]",
    "None",
    "L (1.0, 0.0, 0.0, 1.0) False False 4 0.5 '' 2.0 N",
  ]);
});

test("a constructor that raises adds no Axes, changes no current Axes and leaves the Axes it was to share with alone, as Matplotlib's", () => {
  const out = run(PRELUDE + `def after(make):
    fig = plt.figure()
    a = fig.add_subplot(121, title="a")
    try:
        make(fig, a)
        err = "none"
    except Exception as e:
        err = type(e).__name__
    return err, len(fig.axes), fig.gca() is a, a.get_title()
for name, kw in (("bogus", dict(title="new", bogus=1)), ("nan", dict(title="new", xlim=(nan, 1))), ("color", dict(facecolor="nocolor"))):
    for where, make in (("add_subplot", lambda f, a: f.add_subplot(122, **kw)), ("same place", lambda f, a: f.add_subplot(121, **kw)), ("add_axes", lambda f, a: f.add_axes([0, 0, 1, 1], **kw)),
                        ("plt.subplot", lambda f, a: plt.subplot(122, **kw)), ("plt.subplot same place", lambda f, a: plt.subplot(121, **kw)), ("plt.axes", lambda f, a: plt.axes(**kw)),
                        ("3d", lambda f, a: f.add_subplot(122, projection="3d", **kw)), ("sharex", lambda f, a: f.add_subplot(122, sharex=a, **kw))):
        t(name + " " + where, lambda: after(make))
def alone():
    # (clearing a log Axes warns for each other one sharing its axis: the one that failed is not among them)
    import gc
    fig = plt.figure(); a = fig.add_subplot(121, xscale="log"); a.plot([1, 10], [1, 2])
    try:
        fig.add_subplot(122, sharex=a, bogus=1)
    except AttributeError:
        pass
    gc.collect()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        a.cla()
    return len(w), a.get_xscale(), R(a.get_xlim())
t("not shared", alone)
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "bogus add_subplot ('AttributeError', 1, True, 'a')",
    "bogus same place ('AttributeError', 1, True, 'a')",
    "bogus add_axes ('AttributeError', 1, True, 'a')",
    "bogus plt.subplot ('AttributeError', 1, True, 'a')",
    "bogus plt.subplot same place ('AttributeError', 1, True, 'a')",
    "bogus plt.axes ('AttributeError', 1, True, 'a')",
    "bogus 3d ('AttributeError', 1, True, 'a')",
    "bogus sharex ('AttributeError', 1, True, 'a')",
    "nan add_subplot ('ValueError', 1, True, 'a')",
    "nan same place ('ValueError', 1, True, 'a')",
    "nan add_axes ('ValueError', 1, True, 'a')",
    "nan plt.subplot ('ValueError', 1, True, 'a')",
    "nan plt.subplot same place ('ValueError', 1, True, 'a')",
    "nan plt.axes ('ValueError', 1, True, 'a')",
    "nan 3d ('ValueError', 1, True, 'a')",
    "nan sharex ('ValueError', 1, True, 'a')",
    "color add_subplot ('ValueError', 1, True, 'a')",
    "color same place ('ValueError', 1, True, 'a')",
    "color add_axes ('ValueError', 1, True, 'a')",
    "color plt.subplot ('ValueError', 1, True, 'a')",
    "color plt.subplot same place ('ValueError', 1, True, 'a')",
    "color plt.axes ('ValueError', 1, True, 'a')",
    "color 3d ('ValueError', 1, True, 'a')",
    "color sharex ('ValueError', 1, True, 'a')",
    "not shared (0, 'linear', [0.0, 1.0])",
  ]);
});

test("plt.subplot chooses the Axes there only for no keywords or the same ones, unchanged; add_subplot always makes one, as Matplotlib's", () => {
  const out = run(PRELUDE + `def again(k1, k2, args=(111,), args2=None, make=lambda fig: plt.subplot):
    fig = plt.figure()
    a = plt.subplot(*args, **k1)
    a.set_title("edited")
    b = make(fig)(*(args2 or args), **k2)
    return b is a, a.get_title(), b.get_title(), len(fig.axes), fig.gca() is b
T, D, G = dict(title="initial"), dict(projection="3d"), GridSpec(2, 2)
for name, k1, k2 in (("same", T, T), ("none", T, {}), ("other", T, dict(title="new")), ("more", {}, T), ("polar False", {}, dict(polar=False)), ("rectilinear", {}, dict(projection="rectilinear")),
                     ("3d none", D, {}), ("3d 3d", D, D), ("3d flat", D, dict(projection="rectilinear")), ("flat 3d", {}, D), ("3d elev", D, dict(projection="3d", elev=5))):
    t(name, lambda: again(k1, k2))
t("221", lambda: again({}, {}, (221,), (2, 2, 1)))
t("gridspec", lambda: again({}, {}, (G[0, 0],)))
t("gridspec, another cell", lambda: again({}, {}, (G[0, 0],), (G[0, 1],)))
t("gridspec, then 221", lambda: again({}, {}, (G[0, 0],), (221,)))
t("add_subplot", lambda: again(T, dict(title="new"), make=lambda fig: fig.add_subplot))
t("add_subplot, no keywords", lambda: again({}, {}, make=lambda fig: fig.add_subplot))
def moved():
    a = plt.subplot(121); a.set_position([0.1, 0.1, 0.2, 0.2])
    return plt.subplot(121) is a
t("moved", moved)
def shared():
    fig = plt.figure(); plt.subplot(121); b = plt.subplot(122); c = plt.subplot(121, sharey=b); return plt.subplot(121, sharey=b) is c, len(fig.axes)
t("sharey", shared)
def full():
    fig = plt.figure(); a = fig.add_axes([0, 0, 1, 1]); return plt.subplot(111) is a, len(fig.axes)
t("add_axes, then 111", full)
def bar():
    fig, a = plt.subplots(); fig.colorbar(a.imshow([[1, 2], [3, 4]])); return plt.subplot(111) is a, len(fig.axes)
t("a colorbar, then 111", bar)
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "same (True, 'edited', 'edited', 1, True)",
    "none (True, 'edited', 'edited', 1, True)",
    "other (False, 'edited', 'new', 2, True)",
    "more (False, 'edited', 'initial', 2, True)",
    "polar False (True, 'edited', 'edited', 1, True)",
    "rectilinear (True, 'edited', 'edited', 1, True)",
    "3d none (True, 'edited', 'edited', 1, True)",
    "3d 3d (True, 'edited', 'edited', 1, True)",
    "3d flat (False, 'edited', '', 2, True)",
    "flat 3d (False, 'edited', '', 2, True)",
    "3d elev (False, 'edited', '', 2, True)",
    "221 (True, 'edited', 'edited', 1, True)",
    "gridspec (True, 'edited', 'edited', 1, True)",
    "gridspec, another cell (False, 'edited', '', 2, True)",
    "gridspec, then 221 (True, 'edited', 'edited', 1, True)",
    "add_subplot (False, 'edited', 'new', 2, True)",
    "add_subplot, no keywords (False, 'edited', '', 2, True)",
    "moved True",
    "sharey (True, 3)",
    "add_axes, then 111 (False, 2)",
    "a colorbar, then 111 (False, 3)",
  ]);
});

test("the scales are set before the limits and ticks, whatever the keywords' order, as Matplotlib's", () => {
  const out = run(PRELUDE + `def w(**k):
    with warnings.catch_warnings(record=True) as r:
        warnings.simplefilter("always")
        a = make(**k)
    return R(a.get_xlim()), R(a.get_ylim()), a.get_xscale(), a.get_yscale(), [str(x.message) for x in r]
for name, make in paths.items():
    t(name, lambda: w(xlim=(-1, 8), xscale="log") == w(xscale="log", xlim=(-1, 8)))
    t(name, lambda: w(xlim=(-1, 8), xscale="log"))
    t(name, lambda: w(ylim=(-1, 8), yscale="log"))
    t(name, lambda: w(xlim=(1, 100), xscale="log", yscale=None))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "add_subplot True",
    "add_subplot ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "add_subplot ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "add_subplot ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
    "gridspec True",
    "gridspec ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "gridspec ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "gridspec ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
    "add_axes True",
    "add_axes ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "add_axes ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "add_axes ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
    "plt.subplot False",
    "plt.subplot ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "plt.subplot ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "plt.subplot ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
    "plt.axes True",
    "plt.axes ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "plt.axes ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "plt.axes ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
    "plt.axes(rect) True",
    "plt.axes(rect) ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "plt.axes(rect) ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "plt.axes(rect) ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
    "subplot_kw True",
    "subplot_kw ([0.891251, 8.0], [0.0, 1.0], 'log', 'linear', ['Attempt to set non-positive xlim on a log-scaled axis will be ignored.'])",
    "subplot_kw ([0.0, 1.0], [0.891251, 8.0], 'linear', 'log', ['Attempt to set non-positive ylim on a log-scaled axis will be ignored.'])",
    "subplot_kw ([1.0, 100.0], [0.0, 1.0], 'log', 'linear', [])",
  ]);
});

test("sharex= and sharey= with other keywords, on every path, as Matplotlib's", () => {
  const out = run(PRELUDE + `for name, make in (("add_subplot", lambda fig, **k: fig.add_subplot(212, **k)), ("add_axes", lambda fig, **k: fig.add_axes([0.1, 0.1, 0.2, 0.2], **k)), ("plt.subplot", lambda fig, **k: plt.subplot(212, **k)),
                   ("plt.axes", lambda fig, **k: plt.axes(**k)), ("plt.axes(rect)", lambda fig, **k: plt.axes([0.1, 0.1, 0.2, 0.2], **k))):
    def go(**k):
        fig = plt.figure(); a = fig.add_subplot(211); a.plot([1, 2, 3], [4, 5, 7])
        b = make(fig, **{n: a if v == "a" else v for n, v in k.items()})
        x = R(a.get_xlim()); b.set_xlim(4, 6)
        return x, R(a.get_xlim()), R(b.get_ylim()), a.get_xscale(), b.get_title()
    t(name, lambda: go(sharex="a", title="z")); t(name, lambda: go(sharey="a")); t(name, lambda: go(xlim=(0, 9), sharex="a")); t(name, lambda: go(sharex="a", xscale="log")); t(name, lambda: go(sharex=None))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "add_subplot ([0.9, 3.1], [4.0, 6.0], [0.0, 1.0], 'linear', 'z')",
    "add_subplot ([0.9, 3.1], [0.9, 3.1], [3.85, 7.15], 'linear', '')",
    "add_subplot ([0.0, 9.0], [4.0, 6.0], [0.0, 1.0], 'linear', '')",
    "add_subplot ([0.946551, 3.169402], [4.0, 6.0], [0.0, 1.0], 'log', '')",
    "add_subplot ([0.9, 3.1], [0.9, 3.1], [0.0, 1.0], 'linear', '')",
    "add_axes ([0.9, 3.1], [4.0, 6.0], [0.0, 1.0], 'linear', 'z')",
    "add_axes ([0.9, 3.1], [0.9, 3.1], [3.85, 7.15], 'linear', '')",
    "add_axes ([0.0, 9.0], [4.0, 6.0], [0.0, 1.0], 'linear', '')",
    "add_axes ([0.946551, 3.169402], [4.0, 6.0], [0.0, 1.0], 'log', '')",
    "add_axes ([0.9, 3.1], [0.9, 3.1], [0.0, 1.0], 'linear', '')",
    "plt.subplot ([0.9, 3.1], [4.0, 6.0], [0.0, 1.0], 'linear', 'z')",
    "plt.subplot ([0.9, 3.1], [0.9, 3.1], [3.85, 7.15], 'linear', '')",
    "plt.subplot ([0.0, 9.0], [4.0, 6.0], [0.0, 1.0], 'linear', '')",
    "plt.subplot ([0.946551, 3.169402], [4.0, 6.0], [0.0, 1.0], 'log', '')",
    "plt.subplot ([0.9, 3.1], [0.9, 3.1], [0.0, 1.0], 'linear', '')",
    "plt.axes ([0.9, 3.1], [4.0, 6.0], [0.0, 1.0], 'linear', 'z')",
    "plt.axes ([0.9, 3.1], [0.9, 3.1], [3.85, 7.15], 'linear', '')",
    "plt.axes ([0.0, 9.0], [4.0, 6.0], [0.0, 1.0], 'linear', '')",
    "plt.axes ([0.946551, 3.169402], [4.0, 6.0], [0.0, 1.0], 'log', '')",
    "plt.axes ([0.9, 3.1], [0.9, 3.1], [0.0, 1.0], 'linear', '')",
    "plt.axes(rect) ([0.9, 3.1], [4.0, 6.0], [0.0, 1.0], 'linear', 'z')",
    "plt.axes(rect) ([0.9, 3.1], [0.9, 3.1], [3.85, 7.15], 'linear', '')",
    "plt.axes(rect) ([0.0, 9.0], [4.0, 6.0], [0.0, 1.0], 'linear', '')",
    "plt.axes(rect) ([0.946551, 3.169402], [4.0, 6.0], [0.0, 1.0], 'log', '')",
    "plt.axes(rect) ([0.9, 3.1], [0.9, 3.1], [0.0, 1.0], 'linear', '')",
  ]);
});

test("choosing an Axes ignores the keywords; position=, rect=, a box that can't be; a 3-D Axes' own keywords, as Matplotlib's", () => {
  const out = run(PRELUDE + `a = plt.axes(label="old"); b = plt.axes(a, label="new", title="t"); print(a is b, a.get_label(), repr(a.get_title()))
fig = plt.figure(); a = fig.add_subplot(121); fig.add_subplot(122); print(fig.add_axes(a) is a, fig.gca() is a, fig.add_subplot(a) is a, len(fig.axes))
t("another figure", lambda: plt.figure().add_axes(a))
t("position", lambda: R(plt.axes(position=[0.2, 0.2, 0.3, 0.3]).get_position().bounds))
t("rect", lambda: plt.figure().add_axes(rect=[0.2, 0.2, 0.3, 0.3], title="q").get_title())
t("nan", lambda: plt.figure().add_axes([nan, 0, 1, 1])); t("negative", lambda: plt.figure().add_axes([0, 0, -1, 1])); t("figure=", lambda: plt.figure().add_subplot(111, figure=None))
t3 = lambda **k: plt.figure().add_subplot(projection="3d", **k)
t("3d", lambda: (t3(label="3D").get_label(), t3().get_label(), t3(visible=False).get_visible(), t3(zorder=2).get_zorder(), R(t3(xmargin=0.3).get_xlim()), R(t3(zmargin=0.2).get_zlim()), R(t3(xinverted=True).get_xlim()), t3(autoscalez_on=False).get_autoscalez_on(), R(t3(zbound=(1, 2)).get_zlim()), R(t3().get_box_aspect())))
t("3d bogus", lambda: t3(bogus=1)); t("3d frameon", lambda: t3(frameon=False))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "True old ''",
    "True True True 2",
    "another figure ValueError The Axes must have been created in the present figure",
    "position [0.2, 0.2, 0.3, 0.3]",
    "rect q",
    "nan ValueError all entries in rect must be finite not [nan, 0, 1, 1]",
    "negative ValueError Width and height specified must be non-negative",
    "figure= TypeError add_subplot() got an unexpected keyword argument 'figure'",
    "3d ('3D', '', False, 2, [-0.257576, 1.257576], [-0.229167, 1.229167], [1.020833, -0.020833], False, [-0.020833, 1.020833], [1.190476, 1.190476, 0.892857])",
    "3d bogus AttributeError Axes3D.set() got an unexpected keyword argument 'bogus'",
    "3d frameon TypeError matplotlib.axes._base._AxesBase.__init__() got multiple values for keyword argument 'frameon'",
  ]);
});

test("the settings autoscaling reads: margins, flags, direction; the colors plots take, as Matplotlib's", () => {
  const out = run(PRELUDE + `def p(**k):
    a = plt.figure().add_subplot(**k); a.plot([0, 10], [0, 10]); return R(a.get_xlim()), R(a.get_ylim())
for k in (dict(xmargin=0.5), dict(ymargin=0), dict(autoscalex_on=False), dict(autoscale_on=False), dict(xinverted=True), dict(xbound=(1, 4)), dict(xlim=(0, 3), autoscalex_on=True)):
    t(k, lambda: p(**k))
from matplotlib import cycler
t("prop_cycle", lambda: [l.get_color() for l in plt.figure().add_subplot(prop_cycle=cycler(color=["r", "g"])).plot([1, 2], np.ones((2, 3)))])
P = lambda a: (R(a.get_position().bounds), a.get_adjustable())
for k in (dict(box_aspect=1), dict(box_aspect=0.5, anchor="NE"), dict(box_aspect=2, anchor=(0.25, 0.5)), dict(aspect="equal", anchor="SW"), dict(aspect=3, anchor="N")):
    t(k, lambda: P(plt.figure().add_subplot(121, **k)))
def eq():
    a = plt.figure().add_axes([0.1, 0.1, 0.8, 0.8], aspect="equal", box_aspect=1); a.plot([0, 10], [0, 1]); return P(a), R(a.get_xlim()), R(a.get_ylim())
t("both aspects", eq)
def tight(n):
    fig = plt.figure(); axes = [fig.add_subplot(1, n, i + 1, visible=i == 0 and n > 1, ylabel="y", title="x\\n\\ny") for i in range(n)]; fig.tight_layout(); return [R(a.get_position().bounds) for a in axes]
t("tight_layout, one of two hidden", lambda: tight(2)); t("tight_layout, all hidden", lambda: tight(1))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "{'xmargin': 0.5} ([-5.0, 15.0], [-0.5, 10.5])",
    "{'ymargin': 0} ([-0.5, 10.5], [0.0, 10.0])",
    "{'autoscalex_on': False} ([0.0, 1.0], [-0.5, 10.5])",
    "{'autoscale_on': False} ([0.0, 1.0], [0.0, 1.0])",
    "{'xinverted': True} ([10.5, -0.5], [-0.5, 10.5])",
    "{'xbound': (1, 4)} ([-0.5, 10.5], [-0.5, 10.5])",
    "{'xlim': (0, 3), 'autoscalex_on': True} ([-0.5, 10.5], [-0.5, 10.5])",
    "prop_cycle ['r', 'g', 'r']",
    "{'box_aspect': 1} ([0.125, 0.260152, 0.352273, 0.469697], 'datalim')",
    "{'box_aspect': 0.5, 'anchor': 'NE'} ([0.125, 0.645152, 0.352273, 0.234848], 'datalim')",
    "{'box_aspect': 2, 'anchor': (0.25, 0.5)} ([0.140881, 0.11, 0.28875, 0.77], 'datalim')",
    "{'aspect': 'equal', 'anchor': 'SW'} ([0.125, 0.11, 0.352273, 0.469697], 'box')",
    "{'aspect': 3, 'anchor': 'N'} ([0.204886, 0.11, 0.1925, 0.77], 'box')",
    "both aspects (([0.2, 0.1, 0.6, 0.8], 'datalim'), [-0.5, 10.5], [-5.0, 6.0])",
    "tight_layout, one of two hidden [[0.103385, 0.08044, 0.416276, 0.757746], [0.560286, 0.08044, 0.416276, 0.757746]]",
    "tight_layout, all hidden [[0.023438, 0.03125, 0.953125, 0.9375]]",
  ]);
});

test("frameon=, visible=, zorder=, animated=, facecolor= and anchor= in the picture, as Matplotlib's", () => {
  const out = run(PRELUDE + `def px(points, build):
    fig = plt.figure(figsize=(2, 2), dpi=50, facecolor="yellow")
    build(fig)
    b = io.BytesIO(); fig.savefig(b, format="png", dpi=50); b.seek(0)
    a = plt.imread(b)
    return [tuple(int(round(float(v) * 255)) for v in a[y, x][:3]) for x, y in points]
N = dict(xticks=[], yticks=[])
def one(**k):
    return lambda f: f.add_axes([0.2, 0.2, 0.6, 0.6], xlim=(0, 1), ylim=(0, 1), **N, **k).fill_between([0.4, 0.6], 0, 1, color="k")
for k in ({}, dict(alpha=0.3), dict(animated=True), dict(visible=False), dict(frameon=False), dict(facecolor="none"), dict(facecolor=(0, 1, 0, 0.5)), dict(facecolor="blue"), dict(facecolor="blue", frameon=False), dict(facecolor="blue", box_aspect=2, anchor="W")):
    t(k, lambda: px([(25, 30), (50, 60) if "box_aspect" not in k else (70, 50), (5, 5), (75, 60)], one(**k)))
def two(z1, z2, **k):
    def b(f):
        f.add_axes([0.1, 0.1, 0.6, 0.6], facecolor="red", zorder=z1, **N, **k); f.add_axes([0.3, 0.3, 0.6, 0.6], facecolor="blue", zorder=z2, **N)
    return b
for z in ((0, 0), (1, 0), (0, 1), (2, 2), (-1, -2), (None, -1)):
    t(z, lambda: px([(50, 50), (20, 80), (80, 20)], two(*z)))
t("hidden", lambda: px([(50, 50), (20, 80), (80, 20)], two(1, 0, visible=False)))
def bare(f):
    # (the one without a background is drawn last, the first of fig.axes: the other's white is under the other's)
    f.add_axes([0.1, 0.1, 0.4, 0.4], frameon=False, zorder=1, **N); f.add_axes([0.6, 0.6, 0.3, 0.3], **N)
t("frameon and zorder", lambda: px([(30, 70), (75, 25)], bare))
def twin(z, seen):
    def b(f):
        a = f.add_axes([0.2, 0.2, 0.6, 0.6], facecolor="red", visible=seen, **N); a.fill_between([0, 1], 0, 1, color="b"); a.set(xlim=(0, 1), ylim=(0, 1), zorder=z)
        w = a.twinx(); w.fill_between([0, 1], 0, 1, color="k"); w.set_ylim(0, 1)
    return b
for z, seen in ((0, True), (1, True), (0, False)):
    t(("twin", z, seen), lambda: px([(50, 50)], twin(z, seen)))
def under(f):
    # (the host raised over its twin once both are there)
    twin(0, True)(f); f.axes[0].set_zorder(1)
t("twin under", lambda: px([(50, 50)], under))
def dark(rows, cols, box, **k):
    # (whether the frame, or the tick labels, are drawn there)
    fig = plt.figure(figsize=(2, 2), dpi=200); fig.add_axes(box, **k); b = io.BytesIO(); fig.savefig(b, format="png", dpi=200); b.seek(0)
    return bool((plt.imread(b)[slice(*rows), slice(*cols), :3] < 0.7).any())
for k in ({}, dict(frameon=False), dict(visible=False)):
    t(k, lambda: (dark((190, 210), (74, 86), [0.2, 0.2, 0.6, 0.6], xticks=[], yticks=[], **k), dark((290, 390), (120, 360), [0.3, 0.3, 0.6, 0.6], **k)))
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    "{} [(255, 255, 255), (0, 0, 0), (255, 255, 0), (255, 255, 255)]",
    "{'alpha': 0.3} [(255, 255, 255), (0, 0, 0), (255, 255, 0), (255, 255, 255)]",
    "{'animated': True} [(255, 255, 0), (255, 255, 0), (255, 255, 0), (255, 255, 0)]",
    "{'visible': False} [(255, 255, 0), (255, 255, 0), (255, 255, 0), (255, 255, 0)]",
    "{'frameon': False} [(255, 255, 0), (0, 0, 0), (255, 255, 0), (255, 255, 0)]",
    "{'facecolor': 'none'} [(255, 255, 0), (0, 0, 0), (255, 255, 0), (255, 255, 0)]",
    "{'facecolor': (0, 1, 0, 0.5)} [(127, 255, 0), (0, 0, 0), (255, 255, 0), (127, 255, 0)]",
    "{'facecolor': 'blue'} [(0, 0, 255), (0, 0, 0), (255, 255, 0), (0, 0, 255)]",
    "{'facecolor': 'blue', 'frameon': False} [(255, 255, 0), (0, 0, 0), (255, 255, 0), (255, 255, 0)]",
    "{'facecolor': 'blue', 'box_aspect': 2, 'anchor': 'W'} [(0, 0, 255), (255, 255, 0), (255, 255, 0), (255, 255, 0)]",
    "(0, 0) [(0, 0, 255), (255, 0, 0), (0, 0, 255)]",
    "(1, 0) [(255, 0, 0), (255, 0, 0), (0, 0, 255)]",
    "(0, 1) [(0, 0, 255), (255, 0, 0), (0, 0, 255)]",
    "(2, 2) [(0, 0, 255), (255, 0, 0), (0, 0, 255)]",
    "(-1, -2) [(255, 0, 0), (255, 0, 0), (0, 0, 255)]",
    "(None, -1) [(255, 0, 0), (255, 0, 0), (0, 0, 255)]",
    "hidden [(0, 0, 255), (255, 255, 0), (0, 0, 255)]",
    "frameon and zorder [(255, 255, 0), (255, 255, 255)]",
    "('twin', 0, True) [(0, 0, 0)]",
    "('twin', 1, True) [(0, 0, 0)]",
    "('twin', 0, False) [(0, 0, 0)]",
    "twin under [(0, 0, 255)]",
    "{} (True, True)",
    "{'frameon': False} (False, True)",
    "{'visible': False} (False, False)",
  ]);
});

test("a property Sagebrush doesn't draw is refused by name, its default taken; no such property is matplotlib's AttributeError", () => {
  const out = run(PRELUDE + `
f = lambda **k: plt.figure().add_subplot(**k).get_title()
for k in ("agg_filter", "axes_locator", "clip_box", "clip_path", "path_effects", "sketch_params", "transform"):
    t(k, lambda: repr(f(**{k: None})))
    t(k, lambda: f(**{k: (1, 2, 3)}))
t("subplotspec", lambda: f(subplotspec=1))
try:
    f(bogus=1)
except AttributeError as e:
    print(e.name, e)
`);
  assert.deepEqual(out.trimEnd().split("\n"), [
    ...["agg_filter", "axes_locator", "clip_box", "clip_path", "path_effects", "sketch_params", "transform"].flatMap((k) =>
      [`${k} ''`, `${k} NotImplementedError Axes.set_${k}((1, 2, 3)) is not in Sagebrush's matplotlib yet`]),
    "subplotspec NotImplementedError Axes.set_subplotspec is not in Sagebrush's matplotlib yet",
    "bogus Axes.set() got an unexpected keyword argument 'bogus'",
  ]);
});
