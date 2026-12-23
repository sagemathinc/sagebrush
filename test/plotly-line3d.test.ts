import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Sagebrush's own plotly: plotly.express.line_3d, from arrays or from a table's columns with color= splitting the
// rows, emitted as Plotly figure JSON. The traces' names, colors and points and the axis and legend titles below
// are what plotly 7.1 gives for the same calls.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("terminal show with --figures retains the existing SVG fallback", () => {
  const prefix = join(__dirname, "../../.plotly-terminal-fixture-"), own = mkdtempSync(prefix);
  try {
    const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--figures", own, "-c", `
import plotly.express as px
px.line_3d(x=[0,1], y=[0,1], z=[0,1]).show()
px.line_3d(x=[0,None,float("nan"),3,4], y=[0,1,2,3,4], z=[0,1,2,3,4]).show()
f = px.line_3d(x=[0,1], y=[0,1], z=[0,1])
f.data[0].x = [3,4]
f.show()
`], { encoding: "utf8", timeout: 60000 });
    assert.equal((out.match(/^Saved /gm) ?? []).length, 3, out);
    assert.deepEqual(readdirSync(own).filter(name => name.endsWith(".svg")).sort(), ["figure-1.svg", "figure-2.svg", "figure-3.svg"]);
    for (let n = 1; n <= 3; n++) {
      const svg = readFileSync(join(own, `figure-${n}.svg`), "utf8");
      assert.match(svg, /^<svg /);
      assert.match(svg.toLowerCase(), /#636efa/);
    }
    assert.match(readFileSync(join(own, "figure-3.svg"), "utf8"), /x from 3 to 4/);
  } finally {
    assert.ok(own.startsWith(prefix) && own.length > prefix.length);
    rmSync(own, { recursive: true, force: true });
  }
});

test("mixed missing coordinates emit strict JSON without losing the remaining segment: a float64 typed array with NaN gaps, as plotly 7.1.0's", () => {
  // Node's parser rejects the bare NaN/Infinity literals accepted by Python's
  // default json.loads. Parse the actual public MIME string here. (A list of numbers with a missing value is a
  // float64 column, as plotly express's DataFrame makes it: the gaps are NaN inside its typed array, which Plotly.js
  // draws as gaps; each expected x below is plotly 7.1.0's to_json.)
  const figures = py(`
import plotly.express as px
for missing in (None, float("nan"), float("inf"), float("-inf")):
    f = px.line_3d(x=[0, None, missing, 3, 4], y=[0,1,2,3,4], z=[0,1,2,3,4])
    print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
`).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(figures.length, 4);
  const xs = ["AAAAAAAAAAAAAAAAAAD4fwAAAAAAAPh/AAAAAAAACEAAAAAAAAAQQA==", "AAAAAAAAAAAAAAAAAAD4fwAAAAAAAPh/AAAAAAAACEAAAAAAAAAQQA==",
    "AAAAAAAAAAAAAAAAAAD4fwAAAAAAAPB/AAAAAAAACEAAAAAAAAAQQA==", "AAAAAAAAAAAAAAAAAAD4fwAAAAAAAPD/AAAAAAAACEAAAAAAAAAQQA=="];
  for (const [i, figure] of figures.entries()) {
    assert.deepEqual(figure.data[0].x, { dtype: "f8", bdata: xs[i] });
    assert.equal(figure.data[0].type, "scatter3d");
    assert.equal(figure.data[0].mode, "lines");
    // The existing finite coordinates retain their binary representation.
    assert.deepEqual(figure.data[0].y, { dtype: "i1", bdata: "AAECAwQ=" });
    assert.deepEqual(figure.data[0].z, figure.data[0].y);
  }
});

test("supported integer dtypes keep their binary dtype; int64 and uint64 are narrowed (#4772)", () => {
  // plotly.py 7.1.0 emits int16 as i2 and uint8 as u1 even when the values fit in i1.
  const out = py(`
import json
import numpy as np
import plotly.express as px
for dt in ("int8", "int16", "int32", "uint8", "uint16", "uint32", "int64", "uint64"):
    f = px.line_3d(x=np.array([1, 2, 3], dtype=dt), y=[0, 1, 2], z=[0, 1, 2])
    print(json.dumps(json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0]["x"]))
