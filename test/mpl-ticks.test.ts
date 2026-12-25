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
  // Text._get_layout, DejaVu Sans measured; Sagebrush measures as its Agg renderer does, within 0.05 of these)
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
        gap = (7 if m[7] == "a" else 5.4) * 100 / 72  # (matplotlib's ticks and pads: 3.5 + 3.5 and 2 + 3.4 points)
        out.append([m[7], m[3], x - (x0 + w + gap if side == "right" else x0 - gap), y - (y0 + h * (1 - v)), float(m[4]), [float(m[5]), float(m[6])] == [x, y]])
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
      assert.ok(Math.abs(x - dx) <= 0.05 && Math.abs(y - my) <= 0.05, `${k} ${lab}: ${x} ${y}, matplotlib ${dx} ${my}`);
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

// (the review of #4926: which=, the minor labels' room, a turned label's reach below, a colorbar's, longer labels,
// hidden ones, one angle, non-finite ones; the numbers are matplotlib 3.11.1's, at 100 dpi, y down)
const PANELS = `import re, math, matplotlib.pyplot as plt
def panels(fig):
    svg = fig._svg()
    return svg, [[float(v) for v in m.split()] for m in re.findall(r'data-box="([^"]*)"', svg)]
def turned(svg, label):
    # (each drawn label: its rotation, upright 0)
    return [-float(m) if m else 0.0 for m in re.findall(r'<text [^>]*?(?:transform="rotate\\(([-\\d.]+) [^>]*)?>' + re.escape(label) + '</text>', svg)]
`;

test("labelrotation by which=, as matplotlib's: minor turns the minor labels only, both both, major the major ones; host and twin", () => {
  const out = run(["-c", PANELS + `
for twin in (False, True):
    for which in ("minor", "both", "major"):
        fig, ax = plt.subplots()
        t = ax.twinx() if twin else ax
        t.set_yticks([.2], ["MAJ"]); t.set_yticks([.5], ["mn"], minor=True)
        t.tick_params(axis="y", which=which, labelrotation=45)
        svg, _ = panels(fig)
        print(twin, which, turned(svg, "MAJ"), turned(svg, "mn"))
        plt.close(fig)`]);
  const rows = ["minor [0.0] [45.0]", "both [45.0] [45.0]", "major [45.0] [0.0]"];
  assert.equal(out, rows.map((r) => "False " + r).concat(rows.map((r) => "True " + r)).join("\n") + "\n");
});

test("turned labels fit the figure as matplotlib's do: a minor-only one on either side, one turned 270 at the axis's foot, a colorbar's", () => {
  // (matplotlib 3.11.1's turned boxes: 'WIDE' at 45 degrees 36.69 px wide; '123456' at 270 reaching 48.72 px below
  // its tick, its box ending at y=475.92 of 480; a colorbar's '0' at 45 degrees 16.19 px wide, ending at x=350.96 of
  // 400; each wholly inside its canvas)
  const out = run(["-c", PANELS + `
for twin in (False, True):
    fig, ax = plt.subplots()
    t = ax.twinx() if twin else ax
    t.set_yticks([]); t.set_yticks([.5], ["WIDE"], minor=True, rotation=45)
    _, (b, *_) = panels(fig)
    print("wide", twin, round(b[0] - 7.5 - 36.69, 2) >= 0 if not twin else round(b[0] + b[2] + 7.5 + 36.69, 2) <= 640)
    fig, ax = plt.subplots()
    t = ax.twinx() if twin else ax
    t.set_ylim(0, 1); t.set_yticks([0], ["123456"], rotation=270)
    _, (b, *_) = panels(fig)
    print("270", twin, b[1] + b[3] + 48.72 <= 480, b[1] + b[3] > 400)
for rot in (0, 45):
    fig, ax = plt.subplots(figsize=(4, 3))
    cb = fig.colorbar(ax.imshow([[0, 1], [1, 0]], aspect="auto"))
    cb.ax.set_yticks([.5], ["0"], rotation=rot)
    _, (a, b) = panels(fig)
    print("colorbar", rot, b[0] + b[2] + 9.72 + (16.19 if rot else 9.0) <= 400, b[0] if rot == 0 else "")
    plt.close("all")`]);
  assert.equal(out, "wide False True\n270 False True True\nwide True True\n270 True True True\ncolorbar 0 True 313.5\ncolorbar 45 True \n");
});

