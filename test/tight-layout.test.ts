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

test("tight_layout leaves room for the minor tick labels too (#5018): a minor label as far out as the same major one, less the 1.6 pt their ticks' length and pad differ by", () => {
  // (matplotlib's layout counts every drawn tick's label, major and minor; its minor tick is 2 pt long with a 3.4 pt
  // pad, the major one 3.5 pt with 3.5 pt: at 100 dpi on a 6.4 x 4.8 in figure, 1.6 pt is 1.6/72*100/640 of its
  // width and 1.6/72*100/480 of its height. Its ticks, hidden or not, reach the spine out by their length; minor
  // ticks out of the view or at a major tick aren't drawn.)
  const out = run(`
import json
import matplotlib.pyplot as plt
def run(f):
    fig, ax = plt.subplots()
    ax.plot([0, 1], [0, 1])
    f(ax)
    fig.tight_layout()
    p = ax.get_position()
    plt.close(fig)
    return [p.x0, p.y0, p.x1]
def twin(minor):
    fig, ax = plt.subplots()
    ax.plot([0, 1], [0, 1])
    t = ax.twinx()
    t.set_yticks([])
    t.set_yticks([.5], ["WIDEWIDE"], minor=minor)
    fig.tight_layout()
    return ax.get_position().x1
r = {}
for minor in (True, False):
    k = "minor" if minor else "major"
    r["y " + k] = run(lambda ax: (ax.set_yticks([]), ax.set_yticks([.5], ["WIDE"], minor=minor, rotation=45)))[0]
    r["x " + k] = run(lambda ax: (ax.set_xticks([]), ax.set_xticks([.5], ["WIDE"], minor=minor, rotation=45)))[1]
    r["ylabel " + k] = run(lambda ax: (ax.set_yticks([]), ax.set_yticks([.5], ["WIDEWIDE"], minor=minor), ax.set_ylabel("y")))[0]
    r["twin " + k] = twin(minor)
r["labelrotation"] = run(lambda ax: (ax.set_yticks([]), ax.set_yticks([.5], ["WIDEWIDE"], minor=True), ax.tick_params(axis="y", which="minor", labelrotation=90)))[0]
r["upright"] = run(lambda ax: (ax.set_yticks([]), ax.set_yticks([.5], ["WIDEWIDE"], minor=True)))[0]
r["bare"] = run(lambda ax: ax.set_yticks([]))[0]
r["hidden"] = run(lambda ax: (ax.set_yticks([]), ax.set_yticks([.5], ["WIDE"], minor=True), ax.tick_params(axis="y", which="minor", labelleft=False)))[0]
r["outside"] = run(lambda ax: (ax.set_yticks([]), ax.set_yticks([5], ["WIDE"], minor=True), ax.set_ylim(0, 1)))[0]
r["at major"] = run(lambda ax: (ax.set_yticks([.5], [""]), ax.set_yticks([.5], ["WIDEWIDE"], minor=True)))[0]
print(json.dumps(r))
`);
  const r = JSON.parse(out.trim().split("\n").pop()!);
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 1e-12, `${what}: ${a}, expected ${b}`);
  const dx = 1.6 / 72 * 100 / 640, dy = 1.6 / 72 * 100 / 480;
  const pad = 1.08 * 10 / 72 / 6.4;
  near(r["y minor"], r["y major"] - dx, "turned minor y label");
  near(r["x minor"], r["x major"] - dy, "turned minor x label");
  near(r["ylabel minor"], r["ylabel major"] - dx, "y label beside minor labels");
  near(r["twin minor"], r["twin major"] + dx, "a twin's minor labels on the right");
  assert.ok(r["labelrotation"] < r["upright"], "minor labels turned by tick_params(which='minor', labelrotation=90) are narrower");
  near(r["bare"], pad, "no ticks");
  near(r["hidden"], pad + 2 / 72 * 100 / 640, "hidden minor labels: their ticks only");
  near(r["outside"], pad, "a minor tick out of the view");
  near(r["at major"], pad + 3.5 / 72 * 100 / 640, "a minor tick at a major one");
});

