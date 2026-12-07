// ci: web-browser/board-unit.2 order=126 runner=bun
// The clean-room corpus (bench/latex/cleanroom): TikZ smooth and function plots, \foreach ranges with "...", and
// \the of a dimension, each against TeX Live's own output (expected/, made by generate.mjs); BibTeX's plain style is
// test-latex-cleanroom-bib.mjs.
//   bun web/latex/test-latex-cleanroom.mjs [--report]     (--report: each failing case's detail)
import { readFileSync } from "node:fs";
import { renderTikz, splitOptions } from "./engine/tikz.mjs";
import * as TP from "./engine/tikz-plot.mjs";
const { expandForeach } = TP;

const dir = new URL("../../bench/latex/cleanroom/expected/", import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
const report = process.argv.includes("--report");
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (report ? " " + JSON.stringify(detail).slice(0, 1500) : "")); };
const TOL = 0.02; // pt: the preview writes 2 decimals

// ---- TikZ: each picture's paths after the 1pt reference square, in pt, y up, from the picture's origin
const segsOf = (svg) => {
  const ds = [...svg.matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]);
  if (!ds.length) return null;
  const num = (s) => (s.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
  const o = num(/^M([^A-Z]*)/.exec(ds[0])[1]);
  const pt = (x, y) => [x - o[0], o[1] - y];
  return ds.slice(1).map((d) => {
    const segs = [];
    for (const m of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
      const n = num(m[2]);
      if (m[1] === "M" && segs.at(-1)?.[0] === "M") segs.pop();
      if (m[1] === "Z") segs.push(["Z"]);
      else if (m[1] === "C") segs.push(["C", ...pt(n[0], n[1]), ...pt(n[2], n[3]), ...pt(n[4], n[5])]);
      else segs.push([m[1], ...pt(n[0], n[1])]);
    }
    return segs;
  });
};
const same = (a, b) => a.length === b.length && a.every((p, i) => p.length === b[i].length && p.every((s, j) => s.length === b[i][j].length
  && s[0] === b[i][j][0] && s.slice(1).every((v, k) => Math.abs(v - b[i][j][k + 1]) <= TOL)));
{
  const { cases } = json("tikz-plots.json");
  for (const [id, c] of Object.entries(cases)) {
    let got = null, err = null;
    try { got = segsOf(renderTikz("\\fill (0,0) rectangle (1pt,1pt);\n" + c.source, {}, { problem() {}, colors: {}, idn: 0 })); } catch (e) { err = String(e?.why ?? e?.message ?? e); }
    check(got && same(got, c.paths), "tikz " + id + ": the paths TeX Live draws", { source: c.source, err, got, want: c.paths });
  }
}

// ---- \foreach: each list's values, as \foreach writes them (spaces around a value aside: the preview writes it as text)
{
  const fe = json("foreach.json");
  for (const [id, c] of Object.entries(fe)) {
    let got = null, err = null;
    try { got = expandForeach(splitOptions(c.list).map((x) => x.trim().replace(/^\{([\s\S]*)\}$/, "$1")).filter((x, i, a) => !(a.length === 1 && x === "")), { num: Number, fail: (m) => { throw new Error(m); }, limit: 10000, what: "a \\foreach list" }); }
    catch (e) { err = String(e?.message ?? e); }
    check(got && JSON.stringify(got) === JSON.stringify(c.values.map((v) => v.trim())), "foreach " + id + ": the values \\foreach gives", { list: c.list, err, got, want: c.values });
  }
}

// ---- a step of zero: refused (h.fail) before any item, never a loop (TeX Live's own \foreach never ends on it)
{
  let failed = null, got = null;
  const t0 = Date.now();
  try { got = expandForeach(["1", "1", "...", "5"], { num: Number, fail: (m) => { failed = m; throw new Error(m); }, limit: 10000, what: "a \\foreach list" }); } catch {}
  check(failed !== null && got === null && Date.now() - t0 < 1000, "foreach step of zero: refused with a message", { failed, got });
}

// ---- \the of a dimension: by its value in sp, and by the decimal a document writes
{
  const d = json("the-dimen.json");
  for (const [sp, want] of Object.entries(d.sp)) {
    let got = null; try { got = TP.dimenText?.(Number(sp)); } catch (e) { got = "error: " + (e?.message ?? e); }
    check(got === want, "dimen " + sp + "sp: \\the writes " + want, { got, want });
  }
  for (const [text, want] of Object.entries(d.text)) {
    let got = null; try { got = TP.dimenText?.(TP.dimenSp?.(text)); } catch (e) { got = "error: " + (e?.message ?? e); }
    check(got === want, "dimen " + text + ": \\the writes " + want, { got, want });
  }
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the clean-room corpus, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
