import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A legend placed by bbox_to_anchor, as matplotlib's: its loc corner or side at a point (or inside a box) in axes
// fractions, borderaxespad (in the legend's 10-point font sizes) inside it, outside the axes as well. Shown in a
// notebook, the figure grows to show a legend outside it, as the inline backend's bbox_inches="tight" does;
// savefig's figure keeps its size, as matplotlib's does without bbox_inches.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("where the legend goes: its loc side at the anchor point or inside the anchor box, the pad inside", () => {
  const out = py(`
import re
from _graphics import Panel, Line, _Placed
P = _Placed(100, 50, 400, 300, 0, 1, 0, 1, False, False)   # (the axes: 400 x 300 px at (100, 50))
def box(**o):
    p = Panel([Line([0, 1], [0, 1], label="a"), Line([0, 1], [1, 0], label="b")], legend=True, **o)
    svg = p._legend_svg(P)
    x, y, w, h = [float(v) for v in re.search(r'<rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', svg).groups()]
    return round(x, 3), round(y, 3), round(h, 3), "title" if ">species<" in svg else ""
print(box(legend_anchor=(1.05, 0.5), legend_loc="center left", legend_pad=0.0))
print(box(legend_anchor=(1.0, 1.0), legend_loc="upper left"))
print(box(legend_anchor=(0.0, 0.0, 1.0, 0.2), legend_loc="lower right", legend_pad=0.0))
print(box(legend_anchor=(0.5, 1.02), legend_loc="lower center", legend_pad=0.0, legend_title="species"))
print(box(legend_loc="upper right"))
`);
  // (two one-letter entries: 46.6 px wide, 2 * 18 + 8 = 44 px tall; with the title 62.2 wide, 62 tall; the default
  // pad 0.5 font sizes = 5 points = 6.944 px; the SVG's numbers at 2 decimals)
  assert.equal(out, [
    "(520.0, 178.0, 44.0, '')",
    "(506.94, 56.94, 44.0, '')",
    "(453.4, 306.0, 44.0, '')",
    "(268.9, -18.0, 62.0, 'title')",
    "(445.4, 58.0, 44.0, '')",
    "",
  ].join("\n"));
});

test("pyplot: borderaxespad in 10-point font sizes, and a shown figure grown left and up to a legend outside its top left", () => {
  const out = py(`
import re
import matplotlib.pyplot as plt
box = lambda svg: [float(v) for v in re.search(r'class="sb-legend"><rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', svg).groups()]
view = lambda svg: [float(v) for v in re.search(r'viewBox="([^"]*)"', svg).group(1).split()]
fig = plt.figure()
plt.plot([0, 1], [0, 1], label="a")
plt.legend(bbox_to_anchor=(1, 1), loc="upper left", borderaxespad=0)
a = box(fig._repr_svg_())
plt.legend(bbox_to_anchor=(1, 1), loc="upper left", borderaxespad=1)
b = box(fig._repr_svg_())
print("pad", round(b[0] - a[0], 2), round(b[1] - a[1], 2))
plt.legend(bbox_to_anchor=(-0.5, 1.5), loc="lower right", borderaxespad=0)
svg = fig._repr_svg_()
x, y, w, h = box(svg)
x0, y0, vw, vh = view(svg)
print("origin", x0 < 0, y0 < 0, round(x - x0, 2), round(y - y0, 2), x0 + vw >= 640, y0 + vh >= 480)
`);
  // (1 font size = 10 points = 13.89 px at 100 dpi; the grown view box reaches 4 px past the legend)
  assert.equal(out, "pad 13.89 13.89\norigin True True 4.0 4.0 True True\n");
});

