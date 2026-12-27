// ci: web-browser/board-unit.2 order=133 runner=bun
// The kernel's internals a preamble uses between \makeatletter and \makeatother, and a few package commands, as LaTeX2e
// documents them: none printed as text. \@startsection makes the heading it names (its style on the title, run in when
// its afterskip is not above zero); \@plus, \@minus and \z@ are glue's words and zero; \g@addto@macro adds to a macro;
// \@for runs its body for each item; \Needspace and \fontencoding take their argument silently; \hyperlink links to
// \hypertarget's and \MakeLinkTarget*'s targets.
//   bun web/latex/test-latex-kernel-internals.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLists, installLengths, installInternals } from "./engine/render.mjs";
installInternals(await import("./engine/internals.mjs"));
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
installLists(await import("./engine/lists.mjs"));
import { safePreviewHtml } from "../safe-preview.ts";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (pre, body) => new Engine({}).update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join("");
const text = (h) => h.replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
// (what the page shows that a reader would take for TeX: a backslash, or the internals' names)
const leaks = (h) => /\\|@startsection|@plus|@minus|z@/.test(text(h));
// (what the page shows: the preview's HTML after the page's own sanitizer, safe-preview.ts, which keeps only its ids)
const page = (pre, body) => safePreviewHtml(doc("\\usepackage{hyperref}\\makeatletter" + pre + "\\makeatother", "\\makeatletter " + body + "\\makeatother"));
const ids = (h) => (h.match(/ id="h[tl]-[^"]*"/g) ?? []).map((x) => x.slice(5, -1));
const hrefs = (h) => (h.match(/ href="#h[tl]-[^"]*"/g) ?? []).map((x) => x.slice(8, -1));

// ---- \@startsection: a \paragraph made by it, run in (negative afterskip), its style on the title
{
  const pre = "\\makeatletter\n\\renewcommand{\\paragraph}{\\@startsection{paragraph}{4}%\n  \\z@{.5\\baselineskip \\@plus .25\\baselineskip \\@minus .15\\baselineskip}%\n  {-.5em}{\\normalfont\\bfseries}}\n\\makeatother";
  const h = doc(pre, "Before.\n\n\\paragraph{Sample heading.} Body text follows.");
  check(!leaks(h), "\\@startsection{paragraph}...: nothing of it printed", text(h));
  check(/<span class="runin"[^>]*><span class="b">Sample heading\.<\/span><\/span>\s+Body text follows\./.test(h), "a run-in heading in bold, the text after it on its line", h.slice(h.indexOf("Before")));
  const st = doc(pre, "\\paragraph*{Starred.} Body.");
  check(/<span class="runin"[^>]*><span class="b">Starred\.<\/span><\/span>\s+Body\./.test(st), "\\paragraph* made by \\@startsection: run in too", text(st));
}
// ---- \@startsection: a positive afterskip a heading of its own; the level's heading for a name that isn't one
{
  const h = doc("\\makeatletter\\renewcommand{\\paragraph}{\\@startsection{paragraph}{4}{\\z@}{1ex}{1ex \\@plus .2ex}{\\itshape}}\\makeatother", "\\paragraph{Display heading} Body.");
  check(/<h5 id="[^"]*"><span class="it">Display heading<\/span><\/h5>/.test(h) && !leaks(h), "afterskip 1ex: a heading of its own (h5), in italics", h.slice(h.indexOf("Display") - 80, h.indexOf("Display") + 60));
  const z = doc("\\makeatletter\\renewcommand{\\subsection}{\\@startsection{subsection}{2}{\\z@}{1ex}{\\z@}{\\bfseries}}\\makeatother", "\\section{One}\\subsection{Two} Body.");
  check(/<span class="runin"[^>]*>1\.1 <span class="b">Two<\/span><\/span>\s+Body\./.test(z), "afterskip \\z@: run in, numbered as a subsection", text(z));
  const lv = doc("\\makeatletter\\newcommand{\\myhead}{\\@startsection{myhead}{1}{\\z@}{1ex}{1ex}{\\bfseries}}\\makeatother", "\\myhead{Level one} Body.");
  check(/<h2 id="[^"]*">.*Level one.*<\/h2>/.test(lv) && !leaks(lv), "an unknown name: its level's heading (1, a section)", lv.slice(lv.indexOf("Level") - 120, lv.indexOf("Level") + 40));
}
// ---- \@plus, \@minus, \z@ in a length: read as glue, nothing printed
{
  const h = doc("\\makeatletter\\setlength{\\parskip}{\\z@ \\@plus 1pt \\@minus 1pt}\\makeatother", "Some text.");
  check(text(h) === "Some text.", "\\setlength{\\parskip}{\\z@ \\@plus 1pt \\@minus 1pt}: nothing printed", text(h));
  const b = doc("", "\\makeatletter\\vskip 2pt\\@plus 1pt\\@minus 1pt\\makeatother\\par Words.");
  check(text(b) === "Words.", "\\vskip 2pt\\@plus 1pt\\@minus 1pt in the body: nothing printed", text(b));
}
// ---- the glue after \vskip ends where the dimension does (#13720): \z@ eats the space after it, so the word after it
//      is right after 0pt and is text; \z@\@plus 1pt glue
{
  const a = doc("", "\\makeatletter A.\\vskip\\z@ B.\\makeatother");
  check(/B\.$/.test(text(a)) && text(a).startsWith("A."), "A.\\vskip\\z@ B.: B. kept", text(a));
  const b = doc("", "\\makeatletter A.\\vskip\\z@\\@plus 1pt C.\\makeatother");
  check(/^A\.\s*C\.$/.test(text(b)), "\\vskip\\z@\\@plus 1pt C.: glue, then C.", text(b));
  const c = doc("", "A.\\vskip 0ptD. \\hskip 1em plus 2fil minus 1ptE.");
  check(/^A\.\s*D\. E\.$/.test(text(c)), "\\vskip 0ptD.: D. kept; \\hskip 1em plus 2fil minus 1ptE.: E. kept", text(c));
}
// ---- \g@addto@macro: the tokens added at the end of a macro (and of an undefined one, which starts empty)
{
  const h = doc("\\makeatletter\\newcommand{\\greet}{Hello}\\g@addto@macro\\greet{ world}\\g@addto@macro\\fresh{New}\\makeatother", "\\greet. \\fresh.");
  check(text(h) === "Hello world. New.", "\\g@addto@macro\\greet{ world}: Hello world; an undefined macro: New", text(h));
  const g = doc("\\makeatletter\\def\\acc{A}{\\g@addto@macro\\acc{B}}\\makeatother", "\\acc.");
  check(text(g) === "AB.", "\\g@addto@macro is global: B kept after the group", text(g));
}
// ---- \@for: the body once for each item, \x each item; a macro holding the list; an empty list
{
  const h = doc("", "\\makeatletter\\@for\\x:=red,green,blue\\do{[\\x]}\\makeatother");
  check(text(h) === "[red][green][blue]", "\\@for\\x:=red,green,blue\\do{[\\x]}", text(h));
  const op = doc("\\makeatletter\\newcommand{\\lst}[1][red]{#1,blue}\\makeatother", "\\makeatletter\\@for\\x:=\\lst\\do{[\\x]}\\makeatother");
  check(text(op) === "[red,blue]", "\\@for over a macro with an optional argument: one item, as pdflatex (#13759)", text(op));
  // (that item is not the macro itself: the loop's variable or its body can define it again, each as pdflatex)
  for (const [n, body, want] of [["[1]", "\\@for\\lst:=\\lst\\do{[\\lst]}", "[red]"], ["[1]", "\\@for\\x:=\\lst\\do{\\def\\lst{green}[\\x]}", "[red]"], ["[1]", "\\@for\\x:=\\lst,b\\do{[\\x]}", "[red][b]"],
    ["[1]", "\\@for\\x:=\\lst[c],b\\do{[\\x]}", "[c][b]"], ["[2]", "\\@for\\x:=\\lst{q}\\do{[\\x]}", "[redq]"]]) {
    const g = text(doc("\\newcommand{\\lst}" + n + "[red]{" + (n === "[2]" ? "#1#2" : "#1") + "}", "\\makeatletter" + body + "\\makeatother"));
    check(g === want, body + " gives " + want, g);
  }
  for (const r of ["floatsep", "medskipamount", "bigskipamount", "textfloatsep", "intextsep", "dblfloatsep", "dbltextfloatsep", "topsep"]) { const g = text(doc("", "Width\\hskip\\" + r + " plus 1 inch.")); check(g.endsWith("plus 1 inch."), "\\hskip\\" + r + " takes no plus after it", g); }
  const gl = text(doc("", "Width\\hskip\\parskip plus 1 inch.")), dm = text(doc("", "A\\hskip\\textwidth plus 1fil B"));
  check(gl.endsWith("plus 1 inch.") && dm.replace(" ", "") === "AB", "a glue register takes no plus after it, a dimension does (#13760)", [gl, dm]);
  const m = doc("", "\\makeatletter\\def\\lst{a,{b,c},d}\\@for\\x:=\\lst\\do{(\\x)}\\makeatother");
  check(text(m) === "(a)(b,c)(d)", "\\@for over a macro's list, a braced item one item", text(m));
  const e = doc("", "\\makeatletter\\def\\lst{}X\\@for\\x:=\\lst\\do{(\\x)}Y\\makeatother");
  check(text(e) === "XY", "\\@for over an empty list: no run", text(e));
}
// ---- \let\cmd\@gobble, and a class's title macros redefined in the preamble: nothing printed
{
  const h = doc("\\title{A Title}\\author{Someone}\\makeatletter\\let\\saved@title\\@settitle\\renewcommand{\\@settitle}{\\saved@title}\\g@addto@macro\\@maketitle{\\vskip-10pt}\\renewcommand{\\@setauthors}{\\begingroup\\centering\\authors\\par\\endgroup}\\makeatother",
    "\\makeatletter\\begingroup\\let\\uppercasenonmath\\@gobble\\uppercasenonmath{gone}\\maketitle\\endgroup\\makeatother Text.");
  check(!leaks(h) && /A Title/.test(text(h)) && /Text\.$/.test(text(h)) && !/gone/.test(text(h)), "title macros redefined, \\let\\x\\@gobble: no internals printed, the gobbled argument gone", text(h));
}
// ---- needspace's \Needspace and \needspace, NFSS's \fontencoding: their argument taken, nothing printed
{
  const h = doc("\\usepackage{needspace}", "One.\n\n\\Needspace{20\\baselineskip}\nTwo. \\needspace{3\\baselineskip}Three. \\Needspace*{2\\baselineskip}Four. {\\fontencoding{OT1}\\selectfont Five.}");
  check(text(h) === "One.Two. Three. Four. Five.", "\\Needspace, \\needspace, \\Needspace*, \\fontencoding: silent", text(h));
}
// ---- \hyperlink to \hypertarget's and \MakeLinkTarget*'s targets, on the page (after its sanitizer); \MakeLinkTarget{counter}
//      silent (Codex #13718 round 1, items 2 to 5)
{
  const h = page("", "See \\hyperlink{fig.one}{the drawing}. \\MakeLinkTarget*{fig.one}Drawn. \\hypertarget{t:2}{Here}. \\hyperlink{t:2}{back} \\MakeLinkTarget[p]{section}End.");
  check(JSON.stringify(ids(h)) === '["ht-fig_2e_one","ht-t_3a_2"]' && JSON.stringify(hrefs(h)) === '["ht-fig_2e_one","ht-t_3a_2"]', "\\hyperlink{fig.one} and {t:2}: their targets' ids kept on the page, each link to its own", { ids: ids(h), hrefs: hrefs(h) });
  check(/<span id="ht-fig_2e_one"><\/span>Drawn\./.test(h) && /<span id="ht-t_3a_2"><\/span>Here/.test(h), "the targets where they were set", h.slice(0, 400));
  check(text(h) === "See the drawing. Drawn. Here. back End.", "the text only: no names printed", text(h));
  const d = page("", "\\hypertarget{a b}{X}\\hypertarget{a b}{Y}\\hypertarget{a_20b}{W}\\hyperlink{a\"b}{Z}");
  check(JSON.stringify(ids(d)) === '["ht-a_20_b","ht-a_5f_20b"]' && JSON.stringify(hrefs(d)) === '["ht-a_22_b"]', "names' other characters as codes, _ too (a b and a_20b two names); a second target of a name not a second id", ids(d));
  // (a target in a heading: the contents' copy of the title without it, the link to the heading)
  const t = page("", "\\tableofcontents\\newpage\\section[Short]{\\hypertarget{foo}{Heading}}Body. \\hyperlink{foo}{Go}");
  check(JSON.stringify(ids(t)) === '["ht-foo"]' && /<h2[^>]*>(?:(?!<\/h2>)[\s\S])*<span id="ht-foo">/.test(t), "\\hypertarget in a \\section: one target, in the heading, not the contents", t.slice(0, 600));
  // (a saved box never used: its target not the name's)
  const b = page("", "\\newsavebox{\\mybox}\\sbox{\\mybox}{\\hypertarget{foo}{Hidden}}\\hypertarget{foo}{Here}. \\hyperlink{foo}{Go}");
  check(/<span id="ht-foo"><\/span>Here/.test(b) && ids(b).length === 1, "a target in an unused saved box: the shown one keeps the name", b.slice(0, 400));
  // (long names: distinct, never cut to one)
  const L = page("\\edef\\prefix{" + "a".repeat(200) + "}", "\\hypertarget{\\prefix X}{One}\\newpage\\hypertarget{\\prefix Y}{Two}\\hyperlink{\\prefix Y}{Go}");
  const [i1, i2] = ids(L);
  check(ids(L).length === 2 && i1 !== i2 && hrefs(L)[0] === i2 && /^hl-[\w-]+$/.test(i2), "two 201-character names: two ids, the link to the second", { ids: ids(L), hrefs: hrefs(L) });
}
// ---- the glue scanner: a kern takes no stretch, a skip one plus and one minus, a scaled register a dimension
//      (Codex #13718 round 1, items 1 and 10)
{
  check(text(doc("", "Pay 5\\kern0pt plus2 dollars.")) === "Pay 5plus2 dollars.", "Pay 5\\kern0pt plus2 dollars.: plus2 kept", text(doc("", "Pay 5\\kern0pt plus2 dollars.")));
  const two = text(doc("", "A.\\vskip 2pt plus 1pt plus3 points."));
  check(/^A\.\s*plus3 points\.$/.test(two), "\\vskip 2pt plus 1pt plus3 points.: the second plus kept", two);
  for (const [src, what] of [["A.\\makeatletter\\vskip\\z@\\@plus .5\\baselineskip\\@minus .25\\baselineskip\\makeatother\\par B.", "\\vskip\\z@\\@plus .5\\baselineskip\\@minus .25\\baselineskip"],
    ["A.\\vskip 0pt plus .5\\baselineskip minus .25\\baselineskip\\par B.", "\\vskip 0pt plus .5\\baselineskip minus .25\\baselineskip"],
    ["A.\\vskip 1fil\\par B.", "no unit fil in a skip's own amount: 1fil kept"]]) {
    const t = text(doc("", src));
    check(what.startsWith("no unit") ? /fil/.test(t) : /^A\.\s*B\.$/.test(t), what, t);
  }
}
// ---- \@startsection: a heading counted by its own counter; numbered only to secnumdepth; its afterskip expanded;
//      its style given the whole title (Codex #13718 round 1, items 6 to 9)
{
  const c = text(doc("\\makeatletter\\newcounter{hsec}\\def\\hsecmark#1{}\\def\\hsec{\\@startsection{hsec}{1}{0pt}{1ex}{1ex}{}}\\makeatother", "\\section{One}\\hsec{Two}\\label{h}\\section{Three} Ref: \\ref{h}"));
  check(c.replace(/\s/g, "") === "1One1Two2ThreeRef:1", "a counter of its own (hsec): 1 One, 1 Two, 2 Three, Ref: 1", c);
  const d = doc("\\makeatletter\\def\\p{\\@startsection{paragraph}{4}{0pt}{1ex}{-1em}{}}\\makeatother", "\\p{A} Body.\\setcounter{secnumdepth}{4}\\p{B} Body.");
  check(/0\.0\.0\.1 B/.test(text(d)) && !/0\.0\.0\.2/.test(text(d)), "past secnumdepth not counted: B is 0.0.0.1", text(d));
  for (const [after, what] of [["\\gap", "a macro for -1em"], ["\\z@ plus 1pt", "\\z@ plus 1pt"]]) {
    const r = doc("\\makeatletter\\def\\gap{-1em}\\def\\p{\\@startsection{paragraph}{4}{0pt}{1ex}{" + after + "}{}}\\makeatother", "\\p{Title} Body.");
    check(/<span class="runin"[^>]*>Title<\/span>\s*Body\./.test(r), "afterskip " + what + ": run in", r);
  }
  const it = doc("\\makeatletter\\def\\f{\\@startsection{section}{1}{0pt}{1ex}{1ex}{\\textit}}\\makeatother", "\\f{Test title} Body.");
  check(/<span class="it">Test title<\/span><\/h2>/.test(it), "style \\textit: the whole title in italics", it);
}
// ---- \g@addto@macro with a braced macro; \@for as the kernel's: the list's first token expanded once, braces of a
//      lone group off, spaces kept, \x then \@nil; a large body run, not a crash (Codex #13718 round 1, items 11 to 15)
{
  check(text(doc("\\makeatletter\\def\\foo{A}\\g@addto@macro{\\foo}{B}\\makeatother", "\\foo.")) === "AB.", "\\g@addto@macro{\\foo}{B}: AB.", null);
  const f = (body) => text(doc("", "\\makeatletter " + body + "\\makeatother"));
  for (const [body, want] of [["\\def\\lst{a,b}\\@for\\x:=\\lst,c\\do{[\\x]}", "[a][b][c]"], ["\\def\\lst#1{#1,b}\\@for\\x:=\\lst{a}\\do{[\\x]}", "[a][b]"],
    ["\\@for\\x:={a,b},{c,d}\\do{\\@for\\y:=\\x\\do{[\\y]}}", "[a][b][c][d]"], ["\\@for\\x:={a,b}\\do{[\\x]}", "[a][b]"],
    ["\\@for\\x:= a, b,c\\do{[\\x]}", "[ a][ b][c]"], ["\\def\\endtest{\\@nil}\\@for\\x:=a,b\\do{[\\x]}\\ifx\\x\\endtest End\\else Other\\fi", "[a][b]End"],
    ["\\@for\\x:=a,b\\do{\\@gobble{" + ("x".repeat(99) + "\n").repeat(10500) + "}[\\x]}", "[a][b]"]]) {
    const got = f(body);
    check(got === want, "\\@for: " + (body.length > 90 ? body.slice(0, 40) + "... (a 1 MB body)" : body) + " gives " + want, got.slice(0, 200));
  }
}
// ---- the retried Codex review of 5a0e5483 (a to d, and its overlaps) and the test review's rows at 89c74019
{
  const f = (pre, body) => text(doc("\\usepackage{hyperref}\\makeatletter" + pre + "\\makeatother", "\\makeatletter " + body + "\\makeatother"));
  // (\z@ a zero register: a number where TeX wants one, a dimension where it wants one, never text)
  check(f("", "\\ifnum\\z@>1 Wrong\\else Right\\fi. Count \\number\\z@.") === "Right. Count 0.", "\\ifnum\\z@>1 ... \\number\\z@: Right. Count 0.", f("", "\\ifnum\\z@>1 Wrong\\else Right\\fi. Count \\number\\z@."));
  check(f("", "A\\kern\\z@ Word. B\\hskip-\\z@ More.") === "AWord. BMore.", "\\kern\\z@ Word: the word kept", f("", "A\\kern\\z@ Word. B\\hskip-\\z@ More."));
  // (\hyperlink's name read before expansion: \key is the name)
  const k = page("\\def\\key{abc}", "\\hyperlink\\key{Go}\\hypertarget{abc}{Here}");
  check(text(k) === "GoHere" && JSON.stringify(hrefs(k)) === '["ht-abc"]' && JSON.stringify(ids(k)) === '["ht-abc"]', "\\hyperlink\\key{Go}: Go links to abc", { t: text(k), ids: ids(k), hrefs: hrefs(k) });
  check(f("\\def\\enc{OT1}", "\\fontencoding\\enc\\selectfont Words.") === "Words.", "\\fontencoding\\enc: nothing printed", f("\\def\\enc{OT1}", "\\fontencoding\\enc\\selectfont Words."));
  // (\@startsection's level numbers it: {paragraph}{2} at secnumdepth 3 is 0.0.0.1)
  check(/^0\.0\.0\.1 ?Title/.test(f("", "\\@startsection{paragraph}{2}{0pt}{1ex}{1ex}{}{Title} Body.")), "\\@startsection{paragraph}{2}: numbered 0.0.0.1", f("", "\\@startsection{paragraph}{2}{0pt}{1ex}{1ex}{}{Title} Body."));
  check(f("", "\\@for\\x:=1,{2},3\\do{\\ifnum\\x>1 Y\\else N\\fi}") === "NYY", "\\@for\\x:=1,{2},3: NYY", f("", "\\@for\\x:=1,{2},3\\do{\\ifnum\\x>1 Y\\else N\\fi}"));
  const c7 = f("\\newcounter{foo}\\setcounter{foo}{6}\\def\\foomark#1{}", "\\@startsection{foo}{1}{0pt}{1ex}{1ex}{}{Title}\\label{x}See \\ref{x}. \\section{Next}");
  check(/^7 ?Title ?See 7\. ?1 ?Next$/.test(c7), "a counter of its own set to 6: 7 Title, See 7., 1 Next", c7);
  // (a counter of its own past secnumdepth: not stepped, so the first numbered one is 1)
  const c8 = f("\\newcounter{foo}\\def\\foomark#1{}\\def\\fh{\\@startsection{foo}{4}{0pt}{1ex}{1ex}{}}", "\\fh{A}\\fh{B}\\setcounter{secnumdepth}{4}\\fh{C} Body.");
  check(/1 ?C/.test(c8) && !/[23] ?C/.test(c8), "\\@startsection past secnumdepth: its counter not stepped (C is 1)", c8);
  const fm = doc("\\makeatletter\\def\\fmt#1{(#1)}\\makeatother", "\\makeatletter\\@startsection{paragraph}{4}{0pt}{1ex}{-1em}{\\fmt}{Alpha Beta}\\makeatother Body.");
  check(/\(Alpha Beta\)/.test(text(fm)), "a style taking an argument: (Alpha Beta)", text(fm));
  const cm = doc("", "\\makeatletter\\@startsection{paragraph}{4}{0pt}{1ex}{0,5em}{}{Title}\\makeatother Body.");
  check(/<h5[^>]*>Title<\/h5>/.test(cm), "afterskip 0,5em (a comma for the point): a heading of its own", cm);
  // (a kern takes no stretch even with a unit; an amount without a unit is not read)
  check(text(doc("", "Pay 5\\kern0pt plus2pt dollars.")) === "Pay 5plus2pt dollars.", "\\kern0pt plus2pt: plus2pt kept", text(doc("", "Pay 5\\kern0pt plus2pt dollars.")));
  check(text(doc("", "A.\\hskip 3 cats.")) === "A. 3 cats." || text(doc("", "A.\\hskip 3 cats.")) === "A.3 cats.", "\\hskip 3 cats.: no unit, the 3 not read as an amount", text(doc("", "A.\\hskip 3 cats.")));
}
// ---- Codex #13718 final round: a counter of its own printed by \the<counter>, reset within sections
{
  const pre = "\\makeatletter\\newcounter{exercise}[section]\\renewcommand{\\theexercise}{\\thesection.\\arabic{exercise}}\\newcommand{\\exercisemark}[1]{}\\newcommand{\\exercise}{\\@startsection{exercise}{2}{0pt}{1ex}{1ex}{\\bfseries}}\\makeatother";
  const t = text(doc(pre, "\\section{Sums}\\exercise{Add}\\label{a}\n\\section{Products}\\exercise{Multiply}\\label{b}\nSee Exercises \\ref{a} and \\ref{b}."));
  check(/1\.1 ?Add/.test(t) && /2\.1 ?Multiply/.test(t) && /See Exercises 1\.1 and 2\.1\./.test(t), "\\theexercise = \\thesection.\\arabic{exercise}: 1.1 Add, 2.1 Multiply, refs 1.1 and 2.1", t);
}
{
  // (through the sectioning counters' own numbers: subsection, a book's chapter, an appendix's letter)
  const ex = (cls, lvl, parent, body) => text(new Engine({}).update("\\documentclass{" + cls + "}\n\\makeatletter\\newcounter{exercise}[" + parent + "]\\renewcommand{\\theexercise}{\\the" + parent + ".\\arabic{exercise}}\\newcommand{\\exercisemark}[1]{}\\newcommand{\\exercise}{\\@startsection{exercise}{" + lvl + "}{0pt}{1ex}{1ex}{}}\\makeatother\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join(""));
  const a = ex("article", 3, "subsection", "\\section{S}\\subsection{T}\\exercise{One}\\label{a}\\section{U}\\subsection{V}\\exercise{Two}\\label{b} Refs \\ref{a}, \\ref{b}.");
  check(/1\.1\.1 ?One/.test(a) && /2\.1\.1 ?Two/.test(a) && /Refs 1\.1\.1, 2\.1\.1\./.test(a), "\\thesubsection.\\arabic{exercise}: 1.1.1 and 2.1.1", a);
  const b = ex("book", 2, "section", "\\chapter{C}\\section{S}\\exercise{One}\\label{a}\\chapter{D}\\section{T}\\exercise{Two}\\label{b} Refs \\ref{a}, \\ref{b}.");
  check(/1\.1\.1 ?One/.test(b) && /2\.1\.1 ?Two/.test(b) && /Refs 1\.1\.1, 2\.1\.1\./.test(b), "a book: \\thesection is chapter.section, 1.1.1 then 2.1.1", b);
  const ch = text(new Engine({}).update("\\documentclass{book}\n\\makeatletter\\newcounter{ex}[chapter]\\renewcommand{\\theex}{\\thechapter-\\arabic{ex}}\\newcommand{\\exmark}[1]{}\\newcommand{\\exh}{\\@startsection{ex}{1}{0pt}{1ex}{1ex}{}}\\makeatother\n\\begin{document}\n\\chapter{C}\\exh{One}\\chapter{D}\\exh{Two}\n\\end{document}\n", {}).chunks.join(""));
  check(/1-1 ?One/.test(ch) && /2-1 ?Two/.test(ch), "\\thechapter-\\arabic{ex}: 1-1 then 2-1", ch);
  // (a \thesection of the document's own: its definition, as pdfLaTeX prints it)
  const r = ex("article", 2, "section", "\\renewcommand{\\thesection}{\\Roman{section}}\\section{S}\\exercise{One}\\label{a}\\section{T}\\exercise{Two}\\label{b} Refs \\ref{a}, \\ref{b}.");
  check(/I\.1 ?One/.test(r) && /II\.1 ?Two/.test(r) && /Refs I\.1, II\.1\./.test(r), "\\thesection as \\Roman{section}: I.1 and II.1", r);
  const sp = ex("article", 2, "section", "\\section{S}\\exercise{One}\\label{a}\\setcounter{section}{0}\\renewcommand{\\thesection}{S\\arabic{section}}\\section{T}\\exercise{Two}\\label{b} Refs \\ref{a}, \\ref{b}.");
  check(/Refs 1\.1, S1\.1\./.test(sp), "\\thesection redefined as S\\arabic{section} midway: 1.1 then S1.1", sp);
  // (one counter model, as LaTeX's: a book's \chapter resets section under a document's own \thesection; \appendix
  //  letters the sections whatever \thesection was)
  const bk = ex("book", 2, "section", "\\renewcommand{\\thesection}{\\thechapter.\\arabic{section}}\\chapter{C}\\section{S}\\exercise{One}\\label{a}\\chapter{D}\\section{T}\\exercise{Two}\\label{b} Refs \\ref{a}, \\ref{b}.");
  check(/Refs 1\.1\.1, 2\.1\.1\./.test(bk), "a book, \\thesection as \\thechapter.\\arabic{section}: 1.1.1 then 2.1.1", bk);
  for (const [def, first] of [["\\arabic{section}", "1"], ["\\Roman{section}", "I"]]) {
    const ap = ex("article", 2, "section", "\\renewcommand{\\thesection}{" + def + "}\\section{S}\\exercise{One}\\label{a}\\appendix\\section{T}\\exercise{Two}\\label{b} Refs \\ref{a}, \\ref{b}.");
    check(new RegExp("Refs " + first + "\\.1, A\\.1\\.").test(ap), "\\thesection as " + def + ", then \\appendix: " + first + ".1 then A.1", ap);
  }
  const c = ex("article", 2, "section", "\\section{S}\\appendix\\section{A}\\exercise{One}\\label{a} Ref \\ref{a}.");
  check(/A\.1 ?One/.test(c) && /Ref A\.1\./.test(c), "after \\appendix: A.1", c);
}
// ---- a link's text sized once, as every span's (#9144): \large around \hyperlink or \hypertarget not applied again
//      inside it; a \small inside a \large link is 0.9 of the text, its size relative to the span's
{
  const L = (b) => doc("\\usepackage{hyperref}", b);
  check(/<span class="sz-large"><a class="ref" href="#ht-t">text<\/a><\/span>/.test(L("{\\large \\hyperlink{t}{text}}")), "{\\large \\hyperlink{t}{text}}: sized once", L("{\\large \\hyperlink{t}{text}}"));
  check(/<span class="sz-large"><span id="ht-u"><\/span>text<\/span>/.test(L("{\\large \\hypertarget{u}{text}}")), "{\\large \\hypertarget{u}{text}}: sized once", L("{\\large \\hypertarget{u}{text}}"));
  check(/<a class="ref" href="#ht-t"><span style="font-size:0\.7500em">text<\/span><\/a>/.test(L("{\\large \\hyperlink{t}{\\small text}}")), "{\\large \\hyperlink{t}{\\small text}}: 0.75 of \\large, 0.9 of the text", L("{\\large \\hyperlink{t}{\\small text}}"));
}

// ---- \refstepcounter: a \label after it is that counter's, its \the as LaTeX prints it, not the section's before it (#16825)
{
  const sh = (h) => text(h.replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, ""));
  const a = sh(doc("\\newcounter{ex}[section]\\renewcommand{\\theex}{\\thesection.\\arabic{ex}}", "\\section{X}\\refstepcounter{ex}\\label{e}After: $\\ref{e}$, \\ref{e}."));
  check(a.includes("After: 1.1, 1.1."), "\\refstepcounter{ex} then \\label: \\ref is \\theex, 1.1, in text and math", a);
  const b = sh(doc("\\newcounter{ex}\\renewcommand{\\theex}{\\Roman{ex}}", "\\refstepcounter{ex}\\refstepcounter{ex}\\label{e}See \\ref{e}."));
  check(b.includes("See II."), "\\theex as \\Roman: II", b);
  const c = sh(doc("\\newcounter{ex}", "\\section{S}\\label{s}\\refstepcounter{ex}\\refstepcounter{ex}\\label{e}[\\ref{s}][\\ref{e}]"));
  check(c.includes("[1][2]"), "a section's label before the \\refstepcounter stays the section's (1), the counter's after it (2)", c);
  const d = sh(doc("\\newcounter{ex}[section]\\renewcommand{\\theex}{\\thesection.\\arabic{ex}}", "\\section{X}\\refstepcounter{ex}\\refstepcounter{ex}\\label{e}\\section{Y}\\refstepcounter{ex}\\label{f}[\\ref{e}][\\ref{f}]"));
  check(d.includes("[1.2][2.1]"), "reset within its section: 1.2, then 2.1", d);
  // (round 1 of its review: local to its group or environment, as \@currentlabel is; a counter the renderer numbers
  //  itself left to it; a negative value; in math; a \the naming an item's counter, the renderer's value)
  const E = "\\refstepcounter{ex}\\label{e}", R = "\\renewcommand{\\theex}{\\Roman{ex}}";
  const g1 = sh(doc("\\newcounter{ex}" + R, "\\section{X}{\\refstepcounter{ex}}\\label{e}[\\ref{e}]")), g2 = sh(doc("\\newcounter{ex}" + R, "\\section{X}\\begin{center}\\refstepcounter{ex}\\end{center}\\label{e}[\\ref{e}]"));
  check(g1.includes("[1]") && g2.includes("[1]"), "a \\refstepcounter in a group or an environment: the label after it the section's", [g1, g2]);
  const en = sh(doc("", "\\begin{enumerate}\\item A\\item B\\refstepcounter{enumi}\\label{e}\\item C\\end{enumerate}[\\ref{e}]"));
  check(en.includes("1.A2.B4.C[3]"), "\\refstepcounter{enumi}: a number passed over, the label its own, as pdflatex", en);
  const ng = sh(doc("\\newcounter{ex}", "\\setcounter{ex}{-2}" + E + "[\\ref{e}]"));
  check(ng.includes("[-1]") && !ng.includes("arabic"), "a negative value: -1", ng);
  const mt = sh(doc("\\newcounter{ex}", "$" + E + "x$[\\ref{e}]"));
  check(mt.includes("x[1]"), "a \\refstepcounter and \\label in math", mt);
  const it = sh(doc("\\newcounter{ex}\\renewcommand{\\theex}{\\theenumi.\\arabic{ex}}", "\\begin{enumerate}\\item A" + E + "\\end{enumerate}[\\ref{e}]"));
  check(it.includes("[1.1]"), "\\theenumi in \\theex: the item's number", it);
  // (round 2: \begingroup...\endgroup and a formula are groups too; \stepcounter{figure} steps the renderer's figures, so
  //  \thefigure in a \the and the next caption follow it, as in LaTeX)
  const bg = sh(doc("\\newcounter{ex}" + R, "\\section{X}\\begingroup\\refstepcounter{ex}\\label{e}x\\endgroup\\label{f}[\\ref{e}][\\ref{f}]"));
  const fm = sh(doc("\\newcounter{ex}" + R, "\\section{X}$\\refstepcounter{ex}\\label{e}x$\\label{f}[\\ref{e}][\\ref{f}]"));
  check(bg.includes("[I][1]") && fm.includes("[I][1]"), "a target set in \\begingroup...\\endgroup or in a formula ends with it", [bg, fm]);
  const pn = sh(doc("\\newcounter{panel}\\renewcommand{\\thepanel}{\\thefigure\\alph{panel}}", "\\begin{figure}\\stepcounter{figure}\\refstepcounter{panel}\\label{e}A \\refstepcounter{panel}\\label{f}B\\end{figure}[\\ref{e}][\\ref{f}]"));
  check(pn.includes("[1a][1b]"), "\\stepcounter{figure} then panels: 1a, 1b", pn);
  const cp = sh(doc("", "\\begin{figure}A\\caption{One}\\end{figure}\\stepcounter{figure}\\begin{figure}B\\caption{Two}\\end{figure}"));
  check(cp.includes("Figure 1: One") && cp.includes("Figure 3: Two"), "a caption after \\stepcounter{figure} is the one after it: Figure 3", cp);
  // (a heading of its own whose \the names \theequation: the renderer's equation number, no mark left in it)
  const hq = sh(doc("\\newcounter{ex}\\renewcommand{\\theex}{\\theequation.\\arabic{ex}}\\makeatletter\\newcommand{\\exmark}[1]{}\\newcommand{\\ex}{\\@startsection{ex}{2}{0pt}{1ex}{1ex}{\\bfseries}}\\makeatother", "\\begin{equation}a=b\\end{equation}\\ex{Title}\\label{e}[\\ref{e}]"));
  check(hq.includes("[1.1]") && !hq.includes("arabic"), "an \\@startsection heading over \\theequation: 1.1", hq);
  // (round 3: a command's argument is a group too; a counter reset by an item or a figure, whose number is the renderer's,
  //  left as before; a paragraph break is no group)
  const tb = sh(doc("\\newcounter{ex}" + R, "\\section{X}\\textbf{\\refstepcounter{ex}}\\label{e}[\\ref{e}]")), em = sh(doc("\\newcounter{ex}" + R, "\\section{X}\\emph{\\refstepcounter{ex}}\\label{e}[\\ref{e}]"));
  check(tb.includes("[1]") && em.includes("[1]"), "a \\refstepcounter in \\textbf or \\emph: the label after it the section's", [tb, em]);
  const ei = sh(doc("\\newcounter{ex}[enumi]", "\\begin{enumerate}\\item A\\refstepcounter{ex}\\end{enumerate}\\begin{enumerate}\\item B\\refstepcounter{ex}\\label{e}\\end{enumerate}[\\ref{e}]"));
  const fg = sh(doc("\\newcounter{ex}[figure]", "\\begin{figure}\\caption{A}\\refstepcounter{ex}\\caption{B}\\refstepcounter{ex}\\refstepcounter{ex}\\label{e}\\end{figure}[\\ref{e}]"));
  check(ei.includes("[1]") && fg.includes("[2]"), "a counter reset by [enumi] or [figure]: as before, 1 and 2", [ei, fg]);
  const pb = sh(doc("\\newcounter{ex}" + R, "\\section{X}\\refstepcounter{ex}\n\nText.\\label{e}[\\ref{e}]"));
  check(pb.includes("[I]"), "a paragraph break between: still the counter's", pb);
}

// (its font, around it in the field)
{
  const h = new Engine({}).update("\\documentclass{article}\n\\title{T \\textbf{\\today}}\\author{A}\\date{\\emph{\\today}}\\renewcommand{\\today}{Red}\n\\begin{document}\n\\maketitle\n\\end{document}\n", {}).chunks.join("");
  check(/class="b">Red</.test(h) && /class="it">Red</.test(h), "\\today in a title, in the font around it", h);
}
// ---- one clock for a whole result: an edit a minute later doesn't mix two values of \time
{
  const D = globalThis.Date; let at = new D(2026, 11, 23, 5, 57, 30).getTime();
  globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [at])); } };
  try {
    const eng = new Engine({}), doc = (x) => "\\documentclass{article}\n\\begin{document}\nFirst \\the\\time.\n\n" + ("Test sentence. ".repeat(20) + "\n\n").repeat(25) + "Last " + x + " \\the\\time.\n\\end{document}\n";
    const times = (r) => r.chunks.join(" ").match(/\b35\d\b/g)?.join(" ");
    const a = eng.update(doc("A"), {}), b0 = eng.update(doc("AB"), {}); at += 60000; const b = eng.update(doc("B"), {});
    check(times(a) === "357 357" && b0.stats.mode !== "cold" && times(b) === "358 358", "\\time a minute later", [times(a), b0.stats.mode, times(b)]);
    const p = new Engine({}), q = (x) => doc(x).replaceAll("\\the\\time", "t"); p.update(q("A"), {}); at += 864e5; check(p.update(q("B"), {}).stats.mode !== "cold", "a document without a date isn't expanded again for the clock");
    // (the first use of the clock in an edit reads the present, whatever the document was opened at)
    const day = (x) => "\\documentclass{article}\n\\title{T}\\author{A}\n\\begin{document}\nFirst Last" + x + ".\n\\end{document}\n", say = (e, x) => e.update(day(x), {}).chunks.join(" ").replace(/<[^>]+>/g, " ");
    const e1 = new Engine({}), e2 = new Engine({}), e3 = new Engine({}), d0 = new Date().getDate(); for (const e of [e1, e2]) say(e, ""); say(e3, " \\today"); at += 864e5;
    const d1 = new Date().getDate(); check(d1 !== d0 && say(e1, " \\today").includes("December " + d1 + ",") && say(e2, " \\maketitle").includes("December " + d1 + ","), "the first \\today after midnight");
    say(e3, " \\today A"); at += 60000; check(say(e3, " \\today A \\the\\time").includes(String(new Date().getHours() * 60 + new Date().getMinutes())), "the first \\time after the date was read");
  } finally { globalThis.Date = D; }
}
// ---- \today in a title: the one \maketitle finds, in any field, before or after its \title or \date; pdflatex's outputs
{
  const TA = "\\title{T}\\author{A}", STEP = "\\newcounter{c}\\renewcommand{\\today}{\\stepcounter{c}\\arabic{c}}", R = "\\renewcommand{\\today}{March 3, 2020}", now = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
    D8 = new Date(), iso = [D8.getFullYear(), D8.getMonth() + 1, D8.getDate()].join("-");
  const page1 = (cls, pre, body) => new Engine({}).update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join(" ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (const [cls, pre, body, want] of [
    ["article", TA + R, "\\maketitle Body.", "T A March 3, 2020 Body."],
    ["article", TA + "\\date{Version of \\today}" + R, "\\maketitle Body.", "T A Version of March 3, 2020 Body."],
    ["article", "\\title{Notes of \\today}\\author{A}\\date{}" + R, "\\maketitle Body.", "Notes of March 3, 2020 A Body."],
    ["article", TA, "\\renewcommand{\\today}{\\textbf{BOLD}}\\maketitle Body.", "T A BOLD Body."],
    ["article", TA, "\\maketitle\\renewcommand{\\today}{LATE} Body \\today.", "T A " + now + " Body LATE."],
    ["article", TA + "\\date{\\today}", "\\maketitle Body \\today.", "T A " + now + " Body " + now + "."],
    ["article", TA + "\\renewcommand{\\today}{}", "\\maketitle Body.", "T A Body."],
    ["article", TA + R + "\\let\\om\\maketitle\\renewcommand{\\maketitle}{\\om}", "\\maketitle Body.", "T A March 3, 2020 Body."],
    // (the usual ways to write one: from \year, \month and \day, and from the old one)
    ["article", TA + "\\renewcommand{\\today}{\\number\\year-\\number\\month-\\number\\day}", "\\maketitle Body \\today.", "T A " + iso + " Body " + iso + "."],
    ["article", TA + "\\year=2020 \\renewcommand{\\today}{\\the\\year}", "\\maketitle Body.", "T A 2020 Body."],
    ["article", TA + "\\let\\oldtoday\\today\\renewcommand{\\today}{Version \\oldtoday}", "\\maketitle Body.", "T A Version " + now + " Body."],
    ["article", TA + "\\renewcommand{\\today}{Sec \\ref{s}}", "\\maketitle\\section{S}\\label{s}", "T A Sec 1 1 S"],
    // (not run where it isn't printed; a box keeps the one it was made with)
    ["article", "\\newcounter{c}\\renewcommand{\\today}{\\stepcounter{c}\\arabic{c}}", "Body \\today.", "Body 1."],
    ["article", "\\renewcommand{\\today}{Rev \\today}", "Body.", "Body."],
    ["article", "\\newsavebox\\bx\\sbox\\bx{\\today}\\renewcommand{\\today}{X}", "Body \\usebox\\bx.", "Body " + now + "."],
    ["amsart", TA + R, "\\maketitle Body.", "T A Body."],
    ["amsart", TA + "\\date{\\today}" + R, "\\maketitle Body.", "T A Body. Date : March 3, 2020."],
    // (run once for each time it is printed, and never for a date that isn't; a name saved from it keeps its text)
    ["article", TA + "\\date{}" + STEP, "\\maketitle Count=\\arabic{c}.", "T A Count=0."],
    ["article", TA + "\\date{Final}" + STEP, "\\maketitle Count=\\arabic{c}.", "T A Final Count=0."],
    ["amsart", TA + STEP, "\\maketitle Count=\\arabic{c}.", "T A Count=0."],
    ["article", TA + STEP, "\\maketitle Count=\\arabic{c}.", "T A 1 Count=1."],
    ["article", TA + "\\date{\\today/\\today}" + STEP, "\\maketitle Count=\\arabic{c}.", "T A 1/2 Count=2."],
    ["article", TA + "\\edef\\stamp{\\today}\\date{\\stamp}\\renewcommand{\\today}{Red}", "\\maketitle Body \\stamp.", "T A " + now + " Body " + now + "."],
    ["article", TA + "\\newcommand{\\stamp}{of \\today}\\date{\\stamp}\\renewcommand{\\today}{Red}", "\\maketitle", "T A of Red"],
    ["article", TA + "\\let\\orig\\today\\renewcommand{\\today}{Version \\orig}\\date{\\today}", "\\maketitle", "T A Version " + now],
    ["article", TA + "\\year=2000 \\renewcommand{\\today}{\\number\\year}\\date{\\today}\\year=2001 ", "\\maketitle", "T A 2001"],
    ["article", TA + "\\renewcommand{\\today}{Red}\\date{\\today}\\renewcommand{\\today}{Blue}", "\\maketitle", "T A Blue"],
    ["article", TA + "\\year=2001 \\month=7 \\day=9 ", "\\maketitle Today: \\today.", "T A July 9, 2001 Today: July 9, 2001."],
    ["article", TA + "\\usepackage{siunitx}\\DeclareSIUnit\\year{yr}\\date{\\today}", "\\maketitle\\count1=1990 \\year\\count1 \\the\\year", "T A " + now + " 1990"],
    ["article", TA + "\\date{\\today}\\date{Later}" + R, "\\maketitle", "T A Later"],
    ["IEEEtran", TA + "\\date{\\today}" + STEP, "\\maketitle Count=\\arabic{c}.", "T A Count=0."],
    ["article", "\\usepackage{etoolbox}\\patchcmd{\\maketitle}{x}{y}{}{}\\title{T \\today}\\author{A}\\date{\\today}\\renewcommand{\\today}{Red}", "\\maketitle Body.", "T Red A Red Body."],
    ["article", "\\title{T\\thanks{On \\today}}\\author{A}\\date{}\\renewcommand{\\today}{Red}", "\\maketitle Body.", "T \u2217 A Body. \u2217 On Red"],
    ["article", TA + "\\date{\\today}", "{\\renewcommand{\\today}{In}\\maketitle} Body \\today.", "T A In Body " + now + "."],
    ["beamer", TA + "\\renewcommand{\\today}{Red}", "\\begin{frame}\\titlepage\\end{frame}\\renewcommand{\\today}{Blue}\\begin{frame}\\titlepage\\end{frame}", "T A Red T A Blue"],
    ["beamer", TA + "\\renewcommand{\\today}{Red}", "\\begin{frame}\\maketitle\\end{frame}\\renewcommand{\\today}{Blue}\\begin{frame}\\maketitle\\end{frame}", "T A Red T A Blue"],
    ["article", TA + "\\newcommand{\\updated}[1][\\today]{Updated #1}\\date{\\updated}\\renewcommand{\\today}{June 1, 2025}", "\\maketitle", "T A Updated June 1, 2025"],
  ]) { const g = page1(cls, pre, body); check(g === want, "\\today in " + cls + "'s title: " + pre + " " + body, [want, g]); }
}
// ---- an itemize's marks, \labelitemi to \labelitemiv: the document's own, in a group only there; pdflatex's outputs
{
  const L = (b) => "\\begin{itemize}" + b + "\\end{itemize}";
  for (const [pre, body, want] of [
    ["\\renewcommand{\\labelitemi}{--}", L("\\item a\\item b"), "– a – b"],
    ["\\def\\labelitemi{*}", L("\\item a" + L("\\item b")), "* a – b"],
    ["\\renewcommand{\\labelitemii}{\\textbullet}\\renewcommand{\\labelitemi}{\\textendash}", L("\\item a" + L("\\item b")), "– a • b"],
    ["\\renewcommand\\labelitemi{\\textbf{+}}", L("\\item a\\item[x] b") + "{\\renewcommand\\labelitemi{o}" + L("\\item c") + "}" + L("\\item d"), "+ a x b o c + d"],
    ["\\renewcommand{\\labelitemi}{\\labelitemii}", L("\\item a"), "– a"],
    ["", L("\\item a"), "• a"],
  ]) { const g = text(doc(pre, body).replace(/<\/(li|p|div|span)>/g, " ")); check(g === want, "itemize marks: " + pre + " " + body, [want, g]); }
  const m = doc("\\renewcommand{\\labelitemi}{$\\star$}", L("\\item a")); check(/katex/.test(m) && /⋆/.test(m) && !/•/.test(m), "an itemize mark in math", text(m));
  const r = new Engine({}).update("\\documentclass{article}\\renewcommand{\\labelitemi}{\\ding{43}}\\begin{document}" + L("\\item a") + "\\end{document}", {});
  check(/•/.test(r.chunks.join("")) && r.problems.some((p) => p.name === "ding"), "a mark with a command not drawn: LaTeX's, and said", r.problems);
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the kernel's internals in a preamble, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