`).trim().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(out, [
    { dtype: "i1", bdata: "AQID" },
    { dtype: "i2", bdata: "AQACAAMA" },
    { dtype: "i4", bdata: "AQAAAAIAAAADAAAA" },
    { dtype: "u1", bdata: "AQID" },
    { dtype: "u2", bdata: "AQACAAMA" },
    { dtype: "u4", bdata: "AQAAAAIAAAADAAAA" },
    { dtype: "i1", bdata: "AQID" },
    { dtype: "u1", bdata: "AQID" },
  ]);
});

test("a 2-D integer update serializes as plotly's typed array with its shape, and a figure over 8 MB narrows its integer arrays (#7268)", () => {
  const out = py(`
import json
import numpy as np
import plotly.express as px
f = px.line_3d(x=[0,1,2], y=[0,1,2], z=[0,1,2])
f.update_traces(x=np.array([[1],[2],[3]], dtype="int16"))
print(json.dumps(json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0]["x"]))
a = np.arange(500_000, dtype="int32") % 120
t = px.line_3d(x=a, y=a, z=a)._repr_mimebundle_()["application/vnd.plotly.v1+json"]
d = json.loads(t)["data"][0]
print(len(t) <= 8_000_000, [d[k]["dtype"] for k in "xyz"], d["x"]["bdata"][:8])
`).trim().split("\n");
  // (plotly 7.1.0 writes an N-d array of a dtype plotly.js has a typed array for in C order with its shape,
  // the int16 kept as i2, as the N-d marker_color rows of plotly-update-traces.test.ts)
  assert.deepEqual(JSON.parse(out[0]), { dtype: "i2", bdata: "AQACAAMA", shape: "3, 1" });
  // i1 for 0, 1, 2, 3, 4, 5: the same values; the i4 arrays would exceed the notebook's 8 MB limit
  assert.equal(out[1], "True ['i1', 'i1', 'i1'] AAECAwQF");
});

test("public coordinate reassignment wins over cached encoding and retains untouched axes", () => {
  const figures = py(`
import numpy as np
import plotly.express as px
a = np.array([0,1], dtype="float32")
f = px.line_3d(x=a, y=a, z=a)
print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
f.data[0].x = [3,4]
f.data[0].z = np.array([-1,2], dtype="float32")
print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
f.data[0].y = (5,6)
print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
`).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(figures.length, 4);
  const [before, assigned, reassigned, repeated] = figures.map(f => f.data[0]);
  assert.deepEqual(before.x, { dtype: "f4", bdata: "AAAAAAAAgD8=" });
  assert.deepEqual(assigned.x, [3, 4]);
  assert.deepEqual(assigned.y, before.y);
  assert.deepEqual(assigned.z, { dtype: "f4", bdata: "AACAvwAAAEA=" });
  assert.deepEqual(reassigned.x, [3, 4]);
  assert.deepEqual(reassigned.y, [5, 6]);
  assert.deepEqual(reassigned.z, assigned.z);
  assert.deepEqual(repeated, reassigned);
});

test("in-place public coordinate edits are reflected in each emitted figure", () => {
  const figures = py(`
