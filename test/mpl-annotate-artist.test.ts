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
