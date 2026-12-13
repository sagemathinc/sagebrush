// Plotly figure JSON is data, including when a saved notebook or remote kernel supplies it.
// Clone only JSON values; refuse executable/configuration hooks and remote resource fields.
export const PLOTLY = "application/vnd.plotly.v1+json";
export const TRACE_TYPES = Object.freeze(["scatter", "scattergl", "bar", "histogram", "heatmap", "contour", "surface", "scatter3d", "mesh3d"]);
const TYPES = new Set(TRACE_TYPES);
// These subplot families are absent from the custom bundle. Their inert
// template defaults are discarded; actual figure fields still face every check.
const TEMPLATE_LAYOUT_SUBPLOTS = ["geo", "mapbox", "map", "polar", "ternary", "smith", "carpet"];
const TEMPLATE_DATA_SUBPLOTS = ["choropleth", "scattergeo", "choroplethmap", "scattermap", "densitymap", "choroplethmapbox", "scattermapbox", "densitymapbox", "scatterpolar", "scatterpolargl", "barpolar", "scatterternary", "scattersmith", "carpet", "scattercarpet", "contourcarpet"];
const FORBIDDEN = new Set(["__proto__", "prototype", "constructor", "src", "href", "source", "geojson", "images", ...TEMPLATE_LAYOUT_SUBPLOTS, ...TEMPLATE_DATA_SUBPLOTS]);
const CONFIG = new Set(["responsive", "displayModeBar", "displaylogo", "scrollZoom", "staticPlot", "editable", "doubleClick", "showAxisDragHandles", "showAxisRangeEntry"]);
export function figureJSON(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (typeof text !== "string" || text.length > 8_000_000) throw new Error("Plotly figure exceeds the 8 MB JSON limit");
  let count = 0;
  const clone = (v, depth = 0) => {
    if (++count > 1_000_000 || depth > 32) throw new Error("Plotly figure is too complex");
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (Array.isArray(v)) return v.map((x) => clone(x, depth + 1));
    if (!v || typeof v !== "object") throw new Error("Plotly figure must contain JSON values");
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      // Plotly's Chart Studio source references can trigger external reads too.
      if (FORBIDDEN.has(k) || /src$/.test(k)) throw new Error(`Plotly resource or unsafe field is unsupported: ${k}`);
      out[k] = clone(x, depth + 1);
    }
    return out;
  };
  const parsed = JSON.parse(text);
  // JSON.parse provides a fresh clone, without getters or caller-owned objects.
  // Only these two exact paths are sanitized before the normal recursive checks.
  for (const [kind, names] of [["layout", TEMPLATE_LAYOUT_SUBPLOTS], ["data", TEMPLATE_DATA_SUBPLOTS]]) {
    const defaults = parsed?.layout?.template?.[kind];
    if (defaults && typeof defaults === "object" && !Array.isArray(defaults)) {
      for (const name of names) delete defaults[name];
    }
  }
  const f = clone(parsed);
  if (!f || Array.isArray(f) || !Array.isArray(f.data) || f.data.length > 1000) throw new Error("Plotly figure needs a data array (at most 1000 traces)");
  for (const k of Object.keys(f)) if (!["data", "layout", "config"].includes(k)) throw new Error(`Unsupported Plotly figure field: ${k}`);
  for (const t of f.data) if (!t || typeof t !== "object" || Array.isArray(t) || !TYPES.has(t.type ?? "scatter")) throw new Error(`Unsupported Plotly trace type: ${t?.type}`);
  for (const k of ["layout", "config"]) if (f[k] != null && (typeof f[k] !== "object" || Array.isArray(f[k]))) throw new Error(`Plotly ${k} must be an object`);
  for (const [k, v] of Object.entries(f.config ?? {})) {
    if (!CONFIG.has(k)) throw new Error(`Unsupported Plotly config: ${k}`);
    if (k === "doubleClick" ? ![false, "reset", "autosize", "reset+autosize"].includes(v) : k === "displayModeBar" ? ![true, false, "hover"].includes(v) : typeof v !== "boolean") throw new Error(`Invalid Plotly config value: ${k}`);
  }
  return { data: f.data, layout: f.layout ?? {}, config: f.config ?? {} };
}
