// ci: web-browser/board-unit.2 order=132 runner=bun
// A size or font switch in the middle of a paragraph styles the text after it only (\small, \normalsize, \bfseries:
// the text before keeps its style), and tabularx's width: the table as wide as asked, its X columns sharing what the
// other columns leave (the tabularx manual). Found in a talk's slides (William's, Dec 9 2026); neutral text here.
//   bun web/latex/test-latex-switch-runs.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLengths } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (body) => new Engine({}).update("\\documentclass{article}\n\\usepackage{tabularx}\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join("");
const p = (h) => (/<div class="p">(.*?)<\/div>/.exec(h) ?? [])[1] ?? h.slice(0, 300);

// ---- a switch mid-paragraph: what comes before it is as it was
check(p(doc("Plain words \\small small words.")) === 'Plain words <span class="sz-small">small words.</span>', "\\small mid-paragraph: the words before it not small", p(doc("Plain words \\small small words.")));
check(p(doc("{\\large Big \\normalsize normal}")) === '<span class="sz-large">Big </span>normal', "\\normalsize after \\large: the large words stay large", p(doc("{\\large Big \\normalsize normal}")));
check(p(doc("Plain \\bfseries bold")) === 'Plain <span class="b">bold</span>', "\\bfseries mid-paragraph: the words before it not bold", p(doc("Plain \\bfseries bold")));

// ---- a box or span in sized text: sized once (the span around it has the size), before a switch and after it
{
  const h = p(doc("{\\large \\mbox{Large} \\normalsize Normal}")), f = p(doc("{\\large \\fbox{Large} \\normalsize Normal}"));
  check(h === '<span class="sz-large"><span class="mbox">Large</span> </span>Normal' && /^<span class="sz-large"><span class="tex-fbox">Large<\/span> <\/span>Normal$/.test(f), "\\mbox and \\fbox in \\large text: large once, not 1.2 of large", [h, f]);
}

// ---- tabularx: its width, the X columns sharing the rest; a tabular's columns as before
{
  const h = doc("\\begin{tabularx}{\\textwidth}{lXX}\na & b & c \\\\\n\\end{tabularx}");
  check(/<table class="tabular" style="width:100\.00%">/.test(h), "tabularx{\\textwidth}: the table's width", h.slice(0, 400));
  check(/<td class="al-l" style="width:0;white-space:nowrap;">a<\/td><td class="al-l" style="width:50\.00%;">b<\/td><td class="al-l" style="width:50\.00%;">c<\/td>/.test(h), "tabularx: an l column its text's width, the X columns half each", h.slice(0, 500));
  const half = doc("\\begin{tabularx}{0.5\\linewidth}{Xr}\na & b \\\\\n\\end{tabularx}");
  check(/style="width:50\.00%"/.test(half) && /style="width:100\.00%;">a/.test(half), "tabularx{0.5\\linewidth}: half the line, its one X column the rest", half.slice(0, 400));
  const small = doc("\\footnotesize\n\\begin{tabular}{l}\nCell words \\\\\n\\end{tabular}");
  check(/<span class="sz-foot"><table class="tabular"><tbody><tr><td class="al-l">Cell words<\/td>/.test(small), "a table in \\footnotesize: its cells as small as the text around, not .8 of it", small.slice(small.indexOf("<table") - 40, small.indexOf("<table") + 200));
  // (the review's cases, round 1: a p column keeps its width beside X columns; no X column: the width only with
  //  \extracolsep{\fill}; a sign, and a share of the line over 1)
  const p = doc("\\begin{tabularx}{300pt}{p{100pt}XX}\na & x & y \\\\\n\\end{tabularx}");
  check(/<td class="al-l" style="width:100\.00pt;min-width:100\.00pt;">a/.test(p), "tabularx: a p column its width, kept beside the X columns", p.slice(p.indexOf("<table"), p.indexOf("<table") + 300));
  const fill = doc("\\begin{tabularx}{300pt}{@{\\extracolsep{\\fill}}lr}\na & b \\\\\n\\end{tabularx}"), nofill = doc("\\begin{tabularx}{300pt}{lr}\na & b \\\\\n\\end{tabularx}");
  check(/<table class="tabular" style="width:300\.00pt">/.test(fill) && /<table class="tabular">/.test(nofill), "tabularx without X: its width with \\extracolsep{\\fill} only", [fill.slice(fill.indexOf("<table"), fill.indexOf("<table") + 60), nofill.slice(nofill.indexOf("<table"), nofill.indexOf("<table") + 60)]);
  const w = (x) => (/<table class="tabular" style="width:([^"]+)"/.exec(doc("\\begin{tabularx}{" + x + "}{XX}\na & b \\\\\n\\end{tabularx}")) ?? [])[1];
  check(w("+200pt") === "200.00pt" && w("1.1\\linewidth") === "110.00%" && w("\\linewidth") === "100.00%", "tabularx widths: a sign, a share over 1, the line itself", [w("+200pt"), w("1.1\\linewidth"), w("\\linewidth")]);
  const t = doc("\\begin{tabular}{lr}\na & b \\\\\n\\end{tabular}");
  check(!/style="width/.test(t), "a tabular: no widths, as before", t.slice(0, 300));
}

