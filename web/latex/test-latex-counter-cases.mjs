// ci: web-browser/board-unit.2 order=136 runner=bun
// Counters as LaTeX counts them, the renderer's (theorems, enumerate's items, equations, figures, headings) and the
// document's own: set, added to, stepped, copied, reset with their parent, and named by \ref and \autoref; beamer's
// enumerate templates. Each expected text is pdflatex's (what a page shows of the numbers; "??" is the preview's "?").
//   bun web/latex/test-latex-counter-cases.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installBeamer, installLists, installRefNames, installTables, installInternals } from "./engine/render.mjs";
import * as beamerCode from "./engine/beamer.mjs";
import * as listsCode from "./engine/lists.mjs";
import * as tablesCode from "./engine/tables.mjs";

installInternals(await import("./engine/internals.mjs"));
setKatex(katex.renderToString, katex.__renderToHTMLTree); installBeamer(beamerCode); installLists(listsCode); installRefNames(await import("./engine/refnames.mjs")); installTables(tablesCode);

const T = "\\begin{thm}X\\end{thm}", P = "\\newtheorem{thm}{Theorem}\\newcounter{sv}", A = "\\usepackage{amsmath,hyperref}"+P, E = "\\usepackage{enumitem}";
const X = (within, form) => "\\makeatletter\\newcounter{ex}" + within + "\\def\\theex{" + form + "}\\def\\exmark#1{}\\def\\ex{\\@startsection{ex}{2}{0pt}{1ex}{1ex}{}}\\makeatother";
const V = "\\newcounter{z}\\newcounter{q}";
const CASES = [
  ["1", P, "\\setcounter{sv}{2}\\begin{enumerate}\\setcounter{enumi}{4}\\addtocounter{enumi}{-\\arabic{sv}}\\item X\\end{enumerate}", "3. X"],
  ["2b", "\\setbeamertemplate{theorems}[numbered]\\newcounter{sv}", "\\setcounter{sv}{2}\\setcounter{theorem}{4}\\addtocounter{theorem}{-\\arabic{sv}}\\begin{theorem}X\\end{theorem}", "Theorem 3"],
  ["3", P + "\\newtheorem{sub}{Sub}[thm]", "\\section{A}\\setcounter{sub}{5}\\stepcounter{thm}\\begin{sub}Y\\end{sub}", "Sub 1.1"],
  ["3r", P + "\\newtheorem{sub}{Sub}[thm]", "\\section{A}\\setcounter{sub}{5}\\refstepcounter{thm}\\begin{sub}Y\\end{sub}", "Sub 1.1"],
  ["4", A, "\\section{A}\\begin{gather}x\\notag\\label{s}\\\\y\\end{gather}\\autoref{s}", "Equation 1"],
  ["5b", "\\setbeamertemplate{enumerate item}{\\number\\value{enumi}.}", "\\begin{enumerate}\\item A\\end{enumerate}", "1. A"],
  ["5c", "\\setbeamertemplate{enumerate item}{\\the\\value{enumi}.}", "\\begin{enumerate}\\item A\\end{enumerate}", "1. A"],
  ["6", P, "\\setcounter{thm}{4}\\refstepcounter{thm}\\label{s}See [\\ref{s}]", "See [5]"],
  ["7", P, "\\setcounter{thm}{4}\\setcounter{sv}{\\value{thm}}\\setcounter{sv}{7}\\addtocounter{sv}{\\value{thm}}\\setcounter{thm}{\\value{sv}} " + T, "Theorem 12"],
  ["8", P + "\\newcounter{t}[section]", "\\setcounter{thm}{4}\\setcounter{t}{\\value{thm}}\\section{A}\\setcounter{thm}{\\value{t}} " + T, "Theorem 1"],
  ["9", P, "\\setcounter{thm}{4}\\setcounter{sv}{\\value{thm}}\\refstepcounter{sv}\\label{s}See [\\ref{s}]", "See [5]"],
  ["10", P, "\\setcounter{enumi}{4}\\setcounter{thm}{\\value{enumi}} " + T, "Theorem 5"],
  ["10u", P, "\\setcounter{thm}{3}\\setcounter{thm}{\\value{enumi}} " + T, "Theorem 1"],
  ["11", A, "\\begin{align}x\\\\y\\end{align}\\setcounter{thm}{\\value{equation}} " + T, "Theorem 3"],
  ["11f", P, "\\begin{figure}\\caption{X}\\end{figure}\\setcounter{thm}{\\value{figure}} " + T, "Theorem 2"],
  ["12", P, "\\setcounter{thm}{4}\\setcounter{section}{\\value{thm}}\\section{A}\\addtocounter{section}{1}\\section{B}", "5 A 7 B"],
  ["13", A, "\\begin{align}x\\notag\\label{s}+\\ref{s}\\\\y\\tag{T}\\end{align}See [\\ref{s}]", "x+Ty(T)See[T]"],
  ["14b", "", "\\begin{enumerate}[n=1]\\item A\\item B\\end{enumerate}", "n=1 A n=2 B"],
  ["15b", "", "\\begin{enumerate}[X]\\item A\\label{s}\\end{enumerate}See [\\ref{s}]", "X A See [??]"],
  ["16b", "\\setbeamertemplate{enumerate subitem}{\\insertenumlabel-\\insertsubenumlabel}", "\\begin{enumerate}[(a)]\\item A\\item B\\begin{enumerate}\\item C\\end{enumerate}\\end{enumerate}", "(1)-1 C"],
  ["17b", "", "\\begin{enumerate}[(a)]\\setcounter{enumi}{-1}\\item A\\label{s}\\end{enumerate}See [\\ref{s}]", "() A See []"],
  ["18", P, "\\setcounter{thm}{2147483647} " + T, "Theorem -2147483648"],
  ["b2", P, "\\setcounter{thm}{4}\\setcounter{sv}{\\value{thm}}\\thesv", "4"],
  ["b3", "", "\\begin{enumerate}\\item A\\stepcounter{enumi}\\item B\\end{enumerate}", "1. A 3. B"],
  ["b4", P + "\\newtheorem{sub}{Sub}[thm]", "\\stepcounter{thm}\\begin{sub}Y\\end{sub}", "Sub 1.1"],
  ["b5", A, "\\begin{subequations}\\begin{equation}x\\label{s}\\end{equation}\\end{subequations}[\\ref{s}]", "[1a]"],
  ["b6", P, "\\setcounter{sv}{2}\\ifnum\\value{sv}=2 OK\\else BAD\\fi", "OK"],
  // (\value wherever TeX reads a number, \the\value and \advance\value on the document's own counters)
  ["v1", V, "\\setcounter{z}{4}\\setcounter{q}{\\value{z}}\\arabic{q} \\addtocounter{q}{-\\value{z}}\\addtocounter{q}{-\\value{z}}\\arabic{q}.", "4 -4."],
  ["v2", V, "\\setcounter{z}{2}\\ifnum\\value{z}=2 Two\\else Not\\fi, \\ifnum\\value{z}>\\value{q}more\\else less\\fi, \\ifodd\\value{z}odd\\else even\\fi, \\ifcase\\value{z}a\\or b\\or c\\fi.", "Two, more, even, c."],
  ["v3", V, "\\setcounter{z}{4}\\the\\value{z}, \\number\\value{z}, \\romannumeral\\value{z}.", "4, 4, iv."],
  ["v4", V, "\\newcommand\\size[1]{\\ifnum\\value{#1}<5 small\\else big\\fi}\\setcounter{z}{4}\\size{z}, \\setcounter{z}{5}\\size{z}.", "small, big."],
  ["v5", V, "\\setcounter{z}{4}\\edef\\a{\\value{z}}\\edef\\b{\\the\\value{z}}\\setcounter{z}{5}\\setcounter{q}{\\a}\\arabic{q}, \\b.", "5, 4."],
  ["v6", V, "\\section{S}\\setcounter{z}{7}\\setcounter{q}{\\value{section}}\\setcounter{section}{\\value{z}}\\section{T}Was \\arabic{q}.", "1 S 8 T Was 1."],
  ["v7", V, "\\renewcommand\\value[1]{V#1}\\value{z}.", "Vz."],
  ["v8", V, "\\setcounter{z}{1}\\advance\\value{z} by 3 \\arabic{z}, \\multiply \\value{z} by 5 \\arabic{z}, \\divide\\value{z} by 3 \\arabic{z}.", "4, 20, 6."],
  // (\numexpr: b1 to n5 on a theorem's counter, n6 and n7 on numbers and the document's own)
  ["b1", P, "\\setcounter{thm}{\\numexpr 2+3\\relax}" + T, "Theorem 6"],
  ["n1", P, T + "\\setcounter{thm}{\\numexpr\\value{thm}+3\\relax}" + T, "Theorem 1 X Theorem 5 X"],
  ["n2", P + "\\newtheorem{lem}{Lemma}", T + T + "\\setcounter{lem}{\\numexpr 5+\\value{thm}-1\\relax}\\begin{lem}Y\\end{lem}", "Lemma 7"],
  ["n3", P + "\\newtheorem{lem}{Lemma}", T + T + "\\addtocounter{lem}{\\numexpr\\value{thm}+1\\relax}\\begin{lem}Y\\end{lem}", "Lemma 4"],
  ["n4", P, T + T + "\\setcounter{sv}{\\numexpr\\value{thm}+1\\relax}\\arabic{sv} " + T + "\\setcounter{thm}{\\value{sv}}" + T, "3 Theorem 3 X Theorem 4 X"],
  ["n5", P, T + T + "\\setcounter{thm}{\\numexpr\\arabic{thm}+1}" + T, "Theorem 4"],
  ["n6", P, "\\setcounter{sv}{7}[\\the\\numexpr\\value{sv}/2\\relax3,\\number\\numexpr-7/2\\relax,\\the\\numexpr(1+2)*3-\\numexpr4/3\\relax-1\\relax,\\the\\numexpr 2147483647*4/8\\relax,\\the\\numexpr 1+1 x]", "[43,-4,7,1073741824,2x]"],
  ["n7", P, "\\setcounter{sv}{\\numexpr 2*4-1\\relax}\\addtocounter{sv}{\\numexpr\\value{sv}+1}\\thesv.\\ifnum\\numexpr\\value{sv}-15=0 OK\\else BAD\\fi\\edef\\x{\\number\\numexpr3*3\\relax}\\x", "15.OK9"],
  // (a review's: enumitem's options in beamer, \thempfootnote, start= with nothing to resume, and an \edef's number, the
  //  one at that point)
  ["r1b", "\\usepackage{enumitem}", "\\begin{enumerate}[label=\\arabic*)]\\item A\\item B\\label{b}\\end{enumerate}See \\ref{b}", "1) A 2) B See 2)"],
  ["r2b", "\\usepackage[shortlabels]{enumitem}", "\\begin{enumerate}[(i)]\\item A\\item B\\label{b}\\end{enumerate}See \\ref{b}", "(i) A (ii) B See (ii)"],
  ["r3", "\\renewcommand{\\thempfootnote}{\\arabic{mpfootnote}}", "\\begin{minipage}{6cm}Aa\\footnote{Bb} Cc\\footnote{Dd}\\end{minipage}", "Aa1 Cc2 1 Bb 2 Dd"],
  ["r4", "", "\\begin{minipage}{6cm}\\renewcommand{\\thempfootnote}{\\fnsymbol{mpfootnote}}Aa\\footnote{Bb}\\end{minipage} \\begin{minipage}{6cm}Cc\\footnote{Dd}\\end{minipage}", "Aa∗ ∗ Bb Cca a Dd"],
  ["r5", E, "\\begin{enumerate}[start=4,resume]\\item A\\end{enumerate}\\begin{enumerate}[start=8,resume]\\item B\\end{enumerate}\\begin{enumerate}[resume,start=3]\\item C\\end{enumerate}", "4. A 5. B 3. C"],
  ["r6", E + "\\setlist[enumerate]{start=4}", "\\begin{enumerate}[resume]\\item A\\end{enumerate}\\begin{enumerate}[start=7,resume=q]\\item B\\end{enumerate}", "4. A 7. B"],
  ["r7", P, T + "\\xdef\\saved{\\thethm}" + T + T + "Recall \\saved.", "Theorem 3 X Recall 1."],
  ["r8", P, T + "\\edef\\a{\\arabic{thm}-\\Roman{thm}-\\number\\value{thm}}" + T + "\\a, \\thethm", "1-I-1, 2"],
  ["r9", A, "\\begin{equation}x\\end{equation}\\edef\\a{(\\theequation)}\\begin{equation}y\\end{equation}\\section{See \\a}\\textbf{\\a}", "See (1) (1)"],
  ["r10", "\\newtheorem{thm}{Theorem}[section]", "\\section{A}" + T + "\\xdef\\sv{\\thethm}\\section{B}{\\renewcommand{\\thethm}{\\sv a}\\begin{thm}X\\label{r}\\end{thm}}" + T + "See \\ref{r}", "Theorem 1.1a X Theorem 2.2 X See 1.1a"],
  // (#13901, #13902, #13939: a counter's format with a group or a tie in it, and one reset by a level that is skipped)
  ["x1", X("[section]", "{\\thesection}.\\Alph{ex}"), "\\section{S}\\ex{X}\\label{x}See \\ref{x}", "1.A X See 1.A"],
  ["x2", X("", "Ex~\\arabic{ex}"), "\\ex{X}\\label{x}See \\ref{x}", "Ex 1 X See Ex 1"],
  ["x3", X("[subsection]", "\\thesubsection.\\arabic{ex}"), "\\section{A}\\subsection{B}\\ex{X}\\ex{Y}\\section{D}\\ex{Z}\\label{z}See \\ref{z}", "1.1.2 Y 2 D 2.0.1 Z See 2.0.1"],
  // (#13903, #16841, right before this too: a heading without a number steps nothing)
  ["x4", X("[section]", "\\thesection.\\arabic{ex}"), "\\setcounter{secnumdepth}{0}\\section{Intro}\\setcounter{secnumdepth}{3}\\section{S}\\ex{X}\\label{x}See \\ref{x}", "1.1 X See 1.1"],
  ["x5", "", "\\setcounter{secnumdepth}{0}\\section{X}[\\number\\csname c@section\\endcsname]", "X [0]"],
  // (values TeX reads as numbers, of counters the renderer numbers: \ifnum, \advance, \numexpr after theorems, displays,
  //  floats and items; and formats, references and lists that name other counters)
  ["r1", "\\newtheorem{thm}{Theorem}\\newcounter{n}[thm]\\newcounter{m}", "\\begin{thm}\\setcounter{n}{4}\\ifnum\\value{n}=4 YES\\else NO\\fi\\end{thm}", "Theorem 1 YES"],
  ["r1bn", "\\newtheorem{thm}{Theorem}\\newcounter{n}[thm]\\newcounter{m}", "\\begin{thm}\\setcounter{n}{4}\\ifnum\\arabic{n}=4 YES\\else NO\\fi\\end{thm}", "Theorem 1 YES"],
  ["r2", "\\newtheorem{thm}{Theorem}\\newcounter{n}[thm]\\newcounter{m}", "\\begin{thm}\\setcounter{n}{4}\\advance\\value{n} by 2 N\\then.\\end{thm}", "Theorem 1 N6."],
  ["r3", "\\newtheorem{thm}{Theorem}\\newcounter{n}[thm]\\newcounter{m}", "\\begin{thm}\\setcounter{n}{4}\\setcounter{m}{\\numexpr2*\\arabic{n}\\relax}M\\them.\\end{thm}", "Theorem 1 M8."],
  ["r4", "\\newcounter{n}[equation]\\newcounter{m}[n]", "\\setcounter{m}{4}\\ifnum\\arabic{m}=4 YES\\else NO\\fi", "YES"],
  ["r5", "\\newcounter{n}", "\\begin{equation}x\\end{equation}\\setcounter{n}{\\numexpr2*\\value{equation}+3\\relax}N\\then.", "x (1) N5."],
  ["r6", "", "\\setcounter{equation}{4}\\setcounter{equation}{\\numexpr\\value{equation}+\\value{equation}\\relax}\\begin{equation}x\\end{equation}", "x (9)"],
  ["r7", "", "\\setcounter{equation}{4}\\addtocounter{equation}{-\\value{equation}}\\begin{equation}x\\end{equation}", "x (1)"],
  ["r8", "\\newtheorem{thm}{Theorem}", "\\begin{thm}A\\end{thm}\\setcounter{thm}{\\numexpr2*\\value{thm}\\relax}\\begin{thm}B\\end{thm}", "Theorem 1 A Theorem 3 B"],
  ["r9", "\\newcounter{n}", "\\setcounter{equation}{4}\\setcounter{n}{\\value{equation}}\\ifnum\\value{n}=4 YES\\else NO\\fi", "YES"],
  ["r10", "\\newcounter{n}", "\\begin{equation}x\\end{equation}\\edef\\saved{\\theequation}\\setcounter{n}{\\saved}N\\then.", "x (1) N1."],
  ["r10bn", "\\newcounter{n}", "\\begin{equation}x\\end{equation}\\edef\\saved{\\the\\value{equation}}\\setcounter{n}{\\saved}N\\then.", "x (1) N1."],
  ["r11", "\\newcounter{n}", "\\setcounter{equation}{4}\\edef\\saved{\\value{equation}}\\setcounter{equation}{6}\\setcounter{n}{\\saved}N\\then.", "N6."],
  ["r12", "\\newcounter{n}\\renewcommand\\theequation{\\then.\\arabic{equation}}", "\\advance\\value{n} by 3 N\\then. \\begin{equation}x\\end{equation}", "N3. x (3.1)"],
  ["r13", "\\newcounter{n}\\newtheorem{thm}[n]{Theorem}", "\\begin{thm}x\\end{thm}[\\then]\\addtocounter{n}{1}\\begin{thm}y\\end{thm}", "Theorem 1 x [1] Theorem 3 y"],
  ["r14", "\\newcommand{\\pre}{A}\\renewcommand{\\thesection}{\\pre\\arabic{section}}", "\\section{S}\\renewcommand{\\pre}{B}\\section{T}\\label{x}[\\thesection][\\ref{x}]", "A1 S B2 T [B2][B2]"],
  ["r15", "\\makeatletter\\def\\p@section{S}\\makeatother", "\\section{A}\\label{a}\\refstepcounter{section}\\label{b}[\\ref{a}][\\ref{b}]", "1 A [S1][S2]"],
  ["r16", "\\newcounter{n}[footnote]", "\\setcounter{n}{7}X\\footnote{A}N\\then.", "X 1 N0."],
  ["r17", "\\usepackage{amsmath}\\newcounter{n}[equation]", "\\setcounter{n}{5}\\begin{align}x&=y\\notag\\end{align}N\\then.", "N5."],
  ["r18", "\\usepackage{amsmath}\\newcounter{n}\\renewcommand\\theequation{\\then.\\arabic{equation}}", "\\setcounter{n}{4}\\begin{subequations}\\stepcounter{n}[\\theparentequation]\\begin{equation}x\\end{equation}[\\theequation]\\end{subequations}", "[4.1] x (4.1a) [4.1a]"],
  ["r19", "\\usepackage{longtable}", "\\section{A}\\setcounter{table}{4}\\begin{longtable}{l}\\label{t}X\\end{longtable}[\\ref{t}][\\thetable]", "1 A X [5][5]"],
  ["r20", "\\usepackage{enumitem}\\newcounter{n}", "\\setcounter{n}{4}\\begin{enumerate}[start=\\value{n}]\\item A\\end{enumerate}", "4. A"],
  ["r21", "\\usepackage{enumitem}\\setlist[enumerate]{label=Q\\arabic*}\\setlist*[enumerate]{start=3}", "\\begin{enumerate}\\item X\\end{enumerate}", "Q3 X"],
  ["r22", "\\usepackage{enumitem}", "\\begin{enumerate}[label=\\arabic*.,series=x]\\item A\\end{enumerate}\\begin{enumerate}[label=\\Alph*]\\item B\\item C\\end{enumerate}\\begin{enumerate}[resume*=x]\\item D\\end{enumerate}\\begin{enumerate}[resume*]\\item E\\end{enumerate}", "1. A A B B C 2. D 3. E"],
  ["r23", "\\usepackage{enumitem}\\newcounter{n}\\setlist[enumerate]{label=\\then.\\arabic*}", "\\setcounter{n}{4}\\begin{enumerate}\\item A\\end{enumerate}", "4.1 A"],
  ["r24", "\\usepackage{enumitem}", "\\begin{enumerate}[label=(\\alph*)]\\item A\\edef\\save{\\theenumi}\\item B[\\save][\\theenumi]\\end{enumerate}", "(a) A (b) B[(a)][(b)]"],
  ["r25", "", "\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\refstepcounter{enumi}\\label{x}\\end{enumerate}\\end{enumerate}[\\ref{x}]", "1. A (a) B [2]"],
  ["r26", "\\counterwithin*{enumi}{section}", "\\begin{enumerate}\\item A\\stepcounter{section}\\item B\\end{enumerate}", "1. A 1. B"],
  ["r27", "\\newcounter{n}[enumi]\\renewcommand\\labelenumi{\\arabic{n}.\\arabic{enumi}}", "\\begin{enumerate}\\item A\\stepcounter{n}\\item B\\end{enumerate}", "0.1 A 0.2 B"],
  ["r28", "\\usepackage{enumitem}\\newlist{hyp}{enumerate}{1}\\setlist[hyp]{label=\\arabic*.}\\newcounter{n}", "\\begin{hyp}\\item A\\item B\\end{hyp}\\setcounter{n}{\\value{hypi}}N\\then.", "1. A 2. B N2."],
  ["r29", "\\usepackage{enumitem}\\newlist{hyp}{enumerate}{1}\\setlist[hyp]{label=\\arabic*.}\\newcounter{n}[hypi]", "\\begin{hyp}\\item A\\stepcounter{n}\\item B[\\then]\\end{hyp}", "1. A 2. B[0]"],
  ["r30", "\\renewcommand\\labelenumi{\\textbf{Q\\arabic{enumi}}}", "\\begin{enumerate}\\item A\\end{enumerate}", "Q1 A"],
  ["r31", "\\usepackage{enumerate}", "\\begin{enumerate}[X]\\item A\\label{x}\\end{enumerate}[\\ref{x}]", "X A [?]"],
  ["r32b", "", "\\begin{enumerate}[(i)]\\item A\\label{a}[\\theenumi][\\ref{a}]\\end{enumerate}", "(i) A[i][i]"],
  ["r33b", "\\renewcommand\\theenumi{\\Roman{enumi}}\\setbeamertemplate{enumerate item}{\\theenumi)}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}", "1) A 2) B"],
  ["v-tr", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{align}x\\\\y\\\\\\end{align}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi ", "three"],
  ["v-eqan", "\\newcounter{n}", "\\begin{eqnarray}x&=&y\\\\z&=&w\\nonumber\\\\u&=&v\\end{eqnarray}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "two x (3)"],
  ["v-ga", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{gather}x\\\\y\\notag\\\\z\\end{gather}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "two x (3)"],
  ["v-mu", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{multline}x\\\\y\\end{multline}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "one x (2)"],
  ["v-tag", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{equation}x\\tag{Q}\\end{equation}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "other x (1)"],
  ["v-altag", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{align}x\\tag{Q}\\\\y\\end{align}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "one x (2)"],
  ["v-sub-n", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{subequations}\\begin{align}x\\\\y\\end{align}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\end{subequations}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "one x (2)"],
  ["v-aligned", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{align}\\begin{aligned}x\\\\y\\end{aligned}\\\\z\\end{align}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "two x (3)"],
  ["v-star", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{align*}x\\\\y\\end{align*}\\setcounter{n}{\\value{equation}}\\ifnum\\value{equation}=1 one\\else\\ifnum\\value{equation}=2 two\\else\\ifnum\\value{equation}=3 three\\else other\\fi\\fi\\fi \\begin{equation}x\\end{equation}", "other x (1)"],
  ["v-adv", "\\newcounter{n}", "\\setcounter{n}{4}{\\advance\\value{n} by 3 [\\then]}[\\then]", "[7][4]"],
  ["v-adv2", "\\newcounter{n}\\renewcommand\\theequation{\\then.\\arabic{equation}}", "\\setcounter{n}{4}{\\advance\\value{n} by 3 [\\theequation]}[\\theequation]\\ifnum\\value{n}=4 four\\else no\\fi", "[7.0][4.0]four"],
  ["v-adv3", "", "\\setcounter{equation}{4}{\\advance\\value{equation} by 3 [\\theequation]}[\\theequation]", "[7][4]"],
  ["v-mul", "", "\\setcounter{equation}{4}\\multiply\\value{equation} by 3 [\\theequation]", "[12]"],
  ["v-b1-b", "\\renewcommand\\theenumi{\\Roman{enumi}}", "\\begin{frame}\\begin{enumerate}\\item A\\item B\\label{x}\\end{enumerate}[\\ref{x}]\\end{frame}", "1. A 2. B [2]"],
  ["v-b5-b", "", "\\begin{frame}\\begin{enumerate}[(i)]\\item A\\begin{enumerate}[a)]\\item B\\label{a}[\\theenumii][\\theenumi][\\ref{a}]\\end{enumerate}\\end{enumerate}\\end{frame}", "(i) A a) B[a][i][a]"],
  ["v-enX", "\\usepackage{enumerate}", "\\begin{enumerate}\\item A\\begin{enumerate}[X]\\item B\\label{x}\\end{enumerate}\\end{enumerate}[\\ref{x}]", "1. A X B [1?]"],
  ["v-it", "\\newcounter{n}\\newcounter{m}[enumi]", "\\begin{enumerate}\\setcounter{m}{3}\\item A\\ifnum\\value{enumi}=1 one\\fi\\begin{itemize}\\item z\\item[q] y\\end{itemize}\\item[Q] r\\ifnum\\value{enumi}=1 one\\fi\\item B\\ifnum\\value{enumi}=2 two\\fi\\ifnum\\value{m}=0 zero\\fi\\end{enumerate}\\ifnum\\value{enumi}=2 two\\fi", "1. Aone \u2022 z q y Q rone 2. Btwozero two"],
  // (a third review: a label by a macro of the document's own, \setlist*, start= in \setlist, a row without a number whose number prints as nothing)
  ["t-k1", "\\usepackage{enumitem}\\newcommand{\\theproblem}{P\\thesection}", "\\section{Exercises}\\begin{enumerate}[label=\\theproblem.\\alph*]\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "1 Exercises P1.a A See P1.a."],
  ["t-k2", "\\usepackage{enumitem}\\setlist[enumerate]{ref=\\arabic*}\\setlist*[enumerate]{label=(\\alph*)}", "\\begin{enumerate}\\item A\\label{x}\\item B\\label{y}\\end{enumerate}See \\ref{x} and \\ref{y}.", "(a) A (b) B See 1 and 2."],
  ["t-k3", "\\usepackage{enumitem}\\newcounter{first}\\setlist[enumerate]{label=Q\\arabic*}\\setlist*[enumerate]{start=\\value{first}}", "\\setcounter{first}{4}\\begin{enumerate}\\item A\\end{enumerate}", "Q4 A"],
  ["t-k4", "\\usepackage{amsmath}", "{\\renewcommand{\\theequation}{}\\begin{align}x&=y\\\\ z&=w\\notag\\end{align}}\\begin{equation}x\\end{equation}", "(2)"],
  ["t-k5", "\\usepackage{amsmath}", "{\\renewcommand{\\theequation}{}\\begin{gather}x\\\\ z\\notag\\\\w\\end{gather}\\begin{eqnarray}a\\nonumber\\\\b\\end{eqnarray}}\\begin{equation}x\\end{equation}", "(4)"],
  ["t-k6", "\\usepackage{enumitem}\\newcommand{\\theproblem}{P\\thesection}\\setlist[enumerate]{label=\\theproblem.\\alph*}", "\\section{E}\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "1 E P1.a A See P1.a."],
  ["t-k8", "\\usepackage{enumitem}\\setlist*[enumerate]{label=(\\alph*)}\\setlist*[enumerate]{ref=\\roman*}", "\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}. \\begin{enumerate}[label=\\Alph*]\\item A\\label{y}\\end{enumerate}See \\ref{y}.", "(a) A See i. A A See A."],
  ["t-k9", "\\usepackage{enumitem}\\setlist[enumerate]{label=Q\\arabic*}\\setlist*[enumerate,1]{start=3}\\setlist*[enumerate,1]{label=R\\arabic*}", "\\begin{enumerate}\\item A\\end{enumerate}\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}", "R3 A R3 A Q1 B"],
  ["t-k10", "\\usepackage{enumitem}\\newcounter{first}\\setlist[enumerate]{label=Q\\arabic*,start=\\value{first}}", "\\setcounter{first}{4}\\begin{enumerate}\\item A\\end{enumerate}", "Q4 A"],
  ["t-k11", "\\usepackage{enumitem}\\newcounter{first}\\setlist[enumerate]{label=Q\\arabic*}\\setlist*[enumerate]{start=\\numexpr\\value{first}+2\\relax}", "\\setcounter{first}{4}\\begin{enumerate}\\item A \\ifnum\\value{enumi}=6 YES\\else NO\\fi\\end{enumerate}", "Q6 A YES"],
  ["t-k12", "\\usepackage{enumitem}\\setlist[enumerate]{label=Q\\arabic*,ref=q\\arabic*}\\setlist*[enumerate]{label=(\\alph*),ref=z\\alph*}", "\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "(a) A See za."],
  ["t-k13", "\\usepackage{enumitem}\\newcommand{\\theproblem}{P\\thesection}", "\\section{E}\\begin{enumerate}[label=\\theproblem.\\alph*,ref=\\theproblem-\\alph*]\\item A\\label{x}\\end{enumerate}\\renewcommand\\theproblem{Z}See \\ref{x}.", "1 E P1.a A See P1-a."],
  ["t-k14", "\\usepackage{enumitem}\\newtheorem{thm}{Theorem}\\renewcommand\\thethm{T\\arabic{thm}}", "\\begin{thm}\\begin{enumerate}[label=\\thethm.\\alph*]\\item A\\label{x}\\end{enumerate}\\end{thm}\\begin{thm}a\\end{thm}See \\ref{x}.", "Theorem T1 T1.a A Theorem T2 a See T1.a."],
  ["t-k16", "\\newtheorem{thm}{Theorem}\\newcounter{n}[thm]", "\\setcounter{n}{5}\\begin{thm}a\\end{thm}\\ifnum\\value{n}=0 Y\\else N\\fi", "Theorem 1 a Y"],
  ["t-k17", "\\usepackage{enumitem}\\newcommand\\theorempart{TP}", "\\begin{enumerate}[label=\\theorempart\\ \\arabic*]\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "TP 1 A See TP 1."],
  ["t-m2", "\\usepackage{enumitem}\\setlist[enumerate]{ref=q\\arabic*}", "\\begin{enumerate}[label=Z\\arabic*]\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "Z1 A See Z1."],
  ["t-m3", "\\usepackage{enumitem}\\setlist[enumerate]{ref=q\\arabic*}\\setlist[enumerate,1]{label=Z\\arabic*}", "\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "Z1 A See Z1."],
  ["t-m5", "\\usepackage{enumitem}\\setlist[enumerate]{ref=q\\arabic*}\\setlist*[enumerate,1]{label=Z\\arabic*}", "\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "Z1 A See Z1."],
  ["t-m7", "\\usepackage{enumitem}\\setlist[enumerate,1]{ref=q\\arabic*}\\setlist*[enumerate,1]{label=Z\\arabic*}", "\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}.", "Z1 A See q1."],
  ["t-m8", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate,1]{start=\\value{f}}\\setlist[enumerate,2]{start=7}", "\\setcounter{f}{3}\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}\\setcounter{f}{8}\\begin{enumerate}\\item A\\end{enumerate}\\begin{enumerate}[start=2]\\item A\\end{enumerate}\\begin{enumerate}[label=(\\arabic*)]\\item A\\end{enumerate}", "3. A (g) B 8. A 2. A (8) A"],
  ["t-m9", "\\usepackage{enumitem}\\newcounter{f}\\newlist{hyp}{enumerate}{2}\\setlist[hyp]{label=H\\arabic*,start=\\value{f}}", "\\setcounter{f}{3}\\begin{hyp}\\item A\\end{hyp}\\begin{enumerate}\\item A\\end{enumerate}", "H3 A 1. A"],
  ["t-m11", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate]{start=\\value{f}}{\\setlist[enumerate]{start=9}}", "\\setcounter{f}{3}{\\setlist[enumerate]{start=5}\\begin{enumerate}\\item A\\end{enumerate}}\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}[resume]\\item C\\end{enumerate}", "5. A 3. A 4. B 5. C"],
  ["t-m12", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate]{start=\\value{f}}\\setlist*[enumerate]{label=(\\alph*)}", "\\setcounter{f}{3}\\begin{enumerate}\\item A\\end{enumerate}", "(c) A"],
  ["t-m13", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate]{start=\\value{f}}\\setlist[enumerate]{label=(\\alph*)}", "\\setcounter{f}{3}\\begin{enumerate}\\item A\\end{enumerate}", "(a) A"],
  ["t-m14", "\\usepackage{enumitem}\\newcounter{f}\\newcommand\\st{\\value{f}}\\setlist[enumerate]{start=\\st}", "\\setcounter{f}{3}\\begin{enumerate}\\item A\\end{enumerate}", "3. A"],
  ["t-m15", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate,1]{start=\\value{f}}\\setlist[enumerate]{start=2}", "\\setcounter{f}{3}\\begin{enumerate}\\item A\\end{enumerate}", "3. A"],
  ["t-m16", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate]{label=\\arabic*),start=\\value{f}}", "\\setcounter{f}{3}\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}", "3) A 3) B"],
  ["t-m17", "\\usepackage{enumitem}\\setlist[enumerate]{start=4}", "\\begin{enumerate}\\item A \\ifnum\\value{enumi}=4 YES\\else NO\\fi\\end{enumerate}", "4. A YES"],
  ["t-h1", "\\usepackage{enumitem}\\newcommand\\pre{P\\thesection}\\setlist[enumerate]{label=\\pre.\\alph*}", "\\section{E}\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}. \\section{F}\\begin{enumerate}\\item A\\end{enumerate}", "1 E P1.a A See P1.a. 2 F P2.a A"],
  ["t-h2", "\\usepackage{enumitem}\\newcommand\\lbl{\\textbf{Q\\arabic*}}\\setlist[enumerate,1]{label=\\lbl}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}", "Q1 A (a) B"],
  ["t-h3", "\\usepackage{enumitem}\\newcommand\\lbl{(\\theenumi.\\arabic*)}\\setlist[enumerate,2]{label=\\lbl}", "\\begin{enumerate}\\item A\\item B\\begin{enumerate}\\item C\\label{x}\\end{enumerate}\\end{enumerate}See \\ref{x}.", "1. A 2. B (2.1) C See (2.1)."],
  ["t-h4", "\\usepackage{enumitem}\\setlist[enumerate]{resume}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item C\\end{enumerate}\\begin{enumerate}[start=7]\\item D\\end{enumerate}", "1. A 2. B 3. C 7. D"],
  ["t-h6", "\\usepackage{enumitem}\\newcounter{f}\\setlist[enumerate]{start=\\value{f},label=\\Alph*.,nosep}", "\\setcounter{f}{2}\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}[resume]\\item C\\end{enumerate}\\begin{enumerate}[resume*]\\item D\\end{enumerate}\\begin{enumerate}[label=(\\roman*)]\\item E\\end{enumerate}", "B. A C. B D. C E. D (ii) E"],
  ["t-h7", "\\usepackage[shortlabels]{enumitem}\\newcounter{f}\\setlist[enumerate]{start=\\value{f}}", "\\setcounter{f}{2}\\begin{enumerate}[(a)]\\item A\\end{enumerate}\\begin{enumerate}[(i),nosep]\\item B\\end{enumerate}", "(b) A (ii) B"],
  ["v-num", "\\newcommand\\pre{A}\\renewcommand\\thesection{\\pre\\arabic{section}}", "\\section{S}{\\renewcommand\\pre{B}\\section{T}}\\section{U}", "A1 S B2 T A3 U"],
  ["v-th2", "\\newtheorem{thm}{Theorem}[section]\\newtheorem{lem}[thm]{Lemma}\\newtheorem{e}[equation]{E}", "\\section{A}\\begin{thm}a\\end{thm}\\begin{lem}b\\end{lem}\\ifnum\\value{thm}=2 two\\fi\\section{B}\\ifnum\\value{thm}=0 zero\\fi\\begin{e}x\\end{e}\\ifnum\\value{equation}=1 one\\fi", "1 A Theorem 1.1 a Lemma 1.2 b two 2 B zero E1 x one"],
  ["v-lt", "\\usepackage{longtable}", "\\begin{longtable}{l}\\caption{Q}\\\\a\\end{longtable}\\ifnum\\value{table}=1 one\\fi", "Table 1: Q a one"],
  ["v-cap", "\\usepackage{caption}", "\\captionof{figure}{A}\\captionof{table}{B}\\captionof{figure}{B}\\ifnum\\value{figure}=2 two\\fi\\ifnum\\value{table}=1 one\\fi\\begin{figure}\\ContinuedFloat\\caption{c}\\end{figure}\\ifnum\\value{figure}=2 two\\fi", "two one"],
  ["v-fn", "\\newcounter{n}", "a\\footnote{b}\\footnote[7]{c}\\footnotemark\\ifnum\\value{footnote}=2 two\\fi\\addtocounter{footnote}{3}\\ifnum\\value{footnote}=5 five\\fi", "two five"],
  ["v-lbl2", "\\usepackage{enumitem}\\newcounter{n}", "\\setcounter{n}{4}\\begin{enumerate}[label=\\then.\\arabic*]\\item A\\item B\\label{x}\\end{enumerate}[\\ref{x}]\\begin{enumerate}[label=\\arabic{n}-\\arabic*,start=\\numexpr\\value{n}+1\\relax]\\item A\\end{enumerate}", "4.1 A 4.2 B [4.2] 4-5 A"],
  ["v-sl2", "\\usepackage{enumitem}\\setlist*{label=(\\alph*)}\\setlist*[1]{start=2}", "\\begin{enumerate}\\item A\\end{enumerate}", "(b) A"],
  ["v-ppe", "\\makeatletter\\def\\p@equation{E}\\def\\p@figure{F}\\makeatother", "\\begin{equation}x\\label{a}\\end{equation}\\begin{figure}\\caption{q}\\label{b}\\end{figure}[\\ref{a}][\\ref{b}]", "[E1][F1]"],
  ["v-ppt", "\\newtheorem{thm}{Theorem}\\makeatletter\\def\\p@thm{T}\\makeatother\\newcounter{n}\\makeatletter\\def\\p@n{N}\\makeatother", "\\begin{thm}x\\label{a}\\end{thm}\\refstepcounter{n}\\label{b}[\\ref{a}][\\ref{b}]", "Theorem 1 x [T1][N1]"],
  ["v-lbb-n", "\\renewcommand\\labelenumi{\\textit{\\theenumi}$\\cdot$}", "\\begin{enumerate}\\item A\\end{enumerate}", "1"],
  ["v-meas", "\\usepackage{amsmath}\\newcounter{n}", "\\begin{subequations}\\advance\\value{n} by 5 \\begin{align}x\\end{align}\\end{subequations}[\\then]", "[5]"],
  // (start= and resume: the later one has the last word, and resume goes on only from a list at the same depth)
  ["u-t6-1", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{start=\\value{q},resume}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 5. A 6. B"],
  ["u-t6-2", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\begin{enumerate}[start=3,resume]\\item A\\item B\\end{enumerate}\\end{enumerate}", "1. A 2. B 1. A (c) A (d) B"],
  ["u-t6-3", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\begin{enumerate}[start=\\value{q},resume]\\item A\\item B\\end{enumerate}\\end{enumerate}", "1. A 2. B 1. A (c) A (d) B"],
  ["u-t6-4", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{resume,start=\\value{q}}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 3. A 4. B"],
  ["u-t6-5", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist{start=\\value{q}}\\setlist[enumerate]{resume}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 5. A 6. B"],
  ["u-t6-6", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist{resume}\\setlist[enumerate]{start=\\value{q}}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 3. A 4. B"],
  ["u-t6-7", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{start=\\value{q}}\\setlist*[enumerate]{resume}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 5. A 6. B"],
  ["u-t6-8", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{resume}\\setlist*[enumerate]{start=\\value{q}}", "\\begin{enumerate}\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 3. A 4. B"],
  ["u-t6-9", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{start=\\value{q},resume}", "\\begin{enumerate}[resume*]\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\item B\\end{enumerate}", "3. A 4. B 5. A 6. B"],
  ["u-t6-10", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate,2]{start=\\value{q},resume}", "\\begin{enumerate}[start=5]\\item A\\item B\\end{enumerate}\\begin{enumerate}\\item A\\begin{enumerate}[resume*]\\item A\\item B\\end{enumerate}\\end{enumerate}", "5. A 6. B 1. A (e) A (f) B"],
  ["u-t6-11", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate,2]{start=\\value{q},resume}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item A\\item B\\end{enumerate}\\end{enumerate}\\begin{enumerate}\\item A\\begin{enumerate}[resume]\\item A\\item B\\end{enumerate}\\end{enumerate}", "1. A (c) A (d) B 1. A (c) A (d) B"],
  ["u-a1", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{resume,start=\\value{q}}", "\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}", "3. Y 3. Y"],
  ["u-a2", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{resume}\\setlist*[enumerate]{start=\\value{q}}", "\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}", "3. Y 3. Y"],
  // (a \setlist without resume after one with it; a list from 1 again; a suppressed equation whose number prints nothing)
  ["u-f1", "\\usepackage{enumitem}\\setlist[enumerate]{start=1,resume}\\setlist[enumerate]{nosep}", "\\begin{enumerate}\\item \\ifnum\\value{enumi}=1 Y\\else N\\fi\\end{enumerate}", "1. Y"],
  ["u-f2", "\\usepackage{enumitem}\\setlist[enumerate,2]{start=4}", "\\begin{enumerate}\\item \\ifnum\\value{enumi}=1 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}\\item \\ifnum\\value{enumi}=1 Y\\else N\\fi\\end{enumerate}", "1. Y 1. Y"],
  ["u-f3", "\\usepackage{amsmath}", "{\\renewcommand{\\theequation}{}\\begin{equation}a\\notag\\end{equation}}\\begin{equation}b\\end{equation}", "a b (1)"],
  // (the values of start= worked out anew where the list begins, a resumed list's number known to a test, resume* and series)
  ["u-rh1", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\newcommand{\\firstnum}{3}\\setlist[enumerate]{start=\\firstnum,resume}", "\\renewcommand{\\firstnum}{7}\\begin{enumerate}\\item A\\end{enumerate}", "7. A"],
  ["u-rh2", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate,1]{start=\\value{q}}", "\\begin{enumerate}\\item A\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}", "3. A 3. X (a) A"],
  ["u-rh4", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[start=\\value{q}]\\item A\\end{enumerate}\\setcounter{q}{7}\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}", "3. A 1. X (g) A"],
  ["u-rh5", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate,2]{start=5}", "\\begin{enumerate}[start=4,resume]\\item A\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}", "4. A 1. X (d) A"],
  ["u-rh6", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[resume,start=3]\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}", "3. Y"],
  ["u-rh7", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate,2]{start=\\value{enumi},resume}", "\\begin{enumerate}[start=3,resume]\\item X\\begin{enumerate}\\item A\\end{enumerate}\\end{enumerate}", "3. X (c) A"],
  ["u-rh8", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{start=+3,resume}", "\\begin{enumerate}\\item A\\end{enumerate}\\begin{enumerate}\\item A\\end{enumerate}", "3. A 4. A"],
  ["u-rh9", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[start=+3]\\item A\\end{enumerate}\\begin{enumerate}[start=+4,resume]\\item A\\end{enumerate}", "3. A 4. A"],
  ["u-rs1", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[resume,start=3]\\item A\\end{enumerate}T\\ifnum\\value{enumi}=3 Y\\else N\\fi\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=4 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}[resume]\\item[z] A\\end{enumerate}\\arabic{enumi}", "3. A TY 4. Y z A 0"],
  ["u-rs2", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}\\item a\\item b\\end{enumerate}\\begin{enumerate}[resume]\\item[z] A\\end{enumerate}T\\arabic{enumi} \\ifnum\\value{enumi}=2 Y\\else N\\fi\\ifnum\\value{enumi}=3 Y\\else N\\fi", "1. a 2. b z A T0 NN"],
  ["u-rs3", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}\\item a\\item b\\end{enumerate}\\begin{enumerate}[start=5]\\item[z] A\\end{enumerate}T\\arabic{enumi} \\ifnum\\value{enumi}=5 Y\\else N\\fi\\ifnum\\value{enumi}=4 Y\\else N\\fi", "1. a 2. b z A T5 YN"],
  ["u-rs4", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[resume]\\item[z] A\\end{enumerate}T\\arabic{enumi} \\ifnum\\value{enumi}=0 Y\\else N\\fi\\ifnum\\value{enumi}=1 Y\\else N\\fi", "z A T0 YN"],
  ["u-rs5", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[series=s,start=\\value{q}]\\item A\\end{enumerate}\\begin{enumerate}\\item A\\end{enumerate}\\setcounter{q}{8}\\begin{enumerate}[resume*=s]\\item A\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume*=s]\\item A\\end{enumerate}\\end{enumerate}\\begin{enumerate}[resume=s]\\item A\\end{enumerate}", "3. A 1. A 4. A 1. X (h) A 1. A"],
  ["u-rs6", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[start=\\value{q},label=\\Roman*]\\item A\\end{enumerate}\\setcounter{q}{8}\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}", "III A IV A 1. X VIII A 1. X (a) A"],
  ["u-rs7", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "{\\begin{enumerate}[start=\\value{q}]\\item A\\end{enumerate}}\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\begin{enumerate}[start=6]\\item A\\end{enumerate}{\\begin{enumerate}[resume]\\item A\\end{enumerate}\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=8 Y\\else N\\fi\\end{enumerate}}\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=7 Y\\else N\\fi\\end{enumerate}", "3. A 1. A 6. A 7. A 8. Y 7. Y"],
  ["u-rs8", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\newlist{h}{enumerate}{2}\\setlist[h]{label=\\arabic*,start=\\value{q}}", "\\begin{h}\\item a\\end{h}\\begin{h}[resume]\\item \\ifnum\\value{hi}=4 Y\\else N\\fi\\end{h}\\begin{enumerate}\\item\\begin{h}[resume*]\\item c\\end{h}\\end{enumerate}", "3 a 4 Y 1. 5 c"],
  ["u-rs9", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{resume}", "\\begin{enumerate}\\item a\\item b\\end{enumerate}\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}\\item A\\end{enumerate}\\end{enumerate}\\begin{enumerate}[start=7]\\item \\ifnum\\value{enumi}=7 Y\\else N\\fi\\end{enumerate}", "1. a 2. b 3. Y 4. X (a) A 7. Y"],
  ["u-rs10", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{resume=s}", "\\begin{enumerate}\\item a\\item b\\end{enumerate}\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}", "1. a 2. b 3. Y"],
  ["u-rs11", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[start=2]\\item A\\end{enumerate}\\setcounter{enumi}{9}\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\ifnum\\value{enumi}=10 Y\\else N\\fi\\end{enumerate}", "2. A 3. YN"],
  ["u-rs12", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}\\item a\\setcounter{enumi}{9}\\end{enumerate}\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=2 Y\\else N\\fi\\ifnum\\value{enumi}=10 Y\\else N\\fi\\end{enumerate}", "1. a 10. NY"],
  ["u-rs13", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{start=\\value{q}}", "\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}[resume]\\item \\ifnum\\value{enumi}=4 Y\\else N\\fi\\end{enumerate}\\begin{enumerate}\\item \\ifnum\\value{enumi}=3 Y\\else N\\fi\\end{enumerate}", "3. Y 4. Y 3. Y"],
  ["u-rs14", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}\\setlist[enumerate]{start=\\value{q},resume}", "\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[start=2]\\item A\\end{enumerate}\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume]\\item A\\end{enumerate}\\end{enumerate}", "3. X (c) A 4. X (b) A 5. X (c) A"],
  ["u-rs16", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[start=\\value{q},resume*]\\item A\\end{enumerate}\\setcounter{q}{8}\\begin{enumerate}[resume*,start=\\value{q}]\\item A\\end{enumerate}\\begin{enumerate}[start=\\value{q},resume*]\\item A\\end{enumerate}", "3. A 8. A 8. A"],
  ["u-rs18", "\\usepackage{enumitem}\\newcounter{q}\\setcounter{q}{3}", "\\begin{enumerate}[start=\\value{q}]\\item a\\begin{enumerate}\\item b\\end{enumerate}\\end{enumerate}\\setcounter{q}{6}\\begin{enumerate}\\item X\\begin{enumerate}[resume*]\\item A\\end{enumerate}\\end{enumerate}", "3. a (a) b 1. X (f) A"],
];

// (whole documents: theorems that share a counter, beamer's theorems by section, \counterwithout, subequations, \newlist's
//  own counters, a longtable without a caption, the page's number after \pagenumbering: unknown here, #)
const DOCS = [
  ["thmshare", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newtheorem{thm}{Theorem}\\newtheorem{lem}[thm]{Lemma}\\renewcommand{\\thelem}{L\\arabic{lem}}\\begin{document}\\begin{thm}a\\end{thm}\\begin{lem}b\\end{lem}\\end{document}", "Theorem 1. a Lemma 2. b"],
  ["thmeq", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newtheorem{x}[equation]{Xx}\\renewcommand{\\thex}{Q\\arabic{x}}\\numberwithin{equation}{section}\\begin{document}\\section{S}\\begin{x}a\\end{x}\\end{document}", "Xx 1.1. a"],
  ["bnw", "\\documentclass{beamer}\\numberwithin{theorem}{section}\\setbeamertemplate{theorems}[numbered]\\begin{document}\\section{A}\\begin{frame}\\begin{theorem}a\\end{theorem}\\begin{theorem}b\\end{theorem}\\end{frame}\\section{B}\\begin{frame}\\begin{theorem}c\\end{theorem}\\end{frame}\\end{document}", "Theorem 1.1 a Theorem 1.2 b 2 B Theorem 2.1 c"],
  ["bprop", "\\documentclass{beamer}\\newtheorem{prop}[theorem]{Prop}\\setbeamertemplate{theorems}[numbered]\\begin{document}\\section{A}\\begin{frame}\\begin{theorem}a\\end{theorem}\\begin{theorem}b\\end{theorem}\\end{frame}\\section{B}\\begin{frame}\\begin{theorem}c\\end{theorem}\\begin{prop}d\\end{prop}\\end{frame}\\end{document}", "Theorem 3 c Prop 4 d"],
  ["bcw", "\\documentclass{beamer}\\counterwithin{theorem}{section}\\setbeamertemplate{theorems}[numbered]\\begin{document}\\section{A}\\begin{frame}\\begin{theorem}a\\end{theorem}\\begin{theorem}b\\end{theorem}\\end{frame}\\section{B}\\begin{frame}\\begin{theorem}c\\end{theorem}\\end{frame}\\end{document}", "Theorem 1.2 b 2 B Theorem 2.1 c"],
  ["batr", "\\documentclass{beamer}\\makeatletter\\@addtoreset{theorem}{section}\\makeatother\\setbeamertemplate{theorems}[numbered]\\begin{document}\\section{A}\\begin{frame}\\begin{theorem}a\\end{theorem}\\begin{theorem}b\\end{theorem}\\end{frame}\\section{B}\\begin{frame}\\begin{theorem}c\\end{theorem}\\end{frame}\\end{document}", "Theorem 2 b 2 B Theorem 1 c"],
  ["bcount", "\\documentclass[envcountsect]{beamer}\\setbeamertemplate{theorems}[numbered]\\begin{document}\\section{A}\\begin{frame}\\begin{theorem}a\\end{theorem}\\begin{theorem}b\\end{theorem}\\end{frame}\\section{B}\\begin{frame}\\begin{theorem}c\\end{theorem}\\end{frame}\\end{document}", "Theorem 1.2 b 2 B Theorem 2.1 c"],
  ["cwo", "\\documentclass{report}\\usepackage{amsmath,amsthm,longtable,enumitem}\\counterwithout{section}{chapter}\\begin{document}\\chapter{A}\\section{B}\\subsection{b}\\chapter{C}\\section{D}\\subsection{d}\\subsection{e}\\end{document}", "Chapter 1 A 1 B 1.1 b Chapter 2 C 2 D 2.1 d 2.2 e"],
  ["cwo2", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\counterwithout{subsection}{section}\\begin{document}\\section{B}\\subsection{b}\\section{D}\\subsection{d}\\subsubsection{f}\\subsection{e}\\subsubsection{g}\\end{document}", "1 B 1 b 2 D 2 d 2.1 f 3 e 3.1 g"],
  ["cwo3", "\\documentclass{report}\\usepackage{amsmath,amsthm,longtable,enumitem}\\counterwithout{section}{chapter}\\counterwithin{section}{chapter}\\begin{document}\\chapter{A}\\section{B}\\chapter{C}\\section{D}\\end{document}", "1.1 B Chapter 2 C 2.1 D"],
  ["chsub", "\\documentclass{report}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\chapter{A}\\section{B}\\subsection{b}\\chapter{C}\\setcounter{secnumdepth}{3}\\subsection{d}\\section{E}\\subsection{f}\\subsubsection{g}\\section{H}\\subsubsection{i}\\end{document}", "2.0.1 d 2.1 E 2.1.1 f 2.1.1.1 g 2.2 H 2.2.0.1 i"],
  ["subeq", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\numberwithin{equation}{section}\\begin{document}\\section{S}\\begin{subequations}Parent \\theparentequation, now \\theequation. \\begin{equation}a\\end{equation}Text \\theequation.\\begin{equation}b\\tag{\\theequation x}\\end{equation}\\end{subequations}After \\theequation.\\end{document}", "Parent 1.1, now 1.1. a (1.1a) Text 1.1a. b (1.1ax) After 1.1."],
  ["subeq2", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\renewcommand{\\theequation}{E\\arabic{equation}}\\begin{document}\\begin{subequations}Parent \\theparentequation. \\begin{equation}a\\end{equation}Text \\theequation.\\end{subequations}\\begin{equation}c\\end{equation}After \\theequation.\\end{document}", "Parent E1. a (E1a) Text E1a. c (E2) After E2."],
  ["subeq3", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\begin{subequations}\\renewcommand{\\theequation}{\\theparentequation.\\arabic{equation}}\\begin{equation}a\\label{z}\\end{equation}Text \\theequation, \\eqref{z}.\\end{subequations}\\end{document}", "a (1.1) Text 1.1, (1.1)."],
  ["enumt", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\begin{enumerate}\\item a \\begin{enumerate}\\item b is \\theenumii\\begin{enumerate}\\item c is \\theenumiii\\begin{enumerate}\\item d is \\theenumiv\\end{enumerate}\\end{enumerate}\\end{enumerate}\\end{enumerate}\\end{document}", "(a) b is a i. c is i A. d is A"],
  ["newlist", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newlist{hyp}{enumerate}{2}\\setlist[hyp,1]{label=H\\arabic{hypi}}\\setlist[hyp,2]{label=\\arabic{hypi}.\\alph{hypii}}\\begin{document}\\begin{hyp}\\item a\\item b\\begin{hyp}\\item c\\item e\\end{hyp}\\item f\\end{hyp}\\end{document}", "H1 a H2 b 2.a c 2.b e H3 f"],
  ["newlist2", "\\documentclass{article}\\usepackage{enumitem}\\newlist{hyp}{enumerate}{2}\\setlist[hyp]{label=(\\roman*)}\\begin{document}\\begin{hyp}\\item a\\setcounter{hypi}{6}\\item\\label{q} f\\end{hyp}See \\ref{q}\\end{document}", "(i) a (vii) f See (vii)"],
  ["lt", "\\documentclass{article}\\usepackage{longtable}\\begin{document}\\begin{longtable}{l}a\\end{longtable}\\begin{longtable}{l}\\caption{One}\\\\b\\end{longtable}\\begin{table}\\caption{Two}x\\end{table}\\end{document}", "Table 2: One b Table 3: Two x"],
  ["lt2", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\usepackage{caption}\\begin{document}\\begin{longtable}{l}\\caption*{None}\\\\b\\end{longtable}\\begin{table}\\caption{Two}x\\end{table}\\begin{longtable}{l}\\caption{Three}\\\\b\\\\c\\end{longtable}\\end{document}", "Table 2: Two x Table 3: Three"],
  ["pn", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\setcounter{page}{7}One \\thepage. \\pagenumbering{arabic}Two \\thepage.\\end{document}", "One 7. Two #."],
  ["pandoc", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}{\\def\\LTcaptype{none}\\begin{longtable}{l}a\\\\b\\end{longtable}}\\begin{table}\\caption{T}x\\end{table}\\begin{longtable}{l}c\\end{longtable}\\begin{table}\\caption{T}x\\end{table}\\end{document}", "b Table 1: T x c Table 3: T x"],
  ["bsub", "\\documentclass{beamer}\\setbeamertemplate{theorems}[numbered]\\numberwithin{theorem}{subsection}\\begin{document}\\section{A}\\subsection{q}\\begin{frame}\\begin{theorem}x\\end{theorem}S \\thesubsection\\end{frame}\\subsection{B}\\begin{frame}\\begin{theorem}x\\end{theorem}\\begin{definition}x\\end{definition}\\end{frame}\\end{document}", "Theorem 1.1 x S 1 1.2 B Theorem 2.1 x Definition 2.2 x"],
  ["benum", "\\documentclass{beamer}\\begin{document}\\begin{frame}\\begin{enumerate}\\item a\\item a\\begin{enumerate}\\item b\\label{b} \\theenumii\\begin{enumerate}\\item c\\item d\\label{d} \\theenumiii\\end{enumerate}\\end{enumerate}\\end{enumerate}\\ref{b} \\ref{d}\\end{frame}\\end{document}", "2.1 b 1 2.1.1 c 2.1.2 d 2 1 2"],
  ["nladd", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newlist{hyp}{enumerate}{2}\\setlist[hyp]{label=\\arabic*}\\begin{document}\\begin{hyp}\\item a\\addtocounter{hypi}{3}\\item b\\end{hyp}\\end{document}", "1 a 5 b"],
  ["nlval", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newlist{hyp}{enumerate}{1}\\setlist[hyp]{label=\\arabic*.}\\newcounter{sv}\\begin{document}\\begin{hyp}\\item a\\item b\\setcounter{sv}{\\value{hypi}}\\end{hyp}X\\begin{hyp}\\setcounter{hypi}{\\value{sv}}\\item c\\end{hyp}\\end{document}", "2. b X 3. c"],
  ["longtable-number-taken-back", "\\documentclass{report}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\chapter{A}\\begin{longtable}{l}\\caption{C}\\addtocounter{table}{-1}\\\\a\\end{longtable}\\begin{table}\\caption{T}x\\end{table}\\end{document}", "Table 1.1: C a Table 1.1: T x"],
  ["longtable-thetable-in-it", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\begin{longtable}{l}a \\thetable\\addtocounter{table}{-1}\\\\a\\end{longtable}\\begin{table}\\caption{T}x\\end{table}\\end{document}", "a 1 a Table 1: T x"],
  ["longtable-captype-back", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newcounter{none}\\begin{document}\\def\\LTcaptype{none}\\begin{longtable}{l}a\\end{longtable}\\def\\LTcaptype{table}\\begin{longtable}{l}\\caption{C}\\\\b\\end{longtable}\\begin{table}\\caption{T}x\\end{table}\\end{document}", "a Table 1: C b Table 2: T x"],
  ["page-value-in-roman", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newcounter{z}\\begin{document}\\pagenumbering{roman}\\setcounter{page}{5}\\setcounter{z}{\\value{page}}\\addtocounter{z}{1}\\thez, \\thepage\\end{document}", "6, v"],
  ["theenumii-is-its-label", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\begin{enumerate}\\item a \\theenumi\\begin{enumerate}[label=\\arabic*.]\\item b \\theenumii\\item c \\theenumii{} \\alph{enumii}\\end{enumerate}\\end{enumerate}\\end{document}", "1. b 1. 2. c 2. b"],
  ["arabic-enumi-is-not", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\begin{enumerate}[label=(\\roman*)]\\item a \\theenumi{} \\arabic{enumi} \\item\\label{b} b \\theenumi\\end{enumerate}\\ref{b}\\end{document}", "(i) a (i) 1 (ii) b (ii) (ii)"],
  ["own-thepage", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\begin{document}\\pagenumbering{roman}\\renewcommand{\\thepage}{R\\arabic{page}}\\setcounter{page}{2}\\thepage\\end{document}", "R2"],
  ["enumerate-in-a-newlist", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newlist{hyp}{enumerate}{2}\\setlist[hyp]{label=\\arabic*.}\\begin{document}\\begin{hyp}\\item a\\begin{enumerate}\\setcounter{enumi}{4}\\item c\\label{c}\\end{enumerate}\\item e\\end{hyp}\\ref{c}\\end{document}", "1. a 5. c 2. e 5"],
  ["newlist-in-an-enumerate", "\\documentclass{article}\\usepackage{amsmath,amsthm,longtable,enumitem}\\newlist{hyp}{enumerate}{2}\\setlist[hyp]{label=\\arabic*.}\\begin{document}\\begin{enumerate}\\item a\\begin{hyp}\\item x\\item y\\begin{enumerate}\\item c\\end{enumerate}\\end{hyp}\\item e\\end{enumerate}\\end{document}", "1. a 1. x 2. y (a) c 2. e"],
];

// (what is half typed: the rest of the document stays, as LaTeX's own error leaves it)
const HALF = [["\\setcounter{equation}{\\value{", "Later"], ["\\setcounter{enumi}{\\value{x", "Later"], ["\\addtocounter{equation}{\\value{", "Later"], ["\\begin{enumerate}[label=\n\\item Kept\n\n", "Kept"]];
// (a counter a lazy renderer has, an algorithm's: said, not silently left)
const SAID = [["\\counterwithin{algorithm}{section}", "counterwithin"], [A + "\\numberwithin{algorithm}{section}", "numberwithin"]];

// (compared without spaces and full stops, which the preview sets in its own way)
const bare = (s) => s.replace(/[\s.\u200b]+/g, "");
const fails = [];
for (const [name, pre, body, want] of CASES) {
  const beamer = name.endsWith("b") || name === "5c";
  const src = beamer ? "\\documentclass{beamer}" + pre + "\\begin{document}\\begin{frame}" + body + "\\end{frame}\\end{document}" : "\\documentclass{article}" + pre + "\\begin{document}" + body + "\\end{document}";
  const r = new Engine({}).update(src, {}), got = r.chunks.join(" ").replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<math[^]*?<\/math>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!bare(got).includes(bare(want)) || r.problems.some((p) => p.kind === "command")) fails.push(name + " " + pre + " | " + body + ": " + JSON.stringify([want, got, r.problems.map((p) => p.name)]).slice(0, 400));
}
for (const [name, src, want] of DOCS) {
  const got = new Engine({}).update(src, {}).chunks.join(" ").replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<math[^]*?<\/math>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!bare(got).includes(bare(want))) fails.push(name + ": " + JSON.stringify([want, got]).slice(0, 400));
}
for (const [body, want] of HALF) {
  const h = new Engine({}).update("\\documentclass{article}" + E + "\\begin{document}\nFirst " + body + "\n\nLater text.\n\\end{document}\n", {}).chunks.join(" ");
  if (!h.includes(want) || !h.includes("Later") || /sb@/.test(h)) fails.push("half typed " + body + ": " + h.slice(0, 300));
}
for (const [pre, name] of SAID) {
  const r = new Engine({}).update("\\documentclass{article}\\usepackage{algorithm}" + pre + "\\begin{document}\\section{S}x\\end{document}", {});
  if (!r.problems.some((p) => p.name === name)) fails.push("not said: " + name + " " + JSON.stringify(r.problems));
}
// (a start= the preview can't know, the page's number: said, and the list's options read as such)
for (const o of ["[start=\\value{page}]", "[start=\\value{page},resume]"]) for (const set of [0, 1]) {
  const r = new Engine({}).update("\\documentclass{article}\\usepackage{enumitem}" + (set ? "\\setlist[enumerate]{" + o.slice(1, -1) + "}" : "") + "\\begin{document}\\begin{enumerate}" + (set ? "" : o) + "\\item A\\end{enumerate}\\end{document}", {}), h = r.chunks.join(" ");
  if (!r.problems.some((p) => p.name === "value") || /start|page/.test(h.replace(/<[^>]+>/g, " "))) fails.push("a start= by the page " + o + set + ": " + h.slice(0, 300));
}
const N = 4 + CASES.length + DOCS.length + HALF.length + SAID.length;
console.log(fails.length ? `FAIL: ${fails.length} of ${N}:\n  ${fails.join("\n  ")}` : `ok: counters as LaTeX counts them, ${N} checks`);
process.exit(fails.length ? 1 : 0);
