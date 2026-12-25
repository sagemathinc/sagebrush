import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// matplotlib's tight_layout and subplots_adjust, compared with what matplotlib 3.11 does with the same figures
// (test/tight_layout_cases.py; matplotlib's side recorded by test/tight_layout_oracle_gen.py into
// test/tight-layout-oracle.json): every Axes' position after the layout within 1e-9 of the figure, its ticks the same, and the same warnings. And the text sizes the layout is computed from: each
// sample text as wide and as tall as matplotlib's Agg renderer measures it, exactly.
const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const oracle = JSON.parse(readFileSync(join(ROOT, "test", "tight-layout-oracle.json"), "utf8"));

const run = (program: string) => execFileSync(process.execPath, [CLI, "-c", program], { encoding: "utf8", maxBuffer: 64 << 20 });

test("tight_layout and subplots_adjust place the subplots where matplotlib does, with its ticks and warnings", () => {
  const C = readFileSync(join(ROOT, "test", "tight_layout_cases.py"), "utf8");
  const program = `
import json, warnings
ns = {}
exec(${JSON.stringify(C)}, ns)
for cid, code in ns["CASES"]:
    g = {}
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            exec(ns["PRELUDE"] + code, g)
        print("@@" + json.dumps([cid, {"out": g["out"], "warnings": [str(x.message) for x in w]}]))
    except Exception as e:
        print("@@" + json.dumps([cid, {"error": "%s: %s" % (type(e).__name__, e)}]))
`;
  const got: Record<string, any> = {};
  for (const line of run(program).split("\n")) {
    if (line.startsWith("@@")) {
      const [cid, out] = JSON.parse(line.slice(2));
      got[cid] = out;
    }
  }
  assert.deepEqual(Object.keys(got).sort(), Object.keys(oracle.rows).sort());
  const bad: string[] = [];
  for (const [cid, want] of Object.entries(oracle.rows) as [string, any][]) {
    const ours = got[cid];
    if (ours.error) { bad.push(`${cid}: ${ours.error}`); continue; }
    assert.deepEqual(ours.warnings, want.warnings, `${cid}: warnings`);
    if (ours.out.length !== want.out.length) { bad.push(`${cid}: ${ours.out.length} Axes, matplotlib ${want.out.length}`); continue; }
    const tol = 1e-9;
    want.out.forEach((w: any, i: number) => {
      const o = ours.out[i];
      w.pos.forEach((v: number, k: number) => {
        if (!(Math.abs(v - o.pos[k]) <= tol)) bad.push(`${cid} Axes ${i} pos[${k}]: matplotlib ${v}, ours ${o.pos[k]}`);
      });
      for (const a of ["xticks", "yticks"]) {
        if (w[a] === null && o[a] === null) continue;
        const same = w[a] !== null && o[a] !== null && w[a].length === o[a].length && w[a].every((v: number, k: number) => Math.abs(v - o[a][k]) <= 1e-9 * Math.max(1, Math.abs(v)));
        if (!same) bad.push(`${cid} Axes ${i} ${a}: matplotlib ${JSON.stringify(w[a])}, ours ${JSON.stringify(o[a])}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

test("text is as wide and as tall as matplotlib's Agg renderer measures it (the sizes tight_layout lays out with)", () => {
  const program = `
import json
from matplotlib._tight_layout import text_metrics
texts = json.loads(${JSON.stringify(JSON.stringify(oracle.texts))})
print("@@" + json.dumps([list(text_metrics(s, size, 100)) for s, size, w, a, d in texts]))
`;
  const line = run(program).split("\n").find((l) => l.startsWith("@@"))!;
  const ours: number[][] = JSON.parse(line.slice(2));
  const bad = (oracle.texts as [string, number, number, number, number][])
    .map(([s, size, w, a, d], i) => [s, size, [w, a, d], ours[i]] as const)
    .filter(([, , want, got]) => want.some((v, k) => v !== got[k]))
    .map(([s, size, want, got]) => `${JSON.stringify(s)} at ${size} pt: matplotlib ${want}, ours ${got}`);
  assert.deepEqual(bad, []);
});

test("subplots_adjust refuses left at or past right and bottom at or past top, and tight_layout a keyword it hasn't, as matplotlib does", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig = plt.figure()
for kw in ({"left": 0.6, "right": 0.5}, {"bottom": 0.9, "top": 0.9}):
    try:
        fig.subplots_adjust(**kw)
        print("no error")
    except ValueError as e:
        print("ValueError:", e)
for f in (lambda: fig.tight_layout(padding=1), lambda: plt.tight_layout(padding=1)):
    try:
        f()
        print("no error")
    except TypeError as e:
        print("TypeError:", e)
`);
  assert.equal(out, "ValueError: left cannot be >= right\nValueError: bottom cannot be >= top\n" +
    "TypeError: Figure.tight_layout() got an unexpected keyword argument 'padding'\nTypeError: tight_layout() got an unexpected keyword argument 'padding'\n");
});

test("labels for fixed ticks must match their number, as matplotlib's FixedLocator checks (set_xticklabels, set_yticklabels, set_xticks(labels=)); no labels at all leaves them unlabelled", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.set_xticks([0, 0.5, 1])
for f in (lambda: ax.set_xticklabels(["A"]), lambda: ax.set_yticks([0, 1], labels=["a"])):
    try:
        f()
        print("no error")
    except ValueError as e:
        print("ValueError:", e)
ax.set_xticklabels(["A", "B", "C"])
print([t.get_text() for t in ax.get_xticklabels()])
ax.set_xticklabels([])
ax.set_yticks([0, 1], labels=[])
print([t.get_text() for t in ax.get_xticklabels()], [t.get_text() for t in ax.get_yticklabels()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "ValueError: The number of FixedLocator locations (3), usually from a call to set_ticks, does not match the number of labels (1).",
    "ValueError: The number of FixedLocator locations (2), usually from a call to set_ticks, does not match the number of labels (1).",
    "['A', 'B', 'C']",
    "['', '', ''] ['', '']",
  ]);
});

// (the expected lines are what CPython 3.14.10's Matplotlib 3.11.1 prints for the same program)
test("a grid's errors, cells and Axes chosen again are matplotlib's: ratios of a wrong length or given twice, unknown keywords, indices out of the grid", () => {
  const out = run(`
import matplotlib.pyplot as plt
from matplotlib.gridspec import GridSpec, GridSpecFromSubplotSpec
def t(f):
    try:
        r = f()
        print("ok", type(r).__name__)
    except Exception as e:
        print(type(e).__name__, e)
fig = plt.figure()
g = fig.add_gridspec(2, 3)
t(lambda: plt.subplots(2, 1, height_ratios=[1, 2, 3]))
t(lambda: plt.subplots(2, 1, width_ratios=[1, 2, 3]))
t(lambda: plt.subplots(2, 1, height_ratios=[1, 2], gridspec_kw={"height_ratios": [1, 2]}))
t(lambda: plt.subplots(2, 1, gridspec_kw={"left": 0.9, "right": 0.5}))
t(lambda: plt.subplots(2, 1, gridspec_kw={"nope": 1}))
t(lambda: GridSpec(0, 2))
t(lambda: GridSpec(2, 1.5))
t(lambda: g[2, 0]); t(lambda: g[0, -4]); t(lambda: g[6]); t(lambda: g[1:1]); t(lambda: g[0, 0, 0])
t(lambda: g.update(nope=1))
t(lambda: GridSpecFromSubplotSpec(1, 1, g))
t(lambda: GridSpec(1, 1).subplots())
t(lambda: g.subplots(sharex="x"))
t(lambda: g.subplots(bogus=1))
t(lambda: g[0].subgridspec(1, 2).update(wspace=0))
t(lambda: g[0, 1:].get_position(fig))
print(g[0, 1:] == g[0, 1:], g[0, 1:] == g[0, 1], g[1, 1:].rowspan, g[1, 1:].colspan, g.get_geometry())
print([[float(v) for v in x] for x in g.get_grid_positions(fig)])
a = fig.add_subplot(2, 3, (1, 2))
print(plt.subplot(2, 3, (1, 2)) is a, len(fig.axes), plt.subplot(g[0, :2]) is a, len(fig.axes))
print(g.subplots(squeeze=False).shape, GridSpec(1, 3, figure=fig).subplots().shape, type(GridSpec(1, 1, figure=fig).subplots()).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "ValueError Expected the given number of height ratios to match the number of rows of the grid",
    "ValueError Expected the given number of width ratios to match the number of columns of the grid",
    "ValueError 'height_ratios' must not be defined both as parameter and as key in 'gridspec_kw'",
    "ValueError left cannot be >= right",
    "TypeError GridSpec.__init__() got an unexpected keyword argument 'nope'",
    "ValueError Number of rows must be a positive integer, not 0",
    "ValueError Number of columns must be a positive integer, not 1.5",
    "IndexError index 2 is out of bounds for axis 0 with size 2",
    "IndexError index -4 is out of bounds for axis 1 with size 3",
    "IndexError index 6 is out of bounds for GridSpec with size 6",
    "IndexError GridSpec slice would result in no space allocated for subplot",
    "ValueError Unrecognized subplot spec",
    "TypeError GridSpec.update() got an unexpected keyword argument 'nope'",
    "TypeError subplot_spec must be type SubplotSpec, usually from GridSpec, or axes.get_subplotspec.",
    "ValueError GridSpec.subplots() only works for GridSpecs created with a parent figure",
    "ValueError 'x' is not a valid value for sharex. Supported values are 'all', 'row', 'col', 'none', False, True",
    "TypeError GridSpecBase.subplots() got an unexpected keyword argument 'bogus'",
    "AttributeError 'GridSpecFromSubplotSpec' object has no attribute 'update'",
    "ok Bbox",
    "True False range(1, 2) range(1, 3) (2, 3)",
    "[[0.53, 0.10999999999999999], [0.88, 0.46], [0.125, 0.3985294117647059, 0.6720588235294118], [0.3529411764705882, 0.6264705882352941, 0.9]]",
    "False 1 False 1",
    "(2, 3) (3,) Axes",
  ]);
});

test("subplots with ratios is drawn in the boxes matplotlib gives it, not in equal cells", () => {
  const out = run(`
import io, re
import matplotlib.pyplot as plt
fig, axs = plt.subplots(2, 2, height_ratios=[3, 1], gridspec_kw={"width_ratios": [1, 2], "hspace": 0})
for ax in axs.flat:
    ax.plot([0, 1], [0, 1])
f = io.StringIO()
fig.savefig(f, format="svg")
svg = f.getvalue()
W, H = (float(v) for v in re.search(r'viewBox="0 0 ([0-9.]+) ([0-9.]+)"', svg).groups())
for ax, box in zip(axs.flat, re.findall(r'data-box="([^"]+)"', svg)):
    l, t, w, h = (float(v) for v in box.split())
    b = ax.get_position()
    print([abs(p - q) < 1e-4 for p, q in zip((b.x0, b.y0, b.width, b.height), (l / W, 1 - (t + h) / H, w / W, h / H))], round(b.width, 3), round(b.height, 4))
`);
  assert.equal(out, "[True, True, True, True] 0.235 0.5775\n[True, True, True, True] 0.47 0.5775\n" +
    "[True, True, True, True] 0.235 0.1925\n[True, True, True, True] 0.47 0.1925\n");
});

// (the expected lines are what CPython 3.14.10's Matplotlib 3.11.1 prints for the same program)
test("a place over several cells is told by its two ends, its errors and arrays are matplotlib's, and gs.subplots hands its options on", () => {
  const out = run(`
import matplotlib.pyplot as plt
a, b, c = plt.subplot(2, 2, (2, 3)), plt.subplot(2, 2, (1, 4)), plt.subplot(2, 2, (2, 3))
print(a is b, a is c, plt.subplot(2, 2, (1, 1)) is plt.subplot(2, 2, 1), len(plt.gcf().axes))
def t(f):
    try:
        print("ok", f())
    except Exception as e:
        print(type(e).__name__, e)
for k in (1,), (1, 1.5), 1.5, 0, (1, 2, 3):
    t(lambda: plt.figure().add_subplot(2, 2, k))
t(lambda: plt.subplots(1, 2, gridspec_kw={"figure": None}))
fig = plt.figure()
g = fig.add_gridspec(2, 2)
print([p.shape for p in g.get_grid_positions(fig)], g[0].get_position(figure=fig).x0)
axs = g.subplots(sharex=True, sharey="row", squeeze=False, subplot_kw={"title": "hello", "facecolor": "red"})
axs[0, 0].set_xlim(3, 7)
axs[1, 0].set_ylim(2, 5)
print(axs[1, 1].get_title(), axs[1, 1].get_facecolor(), [float(v) for v in axs[1, 1].get_xlim() + axs[1, 1].get_ylim() + axs[0, 1].get_ylim()])
print(fig.add_gridspec(1, 1).subplots(subplot_kw={"projection": "3d"}).name, fig.add_gridspec(1, 1).subplots(squeeze=False).shape)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "False True True 3",
    "ValueError num must be an integer with 1 <= num <= 4, not (1,)",
    "ValueError Subplot specifier tuple must contain integers, not (1, 1.5)",
    "ValueError num must be an integer with 1 <= num <= 4, not 1.5",
    "ValueError num must be an integer with 1 <= num <= 4, not 0",
    "ValueError num must be an integer with 1 <= num <= 4, not (1, 2, 3)",
    "TypeError matplotlib.figure.FigureBase.add_gridspec() got multiple values for keyword argument 'figure'",
    "[(2,), (2,), (2,), (2,)] 0.125",
    "hello (1.0, 0.0, 0.0, 1.0) [3.0, 7.0, 2.0, 5.0, 0.0, 1.0]",
    "3d (1, 1)",
  ]);
});
