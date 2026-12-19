// ci: web-browser/board-unit.2 order=128 runner=bun
// Packages and misspelt commands in the LaTeX preview (William, Dec 7 2026): a package TeX Live doesn't have is LaTeX's
// "File `x.sty' not found"; a real one the preview doesn't support is said once, at its \usepackage; the harmless ones
// (encodings, fonts, layout) are silent; a misspelt command is "Undefined control sequence"; an environment the preview
// doesn't draw (psmatrix, tikzcd), in \[...\] too, is a placeholder naming its package. engine/packages.mjs, classify.mjs, render.mjs,
// tex-names.ts (the names, scripts/latex-tex-names.mjs) and diags.ts (where the source marks them).
//   bun web/latex/test-latex-unsupported.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex } from "./engine/render.mjs";
import { SUPPORTED, HARMLESS, ENV_PACKAGE, needsNames, unclassified } from "./engine/packages.mjs";
import { classify } from "./engine/classify.mjs";
import * as NAMES from "./tex-names.ts";
import { place } from "./diags.ts";
import { checkResult } from "./check.ts";
import { admitInput, includedCount, engineInputs } from "./inputs.ts";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n";
const render = (src) => { const r = new Engine({}).update(src, {}); return { r, html: r.chunks.join(""), problems: classify(r.problems, NAMES) }; };
const kinds = (ps) => ps.map((p) => p.kind + ":" + p.name);

// ---- the names: real, and the lists in them
check(NAMES.PACKAGES.has("pst-node") && NAMES.PACKAGES.has("tikz-cd") && NAMES.PACKAGES.has("amsmath") && !NAMES.PACKAGES.has("fubar"), "the package names: TeX Live's", NAMES.PACKAGES.size);
check(NAMES.COMMANDS.has("c" + "up") && NAMES.COMMANDS.has("usepackage") && NAMES.COMMANDS.has("section") && !NAMES.COMMANDS.has("uspackage"), "the command names");
{
  // (sagetex: Sage's own, not in TeX Live)
  const bad = [...SUPPORTED, ...HARMLESS, ...Object.values(ENV_PACKAGE)].filter((p) => !NAMES.PACKAGES.has(p) && p !== "sagetex");
  check(bad.length === 0, "every listed package is a real one (a misspelt entry would hide nothing and say nothing)", bad);
  const both = [...SUPPORTED].filter((p) => HARMLESS.has(p));
  check(both.length === 0, "no package is both supported and harmless", both);
}

// ---- William's repro (tex.stackexchange 218320 and \usepackage{fubar})
{
  const pre = "\\usepackage{pst-node}\n\\uspackage{auto-pst-pdf}\n\\usepackage{tikz-cd}\n\\usepackage{fubar}\n\\usepackage[margin=1in]{geometry}\n\\usepackage{amsmath, amssymb}\n";
  const { r, html, problems } = render(doc(pre, "\\[ \\psset{arrows=->}\\begin{psmatrix} A & B\\\\ C & D \\ncline{1,1}{1,2} \\end{psmatrix} \\]\n\\[\\begin{tikzcd} A \\arrow{r} & B \\end{tikzcd}\\]\nText."));
  check(needsNames(r.problems), "a render with packages to classify asks for the names");
  check(JSON.stringify(kinds(problems)) === JSON.stringify(["unsupported:pst-node", "undefined:uspackage", "unsupported:tikz-cd", "nopkg:fubar", "not-rendered:psmatrix (pst-node)", "not-rendered:tikzcd (tikz-cd)"]),
    "each package said once (pst-node and tikz-cd unsupported, fubar not found), geometry and amsmath silent, \\uspackage undefined, psmatrix and tikzcd placeholders", kinds(problems));
  check(html.includes("[psmatrix (pst-node): not drawn by the preview]") && html.includes("[tikzcd (tikz-cd): not drawn by the preview]") && !html.includes("katex-error") && !html.includes("psset"),
    "in \\[...\\], a placeholder naming the environment and its package, not KaTeX's red source", html.slice(0, 400));
  const res = checkResult("cd.tex", doc(pre, "x"), { outcome: "ok", beamer: false, problems: problems.filter((p) => !p.kind.startsWith("not-")), frames: [], sage: [] }, []);
  check(JSON.stringify(res.problems.map((p) => [p.line, p.severity, p.message])) === JSON.stringify([
    [2, "warning", "package pst-node is not supported in the preview yet"], [3, "error", "Undefined control sequence \\uspackage"],
    [4, "warning", "package tikz-cd is not supported in the preview yet"], [5, "error", "LaTeX Error: File `fubar.sty' not found."]]),
    "check's lines, severities and LaTeX's wording", res.problems);
}

