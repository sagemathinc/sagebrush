import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.get_xlabel, get_ylabel and get_title (test/mpl_label_getters_cases.py), against what Matplotlib 3.11.1 printed
// for the same program (CPython 3.14.10, NumPy 2.5.1): labels and titles as set, '' for None or none set, the title per
// location read as Matplotlib reads it (case-insensitive, numpy strings), rcParams['axes.titlelocation'] (validated when
// set; an unhashable value a TypeError, a failing hash's ValueError the key's) the default, titles cleared with the
// Axes, pyplot and Axes.set, and the errors for an unknown loc.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "none set ('', '', '', '', '')\nset ('x', 'y', 't', '', '')\nnon-string ('5', '2.5', \"('a', 1)\", '', '')\nNone ('', '', '', '', '')\nnewline 'a\\nb'\nthree titles ('', '', 'C', 'L', 'R')\ntitle replaced 'b'\nleft only ('', '', '', 'L', '')\nbad get_title loc \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nbad set_title loc \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nAxes.set ('X', 'Y', 'T', '', '')\nrc titlelocation ('', '', '', 'Z', '')\npyplot ('px', 'py', 'pt', '', '')\ntwo axes (('first', '', '', '', ''), ('', '', 'second', '', ''))\nloc uppercase ('T', 'T')\nloc numpy str 'T'\nbad loc case \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nget_title None \"AttributeError: 'NoneType' object has no attribute 'lower'\"\nset_title loc 3 \"AttributeError: 'int' object has no attribute 'lower'\"\nclear ('', '', '', '', '')\ncla ('', '', '', '', '')\nplt.cla ('', '', '', '', '')\nbad rc titlelocation [\"Key axes.titlelocation: 'middle' is not a valid value for axes.titlelocation; supported values are ['left', 'center', 'right']\", \"Key axes.titlelocation: 'LEFT' is not a valid value for axes.titlelocation; supported values are ['left', 'center', 'right']\", ('center', 'T')]\nrc string-like ('str', 'str', ('', '', '', 'T', ''))\nrc str subclass ('str', 'right', ('', '', '', '', 'T'))\nrc unhashable [\"cannot use 'list' as a dict key (unhashable type: 'list')\", \"cannot use 'bytearray' as a dict key (unhashable type: 'bytearray')\", 'TypeError', 'TypeError', 'TypeError', 'center']\nrc hash errors [\"TypeError: cannot use 'slice' as a dict key (unhashable type: 'list')\", \"TypeError: cannot use 'memoryview' as a dict key (unhashable type: 'bytearray')\", 'ValueError: Key axes.titlelocation: cannot hash writable memoryview object', 'ValueError: Key axes.titlelocation: operation forbidden on released memoryview object', 'center']\nkeyword text ('X', 'Y', 'T', '', '')\nset_title s= (\"AttributeError: Text.set() got an unexpected keyword argument 's'\", ('', '', 'T', '', ''))\nset_xlabel s= (\"AttributeError: 'Text' object has no property 's'\", ('X', '', '', '', ''))\nset_ylabel s= (\"AttributeError: 'Text' object has no property 's'\", ('', 'Y', '', '', ''))\nplt.title s= (\"AttributeError: Text.set() got an unexpected keyword argument 's'\", ('', '', 'T', '', ''))\nplt.xlabel s= (\"AttributeError: 'Text' object has no property 's'\", ('X', '', '', '', ''))\nplt.ylabel s= (\"AttributeError: 'Text' object has no property 's'\", ('', 'Y', '', '', ''))\nset_title label= s= (\"AttributeError: Text.set() got an unexpected keyword argument 's'\", ('', '', 'T', '', ''))\n";

test("Axes label and title getters as Matplotlib's: text set, per-location titles, pyplot, Axes.set, bad loc", () => {
  assert.equal(run([TEST + "mpl_label_getters_cases.py"]), expected);
});

test("axes.titlelocation is validated but not drawn: a style setting it still says so", () => {
  // (Sagebrush draws every title centered; Matplotlib places it, so the style warning stays)
  const out = run(["-c", `import warnings, matplotlib, matplotlib.pyplot as plt
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    with matplotlib.style.context({"axes.titlelocation": "right"}):
        fig, ax = plt.subplots(); ax.set_title("OnlyTitle")
print(any("axes.titlelocation" in str(x.message) for x in w), ax.get_title("right"))`]);
  assert.equal(out, "True OnlyTitle\n");
});

