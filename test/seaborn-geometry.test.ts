import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

test("seaborn.load_dataset reads seaborn's URL through the folder's data snapshot, with the dataset's level orders", () => {
  // (a made-up tips.csv, pinned at seaborn's URL in a snapshot of this folder; another dataset isn't pinned)
  const dir = mkdtempSync(join(work, "data-"));
  const body = Buffer.from("total_bill,tip,sex,smoker,day,time,size\n10.0,1.0,Female,No,Sun,Dinner,2\n" +
    "12.5,2.0,Male,Yes,Thur,Lunch,3\n20.0,3.5,Male,No,Sat,Dinner,2\n8.0,1.5,Female,Yes,Fri,Lunch,1\n");
  const sha = createHash("sha256").update(body).digest("hex");
  const url = "https://raw.githubusercontent.com/mwaskom/seaborn-data/master/tips.csv";
  const snap = join(dir, ".sagebrush-data");
  mkdirSync(join(snap, "blobs", "sha256", sha.slice(0, 2)), { recursive: true });
  writeFileSync(join(snap, "blobs", "sha256", sha.slice(0, 2), sha), body);
  const entry = { endpoint: "import", url, method: "GET", status: 200, fetched_at: "2026-11-23T00:00:00Z", sha256: sha,
    size: body.length, content_type: "text/csv", via: "import", source: "raw.githubusercontent.com", terms: "test",
    recorded_by: "test" };
  writeFileSync(join(snap, "snapshot.json"), JSON.stringify({ format: "sagebrush-data", version: 1, revision: 1,
    entries: { ["GET " + url]: entry } }));
  const out = run(`
import seaborn as sns
from urllib.error import URLError
tips = sns.load_dataset("tips")
print(tips.shape, list(tips.columns), tips["tip"].tolist())
ax = sns.barplot(data=tips, x="day", y="tip", errorbar=None)
print([t.get_text() for t in ax.get_xticklabels()])
try:
    sns.load_dataset("penguins")
except URLError as e:
    print("URLError", e.reason)
try:
    sns.load_dataset(tips)
except TypeError as e:
    print("TypeError", str(e)[:58])
`, dir, ["--data-root", dir]);
  assert.equal(out, [
    "(4, 7) ['total_bill', 'tip', 'sex', 'smoker', 'day', 'time', 'size'] [1.0, 2.0, 3.5, 1.5]",
    // (seaborn makes day an ordered categorical: Thur, Fri, Sat, Sun, whatever the rows' order)
    "['Thur', 'Fri', 'Sat', 'Sun']",
    "URLError seaborn's example dataset 'penguins' is downloaded from " +
      "https://raw.githubusercontent.com/mwaskom/seaborn-data/master/penguins.csv, which Sagebrush can't do here " +
      "(not-pinned: not in this folder's snapshot: https://raw.githubusercontent.com/mwaskom/seaborn-data/master/penguins.csv)",
    "TypeError This function accepts only strings (the name of an example",
    "",
  ].join("\n"));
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

test("scatterplot as seaborn 0.13.2 where Codex's round 1 probed: missing and empty data, markers and colors refused, a legend of every labelled artist", () => {
  // (the expected text is what CPython 3.14.10 prints with seaborn 0.13.2, pandas 3.1.1 and matplotlib 3.11.1)
  const out = run(`import warnings
import matplotlib.pyplot as plt
import seaborn as sns
def texts(ax):
    lg = ax.get_legend()
    return None if lg is None else [t.get_text() for t in lg.get_texts()]
def go(tag, **kw):
    plt.close("all")
    fig, ax = plt.subplots()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            sns.scatterplot(ax=ax, **kw)
            print(tag, "ok", texts(ax), ax.get_xlim() == (0.0, 1.0))
        except Exception as e:
            print(tag, type(e).__name__, str(e)[:120])
        for x in w:
            print("   warn", type(x.message).__name__, str(x.message).strip()[:100])
X = dict(x=[0, 1], y=[0, 1])
go("style all missing", style=[None, None], **X)
go("x all missing", x=[None, None], y=[0, 1], style=["a", "b"])
go("size empty", size=[], **X)
go("style empty", style=[], **X)
go("marker q", style=["a", "b"], markers=["q", "x"], **X)
go("markers empty", style=["a", "b"], markers=[], **X)
go("c list", style=["a", "b"], c=["red", "green"], **X)
go("label None", size=[1, 2], label=None, **X)
plt.close("all"); fig, ax = plt.subplots(); ax.plot([0, 1], [1, 0], label="prior"); sns.scatterplot(style=["a", "b"], ax=ax, **X); print("prior", texts(ax))
plt.close("all"); fig, ax = plt.subplots(); sns.scatterplot(style=["a", "b"], ax=ax, **X); ax.legend(loc="lower left"); print("relegend", texts(ax))
plt.close("all"); fig, ax = plt.subplots(); sns.scatterplot(style=["a", "b"], ax=ax, **X); sns.scatterplot(style=["c", "d"], ax=ax, x=[2, 3], y=[2, 3]); print("twice", texts(ax))
plt.close("all"); fig, ax = plt.subplots(); sns.scatterplot(style=["_a", "b"], ax=ax, **X); print("underscore", texts(ax))
plt.close("all"); fig, ax = plt.subplots(); ax.plot([0, 1], [1, 0], label="prior"); sns.scatterplot(hue=["a", "b"], ax=ax, **X); print("prior hue", texts(ax))
`);
  assert.equal(out, `style all missing ok None False
x all missing ok None False
size empty ok None False
style empty ok None False
marker q ValueError Unrecognized marker style 'q'
markers empty KeyError 'marker'
   warn UserWarning The markers list has fewer values (0) than needed (2) and will cycle, which may produce an uninterpr
c list ValueError ['red', 'green'] is not a valid value for color: supported inputs are (r, g, b) and (r, g, b, a) 0-1 float tuples; '#rrg
label None TypeError seaborn.utils._scatter_legend_artist() got multiple values for keyword argument 'label'
prior ['prior', 'a', 'b']
relegend ['a', 'b']
twice ['a', 'b', 'c', 'd']
underscore ['b']
prior hue ['prior', 'a', 'b']
`);
});