import plotly.express as px
f = px.line_3d(x=[0,1], y=[0,1], z=[0,1])
f.data[0].x[0] = -0.0
f.data[0].x[1] = 4
print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
f.data[0].x[0] = None
print(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
`).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(figures.length, 2);
  assert.ok(Object.is(figures[0].data[0].x[0], -0));
  assert.equal(figures[0].data[0].x[1], 4);
  assert.deepEqual(figures[1].data[0].x, [null, 4]);
  assert.deepEqual(figures[1].data[0].y, figures[0].data[0].y);
});

test("string coordinates are categories, kept as they are in the trace and the figure JSON (#5132)", () => {
  const prefix = join(__dirname, "../../.plotly-category-fixture-"), own = mkdtempSync(prefix);
  try {
    const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--figures", own, "-c", `
import json
import numpy as np
import plotly.express as px
f = px.line_3d(x=["Jan", "Feb"], y=[0, 1], z=[0, 1])
print(f.data[0].x, f.data[0].y, json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0]["x"])
g = px.line_3d(x=np.array(["a", "b", "a"]), y=[0, 1, 2], z=["p", None, float("nan")], color=["u", "v", "u"])
print([(t.name, t.x, t.z) for t in g.data], [t["z"] for t in g._figure()["data"]])
print(px.line_3d(x=["a", 3, float("inf")], y=[0, 1, 2], z=[0, 1, 2]).data[0].x)
h = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1])
h.data[0].x = ["q", "r"]
h.update_traces(z=["m", "n"])
print(json.loads(h._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0]["x"], h._figure()["data"][0]["z"])
px.line_3d(x=["Jan", "Feb", "Mar"], y=[0, 1, 4], z=[0, 1, 2]).show()
`], { encoding: "utf8", timeout: 60000 });
    const lines = out.split("\n");
    assert.equal(lines[0], "['Jan', 'Feb'] [0.0, 1.0] ['Jan', 'Feb']");
    assert.equal(lines[1], "[('u', ['a', 'a'], ['p', None]), ('v', ['b'], [None])] [['p', None], [None]]");
    assert.equal(lines[2], "['a', 3, None]");
    assert.equal(lines[3], "['q', 'r'] ['m', 'n']");
    // The SVG fallback puts each category at its position in the order of first appearance.
    assert.match(out, /^Saved .*curve through 3 points; x from 0 to 2; y from 0 to 4; z from 0 to 2\)$/m);
    // ... and labels the category axis with the categories' names.
    const svg = readFileSync(join(own, "figure-1.svg"), "utf8");
    for (const name of ["Jan", "Feb", "Mar"]) assert.match(svg, new RegExp(`>${name}</text>`));
  } finally {
    assert.ok(own.startsWith(prefix) && own.length > prefix.length);
    rmSync(own, { recursive: true, force: true });
  }
});

test("the SVG fallback types and places axes as Plotly.js: category, date and linear, labels, gaps (#5132)", () => {
  // Each expected position is what the bundled Plotly.js renders for the same figure JSON.
  const out = py(`
import json
import numpy as np
from decimal import Decimal
import plotly.express as px
def L(x, **kw):
    return px.line_3d(x=x, y=list(range(len(x))), z=list(range(len(x))), **kw)
def xs(f):
    g = f._scene()
    return [[None if p is None else p[0] for p in pr.pts] for pr in g._primitives if type(pr).__name__ == "Lines"]
f = L([1, 2, 3, 4], color=["u", "u", "v", "v"]); f.data[0].visible = False; f.data[0].x = None
print(xs(f), "x" in json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0])
f = L([1, 2, 3]); f.update_traces(x=[9007199254740993, 9007199254740994, 9007199254740994])
print(xs(f), f._scene()._options["aspect_ratio"])
print(xs(L(["a", 10, 20, 30])), xs(L([10, 20, "cat", "dog", "eel"], color=["u", "u", "v", "v", "v"])))
for hidden in (False, "legendonly"):
    f = L(["hidden", "ignored", 10, 20], color=["u", "u", "v", "v"]); f.data[0].visible = hidden
    print(xs(f))
