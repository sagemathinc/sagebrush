import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's legends (test/mpl_legend_state_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json): a refused legend() call changing nothing, the Legend object, patch handles; and drawn, a
// swatch keeping its artist's color from when the legend was made, and loc='best' avoiding the data.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("legends as matplotlib's: refused calls, the Legend object and its texts, patch handles (test/mpl_legend_state_cases.py)", () => {
  assert.equal(run([TEST + "mpl_legend_state_cases.py"]), oracle["mpl_legend_state_cases.py"]);
});

test("Legend(parent, handles, labels) made directly, as matplotlib's (#3969)", () => {
  // (matplotlib 3.11.2: its own entries and title, and not the Axes' legend until added)
  const out = run(["-c", `import matplotlib.pyplot as plt, matplotlib.legend
fig, ax = plt.subplots()
line, = ax.plot([0, 1], label="a")
leg = matplotlib.legend.Legend(ax, [line], ["custom"], title="T", fontsize=8)
print(leg.get_texts()[0].get_text(), leg.get_title().get_text(), leg.get_texts()[0].get_fontsize(), ax.get_legend())
print(type(leg.legend_handles[0]).__name__, [t.get_text() for t in ax.legend().get_texts()])`]);
  assert.equal(out, "custom T 8.0 None\nLine2D ['a']\n");
});

test("Legend(...) made directly, as matplotlib's: remove() refused, handles copied, None labels, loc, parent; a bar handle's set_visible (Codex on #6964)", () => {
  // (matplotlib 3.11.2, as the review's black-box runs of it printed)
  const out = run(["-c", `import matplotlib.pyplot as plt
from matplotlib.legend import Legend
def r(f):
    try: print(f())
    except Exception as e: print(type(e).__name__, e)
fig, ax = plt.subplots()
line, = ax.plot([0, 1], color="blue", label="a")
cur = ax.legend()
r(lambda: Legend(ax, [line], ["second"]).remove())
print(ax.get_legend() is cur)
leg = Legend(ax, [line], ["L"]); line.set_color("red"); print(leg.legend_handles[0].get_color())
print([t.get_text() for t in Legend(ax, [line], [None]).get_texts()])
for loc in (11, 1.5, (0,)): r(lambda: Legend(ax, [line], ["L"], loc=loc))
r(lambda: Legend(fig, [line], ["L"], loc="best"))
print(Legend(fig, [line], ["L"], loc="outside upper right").get_texts()[0].get_text())
r(lambda: Legend(None, [line], ["L"]))
fig, ax = plt.subplots(); ax.bar([0], [2], label="B")
print(ax.legend().legend_handles[0].set_visible(False))`]);
  assert.equal(out, [
    "NotImplementedError cannot remove artist", "True", "blue", "['']",
    "ValueError loc must be string, coordinate tuple, or an integer 0-10, not 11",
    "ValueError loc must be string, coordinate tuple, or an integer 0-10, not 1.5",
    "ValueError loc must be string, coordinate tuple, or an integer 0-10, not (0,)",
    "ValueError Automatic legend placement (loc='best') not implemented for figure legend",
    "L", "TypeError Legend needs either Axes or FigureBase as parent",
    "None", ""].join("\n"));
});

test("a legend's swatch keeps the color its artist had when the legend was made, as matplotlib's", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
l, = ax.plot([0, 1], color="blue", label="a")
ax.legend()
l.set_color("red")
s = fig._svg()
print(re.findall(r'<path d="[^"]*h27.78" stroke="([^"]+)"', s[s.index('class="sb-legend"'):]))`]);
  assert.equal(out, "['blue']\n");
});

test("loc='best' puts the legend where it covers the least data, as matplotlib's", () => {
  // (matplotlib 3.11.2: upper left, upper right, upper left)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
for xs, ys, lim in (([.85, 1], [.9, 1], True), ([0, 1], [1, 0], False), ([0, 1], [0, 1], False)):
    fig, ax = plt.subplots()
    if lim:
        ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.plot(xs, ys, label="L")
    ax.legend(loc="best")
    s = fig._svg()
    x, y, w, h = (float(v) for v in re.search(r'class="sb-legend"><rect x="([-\\d.]+)" y="([-\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"', s).groups())
    L, T, W, H = (float(v) for v in re.search(r'<rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)" fill="none"', s).groups())
    print(("upper" if y < T + H / 3 else "lower" if y + h > T + 2 * H / 3 else "center"), ("left" if x < L + W / 3 else "right" if x + w > L + 2 * W / 3 else "center"))
    plt.close(fig)`]);
  assert.equal(out, "upper left\nupper right\nupper left\n");
});

