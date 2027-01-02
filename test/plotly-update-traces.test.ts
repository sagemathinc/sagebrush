import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Figure.update_traces (#4940): properties set on the traces the selector picks, checked and refused as plotly
// 7.1 does. The fixture program's output is recorded from plotly 7.1.0 (test/fixtures/plotly/update-traces.py).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
const fixtures = join(__dirname, "../../test/fixtures/plotly");

test("update_traces: plotly 7.1.0's figure JSON and errors, case by case", () => {
  const expected = readFileSync(join(fixtures, "update-traces-7.1.0.txt"), "utf8").split(/(?=^== )/m);
  const actual = py(readFileSync(join(fixtures, "update-traces.py"), "utf8")).split(/(?=^== )/m);
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) assert.equal(actual[i], expected[i]);
});

test("update_traces: a pandas Series or Index of marker sizes or symbols is checked as plotly 7.1.0 checks it", () => {
  const pandas = join(__dirname, "../../optional/pandas/py");
  const expected = readFileSync(join(fixtures, "update-traces-pandas-7.1.0.txt"), "utf8").split(/(?=^== )/m);
  const actual = py("import sys\nsys.path.insert(0, " + JSON.stringify(pandas) + ")\n" +
    readFileSync(join(fixtures, "update-traces-pandas.py"), "utf8")).split(/(?=^== )/m);
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) assert.equal(actual[i], expected[i]);
});

test("update_traces: what plotly takes but Sagebrush's plotly doesn't draw is refused by name", () => {
  const out = py(`
import plotly.express as px
for kw in [dict(text="a"), dict(marker_line_width=1), {"error_x.width": 2}, dict(error_x_width=2), dict(line_colorscale="Viridis"),
           dict(marker_size=[1, 2, 3]), dict(marker_symbol=("x", "x", "x")), dict(hovertemplate=["a"])]:
    f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
    try:
        f.update_traces(**kw)
        print("set", kw)
    except NotImplementedError as e:
        print(e)
t = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3]).data[0]
print("text" in t, t["text"], "marker_line_width" in t, t["marker_line_width"], "foo" in t)
`);
  assert.equal(out, [
    "update_traces: scatter3d.text is not in Sagebrush's plotly",
    "update_traces: scatter3d.marker.line.width is not in Sagebrush's plotly",
    "update_traces: scatter3d.error_x.width is not in Sagebrush's plotly",
    "update_traces: scatter3d.error_x.width is not in Sagebrush's plotly",
    "update_traces: scatter3d.line.colorscale is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.marker.size (a list or array) is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.marker.symbol (a list or array) is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.hovertemplate (a list or array) is not in Sagebrush's plotly",
    "True None True None False",
    "",
  ].join("\n"));
});

