// ci: web-browser/board-unit.2 order=129 runner=bun
// A beamer deck as a talk writes it (William's, Dec 9 2026: a deck with columns, the metropolis theme, its colours, a
// title page, a standout frame and an appendix), each feature in a small fixture of its own with neutral text: how the
// preview draws it, against what TeX Live's beamer and metropolis draw (their manuals and their output only).
//   bun web/latex/test-latex-beamer-deck.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installBeamer } from "./engine/render.mjs";
import * as beamer from "./engine/beamer.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
installBeamer(beamer);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const deck = (pre, body) => new Engine({}).update("\\documentclass[aspectratio=169]{beamer}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n", {});
const html = (r) => r.chunks.join("");

// ---- columns: the [T] option consumed, and beamer's short form \column{width}
{
  const r = deck("", "\\begin{frame}{F}\\begin{columns}[T]\n\\column{0.5\\textwidth} Left words.\n\\column{0.4\\textwidth} Right words.\n\\end{columns}\\end{frame}");
  const h = html(r);
  check(!h.includes("[T]") && !/class="unk"/.test(h) && !r.problems.some((p) => p.name === "column"), "columns: [T] read, not printed; \\column known", { h: h.slice(0, 400), p: r.problems });
  check(/class="bcols" style="[^"]*align-items:flex-start/.test(h), "columns [T]: tops aligned", h.slice(0, 300));
  check(/<div class="minipage" style="width:50\.00%"><div class="p">Left words\.<\/div><\/div><div class="minipage" style="width:40\.00%"><div class="p">Right words\.<\/div>/.test(h), "\\column{w}: each column its share of the width, its text to the next \\column", h.slice(0, 500));
  const c = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column{0.5\\textwidth}A\\column{0.5\\textwidth}B\\end{columns}\\end{frame}"));
  check(/align-items:center/.test(c), "columns without an option: middles aligned, beamer's default [c]", c.slice(0, 300));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a beamer deck's features, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