test("patch swatches as the patch is when the legend is made: no fill, its edge, a face changed before", () => {
  // (matplotlib 3.11.2: a transparent swatch with a red edge; cyan with a red edge)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
def swatch(fig):
    g = fig._svg().split('class="sb-legend"')[1]
    return re.search(r'width="27.78" height="9.72" fill="([^"]+)"[^>]*? stroke="([^"]+)"', g).groups()
fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, fill=False, facecolor="blue", edgecolor="red", label="R")); ax.legend(); print(swatch(fig))
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="blue", edgecolor="red", label="R")); p.set_facecolor("cyan"); ax.legend(); p.set_facecolor("green"); print(swatch(fig))`]);
  assert.equal(out, "('none', 'red')\n('cyan', 'red')\n");
});

test("loc='best' within a bbox_to_anchor box, counting reference lines and each bar, as matplotlib's", () => {
  // (matplotlib 3.11.2: upper right, lower left, upper right)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
def corner(fig):
    s = fig._svg()
    x, y, w, h = (float(v) for v in re.search(r'class="sb-legend"><rect x="([-\\d.]+)" y="([-\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"', s).groups())
    L, T, W, H = (float(v) for v in re.search(r'<rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)" fill="none"', s).groups())
    return ("upper" if y < T + H / 3 else "lower" if y + h > T + 2 * H / 3 else "center") + " " + ("left" if x < L + W / 3 else "right" if x + w > L + 2 * W / 3 else "center")
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.plot([.2, .4], [.2, .2], label="L"); ax.legend(loc="best", bbox_to_anchor=(.2, .2, .6, .6)); print(corner(fig))
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axhline(.965, label="L"); ax.legend(loc="best"); print(corner(fig))
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.bar([.06, .96], [.29, .025], width=.04, bottom=.7, label="Tall and short bars"); ax.legend(loc="best"); print(corner(fig))`]);
  assert.equal(out, "upper right\nlower left\nupper right\n");
});

test("patch swatches after setters and loc='best' around log bars and polygons, as matplotlib's", () => {
  // (matplotlib 3.11.2: the swatch edge at the alpha of the legend's moment; a black edge for an unfilled patch whose
  // edge is set to None; upper left beside a tall bar on a log axis; upper right beside a polygon at the left)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
def swatch(fig):
    g = fig._svg().split('class="sb-legend"')[1]
    return dict(re.findall(r'([a-z-]+)="([^"]+)"', re.search(r'width="27.78" height="9.72"([^>]*)/>', g).group(1)))
def corner(fig):
    s = fig._svg()
    x, y, w, h = (float(v) for v in re.search(r'class="sb-legend"><rect x="([-\\d.]+)" y="([-\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"', s).groups())
    L, T, W, H = (float(v) for v in re.search(r'<rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)" fill="none"', s).groups())
    return ("upper" if y < T + H / 3 else "lower" if y + h > T + 2 * H / 3 else "center") + " " + ("left" if x < L + W / 3 else "right" if x + w > L + 2 * W / 3 else "center")
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="blue", edgecolor="red", label="R")); p.set_alpha(.25); ax.legend(); p.set_alpha(.75); print(swatch(fig)["stroke"], swatch(fig)["stroke-opacity"])
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, fill=False, edgecolor="red", label="R")); p.set_edgecolor(None); ax.legend(); print(swatch(fig)["stroke"])
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_yscale("log"); ax.set_ylim(1, 100); ax.bar([.96], [99], width=.04, label="L"); ax.legend(loc="best"); print(corner(fig))
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.fill([.65, .65, .99], [.8, .99, .8], label="L"); ax.legend(loc="best"); print(corner(fig))`]);
  assert.equal(out, "red 0.25\nblack\nupper left\nupper right\n");
});

test("patch swatches after a face reset, fill turned on, a width reset and an alpha over an RGBA edge, as matplotlib's", () => {
  // (matplotlib 3.11.2: the default blue face; blue and no edge; a red edge 1 wide; a red edge at the alpha alone)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
def swatch(fig):
    g = fig._svg().split('class="sb-legend"')[1]
    return re.search(r'<rect [^>]*width="27.78" height="9.72"([^>]*)/>', g).group(1)
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="red", label="R")); p.set_facecolor(None); ax.legend(); print(swatch(fig))
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, fill=False, label="R")); p.set_fill(True); ax.legend(); print(swatch(fig))
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, edgecolor="red", linewidth=4, label="R")); p.set_linewidth(None); ax.legend(); print(swatch(fig))
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, edgecolor="#ff000080", label="R")); p.set_alpha(.25); ax.legend(); p.set_alpha(.75); print(swatch(fig))`]);
  assert.equal(out, [
    ' fill="#1f77b4"',
    ' fill="#1f77b4"',
    ' fill="#1f77b4" stroke="red" stroke-width="1.39"',
    ' fill="#1f77b4" fill-opacity="0.25" stroke="#ff0000" stroke-width="1.39" stroke-opacity="0.25"',
  ].join("\n") + "\n");
});