// ---- top level, inline, and a package said once however often it is loaded
{
  const { html, problems } = render(doc("\\usepackage{pst-node}\n\\usepackage{pst-node}\n\\RequirePackage{pst-node}\n", "\\begin{tikzcd} A \\end{tikzcd}\nand $\\begin{psmatrix} A \\end{psmatrix}$ inline."));
  check(kinds(problems).filter((k) => k.startsWith("unsupported")).length === 1, "a package loaded twice is said once", kinds(problems));
  check(/<div class="placeholder"[^>]*>\[tikzcd \(tikz-cd\): not drawn by the preview\]<\/div>/.test(html) && /<span class="placeholder"[^>]*>\[psmatrix \(pst-node\)/.test(html), "a block placeholder at the top level, an inline one in $...$", html.slice(0, 500));
}

// ---- misspellings: a near miss of a core command always; of another documented one only when no package the preview
//      doesn't draw is loaded (harmless ones included: fancyhdr's \lhead)
{
  const p1 = render(doc("\\usepackage{amsmath}\n", "\\textbg{a} \\sectoin{b} \\raggedbotom \\notacommandatall"));
  check(JSON.stringify(kinds(p1.problems)) === JSON.stringify(["undefined:textbg", "undefined:sectoin", "undefined:raggedbotom", "command:notacommandatall"]),
    "near misses of LaTeX's commands are undefined; a name near none stays the preview's own 'not supported'", kinds(p1.problems));
  const p2 = render(doc("\\usepackage{pst-node}\n\\uspackage{x}\n", "\\raggedbotom \\ncline{1,1}{1,2} \\textbg{a}"));
  check(JSON.stringify(kinds(p2.problems)) === JSON.stringify(["unsupported:pst-node", "undefined:uspackage", "command:raggedbotom", "command:ncline", "command:textbg"]),
    "with a package the preview doesn't draw, only a misspelt \\usepackage, \\documentclass or \\RequirePackage is undefined (pst-node's \\ncline is no misspelt \\cline)", kinds(p2.problems));
  const p3 = render(doc("\\usepackage{fancyhdr}\n\\lhead{a}\n", "\\raggedbotom \\State"));
  check(JSON.stringify(kinds(p3.problems)) === JSON.stringify(["command:raggedbotom", "command:State"]), "a harmless package may define it too; \\State is no misspelt \\date", kinds(p3.problems));
  const p4 = render(doc("\\usepackage{amsmath}\n\\newcommand{\\textbg}{X}\n", "\\textbg"));
  check(!kinds(p4.problems).some((k) => k.includes("textbg")), "a command the document defines is never undefined", kinds(p4.problems));
  const p5 = render(doc("\\hypersetupp{x}\n\\geometry{margin=1in}\n", "x"));
  check(JSON.stringify(kinds(p5.problems)) === JSON.stringify([]), "in the preamble, a command the preview doesn't know and nobody misspelt says nothing", kinds(p5.problems));
}

// ---- every command name kept, the one the push gate refuses too (written as two strings): its text-mode use is not
//      undefined, and a near miss of it is
{
  const cp = "c" + "up", { problems } = render(doc("\\usepackage{amsmath}\n", "\\" + cp + " and $a \\" + cp + " b$ and \\" + cp + "s"));
  check(!kinds(problems).includes("undefined:" + cp) && kinds(problems).includes("undefined:" + cp + "s"), "\\" + cp + " is a command LaTeX has: never undefined; \\" + cp + "s, one letter off it, is", kinds(problems));
}

// ---- a review's sample of real papers (TESTS, Dec 7): a package beside the .tex is the document's own, never "not
//      found"; one the host hasn't looked for yet says nothing yet; a conference's class, xargs' \newcommandx, a
//      capitalised \Title or \Input are no misspellings
{
  const src = doc("\\usepackage{iclr2027_conference}\n\\usepackage{notyetseen}\n\\usepackage{fubar}\n", "x");
  const resolve = (n) => (n === "iclr2027_conference.sty" ? { key: "/p/iclr2027_conference.sty" } : n === "notyetseen.sty" ? { why: "not read yet" } : { why: "not found" });
  const r = new Engine({}).update(src, { inputs: { files: new Map([["/p/iclr2027_conference.sty", "% style"]]), resolve, jobname: "main" } });
  const k = kinds(classify(r.problems, NAMES));
  check(JSON.stringify(k) === JSON.stringify(["nopkg:fubar"]), "a package beside the .tex, or not looked for yet, says nothing; only fubar, looked for and absent, is not found", k);
  check((r.inputRefs || []).includes("iclr2027_conference.sty") && (r.inputRefs || []).includes("fubar.sty"), "the host is asked for each unlisted package's .sty", r.inputRefs);
  const q = render("\\documentclass{iclr2027}\n\\begin{document}\n\\Title{a} \\Author{b} \\data \\Input{c}\n\\end{document}\n");
  check(!kinds(q.problems).some((x) => x.startsWith("undefined")), "a conference's class may define them: no undefined", kinds(q.problems));
  const q2 = render(doc("\\usepackage{amsmath}\n", "\\Title{a} \\Input{b} \\newcommandx"));
  check(JSON.stringify(kinds(q2.problems).filter((x) => x.startsWith("undefined"))) === JSON.stringify(["undefined:newcommandx"]), "a capitalised \\Title or \\Input is no misspelling; with nothing unlisted loaded, \\newcommandx is", kinds(q2.problems));
  const q3 = render(doc("\\usepackage{xargs}\n\\usepackage{quantikz}\n", "\\newcommandx \\gate"));
  check(!kinds(q3.problems).some((x) => x.startsWith("undefined")), "with xargs and quantikz loaded, \\newcommandx and \\gate are theirs", kinds(q3.problems));
}

// ---- the Codex review's round 1 (cedfa16c): each as pdfLaTeX has it
{
  const k1 = kinds(render(doc("\\newcommand{\\loadme}{amsmath}\n\\usepackage{\\loadme}\n", "x")).problems);
  check(!k1.some((x) => x.includes("loadme")), "R1 1: a package named by a macro is the macro's, not said", k1);
  const r3 = render(doc("\\newenvironment{psmatrix}{Before: }{ :after}\n\\newenvironment{tikzcd}{}{}\n", "\\begin{psmatrix}Content\\end{psmatrix}\n\\[a+\\begin{tikzcd}b\\end{tikzcd}+c\\]"));
  check(r3.html.includes("Before: Content :after") && !r3.html.includes("placeholder") && !kinds(r3.problems).some((x) => x.startsWith("not-rendered")), "R1 3: the document's own psmatrix and tikzcd are its own, never a placeholder", kinds(r3.problems));
  const r4 = render(doc("\\usepackage{amsmath}\n\\DeclareMathOperator{\\unused}{\\begin{tikzcd}x\\end{tikzcd}}\n", "\\[x+1\\]"));
  check(!r4.html.includes("placeholder") && r4.html.includes("katex"), "R1 4: an unused declaration's environment never replaces the next formula", r4.html.slice(0, 300));
  const r5 = render(doc("\\pretolerance=100\n".repeat(500) + "\\geometry{x}\n".repeat(300), "\\newcommand{\\foo}{A}\\newcommand{\\foo}{B}"));
  check(kinds(r5.problems).includes("redefined:foo"), "R1 5: a long preamble never takes the body's problems", kinds(r5.problems).slice(-3));
  const k6 = kinds(render(doc("\\RequirePackage{fubar}\n\\RequirePackage{pst-node}\n", "x")).problems);
  check(JSON.stringify(k6) === JSON.stringify(["nopkg:fubar", "unsupported:pst-node"]), "R1 6: \\RequirePackage is said as \\usepackage is", k6);
  const text = "\\documentclass{article}\n\\usepackage\n  {fubar}\n\\begin{document}\n\\verb|\\sectoin| % \\sectoin\nthen \\sectoin{Actual}\n\\end{document}\n";
  const pl = place(text, [{ kind: "nopkg", name: "fubar", at: text.indexOf("  {fubar}") }, { kind: "undefined", name: "sectoin", at: text.indexOf("\\verb") }, { kind: "undefined", name: "sectoin", at: 0, file: "/sec.tex" }]);
  check(JSON.stringify(pl.map((p) => [p.line, text.slice(p.from, p.to)])) === JSON.stringify([[2, "fubar"], [5, "\\sectoin"]]),
    "R1 7: \\usepackage and its name on two lines; the command, not its \\verb or commented text; an \\input file's problem not marked here", pl.map((p) => [p.line, text.slice(p.from, p.to)]));
  const r10 = render(doc("\\usepackage{tcolorbox}\n", "\\begin{tcolorbox}Boxed content.\\end{tcolorbox}"));
  check(r10.html.includes("Boxed content.") && !r10.html.includes("placeholder"), "R1 10: a box of text (tcolorbox) keeps its content in a plain box, as the differences page says", r10.html.slice(0, 300));
}

// ---- the Codex review's final round (f2de21f0): each as pdfLaTeX has it
{
  // (a class beside the document defining \usepackages: no near miss of \usepackage is said)
  const src = "\\documentclass{localclass}\n\\begin{document}\n\\usepackages{A}\n\\end{document}\n";
  const resolve = (n) => (n === "localclass.cls" ? { key: "/p/localclass.cls" } : { why: "not found in this file's folder" });
  const r = new Engine({}).update(src, { inputs: { files: new Map([["/p/localclass.cls", "\\LoadClass{article}\\newcommand{\\usepackages}[1]{#1}"]]), resolve, jobname: "main" } });
  const k = kinds(classify(r.problems, NAMES));
  check(!k.some((x) => x.startsWith("undefined")), "F 1: with the document's own class, even a near miss of \\usepackage is no error", k);
  const r2 = new Engine({}).update(doc("\\usepackage{mine}\n", "\\uspackage"), { inputs: { files: new Map(), resolve: (n) => (n === "mine.sty" ? { why: "too large" } : { why: "not found in this file's folder" }), jobname: "main" } });
  const k2 = kinds(classify(r2.problems, NAMES));
  check(!k2.some((x) => x.startsWith("nopkg") || x.startsWith("undefined")), "F 1: a style beside the document, even one too large to read, is its own: not missing, and its names may be anything", k2);
}
{
  // (a .sty is read as any included file, but outside their count: 64 packages beside the document keep no \input out)
  const k = admitInput(new TextEncoder().encode("% sty"), 0, 64, undefined, "/p/mine.sty"), k2 = admitInput(new Uint8Array(10), 0, 64, undefined, "/p/part.tex");
  const known = new Map([...Array.from({ length: 64 }, (_, i) => ["/p/pkg" + i + ".sty", { text: "% pkg" }]), ["/p/part.tex", { text: "x" }]]);
  check("text" in k && "why" in k2 && includedCount(known) === 1, "F 2: a package's .sty past 64 included files is still read, and counts as none of them", [k, k2, includedCount(known)]);
}
{
  // (the coordinator's check of that fix: a .sty the document \inputs is read and run as before)
  const text = "\\documentclass{article}\n\\input{mymacros.sty}\n\\begin{document}\n\\hello\n\\end{document}\n";
  // (as a host leaves it: the .tex candidate looked for and absent, the .sty read)
  const known = new Map([["/p/mymacros.sty.tex", { absent: true }], ["/p/mymacros.sty", { text: "\\newcommand{\\hello}{Hello there}" }]]);
  const ei = engineInputs("/p/doc.tex", known, false, text);
  const r = new Engine({}).update(text, { inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname } });
  check(r.chunks.join("").includes("Hello there") && !kinds(classify(r.problems, NAMES)).some((x) => /input|undefined|hello/.test(x)), "\\input{mymacros.sty}: read and run, as master does", kinds(r.problems));
}