test("update_traces: x, y or z set to None removes that coordinate, as plotly 7.1.0 (#5131)", () => {
  // (plotly's to_json() leaves the removed coordinate out and the trace reads it as None; Plotly.js draws a
  // scatter3d trace only with all three, so the SVG fallback draws and labels nothing for it)
  const out = py(`
import json, numpy as np, plotly.express as px
for k in "xyz":
    f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
    assert f.update_traces(**{k: None}) is f
    t = f.data[0]
    d = json.loads(json.dumps(f._figure(), allow_nan=False))["data"][0]
    print(k, t[k], getattr(t, k), sorted(c for c in "xyz" if c in d), f, f._scene()._primitives)
    f.update_traces(**{k: [5, 6, 7]})
    print(f._figure()["data"][0][k], f)
f = px.line_3d(x=np.array([0, 1, 2], dtype="int8"), y=[0, 1, 4], z=[1, 2, 3])
f.update_traces(x=None, overwrite=True)
print("x" in f._figure()["data"][0], f._figure()["data"][0]["y"])
f.update_traces(x=np.array([1, 2, 3], dtype="int8"))
print(f._figure()["data"][0]["x"])
f.update_traces(selector=dict(x=None), name="unmatched")
f.update_traces(x=None, y=None, z=None)
f.update_traces(selector=dict(x=None), name="matched")
print(f, [k for k in "xyz" if k in f._figure()["data"][0]], f._scene()._primitives)
g = px.line_3d(dict(x=[0, 1, 2, 3], y=[0, 1, 2, 3], z=[0, 1, 2, 3], c=list("aabb")), x="x", y="y", z="z", color="c")
g.update_traces(selector=0, z=None)
print(g, [p.options.get("legend_label") or type(p).__name__ for p in g._scene()._primitives])
`);
  assert.equal(out, [
    "x None None ['y', 'z'] Figure(1 trace: Scatter3d(name='', 0 points)) []",
    "[5, 6, 7] Figure(1 trace: Scatter3d(name='', 3 points))",
    "y None None ['x', 'z'] Figure(1 trace: Scatter3d(name='', 0 points)) []",
    "[5, 6, 7] Figure(1 trace: Scatter3d(name='', 3 points))",
    "z None None ['x', 'y'] Figure(1 trace: Scatter3d(name='', 0 points)) []",
    "[5, 6, 7] Figure(1 trace: Scatter3d(name='', 3 points))",
    // (the untouched y keeps its typed-array encoding)
    "False {'dtype': 'i1', 'bdata': 'AAEE'}",
    "{'dtype': 'i1', 'bdata': 'AQID'}",
    "Figure(1 trace: Scatter3d(name='matched', 0 points)) [] []",
    // (only b is drawn and labelled)
    "Figure(2 traces: Scatter3d(name='a', 0 points), Scatter3d(name='b', 2 points)) ['b', 'Text3']",
    "",
  ].join("\n"));
});

test("update_traces: the SVG fallback draws the line width, markers and visibility set", () => {
  const out = py(`
import plotly.express as px
f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
f.update_traces(mode="lines+markers", line_width=5, marker_color="rgb(1, 2, 3)")
print([(type(p).__name__, p.options) for p in f._scene()._primitives])
f.update_traces(mode="markers", marker_size=3, marker_color="green")
print([(type(p).__name__, p.options) for p in f._scene()._primitives])
f.update_traces(marker_color=" #F00 ")
print([p.color() for p in f._scene()._primitives])
f.update_traces(visible="legendonly")
print(f._scene()._primitives)
g = px.line_3d(dict(x=[0, 1, 2, 3], y=[0, 1, 2, 3], z=[0, 1, 2, 3], c=list("aabb")), x="x", y="y", z="z", color="c")
g.update_traces(selector=0, visible=False)
print([p.options.get("legend_label") or type(p).__name__ for p in g._scene()._primitives], [p.string for p in g._scene()._primitives if type(p).__name__ == "Text3"])
`);
  const blue = "(0.38823529411764707, 0.43137254901960786, 0.9803921568627451)";
  assert.equal(out, [
    // (rgb(...) isn't parsed by the SVG: the trace's own color)
    `[('Lines', {'color': ${blue}, 'thickness': 5, 'legend_label': None}), ('Points3', {'color': ${blue}, 'size': 8})]`,
    "[('Points3', {'color': (0.0, 0.5019607843137255, 0.0), 'size': 3})]",
    "[(1.0, 0.0, 0.0)]",
    "[]",
    // (a hidden trace has no label: only b's)
    "['b', 'Text3'] ['b']",
    "",
  ].join("\n"));
});

