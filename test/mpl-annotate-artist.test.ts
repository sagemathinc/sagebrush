import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Annotations drawn as Matplotlib 3.11.1 draws them (CPython 3.14.10, NumPy 2.5.1; its SVG in points, here pixels at
// 100 a inch, 100/72 of them): legend "best" placement around a turned text and an arrow
// (test/mpl_annotate_legend_cases.py); the arrow leaving the text at its measured width; linewidth=None and
// linestyle="None"; Annotation.xy set later; clip_on=True; zorder; a tight export holding the arrow.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "2 30 upper right\n2 0 upper right\n2 60 upper right\n2 90 upper right\n3 True upper left\n3 False upper right\n";
const fig = `import matplotlib.pyplot as plt, re
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
`;

test("legend 'best' avoids an annotation's turned text and its arrow, as Matplotlib's (test/mpl_annotate_legend_cases.py)", () => {
  assert.equal(run([TEST + "mpl_annotate_legend_cases.py"]), expected);
});

test("the arrow leaves the text where its measured width ends: 'WWWWWWWW' and 'iiiiiiii' differ", () => {
  // (Matplotlib: the shafts start at x = 138.697 and 81.823 points)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
for t in ("WWWWWWWW", "iiiiiiii"):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate(t, (.9, .5), xytext=(.1, .5), xycoords="axes fraction", textcoords="axes fraction", arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0))
    d = re.search(r'<path d="M([-0-9.]+) [-0-9.]+Q', f._svg(background=False)).group(1)
    print(round(float(d) * 0.72, 1))`]);
  assert.equal(out, "138.7\n81.8\n");
});

test("arrowprops linewidth=None is a 1 point stroke, linestyle='None' no stroke, as Matplotlib's", () => {
  const out = run(["-c", fig + `for kw in (dict(linewidth=None), dict(linestyle="None")):
    a = ax.annotate("", (.9, .5), xytext=(.1, .5), xycoords="axes fraction", textcoords="axes fraction", arrowprops=dict(arrowstyle="-", color="red", **kw))
    m = re.findall(r'<path d="M[^"]*"([^/]*)/>', f._svg(background=False))[-1]
    print(re.findall(r'stroke="([^"]*)" stroke-width="([^"]*)"', m))
    a.set_visible(False)`]);
  assert.equal(out, "[('red', '1.39')]\n[]\n");
});

test("Annotation.xy set after: the text drawn from the new point (Matplotlib: x = 198 points)", () => {
  const out = run(["-c", fig + `a = ax.annotate("Q", (.25, .5), xycoords="axes fraction", xytext=(0, 0), textcoords="offset points")
a.xy = (.75, .5)
print(a.xy, float(re.search(r'<text x="([0-9.]+)"[^>]*>Q<', f._svg(background=False)).group(1)) * 0.72)`]);
  assert.equal(out, "(0.75, 0.5) 198.0\n");
});

test("clip_on=True clips the annotation's text to the Axes, not its arrow (Matplotlib's arrow ends at 358 points)", () => {
  const out = run(["-c", fig + `ax.annotate("A", (1.1, .5), xycoords="axes fraction", annotation_clip=False, clip_on=True)
ax.annotate("", (1.5, .5), xytext=(.5, .5), xycoords="axes fraction", annotation_clip=False, clip_on=True, arrowprops=dict(arrowstyle="-"))
s = f._svg(background=False)
print(re.search(r'<clipPath id="[^"]*"><rect x="50" y="50" width="300" height="300"/></clipPath><g clip-path="url\\(#[^"]*\\)"><text[^>]*>A<', s) is not None)
print([round(float(v) * 0.72, 3) for v in re.search(r'<path d="M([0-9.]+) [0-9.]+Q[0-9.]+ [0-9.]+ ([0-9.]+) ', s).groups()])`]);
  assert.equal(out, "True\n[146.002, 357.998]\n");
});

test("annotations drawn in zorder order: B (zorder 1) under A (zorder 10)", () => {
  const out = run(["-c", fig + `ax.annotate("A", (.5, .5), zorder=10)
ax.annotate("B", (.5, .5), zorder=1)
s = f._svg(background=False)
print(s.find(">B<") < s.find(">A<"))`]);
  assert.equal(out, "True\n");
});

test("bbox_inches='tight' holds an annotation's arrow reaching far past the figure (Matplotlib: 1231 x 328 pixels)", () => {
  const out = run(["-c", fig + `import io, struct
ax.annotate("A", (4, .5), xytext=(.5, .5), xycoords="axes fraction", textcoords="axes fraction", annotation_clip=False, arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0))
b = io.BytesIO()
f.savefig(b, format="png", bbox_inches="tight", pad_inches=0)
w, h = struct.unpack(">II", b.getvalue()[16:24])
s = io.StringIO()
f.savefig(s, format="svg", bbox_inches="tight", pad_inches=0)
x, _, vw, _ = (float(v) for v in re.search(r'viewBox="([^"]*)"', s.getvalue()).group(1).split())
print(abs(w - 1231) <= 4, abs(h - 328) <= 2, x + vw >= 1250)`]);
  assert.equal(out, "True True True\n");
});

test("round 1 review: tight bounds as Matplotlib measures annotations; turned, escaped-dollar and Greek labels measured; visible, zorder, patch.linewidth, a hidden stroke's head, a live xy", () => {
  // (Matplotlib 3.11.1, tight PNGs with no padding: an empty text's straight arrow, or one clipped to the Axes, adds
  // nothing (342 x 328); a zero-width arrow from 'A' counts to its end (751 x 328), Sagebrush's tick labels a few pixels
  // narrower. Shaft starts: 'WWWWWWWW' turned 90 degrees 69.598 pt, r'\$100\$100' 110.503 pt, eight omegas 120.736
  // pt. A hidden annotation leaves the best legend upper right; a text of zorder 20 over an annotation of 10; a
  // linewidth=None arrow 4 pt under patch.linewidth 4; '-|>' with linewidth 8 and linestyle 'None' its tip at
  // 221.456 pt; a list given as xy read when drawn (230.4 pt); a NaN point draws nothing)
  const out = run(["-c", fig + `import io, struct, matplotlib
def tight(text, xy, **kw):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ap = dict(arrowstyle="-", shrinkA=0, shrinkB=0)
    ap.update(kw.pop("ap", {}))
    ax.annotate(text, xy, xytext=(.5, .5), xycoords="axes fraction", textcoords="axes fraction", annotation_clip=False, arrowprops=ap, **kw)
    b = io.BytesIO()
    f.savefig(b, format="png", bbox_inches="tight", pad_inches=0)
    return struct.unpack(">II", b.getvalue()[16:24])
print([abs(a - b) <= 4 for a, b in zip(tight("", (4, .5)) + tight("A", (4, .5), clip_on=True) + tight("A", (2.4, .5), ap=dict(linewidth=0)), (342, 328) * 2 + (751, 328))])
def start(t, **kw):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate(t, (.9, .5), xytext=(.1, .5), xycoords="axes fraction", textcoords="axes fraction", arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0), **kw)
    return float(re.search(r'<path d="M([-0-9.]+) [-0-9.]+Q', f._svg(background=False)).group(1)) * 0.72
