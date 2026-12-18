// ci: checks.3 order=161 runner=bun
// Table packages beyond the common tabular (engine/tables.mjs, a lazy chunk): multirow, booktabs' \addlinespace and
// \cmidrule, \shortstack, makecell, and longtable's head and foot parts, each row a minimal synthetic document whose
// expected text was read from TeX Live's output (pdftotext) of the same document (LPPL packages: their output and
// documentation only). Each failed before: the commands were unknown (their names and arguments printed), \cmidrule's
// (lr) leaked as text, longtable printed every part (repeated heads and feet included) and called its caption a Figure.
//   bun web/latex/test-latex-tables.mjs
import katex from "katex";
import { setKatex, installTables } from "./engine/render.mjs";
import { Engine, declaresTables } from "./engine/pipeline.mjs";
import * as tablesCode from "./engine/tables.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 900)); };
const html = (doc) => new Engine().update(doc).chunks.join("");
// (rows as a reader sees them: cells joined by spaces, rows by " | ")
const rows = (h) => h.replace(/<br>/g, " ").replace(/<\/tr>/g, " | ").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const doc = (body) => `\\documentclass{article}\n\\usepackage{multirow,booktabs,longtable,makecell}\n\\begin{document}\n${body}\n\\end{document}\n`;

const T1 = doc("\\begin{tabular}{lcc}\n\\toprule\n\\multirow{2}{*}{Method} & \\multicolumn{2}{c}{Score} \\\\\n\\cmidrule(lr){2-3}\n & A & B \\\\\n\\midrule\nAlpha & 1 & 2 \\\\\n\\addlinespace\nBeta & \\shortstack{x\\\\y} & 4 \\\\\n\\bottomrule\n\\end{tabular}");
const LT = doc("\\begin{longtable}{ll}\n\\caption{Cap.}\\\\\nH1 & H2 \\\\\n\\endfirsthead\nH1 (cont) & H2 (cont) \\\\\n\\endhead\nF1 & F2 \\\\\n\\endfoot\nL1 & L2 \\\\\n\\endlastfoot\nr1 & s1 \\\\\nr2 & s2 \\\\\n\\end{longtable}");
const PLAIN = doc("\\begin{longtable}{ll}\nA & B \\\\\nC & D \\\\\n\\end{longtable}\n\\begin{tabular}{ll}\\toprule X & Y \\\\\\bottomrule\\end{tabular}");

// ---- before the chunk: its commands are unknown and ask for it; the preload sees the packages
{
  const r = new Engine().update(T1);
  check("before install: \\multirow, \\addlinespace, \\shortstack unknown, and the chunk asked for", r.needTables === true && ["multirow", "addlinespace", "shortstack"].every((n) => r.problems.some((p) => p.kind === "command" && p.name === n)), r.problems);
  check("before install: a table without them doesn't ask for it", !new Engine().update(PLAIN).needTables, null);
  check("the preload: \\usepackage of multirow, makecell or longtable, in a list or alone; not booktabs alone, not in a comment",
    declaresTables("\\usepackage{booktabs,multirow}") && declaresTables("\\usepackage[para]{longtable}") && !declaresTables("\\usepackage{booktabs}") && !declaresTables("% \\usepackage{multirow}\n\\usepackage{amsmath}"), null);
  check("the core: \\cmidrule(lr){2-3}'s trim isn't text (TeX: 'X Y | P Q')", rows(html(doc("\\begin{tabular}{lc}\\toprule X & Y \\\\\\cmidrule[0.5pt](lr){1-2} \\cmidrule{2-2} P & Q \\\\\\bottomrule\\end{tabular}"))) === "X Y | P Q |", rows(html(doc("\\begin{tabular}{lc}\\toprule X & Y \\\\\\cmidrule[0.5pt](lr){1-2} \\cmidrule{2-2} P & Q \\\\\\bottomrule\\end{tabular}"))));
  check("the core: a longtable's \\caption is a Table's", html(LT).includes(">Table 1:<"), null);
}
const plainBefore = html(PLAIN);
// (the guard: an ordinary tabular, a booktabs table and a longtable without the chunk's commands, rendered before
//  installing it, then after: the same bytes; their output before installing is master's (checked against master's
//  engine when this was written: the two core fixes don't touch them))
const GUARD = doc("\\begin{tabular}{|l|c|}\\hline a & b \\\\ \\multicolumn{2}{c}{m} \\\\\\hline\\end{tabular}\n\\begin{tabular}{ll}\\toprule X & Y \\\\\\midrule 1 & 2 \\\\\\bottomrule\\end{tabular}\n\\begin{longtable}{ll}A & B \\\\ C & D \\\\\\end{longtable}");
const guardBefore = html(GUARD);
installTables(tablesCode);

{
  const t = rows(html(T1));
  check("multirow, \\addlinespace, \\shortstack (TeX: 'Method Score | A B | Alpha 1 2 | Beta x y 4')", t === "Method Score | A B | Alpha 1 2 | Beta x y 4 |", t);
  const l = rows(html(LT));
  check("longtable: the first head, the rows, the last foot; no repeated head or foot (TeX: 'Table 1: Cap. | H1 H2 | r1 s1 | r2 s2 | L1 L2')", l === "Table 1: Cap. | H1 H2 | r1 s1 | r2 s2 | L1 L2 |", l);
  const m4 = rows(html(doc("\\begin{longtable}{ll}H1 & H2 \\\\\\endhead r1 & s1 \\\\\\end{longtable}")));
  check("longtable: without \\endfirsthead, the head is the first page's too", m4 === "H1 H2 | r1 s1 |", m4);
  const m5 = rows(html(doc("\\begin{longtable}{ll}r1 & s1 \\\\ F1 & F2 \\\\\\endfoot r2 & s2 \\\\\\end{longtable}")));
  check("longtable: the rows before \\endfoot are the foot, after the body (TeX: 'r2 s2 | r1 s1 | F1 F2')", m5 === "r2 s2 | r1 s1 | F1 F2 |", m5);
  const m3 = rows(html(doc("\\begin{tabular}{l}\\makecell[l]{Line one\\\\Line two} \\\\ \\thead{Head A\\\\Head B} \\\\\\end{tabular}")));
  check("makecell and \\thead: their lines stacked in the cell", m3 === "Line one Line two | Head A Head B |", m3);
  const opt = rows(html(doc("\\begin{tabular}{ll}\\multirow[t]{3}[2]{4em}[1pt]{Tall} & a \\\\ & b \\\\\\end{tabular}")));
  check("\\multirow's optional arguments read, its text in its cell", opt === "Tall a | b |", opt);
  check("installed: a longtable and a booktabs table without these commands render byte for byte as before", html(PLAIN) === plainBefore, null);
  check("guard: an ordinary tabular, a booktabs table and a longtable render the same with the chunk installed as without", html(GUARD) === guardBefore, null);
}

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `ok: table packages, ${results.length} checks`);
if (failed.length) process.exit(1);