test("update_traces: a 0-d or N-d NumPy array of numbers as marker_color is plotly's typed array (#5310)", () => {
  // (plotly 7.1.0 keeps a 0-d array of numbers as a one-element array, writes an N-d one in C order with its
  // shape, NaN and infinities as they are, int64/uint64 narrowed to 32 bits or as nested lists; the values below
  // are plotly 7.1.0's, from the review of #7571)
  const out = py(`
import json
import numpy as np
import plotly.express as px
nan, inf = float("nan"), float("inf")
for a in (np.array(3), np.array([[1, 2], [3, 4]]), np.array([[1.5, 2], [3, 4]], dtype=np.float32),
          np.array([[0., nan], [1., inf]], dtype="float32"), np.array(inf), np.array([[2147483648]], dtype="int64"),
          np.array([[128]], dtype="uint64"), np.empty((2, 0), dtype="float32"), np.array([[1, 2]], dtype=object),
          np.array([[1, "red"]], dtype=object), np.array([["red", "blue"]])):
    f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
    f.update_traces(marker_color=a)
    print(f.data[0].marker.color.shape, json.dumps(json.loads(json.dumps(f._figure()))["data"][0]["marker"]["color"], sort_keys=True))
`);
  assert.equal(out, [
    '(1,) {"bdata": "Aw==", "dtype": "i1"}',
    '(2, 2) {"bdata": "AQIDBA==", "dtype": "i1", "shape": "2, 2"}',
    '(2, 2) {"bdata": "AADAPwAAAEAAAEBAAACAQA==", "dtype": "f4", "shape": "2, 2"}',
    '(2, 2) {"bdata": "AAAAAAAAwH8AAIA/AACAfw==", "dtype": "f4", "shape": "2, 2"}',
    '(1,) {"bdata": "AAAAAAAA8H8=", "dtype": "f8"}',
    "(1, 1) [[2147483648]]",
    '(1, 1) {"bdata": "gA==", "dtype": "u1", "shape": "1, 1"}',
    "(2, 0) [[], []]",
    "(1, 2) [[1, 2]]",
    '(1, 2) [[1, "red"]]',
    '(1, 2) [["red", "blue"]]',
    "",
  ].join("\n"));
});

test("update_traces: a 0-d array other than numbers as a color is refused, 0-d scalar properties stay scalars (#5310)", () => {
  // (plotly 7.1.0 raises TypeError for these colors, and writes visible and line.dash as the value)
  const out = py(`
import json
import numpy as np
import plotly.express as px
for a in (np.array("red"), np.array(True), np.array(3, dtype=object), np.array(3 + 1j)):
    try:
        px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3]).update_traces(marker_color=a)
        print("set", a)
    except TypeError:
        print("TypeError")
f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
f.update_traces(visible=np.array(False), line_dash=np.array("dash"))
t = json.loads(json.dumps(f._figure()))["data"][0]
print(json.dumps([t["visible"], t["line"]["dash"]]))
for x in (np.array([[1, 4294967296]], dtype="int64"), np.array([["a", "b"]]), np.array([[True, False]])):
    f.data[0].x = x
    print(json.dumps(json.loads(json.dumps(f._figure()))["data"][0]["x"]))
`);
  assert.equal(out, [
    "TypeError", "TypeError", "TypeError", "TypeError",
    '[false, "dash"]',
    "[[1, 4294967296]]",
    '[["a", "b"]]',
    "[[true, false]]",
    "",
  ].join("\n"));
});

test("update_traces: NumPy scalars are checked by NumPy's own class hierarchy (#5152)", () => {
  // (only np.float64 subclasses a builtin in NumPy, and np.bool_ is not a numbers.Number: plotly 7.1.0 refuses
  // the first three)
  const out = py(`
import numpy as np, plotly.express as px
for kw in [dict(name=np.int64(3)), dict(name=np.float32(3.5)), dict(marker_opacity=np.bool_(True)),
           dict(name=np.float64(2.5)), dict(marker_opacity=np.float32(0.5))]:
    f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
    try:
        f.update_traces(**kw)
        print("set", repr(f.data[0].name), repr(f.data[0].marker.opacity))
    except ValueError as e:
        print(str(e).strip().splitlines()[0])
`);
  assert.equal(out, [
    "Invalid value of type 'numpy.int64' received for the 'name' property of scatter3d",
    "Invalid value of type 'numpy.float32' received for the 'name' property of scatter3d",
    "Invalid value of type 'numpy.bool' received for the 'opacity' property of scatter3d.marker",
    "set '2.5' None",
    "set '' np.float32(0.5)",
    "",
  ].join("\n"));
});