print([abs(start(t, **kw) - want) < 0.15 for t, kw, want in (("WWWWWWWW", dict(rotation=90), 69.598), (r"\\$100\\$100", {}, 110.503), ("\\u03a9" * 8, {}, 120.736))])
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
ax.plot([0, .1], [0, .1], "o", label="Series")
ax.set_xlim(0, 1)
ax.set_ylim(0, 1)
ax.annotate("", (.98, .95), xytext=(.5, .5), xycoords="axes fraction", textcoords="axes fraction", visible=False, arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0))
ax.legend(loc="best")
print(float(re.search(r'<g class="sb-legend"><rect x="([0-9.]+)"', f._svg()).group(1)) > 200)
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
ax.annotate("AAA", (.5, .5), zorder=10)
ax.text(.5, .5, "BBB", zorder=20)
s = f._svg()
print(s.find(">AAA<") < s.find(">BBB<"))
with matplotlib.rc_context({"patch.linewidth": 4}):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("", (.9, .5), xytext=(.1, .5), xycoords="axes fraction", textcoords="axes fraction", arrowprops=dict(arrowstyle="-", linewidth=None))
    print(round(float(re.findall(r'stroke-width="([0-9.]+)"', f._svg(background=False))[-1]) * 0.72, 1))
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
ax.annotate("", (.9, .5), xytext=(.1, .5), xycoords="axes fraction", textcoords="axes fraction", arrowprops=dict(arrowstyle="-|>", linewidth=8, linestyle="None", shrinkA=0, shrinkB=0))
print(round(max(float(v) for v in re.findall(r'L([0-9.]+) [0-9.]+', re.search(r'<path d="(M[^"]*Z)"', f._svg(background=False)).group(1))) * 0.72, 1))
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
a = ax.annotate("Q", (.25, .5), xycoords="axes fraction", xytext=(0, 0), textcoords="offset points", annotation_clip=False)
p = [.75, .5]
a.xy = p
p[0] = .9
print(a.xy is p, round(float(re.search(r'<text x="([0-9.]+)"[^>]*>Q<', f._svg()).group(1)) * 0.72, 1))
a.xy = (float("nan"), .5)
print(">Q<" in f._svg(), 'x="nan"' in f._svg())`]);
  assert.equal(out, "[True, True, True, True, True, True]\n[True, True, True]\nTrue\nTrue\n4.0\n221.5\nTrue 230.4\nFalse False\n");
});

test("final review: an empty text's arrow never counts in a tight box; a NaN point hides only text placed from it; a turned text's box; set_position moves offset text; visible=np.False_", () => {
  // (Matplotlib 3.11.1: an empty annotation's tight box is null, so a short diagonal arrow far away leaves the export
  // at 342 x 328 (Sagebrush's tick labels a few pixels narrower); 'Q' at its own axes-fraction place drawn with a NaN
  // point, without an arrow; a 90-degree boxed label's box upright before its turn (10 x 79.1 pt drawn);
  // set_position((10, 0)) on offset text at x = 60 px; visible=np.False_ leaves the best legend upper right)
  const out = run(["-c", fig + `import io, struct, numpy as np
ax.annotate("", (60.01, .5), xytext=(60, .6), xycoords="axes fraction", textcoords="axes fraction", annotation_clip=False, clip_on=False, arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0))
b = io.BytesIO()
f.savefig(b, format="png", bbox_inches="tight", pad_inches=0)
w, h = struct.unpack(">II", b.getvalue()[16:24])
print(abs(w - 342) <= 4, abs(h - 328) <= 2)
for kw in ({}, dict(arrowprops=dict(arrowstyle="-"))):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("Q", (float("nan"), .5), xytext=(.6, .5), xycoords="axes fraction", textcoords="axes fraction", annotation_clip=False, **kw)
    s = f._svg(background=False)
    print(round(float(re.search(r'<text x="([0-9.]+)"[^>]*>Q<', s).group(1)) * 0.72, 1), len(re.findall(r'<path d="M[^"]*Q', s)))
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
ax.annotate("WWWWWWWW", (.1, .5), xycoords="axes fraction", rotation=90, bbox=dict(boxstyle="square,pad=0", facecolor="red"))
m = re.search(r'<rect x="[^"]*" y="[^"]*" width="([0-9.]+)" height="([0-9.]+)"[^>]*transform="rotate\\(-90 ', f._svg(background=False))
print(round(float(m.group(1)) * .72, 1), round(float(m.group(2)) * .72, 1))
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
a = ax.annotate("Q", (0, 0), xycoords="axes pixels", xytext=(0, 0), textcoords="offset pixels", annotation_clip=False)
a.set_position((10, 0))
print(re.search(r'<text x="([0-9.]+)"[^>]*>Q<', f._svg()).group(1))
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
ax.plot([0, .1], [0, .1], "o", label="Series")
ax.set_xlim(0, 1)
ax.set_ylim(0, 1)
ax.annotate("", (.98, .95), xytext=(.5, .5), xycoords="axes fraction", textcoords="axes fraction", visible=np.bool_(False), arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0))
ax.legend(loc="best")
print(float(re.search(r'<g class="sb-legend"><rect x="([0-9.]+)"', f._svg()).group(1)) > 200)`]);
  assert.equal(out, "True True\n165.6 0\n165.6 0\n79.1 10.0\n60\nTrue\n");
});

test("a turned, boxed label's arrow starts at its turned box, not at the upright rectangle drawn under the turn", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, axes [.125, .125, .75, .75], rotation=90 with bbox and arrowstyle '->':
  // the box ends at x = 109.8 pt and the shaft starts at 112.301 pt, 2.5 pt on; Sagebrush's shrink leaves 2.16 pt.
  // Clipped by the upright rectangle, the shaft started at 139.1 pt, 29.3 pt from the box)
  const out = run(["-c", fig + `f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.125, .125, .75, .75])
