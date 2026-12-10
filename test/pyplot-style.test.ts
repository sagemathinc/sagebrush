// pyplot's style settings (rcParams set by the program, rc, or a style):
// the colors, grid and line widths Sagebrush draws, and matplotlib.style's
// use / context / available.  Theme rule: a key at its default draws in the
// page's text color (currentColor: light and dark themes alike); a key set
// to another value draws in exactly that color, whatever the theme.
// Messages are matplotlib 3.11.1's.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("theme rule: defaults follow the page (currentColor), and rcdefaults/style 'default'/update(rcParamsDefault) give the same SVG back", () => {
  const out = run(`
import matplotlib as mpl
import matplotlib.pyplot as plt
import re
def svg():
    fig, ax = plt.subplots()
    ax.plot([1, 2, 3], [1, 4, 9])
    ax.set_title("t"); ax.set_xlabel("x")
    # (each figure's clip-paths have their own ids)
    s = re.sub(r"sbclip[0-9]+", "sbclip", fig._repr_svg_())
    plt.close(fig)
    return s
base = svg()
print("currentColor frame", 'stroke="currentColor" stroke-width="0.8"' in base, "no face", "<rect x=\\"0\\" y=\\"0\\"" not in base)
mpl.rcParams["axes.edgecolor"] = "red"
print("set differs", svg() != base)
mpl.rcdefaults(); print("rcdefaults", svg() == base)
mpl.rcParams["axes.edgecolor"] = "red"; plt.style.use("default"); print("style default", svg() == base)
mpl.rcParams["axes.edgecolor"] = "red"; mpl.rcParams.update(mpl.rcParamsDefault); print("update defaults", svg() == base)
mpl.rcParams["axes.edgecolor"] = "black"; print("set to default value", svg() == base)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "currentColor frame True no face True",
    "set differs True",
    "rcdefaults True",
    "style default True",
    "update defaults True",
    "set to default value True",
  ]);
});

test("each drawn key: facecolor, edgecolor and linewidth, grid, tick, label, title and text colors, cycle, lines.linewidth, figsize", () => {
  const out = run(`
import matplotlib as mpl
import matplotlib.pyplot as plt
import re
def svg(**rc):
    with mpl.rc_context(rc):
        fig, ax = plt.subplots()
        ax.plot([1, 2, 3], [1, 4, 9]); ax.plot([1, 2], [2, 3])
        ax.set_title("T"); ax.set_xlabel("X"); ax.set_ylabel("Y"); ax.text(1.5, 5, "hello")
    s = fig._repr_svg_()
    plt.close(fig)
    return s
def has(label, s, *parts):
    print(label, all(p in s for p in parts))
has("facecolor", svg(**{"axes.facecolor": "#E5E5E5"}), 'fill="#E5E5E5" stroke="none"')
has("edgecolor", svg(**{"axes.edgecolor": "white", "axes.linewidth": 2}), 'fill="none" stroke="white" stroke-width="2"')
g = svg(**{"axes.grid": True, "grid.color": "#cccccc", "grid.linestyle": "--", "grid.linewidth": 0.5, "grid.alpha": 0.5})
has("grid", g, 'stroke="#cccccc" stroke-opacity="0.5" stroke-width="0.5" stroke-dasharray=')
has("grid on, theme", svg(**{"axes.grid": True}), 'stroke="currentColor" stroke-opacity="0.15" stroke-width="1"')
has("tick colors", svg(**{"xtick.color": "red", "ytick.color": "blue"}), 'stroke="red" stroke-width="0.8"', 'stroke="blue" stroke-width="0.8"', 'fill="red"', 'fill="blue"')
has("label color", svg(**{"axes.labelcolor": "green"}), 'fill="green">X<', 'fill="green">Y<')
has("title color", svg(**{"axes.titlecolor": "purple"}), 'fill="purple">T<')
has("text color", svg(**{"text.color": "orange"}), "orange")
c = svg(**{"axes.prop_cycle": mpl.cycler(color=["#123456", "#654321"])})
has("cycle", c, 'stroke="#123456"', 'stroke="#654321"')
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["#123456", "#654321"])}):
    print("C1", mpl.colors.to_hex("C1"), mpl.colors.to_hex("C2"))
print("C1 default", mpl.colors.to_hex("C1"))
w = [float(x) for x in re.findall(r'stroke-width="([0-9.]+)"', svg(**{"lines.linewidth": 4}))]
print("lines.linewidth", round(4 * 100 / 72, 2) in [round(x, 2) for x in w])
with mpl.rc_context({"figure.figsize": (3, 2)}):
    print("figsize", plt.figure()._size)
plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "facecolor True", "edgecolor True", "grid True", "grid on, theme True", "tick colors True", "label color True",
    "title color True", "text color True", "cycle True", "C1 #654321 #123456", "C1 default #ff7f0e", "lines.linewidth True",
    "figsize (3.0, 2.0)",
  ]);
});

test("style.use and style.context: names, dicts, lists; warnings and errors as matplotlib's; a style stays with the plots made under it", () => {
  const out = run(`
import warnings
import matplotlib as mpl
import matplotlib.pyplot as plt
def t(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            print(label, repr(r), [str(x.message) for x in w])
        except Exception as e:
            print(label, type(e).__name__, str(e))
t("available", lambda: len(plt.style.available))
t("unknown", lambda: plt.style.use("nosuch"))
t("unknown seaborn name", lambda: plt.style.use("seaborn-nosuch"))
t("blacklisted", lambda: (plt.style.use({"backend": "Agg", "font.size": 13}), mpl.rcParams["font.size"])[1])
t("undrawn", lambda: plt.style.use({"axes.spines.top": False, "legend.frameon": False, "axes.grid": True}))
t("bad key", lambda: plt.style.use({"nosuch.key": 1}))
t("None", lambda: plt.style.use(None))
t("list", lambda: (plt.style.use(["default", {"font.size": 7}]), mpl.rcParams["font.size"])[1])
plt.style.use("default")
before = dict(mpl.rcParams)
try:
    with plt.style.context({"axes.facecolor": "#E5E5E5", "font.size": 20}):
        fig, ax = plt.subplots(); ax.plot([1, 2])
        raise ValueError("x")
except ValueError:
    pass
print("restored", dict(mpl.rcParams) == before)
print("kept with its plot", 'fill="#E5E5E5"' in fig._repr_svg_())
t("bad values", lambda: [mpl.rcParams.__setitem__(k, v) for k, v in [("axes.facecolor", "nosuchcolor")]])
for k, v in [("lines.linewidth", "abc"), ("axes.grid", "maybe"), ("grid.linestyle", "wiggly"), ("axes.axisbelow", "x"),
             ("axes.prop_cycle", ["r"]), ("axes.prop_cycle", mpl.cycler(color=["C1"])), ("font.family", 5),
             ("font.serif", ["a", 1.5]), ("font.monospace", {"a"})]:
    t("bad %s" % k, lambda: mpl.rcParams.__setitem__(k, v))
for k, v in [("axes.grid", "yes"), ("grid.linewidth", "1.5"), ("figure.figsize", "3,2"), ("axes.prop_cycle", "cycler('color', ['r', 'g'])"),
             ("font.family", "monospace"), ("font.sans-serif", " a , b ,, "), ("font.cursive", ("x", "")), ("font.fantasy", "")]:
    t("ok %s" % k, lambda: (mpl.rcParams.__setitem__(k, v), mpl.rcParams[k])[1])
`);
  const lines = out.trim().split("\n");
  assert.deepEqual(lines, [
    "available 20 []",
    "unknown OSError 'nosuch' is not a valid package style, path of style file, URL of style file, or library style name (library styles are listed in `style.available`)",
    "unknown seaborn name OSError 'seaborn-nosuch' is not a valid package style, path of style file, URL of style file, or library style name (library styles are listed in `style.available`)",
    "blacklisted 13.0 [\"Style includes a parameter, 'backend', that is not related to style.  Ignoring this parameter.\"]",
    "undrawn None [\"Sagebrush does not draw 2 of this style's settings yet (they are kept in rcParams): axes.spines.top, legend.frameon\"]",
    "bad key KeyError \"'nosuch.key' is not a valid value for rcParam.\"",
    "None TypeError 'NoneType' object is not iterable",
    "list 7.0 []",
    "restored True",
    "kept with its plot True",
    "bad values ValueError Key axes.facecolor: 'nosuchcolor' does not look like a color arg",
    "bad lines.linewidth ValueError Key lines.linewidth: Could not convert 'abc' to float",
    "bad axes.grid ValueError Key axes.grid: Cannot convert 'maybe' to bool",
    "bad grid.linestyle ValueError Key grid.linestyle: linestyle 'wiggly' is not a valid on-off ink sequence.",
    "bad axes.axisbelow ValueError Key axes.axisbelow: 'x' cannot be interpreted as True, False, or \"line\"",
    "bad axes.prop_cycle ValueError Key axes.prop_cycle: Object is not a string or Cycler instance: ['r']",
    "bad axes.prop_cycle ValueError Key axes.prop_cycle: Cannot put cycle reference ('C1') in prop_cycler",
    "bad font.family ValueError Key font.family: Expected str or other non-set iterable, but got 5",
    "bad font.serif ValueError Key font.serif: Could not convert 1.5 to str",
    "bad font.monospace ValueError Key font.monospace: Expected str or other non-set iterable, but got {'a'}",
    "ok axes.grid True []",
    "ok grid.linewidth 1.5 []",
    "ok figure.figsize [3.0, 2.0] []",
    "ok axes.prop_cycle cycler('color', ['r', 'g']) []",
    "ok font.family ['monospace'] []",
    "ok font.sans-serif ['a', 'b'] []",
    "ok font.cursive ['x'] []",
    "ok font.fantasy [] []",
  ]);
});

