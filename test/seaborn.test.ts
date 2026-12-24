import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// lib/seaborn, the subset a course's labs call, against seaborn 0.13.2: each case file's .out is what CPython prints
// with seaborn 0.13.2 and matplotlib 3.11.2 (python3 -I); under Sagebrush the same program reads what its seaborn
// recorded drawing (its Axes has no patches or lines lists): the bars, KDE curves, box statistics, violins, lines
// and joint margins, line for line.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");

for (const name of ["distributions", "categorical", "options"]) {
  test(`seaborn ${name}: as seaborn 0.13.2 draws them`, () => {
    const cases = join(ROOT, `test/seaborn_${name}_cases.py`);
    const want = readFileSync(join(ROOT, `test/seaborn_${name}_cases.out`), "utf8").split("\n");
    const got = execFileSync(process.execPath, [CLI, cases], { encoding: "utf8" }).split("\n");
    assert.ok(want.length > 20, "the recording has every case");
    for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `seaborn_${name}_cases.py line ${i + 1}`);
  });
}

test("seaborn: what is not in the subset raises NotImplementedError naming it", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import seaborn as sns
for f in (lambda: sns.catplot, lambda: sns.histplot([1.0, 2.0], hue=[1, 2]), lambda: sns.displot([1.0, 2.0], col="a"),
          lambda: sns.lineplot(x=[1, 1, 2], y=[1, 2, 3])):
    try:
        f()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0])
`], { encoding: "utf8" });
  assert.equal(out, [
    "NotImplementedError seaborn.catplot",
    "NotImplementedError seaborn.histplot(hue=...)",
    "NotImplementedError seaborn.displot(col=...)",
    "NotImplementedError seaborn.lineplot with repeated x values (its mean and confidence band)",
    "",
  ].join("\n"));
});

test("seaborn: automatic bins too many to allocate raise MemoryError at once, as seaborn's (TESTS review of a78435f9)", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np, seaborn as sns
try:
    sns.histplot(1.0 + np.arange(50) * 1e-15, binrange=(-1, 4))
    print("drawn")
except MemoryError:
    print("MemoryError")
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, "MemoryError\n");
});

test("seaborn: histplot's weights and cumulative bars, as seaborn 0.13.2 draws them (#4594)", () => {
  // (the weights' sums in each bin, 3, 4 and 8, normalized as stat says, then their running total; x = 9 is past the
  // last edge)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np, seaborn as sns, matplotlib.pyplot as plt
x, w, b = [0, 1, 3, 7, 9], [2, 1, 4, 8, 16], [0, 2, 4, 8]
def h(*a, **kw):
    fig, ax = plt.subplots()
    sns.histplot(*a, ax=ax, **kw)
    print(np.round(ax._sns_layers[0]["h"], 9).tolist())
h(x=x, weights=w, bins=b, cumulative=True)
h(x=x, weights=w, bins=b)
for stat in ("probability", "percent", "density", "frequency"):
    h(x=x, weights=w, bins=b, cumulative=True, stat=stat)
h(x=x, bins=b, cumulative=True)
h({"a": [0, 1, float("nan"), 3, 7], "w": [2, 1, 5, float("nan"), 8]}, x="a", weights="w", bins=b, cumulative=True)
print(np.round(sns.displot(x=x, weights=w, bins=b, cumulative=True).ax._sns_layers[0]["h"], 9).tolist())
import warnings
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    h(x=x, weights=w)
    print(np.round(sns.displot(x=x, weights=w).ax._sns_layers[0]["h"], 9).tolist())
for c in caught:
    print(type(c.message).__name__, c.message)
`], { encoding: "utf8" });
  assert.equal(out, [
    "[3.0, 7.0, 15.0]",
    "[3.0, 4.0, 8.0]",
    "[0.2, 0.466666667, 1.0]",
    "[20.0, 46.666666667, 100.0]",
    "[0.2, 0.466666667, 1.0]",
    "[3.0, 7.0, 15.0]",
    "[2.0, 3.0, 4.0]",
    "[3.0, 3.0, 11.0]",
    "[3.0, 7.0, 15.0]",
    // (the automatic bins with weights: seaborn's warning, and 10 bins)
    "[2.0, 1.0, 0.0, 4.0, 0.0, 0.0, 0.0, 8.0, 0.0, 16.0]",
    "[2.0, 1.0, 0.0, 4.0, 0.0, 0.0, 0.0, 8.0, 0.0, 16.0]",
    "UserWarning `bins` cannot be 'auto' when using weights. Setting `bins=10`, but you will likely want to adjust.",
    "UserWarning `bins` cannot be 'auto' when using weights. Setting `bins=10`, but you will likely want to adjust.",
    "",
  ].join("\n"));
});