ax.annotate("Sales growth", (.9, .5), xytext=(.3, .5), xycoords="axes fraction", ha="center", va="center", rotation=90, bbox=dict(facecolor="red"), arrowprops=dict(arrowstyle="->"))
s = f._svg(background=False)
r = re.search(r'<rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"[^>]*transform="rotate\\(-90 ([0-9.]+) ([0-9.]+)\\)"', s)
x, y, w, h, cx, cy = map(float, r.groups())
right = cx + h / 2
start = float(re.search(r'<path d="M([0-9.]+) [0-9.]+Q', s).group(1))
print(round(right * .72, 1), 1.5 <= (start - right) * .72 <= 3.0)`]);
  assert.equal(out, "109.8 True\n");
});

test("a boxed label turned at 45 and 30 degrees: its arrow starts at the turned box (its four corners), not at the turned text's upright extent", () => {
  // (Matplotlib 3.11.1, item 7's input at 45 degrees: the shaft starts 2.53 pt along it from the box, at (106.17,
  // 154.75) pt; clipped by the turned text's axis-aligned extent it started 26.6 pt away)
  const out = run(["-c", fig + `import math
for rot in (45, 30):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("Sales growth", (.5, .1), xytext=(.3, .5), xycoords="axes fraction", ha="center", va="center", rotation=rot, bbox=dict(facecolor="red"), arrowprops=dict(arrowstyle="->"))
    s = f._svg(background=False)
    r = re.search(r'<rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"[^>]*transform="rotate\\((-?[0-9.]+) ([0-9.]+) ([0-9.]+)\\)"', s)
    x, y, w, h, a, cx, cy = map(float, r.groups())
    sx, sy = map(float, re.search(r'<path d="M([0-9.]+) ([0-9.]+)Q', s).groups())
    t = math.radians(a)
    dx, dy = sx - cx, sy - cy
    ux, uy = cx + math.cos(t) * dx + math.sin(t) * dy, cy - math.sin(t) * dx + math.cos(t) * dy
    gap = math.hypot(max(x - ux, 0, ux - x - w), max(y - uy, 0, uy - y - h)) * .72
    print(rot, 1.0 <= gap <= 4.0)`]);
  assert.equal(out, "45 True\n30 True\n");
});

test("a turned, boxed label aligned off-centre: the box drawn where matplotlib draws it, about the turned text, and the arrow starting outside it", () => {
  // (Matplotlib 3.11.1: the box's centre in points, from its SVG bbox patch: 45 ha=right (74.43, 144.00), 270
  // ha=left va=baseline (105.80, 114.11), 60 va=bottom (100.80, 113.53), 60 ha=left va=top (121.28, 174.47); the
  // shaft starts outside the box, 2.58 pt (45 right) and 1.12 pt (270) from it. Aligned at the anchor before the turn,
  // the box was misplaced and the arrow started 9 pt inside it at 45 and 24 pt away at 270)
  const out = run(["-c", fig + `import math
cases = [((.9, .3), "right", "center", 45, (74.43, 144.00)), ((.5, .1), "left", "baseline", 270, (105.80, 114.11)),
         ((.5, .1), "center", "bottom", 60, (100.80, 113.53)), ((.9, .3), "left", "top", 60, (121.28, 174.47))]
for xy, ha, va, rot, want in cases:
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("Sales growth", xy, xytext=(.3, .5), xycoords="axes fraction", ha=ha, va=va, rotation=rot, bbox=dict(facecolor="red"), arrowprops=dict(arrowstyle="->"))
    s = f._svg(background=False)
    x, y, w, h, a, cx, cy = map(float, re.search(r'<rect x="(-?[0-9.]+)" y="(-?[0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"[^>]*transform="rotate\\((-?[0-9.]+) (-?[0-9.]+) (-?[0-9.]+)\\)"', s).groups())
    sx, sy = map(float, re.search(r'<path d="M(-?[0-9.]+) (-?[0-9.]+)Q', s).groups())
    t = math.radians(a)
    dx, dy = sx - cx, sy - cy
    ux, uy = cx + math.cos(t) * dx + math.sin(t) * dy, cy - math.sin(t) * dx + math.cos(t) * dy
    gap = math.hypot(max(x - ux, 0, ux - x - w), max(y - uy, 0, uy - y - h)) * .72
    centre = ((x + w / 2) * .72, (y + h / 2) * .72)
    print(rot, ha, va, 0.3 <= gap <= 4.0, abs(centre[0] - want[0]) <= 0.5 and abs(centre[1] - want[1]) <= 0.5)`]);
  assert.equal(out, "45 right center True True\n270 left baseline True True\n60 center bottom True True\n60 left top True True\n");
});

test("a turned, boxed label aligned off-centre: its lettering drawn inside its box, where matplotlib draws it (PNG)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, the box's edge off so dark pixels are the lettering: rows and columns of
  // the lettering 45 ha=right (167-233, 68-136), 270 ha=left va=baseline (113-201, 140-154), 60 va=bottom (118-196,
  // 113-164); drawn about the anchor, the lettering left its box (rows 199-264 at 45))
  const out = run(["-c", fig + `import io
import numpy as np
cases = [((.9, .3), "right", "center", 45, (167, 233, 68, 136)), ((.5, .1), "left", "baseline", 270, (113, 201, 140, 154)),
         ((.5, .1), "center", "bottom", 60, (118, 196, 113, 164))]
for xy, ha, va, rot, want in cases:
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("Sales growth", xy, xytext=(.3, .5), xycoords="axes fraction", ha=ha, va=va, rotation=rot, bbox=dict(facecolor="red", edgecolor="none"))
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    im = plt.imread(b)[..., :3]
    dark = im.sum(axis=2) < 0.9
    dark[:, :55] = False
    dark[:, 345:] = False
    dark[:55, :] = False
    dark[345:, :] = False
    r, c = np.nonzero(dark)
    got = (int(r.min()), int(r.max()), int(c.min()), int(c.max()))
    print(rot, ha, va, all(abs(g - w) <= 2 for g, w in zip(got, want)))`]);
  assert.equal(out, "45 right center True\n270 left baseline True\n60 center bottom True\n");
});

test("a turned, boxed MULTILINE label keeps its lines' alignment (each line placed by ha), the block about its box's center (PNG)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, edge off: the lettering's rows and columns, then each line's span along
  // the text: 90 default and ha=left both lines from row 203 up ("Q1" rows 186-203), 90 ha=right both from row 115 down
  // ("Q1" rows 115-133), 10 ha=left "Q1" columns 204-223 under "Sales growth" 201-289, 10 ha=right rows 158-188,
  // columns 106-197; a block drawn centered put "Q1" at the middle of the first line, about 35 px off)
  const out = run(["-c", fig + `import io
import numpy as np
cases = [({}, 90, (115, 203, 201, 230), [(115, 203), (186, 203)]), ({"ha": "left"}, 90, (115, 203, 201, 230), [(115, 203), (186, 203)]),
         ({"ha": "right"}, 90, (115, 203, 167, 197), [(115, 203), (115, 133)]), ({"ha": "left"}, 10, (158, 200, 201, 289), [(201, 289), (204, 223)]),
         ({"ha": "right"}, 10, (158, 188, 106, 197), None)]
