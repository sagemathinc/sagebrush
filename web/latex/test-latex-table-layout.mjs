// ci: checks.3 order=96 chrome env=LATEX_CLI_PNG=1
// Tables as a browser lays them out (#9144's review): what the preview's styles do in Chromium, measured, not only the
// styles written. Each case is rendered by the CLI to HTML, opened headless, and its entries' boxes measured: no entry
// is drawn over the next one (a spanning heading, an \mbox, a word wider than its column's share); a p column keeps its
// width; \normalsize inside a \large \mbox is the normal size.
//   node scripts/build-cli.mjs && node web/latex/test-latex-table-layout.mjs
//   (CHROME=/path/to/chrome; LATEX_CLI_PNG=1 makes a missing browser a failure, not a skip)
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const CLI = new URL("../../build/cli/pyjs.cjs", import.meta.url).pathname;
const browser = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((b) => existsSync(b));
if (!browser) {
  if (process.env.LATEX_CLI_PNG === "1") { console.log("FAIL: no Chromium-family browser (CHROME=...)"); process.exit(1); }
  console.log("skip: no Chromium-family browser (CHROME=...)"); process.exit(0);
}
if (!existsSync(CLI)) { console.log("FAIL: no build/cli/pyjs.cjs: run node scripts/build-cli.mjs first"); process.exit(1); }

let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 500)); };
const dir = mkdtempSync(join(tmpdir(), "sb-table-layout-"));

// (each table's cells, row by row: [left, right] in px; and the computed font sizes of marked words)
const MEASURE = `<pre id="sb-out"></pre><script>
const out = { tables: [...document.querySelectorAll("table")].map((t) => [...t.rows].map((r) => [...r.cells].map((c) => {
  const g = document.createRange(); g.selectNodeContents(c); const b = g.getBoundingClientRect(), cb = c.getBoundingClientRect();
  return { l: b.left, r: b.right, cl: cb.left, cr: cb.right };
}))), sizes: {}, tw: [...document.querySelectorAll("table")].map((t) => t.getBoundingClientRect().width), rules: [...document.querySelectorAll(".rule")].map((r) => r.getBoundingClientRect().width) };
for (const w of ["Before", "After", "Outside"]) { const it = document.createTreeWalker(document.body, 4); for (let n; (n = it.nextNode());) if (n.data.includes(w)) { out.sizes[w] = parseFloat(getComputedStyle(n.parentElement).fontSize); break; } }
document.getElementById("sb-out").textContent = JSON.stringify(out);
</script>`;
function layout(body) {
  const tex = join(dir, "t.tex"), html = join(dir, "t.html");
  writeFileSync(tex, "\\documentclass{article}\n\\usepackage{tabularx,calc}\n\\newlength{\\tw}\n\\begin{document}\n" + body + "\n\\end{document}\n");
  execFileSync(process.execPath, [CLI, "latex", "render", tex, "-o", html], { stdio: "ignore" });
  // (the CLI's page forbids scripts: the measuring one is let in here, for this test only)
  writeFileSync(html, readFileSync(html, "utf8").replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "").replace("</body>", MEASURE + "</body>"));
  const dom = execFileSync(browser, ["--headless", "--no-sandbox", "--disable-gpu", "--dump-dom", "file://" + html], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 });
  return JSON.parse(/<pre id="sb-out">([^<]*)<\/pre>/.exec(dom)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
}
// (the gap between each entry's text and the next entry's text in a row: negative is an overlap)
const gaps = (row) => row.slice(1).map((c, k) => c.l - row[k].r);