test("a longer turned label's drawn point is matplotlib's: a twin's 'minimum' and '111.111' at 45 degrees", () => {
  // (matplotlib 3.11.1: the start of the baseline 7.78 px right of the anchor and 50.36 below it for 'minimum', 7.46
  // and 43.20 for '111.111', DejaVu Sans measured)
  const out = run(["-c", PANELS + `
fig, ax = plt.subplots()
t = ax.twinx()
t.set_yticks([.3, .6], ["minimum", "111.111"], rotation=45)
svg, (b, *_) = panels(fig)
for lab, v in (("minimum", .3), ("111.111", .6)):
    m = re.search(r'<text x="([-\\d.]+)" y="([-\\d.]+)" text-anchor="start"[^>]*>' + re.escape(lab) + '<', svg)
    print(lab, round(float(m[1]) - (b[0] + b[2] + 9.72), 1), round(float(m[2]) - (b[1] + b[3] * (1 - v)), 1))`]);
  assert.equal(out, "minimum 7.8 50.4\n111.111 7.5 43.2\n");
});

test("hidden y tick labels take the same room at any rotation; 1e20 is 280, drawn and laid out alike; nan and inf draw nothing", () => {
  // (matplotlib 3.11.1 reports 1e20 as 280 and places both alike; a label turned nan or inf (nan mod 360) it draws
  // nowhere, nor the y label it places from that label's nan box: no nan in the SVG, the frame and x labels as without)
  const out = run(["-c", PANELS + `
def one(**kw):
    fig, ax = plt.subplots()
    ax.set_yticks([.5], [kw.pop("label", "LABEL")]); ax.set_ylabel("why"); ax.tick_params(axis="y", **kw)
    svg, (b, *_) = panels(fig)
    plt.close(fig)
    return re.sub(r"sbclip\\d+", "", svg), b
hid = [one(label="HIDDEN LONG LABEL", labelleft=False, labelrotation=r)[1] for r in (0, 45, 90, 270)]
print(all(h == hid[0] for h in hid))
print(one(labelrotation=1e20) == one(labelrotation=280), one(labelrotation=280)[0] != one(labelrotation=0)[0])
for r in (float("nan"), float("inf")):
    svg, b = one(labelrotation=r)
    print(re.search(r"\\bnan\\b|\\binf\\b", svg) is None, ">LABEL<" not in svg, ">why<" not in svg, all(math.isfinite(v) for v in b), svg.count(">0.0<") == 1)`]);
  assert.equal(out, "True\nTrue True\nTrue True True True True\nTrue True True True True\n");
});

test("labelrotation's modes as matplotlib's: 'default' and 'auto' upright, (mode, angle) turned, another refused", () => {
  const out = run(["-c", PANELS + `
for v in ("default", "auto", ("default", 30), ("auto", 400)):
    fig, ax = plt.subplots()
    ax.set_yticks([.5], ["L"], rotation=45); ax.tick_params(axis="y", labelrotation=v)
    svg, _ = panels(fig)
    print(turned(svg, "L"), [t.get_rotation() for t in ax.get_yticklabels()])
    plt.close(fig)
try:
    plt.gca().tick_params(axis="y", labelrotation="sideways")
except ValueError as e:
    print(e)`]);
  assert.equal(out, "[0.0] [0.0]\n[0.0] [0.0]\n[30.0] [30.0]\n[40.0] [40.0]\n'sideways' is not a valid value for labelrotation. Supported values are 'auto', 'default'\n");
});