for kw, rot, want, lines in cases:
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("Sales growth\\nQ1", (.5, .5), xycoords="axes fraction", rotation=rot, bbox=dict(facecolor="red", edgecolor="none"), **kw)
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    im = plt.imread(b)[..., :3]
    dark = im.sum(axis=2) < 0.9
    dark[:, :55] = False
    dark[:, 345:] = False
    dark[:55, :] = False
    dark[345:, :] = False
    r, c = np.nonzero(dark)
    got = (int(r.min()), int(r.max()), int(c.min()), int(c.max()))
    ok = all(abs(g - w) <= 2 for g, w in zip(got, want))
    if lines:
        along, other = (c, r) if rot == 90 else (r, c)
        vals = np.unique(along)
        cut = vals[np.nonzero(np.diff(vals) > 2)[0][0]]
        spans = [(other[along <= cut].min(), other[along <= cut].max()), (other[along > cut].min(), other[along > cut].max())]
        ok = ok and all(abs(int(g) - w) <= 2 for s, t in zip(spans, lines) for g, w in zip(s, t))
    print(kw.get("ha", "default"), rot, ok)`]);
  assert.equal(out, "default 90 True\nleft 90 True\nright 90 True\nleft 10 True\nright 10 True\n");
});

test("multialignment (ma) places each line of a multiline label within its block, ha placing the block: upright, at 10 and 90 degrees (PNG)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, the box's edge off: the lettering's rows and columns, and each line's span
  // along the text where its lines separate; multialignment was ignored, each line placed by ha (#13452))
  const cases = [[0, {"multialignment": "center"}, [172, 201, 201, 289], [[201, 289], [236, 253]]], [0, {"multialignment": "right"}, [172, 201, 201, 289], [[201, 289], [271, 289]]], [0, {"ha": "left", "multialignment": "right"}, [172, 201, 201, 289], [[201, 289], [271, 289]]], [0, {"ha": "right", "multialignment": "left"}, [172, 201, 110, 198], [[110, 198], [110, 127]]], [0, {"ma": "center"}, [172, 201, 201, 289], [[201, 289], [236, 253]]], [10, {"multialignment": "center"}, [158, 194, 201, 289], null], [10, {"multialignment": "right"}, [158, 188, 201, 292], null], [10, {"ha": "left", "multialignment": "right"}, [158, 188, 201, 292], null], [10, {"ha": "right", "multialignment": "left"}, [158, 200, 106, 194], [[106, 194], [109, 128]]], [10, {"ma": "center"}, [158, 194, 201, 289], null], [90, {"multialignment": "center"}, [115, 203, 201, 230], [[115, 203], [150, 168]]], [90, {"multialignment": "right"}, [115, 203, 201, 230], [[115, 203], [115, 133]]], [90, {"ha": "left", "multialignment": "right"}, [115, 203, 201, 230], [[115, 203], [115, 133]]], [90, {"ha": "right", "multialignment": "left"}, [115, 203, 167, 197], [[115, 203], [186, 203]]], [90, {"ma": "center"}, [115, 203, 201, 230], [[115, 203], [150, 168]]]];
  const out = run(["-c", fig + `import io, json
import numpy as np
for rot, kw, want, lines in json.loads(${JSON.stringify(JSON.stringify(cases))}):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.annotate("Sales growth\\nQ1", (.5, .5), xycoords="axes fraction", rotation=rot, bbox=dict(facecolor="red", edgecolor="none"), **kw)
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    plt.close(f)
    b.seek(0)
    dark = plt.imread(b)[..., :3].sum(axis=2) < 0.9
    dark[:, :55] = False
    dark[:, 345:] = False
    dark[:55, :] = False
    dark[345:, :] = False
    r, c = np.nonzero(dark)
    got = (int(r.min()), int(r.max()), int(c.min()), int(c.max()))
    ok = all(abs(g - w) <= 2 for g, w in zip(got, want))
    if lines:
        along, other = (c, r) if rot == 90 else (r, c)
        vals = np.unique(along)
        cut = vals[np.nonzero(np.diff(vals) > 2)[0][0]]
        spans = [(other[along <= cut].min(), other[along <= cut].max()), (other[along > cut].min(), other[along > cut].max())]
        ok = ok and all(abs(int(g) - w) <= 2 for s, t in zip(spans, lines) for g, w in zip(s, t))
    if not ok:
        print(rot, kw, got)`]);
  assert.equal(out, "");
});

test("a turned label without a box, annotate's and ax.text's: turned, then its turned box aligned by ha and va, as matplotlib's default rotation_mode (PNG)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi: the lettering's rows and columns at 45, 90, 135 and 200 degrees,
  // right/top, left/bottom and center/center, one line and two; drawn aligned and then turned about the anchor (as
  // rotation_mode="anchor"), 135 and 200 degrees were up to 88 px off (#13452 item 2))
  const cases = [["annot", 45, "right", "top", "Sales growth", [204, 269, 129, 195]], ["text", 45, "right", "top", "Sales growth", [204, 269, 129, 195]], ["annot", 45, "right", "top", "Sales growth\nQ1", [205, 270, 116, 193]], ["text", 45, "right", "top", "Sales growth\nQ1", [205, 270, 116, 193]], ["annot", 45, "left", "bottom", "Sales growth", [130, 195, 203, 270]], ["text", 45, "left", "bottom", "Sales growth", [130, 195, 203, 270]], ["annot", 45, "left", "bottom", "Sales growth\nQ1", [117, 193, 204, 270]], ["text", 45, "left", "bottom", "Sales growth\nQ1", [117, 193, 204, 270]], ["annot", 45, "center", "center", "Sales growth", [167, 232, 166, 232]], ["text", 45, "center", "center", "Sales growth", [167, 232, 166, 232]], ["annot", 45, "center", "center", "Sales growth\nQ1", [161, 226, 160, 226]], ["text", 45, "center", "center", "Sales growth\nQ1", [161, 226, 160, 226]], ["annot", 90, "right", "top", "Sales growth", [202, 289, 186, 198]], ["text", 90, "right", "top", "Sales growth", [202, 289, 186, 198]], ["annot", 90, "right", "top", "Sales growth\nQ1", [202, 289, 168, 196]], ["text", 90, "right", "top", "Sales growth\nQ1", [202, 289, 168, 196]], ["annot", 90, "left", "bottom", "Sales growth", [111, 198, 200, 213]], ["text", 90, "left", "bottom", "Sales growth", [111, 198, 200, 213]], ["annot", 90, "left", "bottom", "Sales growth\nQ1", [111, 198, 202, 230]], ["text", 90, "left", "bottom", "Sales growth\nQ1", [111, 198, 202, 230]], ["annot", 90, "center", "center", "Sales growth", [156, 243, 193, 206]], ["text", 90, "center", "center", "Sales growth", [156, 243, 193, 206]], ["annot", 90, "center", "center", "Sales growth\nQ1", [156, 243, 185, 213]], ["text", 90, "center", "center", "Sales growth\nQ1", [156, 243, 185, 213]], ["annot", 135, "right", "top", "Sales growth", [204, 270, 130, 195]], ["text", 135, "right", "top", "Sales growth", [204, 270, 130, 195]], ["annot", 135, "right", "top", "Sales growth\nQ1", [206, 283, 117, 182]], ["text", 135, "right", "top", "Sales growth\nQ1", [206, 283, 117, 182]], ["annot", 135, "left", "bottom", "Sales growth", [130, 196, 204, 269]], ["text", 135, "left", "bottom", "Sales growth", [130, 196, 204, 269]], ["annot", 135, "left", "bottom", "Sales growth\nQ1", [129, 195, 205, 281]], ["text", 135, "left", "bottom", "Sales growth\nQ1", [129, 195, 205, 281]], ["annot", 135, "center", "center", "Sales growth", [167, 233, 167, 232]], ["text", 135, "center", "center", "Sales growth", [167, 233, 167, 232]], ["annot", 135, "center", "center", "Sales growth\nQ1", [173, 239, 161, 226]], ["text", 135, "center", "center", "Sales growth\nQ1", [173, 239, 161, 226]], ["annot", 200, "right", "top", "Sales growth", [205, 241, 113, 197]], ["text", 200, "right", "top", "Sales growth", [205, 241, 113, 197]], ["annot", 200, "right", "top", "Sales growth\nQ1", [221, 258, 108, 196]], ["text", 200, "right", "top", "Sales growth\nQ1", [221, 258, 108, 196]], ["annot", 200, "left", "bottom", "Sales growth", [160, 196, 203, 287]], ["text", 200, "left", "bottom", "Sales growth", [160, 196, 203, 287]], ["annot", 200, "left", "bottom", "Sales growth\nQ1", [143, 195, 209, 293]], ["text", 200, "left", "bottom", "Sales growth\nQ1", [143, 195, 209, 293]], ["annot", 200, "center", "center", "Sales growth", [182, 219, 158, 242]], ["text", 200, "center", "center", "Sales growth", [182, 219, 158, 242]], ["annot", 200, "center", "center", "Sales growth\nQ1", [186, 226, 161, 245]], ["text", 200, "center", "center", "Sales growth\nQ1", [186, 226, 161, 245]]];
  const out = run(["-c", fig + `import io, json
