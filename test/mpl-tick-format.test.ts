import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Default tick labels (test/mpl_tick_format_cases.py), against what matplotlib 3.11.2 printed for the same program,
// and the offset text matplotlib's ScalarFormatter.get_offset() gives, drawn at the axis's end.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "(0, 1e-10) x ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2'] y ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2']\n(1000000000.0, 1000000000.1) x ['\u22120.02', '0.00', '0.02', '0.04', '0.06', '0.08', '0.10', '0.12'] y ['\u22120.02', '0.00', '0.02', '0.04', '0.06', '0.08', '0.10', '0.12']\n(0, 1) x ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2'] y ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2']\n(0, 1000000.0) x ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2'] y ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2']\n(0, 10000000.0) x ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2'] y ['\u22120.2', '0.0', '0.2', '0.4', '0.6', '0.8', '1.0', '1.2']\n(1e-06, 2e-06) x ['0.8', '1.0', '1.2', '1.4', '1.6', '1.8', '2.0', '2.2'] y ['0.8', '1.0', '1.2', '1.4', '1.6', '1.8', '2.0', '2.2']\n(-1e-06, -2e-06) x ['\u22122.2', '\u22122.0', '\u22121.8', '\u22121.6', '\u22121.4', '\u22121.2', '\u22121.0', '\u22120.8'] y ['\u22122.2', '\u22122.0', '\u22121.8', '\u22121.6', '\u22121.4', '\u22121.2', '\u22121.0', '\u22120.8']\n(12345.6, 12345.9) x ['0.55', '0.60', '0.65', '0.70', '0.75', '0.80', '0.85', '0.90', '0.95'] y ['0.55', '0.60', '0.65', '0.70', '0.75', '0.80', '0.85', '0.90', '0.95']\n(100000, 100010) x ['\u22122', '0', '2', '4', '6', '8', '10', '12'] y ['\u22122', '0', '2', '4', '6', '8', '10', '12']\n(-1000000000.1, -1000000000.0) x ['\u22120.12', '\u22120.10', '\u22120.08', '\u22120.06', '\u22120.04', '\u22120.02', '0.00', '0.02'] y ['\u22120.12', '\u22120.10', '\u22120.08', '\u22120.06', '\u22120.04', '\u22120.02', '0.00', '0.02']\n(0.0001, 0.0002) x ['0.00008', '0.00010', '0.00012', '0.00014', '0.00016', '0.00018', '0.00020', '0.00022'] y ['0.00008', '0.00010', '0.00012', '0.00014', '0.00016', '0.00018', '0.00020', '0.00022']\n(3, 3.0001) x ['\u22120.00002', '0.00000', '0.00002', '0.00004', '0.00006', '0.00008', '0.00010', '0.00012'] y ['\u22120.00002', '0.00000', '0.00002', '0.00004', '0.00006', '0.00008', '0.00010', '0.00012']\n(1000000000000000.0, 1000000000001000.0) x ['0', '200', '400', '600', '800', '1000'] y ['0', '200', '400', '600', '800', '1000']\n(-5e-07, 5e-07) x ['\u22126', '\u22124', '\u22122', '0', '2', '4', '6'] y ['\u22126', '\u22124', '\u22122', '0', '2', '4', '6']\n(200000.0, 900000.0) x ['100000', '200000', '300000', '400000', '500000', '600000', '700000', '800000', '900000', '1000000'] y ['100000', '200000', '300000', '400000', '500000', '600000', '700000', '800000', '900000', '1000000']\n(1234567, 1234568) x ['6.8', '7.0', '7.2', '7.4', '7.6', '7.8', '8.0', '8.2'] y ['6.8', '7.0', '7.2', '7.4', '7.6', '7.8', '8.0', '8.2']\n(0.99999, 1.00001) x ['\u22121.25', '\u22121.00', '\u22120.75', '\u22120.50', '\u22120.25', '0.00', '0.25', '0.50', '0.75', '1.00', '1.25'] y ['\u22121.25', '\u22121.00', '\u22120.75', '\u22120.50', '\u22120.25', '0.00', '0.25', '0.50', '0.75', '1.00', '1.25']\n(1e+300, 2e+300) x ['0.8', '1.0', '1.2', '1.4', '1.6', '1.8', '2.0', '2.2'] y ['0.8', '1.0', '1.2', '1.4', '1.6', '1.8', '2.0', '2.2']\n(5, 5) x ['4.7', '4.8', '4.9', '5.0', '5.1', '5.2', '5.3'] y ['4.7', '4.8', '4.9', '5.0', '5.1', '5.2', '5.3']\n(-3, 7) x ['\u22124', '\u22122', '0', '2', '4', '6', '8'] y ['\u22124', '\u22122', '0', '2', '4', '6', '8']\n(0.1, 0.7) x ['0.0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8'] y ['0.0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8']\nset [1000000000.0, 1000000000.05, 1000000000.1] ['0.00', '0.05', '0.10']\nset [0, 2e-11, 4e-11] ['0', '2', '4']\nset [1, 2, 3] ['1', '2', '3']\n";

