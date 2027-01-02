// ci: web-browser/board-unit.2 order=251 runner=bun
// The names a document prints (\figurename, \contentsname, \refname, ...) as the document redefines them, in babel's
// languages, and \autoref's (\sectionautorefname, ...). Every expected text is what pdfLaTeX prints (TeX Live 2025).
//   bun web/latex/test-latex-doc-names.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installDocNames, installBeamer, installAlgorithms, installNatbib, installFrontmatter, installInternals } from "./engine/render.mjs";
import * as names from "./engine/docnames.mjs";
import * as beamer from "./engine/beamer.mjs";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
installInternals(await import("./engine/internals.mjs"));
installRefNames(refNamesCode); installSageShow(sageShowCode);

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail ?? null).slice(0, 600)); };
const doc = (pre, body, cls = "article") => "\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n";
const plain = (r) => r.chunks.join("").replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<\/?(?:span|a)\b[^>]*>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/[\s\u00a0]+/g, " ").trim();
const run = (pre, body, cls) => plain(new Engine().update(doc(pre, body, cls), { cold: true }));
const has = (pre, body, wants, what, cls) => { const t = run(pre, body, cls); for (const w of [wants].flat()) check(t.includes(w), what + ": " + w, t.slice(0, 400)); };
const FIG = "\\begin{figure}\\caption{x}\\end{figure}\n", TAB = "\\begin{table}\\caption{y}\\end{table}\n", BIB = "\\begin{thebibliography}{1}\\bibitem{a}b\\end{thebibliography}\n";
const ALL = FIG + TAB + "\\tableofcontents\n\\begin{abstract}a\\end{abstract}\n" + BIB + "\\appendix\\section{Z}\n";
const NEW = "\\renewcommand{\\figurename}{Fig.}\\renewcommand{\\tablename}{Tab.}\\renewcommand{\\contentsname}{Inhalt}\\renewcommand{\\abstractname}{Summary}\\renewcommand{\\refname}{Lit}";
const RENAMED = ["Fig. 1: x", "Tab. 1: y", "Inhalt", "Summary a", "Lit [1] b"], ENGLISH = ["Figure 1: x", "Table 1: y", "Contents", "Abstract a", "References [1] b"];

// ---- before the names chunk is there: English, and the render says it needs it
{
  const r = new Engine().update(doc("\\usepackage[ngerman]{babel}", FIG), { cold: true });
  check(r.needDocNames === true && plain(r) === "Figure 1: x", "ngerman without the chunk: English, needDocNames", [r.needDocNames, plain(r)]);
  const need = (pre) => !!new Engine().update(doc(pre, FIG), { cold: true }).needDocNames;
  for (const pre of ["", "\\usepackage{caption}", "\\usepackage{hyperref,amsthm}", "\\title{T}\\newcommand{\\name}{N}"]) check(!need(pre), "no chunk: " + pre);
  for (const pre of ["\\renewcommand{\\figurename}{Fig.}", "\\def\\sectionautorefname{Sec.}", "\\newcommand{\\thmautorefname}{Theorem}", "\\usepackage{caption}\\captionsetup[figure]{name=Fig.}", "\\usepackage{subcaption}\\captionsetup[figure]{name=Fig.}"]) check(need(pre), "the chunk: " + pre);
  // (hyperref's own names need none)
  const own = plain(new Engine().update(doc("\\usepackage{amsthm,hyperref}\\newtheorem{thm}{Theorem}\\newtheorem{theorem}{Satz}", "\\section{A}\\label{s}\\begin{thm}a\\label{a}\\end{thm}\\begin{theorem}b\\label{b}\\end{theorem}\\begin{equation}x\\label{e}\\end{equation} R [\\autoref{s}][\\autoref{a}][\\autoref{b}][\\autoref{e}]"), { cold: true }));
  check(own.endsWith("R [section 1][1][Theorem 1][Equation 1]"), "\\autoref without the chunk", own.slice(-120));
}
installDocNames(names); installBeamer(beamer);
// (today, as the document prints it)
const NOW = new Date(), DAY_DE = names.LANGS.ngerman.today(NOW), DAY_EN = NOW.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

// ---- redefined
has("", ALL, ENGLISH, "as they are");
has(NEW, ALL, RENAMED, "\\renewcommand in the preamble");
has(NEW.replace(/\\renewcommand\{(\\\w+)\}/g, "\\def$1"), ALL, RENAMED, "\\def");
has("", NEW + ALL, RENAMED, "in the body");
has("\\AtBeginDocument{" + NEW + "}", ALL, RENAMED, "\\AtBeginDocument");
has("\\let\\figurename\\tablename", FIG, "Table 1: x", "\\let to another name");
has("", FIG + "\\renewcommand{\\figurename}{Fig.}" + FIG, ["Figure 1: x", "Fig. 2: x"], "from where it is redefined");
has("", "{\\renewcommand{\\figurename}{Fig.}" + FIG + "}" + FIG, ["Fig. 1: x", "Figure 2: x"], "in a group, to its end");
has("\\renewcommand{\\figurename}{\\textbf{Fig.}}\\newcommand{\\own}{Tab}\\renewcommand{\\tablename}{\\textsc{\\own}}\\renewcommand{\\refname}{\\large Works \\& Days}", FIG + TAB + BIB, ["Fig. 1: x", "Tab 1: y", "Works & Days [1]"], "set in a font, by a macro, with a symbol");
check(/<span class="b">Fig\.<\/span>/.test(new Engine().update(doc("\\renewcommand{\\figurename}{\\textbf{Fig.}}", FIG), {}).chunks.join("")), "and in that font");
{ const t = run("\\renewcommand{\\figurename}{}\\renewcommand{\\refname}{}\\renewcommand{\\abstractname}{}", "\\begin{abstract}a\\end{abstract}" + FIG + BIB); check(t === "a 1: x [1] b", "empty names", t); }
has("\\renewcommand{\\chaptername}{Lecture}\\renewcommand{\\bibname}{Sources}\\renewcommand{\\appendixname}{Annex}", "\\chapter{A}" + BIB + "\\appendix\\chapter{B}", ["Lecture 1", "Sources [1] b", "Annex A"], "book's", "book");
has("\\renewcommand{\\partname}{Teil}", "\\part{A}", "Teil I A", "\\partname");
has("\\usepackage{amsthm}\\renewcommand\\proofname{Beweis}", "\\begin{proof}[Sketch]q\\end{proof}\\begin{proof}q\\end{proof}", ["Sketch. q", "Beweis. q"], "\\proofname, not over a proof's own name");
has("\\renewcommand{\\figurename}{Fig.}", "See \\figurename~1, \\tablename, \\contentsname, \\refname, \\abstractname.", "See Fig. 1, Table, Contents, References, Abstract.", "used in the text");
has("\\usepackage{caption}\\captionsetup[figure]{name=Fig.}\\captionsetup[table]{name={Tab.}}", FIG + TAB, ["Fig. 1: x", "Tab. 1: y"], "\\captionsetup's name");
has("\\usepackage[figurename=Fig.,tablename=Tab.]{caption}", FIG + TAB, ["Fig. 1: x", "Tab. 1: y"], "caption's options");
has("\\usepackage{caption}", "\\begin{figure}\\captionsetup{name=Plate}\\caption{x}\\end{figure}" + FIG, ["Plate 1: x", "Figure 2: x"], "\\captionsetup in a figure: that one's");

