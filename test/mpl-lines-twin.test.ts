import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's hlines and vlines, and twinx: what they return and the limits they make, against what CPython with
// matplotlib prints for the same program (test/mpl-oracle.json, from test/mpl_oracle_gen.py: CI has no matplotlib),
// and how they are drawn: a twin in its host's plot area, in a grid, after subplots_adjust and tight_layout.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const panels = (svg: string) => [...svg.matchAll(/<g class="sb-panel"[^>]*data-box="([^"]*)"/g)].map((m) => m[1]);
const texts = (s: string) => [...s.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

test("hlines, vlines and twinx print as matplotlib's (test/mpl_lines_twin_cases.py)", () => {
  assert.equal(run([TEST + "mpl_lines_twin_cases.py"]), oracle["mpl_lines_twin_cases.py"]);
});

test("hlines and vlines: a line per segment, one legend entry, its style", () => {
  const svg = run(["-c", `
import matplotlib.pyplot as plt
plt.hlines([0.5, 1.0], 0, 2, colors="r", linestyles="dashed", label="levels")
plt.vlines([0.5, 1.5], 0, [1, 1.2], colors=["g", "b"])
plt.legend()
print(plt.gcf()._svg())
`]);
  // (two lines and the swatch: rcParams' dashed pattern, 3.7 and 1.6, scaled by the width, 1.5 points)
  assert.equal([...svg.matchAll(/stroke="#ff0000"[^>]*stroke-dasharray="7\.71,3\.33"/g)].length, 3);
  assert.equal([...svg.matchAll(/stroke="#008000"/g)].length, 1);
  assert.equal([...svg.matchAll(/stroke="#0000ff"/g)].length, 1);
  const legend = svg.slice(svg.indexOf('<g class="sb-legend">'));
  assert.deepEqual(texts(legend.slice(0, legend.indexOf("</g>"))), ["levels"]);
});

test("twinx: the twin is drawn in its host's box, its y axis on the right, the x axis once", () => {
  const program = (more: string) => `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.plot([1, 2, 3], [1, 4, 9])
ax.set_ylabel("left")
ax2 = ax.twinx()
ax2.plot([1, 2, 3], [100, 50, 10], color="g")
ax2.set_ylabel("right")
${more}`;
  const svg = run(["-c", program("print(fig._svg())")]);
  const [host, twin] = panels(svg);
  assert.equal(twin, host);
  const twinPanel = svg.slice(svg.lastIndexOf('<g class="sb-panel"'));
  // (no x tick labels; the y tick labels to the right of the box, inside the figure; the label read upwards)
  assert.equal([...twinPanel.matchAll(/<text [^>]*text-anchor="middle">/g)].length, 0);
  const [x, , w] = host.split(" ").map(Number);
  const right = [...twinPanel.matchAll(/<text x="([\d.]+)"[^>]*text-anchor="start"[^>]*>(\d+)<\/text>/g)];
  assert.ok(right.length >= 4, String(right.length));
  for (const m of right) assert.ok(Number(m[1]) > x + w && Number(m[1]) < 640, m[0]);
  assert.match(twinPanel, /transform="rotate\(90 [^"]*"[^>]*>right<\/text>/);
  assert.match(svg, /<title>Plot: line through 3 points; [^<]*; right y axis: line through 3 points; x from 0\.9 to 3\.1, y \(right\) from/);
  // (saved as an image, matplotlib's white axes patch is its host's alone: a twin's is not shown; the patches are
  // those savefig puts under a PNG's axes)
  const saved = run(["-c", program("print(plt._axes_patches(fig._svg(background=False), fig.axes))")]);
  assert.equal([...saved.matchAll(/<rect [^>]*fill="#ffffff" stroke="none"\/>/g)].length, 1);
});

test("a twin in a grid: drawn in its host's plot area, the host's column aligned with room for its y axis, after subplots_adjust and tight_layout too", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, axs = plt.subplots(2, 1)
axs[0].plot([0, 1], [0, 1])
t = axs[0].twinx()
t.plot([0, 1], [0, 12345])
t.set_ylabel("big")
axs[1].plot([0, 1], [0, 1])
boxes = lambda: re.findall(r'data-box="([^"]*)"', fig._svg())
def row(name, b):
    # (the twin's box its host's; the column's plot areas the same width, at the same left)
    print(name, len(b), b[2] == b[0], b[0].split()[0] == b[1].split()[0], b[0].split()[2] == b[1].split()[2])
row("grid", boxes())
fig.subplots_adjust(left=0.2, right=0.8)
row("adjusted", boxes())
print([tuple(round(float(v), 6) for v in a.get_position().bounds) for a in fig.axes][0::2])
fig.tight_layout()
row("tight", boxes())
`]).trim().split("\n");
  assert.deepEqual(out.slice(0, 2), ["grid 3 True True True", "adjusted 3 True True True"]);
  assert.equal(out[2], "[(0.2, 0.53, 0.6, 0.35), (0.2, 0.53, 0.6, 0.35)]");
  assert.equal(out[3], "tight 3 True True True");
});

test("hlines styles: dashes scaled by the width, butt caps, 'None' solid, clip_on=False drawn past the Axes, zorder drawn by", () => {
  const out = run(["-c", `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.set_xlim(0, 1)
ax.hlines(0.5, 0.15, 0.85, colors="red", linestyles="None")
ax.hlines([0.2, 0.3], 0, 1, linestyles="dashed", linewidths=[1, 4])
ax.hlines(0.9, -0.08, 1.08, colors="g", clip_on=False)
print(fig._svg())
# (zorder: a collection at 1 drawn under a line added before it, at its default 2, as matplotlib draws them)
fig2, ax2 = plt.subplots()
ax2.plot([0, 1], [1, 1], color="b")
ax2.hlines(0.5, 0, 1, colors="r", zorder=1)
s = fig2._svg()
print("zorder", s.index('stroke="#ff0000"') < s.index('stroke="#0000ff"'))
`]);
  const paths = [...out.matchAll(/<path d="M[^"]*" fill="none"[^>]*>/g)].map((m) => m[0]);
  assert.equal(paths.length, 4);
  assert.ok(paths.every((p) => p.includes('stroke-linecap="butt"')), paths.join("\n"));
  assert.ok(paths[0].includes('stroke="#ff0000"') && !paths[0].includes("dasharray"), paths[0]);
  assert.match(paths[1], /stroke-width="1\.39"[^>]*stroke-dasharray="5\.14,2\.22"/);
  assert.match(paths[2], /stroke-width="5\.56"[^>]*stroke-dasharray="20\.56,8\.89"/);
  // (the unclipped line after the Axes' clipped group)
  assert.ok(out.indexOf(paths[3]) > out.indexOf("</g>", out.indexOf("<g clip-path")), paths[3]);
  assert.match(out, /zorder True/);
});

test("a twin's hidden right tick labels are not drawn and take no room; its label's pad keeps it on the canvas", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, ax = plt.subplots()
t = ax.twinx()
t.set_yticks([0, 1], ["a very long label", "another long label"])
s = fig._svg()
t.tick_params(axis="y", labelright=False)
h = fig._svg()
box = lambda s: float(re.search(r'data-box="[^ ]+ [^ ]+ ([^ ]+)', s).group(1))
print("long" in s, "long" in h, box(h) > box(s) + 100)
fig, ax = plt.subplots()
t = ax.twinx()
t.set_yticks([10])
t.set_ylabel("twin label", labelpad=15)
print(re.search(r'<text x="([0-9.]+)"[^>]*rotate.90[^>]*>twin label', fig._svg()).group(1))
`]).trim().split("\n");
  assert.equal(out[0], "True False True");
  // (centred 6.6 px (half its 12 px height and more) inside the 640 px canvas: matplotlib's spans 624.56 to 638.89)
  assert.ok(Number(out[1]) > 600 && Number(out[1]) < 640 - 6.6, out[1]);
});