test("pyplot: bbox_to_anchor, borderaxespad and title; the shown figure grows to a legend outside it, savefig's doesn't", () => {
  const out = py(`
import os, re, tempfile
import matplotlib.pyplot as plt
fig = plt.figure()
plt.plot([0, 1], [0, 1], label="prey")
plt.plot([0, 1], [1, 0], label="predator")
plt.legend(bbox_to_anchor=(1.05, 0.5), loc='center left', borderaxespad=0.)
size = lambda svg: re.search(r'viewBox="([^"]*)"', svg).group(1)
print("shown", size(fig._repr_svg_()), "prey" in fig._repr_svg_())
f = os.path.join(tempfile.mkdtemp(), "f.svg")
fig.savefig(f)
print("saved", size(open(f).read()))
plt.legend(loc="upper left")
print("inside", size(fig._repr_svg_()))
plt.legend(title="species", bbox_to_anchor=(0, 1, 1, 0.1), loc="lower left", borderaxespad=1)
print("title", ">species<" in fig._repr_svg_())
for bad in ((1, 2, 3),):
    try:
        plt.legend(bbox_to_anchor=bad)
    except TypeError as e:
        print("TypeError", e)
try:
    plt.legend(markerfirst=False)  # (an option not modelled, refused by name; ncols is modelled since #13136)
except NotImplementedError as e:
    print("NotImplementedError", e)
`);
  assert.match(out, /^shown 0 0 7\d\d\.\d+ 480 True\n/);
  assert.equal(out.split("\n").slice(1).join("\n"), [
    "saved 0 0 640 480",
    "inside 0 0 640 480",
    "title True",
    "TypeError Bbox.from_bounds() missing 1 required positional argument: 'height'",
    "NotImplementedError legend(): markerfirst not supported by sagebrush's matplotlib",
    "",
  ].join("\n"));
});

test("a legend given no loc goes where rcParams' legend.loc says, 'best' by default, as matplotlib's; a figure's, upper right", () => {
  // (the expected sides are where Matplotlib 3.11.1 puts each legend for the same program)
  const out = py(`
import re
import matplotlib
import matplotlib.pyplot as plt
def side(fig):
    svgs = re.findall(r'class="sb-legend"><rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', fig._repr_svg_())
    x, y, w, h = [float(v) for v in svgs[-1]]
    vx, vy, vw, vh = [float(v) for v in re.search(r'viewBox="([^"]*)"', fig._repr_svg_()).group(1).split()]
    return ("upper" if y + h / 2 < vy + vh / 2 else "lower") + " " + ("right" if x + w / 2 > vx + vw / 2 else "left")
fig, ax = plt.subplots()
ax.plot([0, 1, 2, 3], [0, 1, 2, 3], label="up")
ax.scatter([2.5, 3, 2.8], [2.9, 3, 2.6], label="pts")
ax.legend()
print("default", side(fig))
matplotlib.rcParams["legend.loc"] = "lower right"
ax.legend()
print("rc", side(fig))
matplotlib.rcParams["legend.loc"] = "best"
ax.legend(loc="upper right")
print("given", side(fig))
ax.get_legend().remove()
fig.legend()
print("fig", side(fig))
try:
    fig.legend(loc="best")
except ValueError as e:
    print("ValueError", e)
`);
  assert.equal(out, "default upper left\nrc lower right\ngiven upper right\nfig upper right\n" +
    "ValueError Automatic legend placement (loc='best') not implemented for figure legend\n");
});

