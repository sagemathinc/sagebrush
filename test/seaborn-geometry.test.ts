import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// What Sagebrush's seaborn draws for scatterplot, barplot and heatmap, compared with what seaborn 0.13.2 draws for the
// same cases
// (test/seaborn_geometry_cases.py; seaborn's side recorded by test/seaborn_oracle_gen.py into
// test/seaborn-oracle.json): the points, bars, cells and lines, their colors, sizes and edges, the axes'
// limits, ticks and labels, and the legends' titles and entries.  Numbers agree within 1e-9 absolute for
// magnitudes below 1 and 1e-9 relative otherwise; colors to the byte they are drawn as.
const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const oracle: Record<string, any> = JSON.parse(readFileSync(join(ROOT, "test", "seaborn-oracle.json"), "utf8")).rows;

let pkgset = "";
let work = "";
test.before(() => {
  work = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "sb-seaborn-geom-"));
  const id = execFileSync(process.execPath, [join(ROOT, "scripts", "optional-packages.mjs"), "build", "--out", work, "pandas"],
    { encoding: "utf8" }).trim().split("\n").pop()!;
  pkgset = join(work, "pkgset", id + ".json");
});
test.after(() => rmSync(work, { recursive: true, force: true }));

const run = (program: string, cwd?: string, extra: string[] = []) =>
  execFileSync(process.execPath, [CLI, "--pkgset", pkgset, ...extra, "-c", program],
    { encoding: "utf8", cwd: cwd ?? work, maxBuffer: 64 << 20 });

function compare(want: any, got: any, path: string, bad: string[]) {
  if (want === null && got === null) return;
  if (Array.isArray(want) && Array.isArray(got)) {
    if (want.length !== got.length) { bad.push(`${path}: ${want.length} items, ours ${got.length}`); return; }
    want.forEach((w, i) => compare(w, got[i], `${path}[${i}]`, bad));
    return;
  }
  if (want && typeof want === "object" && got && typeof got === "object") {
    for (const k of new Set([...Object.keys(want), ...Object.keys(got)])) {
      if (!(k in got)) bad.push(`${path}.${k}: missing on ours`);
      else if (!(k in want)) bad.push(`${path}.${k}: extra on ours`);
      else compare(want[k], got[k], `${path}.${k}`, bad);
    }
    return;
  }
  if (typeof want === "number" && typeof got === "number") {
    if (Math.abs(want - got) <= 1e-9 * Math.max(1, Math.abs(want))) return;
    // (a color channel: equal as drawn, a byte)
    if (/\.(face|edge|color)\b|\.texts\[/.test(path) && Math.round(want * 255) === Math.round(got * 255)) return;
  } else if (want === got) return;
  bad.push(`${path}: seaborn ${JSON.stringify(want)}, ours ${JSON.stringify(got)}`);
}

test("seaborn's scatterplot, barplot and heatmap draw what seaborn draws", () => {
  const C = readFileSync(join(ROOT, "test", "seaborn_geometry_cases.py"), "utf8");
  // (each case in a namespace of its own, after the primitives' readers and the data)
  const program = `
import json
ns = {}
exec(${JSON.stringify(C)}, ns)
for cid, code in ns["CASES"]:
    g = {}
    try:
        exec(ns["OURS_PRELUDE"] + ns["DATA"] + code, g)
        print("@@" + json.dumps([cid, g["out"]]))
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
  assert.deepEqual(Object.keys(got).sort(), Object.keys(oracle).sort());
  const bad: string[] = [];
  for (const cid of Object.keys(oracle)) {
    const want = { ...oracle[cid] };
    // (a heatmap's colors are compared, not the values matplotlib keeps beside them)
    if (cid.startsWith("heat")) { delete want.values; delete want.clim; }
    compare(want, got[cid], cid, bad);
  }
  assert.deepEqual(bad, []);
});

test("seaborn's palettes and contexts: color_palette, set_palette (and as a with-block), set_context, set_theme's, reset_defaults", () => {
  // (as seaborn 0.13.2 gives them: its named palettes' colors, a colormap's evenly spaced inside it, its plotting
  // contexts' sizes)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import matplotlib.pyplot as plt
import seaborn as sns
cycle = lambda: plt.rcParams["axes.prop_cycle"].by_key()["color"]
print(sns.color_palette("deep", 3).as_hex(), sns.color_palette("viridis", 3).as_hex())
sns.set_palette("muted")
print(sns.color_palette(n_colors=2).as_hex())
with sns.color_palette("bright", 2):
    print(len(cycle()))
print(len(cycle()))
sns.set_context("talk", font_scale=1.2, rc={"lines.linewidth": 3, "axes.facecolor": "pink"})
print(plt.rcParams["font.size"], plt.rcParams["xtick.labelsize"], plt.rcParams["lines.linewidth"], plt.rcParams["axes.linewidth"])
try:
    sns.set_context("huge")
except ValueError as e:
    print("ValueError", e)
sns.set_theme(palette="pastel")
print(plt.rcParams["font.size"], sns.color_palette(n_colors=1).as_hex(), sns.despine())
sns.reset_defaults()
print(plt.rcParams["font.size"], sns.color_palette(n_colors=1).as_hex())
`], { encoding: "utf8" });
  assert.equal(out, [
    "['#4c72b0', '#dd8452', '#55a868'] ['#3b528b', '#21918c', '#5ec962']",
    "['#4878d0', '#ee854a']",
    "2",
    "10",
    "21.599999999999998 19.8 3.0 1.875",
    "ValueError context must be in paper, notebook, talk, poster",
    "12.0 ['#a1c9f4'] None",
    "10.0 ['#1f77b4']",
    "",
  ].join("\n"));
});