print(xs(L(["0x10", "1_000", "2e0", "3"])), [[v / 86400000 - 20454 for v in c] for c in xs(L(["2026-01-01", "2026-01-04", "2026-01-02"]))])
print(xs(L(["a", "1", 1, "b", "c", "d", "e"])))
f = L([1, 2, 3]); f.data[0].x = ["a", float("inf"), "b"]
g = L([1, 2, 3]); g.update_traces(x=np.array(["a", float("inf"), "b"], dtype=object))
print(xs(f), xs(g), g._figure()["data"][0]["x"])
print(px.line_3d(x=["Jan", "Feb", "Mar"], y=[0, 1, 4], z=[0, 1, 2])._scene()._options["_tick_labels"])
print(json.loads(L(["a", Decimal("1.5"), "b"])._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0]["x"])
f = L(["a", 10**309, "b"])
print(f.data[0].x[1] == 10**309, json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"][0]["x"][1] == 10**309)
`);
  assert.equal(out, [
    "[[3.0, 4.0]] False",
    "[[9007199254740993, 9007199254740994, 9007199254740994]] [2.0, 1.0, 1.0]",
    "[[None, 10, 20, 30]] [[10, 20], [None, None, None]]",
    "[[10, 20]]",
    "[[0.0, 1.0]]",
    "[[16.0, None, 2.0, 3.0]] [[0.0, 3.0, 1.0]]",
    "[[0.0, 1.0, 1.0, 2.0, 3.0, 4.0, 5.0]]",
    "[[0.0, None, 1.0]] [[0.0, None, 1.0]] ['a', None, 'b']",
    "{0: [(0.0, 'Jan'), (1.0, 'Feb'), (2.0, 'Mar')]}",
    "['a', 1.5, 'b']",
    "True True",
    "",
  ].join("\n"));
});

test("the SVG fallback's axes, second review: bools, huge literals, null, BC dates, milliseconds, arrays, JS spaces (#5132)", () => {
  // Each expected position is what the bundled Plotly.js renders for the same figure JSON.
  const out = py(`
import plotly.express as px
def L(x, **kw):
    return px.line_3d(x=x, y=list(range(len(x))), z=list(range(len(x))), **kw)
def xs(f):
    g = f._scene()
    return [[None if p is None else p[0] for p in pr.pts] for pr in g._primitives if type(pr).__name__ == "Lines"]
f = L([0, 1, 2]); f.data[0].x = [0, True, 2]
print(xs(f))
f = L([0, 1, 2, 3, 4], color=["u", "u", "u", "v", "v"]); f.data[0].visible = False; f.data[0].x = ["0x" + "f" * 257, "1", "2"]
print(xs(f))
print(xs(L([None, "null", "Jan", "Feb", 1])))
c = xs(L(["-0001-01-01", "-0001-02-28", "-0001-03-01", "-0001-03-02"]))[0]
print([(v - c[0]) / 86400000 for v in c])
print([t for _, t in L(["2026-01-01 10:00:00.001", "2026-01-01 10:00:00.002", "2026-01-01 10:00:00.003"])._scene()._options["_tick_labels"][0]])
f = L(list(range(7))); f.data[0].x = ["a", [1], "1", "b", "c", "d", "e"]
print(xs(f), xs(L(["\\x1c1", "2", "3"])))
`);
  const lines = out.split("\n");
  assert.equal(lines[0], "[[0, 1, 2]]");
  assert.equal(lines[1], "[[3.0, 4.0]]");
  assert.equal(lines[2], "[[None, None, None, None, 1]]");
  assert.equal(lines[3], "[0.0, 58.0, 59.0, 60.0]");
  // (distinct millisecond ticks, wherever the nice ticks fall)
  const ticks = JSON.parse(lines[4].replace(/'/g, '"'));
  assert.ok(ticks.length >= 2 && new Set(ticks).size === ticks.length, lines[4]);
  assert.ok(ticks.every((t: string) => /^2026-01-01 10:00:00\.\d+$/.test(t)), lines[4]);
  assert.equal(lines[5], "[[0.0, 1.0, 1.0, 2.0, 3.0, 4.0, 5.0]] [[None, 2.0, 3.0]]");
});

test("integer arrays keep their own typed-array dtype; only int64 is narrowed by range (#4752)", () => {
  // Plotly 7.1.0 emits i2 and u1 for int16 and uint8 arrays holding [1,2,3], not the narrowest i1.
  const out = py(`
import numpy as np
import plotly.express as px
for dt in ("int8", "int16", "int32", "uint8", "uint16", "uint32", "int64"):
    x = np.array([1,2,3], dtype=dt)
    print(dt, px.line_3d(x=x, y=[1,2,3], z=[1,2,3])._figure()["data"][0]["x"])
f = px.line_3d(x=np.array([1,2,3,4], dtype="uint8"), y=[1,2,3,4], z=[1,2,3,4], color=["a","b","a","b"])
print([t["x"] for t in f._figure()["data"]])
`);
  assert.equal(out, [
    "int8 {'dtype': 'i1', 'bdata': 'AQID'}",
    "int16 {'dtype': 'i2', 'bdata': 'AQACAAMA'}",
    "int32 {'dtype': 'i4', 'bdata': 'AQAAAAIAAAADAAAA'}",
    "uint8 {'dtype': 'u1', 'bdata': 'AQID'}",
    "uint16 {'dtype': 'u2', 'bdata': 'AQACAAMA'}",
    "uint32 {'dtype': 'u4', 'bdata': 'AQAAAAIAAAADAAAA'}",
    "int64 {'dtype': 'i1', 'bdata': 'AQID'}",
    "[{'dtype': 'u1', 'bdata': 'AQM='}, {'dtype': 'u1', 'bdata': 'AgQ='}]",
    "",
  ].join("\n"));
});

test("color groups use positions in a filtered DataFrame and serialize int64 columns", async () => {
  const repo = join(__dirname, "../.."), prefix = join(repo, ".plotly-pandas-fixture-");
  const own = mkdtempSync(prefix);
  try {
    // pandas is an optional package; exercise the real supported package set.
    const esm = new Function("u", "return import(u)");
    const packages = await esm(pathToFileURL(join(repo, "scripts/optional-packages.mjs")).href);
    const id = await packages.buildSet(packages.readOptional(repo, ["pandas"]), packages.loadApi(repo), own);
    const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "--pkgset", join(own, "pkgset", id + ".json"), "-c", `
import json, base64, struct
import numpy as np
import pandas as pd
import plotly.express as px
df = pd.DataFrame({"x": [1,2,3,4,5,6], "y": [10,20,30,40,50,60], "z": [100,200,300,400,500,600], "g": ["a","b","a","b","a","b"]})
sub = df[df.x > 2]
f = px.line_3d(sub, x="x", y="y", z="z", color="g")
print([(t.name, t.x, t.y, t.z) for t in f.data])
print([t["x"]["dtype"] for t in json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"]])
a = np.array([3,4,5,6], dtype="int64")
f = px.line_3d(x=a, y=a, z=a, color=["a","b","a","b"])
d = json.loads(f._repr_mimebundle_()["application/vnd.plotly.v1+json"])
print([(t["name"], t["x"]["dtype"], list(struct.unpack("<bb", base64.b64decode(t["x"]["bdata"])))) for t in d["data"]])
# A Series as color is named by its own name, so labels renames it by that name, not by "color" (#4753).
df = pd.DataFrame(dict(x=[1,2], y=[3,4], z=[5,6], k=["a","b"], color=[7,8]))
f = px.line_3d(df, x="x", y="y", z="z", color=df["k"], labels={"k": "color", "color": "Group"})
print(f.layout.legend.title.text, f.data[0].hovertemplate)
# A standalone Series named as another argument's field (z) is named by its argument, "color" (#4753).
f = px.line_3d(x=[1,2], y=[3,4], z=[5,6], color=pd.Series(["a","b"], name="z"))
print(f.layout.legend.title.text, f.data[0].hovertemplate)
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, [
    "[('a', [3.0, 5.0], [30.0, 50.0], [300.0, 500.0]), ('b', [4.0, 6.0], [40.0, 60.0], [400.0, 600.0])]",
    "['i1', 'i1']",
    "[('a', 'i1', [3, 5]), ('b', 'i1', [4, 6])]",
    "color color=a<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>",
    "color color=a<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>",
    "",
  ].join("\n"));
  } finally {
    assert.ok(own.startsWith(prefix) && own.length > prefix.length);
    rmSync(own, { recursive: true, force: true });
  }
});

