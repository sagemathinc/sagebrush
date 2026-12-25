import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's legends (which artists, their order, swatches and colors,
// axhline and axvline among them) and its ticks and limits, against what
// CPython with matplotlib prints for the same program (test/mpl-oracle.json,
// from test/mpl_oracle_gen.py: CI has no matplotlib).
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("legends and ticks print as matplotlib's (test/mpl_legend_ticks_cases.py)", () => {
  assert.equal(run([TEST + "mpl_legend_ticks_cases.py"]), oracle["mpl_legend_ticks_cases.py"]);
});

test("the drawing: an axhline's legend entry is a dashed line, and the ticks drawn are the locator's", () => {
  // (Lab 1's cell 35, shortened: the legend left out the axhline)
  const svg = run(["-c", `
import matplotlib.pyplot as plt
import numpy as np
t = np.linspace(0, 200, 50)
plt.plot(t, t * 40, label="S")
plt.axhline(y=1000, color="gray", linestyle="--", label="Hospital Capacity")
plt.legend(loc="best")
print(plt.gcf()._svg())
`]);
  const legend = svg.slice(svg.indexOf('<g class="sb-legend">'));
  assert.match(legend, /<path d="M[\d.]+ [\d.]+h27\.78" stroke="gray" stroke-width="[\d.]+" stroke-dasharray="6,4"\/><text [^>]*>Hospital Capacity<\/text>/);
  assert.match(legend, /stroke="#1f77b4"[^>]*\/><text [^>]*>S<\/text>/);
  // x ticks every 25 from 0 to 200 (matplotlib's), not every 50
  const labels = [...svg.matchAll(/<text [^>]*text-anchor="middle"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  for (const v of ["0", "25", "50", "75", "100", "125", "150", "175", "200"]) assert.ok(labels.includes(v), v + " in " + labels);
});

test("the drawn legend has the entries legend() chose: from other axes, hidden, without a line, labelled with _ (CORR-17C-1)", () => {
  const svg = run(["-c", `
import io, matplotlib.pyplot as plt
fig, axs = plt.subplots(1, 2)
h = axs[0].plot([0, 1], [0, 1], label="From left")[0]
axs[1].plot([0, 1], [1, 0])
hidden = axs[1].axhline(0.5, label="Hidden entry", visible=False)
bare = axs[1].axhline(0.2, label="No stroke", linestyle="none")
under = axs[1].axhline(0.8, label="_explicit")
axs[1].legend(handles=[h, hidden, bare, under])
b = io.StringIO()
fig.savefig(b, format="svg")
print(b.getvalue())
`]);
  const legend = svg.slice(svg.lastIndexOf('<g class="sb-legend">'));
  const texts = [...legend.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(texts, ["From left", "Hidden entry", "No stroke", "_explicit"]);
  // (a swatch for the line from the left axes and the visible axhline only)
  assert.equal([...legend.matchAll(/<path d="M[\d.]+ [\d.]+h27\.78"/g)].length, 2);
});

// Matplotlib 3.11.1 (Agg), NumPy 2.5.1, CPython 3.14.10. Read SVG presentation attributes and
// inline styles alike as stroke color@opacity, with -- for a dashed stroke.
const svgStrokes = String.raw`
import io, re
import matplotlib.pyplot as plt

def strokes(fig):
    # Paths with no fill, with axes turned off. A missing stroke and zero opacity are both transparent.
    buf = io.StringIO()
    fig.savefig(buf, format="svg")
    out = []
    for path in re.findall(r'<path d="[^"]*"[^>]*>', buf.getvalue()):
        attrs = dict(re.findall(r'(fill|stroke|stroke-opacity)(?:: |=")([^"; ]+)', path))
        if attrs.get("fill") == "none":
            color = attrs.get("stroke", "none")
            alpha = attrs.get("stroke-opacity", "1")
            dash = "--" if "stroke-dasharray" in path else ""
            out.append("none" if color == "none" or float(alpha) == 0 else color + "@" + alpha + dash)
    return out
`;

test("mapped LineCollection alpha preserves masked colors in getters and SVG", () => {
  const refusal = "NotImplementedError LineCollection.get_array() is not supported for masked or non-finite input values "
    + "because Sagebrush lacks numpy.ma. set_array(), drawing, get_colors(), colorbars and set_clim() still work.";
  assert.equal(run(["-c", svgStrokes + `
import numpy as np
from matplotlib.collections import LineCollection

def read_array(lc):
    try:
        lc.get_array()
    except NotImplementedError as e:
        print(type(e).__name__, str(e))

segments = [[(i, 0), (i, 1)] for i in range(3)]
read_array(LineCollection(segments[:1], array=[np.nan]))
for alpha in (0.5, np.array([0.1, 0.4, 0.8])):
    fig, ax = plt.subplots()
    ax.set_axis_off()
    lc = ax.add_collection(LineCollection(segments, array=[0, np.nan, 1], cmap="gray", alpha=alpha))
    fig.canvas.draw()
    read_array(lc)
    print(lc.get_colors()[:, 3].tolist(), strokes(fig))
    plt.close(fig)
fig, ax = plt.subplots()
ax.set_axis_off()
lc = ax.add_collection(LineCollection(segments, array=[np.inf, 3, -np.inf], cmap="gray"))
fig.canvas.draw()
for alpha in (0.25, [0.3, 0.6, 0.9], None):
    try:
        lc.set_alpha(alpha)
        fig.canvas.draw()
        print(lc.get_colors()[:, 3].tolist(), strokes(fig))
    except ValueError as e:
        print(type(e).__name__, str(e))
lc.set_cmap(plt.get_cmap("gray").with_extremes(bad="red"))
print(strokes(fig))
`]), `${refusal}
${refusal}
[0.5, 0.0, 0.5] ['#000000@0.5', 'none', '#ffffff@0.5']
${refusal}
[0.1, 0.0, 0.8] ['#000000@0.1', 'none', '#ffffff@0.8']
[0.0, 0.25, 0.0] ['none', '#000000@0.25', 'none']
[0.0, 0.6, 0.0] ['none', '#000000@0.6', 'none']
ValueError The truth value of an array with more than one element is ambiguous. Use a.any() or a.all()
['#ff0000@0.3', '#000000@0.6', '#ff0000@0.9']
`);
});

test("pyplot stem draws Matplotlib's default C3 baseline", () => {
  assert.equal(run(["-c", svgStrokes + `
fig, ax = plt.subplots()
ax.set_axis_off()
ax.stem([1, 2], [-1, 2])
print(strokes(fig))
`]), "['#1f77b4@1', '#1f77b4@1', '#d62728@1']\n");
});

test("stem colors, format symbols and empty baseline in getters and SVG", () => {
  assert.equal(run(["-c", svgStrokes + `
for fmt in ("black", "#ff0000", "C1", "0.5", (1, 0, 0.5), "k-", "r--", "go", "oC12--", "1"):
    fig, ax = plt.subplots()
    ax.set_axis_off()
    s = ax.stem([1, 2], [3, 4], fmt, basefmt="")
    print(fmt, s.stemlines.get_colors().round(6).tolist(), s.baseline.get_linestyle(), strokes(fig))
    plt.close(fig)
s = plt.stem([1, 2], "red", basefmt=" ")
print(s.stemlines.get_colors().tolist(), s.baseline.get_linestyle())
`]), `black [[0.0, 0.0, 0.0, 1.0]] - ['#000000@1', '#000000@1', '#1f77b4@1']
#ff0000 [[1.0, 0.0, 0.0, 1.0]] - ['#ff0000@1', '#ff0000@1', '#1f77b4@1']
C1 [[1.0, 0.498039, 0.054902, 1.0]] - ['#ff7f0e@1', '#ff7f0e@1', '#1f77b4@1']
0.5 [[0.5, 0.5, 0.5, 1.0]] - ['#808080@1', '#808080@1', '#1f77b4@1']
(1, 0, 0.5) [[1.0, 0.0, 0.5, 1.0]] - ['#ff0080@1', '#ff0080@1', '#1f77b4@1']
k- [[0.0, 0.0, 0.0, 1.0]] - ['#000000@1', '#000000@1', '#1f77b4@1']
r-- [[1.0, 0.0, 0.0, 1.0]] - ['#ff0000@1--', '#ff0000@1--', '#1f77b4@1']
go [[0.0, 0.5, 0.0, 1.0]] - ['#008000@1', '#008000@1', '#1f77b4@1']
oC12-- [[0.172549, 0.627451, 0.172549, 1.0]] - ['#2ca02c@1--', '#2ca02c@1--', '#1f77b4@1']
1 [[0.121569, 0.466667, 0.705882, 1.0]] - ['#1f77b4@1', '#1f77b4@1', '#ff7f0e@1']
[[1.0, 0.0, 0.0, 1.0]] None
`);
});

test("stem marker and container have independent legend labels", () => {
  assert.equal(run(["-c", `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
s = ax.stem([1, 2])
s.markerline.set_label("samples")
def labels(**kw):
    return [t.get_text() for t in ax.legend(**kw).get_texts()]
print(labels(), labels(handles=[s.markerline]))
s.set_label("series")
ax.plot([2, 1], label="line")
print(labels(), labels(handles=[s, s.markerline]))
`]), `['samples'] ['samples']
['samples', 'line', 'series'] ['series', 'samples']
`);
});