test("rcParams' legend.loc as matplotlib validates it, the figure's fallback, and 'best' kept off an Axes' text (Codex round 1 on #5821)", () => {
  // (the expected text is what Matplotlib 3.11.1 prints for the same program, its legends' sides by their window extents)
  const out = py(`import sys
import matplotlib
CPY = False
if CPY:
    matplotlib.use("Agg")
import matplotlib.pyplot as plt
def side(fig, leg):
    if CPY:
        fig.canvas.draw(); b = leg.get_window_extent(); W, H = fig.canvas.get_width_height()
        cx, cy, w, h = (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, W, H
        up = cy > h / 2
    else:
        import re
        svg = fig._repr_svg_()
        x, y, bw, bh = [float(v) for v in re.findall(r'class="sb-legend"><rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', svg)[-1]]
        vx, vy, w, h = [float(v) for v in re.search(r'viewBox="([^"]*)"', svg).group(1).split()]
        cx, cy = x + bw / 2 - vx, y + bh / 2 - vy
        up = cy < h / 2
    return ("upper" if up else "lower") + " " + ("right" if cx > w / 2 else "left")
for v in ["UPPER LEFT", "2", "BEST", "(0.15, 0.15)", True]:
    matplotlib.rcdefaults(); plt.close("all")
    matplotlib.rcParams["legend.loc"] = v
    fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1], label="a")
    print(repr(v), repr(matplotlib.rcParams["legend.loc"]), side(fig, ax.legend()), side(fig, fig.legend()))
matplotlib.rcdefaults(); plt.close("all")
fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1], label="a")
try:
    matplotlib.rcParams["legend.loc"] = "invalid"
except ValueError as e:
    print("ValueError", e)
print("fig after invalid", side(fig, fig.legend()))
plt.close("all"); fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.plot([.1, .3], [.1, .3], label="III III III III"); ax.scatter([.76], [.94]); ax.text(.03, .97, "Observed data", ha="left", va="top")
print("annotation default", side(fig, ax.legend()))
plt.close("all"); fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.plot([.1, .3], [.1, .3], label="L"); ax.text(.97, .97, "Hello!", ha="right", va="top")
print("text best", side(fig, ax.legend(loc="best")))
`);
  assert.equal(out, `'UPPER LEFT' 'upper left' upper left upper left
'2' 2 upper left upper left
'BEST' 'best' upper left upper right
'(0.15, 0.15)' (0.15, 0.15) lower left lower left
True True upper right upper right
ValueError Key legend.loc: invalid is not a valid legend location.
fig after invalid upper right
annotation default upper right
text best upper left
`);
});

test("rcParams' legend.loc strings as ast.literal_eval reads them, and 'best' past a clipped annotation and around turned text, narrow or wide (Codex round 2 and the fix-check on #5821)", () => {
  // (the expected text is what Matplotlib 3.11.1 prints for the same program, which runs under either)
  const out = py(`import sys
import matplotlib
CPY = sys.implementation.name == "cpython"
if CPY:
    matplotlib.use("Agg")
import matplotlib.pyplot as plt
def side(fig, leg):
    if CPY:
        fig.canvas.draw(); b = leg.get_window_extent(); W, H = fig.canvas.get_width_height()
        cx, cy, w, h = (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, W, H
        up = cy > h / 2
    else:
        import re
        svg = fig._repr_svg_()
        x, y, bw, bh = [float(v) for v in re.findall(r'class="sb-legend"><rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', svg)[-1]]
        vx, vy, w, h = [float(v) for v in re.search(r'viewBox="([^"]*)"', svg).group(1).split()]
        cx, cy = x + bw / 2 - vx, y + bh / 2 - vy
        up = cy < h / 2
    return ("upper" if up else "lower") + " " + ("right" if cx > w / 2 else "left")
for v in ["True", "0x1", "0b11", "1_0", " 3 ", "+2", "(0.15, 0.15,)", "0.15, .15", "(1_0.5, 2e-1)", "None", "(1, 2, 3)", "1.5", "()", "abc", "11"]:
    matplotlib.rcdefaults(); plt.close("all")
    try:
        matplotlib.rcParams["legend.loc"] = v
    except ValueError as e:
        print(repr(v), "ValueError", e); continue
    fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1], label="a")
    try:
        print(repr(v), repr(matplotlib.rcParams["legend.loc"]), side(fig, fig.legend()))
    except ValueError as e:
        print(repr(v), repr(matplotlib.rcParams["legend.loc"]), "ValueError", e)
matplotlib.rcdefaults()
def base():
    plt.close("all"); fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.plot([.1, .3], [.1, .3], label="L")
    ax.annotate("outside observation", xy=(1.2, .7), xytext=(.96, .96), ha="right", va="top")
    return fig, ax
fig, ax = base(); print("clipped annotation", side(fig, ax.legend(loc="best")))
fig, ax = base(); ax.text(.80, .94, "Vertical annotation", rotation=90, ha="left", va="top", fontsize=15)
print("turned text", side(fig, ax.legend(loc="best")))
for rot in (0, 90, 45, 270):
    plt.close("all"); fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.plot([.7, .95], [.7, .95], label="L")
    ax.text(.02, .5, "A rotated text, long", rotation=rot, ha="left", va="bottom", fontsize=14)
    print("rotation", rot, side(fig, ax.legend(loc="best")))
plt.close("all"); fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.plot([.1, .3], [.1, .3], label="L")
ax.text(.97, .5, "i" * 20, rotation=90, ha="right", va="bottom", fontsize=15)
print("narrow turned text", side(fig, ax.legend(loc="best")))
plt.close("all"); fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.plot([.1, .3], [.1, .3], label="L")
ax.text(.97, .5, "W" * 20, rotation=90, ha="right", va="bottom", fontsize=15)
print("wide turned text", side(fig, ax.legend(loc="best")))
`);
  assert.equal(out, `'True' True upper right
'0x1' 1 upper right
'0b11' 3 lower left
'1_0' 10 lower left
' 3 ' 3 lower left
'+2' 2 upper left
'(0.15, 0.15,)' (0.15, 0.15) lower left
'0.15, .15' (0.15, 0.15) lower left
'(1_0.5, 2e-1)' (10.5, 0.2) lower right
'None' ValueError Key legend.loc: None is not a valid legend location.
'(1, 2, 3)' ValueError Key legend.loc: (1, 2, 3) is not a valid legend location.
'1.5' ValueError Key legend.loc: 1.5 is not a valid legend location.
'()' ValueError Key legend.loc: () is not a valid legend location.
'abc' ValueError Key legend.loc: abc is not a valid legend location.
'11' ValueError Key legend.loc: 11 is not a valid legend location.
clipped annotation upper right
turned text upper right
rotation 0 upper left
rotation 90 lower left
rotation 45 upper left
rotation 270 lower left
narrow turned text upper right
wide turned text upper left
`);
});

