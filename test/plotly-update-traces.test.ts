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

test("update_traces: what plotly takes but Sagebrush's plotly doesn't draw is refused by name", () => {
  const out = py(`
import plotly.express as px
for kw in [dict(text="a"), dict(marker_line_width=1), {"error_x.width": 2}, dict(error_x_width=2), dict(line_colorscale="Viridis"),
           dict(marker_size=[1, 2, 3]), dict(marker_color=["red"] * 3), dict(marker_symbol=("x", "x", "x")), dict(hovertemplate=["a"]),
           dict(line_color=5), dict(marker_color=0.5), dict(x=None)]:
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
    "update_traces: scatter3d.marker.line is not in Sagebrush's plotly",
    "update_traces: scatter3d.error_x is not in Sagebrush's plotly",
    "update_traces: scatter3d.error_x is not in Sagebrush's plotly",
    "update_traces: scatter3d.line.colorscale is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.marker.size (a list or array) is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.marker.color (a list or array) is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.marker.symbol (a list or array) is not in Sagebrush's plotly",
    "update_traces: a per-point scatter3d.hovertemplate (a list or array) is not in Sagebrush's plotly",
    "update_traces: a number as scatter3d.line.color (a color through scatter3d.line.colorscale) is not in Sagebrush's plotly",
    "update_traces: a number as scatter3d.marker.color (a color through scatter3d.marker.colorscale) is not in Sagebrush's plotly",
    "update_traces: removing a trace's x is not in Sagebrush's plotly",
    "True None True None False",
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
f.update_traces(visible="legendonly")
print(f._scene()._primitives)
`);
  const blue = "(0.38823529411764707, 0.43137254901960786, 0.9803921568627451)";
  assert.equal(out, [
    // (rgb(...) isn't parsed by the SVG: the trace's own color)
    `[('Lines', {'color': ${blue}, 'thickness': 5, 'legend_label': None}), ('Points3', {'color': ${blue}, 'size': 8})]`,
    "[('Points3', {'color': (0, 0.5, 0), 'size': 3})]",
    "[]",
    "",
  ].join("\n"));
});