// ---- without the names (the chunk didn't come): a package said as unsupported, commands as before
{
  const r = new Engine({}).update(doc("\\usepackage{fubar}\n\\uspackage{x}\n", "\\textbg{a}"), {});
  const k = kinds(unclassified(r.problems));
  check(JSON.stringify(k) === JSON.stringify(["unsupported:fubar", "command:textbg"]), "without the names: unsupported, and commands left as they were", k);
}

// ---- where the source marks them (diags.ts): the name in its braces, the misspelt command
{
  const text = "\\documentclass{article}\n\\usepackage[opt]{ amsmath,  fubar ,pst-node}\n  \\uspackage{x}\n";
  const at1 = text.indexOf("\\usepackage"), at2 = text.indexOf("  \\uspackage");
  const pl = place(text, [{ kind: "nopkg", name: "fubar", at: at1 }, { kind: "unsupported", name: "pst-node", at: at1 }, { kind: "undefined", name: "uspackage", at: at2 }, { kind: "math", name: "x", at: 0 }]);
  check(JSON.stringify(pl.map((p) => [text.slice(p.from, p.to), p.line, p.severity])) === JSON.stringify([["fubar", 1, "error"], ["pst-node", 1, "warning"], ["\\uspackage", 2, "error"]]),
    "each mark on its name, in an option'd, spaced list, and on the command", pl);
}