test("line_3d from arrays, and from columns with color=: plotly's traces, colors and titles", () => {
  const out = py(`
import numpy as np
import plotly
import plotly.express as px
t = np.linspace(0, 1, 5)
f = px.line_3d(x=t, y=t ** 2, z=t ** 3, labels=dict(x="time", y="sq", z="cube"))
s = f.layout.scene
print(plotly.__version__, [d.type for d in f.data], s.xaxis.title.text, s.yaxis.title.text, s.zaxis.title.text, f.data[0].line.color.lower(), repr(f.data[0].name), f.data[0].showlegend)
data = {"R": [0, 1, 2, 3], "J": [1, 0, 1, 0], "T": [0, 1, 2, 3], "color": ["a", "a", "b", "b"]}
g = px.line_3d(data, x="R", y="J", z="T", color="color")
print([(d.name, d.line.color.lower(), d.x) for d in g.data], g.layout.scene.xaxis.title.text, g.layout.legend.title.text)
print("array xyz", [round(v, 4) for v in f.data[0].x], [round(v, 4) for v in f.data[0].y], [round(v, 4) for v in f.data[0].z])
print("grouped xyz", [(d.name, d.x, d.y, d.z) for d in g.data])
h = px.line_3d(data, x="R", y="J", z="T", color="color", labels={"R": "rabbits"})
print(h.layout.scene.xaxis.title.text, h.layout.scene.yaxis.title.text)
print(g)
`);
  assert.equal(out, [
    "7.1.0 ['scatter3d'] time sq cube #636efa '' False",
    "[('a', '#636efa', [0.0, 1.0]), ('b', '#ef553b', [2.0, 3.0])] R color",
    "array xyz [0.0, 0.25, 0.5, 0.75, 1.0] [0.0, 0.0625, 0.25, 0.5625, 1.0] [0.0, 0.0156, 0.125, 0.4219, 1.0]",
    "grouped xyz [('a', [0.0, 1.0], [1.0, 0.0], [0.0, 1.0]), ('b', [2.0, 3.0], [1.0, 0.0], [2.0, 3.0])]",
    "rabbits J",
    "Figure(2 traces: Scatter3d(name='a', 2 points), Scatter3d(name='b', 2 points))",
    "",
  ].join("\n"));
});