test("upright minor y labels take no room, as before rotation counted; turned ones' extra room never leaves the plot under 20 units", () => {
  // (the review of #4926, final round: a long upright minor label on a 3x3-inch figure, the major ticks cleared, left
  // the plot box where it was before (x 8, width 274) and the red line inside the 300 px canvas; turned ones, as long:
  // a minor or a twin's, whose upright room would be none or fit, cut to the plot's 20 units, the box inside the
  // canvas; a major one, whose upright room alone leaves no 20 units (the box beyond the canvas, before rotation
  // counted, as for the upright label here), never further than the upright label's box)
  const out = run(["-c", PANELS + `
L = "Pre-treatment systolic blood pressure (mmHg)"
fig, ax = plt.subplots(figsize=(3, 3))
ax.plot([0, 1], [0, 1], color="red"); ax.set_yticks([]); ax.set_yticks([.5], [L], minor=True)
svg, (b,) = panels(fig)
xs = [float(v) for v in re.search(r'<path d="M([-\\d.]+) [-\\d.]+L([-\\d.]+) [-\\d.]+" fill="none" stroke="red"', svg).groups()]
print(b, 0 <= min(xs) and max(xs) <= 300, ">" + L + "<" in svg)
def box(kind, rot):
    fig, ax = plt.subplots(figsize=(3, 3))
    t = ax.twinx() if kind == "twin" else ax
    t.set_yticks([.1], [L + " and more"], minor=kind == "minor", rotation=rot)
    _, (b, *_) = panels(fig)
    plt.close("all")
    return b
up = box("major", 0)
for rot in (30, 45):
    for kind in ("major", "minor", "twin"):
        b = box(kind, rot)
        if kind == "major":
            print(rot, kind, b[2] == 20 and b[0] <= up[0])
        else:
            print(rot, kind, b[2] >= 20 and b[3] >= 20 and b[0] >= 0 and b[0] + b[2] <= 300 and b[1] + b[3] <= 300)`]);
  assert.equal(out, "[8.0, 12.0, 274.0, 255.69] True True\n" + [30, 45].flatMap((r) => ["major", "minor", "twin"].map((k) => `${r} ${k} True`)).join("\n") + "\n");
});

test("a minor reset (tick_params reset=True) or labelrotation=None draws the minor labels upright again, as matplotlib's", () => {
  const out = run(["-c", PANELS + `
for twin in (False, True):
    for second in ({"reset": True}, {"labelrotation": None}):
        fig, ax = plt.subplots()
        t = ax.twinx() if twin else ax
        t.set_yticks([.2], ["MAJ"]); t.set_yticks([.5], ["mn"], minor=True)
        t.tick_params(axis="y", which="both", labelrotation=45); t.tick_params(axis="y", which="minor", **second)
        svg, _ = panels(fig)
        print(turned(svg, "MAJ"), turned(svg, "mn"))
        plt.close(fig)`]);
  assert.equal(out, "[45.0] [0.0]\n".repeat(4));
});

test("a colorbar's turned label: the bar moved toward matplotlib's place, the label drawn from there, whatever its length", () => {
  // (a 4x3-inch figure: matplotlib 3.11.1 draws every label from x=334.77, its bar at 313.50-325.05, its Axes at
  // 50, 36, 248 x 231; Sagebrush's bar and Axes in those boxes (#5043), a turned label from the bar's edge and pad, as
  // wide as matplotlib's (16.19, 31.74 and 57.20 px at 45 degrees; 13.89 at 90; 14.74, 33.79, 64.97 at -30): the one-
  // and four-character ones inside the 400 px canvas)
  const out = run(["-c", PANELS + `
for lab in ("5", "50.0", "50.00000"):
    for rot in (45, 90, -30):
        fig, ax = plt.subplots(figsize=(4, 3))
        cb = fig.colorbar(ax.imshow([[0, 100], [100, 0]], aspect="auto"))
        cb.ax.set_yticks([50], [lab], rotation=rot)
        svg, (a, b) = panels(fig)
        print(lab, rot, a, b[:3], turned(svg, lab))
        plt.close("all")`]);
  const rows: string[] = [];
  for (const lab of ["5", "50.0", "50.00000"])
    for (const rot of [45, 90, -30]) rows.push(`${lab} ${rot} [50.0, 36.0, 248.0, 231.0] [313.5, 36.0, 11.55] [${((rot % 360) + 360) % 360}.0]`);
  assert.equal(out, rows.join("\n") + "\n");
  const width: Record<string, number[]> = { "5": [16.19, 13.89, 14.74], "50.0": [31.74, 13.89, 33.79] };
  for (const ws of Object.values(width)) for (const w of ws) assert.ok(313.5 + 11.55 + 9.72 + w <= 400);
});

