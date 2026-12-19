// ci: checks.3 order=163 runner=bun
// Ordinary multirow cells, multirow manual §3 and pdfLaTeX (TeX Live 2025).
// The package fixture checks the PDF words. Here the cells must also line up.
import { Engine } from "./engine/pipeline.mjs";
import { renderFixture } from "./package-fixtures.mjs";

const tex = String.raw;
let checks = 0;
const fails = [];
function check(ok, name, detail) {
  checks++;
  if (!ok) fails.push(name + " " + JSON.stringify(detail).slice(0, 500));
}
function table(spec, body, supported = true) {
  const r = new Engine().update(tex`\documentclass{article}
\usepackage{multirow,booktabs}
\begin{document}
\begin{tabular}{${spec}}${body}\end{tabular}
\end{document}`);
  const h = r.chunks.join("");
  if (supported) check(!r.problems.length && !r.stats.katexErrors, body, r.problems);
  else check(r.problems.some((p) => (p.kind === "command" && p.name === "multirow") || (p.kind === "not-rendered" && p.name === "\\multirow span")) && h.includes('class="unk"') && h.includes("\\multirow") && !h.includes("rowspan"), body, h);
  return h;
}
const rows = (h) => [...h.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((m) => m[1]);
const cells = (h) => [...h.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1]);

