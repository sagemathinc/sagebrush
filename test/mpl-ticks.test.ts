import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's ticks (test/mpl_ticks_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json):
// minor ticks apart from the major ones, labels following their values, label-count and keyword errors, labels on the
// automatic ticks by position, log-axis fixed ticks, tick_params' axis; and the drawn labels and marks agreeing.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("ticks as matplotlib's: minor ticks, labels by value, errors, labels by position, log formatting (test/mpl_ticks_cases.py)", () => {
  assert.equal(run([TEST + "mpl_ticks_cases.py"]), oracle["mpl_ticks_cases.py"]);
});

test("the drawn tick labels are matplotlib's: minor ticks don't replace the major ones; labels by value, by position, log", () => {
  // (matplotlib 3.11.2's get_xticklabels() for the same programs, drawn: each major tick's, then the minor ones')
  const out = run(["-c", `import re, warnings
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
def show(f):
    fig, ax = plt.subplots(); f(ax)
    print([re.sub("<[^>]+>", "", t).replace("\\u200b", "") for t in re.findall(r'<text[^>]*text-anchor="middle">(.*?)</text>', fig._svg())])
    plt.close(fig)
show(lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], minor=True)))
show(lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], ["a", "b"], minor=True)))
show(lambda ax: (ax.set_xticks([0, 1], labels=["zero", "one"]), ax.set_xticks([0, .5, 1])))
show(lambda ax: ax.set_xticklabels(["first", "second"]))
show(lambda ax: (ax.set_xscale("log"), ax.set_xticks([1, 2, 10, 100]), ax.set_xlim(1, 100)))
show(lambda ax: (ax.set_xscale("log"), ax.set_xticks([2, 3, 4]), ax.set_xlim(1.5, 5)))
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_xticks([.25, .75], minor=True)
s = fig._svg(); print(len(re.findall(r"v2\\.3", s)), len(re.findall(r"v4(?![0-9.])", s)))`]);
  assert.equal(out, [
    "['0.0', '0.2', '0.4', '0.6', '0.8', '1.0']",
    "['0.0', '0.2', '0.4', '0.6', '0.8', '1.0', 'a', 'b']",
    "['zero', '', 'one']",
    "['first', 'second', '', '', '', '']",
    "['100', '', '101', '102']",
    "['2×100', '3×100', '4×100']",
    "2 6", ""].join("\n"));
});

test("drawn as matplotlib's: labels by position on a log axis, a minor tick at a major one outside the view, rotated minor labels", () => {
  // (matplotlib 3.11.2 draws custom1, custom10, custom100 (below and above are outside the view); no minorinside; the
  // minor labels at 45 degrees)
  const out = run(["-c", `import re, warnings
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
fig, ax = plt.subplots(); ax.set_xscale("log"); ax.set_xlim(1, 100); ax.set_xticklabels(["below", "custom1", "custom10", "custom100", "above"])
print([re.sub("<[^>]+>", "", t) for t in re.findall(r'<text[^>]*text-anchor="middle"[^>]*>(.*?)</text>', fig._svg())])
fig, ax = plt.subplots(); ax.set_xticks([1.000004]); ax.set_xticks([0.999996], ["minorinside"], minor=True); ax.set_xlim(0, 1)
print("minorinside" in fig._svg())
fig, ax = plt.subplots(); ax.set_xticks([0, 1], ["a", "b"]); ax.set_xticks([0.25, 0.75], ["c", "d"], minor=True, rotation=45)
print(len(re.findall(r"rotate\\(-45 ", fig._svg())))`]);
  assert.equal(out, "['custom1', 'custom10', 'custom100']\nFalse\n2\n");
});

test("drawn as matplotlib's: labels after a refused label count, rotated y minor labels, a minor tick at a decade outside the view, positional minor labels", () => {
  // (matplotlib 3.11.2: only "one" drawn; both y minor labels at 45 degrees; no neardecade; firstminor, not secondminor)
  const out = run(["-c", `import re, warnings
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
fig, ax = plt.subplots(); ax.set_xticks([0, 1], ["zero", "one"])
try:
    ax.set_xticks([1, 2, 3], ["bad"])
except ValueError:
    pass
print("zero" in fig._svg(), "one" in fig._svg())
fig, ax = plt.subplots(); ax.set_yticks([0, 1]); ax.set_yticks([0.25, 0.75], ["a", "b"], minor=True, rotation=45); print(len(re.findall(r"rotate\\(-45 ", fig._svg())))
fig, ax = plt.subplots(); ax.set_xscale("log"); ax.set_xlim(1.000004, 100); ax.set_xticks([1.000012], ["neardecade"], minor=True); ax.set_xlim(1.000004, 100); print("neardecade" in fig._svg())
fig, ax = plt.subplots(); ax.set_xticks([0, 1]); ax.set_xticklabels(["firstminor", "secondminor"], minor=True); ax.set_xticks([0, 0.5, 1], minor=True); s = fig._svg(); print("firstminor" in s, "secondminor" in s)`]);
  assert.equal(out, "False True\n2\nFalse\nTrue False\n");
});

