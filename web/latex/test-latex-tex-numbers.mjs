// ci: web-browser/board-unit.2 order=138 runner=bun
// TeX's own numbers, comparisons and paragraph shapes in a document's text: \tolerance and its like are set and read,
// \pdfstrcmp compares, \ifdim chooses (or is said), \hangindent and \hangafter shape the paragraph, \addvspace is the
// larger of two spaces, \fontsize the nearest size; none printed. The words expected are pdflatex's.
//   bun web/latex/test-latex-tex-numbers.mjs
import katex from "katex";
import { Engine, installProgramming } from "./engine/pipeline.mjs";
import { setKatex, installLengths, installInternals, installMathfix } from "./engine/render.mjs";
import { safePreviewHtml } from "../safe-preview.ts";
installInternals(await import("./engine/internals.mjs")); installLengths(await import("./engine/lengths.mjs"));
installMathfix(await import("./engine/mathfix.mjs"));
// (before the programming chunk is there: each asks for it, and a document without them does not)
const asks = (b) => new Engine().update("\\documentclass{article}\\begin{document}" + b + "\\end{document}", {}).needProgramming;
const ASKS = ["\\tolerance=5 A", "\\clubpenalty 5 A", "\\hangafter=1 A", "\\ifdim1pt<2pt A\\fi", "\\pdfstrcmp{a}{b}", "\\ifnum\\pdfstrcmp{a}{a}=0 Y\\else N\\fi", "\\iffalse\\ifdim1pt>0pt A\\else B\\fi C\\fi D", "\\ifnum\\clubpenalty>5 Y\\fi", "A \\nosuchthing B"].map(asks);
installProgramming(await import("./engine/programming.mjs"));
setKatex(katex.renderToString, katex.__renderToHTMLTree);
let n = 0, bad = 0;
const run = (b, pre = "") => { const r = new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", {}); return { h: safePreviewHtml(r.chunks.join("\n")), p: r.problems.filter((x) => x.kind !== "quietpackage").map((x) => x.name) }; };
const text = (h) => h.replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const ok = (what, cond, more) => { n++; if (!cond) { bad++; console.log("FAIL " + what + "\n  " + JSON.stringify(more).slice(0, 500)); } };
const shows = (what, b, want, pre, said = []) => { const r = run(b, pre); ok(what, text(r.h) === want && r.p.join() === said.join(), [text(r.h), r.p]); };

ok("the chunk asked for", ASKS.join() === "true,true,true,true,true,true,true,true,false", ASKS);
shows("set and read", "\\tolerance=9999 \\hbadness 10000\\relax A\\the\\tolerance, \\the\\hbadness, \\the\\clubpenalty, \\the\\interlinepenalty.", "A9999, 10000, 150, 0.");
shows("as its group leaves it", "{\\interlinepenalty=10000 B\\the\\interlinepenalty}\\the\\interlinepenalty", "B100000");
shows("added to and compared", "\\advance\\widowpenalty by 5 \\the\\widowpenalty\\ifnum\\widowpenalty=155 y\\else n\\fi", "155y");
shows("\\pdfstrcmp", "\\pdfstrcmp{a}{b} \\pdfstrcmp{b}{a} \\pdfstrcmp{a}{a} \\def\\x{ab}\\edef\\y{\\pdfstrcmp{\\x}{ab}}\\y", "-1 1 0 0");
shows("\\pdfstrcmp with a counter", "\\setcounter{part}{2}\\ifnum\\pdfstrcmp{II}{\\thepart}=0\\relax Same\\else Other\\fi", "Same");

const Q = (x) => "\\ifdim" + x + " y\\else n\\fi";
shows("\\ifdim", ["1pt<2pt", "1pt>2pt", "1in=72.27pt", "1in=72.26999pt", "-1pt<0pt", "3 true cm>1in", "1.5PT > 1 pt", "0pt<\\textwidth", "\\maxdimen>5pt", "\\z@<1pt", "1\\p@>0pt", "0.5\\linewidth=0pt", "1em>2pt", "-\\hsize>0pt"].map(Q).join("; "), "y; n; n; y; y; y; y; y; y; y; y; n; y; n", "\\makeatletter");
shows("\\ifdim of the page so far", "A\\par" + Q("\\pagetotal>.58\\textheight"), "A n");
shows("\\ifdim that can't be known is said", Q("\\my>1pt") + Q("\\wd\\bx>\\hsize") + Q("\\dimexpr1pt+\\my\\relax>2pt") + Q("5in<\\textwidth"), "nnnn", "\\newlength{\\my}\\newsavebox{\\bx}", ["ifdim", "ifdim", "ifdim", "ifdim"]);
shows("\\ifdim of sums, units and the largest length", ["2pt=\\dimexpr1pt+1pt", "1pt=\\dimexpr(1pt+2pt)*2/6\\relax", "1.5\\dimexpr1pt=1.5pt", "\\dimexpr1sp/2=1sp", "\\dimexpr-1sp/2=-1sp", "\\dimexpr3sp*1/2=2sp", "\\dimexpr 2pt - 1pt * 2 >-1pt", "\\dimexpr1pt*\\numexpr1+1\\relax=2pt", "1pt>\\dimexpr.5pt\\relax\\relax",
  "\\maxdimen=16383.99998pt", "1dd>1pt", "1cc>12pt", "1TRUE in>72pt", "1,5pt=1.5pt", "\\n pt=3pt", "1pc>12pt"].map(Q).join("; "), "y; ".repeat(15) + "n", "\\newcount\\n \\n=3");
shows("\\ifdim: whole numbers in parentheses, \\count's as a number of points", ["5pt<\\dimexpr 2pt*(2+1)\\relax", "2pt=\\dimexpr 6pt/(2+1)\\relax", "3pt=\\dimexpr 1pt*(7-(2+1)*2)+(4pt-1pt)*2/(1+2)\\relax", "2pt=\\dimexpr 1pt * ( 3 / 2 )\\relax", "5pt<\\dimexpr\\count22 pt+3pt\\relax", "6pt=\\dimexpr 2pt*\\count22\\relax", "5pt>\\dimexpr 2pt*(2+1)\\relax"].map(Q).join("; ").replace(/^/, "\\count22=3 "), "y; ".repeat(6) + "n");
shows("\\ifdim divided by nothing is said", Q("1pt=\\dimexpr 1pt/(1-1)\\relax"), "n", "", ["ifdim"]);
// (a branch without words, right after a number or a length: its \else ends the number, not the test)
for (const [b, want] of [["\\ifdim1pt>2pt\\else Y\\fi Done", "YDone"], ["\\ifdim1pt<2pt\\else Y\\fi Done", "Done"], ["\\ifdim2pt=\\dimexpr1pt+1pt A\\else B\\fi Done", "ADone"], ["\\ifdim2pt=\\dimexpr1pt+1pt\\else B\\fi Done", "Done"], ["\\ifdim1pt>2pt\\fi Done", "Done"],
  ["\\ifnum1>2\\else Y\\fi Done", "YDone"], ["\\ifnum1<2\\else Y\\fi Done", "Done"], ["\\newcount\\n\\n=2 \\ifnum\\n=1\\else Y\\fi Done", "YDone"], ["\\def\\t{2}\\ifnum1=\\t\\else Y\\fi Done", "YDone"], ["\\ifodd2\\else Y\\fi Done", "YDone"], ["\\unless\\ifnum1=1\\else B\\fi D", "BD"],
  ["\\ifcase2\\or A\\or B\\fi Done", "BDone"], ["\\ifcase0\\or A\\else B\\fi Done", "Done"], ["\\ifcase-1\\or A\\else B\\fi Done", "BDone"], ["\\ifcase1\\iftrue\\else x\\fi\\or A\\else B\\fi D", "AD"],
  ["\\ifnum1=2\\ifnum3=4\\else k\\fi m\\else B\\fi D", "BD"], ["\\ifnum1=2\\ifnum3=3 k\\else j\\fi m\\else B\\fi D", "BD"], ["\\ifnum1=1\\ifnum3=3 k\\else j\\fi m\\else B\\fi D", "kmD"], ["\\ifnum\\fi After", "After"]]) shows(b, b, want);
shows("\\ifdim in a part left out", "A\\iffalse\\ifdim1pt<2pt B\\else C\\fi D\\fi E", "AE");

const styles = (b) => [...run(b).h.matchAll(/<div class="p[^"]*"(?: style="([^"]*)")?>/g)].map((m) => (m[1] ?? "").replace(/\s+/g, "").replace(/;$/, ""));
const is = (what, b, ...want) => { const g = styles(b); ok(what, g.length === want.length && want.every((w, k) => (typeof w === "string" ? g[k] === w : w.test(g[k]))), g); };
is("a hanging paragraph, and the next one not", "\\noindent\\hangindent=1.8em\\hangafter=1 First\\par Second", /^padding-left:1\.800?em;text-indent:calc\(0em-1\.800?em\)$/, "");
is("indented first", "\\hangindent=\\dimexpr 1.5em+2em\\relax\n\\hangafter=1 First", /^padding-left:3\.500?em;text-indent:calc\(1\.5em-3\.500?em\)$/);
is("every line, no = signs", "\\hangindent2em \\hangafter0 First", /^padding-left:2(\.0+)?em$/);
is("a number of lines, or from the right: not drawn", "\\hangafter=-2\\hangindent=2em First\n\n\\hangindent=-2em Second", "", "");
is("ended by its paragraph, words or none", "\\hangindent=2em\n\nFirst", "");
is("\\hangafter set back to 1", "\\hangafter=0\\hangafter=1\\hangindent=2em First", /^padding-left:2(\.0+)?em;text-indent:calc\(1\.5em-2(\.0+)?em\)$/);
is("with spaces around its =", "\\hangindent = 2em First", /^padding-left:2(\.0+)?em;/);
shows("nothing of it printed", "\\hangindent=1em\\hangafter=1 A\\par\\hangindent 2em B", "A B");

const spaces = (b) => [...run(b).h.matchAll(/<div class="vsp" style="height:\s*([^";]*)/g)].map((m) => m[1].replace(/\s+/g, ""));
ok("\\addvspace alone, and after a space", JSON.stringify([spaces("A\\par\\addvspace{10pt}B"), spaces("A\\par\\vspace{3pt}\\addvspace{10pt}B")]) === '[["10.00pt"],["max(3.00pt,10.00pt)"]]', [spaces("A\\par\\addvspace{10pt}B"), spaces("A\\par\\vspace{3pt}\\addvspace{10pt}B")]);
shows("\\addvspace of the line's height", "A\\par\\addvspace{.7\\baselineskip}\\noindent B", "A B");