test("patch swatches under an alpha over a shorthand-hex or RGBA-tuple color: the alpha alone, as matplotlib's", () => {
  // (matplotlib 3.11.2: red face and edge at opacity 0.25 for both)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
for c in ("#f008", (1, 0, 0, .5)):
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor=c, edgecolor=c, label="R")); p.set_alpha(.25); ax.legend(); p.set_alpha(.75)
    print(re.search(r'width="27.78" height="9.72"([^>]*)/>', fig._svg().split('class="sb-legend"')[1]).group(1))`]);
  assert.equal(out, ' fill="#f00" fill-opacity="0.25" stroke="#f00" stroke-width="1.39" stroke-opacity="0.25"\n' +
    ' fill="#ff0000" fill-opacity="0.25" stroke="#ff0000" stroke-width="1.39" stroke-opacity="0.25"\n');
});

test("a ('C0', alpha) pair under the patch's alpha drawn from the current color cycle, as matplotlib's", () => {
  // (matplotlib 3.11.2: red swatch and patch under a red cycle)
  const out = run(["-c", `import re
from fractions import Fraction
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["red"])}):
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, color=("C0", Fraction(1, 1)), alpha=.25, label="R")); ax.legend()
    s = fig._svg(); print("#1f77b4" in s, len(re.findall(r'fill="#ff0000"', s)) >= 2)`]);
  assert.equal(out, "False True\n");
});

test("a patch's alpha on its edge too (an RGBA edge's own alpha replaced), and a cycle color kept from when it was set; set_alpha after it was drawn", () => {
  // (matplotlib 3.11.2: the edge at 0.5 on the patch and the swatch; the patch blue after a linewidth change under a red cycle)
  const out = run(["-c", `import re
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="none", edgecolor=("#ff000080", .5), alpha=.5, label="R")); ax.legend(); s = fig._svg()
print(re.findall(r'stroke="(#[0-9a-f]+)" stroke-width="1.39" stroke-opacity="([0-9.]+)"', s))
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, color=("C0", 1.0), alpha=.25, label="R"))
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["red"])}):
    p.set_linewidth(2)
ax.legend(); s = fig._svg(); print("#ff0000" in s)
for a in (None, .5):
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, facecolor="none", edgecolor="red", alpha=.25)); p.set_alpha(a)
    print(re.findall(r'<path [^>]*stroke="red"[^>]*/>', fig._svg())[0].split("stroke-width")[1])`]);
  assert.equal(out, "[('#ff0000', '0.5'), ('#ff0000', '0.5')]\nFalse\n" +
    '="1.39"/>\n="1.39" stroke-opacity="0.5"/>\n');
});

test("a patch's default linewidth is rcParams['patch.linewidth'] when made or reset with set_linewidth(None), drawn at it (#3967)", () => {
  // (matplotlib 3.11.1: 3.5, 3.5, the width kept after the rc_context, the edge drawn at 3.5 points, 4.86 pixels at 100 dpi; 1.0 by default)
  const out = run(["-c", `import re
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
with mpl.rc_context({"patch.linewidth": 3.5}):
    r = Rectangle((0, 0), 1, 1, linewidth=2); r.set_linewidth(None); q = Rectangle((0, 0), 1, 1)
    fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, edgecolor="red"))