test("tick_params' which: major labels hidden leave the minor ones drawn, as matplotlib's", () => {
  // (matplotlib 3.11.2: which='major' (the default) hides M0 and M1 only; which='both' hides all four)
  const out = run(["-c", `import matplotlib.pyplot as plt
for which in ("major", None, "both"):
    fig, ax = plt.subplots(); ax.set_yticks([0, 1], ["M0", "M1"]); ax.set_yticks([.25, .75], ["m1", "m2"], minor=True)
    ax.tick_params(axis="y", labelleft=False, **({} if which is None else {"which": which})); s = fig._svg()
    print([w for w in ("M0", "M1", "m1", "m2") if ">%s<" % w in s])`]);
  assert.equal(out, "['m1', 'm2']\n['m1', 'm2']\n[]\n");
});

test("turned y tick labels drawn where matplotlib 3.11.1 puts them, major and minor, on the left and on a twin's right, by each way of asking", () => {
  // (each label's drawn point (the end of its baseline nearer the axis, from which it is drawn) from its anchor (the
  // tick's end and pad), y down, in pixels at 100 dpi: matplotlib 3.11.1's for 'a' (major) and 'c' (minor), from its
  // Text._get_layout, DejaVu Sans measured; Sagebrush estimates the width, within 0.6 of these)
  const want: Record<string, [string, number, number]> = {
    "left 45": ["end", -2.36, 2.19], "left 90": ["end", -3.34, -5.28], "left 330": ["end", -5.28, 8.36], "left 135": ["start", -2.36, 3.45],
    "right 45": ["start", 7.46, 8.55], "right 90": ["end", 10.55, -5.28], "right 330": ["start", 1.67, 3.86], "right 135": ["end", 7.46, -2.92],
  };
  const minor: Record<string, number> = { "left 330": 7.86, "left 135": 2.74, "right 45": 7.84 };
  const out = run(["-c", `import json, re, matplotlib.pyplot as plt
def drawn(rot, side, how):
    fig, ax = plt.subplots()
    t = ax.twinx() if side == "right" else ax
    t.set_ylim(0, 1)
    if how == "set_yticks":
        t.set_yticks([0.25], ["a"], rotation=rot)
    elif how == "tick_params":
        t.set_yticks([0.25], ["a"]); t.tick_params(axis="y", labelrotation=rot)
    else:
        plt.sca(t); plt.yticks([0.25], ["a"], rotation=rot)
    t.set_yticks([0.5], ["c"], minor=True, rotation=rot)
    svg = fig._svg()
    panel = svg[svg.rindex('<g class="sb-panel"'):]
    x0, y0, w, h = map(float, re.search(r'data-box="([^"]*)"', panel).group(1).split())
    out = []
    for m in re.finditer(r'<text x="([-\\d.]+)" y="([-\\d.]+)" text-anchor="(\\w+)" transform="rotate\\(([-\\d.]+) ([-\\d.]+) ([-\\d.]+)\\)">([ac])</text>', panel):
        x, y, v = float(m[1]), float(m[2]), 0.25 if m[7] == "a" else 0.5
        out.append([m[7], m[3], x - (x0 + w + 6 if side == "right" else x0 - 6), y - (y0 + h * (1 - v)), float(m[4]), [float(m[5]), float(m[6])] == [x, y]])
    plt.close(fig)
    return out
res = {}
for side in ("left", "right"):
    for rot, how in ((45, "set_yticks"), (90, "tick_params"), (-30, "yticks"), (135, "set_yticks")):
        res["%s %d" % (side, rot % 360)] = drawn(rot, side, how)
print(json.dumps(res))`]);
  const got = JSON.parse(out);
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const [k, [anchor, dx, dy]] of Object.entries(want)) {
    const rot = Number(k.split(" ")[1]);
    assert.deepEqual(got[k].map((r: any[]) => r[0]), ["a", "c"], k);
    for (const [lab, a, x, y, r, about] of got[k]) {
      const my = lab === "c" && k in minor ? minor[k] : dy;
      assert.equal(a, anchor, `${k} ${lab}`);
      assert.ok(Math.abs(x - dx) <= 1 && Math.abs(y - my) <= 1, `${k} ${lab}: ${x} ${y}, matplotlib ${dx} ${my}`);
      assert.equal(r, -rot, `${k} ${lab}`);
      assert.ok(about, `${k} ${lab}: turned about its drawn point`);
    }
  }
});

test("turned y tick labels take their turned width as room: a long label turned upright needs less, a twin's on the right too", () => {
  const out = run(["-c", `import re, matplotlib.pyplot as plt
def box(rot, twin):
    fig, ax = plt.subplots()
    t = ax.twinx() if twin else ax
    t.set_yticks([0, 1], ["a rather long label", "b"], rotation=rot)
    b = [float(v) for v in re.search(r'data-box="([^"]*)"', fig._svg()).group(1).split()]
    plt.close(fig)
    return b
l0, l90, l45 = box(0, False), box(90, False), box(45, False)
r0, r90 = box(0, True), box(90, True)
print(l90[0] < l45[0] < l0[0], 13.89 + 10 <= l90[0], r90[0] + r90[2] > r0[0] + r0[2], 640 - (r90[0] + r90[2]) >= 13.89 + 10)`]);
  assert.equal(out, "True True True True\n");
});
