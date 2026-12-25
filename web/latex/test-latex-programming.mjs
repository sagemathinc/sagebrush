// ci: web-browser/board-unit.2 order=137 runner=bun
// TeX programming in a document (engine/programming.mjs): \newcount, \loop, \uppercase, \MakeUppercase, ifthen's and
// etoolbox's commands. Each expected text is what pdflatex prints.
//   bun web/latex/test-latex-programming.mjs
import katex from "katex";
import { Engine, installProgramming, declaresProgramming, withChunks } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLists } from "./engine/render.mjs";
import * as tablesCode from "./engine/tables.mjs";
import * as listsCode from "./engine/lists.mjs";
import * as programmingCode from "./engine/programming.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree); installTables(tablesCode); installLists(listsCode);
const I = "\\usepackage{ifthen}", O = "\\usepackage{etoolbox}", B = I + O;
export const CASES = [
  ["", "\\newcount\\n \\n=3 \\advance\\n by 4 \\the\\n. \\multiply\\n by 2 \\number\\n", "7. 14"],
  ["\\newcount\\total", "\\total=5\\relax{\\total=9 \\the\\total}\\the\\total", "95"],
  ["", "\\newtoks\\a \\a={x \\textbf{y}}\\the\\a z", "x yz"],
  ["", "\\newcount\\i \\i=1 \\loop \\the\\i, \\advance\\i by 1 \\ifnum\\i<5 \\repeat end", "1, 2, 3, 4, end"],
  ["", "\\newcount\\i \\i=0 \\loop\\ifnum\\i<3 \\advance\\i 1 (\\the\\i)\\repeat", "(1)(2)(3)"],
  ["", "\\newcount\\i\\newcount\\j \\i=1 \\loop{\\j=1 \\loop[\\the\\i\\the\\j]\\advance\\j 1 \\ifnum\\j<3 \\repeat}\\advance\\i 1 \\ifnum\\i<3 \\repeat", "[11][12][21][22]"],
  ["", "\\uppercase{abc d1 \\textit{e}} \\lowercase{ABC \\textbf{E}}", "ABC D1 E abc e"],
  ["", "\\newcommand{\\x}{ab}\\uppercase{\\x c} \\uppercase\\expandafter{\\x c}", "abC ABC"],
  ["", "\\MakeUppercase{hello World, $x+y$ and caf\\'e stra\\ss e}", "HELLO WORLD, x+y AND CAFÉ STRASSE"],
  ["", "\\newcommand{\\x}{Ab}\\MakeUppercase{\\x c} \\MakeLowercase{\\x C \\AE\\O}", "ABC ab c æø"],
  ["", "\\section{One}\\label{s}\\MakeUppercase{see \\ref{s} \\textbf{bold}}", "1 One SEE 1 BOLD"],
  ["", "\\MakeUppercase{\\oe uvre na\\\"ive \\l\\'od\\'z}", "ŒUVRE NAÏVE ŁÓDŹ"],
  [I, "\\ifthenelse{1<2}{A}{B}\\ifthenelse{3 = 4}{A}{B}\\ifthenelse{5>4}{A}{B}", "ABA"],
  [I, "\\newcommand{\\x}{ab}\\ifthenelse{\\equal{\\x}{ab}}{same}{other} \\ifthenelse{\\equal{a}{b}}{same}{other}", "same other"],
  [I, "\\newcounter{c}\\setcounter{c}{7}\\ifthenelse{\\isodd{\\value{c}}}{odd}{even} \\ifthenelse{\\value{c}>9}{big}{small}", "odd small"],
  [I, "\\ifthenelse{\\not 1>2 \\and \\( 3=3 \\or 4=5 \\)}{T}{F}\\ifthenelse{1=1 \\and 1=2}{T}{F}\\ifthenelse{1=2 \\or 1=1}{T}{F}", "TFT"],
  [I + "\\newboolean{long}\\setboolean{long}{true}", "\\ifthenelse{\\boolean{long}}{L}{S}{\\setboolean{long}{false}\\ifthenelse{\\boolean{long}}{L}{S}}\\ifthenelse{\\boolean{long}}{L}{S}\\iflong y\\fi", "LSLy"],
  [I, "\\newcounter{k}\\whiledo{\\value{k}<3}{\\stepcounter{k}\\arabic{k};}", "1;2;3;"],
  [I, "\\ifthenelse{\\isundefined{\\nosuch}}{U}{D}\\ifthenelse{\\isundefined{\\textbf}}{U}{D}", "UD"],
  [I + "\\newcommand{\\pl}[2]{#1 \\ifthenelse{#1=1}{#2}{#2s}}", "\\pl{1}{cat}, \\pl{3}{dog}", "1 cat, 3 dogs"],
  [O + "\\newtoggle{ans}", "\\iftoggle{ans}{Y}{N}\\toggletrue{ans}\\iftoggle{ans}{Y}{N}{\\togglefalse{ans}\\iftoggle{ans}{Y}{N}}\\nottoggle{ans}{Y}{N}\\settoggle{ans}{false}\\iftoggle{ans}{Y}{N}", "NYNNN"],
  [O + "\\newbool{b}", "\\ifbool{b}{Y}{N}\\booltrue{b}\\ifbool{b}{Y}{N}\\setbool{b}{false}\\notbool{b}{Y}{N}\\boolfalse{b}\\ifb y\\else n\\fi", "NYYn"],
  [O, "\\newcommand{\\x}{ab}\\ifstrequal{ab}{ab}{Y}{N}\\ifstrequal{\\x}{ab}{Y}{N}\\ifstrempty{}{Y}{N}\\ifstrempty{ }{Y}{N}\\ifblank{ }{Y}{N}\\notblank{a}{Y}{N}", "YNYNYY"],
  [O + "\\newcommand{\\e}{}\\newcommand{\\f}{ab}", "\\ifdefempty{\\e}{Y}{N}\\ifdefempty{\\f}{Y}{N}\\ifdef{\\f}{Y}{N}\\ifundef{\\nosuch}{Y}{N}\\ifcsdef{f}{Y}{N}\\ifcsundef{nosuch}{Y}{N}\\ifdefvoid{\\e}{Y}{N}\\ifdefstring{\\f}{ab}{Y}{N}\\ifcsstring{f}{x}{Y}{N}", "YNYYYYYYN"],
  [O, "\\ifnumcomp{3}{>}{2}{Y}{N}\\ifnumequal{3}{4}{Y}{N}\\ifnumless{1}{2}{Y}{N}\\ifnumgreater{1}{2}{Y}{N}\\ifnumodd{3}{Y}{N}", "YNYNY"],
  [O + "\\newcommand{\\w}{a}", "\\appto\\w{b}\\preto\\w{c}\\w{\\appto\\w{d}\\w}{\\gappto\\w{e}}\\w", "cabcabdcabe"],
  [O, "\\csdef{x1}{one}\\csuse{x1}\\csuse{nosuch}. \\newrobustcmd{\\y}[1]{<#1>}\\y{z}\\renewrobustcmd{\\y}{w}\\y", "one. <z>w"],
  [O, "\\renewcommand*{\\do}[1]{(#1)}\\docsvlist{a, b,{c,d},,e} \\newcommand{\\h}[1]{[#1]}\\forcsvlist{\\h}{1,2}", "(a)(b)(c,d)(e) [1][2]"],
  [O, "\\ifdef{\\textbf}{Y}{N}\\ifcsdef{section}{Y}{N}\\ifundef{\\emph}{Y}{N}", "YYN"],
  ["", "\\newcount\\i \\i=0 \\loop\\advance\\i 1 \\ifnum\\i=2 two \\else x \\fi\\ifnum\\i<3 \\repeat", "x two x"],
  [I, "\\newcommand{\\gr}[1]{\\ifthenelse{\\equal{#1}{}}{none}{got #1}}\\gr{}, \\gr{a b}", "none, got a b"],
  ["", "\\begin{tabular}{l}\\MakeUppercase{a} \\\\ \\uppercase{b}\\end{tabular}", "A B"],
  // (a review's: names and numbers expanded, tests that expand, whose a name is, a test or a list that ends early)
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\isfoo}{\\equal{a}{a}}\\ifthenelse{\\isfoo}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\isfoo}{\\value{a}=0}\\ifthenelse{\\isfoo}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\not{\\value{a}<0}}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\not\\(\\value{a}<0\\)}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\value{a}=1\\or\\value{a}=0}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{1=1\\or1=1\\and1=2}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "{\\global\\toggletrue{t}}\\iftoggle{t}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "{\\toggletrue{t}}\\iftoggle{t}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "{\\setbool{sol}{true}}\\ifbool{sol}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newboolean{b}{\\setboolean{b}{true}}\\ifthenelse{\\boolean{b}}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\stepcounter{a}\\csdef{ans-1}{42}\\csuse{ans-\\arabic{a}}", "42"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newtoks\\rows\\rows={}\\rows=\\expandafter{\\the\\rows a}\\rows=\\expandafter{\\the\\rows b}\\the\\rows. \\newtoks\\tb\\tb=\\rows\\the\\tb.", "ab. ab."],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\makeatletter\\@tempcnta=0 \\loop\\ifnum\\@tempcnta<3 x\\advance\\@tempcnta by 1 \\repeat After", "xxxAfter"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\makeatletter\\count@=0 \\loop\\ifnum\\count@<3 x\\advance\\count@ by 1 \\repeat After", "xxxAfter"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifdef{\\chapter}{Y}{N}\\ifdef{\\href}{Y}{N}\\ifdef{\\textcolor}{Y}{N}\\ifdef{\\text}{Y}{N}\\ifdef{\\mathbb}{Y}{N}\\ifdef{\\R}{Y}{N}\\ifdef{\\section}{Y}{N}\\ifdef{\\parindent}{Y}{N}\\ifdef{\\item}{Y}{N}\\ifdef{\\LaTeX}{Y}{N}\\ifdef{\\alpha}{Y}{N}\\ifcsdef{itemize}{Y}{N}\\ifcsdef{equation}{Y}{N}\\ifcsdef{enditemize}{Y}{N}\\ifcsdef{align}{Y}{N}\\ifcsdef{proof}{Y}{N}", "NNNNNNYYYYYYYYNN"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\setcounter{k}{4}\\ifnumcomp{\\value{k}+1}{=}{5}{Y}{N}\\ifnumequal{2*3}{6}{Y}{N}\\ifnumgreater{10-3}{5}{Y}{N}\\ifnumodd{1+1}{Y}{N}", "YYYN"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\toggletrue{t}\\edef\\x{\\iftoggle{t}{A}{B}}\\togglefalse{t}\\x", "A"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\booltrue{sol}\\MakeUppercase{homework \\ifbool{sol}{solutions}{questions}} \\csdef{x}{zz}\\MakeUppercase{\\csuse{x}}", "HOMEWORK SOLUTIONS ZZ"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\equal{\\iftoggle{t}{x}{y}}{y}}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\h}[1]{(#1)}\\forcsvlist{\\h}{{a,b},c, d ,}", "(a,b)(c)(d )"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\stepcounter{a}\\newtoggle{q1}\\toggletrue{q\\arabic{a}}\\iftoggle{q\\arabic{a}}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\csdef{l1}{x}\\stepcounter{a}\\csappto{l\\arabic{a}}{y}\\csuse{l1}", "xy"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\whiledo{\\value{a}<3}{\\arabic{a}\\stepcounter{a}}.", "012."],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\csuse{LaTeX}|\\csuse{nope}|\\csuse{S}|$\\csuse{alpha}$", "LaTeX||§|α"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\g}[1]{\\ifthenelse{#1=1\\or#1=2}{Y}{N}}\\g{2}\\g{1}\\g{3}", "YYN"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\h}[1]{[#1]}\\newcommand{\\kk}[1]{(\\forcsvlist{\\h}{#1})}\\forcsvlist{\\kk}{{a,b},c}", "([a][b])([c])"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\nm}{out}{\\global\\toggletrue{t}\\renewcommand{\\nm}{in}}\\nm\\iftoggle{t}{Y}{N}", "outY"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newtoks\\rows\\newcount\\i\\i=1 \\loop\\rows=\\expandafter{\\the\\rows a & b \\\\}\\advance\\i 1 \\ifnum\\i<4 \\repeat\\begin{tabular}{ll}\\the\\rows\\end{tabular}", "a b a b a b"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\toggletrue{t}\\setcounter{section}{\\iftoggle{t}{4}{5}}\\thesection", "4"],
  ["\\newcounter{pc}\\setcounter{pc}{2}\\makeatletter\\def\\pp{\\count@=\\z@ \\loop x\\the\\count@ \\ifnum\\count@<\\value{pc}\\advance\\count@\\@ne \\repeat}\\makeatother", "\\pp.", "x0x1x2."],
  ["", "\\makeatletter\\newcount\\n \\n=\\tw@ \\advance\\n\\@ne \\multiply\\n\\thr@@ \\advance\\n\\m@ne \\the\\n,\\number\\sixt@@n,\\number\\@cclv,\\number\\@cclvi", "8,16,255,256"],
  ["", "\\newcount\\n\\newcount\\f \\n=0 \\f=0 \\loop\\advance\\n1 \\ifnum\\n=60 \\f=\\n\\fi\\ifnum\\f=0 \\repeat \\the\\f", "60"],
  [I + "\\newcounter{n}\\newboolean{found}", "\\whiledo{\\not\\boolean{found}}{\\stepcounter{n}\\ifthenelse{\\value{n}=40}{\\setboolean{found}{true}}{}}\\arabic{n}", "40"],
  // (the document's own names stay its own; without the package they are unknown, as in LaTeX)
  ["\\newcommand{\\iftoggle}[1]{mine #1}", "\\iftoggle{x}", "mine x"],
];
const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n";
const text = (r) => r.chunks.join(" ").replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<math[^]*?<\/math>/g, "").replace(/&lt;/g, "‹").replace(/&gt;/g, "›").replace(/<[^>]+>/g, "").replace(/‹/g, "<").replace(/›/g, ">").trim();
const bare = (s) => s.normalize("NFC").replace(/[\s\u200b]+/g, "");
const fails = []; let checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails.push(name + ": " + JSON.stringify(got)); };
// (before the chunk: asked for by a document that needs it, whatever it is called; not by another)
const need = (pre, body) => !!new Engine({}).update(doc(pre, body), {}).needProgramming;
check("asked for", need("", "\\uppercase{a}") && need("\\newcount\\n", "x") && need(I, "x") && need("\\def\\u{\\usepackage}\\u{etoolbox}", "x") && need("\\newcommand{\\m}{\\ifmmode a\\else b\\fi}", "\\m") && need("\\newcommand{\\m}{\\ensuremath{x}}", "\\m"), null);
check("not asked for", !need("\\usepackage{amsmath}\\newcounter{n}\\newif\\ifx\\newcommand{\\loop}{a}", "\\loop \\verb|\\newcount|"), null);
check("preloaded", declaresProgramming(doc(I, "")) && declaresProgramming("\\newcount\\n") && declaresProgramming("\\ifmmode a") && declaresProgramming("\\ensuremath{x}") && !declaresProgramming("\\newcounter{n}\\looping"), null);
const e = new Engine({}), D = doc("", "\\MakeUppercase{a}"), failed = await withChunks(e.update(D, {}), { programming: () => Promise.reject(new Error("offline")) }, () => e.update(D, {}));
check("a failed fetch is said", /TeX programming .* could not be loaded \(offline\)/.test(failed.chunks.join("")), failed.chunks);
const again = await withChunks(new Engine({}).update(D, {}), { programming: async () => installProgramming(programmingCode) }, () => e.update(D, {}));
check("then the same text with it", text(again) === "A" && !again.needProgramming, again.chunks);
for (const [pre, body, want] of CASES) {
  const r = new Engine({}).update(doc(pre, body), {}), got = text(r);
  check(pre + " | " + body, bare(got) === bare(want) && !r.problems.some((p) => p.kind !== "quietpackage"), [want, got, r.problems.map((p) => p.name ?? p.kind)]);
}
// (half typed, or a test this machine can't decide: what follows stays)
for (const body of ["\\ifthenelse{\\equal{a}}{yes}{no}", "\\ifthenelse{\\isodd}{yes}{no}", "\\ifthenelse{\\boolean}{yes}{no}", "\\ifthenelse{\\value{section}}{yes}{no}", "\\ifthenelse{1=2}{abc", "\\ifthenelse{1=1", "\\iftoggle{x}{a", "\\newcount\\n \\loop a \\advance\\n1 \\ifnum\\n<3", "\\loop\\ifnum\\nosuch<3 x\\repeat", "\\newlength{\\dd}\\loop\\ifdim\\dd<3pt x\\repeat", "\\whiledo{1=1}{a", "\\whiledo{\\lengthtest{1pt<2pt}}{a}"]) {
  const h = text(new Engine({}).update(doc(B, "First " + body + "\n\nLater text."), {}));
  check("what follows stays: " + body, h.includes("First") && h.includes("Later text.") && !h.includes("Expansion stopped"), h.slice(0, 300));
}
for (const [body, name] of [["Text\\label{a}. \\ifthenelse{\\pageref{a}>5}{far}{near}", "pageref"], ["\\ifthenelse{\\lengthtest{1pt<2pt}}{a}{b}", "lengthtest"], ["\\newcount\\n\\loop\\ifnum\\nosuch<3 x\\repeat", "loop"], ["\\newcount\\n\\loop x\\n=0 \\ifnum\\n<3 \\repeat", "loop"], ["\\newcounter{n}\\whiledo{\\value{n}<3}{x}", "whiledo"]]) { const r = new Engine({}).update(doc(B, body), {}); check("said: " + name, r.problems.some((p) => p.name === name), r.problems); }
{
  const r = new Engine({}).update(doc("", "\\newcount\\i \\loop a\\ifnum\\i<5 \\repeat\n\nLater text."), {}), t = text(r);
  check("a loop that never ends is stopped, and the rest is there", t.includes("Later text.") && !t.includes("Expansion stopped") && r.problems.some((p) => p.name === "loop"), t.slice(0, 200));
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ").slice(0, 6000)}` : `ok: TeX programming in a document, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
