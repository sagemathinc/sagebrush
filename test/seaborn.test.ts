import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
try:
    sns.histplot(x=x, weights=w)
except TypeError as e:
    print("TypeError", e)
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
    "TypeError Automated estimation of the number of bins is not supported for weighted data",
    "",
  ].join("\n"));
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