test("set_title, set_xlabel and set_ylabel return their Text, as Matplotlib's: the same one each time, its text the Axes'", () => {
  // (#4041: they returned None; Matplotlib 3.11.1 returns a Text)
  const out = run(["-c", `import matplotlib.pyplot as plt
fig, ax = plt.subplots()
r = [f("T") for f in (ax.set_title, ax.set_xlabel, ax.set_ylabel)]
print([type(x).__name__ for x in r], [x.get_text() for x in r])
print(ax.set_title("A", fontsize=20) is r[0], ax.set_xlabel("x") is r[1], ax.set_ylabel("y") is r[2])
print(r[0].get_fontsize(), ax.set_title("A").get_fontsize(), r[1].get_fontsize(), r[2].get_ha(), r[0].get_va())
r[0].set_text("B"); r[1].set_text(None); r[2].set_text(3)
print(repr(ax.get_title()), repr(ax.get_xlabel()), repr(ax.get_ylabel()))
left = ax.set_title("L", loc="left"); left.set_text("LL")
print(left is r[0], left.get_ha(), ax.get_title("left"), ax.get_title())
print([type(f("p")).__name__ for f in (plt.title, plt.xlabel, plt.ylabel)])
ax.cla(); print(repr(r[0].get_text()))`]);
  assert.equal(out, "['Text', 'Text', 'Text'] ['T', 'T', 'T']\nTrue True True\n20.0 12.0 10.0 center baseline\n" +
    "'B' '' '3'\nFalse left LL B\n['Text', 'Text', 'Text']\n'p'\n");
});

test("the Texts of set_title, set_xlabel and set_ylabel as Matplotlib's: font sizes, clearing, alignment, place", () => {
  // (the Codex review of #7063: the values Matplotlib 3.11.1 gives for each scenario, as that review reports them)
  const out = run(["-c", `import matplotlib, matplotlib.pyplot as plt
def info(t): return (t.get_text(), t.get_fontsize(), t.get_position(), t.get_ha(), t.get_va())
for k, f in (("axes.titlesize", "set_title"), ("axes.labelsize", "set_xlabel"), ("axes.labelsize", "set_ylabel")):
    with matplotlib.rc_context({k: "Large"}):
        fig, ax = plt.subplots(); print("capitalized rc", getattr(ax, f)("T").get_fontsize()); plt.close(fig)
fig, ax = plt.subplots()
old = ax.set_title("before"); ax.cla(); print("cleared", repr(old.get_text()))
new = ax.set_title("after"); old.set_text("changed"); print(new is old, ax.get_title(), old.get_text())
fig, ax = plt.subplots()
left = ax.set_title("LeftBefore", loc="left"); ax.set_title("CenterKept"); left.set_text("LeftAfter")
print("drawn", ax._opts["title"], ax.get_title("left"))
with matplotlib.rc_context({"axes.labelsize": 19}):
    fig, ax = plt.subplots()
print("made under 19", ax.set_xlabel("x").get_fontsize(), ax.set_ylabel("y").get_fontsize())
x = ax.set_xlabel("x", fontsize=23)
with matplotlib.rc_context({"axes.labelsize": 15}):
    ax.cla()
print("cleared under 15", x is ax.set_xlabel("z"), x.get_fontsize())
with matplotlib.rc_context({"axes.labelsize": 19}):
    fig, ax = plt.subplots()
    for f in (ax.set_xlabel, ax.set_ylabel):
        try: f("x", fontsize="bogus")
        except ValueError: pass
        print("after bogus", f("x").get_fontsize())
fig, ax = plt.subplots()
print("zero", ax.set_xlabel("x", fontsize=0).get_fontsize(), ax.set_ylabel("y", fontsize=0).get_fontsize())
with matplotlib.rc_context({"font.size": 15, "axes.titlesize": 20}):
    fig, ax = plt.subplots()
    for f in (ax.set_title, ax.set_xlabel, ax.set_ylabel):
        f("a", fontsize=23); a = f("a", fontsize=None).get_fontsize(); f("a", fontsize=23)
        print("None", a, f("a", size=None).get_fontsize())
fig, ax = plt.subplots()
fs = (ax.set_title, ax.set_xlabel, ax.set_ylabel)
print("fontdict", [f("a", fontdict={"fontsize": 19}).get_fontsize() for f in fs], [f("a", {"fontsize": 19}).get_fontsize() for f in fs])
fig, ax = plt.subplots()
print(info(ax.set_title("T", y=1.25, ha="right", va="top")))
with matplotlib.rc_context({"axes.titley": 1.25}):
    print(info(ax.set_title("T")))
print(info(ax.set_xlabel("X", loc="left")), info(ax.set_ylabel("Y", loc="top")))
print(info(ax.set_xlabel("X", x=0.3, ha="right")), info(ax.set_ylabel("Y", y=0.2, ha="left")))
for kw in ({"loc": "left", "ha": "left"}, {"loc": "middle"}):
    try: ax.set_xlabel("X", **kw)
    except Exception as e: print(type(e).__name__)`]);
  assert.equal(out, "capitalized rc 12.0\ncapitalized rc 12.0\ncapitalized rc 12.0\ncleared 'before'\nFalse after changed\n" +
    "drawn CenterKept LeftAfter\nmade under 19 19.0 19.0\ncleared under 15 True 15.0\nafter bogus 19.0\nafter bogus 19.0\n" +
    "zero 1.0 1.0\nNone 15.0 15.0\nNone 15.0 15.0\nNone 15.0 15.0\nfontdict [19.0, 19.0, 19.0] [19.0, 19.0, 19.0]\n" +
    "('T', 12.0, (0.5, 1.25), 'right', 'top')\n('T', 12.0, (0.5, 1.25), 'center', 'baseline')\n" +
    "('X', 10.0, (0, 0), 'left', 'top') ('Y', 10.0, (0, 1), 'right', 'bottom')\n" +
    "('X', 10.0, (0.3, 0), 'right', 'top') ('Y', 10.0, (0, 0.2), 'left', 'bottom')\nTypeError\nValueError\n");
});

