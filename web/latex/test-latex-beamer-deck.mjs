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
  check(/class="bcols"><div class="minipage col-T"/.test(h), "columns [T]: tops aligned", h.slice(0, 300));
  check(/<div class="minipage col-T" style="width:50\.00%"><div class="p">Left words\.<\/div><\/div><div class="minipage col-T" style="width:40\.00%"><div class="p">Right words\.<\/div>/.test(h), "\\column{w}: each column its share of the width, its text to the next \\column", h.slice(0, 500));
  const c = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column{0.5\\textwidth}A\\column{0.5\\textwidth}B\\end{columns}\\end{frame}"));
  check(/class="minipage col-c"/.test(c), "columns without an option: middles aligned, beamer's default [c]", c.slice(0, 300));
}

// ---- the review's cases (round 1): the class's [t]; options' order; t (baselines) and T (tops); a column's own [pos]
{
  const sec = (h) => h.slice(h.indexOf("<section"), h.indexOf("</section>"));
  const rowAl = (cls, o, body = "\\column{.4\\textwidth}A\\column{.4\\textwidth}B") => (/class="bcols"><div class="minipage col-([tTbc])"/.exec(html(new Engine({}).update("\\documentclass" + cls + "{beamer}\n\\begin{document}\n\\begin{frame}{F}\\begin{columns}" + o + body + "\\end{columns}\\end{frame}\n\\end{document}\n", {}))) ?? [])[1];
  check(rowAl("[t]", "") === "t", "the class's [t]: an optionless columns' first baselines aligned", rowAl("[t]", ""));
  check(rowAl("", "[t]") === "t" && rowAl("", "[T]") === "T" && rowAl("", "[b]") === "b" && rowAl("", "[c]") === "c", "[t] first baselines, [T] tops, [b] last baselines, [c] middles", [rowAl("", "[t]"), rowAl("", "[T]"), rowAl("", "[b]")]);
  check(rowAl("", "[b,t]") === "t" && rowAl("", "[t,b]") === "b" && rowAl("", "[t,c]") === "c", "the last alignment option wins", [rowAl("", "[b,t]"), rowAl("", "[t,b]"), rowAl("", "[t,c]")]);
  check(rowAl("", "<2->[T]") === "T", "an overlay spec before the options: [T] still read", rowAl("", "<2->[T]"));
  const pos = sec(html(deck("", "\\begin{frame}{F}\\begin{columns}[c]\\column[b]{.4\\textwidth}Alpha\\\\Again\\column[b]{.4\\textwidth}Beta\\end{columns}\\end{frame}")));
  const posEnv = sec(html(deck("", "\\begin{frame}{F}\\begin{columns}[c]\\begin{column}[b]{.4\\textwidth}Alpha\\end{column}\\begin{column}{.4\\textwidth}Beta\\end{column}\\end{columns}\\end{frame}")));
  check((pos.match(/class="minipage col-b"/g) ?? []).length === 2 && /class="minipage col-b"[^>]*>.*Alpha.*class="minipage col-c" style/.test(posEnv), "a column's [b]: its own alignment, the short form's and the environment's; none given, the row's", [pos, posEnv]);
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
    check(/data-steps="2"/.test(h) && /class="minipage col-c" style="width:40\.00%"><div class="ov" data-ov="2-" data-ovm="uncover"><div class="p">Alpha/.test(h) && !h.includes("2-&gt;"), "a column's <2->: Alpha uncovered on step 2, in its column", h.slice(h.indexOf("data-steps"), h.indexOf("bcols") + 400));
  }
}

// ---- the review's cases (round 2): a named length's column; a column overlay keeps \centering; overlay actions; a
// [t] column beside a [b] row shares its baseline (inline blocks: [t] its first line's, [b] its last line's)
{
  const w = (pre, x) => (/class="minipage[^"]*" style="width:([^";]+)/.exec(html(deck(pre, "\\begin{frame}{F}\\begin{columns}" + x + "\\end{columns}\\end{frame}"))) ?? [])[1];
  check(w("\\newlength{\\w}\\setlength{\\w}{\\textwidth}\n", "\\begin{column}{\\w}\\centering Centered\\end{column}") === "100%" && w("", "\\column{--,4\\textwidth}A") === "40.00%", "a named length's column: full width, as base; repeated signs read", [w("\\newlength{\\w}\\setlength{\\w}{\\textwidth}\n", "\\begin{column}{\\w}X\\end{column}"), w("", "\\column{--,4\\textwidth}A")]);
  const c = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column<2->{.4\\textwidth}\\centering Alpha\\\\Again\\column{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  check(/<div class="ov" data-ov="2-" data-ovm="uncover"><div class="p al-c">Alpha/.test(c), "a column's overlay: its \\centering still centres", c.slice(c.indexOf("bcols"), c.indexOf("bcols") + 300));
  const al = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column<alert@2>{.4\\textwidth}Alpha\\column{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  const on = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column<only@2->{.4\\textwidth}Alpha\\column{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  check(!/data-ov/.test(al.slice(al.indexOf("bcols"))) && /class="minipage col-c ov" data-ov="2-" data-ovm="only"/.test(on), "alert@2: shown on every step; only@2-: the column and its room on step 2 on", [al.slice(al.indexOf("bcols"), al.indexOf("bcols") + 200), on.slice(on.indexOf("bcols"), on.indexOf("bcols") + 200)]);
  const m = html(deck("", "\\begin{frame}{F}\\begin{columns}[b]\\column{.4\\textwidth}Alpha\\\\Again\\column[t]{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  check(/class="minipage col-b"[^>]*>.*Again.*class="minipage col-t"/.test(m), "a [t] column in a [b] row: its own class, one line of inline blocks", m.slice(m.indexOf("bcols"), m.indexOf("bcols") + 300));
}

// ---- a \cite in the title's math, the bibliography on a later frame: its number in each frame's footer (#3607)
{
  const h = html(deck("\\usetheme{Madrid}\\title{On $x\\cite{tr}$}\n", "\\begin{frame}Hello\\end{frame}\n\\begin{frame}\\begin{thebibliography}{9}\\bibitem{tr} T.\\end{thebibliography}\\end{frame}"));
  const shown = h.replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  check((shown.match(/Onx\[1\]/g) || []).length >= 2 && !shown.includes("[?]"), "a math \\cite in the title: [1] in the footers", shown.slice(0, 300));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a beamer deck's features, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