test("labels renames an array color by its argument name, as x/y/z (#4753)", () => {
  // An array argument is named by the argument, so labels={"color": ...} renames it: legend title and hover prefix.
  // A color column is renamed by its own name only.
  const out = py(`
import numpy as np
import plotly.express as px
for f in (px.line_3d(x=[1,2,3], y=[1,2,3], z=[1,2,3], color=["a","b","a"], labels={"color":"Group"}),
          px.line_3d(x=np.array([1,2]), y=[1,2], z=[1,2], color=np.array([1,2]), labels={"color":"G", "x":"X"}),
          px.line_3d(x=[1,2], y=[1,2], z=[1,2], color=["a","b"]),
          px.line_3d({"x":[1,2], "y":[1,2], "z":[1,2], "k":["a","b"]}, x="x", y="y", z="z", color="k", labels={"color":"G"})):
    print(f.layout.legend.title.text, [t.hovertemplate for t in f.data])
# A color label that is also an axis's label: one field, the axis's, in the color's (first) place.
f = px.line_3d(x=[1,2], y=[3,4], z=[5,6], color=["a","b"], labels={"color":"z"})
print(f.layout.legend.title.text, f.data[0].hovertemplate)
# A label that is not a str is refused, as plotly does (TypeError).
for bad in (7, None, ["Group"]):
    try:
        px.line_3d(x=[1,2], y=[3,4], z=[5,6], color=["a","b"], labels={"color": bad})
    except TypeError as e:
        print("TypeError", e)
# No values: no traces and no legend title, whatever the label (plotly's empty figure).
for label in (None, "Group"):
    f = px.line_3d(x=[], y=[], z=[], color=[], labels={"color": label})
    print(len(f.data), f.layout.legend.title.text)
`);
  assert.equal(out, [
    "Group ['Group=a<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>', 'Group=b<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>']",
    "G ['G=1<br>X=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>', 'G=2<br>X=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>']",
    "color ['color=a<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>', 'color=b<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>']",
    "k ['k=a<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>', 'k=b<br>x=%{x}<br>y=%{y}<br>z=%{z}<extra></extra>']",
    "z z=%{z}<br>x=%{x}<br>y=%{y}<extra></extra>",
    "TypeError line_3d(labels=...): the label of 'color' must be a str, not int",
    "TypeError line_3d(labels=...): the label of 'color' must be a str, not NoneType",
    "TypeError line_3d(labels=...): the label of 'color' must be a str, not list",
    "0 None",
    "0 None",
    "",
  ].join("\n"));
});

