// ci: checks.3 order=107 runner=bun
// The math fix-ups in the LaTeX preview (web/latex/engine/mathfix.mjs, a lazy chunk installed by the host as beamer's
// code is), without a browser, with the real KaTeX: each formula of the scoreboard's math clusters (bench/latex results
// of Dec 17 2026: KaTeX errors and commands KaTeX doesn't know) first as the preview drew it before the chunk (an error
// or an unknown command, and the render asking for the chunk: needMath), then drawn once the chunk is installed. Each
// fixture is synthetic with neutral text; what each command does is its package's documentation and TeX Live's output.
//   bun web/latex/test-latex-math.mjs
import katex from "katex";
import { Engine, withChunks, declaresMath } from "./engine/pipeline.mjs";
import { setKatex, installMathfix, installFigures } from "./engine/render.mjs";
import * as figures from "./engine/figures.mjs";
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
  // (*{n}{cols}, its count braced or not, and a spacing insert)
  // (A062, A072, A075, A048: the physics package; A031, A062: \\textsc; A087, A090: \\nicefrac; A020: \\uppercase; A098:
  //  \\mathcal\\mathbb)
  "physics: \\dv \\pdv \\dd \\comm \\abs \\expval \\qty \\order \\vb": "Words. \\[ \\dv[2]{f}{x} + \\pdv{f}{x}{y} + \\int g \\dd x + \\comm{A}{B} + \\abs{\\dv{f}{t}} + \\expval{A}{\\Psi} + \\qty(\\frac{a}{b}) + \\order{x^2} + \\vb{v} \\]",
  "\\textsc, \\nicefrac, \\uppercase, \\mathcal\\mathbb": "Words. $\\textsc{Abc} + \\nicefrac{1}{2} + \\operatorname{\\uppercase{ii\\relax}} + \\mathcal \\mathbb N_+$ more.",
  // (A017, A050: a tabular inside a formula)
  "a tabular in a formula": "Words. \\[ \\begin{array}{c} \\text{Table} \\\\ \\begin{tabular}{|c|c|} \\hline name & $x^2$ \\\\ \\hline \\multicolumn{2}{c}{both} \\\\ \\hline \\end{tabular} \\end{array} \\]",
  "*{n}{c} and *n{c} columns": "Words. \\[ \\begin{array}{*{3}{c}|*2{c@{\\,}}} 1 & 2 & 3 & x & y \\end{array} \\]",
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

// (a document's own math symbol from a symbol font: number theory's Tate-Shafarevich group, the wncy Cyrillic font's
//  "58, inline, with subscripts and in a display; TeX Live draws the Cyrillic Sha there, Dec 19 2026)
const SHA_PRE = "\\DeclareFontFamily{U}{wncy}{}\n\\DeclareFontShape{U}{wncy}{m}{n}{<->wncyr10}{}\n\\DeclareSymbolFont{cyrillic}{U}{wncy}{m}{n}\n\\DeclareMathSymbol{\\Sha}{\\mathord}{cyrillic}{\"58}\n";
const SHA_BODY = "The group $\\Sha$ and $\\Sha_E(\\mathbb{Q})[p]$ are finite, and $$\\dim\\Sha_E(K)[p]\\le r.$$";
{
  const r = doc(SHA_BODY, SHA_PRE), names = r.problems.map((p) => p.kind + ":" + p.name);
  const g = doc("$\\Gamma$", "\\DeclareSymbolFont{myrm}{OT1}{cmr}{m}{n}\n\\DeclareMathSymbol{\\Gamma}{\\mathord}{myrm}{33}\n");
  check(g.needMath === true, "before the chunk, a built-in's name declared as a symbol (\\Gamma) asks for the fix-ups, so it isn't drawn as the built-in in silence", kinds(g));
  check(r.needMath === true && names.filter((n) => n === "mathcommand:Sha").length === 3 && !names.some((n) => /^precommand:Declare/.test(n)), "before the chunk, a \\DeclareMathSymbol's \\Sha: its declarations read, the symbol unknown, and the render asks for the fix-ups", names);
}

// ---- the source's cheap look (the worker fetches the chunk with KaTeX's when it says yes)
{
  const yes = ["\\DeclareMathSymbol{\\Sha}{\\mathord}{cyrillic}{\"58}", "$\\ensuremath{x}$", "\\mbox{for $x$}", "\\begin{array}{c@{}l}", "\\begin{array}{*{2}{c}}", "\\toprule", "\\intertext{a}", "\\mathds{1}"];
  const no = ["$x^2$", "\\begin{array}{cl}", "\\mbox{text}", "\\mathbf{1}", "\\midrulex", "\\begin{center}"];
  check(yes.every(declaresMath) && !no.some(declaresMath), "declaresMath: yes for what the fix-ups are for, no for formulas KaTeX draws as written", { yes: yes.map(declaresMath), no: no.map(declaresMath) });
}

// (#18158: a TikZ node's text KaTeX can't typeset without the fix-ups asks for them, as a formula in the text does: a
//  picture whose only such formula is a label, its first render without the chunk; the figures' chunk installed for it)
installFigures(figures);
const TIKZ_LABEL = "\\begin{tikzpicture}\\node at (0,0) {$\\mathds{1}$};\\end{tikzpicture}";
{
  const r = doc(TIKZ_LABEL);
  check(r.needMath === true && r.problems.some((p) => p.kind === "not-rendered"), "before the chunk, a TikZ node's \\mathds{1}: not drawn, and the render asks for the fix-ups", { need: r.needMath, p: kinds(r) });
  const ok = doc("\\begin{tikzpicture}\\node at (0,0) {$x^2$};\\end{tikzpicture}");
  check(ok.needMath === false && !ok.problems.length, "a TikZ node's formula KaTeX draws as written never asks for the fix-ups", { need: ok.needMath, p: kinds(ok) });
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
  // (a document that needs the math fix-ups and geometry's options: both fetched, geometry's last, whichever fails; a
  //  failed one's notice and problem stay on what the other's rerender gives)
  const both = async (math, geometry) => {
    order.length = 0;
    let m = false, g = false;
    const now = () => res({ needMath: !m, needGeometry: !g });
    const ld = (k, fail, set) => async () => { order.push(k); if (fail) throw new Error(k + " missing"); set(); };
    const r = await withChunks(now(), { beamer: load("beamer"), pythontex: load("py"), figures: load("figures"), math: ld("math", math, () => { m = true; }), geometry: ld("geometry", geometry, () => { g = true; }) }, now);
    const notices = [...r.chunks.join("").matchAll(/<div class="bounderr">([^<]*?) could not be loaded/g)].map((x) => x[1]).sort().join("+");
    return [order.join(), r.problems.map((p) => p.kind).sort().join(), notices, !!r.needMath, !!r.needGeometry].join("|");
  };
  const mg = [await both(), await both(true), await both(false, true), await both(true, true)];
  check(mg.join("\n") === ["math,geometry|||false|false", "math,geometry|mathfix|The math fix-ups|true|false", "math,geometry|geometry|geometry's page|false|true",
    "math,geometry|geometry,mathfix|The math fix-ups+geometry's page|true|true"].join("\n"), "withChunks: the math fix-ups then geometry's, each fetched whichever fails, each failure's problem and notice there once", mg);
}