test("update_traces: a subclass of a NumPy scalar is checked by its NumPy class (#5152)", () => {
  // (plotly 7.1.0 refuses a float32 subclass as a string but takes it as a number, and converts a float64 one)
  const out = py(`
import numpy as np, plotly.express as px
class Reading(np.float32): pass
class Wide(np.float64): pass
for kw in [dict(name=Reading(3.5)), dict(legendgroup=Reading(3.5)), dict(hovertemplate=Reading(3.5)),
           dict(marker_opacity=Reading(0.5)), dict(name=Wide(2.5))]:
    f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
    try:
        f.update_traces(**kw)
        print("set", repr(f.data[0].name), float(f.data[0].marker.opacity or 1))
    except ValueError as e:
        print(str(e).strip().splitlines()[0])
`);
  assert.equal(out, [
    "Invalid value of type '__main__.Reading' received for the 'name' property of scatter3d",
    "Invalid value of type '__main__.Reading' received for the 'legendgroup' property of scatter3d",
    "Invalid value of type '__main__.Reading' received for the 'hovertemplate' property of scatter3d",
    "set '' 0.5",
    "set '2.5' 1.0",
    "",
  ].join("\n"));
});

test("update_traces: unusual key paths and which error comes first, as plotly 7.1.0's (#5135)", () => {
  // (plotly drops an empty part of a dotted path; it checks line-width as line_width, so line.width, but sets it
  // whole and finds no validator for it then (a TypeError), after mode is set; a line it builds checks its own
  // properties, in its order, before a name it hasn't)
  const out = py(`
import plotly.express as px
def run(*a, **kw):
    f = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6])
    t = f.data[0]
    try:
        f.update_traces(*a, **kw)
        print("set", t.mode, t.line.to_plotly_json())
    except Exception as e:
        print(type(e).__name__, str(e).strip().splitlines()[0], "|", t.mode, t.line.to_plotly_json())
run({"line..width": 8})
run({".line.width.": 8, "line.": dict(dash="dot")})
run({"mode": "markers", "line-width": 8})
run({"mode": "markers", "line.wi-dth": 8})
run(line=dict(width=-8, bogus=7), overwrite=True)
run(line=dict(bogus=7, width=-8), overwrite=True)
run(line=dict(width=-8, color="nocolor"), overwrite=True)
run(line=dict(colorscale=None, width=3), overwrite=True)
run(line=dict(width=-8, bogus=7))
t = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6]).data[0]
print("line..width" in t, t["line..width"], "line-width" in t)
`);
  assert.equal(out, [
    "set lines {'color': '#636efa', 'dash': 'solid', 'width': 8}",
    "set lines {'color': '#636efa', 'dash': 'dot', 'width': 8}",
    "TypeError 'NoneType' object is not subscriptable | markers {'color': '#636efa', 'dash': 'solid'}",
    "ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 'wi' | lines {'color': '#636efa', 'dash': 'solid'}",
    "ValueError Invalid value of type 'builtins.int' received for the 'width' property of scatter3d.line | lines {'color': '#636efa', 'dash': 'solid'}",
    "ValueError Invalid value of type 'builtins.int' received for the 'width' property of scatter3d.line | lines {'color': '#636efa', 'dash': 'solid'}",
    "ValueError Invalid value of type 'builtins.str' received for the 'color' property of scatter3d.line | lines {'color': '#636efa', 'dash': 'solid'}",
    "set lines {'width': 3}",
    "ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 'bogus' | lines {'color': '#636efa', 'dash': 'solid'}",
    "True None False",
    "",
  ].join("\n"));
});

