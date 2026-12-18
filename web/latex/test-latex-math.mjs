// ci: checks.3 order=107 runner=bun
// The math fix-ups in the LaTeX preview (web/latex/engine/mathfix.mjs, a lazy chunk installed by the host as beamer's
// code is), without a browser, with the real KaTeX: each formula of the scoreboard's math clusters (bench/latex results
// of Dec 17 2026: KaTeX errors and commands KaTeX doesn't know) first as the preview drew it before the chunk (an error
// or an unknown command, and the render asking for the chunk: needMath), then drawn once the chunk is installed. Each
// fixture is synthetic with neutral text; what each command does is its package's documentation and TeX Live's output.
//   bun web/latex/test-latex-math.mjs
import katex from "katex";
import { Engine, withChunks, declaresMath } from "./engine/pipeline.mjs";
import { setKatex, installMathfix } from "./engine/render.mjs";
import * as mathfix from "./engine/mathfix.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (body, pre = "") => new Engine({}).update("\\documentclass{article}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n", {});
const html = (r) => r.chunks.join("");
const kinds = (r) => r.problems.map((p) => p.kind + ":" + p.name.slice(0, 40));

// the cluster's formulas, each one KaTeX can't draw as written
const CASES = {
  // (A002, A024: the array package's @{...} between columns)
  "@{} in an array's columns": "Words before. \\[ \\begin{array}{c@{\\quad}l} 1 & x \\\\ 2 & y \\end{array} \\] Words after.",
  // (A024: booktabs' rules in an array, with an @{})
  "booktabs rules in an array": "Words. \\[ \\begin{array}{c@{\\qquad}cc} \\toprule n & 1 & 2 \\\\ \\midrule e & 0 & 1 \\\\ \\bottomrule \\end{array} \\]",
  // (A020, A026: amsmath's \intertext with a formula in its text)
  "\\intertext with $...$": "Words. \\begin{align*} a &= b \\\\ \\intertext{since $b$ is small} c &= d \\end{align*}",
  // (A066: \mbox with a formula, in a case)
  "\\mbox with $...$ in cases": "Words. \\[ f = \\left\\{ \\begin{array}{ll} 1 & \\mbox{ for $x<1$} \\\\ 2 & \\mbox{ otherwise} \\end{array} \\right. \\]",
  // (A091: \mbox{$\mathbb R$} as a set's name)
  "\\mbox{$\\mathbb R$}": "Words. $x \\in \\mbox{$\\mathbb{R}$}^2$ and more words.",
  // (A024-like: p{} and *{}{} in a specification)
  "p{w} and *{n}{c} columns": "Words. \\[ \\begin{array}{*{3}{c}|p{2cm}} 1 & 2 & 3 & x \\end{array} \\]",
};
// commands KaTeX doesn't know (the mathcommand clusters: mbox 7 docs, ensuremath 6, mathds 5, Tilde 4, ...)
const COMMANDS = "Words. $\\mathds{1} + \\mathbbm{1} + \\Tilde{H} + \\ensuremath{x}\\xspace + \\mbox{a} + {\\normalfont b}$ more.";

// ---- before the chunk: what the preview drew without it, and the render asking for it
const before = {};
for (const [name, body] of Object.entries(CASES)) {
  const r = doc(body);
  before[name] = r;
  check(r.needMath === true && (r.problems.some((p) => p.kind === "math") || r.problems.some((p) => p.kind === "mathcommand")), "before the chunk, " + name + ": KaTeX fails or has an unknown command, and the render asks for the fix-ups", kinds(r));
}
{
  const r = doc(COMMANDS);
  const names = r.problems.filter((p) => p.kind === "mathcommand").map((p) => p.name).sort();
  check(r.needMath === true && ["Tilde", "ensuremath", "mathbbm", "mathds", "mbox", "normalfont", "xspace"].every((n) => names.includes(n)), "before the chunk: each command KaTeX doesn't know is said, and the render asks for the fix-ups", names);
  const plain = doc("Words. $x^2 + \\frac{a}{b}$ and \\[ \\begin{array}{cl} 1 & x \\end{array} \\]");
  check(plain.needMath === false && !plain.problems.length, "a document whose formulas KaTeX draws as written never asks for the fix-ups", kinds(plain));
}

// ---- the source's cheap look (the worker fetches the chunk with KaTeX's when it says yes)
{
  const yes = ["$\\ensuremath{x}$", "\\mbox{for $x$}", "\\begin{array}{c@{}l}", "\\begin{array}{*{2}{c}}", "\\toprule", "\\intertext{a}", "\\mathds{1}"];
  const no = ["$x^2$", "\\begin{array}{cl}", "\\mbox{text}", "\\mathbf{1}", "\\midrulex", "\\begin{tabular}{c}"];
  check(yes.every(declaresMath) && !no.some(declaresMath), "declaresMath: yes for what the fix-ups are for, no for formulas KaTeX draws as written", { yes: yes.map(declaresMath), no: no.map(declaresMath) });
}