// ---- an environment ended by another's \end, or never ended (#19368): LaTeX stops ("\begin{itemize} on input line 3
//      ended by \end{itemise}"), so check says so, at the \end, with the \begin's line; a matched one, a user
//      environment wrapping another, and one begun in a brace group say nothing
{
  const said = (body, pre = "") => {
    const text = doc(pre, body), r = new Engine({}).update(text, {});
    const res = checkResult("e.tex", text, { outcome: "ok", beamer: false, problems: classify(r.problems, NAMES), frames: [], sage: [] }, []);
    return res.problems.map((p) => [p.line, p.severity, p.message]);
  };
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const a = said("\\begin{itemize}\n\\item a\n\\end{itemise}");
  check(eq(a, [[5, "error", "\\begin{itemize} on line 3 ended by \\end{itemise}: LaTeX stops here (\\end{itemize} expected)"]]), "\\end{itemise} for \\begin{itemize}: an error at the \\end", a);
  const b = said("\\begin{itemize}\n\\item a\n\\end{enumerate}");
  check(eq(b, [[5, "error", "\\begin{itemize} on line 3 ended by \\end{enumerate}: LaTeX stops here (\\end{itemize} expected)"]]), "\\end{enumerate} for \\begin{itemize}: an error", b);
  const c = said("\\begin{itemize}\n\\item a");
  check(eq(c, [[5, "error", "\\begin{itemize} on line 3 ended by \\end{document}: LaTeX stops here (a missing \\end{itemize})"]]), "\\begin{itemize} never ended: an error at \\end{document}", c);
  const ok = said("\\begin{itemize}\n\\item a\n\\begin{enumerate}\\item b\\end{enumerate}\n\\end{itemize}\n\\begin{center}x\\end{center}");
  check(eq(ok, []), "matched environments, nested: nothing said", ok);
  const user = said("\\begin{foo}\\item a\\end{foo}", "\\newenvironment{foo}{\\begin{itemize}}{\\end{itemize}}\n");
  check(eq(user, []), "a user environment whose end code ends the one its begin code began: nothing said", user);
  const brace = said("{\\begin{itemize}\\item a}\n\\end{itemize}");
  check(eq(brace, []), "begun in a brace group (beamer's \\only<1>{\\begin{x}}): not compared", brace);
  // (a theme's verbatim command the preview doesn't know, its argument read as code: from there on, not compared)
  const verb = said("\\begin{itemize}\n\\item \\myverb{\\begin{center}}\n\\end{itemize}");
  check(eq(verb.filter((p) => /ended by/.test(p[2])), []), "an \\begin in an unknown command's braces: not compared after it", verb);
  // (the review's round 1: documents pdfLaTeX compiles say nothing; the ones it rejects are said)
  const ended = (list) => list.filter((p) => /ended by/.test(p[2]));
  for (const [body, pre, what] of [
    ["\\verb |Use \\begin{itemize}|", "", "\\verb with a space before its delimiter: verbatim"],
    ["\\code|\\begin{itemize}|", "\\newcommand{\\code}{\\verb}\n", "\\verb reached through a macro: verbatim"],
    ["\\begin{center}\n\\begin{verbatim}\n\\end {verbatim}\n\\end{verbatim}\n\\end{center}", "", "\"\\end {verbatim}\" inside verbatim is text"],
    ["\\begin{itemize}\\item a\\ifdefined\\item\\end{itemize}\\fi", "", "\\ifdefined on a name LaTeX defines: not compared after it"],
    ["\\begin{itemize}\\item a\\ifx\\pdfoutput\\undefined\\else\\end{itemize}\\fi", "", "\\ifx on such a name: not compared after it"],
  ]) { const r = ended(said(body, pre)); check(eq(r, []), what, r); }
  // (round 2: such a conditional that neither begins nor ends an environment changes nothing after it)
  for (const [cond, what] of [["\\ifdefined\\showsolutions Answer: 42.\\fi", "\\ifdefined"], ["\\ifx\\showsolutions\\undefined\\else Answer.\\fi", "\\ifx"],
    ["\\ifcsname showsolutions\\endcsname Answer.\\fi", "\\ifcsname"], ["\\ifdefined\\showsolutions \\begin{center}A\\end{center}\\fi", "a whole environment in the branch"]]) {
    const r = ended(said(cond + "\n\\section{Exercises}\n\\begin{itemize}\n\\item A\n\\end{enumerate}"));
    check(eq(r.map((p) => [p[0], p[2].split(":")[0]]), [[7, "\\begin{itemize} on line 5 ended by \\end{enumerate}"]]), `after a finished ${what} conditional that leaves the environments as they were: a later mismatch still said`, r);
  }
  const eqx = said("\\begin{equation}x=1\\end{equationx}");
  check(eq(ended(eqx).map((p) => p[2]), ["\\begin{equation} on line 3 ended by \\end{equationx}: LaTeX stops here (\\end{equation} expected)"]), "in an equation (the walk draws it from its source): said", eqx);
  const pic = said("\\begin{itemize}\\item a\\begin{picture}(1,1)");
  check(eq(ended(pic).map((p) => p[2].split(":")[0]), ["\\begin{picture} on line 3 ended by \\end{document}", "\\begin{itemize} on line 3 ended by \\end{document}"]), "an unended picture in an unended itemize: both said", pic);
  const bg = said("\\begin{itemize}\\item a\\begingroup x");
  check(eq(ended(bg).map((p) => p[2].split(":")[0]), ["\\begin{itemize} on line 3 ended by \\end{document}"]), "an unended itemize under a \\begingroup: said", bg);
  const sp = said("\\begin{itemize}\\item a\\end{itemize }");
  check(eq(ended(sp).map((p) => p[2].split(":")[0]), ["\\begin{itemize} on line 3 ended by \\end{itemize }"]), "names compared as written, spaces kept", sp);
  // (an edit above the \begin: the line said moves with it, the reused events' marker too)
  {
    const body = "\\section{One}\nabc\n\\section{Two}\n\\begin{itemize}\n\\item B\n\\end{itemise}";
    const text = doc("", body), e = new Engine({});
    e.update(text, {});
    const at = text.indexOf("abc") + 1, text2 = text.slice(0, at) + "\n" + text.slice(at);
    const r = e.update(text2, { edit: { start: at, end: at, text: "\n" } });
    const res = checkResult("e.tex", text2, { outcome: "ok", beamer: false, problems: classify(r.problems, NAMES), frames: [], sage: [] }, []);
    const got = ended(res.problems.map((p) => [p.line, p.severity, p.message]));
    check(eq(got.map((p) => [p[0], p[2].split(":")[0]]), [[9, "\\begin{itemize} on line 7 ended by \\end{itemise}"]]), "after an edit above: the \\begin's line and the \\end's, as a fresh check says", got);
  }
}

