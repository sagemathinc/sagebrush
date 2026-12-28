// ci: web-browser/board-unit.2 order=134 runner=bun
// Counters: the document's own (\newcounter), a theorem's, an item's, an equation's and a float's, each set from, reset
// within or printed through another, with \numberwithin, \counterwithin, \counterwithout, \@addtoreset and \value. Each
// row is [name or issue, class, preamble, body, the page's text without its spaces], the text pdfLaTeX's for the same
// document (TeX Live 2025: its characters compared with the PDF's, but for page numbers, running heads and where a float
// lands).
//   bun web/latex/test-latex-counters.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installBeamer, installLists, installRefNames, installInternals } from "./engine/render.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
installBeamer(await import("./engine/beamer.mjs")); installLists(await import("./engine/lists.mjs")); installInternals(await import("./engine/internals.mjs")); installRefNames(await import("./engine/refnames.mjs"));
const run = (cls, pre, body) => new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", { cold: true });
const text = (r) => r.chunks.join("").replace(/<math[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;|\s+/g, "");
const ROWS = [
  ["s1", "article", "\\newcounter{n}", "\\begin{equation}a\\end{equation}\\begin{equation}a\\end{equation}\\setcounter{n}{\\value{equation}}N\\arabic{n}. \\stepcounter{n}M\\arabic{n}. \\then.", "a(1)a(2)N2.M3.3."],
  ["s2", "article", "\\newcounter{n}", "\\begin{enumerate}\\item A\\item B\\setcounter{n}{\\value{enumi}}\\end{enumerate}N\\arabic{n}. \\begin{enumerate}\\setcounter{enumi}{\\value{n}}\\item C\\end{enumerate}", "1.A2.BN2.3.C"],
  ["s5", "article", "\\newcounter{n}", "\\setcounter{n}{\\value{section}}\\section{A}\\section{B}\\setcounter{n}{\\value{section}}N\\arabic{n}. \\begin{figure}\\caption{x}\\end{figure}\\setcounter{n}{\\value{figure}}F\\arabic{n}. \\setcounter{n}{7}G\\arabic{n}.", "1A2BN2.Figure1:xF1.G7."],
  ["s6", "article", "", "\\begin{enumerate}\\item A\\item B\\refstepcounter{enumi}\\label{e}\\item C\\end{enumerate}[\\ref{e}]", "1.A2.B4.C[3]"],
  ["s7", "article", "\\newcounter{ex}[enumi]", "\\begin{enumerate}\\item \\stepcounter{ex}A[\\arabic{ex}] \\item \\stepcounter{ex}\\stepcounter{ex}B[\\arabic{ex}]\\end{enumerate}", "1.A[1]2.B[2]"],
  ["n1", "article", "\\usepackage{amsmath}", "\\counterwithin{equation}{section}\\section{A}\\begin{equation}a\\end{equation}\\section{B}\\begin{equation}b\\label{b}\\end{equation}R\\ref{b}.", "1Aa(1.1)2Bb(2.1)R2.1."],
  ["n2", "report", "", "\\counterwithout{figure}{chapter}\\chapter{A}\\begin{figure}\\caption{x}\\end{figure}\\chapter{B}\\begin{figure}\\caption{y}\\end{figure}", "Chapter1AFigure1:xChapter2BFigure2:y"],
  ["n3", "article", "\\renewcommand{\\thesection}{\\Roman{section}}", "\\section{A}\\subsection{Q}\\section{B}\\label{b}R\\ref{b}.", "IAI.1QIIBRII."],
  ["n4", "article", "\\newcounter{ex}\\counterwithin{ex}{section}", "\\section{A}\\stepcounter{ex}\\stepcounter{ex}E\\theex. \\section{B}\\refstepcounter{ex}\\label{e}E\\theex. R\\ref{e}.", "1AE1.2.2BE2.1.R2.1."],
  ["n5", "article", "\\newcounter{ex}\\counterwithin*{ex}{section}", "\\section{A}\\stepcounter{ex}\\stepcounter{ex}E\\theex. \\section{B}\\refstepcounter{ex}\\label{e}E\\theex. R\\ref{e}.", "1AE2.2BE1.R1."],
  ["n6", "article", "\\usepackage{amsmath}\\newtheorem{thm}{Thm}\\numberwithin{thm}{section}\\numberwithin{equation}{thm}", "\\section{A}\\begin{thm}x\\begin{equation}a\\end{equation}\\begin{equation}a\\end{equation}\\end{thm}\\begin{thm}y\\begin{equation}a\\label{q}\\end{equation}\\end{thm}R\\ref{q}.", "1AThm1.1xa(1.1.1)a(1.1.2)Thm1.2ya(1.2.1)R1.2.1."],
  ["n7", "article", "\\usepackage{amsmath}\\newcounter{ex}\\numberwithin{equation}{ex}", "\\stepcounter{ex}\\begin{equation}a\\end{equation}\\begin{equation}a\\end{equation}\\stepcounter{ex}\\begin{equation}a\\end{equation}", "a(1.1)a(1.2)a(2.1)"],
  ["n8", "article", "\\usepackage{amsmath}\\numberwithin{figure}{section}\\numberwithin{table}{section}", "\\section{A}\\begin{figure}\\caption{x}\\end{figure}\\section{B}\\begin{figure}\\caption{y}\\label{f}\\end{figure}\\begin{table}\\caption{t}\\end{table}R\\ref{f}.", "1AFigure1.1:x2BFigure2.1:yTable2.1:tR2.1."],
  ["n9", "article", "\\usepackage{chngcntr}\\newtheorem{thm}{Thm}\\counterwithin{thm}{section}", "\\section{A}\\begin{thm}x\\end{thm}\\section{B}\\begin{thm}x\\end{thm}", "1AThm1.1x2BThm2.1x"],
  ["m1", "article", "\\newcounter{ex}\\renewcommand{\\theex}{Ex~\\arabic{ex}}", "\\refstepcounter{ex}\\label{e}R\\ref{e}.", "REx1."],
  ["m2", "article", "\\newcounter{ex}[section]\\renewcommand{\\theex}{{\\thesection}.\\Alph{ex}}", "\\section{S}\\refstepcounter{ex}\\label{e}R\\ref{e}.", "1SR1.A."],
  ["m3", "article", "\\setcounter{secnumdepth}{0}\\renewcommand{\\thesubsection}{\\arabic{section}.\\arabic{subsection}}", "\\section{S}\\setcounter{secnumdepth}{2}\\section{T}\\subsection{U}", "S1T1.1U"],
  ["m4", "article", "", "\\section{S}\\subsubsection{U}\\section{T}\\subsubsection{V}\\label{v}R\\ref{v}.", "1S1.0.1U2T2.0.1VR2.0.1."],
  ["m5", "article", "\\newcounter{ex}[subsection]\\renewcommand{\\theex}{\\thesubsection.\\arabic{ex}}", "\\section{A}\\subsection{B}\\stepcounter{ex}E\\theex. \\section{C}\\stepcounter{ex}E\\theex. \\subsection{D}\\stepcounter{ex}E\\theex.", "1A1.1BE1.1.1.2CE2.0.1.2.1DE2.1.1."],
  ["m6", "article", "\\usepackage{amsmath}\\newcounter{ex}\\renewcommand{\\theequation}{\\theex.\\arabic{equation}}", "\\stepcounter{ex}\\begin{equation}a\\end{equation}", "a(1.1)"],
  ["m7", "article", "", "\\makeatletter\\@addtoreset{equation}{section}\\makeatother\\section{A}\\begin{equation}a\\end{equation}\\section{B}\\begin{equation}a\\end{equation}", "1Aa(1)2Ba(1)"],
  ["p1", "article", "\\newcounter{lec}\\newtheorem{thm}{Thm}[lec]", "\\stepcounter{lec}\\begin{thm}x\\end{thm}\\begin{thm}x\\end{thm}\\stepcounter{lec}\\begin{thm}y\\label{t}\\end{thm}R\\ref{t}.", "Thm1.1xThm1.2xThm2.1yR2.1."],
  ["p2", "article", "\\usepackage{amsmath}\\newcounter{lec}\\newcounter{pt}[lec]\\renewcommand{\\thept}{\\thelec\\alph{pt}}\\renewcommand{\\theequation}{\\thept.\\arabic{equation}}", "\\stepcounter{lec}\\stepcounter{pt}\\begin{equation}a\\end{equation}\\stepcounter{lec}\\stepcounter{pt}\\stepcounter{pt}\\begin{equation}a\\label{x}\\end{equation}P\\thept. R\\ref{x}. \\ifnum\\value{pt}=2 yes\\else no\\fi", "a(1a.1)a(2b.2)P2b.R2b.2.yes"],
  ["p3", "article", "\\newcounter{n}", "\\begin{equation}a\\end{equation}\\setcounter{n}{\\value{equation}}\\addtocounter{equation}{2}\\begin{equation}b\\end{equation}\\setcounter{equation}{\\value{n}}\\begin{equation}c\\end{equation}\\setcounter{n}{0}\\ifnum\\value{n}=0 z\\else w\\fi", "a(1)b(4)c(2)z"],
  ["p4", "report", "\\newcounter{n}[chapter]", "\\chapter{A}\\stepcounter{n}\\begin{figure}\\caption{x}\\end{figure}\\setcounter{n}{\\value{figure}}N\\arabic{n}. \\chapter{B}M\\arabic{n}. \\begin{equation}a\\end{equation}", "Chapter1AFigure1.1:xN1.Chapter2BM0.a(2.1)"],
  ["p5", "article", "\\newcounter{q}", "{\\renewcommand{\\theequation}{Q\\arabic{q}}\\stepcounter{q}\\begin{equation}a\\end{equation}}\\begin{equation}b\\end{equation}\\stepcounter{q}Z\\arabic{q}.", "a(Q1)b(2)Z2."],
  ["p6", "article", "\\newcounter{lec}\\renewcommand{\\thesection}{\\thelec.\\arabic{section}}", "\\setcounter{lec}{4}\\section{A}\\subsection{B}\\label{b}\\addtocounter{lec}{3}\\section{C}R\\ref{b}.", "4.1A4.1.1B7.2CR4.1.1."],
  ["p7", "article", "\\usepackage{amsmath}\\numberwithin{equation}{section}\\counterwithout{equation}{section}", "\\section{A}\\begin{equation}a\\end{equation}\\section{B}\\begin{equation}a\\end{equation}", "1Aa(1)2Ba(2)"],
  ["p8", "article", "\\renewcommand{\\thefigure}{Fig~\\arabic{figure}}", "\\begin{figure}\\caption{x}\\label{f}\\end{figure}R\\ref{f}.", "FigureFig1:xRFig1."],
  ["p9", "article", "\\usepackage{amsmath}\\numberwithin[\\Roman]{equation}{section}\\counterwithin[\\alph]{footnote}{section}", "\\section{A}\\begin{equation}a\\label{a}\\end{equation}X\\footnote{n}. R\\ref{a}.", "1Aa(1.I)X1.a.R1.I.1.an"],
  ["g4", "article", "\\newcounter{a}", "\\counterwithin{equation}{a}\\stepcounter{a}\\begin{equation}x\\end{equation}{\\counterwithout{equation}{a}\\begin{equation}y\\end{equation}}\\stepcounter{a}\\begin{equation}z\\end{equation}", "x(1.1)y(2)z(3)"],
  ["g5", "book", "\\counterwithin{table}{section}", "\\chapter{A}\\section{B}\\begin{table}\\caption{t}\\end{table}\\section{C}\\begin{table}\\caption{t}\\end{table}\\chapter{D}\\begin{table}\\caption{t}\\end{table}", "Chapter1A1.1BTable1.1.1:t1.2CTable1.2.1:tChapter2DTable2.0.1:t"],
  ["g6", "beamer", "\\newcounter{sv}", "\\begin{frame}\\begin{enumerate}\\item A\\item B\\setcounter{sv}{\\value{enumi}}\\end{enumerate}\\end{frame}\\begin{frame}\\begin{enumerate}\\setcounter{enumi}{\\value{sv}}\\item C\\setcounter{sv}{\\value{enumi}}\\end{enumerate}\\end{frame}\\begin{frame}\\begin{enumerate}\\setcounter{enumi}{\\value{sv}}\\item D\\end{enumerate}\\end{frame}", "1.A2.B3.C4.D"],
  ["g7", "article", "\\newcounter{claim}\\newenvironment{claim}{\\refstepcounter{claim}\\par Claim \\theclaim. }{\\par}\\makeatletter\\@addtoreset{claim}{section}\\makeatother", "\\section{A}\\begin{claim}\\label{c}x\\end{claim}\\begin{claim}y\\end{claim}\\section{B}\\begin{claim}\\label{d}x\\end{claim}R\\ref{c}\\ref{d}.", "1AClaim1.xClaim2.y2BClaim1.xR11."],
  ["g8", "article", "\\newcounter{pr}\\newcommand{\\pr}{\\stepcounter{pr}\\setcounter{equation}{0}\\textbf{P\\thepr.} }\\renewcommand{\\theequation}{\\thepr.\\alph{equation}}", "\\pr\\begin{equation}a\\end{equation}\\begin{equation}a\\end{equation}\\pr\\begin{equation}a\\label{a}\\end{equation}R\\ref{a}.", "P1.a(1.a)a(1.b)P2.a(2.a)R2.a."],
  ["g9", "article", "\\newcounter{n}\\newcounter{m}", "\\begin{enumerate}\\item A\\item B\\setcounter{n}{\\value{enumi}}\\end{enumerate}\\setcounter{m}{\\value{n}}\\addtocounter{m}{\\value{n}}M\\arabic{m}. \\stepcounter{m}\\setcounter{section}{\\value{m}}\\section{X}", "1.A2.BM4.6X"],
  ["#16840", "article", "\\newcounter{ex}[subsection]", "\\section{X}\\subsection{A}\\stepcounter{ex}\\stepcounter{section}\\stepcounter{ex}[\\number\\csname c@ex\\endcsname]", "1X1.1A[1]"],
  ["#16845", "article", "\\newcounter{ex}\\newcommand{\\prefix}{Q}\\renewcommand{\\theex}{\\prefix\\arabic{ex}}", "\\refstepcounter{ex}\\label{e}[\\ref{e}]", "[Q1]"],
  ["#16845b", "article", "\\newcounter{ex}\\renewcommand{\\theex}{{\\Roman{ex}}}", "\\refstepcounter{ex}\\label{e}[\\ref{e}]", "[I]"],
  ["#16846", "article", "\\newcounter{ex}\\makeatletter\\def\\p@ex{Q}\\makeatother", "\\refstepcounter{ex}\\label{e}[\\ref{e}]", "[Q1]"],
  ["#16848", "article", "\\newtheorem{thm}{Theorem}", "\\begin{thm}A\\end{thm}\\refstepcounter{thm}\\label{e}\\begin{thm}B\\label{f}\\end{thm}[\\ref{e}][\\ref{f}]", "Theorem1ATheorem3B[2][3]"],
  ["#16850", "article", "", "\\begin{enumerate}\\item A\\item B\\refstepcounter{enumi}\\label{e}\\item C\\end{enumerate}[\\ref{e}]", "1.A2.B4.C[3]"],
  ["#16850s", "article", "", "\\section{A}\\refstepcounter{section}\\label{e}\\subsection{B}\\label{f}[\\ref{e}][\\ref{f}]", "1A2.1B[2][2.1]"],
  ["#16852", "article", "\\newcounter{ex}\\renewcommand{\\theex}{\\theenumi.\\theenumii.\\arabic{ex}}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item A\\refstepcounter{ex}\\label{e}\\end{enumerate}\\end{enumerate}[\\ref{e}]", "1.A(a)A[1.a.1]"],
  ["#16853", "article", "\\newcounter{ex}\\renewcommand{\\theex}{\\theenumi.\\arabic{ex}}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\refstepcounter{ex}\\label{e}[\\ref{e}]", "1.A2.B[2.1]"],
  ["#16854", "article", "\\newcounter{ex}\\renewcommand{\\theex}{\\arabic{page}.\\arabic{ex}}", "\\setcounter{page}{4}\\refstepcounter{ex}\\label{e}[\\ref{e}]", "[4.1]"],
  ["#16855", "book", "\\newcounter{panel}\\renewcommand{\\thepanel}{\\thefigure\\alph{panel}}", "\\chapter{A}\\begin{figure}\\caption{Pair}\\refstepcounter{panel}\\label{e}A\\end{figure}[\\ref{e}]", "Chapter1AFigure1.1:PairA[1.1a]"],
  ["#16873", "article", "\\newcounter{ex}\\renewcommand{\\theex}{\\Roman{ex}}", "\\section{S}\\begin{enumerate}\\item A\\refstepcounter{ex}\\label{e}\\item[B]Y\\label{f}\\end{enumerate}[\\ref{e}][\\ref{f}]", "1S1.ABY[I][I]"],
  ["#16874", "article", "\\newcounter{ex}[enumi]", "\\begin{enumerate}\\item A\\refstepcounter{ex}\\end{enumerate}\\begin{enumerate}\\item B\\refstepcounter{ex}\\refstepcounter{ex}\\label{e}\\end{enumerate}[\\ref{e}]", "1.A1.B[2]"],
  ["#2965", "article", "\\renewcommand{\\thesection}{\\Roman{section}}", "\\section{A}\\label{s}\\subsection{B}\\label{t}[\\ref{s}][\\ref{t}]", "IAI.1B[I][I.1]"],
  ["theq", "article", "\\usepackage{amsmath}\\renewcommand{\\theequation}{A.\\arabic{equation}}", "\\begin{equation}x\\label{e}\\end{equation}[\\ref{e}]", "x(A.1)[A.1]"],
  ["thfig", "article", "\\renewcommand{\\thefigure}{S\\arabic{figure}}", "\\begin{figure}\\caption{C}\\label{e}\\end{figure}[\\ref{e}]", "FigureS1:C[S1]"],
  ["thmA", "article", "\\newtheorem{thm}{Theorem}\\renewcommand{\\thethm}{\\Alph{thm}}", "\\begin{thm}A\\label{e}\\end{thm}\\begin{thm}B\\end{thm}[\\ref{e}]", "TheoremAATheoremBB[A]"],
  ["thmcor", "article", "\\newtheorem{thm}{Theorem}\\newtheorem{cor}{Corollary}[thm]", "\\begin{thm}A\\end{thm}\\begin{cor}B\\label{e}\\end{cor}\\begin{thm}A\\end{thm}\\begin{cor}B\\end{cor}[\\ref{e}]", "Theorem1ACorollary1.1BTheorem2ACorollary2.1B[1.1]"],
  ["thmeq", "article", "\\usepackage{amsmath}\\newtheorem{thm}[equation]{Theorem}\\numberwithin{equation}{section}", "\\section{S}\\begin{equation}x\\end{equation}\\begin{thm}A\\label{e}\\end{thm}\\begin{equation}y\\end{equation}[\\ref{e}]", "1Sx(1.1)Theorem1.2Ay(1.3)[1.2]"],
  ["thmnw", "article", "\\usepackage{amsmath}\\newtheorem{thm}{Theorem}\\numberwithin{thm}{section}", "\\section{S}\\begin{thm}A\\label{e}\\end{thm}\\section{T}\\begin{thm}A\\end{thm}[\\ref{e}]", "1STheorem1.1A2TTheorem2.1A[1.1]"],
  ["through a macro", "article", "\\newcounter{c}\\newcommand{\\thecase}{Case \\arabic{c}}\\renewcommand{\\theequation}{\\thecase.\\arabic{equation}}", "\\stepcounter{c}\\begin{equation}a\\end{equation}", "a(Case1.1)"],
  ["macro prefixes", "article", "\\newcommand{\\pre}{A}\\renewcommand{\\thefigure}{\\pre\\arabic{figure}}\\renewcommand{\\thesection}{\\pre.\\arabic{section}}", "\\section{X}\\begin{figure}\\caption{q}\\label{q}\\end{figure}\\ref{q}", "A.1XFigureA1:qA1"],
  ["added to in a formula", "article", "\\newcounter{ex}\\renewcommand{\\theequation}{\\arabic{ex}.\\arabic{equation}}\\newcommand{\\nx}{\\addtocounter{ex}{10}}", "$\\nx a$\\begin{equation}x\\end{equation}", "ax(10.1)"],
  ["#19561", "article", "\\newcounter{q}\\renewcommand\\theq{\\fnsymbol{q}}", "\\refstepcounter{q}\\label{a}A[\\theq] B[\\ref{a}].", "A[∗]B[∗]."],
  ["#19691", "article", "\\newcounter{score}\\newcommand{\\target}{score}", "\\setcounter{\\target}{5}\\arabic{score} points. \\addtocounter{\\target}{2}\\arabic{score}. \\stepcounter{\\target}\\arabic{\\target}. \\refstepcounter{\\target}\\label{z}\\ref{z}", "5points.7.8.9"],
  ["#19923", "article", "\\newcounter{points}[section]", "\\section{A}\\addtocounter{points}{3}\\ifnum\\value{points}>2 many\\else few\\fi. \\section{B}\\ifnum\\value{points}>2 many\\else few\\fi.", "1Amany.2Bfew."],
  ["a theorem on a document counter", "article", "\\newcounter{chapter}\\newcounter{exercise}[section]\\renewcommand{\\theexercise}{\\thesection.\\arabic{exercise}}\\newtheorem{ex}[exercise]{Exercise}", "\\section{A}\\begin{ex}x\\end{ex}\\stepcounter{exercise}\\begin{ex}y\\label{y}\\end{ex}\\section{B}\\begin{ex}z\\end{ex}\\ref{y}", "1AExercise1.1xExercise1.3y2BExercise2.1z1.3"],
  ["a shared theorem format", "article", "\\usepackage{amsthm}\\newtheorem{thm}{Theorem}[section]\\newtheorem{lem}[thm]{Lemma}\\renewcommand{\\thethm}{\\Alph{thm}}", "\\section{S}\\begin{thm}a\\end{thm}\\begin{lem}b\\label{b}\\end{lem}\\ref{b} \\thethm", "1STheoremA.aLemmaB.bBB"],
];
let checks = 0; const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail)); };
for (const [n, cls, pre, body, want] of ROWS) {
  const r = run(cls, pre, body), got = text(r);
  check(got === want && r.problems.every((p) => p.kind === "quietpackage"), n, [got, want, r.problems.map((p) => p.name)]);
}
// (two counters each reset within the other: LaTeX loops; here each is reset once)
check(text(run("article", "\\newcounter{a}\\newcounter{b}\\counterwithin{a}{b}\\counterwithin{b}{a}", "\\stepcounter{a}\\stepcounter{b}x")) === "x", "a ring of counters ends");
// (a test on the number of an item, which the renderer gives: its value followed; the page's isn't known, and said)
{ const r = run("article", "", "\\begin{enumerate}\\item A \\ifnum\\value{enumi}>5 b\\else s\\fi.\\end{enumerate}");
  check(text(r) === "1.As." && !r.problems.length, "\\ifnum\\value{enumi} is decided", [text(r), r.problems]); }