// ---- a spanning heading over an l and an X column, in a narrow table: the next column's entry not overwritten
{
  const m = layout("\\begin{tabularx}{180pt}{lXX}\n\\multicolumn{2}{c}{\\textbf{Recommendations}} & Cost \\\\\na & b & c\n\\end{tabularx}");
  const g = gaps(m.tables[0][0]);
  check(g.every((x) => x >= 0), "a \\multicolumn heading and the next entry: no overlap", g);
}
// ---- an \mbox in an X column: the next column's entry not overwritten
{
  const m = layout("\\begin{tabularx}{300pt}{lXX}\nImplementation & \\mbox{12 October 2026} & more words here\n\\end{tabularx}");
  const g = gaps(m.tables[0][0]);
  check(g.every((x) => x >= 0), "an \\mbox in an X column and the next entry: no overlap", g);
}
// ---- a word wider than its X column's share: no overlap either
{
  const m = layout("\\begin{tabularx}{150pt}{XX}\nIncomprehensibilities & next\n\\end{tabularx}");
  const g = gaps(m.tables[0][0]);
  check(g.every((x) => x >= 0), "a long word in a narrow X column: no overlap", g);
}
// ---- two X columns of wrapping text: both their shares (equal within a pixel)
{
  const m = layout("\\begin{tabularx}{300pt}{XX}\nshort & a much longer piece of text that wraps over several lines in its column\n\\end{tabularx}");
  const [a, b] = m.tables[0][0], wa = a.cr - a.cl, wb = b.cr - b.cl;
  check(Math.abs(wa - wb) <= 1, "two X columns of text: equal widths", [wa, wb]);
}
// ---- p columns spread by \extracolsep{\fill}: each its 50pt (66.7 px) and its text wrapped, not widened
{
  const m = layout("\\begin{tabularx}{300pt}{@{\\extracolsep{\\fill}}p{50pt}p{50pt}}\none two three four & five six seven eight\n\\end{tabularx}");
  const w = m.tables[0][0].map((c) => c.cr - c.cl);
  check(w.every((x) => x < 100), "p{50pt} columns: not widened to the table's width", w);
}
// ---- \normalsize in a \large \mbox: the normal size, between two large words
{
  const m = layout("{\\large \\mbox{Before \\normalsize After} Outside}");
  check(m.sizes.Before > m.sizes.After && Math.abs(m.sizes.Before - m.sizes.Outside) < 0.01 && Math.abs(m.sizes.Before / m.sizes.After - 1.2) < 0.01, "\\normalsize inside a \\large \\mbox: 1/1.2 of the words around", m.sizes);
}
// ---- saved widths, \setlength{\tw}{.4\linewidth}, as pdflatex has them: the rules drawn with them and the tables' widths in
//      shares of the line and em (a cell's padding .5em on each side), all in one page, the first rule the whole line
{
  const U = "\\rule{\\tw}{1pt}", W = "\\rule{\\linewidth}{1pt}", set = (v) => "\\setlength{\\tw}{" + v + "}";
  const tab = (spec, b) => "\\begin{tabular}{" + spec + "}" + b + "\\end{tabular}", tabx = (w, spec, b) => "\\begin{tabularx}{" + w + "}{" + spec + "}" + b + "\\end{tabularx}";
  // [name, source, the rules', the tables' widths: [share, em] or [share, em, px]]
  const CASES = [
    ["minipage-less-10pt", set("\\dimexpr\\linewidth-10pt\\relax") + "\\begin{minipage}{\\tw}" + U + "\\end{minipage}", [[1, 0, -40 / 3]], []],
    ["p-no-padding", set(".4\\textwidth") + tab("@{}p{\\tw}@{}", U), [[0.4, 0]], [[0.4, 0]]],
    ["p-padded", set(".4\\textwidth") + tab("p{\\tw}", U), [[0.4, 0]], [[0.4, 1]]],
    ["two-p", set(".2\\linewidth") + tab("p{\\tw}p{2\\tw}", U + "&\\rule{2\\tw}{1pt}"), [[0.2, 0], [0.4, 0]], [[0.6, 2]]],
    ["p-spanned", set(".3\\linewidth") + tab("p{\\tw}p{\\tw}", "\\multicolumn{2}{p{.5\\linewidth}}{a}\\\\" + U + "&B"), [[0.3, 0]], [[0.6, 2]]],
    ["p-in-a-minipage", set(".5\\linewidth") + "\\begin{minipage}{\\tw}" + set(".4\\linewidth") + tab("p{\\tw}", U) + "\\end{minipage}", [[0.2, 0]], [[0.2, 1]]],
    ["p-less-100pt", set("\\linewidth-100pt") + tab("p{\\tw}", U), [[1, 0, -400 / 3]], [[1, 1, -400 / 3]]],
    ["two-p-less-40pt", set(".5\\linewidth-40pt") + tab("p{\\tw}p{\\tw}", U + "&" + W), [[0.5, 0, -160 / 3], [0.5, 0, -160 / 3]], [[1, 2, -320 / 3]]],
    ["four-p-over-the-line", set(".25\\linewidth") + tab("*{4}{p{\\tw}}", [U, U, U, W].join("&")), [[0.25, 0], [0.25, 0], [0.25, 0], [0.25, 0]], [[1, 4]]],
    ["X-X", set(".25\\linewidth") + tabx("\\linewidth", "XX", U + "&B"), [[0.25, 0]], [[1, 0]]],
    ["X-X-half", set(".5\\linewidth") + tabx("\\tw", "XX", "\\rule{.25\\tw}{1pt}&" + W), [[0.125, 0], [0.25, -1]], [[0.5, 0]]],
    ["p-X-X", set(".2\\linewidth") + tabx("\\linewidth", "p{\\tw}XX", U + "&" + U + "&B"), [[0.2, 0], [0.2, 0]], [[1, 0]]],
    ["p60-X", set(".25\\linewidth") + tabx("\\linewidth", "p{60pt}X", "a&" + U + W), [[0.25, 0], [1, -2, -80]], [[1, 0]]],
  ];
  const m = layout("\\rule{\\linewidth}{1pt}\\rule{10em}{1pt}\n\n" + CASES.map((c) => "\\noindent" + c[1] + "\n\n").join("")), [L, em10] = m.rules;
  const near = (got, want) => got.length === want.length && want.every(([s, e, px = 0], k) => Math.abs(got[k] - (s * L + e * em10 / 10 + px)) < 1);
  let r = 2, t = 0;
  for (const [name, , rules, tables] of CASES) {
    const gr = m.rules.slice(r, r += rules.length), gt = m.tw.slice(t, t += tables.length);
    check(near(gr, rules) && near(gt, tables), "saved width, " + name, { L, em10, gr, gt });
  }
}

rmSync(dir, { recursive: true, force: true });
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: tables as Chromium lays them out, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
