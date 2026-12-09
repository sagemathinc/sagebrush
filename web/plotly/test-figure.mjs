// ci: checks.3 order=131
// Pure JSON checks complement the real-renderer browser campaign; no Plotly stand-in is used.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { figureJSON, TRACE_TYPES } from "./figure.mjs";

test("genuine plotly 7.1.0 line and line_3d figures retain supported template defaults", () => {
  const fixture = JSON.parse(readFileSync(new URL("../../test/fixtures/plotly/imports-7.1.0.json", import.meta.url), "utf8"));
  assert.equal(fixture.versions.plotly, "7.1.0");
  assert.deepEqual(fixture.imports.map((r) => r.name), ["line", "line_3d"]);
  for (const row of fixture.imports) {
    assert.ok(row.to_dict.layout.template.layout.geo);
    const figure = figureJSON(row.to_dict);
    assert.deepEqual(figure.data, row.to_dict.data);
    assert.deepEqual(figure.layout.template.layout.font, row.to_dict.layout.template.layout.font);
    for (const name of ["geo", "polar", "ternary"]) assert.ok(!Object.hasOwn(figure.layout.template.layout, name));
    for (const name of ["choropleth", "scattergeo", "scattermap", "scatterpolar", "scatterternary", "carpet"]) assert.ok(!Object.hasOwn(figure.layout.template.data, name));
  }
});

test("only unsupported template subplot defaults are dropped, without changing the input", () => {
  const input = { data: [{ type: "scatter", x: [1], y: [2] }], layout: { template: {
    layout: { geo: { source: "discarded" }, mapbox: {}, map: {}, polar: {}, ternary: {}, smith: {}, carpet: {}, font: { color: "red" } },
    data: { scattergeo: [{ type: "scattergeo", geojson: "discarded" }], scattermap: [], scattermapbox: [], scatterpolar: [], scatterternary: [], scattersmith: [], carpet: [], scatter: [{ type: "scatter", marker: { color: "blue" } }] },
  } } };
  const before = structuredClone(input), figure = figureJSON(input);
  assert.deepEqual(figure.layout.template, { layout: { font: { color: "red" } }, data: { scatter: [{ type: "scatter", marker: { color: "blue" } }] } });
  assert.deepEqual(input, before);
  assert.deepEqual(figureJSON(JSON.stringify(input)), figure);
});

test("template sanitization never relaxes resource checks or active subplot checks", () => {
  for (const field of ["geo", "mapbox", "map", "polar", "ternary", "smith", "carpet"]) {
    for (const location of ["layout", "trace", "config"]) {
      const input = { data: [{ type: "scatter" }], layout: {}, config: {} };
      (location === "trace" ? input.data[0] : input[location])[field] = {};
      assert.throws(() => figureJSON(input), /resource or unsafe field/);
    }
  }
  for (const field of ["images", "xsrc", "href", "source", "__proto__", "constructor"]) {
    for (const defaults of ["layout", "data"]) {
      // JSON parsing preserves __proto__ as a key, rather than a literal setter.
      const entry = JSON.parse(`{"${field}":"https://example.invalid"}`);
      const template = { [defaults]: defaults === "data" ? { scatter: [entry] } : entry };
      assert.throws(() => figureJSON({ data: [], layout: { template } }), /resource or unsafe field/);
    }
  }
  assert.throws(() => figureJSON({ data: [], layout: { other: { template: { layout: { geo: {} } } } } }), /resource or unsafe field/);
});

test("all registered trace types, subplots and layout survive a fresh JSON clone", () => {
  const input = { data: TRACE_TYPES.map((type) => ({ type, x: [1, 2], y: [2, null] })), layout: { grid: { rows: 1, columns: 2, pattern: "independent" }, xaxis2: { title: { text: "second" } } }, config: { responsive: true } };
  assert.deepEqual(figureJSON(input), input);
  assert.notEqual(figureJSON(input).data, input.data);
  assert.deepEqual(figureJSON(JSON.stringify(input)), input);
});

test("network references, prototype keys, executable hooks and unknown traces are refused", () => {
  for (const field of ["source", "xsrc", "images", "__proto__", "constructor", "mapbox"]) {
    const input = `{"data":[{"type":"scatter","${field}":"https://example.invalid"}]}`;
    assert.throws(() => figureJSON(input), /resource or unsafe field/);
  }
  for (const config of [{ plotlyServerURL: "https://example.invalid" }, { modeBarButtonsToAdd: ["sendDataToCloud"] }, { toImageButtonOptions: { format: "svg" } }]) assert.throws(() => figureJSON({ data: [], config }), /Unsupported Plotly config/);
  assert.throws(() => figureJSON({ data: [{ type: "choropleth" }] }), /Unsupported Plotly trace/);
  for (const trace of [null, 1, "trace", []]) assert.throws(() => figureJSON({ data: [trace] }), /Unsupported Plotly trace/);
  assert.throws(() => figureJSON({ data: [], frames: [] }), /Unsupported Plotly figure field/);
  assert.throws(() => figureJSON({ data: [], layout: [] }), /layout must be an object/);
  assert.throws(() => figureJSON(" ".repeat(8_000_001)), /JSON limit/);
  assert.equal({}.polluted, undefined);
});
