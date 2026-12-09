// ci: web-browser/board-unit.2 order=132 runner=bun
// A size or font switch in the middle of a paragraph styles the text after it only (\small, \normalsize, \bfseries:
// the text before keeps its style), and tabularx's width: the table as wide as asked, its X columns sharing what the
// other columns leave (the tabularx manual). Found in a talk's slides (William's, Dec 9 2026); neutral text here.
//   bun web/latex/test-latex-switch-runs.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex } from "./engine/render.mjs";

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

// ---- tabularx: its width, the X columns sharing the rest; a tabular's columns as before
{
  const h = doc("\\begin{tabularx}{\\textwidth}{lXX}\na & b & c \\\\\n\\end{tabularx}");
  check(/<table class="tabular" style="width:100\.00%">/.test(h), "tabularx{\\textwidth}: the table's width", h.slice(0, 400));
  check(/<td class="al-l" style="width:1%;white-space:nowrap;">a<\/td><td class="al-l" style="width:50\.00%;">b<\/td><td class="al-l" style="width:50\.00%;">c<\/td>/.test(h), "tabularx: an l column its text's width, the X columns half each", h.slice(0, 500));
  const half = doc("\\begin{tabularx}{0.5\\linewidth}{Xr}\na & b \\\\\n\\end{tabularx}");
  check(/style="width:50\.00%"/.test(half) && /style="width:100\.00%;">a/.test(half), "tabularx{0.5\\linewidth}: half the line, its one X column the rest", half.slice(0, 400));
  const small = doc("\\footnotesize\n\\begin{tabular}{l}\nCell words \\\\\n\\end{tabular}");
  check(/<span class="sz-foot"><table class="tabular"><tbody><tr><td class="al-l">Cell words<\/td>/.test(small), "a table in \\footnotesize: its cells as small as the text around, not .8 of it", small.slice(small.indexOf("<table") - 40, small.indexOf("<table") + 200));
  const t = doc("\\begin{tabular}{lr}\na & b \\\\\n\\end{tabular}");
  check(!/style="width/.test(t), "a tabular: no widths, as before", t.slice(0, 300));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: switches mid-paragraph and tabularx's width, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
