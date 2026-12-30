// ci: web-browser/board-unit.2 order=138 runner=bun
// TeX's own numbers, comparisons and paragraph shapes in a document's text: \tolerance and its like are set and read,
// \pdfstrcmp compares, \ifdim chooses (or is said), \hangindent and \hangafter shape the paragraph, \addvspace is the
// larger of two spaces, \fontsize the nearest size; none printed. The words expected are pdflatex's.
//   bun web/latex/test-latex-tex-numbers.mjs
import katex from "katex";
import { Engine, installProgramming } from "./engine/pipeline.mjs";
import { setKatex, installLengths, installInternals, installMathfix } from "./engine/render.mjs";
import { safePreviewHtml } from "../safe-preview.ts";
// (the boxes' code not there, as when it couldn't be fetched: a box is its words, a saved one isn't shown)
const cold = ["A \\newsavebox{\\foo}\\sbox{\\foo}{UNUSED} B\\usebox{\\foo}", "A \\savebox{\\foo}[2cm][l]{UNUSED} B", "Before \\parbox[t][2cm]{2cm}{Inside} after", "\\raisebox{1pt}[2pt]{Up} \\makebox[2cm][l]{Left} \\framebox{F} \\symbol{65} X"].map((b) => { const r = new Engine().update("\\documentclass{article}\\begin{document}" + b + "\\end{document}", {}); return [r.needLengths, r.chunks.join("").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()].join(); });
// (before the programming chunk is there: each asks for it, and a document without them does not)
const asks = (b) => new Engine().update("\\documentclass{article}\\begin{document}" + b + "\\end{document}", {}).needProgramming;
const ASKS = ["\\tolerance=5 A", "\\clubpenalty 5 A", "\\hangafter=1 A", "\\ifdim1pt<2pt A\\fi", "\\pdfstrcmp{a}{b}", "A \\nosuchthing B"].map(asks);
installProgramming(await import("./engine/programming.mjs"));
// (…and the lengths' code, before it is there: \hangafter alone asks for it, and prints nothing; plain text doesn't)
const HANG = ["\\hangafter=1 Alone", "\\hangafter=0 Alone", "\\hangafter=3 Alone", "Alone"].map((b) => { const r = new Engine().update("\\documentclass{article}\\begin{document}" + b + "\\end{document}", {}); return [r.needLengths, r.chunks.join("").replace(/<[^>]*>/g, "").trim(), r.problems.length].join(" "); });
installInternals(await import("./engine/internals.mjs")); installLengths(await import("./engine/lengths.mjs"));
installMathfix(await import("./engine/mathfix.mjs"));
setKatex(katex.renderToString, katex.__renderToHTMLTree);
let n = 0, bad = 0;
const run = (b, pre = "") => { const r = new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", {}); return { h: safePreviewHtml(r.chunks.join("\n")), p: r.problems.filter((x) => x.kind !== "quietpackage").map((x) => x.name) }; };
const text = (h) => h.replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const ok = (what, cond, more) => { n++; if (!cond) { bad++; console.log("FAIL " + what + "\n  " + JSON.stringify(more).slice(0, 500)); } };
const shows = (what, b, want, pre, said = []) => { const r = run(b, pre); ok(what, text(r.h) === want && r.p.join() === said.join(), [text(r.h), r.p]); };

ok("boxes without their code", cold.join("|") === "true,A B|true,A B|true,Before Inside after|true,Up Left F X", cold);
ok("\\hangafter alone, before the lengths' code is there", HANG.join("|") === "true Alone 0|true Alone 0|true Alone 0|false Alone 0", HANG);
ok("the chunk asked for", ASKS.join() === "true,true,true,true,true,false", ASKS);
shows("set and read", "\\tolerance=9999 \\hbadness 10000\\relax A\\the\\tolerance, \\the\\hbadness, \\the\\clubpenalty, \\the\\interlinepenalty.", "A9999, 10000, 150, 0.");
shows("as its group leaves it", "{\\interlinepenalty=10000 B\\the\\interlinepenalty}\\the\\interlinepenalty", "B100000");
shows("added to and compared", "\\advance\\widowpenalty by 5 \\the\\widowpenalty\\ifnum\\widowpenalty=155 y\\else n\\fi", "155y");
shows("\\pdfstrcmp", "\\pdfstrcmp{a}{b} \\pdfstrcmp{b}{a} \\pdfstrcmp{a}{a} \\def\\x{ab}\\edef\\y{\\pdfstrcmp{\\x}{ab}}\\y", "-1 1 0 0");
shows("\\pdfstrcmp with a counter", "\\setcounter{part}{2}\\ifnum\\pdfstrcmp{II}{\\thepart}=0\\relax Same\\else Other\\fi", "Same");

const Q = (x) => "\\ifdim" + x + " y\\else n\\fi";
shows("\\ifdim", ["1pt<2pt", "1pt>2pt", "1in=72.27pt", "1in=72.26999pt", "-1pt<0pt", "3 true cm>1in", "1.5PT > 1 pt", "1TRUEin>1cm", "\\maxdimen>5pt", "\\maxdimen=1073741823sp", "\\z@<1pt", "1\\p@>0pt", "1.5\\p@=1.5pt", "1.5sp=1sp"].map(Q).join("; "), "y; n; n; y; y; y; y; y; y; y; y; y; y; y", "\\makeatletter");
{ const U = ["\\pagetotal>.58\\textheight", "\\linewidth<2cm", "\\hsize<2cm", "0pt<\\textwidth", "1em>2pt", "\\dimen0>1pt", "\\wd0>\\linewidth", "1pt>\\my"];
  shows("\\ifdim of what the preview can't know: said, each time", U.map(Q).join(" "), "n".repeat(U.length), "\\newlength{\\my}", U.map(() => "ifdim")); }
shows("\\ifdim in a narrow box, and of a length set: said", "\\parbox{1cm}{" + Q("\\linewidth<2cm") + "}{\\setlength{\\textwidth}{30pt}" + Q("\\textwidth<60pt") + "}", "n n", "", ["ifdim", "ifdim"]);
// (an \else or a \fi right after the test's last number, which TeX looks past for its end)
for (const [t, f] of [["\\ifdim1pt<2pt", "\\ifdim2pt<1pt"], ["\\ifnum1<2", "\\ifnum2<1"], ["\\ifodd1", "\\ifodd2"], ["\\ifcase0", "\\ifcase1"]])
  shows(t + " with nothing in a branch", "A " + t + "\\else W\\fi{} B " + f + "\\fi{} C " + t + "\\fi{} D " + f + "\\else R\\fi{} E \\iftrue " + f + "\\fi{} F\\else W\\fi{} G", "A B C D R E F G");
shows("a test in a test", "A \\ifnum\\ifodd1 2\\else 3\\fi>1\\else W\\fi{} B \\ifcase1\\or one\\else W\\fi", "A B one");
shows("\\ifdim that can't be known is said", Q("\\my>1pt") + Q("\\wd\\bx>\\hsize") + Q("\\dimexpr1pt+2pt\\relax>2pt") + Q("5in<\\textwidth"), "nnnn", "\\newlength{\\my}\\newsavebox{\\bx}", ["ifdim", "ifdim", "ifdim", "ifdim"]);
// (a test that begins right as another's last number ends is inside that one, taken or left out)
for (const [t, w] of [["\\ifdim2pt<1pt", "Good"], ["\\ifdim1pt<2pt", "In"], ["\\ifnum2<1", "Good"], ["\\ifnum1<2", "In"], ["\\ifcase1", "Good"], ["\\ifcase0", "In"]])
  for (const [i, v] of [["\\ifdim1pt<2pt In\\else No\\fi", "In"], ["\\iftrue In\\fi", "In"], ["\\iffalse No\\else In\\fi", "In"]]) shows(t + i, "A " + t + i + "\\else Good\\fi{} End", "A " + (w === "In" ? v : w) + " End");
shows("\\ifdim in a part left out", "A\\iffalse\\ifdim1pt<2pt B\\else C\\fi D\\fi E", "AE");

const styles = (b) => [...run(b).h.matchAll(/<div class="p[^"]*"(?: style="([^"]*)")?>/g)].map((m) => (m[1] ?? "").replace(/\s+/g, "").replace(/;$/, ""));
const is = (what, b, ...want) => { const g = styles(b); ok(what, g.length === want.length && want.every((w, k) => (typeof w === "string" ? g[k] === w : w.test(g[k]))), g); };
is("a hanging paragraph, and the next one not", "\\noindent\\hangindent=1.8em\\hangafter=1 First\\par Second", /^padding-left:1\.800?em;text-indent:calc\(0em-1\.800?em\)$/, "");
is("indented first", "\\hangindent=\\dimexpr 1.5em+2em\\relax\n\\hangafter=1 First", /^padding-left:3\.500?em;text-indent:calc\(1\.5em-3\.500?em\)$/);
is("every line, no = signs", "\\hangindent2em \\hangafter0 First", /^padding-left:2(\.0+)?em$/);
is("every line, then the first again as usual", "\\hangindent2em \\hangafter=0 \\hangafter=1 First", /^padding-left:2(\.0+)?em;text-indent:/);
is("a number of lines, or from the right: not drawn", "\\hangafter=-2\\hangindent=2em First\n\n\\hangindent=-2em Second", "", "");
is("ended by its paragraph, words or none", "\\hangindent=2em\n\nFirst", "");
is("with spaces around its =", "\\hangindent = 2em First", /^padding-left:2(\.0+)?em;/);
shows("nothing of it printed", "\\hangindent=1em\\hangafter=1 A\\par\\hangindent 2em B", "A B");

const spaces = (b) => [...run(b).h.matchAll(/<div class="vsp" style="height:\s*([^";]*)/g)].map((m) => m[1].replace(/\s+/g, ""));
ok("\\addvspace alone, and after a space", JSON.stringify([spaces("A\\par\\addvspace{10pt}B"), spaces("A\\par\\vspace{3pt}\\addvspace{10pt}B")]) === '[["10.00pt"],["max(3.00pt,10.00pt)"]]', [spaces("A\\par\\addvspace{10pt}B"), spaces("A\\par\\vspace{3pt}\\addvspace{10pt}B")]);
shows("\\addvspace of the line's height", "A\\par\\addvspace{.7\\baselineskip}\\noindent B", "A B");