// The PDF baselines in points are Alpha 133.171, Pair 139.148, Beta 145.126.
// East, West and South start at x = 231.14 (within .02).
{
  const h = renderFixture("multirow").html, [a, b, c] = rows(h);
  check(/<td rowspan="2"[^>]*vertical-align:middle;white-space:nowrap;">Pair<\/td>/.test(a), "natural width, centered over two rows", a);
  check(JSON.stringify([a, b, c].map(cells)) === '[["Alpha","Pair","East"],["Beta","West"],["Gamma","End","South"]]', "remove only the covered cell", h);
}
// North and Bound on two lines at the same x, alongside Red and Blue.
{
  const h = table("cr", tex`\multirow{2}{54pt}{North\\Bound}&Red\\&Blue`);
  check(/class="al-c".*text-align:left;white-space:normal;width:54.00pt;">North<br>Bound<\/span><\/td>/.test(h), "fixed-width paragraph in a centered column", h);
  const p = table("p{36pt}l", tex`\multirow{2}{=}{Moon\\Star}&Sun\\&Cloud`);
  check(/width:36.00pt;">Moon<br>Star/.test(p), "use the declared paragraph width", p);
}
// Bold and x share Mid's 281.991 baseline. The exponent sits above it.
{
  const h = table("ll", tex`&Up\\&Mid\\\multirow{-3}{*}{\textbf{Bold} $x^2$}&Down`), [a, b, c] = rows(h);
  check(/rowspan="3".*<span class="b">Bold<\/span> <span class="katex".*class="msupsub".*>2<\//.test(a)
    && cells(a)[1] === "Up" && cells(b).join() === "Mid" && cells(c).join() === "Down", "move formatted math up, once", h);
}
{
  const h = table("llr", tex`\multicolumn{2}{c}{\multirow{2}{*}{Wide}}&First\\&&Last\\Low&High&Final`);
  check(/rowspan="2" colspan="2" class="al-c"[^>]*>Wide<\/td><td class="al-r">First/.test(h) && rows(h)[1] === '<td class="al-r">Last</td>', "one rectangle over two columns", h);
  const g = table("lllr", tex`\multicolumn{2}{c}{Group}&\multirow{2}*{Join}&Start\\Left&Right&&Stop`);
  check(/rowspan="2"[^>]*>Join/.test(g) && cells(rows(g)[1]).join() === "Left,Right,Stop", "logical column after a multicolumn", g);
  const u = table("l@{}l@{:}l", tex`&&High\\\multicolumn{2}{c}{\multirow{-2}*{Zone}}&Low`);
  check(/rowspan="2" colspan="3"/.test(u) && rows(u).map((r) => cells(r).join()).join("/") === "Zone,:,High/,Low", "internal @ slot covered, following colon on High's row only", u);
}
{
  const h = table("lll", tex`\multirow[t]{2}{*}{Top}&First&\multirow[b]{2}{*}{Bottom}\\&Second&`);
  check(/vertical-align:top;[^>]*>Top.*vertical-align:bottom;[^>]*>Bottom/.test(h) && cells(rows(h)[1]).join() === "Second", "two independent spans", h);
}
{
  const h = table("|ll", tex`\multirow{2}*{Side}&Over\\&Under`);
  check(!h.includes("tabular bl") && /border-left:1px solid currentColor;.*>Side/.test(h) && rows(h)[1] === '<td class="al-l">Under</td>', "left rule stays on Side", h);
  const g = table("lll", tex`\multicolumn{2}{c}{\multirow{2}*{Combined}}&Right\\\multicolumn{2}{c}{}&Below`);
  check(/rowspan="2" colspan="2"/.test(g) && rows(g)[1] === '<td class="al-l">Below</td>', "one empty spanning placeholder", g);
}
// Wide is halfway between East and West (PDF y = 139.148), with rules
// from the upward span. East, West and C all start at x = 193.13.
{
  const h = table("|lllr", tex`&&East&Far\\\multicolumn{2}{|c|}{\multirow{-2}{*}{Wide}}&West&Near\\A&B&C&D`);
  const [a, b, c] = rows(h);
  check(/rowspan="2" colspan="2" class="al-c"[^>]*border-left:1px[^>]*border-right:1px[^>]*>Wide</.test(a)
    && cells(a).join() === "Wide,East,Far" && cells(b).join() === "West,Near" && cells(c).join() === "A,B,C,D", "upward span template and neighbors", h);
}
// Second and Peer share a baseline. The gap belongs after Other and Row.
{
  const h = table("lll", tex`\multirow{2}{*}{Pair}&\shortstack{First\\Second}&Peer\\&Other&Row\\\addlinespace End&Next&Last`);
  const [a, b, c] = rows(h);
  check(/rowspan="2"[^>]*padding-bottom:[^>]*vertical-align:middle;[^>]*>Pair/.test(a)
    && /vertical-align:baseline;">Peer/.test(a) && (b.match(/padding-bottom:/g) || []).length === 2 && !c.includes("padding-bottom"), "row styles across a span", h);
}
// The PDF places Up beside A and B, but the .aux records first before last.
{
  const r = new Engine().update(tex`\documentclass{article}\usepackage{multirow}\begin{document}
\begin{tabular}{ll}&A\cite{first}\\\multirow{-2}*{Up\cite{last}}&B\end{tabular}
\bibliography{refs}\end{document}`);
  check(r.chunks.join("").includes('rowspan="2"') && r.cites.keys.join() === "first,last", "citation order inside upward span", r.cites);
}
// An unsupported option, bad rectangle or nonempty covered cell must remain
// visible. Do not replace the command with just its final argument.
for (const args of ["{2.5}{*}", "{2}[1]{*}", "{2}{*}[2pt]", "{2}{=}", "{2}{1cm+2pt}", "{-2}{*}", "{3}{*}", "{0}{*}"]) {
  const h = table("ll", tex`\multirow${args}{Name}&Row\\&Next`, false);
  check(h.includes("Name") && h.includes("Next"), "unsupported cell contents kept", h);
}
const clash = table("ll", tex`\multirow{2}{*}{Name}&Row\\Keep&Next`, false);
check(clash.includes("Name") && cells(rows(clash)[1]).join() === "Keep,Next", "do not consume a nonempty neighbor", clash);
// No partial deletion when the conflict is in the last slot. Reject
// placeholders reaching beyond the span, missing columns and nonblank @ text.
for (const body of [
  tex`\multicolumn{2}{c}{\multirow{3}*{Tall}}&A\\&&B\\&Keep&C`,
  tex`\multirow{2}*{Tall}&A&B\\\multicolumn{2}{c}{}&Keep`,
  tex`A&\multirow{2}*{Tall}&B\\Keep`,
  tex`\multirow{2}*{Tall}&A&B\\\multicolumn{1}{c@{!}}{}&Keep&C`,
  tex`\multirow{9007199254740992}*{Tall}&A&B\\&Keep&C`,
]) {
  const h = table("lll", body, false);
  check(h.includes("Keep") && h.includes("Tall") && (rows(h).length < 3 || cells(rows(h)[1]).length === 3), "invalid rectangle left intact", h);
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n${fails.join("\n")}` : `ok: multirow cells, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