test("tick labels moved to the other side are still read back (labeltop, labelright), as matplotlib's", () => {
  const out = run(["-c", `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.set_xticks([0, 1], ["A", "B"])
ax.tick_params(axis="x", labelbottom=False, labeltop=True)
ax.set_yticks([0, 1], ["C", "D"])
ax.tick_params(axis="y", labelleft=False, labelright=True)
print([t.get_text() for t in ax.get_xticklabels()], [t.get_text() for t in ax.get_yticklabels()])
ax.tick_params(axis="x", labeltop=False)
print(ax.get_xticklabels())
`]);
  assert.deepEqual(out.trim().split("\n"), ["['A', 'B'] ['C', 'D']", "[]"]);
});

test("a twin's y tick labels turned as asked (set_yticks, tick_params, minor, pyplot.yticks) and drawn turned on the right; an ordinary Axes' too", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, ax = plt.subplots()
t = ax.twinx()
t.set_yticks([0.2], ["a"], rotation=45)
t.set_yticks([0.4], ["b"], minor=True, rotation=10)
print([x.get_rotation() for x in t.get_yticklabels()], [x.get_rotation() for x in t.get_yticklabels(minor=True)])
t.tick_params(axis="y", labelrotation=30)
plt.sca(t)
plt.yticks(rotation=20)
ax.set_yticks([0.5], ["c"], rotation=45)
print([x.get_rotation() for x in t.get_yticklabels()], [x.get_rotation() for x in ax.get_yticklabels()])
svg = fig._svg()
twin = svg[svg.rindex('<g class="sb-panel"'):]
turned = lambda s, lab: re.findall(r'text-anchor="(\\w+)" transform="rotate\\((-?[\\d.]+) [^"]*"[^>]*>%s</text>' % lab, s)
print(turned(twin, "a"), turned(twin, "b"), turned(svg[:svg.rindex('<g class="sb-panel"')], "c"))
`]);
  // (on the right the turned label is drawn from its start, nearer the axis; on the left from its end)
  assert.deepEqual(out.trim().split("\n"), ["[45.0] [10.0]", "[20.0] [45.0]",
    "[('start', '-20')] [('start', '-10')] [('end', '-45')]"]);
});