test("default tick labels as matplotlib's ScalarFormatter: offsets, scientific scaling, decimals", () => {
  assert.equal(run([TEST + "mpl_tick_format_cases.py"]), expected);
});

test("the offset text is drawn at the axis's end, as matplotlib's get_offset()", () => {
  // (matplotlib 3.11.2's get_offset() for an x span plotted against [0, 1]; only an offset text has an e or a +)
  const cases: [string, string][] = [
    ["0, 1e-10", "1e−10"], ["1e9, 1e9 + 0.1", "+1e9"], ["0, 1e7", "1e7"], ["12345.6, 12345.9", "+1.2345e4"],
    ["-1e9 - 0.1, -1e9", "−1e9"], ["3, 3.0001", "+3"], ["0.99999, 1.00001", "1e−5+1"], ["0, 1", ""],
  ];
  const prog = cases.map(([span]) => `fig, ax = plt.subplots(); ax.plot([${span}], [0, 1]); s = fig._svg(); print(sorted(set(re.findall(r'<text[^>]*>(\\+[^<]*|[^<>]*e[^<>]*)</text>', s)))); plt.close(fig)`).join("\n");
  const out = run(["-c", "import re\nimport matplotlib.pyplot as plt\n" + prog]).trim().split("\n");
  cases.forEach(([span, off], i) => assert.equal(out[i], off ? `['${off}']` : "[]", span));
});

test("a colorbar draws its offset text (above its axis, ticks on the right), as matplotlib's get_offset()", () => {
  // (matplotlib 3.11.2: a colorbar of Normalize(1e9, 1e9 + 0.1) has '+1e9', one of Normalize(0, 1e7) '1e7')
  const prog = [[1e9, "1e9 + 0.1"], [0, "1e7"]].map(([lo, hi]) => `fig, ax = plt.subplots(); fig.colorbar(ScalarMappable(norm=Normalize(${lo}, ${hi})), ax=ax); print(sorted(set(re.findall(r'<text[^>]*>(\\+[^<]*|[^<>]*e[^<>]*)</text>', fig._svg())))); plt.close(fig)`).join("\n");
  const out = run(["-c", "import re\nimport matplotlib.pyplot as plt\nfrom matplotlib.cm import ScalarMappable\nfrom matplotlib.colors import Normalize\n" + prog]);
  assert.equal(out, "['+1e9']\n['1e7']\n");
});