{ const r = run("{\\fontsize{9}{11}\\selectfont Small} {\\fontsize{24pt}{30}\\selectfont Big} {\\fontsize{10}{12}\\selectfont Same} Text"); ok("\\fontsize", /sz-small">Small</.test(r.h) && /sz-Huge">Big</.test(r.h) && !/sz-[^>]*>(Same|Text)/.test(r.h) && text(r.h) === "Small Big Same Text" && !r.p.length, r); }
shows("hyperref's and bookmark's", "\\bookmarksetup{startatroot}\\phantomsection A\\bookmark[level=1,dest={x.1}]{Q} B", "A B", "\\usepackage{hyperref,bookmark}");
{ const SHA = (file) => "\\DeclareFontFamily{U}{own}{}\\DeclareFontShape{U}{own}{m}{n}{<->" + file + "}{}\\DeclareSymbolFont{os}{U}{own}{m}{n}\\DeclareMathSymbol{\\Sha}{\\mathord}{os}{\"58}";
  const a = run("$\\Sha(E)$", SHA("wncyr10")), b = run("$\\Sha(E)$", SHA("other10")); ok("the Cyrillic font under a family of the document's own name, and no other", a.h.includes("\u0428") && !a.p.length && !b.h.includes("\u0428") && b.p.includes("Sha"), [a.p, b.p]); }
{ const r = run("$A\\lhook\\joinrel\\longrightarrow B\\longleftarrow\\joinrel\\rhook C$"); ok("long hooked arrows", !r.p.length && !/cc0000/.test(r.h) && /xhookrightarrow/.test(r.h) && /xhookleftarrow/.test(r.h), r.p); }
console.log(bad ? bad + " of " + n + " failed" : "ok: " + n + " checks"); process.exit(bad ? 1 : 0);