import numpy as np
for kind, rot, ha, va, s, want in json.loads(${JSON.stringify(JSON.stringify(cases))}):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    if kind == "annot":
        ax.annotate(s, (.5, .5), xycoords="axes fraction", rotation=rot, ha=ha, va=va)
    else:
        ax.text(.5, .5, s, transform=ax.transAxes, rotation=rot, ha=ha, va=va)
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    plt.close(f)
    b.seek(0)
    dark = plt.imread(b)[..., :3].sum(axis=2) < 0.9
    dark[:, :55] = False
    dark[:, 345:] = False
    dark[:55, :] = False
    dark[345:, :] = False
    r, c = np.nonzero(dark)
    got = (int(r.min()), int(r.max()), int(c.min()), int(c.max()))
    if not all(abs(g - w) <= 2 for g, w in zip(got, want)):
        print(kind, rot, ha, va, repr(s), got)`]);
  assert.equal(out, "");
});

test("multialignment and turned text, Codex's cases on #13470: mathtext measured as its symbols, spaces at a line's ends, ma over multialignment, rotation_mode='anchor' kept (PNG)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, axes off: the lettering's rows and columns, and each line's columns for
  // the upright multiline ones. Before: $\alpha$ measured as "alpha" (30 px off), "Q1    " right-aligned past its
  // spaces, multialignment winning over ma, and an annotation clipped or boxed in rotation_mode="anchor" turned as
  // the default mode)
  const cases = [["text", "$\\alpha$\n$\\beta$", {"ma": "right"}, 0, [175, 201, 201, 208, [[201, 208], [201, 208]]]], ["text", "$\\alpha+\\beta$", {"rotation": 90, "va": "top"}, 90, [202, 234, 200, 211]], ["text", "Q1    \nQ2    ", {"ma": "right"}, 0, [174, 201, 201, 217, [[201, 216], [201, 217]]]], ["text", "  Q1\nSales growth", {"ma": "left", "ha": "right"}, 0, [173, 202, 110, 197, [[118, 135], [110, 197]]]], ["text", "Sales growth\nQ1", {"ma": "left", "multialignment": "right"}, 0, [173, 201, 201, 288, [[201, 288], [201, 217]]]], ["annot", "Sales growth\nQ1", {"ma": "left", "multialignment": "right"}, 0, [173, 201, 201, 288, [[201, 288], [201, 217]]]], ["annot", "Sales growth", {"rotation": 135, "rotation_mode": "anchor", "ha": "right", "va": "top", "clip_on": true}, 135, [194, 260, 204, 269]], ["annot", "Sales growth", {"rotation": 135, "rotation_mode": "anchor", "ha": "right", "va": "top", "bbox": {"facecolor": "none", "edgecolor": "none"}}, 135, [194, 260, 204, 269]]];
  const out = run(["-c", fig + `import io, json
import numpy as np
for kind, s, kw, rot, want in json.loads(${JSON.stringify(JSON.stringify(cases))}):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.axis("off")
    if kind == "text":
        ax.text(.5, .5, s, **kw)
    else:
        ax.annotate(s, (.5, .5), **kw)
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    plt.close(f)
    b.seek(0)
    dark = plt.imread(b)[..., :3].sum(axis=2) < 0.9
    r, c = np.nonzero(dark)
    got = [int(r.min()), int(r.max()), int(c.min()), int(c.max())]
    ok = all(abs(g - w) <= 3 for g, w in zip(got, want[:4]))
    if len(want) > 4:
        vals = np.unique(r)
        cut = vals[np.nonzero(np.diff(vals) > 2)[0][0]]
        spans = [(c[r <= cut].min(), c[r <= cut].max()), (c[r > cut].min(), c[r > cut].max())]
        ok = ok and all(abs(int(g) - w) <= 2 for s2, t in zip(spans, want[4]) for g, w in zip(s2, t))
    if not ok:
        print(kind, repr(s), kw, got)`]);
  assert.equal(out, "");
});

test("Codex's second round on #13470: rotation_mode='anchor' with a box and an arrow, mathtext minus and exponents, runs of spaces (PNG)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, axes off. An anchor-mode label's red box at rows 183-270, columns 193-280,
  // and its arrow ending at column 197 beside lettering from 204 (the box and arrow were placed as the default mode's,
  // 73 and 80 px off); "$R-C-T$" and "$10^{-10}$" under ma="right" (a minus measured as a hyphen, an exponent at full
  // size); "Q1     Q2" with its five spaces kept (an SVG text collapses them). Lines within 2 px, the drawn "$R-C-T$" (a
  // little wider than matplotlib's) within 6)
  const cases = [["2a", "Net income\n$R-C-T$", {"ma": "right"}, [173, 198, 202, 279, [[202, 279], [220, 277]]]], ["2b", "Threshold\n$10^{-10}$", {"ma": "right"}, [170, 199, 200, 268, [[200, 268], [234, 268]]]], ["3", "Quarterly sales\nQ1     Q2", {"ma": "right"}, [174, 201, 201, 305, [[201, 305], [248, 304]]]]];
  const out = run(["-c", fig + `import io, json