// ---- fix(): only what keeps the formula's meaning; anything else as written, so KaTeX and check still say it
{
  const same = ["a@b + c", "\\begin{array}{c} a@{b} & !{c} \\end{array}", "\\text{p{2cm}} \\mathbf{x}", "x_{*{2}{c}}"];
  const fixed = same.map((x) => mathfix.fix(x));
  check(fixed.every((f, k) => f === same[k]), "fix(): an @, !, p or * outside an array's column specification stays as written", fixed);
  check(mathfix.fix("\\begin{array}{c@{\\quad}l} a@{b} \\end{array}") === "\\begin{array}{cl} a@{b} \\end{array}", "fix(): a spacing @{} dropped from the specification, the body's untouched", mathfix.fix("\\begin{array}{c@{\\quad}l} a@{b} \\end{array}"));
  check(mathfix.colspec("*{3}{c}|>{\\displaystyle}c!{\\,}r") === "ccc|cr" && mathfix.colspec("*2{l}") === "ll" && mathfix.colspec("lcr") === "lcr", "colspec(): *{n}{} and *n{} written out; spacing and a math style dropped", [mathfix.colspec("*{3}{c}|>{\\displaystyle}c!{\\,}r"), mathfix.colspec("*2{l}")]);
  // (Codex on #18087, round 1: what would change the formula, or grow without bound, is left as written)
  check(mathfix.colspec("c@{=}c") === null && mathfix.colspec("c@{\\,+\\,}c") === null && mathfix.colspec(">{\\bfseries}c") === null && mathfix.colspec("p{2cm}l") === null, "colspec(): an insert that prints (@{=}, @{+}), a cell's font, a text column: not made (null), so KaTeX says it", [mathfix.colspec("c@{=}c"), mathfix.colspec("p{2cm}l")]);
  check(mathfix.colspec("*{64}{*{64}{*{64}{c}}}") === null && mathfix.colspec("*{256}{c}").length === 256 && mathfix.colspec("*{257}{c}") === null, "colspec(): a written-out specification at most COLS_MAX (256) columns, nested repeats included", mathfix.colspec("*{257}{c}"));
  check(mathfix.fix("\\begin{array}{cc} \\toprule[1pt] a & b \\\\ \\cmidrule[1pt](lr){1-2} c & d \\\\ \\addlinespace[2pt] e & f \\end{array}") === "\\begin{array}{cc} \\toprule  a & b \\\\ \\relax  c & d \\\\ \\addlinespace  e & f \\end{array}", "fix(): a booktabs rule's [width] and \\addlinespace's dropped, \\cmidrule[w](trim){a-b} a \\relax", mathfix.fix("\\begin{array}{cc} \\toprule[1pt] a & b \\\\ \\cmidrule[1pt](lr){1-2} c & d \\\\ \\addlinespace[2pt] e & f \\end{array}"));
  check(mathfix.fix("a\\\\toprule[4]c \\\\cmidrule{42}d") === "a\\\\toprule[4]c \\\\cmidrule{42}d", "fix(): the letters after a \\\\ are not a command", mathfix.fix("a\\\\toprule[4]c \\\\cmidrule{42}d"));
  check(mathfix.fix("a+\\cmidrule{x}+\\toprule[2]", { "\\cmidrule": "\\operatorname{avg}", "\\toprule": "t" }) === "a+\\cmidrule{x}+\\toprule[2]", "fix(): a command the document defines is its own", mathfix.fix("a+\\cmidrule{x}+\\toprule[2]", { "\\cmidrule": "x" }));
  check(mathfix.fix("\\begin{array}[t]{c@{}r}1&2\\end{array}") === "\\begin{array}{cr}1&2\\end{array}", "fix(): an array's [t] position dropped (KaTeX takes none)", mathfix.fix("\\begin{array}[t]{c@{}r}1&2\\end{array}"));
  check(mathfix.fix("\\mbox{for \\ensuremath{x^2} and $\\ensuremath{y}$} + \\ensuremath{z}") === "\\mbox{for $x^2$ and $\\ensuremath{y}$} + \\ensuremath{z}", "fix(): \\ensuremath in a text argument, outside its $...$, made $...$", mathfix.fix("\\mbox{for \\ensuremath{x^2} and $\\ensuremath{y}$} + \\ensuremath{z}"));
  check(mathfix.fix("\\mathds{1}+\\mathbbm{ 2 }+\\mathds{R}") === "\\mathrm{\u{1d7d9}}+\\mathrm{\u{1d7da}}+\\mathds{R}", "fix(): a double-struck digit as Unicode's (KaTeX's \\mathbb has none), a letter left to the macro", mathfix.fix("\\mathds{1}+\\mathbbm{ 2 }+\\mathds{R}"));
}