test("rcParams' legend.loc strings in nested parentheses, as ast.literal_eval reads them (#6170)", () => {
  // (the values are CPython 3.14's ast.literal_eval of each string, which Matplotlib 3.11.1 stores: '((1))' is 1)
  const out = py(`import matplotlib
for v in ["((1))", "((1,2))", "(1),(2)", "((0.15), (.15),)", "(((0.1, (0.2))))", "-((0))", "(-(0.5), +(0.25))",
          "((()))", "-(-1)", "-(True)", "((1)", "(1))", "(1,)(2)", "(1,,)", "(,)"]:
    matplotlib.rcdefaults()
    try:
        matplotlib.rcParams["legend.loc"] = v
        print(repr(v), repr(matplotlib.rcParams["legend.loc"]))
    except ValueError as e:
        print(repr(v), "ValueError", e)
`);
  assert.equal(out, `'((1))' 1
'((1,2))' (1, 2)
'(1),(2)' (1, 2)
'((0.15), (.15),)' (0.15, 0.15)
'(((0.1, (0.2))))' (0.1, 0.2)
'-((0))' 0
'(-(0.5), +(0.25))' (-0.5, 0.25)
'((()))' ValueError Key legend.loc: () is not a valid legend location.
'-(-1)' ValueError Key legend.loc: -(-1) is not a valid legend location.
'-(True)' ValueError Key legend.loc: -(True) is not a valid legend location.
'((1)' ValueError Key legend.loc: ((1) is not a valid legend location.
'(1))' ValueError Key legend.loc: (1)) is not a valid legend location.
'(1,)(2)' ValueError Key legend.loc: (1,)(2) is not a valid legend location.
'(1,,)' ValueError Key legend.loc: (1,,) is not a valid legend location.
'(,)' ValueError Key legend.loc: (,) is not a valid legend location.
`);
});

