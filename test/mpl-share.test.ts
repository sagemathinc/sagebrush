import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's shared axes: subplots(sharex=, sharey=) with True, 'all',
// 'row', 'col' and 'none'; add_subplot and subplot with sharex=/sharey=;
// Axes.sharex/sharey.  Shared Axes autoscale over all their data and share
// set limits, scale and direction (test/mpl_share_cases.py, against what
// CPython with matplotlib printed: test/mpl-oracle.json).  subplots leaves the
// tick labels of a shared axis to the bottom row and the first column, as
// matplotlib's label_outer, and tick_params(labelbottom=, labelleft=) shows or
// hides them.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("shared axes have matplotlib's limits: one autoscale of all their data, set limits, scale and direction shared (test/mpl_share_cases.py)", () => {
  assert.equal(run([TEST + "mpl_share_cases.py"]), oracle["mpl_share_cases.py"]);
});

// each Axes' panel drawn alone: how many x tick labels (middle-anchored text)
// and y tick labels (end-anchored), and tick marks, it has
const COUNT = `
import re, _graphics
def counts(fig):
    out = []
    for ax in fig.axes:
        s = _graphics.render_svg([(ax._panel(), (0, 0, 1, 1))], 400, 300)
        x = len(re.findall(r'<text x="[^"]*" y="[^"]*" text-anchor="middle"( dominant-baseline="central" transform="[^"]*")?>', s))
        y = len(re.findall(r'<text x="[^"]*" y="[^"]*" text-anchor="end" dominant-baseline="middle">', s))
        ticks = len(re.findall(r'v4', s))
        out.append((x > 0, y > 0, ticks))
    return out
`;

test("subplots' shared axes show their tick labels where matplotlib's label_outer leaves them: the bottom row, the first column", () => {
  const out = run(["-c", COUNT + `
import matplotlib.pyplot as plt
for sx, sy in ((True, True), ("col", "row"), ("row", "col"), (False, False), ("all", "none")):
    fig, axs = plt.subplots(2, 3, sharex=sx, sharey=sy)
    for k, ax in enumerate(axs.flat):
        ax.plot([k, k + 1], [0, k + 1])
    c = counts(fig)
    print(sx, sy, "x", "".join("1" if a else "0" for a, _, _ in c), "y", "".join("1" if b else "0" for _, b, _ in c))
    plt.close(fig)
`]);
  // (the Axes in reading order; matplotlib 3.11.1: labelbottom off above the
  // last row when x is shared by 'all' or 'col', labelleft off right of the
  // first column when y is shared by 'all' or 'row')
  assert.deepEqual(out.trim().split("\n"), [
    "True True x 000111 y 100100",
    "col row x 000111 y 100100",
    "row col x 111111 y 111111",
    "False False x 111111 y 111111",
    "all none x 000111 y 111111",
  ]);
});

test("tick_params(labelbottom=False, labelleft=False) hides the tick labels, rotated ones too, and keeps the ticks", () => {
  const out = run(["-c", COUNT + `
import matplotlib.pyplot as plt
fig, axs = plt.subplots(1, 3)
for ax in axs:
    ax.plot([0, 10], [0, 5])
axs[1].tick_params(labelbottom=False)
axs[2].tick_params(axis="x", labelrotation=45)
axs[2].tick_params(labelbottom=False, labelleft=False)
print(counts(fig))
axs[1].tick_params(labelbottom=True)
print(counts(fig)[1][:2])
`]);
  const [first, second] = out.trim().split("\n");
  const c = JSON.parse(first.replace(/\(/g, "[").replace(/\)/g, "]").replace(/True/g, "true").replace(/False/g, "false"));
  assert.deepEqual(c.map((v: any[]) => v.slice(0, 2)), [[true, true], [false, true], [false, false]]);
  assert.ok(c[1][2] === c[0][2] && c[2][2] === c[0][2], `the ticks stay: ${first}`);
  assert.equal(second, "(True, True)");
});