// (the page in a test: its register's number, each as pdflatex has it on one page; said, as the preview has no pages and one
//  may have ended since)
for (const [body, want] of [
  ["\\setcounter{page}{3}Page \\ifodd\\arabic{page}odd\\else even\\fi.", "Pageodd."],
  ["\\setcounter{page}{3}\\ifodd\\value{page}odd\\else even\\fi", "odd"],
  ["\\setcounter{page}{3}\\ifodd\\thepage odd\\else even\\fi", "odd"],
  ["\\setcounter{page}{3}\\ifodd\\the\\value{page} odd\\else even\\fi", "odd"],
  ["\\setcounter{page}{3}\\ifcase\\value{page}a\\or b\\or c\\or d\\fi", "d"],
  ["\\setcounter{page}{3}\\number\\numexpr\\value{page}+1\\relax", "4"],
  ["\\setcounter{page}{-2}\\ifnum\\value{page}<0 y\\else n\\fi", "y"],
  ["\\ifodd\\value{page}odd\\else even\\fi", "odd"],
  ["\\stepcounter{page}\\ifodd\\value{page}odd\\else even\\fi", "even"],
  ["\\addtocounter{page}{1}\\ifodd\\value{page}odd\\else even\\fi", "even"],
  ["\\setcounter{page}{3}\\refstepcounter{page}\\thepage.\\ifodd\\value{page}odd\\else even\\fi", "4.even"],
  ["\\setcounter{page}{3}\\stepcounter{page}\\thepage.\\ifodd\\value{page}odd\\else even\\fi", "4.even"],
  ["\\setcounter{page}{3}\\addtocounter{page}{1}\\thepage.\\ifodd\\value{page}odd\\else even\\fi", "4.even"],
  ["\\setcounter{page}{3}\\pagenumbering{gobble}\\ifnum\\value{page}=3 old\\else new\\fi", "new"],
  ["\\def\\style{arabic}\\setcounter{page}{3}\\pagenumbering{\\style}\\ifnum\\value{page}=3 old\\else new\\fi", "new"],
  ["\\setcounter{page}{3}\\advance\\value{page} by 1\\relax \\ifodd\\value{page}odd\\else even\\fi", "even"],
  ["\\setcounter{page}{3}\\multiply\\value{page} by 2\\relax \\ifodd\\value{page}odd\\else even\\fi", "even"],
  ["\\setcounter{page}{8}\\divide\\value{page} by 4\\relax \\ifodd\\value{page}odd\\else even\\fi", "even"],
  ["\\setcounter{page}{3}\\count0=4\\relax \\ifodd\\value{page}odd\\else even\\fi", "even"],
  ["\\setcounter{page}{3}{\\advance\\value{page} by 1\\relax \\ifodd\\value{page}odd\\else even\\fi}\\ifodd\\value{page}odd\\else even\\fi", "evenodd"],
  ["{\\setcounter{page}{3}}\\ifnum\\value{page}=3 y\\else n\\fi", "y"],
  ["\\newcounter{z}\\setcounter{page}{3}\\setcounter{z}{\\value{page}}\\setcounter{page}{8}\\setcounter{page}{\\value{z}}\\ifnum\\value{page}=3 y\\else n\\fi.\\thepage", "y.3"],
  ["\\newcounter{z}\\setcounter{page}{3}\\setcounter{z}{\\value{page}}\\ifnum\\value{z}=3 y\\else n\\fi", "y"],
  ["\\setcounter{page}{3}\\edef\\n{\\arabic{page}}\\n.\\ifodd\\n\\relax odd\\else even\\fi", "3.odd"],
]) {
  const r = run("article", "", body);
  check(text(r) === want && r.problems.some((p) => p.name === "value"), body + " (#19690)", [text(r), r.problems.map((p) => p.name)]);
}
check(text(run("article", "\\makeatletter", "\\ifodd\\c@page odd\\else even\\fi")) === "odd", "the page's register starts at 1", 0);
check(text(run("article", "", "\\setcounter{equation}{5}\\ifnum\\the\\value{equation}>4 y\\else n\\fi")) === "y", "\\the\\value{equation} in a test", 0);

if (fails.length) { console.log("FAIL: " + fails.length + " of " + checks + ":\n  " + fails.join("\n  ")); process.exit(1); }
console.log("ok: " + checks + " counter checks");