test("drawn labels take the decimals the locator's ticks just outside the view need too, as matplotlib's (and its getter)", () => {
  // (matplotlib 3.11.2 draws 2, 4, 6, 8 with the offset 1e-5+1e9, not 2.003, 4.005, 5.996, 7.999)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.set_xlim(1e9 + 1e-6, 1e9 + 99e-6)
print(sorted(set(re.sub("<[^>]+>", "", t) for t in re.findall(r'<text[^>]*text-anchor="middle"[^>]*>.*?</text>', fig._svg()))))`]);
  assert.equal(out, "['2', '4', '6', '8']\n");
});

test("an offset is rounded as matplotlib's, by NumPy's round of its float: 1e-269-1.404004802e-257", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
lo, hi = -1.4040048015585832e-257, -1.4040048015554768e-257
fig, ax = plt.subplots()
ax.set_xticks([lo, lo, hi])
ax.set_xlim(lo, hi)
print([t.get_text() for t in ax.get_xticklabels()], re.findall(r'<text[^>]*text-anchor="end">([^<]*)</text>', fig._svg()))`]);
  // (matplotlib 3.11.2's labels and get_offset(); Python's own round gives ...801e-257)
  assert.equal(out, "['−8.583', '−8.583', '−5.477'] ['1e−269−1.404004802e−257']\n");
});