test("rcParams' legend.loc strings as Python's tokenizer reads them: newlines, comments, joined lines, whitespace, signs, depth (Codex round 1 on #10780)", () => {
  // (the values are CPython 3.14's ast.literal_eval of each string, which Matplotlib 3.11.1 stores; past 200
  // parentheses Python refuses the string, as a SyntaxError or MemoryError, and Sagebrush with a ValueError)
  const out = py(`import time
import matplotlib
for v in ["(1),\\n(2)", "+\\n(1)", "((1\\u00a0))", "((1\\x0b))", "((\\uff11.2), 0.5)", "((+((1))))", "((-(0.0)), (.25))",
          "((+\\t1))", "((.15, -\\n.5))", "((1 # )\\n))", "(1),\\\\\\n(2)", "(1),\\\\\\r\\n(2)", "\\n1", "1\\n# c\\n", "\\n\\t1",
          "1\\n\\t", "1\\n\\t#c", "\\\\\\n1", "1 \\\\\\n", "1\\\\", "(1,\\r2)", "01", "0_0", "1__0", "1e5_0",
          "(" * 200 + "1" + ")" * 200, "(" * 201 + "1" + ")" * 201]:
    matplotlib.rcdefaults()
    try:
        matplotlib.rcParams["legend.loc"] = v
        print(repr(v)[:24], repr(matplotlib.rcParams["legend.loc"]))
    except ValueError as e:
        print(repr(v)[:24], "ValueError")
for v in ["(" * 10000 + "1" + ")" * 10000, "(0," * 2200 + "0" + ")" * 2200]:
    t = time.time()
    try:
        matplotlib.rcParams["legend.loc"] = v
    except ValueError:
        print("deep ValueError", time.time() - t < 1)
matplotlib.rcParams["legend.loc"] = "((2))"; print(matplotlib.rcParams["legend.loc"])
`);
  assert.equal(out, `'(1),\\n(2)' ValueError
'+\\n(1)' ValueError
'((1\\xa0))' ValueError
'((1\\x0b))' ValueError
'((１.2), 0.5)' ValueError
'((+((1))))' 1
'((-(0.0)), (.25))' (-0.0, 0.25)
'((+\\t1))' 1
'((.15, -\\n.5))' (0.15, -0.5)
'((1 # )\\n))' 1
'(1),\\\\\\n(2)' (1, 2)
'(1),\\\\\\r\\n(2)' (1, 2)
'\\n1' 1
'1\\n# c\\n' 1
'\\n\\t1' ValueError
'1\\n\\t' ValueError
'1\\n\\t#c' 1
'\\\\\\n1' 1
'1 \\\\\\n' ValueError
'1\\\\' ValueError
'(1,\\r2)' (1, 2)
'01' ValueError
'0_0' 0
'1__0' ValueError
'1e5_0' ValueError
'((((((((((((((((((((((( 1
'((((((((((((((((((((((( ValueError
deep ValueError True
deep ValueError True
2
`);
});

test("rcParams' legend.loc strings with a NUL or a lone surrogate, even in a comment, refused as CPython does (Codex round 2 on #10780)", () => {
  // (CPython 3.14's ast.literal_eval raises "source code string cannot contain null bytes" or a UTF-8 encoding error
  // for these, and Matplotlib 3.11.1 a ValueError, keeping the location set before)
  const out = py(`import matplotlib
for v in ["((1 # \\x00\\n))", "(1,2)\\n# \\x00", "1\\x00", "1 # \\ud800", "(1, # \\udcff\\n2)", "1 # \\x01\\ue000"]:
    matplotlib.rcParams["legend.loc"] = "upper left"
    try:
        matplotlib.rcParams["legend.loc"] = v
        print(repr(v), repr(matplotlib.rcParams["legend.loc"]))
    except ValueError as e:
        print(repr(v), "ValueError", repr(matplotlib.rcParams["legend.loc"]))
`);
  assert.equal(out, `'((1 # \\x00\\n))' ValueError 'upper left'
'(1,2)\\n# \\x00' ValueError 'upper left'
'1\\x00' ValueError 'upper left'
'1 # \\ud800' ValueError 'upper left'
'(1, # \\udcff\\n2)' ValueError 'upper left'
'1 # \\x01\\ue000' 1
`);
});