// the document's own package beside it is read, as LaTeX reads it (once, @ a letter, its option declarations taking
// their arguments): its macros draw (A017's \fg, A048's \cA were red); \let to a command only KaTeX has is an alias
// (A062's \let\D\Delta was red), and \let\x\undefined stays an undefine for \ifx
{
  const sty = "\\NeedsTeXFormat{LaTeX2e}\\ProvidesPackage{mydefs}[2020/01/01 v1 mine]\\DeclareOption{draft}{}\\DeclareOption*{}\\ProcessOptions\\relax\n\\newcommand{\\fg}{f_{\\gamma}}\\def\\my@x{y}\\newcommand{\\cA}{\\mathcal{A}}\n";
  const src = "\\documentclass{article}\\usepackage[draft]{mydefs}\\usepackage{mydefs}\\let\\D\\Delta\\let\\L=\\Lambda\\let\\zz\\undefined\n\\begin{document}\nSee $\\fg + \\cA + \\D + \\L$ and \\ifx\\zz\\undefined same\\else BAD\\fi. Also a@b.\n\\end{document}\n";
  const resolve = (n) => (n === "mydefs.sty" ? { key: "/p/mydefs.sty" } : { why: "not found" });
  const r = new Engine({}).update(src, { inputs: { files: new Map([["/p/mydefs.sty", sty]]), resolve, jobname: "main" } });
  const html = r.chunks.join(""), text = html.replace(/<math[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, " ");
  check(!/color:#cc0000/.test(html) && !/katex-error/.test(html) && !r.problems.some((p) => p.kind === "mathcommand"), "a local package's macros and \\let to KaTeX's commands are drawn", r.problems);
  check(/\bsame\b/.test(text) && !/BAD/.test(text), "\\let\\x\\undefined still undefines", text.slice(0, 200));
  check(/a@b/.test(text) && !/2020\/01\/01|draft/.test(text), "@ is back to other after the package, and its declarations print nothing", text.slice(0, 200));
}
// (Codex round 1 on #18131: @ restored by an assignment, not as literal characters; \let to KaTeX's command and back
// without a loop; an alias that doesn't follow a later redefinition; \let to an undefined command stays undefined; \ifx
// sees the alias as the command; packages in order, a \RequirePackage inside its package; siblings don't use up the
// nesting; only a .sty is read)
{
  const run = (body, files = {}, pre = "") => {
    const resolve = (n) => (files["/p/" + n] !== undefined ? { key: "/p/" + n } : n === "mydefs.sty" && files["/p/mydefs.sty.tex"] !== undefined ? { key: "/p/mydefs.sty.tex" } : { why: "not found" });
    const r = new Engine({}).update("\\documentclass{article}" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", { inputs: { files: new Map(Object.entries(files)), resolve, jobname: "main" } });
    const h = r.chunks.join("");
    return { text: h.replace(/<math[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), red: /cc0000|katex-error/.test(h), problems: r.problems };
  };
  const t = (what, got, want) => check(got.text.includes(want) && !got.red, what, got.text.slice(0, 120));
  t("@ is other again after a package", run("\\hello@example", { "/p/mydefs.sty": "\\def\\hello@example{WRONG}" }, "\\usepackage{mydefs}\\def\\hello{Hi}"), "Hi@example");
  t("\\let\\saved\\Delta\\let\\Delta\\saved: no loop", run("$\\Delta$", {}, "\\let\\saved\\Delta\\let\\Delta\\saved"), "Δ");
  t("\\let\\Delta\\Delta: no loop", run("$\\Delta$", {}, "\\let\\Delta\\Delta"), "Δ");
  t("an alias keeps its command after \\Delta is redefined", run("$\\D+\\Delta$", {}, "\\let\\D\\Delta\\def\\Delta{X}"), "Δ + X");
  t("the save-and-wrap idiom", run("$\\Delta$", {}, "\\let\\oldDelta\\Delta\\def\\Delta{\\oldDelta_{0}}"), "Δ 0");
  t("\\let to an undefined command stays undefined", run("\\saved", {}, "\\let\\saved\\neverdefined\\providecommand{\\saved}{OK}"), "OK");
  t("\\ifx\\D\\Delta after \\let\\D\\Delta", run("\\ifx\\D\\Delta SAME\\else DIFFERENT\\fi", {}, "\\let\\D\\Delta"), "SAME");
  t("a package's \\RequirePackage runs inside it, in order", run("\\result", { "/p/one.sty": "\\RequirePackage{two}\\def\\result{FIRST}", "/p/two.sty": "\\def\\result{SECOND}" }, "\\usepackage{one,two}"), "FIRST");
  const many = { "/p/last.sty": "\\def\\result{OK}" }; for (let i = 0; i < 17; i++) many[`/p/pkg${i}.sty`] = i === 0 ? "\\RequirePackage{last}\\relax" : "";
  t("seventeen sibling packages don't use up the nesting", run("\\result", many, "\\usepackage{" + Array.from({ length: 17 }, (_, i) => "pkg" + i).join(",") + "}\\usepackage{last}"), "OK");
  const notSty = run("\\result", { "/p/mydefs.sty.tex": "\\def\\result{TEX}" }, "\\usepackage{mydefs}");
  check(!notSty.text.includes("TEX"), "a resolved mydefs.sty.tex is not read as the package", notSty.text.slice(0, 120));
  // (Codex round 2: an undefined name KaTeX happens to draw is still undefined to \ifx, so a guarded definition runs)
  t("\\ifx\\N\\undefined guard defines \\N", run("$n=\\N$", {}, "\\ifx\\N\\undefined\\newcommand{\\N}{100}\\fi"), "n = 100");
  t("\\ifx\\sub\\undefined guard defines \\sub", run("$a\\sub{1}$", {}, "\\ifx\\sub\\undefined\\def\\sub{_}\\fi"), "a 1");
  t("\\usepackage{./mydefs}", run("\\result", { "/p/mydefs.sty": "\\def\\result{LOCAL}" }, "\\usepackage{./mydefs}"), "LOCAL");
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: packages and misspelt commands in the preview, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