test("seaborn: histplot's weights and cumulative edge cases, as seaborn 0.13.2 (Codex review of #7145)", () => {
  // (each line's expected value measured with seaborn 0.13.2, NumPy 2.5.1, pandas 3.1.0 and matplotlib 3.11.1)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np, seaborn as sns, matplotlib.pyplot as plt
def h(*a, **kw):
    fig, ax = plt.subplots()
    try:
        sns.histplot(*a, ax=ax, **kw)
        L = getattr(ax, "_sns_layers", [])
        print([round(float(v), 9) for v in L[0]["h"]] if L else [])
    except Exception as e:
        print(type(e).__name__ + ":", e)
    plt.close(fig)
# (a zero-width bin's NaN stays NaN and is skipped by the running total)
h(x=[0, 2], weights=[2, 3], bins=[0, 1, 1, 2], stat="frequency", cumulative=True)
h(x=[0, 2], bins=[0, 1, 1, 2], stat="density", cumulative=True)
# (weights cancelling: common_norm's share is NaN; without it, NumPy's division)
h(x=[0, 2, 10], weights=[1, 2, -3], bins=[0, 1, 3], stat="probability", cumulative=True)
h(x=[0, 2], weights=[1, -1], bins=[0, 1, 3], stat="probability", common_norm=False)
h(x=[0, 2, 10], weights=[1, 2, -3], bins=[0, 1, 3])
# (NumPy's sums in the weights' dtype)
h(x=[0, 0, 0, 2], weights=[2**53, 1, -2**53, 2], bins=[0, 1, 3])
h(x=[0, 0, 2], weights=np.array([2**24, 1, 1], dtype="float32"), bins=2)
h(x=[0, 2], weights=[1e16, 1.0], bins=[0, 1, 3])
h(x=[0, 1, 2], weights=[1, float("inf"), 2], bins=[0, 1, 2, 3])
h(x=[0.0], weights=[1e308], bins=[0.0, 1e-300], stat="density", cumulative=True)
# (no values: no bars)
h(x=[], weights=[], bins=[0, 1, 3])
h(x=[], weights=[])
h(x=[], bins=[0, 1, 3], cumulative=True)
# (weights by key, and seaborn's errors)
h({"x": [0, 2], 1: [2, 3]}, x="x", weights=1, bins=[0, 1, 3])
h({"x": [0, 2]}, x="x", weights="missing", bins=[0, 1, 3])
h(x=[0, 2], weights=np.array([[2], [3]]), bins=[0, 1, 3])
h(x=[0, 2], weights=["2", "3"], bins=[0, 1, 3])
h(x=[0, 0, 2], weights=[True, True, False], bins=[0, 1, 3])
h([0, 2, 4], weights=[2, 3, 5], bins=[0, 1, 3, 5])
h(x=[0, 2, 4], weights=[2, 3], bins=[0, 1, 3, 5])
# (review round 2: a binwidth goes to NumPy as a count and range; common_norm's total in float32)
h(x=[0, 2], weights=[1e16, 1.0], binwidth=1)
h(x=[0, 2, 10], weights=np.array([2**24, 1, -2**24], dtype="float32"), bins=[0, 1, 3], stat="frequency")
# (numpy.histogram: object weights summed exactly, as Python objects; a number of bins summed per 65536 values)
for b in ([0, 1, 3], 2):
    r = np.histogram([0, 0, 2], bins=b, weights=np.array([10**20, 1, 3], dtype=object))[0]
    print(r.dtype, r.tolist())
print(np.histogram([0] * 65538, bins=2, weights=[2**53] + [0] * 65535 + [1, -2**53])[0].tolist())
print(np.histogram([0] * 65538, bins=2, weights=np.array([2**24] + [0] * 65535 + [1, 1], dtype="float32"))[0].tolist())
`], { encoding: "utf8" });
  assert.equal(out, [
    "[2.0, nan, 5.0]",
    "[0.5, nan, 1.0]",
    "[nan, nan]",
    "[inf, -inf]",
    "[1.0, 2.0]",
    "[1.0, 2.0]",
    "[16777216.0, 1.0]",
    "[1e+16, 0.0]",
    "[1.0, inf, nan]",
    "[inf]",
    "[]",
    "[]",
    "[]",
    "[2.0, 3.0]",
    "ValueError: Could not interpret value `missing` for `weights`. An entry with this name does not appear in `data`.",
    "ValueError: Per-column arrays must each be 1-dimensional",
    "TypeError: unsupported operand type(s) for +: 'int' and 'str'",
    "UFuncTypeError: Cannot cast ufunc 'add' output from dtype('int64') to dtype('bool') with casting rule 'same_kind'",
    "ValueError: The following variable cannot be assigned with wide-form data: `weights`",
    "ValueError: All arrays must be of the same length",
    "[1e+16, 1.0]",
    "[nan, nan]",
    "object [100000000000000000001, 3]",
    "object [100000000000000000001, 3]",
    "[0, 1]",
    "[0.0, 16777218.0]",
    "",
  ].join("\n"));
});

test("seaborn: histplot pairs Series weights with x by their labels, as seaborn 0.13.2 (Codex review of #7145)", async () => {
  // (seaborn puts x and the weights in one frame: two Series align on their labels, a label one lacks missing)
  const own = mkdtempSync(join(ROOT, ".seaborn-weights-fixture-"));
  try {
    const esm = new Function("url", "return import(url)");
    const packages = await esm(pathToFileURL(join(ROOT, "scripts/optional-packages.mjs")).href);
    const id = await packages.buildSet(packages.readOptional(ROOT, ["pandas"]), packages.loadApi(ROOT), own);
    const out = execFileSync(process.execPath, [CLI, "--pkgset", join(own, "pkgset", id + ".json"), "-c", `
import pandas as pd, seaborn as sns, matplotlib.pyplot as plt
S = pd.Series
def h(**kw):
    fig, ax = plt.subplots()
    try:
        sns.histplot(ax=ax, **kw)
        print([float(v) for v in ax._sns_layers[0]["h"]])
    except Exception as e:
        print(type(e).__name__ + ":", e)
h(x=S([0, 2], index=["a", "b"]), weights=S([10, 20], index=["b", "a"]), bins=[0, 1, 3])
h(x=S([0, 2, 4], index=["a", "b", "c"]), weights=S([10, 20], index=["c", "a"]), bins=[0, 1, 3, 5])
h(x=S([0, 2], index=[5, 6]), weights=[10, 20], bins=[0, 1, 3])
h(x=S([0, 2], index=["a", "a"]), weights=S([1, 5], index=["a", "b"]), bins=[0, 1, 3])
h(x=S([0, 0, 0, 2], index=list("abcd")), weights=S([2, 2**53, 1, -2**53], index=list("dabc")), bins=[0, 1, 3],
  cumulative=True)
`], { encoding: "utf8", timeout: 120000 });
    assert.equal(out, [
      "[20.0, 10.0]",
      "[20.0, 0.0, 10.0]",
      "[10.0, 20.0]",
      "ValueError: cannot reindex on an axis with duplicate labels",
      "[1.0, 3.0]",
      "",
    ].join("\n"));
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
});

test("seaborn: bar edges, marker edges, filled and unfilled shapes and line colors are drawn as seaborn's (final-round review)", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import io, re, seaborn as sns, matplotlib.pyplot as plt
def svg(fig):
    b = io.StringIO()
    fig.savefig(b, format="svg")
    return b.getvalue()
for lw in (0, 5):
    fig, ax = plt.subplots()
    sns.histplot([1, 2, 2, 3], edgecolor="red", linewidth=lw, ax=ax)
    print("hist edge", lw, sorted(set(re.findall(r'<rect[^>]*stroke="red" stroke-width="([^"]+)"', svg(fig)))))
for lw in (1, 2, 5):
    fig, ax = plt.subplots()
    sns.stripplot([1, 2], edgecolor="red", linewidth=lw, ax=ax)
    print("strip edge", lw, sorted(set(re.findall(r'stroke="red" stroke-width="([^"]+)"', svg(fig)))))
fig, ax = plt.subplots()
ax.bar([0, 1], [2, 3], edgecolor="red", linewidth=[1, 3])
print("bar widths list", re.findall(r'<rect[^>]*stroke="red" stroke-width="([^"]+)"', svg(fig)))
fig, ax = plt.subplots()
ax.bar([0, 1], [2, 3], edgecolor="red", linewidth=[None, 3])
print("bar widths with None", re.findall(r'<rect[^>]*stroke="red" stroke-width="([^"]+)"', svg(fig)))
for plw in (4.25, 0, -2.75):
    plt.rcParams["patch.linewidth"] = plw
    fig, ax = plt.subplots()
    ax.bar([0, 1], [2, 3], edgecolor="red", linewidth=[None, 3])
    print("bar None at patch.linewidth", plw, re.findall(r'<rect[^>]*stroke="red" stroke-width="([^"]+)"', svg(fig)))
plt.rcParams["patch.linewidth"] = 1.0
fig, ax = plt.subplots()
ax.bar([0, 1], [2, 3], edgecolor="red", linewidth="3")
print("bar width string", re.findall(r'<rect[^>]*stroke="red" stroke-width="([^"]+)"', svg(fig)))
fig, ax = plt.subplots()
ax.bar([0, 1], [2, 3], edgecolor="red", linewidth=range(1, 3))
ax.scatter([0, 1], [2, 3], edgecolors="red", linewidths=range(1, 3))
print("width ranges drawn", len(re.findall(r'stroke="red"', svg(fig))) >= 2)
fig, ax = plt.subplots()
sns.stripplot({"a": [1, 2], "text": ["x", "y"]}, order=["a"], jitter=False, ax=ax)
print("wide order skips text", [L["values"] for L in ax._sns_layers])
fig, ax = plt.subplots()
sns.lineplot(x=[1, 2, 3], y=[1, 2, 3], ax=ax)
sns.lineplot(x=[1, 2, 3], y=[3, 2, 1], ax=ax)
print("line colors", len(set(re.findall(r'<path[^>]*stroke="(#[0-9a-fA-F]{6})"', svg(fig)))))
fig, ax = plt.subplots()
sns.violinplot([1, 2, 3], fill=False, inner="point", cut=0, ax=ax)
s = svg(fig)
outline = re.findall(r'<path d="M([0-9.]+ [0-9.]+)L[^"]*L([0-9.]+ [0-9.]+)"[^>]*stroke="#4c72b0"', s)
print("violin outline closed", len(outline) == 1 and outline[0][0] == outline[0][1],
      "points", len(re.findall(r'<circle', s)) >= 3, "filled", bool(re.search(r'<path[^>]*fill="#4c72b0"', s)))
`], { encoding: "utf8" });
  assert.equal(out, [
    "hist edge 0 []",
    "hist edge 5 ['6.94444']",
    "strip edge 1 ['1']",
    "strip edge 2 ['2']",
    "strip edge 5 ['5']",
    "bar widths list ['1.38889', '4.16667']",
    "bar widths with None ['1.38889', '4.16667']",
    "bar None at patch.linewidth 4.25 ['5.90278', '4.16667']",
    "bar None at patch.linewidth 0 ['4.16667']",
    "bar None at patch.linewidth -2.75 ['3.81944', '4.16667']",
    "bar width string ['4.16667', '4.16667']",
    "width ranges drawn True",
    "wide order skips text [[1.0, 2.0]]",
    "line colors 2",
    "violin outline closed True points True filled False",
    "",
  ].join("\n"));
});