test("a turned left label beside a twin's label too wide for the figure keeps its room: drawn whole on the canvas, as matplotlib's", () => {
  // (the review of #4926, final round: on a 3x3-inch figure, 'L' at 45 degrees on the left and a twin's long upright
  // label on the right; matplotlib 3.11.1 keeps its box, draws 'L' within x=12.30-27.78 (15.48 px wide, ending at its
  // anchor, the tick's end and pad, its drawn point 2.36 left of that) and lets the twin's label overflow the right
  // edge; the upright labels' room alone leaves the plot no 20 units, so nothing is cut, as before rotation counted:
  // the plot keeps its 20 units beyond the left margin, 'L' whole on the 300 px canvas, the twin's label overflowing)
  const out = run(["-c", PANELS + `
fig, ax = plt.subplots(figsize=(3, 3))
ax.plot([0, 1], [0, 1], color="red")
ax.set_yticks([.5], ["L"], rotation=45)
tw = ax.twinx(); tw.set_ylim(0, 1)
tw.set_yticks([.5], ["Milliliters per liter (dilution trial I)"])
svg, (b, *_) = panels(fig)
m = re.search(r'<text x="([-\\d.]+)" y="([-\\d.]+)" text-anchor="end" transform="rotate\\(-45 [-\\d.]+ [-\\d.]+\\)">L</text>', svg)
anchor = float(m[1]) + 2.36
print(turned(svg, "L"), round(anchor - (b[0] - 9.72), 1) + 0.0, 0 <= anchor - 15.48 and anchor <= b[0] <= 300, b[2] >= 20)`]);
  assert.equal(out, "[45.0] 0.0 True True\n");
});


test("a turned left label's extra room gives way before a twin's label that fits upright: the twin's label drawn whole, as matplotlib's", () => {
  // (the review of #4926 at 0593d991: a 6.4x3-inch figure, the last of six subplots in a row, a minor 'Warmup' turned
  // 15 degrees on the left (no majors) and a twin's '987654' on the right; matplotlib 3.11.1 keeps its box, draws
  // '987654' within x=585.72-639.72 (54.00 px wide) of 640 and 'Warmup' within 436.23-497.64 (61.41 px wide, ending at
  // its anchor beside the box); the turned label's room beyond an upright one's (none) is cut so the plot keeps its 20
  // units, the twin's margin, as before rotation counted, untouched: both labels whole on the canvas)
  const out = run(["-c", PANELS + `
fig = plt.figure(figsize=(6.4, 3))
ax = fig.add_subplot(1, 6, 6)
ax.plot([0, 1], [0, 1], color="red"); ax.set_ylim(0, 1)
ax.set_yticks([]); ax.set_yticks([.35], ["Warmup"], minor=True, rotation=15)
tw = ax.twinx(); tw.set_ylim(0, 1); tw.set_yticks([.65], ["987654"])
svg, (b, *_) = panels(fig)
m = re.search(r'<text x="([-\\d.]+)" y="[-\\d.]+" text-anchor="start"[^>]*>987654<', svg)
x = float(m[1])
print(turned(svg, "Warmup"), b[2] >= 20, b[0] + b[2] < x, 0 <= x and x + 54.00 <= 640, 0 <= b[0] - 7.5 - 61.41)`]);
  assert.equal(out, "[15.0] True True True True\n");
});