test("tight_layout's minor labels as matplotlib 3.11.1 places them (#8463 review): shared, hidden, turned off or inward, their own size, length, pad, alignment and reset", () => {
  // (each figure's left edge (x0) after tight_layout, and the warnings, against matplotlib 3.11.1's own: a default
  // figure with its major y ticks cleared)
  const out = run(`
import json, warnings
import matplotlib
import matplotlib.pyplot as plt
def run(f, n=1):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        fig, axs = plt.subplots(1, n, sharey=n > 1)
        axs = [axs] if n == 1 else list(axs)
        for ax in axs:
            ax.plot([0, 1], [0, 1])
            ax.set_yticks([])
        f(*axs)
        fig.tight_layout()
    r = [ax.get_position().x0 for ax in axs]
    plt.close(fig)
    return [r[0] if n == 1 else r[0], len(w)]
def tp(**k):
    return lambda ax: (ax.set_yticks([.5], minor=True), ax.tick_params(axis="y", which="minor", **k))
r = {}
r["sharey"] = run(lambda l, rt: rt.set_yticks([.5], ["W" * 25], minor=True), 2)
r["left=False"] = run(tp(left=False))
r["direction in"] = run(tp(direction="in"))
with matplotlib.rc_context({"ytick.minor.size": 700}):
    r["long, off"] = run(tp(left=False, labelleft=False))
r["visible=False"] = run(lambda ax: ax.set_yticks([.5], ["W" * 65], minor=True, visible=False))
with matplotlib.rc_context({"ytick.labelleft": False}):
    r["rc labelleft"] = run(lambda ax: ax.set_yticks([.5], ["W" * 65], minor=True))
r["major labelsize"] = run(lambda ax: (ax.set_yticks([.5], ["W" * 30], minor=True), ax.tick_params(axis="y", which="major", labelsize=30)))
r["length, pad"] = run(lambda ax: (ax.set_yticks([.5], ["WIDEWIDE"], minor=True), ax.tick_params(axis="y", which="minor", length=16, pad=20)))
with matplotlib.rc_context({"ytick.minor.size": 16, "ytick.minor.pad": 20}):
    fig, ax = plt.subplots()
    ax.plot([0, 1], [0, 1])
    ax.set_yticks([])
    ax.set_yticks([.5], ["WIDEWIDE"], minor=True)
fig.tight_layout()
r["rc length, pad"] = [ax.get_position().x0, 0]
r["ha left"] = run(lambda ax: ax.set_yticks([.5], ["WIDEWIDE"], minor=True, horizontalalignment="left"))
r["anchor"] = run(lambda ax: ax.set_yticks([.5], ["WIDEWIDE"], minor=True, rotation=45, rotation_mode="anchor"))
r["reset"] = run(lambda ax: (ax.set_yticks([.5], ["WIDEWIDE"], minor=True), ax.tick_params(axis="y", which="minor", labelleft=False),
                             ax.tick_params(axis="y", which="minor", reset=True)))
r["nan, empty"] = run(lambda ax: (ax.set_yticks([.5], [""], minor=True, rotation=float("nan")), ax.set_ylabel("Quantity")))
print(json.dumps(r))
`);
  const r = JSON.parse(out.trim().split("\n").pop()!);
  const want: Record<string, number> = {
    "sharey": 0.582031, "left=False": 0.023438, "direction in": 0.023438, "long, off": 0.023438,
    "visible=False": 0.027778, "rc labelleft": 0.027778, "major labelsize": 0.691406, "length, pad": 0.220313,
    "rc length, pad": 0.220313, "ha left": 0.035156, "anchor": 0.124955, "reset": 0.153906, "nan, empty": 0.066238,
  };
  const bad = Object.entries(want).filter(([k, v]) => !(Math.abs(r[k][0] - v) <= 1e-6) || r[k][1] !== 0)
    .map(([k, v]) => `${k}: ours ${JSON.stringify(r[k])}, matplotlib ${v} with no warning`);
  assert.deepEqual(bad, []);
});