import numpy as np
def png(f):
    fig = plt.figure(figsize=(4, 4), dpi=100)
    ax = fig.add_axes([.125, .125, .75, .75])
    ax.axis("off")
    f(ax)
    b = io.BytesIO()
    fig.savefig(b, format="png", dpi=100)
    plt.close(fig)
    b.seek(0)
    return plt.imread(b)[..., :3]
im = png(lambda ax: ax.annotate("Sales growth", (.5, .5), rotation=135, rotation_mode="anchor", ha="right", va="top", color="white", bbox=dict(facecolor="red", edgecolor="none")))
r, c = np.nonzero((im[..., 0] > 0.8) & (im[..., 1] < 0.3) & (im[..., 2] < 0.3))
box = [int(r.min()), int(r.max()), int(c.min()), int(c.max())]
print("box", all(abs(g - w) <= 2 for g, w in zip(box, [183, 270, 193, 280])))
im = png(lambda ax: ax.annotate("Sales growth", (.1, .5), xytext=(.5, .5), rotation=135, rotation_mode="anchor", ha="right", va="top", arrowprops=dict(arrowstyle="-", color="blue", shrinkA=0, shrinkB=0, lw=2)))
blue = (im[..., 2] > 0.7) & (im[..., 0] < 0.3)
r, c = np.nonzero(blue)
d = (im.sum(axis=2) < 0.9) & ~blue
r2, c2 = np.nonzero(d)
print("arrow", abs(int(c.max()) - 197) <= 2 and abs(int(c2.min()) - 204) <= 2)
for name, s, kw, want in json.loads(${JSON.stringify(JSON.stringify(cases))}):
    im = png(lambda ax: ax.text(.5, .5, s, **kw))
    dark = im.sum(axis=2) < 0.9
    r, c = np.nonzero(dark)
    vals = np.unique(r)
    cut = vals[np.nonzero(np.diff(vals) > 2)[0][0]]
    spans = [(int(c[r <= cut].min()), int(c[r <= cut].max())), (int(c[r > cut].min()), int(c[r > cut].max()))]
    tol = 6 if name == "2a" else 3
    print(name, all(abs(g - w) <= tol for s2, t in zip(spans, want[4]) for g, w in zip(s2, t)), spans)`]);
  assert.match(out, /^box True\narrow True\n2a True .*\n2b True .*\n3 True .*\n$/);
});

test("text rotation as matplotlib's Text.set_rotation reads it: 'vertical', 'horizontal', numbers mod 360, None; numeric strings and other names refused; ma checked (issue #13476)", () => {
  // (Matplotlib 3.11.1's output: ax.text and annotate with rotation 'vertical'/'horizontal' drawn, '90' and 'sideways'
  // refused with its message, an invalid ma refused; the same names through plt.text, ylabel, xticks, set_xticklabels
  // and tick_params, and -30 and 450 as numbers)
  const a = run(["-c", "import matplotlib; matplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt, io\ndef t(name, f):\n    try: print(name, f())\n    except Exception as e: print(name, \"!!\", type(e).__name__, str(e)[:110])\ndef save(fig):\n    b = io.BytesIO(); fig.savefig(b, format=\"png\"); return \"saved\"\nfor rot in (\"vertical\", \"horizontal\", \"90\", \"sideways\", None):\n    fig, ax = plt.subplots()\n    t(\"text rot=%r\" % (rot,), lambda: (ax.text(0.5, 0.5, \"x\", rotation=rot), save(fig))[1])\n    fig, ax = plt.subplots()\n    t(\"annotate rot=%r\" % (rot,), lambda: (ax.annotate(\"x\", (0.5, 0.5), rotation=rot), save(fig))[1])\nfor ma in (\"top\", \"middle\"):\n    fig, ax = plt.subplots()\n    t(\"text ma=%s\" % ma, lambda: (ax.text(0, 0, \"a\\nb\", ma=ma), save(fig))[1])\n    t(\"annotate ma=%s\" % ma, lambda: (ax.annotate(\"a\\nb\", (0, 0), ma=ma), save(fig))[1])\n"]);
  assert.equal(a, "text rot='vertical' saved\nannotate rot='vertical' saved\ntext rot='horizontal' saved\nannotate rot='horizontal' saved\ntext rot='90' !! ValueError rotation must be 'vertical', 'horizontal' or a number, not 90\nannotate rot='90' !! ValueError rotation must be 'vertical', 'horizontal' or a number, not 90\ntext rot='sideways' !! ValueError rotation must be 'vertical', 'horizontal' or a number, not sideways\nannotate rot='sideways' !! ValueError rotation must be 'vertical', 'horizontal' or a number, not sideways\ntext rot=None saved\nannotate rot=None saved\ntext ma=top !! ValueError 'top' is not a valid value for align. Supported values are 'center', 'right', 'left'\nannotate ma=top !! ValueError 'top' is not a valid value for align. Supported values are 'center', 'right', 'left'\ntext ma=middle !! ValueError 'middle' is not a valid value for align. Supported values are 'center', 'right', 'left'\nannotate ma=middle !! ValueError 'middle' is not a valid value for align. Supported values are 'center', 'right', 'left'\n");
  const b = run(["-c", "import matplotlib; matplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt, io\ndef t(name, f):\n    try:\n        f(); b = io.BytesIO(); plt.gcf().savefig(b, format=\"png\"); print(name, \"saved\")\n    except Exception as e: print(name, \"!!\", type(e).__name__, str(e)[:100])\nfor rot in (\"vertical\", \"horizontal\", -30, 450):\n    plt.figure(); t(\"plt.text %r\" % (rot,), lambda: plt.text(0.5, 0.5, \"x\", rotation=rot))\n    plt.figure(); t(\"ylabel %r\" % (rot,), lambda: plt.ylabel(\"y\", rotation=rot))\n    plt.figure(); t(\"xticks %r\" % (rot,), lambda: (plt.plot([1, 2]), plt.xticks(rotation=rot)))\n    plt.figure(); t(\"set_xticklabels %r\" % (rot,), lambda: (plt.plot([1, 2]), plt.gca().set_xticks([1, 2]), plt.gca().set_xticklabels([\"a\", \"b\"], rotation=rot)))\n    plt.figure(); t(\"tick_params %r\" % (rot,), lambda: (plt.plot([1, 2]), plt.gca().tick_params(axis=\"x\", labelrotation=rot)))\n    plt.close(\"all\")\n"]);
  assert.equal(b, "plt.text 'vertical' saved\nylabel 'vertical' saved\nxticks 'vertical' saved\nset_xticklabels 'vertical' saved\ntick_params 'vertical' !! ValueError 'vertical' is not a valid value for labelrotation. Supported values are 'auto', 'default'\nplt.text 'horizontal' saved\nylabel 'horizontal' saved\nxticks 'horizontal' saved\nset_xticklabels 'horizontal' saved\ntick_params 'horizontal' !! ValueError 'horizontal' is not a valid value for labelrotation. Supported values are 'auto', 'default'\nplt.text -30 saved\nylabel -30 saved\nxticks -30 saved\nset_xticklabels -30 saved\ntick_params -30 saved\nplt.text 450 saved\nylabel 450 saved\nxticks 450 saved\nset_xticklabels 450 saved\ntick_params 450 saved\n");
});

test("text multialignment and rotation edge cases as matplotlib's (Codex on #16294): ma= checked by membership when given (None refused), multialignment= checked only when drawn, NumPy bools refused, a NaN rotation failing a PNG only", () => {
  // (Matplotlib 3.11.1's output: an unknown multialignment= draws with its UnboundLocalError, PNG and SVG; an infinite
  // or NaN rotation fails a PNG ("cannot convert float NaN to integer") and saves an SVG; ma=None refused, a UserString
  // or 0-d array 'right' taken; np.bool_ refused, True taken)
  const out = run(["-c", "import matplotlib; matplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt, io, collections\nimport numpy as np\ndef t(name, make, fmt=\"png\"):\n    try:\n        fig, ax = plt.subplots(); make(ax)\n    except Exception as e:\n        print(name, \"make !!\", type(e).__name__, str(e)[:100]); plt.close(\"all\"); return\n    try:\n        b = io.BytesIO(); fig.savefig(b, format=fmt); print(name, fmt, \"saved\")\n    except Exception as e:\n        print(name, fmt, \"save !!\", type(e).__name__, str(e)[:100])\n    plt.close(\"all\")\nfor fmt in (\"png\", \"svg\"):\n    t(\"multialignment=top multiline\", lambda ax: ax.text(0, 0, \"a\\nb\", multialignment=\"top\"), fmt)\n    t(\"multialignment=top oneline\", lambda ax: ax.text(0, 0, \"a\", multialignment=\"top\"), fmt)\n    t(\"annotate multialignment=top\", lambda ax: ax.annotate(\"a\\nb\", (0, 0), multialignment=\"top\"), fmt)\n    t(\"rotation inf\", lambda ax: ax.text(0, 0, \"a\", rotation=float(\"inf\")), fmt)\n    t(\"rotation -inf\", lambda ax: ax.text(0, 0, \"a\", rotation=float(\"-inf\")), fmt)\n    t(\"rotation nan\", lambda ax: ax.text(0, 0, \"a\", rotation=float(\"nan\")), fmt)\nt(\"ma=None\", lambda ax: ax.text(0, 0, \"a\", ma=None))\nt(\"multialignment=None\", lambda ax: ax.text(0, 0, \"a\", multialignment=None))\nt(\"ma=UserString\", lambda ax: ax.text(0, 0, \"a\", ma=collections.UserString(\"right\")))\nt(\"ma=np.array\", lambda ax: ax.text(0, 0, \"a\", ma=np.array(\"right\")))\nt(\"ma=UserString multiline\", lambda ax: ax.text(0, 0, \"a\\nbb\", ma=collections.UserString(\"right\")))\nt(\"rotation np.bool_\", lambda ax: ax.text(0, 0, \"a\", rotation=np.bool_(True)))\nt(\"rotation True\", lambda ax: ax.text(0, 0, \"a\", rotation=True))\nt(\"rotation np.float32\", lambda ax: ax.text(0, 0, \"a\", rotation=np.float32(30)))\nt(\"annotate ma=None\", lambda ax: ax.annotate(\"a\", (0, 0), ma=None))\n"]);
  assert.equal(out, "multialignment=top multiline png save !! UnboundLocalError cannot access local variable 'offset_layout' where it is not associated with a value\nmultialignment=top oneline png save !! UnboundLocalError cannot access local variable 'offset_layout' where it is not associated with a value\nannotate multialignment=top png save !! UnboundLocalError cannot access local variable 'offset_layout' where it is not associated with a value\nrotation inf png save !! ValueError cannot convert float NaN to integer\nrotation -inf png save !! ValueError cannot convert float NaN to integer\nrotation nan png save !! ValueError cannot convert float NaN to integer\nmultialignment=top multiline svg save !! UnboundLocalError cannot access local variable 'offset_layout' where it is not associated with a value\nmultialignment=top oneline svg save !! UnboundLocalError cannot access local variable 'offset_layout' where it is not associated with a value\nannotate multialignment=top svg save !! UnboundLocalError cannot access local variable 'offset_layout' where it is not associated with a value\nrotation inf svg saved\nrotation -inf svg saved\nrotation nan svg saved\nma=None make !! ValueError None is not a valid value for align. Supported values are 'center', 'right', 'left'\nmultialignment=None png saved\nma=UserString png saved\nma=np.array png saved\nma=UserString multiline png saved\nrotation np.bool_ make !! ValueError rotation must be 'vertical', 'horizontal' or a number, not True\nrotation True png saved\nrotation np.float32 png saved\nannotate ma=None make !! ValueError None is not a valid value for align. Supported values are 'center', 'right', 'left'\n");
});

test("spaces kept as matplotlib draws them: runs of spaces and spaces at a text's ends, in every text (issue #13693)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, axes off: the columns of the drawn lettering. Before, an SVG text
  // collapsed the run of five spaces to one and dropped those at the ends: "text" ended at 241 and "lead" began at
  // 201. Within 2 px)
  const want: Record<string, [number, number]> = { text: [201, 257], lead: [213, 229], trail: [169, 185], lines: [201, 257], title: [165, 233], math: [201, 246] };
  const out = run(["-c", `import io
