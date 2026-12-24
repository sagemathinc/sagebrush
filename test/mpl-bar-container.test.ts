import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// bar(), barh() and hist() return matplotlib's BarContainer of Rectangles (#4029): test/mpl_bar_container_cases.py,
// against what CPython with matplotlib 3.11.1 printed (test/mpl-oracle.json); and what the bars draw once changed.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("bars as matplotlib's: numbers, colors, labels, legends, copies, error bars, removal (test/mpl_bar_container_cases.py)", () => {
  assert.deepEqual(run([TEST + "mpl_bar_container_cases.py"]).split("\n"), oracle["mpl_bar_container_cases.py"].split("\n"));
});

// (the cases of issue #4029 and of the first draft of this, PR #7020)
test("the bars of an introductory plot: iterated, counted, indexed (#4029, #4996, #5916)", () => {
  const out = run(["-c", `
import matplotlib.pyplot as plt
bars = plt.bar(["a", "b"], [3, 5])
print([p.get_height() for p in bars], len(bars), bars[0].get_height())
for p in plt.gca().patches:
    plt.text(p.get_x() + p.get_width() / 2, p.get_height(), str(p.get_height()), ha="center")
n, edges, patches = plt.hist([1, 2, 2, 3, 3, 3], bins=3)
print(len(patches), [float(p.get_height()) for p in patches])
n, edges, sets = plt.hist([[1, 2], [2, 3]], bins=2)
print(sets[0][0].get_height(), sets)
`]);
  assert.deepEqual(out.trim().split("\n"), ["[np.int64(3), np.int64(5)] 2 3", "3 [1.0, 2.0, 3.0]",
    "1.0 <a list of 2 BarContainer objects>"]);
});

test("bars set, hidden, removed, copied or refused: what is drawn and the limits", () => {
  const out = run(["-c", `
import copy, io, re
import matplotlib.pyplot as plt
def drawn(name, f):
    fig, ax = plt.subplots()
    f(ax)
    b = io.StringIO(); fig.savefig(b, format="svg")
    rows = []
    for t in re.findall(r"<rect[^>]*>", b.getvalue()):
        a = dict(re.findall(r'([a-z-]+)="([^"]*)"', t))
        if "fill" in a and "currentColor" not in t:
            rows.append(" ".join(a.get(k, "-") for k in ("height", "fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray")))
    print(name, "|", " / ".join(rows), "|", *[round(float(v), 3) for v in ax.get_xlim() + ax.get_ylim()])
drawn("plain", lambda ax: ax.bar([1, 2], [1, 2], color=["r", "g"]))
drawn("height", lambda ax: ax.bar([1, 2], [1, 2], color=["r", "g"])[1].set_height(1))
def style(ax):
    b = ax.bar([1, 2], [1, 2], color=["r", "g"])
    b[0].set_facecolor("blue"); b[1].set_alpha(0.4); b[1].set_edgecolor("k"); b[1].set_linewidth(3.6)
drawn("style", style)
drawn("removed", lambda ax: ax.bar([1, 2], [1, 2], color=["r", "g"])[0].remove())
drawn("hidden", lambda ax: ax.bar([1, 2], [1, 2], color=["r", "g"])[0].set_visible(False))
drawn("all removed", lambda ax: ax.bar([1, 2], [1, 2]).remove())
def copied(ax):
    c = copy.copy(ax.bar([1, 2], [1, 2], color=["r", "g"])[0]); c.set_height(9); c.set_facecolor("k")
    d = copy.deepcopy(ax.containers[0]); d[1].set_height(9)
drawn("copied", copied)
drawn("outline", lambda ax: ax.bar([1, 2], [1, 2], fill=False, ls="--"))
drawn("NaN", lambda ax: ax.bar([1, 2, 3], [1, float("nan"), 2], color=["r", "g", "b"]))
drawn("widths", lambda ax: ax.barh([1, 2], [2, 1], height=[0.5, 1], color=["r", "g"]))
# (a rejected alpha: hist's bars would stay drawn in matplotlib, which sets it last; refused first here)
def refused(ax):
    for f in (lambda **k: ax.bar([1, 2], [1, 2], **k), lambda **k: ax.barh([1, 2], [1, 2], **k), lambda **k: ax.hist([1, 2], **k)):
        try: f(alpha=2, label="q")
        except ValueError as e: print(e)
    print(len(ax.patches), len(ax.containers), ax.legend().get_texts())
drawn("refused", refused)
`]);
  assert.deepEqual(out.trim().split("\n"), [
    "plain | 207.47 #ff0000 - - - - / 414.95 #008000 - - - - | 0.51 2.49 0.0 2.1",
    "height | 207.47 #ff0000 - - - - / 207.47 #008000 - - - - | 0.51 2.49 0.0 2.1",
    "style | 207.47 blue - - - - / 414.95 #008000 0.4 #000000 5 - | 0.51 2.49 0.0 2.1",
    "removed | 414.95 #008000 - - - - | 0.51 2.49 0.0 2.1",
    "hidden | 414.95 #008000 - - - - | 0.51 2.49 0.0 2.1",
    "all removed |  | 0.51 2.49 -0.1 2.1",
    "copied | 207.47 #ff0000 - - - - / 414.95 #008000 - - - - | 0.51 2.49 0.0 2.1",
    "outline | 207.47 none - black 1.38889 5.14,2.22 / 414.95 none - black 1.38889 5.14,2.22 | 0.51 2.49 0.0 2.1",
    "NaN | 207.47 #ff0000 - - - - / 414.95 #0000ff - - - - | 0.46 3.54 0.0 2.1",
    "widths | 113.17 #ff0000 - - - - / 226.33 #008000 - - - - | 0.0 2.1 0.662 2.587",
    "alpha (2) is outside 0-1 range",
    "alpha (2) is outside 0-1 range",
    "alpha (2) is outside 0-1 range",
    "0 0 []",
    "refused |  | 0.0 1.0 0.0 1.0",
  ]);
});

test("where bars leave matplotlib: a \"none\" among the colors stays no color under alpha (matplotlib draws it black)", () => {
  const out = run(["-c", `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
b = ax.bar([1, 2], [1, 2], color=["r", "none"], alpha=0.5)
print(b[0].get_facecolor(), b[1].get_facecolor())
c = ax.bar([1, 2], [1, 2], color="none", alpha=0.5)  # (matplotlib's own answer for one "none")
print(c[1].get_facecolor())
# (hist too, whose bars matplotlib draws black for one "none" as well)
print(ax.hist([1, 2], bins=1, color="none", alpha=0.5)[2][0].get_facecolor())
print([s[0].get_facecolor() for s in ax.hist([[1, 2], [1]], bins=1, color=["none", "r"], alpha=0.5)[2]])
`]);
  assert.deepEqual(out.trim().split("\n"), ["(1.0, 0.0, 0.0, 0.5) (0.0, 0.0, 0.0, 0.0)", "(0.0, 0.0, 0.0, 0.0)",
    "(0.0, 0.0, 0.0, 0.0)", "[(0.0, 0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.5)]"]);
});