test("title and label Texts: another label's drawn size kept, fontsize= a dict, relative label sizes, fontdict's alignment", () => {
  // (the second Codex review of #7063: Matplotlib 3.11.1's values as that review reports them; the drawing has one size
  // for both labels, so a label set to None or 0 leaves it as base Sagebrush did)
  const out = run(["-c", `import matplotlib, matplotlib.pyplot as plt
for fs in (None, 0):
    with matplotlib.rc_context({"font.size": 10, "axes.labelsize": 20}):
        fig, ax = plt.subplots(); ax.set_xlabel("X"); ax.set_ylabel("Y")
        print("drawn size kept", ax.set_xlabel("X", fontsize=fs).get_fontsize(), ax._opts.get("label_size")); plt.close(fig)
fig, ax = plt.subplots()
with matplotlib.rc_context({"font.size": 20, "axes.labelsize": "large"}):
    fig, ax = plt.subplots()
    fig2, ax2 = plt.subplots(); ax2.cla()
print("relative", ax.set_xlabel("x").get_fontsize(), ax.set_ylabel("y").get_fontsize(), ax2.set_xlabel("x").get_fontsize())
fig, ax = plt.subplots()
print("fontdict va", [f("a", fontdict={"verticalalignment": "center"}).get_va() for f in (ax.set_title, ax.set_xlabel, ax.set_ylabel)])`]);
  assert.equal(out, "drawn size kept 10.0 None\ndrawn size kept 1.0 None\nrelative 24.0 24.0 24.0\n" +
    "fontdict va ['center', 'center', 'center']\n");
});

test("Axes constructors set the Axes properties given them, as Matplotlib's (#4042)", () => {
  // (add_subplot, plt.subplot, add_axes and subplots' subplot_kw: the keywords left are Axes properties, set through
  // Axes.set, so an unknown one raises its AttributeError)
  const out = run(["-c", `import matplotlib.pyplot as plt
g = lambda a: (a.get_title(), a.get_xlabel(), a.get_ylabel(), a.get_label(), tuple(float(v) for v in a.get_xlim()))
kw = dict(title="T", xlabel="X", ylabel="Y", label="L", xlim=(0, 5))
fig = plt.figure()
print("add_subplot", g(fig.add_subplot(121, **kw)))
print("add_axes", g(fig.add_axes([0.1, 0.1, 0.8, 0.8], **kw)))
plt.figure()
print("plt.subplot", g(plt.subplot(111, **kw)))
print("subplot_kw", g(plt.subplots(subplot_kw=kw)[1]))
print("none given", g(plt.figure().add_subplot()))
for f in (lambda: plt.figure().add_subplot(111, bogus=1), lambda: plt.figure().add_axes([0, 0, 1, 1], bogus=1)):
    try:
        f()
    except AttributeError as e:
        print("bogus AttributeError", "bogus" in str(e))`]);
  const t = "('T', 'X', 'Y', 'L', (0.0, 5.0))";
  assert.equal(out, `add_subplot ${t}\nadd_axes ${t}\nplt.subplot ${t}\nsubplot_kw ${t}\nnone given ('', '', '', '', (0.0, 1.0))\nbogus AttributeError True\nbogus AttributeError True\n`);
});