test("a turned left label's extra room never pushes a twin's label that master draws whole off the canvas", () => {
  // (the review of #4926 at 3db16338: figure B with a seven-character twin label; matplotlib 3.11.1 draws '9876543'
  // 63.00 px wide (from 585.72, past the 640 px edge) and 'Warmup' within 436.23-497.64 at 15 degrees, 445.49-497.64 at
  // 45 (61.41, 52.15 px wide, ending at its anchor beside the box); Sagebrush's master draws it from 571.06, whole on the
  // canvas. The upright labels' room alone leaves the plot no 20 units, so the turned label's extra room may push the
  // plot right only by the room the twin's label leaves on the canvas there: both labels whole on the canvas)
  const out = run(["-c", PANELS + `
for rot, wide in ((15, 61.41), (45, 52.15)):
    fig = plt.figure(figsize=(6.4, 3))
    ax = fig.add_subplot(1, 6, 6)
    ax.plot([0, 1], [0, 1], color="red"); ax.set_ylim(0, 1)
    ax.set_yticks([]); ax.set_yticks([.35], ["Warmup"], minor=True, rotation=rot)
    tw = ax.twinx(); tw.set_ylim(0, 1); tw.set_yticks([.65], ["9876543"])
    svg, (b, *_) = panels(fig)
    m = re.search(r'<text x="([-\\d.]+)" y="[-\\d.]+" text-anchor="start"[^>]*>9876543<', svg)
    x = float(m[1])
    print(turned(svg, "Warmup"), b[2] >= 20, b[0] + b[2] < x, 0 <= x and round(x + 63.00, 2) <= 640, 0 <= b[0] - 7.5 - wide)
    plt.close("all")`]);
  assert.equal(out, "[15.0] True True True True\n[45.0] True True True True\n");
});

test("a turned left label's extra room never moves the plot when the twin's labels already overflow there: the plot in master's place", () => {
  // (the review of #4926 at 3db16338: figure B with 'Warmup phase' turned 15 degrees and a twin's 'Trial III', and with
  // a twin's minor '9999999999' too; matplotlib 3.11.1 draws the line and both labels. The twin's room runs past the
  // 640 px edge in master's place, so the turned label's extra room moves nothing: the plot stays 20 units wide from
  // x=541.33 and the twin's labels start at 571.06 (a minor one at 568.83), as master draws them, the line on the canvas)
  const out = run(["-c", PANELS + `
for minor in (False, True):
    fig = plt.figure(figsize=(6.4, 3))
    ax = fig.add_subplot(1, 6, 6)
    ax.plot([0, 1], [0, 1], color="red"); ax.set_ylim(0, 1)
    ax.set_yticks([]); ax.set_yticks([.35], ["Warmup phase"], minor=True, rotation=15)
    tw = ax.twinx(); tw.set_ylim(0, 1); tw.set_yticks([.65], ["Trial III"])
    if minor:
        tw.set_yticks([.90], ["9999999999"], minor=True)
    svg, (b, *_) = panels(fig)
    xs = re.findall(r'<text x="([-\\d.]+)" y="[-\\d.]+" text-anchor="start"[^>]*>(?:Trial III|9999999999)<', svg)
    print(turned(svg, "Warmup phase"), round(b[0], 2), b[2], b[0] + b[2] <= 640, xs)
    plt.close("all")`]);
  assert.equal(out, "[15.0] 541.33 20.0 True ['571.06']\n[15.0] 541.33 20.0 True ['571.06', '568.83']\n");
});

test("a turned left label beside a twin's label overflowing the figure is moved onto the canvas, no further: drawn whole, as matplotlib's", () => {
  // (the review of #4926 at 72bd390a: on a 3x3-inch figure, a minor '1' turned 90 degrees on the left (no majors) and
  // a twin's label longer than the figure; matplotlib 3.11.1 draws the whole '1' on the canvas. The twin's label
  // overflows in master's place, so the turned label's extra room moves the plot only as far as brings the '1' onto
  // the canvas: its turned box (at most the size, 10.5 px, left of its anchor) within the canvas, the plot whole)
  const out = run(["-c", PANELS + `
for rot in (90, 45, 15):
    fig, ax = plt.subplots(figsize=(3, 3))
    ax.plot([0, 1], [0, 1], color="red"); ax.set_ylim(0, 1)
    ax.set_yticks([]); ax.set_yticks([.35], ["1"], minor=True, rotation=rot)
    tw = ax.twinx(); tw.set_ylim(0, 1); tw.set_yticks([.65], ["Mean temperature during calibration (°C)"])
    svg, (b, *_) = panels(fig)
    m = re.search(r'<text x="([-\\d.]+)" y="[-\\d.]+" text-anchor="end" transform="rotate\\([-\\d.]+ [-\\d.]+ [-\\d.]+\\)">1</text>', svg)
    x = float(m[1])
    print(turned(svg, "1"), x - 10.5 >= 0, x <= b[0], b[2] >= 20 and b[0] + b[2] <= 300, b[0] <= 30)
    plt.close("all")`]);
  assert.equal(out, "[90.0] True True True True\n[45.0] True True True True\n[15.0] True True True True\n");
});