test("seaborn.color_palette refuses by name the palettes seaborn has and Sagebrush doesn't yet, and still rejects unknown names", () => {
  // (seaborn 0.13.2 draws all of the first eight; the husl, light: and dark: ones are drawn here too (their colors are
  // test/seaborn-oracle.json's "palettes-husl-light-dark" case), the others raise NotImplementedError naming the
  // palette and those that are here; an unknown name is seaborn's ValueError, as the "palettes" case checks too)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import seaborn as sns
for a in [("husl", 5), ("light:b", 3), ("dark:r", 3), ("mako_r", 3), ("vlag", 3), ("flare", 3), ("crest", 3),
          ("husl_d", 3), ("nope",), ("JET",)]:
    try:
        sns.color_palette(*a)
        print(a[0], "drawn")
    except NotImplementedError as e:
        m = str(e)
        print(a[0], "NotImplementedError", m.split(" (its palettes here")[0], "husl" in m and "not yet mako" in m)
    except ValueError as e:
        print(a[0], "ValueError", e)
`], { encoding: "utf8" });
  assert.equal(out, [
    "husl drawn",
    "light:b drawn",
    "dark:r drawn",
    "mako_r NotImplementedError seaborn.color_palette('mako_r') True",
    "vlag NotImplementedError seaborn.color_palette('vlag') True",
    "flare NotImplementedError seaborn.color_palette('flare') True",
    "crest NotImplementedError seaborn.color_palette('crest') True",
    // (name_d blends two of the palette's colors: husl's, drawn)
    "husl_d drawn",
    "nope ValueError 'nope' is not a valid palette name",
    "JET ValueError No.",
    "",
  ].join("\n"));
});

test("seaborn.heatmap's frame mask goes by its labels: other labels are refused, not applied by position (#4779)", () => {
  // (seaborn 0.13.2 raises this ValueError for a mask indexed ["B", "A"] over data indexed ["A", "B"]; a mask whose
  // columns differ is refused too rather than applied by position; an array's labels are its positions)
  const out = run(`
import numpy as np, pandas as pd, seaborn as sns, matplotlib.pyplot as plt
d = pd.DataFrame([[1.0, 2.0], [3.0, 4.0]], index=["A", "B"], columns=["x", "y"])
a = np.array([[1.0, 2.0], [3.0, 4.0]])
b = [[True, False], [False, False]]
ix = pd.qcut([0.0, 1.0, 2.0, 3.0], 2).categories
for data, m in [(d, pd.DataFrame(b, index=["B", "A"], columns=["x", "y"])),
                (d, pd.DataFrame(b, index=["A", "B"], columns=["y", "x"])),
                (d, pd.DataFrame(b, index=["A", "B"], columns=["x", "y"])),
                (d, np.array(b)),
                (a, pd.DataFrame(b)),
                (a, pd.DataFrame(b, index=["a", "b"])),
                (a, np.zeros((2, 3), dtype=bool)),
                (pd.DataFrame([[1], [2]], index=pd.Index([None, "A"], dtype=object)),
                 pd.DataFrame([[True], [False]], index=pd.Index([float("nan"), "A"], dtype=object))),
                (pd.DataFrame([[1], [2]], index=pd.Index([float("nan"), "A"], dtype=object)),
                 pd.DataFrame([[True], [False]], index=pd.Index([np.float32("nan"), "A"], dtype=object))),
                (pd.DataFrame([[1], [2]], index=ix),
                 pd.DataFrame([[True], [False]], index=pd.Index(list(ix), dtype=object)))]:
    plt.close("all")
    try:
        ax = sns.heatmap(data, mask=m, annot=True, cbar=False)
        print([t.string for t in ax._prims if type(t).__name__ == "Text"])
    except ValueError as e:
        print("ValueError", e)
`);
  assert.equal(out, [
    "ValueError Mask must have the same index and columns as data.",
    "ValueError Mask must have the same index and columns as data.",
    "['2', '3', '4']",
    "['2', '3', '4']",
    "['2', '3', '4']",
    "ValueError Mask must have the same index and columns as data.",
    "ValueError Mask must have the same shape as data.",
    // (missing labels match missing labels, None and NaN alike, as pandas' Index.equals; an IntervalIndex matches no
    // object Index of the same intervals: seaborn 0.13.2's, per the review of #9839)
    "['2']",
    "['2']",
    "ValueError Mask must have the same index and columns as data.",
    "",
  ].join("\n"));
});