{ const r = run("{\\fontsize{9}{11}\\selectfont Small} {\\fontsize{24pt}{30}\\selectfont Big} {\\fontsize{10}{12}\\selectfont Same} Text"); ok("\\fontsize", /sz-small">Small</.test(r.h) && /sz-Huge">Big</.test(r.h) && !/sz-[^>]*>(Same|Text)/.test(r.h) && text(r.h) === "Small Big Same Text" && !r.p.length, r); }
{ const z = (u) => /class="sz-(\w+)">One/.exec(run("{\\fontsize{" + u + "}{14pt}\\selectfont One}").h)?.[1] ?? ""; ok("\\fontsize's units", ["12", "12pt", "1pc", "1 PC", "12dd", "7mm"].map(z).join() === "large,large,large,large,large,huge", ["12", "12pt", "1pc", "1 PC", "12dd", "7mm"].map(z)); }
shows("\\fontsize in ems is said", "\\fontsize{1.2em}{2em}\\selectfont A", "A", "", ["fontsize"]);
shows("hyperref's and bookmark's", "\\bookmarksetup{startatroot}\\phantomsection A\\bookmark[level=1,dest={x.1}]{Q} B", "A B", "\\usepackage{hyperref,bookmark}");
{ const SHA = (file) => "\\DeclareFontFamily{U}{own}{}\\DeclareFontShape{U}{own}{m}{n}{<->" + file + "}{}\\DeclareSymbolFont{os}{U}{own}{m}{n}\\DeclareMathSymbol{\\Sha}{\\mathord}{os}{\"58}";
  const a = run("$\\Sha(E)$", SHA("wncyr10")), b = run("$\\Sha(E)$", SHA("other10")); ok("the Cyrillic font under a family of the document's own name, and no other", a.h.includes("\u0428") && !a.p.length && !b.h.includes("\u0428") && b.p.includes("Sha"), [a.p, b.p]); }
{ const r = run("$A\\lhook\\joinrel\\longrightarrow B\\longleftarrow\\joinrel\\rhook C$"); ok("long hooked arrows", !r.p.length && !/cc0000/.test(r.h) && /xhookrightarrow/.test(r.h) && /xhookleftarrow/.test(r.h), r.p); }
console.log(bad ? bad + " of " + n + " failed" : "ok: " + n + " checks"); process.exit(bad ? 1 : 0);