// ---- the physics package and the others of PR 2: TeX Live 2023's output of each (physics, nicefrac: output only)
{
  const F = (x) => mathfix.fix(x);
  const rows = [
    ["\\dv[2]{f}{x}", "\\frac{\\mathrm{d}^{2} f}{\\mathrm{d} {x}^{2}}"],
    ["\\dv{x}", "\\frac{\\mathrm{d}}{\\mathrm{d} {x}}"],
    ["\\dv*{f}{x}", "\\mathrm{d} f/\\mathrm{d} {x}"],
    ["\\pdv{f}{x}{y}", "\\frac{\\partial^{2} f}{\\partial x \\partial y}"],
    ["\\pdv[2]{f}{x}", "\\frac{\\partial^{2} f}{\\partial {x}^{2}}"],
    ["\\dd x", "\\mathop{}\\!\\mathrm{d}x"],
    ["\\dd[3]{x}", "\\mathop{}\\!\\mathrm{d}^{3}{x}"],
    ["\\comm{A}{B}", "\\left[A,B\\right]"],
    ["\\abs*{x}", "\\lvert x\\rvert "],
    ["\\abs{\\dv{f}{x}}", "\\left\\lvert \\frac{\\mathrm{d} f}{\\mathrm{d} {x}}\\right\\rvert "],
    ["\\expval{A}{\\Psi}", "\\left\\langle \\Psi\\middle|A\\middle|\\Psi\\right\\rangle "],
    ["\\mel{a}{O}{b}", "\\left\\langle a\\middle|O\\middle|b\\right\\rangle "],
    ["\\qty(\\frac{a}{b})", "\\left(\\frac{a}{b}\\right)"],
    ["\\qty[x]", "\\left[x\\right]"],
    ["\\order{x^2}", "\\mathcal{O}\\left(x^2\\right)"],
    ["\\vb{v} \\vb*{\\alpha}", "\\mathbf{v} \\boldsymbol{\\alpha}"],
    ["\\operatorname{\\uppercase{ii\\relax}}", "\\operatorname{II}"],
    ["\\mathcal \\mathbb N_+", "N_+"],
    ["\\pdv*{f}{x}{y}", "\\partial^{2} f/\\partial x \\partial y"],
    ["\\comm*{A}{B}+\\acomm*{A}{B}+\\order*{x}", "[A,B]+\\{A,B\\}+\\mathcal{O}(x)"],
    ["\\expval*{a}", "\\langle a\\rangle "],
    ["\\mel*{u}{O}{v}", "\\langle u|O|v\\rangle "],
    ["\\va{v}+\\va*{v}", "\\vec{\\mathbf{v}}+\\vec{\\boldsymbol{v}}"],
    ["\\dv[\\abs{n}]{f}{x}", "\\frac{\\mathrm{d}^{\\left\\lvert n\\right\\rvert } f}{\\mathrm{d} {x}^{\\left\\lvert n\\right\\rvert }}"],
    ["\\dv{f}{x}(a+b)", "\\frac{\\mathrm{d} f}{\\mathrm{d} {x}}"],
    ["\\nicefrac[]{1}{2}_i", "{{}^{1}\\!/{}_{2}}_i"],
  ];
  const bad = rows.filter(([a, b]) => F(a) !== b).map(([a, b]) => [a, F(a), b]);
  check(!bad.length, "fix(): the physics package's commands, \\uppercase of letters and an alphabet inside another, as TeX Live draws them", bad);
  // (not a command, or the document's own: left as written)
  check(F("a\\\\dv{x}") === "a\\\\dv{x}" && mathfix.fix("\\abs{x}", { "\\abs": "|#1|" }) === "\\abs{x}" && F("\\uppercase{\\foo}") === "\\uppercase{\\foo}", "fix(): the letters after a \\\\, a document's own \\abs, \\uppercase of a command: as written", [F("a\\\\dv{x}"), mathfix.fix("\\abs{x}", { "\\abs": "|#1|" })]);
  // (Codex on #18132, round 1: bounded nesting; a document's own alphabet command; siunitx's braced \qty)
  let thrown = null, deep;
  try { deep = mathfix.fix("\\dyad{".repeat(25) + "x" + "}".repeat(25)); mathfix.fix("\\qty(".repeat(3000) + "x" + ")".repeat(3000)); } catch (e) { thrown = String(e); }
  check(thrown === null && deep.length < 1 << 17, "fix(): nested \\dyad and \\qty( bounded (depth and length), never a RangeError", thrown ?? deep.length);
  check(mathfix.fix("\\mathscr \\mathbb N", { "\\mathscr": "\\operatorname{avg}" }) === "\\mathscr \\mathbb N", "fix(): an alphabet the document defines (\\DeclareMathOperator{\\mathscr}) is its own", mathfix.fix("\\mathscr \\mathbb N", { "\\mathscr": "x" }));
  check(F("\\qty{5}{m}") === "\\qty{5}{m}" && F("\\qty(x)") === "\\left(x\\right)", "fix(): a braced \\qty (siunitx's quantity) left as written; physics' \\qty(..) rewritten", F("\\qty{5}{m}"));
  // (Codex on #18132, round 2: siunitx's \qty[options]{..}{..}; \nicefrac's font argument)
  check(F("\\qty[round-mode=places,round-precision=2]{1.234}{m}") === "\\qty[round-mode=places,round-precision=2]{1.234}{m}" && F("\\qty[x]+y") === "\\left[x\\right]+y", "fix(): \\qty[options]{..} (siunitx) left as written; physics' \\qty[..] without a brace after it rewritten", F("\\qty[round-mode=places,round-precision=2]{1.234}{m}"));
  check(F("\\nicefrac[\\mathbb]{R}{Z}") === "{{}^{\\mathbb{R}}\\!/{}_{\\mathbb{Z}}}", "fix(): \\nicefrac[\\mathbb]{R}{Z}: the font on both", F("\\nicefrac[\\mathbb]{R}{Z}"));
  // (PR 3: a tabular in a formula as an array of text cells)
  const T = (x) => mathfix.fix(x);
  const tab = [
    ["\\begin{tabular}{|c|c|} \\hline a & $x$ \\\\ \\hline \\multicolumn{2}{c}{both} \\\\ \\end{tabular}", "\\begin{array}{|c|c|}\\hline \\text{a} & \\text{$x$} \\\\ \\hline \\text{both} & \\end{array}"],
    ["\\begin{tabular}{lp{2cm}} \\toprule A & {a \\& b} \\\\ \\midrule \\multirow{2}{*}{m} & y \\\\ \\bottomrule \\end{tabular}", "\\begin{array}{ll}\\hline \\text{A} & \\text{{a \\& b}} \\\\ \\hline \\text{m} & \\text{y} \\\\ \\hline \\end{array}"],
    ["\\begin{tabularx}{\\textwidth}{lX} a & b \\end{tabularx}", "\\begin{array}{ll}\\text{a} & \\text{b}\\end{array}"],
    // (Codex on #18181, round 1)
    ["\\begin{tabular}{ccc}Q1&Q2&Total\\\\\\multicolumn{2}{c}{Pending}&42\\end{tabular}", "\\begin{array}{ccc}\\text{Q1} & \\text{Q2} & \\text{Total} \\\\ \\text{Pending} &  & \\text{42}\\end{array}"],
    ["\\begin{tabular}{c}$\\begin{matrix}1&2\\\\3&4\\end{matrix}$\\end{tabular}", "\\begin{array}{c}\\text{$\\begin{matrix}1&2\\\\3&4\\end{matrix}$}\\end{array}"],
    ["\\begin{tabular}{c}see $x$ \\begin{tabular}{c}A\\\\B\\end{tabular}\\end{tabular}", "\\begin{array}{c}\\text{see $x$ $\\begin{array}{c}\\text{A} \\\\ \\text{B}\\end{array}$}\\end{array}"],
    ["\\text{\\begin{tabular}{c}one\\\\two\\end{tabular}}", "\\text{$\\begin{array}{c}\\text{one} \\\\ \\text{two}\\end{array}$}"],
    ["\\begin{tabular}{c}one\\\\*[2pt]two\\end{tabular}", "\\begin{array}{c}\\text{one} \\\\ \\text{two}\\end{array}"],
    ["\\begin{tabular}{cc}A&B\\\\ \\cline{1-2}C&D\\end{tabular}", "\\begin{array}{cc}\\text{A} & \\text{B} \\\\ \\text{C} & \\text{D}\\end{array}"],
    ["\\begin{tabular}{c} \\toprule[1pt]Hello\\\\\\bottomrule\\end{tabular}", "\\begin{array}{c}\\hline \\text{Hello} \\\\ \\hline \\end{array}"],
    ["\\begin{tabular}{cc}a&b\\\\\\cmidrule(l{2pt}r{2pt}){1-2}c&d\\end{tabular}", "\\begin{array}{cc}\\text{a} & \\text{b} \\\\ \\text{c} & \\text{d}\\end{array}"],
    ["\\begin{tabular}{c}A\\\\\\addlinespace[4pt]\\midrule B\\end{tabular}", "\\begin{array}{c}\\text{A} \\\\ \\hline \\text{B}\\end{array}"],
    ["\\begin{tabular}{c}\\hline [two words] last\\end{tabular}", "\\begin{array}{c}\\hline \\text{[two words] last}\\end{array}"],
    ["\\begin{tabular}{cc}\\multicolumn{2}{p{2cm}}{Total}\\end{tabular}", "\\begin{array}{cc}\\text{Total} & \\end{array}"],
    ["\\begin{tabular}{cc}\\multirow{2}{*}{\\textbf{\\textit{Total}}}&A\\\\&B\\end{tabular}", "\\begin{array}{cc}\\text{\\textbf{\\textit{Total}}} & \\text{A} \\\\  & \\text{B}\\end{array}"],
    ["\\begin{tabular}c one\\\\two\\end{tabular}", "\\begin{array}{c}\\text{one} \\\\ \\text{two}\\end{array}"],
    // (round 1's backlog: \tabularnewline, \extracolsep, \multirow[pos])
    ["\\begin{tabular}{c}first\\tabularnewline second\\end{tabular}", "\\begin{array}{c}\\text{first} \\\\ \\text{second}\\end{array}"],
    ["\\begin{tabular*}{5cm}{@{\\extracolsep{\\fill}}ll}X&Y\\end{tabular*}", "\\begin{array}{ll}\\text{X} & \\text{Y}\\end{array}"],
    ["\\begin{tabular}{cc}\\multirow[t]{2}{*}{Foo}&A\\\\&B\\end{tabular}", "\\begin{array}{cc}\\text{Foo} & \\text{A} \\\\  & \\text{B}\\end{array}"],
  ];
  const tbad = tab.filter(([a, b]) => T(a) !== b).map(([a, b]) => [a, T(a), b]);
  check(!tbad.length, "fix(): a tabular in a formula as an array of text cells: spans keep their columns, nested matrices and tabulars, text arguments, row-break options, rules with their arguments, unbraced specifications", tbad);
  const drawn = tab.filter(([a]) => { try { katex.renderToString(T(a), { throwOnError: true, displayMode: true, macros: { ...mathfix.MACROS } }); return false; } catch { return true; } }).map(([a]) => a);
  check(!drawn.length, "each of those KaTeX draws", drawn);
  // (a & inside braces is invalid TeX (Missing } inserted): left to KaTeX's error, not drawn as if valid)
  check(T("\\begin{tabular}{c}{a & b}\\end{tabular}") === "\\begin{array}{c}\\text{{a & b}}\\end{array}", "fix(): an & inside braces in a cell is not escaped (TeX Live stops on it too)", T("\\begin{tabular}{c}{a & b}\\end{tabular}"));
  check(declaresMath("\\begin{tabular}{cc}"), "declaresMath: a tabular fetches the chunk early (it may be in a formula)", 0);
  check(F("\\textsc{if \\ensuremath{x^2}}") === "\\textsc{if $x^2$}", "fix(): \\textsc's argument is text: an \\ensuremath in it made $...$", F("\\textsc{if \\ensuremath{x^2}}"));
  check(declaresMath("$\\dv{f}{x}$") && declaresMath("\\textsc{a}") && declaresMath("$\\nicefrac{1}{2}$"), "declaresMath: the physics package's commands, \\textsc and \\nicefrac fetch the chunk early", 0);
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
  check(!r.problems.length && !h.includes("katex-error") && (h.replace(/<math[\s\S]*?<\/math>/g, "").match(/\u{1d7d9}/gu) ?? []).length === 2 && !/class="[^"]*mathbf/.test(h), "with the fix-ups: \\mathds{1} and \\mathbbm{1} the double-struck one, \\Tilde an accent, \\ensuremath, \\mbox, \\normalfont and \\xspace drawn, nothing said", kinds(r));
  const ti = html(doc("Words. \\begin{align*} a &= b \\\\ \\intertext{since $b$ is small} c &= d \\end{align*}"));
  check(/since/.test(ti) && /small/.test(ti), "\\intertext's text is in the display", ti.slice(0, 300));
  // (Codex on #18087, round 1, end to end)
  const vis = (h) => h.replace(/<math[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, "");
  const big = doc("Before $\\begin{array}{*{64}{*{64}{*{64}{*{64}{*{64}{c}}}}}}x\\end{array}$ After");
  check(vis(html(big)).includes("After") && big.problems.some((p) => p.kind === "math"), "nested *{64}: a local math error, the rest of the document drawn", kinds(big));
  const avg = doc("$a+\\cmidrule{x}+b$", "\\usepackage{amsmath}\\DeclareMathOperator{\\cmidrule}{avg}\n");
  check(/avg/.test(vis(html(avg))) && !avg.problems.length, "a document's own \\cmidrule (\\DeclareMathOperator) is drawn as its own", vis(html(avg)).slice(0, 200));
  const rb = doc("$\\begin{array}{cc}a&b\\\\toprule[4]c&d\\end{array}$");
  check(/toprule\[4\]c/.test(vis(html(rb))), "\\\\toprule[4]: a row break and text, kept", vis(html(rb)).slice(0, 200));
  const eq = doc("$\\begin{array}{c@{=}c}a&b\\end{array}$");
  check(eq.problems.some((p) => p.kind === "math"), "@{=}: not silently dropped; KaTeX's error, said", kinds(eq));
  const one = vis(html(doc("$\\mathds{1}+\\mathbbm{1}+1$")));
  check((one.match(/\u{1d7d9}/gu) ?? []).length === 2, "\\mathds{1} and \\mathbbm{1}: the double-struck one, visibly not 1", one.slice(0, 200));
  const sp = vis(html(doc("$\\begin{array}{cc}a&b\\\\\\addlinespace[2pt]c&d\\end{array}$ and $\\begin{array}{cc}a&b\\\\\\cmidrule[1pt](lr){1-2}c&d\\end{array}$")));
  check(!/2pt|1pt|lr|1-2/.test(sp), "\\addlinespace[w] and \\cmidrule[w](trim){a-b}: nothing of their arguments shown", sp.slice(0, 200));
  const it = doc("\\begin{align*}a&=b\\\\\\intertext{if $x$ is odd}[x]&=a\\end{align*}");
  check(!it.problems.length && /\[x\]/.test(vis(html(it))), "\\intertext then [x]: the next row's, not a row spacing", { p: kinds(it), h: vis(html(it)).slice(0, 200) });
  const ens = doc("$\\mbox{for \\ensuremath{x^2}}$");
  check(!ens.problems.length, "\\mbox{for \\ensuremath{x^2}}: the formula in the text drawn", kinds(ens));
  // (a \DeclareMathSymbol from a symbol font: the slot's character, as an ordinary symbol, sub- and superscripts kept)
  const sha = doc(SHA_BODY, SHA_PRE), shaH = html(sha);
  check(!sha.needMath && !sha.problems.length && (shaH.match(/<span class="katex-html"[^>]*>(?:(?!<span class="katex">)[\s\S])*?\u0428/g) || []).length === 3 && !/color:#cc0000/.test(shaH), "with the fix-ups, \\Sha from the wncy font: the Cyrillic Sha in each of the three formulas, nothing said", { p: kinds(sha), n: (shaH.match(/\u0428/g) || []).length });
  // (its slot written each way LaTeX takes: hexadecimal, octal, decimal, a character; the lower case "78)
  const ways = ["\"58", "'130", "88", "`X"].map((w) => doc("$\\Sha_1$", SHA_PRE.replace('{"58}', "{" + w + "}")));
  const low = doc("$\\sha$", SHA_PRE + "\\DeclareMathSymbol{\\sha}{\\mathord}{cyrillic}{\"78}\n");
  check(ways.every((w) => !w.problems.length && html(w).includes("\u0428")) && !low.problems.length && html(low).includes("\u0448"), "a symbol's slot in hexadecimal, octal, decimal or as a character, and the lower case", ways.map((w) => kinds(w)).concat([kinds(low)]));
  // (a symbol font in a text encoding (OT1, T1) or the math italic one (OML): letters and digits at their ASCII slots,
  //  upright and italic as pdflatex draws them (cmr's "41 an upright A, cmm's "78 an italic x); another encoding's: unknown)
  const enc = doc("$\\rA + \\rseven + \\ix + \\iB + \\sy$", "\\DeclareSymbolFont{myrm}{OT1}{cmr}{m}{n}\n\\DeclareSymbolFont{myit}{OML}{cmm}{m}{it}\n\\DeclareSymbolFont{mysy}{OMS}{cmsy}{m}{n}\n\\DeclareMathSymbol{\\rA}{\\mathalpha}{myrm}{\"41}\n\\DeclareMathSymbol{\\rseven}{\\mathord}{myrm}{\"37}\n\\DeclareMathSymbol{\\ix}{\\mathord}{myit}{\"78}\n\\DeclareMathSymbol{\\iB}{\\mathord}{myit}{`B}\n\\DeclareMathSymbol{\\sy}{\\mathord}{mysy}{\"41}\n");
  const encTex = (html(enc).match(/<annotation encoding="application\/x-tex">([^<]*)</) || [])[1] ?? "";
  check([...new Set(enc.problems.filter((p) => p.kind === "mathcommand").map((p) => p.name))].join() === "sy" && /mathrm\{A\}/.test(html(enc)) === false && /class="mord mathrm">A</.test(html(enc)) && /class="mord mathrm">7</.test(html(enc)) && /class="mord mathnormal">x</.test(html(enc)) && /class="mord mathnormal"[^>]*>B</.test(html(enc)), "OT1 and OML symbol fonts: their letters and digits upright and italic; an OMS slot still unknown", { p: kinds(enc), tex: encTex });
  // (Codex on #19682, round 1. R and I: an OT1 cmr and an OML cmm symbol font; pdflatex's output for each, Dec 19 2026)
  const R_ = "\\DeclareSymbolFont{myrm}{OT1}{cmr}{m}{n}\n", I_ = "\\DeclareSymbolFont{myit}{OML}{cmm}{m}{it}\n";
  const drawn = (r) => (html(r).match(/<span class="katex-html"[^>]*>(?:(?!<span class="katex">)[\s\S])*?\u0428/g) || []).length;
  const said = (r) => [...new Set(r.problems.filter((p) => p.kind === "mathcommand").map((p) => p.name))].sort().join();
  // 1: a symbol as an unbraced script or argument
  const unb = doc("$1+x_\\Sha+2$ $1+x^\\Sha+2$ $\\sqrt\\Sha$", SHA_PRE);
  check(!unb.problems.length && drawn(unb) === 3 && !/katex-error|color:#cc0000/.test(html(unb)), "\\Sha as an unbraced subscript, superscript and \\sqrt argument: drawn, the formulas around it too", kinds(unb));
  // 2 and 9: a name declared again at a slot not drawn, or a built-in's name at one: said, no earlier macro kept
  const re1 = doc("$1+\\Gamma$", R_ + "\\DeclareMathSymbol{\\Gamma}{\\mathord}{myrm}{65}\n\\DeclareMathSymbol{\\Gamma}{\\mathord}{myrm}{0}\n");
  const re2 = doc("$\\Sha$", SHA_PRE + "\\DeclareMathSymbol{\\Sha}{\\mathord}{cyrillic}{\"42}\n");
  const re3 = doc("$\\Gamma$", R_ + "\\DeclareMathSymbol{\\Gamma}{\\mathord}{myrm}{33}\n");
  check(said(re1) === "Gamma" && !/>A</.test(html(re1)) && said(re2) === "Sha" && !html(re2).includes("\u0428") && said(re3) === "Gamma", "a symbol declared again at a slot the fix-ups don't draw, or a built-in's name at one: said, not an earlier glyph", [kinds(re1), kinds(re2), kinds(re3)]);
  // 3: a symbol font declared again: its symbols follow it, as LaTeX's
  const refont = doc("$\\Foo+\\Bar$", R_ + "\\DeclareMathSymbol{\\Foo}{\\mathord}{myrm}{65}\n\\DeclareSymbolFont{myrm}{OML}{cmm}{m}{it}\n\\DeclareMathSymbol{\\Bar}{\\mathord}{myrm}{65}\n");
  check(!refont.problems.length && (html(refont).match(/class="mord mathnormal">A</g) || []).length === 2 && !/mathrm">A</.test(html(refont)), "a symbol font declared again: the symbols already declared in it follow it (two italic A's)", kinds(refont));
  // 4: a \mathop's limits above and below in a display, beside it in text
  const op = doc("$$\\Foo_1^2$$ and $\\Foo_1^2$", R_ + "\\DeclareMathSymbol{\\Foo}{\\mathop}{myrm}{65}\n");
  const opParts = html(op).split('<span class="katex">').slice(1);
  check(!op.problems.length && opParts.length === 2 && opParts[0].includes("op-limits") && !opParts[1].includes("op-limits"), "a \\mathop symbol: limits above and below in a display, beside it in text", kinds(op));
  // 5: \mathord keeps its own font under \mathbf, \mathalpha takes the alphabet's
  const alpha = doc("$\\mathbf{\\Foo}+\\mathbf{\\Bar}$", I_ + "\\DeclareMathSymbol{\\Foo}{\\mathord}{myit}{65}\n\\DeclareMathSymbol{\\Bar}{\\mathalpha}{myit}{65}\n");
  check(!alpha.problems.length && /class="mord mathnormal">A</.test(html(alpha)) && /class="mord mathbf">A</.test(html(alpha)), "under \\mathbf, a \\mathord symbol keeps its italic A and a \\mathalpha one is bold", kinds(alpha));
  // (round 2: an OT1 \mathalpha letter under a math alphabet; pdflatex: \mathbf{\Qa} and \mathbf\Qa bold (cmbx10),
  //  \Qa, \mathbf of a \mathord one and \boldsymbol{\Qa} regular (cmr10))
  const up = doc("$\\mathbf{\\Qa}$ $\\Qa$ $\\mathbf{\\Qb}$ $\\boldsymbol{\\Qa}$ $\\mathbf\\Qa$", R_ + "\\DeclareMathSymbol{\\Qa}{\\mathalpha}{myrm}{65}\n\\DeclareMathSymbol{\\Qb}{\\mathord}{myrm}{65}\n");
  const upParts = html(up).split('<span class="katex">').slice(1).map((p) => (/class="mord (math[a-z]+)">A</.exec(p) || [])[1]);
  check(!up.problems.length && upParts.join() === "mathbf,mathrm,mathrm,mathrm,mathbf", "an OT1 \\mathalpha letter: bold in \\mathbf, braced or not; upright regular alone, as a \\mathord under \\mathbf and under \\boldsymbol", upParts);
  // (a formula in a text command's argument is outside the alphabet around it; pdflatex: \mathbf{\Qa+\mbox{$\Qa$}} a bold
  //  A and a regular one (cmbx10, cmr10), an alphabet of its own in the \mbox's formula kept)
  const nest = doc("$\\mathbf{\\Qa+\\mbox{$\\Qa$}}$ $\\mathbf{\\Qa+\\text{x $\\Qa$}+\\Qa}$ $\\mathbf{\\mbox{$\\mathbf{\\Qa}$}}$ $\\mathbf{\\mbox{$\\mathsf\\Qa$}\\Qa}$", "\\usepackage{amsmath}\n" + R_ + "\\DeclareMathSymbol{\\Qa}{\\mathalpha}{myrm}{65}\n");
  const nestParts = html(nest).split('<span class="katex">').slice(1).map((p) => [...p.matchAll(/class="mord (math[a-z]+)">A</g)].map((m) => m[1]).join("+"));
  check(!nest.problems.length && nestParts.join() === "mathbf+mathrm,mathbf+mathrm+mathbf,mathbf,mathsf+mathbf", "a \\mathalpha letter in a \\mbox's or \\text's formula under \\mathbf: upright regular, the \\mbox's own alphabet kept", nestParts);
  // (the alphabet a \mathalpha letter meets, by TeX's groups: a font declaration to the end of its group, a \left ...
  //  \middle ... \right part or a cell; and what starts outside any alphabet. Each expected list is pdflatex's fonts for
  //  the A's, Dec 22 2026: cmbx mathbf, cmr mathrm, cmss mathsf, cmti mathit, cmtt mathtt, cmsy mathcal)
  const fontsOf = (f, pre = "") => { const r = doc("$" + f + "$", "\\usepackage{amsmath,color}\n" + R_ + "\\DeclareMathSymbol{\\Qa}{\\mathalpha}{myrm}{65}\n" + pre);
    return kinds(r).concat([...html(r).matchAll(/class="mord (?:mtight )?(math[a-z]+)(?: mtight)?"[^>]*>A</g)].map((m) => m[1].slice(4))).join("+"); };
  const same = (rows, what, pre) => { const bad = Object.entries(rows).map(([f, want]) => [f, want, fontsOf(f, pre)]).filter(([, want, got]) => want !== got); check(!bad.length, what, bad); };
  same({ "\\mathbf{\\mbox{$\\bf \\Qa$}}": "bf", "\\mathbf{\\mbox{$\\sf \\Qa$}\\Qa}": "sf+bf", "\\bf\\Qa": "bf", "{\\it\\Qa}\\Qa": "it+rm", "{\\tt\\Qa}\\Qa": "tt+rm", "{\\cal\\Qa}\\Qa": "cal+rm", "{\\rm\\Qa}\\Qa": "rm+rm",
    "\\left(\\bf\\Qa\\right)\\Qa": "bf+rm", "\\left(\\bf\\Qa\\middle|\\Qa\\right)\\Qa": "bf+rm+rm", "\\begin{matrix}\\bf\\Qa&\\Qa\\end{matrix}\\Qa": "bf+rm+rm", "\\begin{matrix}\\bf\\Qa\\\\\\Qa\\end{matrix}": "bf+rm" },
  "a \\mathalpha letter after a font declaration (\\bf, \\sf, \\it, \\tt, \\cal, \\rm): in its alphabet to the end of the group, delimited part or cell, in a \\mbox's formula too");
  same({ "\\mathbf{\\mbox{\\bf x $\\Qa$}}": "rm", "\\mathbf{\\fbox{$\\Qa$}\\Qa}": "rm+bf", "\\mathbf{\\raisebox{1pt}{$\\Qa$}\\Qa}": "rm+bf", "\\mathbf{\\colorbox{red}{$\\Qa$}\\Qa}": "rm+bf", "\\mathbf{\\fcolorbox{red}{blue}{$\\Qa$}\\Qa}": "rm+bf",
    "\\mathbf{\\llap{$\\Qa$}\\Qa}": "rm+bf", "\\mathbf{\\boxed{\\Qa}\\Qa}": "rm+bf", "\\mathbf{\\underbrace{\\Qa}}": "rm", "\\mathbf{\\substack{\\Qa}}": "rm", "\\mathbf{\\operatorname{\\Qa}}": "rm", "\\mathbf{\\begin{matrix}\\Qa\\end{matrix}\\Qa}": "rm+bf" },
  "what LaTeX sets outside the alphabet around it (text, boxes, \\boxed, \\underbrace, \\substack, \\operatorname, a matrix's cells): the letter upright regular there");
  same({ "\\mathbf{\\frac{\\Qa}{\\Qa}}": "bf+bf", "\\mathbf{\\left(\\Qa\\right)}": "bf", "\\mathbf{x^\\Qa_{\\Qa}}": "bf+bf", "\\mathbf{\\textcolor{red}{\\Qa}}": "bf", "\\mathbf{\\text{a $\\mathsf{\\Qa}\\Qa$ b}\\Qa}": "sf+rm+bf" }, "and what it sets in the alphabet around it stays in it");
  // (where KaTeX ends a declaration elsewhere than TeX: the letter is written in its own font, never a bare, italic one)
  same({ "\\sqrt[\\rm n]{\\Qa}": "rm", "\\mathbf{\\sqrt[3]{\\Qa}\\Qa}": "rm+bf", "\\xleftarrow[\\rm\\Qa]{\\bf\\Qa}\\Qa": "bf+rm+rm", "{\\bf\\Qa\\over\\Qa}\\Qa": "bf+bf+rm", "{\\rm\\Qa\\over\\Qa}": "rm+rm", "\\begingroup\\bf\\Qa\\endgroup\\Qa": "bf+rm",
    "\\bf x\\\\\\Qa": "bf", "\\mathbf*{\\Qa}": "rm", "\\bf\\boldsymbol{\\Qa}": "rm", "\\mathbf{\\overrightarrow{\\Qa}\\Qa}": "rm+bf", "\\mathbf{\\smash{\\Qa}}": "rm", "\\substack{\\bf\\Qa\\\\\\Qa}": "bf+rm",
    "\\mathbf{\\smash[b]{\\Qa}}": "rm", "\\mathbf{\\xi[0,1)}\\Qa": "rm", "\\mathbf[\\Qa]": "rm", "\\mathbf{\\boxed[\\Qa]\\Qa}": "bf+bf", "\\mathbf{x\\mathsf[\\Qa]\\Qa}": "bf+bf" },
  "optional arguments, \\over, \\begingroup, a line break outside a cell, \\mathbf*, \\boldsymbol after \\bf, arrows, \\smash: pdflatex's fonts");
  // (a command the document defines is its own: \text a symbol, so the group after it is the alphabet's; pdflatex: cmr, cmbx)
  same({ "\\mathbf{\\text{\\Qa}}": "rm+bf" }, "a document's \\DeclareMathSymbol{\\text}: a symbol, not a text command, the group after it still bold", "\\DeclareMathSymbol{\\text}{\\mathord}{myrm}{65}\n");
  // 6: OML's digits are old-style figures KaTeX doesn't draw: said
  const oml7 = doc("$\\Foo+7$", I_ + "\\DeclareMathSymbol{\\Foo}{\\mathord}{myit}{\"37}\n");
  check(said(oml7) === "Foo", "an OML digit (an old-style figure): said, not drawn as an ordinary 7", kinds(oml7));
  // 7: the symbol font's series and shape
  const ser = doc("$\\Foo+\\Bar$", "\\DeclareSymbolFont{myit}{OT1}{cmr}{m}{it}\n\\DeclareSymbolFont{mybf}{OT1}{cmr}{bx}{n}\n\\DeclareMathSymbol{\\Foo}{\\mathord}{myit}{65}\n\\DeclareMathSymbol{\\Bar}{\\mathord}{mybf}{65}\n");
  check(!ser.problems.length && /class="mord mathit">A</.test(html(ser)) && /class="mord mathbf">A</.test(html(ser)), "an OT1 font's italic shape and bold series: an italic A and a bold A", kinds(ser));
  // 8: symbol font names and slots as LaTeX takes them; a one-character command name
  const names = ["cyr2", "wncy-letters"].map((n) => doc("$\\Sha$", SHA_PRE.replaceAll("cyrillic", n))).concat([doc("$\\Sha$", SHA_PRE.replace('{"58}', '{"0058}'))]);
  const qm = doc("$\\?$", R_ + "\\DeclareMathSymbol{\\?}{\\mathord}{myrm}{65}\n");
  check(names.every((r) => !r.problems.length && drawn(r) === 1) && !qm.problems.length && /mathrm">A</.test(html(qm)), "symbol font names with digits or a hyphen, a slot \"0058, and \\? as the command: drawn", names.map(kinds).concat([kinds(qm)]));
  // (a slot the fix-ups don't know, or a font never declared: the command stays unknown, red and said, as before)
  const other = doc("$\\Be$ and $\\Zz$", SHA_PRE + "\\DeclareMathSymbol{\\Be}{\\mathord}{cyrillic}{\"42}\n\\DeclareMathSymbol{\\Zz}{\\mathord}{nosuchfont}{\"58}\n");
  check([...new Set(other.problems.filter((p) => p.kind === "mathcommand").map((p) => p.name))].sort().join() === "Be,Zz", "a slot not in the fix-ups' table, or an undeclared symbol font: the command still unknown", kinds(other));
  const tk = doc("\\begin{tikzpicture}\\node at (0,0) {$\\ensuremath{x}$};\\end{tikzpicture}");
  check(!tk.problems.length || tk.problems.every((p) => p.kind !== "not-rendered"), "a TikZ node's formula: laid out with the fix-ups too", kinds(tk));
  const tl = doc(TIKZ_LABEL);
  check(!tl.needMath && !tl.problems.length && /tikz/.test(html(tl)) && !/placeholder/.test(html(tl)), "with the fix-ups, a TikZ node's \\mathds{1}: drawn, nothing said", { need: tl.needMath, p: kinds(tl) });
  const still = doc("\\begin{tikzpicture}\\node at (0,0) {$\\nosuchcommandxyz$};\\end{tikzpicture}");
  check(!still.needMath && still.problems.filter((p) => p.kind === "not-rendered").length === 1 && /placeholder">\[tikzpicture: /.test(html(still)), "with the fix-ups, a TikZ node KaTeX still can't typeset: said once, a placeholder, and the fix-ups not asked for again", { need: still.needMath, p: kinds(still) });
  // (Codex on #18087, round 2: an \ensuremath in nested text commands, fixed once; a [ after a \cmidrule is the row's)
  const cases2 = doc("\\[ f(x)=\\begin{cases} 1 & \\text{\\textbf{if \\ensuremath{x} is positive}} \\\\ -1 & \\text{\\textbf{if \\ensuremath{x} is negative}} \\end{cases} \\]", "\\usepackage{amsmath}\n");
  const cv = vis(html(cases2)).replace(/\s+/g, " ");
  check(!cases2.problems.length && /if\s*x\s*is positive/.test(cv) && /if\s*x\s*is negative/.test(cv), "\\text{\\textbf{if \\ensuremath{x} is positive}}: the whole condition drawn", cv.slice(0, 300));
  check(mathfix.fix("\\text{\\textbf{if \\ensuremath{x} is}}") === "\\text{\\textbf{if $x$ is}}", "fix(): an \\ensuremath in nested text commands made $...$ once", mathfix.fix("\\text{\\textbf{if \\ensuremath{x} is}}"));
  const br = vis(html(doc("$\\begin{array}{cc}a&b\\\\\\cmidrule[1pt](lr){1-2}[2pt]c&d\\end{array}$ and $\\begin{array}{cc}a&b\\\\\\cmidrule(lr){1-2}[x]c&d\\end{array}$")));
  check(/\[2pt\]c/.test(br) && /\[x\]c/.test(br), "a [ after a \\cmidrule: the row's text, not a row spacing", br.slice(0, 300));
  // (Codex on #18181, round 2: through the renderer, which writes a space after a command word: "\toprule [1pt]")
  const bt = doc("\\[\\begin{tabular}{cc}\\toprule[1pt]Item&Price\\\\\\midrule[0.5pt]Pen&3\\\\\\bottomrule[1pt]\\end{tabular}\\]", "\\usepackage{booktabs}\n");
  const btv = html(bt).replace(/<math[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, "");
  check(!bt.problems.length && !/pt\]/.test(btv) && /Item/.test(btv) && /Pen/.test(btv), "a booktabs rule's [width] in a formula's tabular, through the renderer: read, not shown", { p: kinds(bt), v: btv.slice(0, 200) });
  // (a footnote's mark where the cell or the \text is text: KaTeX has no ^ there)
  for (const [n, body, marks] of [
    ["a cell of a formula's tabular", "\\[\\begin{tabular}{cc}a\\footnotemark & b\\\\ c & d\\footnotemark[7]\\end{tabular}\\]", ["1", "7"]],
    ["a \\text in a formula", "\\[x\\text{ a\\footnotemark}\\]", ["1"]],
    ["the formula itself", "\\[x\\footnotemark+y\\footnotemark[7]\\]", ["1", "7"]],
  ]) {
    const fm = doc(body, "\\usepackage{amsmath}\n");
    const got = [...html(fm).matchAll(/mtight">(\d+)</g)].map((m) => m[1]);
    check(!fm.problems.length && got.join() === marks.join(), "\\footnotemark in " + n + ": its number raised, nothing said", { p: kinds(fm), got });
  }
  // (the physics fix-ups and a document's own symbols together: a \mathalpha letter takes \vb's bold and \nicefrac's
  //  alphabet, a \mathord one keeps its font, and a \dd the document declares is its own, not physics')
  const both = doc("$\\vb{\\E}$ $\\vb{\\F}$ $\\nicefrac[\\mathbb]{\\E}{Z}$ $\\dd x$", "\\DeclareSymbolFont{myrm}{OT1}{cmr}{m}{n}\n\\DeclareMathSymbol{\\E}{\\mathalpha}{myrm}{\"45}\n\\DeclareMathSymbol{\\F}{\\mathord}{myrm}{\"46}\n\\DeclareMathSymbol{\\dd}{\\mathord}{myrm}{\"41}\n");
  check(!both.problems.length && /mathbf">E</.test(html(both)) && /mathrm">F</.test(html(both)) && !/mathbf">F</.test(html(both)) && /mathbb mtight">E</.test(html(both)) && /mathrm">A</.test(html(both)), "physics' commands around a document's own symbols", { p: kinds(both), h: html(both).slice(0, 400) });
  // (the math alphabets with the physics and tabular fix-ups: what each letter's font is, in order. \vb's bold reaches
  //  its letters but not a box's formula; a \textsc and a tabular's cell start outside the alphabet around them)
  for (const [n, body, want] of [
    ["\\vb around a \\mbox's formula", "$\\vb{\\Qa+\\mbox{$\\Qa$}}\\Qa$", "mathbf,mathrm,mathrm"],
    ["\\mathbf around a \\textsc's formula", "$\\mathbf{\\Qa\\textsc{x $\\Qa$}}\\Qa$", "mathbf,mathrm,mathrm"],
    ["\\bf before a tabular", "$\\bf\\Qa\\begin{tabular}{cc}$\\Qa$&$\\mathbf{\\Qa}$\\end{tabular}\\Qa$", "mathbf,mathrm,mathbf,mathbf"],
    ["\\bf in \\qty(..), to its end", "$\\qty(\\bf\\Qa)\\Qa$", "mathbf,mathrm"],
  ]) {
    const r = doc(body, "\\DeclareSymbolFont{myrm}{OT1}{cmr}{m}{n}\n\\DeclareMathSymbol{\\Qa}{\\mathalpha}{myrm}{65}\n");
    const got = [...html(r).matchAll(/class="mord (math[a-z]+)[^"]*">A</g)].map((m) => m[1]).join();
    check(!r.problems.length && got === want, n + ": each letter in its own font", { p: kinds(r), got });
  }
  // (the document's own definition wins over the fix-ups' macro)
  const own = doc("Words. $\\mathds{1}$ more.", "\\newcommand{\\mathds}[1]{\\mathbf{#1}}\n");
  check(/mathbf/.test(html(own)) && !/mathbb/.test(html(own)), "a document's own \\mathds is its own, not the fix-ups'", html(own).slice(0, 300));
  // (a document's own column type stays the document's: \newcolumntype is outside any formula)
  const nct = doc("\\begin{tabular}{c@{ -- }l} a & b \\end{tabular} Words. $x$", "\\usepackage{array}\n");
  check(!nct.problems.some((p) => p.kind === "math"), "a tabular's @{} in the text is not a formula's: untouched", kinds(nct));
}

console.log(fails.length ? "FAIL: " + fails.join("\n  ") : `ok: the math fix-ups, ${checks} checks`);
if (fails.length) process.exit(1);