test("show() emits Plotly figure JSON: every trace's points, color, name and axis titles", () => {
  const out = py(`
import json, base64, struct
import plotly.express as px
def coords(v):
    if isinstance(v, list):
        return v
    fmt = {"i1": "b", "i2": "h", "i4": "i", "u4": "I", "f4": "f", "f8": "d"}[v["dtype"]]
    b = base64.b64decode(v["bdata"])
    return [float(x[0]) for x in struct.iter_unpack("<" + fmt, b)]
data = {"R": [0, 1, 2, 3], "J": [1, 0, 1, 0], "T": [0, 1, 2, 3], "color": ["a", "a", "b", "b"]}
b = px.line_3d(data, x="R", y="J", z="T", color="color")._repr_mimebundle_()
print(sorted(b))
f = json.loads(b["application/vnd.plotly.v1+json"])
print([f["layout"]["scene"][k]["title"]["text"] for k in ("xaxis", "yaxis", "zaxis")], [(t["type"], t["line"]["color"].lower()) for t in f["data"]])
d3 = {"R": [0, 1, 2, 3], "J": [10, 20, 30, 40], "T": [100, 200, 300, 400], "color": ["a", "a", "b", "b"]}
f3 = json.loads(px.line_3d(d3, x="R", y="J", z="T", color="color")._repr_mimebundle_()["application/vnd.plotly.v1+json"])
print("pos", [[v for p in zip(coords(t["x"]), coords(t["y"]), coords(t["z"])) for v in p] for t in f3["data"]])
a3 = json.loads(px.line_3d(x=[1, 2], y=[30, 40], z=[500, 600])._repr_mimebundle_()["application/vnd.plotly.v1+json"])
print("pos", [[v for p in zip(coords(t["x"]), coords(t["y"]), coords(t["z"])) for v in p] for t in a3["data"]])
print([t["name"] for t in f["data"]], b["text/plain"])
one = px.line_3d(x=[0, 1, 2], y=[0, 1, 0], z=[0, 0, 1])
print([t["type"] for t in json.loads(one._repr_mimebundle_()["application/vnd.plotly.v1+json"])["data"]])
print(sorted(one._repr_mimebundle_(include=["text/plain"])))
print(sorted(one._repr_mimebundle_(exclude=["text/plain"])))
one.show()
`);
  const lines = out.split("\n");
  assert.equal(lines[0], "['application/vnd.plotly.v1+json', 'text/plain']");
  assert.equal(lines[1], "['R', 'J', 'T'] [('scatter3d', '#636efa'), ('scatter3d', '#ef553b')]");
  // Preserve the original xyz assertions across the renderer migration.
  assert.equal(lines[2], "pos [[0.0, 10.0, 100.0, 1.0, 20.0, 200.0], [2.0, 30.0, 300.0, 3.0, 40.0, 400.0]]");
  assert.equal(lines[3], "pos [[1.0, 30.0, 500.0, 2.0, 40.0, 600.0]]");
  assert.equal(lines[4], "['a', 'b'] Figure(2 traces: Scatter3d(name='a', 2 points), Scatter3d(name='b', 2 points))");
  assert.equal(lines[5], "['scatter3d']");
  assert.equal(lines[6], "['text/plain']");
  assert.equal(lines[7], "['application/vnd.plotly.v1+json']");
  assert.match(lines[8], /^Figure\(1 trace: Scatter3d/);
});

test("errors as plotly's; facets refused by name, and the rest of plotly not in Sagebrush yet (the _not_yet module)", () => {
  const out = py(`
import plotly
import plotly.express as px
data = {"R": [0, 1], "J": [1, 0], "T": [0, 1]}
for call in (lambda: px.line_3d(data, x="Q", y="J", z="T"), lambda: px.line_3d(x=[0, 1], y=[0], z=[0, 1])):
    try:
        call()
    except ValueError as e:
        print("ValueError", e)
for kw in ({"facet_col": "color"}, {"facet_row": "color"}, {"facet_col_wrap": 2}):
    try:
        px.line_3d({"R": [0, 1], "J": [1, 0], "T": [0, 1], "color": ["a", "b"]}, x="R", y="J", z="T", **kw)
    except NotImplementedError as e:
        print("NotImplementedError", e)
for name in ("scatter", "line"):
    try:
        getattr(px, name)
    except AttributeError as e:
        print("AttributeError", e)
try:
    plotly.graph_objects
except AttributeError as e:
    print("AttributeError", e)
print(hasattr(px, "scatter"), hasattr(plotly, "graph_objects"))
`);
  assert.equal(out, [
    "ValueError Value of 'x' is not the name of a column in 'data_frame'. Expected one of ['R', 'J', 'T'] but received: Q",
    "ValueError All arguments should have the same length. The length of argument \`y\` is 1, whereas the length of previously-processed arguments ['x'] is 2",
    "NotImplementedError line_3d(facet_col=...): facets are not in Sagebrush's plotly",
    "NotImplementedError line_3d(facet_row=...): facets are not in Sagebrush's plotly",
    "NotImplementedError line_3d(facet_col_wrap=...): facets are not in Sagebrush's plotly",
    "AttributeError module 'plotly.express' has no attribute 'scatter': plotly.express.scatter is not in Sagebrush yet (to find what is: sagebrush --search scatter --mode python, or the search box)",
    "AttributeError module 'plotly.express' has no attribute 'line': plotly.express.line is not in Sagebrush yet (to find what is: sagebrush --search line --mode python, or the search box)",
    "AttributeError module 'plotly' has no attribute 'graph_objects': plotly.graph_objects is not in Sagebrush yet (to find what is: sagebrush --search graph_objects --mode python, or the search box)",
    "False False",
    "",
  ].join("\n"));
});


test("plotly.colors is there right after a fresh `import plotly`, as plotly's lazy submodule; plotly.express is not (#4407)", () => {
  // (plotly's __init__ loads colors, io, graph_objects, ... on first access; express isn't one of them)
  const out = py(`
import sys, plotly
print("plotly.colors" in sys.modules, hasattr(plotly, "colors"), "plotly.colors" in sys.modules)
print(plotly.colors is sys.modules["plotly.colors"], plotly.colors.qualitative.Plotly[0])
from plotly import colors
print(colors is plotly.colors, hasattr(plotly, "express"), "plotly.express" in sys.modules)
`);
  assert.equal(out, "False True True\nTrue #636EFA\nTrue False False\n");
});


test("line_3d figure JSON matches pinned public to_dict observations, with only named defaults omitted", () => {
  const fixture = JSON.parse(readFileSync(join(__dirname, "../../test/fixtures/plotly/line3d-7.1.0.json"), "utf8"));
  assert.equal(fixture.schema_version, 1);
  assert.equal(fixture.versions.plotly, "7.1.0");
  const observed = JSON.parse(py(`
import json
import numpy as np
import plotly.express as px
t = np.linspace(0, 1, 5)
data = {"R": [0, 1, 2, 3], "J": [1, 0, 1, 0], "T": [0, 1, 2, 3], "color": ["a", "a", "b", "b"]}
figures = [px.line_3d(x=t, y=t**2, z=t**3, labels=dict(x="time", y="sq", z="cube")),
           px.line_3d(data, x="R", y="J", z="T", color="color"),
           px.line_3d(data, x="R", y="J", z="T", color="color", labels={"R":"rabbits", "color":"kind"}, title="Lines"),
           px.line_3d(x=[1,2], y=[30,40], z=[500,600])]
print(json.dumps([f._figure() for f in figures]))
`));
  assert.equal(observed.length, fixture.results.length);
  for (let i = 0; i < observed.length; i++) {
    const expected = structuredClone(fixture.results[i].to_dict);
    // Only the template is left out (marker.symbol, a default, is emitted since
    // update_traces can set markers); the layout is plotly express's whole, its
    // scene domain, legend tracegroupgap and an untitled figure's top margin
    // included (#16301). Every key, value and binary dtype/bdata container is
    // compared without coercion.
    delete expected.layout.template;
    for (const t of expected.data) {
      assert.deepEqual(t.marker, { symbol: "circle" });
    }
    const actual = observed[i];
    assert.deepEqual(actual.config, { responsive: true }); // renderer config is outside Figure.to_dict()
    delete actual.config;
    assert.deepEqual(actual, expected, fixture.results[i].name);
    // Original CPython trace arrays are retained in the fixture separately;
    // the pre-existing facade's .data float lists remain covered above.
    for (const trace of fixture.results[i].trace_metadata) for (const key of ["x", "y", "z"]) {
      assert.equal(trace[key].type, "ndarray");
      assert.equal(trace[key].shape.length, 1);
      assert.ok(["float64", "int64", "int8", "int16"].includes(trace[key].dtype));
    }
  }
});

// A title that isn't a string (title=2024): plotly's string validator makes a number its string and refuses the rest,
// as for the layout's other titles and the traces' texts; labels= must be strings. Recorded from plotly 7.1.0.
test("numeric titles become strings, other values and numeric labels are refused, as plotly 7.1.0's", () => {
  const fixtures = __dirname + "/../../test/fixtures/plotly/";
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", fixtures + "plotly-title-text.py"], { encoding: "utf8" });
  assert.equal(out, readFileSync(fixtures + "plotly-title-text-7.1.0.txt", "utf8"));
});