test("update_traces: a tuple or bracket property path is plotly's dotted one (#5134)", () => {
  // (each row's result checked against plotly 7.1.0)
  const out = py(`
import plotly.express as px
for p in [{("line", "width"): 8}, {"line[width]": 8}, {("line",): {"width": 8}}, {"[line].": {"width": 8}},
          {"line..width": 8}, {("marker", "size"): 4}, {"marker[color]": "red"}, {"line[foo]": 1}, {("line", "foo"): 1},
          {("foo", "width"): 1}, {"marker[line][width]": 3}, {("error_x", "width"): 2}]:
    f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
    try:
        f.update_traces(p)
        print(f.data[0].line.width, f.data[0].marker.size, f.data[0].marker.color)
    except (ValueError, NotImplementedError) as e:
        print(str(e).strip().splitlines()[0])
f = px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])
f.update_traces({("line", "width"): 3, ("line",): {"color": "red"}}, overwrite=True)
t = f.data[0]
print(t.line.to_plotly_json(), t["line[width]"], t[("line", "width")], ("line", "width") in t, "line[foo]" in t)
`);
  assert.equal(out, [
    "8 None None",
    "8 None None",
    "8 None None",
    "8 None None",
    "8 None None",
    "None 4 None",
    "None None red",
    "Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 'foo'",
    "Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 'foo'",
    "Invalid property specified for object of type plotly.graph_objs.Scatter3d: 'foo'",
    "update_traces: scatter3d.marker.line.width is not in Sagebrush's plotly",
    "update_traces: scatter3d.error_x.width is not in Sagebrush's plotly",
    "{'color': 'red', 'width': 3} 3 3 True False",
    "",
  ].join("\n"));
});

test("update_traces: each key read as plotly 7.1.0 reads it for its check, its set, a merge and `in` (#5135)", () => {
  // (Plotly.py 7.1.0's results, from the review of #10934)
  const out = py(`
import plotly.express as px
def run(*a, **kw):
    f = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6])
    t = f.data[0]
    try:
        f.update_traces(*a, **kw)
        print("set", t.mode, t.line.to_plotly_json())
    except Exception as e:
        print(type(e).__name__, (str(e).strip().splitlines() or [""])[0], "|", t.mode, t.line.to_plotly_json())
f = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6]); t = f.data[0]
f.update_traces(selector={".line-width.": None}, mode="markers")
print(t.mode, ".line-width." in t, "." in t, t["."] is t)
run({".line-width.": 8})
run({".line-width.": 8}, overwrite=True)
run({"line-width": 8, "line": {"width": 3}}, overwrite=True)
run({"mode": "markers", "line": {"width": -8}}, overwrite=True)
run(line={"width": -8, "cmin": 0}, overwrite=True)
run({"line_width": 8, "line.": {"dash": "dot"}}, overwrite=True)
run({"line.": {"width": 8}, "line": {"dash": "dot"}}, overwrite=True)
run({"marker.line-width": 8})
run(line={"colorscale.": None, "width": 3}, overwrite=True)
run(line={"width": 3, "width.": None})
run(line={"width": 3, "colorscale": None})
run({"line_width": 3, "line.width": None})
run({".": 8})
run({".": 8}, overwrite=True)
run({"line-.width": 8})
run({"line__width": 8})
run({"line.colorbar": {"title-text.": "x"}}, overwrite=True)
run({"line.colorbar": {".": 3}}, overwrite=True)
`);
  const line = "{'color': '#636efa', 'dash': 'solid'}";
  assert.equal(out, [
    "lines False True True",
    `TypeError 'NoneType' object is not subscriptable | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.Scatter3d: 'line_width' | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.Scatter3d: 'line-width' | lines ${line}`,
    `ValueError Invalid value of type 'builtins.int' received for the 'width' property of scatter3d.line | markers ${line}`,
    `ValueError Invalid value of type 'builtins.int' received for the 'width' property of scatter3d.line | lines ${line}`,
    "set lines {'dash': 'dot', 'width': 8}",
    "set lines {'dash': 'dot'}",
    `TypeError 'NoneType' object is not subscriptable | lines ${line}`,
    "set lines {'width': 3}",
    "set lines {'color': '#636efa', 'dash': 'solid', 'width': 3}",
    "set lines {'color': '#636efa', 'dash': 'solid', 'width': 3}",
    "set lines {'color': '#636efa', 'dash': 'solid', 'width': 3}",
    `IndexError tuple index out of range | lines ${line}`,
    `KeyError '.' | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: '_' | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: '_width' | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.line.Colorbar: 'title_text' | lines ${line}`,
    `KeyError '.' | lines ${line}`,
    "",
  ].join("\n"));
});

