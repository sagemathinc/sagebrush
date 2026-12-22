// ci: web-browser/board-unit.2 order=251 runner=bun
// The names a document prints (\figurename, \contentsname, \refname, ...) as the document redefines them, in babel's
// languages, and \autoref's (\sectionautorefname, ...). Every expected text is what pdfLaTeX prints (TeX Live 2025).
//   bun web/latex/test-latex-doc-names.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installDocNames, installBeamer } from "./engine/render.mjs";
import * as names from "./engine/docnames.mjs";
import * as beamer from "./engine/beamer.mjs";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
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
  ["date1", "article", "\\usepackage[ngerman]{babel}\\title{T}\\author{A}\\date\\today", "\\maketitle", "T A 22. Dezember 2026"],
  ["date2", "article", "\\usepackage[ngerman]{babel}\\title{T}\\author{A}\\date{\\today}", "\\maketitle", "T A 22. Dezember 2026"],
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

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the names a document prints, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