print(r.get_linewidth(), q.get_linewidth(), Rectangle((0, 0), 1, 1).get_linewidth())
print(re.findall(r'<path [^>]*stroke="red" stroke-width="([^"]+)"', fig._svg()))`]);
  assert.equal(out, "3.5 3.5 1.0\n['4.86']\n");
});

test("a patch's edge thinner than two decimals is drawn at its width, not as no edge (#3967 review)", () => {
  // (matplotlib 3.11.1: get_linewidth() 0.004 and the edge 0.004 points wide, 0.00556 pixels at 100 dpi, made under the rc setting or reset there)
  const out = run(["-c", `import re
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
with mpl.rc_context({"patch.linewidth": 0.004}):
    fig, ax = plt.subplots(); r = ax.add_patch(Rectangle((0, 0), 1, 1, edgecolor="red"))
    fig2, ax2 = plt.subplots(); q = ax2.add_patch(Rectangle((0, 0), 1, 1, edgecolor="red", linewidth=2)); q.set_linewidth(None)
print(r.get_linewidth(), q.get_linewidth())
for f in (fig, fig2):
    print(re.findall(r'<path [^>]*stroke="red" stroke-width="([^"]+)"', f._svg()))`]);
  assert.equal(out, "0.004 0.004\n['0.00556']\n['0.00556']\n");
});

test("rcParams['patch.facecolor'] the face of a patch made under it, as matplotlib's (#3966)", () => {
  // (matplotlib 3.11.2: (1.0, 0.0, 0.0, 1.0) under 'red'; the face kept from when the patch was made, also drawn;
  // the default C0 as before)
  const out = run(["-c", `import re
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
with mpl.rc_context({"patch.facecolor": "red"}):
    p = Rectangle((0, 0), 1, 1, label="R"); print(p.get_facecolor())
fig, ax = plt.subplots(); ax.add_patch(p); ax.legend(); print(p.get_facecolor())
print(re.search(r'width="27.78" height="9.72"([^>]*)/>', fig._svg().split('class="sb-legend"')[1]).group(1))
print(Rectangle((0, 0), 1, 1).get_facecolor())`]);
  assert.equal(out, "(1.0, 0.0, 0.0, 1.0)\n(1.0, 0.0, 0.0, 1.0)\n" + ' fill="#ff0000"\n' +
    "(0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1)\n");
});

test("patch.facecolor read as matplotlib's: only without a face, again on set_alpha and set_fill, as RGBA kept exactly, 'none' transparent (#6946 review)", () => {
  // (matplotlib 3.11.2, per the review: a translucent cycle's red attached; a face given under an rc color Sagebrush
  // can't read; the current default after set_alpha or set_fill; the patch's alpha replacing the rc color's; 'none'
  // transparent under an alpha; an unattached handle's swatch red; the rc tuple exact on a legend handle)
  const out = run(["-c", `import re, warnings
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
def swatch(fig):
    return re.search(r'width="27.78" height="9.72"([^>]*)/>', fig._svg().split('class="sb-legend"')[1]).group(1)
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=[(1, 0, 0, .25)])}):
    fig, ax = plt.subplots(); print(ax.add_patch(Rectangle((0, 0), 1, 1)).get_facecolor())
for v in ("1, 0, 0", "xkcd:sky blue"):
    with mpl.rc_context({"patch.facecolor": v}):
        print(Rectangle((0, 0), 1, 1, facecolor="red").get_facecolor())
with mpl.rc_context({"patch.facecolor": "1, 0, 0"}):
    print(Rectangle((0, 0), 1, 1).get_facecolor()[:3])
with mpl.rc_context({"patch.facecolor": "red"}):
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1)); q = Rectangle((0, 0), 1, 1, fill=False)
p.set_alpha(.5); q.set_fill(True); print(p.get_facecolor(), p._prim.options["color"], q.get_facecolor())
with mpl.rc_context({"patch.facecolor": (1, 0, 0, .2)}):
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, alpha=.5, label="R")); ax.legend()
print(p.get_facecolor(), swatch(fig))
with mpl.rc_context({"patch.facecolor": "none"}):
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1, alpha=.5, label="R")); ax.legend()
print(p.get_facecolor(), swatch(fig))
with mpl.rc_context({"patch.facecolor": "red"}):
    p = Rectangle((0, 0), 1, 1, label="R")
fig, ax = plt.subplots(); ax.legend(handles=[p]); print(swatch(fig))
with mpl.rc_context({"patch.facecolor": (.1, .2, .3, .32198765)}):
    p = Rectangle((0, 0), 1, 1, label="R")