test("an x offset text is drawn inside the figure, below the tick labels; a colorbar's right-aligned at its top right", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
from matplotlib.cm import ScalarMappable
from matplotlib.colors import Normalize
H = 480
for span in ([0, 1e-10], [1e9, 1e9 + .1]):
    fig, ax = plt.subplots(); ax.plot(span, [0, 1]); s = fig._svg()
    o = [m for m in re.findall(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="end">([^<]*)</text>', s) if "e" in m[1]]
    ticks = [float(y) for y in re.findall(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="middle">', s)]
    print(o[0][1], float(o[0][0]) + 4 <= H, float(o[0][0]) > max(ticks))
fig, ax = plt.subplots(); fig.colorbar(ScalarMappable(norm=Normalize(1e9, 1e9 + .1)), ax=ax)
print(re.findall(r'text-anchor="(end|start)">\\+1e9<', fig._svg()))`]);
  // (matplotlib 3.11.2 shows 1e-10 and +1e9 below the tick labels, and right-aligns a colorbar's +1e9)
  assert.equal(out, "1e−10 True True\n+1e9 True True\n['end']\n");
});

test("fixed ticks near the largest and smallest doubles are labelled as matplotlib's, not an OverflowError", () => {
  // (matplotlib 3.11.2: 1.1 and 1.2 with the offset 1e308; two zeros with 312 decimals)
  const out = run(["-c", `import matplotlib.pyplot as plt
fig, ax = plt.subplots(); ax.set_xticks([1.1e308, 1.2e308]); ax.set_xlim(1.05e308, 1.25e308)
print([t.get_text() for t in ax.get_xticklabels()], "1e308" in fig._svg())
fig, ax = plt.subplots(); ax.set_xticks([0., 1e-308]); ax.set_xlim(1, 2)
print([len(t.get_text()) for t in ax.get_xticklabels()], len(fig._svg()) > 0)`]);
  assert.equal(out, "['1.1', '1.2'] True\n[314, 314] True\n");
});

test("a y offset text has room above the axis, and an x one below larger tick labels, inside the figure", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
H = 480
fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1e-10]); s = fig._svg()
y = [float(m) for m in re.findall(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="start">1e', s)]
size = float(re.search(r'<g font-size="([\\d.]+)">', s).group(1))
print(len(y), y[0] - 0.8 * size >= 0)
fig, ax = plt.subplots(); ax.plot([0, 1e-10], [0, 1]); ax.tick_params(axis="x", labelsize=16); s = fig._svg()
y = [float(m) for m in re.findall(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="end">1e', s)]
size = float(re.search(r'<g font-size="([\\d.]+)">', s).group(1))
print(len(y), y[0] + 0.3 * size <= H)`]);
  // (matplotlib 3.11.2 shows the whole 1e-10 above the y axis, and below larger x tick labels)
  assert.equal(out, "1 True\n1 True\n");
});

test("on short subplots (bottom and top rows) both offset texts stay inside the figure, the x one below its tick labels", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
for row in (4, 0):
    fig, axs = plt.subplots(5, 1, figsize=(6.4, 3.8))
    for i, a in enumerate(axs):
        if i != row:
            a.axis("off")
    axs[row].plot([0, 1e-10], [0, 1e-9]); s = fig._svg()
    H = float(re.search(r'viewBox="0 0 [\\d.]+ ([\\d.]+)"', s).group(1))
    size = float(re.search(r'<g font-size="([\\d.]+)">', s).group(1))
    x = [float(v) for v in re.findall(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="end">1e', s)]
    y = [float(v) for v in re.findall(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="start">1e', s)]
    print(len(x), x[0] + 0.25 * size <= H, len(y), y[0] - 0.8 * size >= 0)`]);
  // (matplotlib 3.11.2 shows the whole 1e-10 below the x ticks and 1e-9 above the y axis, on the bottom and the top row)
  assert.equal(out, "1 True 1 True\n1 True 1 True\n");
});

test("a y offset text clears a figure title and the x label of the subplot above it", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
def off_top(s):
    v = re.search(r'<text x="[\\d.]+" y="([\\d.]+)" text-anchor="start">1e', s).group(1)
    return float(v) - 0.8 * 16 * 1.389
fig, ax = plt.subplots(figsize=(3.2, 3.8)); fig.suptitle("Temperature across the experiment"); ax.plot([0, 1], [0, 1e-9]); ax.tick_params(labelsize=16); s = fig._svg()
title = float(re.search(r'<text x="[\\d.]+" y="([\\d.]+)"[^>]*>Temperature', s).group(1))
print(off_top(s) > title + 3)
fig, (top, bottom) = plt.subplots(2, 1, figsize=(3.6, 8)); top.plot([0, 1], [0, 1]); top.set_xlabel("Elapsed time (seconds since start)")
bottom.plot([0, 1], [0, 1e-9]); bottom.tick_params(labelsize=16); s = fig._svg()
label = float(re.search(r'<text x="[\\d.]+" y="([\\d.]+)"[^>]*>Elapsed', s).group(1))
print(off_top(s) > label + 3)`]);
  // (matplotlib 3.11.2 leaves a gap between 1e-9 and the title, and between 1e-9 and the label above)
  assert.equal(out, "True\nTrue\n");
});

test("a y offset text's room keeps the plots of its row aligned, as matplotlib's axes keep their places", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
fig, axs = plt.subplots(2, 2, figsize=(6.4, 4.8))
for i, a in enumerate(axs.flat):
    a.plot([0, 1], [0, 1e-9] if i == 2 else [0, 1])
boxes = [tuple(float(v) for v in b.split()) for b in re.findall(r'data-box="([^"]+)"', fig._svg())]
print(boxes[0][1] == boxes[1][1], boxes[2][1] == boxes[3][1], boxes[2][1] + boxes[2][3] == boxes[3][1] + boxes[3][3])`]);
  assert.equal(out, "True True True\n");
});

test("a y offset text's room isn't shared into a row whose neighbor can't afford it (its x label stays inside)", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
fig, axs = plt.subplots(5, 2, figsize=(6.4, 4.0))
for i, a in enumerate(axs.flat):
    a.plot([0, 1], [0, 1e-9] if i == 8 else [0, 1])
axs[4, 1].set_xlabel("Elapsed time"); s = fig._svg()
H = float(re.search(r'viewBox="0 0 [\\d.]+ ([\\d.]+)"', s).group(1))
y = float(re.search(r'<text x="[\\d.]+" y="([\\d.]+)"[^>]*>Elapsed time', s).group(1))
print(y + 0.25 * 13.89 <= H)`]);
  // (matplotlib 3.11.2 shows the whole label)
  assert.equal(out, "True\n");
});
