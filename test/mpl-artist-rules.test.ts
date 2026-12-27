import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// What bars, histograms, texts, titles, subplots, grids and figures return, set or refuse: test/mpl_artist_rules_cases.py
// against what CPython with matplotlib 3.11.1 printed (test/mpl-oracle.json); and what is drawn of them.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("artists, grids and figures as matplotlib's (test/mpl_artist_rules_cases.py)", () => {
  assert.deepEqual(run([TEST + "mpl_artist_rules_cases.py"]).split("\n"), oracle["mpl_artist_rules_cases.py"].split("\n"));
});

test("what is drawn: a text's own keywords, hidden and shown bars, dashed swatches, each title's look, a shared norm", () => {
  const out = run(["-c", `
import io, re
import matplotlib, matplotlib.pyplot as plt
def svg(f):
    plt.close("all"); fig, ax = plt.subplots(); g = f(fig, ax)
    b = io.StringIO(); (g or fig).savefig(b, format="svg"); return b.getvalue()
def tag(s, text):
    return dict(re.findall(r'([a-z-]+)="([^"]*)"', re.search(r"<text[^>]*>" + text + "<", s).group(0)))
s = svg(lambda f, a: a.text(.25, .25, "Hello", fontdict={"fontsize": 8, "color": "red", "rotation": 30}, fontsize=18, color="blue", rotation=60) and None)
t = tag(s, "Hello"); print("text", t["font-size"], t["fill"], re.search(r"rotate\\((-?[0-9]+)", t["transform"]).group(1))
P = "#af13cc"
def show(f, a): a.bar([1], [2], visible=False, color=P)[0].set_visible(True)
def hide(f, a): a.bar([1], [2], visible=False, color=P)
def back(f, a): p = a.bar([1], [2], color=P)[0]; p.set_visible(False); p.remove(); a.add_patch(p)
def hist(f, a): a.hist([1], bins=1, visible=False, color=P)
def turned(f, a): a.bar([1], [2], angle=30, color=P)
print("bars", *[svg(g).count(P) > 0 for g in (show, hide, back, hist, turned)])
def dashed(f, a): a.bar([1], [2], label="A", ls="--", ec="red"); a.legend()
print("dashes", svg(dashed).count("stroke-dasharray"))
def order(f, a): a.bar([1], [2], color="#010203", zorder=3); a.bar([1], [1], color="#040506")
s = svg(order); print("order", s.index("#040506") < s.index("#010203"))
def titles(f, a): a.set_title("middle", alpha=.4); a.set_title("left", loc="left", fontweight="bold")
s = svg(titles)
for n in ("middle", "left"):
    t = tag(s, n); print(n, t.get("font-weight", "normal"), t.get("fill-opacity", t.get("opacity", "1")))
def norms(f, a):
    f, (a, b) = plt.subplots(1, 2); n = matplotlib.colors.Normalize()
    i = a.imshow([[5.]], norm=n, cmap="gray"); b.imshow([[5.]], norm=n, cmap="gray"); f.colorbar(i, ax=a); return f
s = svg(norms); images = re.findall(r'href="(data:image/png[^"]*)"', s); print("norm", sorted(images.count(i) for i in set(images)))
`]);
  assert.deepEqual(out.trim().split("\n"), [
    "text 25 blue -60", "bars True False False False True", "dashes 2", "order True", "middle normal 0.4", "left bold 1", "norm [1, 2]"]);
});

test("bars drawn at the zorder set since, and mapped points keeping their alphas when the norm changes", () => {
  const out = run(["-c", `
import io
import numpy as np
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
R, B = "#ff0000", "#0000ff"
def on_top(f):
    # (the bar drawn last, by the SVG's order and by the PNG's pixel at the middle)
    plt.close("all"); fig, ax = plt.subplots(); f(ax); ax.set_xlim(-1, 1); ax.set_ylim(0, 1); ax.set_axis_off()
    b = io.StringIO(); fig.savefig(b, format="svg"); s = b.getvalue()
    return ("red" if s.rindex(R) > s.rindex(B) else "blue"), middle(fig, .5125, .495)
def middle(fig, x, y):
    b = io.BytesIO(); fig.savefig(b, format="png", dpi=100); b.seek(0); im = plt.imread(b)
    return [round(float(v) * 255) for v in im[int(im.shape[0] * (1 - y)), int(im.shape[1] * x)][:3]]
def one(ax): p = ax.bar([0], 1, color=R)[0]; ax.bar([0], 1, color=B, zorder=2); p.set_zorder(3)
def group(ax):
    c = ax.bar([0, .9], 1, color=R); ax.bar([0, .9], 1, color=B, zorder=2)
    for p in c: p.set_zorder(3)
def hist(ax):
    c = ax.hist([0], bins=[-.5, .5], color=R)[2]; ax.hist([0], bins=[-.5, .5], color=B, zorder=2)
    for p in c: p.set_zorder(5)
def horizontal(ax): p = ax.barh([.5], 1, left=-.5, color=R)[0]; ax.barh([.5], 1, left=-.5, color=B, zorder=2); p.set_zorder(3)
def under(ax): ax.bar([0], 1, color=R); ax.bar([0], 1, color=B)[0].set_zorder(.5)
def lowered(ax): p = ax.bar([0], 1, color=R, zorder=5)[0]; ax.bar([0], 1, color=B, zorder=2); p.set_zorder(None)
for f in (one, group, hist, horizontal, under, lowered): print(f.__name__, *on_top(f))
for alpha in ([0, .5], np.array([0, .5]), .5):
    for c in ([.25, .75], [0, 0]):
        plt.close("all"); fig, ax = plt.subplots(); n = Normalize(0, 1)
        ax.scatter([1, 2], [1, 1], s=900, c=c, cmap="gray", norm=n, alpha=alpha, edgecolors="none")
        ax.set_position([0, 0, 1, 1]); ax.set_xlim(0, 3); ax.set_ylim(0, 2); ax.set_axis_off(); n.vmax = 2
        # (to 2 steps of 255: how a renderer rounds a blend)
        print([round(middle(fig, x / 3, .5)[0] / 4) for x in (1, 2)])
`]);
  // matplotlib 3.11.1 prints the same (Agg)
  assert.deepEqual(out.trim().split("\n"), [
    "one red [255, 0, 0]", "group red [255, 0, 0]", "hist red [255, 0, 0]", "horizontal red [255, 0, 0]", "under red [255, 0, 0]",
    "lowered blue [0, 0, 255]", "[64, 44]", "[64, 32]", "[64, 44]", "[64, 32]", "[36, 44]", "[32, 32]"]);
});