import matplotlib.pyplot as plt
import numpy as np
def png(f):
    fig = plt.figure(figsize=(4, 4), dpi=100)
    ax = fig.add_axes([.125, .125, .75, .75])
    ax.axis("off")
    f(ax)
    b = io.BytesIO()
    fig.savefig(b, format="png", dpi=100)
    plt.close(fig)
    b.seek(0)
    return plt.imread(b)[..., :3]
cases = [
    ("text", lambda ax: ax.text(.5, .5, "Q1     Q2", ha="left")),
    ("lead", lambda ax: ax.text(.5, .5, "   Q1", ha="left")),
    ("trail", lambda ax: ax.text(.5, .5, "Q1   ", ha="right")),
    ("lines", lambda ax: ax.text(.5, .5, "Q1     Q2\\nQ", ha="left")),
    ("title", lambda ax: ax.set_title("Q1     Q2")),
    ("math", lambda ax: ax.text(.5, .5, "Q  $x$  Q", ha="left")),
]
for name, f in cases:
    r, c = np.nonzero(png(f).sum(axis=2) < 0.9)
    print(name, int(c.min()), int(c.max()))`]);
  for (const line of out.trim().split("\n")) {
    const [name, a, b] = line.split(" ");
    const [wa, wb] = want[name];
    assert.ok(Math.abs(+a - wa) <= 2 && Math.abs(+b - wb) <= 2, line + " (Matplotlib: " + wa + " " + wb + ")");
  }
  assert.equal(out.trim().split("\n").length, 6);
  // (the SVG: tick labels and legend entries too; a single space within a text stays a plain space, and mathtext's
  // own spacing is its own)
  const svg = run(["-c", fig + `ax.set_xticks([0.25, 0.75], ["a   b", "c d"])