test("a long turned left label beside a twin's label overflowing the figure moves the plot by half the twin's room at most: the plot on the canvas", () => {
  // (the review of #4926 at ec2301ca: on a 3x3-inch figure, a 44-character minor label turned 15 degrees on the left
  // and a twin's label longer than the figure; matplotlib 3.11.1 draws the line on the canvas. In master's place the
  // plot is at x=8 and the twin's label starts at 37.72, 266 units from 6 out on the canvas; bringing the turned label onto the
  // canvas would take more than that, so the plot moves by half of it, 133: the plot from 141, the twin's from 170.72)
  const out = run(["-c", PANELS + `
fig, ax = plt.subplots(figsize=(3, 3), dpi=100)
ax.plot([0, 1], [0, 1], color="red"); ax.set_ylim(0, 1)
ax.set_yticks([]); ax.set_yticks([.35], ["Pre-treatment systolic blood pressure (mmHg)"], minor=True, rotation=15)
tw = ax.twinx(); tw.set_ylim(0, 1); tw.set_yticks([.65], ["Mean temperature during calibration (°C)"])
svg, (b, *_) = panels(fig)
x = float(re.search(r'<text x="([-\\d.]+)" y="[-\\d.]+" text-anchor="start"[^>]*>Mean', svg)[1])
print(turned(svg, "Pre-treatment systolic blood pressure (mmHg)"), round(b[0], 2), b[2], b[0] + b[2] <= 300, x)`]);
  assert.equal(out, "[15.0] 141.0 20.0 True 170.72\n");
});

test("beside a twin's labels that overflow, a turned left label's extra room never moves the twin's labels drawn whole off the canvas", () => {
  // (the review of #4926 at 3810365e: on a 3x3-inch figure, a 44-character minor label turned 15 degrees on the left
  // beside a major one, and a twin's long label and a short '42'; matplotlib 3.11.1 and master draw both digits of
  // '42' on the canvas. The long label overflows, but '42', drawn whole in master's place, bounds the move: it stays
  // whole, its width measured as drawn (DejaVu Sans at the font size the SVG gives it, 18 px at 13.89 px))
  const out = run(["-c", PANELS + `
fig, ax = plt.subplots(figsize=(3, 3), dpi=100)
ax.plot([0, 1], [0, 1], color="red"); ax.set_ylim(0, 1)
ax.set_yticks([.85], ["Baseline pressure (initial)"])
ax.set_yticks([.35], ["Pre-treatment systolic blood pressure (mmHg)"], minor=True, rotation=15)
tw = ax.twinx(); tw.set_ylim(0, 1); tw.set_yticks([.65, .25], ["Mean temperature during calibration (°C)", "42"])
svg, (b, *_) = panels(fig)
from matplotlib.pyplot import _tick_text_extent
i = svg.index(">42<")
x = float(re.findall(r'<text x="([-\\d.]+)"', svg[:i])[-1])
size = float(re.findall(r'font-size="([\\d.]+)"', svg[:i])[-1])
print(turned(svg, "Pre-treatment systolic blood pressure (mmHg)"), round(x + _tick_text_extent("42", size)[0], 2) <= 300, b[2] >= 20 and b[0] + b[2] <= 300)`]);
  assert.equal(out, "[15.0] True True\n");
});