// ---- the order: the math fix-ups last, after beamer's, PythonTeX's and the figures'; a failed one's notice kept
{
  const order = [];
  const res = (o = {}) => ({ chunks: ["<p>x</p>"], chunkPos: [0], problems: [], ...o });
  const load = (k, fail) => async () => { order.push(k); if (fail) throw new Error(k + " missing"); };
  let n = 0;
  const again = () => res(n++ === 0 ? { needMath: true } : {});
  const r = await withChunks(res({ needBeamer: true }), { beamer: load("beamer"), pythontex: load("py"), figures: load("figures"), math: load("math") }, again);
  check(order.join() === "beamer,math" && !r.needMath, "withChunks: the math fix-ups after beamer's code, when the rerender asks for them", order);
  order.length = 0; n = 0;
  const r2 = await withChunks(res({ needFigures: true }), { beamer: load("beamer"), pythontex: load("py"), figures: load("figures", true), math: load("math") }, () => res({ needMath: true }));
  check(order.join() === "figures" && r2.problems.some((p) => p.kind === "figures") && r2.chunks[0].includes("could not be loaded"), "a failed figures' chunk: its notice kept, and nothing rendered again after it", { order, p: r2.problems });
  order.length = 0;
  const r3 = await withChunks(res({ needMath: true }), { beamer: load("beamer"), pythontex: load("py"), figures: load("figures"), math: load("math", true) }, () => res());
  check(order.join() === "math" && r3.problems.some((p) => p.kind === "mathfix") && r3.chunks[0].includes("The math fix-ups could not be loaded"), "a failed math chunk: the formulas as before, with the notice and its problem", { order, p: r3.problems });
}

// ---- fix(): only an array's column specification is touched
{
  const same = ["a@b + c", "\\begin{array}{c} a@{b} & !{c} \\end{array}", "\\text{p{2cm}} \\mathbf{x}", "x_{*{2}{c}}"];
  const fixed = same.map(mathfix.fix);
  check(fixed[0] === same[0] && fixed[2] === same[2] && fixed[3] === same[3] && fixed[1] === same[1], "fix(): an @, !, p or * outside an array's column specification stays as written", fixed);
  check(mathfix.fix("\\begin{array}{c@{\\quad}l} a@{b} \\end{array}") === "\\begin{array}{cl} a@{b} \\end{array}", "fix(): the specification's @{} dropped, the body's untouched", mathfix.fix("\\begin{array}{c@{\\quad}l} a@{b} \\end{array}"));
  check(mathfix.colspec("*{3}{c}|>{\\bfseries}p{2cm}!{:}r") === "ccc|lr" && mathfix.colspec("*{100}{c}") === "*{100}{c}" && mathfix.colspec("lcr") === "lcr", "colspec(): *{n}{} written out (n at most 64), >{} and !{} dropped, p{w} as l", [mathfix.colspec("*{3}{c}|>{\\bfseries}p{2cm}!{:}r"), mathfix.colspec("*{100}{c}")]);
  check(mathfix.fix("\\begin{array}{cc} \\toprule[1pt] a & b \\\\ \\cmidrule(lr){1-2} c & d \\end{array}") === "\\begin{array}{cc} \\toprule  a & b \\\\  c & d \\end{array}", "fix(): a booktabs rule's [width] dropped, \\cmidrule's partial rule none", mathfix.fix("\\begin{array}{cc} \\toprule[1pt] a & b \\\\ \\cmidrule(lr){1-2} c & d \\end{array}"));
}

// ---- the chunk installed: the same formulas drawn (the cache marked, so the earlier failure isn't reused)
installMathfix(mathfix);
for (const [name, body] of Object.entries(CASES)) {
  const r = doc(body);
  const h = html(r);
  check(!r.needMath && !h.includes("katex-error") && !r.problems.some((p) => p.kind === "math" || p.kind === "mathcommand"), "with the fix-ups, " + name + ": drawn, nothing said", { p: kinds(r), was: kinds(before[name]) });
}
{
  const r = doc(COMMANDS), h = html(r);
  check(!r.problems.length && !h.includes("katex-error") && /mathbb/.test(h) && !/class="[^"]*mathbf/.test(h), "with the fix-ups: \\mathds and \\mathbbm double-struck, \\Tilde an accent, \\ensuremath, \\mbox, \\normalfont and \\xspace drawn, nothing said", kinds(r));
  const ti = html(doc("Words. \\begin{align*} a &= b \\\\ \\intertext{since $b$ is small} c &= d \\end{align*}"));
  check(/since/.test(ti) && /small/.test(ti), "\\intertext's text is in the display", ti.slice(0, 300));
  // (the document's own definition wins over the fix-ups' macro)
  const own = doc("Words. $\\mathds{1}$ more.", "\\newcommand{\\mathds}[1]{\\mathbf{#1}}\n");
  check(/mathbf/.test(html(own)) && !/mathbb/.test(html(own)), "a document's own \\mathds is its own, not the fix-ups'", html(own).slice(0, 300));
  // (a document's own column type stays the document's: \newcolumntype is outside any formula)
  const nct = doc("\\begin{tabular}{c@{ -- }l} a & b \\end{tabular} Words. $x$", "\\usepackage{array}\n");
  check(!nct.problems.some((p) => p.kind === "math"), "a tabular's @{} in the text is not a formula's: untouched", kinds(nct));
}

console.log(fails.length ? "FAIL: " + fails.join("\n  ") : `ok: the math fix-ups, ${checks} checks`);
if (fails.length) process.exit(1);