fig, ax = plt.subplots(); ax.add_patch(p); print(ax.legend().legend_handles[0].get_facecolor())
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    with plt.style.context({"patch.facecolor": "red"}):
        print(Rectangle((0, 0), 1, 1).get_facecolor(), len(w))`]);
  assert.equal(out, [
    "(1.0, 0.0, 0.0, 0.25)",
    "(1.0, 0.0, 0.0, 1.0)",
    "(1.0, 0.0, 0.0, 1.0)",
    "(1.0, 0.0, 0.0)",
    "(0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 0.5) #1f77b4 (0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1)",
    '(1.0, 0.0, 0.0, 0.5)  fill="#ff0000" fill-opacity="0.5"',
    '(0.0, 0.0, 0.0, 0.0)  fill="none" fill-opacity="0.5"',
    ' fill="#ff0000"',
    "(0.1, 0.2, 0.3, 0.32198765)",
    "(1.0, 0.0, 0.0, 1.0) 0",
  ].join("\n") + "\n");
});

test("a patch's C<n> default from the color cycle when it is made or reset, its alpha kept; add_patch keeps it (#6946 review)", () => {
  // (matplotlib 3.11.1: magenta after a reset under a magenta cycle; C1's alpha kept; red under a red cycle (a named
  // cycle entry's alpha a float 1.0, as to_rgba('red') reads it); blue kept when added to axes made under a magenta cycle; the default's legend alpha an int 1)
  const out = run(["-c", `import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
with mpl.rc_context({"patch.facecolor": "red"}):
    p = Rectangle((0, 0), 1, 1)
fig, ax = plt.subplots(); ax.add_patch(p)
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["magenta"])}):
    p.set_facecolor(None); print(p.get_facecolor())
with mpl.rc_context({"patch.facecolor": "C1", "axes.prop_cycle": mpl.cycler(color=["blue", (1, 0, 0, .25)])}):
    print(Rectangle((0, 0), 1, 1).get_facecolor())
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["red"])}):
    print(Rectangle((0, 0), 1, 1).get_facecolor())
p = Rectangle((0, 0), 1, 1)
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["magenta"])}):
    fig, ax = plt.subplots(); print(ax.add_patch(p).get_facecolor())
fig, ax = plt.subplots(); ax.add_patch(Rectangle((0, 0), 1, 1, label="R"))
print(type(ax.legend().legend_handles[0].get_facecolor()[3]).__name__)`]);
  assert.equal(out, [
    "(1.0, 0.0, 1.0, 1.0)",
    "(1.0, 0.0, 0.0, 0.25)",
    "(1.0, 0.0, 0.0, 1.0)",
    "(0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1)",
    "int",
  ].join("\n") + "\n");
});

test("patch.facecolor: a 'none' cycle entry stays transparent; an rc color Sagebrush can't read breaks no setter or legend handle (#6946 review 2)", () => {
  // (matplotlib 3.11.2, per the review: (0, 0, 0, 0) and no swatch fill under a ['none'] cycle; set_alpha and set_fill
  // complete, drawn as their getters say (Sagebrush keeps the default it had: it reads no xkcd colors); a red patch's
  // legend handle red)
  const out = run(["-c", `import re
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
def swatch(fig):
    return re.search(r'width="27.78" height="9.72"([^>]*)/>', fig._svg().split('class="sb-legend"')[1]).group(1)
with mpl.rc_context({"axes.prop_cycle": mpl.cycler(color=["none"])}):
    fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((.25, .25), .5, .5, alpha=.5, label="R")); ax.legend()
print(p.get_facecolor(), p._prim.options["color"], swatch(fig))
fig, ax = plt.subplots(); p = ax.add_patch(Rectangle((0, 0), 1, 1)); q = ax.add_patch(Rectangle((0, 0), 1, 1))
fig2, ax2 = plt.subplots(); ax2.add_patch(Rectangle((0, 0), 1, 1, facecolor="red", label="R"))
with mpl.rc_context({"patch.facecolor": "xkcd:sky blue"}):
    p.set_alpha(.5); q.set_fill(False)
    print(p.get_facecolor()[3], p._prim.options["alpha"], q.get_facecolor()[3], q._prim.options["fill"])
    print(ax2.legend().legend_handles[0].get_facecolor())`]);
  assert.equal(out, '(0.0, 0.0, 0.0, 0.0) none  fill="none" fill-opacity="0.5"\n0.5 0.5 0 False\n(1.0, 0.0, 0.0, 1.0)\n');
});