test("update_traces: odd paths, aliases and a refused value in overwrite, as plotly's (#5134 review)", () => {
  // (each row's result checked against plotly 7.1.0; where plotly fails with its own TypeError on a path
  // ('int' / 'NoneType' object is not subscriptable), Sagebrush's is the ValueError naming the property)
  const out = py(`
import plotly.express as px
def run(kw, overwrite=True, selector=None):
    f = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1]); t = f.data[0]; f.update_traces(line_width=4)
    try:
        f.update_traces(kw, overwrite=overwrite, selector=selector); r = "ok"
    except (ValueError, TypeError) as e:
        r = type(e).__name__ + ": " + str(e).strip().splitlines()[0]
    print(r, "|", t.line.to_plotly_json(), t.marker.to_plotly_json(), t.opacity)
t = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1]).data[0]
print("line]width" in t, "line]" in t, ("line", 0) in t, "line.width]" in t, "line[[width]]" in t)
run({"line]width": 8})
run(dict(opacity=0.5), selector={"line]width": 4})
run(dict(opacity=0.5), selector={("line", 0): 4})
run(dict(opacity=0.5), selector={"line[width]": 4})
run({("line", 0): 8})
for first in [("line",), "line.", "[line]"]:
    f = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1]); f.update_traces(line={"width": 4}, overwrite=True)
    f.update_traces({first: {"width": 8}, "line": {"width": 4}}, overwrite=True); print(f.data[0].line.to_plotly_json())
run({("line",): {"width": 8}, "line": {"width": 4}})
run({"line[width]": "bad", "line": {"width": 2}})
run({("line", "width"): "bad", "line": {"width": 2}})
run({"line_color": "red", "line": {"width": 2}, "marker_size": "bad"})
run({"line": {("width",): 8}})
run({"line": {("width",): 8}}, overwrite=False)
run({"opacity": 0.3, "marker": {"size": 3, ("color",): "red"}})
`);
  assert.equal(out, [
    "False False False True True",
    "ValueError: Invalid property specified for object of type plotly.graph_objs.Scatter3d: 'line]width' | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "ok | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "ok | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "ok | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} 0.5",
    "ValueError: Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 0 | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "{'width': 8}",
    "{'width': 8}",
    "{'width': 8}",
    "ok | {'width': 4} {'symbol': 'circle'} None",
    "ValueError: Invalid value of type 'builtins.str' received for the 'width' property of scatter3d.line | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "ValueError: Invalid value of type 'builtins.str' received for the 'width' property of scatter3d.line | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "ValueError: Invalid value of type 'builtins.str' received for the 'size' property of scatter3d.marker | {'width': 2, 'color': 'red'} {'symbol': 'circle'} None",
    "TypeError: keywords must be strings | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} None",
    "ok | {'color': '#636efa', 'dash': 'solid', 'width': 8} {'symbol': 'circle'} None",
    "TypeError: keywords must be strings | {'color': '#636efa', 'dash': 'solid', 'width': 4} {'symbol': 'circle'} 0.3",
    "",
  ].join("\n"));
});

test("update_traces: coordinates are always set, and clearing the scene is refused (#10934 review)", () => {
  // (plotly 7.1.0 emits x=[1, None] and [9007199254740992, 2]; it clears the scene, which Sagebrush's plotly
  // always draws in, so Sagebrush refuses that rather than report success)
  const out = py(`
import json, plotly.express as px
f = px.line_3d(x=[1, None], y=[3, 4], z=[5, 6]); f.update_traces({"x": [9, 10]}, x=[1, None])
print(json.dumps(f._figure()["data"][0]["x"]))
f = px.line_3d(x=[9007199254740993, 2], y=[3, 4], z=[5, 6]); f.update_traces(x=[9007199254740992, 2])
print(json.dumps(f._figure()["data"][0]["x"]))
for ow in (False, True):
    f = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6])
    try:
        f.update_traces(scene=None, overwrite=ow)
        print("set")
    except NotImplementedError as e:
        print(e)
    print(f.data[0].scene, f.data[0].mode)
`);
  assert.equal(out, [
    "[1, null]",
    "[9007199254740992, 2]",
    "update_traces: scatter3d.scene is not in Sagebrush's plotly",
    "scene lines",
    "update_traces: scatter3d.scene is not in Sagebrush's plotly",
    "scene lines",
    "",
  ].join("\n"));
});

