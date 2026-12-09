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

// ---- the review's cases (round 1): the class's [t]; options' order; t (baselines) and T (tops); a column's own [pos]
{
  const sec = (h) => h.slice(h.indexOf("<section"), h.indexOf("</section>"));
  const rowAl = (cls, o, body = "\\column{.4\\textwidth}A\\column{.4\\textwidth}B") => (/class="bcols" style="[^"]*align-items:([^";]+)/.exec(html(new Engine({}).update("\\documentclass" + cls + "{beamer}\n\\begin{document}\n\\begin{frame}{F}\\begin{columns}" + o + body + "\\end{columns}\\end{frame}\n\\end{document}\n", {}))) ?? [])[1];
  check(rowAl("[t]", "") === "baseline", "the class's [t]: an optionless columns' first baselines aligned", rowAl("[t]", ""));
  check(rowAl("", "[t]") === "baseline" && rowAl("", "[T]") === "flex-start" && rowAl("", "[b]") === "last baseline" && rowAl("", "[c]") === "center", "[t] first baselines, [T] tops, [b] last baselines, [c] middles", [rowAl("", "[t]"), rowAl("", "[T]"), rowAl("", "[b]")]);
  check(rowAl("", "[b,t]") === "baseline" && rowAl("", "[t,b]") === "last baseline" && rowAl("", "[t,c]") === "center", "the last alignment option wins", [rowAl("", "[b,t]"), rowAl("", "[t,b]"), rowAl("", "[t,c]")]);
  check(rowAl("", "<2->[T]") === "flex-start", "an overlay spec before the options: [T] still read", rowAl("", "<2->[T]"));
  const pos = sec(html(deck("", "\\begin{frame}{F}\\begin{columns}[c]\\column[b]{.4\\textwidth}Alpha\\\\Again\\column[b]{.4\\textwidth}Beta\\end{columns}\\end{frame}")));
  const posEnv = sec(html(deck("", "\\begin{frame}{F}\\begin{columns}[c]\\begin{column}[b]{.4\\textwidth}Alpha\\end{column}\\begin{column}{.4\\textwidth}Beta\\end{column}\\end{columns}\\end{frame}")));
  check((pos.match(/class="minipage col-b"/g) ?? []).length === 2 && /class="minipage col-b"[^>]*>.*Alpha.*class="minipage" style/.test(posEnv), "a column's [b]: its own alignment, the short form's and the environment's; none given, the row's", [pos, posEnv]);
}
// ---- widths as TeX reads them: \textwidth alone, a sign, a decimal comma
{
  const w = (x) => (/class="minipage[^"]*" style="width:([^";]+)/.exec(html(deck("", "\\begin{frame}{F}\\begin{columns}" + x + "\\end{columns}\\end{frame}"))) ?? [])[1];
  check(w("\\begin{column}{\\textwidth}\\centering Centered\\end{column}") === "100.00%" && w("\\column{\\textwidth}Wide") === "100.00%", "a column of \\textwidth: the full width, both forms", [w("\\begin{column}{\\textwidth}X\\end{column}"), w("\\column{\\textwidth}X")]);
  check(["+.4\\textwidth", "0,4\\textwidth", ".4\\textwidth", "0.4\\linewidth"].every((x) => w("\\column{" + x + "}A") === "40.00%"), "+.4, 0,4 and .4 \\textwidth: 40% each", ["+.4\\textwidth", "0,4\\textwidth"].map((x) => w("\\column{" + x + "}A")));
}
// ---- a short-form column a group: its \bfseries, \color and \renewcommand not the next column's
{
  const h = html(deck("\\newcommand\\thing{Outer}\n", "\\begin{frame}{F}\\begin{columns}\\column{.4\\textwidth}\\bfseries\\color{red}Alpha \\renewcommand\\thing{Inner}\\thing\\column{.4\\textwidth}Beta \\thing\\end{columns}\\end{frame}"));
  const second = h.slice(h.lastIndexOf('class="minipage'));
  check(/Inner/.test(h) && /Beta Outer/.test(second) && !/class="b"|color:/.test(second.slice(0, second.indexOf("</div></div>"))), "the next column: not bold, not red, \\thing its own again", second.slice(0, 300));
}
// ---- an overlay on a column: its content from that step, its room kept; nothing printed of the spec
{
  for (const body of ["\\column<2->{.4\\textwidth}Alpha\\column{.4\\textwidth}Beta", "\\begin{column}<2->{.4\\textwidth}Alpha\\end{column}\\begin{column}{.4\\textwidth}Beta\\end{column}"]) {
    const h = html(deck("", "\\begin{frame}{F}\\begin{columns}" + body + "\\end{columns}\\end{frame}"));
    check(/data-steps="2"/.test(h) && /class="minipage" style="width:40\.00%">(<div class="p">)?<(div|span) class="ov" data-ov="2-" data-ovm="uncover">(<div class="p">)?Alpha/.test(h) && !h.includes("2-&gt;"), "a column's <2->: Alpha uncovered on step 2, in its column", h.slice(h.indexOf("data-steps"), h.indexOf("bcols") + 400));
  }
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a beamer deck's features, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