// The shared renderer's new options are pyplot's only: Sage mode's SVG is
// byte for byte what it was before them (the sha256 and size of this
// program's output on master fe52515e; since the friction fixes W03, text('hi')
// is drawn as Sage draws it, 10 points at 100 dpi (13.89 px) and blue, the
// only change: 9911 bytes, 66241ac9635ec66c before).
test("Sage mode's plots are unchanged by the style options (byte-identical SVG)", () => {
  // (seeded: plot() samples at randomized points by default, as Sage's)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
set_random_seed(0)
p1 = plot(sin(x), (x, 0, 6), frame=True, gridlines=True, axes_labels=['x', 'y'], title='t')
p2 = plot(cos(x), (x, -3, 3)) + point((1, 1), color='red') + text('hi', (0, 0.5))
print(p1._repr_svg_())
print(p2._repr_svg_())
`], { encoding: "utf8" });
  assert.equal(Buffer.byteLength(out), 9968);
  assert.equal(createHash("sha256").update(out).digest("hex").slice(0, 16), "41b786375d81845d");
});

test("importing pyplot does not import warnings or contextlib (they would join every scientific start's code); style's warnings and context still work", () => {
  const out = run(`
import sys
import matplotlib.pyplot as plt
print("imported", "warnings" in sys.modules, "contextlib" in sys.modules)
import warnings
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    plt.style.use({"backend": "agg"})
print("warned", [x.category.__name__ for x in w])
with plt.style.context({"lines.linewidth": 3}):
    print("in context", plt.rcParams["lines.linewidth"])
print("after", plt.rcParams["lines.linewidth"])
`);
  assert.deepEqual(out.trim().split("\n"), ["imported False False", "warned ['UserWarning']", "in context 3.0", "after 1.5"]);
});

test("font sizes stay with the plot, as matplotlib's: tick and axis labels from rc when the Axes is made, the title when set_title is called (values: matplotlib 3.11.1)", () => {
  const out = run(`
import matplotlib.pyplot as plt
import re
big = {"font.size": 30, "axes.labelsize": 30, "axes.titlesize": 30, "xtick.labelsize": 30, "ytick.labelsize": 30}
def sizes(ax):
    o = ax._panel().options
    return tuple(round(o[k] * 72 / 100, 4) for k in ("title_size", "label_size", "tick_size"))
with plt.style.context(big):
    fig, ax = plt.subplots(); ax.set_title("T"); ax.set_xlabel("x"); ax.plot([1, 2])
svg_pt = max(float(x) for x in re.findall(r'font-size="([0-9.]+)', fig._repr_svg_())) * 72 / 100
print("a inside", sizes(ax), round(svg_pt, 1))
with plt.style.context(big):
    fig, ax = plt.subplots(); ax.plot([1, 2])
ax.set_title("T"); ax.set_xlabel("x")
print("b axes inside, text after", sizes(ax))
fig, ax = plt.subplots(); ax.plot([1, 2])
with plt.style.context(big):
    ax.set_title("T"); ax.set_xlabel("x")
print("c axes before, text inside", sizes(ax))
with plt.style.context({"font.size": 20}):
    fig, ax = plt.subplots(); ax.set_title("T"); ax.plot([1, 2])
print("d font.size 20", sizes(ax))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "a inside (30.0, 30.0, 30.0) 30.0",
    "b axes inside, text after (12.0, 30.0, 30.0)",
    "c axes before, text inside (30.0, 10.0, 10.0)",
    "d font.size 20 (24.0, 20.0, 20.0)",
  ]);
});

