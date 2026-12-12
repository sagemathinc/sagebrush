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

test("seaborn's desat and saturation outside [0, 1] are desaturate's ValueError, as seaborn 0.13.2's (#4777)", () => {
  // (seaborn's desaturate(color, prop) raises for prop outside [0, 1], NaN too; 0 and 1 are drawn. color_palette's
  // and set_palette's desat reach it always, barplot's saturation only below 1, so 1.5 is drawn as is)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import seaborn as sns
for d in [2, -1, 1.0000001, float("nan"), float("inf"), 0, 1, 0.5]:
    try:
        print(d, sns.color_palette("deep", 1, desat=d).as_hex())
    except ValueError as e:
        print(d, "ValueError", e)
try:
    sns.set_palette("deep", 2, desat=3)
except ValueError as e:
    print("set_palette ValueError", e)
for s in [-0.5, 1.5]:
    try:
        sns.barplot(x=["a", "b"], y=[1, 2], hue=["a", "b"], saturation=s)
        print("barplot", s, "drawn")
    except ValueError as e:
        print("barplot", s, "ValueError", e)
`], { encoding: "utf8" });
  assert.equal(out, [
    "2 ValueError prop must be between 0 and 1",
    "-1 ValueError prop must be between 0 and 1",
    "1.0000001 ValueError prop must be between 0 and 1",
    "nan ValueError prop must be between 0 and 1",
    "inf ValueError prop must be between 0 and 1",
    "0 ['#7e7e7e']",
    "1 ['#4c72b0']",
    "0.5 ['#657897']",
    "set_palette ValueError prop must be between 0 and 1",
    "barplot -0.5 ValueError prop must be between 0 and 1",
    "barplot 1.5 drawn",
    "",
  ].join("\n"));
});

test("seaborn checks desat and saturation as seaborn 0.13.2 does: before cycling or reading a color, and not without rows (#4777, review)", () => {
  // (seaborn 0.13.2, run on the same program, prints the same lines up to the faces; its faces are the same colors:
  // color_palette desaturates the palette's own colors before cycling them to n_colors, and checks desat before it
  // reads one; the categorical plots read neither the color nor the saturation when there are no rows (a NaN row is
  // a row), desaturate only a filled face, and a filled box's or violin's face too)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import io, re, seaborn as sns, matplotlib.pyplot as plt
nan = float("nan")
def run(name, f):
    try:
        r = f()
        print(name, "drawn" if hasattr(r, "plot") else r)
    except ValueError as e:
        print(name, "ValueError", e)
    plt.close("all")
for n in (0, -1):
    run("color_palette n=%d" % n, lambda: sns.color_palette("deep", n, desat=-1))
run("color_palette None n=0", lambda: sns.color_palette(None, 0, desat=-1))
run("color_palette list n=0", lambda: sns.color_palette(["red"], 0, desat=-1))
run("color_palette hls n=0", lambda: sns.color_palette("hls", 0, desat=-1))
run("color_palette cycled", lambda: sns.color_palette(["red", "#00ff00"], 3, desat=0.5).as_hex())
run("color_palette -0.0", lambda: sns.color_palette("deep", 1, desat=-0.0).as_hex())
sns.set_palette("deep", 2)
run("set_palette n=0", lambda: sns.set_palette("deep", 0, desat=-1))
print("cycle kept", sns.color_palette().as_hex())
run("color_palette bad", lambda: sns.color_palette(["bad-color"], desat=-1))
run("color_palette bad 0.5", lambda: sns.color_palette(["bad-color"], desat=0.5))
for f in (sns.barplot, sns.boxplot, sns.violinplot):
    k = f.__name__
    run(k + " no rows", lambda: f(x=[], y=[], saturation=-0.5))
    run(k + " no rows, wide", lambda: f({"a": []}, saturation=-0.5))
    run(k + " a NaN row", lambda: f(x=["a"], y=[nan], saturation=-0.5))
    run(k + " -0.5", lambda: f(x=["a", "a", "a"], y=[1, 2, 4], saturation=-0.5))
    run(k + " unfilled -0.5", lambda: f(x=["a", "a", "a"], y=[1, 2, 4], saturation=-0.5, fill=False))
    run(k + " bad color", lambda: f(x=["a"], y=[1], color="bad-color", saturation=-0.5))
run("barplot list empty", lambda: sns.barplot([], saturation=-0.5))
run("barplot palette bad", lambda: sns.barplot(x=["a"], y=[1], hue=["a"], palette={"a": "bad-color"}, saturation=-0.5))
def fills(f, **kw):
    fig, ax = plt.subplots()
    f(x=["a", "a", "b"], y=[1, 2, 4], ax=ax, **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    plt.close(fig)
    return sorted(set(re.findall(r'fill="(#[0-9a-f]{6})"', b.getvalue())) - {"#ffffff", "#eaeaf2"})
for f in (sns.barplot, sns.boxplot, sns.violinplot):
    print(f.__name__, "faces", fills(f, color="red", saturation=0.5), fills(f, color="red", saturation=0.5, fill=False),
          fills(f, color="red", saturation=1.5) == fills(f, color="red", saturation=1))
print("barplot hue faces", fills(sns.barplot, hue=["a", "a", "b"], palette={"a": "red", "b": "blue"}, saturation=0.5))
`], { encoding: "utf8" });
  assert.equal(out, [
    "color_palette n=0 ValueError prop must be between 0 and 1",
    "color_palette n=-1 ValueError prop must be between 0 and 1",
    "color_palette None n=0 ValueError prop must be between 0 and 1",
    "color_palette list n=0 ValueError prop must be between 0 and 1",
    "color_palette hls n=0 []",
    "color_palette cycled ['#bf4040', '#40bf40', '#bf4040']",
    "color_palette -0.0 ['#7e7e7e']",
    "set_palette n=0 ValueError prop must be between 0 and 1",
    "cycle kept ['#4c72b0', '#dd8452']",
    "color_palette bad ValueError prop must be between 0 and 1",
    "color_palette bad 0.5 ValueError Invalid RGBA argument: 'bad-color'",
    "barplot no rows drawn",
    "barplot no rows, wide drawn",
    "barplot a NaN row ValueError prop must be between 0 and 1",
    "barplot -0.5 ValueError prop must be between 0 and 1",
    "barplot unfilled -0.5 drawn",
    "barplot bad color ValueError prop must be between 0 and 1",
    "boxplot no rows drawn",
    "boxplot no rows, wide drawn",
    "boxplot a NaN row ValueError prop must be between 0 and 1",
    "boxplot -0.5 ValueError prop must be between 0 and 1",
    "boxplot unfilled -0.5 drawn",
    "boxplot bad color ValueError prop must be between 0 and 1",
    "violinplot no rows drawn",
    "violinplot no rows, wide drawn",
    "violinplot a NaN row ValueError prop must be between 0 and 1",
    "violinplot -0.5 ValueError prop must be between 0 and 1",
    "violinplot unfilled -0.5 drawn",
    "violinplot bad color ValueError prop must be between 0 and 1",
    "barplot list empty drawn",
    "barplot palette bad ValueError prop must be between 0 and 1",
    "barplot faces ['#bf4040'] [] True",
    "boxplot faces ['#bf4040'] [] True",
    "violinplot faces ['#bf4040'] [] True",
    "barplot hue faces ['#4040bf', '#bf4040']",
    "",
  ].join("\n"));
});
