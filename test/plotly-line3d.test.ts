import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Sagebrush's own plotly: plotly.express.line_3d, from arrays or from a table's columns with color= splitting the
// rows, emitted as Plotly figure JSON. The traces' names, colors and points and the axis and legend titles below
// are what plotly 7.1 gives for the same calls.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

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
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, [
    "[('a', [3.0, 5.0], [30.0, 50.0], [300.0, 500.0]), ('b', [4.0, 6.0], [40.0, 60.0], [400.0, 600.0])]",
    "['i1', 'i1']",
    "[('a', 'i1', [3, 5]), ('b', 'i1', [4, 6])]",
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

test("errors as plotly's; facets, and the rest of plotly, refused by name", () => {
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
    except NotImplementedError as e:
        print("NotImplementedError", e)
try:
    plotly.graph_objects
except NotImplementedError as e:
    print("NotImplementedError", e)
`);
  assert.equal(out, [
    "ValueError Value of 'x' is not the name of a column in 'data_frame'. Expected one of ['R', 'J', 'T'] but received: Q",
    "ValueError All arguments should have the same length. The length of argument \`y\` is 1, whereas the length of previously-processed arguments ['x'] is 2",
    "NotImplementedError line_3d(facet_col=...): facets are not in Sagebrush's plotly",
    "NotImplementedError line_3d(facet_row=...): facets are not in Sagebrush's plotly",
    "NotImplementedError line_3d(facet_col_wrap=...): facets are not in Sagebrush's plotly",
    "NotImplementedError plotly.express.scatter is not in Sagebrush's plotly (it has line_3d)",
    "NotImplementedError plotly.express.line is not in Sagebrush's plotly (it has line_3d)",
    "NotImplementedError plotly.graph_objects is not in Sagebrush's plotly (it has plotly.express.line_3d)",
    "",
  ].join("\n"));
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
    // These five paths are defaults filled by plotly.py. Every remaining
    // key, value and binary dtype/bdata container is compared without coercion.
    delete expected.layout.template;
    assert.deepEqual(expected.layout.scene.domain, { x: [0, 1], y: [0, 1] });
    delete expected.layout.scene.domain;
    assert.equal(expected.layout.legend.tracegroupgap, 0);
    delete expected.layout.legend.tracegroupgap;
    if (!Object.keys(expected.layout.legend).length) delete expected.layout.legend;
    if (expected.layout.margin) {
      assert.deepEqual(expected.layout.margin, { t: 60 });
      delete expected.layout.margin;
    }
    for (const t of expected.data) {
      assert.deepEqual(t.marker, { symbol: "circle" });
      delete t.marker;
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