test("seaborn: options not in the subset are refused by name, not ignored (final-round review)", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import seaborn as sns
for f in (lambda: sns.stripplot(x=[1, 10, 10], y=[1, 2, 3], native_scale=True),
          lambda: sns.boxplot([1, 2, 3], native_scale=True),
          lambda: sns.boxplot([1, 2, 3], notch=True),
          lambda: sns.violinplot([1, 2, 3], saturation=1, linestyle="--"),
          lambda: sns.displot([1, 2, 3], rug=True),
          lambda: sns.displot([1, 2, 3], facet_kws={"xlim": (0, 10)}),
          lambda: sns.jointplot(x=[1, 2], y=[3, 4], marginal_kws={"fill": False})):
    try:
        f()
        print("no error")
    except NotImplementedError as e:
        print(str(e).split(" is not")[0])
`], { encoding: "utf8" });
  assert.equal(out, [
    "seaborn.stripplot's hue, log_scale and native_scale",
    "seaborn.boxplot's hue, log_scale and native_scale",
    "seaborn.boxplot(notch=...)",
    "seaborn.violinplot(linestyle=...)",
    "seaborn.displot(rug=True)",
    "seaborn.displot(facet_kws=...)",
    "seaborn.jointplot(marginal_kws={'fill': ...})",
    "",
  ].join("\n"));
});

test("seaborn.heatmap(norm=...): cells colored by cmap(norm(v)) as matplotlib's pcolormesh colors them (#4767)", () => {
  // (seaborn 0.13.2 passes norm to pcolormesh without vmin and vmax: the norm's unset bounds from the cells shown; a
  // value the norm masks, a LogNorm's nonpositive ones, the colormap's bad color, transparent, its annotation white;
  // a LogNorm's colorbar on a log scale. The colors are matplotlib's viridis table at floor(256 t): t = 0, 0.5, 0.75,
  // 1, and BoundaryNorm's index 127; linearly, t = 9/99, entry 23)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np
import matplotlib.pyplot as plt
import seaborn as sns
from matplotlib.colors import LogNorm, Normalize, TwoSlopeNorm, BoundaryNorm
def cells(ax):
    return [p.options["colors"] for p in ax._prims if type(p).__name__ == "Rects"][0]
for kw in ({"norm": LogNorm(1, 100)}, {"norm": LogNorm()}, {"norm": "log"}, {"norm": LogNorm(), "vmin": 5, "vmax": 50},
           {"norm": None}, {"norm": Normalize()}):
    plt.figure()
    print(cells(sns.heatmap([[1, 10, 100]], cmap="viridis", cbar=False, **kw)))
plt.figure()
ax = sns.heatmap([[-1, 0, 1, 10, 100]], cmap="viridis", norm=LogNorm(), annot=True, cbar=False)
print(cells(ax), [t.options.get("color") for t in ax._prims if type(t).__name__ == "Text"][:2])
plt.figure()
print(cells(sns.heatmap(np.array([[1, 10, np.nan, 1000.0]]), mask=np.array([[0, 0, 0, 1]], dtype=bool), cmap="viridis",
                        norm=LogNorm(), cbar=False)))
plt.figure()
print(cells(sns.heatmap([[-4.0, 0.0, 1.0, 2.0]], cmap="viridis", norm=TwoSlopeNorm(0), cbar=False)))
plt.figure()
print(cells(sns.heatmap([[0.5, 1.5, 2.5, 9]], cmap="viridis", norm=BoundaryNorm([0, 1, 2, 3], 256), cbar=False)))
plt.figure()
cb = sns.heatmap([[1, 10, 100]], cmap="viridis", norm=LogNorm()).figure.axes[-1]
print([float(v) for v in cb.get_ylim()], cb.get_yscale())
`], { encoding: "utf8" });
  assert.equal(out, [
    "['#440154', '#21918c', '#fde725']",
    "['#440154', '#21918c', '#fde725']",
    "['#440154', '#21918c', '#fde725']",
    "['#440154', '#21918c', '#fde725']",
    "['#440154', '#482173', '#fde725']",
    "['#440154', '#482173', '#fde725']",
    "['none', 'none', '#440154', '#21918c', '#fde725'] ['#ffffff', '#ffffff']",
    "['#440154', '#fde725']",
    "['#440154', '#21918c', '#5ec962', '#fde725']",
    "['#440154', '#21908d', '#fde725', '#fde725']",
    "[1.0, 100.0] log",
    "",
  ].join("\n"));
});