// ---- babel: its last language, main=, a class option; what redefines a name under it, and what doesn't
const DE = ["Abbildung 1: x", "Tabelle 1: y", "Inhaltsverzeichnis", "Zusammenfassung a", "Literatur [1] b"];
has("\\usepackage[ngerman]{babel}", ALL, DE, "ngerman");
has("\\usepackage[english,ngerman]{babel}", ALL, DE, "the last option");
has("\\usepackage[main=ngerman,english]{babel}", ALL, DE, "main=");
{ const t = plain(new Engine().update("\\documentclass[12pt,ngerman]{article}\\usepackage{babel}\\begin{document}" + FIG + "\\end{document}", {})); check(t === "Abbildung 1: x", "a class option", t); }
has("\\usepackage[english]{babel}" + NEW, ALL, ENGLISH, "\\renewcommand in the preamble: babel sets the names again");
has("\\usepackage[english]{babel}\\addto\\captionsenglish{" + NEW + "}", ALL, RENAMED, "\\addto\\captionsenglish");
has("\\usepackage[american]{babel}\\addto\\captionsenglish{" + NEW + "}", ALL, ENGLISH, "\\captionsenglish under american: not its");
has("\\usepackage[ngerman]{babel}\\addto\\captionsngerman{\\renewcommand{\\figurename}{Abb.}}", FIG + TAB, ["Abb. 1: x", "Tabelle 1: y"], "\\addto\\captionsngerman");
has("\\usepackage[ngerman,english]{babel}", FIG + "\\selectlanguage{ngerman}" + FIG, ["Figure 1: x", "Abbildung 2: x"], "\\selectlanguage");
has("\\usepackage[ngerman,english]{babel}", "\\begin{otherlanguage}{ngerman}" + FIG + "\\end{otherlanguage}" + FIG, ["Abbildung 1: x", "Figure 2: x"], "otherlanguage, to its end");
has("\\usepackage[english]{babel}", "\\selectlanguage{french}" + FIG, "Figure 1: x", "a language that isn't loaded: nothing");
has("\\usepackage[ngerman,english]{babel}", "A \\foreignlanguage{ngerman}{Wort} \\figurename", "A Wort Figure", "\\foreignlanguage: its text alone");
has("\\usepackage[french]{babel}", FIG + TAB, ["Figure 1 – x", "Table 1 – y"], "French: a dash after the number");
has("\\usepackage[spanish]{babel}", TAB, "Cuadro 1: y", "Spanish");
has("\\usepackage[spanish,es-tabla]{babel}", TAB, "Tabla 1: y", "Spanish, es-tabla");
has("\\usepackage[ngerman]{babel}\\usepackage{amsthm}", "\\begin{proof}q\\end{proof}", "Beweis. q", "babel's \\proofname");
has("\\usepackage[ngerman]{babel}", "\\begin{proof}q\\end{proof}", "Beweis. q", "beamer's proof", "beamer");
{
  const T = names.LANGS, d = new Date(2026, 11, 22, 12), day = { british: "22nd December 2026", ngerman: "22. Dezember 2026", french: "22 décembre 2026", spanish: "22 de diciembre de 2026", catalan: "22 de desembre de 2026", galician: "22 de decembro do 2026", estonian: "22. detsember 2026. a.", russian: "22 декабря 2026 г.", croatian: "22. prosinca 2026." };
  for (const [l, want] of Object.entries(day)) check(T[l].today(d) === want, l + "'s date", T[l].today(d));
  for (const [n, want] of [[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [11, "11th"], [12, "12th"], [13, "13th"], [21, "21st"], [23, "23rd"], [31, "31st"]]) check(T.british.today(new Date(2026, 11, n, 12)) === want + " December 2026", "British " + want, T.british.today(new Date(2026, 11, n, 12)));
  has("\\usepackage[ngerman]{babel}\\title{T}\\author{A}", "\\maketitle x \\today", T.ngerman.today(new Date()) + " x " + T.ngerman.today(new Date()), "a title's own date, and \\today");
}

// ---- \autoref's names
const H = "\\usepackage{hyperref}", S = "\\section{A}\\label{s}\\begin{equation}x\\label{e}\\end{equation} R ", SE = S + "[\\autoref{s}][\\autoref{e}]";
const refs = (pre, body, want, what, cls) => { const t = run(pre, body, cls), m = /R (\[.*\])/.exec(t); check(m?.[1] === want, what, t.slice(-200)); };
refs(H, "\\section{A}\\label{s}\\subsection{B}\\label{ss}\\subsubsection{C}\\label{sss}\\begin{equation}x\\label{e}\\end{equation}\\begin{enumerate}\\item i\\label{i}\\end{enumerate}" + FIG.replace("{x}", "{x}\\label{f}") + " R [\\autoref{s}][\\autoref{ss}][\\autoref{sss}][\\autoref{e}][\\autoref{i}][\\autoref{f}][\\autoref*{s}]", "[section 1][subsection 1.1][subsubsection 1.1.1][Equation 1][item 1][Figure 1][section 1]", "hyperref's own");
refs(H, "\\section{A}\\appendix\\section{X}\\label{a}\\subsection{Y}\\label{b} R [\\autoref{a}][\\autoref{b}]", "[Appendix A][subsection A.1]", "an appendix");
refs(H, "\\part{P}\\label{P}\\chapter{A}\\label{c}\\section{B}\\label{s}\\appendix\\chapter{X}\\label{a}\\section{Y}\\label{b} R [\\autoref{P}][\\autoref{c}][\\autoref{s}][\\autoref{a}][\\autoref{b}]", "[Part I][chapter 1][section 1.1][Appendix A][section A.1]", "a book's", "book");
refs(H, "\\section{A}\\subsection{A}\\subsection*{B}\\label{a} R [\\autoref{a}]", "[section 1.1]", "a starred heading");
for (const [how, pre] of [["\\renewcommand", "\\renewcommand{\\sectionautorefname}{Sec.}"], ["\\def", "\\def\\sectionautorefname{Sec.}"], ["\\AtBeginDocument", "\\AtBeginDocument{\\renewcommand{\\sectionautorefname}{Sec.}}"]]) refs(H + pre, SE, "[Sec. 1][Equation 1]", how);
refs("\\newcommand{\\sectionautorefname}{Sec.}" + H, SE, "[Sec. 1][Equation 1]", "defined before hyperref: kept");
refs(H + "\\renewcommand{\\sectionautorefname}{\\S}", SE, "[§ 1][Equation 1]", "\\S");
refs(H + "\\def\\equationautorefname~#1\\null{Equation~(#1)\\null}\\def\\sectionautorefname~#1\\null{\\S#1\\null}", SE, "[§1][Equation (1)]", "a name that takes the number");
refs(H, S + "[\\autoref{s}]\\renewcommand{\\sectionautorefname}{Sec.}[\\autoref{s}]{\\renewcommand{\\sectionautorefname}{In}[\\autoref{s}]}[\\autoref{s}]", "[section 1][Sec. 1][In 1][Sec. 1]", "each as it is at the \\autoref");
refs("\\usepackage[english]{babel}" + H + "\\renewcommand{\\sectionautorefname}{Sec.}", SE, "[section 1][Equation 1]", "under babel, \\renewcommand in the preamble is set again");
refs("\\usepackage[english]{babel}" + H + "\\addto\\extrasenglish{\\def\\sectionautorefname{Sec.}}", SE, "[Sec. 1][Equation 1]", "\\addto\\extrasenglish");
refs(H + "\\renewcommand{\\sectionautorefname}{Sec.}\\usepackage[english]{babel}", SE, "[Sec. 1][Equation 1]", "babel after hyperref: kept");
refs("\\usepackage[ngerman]{babel}" + H, SE, "[Abschnitt 1][Gleichung 1]", "in German");
refs(H, SE, "[1][1]", "beamer: the number alone", "beamer");
{
  const th = "\\usepackage{amsthm}" + H, a = "\\begin{thm}a\\label{a}\\end{thm}\\begin{lem}b\\label{b}\\end{lem} R [\\autoref{a}][\\autoref{b}]", n = "\\newtheorem{thm}{Theorem}\\newtheorem{lem}[thm]{Lemma}";
  refs(th + n, a, "[1][2]", "a theorem: the number alone, where no name is defined for its counter (#18813)");
  refs(th + n + "\\newcommand{\\thmautorefname}{Theorem}\\newcommand{\\lemautorefname}{Lemma}", a, "[Theorem 1][Theorem 2]", "its counter's name");
  refs(th + "\\newtheorem{theorem}{Satz}", "\\begin{theorem}a\\label{a}\\end{theorem} R [\\autoref{a}]", "[Theorem 1]", "a theorem environment named theorem: hyperref's name for it");
}

// ---- whole documents, the text pdfLaTeX (TeX Live 2025) prints: a name in the text, caption's names and babel's, names
// that run other commands, the appendix of an amsart, a proof's name with its own punctuation
for (const [what, cls, pre, body, want] of [
  ["txt", "article", "\\usepackage[ngerman]{babel}", "Siehe \\figurename~1 und \\tablename~1.", "Siehe Abbildung 1 und Tabelle 1."],
  ["txtadd", "article", "\\usepackage[ngerman]{babel}\\addto\\captionsngerman{\\renewcommand{\\figurename}{Abb.}}", "\\figurename~1, \\tablename~1", "Abb. 1, Tabelle 1"],
  ["capb1", "article", "\\usepackage{caption}\\captionsetup[figure]{name=\\textbf{Fig.}}", "\\begin{figure}[h]\\caption{x}\\end{figure}", "Fig. 1: x"],
  ["capb2", "article", "\\usepackage{caption}\\captionsetup[figure]{name={Fig.~\\textit{S}}}", "\\begin{figure}[h]\\caption{x}\\end{figure}", "Fig. S 1: x"],
  ["capg", "article", "\\usepackage[ngerman]{babel}\\usepackage{caption}\\captionsetup[figure]{name=Abb.}", "\\begin{figure}[h]\\caption{x}\\end{figure} \\figurename", "Abb. 1: x Abbildung"],
  ["capg2", "article", "\\usepackage[english]{babel}\\usepackage[figurename=Fig.]{caption}", "\\begin{figure}[h]\\caption{x}\\end{figure} \\figurename", "Fig. 1: x Fig."],
  ["capg3", "article", "\\usepackage[figurename=Fig.]{caption}\\usepackage[english]{babel}", "\\begin{figure}[h]\\caption{x}\\end{figure}", "Figure 1: x"],
  ["capren", "article", "\\usepackage{caption}\\captionsetup[figure]{name=Fig.}\\renewcommand{\\figurename}{Zed}", "\\begin{figure}[h]\\caption{x}\\end{figure} \\figurename", "Fig. 1: x Zed"],
  ["caprenopt", "article", "\\usepackage[figurename=Fig.]{caption}\\renewcommand{\\figurename}{Zed}", "\\begin{figure}[h]\\caption{x}\\end{figure} \\figurename", "Zed 1: x Zed"],
  ["capsel", "article", "\\usepackage[ngerman,english]{babel}\\usepackage{caption}\\captionsetup[figure]{name=Abb.}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\selectlanguage{ngerman}\\begin{figure}[h]\\caption{x}\\end{figure}", "Abb. 1: x Abb. 2: x"],
  ["capselopt", "article", "\\usepackage[ngerman,english]{babel}\\usepackage[figurename=Abb.]{caption}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\selectlanguage{ngerman}\\begin{figure}[h]\\caption{x}\\end{figure}", "Abb. 1: x Abbildung 2: x"],
  ["capref", "article", "\\usepackage{hyperref}\\usepackage{caption}\\captionsetup[figure]{name=Fig.}", "\\begin{figure}[h]\\caption{x}\\label{f}\\end{figure}\\autoref{f}", "Fig. 1: x Figure 1"],
  ["stale", "article", "\\newif\\ifsupp\\renewcommand{\\figurename}{\\ifsupp Supplementary \\fi Figure}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\supptrue\\begin{figure}[h]\\caption{x}\\end{figure}", "Figure 1: x Supplementary Figure 2: x"],
  ["stale2", "article", "\\newcommand{\\lab}{Fig.}\\renewcommand{\\figurename}{\\lab}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\renewcommand{\\lab}{Plate}\\begin{figure}[h]\\caption{x}\\end{figure}", "Fig. 1: x Plate 2: x"],
  ["stale3", "article", "\\renewcommand{\\figurename}{Fig. \\thesection.}", "\\section{A}\\begin{figure}[h]\\caption{x}\\end{figure}\\section{B}\\begin{figure}[h]\\caption{x}\\end{figure}", "1A Fig. 1. 1: x 2B Fig. 2. 2: x"],
  ["amsapp", "amsart", "\\renewcommand{\\appendixname}{Supplement}", "\\section{A}\\appendix\\section{X}", "1. A Supplement A. X"],
  ["amsapp2", "amsart", "\\usepackage[ngerman]{babel}", "\\section{A}\\appendix\\section{X}\\section{Y}", "1. A Anhang A. X Anhang B. Y"],
  ["proof1", "article", "\\usepackage{amsthm}\\renewcommand{\\proofname}{Solution:}", "\\begin{proof}q\\end{proof}", "Solution: q"],
  ["proof2", "article", "\\usepackage{amsthm}\\renewcommand{\\proofname}{Proof.}", "\\begin{proof}q\\end{proof}", "Proof. q"],
  ["proof3", "article", "\\usepackage{amsthm}\\renewcommand{\\proofname}{Really?}", "\\begin{proof}q\\end{proof}\\begin{proof}[Answer.]q\\end{proof}\\begin{proof}[Sol!]q\\end{proof}\\begin{proof}[A,]q\\end{proof}", "Really? q Answer. q Sol! q A,. q"],
  ["date1", "article", "\\usepackage[ngerman]{babel}\\title{T}\\author{A}\\date\\today", "\\maketitle", "T A " + DAY_DE],
  ["date2", "article", "\\usepackage[ngerman]{babel}\\title{T}\\author{A}\\date{\\today}", "\\maketitle", "T A " + DAY_DE],
  ["est", "article", "\\usepackage[ngerman,estonian]{babel}", "X\\begin{figure}[h]\\caption{x}\\end{figure}", "X Joonis 1: x"],
  ["txt2", "article", "\\usepackage[ngerman]{babel}", "\\section*{\\contentsname} Q \\selectlanguage{english}\\figurename", "Inhaltsverzeichnis Q Figure"],
].map((r) => (/^date/.test(r[0]) ? [...r.slice(0, 4), "T A " + new Date().toLocaleDateString("de", { year: "numeric", month: "long", day: "numeric" })] : r))) {
  const got = plain(new Engine().update(doc(pre, body, cls), { cold: true })).replace(/∎/g, "").replace(/[\s.]+/g, " ").trim();
  check(got === want.replace(/[\s.]+/g, " ").trim(), what, [got, want]);
}

// ---- an edit at a time, against a render from nothing
{
  for (const [base, parts] of [["\\usepackage[ngerman,english]{babel}" + H, [FIG, "Words.\n\n", "\\renewcommand{\\figurename}{Fig.}\n\n", FIG, "{\\selectlanguage{ngerman}" + FIG + "}\n\n", SE + "\n\n", "\\def\\sectionautorefname{Sec.}\n\n", FIG + BIB, "See \\autoref{s}.\n\n"]],
    ["\\usepackage[ngerman,english]{babel}\\usepackage{caption}\\usepackage{amsthm}\\newif\\ifsupp\\newcommand{\\lab}{Fig.}", [FIG, "In \\tablename.\n\n", "\\renewcommand{\\figurename}{\\ifsupp Sup. \\fi\\lab}\n\n", FIG, "\\supptrue\n\n", FIG, "{\\selectlanguage{ngerman}In \\tablename." + TAB + "}\n\n",
      "\\captionsetup[figure]{name=\\textbf{P}}\n\n", FIG, "\\renewcommand{\\lab}{Plate}\n\n", FIG + TAB, "\\begin{proof}q\\end{proof}\n\n", "\\selectlanguage{ngerman}\n\n", "\\figurename, \\today.\n\n", FIG + BIB]]]) {
  const eng = new Engine(); let bad = 0, n = 0;
  const step = (ps) => { const s = doc(base, ps.join("")); const a = plain(eng.update(s, {})), b = plain(new Engine().update(s, { cold: true })); n++; if (a !== b) bad++; };
  step(parts);
  for (let i = 0; i < parts.length; i++) { step(parts.filter((_, k) => k !== i)); step(parts); step(parts.map((x, k) => (k === i ? "New. " + x : x))); step(parts); }
  check(bad === 0, "edited step by step: as rendered from nothing", [bad, n]);
  }
}

// ---- one name printed runs one name's commands; names as macros; \autoref's names; the caption package; titles; proofs;
// pseudocode's line numbers: whole documents, what pdfLaTeX prints with its spaces taken out
installAlgorithms(await import("./engine/algorithms.mjs")); installNatbib(await import("./engine/natbib.mjs")); installFrontmatter(await import("./engine/frontmatter.mjs"));
for (const [k, pre, body, want, cls] of [
  ["f2", "\\newcounter{q}\\renewcommand{\\tablename}{\\stepcounter{q}Tab}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\begin{figure}[h]\\caption{x}\\end{figure}Count \\arabic{q}", "Figure1:xFigure2:xCount0"],
  ["f2b", "\\newcounter{q}\\renewcommand{\\figurename}{\\stepcounter{q}Fig}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\begin{figure}[h]\\caption{x}\\end{figure}Count \\arabic{q}", "Fig1:xFig2:xCount2"],
  ["f3", "\\renewcommand{\\figurename}{Plate \\today}", "\\begin{figure}[h]\\caption{x}\\end{figure}DONE", "Plate" + DAY_EN.replace(/ /g, "") + "1:xDONE"],
  ["f4", "", "\\ifdefined\\captionsetup Yes\\else No\\fi", "No"],
  ["f4b", "\\newcommand{\\captionsetup}[1]{Mine}", "\\captionsetup{x} \\figurename", "MineFigure"],
  ["f5", "\\let\\xspace\\relax{\\usepackage{xspace}}", "\\ifx\\xspace\\relax REL\\else DEF\\fi", "REL"],
  ["f8", "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{Lemma}", "\\begin{lem}x\\label{x}\\end{lem}See \\autoref{x}", "Lemma1xSeeLemma1"],
  ["f8b", "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}", "\\begin{lem}x\\label{x}\\end{lem}See \\autoref{x}", "Lemma1xSee1"],
  ["f9", "\\usepackage{hyperref}\\usepackage[ngerman]{babel}", "\\begin{figure}[h]\\caption{x}\\label{x}\\end{figure}\\autoref{x}", "Abbildung1:xFigure1"],
  ["f10", "\\usepackage{algpseudocode}\\ifdefined\\State\\usepackage[ngerman]{babel}\\fi", "\\begin{figure}[h]\\caption{x}\\end{figure}", "Abbildung1:x"],
  ["f11", "\\usepackage{hyperref}\\renewcommand{\\sectionautorefname}{Sec.}", "\\section{X}\\label{a}See $\\autoref{a}$ and \\autoref{a}", "1XSeeSec.1andSec.1"],
  ["f12", "\\usepackage{hyperref}\\def\\sectionautorefname~#1\\null{Section #1 (#1)\\null}", "\\section{X}\\label{a}\\autoref{a}", "1XSection1(1)"],
  ["f13", "\\usepackage{hyperref}\\renewcommand{\\sectionautorefname}{Sec.~\\ref{a}}", "\\section{A}\\label{a}See \\autoref{a}", "1ASeeSec.11"],
  ["f14", "\\usepackage{caption}\\captionsetup[figure]{name=Plate}", "\\begin{figure}[h]\\caption{\\figurename}\\end{figure}", "Plate1:Plate"],
  ["f14b", "\\usepackage{caption}\\captionsetup[figure]{name=Plate}", "\\begin{figure}[h]\\renewcommand{\\figurename}{Local}\\caption{\\figurename}\\end{figure}", "Local1:Local"],
  ["f15", "\\usepackage[english]{babel}\\usepackage{caption}\\captionsetup{figurename=Plate}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\figurename", "Plate1:xPlate"],
  ["f16", "\\usepackage[ngerman,english]{babel}", "\\let\\en\\figurename\\selectlanguage{ngerman}\\en, \\figurename", "Figure,Abbildung"],
  ["f18", "\\usepackage[ngerman]{babel}\\title{\\figurename}\\author{A}\\date{}", "\\maketitle", "AbbildungA"],
  ["f18b", "\\usepackage[ngerman]{babel}\\title{T \\figurename}\\author{A \\tablename}\\date{\\today}", "\\maketitle \\figurename", "TAbbildungATabelle" + DAY_DE.replace(/ /g, "") + "Abbildung"],
  ["f18c", "\\usepackage[ngerman]{babel}\\title{T}\\author{A}", "\\maketitle", "TA" + DAY_DE.replace(/ /g, "")],
  // (\today: the language's where it stands, or where the title is printed, over the preamble's own)
  ["today-a", "\\usepackage[ngerman]{babel}\\year=2001 \\month=7 \\day=9 \\title{Stand \\today, \\figurename}\\author{A}\\date{}", "\\maketitle X", "Stand9.Juli2001,AbbildungAX"],
  ["today-b", "\\usepackage[ngerman,english]{babel}\\year=2001 \\month=7 \\day=9 ", "\\today; \\selectlanguage{ngerman}\\today; {\\selectlanguage{english}\\today}; \\today", "July9,2001;9.Juli2001;July9,2001;9.Juli2001"],
  ["today-c", "\\usepackage[ngerman,english]{babel}\\year=2001 \\month=7 \\day=9 \\title{T}\\author{A}", "\\selectlanguage{ngerman}\\maketitle X", "TA9.Juli2001X"],
  ["today-d", "\\usepackage[ngerman,english]{babel}\\year=2001 \\month=7 \\day=9 ", "a \\foreignlanguage{ngerman}{\\today} b \\today", "aJuly9,2001bJuly9,2001"],
  ["today-e", "\\usepackage[french]{babel}\\year=2001 \\month=7 \\day=9 \\title{T}\\author{A}\\year=2001 \\month=7 \\day=9 ", "\\maketitle \\today", "TA9juillet20019juillet2001"],
  ["today-f", "\\usepackage[ngerman]{babel}\\year=2001 \\month=7 \\day=9 \\title{T}\\author{A}\\renewcommand{\\today}{RED}", "\\maketitle \\today", "TA9.Juli20019.Juli2001"],
  ["today-g", "\\usepackage[ngerman]{babel}\\year=2001 \\month=7 \\day=9 \\title{T \\figurename\\ \\today}\\author{A}\\date{\\today}", "\\renewcommand{\\figurename}{Bild}\\maketitle X", "TBild9.Juli2001A9.Juli2001X"],
  ["today-h", "\\usepackage[british]{babel}\\year=2001 \\month=7 \\day=9 \\title{T}\\author{A}\\date{\\today}\\date{Later \\today}", "\\renewcommand{\\today}{NOW}\\maketitle \\today", "TALaterNOWNOW"],
  ["today-i", "\\usepackage[ngerman,english]{babel}\\year=2001 \\month=7 \\day=9 ", "\\begin{otherlanguage}{ngerman}\\today\\end{otherlanguage}; \\today", "9.Juli2001;July9,2001"],
  ["f19", "\\usepackage{algpseudocode}", "\\begin{algorithmic}[1]\\State a\\setcounter{ALG@line}{9}\\label{l}\\State x\\end{algorithmic}Label \\ref{l}", "1:a10:xLabel9"],
  ["g1", "\\usepackage{hyperref}\\newcounter{q}\\newcommand{\\sectionname}{\\stepcounter{q}Z}", "\\section{A}\\label{s}See \\autoref{s} Count \\arabic{q}", "1ASeesection1Count0"],
  ["g1b", "\\usepackage{hyperref}\\newcommand{\\sectionname}{\\textbf{Z}}", "\\section{A}\\label{s}See \\autoref{s}", "1ASeesection1"],
  ["g2", "\\usepackage[english,ngerman]{babel}\\title{\\figurename~1}\\author{A}\\date{}", "\\selectlanguage{english}\\maketitle", "Figure1A"],
  ["g2b", "\\usepackage[english,ngerman]{babel}\\title{\\figurename~1}\\author{A}\\date{}", "\\maketitle\\selectlanguage{english}", "Abbildung1A"],
  ["g2c", "\\usepackage[english,ngerman]{babel}\\title{\\figurename~1}\\author{A}\\date{}", "\\begin{otherlanguage}{english}\\maketitle\\end{otherlanguage}", "Figure1A"],
  ["g2d", "\\usepackage[english,ngerman]{babel}\\title{\\figurename~1}\\author{A}\\date{}", "\\begin{otherlanguage}{english}x\\end{otherlanguage}\\maketitle", "xAbbildung1A"],
  ["g2e", "\\usepackage[english,ngerman]{babel}\\title{\\figurename~1}\\author{A}\\date{}", "\\renewcommand{\\figurename}{Bild}\\maketitle", "Bild1A"],
  ["g2f", "\\usepackage[english,ngerman]{babel}\\author{A}\\date{}", "\\title{\\figurename~1}\\selectlanguage{english}\\maketitle", "Figure1A"],
  ["g2g", "\\usepackage[english,ngerman]{babel}\\author{A}\\date{}", "\\selectlanguage{english}\\title{\\figurename~1}\\selectlanguage{ngerman}\\maketitle", "Abbildung1A"],
  ["g2h", "\\title{\\figurename~1}\\author{A}\\date{}\\newcommand{\\w}{\\figurename}", "\\renewcommand{\\figurename}{Bild}\\maketitle", "Bild1A"],
  ["g3", "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{\\textbf{Lemma}}", "\\begin{lem}x\\label{x}\\end{lem}See \\autoref{x}", "Lemma1xSeeLemma1"],
  ["g3c", "\\usepackage{amsthm,hyperref}\\newtheorem*{lem}{Lemma}\\newtheorem{ex}{Ex}[section]\\newcommand{\\exname}{\\emph{Example}}", "\\begin{lem}y\\end{lem}\\begin{ex}x\\label{x}\\end{ex}See \\autoref{x}", "Lemma.yEx0.1.xSeeExample0.1"],
  ["g3b", "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}\\newcommand{\\word}{Lemma}\\newcommand{\\lemname}{\\word}", "\\begin{lem}x\\label{x}\\end{lem}See \\autoref{x}", "Lemma1xSeeLemma1"],
  ["f19b", "\\usepackage{algpseudocode}", "\\begin{algorithmic}[1]\\State a\\refstepcounter{ALG@line}\\label{l}\\State x\\end{algorithmic}Label \\ref{l}", "1:a3:xLabel2"],
  ["f19c", "\\usepackage{algorithmic}", "\\begin{algorithmic}[1]\\STATE a\\setcounter{ALC@line}{9}\\label{l}\\STATE x\\end{algorithmic}Label \\ref{l}", "1:a10:xLabel9"],
  ["f21", "\\usepackage{algpseudocode}\\let\\algorithmicrequire\\algorithmicensure", "\\begin{algorithmic}[1]\\Require X\\State Y\\end{algorithmic}", "Ensure:X1:Y"],
  ["f22", "", "\\begin{frontmatter}\\title{\\citet{a}}\\author{A}\\address{\\citet{a}}\\end{frontmatter}\\begin{thebibliography}{9}\\bibitem[Ann(2000)Ann and Al]{a} A.\\end{thebibliography}", "AnnandAl(2000)AAnn(2000)ReferencesA.", "authoryear,longnamesfirst]{elsarticle"],
  ["g1", "\\renewcommand{\\figurename}{\\textbf{Fig}}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\figurename", "Fig1:xFig"],
  ["g3", "\\renewcommand{\\abstractname}{Summary}", "\\begin{abstract}x\\end{abstract}", "Summaryx"],
  ["g5", "\\renewcommand{\\appendixname}{Extra}", "\\section{A}\\appendix\\section{B}", "1.AExtraA.B", "amsart"],
  ["g6", "\\renewcommand{\\refname}{Sources}", "\\begin{thebibliography}{9}\\bibitem{a} A.\\end{thebibliography}", "Sources[1]A."],
  ["g7", "\\renewcommand{\\bibname}{Sources}", "\\begin{thebibliography}{9}\\bibitem{a} A.\\end{thebibliography}", "Sources[1]A.", "book"],
  ["g8", "\\usepackage[ngerman]{babel}\\addto\\captionsngerman{\\renewcommand{\\figurename}{Abb.}}", "\\begin{figure}[h]\\caption{x}\\end{figure}", "Abb.1:x"],
  ["g9", "\\usepackage[ngerman,english]{babel}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\selectlanguage{ngerman}\\begin{figure}[h]\\caption{x}\\end{figure}{\\selectlanguage{english}\\begin{figure}[h]\\caption{x}\\end{figure}}\\begin{figure}[h]\\caption{x}\\end{figure}", "Figure1:xAbbildung2:xFigure3:xAbbildung4:x"],
  ["g10", "\\usepackage[french]{babel}", "\\begin{figure}[h]\\caption{x}\\end{figure}", "Figure1–x"],
  ["g11", "\\usepackage[ngerman,french]{babel}", "\\selectlanguage{ngerman}\\begin{figure}[h]\\caption{x}\\end{figure}", "Abbildung1–x"],
  ["g12", "\\newif\\ifs\\renewcommand{\\figurename}{\\ifs Supp \\fi Figure}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\strue\\begin{figure}[h]\\caption{x}\\end{figure}", "Figure1:xSuppFigure2:x"],
  ["g14", "\\usepackage{hyperref}\\def\\equationautorefname~#1\\null{(#1)\\null}", "\\begin{equation}x\\label{a}\\end{equation}\\autoref{a}", "x(1)(1)"],
  ["g15", "\\usepackage[ngerman]{babel}\\usepackage{hyperref}", "\\section{A}\\label{a}\\autoref{a} \\figureautorefname", "1AAbschnitt1Abbildung"],
  ["g16", "\\edef\\x{\\figurename}\\renewcommand{\\figurename}{Plate}", "\\x, \\figurename", "Figure,Plate"],
  ["g17", "\\renewcommand{\\proofname}{Solution}\\usepackage{amsthm}", "\\begin{proof}x\\end{proof}", "Solution.x"],
  ["g18", "\\usepackage{amsthm}\\renewcommand{\\proofname}{\\textit{Solution}}", "\\begin{proof}x\\end{proof}", "Solution.x"],
  ["g19", "\\renewcommand{\\figurename}{}", "\\begin{figure}[h]\\caption{x}\\end{figure}", "1:x"],
  ["f12b", "\\usepackage{hyperref}\\def\\sectionautorefname~#1\\null{\\ifnum#1=1 First\\else Other\\fi\\null}", "\\section{X}\\section{Y}\\label{a}\\autoref{a}", "1X2Ysection2"],
  ["g2", "\\renewcommand{\\contentsname}{\\emph{Inside}}", "\\tableofcontents\\section{A}", "Inside1A1A"],
  ["g4", "\\renewcommand{\\chaptername}{Lecture}\\renewcommand{\\appendixname}{Extra}", "\\chapter{A}\\chapter*{S}\\appendix\\chapter{B}", "Lecture1ASExtraAB", "report"],
  ["g13", "\\usepackage{hyperref}\\renewcommand{\\equationautorefname}{Eq.}", "\\begin{equation}x\\label{a}\\end{equation}\\autoref{a}\\renewcommand{\\equationautorefname}{Eqn}\\autoref{a}", "x(1)Eq.1Eqn1"],
  ["toc2", "", "\\tableofcontents\\renewcommand{\\contentsname}{Other}\\tableofcontents\\section{A}", "Contents1AOther1A1A"],
  ["setin", "\\usepackage{caption}\\captionsetup[figure]{name=P}", "\\begin{figure}[h]\\captionsetup[figure]{name=Q}\\figurename\\caption{x}\\end{figure}\\begin{figure}[h]\\caption{x}\\end{figure}", "PP1:xP2:x"],
  ["setin2", "\\usepackage{caption}", "\\begin{figure}[h]\\captionsetup{name=Q}\\figurename\\caption{x}\\end{figure}\\begin{figure}[h]\\caption{x}\\end{figure}", "QQ1:xFigure2:x"],
  ["setintype", "\\usepackage{caption}", "\\begin{figure}[h]\\captionsetup[figure]{name=Q}\\figurename\\caption{x}\\end{figure}\\begin{figure}[h]\\caption{x}\\end{figure}", "FigureFigure1:xFigure2:x"],
  ["setboth", "\\usepackage{caption}\\captionsetup[figure]{name=P}", "\\begin{figure}[h]\\renewcommand{\\figurename}{L}\\caption{\\figurename}\\end{figure}\\begin{figure}[h]\\caption{x}\\end{figure}", "L1:LP2:x"],
  ["babsel", "\\usepackage[ngerman,english]{babel}\\usepackage{caption}\\captionsetup{figurename=Plate}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\figurename\\selectlanguage{ngerman}\\figurename\\selectlanguage{english}\\figurename", "Plate1:xPlateAbbildungPlate"],
  ["babselopt", "\\usepackage[ngerman,english]{babel}\\usepackage[figurename=Plate]{caption}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\figurename\\selectlanguage{ngerman}\\figurename\\selectlanguage{english}\\figurename", "Plate1:xPlateAbbildungPlate"],
  ["babbody", "\\usepackage[english]{babel}\\usepackage{caption}", "\\captionsetup{figurename=Plate}\\figurename\\selectlanguage{english}\\figurename", "FigureFigure"],
  ["babrenew", "\\usepackage[english]{babel}\\usepackage{caption}\\captionsetup{figurename=Plate}\\renewcommand{\\figurename}{Zed}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\figurename", "Plate1:xPlate"],
  ["babtwo", "\\usepackage[english]{babel}\\usepackage[figurename=A]{caption}\\captionsetup{figurename=B,tablename=T}", "\\figurename\\tablename", "BT"],
  ["babbefore", "\\usepackage{caption}\\captionsetup{figurename=Plate}\\usepackage[english]{babel}", "\\begin{figure}[h]\\caption{x}\\end{figure}\\figurename", "Figure1:xFigure"],
  ["prov", "\\usepackage{amsthm}\\providecommand{\\proofname}{Mine}", "\\begin{proof}q\\end{proof}", "Proof.q"],
  ["prov2", "\\providecommand{\\proofname}{Mine}\\usepackage{amsthm}", "\\begin{proof}q\\end{proof}", "Mine.q"],
  ["en2", "\\usepackage[ngerman,english]{babel}\\usepackage{hyperref}", "\\section{A}\\label{a}\\autoref{a}\\selectlanguage{ngerman}\\autoref{a}\\selectlanguage{english}\\autoref{a}", "1Asection1Abschnitt1section1"],
  ["nest", "\\usepackage{hyperref}\\renewcommand{\\sectionautorefname}{Sec.~\\ref{a}}", "\\section{A}\\label{a}See \\autoref{a}", "1ASeeSec.11"],
  ["kind-u1", "\\usepackage{hyperref}\\newcounter{q}\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{\\stepcounter{q}Lemma}", "\\section{A}\\label{s}\\begin{lem}x\\end{lem}See \\autoref{s} Count \\arabic{q}", "1ALemma1xSeesection1Count0"],
  ["kind-u2", "\\usepackage{hyperref}\\newcounter{q}\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{\\stepcounter{q}Lemma}", "\\section{A}\\label{s}\\begin{lem}x\\label{l}\\end{lem}See \\autoref{s}, \\autoref{l}, \\autoref{l} Count \\arabic{q}", "1ALemma1xSeesection1,Lemma1,Lemma1Count2"],
  ["kind-u3", "\\usepackage{hyperref}\\newcounter{q}\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{\\stepcounter{q}Lemma}", "See \\autoref{l} and \\autoref*{l} Count \\arabic{q}\\begin{lem}x\\label{l}\\end{lem}", "SeeLemma1andLemma1Count2Lemma1x"],
  ["kind-u4", "\\usepackage{hyperref}\\newcounter{q}\\renewcommand{\\sectionautorefname}{\\stepcounter{q}Sec\\arabic{q}}\\renewcommand{\\figureautorefname}{\\stepcounter{q}Fig}", "\\section{A}\\label{s}\\autoref{s}, \\autoref{s}, \\autoref{none} Count \\arabic{q}", "1ASec11,Sec21,??Count2"],
  ["kind-u5", "\\usepackage{hyperref}\\newcounter{q}\\renewcommand{\\sectionautorefname}{\\stepcounter{q}Sec}", "\\section{A}\\label{s}{\\renewcommand{\\sectionautorefname}{\\textbf{Part}}\\autoref{s}} \\autoref{s} Count \\arabic{q}", "1APart1Sec1Count1"],
  ["kind-u6", "\\usepackage{hyperref}\\renewcommand{\\sectionautorefname}{\\textbf{Sec}}", "\\section{A}\\label{s}\\autoref{s} \\autoref {s}", "1ASec1Sec1"],
  ["kind-u7", "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{\\textbf{Lem}}\\newcommand{\\lemautorefname}{\\emph{L}}", "\\begin{lem}x\\label{l}\\end{lem}\\autoref{l}", "Lemma1xL1"],
  ["kind-u8", "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}\\newtheorem{cor}[lem]{Cor}\\newcommand{\\lemname}{\\textbf{Lem}}\\newcommand{\\corname}{\\textbf{Cor}}", "\\begin{lem}x\\label{l}\\end{lem}\\begin{cor}y\\label{c}\\end{cor}\\autoref{l}, \\autoref{c}", "Lemma1xCor2yLem1,Lem2"],
  ["kind-u9", "\\usepackage{hyperref}\\newcounter{q}\\renewcommand{\\figureautorefname}{\\stepcounter{q}Fig}\\renewcommand{\\equationautorefname}{\\textit{Eqn}}", "\\begin{equation}x\\label{e}\\end{equation}\\autoref{e} \\autoref{f} \\(\\autoref{f}\\) Count \\arabic{q}\\par\\begin{figure}[h]\\caption{f\\label{f}}\\end{figure}", "x(1)Eqn1Fig1Fig1Count2Figure1:f"],
  ["proof-stops", "\\usepackage{amsthm}", "\\begin{proof}[ab:]x\\end{proof} \\begin{proof}[ab,]x\\end{proof} \\begin{proof}[ab.]x\\end{proof} \\begin{proof}[ab;]x\\end{proof} \\begin{proof}[ab?]x\\end{proof} \\begin{proof}[ab!]x\\end{proof} \\begin{proof}[ab)]x\\end{proof} \\begin{proof}[ab.)]x\\end{proof} \\begin{proof}[ab'']x\\end{proof} \\begin{proof}[ab.'']x\\end{proof} \\begin{proof}[A.B.]x\\end{proof} \\begin{proof}[AB..]x\\end{proof} \\begin{proof}[a1.]x\\end{proof} \\begin{proof}[\\textbf{ab:}]x\\end{proof} \\begin{proof}[$x$.]x\\end{proof} \\begin{proof}[ab.\\,]x\\end{proof} \\begin{proof}[ab:~]x\\end{proof} \\begin{proof}[\\'E.]x\\end{proof}", "ab:xab,xab.xab;xab?xab!xab).xab.)xab”.xab.”xA.B..xAB..xa1.xab:xx.xab.xab:xÉ..x"],
]) { const m = /^(.*)\]\{(.*)$/.exec(cls ?? ""), r = new Engine().update("\\documentclass" + (m ? "[" + m[1] + "]" : "") + "{" + (m ? m[2] : cls ?? "article") + "}" + pre + "\\begin{document}" + body + "\\end{document}", { cold: true }), t = plain({ chunks: r.chunks.map((c) => c.replace(/<math[^]*?<\/math>/g, "")) }).replace(/[\s\u200b\u220e]+/g, "").replaceAll("\u2019", "'").normalize("NFKC"); check(t === want.replaceAll("\u2019", "'").normalize("NFKC"), "as pdfLaTeX: " + k, [t, want]); }
// (a name that isn't printed runs nothing: no code to run, no counter stepped)
for (const [pre, body] of [["\\newcommand{\\sectionname}{\\sage{1+1}}", "\\section{A}\\label{s}See \\autoref{s}."], ["\\newtheorem{lem}{Lemma}\\newcommand{\\lemname}{\\sage{1+1}Lemma}", "\\section{A}\\label{s}See \\autoref{s}."]]) {
  const r = new Engine().update(doc("\\usepackage{hyperref}" + pre, body), { cold: true }); check(r.sageItems.length === 0 && plain(r).endsWith("See section 1."), "a name \\autoref doesn't print is not run", [r.sageItems.length, plain(r)]);
}
// (a kind's name is run only for a label of that kind: \sage by another name in one no reference needs is no item, and one
//  for each reference that does)
{
  const pre = "\\usepackage{hyperref}\\newtheorem{lem}{Lemma}\\let\\calc\\sage\\newcommand{\\lemname}{\\calc{1+1}Lemma}", A = "\\section{A}\\label{s}\\begin{lem}x\\label{l}\\end{lem}";
  const items = (body, e = new Engine()) => e.update(doc(pre, body)).sageItems.length;
  check(items(A + "See \\autoref{s}.") === 0, "an alias of \\sage in a name that isn't printed", items(A + "See \\autoref{s}."));
  check(items(A + "See \\autoref{l}, \\autoref{l}.") === 2, "and in one printed twice", items(A + "See \\autoref{l}, \\autoref{l}."));
  // (an edit that gives the label another kind, and back)
  const e = new Engine(), B = A.replace("{s}", "{t}").replace("{l}", "{s}"), got = [A, B, A, B].map((x) => { const r = e.update(doc(pre, x + "See \\autoref{s}.")); return [r.sageItems.length, plain(r) === plain(new Engine().update(doc(pre, x + "See \\autoref{s}."), { cold: true }))]; });
  check(JSON.stringify(got) === "[[0,true],[1,true],[0,true],[1,true]]", "a label's kind changed by an edit", got);
}
{ const r = new Engine().update(doc("\\renewcommand{\\tablename}{\\sage{1+1}Tab}", FIG + FIG), { cold: true }); check(r.sageItems.length === 0, "an unused name's code isn't an item", r.sageItems.length); }
{ const r = new Engine().update(doc("\\usepackage{algpseudocode}", "\\begin{algorithmic}[1]\\State a\\addtocounter{ALG@line}{\\value{ALG@line}}\\State b\\end{algorithmic}"), { cold: true }); check(r.problems.some((p) => p.name === "value"), "a line number's \\value is said", r.problems); }

// A title's references are links in the heading. The contents takes the whole title to the heading.
{
  const h = new Engine().update(doc(H, "\\tableofcontents\\section{Intro}\\label{i}\\section{See \\ref{i} and \\cite{a} again}" + BIB)).chunks.join("");
  check(h.includes('<a href="#sec-2"><span class="tocnum">2</span>See 1 and [1] again</a>') &&
    h.includes('See <a class="ref" href="#sec-1">1</a> and [<a href="#bib-1">1</a>] again'), "one link per contents entry", h);
}

// An unnumbered heading has its own link destination, even where the reference number is inherited.
{
  const h = new Engine().update(doc(H, "\\section{Intro}\\section*{After}\\label{a}\\nameref{a} (\\ref{a})")).chunks.join("");
  check(h.includes('<a class="ref" href="#sec-2">After</a> (<a class="ref" href="#sec-2">1</a>)'), "label after a starred section", h);
}

// A title used in a formula can itself refer to something farther down the page.
{
  const e = new Engine();
  for (const name of ["Intro", "Revised", "Intro"]) {
    const body = "$\\nameref{i}$ and $\\nameref{s}$\\section{" + name + "}\\label{i}\\section{See \\ref{i}}\\label{s}";
    const h = e.update(doc(H, body)).chunks.join("").split("<h2")[0].replace(/<math[^]*?<\/math>|<[^>]+>|\s/g, "");
    check(h === name + "andSee1", "forward names in formulas, " + name, h);
  }
}

// A label inside the braces of the title it names; a title in a formula whose own formula refers to something later. In a
// formula, in the text and at the link's end the same, as after each edit.
{
  const said = (h) => [/<annotation[^>]*>\\text\{([^{}]*)\}<\/annotation>/.exec(h)?.[1] ?? h.replace(/<math[^]*?<\/math>|<[^>]+>/g, "").trim().split(/\s*\|/)[0], /\| <a class="ref" href="#([^"]+)">([^]*?)<\/a>$/.exec(h.replace(/<math[^]*?<\/math>/g, "").replace(/<\/(?:p|div)>\s*|\s+$/g, ""))].flat();
  const alg = "\\usepackage{algorithm}", e = new Engine();
  for (const [what, body, name, id] of [
    ["\\section*", "\\section{First}\\label{a}\\section*{Second\\label{b}}", "Second", "sec-2"],
    ["\\section", "\\section{First}\\label{a}\\section{Second\\label{b}}", "Second", "sec-2"],
    ["\\section with a short title", "\\section{First}\\label{a}\\section[Short]{Second\\label{b}}", "Short", "sec-2"],
    ["\\caption with a short one", "\\section{First}\\label{a}\\begin{figure}\\caption[Brief]{Details\\label{b}}\\end{figure}", "Brief", "figure-2"],
    ["a title with a period at its end", "\\section*{Notes.\\label{b}}", "Notes", "sec-1"],
    ["one that has a period inside only", "\\section{St. John}\\label{b}", "St. John", "sec-1"],
    ["\\caption", "\\section{First}\\label{a}\\begin{figure}\\caption{Second\\label{b}}\\end{figure}", "Second", "figure-2"],
    ["an algorithm's \\caption", "\\section{First}\\label{a}\\begin{algorithm}\\caption{Second\\label{b}}x\\end{algorithm}", "Second", "algorithm-2"],
    ["a title with a later number in a formula", "\\section{See $\\ref{c}$}\\label{b}\\section{Later}\\label{c}", "See 2", "sec-1"],
    ["the same, the number another after an edit", "\\section{See $\\ref{c}$}\\label{b}\\section{New}\\section{Later}\\label{c}", "See 3", "sec-1"],
  ]) for (const [how, E] of [["from the start", new Engine()], ["after an edit", e]]) {
    const h = E.update(doc(H + alg, "$\\nameref{b}$ |\n\n" + body + "\n\n| \\nameref{b}")).chunks.join(""), [math, , to, text] = said(h);
    check(math.replace(/\s+/g, " ") === name && to === id && text.replace(/<[^>]+>/g, "") === name, "a name in a formula, " + what + ", " + how, [math, to, text]);
  }
}

