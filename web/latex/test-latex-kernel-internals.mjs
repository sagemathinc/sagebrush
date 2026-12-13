// ci: web-browser/board-unit.2 order=133 runner=bun
// The kernel's internals a preamble uses between \makeatletter and \makeatother, and a few package commands, as LaTeX2e
// documents them: none printed as text. \@startsection makes the heading it names (its style on the title, run in when
// its afterskip is not above zero); \@plus, \@minus and \z@ are glue's words and zero; \g@addto@macro adds to a macro;
// \@for runs its body for each item; \Needspace and \fontencoding take their argument silently; \hyperlink links to
// \hypertarget's and \MakeLinkTarget*'s targets.
//   bun web/latex/test-latex-kernel-internals.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex } from "./engine/render.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (pre, body) => new Engine({}).update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join("");
const text = (h) => h.replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
// (what the page shows that a reader would take for TeX: a backslash, or the internals' names)
const leaks = (h) => /\\|@startsection|@plus|@minus|z@/.test(text(h));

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
// ---- \hyperlink to \hypertarget's and \MakeLinkTarget*'s targets; \MakeLinkTarget{counter} silent
{
  const h = doc("\\usepackage{hyperref}", "See \\hyperlink{fig.one}{the drawing}. \\MakeLinkTarget*{fig.one}Drawn. \\hypertarget{t:2}{Here}. \\hyperlink{t:2}{back} \\MakeLinkTarget[p]{section}End.");
  check(/<a class="ref" href="#ht-fig\.one">the drawing<\/a>/.test(h) && /<span id="ht-fig\.one"><\/span>Drawn\./.test(h), "\\hyperlink{fig.one} to \\MakeLinkTarget*{fig.one}", h.slice(h.indexOf("See"), h.indexOf("See") + 300));
  check(/<span id="ht-t:2"><\/span>Here/.test(h) && /href="#ht-t:2">back<\/a>/.test(h), "\\hypertarget{t:2}{Here} and a link to it", text(h));
  check(text(h) === "See the drawing. Drawn. Here. back End.", "the text only: no names printed", text(h));
  const d = doc("", "\\hypertarget{a b}{X}\\hypertarget{a b}{Y}\\hyperlink{a\"b}{Z}");
  check((d.match(/id="ht-a_20b"/g) ?? []).length === 1 && /href="#ht-a_22b"/.test(d), "a name's other characters as codes; a second target of a name not a second id", d.slice(0, 400));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the kernel's internals in a preamble, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