test("axes.prop_cycle: every colour checked before rcParams changes (a Cycler and a string, matplotlib's messages); a cycler is read only as far as its cap", () => {
  const out = run(`
import matplotlib as mpl
import matplotlib.pyplot as plt
def t(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e)[:160], len(str(e)) < 200)
before = mpl.rcParams["axes.prop_cycle"]
t("object bad", lambda: mpl.rcParams.__setitem__("axes.prop_cycle", mpl.cycler(color=["red", "not-a-colour"])))
print("kept", mpl.rcParams["axes.prop_cycle"] == before, "subplots", len(plt.subplots()[0].axes))
t("string bad", lambda: mpl.rcParams.__setitem__("axes.prop_cycle", "cycler('color', ['red', 'not-a-colour'])"))
t("update bad", lambda: mpl.rcParams.update({"axes.prop_cycle": mpl.cycler(color=["nope"])}))
print("kept", mpl.rcParams["axes.prop_cycle"] == before)
t("rgb tuple", lambda: mpl.rcParams.__setitem__("axes.prop_cycle", mpl.cycler(color=[(1, 0, 0)])))
def reds(n, stop):
    # (raises if item number stop is asked for)
    for i in range(n):
        if i + 1 == stop:
            raise RuntimeError("item %d asked for" % stop)
        yield "red"
t("4096 from an iterator", lambda: len(mpl.cycler(color=reds(4096, 10 ** 9))))
t("more from an iterator", lambda: mpl.cycler(color=reds(10 ** 9, 4098)))
t("list of 4097", lambda: mpl.cycler(color=["red"] * 4097))
big = "cycler('color', [" + "'red', " * 4096 + "'nope', " + "'red', " * 200000 + "])"
t("string over the cap", lambda: mpl.rcParams.__setitem__("axes.prop_cycle", big))
t("string of 4096", lambda: len(mpl.rcParams.__setitem__("axes.prop_cycle", "cycler('color', [" + "'red', " * 4096 + "])") or mpl.rcParams["axes.prop_cycle"]))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "object bad ValueError Key axes.prop_cycle: 'not-a-colour' does not look like a color arg True",
    "kept True subplots 1",
    "string bad ValueError Key axes.prop_cycle: \"cycler('color', ['red', 'not-a-colour'])\" is not a valid cycler construction: 'not-a-colour' does not look like a color arg True",
    "update bad ValueError Key axes.prop_cycle: 'nope' does not look like a color arg True",
    "kept True",
    "rgb tuple None",
    "4096 from an iterator 4096",
    "more from an iterator ValueError cycler: at most 4096 colours True",
    "list of 4097 ValueError cycler: at most 4096 colours True",
    "string over the cap ValueError Key axes.prop_cycle: a cycler string: cycler: at most 4096 colours True",
    "string of 4096 4096",
  ]);
});

test("font lists read as matplotlib's validate_stringlist (values: matplotlib 3.11.1): __getitem__-only sequences, a str subclass's split, the key's ValueError; copy() keeps the lists themselves (#8829 review)", () => {
  const out = run(`
import numpy as np
import matplotlib as mpl
def t(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, e)
def put(v, k="font.family"):
    mpl.rcParams[k] = v
    return mpl.rcParams[k]
class G:
    def __getitem__(self, i):
        return ("serif", "", "monospace")[i]
class S(str):
    def split(self, *a, **k):
        return ["override", ""]
class D:
    def __str__(self):
        return "display"
    def __repr__(self):
        return "representation"
class BadIter:
    def __iter__(self):
        raise ValueError("iv")
def gen(e):
    yield "serif"
    raise e
t("getitem", lambda: put(G()))
t("getitem fantasy", lambda: put(G(), "font.fantasy"))
t("str subclass", lambda: put(S("source")))
t("0-d array", lambda: put(np.array("serif")))
t("generator ValueError", lambda: put(gen(ValueError("input stream error"))))
t("generator TypeError", lambda: put(gen(TypeError("tt"))))
t("iter ValueError", lambda: put(BadIter()))
t("display", lambda: put(D()))
t("display item", lambda: put([D()]))
p = mpl.RcParams({"font.family": ["serif"], "figure.figsize": [3.0, 2.0]})
q = p.copy()
p["font.family"].append("monospace")
print("copy", q["font.family"], type(q).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "getitem ['serif', 'monospace']",
    "getitem fantasy ['serif', 'monospace']",
    "str subclass ['override']",
    "0-d array ValueError Key font.family: Expected str or other non-set iterable, but got serif",
    "generator ValueError ValueError Key font.family: input stream error",
    "generator TypeError TypeError tt",
    "iter ValueError ValueError Key font.family: iv",
    "display ValueError Key font.family: Expected str or other non-set iterable, but got display",
    "display item ValueError Key font.family: Could not convert representation to str",
    "copy ['serif', 'monospace'] RcParams",
  ]);
});