test("a shared axis has its leader's ticks: matplotlib's shared locator measures the tick space of the axis it was made for (#4614)", () => {
  const out = run(["-c", `
import math, matplotlib.pyplot as plt
dec = lambda ts: [round(math.log10(t)) for t in ts]
fig = plt.figure(figsize=(6.4, 4.8))
a = fig.add_subplot(211); b = fig.add_subplot(224)
b.sharex(a); b.set_xscale("log"); b.set_xlim(1, 1e12)
print(dec(b.get_xticks()), dec(a.get_xticks()), len(b.get_xticklabels()))
c = fig.add_subplot(223); c.sharex(b)
print(dec(c.get_xticks()))
b.set_xscale("linear"); b.set_xlim(0, 9)
print([float(t) for t in b.get_xticks()] == [float(t) for t in a.get_xticks()] == [float(t) for t in c.get_xticks()], [float(t) for t in c.get_xticks()])
print([t.get_text() for t in b.get_xticklabels()])
fig = plt.figure(figsize=(6.4, 4.8))
a = fig.add_subplot(121); b = fig.add_subplot(222)
b.sharey(a); b.set_yscale("log"); b.set_ylim(1, 1e12)
print(dec(b.get_yticks()) == dec(a.get_yticks()), dec(b.get_yticks()))
b.set_yscale("linear"); b.set_ylim(0, 9)
print([float(t) for t in b.get_yticks()] == [float(t) for t in a.get_yticks()])
`]);
  // (matplotlib 3.11.2: b's decades are a's, [-2, 0, ..., 14], not those of b's own narrower box, [-3, 0, ..., 15])
  assert.deepEqual(out.trim().split("\n"), [
    "[-2, 0, 2, 4, 6, 8, 10, 12, 14] [-2, 0, 2, 4, 6, 8, 10, 12, 14] 9",
    "[-2, 0, 2, 4, 6, 8, 10, 12, 14]",
    // (the scale set after c joined: its locator set on each Axes in turn, c's last (Grouper.join keeps the larger
    // group first), so all three measure c's narrow box, as matplotlib 3.11.2's [0, 2, ..., 10])
    "True [0.0, 2.0, 4.0, 6.0, 8.0, 10.0]",
    "['0', '2', '4', '6', '8', '10']",
    "True [-2, 0, 2, 4, 6, 8, 10, 12, 14]",
    "True",
  ]);
});

test("a shared axis's Ticker as matplotlib's: taken when joining, set on the last Axes by a scale, with its label size, its box after an aspect, and drawn as the getters list it (#4614)", () => {
  const out = run(["-c", `
import math, re, matplotlib.pyplot as plt
dec = lambda ts: [round(math.log10(t)) for t in ts]
fl = lambda ts: [float(t) for t in ts]
fig = plt.figure(figsize=(6.4, 4.8)); a = fig.add_subplot(211); b = fig.add_subplot(224)
b.sharex(a); a.set_xscale("log"); a.set_xlim(1, 1e12); a.set_ylim(0, 1)
a.set_aspect("equal", adjustable="box"); a.set_yticklabels([])
print(dec(b.get_xticks()))
fig = plt.figure(figsize=(6.4, 4.8))
a = fig.add_axes([.1, .1, .78, .2]); b = fig.add_axes([.1, .4, .33, .2]); c = fig.add_axes([.5, .4, .33, .2])
a.set_xlim(0, 9); b.set_xlim(0, 9); c.sharex(b); b.sharex(a)
print(fl(c.get_xticks()))
fig = plt.figure(figsize=(6.4, 4.8))
a = fig.add_axes([.1, .1, .78, .2]); b = fig.add_axes([.1, .4, .33, .2]); c = fig.add_axes([.5, .4, .33, .2])
b.sharex(a); c.sharex(b); b.set_xscale("log"); b.set_xlim(1, 1e12)
print(dec(b.get_xticks()), dec(c.get_xticks()))
fig = plt.figure(figsize=(6.4, 4.8)); a = fig.add_axes([.1, .1, .70, .2]); b = fig.add_axes([.1, .4, .27, .2])
b.sharex(a); a.tick_params(axis="x", labelsize=25); a.set_xlim(0, 9)
print(fl(b.get_xticks()))
fig = plt.figure(figsize=(6.4, 4.8)); a = fig.add_axes([.1, .1, .78, .15]); b = fig.add_axes([.1, .4, .13, .15])
b.sharex(a); a.set_aspect("equal", adjustable="box"); a.set_ylim(0, 20); a.set_xlim(0, 9)
print(fl(b.get_xticks()))
import io
fig = plt.figure(figsize=(6.4, 4.8)); a = fig.add_subplot(211); b = fig.add_subplot(224)
b.sharex(a); b.set_xscale("log"); b.set_xlim(1, 1e12)
a.tick_params(axis="x", labelbottom=False); a.set_yticks([]); b.set_yticks([])
f = io.StringIO(); fig.savefig(f, format="svg")
print(re.findall(r'dy="-0.55em">([^<]*)<', f.getvalue()))
`]);
  // (matplotlib 3.11.2's, each line: an aspect on the leader no RecursionError; c keeps b's Ticker when b joins a
  // later; a scale set after c joined measures c's box; the leader's 25-point labels; the leader's box after its
  // aspect, about 0.05 wide; the follower's drawn decades those its getter lists)
  assert.deepEqual(out.trim().split("\n"), [
    "[-2, 0, 2, 4, 6, 8, 10, 12, 14]",
    "[0.0, 2.0, 4.0, 6.0, 8.0, 10.0]",
    "[-3, 0, 3, 6, 9, 12, 15] [-3, 0, 3, 6, 9, 12, 15]",
    "[0.0, 2.5, 5.0, 7.5, 10.0]",
    "[0.0, 5.0, 10.0]",
    "['0', '2', '4', '6', '8', '10', '12']",
  ]);
});
