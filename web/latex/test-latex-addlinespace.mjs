// ci: checks.3 order=162 runner=bun
//   bun web/latex/test-latex-addlinespace.mjs
// booktabs manual p. 5. Run pdflatex on the fixture, then mutool draw -F trace on its PDF.
// Successive baselines through Fir are 12, 17, 20 TeX pt apart (PDF distances times 72.27/72).
// Oak to the rule centre is 6.85pt and the rule to Pine 14.65pt, including 3pt and 6pt of space
// respectively. Pine to Yew is back to 12pt. Check the extra space over the preview's usual padding.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installTables } from "./engine/render.mjs";
import * as tables from "./engine/tables.mjs";
import { declaresTables, Engine } from "./engine/pipeline.mjs";

const src = readFileSync(new URL("../../test/fixtures/latex/tabular/addlinespace.tex", import.meta.url), "utf8");
const render = (s) => new Engine({}).update(s, {});
const table = (body) => render(src.replace(/\\toprule[^]*?\\bottomrule/, () => body));
const rows = (r) => [...r.chunks.join("").matchAll(/<tr([^>]*)>(.*?)<\/tr>/g)];
const cold = render(src);
installTables(tables);
const result = render(src), rr = rows(result);
assert.deepEqual(result.problems, []);
assert.deepEqual(rr.map(([, , row]) => [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1])),
  [["Ash", "1"], ["Bay", "2"], ["Elm", "3"], ["Fir", "4"], ["Oak", "5"], ["Pine", "6"], ["Yew", "7"]]);
assert.deepEqual(rr.map(([, attr]) => attr.includes('class="ht"')), [true, false, false, false, true, true, false]);
assert.deepEqual(rr.map(([, attr]) => attr.includes("border-bottom")), [false, false, false, false, false, false, true]);
const pads = (row) => [...row.matchAll(/padding-(top|bottom):calc\(\.15em \+ ([^)]+)\)/g)].map((m) => m[1] + " " + m[2]);
const both = (s) => [s, s];
assert.deepEqual(rr.map(([, , row]) => pads(row)), [
  [], both("bottom 0.500em"), both("bottom 8.00pt"), [], both("bottom 3.00pt"), both("top 6.00pt"), [],
]);

// At 10pt the default and 5pt both add 4.981 PDF points. At 12pt they
// add 5.854 and 4.982. The default follows the font, explicit lengths do not.
for (const size of [10, 12]) {
  const scaled = render(String.raw`\documentclass[${size}pt]{article}
\usepackage{booktabs}
\pagestyle{empty}
\begin{document}
\begin{tabular}{l}
A\\B\\\addlinespace C\\\addlinespace[5pt]D\\\addlinespace[2pt]\addlinespace[4pt]E\\\addlinespace[6pt]F
\end{tabular}
\end{document}
`);
  assert.deepEqual(scaled.problems, []);
  assert.deepEqual(rows(scaled).map(([, , row]) => pads(row)), [
    [], ["bottom 0.500em"], ["bottom 5.00pt"], ["bottom 6.00pt"], ["bottom 6.00pt"], [],
  ]);
}
assert.ok(cold.needTables && declaresTables(src));
assert.ok(!declaresTables("\\usepackage{booktabs} % \\addlinespace"));
assert.ok(!result.needTables);

// No phantom row before the bottom rule. A span still replaces both columns after the option.
const span = table(String.raw`A&1\\\addlinespace[+2 pt]
\multicolumn{2}{c}{B}\\\addlinespace[2mm]\bottomrule`);
assert.deepEqual(span.problems, []);
const [a, b] = rows(span);
assert.equal(rows(span).length, 2);
assert.deepEqual(pads(a[2]), both("bottom 2.00pt"));
assert.match(b[1], /border-bottom/);
assert.match(b[2], /<td colspan="2"[^>]*>B<\/td>/);
assert.deepEqual(pads(b[2]), ["bottom 5.69pt"]);
const extra = rows(table(String.raw`A&1\\\addlinespace[2pt]\addlinespace[4pt]B&2\\\addlinespace[0pt]C&3\\\hline\addlinespace[.75em]D&4`));
assert.deepEqual(extra.map(([, , row]) => pads(row)), [both("bottom 6.00pt"), both("bottom 0.00pt"), [], both("top 0.750em")]);

// Both sides of one row, including the intercolumn material. TeX puts the colon on A's baseline.
const at = render(src.replace("{lr}", "{l@{:}r}").replace(/\\toprule[^]*?\\bottomrule/, () => String.raw`\toprule\addlinespace[2pt]
A&1\\\addlinespace[1ex]\addlinespace[2pt]B&2\\\bottomrule`));
assert.deepEqual(at.problems, []);
assert.deepEqual(pads(rows(at)[0][2]), Array(3).fill(["top 2.00pt", "bottom 1.000ex + 2.00pt"]).flat());
assert.deepEqual(pads(rows(at)[1][2]), []);

// The command still needs booktabs, a row boundary and a length the preview can draw.
const reported = (r) => r.problems.some((p) => p.kind === "command" && p.name === "addlinespace");
assert.ok(reported(render(src.replace("\\usepackage{booktabs}", ""))));
for (const bad of ["[-1pt]", "[2pt", "[]", "[2pt junk]", "[\\baselineskip]", "[2pt; color:red]"]) {
  const r = table("A&1\\\\\\addlinespace" + bad + "B&2");
  assert.ok(reported(r), bad);
  assert.doesNotMatch(r.chunks.join(""), /style="[^"]*color:red/);
}
assert.ok(reported(table(String.raw`A&\addlinespace B`)));
assert.ok(reported(render(String.raw`\documentclass{article}\usepackage{booktabs}\begin{document}A\addlinespace B\end{document}`)));
const broken = table(String.raw`A&1\\\addlinespace[3pt B&2\\C&3`);
assert.ok(reported(broken) && rows(broken).length === 3 && rows(broken)[2][2].includes(">C<"));
assert.ok(reported(table(String.raw`A&1\\\midrule\addlinespace\midrule B&2`)));
console.log("ok: booktabs row spacing, rules, following cells and unsupported uses");
