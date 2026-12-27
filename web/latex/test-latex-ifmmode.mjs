// ci: web-browser/board-unit.2 order=138 runner=bun
// \ifmmode, read off the machine's groups (engine/programming.mjs): in formulas, in text inside them, in groups, moving
// text and unclosed formulas; and an edit's result the same as a cold run's. Each expected text is what pdflatex prints.
//   bun web/latex/test-latex-ifmmode.mjs
import katex from "katex";
import { Engine, installProgramming } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLists, installMathfix } from "./engine/render.mjs";
import * as tablesCode from "./engine/tables.mjs";
import * as listsCode from "./engine/lists.mjs";
import * as programmingCode from "./engine/programming.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree); installTables(tablesCode); installLists(listsCode); installProgramming(programmingCode); installMathfix(await import("./engine/mathfix.mjs"));
// (\m prints the mode, M or T. "=MT": only the modes are compared, where the preview has a note ("not closed") or no
//  \mbox, \parbox or \makebox in a formula. A table's cells are in the preview's order, by column in math. In an
//  alignment's cells \m comes after a 1: TeX expands a cell's first token before the cell's formula starts)
const PRE = "\\usepackage{amsmath,amssymb}\\newcommand{\\m}{\\ifmmode M\\else T\\fi}\\newcommand{\\RR}{\\ifmmode\\mathbb{R}\\else$\\mathbb{R}$\\fi}";
export const CASES = [
  ["", "\\RR{} and $\\RR$ and $f:\\RR\\to\\RR^{n}$ end", "R and R and f : R → Rn end"],
  ["", "\\m$\\m$\\m\\(\\m\\)\\m\\[\\m\\]\\m$$\\m$$\\m", "TM TM T M T M T"],
  ["", "\\begin{equation*}\\m\\end{equation*}\\m\\begin{align*}1\\m&=1\\m\\\\1\\m&=1\\end{align*}\\m", "M T 1M 1M = 1M = 1 T"],
  // (at the very start of a cell or a row nothing has put the formula in yet: pdflatex's answers. A robust command, one with an
  //  optional argument, \relax or any text before it ends that; multline's first line is no cell)
  ["", "\\begin{align*}\\m& \\m\\\\\\m&=\\m\\\\[2pt]\\m\\m\\end{align*}\\m", "=TTTMTMT"],
  ["", "\\begin{gather*}\\m\\\\\\m\\end{gather*}\\begin{multline*}\\m\\\\\\m\\end{multline*}\\begin{eqnarray*}\\m&\\m&\\m\\end{eqnarray*}", "=TTMTTTT"],
  ["", "$\\begin{array}{cc}\\m&\\m\\\\\\hline\\m&\\relax\\m\\end{array}\\begin{matrix}\\m&{\\m}\\end{matrix}$", "=TTTMTM"],
  ["", "\\DeclareRobustCommand{\\r}{\\ifmmode M\\else T\\fi}\\newcommand{\\o}[1][]{\\ifmmode M\\else T\\fi}$\\begin{array}{cc}\\r&\\o\\\\\\o[x]&\\r\\end{array}$", "=MMMM"],
  ["", "\\[\\begin{aligned}\\m&\\m\\end{aligned}\\begin{cases}\\m&\\m\\end{cases}\\]$x_{\\substack{\\m\\\\ \\m}}$", "=TTTTTT"],
  // (\ensuremath is robust, and \protect doesn't expand: each ends the start of a cell)
  ["\\newcommand{\\e}{\\ensuremath{\\m}}", "\\begin{align*}\\e&\\e\\\\\\e&=\\e\\end{align*}\\begin{gather*}\\e\\\\\\e\\end{gather*}\\e", "=MMMMMMM"],
  ["\\newcommand{\\e}{\\ensuremath{\\m}}", "$\\begin{array}{cc}\\e&\\m\\\\\\m&\\e\\end{array}\\begin{pmatrix}\\e&\\e\\end{pmatrix}\\begin{cases}\\e&\\e\\end{cases}$", "=MTTMMMMM"],
  ["", "\\begin{align*}\\protect\\m&\\protect\\m\\\\\\m&\\protect\\m\\end{align*}", "=MTMM"],   // (read column by column)
  // (a bracket is a cell's text where the environment has no option; \def, \newcommand end the start; \cr begins a row)
  ["", "$\\begin{matrix}[x]\\m\\end{matrix}\\begin{array}[t]{c}\\m\\end{array}\\begin{aligned}[t]\\m\\end{aligned}$\\begin{align*}[x]\\m\\end{align*}", "=MTTM"],
  ["", "$\\begin{array}{c}\\def\\a{x}\\m\\cr\\m\\cr\\newcommand{\\var}{x}\\m\\cr\\stepcounter{page}\\m\\end{array}$", "=MTMM"],
  // (whatever TeX doesn't expand ends the start; what it expands doesn't)
  ["\\usepackage{ifthen,etoolbox,xspace}", "$\\begin{array}{c}\\ifthenelse{\\equal{a}{b}}{}{}\\m\\cr\\ifstrequal{a}{b}{}{}\\m\\cr\\xspace\\m\\cr\\providecommand{\\m}{x}\\m\\cr\\whiledo{1>2}{}\\m\\end{array}$", "=MMMMM"],
  ["\\usepackage{ifthen,etoolbox,xspace}", "$\\begin{array}{c}\\ifstrempty{a}{}{}\\m\\cr\\ifbool{mmode}{}{}\\m\\cr\\ifblank{a}{}{}\\m\\cr\\docsvlist{}\\m\\cr\\ifdef{\\m}{}{}\\m\\end{array}$", "=TTTTT"],
  ["\\usepackage{ifthen}\\newcommand{\\Rn}[1]{\\ifthenelse{\\equal{#1}{}}{\\m}{\\m^{#1}}}", "\\begin{align*}\\Rn{n}&=\\Rn{}\\\\\\Rn{}&\\Rn{k}\\end{align*}", "=MMMM"],
  ["", "\\begin{gather*}1\\m\\\\1\\m\\end{gather*}\\m\\begin{multline*}1\\m\\\\1\\m\\end{multline*}\\m", "1M 1M T 1M 1M T"],
  ["", "\\begin{eqnarray*}1\\m&=&1\\m\\end{eqnarray*}\\m\\begin{displaymath}\\m\\end{displaymath}\\m\\begin{math}\\m\\end{math}\\m", "1M = 1M T M TM T"],
  ["", "\\begin{alignat*}{2}1\\m&=1\\m\\end{alignat*}\\m\\begin{flalign*}1\\m&=1\\m\\end{flalign*}\\m", "1M = 1M T 1M = 1M T"],
  ["", "\\[\\begin{split}1\\m&=1\\m\\end{split}\\begin{aligned}1\\m&=1\\m\\end{aligned}\\begin{cases}1\\m&1\\m\\end{cases}\\]\\m", "=MMMMMMT"],
  ["", "$\\begin{array}{cc}1\\m&1\\m\\end{array}\\begin{pmatrix}1\\m&1\\m\\end{pmatrix}$\\m", "=MMMMT"],
  ["", "$\\m\\text{\\m}\\m\\mbox{\\m}\\m\\textrm{\\m}\\m\\textbf{\\m}\\mathrm{\\m}\\hbox{\\m}\\m$", "=MTMTMTMTMTM"],
  ["", "$\\m\\text{\\m$\\m$\\m}\\m\\mbox{\\m\\(\\m\\)\\m}\\m$\\m", "=MTMTMTMTMT"],
  ["", "\\begin{align*}1\\m&=1\\\\\\intertext{\\m}1\\m&=2\\end{align*}\\m", "=MTMT"],
  ["", "\\[\\m\\parbox{2cm}{\\m}\\m\\]\\m", "=MTMT"],
  ["", "\\[\\m\\raisebox{1pt}{\\m}\\m\\makebox[1cm]{\\m}\\m\\fbox{\\m}\\]\\m", "=MTMTMTT"],
  ["", "\\[\\m\\begin{tabular}{c}\\m$\\m$\\m\\end{tabular}\\m\\]\\m", "=MTMTMT"],
  ["", "\\[\\m\\begin{minipage}{2cm}\\m\\end{minipage}\\m\\]\\m", "MT M T"],
  ["", "{\\m$\\m{\\m}\\m$\\m}\\m$\\m\\begingroup\\m\\endgroup$\\m", "TM M M TTM M T"],
  ["", "\\newcommand{\\q}[1]{#1}\\q{\\m$\\m$\\m}\\def\\x{$}\\m\\x\\m\\x\\m", "TM TTM T"],
  ["", "\\newcommand{\\bq}{\\begin{equation*}}\\newcommand{\\eq}{\\end{equation*}}\\bq\\m\\eq\\m", "M T"],
  ["", "\\newenvironment{E}{\\begin{equation*}}{\\end{equation*}}\\begin{E}\\m\\end{E}\\m", "M T"],
  ["", "\\edef\\x{\\m}\\x$\\x$\\m", "TT T"],
  ["", "$\\edef\\x{\\m}\\x$\\m", "MT"],
  ["", "\\edef\\x{$\\m$}\\x\\m", "TT"],
  ["", "\\def\\pa{x}\\def\\pb{y}\\newcommand{\\q}{\\csname p\\ifmmode a\\else b\\fi\\endcsname}\\q$\\q$", "yx"],
  ["", "\\newcount\\n \\n=\\ifmmode 1\\else 2\\fi\\relax\\the\\n$\\n=\\ifmmode 1\\else 2\\fi\\relax\\the\\n$", "21"],
  ["", "$\\ifnum\\ifmmode 1\\else 2\\fi=1 y\\else n\\fi$", "y"],
  ["", "\\ensuremath{\\m}\\m$\\ensuremath{\\m}\\m$\\m", "M TM M T"],
  ["", "\\ensuremath\\m\\m\\ensuremath{\\RR}, \\ensuremath\\RR, \\ensuremath x\\m", "M TR, R, xT"],
  ["", "\\newcommand{\\C}{\\ensuremath{\\mathbb{C}}}\\C{} and $\\C$, $\\text{\\C}$\\m", "C and C, CT"],
  ["", "$\\text{\\ensuremath{\\m}\\m}\\m$", "M TM"],
  ["", "\\section*{\\m\\ and $\\m$ \\RR}\\m", "T and M R T"],
  ["", "\\section*{A $\\RR^n$}\\begin{table}[h]\\caption{\\m\\ $\\m$ \\RR}\\end{table}\\m", "A Rn Table 1: T M R T"],
  ["", "\\MakeUppercase{the $\\RR$ field \\RR{} \\m $\\m$}\\m", "THE R FIELD R TM T"],
  ["", "\\MakeUppercase{\\ensuremath{\\RR}a \\(\\m\\)}\\m", "RA M T"],
  ["", "\\ifmmode a\\ifmmode b\\else c\\fi\\else d\\ifmmode e\\else f\\fi\\fi", "df"],
  ["", "\\iffalse\\ifmmode a\\else b\\fi\\else c\\fi\\unless\\ifmmode x\\else y\\fi", "cx"],
  ["", "x $\\iffalse x\\fi$ more $a$ text \\m.", "x more a text T."],
  ["", "\\newcommand{\\e}{}x $\\e$ more $a$ text.", "x more a text."],
  ["", "x $\\iffalse x\n\\fi$ more $a$ text \\m.", "x more a text T."],
  ["", "\\newcommand{\\e}{}x $$\\e$$ more $a$ text \\m.", "x more a text T."],
  ["", "$a$$\\m$\\m$$\\m$$$\\m$\\m", "aM T M MT"],
  ["", "\\begin{tabular}{ll}\\m&$\\m$\\\\$a$&\\m\\end{tabular}\\m", "T M a T T"],
  ["", "\\begin{itemize}\\item \\m\\ $\\m$\\item[$\\m$] \\m\\end{itemize}\\m", "• TM M T T"],
  ["", "\\newcommand{\\s}{\\ifmmode _{1}\\else$_{1}$\\fi}a\\s, $a\\s$", "a1 , a 1"],
  ["", "\\def\\t#1{\\relax\\ifmmode#1\\else$#1$\\fi}\\t{\\alpha}$\\t{\\alpha}\\t\\beta$\\t\\beta", "ααββ"],
  ["", "\\let\\q\\ifmmode\\q a\\else b\\fi$\\q a\\else b\\fi$", "ba"],
  ["", "\\ifdefined\\ifmmode Y\\else N\\fi", "Y"],
  ["", "\\[a\\text{ if \\RR{} or $\\RR$}\\]\\RR", "a if R or R R"],
  ["", "$a\\hbox{\\m $\\m$}\\m$\\m", "aTM M T"],
  ["", "\\MakeUppercase{a $x_{\\text{\\m}}+\\m$ \\RR}", "A xT + M R"],
  ["", "\\newcommand{\\defn}{$\\m$}\\defn\\m\\defn", "M TM"],
  ["\\usepackage{ifthen}", "\\ifthenelse{\\boolean{mmode}}{a}{b}$\\ifthenelse{\\boolean{mmode}}{a}{b}$", "ba"],
  ["\\usepackage{ifthen}", "\\newcommand{\\h}{\\ifthenelse{\\boolean{mmode}}{\\mathbb{H}}{$\\mathbb{H}$}}\\h\\ and $\\h+\\text{\\h}$", "H and H + H"],
  ["\\usepackage{etoolbox}", "\\ifbool{mmode}{a}{b}$\\ifbool{mmode}{a}{b}\\notbool{mmode}{a}{b}$", "bab"],
  ["", "\\newcommand{\\norm}[1]{\\ifmmode\\Vert #1\\Vert\\else$\\Vert #1\\Vert$\\fi}\\norm{x} $\\norm{\\norm{y}}$", "∥x∥ ∥∥y∥∥"],
  ["", "A\\footnote{\\m\\ $\\m$}\\m$\\m$", "A1 TM 1T M"],
  ["", "$\\m\\vcenter{\\hbox{\\m}}\\m\\underline{\\m}$\\underline{\\m}", "M TM M T"],
  ["", "\\begin{equation*}\\left\\{\\begin{array}{ll}1\\m&\\text{if \\m}\\\\1\\m&1\\mbox{\\m}\\end{array}\\right.\\end{equation*}\\m", "=MMTTT"],
  ["", "$a+\\m\n\n\\m $\\m$ \\m", "=MTMT"],
  ["", "{\\bf $a+\\m\n\n\\m} \\m $\\m$", "=MTTM"],
  ["", "\\[a+\\m\n\n\\m $\\m$", "=MTM"],
  ["", "\\begin{itemize}\\item $a+\\m \\item \\m\\ $\\m$\\end{itemize}", "=MTM"],
  ["", "\\section*{A $a+\\m}\\m", "=MT"],
  ["", "$a\\footnote{\\m\n\n\\m}\\m$\\m", "=MTTT"],
  ["", "\\[a\\parbox{2cm}{\\m\n\n\\m}\\m\\]\\m", "=TTMT"],
  // cells, labels and boxes, where $$ is an empty formula; \ensuremath as a command's argument; $ and $ over two lines;
  // text symbols; an argument without braces (in \frac and \binom the lower part is first here)
  ["", "\\begin{tabular}{l|l}a & $$\\\\ b & \\m\\\\ \\m & c\\end{tabular} \\m", "=TTT"],
  ["\\newcommand{\\e}{\\ensuremath{\\alpha}}", "\\begin{tabular}{l|l}a & $$\\\\ b & \\e\\\\ \\e & c\\end{tabular} \\e", "abααcα"],
  ["", "\\begin{tabular}{ll}$a & \\m\\\\ \\m & $\\m$\\end{tabular} \\m", "=TTMT"],
  ["", "\\begin{tabular}{ll}a & $$\\tabularnewline\\hline \\m & {b}\\\\ \\m & c\\end{tabular} \\m", "=TTT"],
  ["", "\\begin{align*}1\\m&\\text{\\m}\\\\1\\m&=\\begin{tabular}{c}\\m\\\\\\m\\end{tabular}\\end{align*}\\m", "=MMTTTT"],
  ["", "\\begin{itemize}\\item[$$] \\m\\ $\\m$\\item \\m\\end{itemize}\\m", "TM•TT"],
  ["", "\\begin{itemize}\\item[$\\m$ \\m] \\m\\end{itemize}", "=MTT"],
  ["", "\\begin{thebibliography}{9}\\bibitem{a} A $x \\bibitem{b} \\m\\ $\\m$\\end{thebibliography}", "=TM"],
  ["", "\\mbox{$$\\m$$}\\m", "=TT"],
  ["", "$a\\mbox{$$\\m$$}\\m$\\m", "=TMT"],
  ["\\newcommand{\\ab}{\\ensuremath{a+b}}", "$\\sqrt\\ab$ \\m", "a+bT"],
  ["\\newcommand{\\ab}{\\ensuremath{a+b}}", "$\\frac\\ab 2$ \\m", "2a+bT"],
  ["\\newcommand{\\dx}{\\ensuremath{dx}}", "$\\frac{f(x)}\\dx$ \\m", "dxf(x)T"],
  ["\\newcommand{\\ab}{\\ensuremath{a+b}}", "$\\frac1\\ab+\\overline\\ab+\\underline\\ab+\\binom\\ab c+\\boxed\\ab$", "a+b1+a+b+a+b+(ca+b)+a+b"],
  ["\\newcommand{\\ab}{\\ensuremath{a+b}}", "$\\sqrt[3]\\ab+x^\\ab+\\sqrt{\\ab}$", "3a+b+xa+b+a+b"],
  ["\\newcommand{\\ab}{\\ensuremath{a+b}}", "$\\hat\\ab$ \\m", "a^+bT"],
  ["", "$%\n$x\\m$$ y \\m", "xMyT"],
  ["", "$$x\\m$%\n$ y \\m", "xMyT"],
  ["", "$$x$% c\n$ y \\m", "xyT"],
  ["", "At $20\\textdegree$ we get $\\frac{\\RR}{2}$. \\m", "=T"],
  ["", "$a\\textbackslash{\\m}\\textless{\\m}\\textbar{\\m}$\\m", "=MMMT"],
  ["", "$\\text a\\frac{\\m}{2}$\\m", "a2MT"],
  ["", "$\\text\\m\\m\\text{\\m}$\\m", "=TMTT"],
  ["", "$\\mbox\\RR\\RR$\\m", "=T"],
  ["", "$\\mbox\\m\\fbox\\m\\m$", "=TTM"],
  ["", "$\\mbox\\RR\\RR\\m$", "RRM"],
  ["", "$\\hbox{\\m}\\m$\\fbox\\m\\mbox\\m$\\mathrm\\m$", "=TMTTM"],
  ["\\usepackage{amsmath}", "\\begin{equation*}1\\tag*{\\m}\\end{equation*}", "1T"],
  ["\\usepackage{amsmath}", "\\begin{equation}1\\tag{\\m}\\end{equation}\\begin{align*}1\\tag*{\\m}\\\\2\\m\\end{align*}", "=TMT"],
  ["\\usepackage{hyperref}", "\\hyperref[a$b]{c} \\m{} $\\m$", "cTM"],
  ["", "$a}\\m$ \\m", "=MT"],
  ["", "$\\clap{\\m}\\llap{\\m}\\shortstack{\\m\\\\\\m}\\m$\\m", "=TTTTMT"],
  ["\\newcommand{\\e}{\\ensuremath{\\alpha}}", "\\ensuremath{x\\m} $\\text{\\e, \\ensuremath{\\m}\\m}\\m$\\m", "xMα,MTMT"],
  ["", "\\ensuremath{\\RR\\m}\\m", "RMT"],
  ["", "\\ensuremath{\\text{\\m}\\m}\\m", "=TMT"],
  ["", "$\\iffalse x\\fi$\\m$$x\\m$$\\m", "TxMT"],
  ["\\usepackage{enumitem}", "\\begin{enumerate}[label=\\ensuremath{(\\arabic*)}]\\item \\m\\end{enumerate}\\m", "(1) T T"],
  ["", "We have \\ensuremath{$x$ and} done \\ensuremath{a $b$ c} words", "We have xand done abc words"],
  ["", "\\begin{tabular}{@{\\ensuremath{\\to}}c}a\\end{tabular}\\m", "→a T"],
];
const doc = (pre, body) => "\\documentclass{article}\n" + PRE + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n";
const text = (r) => r.chunks.join(" ").replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<math[^]*?<\/math>/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
const bare = (s) => s.normalize("NFKC").replace(/[\s\u200b]+/g, ""), modes = (s) => "=" + s.replace(/[^MT]/g, "");
const fails = []; let checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails.push(name + ": " + JSON.stringify(got)); };
for (const [pre, body, want] of CASES) {
  const got = bare(text(new Engine({}).update(doc(pre, body), {}))), w = bare(want);
  check(pre + " | " + body, (w[0] === "=" ? modes(got) : got) === w, [want, got]);
}
// (in a formula's box, which KaTeX draws, \ensuremath is given its own $)
{ const h = new Engine({}).update(doc("", "$a\\mbox{\\ensuremath{x_1}}$"), {}).chunks.join(""); check("\\ensuremath in a formula's \\mbox", !h.includes("\\ensuremath"), h.slice(-300)); }
// (a macro without braces after \\mbox, \\fbox or a brace over the formula: no error, and the brace over all its letters)
{
  const h = (b) => new Engine({}).update(doc("\\newcommand\\xx{\\ensuremath{abc}}", b), {}).chunks.join("");
  check("\\mbox\\RR without braces", !/katex-error|mathcolor|color:#c/.test(h("$\\mbox\\RR\\RR$")), h("$\\mbox\\RR\\RR$").slice(-300));
  for (const n of ["underbrace", "overbrace", "overrightarrow", "overline"]) { const m = /<m(under|over)[^>]*>(<mrow>)?<mi>a<\/mi><mi>b<\/mi><mi>c<\/mi>/.test(h("$\\" + n + "\\xx$")); check("\\" + n + "\\xx", m, h("$\\" + n + "\\xx$").slice(0, 500)); }
}
// (half typed, its } not there yet: the rest of the paragraph and the next one stay)
{ const got = bare(text(new Engine({}).update(doc("", "a \\ensuremath{x+\\m\n\nnext \\m $\\m$"), {}))); check("\\ensuremath half typed", /x\+M/.test(got) && /nextT?M?/.test(got), got); }
// each edit on the version before it, against the same text read cold: the chunks, and what \m prints after the edit
{
  const at = (a, b = "") => doc("", "\\section{One}\nFirst " + a + "\n\n\\section{Two}\nSecond \\m{} $\\m$ \\RR\n\n\\section{Three}\nThird " + b + "\\m{} $x+\\RR$ \\m\n\n\\section{Four}\n\\m $\\m$");
  const e = new Engine({}); let n = 0;
  for (const [a, b, want] of [["text", "", "=TMTTTM"], ["$a+\\m$ text", "", "=MTMTTTM"], ["$a+\\m text", "", "=MTMTTTM"], ["$$a+\\m text", "", "=MTMTTTM"], ["\\begin{equation}a+\\m text", "", null],
    ["\\[a+\\m\\] \\m", "", "=MTTMTTTM"], ["$a\\text{b \\m", "", null], ["$a\\text{b \\m}\\m$", "", "=TMTMTTTM"], ["{\\bf $a", "", null], ["\\ensuremath{\\m}", "$\\m", "=MTMMMMTM"], ["", "\\(\\m\\)", "=TMMTTTM"], ["\\ensuremath", "", null],
    ["\\begin{tabular}{ll}a&$$\\\\\\m&$x$\\end{tabular} \\m", "", "=TTTMTTTM"], ["\\begin{tabular}{ll}a&$x\\\\\\m&b\\end{tabular} \\m", "", "=TTTMTTTM"], ["\\begin{itemize}\\item[$$] \\m\\end{itemize}", "", "=TTMTTTM"], ["\\begin{itemize}\\item[$] \\m\\end{itemize}", "", null],
    ["$%\n$x$$ \\m", "", "=TTMTTTM"], ["$\\text a", "\\ensuremath{\\m}", null], ["text", "", "=TMTTTM"]]) {
    const src = at(a, b), r = e.update(src, {}), cold = new Engine({}).update(src, {}); n++;
    check("edit " + n + " is as cold: " + a + " | " + b, r.chunks.join("\n") === cold.chunks.join("\n") && !text(r).includes("\\ifmmode"), text(r).slice(0, 300));
    if (want) check("edit " + n + " modes: " + a + " | " + b, modes(text(r).replace(/Two|Three/g, "").replace(/Third/g, "")) === want, [want, text(r).slice(0, 300)]);
  }
}
// (a formula left open where a heading, a checkpoint's place, comes right after it: closed again, and opened)
{
  const at = (a) => doc("", "First " + a + "\n\\section{A}\n\\m{} $\\m$\n\n\\section{B}\n\\m{} $\\m$ \\RR"), e = new Engine({});
  for (const [a, want] of [["$a+\\m$", "=MTMTM"], ["$a+\\m", "=MTMTM"], ["$a+\\m$ \\m", "=MTTMTM"], ["$a+\\text{\\m} \\m", "=TMTMTM"], ["$$a+\\m$", "=MTMTM"], ["a", "=TMTM"]]) {
    const src = at(a), r = e.update(src, {}), cold = new Engine({}).update(src, {});
    check("before a heading, as cold: " + a, r.chunks.join("\n") === cold.chunks.join("\n") && modes(text(r)) === want, [want, text(r).slice(0, 300)]);
  }
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ").slice(0, 9000)}` : `ok: \\ifmmode, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