// Titles that name titles in formulas, each farther down: as many runs as it takes. One that names itself is said.
{
  const inMath = (h) => /<annotation[^>]*>\\text\{([^{}]*)\}<\/annotation>/.exec(h)?.[1].replace(/\s+/g, " ");
  const h = new Engine().update(doc(H, "$\\nameref{a}$\\section{See \\ensuremath{\\nameref{b}}}\\label{a}\\section{Part \\ensuremath{\\ref{c}}}\\label{b}\\section{End}\\label{c}")).chunks.join("");
  check(inMath(h) === "See Part 3", "a chain of forward names in formulas", inMath(h));
  const r = new Engine().update(doc(H, "$\\nameref{a}$\\section{A \\ensuremath{\\nameref{a}}}\\label{a}"));
  check(r.stats.outcome === "ok" && r.problems.some((p) => p.kind === "expansion" && /nameref/.test(p.name)), "a title that names itself in a formula ends, and is said", r.problems);
}

// Links inside a custom link: one link where its label is there; where it is missing, they are links still. The label may
// stand in braces.
{
  const h = (b) => new Engine().update(doc(H, b)).chunks.join("");
  const lost = h("\\section{One}\\label{a}\\hyperref[missing]{See \\ref{a} and \\href{https://example.org/}{there}}");
  check(/See <a class="ref" href="#sec-1">1<\/a> and <a [^>]*href="https:\/\/example\.org\/"[^>]*>there<\/a>/.test(lost), "a missing outer label leaves the links inside", lost);
  const one = h("\\section{One}\\label{a}\\hyperref[a]{See \\ref{a} and \\href{https://example.org/}{there}}");
  check(one.includes('<a class="ref" href="#sec-1">See 1 and there</a>'), "one link where the outer label is there", one);
  const nested = h("\\section{One}\\label{a}\\hyperref[missing]{See \\hyperref[a]{part \\ref{a}}}");
  check(nested.includes('See <a class="ref" href="#sec-1">part 1</a>'), "a custom link in one whose label is missing", nested);
  const braced = h("\\hyperref[{s:one}]{there}\\section{One}\\label{s:one}");
  check(braced.includes('<a class="ref" href="#sec-1">there</a>'), "a label in braces", braced);
}

// The contents says why a page isn't known, as the heading does, without a link in its link.
{
  const h = new Engine().update(doc(H, "\\tableofcontents\\section{Page \\pageref{x}}\\section{Next}\\label{x}")).chunks.join(""), toc = h.slice(0, h.indexOf("<h2 id"));
  check(/<a href="#sec-1">(?:(?!<a |<\/a>)[^])*Page <span class="ref pageref"[^>]* title="page numbers aren\u2019t known[^>]*>\u2191<\/span><\/a>/.test(toc) && !/<span[^>]*href/.test(toc), "a page reference in the contents", toc);
}

// Custom link text, including a number, belongs to one link. Unknown labels keep the text.
{
  const h = new Engine().update(doc(H, "\\hyperref[i]{See \\textbf{part} \\ref{i}}\\section{Intro}\\label{i}\\hyperref[i]{Back} and \\hyperref[missing]{Elsewhere}")).chunks.join("");
  check(h.includes('<a class="ref" href="#sec-1">See <span class="b">part</span> 1</a>') &&
    h.includes('<a class="ref" href="#sec-1">Back</a> and Elsewhere'), "custom links to labels", h);
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the names a document prints, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