test("seaborn.heatmap's norm as seaborn's pcolormesh and colorbar leave it: colorbar limits, infinities, float32, 2-d norms, reversed bounds (#8830 review)", () => {
  // (each line as seaborn 0.13.2 with matplotlib 3.11.1 draws it, run from outside: the cells drawn, their annotations
  // and the colorbar's limits. A colorbar widens a single value's norm 10% each way before the cells are colored, and
  // turns reversed bounds (5, 2) into (1.8, 5); +-inf cells aren't drawn nor annotated, nor in the norm's bounds;
  // float32 values normalized in float32; the norm called on the 2-d grid; a NaN from vmin -inf is the first color)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np
import matplotlib.pyplot as plt
import seaborn as sns
from matplotlib.colors import LogNorm, Normalize
class RowNorm(Normalize):
    def __call__(self, values, clip=None):
        values = np.asarray(values, dtype=float)
        return values / values.max(axis=1, keepdims=True)
def p(f):
    plt.close("all")
    try:
        ax = f()
    except ValueError as e:
        return print("ValueError", e)
    a = ax.figure.axes
    print([q.options["colors"] for q in ax._prims if type(q).__name__ == "Rects"][0],
          [t.string for t in ax._prims if type(t).__name__ == "Text"],
          [round(float(v), 9) for v in a[1].get_ylim()] if len(a) > 1 else "")
p(lambda: sns.heatmap([[-2, 0, 10]], cmap="viridis", norm=LogNorm()))
p(lambda: sns.heatmap([[10, 10]], cmap="viridis", norm=Normalize()))
p(lambda: sns.heatmap([[10, 10]], cmap="viridis", norm=Normalize(), cbar=False))
p(lambda: sns.heatmap([[10, 10]], cmap="viridis"))
p(lambda: sns.heatmap([[0, 0], [0, 0]], center=0))
p(lambda: sns.heatmap([[1.0, 2.0, np.inf, -np.inf]], norm=Normalize(), cmap="viridis", annot=True, cbar=False))
p(lambda: sns.heatmap([[1.0, 2.0, np.inf]], cmap="viridis", annot=True))
p(lambda: sns.heatmap([[1.0, 2.0, -np.inf]], cmap="viridis", annot=True, cbar=False))
p(lambda: sns.heatmap(np.array([[0.7]], dtype=np.float32), norm=Normalize(0, 1.4), cmap="viridis", cbar=False))
p(lambda: sns.heatmap(np.array([[0.7]], dtype=np.float32), vmin=0, vmax=1.4, cmap="viridis", cbar=False))
p(lambda: sns.heatmap([[1.0, 2.0], [3.0, 12.0]], norm=RowNorm(0, 12), cmap="viridis", cbar=False))
p(lambda: sns.heatmap([[10, 20]], mask=np.array([[True, True]]), norm=Normalize(vmin=1), cbar=False))
p(lambda: sns.heatmap([[10, 20]], mask=np.array([[True, True]]), norm=Normalize(vmin=1)))
p(lambda: sns.heatmap([[1, 2]], norm=Normalize(5, 2), cmap="viridis"))
p(lambda: sns.heatmap([[1, 2]], vmin=5, vmax=2, cmap="viridis", cbar=False))
`], { encoding: "utf8" });
  assert.equal(out, [
    "['none', 'none', '#1f968b'] [] [9.0, 11.0]",
    "['#21918c', '#21918c'] [] [9.0, 11.0]",
    "['#440154', '#440154'] [] ",
    "['#21918c', '#21918c'] [] [9.0, 11.0]",
    "['#bde7db', '#bde7db', '#bde7db', '#bde7db'] [] [-0.1, 0.1]",
    "['#440154', '#fde725'] ['1', '2'] ",
    "['#fde725', '#fde725'] ['1', '2'] [-0.1, 0.1]",
    "['#440154', '#440154'] ['1', '2'] ",
    "['#21918c'] [] ",
    "['#21918c'] [] ",
    "['#21918c', '#fde725', '#3b528b', '#fde725'] [] ",
    "ValueError minvalue must be less than or equal to maxvalue",
    "[] [] [-0.1, 1.0]",
    "['#440154', '#481769'] [] [1.8, 5.0]",
    "ValueError minvalue must be less than or equal to maxvalue",
    "",
  ].join("\n"));
});