// ---- the review's cases (round 2): a link keeps the text's colour; p columns spread by \extracolsep keep their widths;
// an X column with an unbreakable box widens; a span over X columns doesn't unbalance them; a size switch inside a
// box (and a table cell) is relative to the box's own size
{
  const D = (b) => new Engine({}).update("\\documentclass{article}\n\\usepackage{tabularx}\\usepackage{color}\\usepackage{hyperref}\n\\begin{document}\n" + b + "\n\\end{document}\n", {}).chunks.join("");
  const l = D("{\\color{red} Before \\href{https://example.org}{Linked text} After}");
  check(/<a [^>]*>(<span style="color:#f00">)?Linked text/.test(l) && /color:#f00/.test(l.slice(l.indexOf("<a "), l.indexOf("</a>"))), "\\href in red text: the link's text red too", l.slice(l.indexOf("<a ") - 60, l.indexOf("</a>") + 4));
  const f = D("\\begin{tabularx}{300pt}{@{\\extracolsep{\\fill}}p{50pt}p{50pt}}one two & three four\\end{tabularx}");
  check(/<table class="tabular">/.test(f) && /style="width:50\.00pt;(padding-left:0;)?">one two/.test(f), "\\extracolsep{\\fill} with p columns: no table width, each p its own", f.slice(f.indexOf("<table"), f.indexOf("<table") + 200));
  const b = D("\\begin{tabularx}{300pt}{XX}\\mbox{An indivisible box} & Another entry\\end{tabularx}");
  check(/<td class="al-l" style="width:50\.00%;"><span class="mbox">/.test(b) && /style="width:50\.00%;">Another/.test(b), "X columns: their shares, no max-width (the layout itself: test-latex-table-layout.mjs)", b.slice(b.indexOf("<table"), b.indexOf("<table") + 300));
  const m = D("\\begin{tabularx}{300pt}{lXX}\\multicolumn{2}{c}{A longer heading} & Third \\\\ a & b & c\\end{tabularx}");
  check(/<td colspan="2" class="al-c">A longer heading/.test(m), "a \\multicolumn over an X column: no single column's width style (the layout: test-latex-table-layout.mjs)", m.slice(m.indexOf("<table"), m.indexOf("<table") + 300));
  check(p(doc("{\\large \\mbox{Before \\normalsize After} Outside}")) === '<span class="sz-large"><span class="mbox">Before <span style="font-size:0.8333em">After</span></span> Outside</span>', "\\normalsize in a \\large box: normal size (1/1.2 em)", p(doc("{\\large \\mbox{Before \\normalsize After} Outside}")));
  const c = doc("{\\footnotesize Outer \\begin{tabular}{l}Before \\normalsize After\\end{tabular}}");
  check(/<td class="al-l">Before <span style="font-size:1\.2500em">After<\/span><\/td>/.test(c), "\\normalsize in a \\footnotesize table's cell: normal size", c.slice(c.indexOf("<table"), c.indexOf("<table") + 200));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: switches mid-paragraph and tabularx's width, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
