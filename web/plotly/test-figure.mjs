// ci: checks.3 order=131
// Pure JSON checks complement the real-renderer browser campaign; no Plotly stand-in is used.
import test from "node:test";
import assert from "node:assert/strict";
import { figureJSON, TRACE_TYPES } from "./figure.mjs";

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