test("update_traces: overwrite compares a whole line or marker as plotly does: arrays, and None as no properties (#5134)", () => {
  // (each row checked against plotly 7.1.0)
  const out = py(`
import numpy as np, plotly.express as px
for c in ([3, 4], [1, 2]):
    for name in ("line", "marker"):
        f = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1])
        f.update_traces({name: {"color": np.array([1, 2])}}, overwrite=True)
        f.update_traces({name: {"color": np.array(c)}}, opacity=0.5, overwrite=True)
        print(getattr(f.data[0], name).color.tolist(), f.data[0].opacity)
for init in ({}, {"width": 4}):
    for v in (None, {}):
        f = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1])
        f.update_traces(line=init, overwrite=True)
        f.update_traces({("line",): {"width": 8}, "line": v}, overwrite=True)
        print(f.data[0].line.to_plotly_json())
`);
  assert.equal(out, [
    "[3, 4] 0.5", "[3, 4] 0.5", "[1, 2] 0.5", "[1, 2] 0.5",
    "{'width': 8}", "{'width': 8}", "{}", "{}",
    "",
  ].join("\n"));
});

test("update_traces: tuple and bracket paths with plotly 7.1.0's '..', '-' and merge reading, together (#5134, #5135)", () => {
  // (each row's result checked against plotly 7.1.0: a tuple of one dotted name is whole in a set and read again
  // in a merge, as a string of one name is; brackets and '..' combine)
  const out = py(`
import plotly.express as px
def run(*a, **kw):
    f = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6])
    t = f.data[0]
    try:
        f.update_traces(*a, **kw)
        print("set", t.mode, t.line.to_plotly_json())
    except Exception as e:
        print(type(e).__name__, (str(e).strip().splitlines() or [""])[0], "|", t.mode, t.line.to_plotly_json())
run({"line[width]": 8}, overwrite=True)
run({("line..width",): 8})
run({("line..width",): 8}, overwrite=True)
run({("line", "dash"): "dot", "line[width]": 8, "line..color": "red"})
run({("line", "dash"): "dot", "line[width]": 8, "line..color": "red"}, overwrite=True)
run({"[line]..width": 8})
run({("line_width",): 8})
run({("line_width",): 8}, overwrite=True)
run({"line[wi-dth]": 8})
run({("line", "wi-dth"): 8})
t = px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6]).data[0]
print(("line..width",) in t, "[line]..width" in t, ("line", "dash") in t, t["line[dash]"], t[("line", "dash")])
`);
  const line = "{'color': '#636efa', 'dash': 'solid'}";
  assert.equal(out, [
    "set lines {'color': '#636efa', 'dash': 'solid', 'width': 8}",
    `TypeError 'NoneType' object is not subscriptable | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.Scatter3d: 'line..width' | lines ${line}`,
    "set lines {'color': 'red', 'dash': 'dot', 'width': 8}",
    "set lines {'color': 'red', 'dash': 'dot', 'width': 8}",
    "set lines {'color': '#636efa', 'dash': 'solid', 'width': 8}",
    `TypeError 'NoneType' object is not subscriptable | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.Scatter3d: 'line_width' | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 'wi' | lines ${line}`,
    `ValueError Invalid property specified for object of type plotly.graph_objs.scatter3d.Line: 'wi' | lines ${line}`,
    "False True True solid solid",
    "",
  ].join("\n"));
});
