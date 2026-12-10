// ci: web-browser/board-unit.2 order=133 runner=bun
// A tabular's preamble and \multicolumn as LaTeX2e documents them (audit B1405, Dec 2026): @{text} between two columns
// in place of their padding; | rules counted (|| a double rule); *{n}{...} repeated whole; a p width with its sign;
// \multicolumn's count as a TeX number, its spec's rules and width, the text after it in the cell, a blank line before
// it; and a length assignment ended by \relax, what follows it text.
//   bun web/latex/test-latex-tabular-spec.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex } from "./engine/render.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (body) => new Engine({}).update("\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join("");
const table = (h) => (/<table[\s\S]*?<\/table>/.exec(h) ?? [h.slice(0, 400)])[0];

// ---- P1: a glue assignment ended by \relax: what follows is text (in a p cell and in a paragraph)
{
  const p = doc("\\parskip=2pt\\relax plus 1pt matters"), c = table(doc("\\begin{tabular}{p{110pt}}\\parskip=2pt\\relax plus 1pt matters\\end{tabular}"));
  check(/<div class="p">plus 1pt matters<\/div>/.test(p) && />plus 1pt matters<\/td>/.test(c), "\\parskip=2pt\\relax plus 1pt matters: 'plus 1pt matters' printed", [p.slice(0, 200), c]);
  check(/<div class="p">B<\/div>/.test(doc("\\textwidth=10pt\\relax B")), "\\textwidth=10pt\\relax B: B", null);
}
// ---- P1: @{.} between two columns, in place of their padding
{
  const t = table(doc("\\begin{tabular}{r@{.}l}12&34\\\\9&05\\end{tabular}"));
  check(/<td class="al-r" style="padding-right:0;">12\.<\/td><td class="al-l" style="padding-left:0;">34<\/td>/.test(t) && />9\.<\/td>/.test(t), "r@{.}l: 12.34 and 9.05, no padding at the point", t);
  const e = table(doc("\\begin{tabular}{@{}c@{}c@{}}a&b\\end{tabular}"));
  check(/style="padding-left:0;padding-right:0;">a<\/td><td class="al-c" style="padding-left:0;padding-right:0;">b/.test(e), "@{}c@{}c@{}: no padding at all", e);
}
// ---- P1: \multicolumn: the text after it kept; a computed count
{
  const t = table(doc("\\begin{tabular}{c}\\multicolumn{1}{c}{A}B\\end{tabular}"));
  check(/<td class="al-c">AB<\/td>/.test(t), "\\multicolumn{1}{c}{A}B: A and B both in the cell", t);
  for (const n of ["\\numexpr1+1\\relax", "'2", "\"2", "\\numexpr (3*2)/3\\relax"]) {
    const c = table(doc("\\begin{tabular}{ccr}\\multicolumn{" + n + "}{c}{A}&B\\\\X&Y&Z\\end{tabular}"));
    check(/<td colspan="2" class="al-c">A<\/td><td class="al-r">B<\/td>/.test(c), "\\multicolumn{" + n + "}: two columns, B in the third", c);
  }
}
// ---- P2/P3: a blank line before \multicolumn; *{n}{p{..}}; ||; a span's own rules; p{+60pt}
{
  check(/<td colspan="2" class="al-c">A<\/td>/.test(table(doc("\\begin{tabular}{cc}\n\n\\multicolumn{2}{c}{A}\\end{tabular}"))), "a blank line before \\multicolumn: still the span", null);
  const s = table(doc("\\begin{tabular}{*{2}{p{1cm}}}A&B\\end{tabular}"));
  check((s.match(/style="width:28\.45pt;"/g) ?? []).length === 2, "*{2}{p{1cm}}: both cells 1cm wide", s);
  const d = table(doc("\\begin{tabular}{||c||}A\\end{tabular}"));
  check(/border-left:3px double currentColor;border-right:3px double currentColor;/.test(d), "||c||: double rules each side", d);
  const m = table(doc("\\begin{tabular}{cc}\\multicolumn{2}{|c|}{A}\\\\B&C\\end{tabular}"));
  check(/<td colspan="2" class="al-c" style="border-left:1px solid currentColor;border-right:1px solid currentColor;">A/.test(m), "\\multicolumn{2}{|c|}: its own rules", m);
  const w = table(doc("\\begin{tabular}{p{+60pt}r}ONE TWO THREE FOUR&RIGHT\\end{tabular}"));
  check(/style="width:60\.00pt;">ONE/.test(w), "p{+60pt}: 60pt", w);
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a tabular's preamble and \\multicolumn, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