ax.plot([0, 1], label="  L  ")
ax.legend()
ax.text(.5, .5, "$x$ and $y$")
for t in re.findall(r'<text[^>]*>(.*?)</text>', f._svg(background=False)):
    if any(k in t for k in "abcdLxy"):
        print(ascii(t))`]);
  assert.equal(svg, "'a\\xa0\\xa0\\xa0b'\n'c d'\n" +
    "'<tspan font-style=\"italic\">x</tspan> and <tspan font-style=\"italic\">y</tspan>'\n'\\xa0\\xa0L\\xa0\\xa0'\n");
});

test("spaces kept for drawing only: measured as spaces (tick labels, legend 'best'), a multiline title's kept as before (Codex on #16944)", () => {
  // (Matplotlib 3.11.1 places the legend upper right in both cases, as before the kept spaces; a no-break space is
  // measured as a space, which DejaVu Sans makes it; a title of several lines, drawn as one SVG text, keeps its plain
  // spaces, else its lettering runs past the figure's edges)
  const out = run(["-c", `import io, re
import matplotlib.pyplot as plt
import numpy as np
from matplotlib._tight_layout import text_metrics
print(text_metrics("Q1" + "\\u00a0" * 8 + "Q2", 10, 100) == text_metrics("Q1" + " " * 8 + "Q2", 10, 100))
for x, n in ((.43, 7), (.36, 10)):
    f = plt.figure(figsize=(4, 4), dpi=100)
    ax = f.add_axes([.125, .125, .75, .75])
    ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.plot([.5], [.5], "ro", label="Series")
    ax.text(x, .92, "Q1" + " " * n + "Q2")
    ax.legend(loc="best")
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); plt.close(f); b.seek(0)
    im = plt.imread(b)[..., :3]
    r, c = np.nonzero((im[..., 0] > 0.8) & (im[..., 1] < 0.3) & (im[..., 2] < 0.3))
    far = [(rr, cc) for rr, cc in zip(r, c) if abs(rr - 200) > 15 or abs(cc - 200) > 15]
    print("upper" if np.mean([p[0] for p in far]) < 200 else "lower", "left" if np.mean([p[1] for p in far]) < 200 else "right")
f = plt.figure(figsize=(4, 4), dpi=100)
ax = f.add_axes([.3, .15, .6, .55])
ax.set_xticks([.5], ["Q1" + " " * 8 + "Q2"], rotation=90)
ax.tick_params(axis="x", labeltop=True, labelbottom=False)
ax.set_title("TITLE")
ax.set_yticks([])
print([float(y) > 0 for y in re.findall(r'<text x="[^"]*" y="([^"]*)"[^>]*>TITLE<', f._svg(background=False))])
f = plt.figure(figsize=(2.6, 4), dpi=100)
ax = f.add_axes([.25, .25, .5, .5]); ax.axis("off")
ax.set_title("Revenue      2025\\nExpenses    2026")
print([("\\xa0" in t) for t in re.findall(r'<text[^>]*>([^<]*Revenue[^<]*)<', f._svg(background=False))])`]);
  assert.equal(out, "True\nupper right\nupper right\n[True]\n[False]\n");
});

test("Annotation.set_position in textcoords' units, as matplotlib's: points scaled to pixels (issue #13518, item 1)", () => {
  // (Matplotlib 3.11.1, 4 x 4 in at 100 dpi, axes off: the rows and columns of a "Q" annotated at (.5, .5) from
  // xytext (0, 0), then moved by set_position. Before, "axes points" and "figure points" took the position as
  // pixels: (72, 72) axes points drew at columns 123-131. Within 2 px)
  const want: Record<string, number[]> = {
    "axes points": [240, 251, 151, 159], "figure points": [290, 301, 201, 209], "axes pixels": [290, 301, 151, 159],
    "axes fraction": [115, 126, 126, 134], "offset points": [240, 251, 251, 259], "offset fontsize": [162, 173, 243, 251],
    "points arrow": [202, 251, 151, 197],
  };
  const out = run(["-c", `import io
import matplotlib.pyplot as plt
import numpy as np
def png(f):
    fig = plt.figure(figsize=(4, 4), dpi=100)
    ax = fig.add_axes([.125, .125, .75, .75])
    ax.axis("off")
    f(ax)
    b = io.BytesIO()
    fig.savefig(b, format="png", dpi=100)
    plt.close(fig)
    b.seek(0)
    return plt.imread(b)[..., :3]
def mk(tc, pos, **kw):
    def f(ax):
        a = ax.annotate("Q", (.5, .5), xytext=(0, 0), textcoords=tc, **kw)
        a.set_position(pos)
    return f
cases = [
    ("axes points", mk("axes points", (72, 72))),
    ("figure points", mk("figure points", (144, 72))),
    ("axes pixels", mk("axes pixels", (100, 50))),
    ("axes fraction", mk("axes fraction", (.25, .75))),
    ("offset points", mk("offset points", (36, -36))),
    ("offset fontsize", mk("offset fontsize", (3, 2))),
    ("points arrow", mk("axes points", (72, 72), arrowprops=dict(arrowstyle="-"))),
]
for name, f in cases:
    r, c = np.nonzero(png(f).sum(axis=2) < 0.9)
    print(name + ":", int(r.min()), int(r.max()), int(c.min()), int(c.max()))`]);
  const lines = out.trim().split("\n");
  assert.equal(lines.length, 7);
  for (const line of lines) {
    const [name, rest] = line.split(": ");
    const got = rest.split(" ").map(Number);
    assert.ok(got.every((g, i) => Math.abs(g - want[name][i]) <= 2), line + " (Matplotlib: " + want[name].join(" ") + ")");
  }
});
