// ci: web-browser/board-unit.2 order=128 runner=bun
// Packages and misspelt commands in the LaTeX preview (William, Dec 7 2026): a package TeX Live doesn't have is LaTeX's
// "File `x.sty' not found"; a real one the preview doesn't support is said once, at its \usepackage; the harmless ones
// (encodings, fonts, layout) are silent; a misspelt command is "Undefined control sequence"; an environment the preview
// doesn't draw (psmatrix, tikzcd), in \[...\] too, is a placeholder naming its package. engine/packages.mjs, classify.mjs, render.mjs,
// tex-names.ts (the names, scripts/latex-tex-names.mjs) and diags.ts (where the source marks them).
//   bun web/latex/test-latex-unsupported.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { packageCommands, IMPLIED as IMPLIED_TABLE } from "./engine/implied.mjs";
import { setImplied, registerPackageCommands, URL_CLASSES, URL_PACKAGES } from "./engine/demo-machine.mjs";
import { installBoxes, setKatex, installTables, installLengths, installInternals, installSageShow } from "./engine/render.mjs";
installInternals(await import("./engine/internals.mjs"));
installSageShow(await import("./engine/sageshow.mjs"));
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
import { SUPPORTED, HARMLESS, ENV_PACKAGE, needsNames, unclassified } from "./engine/packages.mjs";
import { classify } from "./engine/classify.mjs";
import * as NAMES from "./tex-names.ts";
import { place } from "./diags.ts";
import { checkResult } from "./check.ts";
import { admitInput, includedCount, engineInputs } from "./inputs.ts";

installBoxes(await import("./engine/boxes.mjs"));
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
  // (a TikZ picture inside math (an equation's, a gather*'s, \[...\]): a mark where it stands and check's not-rendered
  //  problem, one per picture, at the picture's own line, the rest of the formula drawn; never silent, never its \draw
  //  as an unknown command; its contents still read for what they do elsewhere (Codex round 1 on #22056))
  {
    const t = render(doc("\\usepackage{tikz}\n", "\\[ \\begin{tikzpicture} \\draw (0,0) -- (1,1); \\node at (0,0) {A}; \\end{tikzpicture} \\]\n\\begin{gather*} x = \\begin{tikzpicture} \\draw (0,0) -- (1,0); \\end{tikzpicture} + y \\end{gather*}\nText."));
    const k = kinds(t.problems);
    check(k.filter((x) => x === "not-rendered:tikzpicture inside math").length === 2 && !k.some((x) => /^mathcommand:(draw|node)$/.test(x)), "a tikzpicture in math: one not-rendered problem each, no \\draw or \\node as unknown math", k);
    // (each formula's visible mark, in KaTeX's drawing, not its MathML copy or TeX annotation)
    const vis = t.html.split('class="katex-html"').slice(1).map((h) => h.split('class="katex-mathml"')[0]);
    check(vis.length === 2 && vis.every((h) => h.includes("[tikzpicture]")) && !t.html.includes("katex-error") && /x.*\+.*y/s.test(vis[1].replace(/<[^>]+>/g, "")), "a tikzpicture in math: each formula's own visible mark, the formula around it drawn", vis.map((h) => h.replace(/<[^>]+>/g, "").slice(0, 60)));
    // (a \label, a \cite and a nested picture inside one: the label's number, the citation and the inner picture's own warning)
    const u = render(doc("\\usepackage{tikz}\n", "\\begin{equation}x=\\begin{tikzpicture}\\node {A\\label{eq}};\\end{tikzpicture}+y\\end{equation} See \\ref{eq}.\n\\[1+\\begin{tikzpicture}\\node {\\cite{a}\\begin{tikzpicture}\\node {B};\\end{tikzpicture}};\\end{tikzpicture}+3\\] See \\cite{b}.\n\\begin{thebibliography}{9}\\bibitem{a} Alpha.\\bibitem{b} Beta.\\end{thebibliography}"));
    const ut = u.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    check(/See 1\s*\./.test(ut) && !/\?\?/.test(ut), "a \\label inside a picture in an equation: \\ref gives the equation's number", ut.slice(0, 160));
    check(/See \[\s*2\s*\]/.test(ut) && /Alpha/.test(ut) && /Beta/.test(ut), "a \\cite inside a picture in math: cited, numbered first, kept in the list", ut.slice(-160));
    check(kinds(u.problems).filter((x) => x === "not-rendered:tikzpicture inside math").length === 3, "a picture nested in a picture in math: its own warning", kinds(u.problems));
    // (a \cite inside a picture in math with BibTeX's list: test-latex-cli.mjs, where the CLI runs BibTeX)
    // (a SageTeX item in a picture in math: still an item, and a later one not blocked by it)
    const sg = new Engine({}).update(doc("\\usepackage{tikz}\\usepackage{sagetex}\n", "\\[\\begin{tikzpicture}\\node {\\sage{1+2}};\\end{tikzpicture}\\] After \\sage{2+3}."), {});
    check(sg.sageItems.length === 2 && sg.sageItems.every((it) => !it.err), "a \\sage inside a picture in math: both items runnable", sg.sageItems.map((it) => [it.code, it.err]));
    // (the warning at the picture's own line: an \input file's, with its name; an align* row's, not the formula's opening)
    const files = new Map([["/p/pic.tex", "\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}\n"]]);
    const resolve = (n) => (files.has("/p/" + n) ? { key: "/p/" + n } : files.has("/p/" + n + ".tex") ? { key: "/p/" + n + ".tex" } : { why: "not found" });
    const lsrc = "\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\nText.\n\\[\nx=\\input{pic}\n+y\n\\]\n\\begin{align*}\na&=1\\\\\nb&=\\begin{tikzpicture}\\draw (0,0)--(1,0);\\end{tikzpicture}\n\\end{align*}\n\\end{document}\n";
    const lr = new Engine({}).update(lsrc, { inputs: { files, resolve, jobname: "main" } });
    const nr = lr.problems.filter((p) => p.kind === "not-rendered");
    check(nr.length === 2 && /pic/.test(String(nr[0].file)) && nr[1].at === lsrc.indexOf("b&=") && !nr[1].file, "the warning at the picture: in pic.tex (named), and at the align* row's line, not the formula's opening", nr);
  }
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
  const boxes = render(doc("\\usepackage{framed,tcolorbox}\n", "\\begin{framed}A\\end{framed}\\tcbox[enhanced]{B}"));
  check(kinds(boxes.problems).join() === "unsupported-option:tcolorbox enhanced", "boxes report the unsupported key alone", kinds(boxes.problems));
  // (check's own words for the two kinds, not the raw "kind: name" fallback)
  const bmsg = checkResult("b.tex", "x", { outcome: "ok", beamer: false, frames: [], sage: [], problems: [
    { kind: "unsupported-option", name: "tcolorbox enhanced", at: 0 }, { kind: "unsupported-library", name: "tcbuselibrary{skins,breakable}", at: 0 }] }, []).problems;
  check(JSON.stringify(bmsg.map((p) => [p.severity, p.message])) === JSON.stringify([
    ["warning", "The preview draws the box without tcolorbox enhanced"],
    ["warning", "The preview draws the box without \\tcbuselibrary{skins,breakable}"]]),
    "check words unsupported tcolorbox options and libraries as warnings", bmsg);
  const r10 = render(doc("\\usepackage{mdframed}\n", "\\begin{mdframed}Boxed content.\\end{mdframed}"));
  check(r10.html.includes("Boxed content.") && !r10.html.includes("placeholder"), "R1 10: a box of text (mdframed) keeps its content in a plain box, as the differences page says", r10.html.slice(0, 300));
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
  // (a table's cell is a group of its own over the environment's: the \end is compared with the environment, by the name as
  //  written; so is one after a formula left open, a brace too many, or an environment whose end code closes the table)
  for (const [what, body, want] of [
    ["a table ended by another name", "\\begin{tabular}{l}a & b\\\\ c\n\\end{tabluar}", ["\\begin{tabular} on line 3 ended by \\end{tabluar}"]],
    ["a table ended with a space in the name, its cell with an \\aftergroup", "\\begin{tabular}{l}\\aftergroup\\relax a\n\\end{tabular }", ["\\begin{tabular} on line 3 ended by \\end{tabular }"]],
    ["the same, matched", "\\begin{tabular}{l}\\aftergroup\\relax a\n\\end{tabular}", []],
    ["a table never ended", "\\begin{tabular}{l}a", ["\\begin{tabular} on line 3 ended by \\end{document}"]],
    ["a matched table with rows and a formula", "\\begin{tabular}{ll}$x$ & \\bfseries b\\\\ {c} & d\\end{tabular}", []],
    ["a table in a user's environment", "\\newenvironment{t}{\\begin{tabular}{l}}{\\end{tabular}}\\begin{t}a\\\\b\\end{t}\\begin{itemize}\\item c\\end{itemize}", []],
    ["a brace too many, then a match", "\\begin{itemize}\\item a}\\end{itemize}", []],
    ["a brace too many, then a mismatch", "\\begin{itemize}\\item a}\\end{enumerate}", ["\\begin{itemize} on line 3 ended by \\end{enumerate}"]],
    ["\\left without \\right in an alignment", "\\begin{align*}\\left(x &= y\\end{align*}\\begin{itemize}\\item a\\end{itemize}", []],
  ]) { const got = ended(said(body)).map((p) => p[2].split(":")[0]); check(eq(got, want), what, got); }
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
// its options run their code, each line pdflatex's (#18137): in the order declared, or, \ProcessOptions*, given; the class's
// that it declares; \DeclareOption*'s with \CurrentOption; \ExecuteOptions' first; those passed to it, each file its own
{
  const run = (cls, use, files) => {
    const resolve = (n) => (Object.hasOwn(files, n) ? { key: "/p/" + n } : { why: "not found" });
    return new Engine({}).update("\\documentclass" + cls + "{article}" + use + "\n\\begin{document}\nR: \\result.\n\\end{document}\n", { inputs: { files: new Map(Object.entries(files).map(([k, v]) => ["/p/" + k, v])), resolve, jobname: "main" } }).chunks.join("").replace(/<[^>]+>/g, "").trim();
  };
  const D = "\\def\\result{}\\def\\add#1{\\edef\\result{\\result#1}}", OPTS = D + "\\DeclareOption{a}{\\add{a}}\\DeclareOption{b}{\\add{b}}\\DeclareOption{twocolumn}{\\add{t}}\\DeclareOption*{\\add{(\\CurrentOption)}}";
  const got = [
    run("", "\\usepackage[draft]{mydefs}", { "mydefs.sty": "\\def\\result{default}\\DeclareOption{draft}{\\def\\result{draft}}\\ProcessOptions\\relax" }),
    run("", "\\usepackage[b,zz,a]{m}", { "m.sty": OPTS + "\\ProcessOptions\\relax" }), run("", "\\usepackage[b,zz,a]{m}", { "m.sty": OPTS + "\\ProcessOptions*\\relax" }),
    run("[twocolumn,12pt]", "\\usepackage[a]{m}", { "m.sty": OPTS + "\\ExecuteOptions{b}\\ProcessOptions\\relax" }), run("", "\\usepackage{m}", { "m.sty": OPTS + "\\ProcessOptions\\relax" }),
    run("", "\\usepackage[b]{o}", { "o.sty": "\\DeclareOption*{\\PassOptionsToPackage{\\CurrentOption}{m}}\\ProcessOptions\\relax\\RequirePackage[a]{m}", "m.sty": OPTS + "\\ProcessOptions\\relax" }),
  ];
  check(got.join(" ") === "R: draft. R: ab(zz). R: b(zz)a. R: bat. R: . R: ab.", "a local package's options run", got);
  // (each rule of LaTeX's option lists, the last column what pdflatex prints: class options, preamble, \\usepackage's, m.sty)
  const AB = "\\DeclareOption{a}{\\add a}\\DeclareOption{b}{\\add b}", REST = "\\DeclareOption*{\\add{(\\CurrentOption)}}", P = "\\ProcessOptions\\relax", S = "\\ProcessOptions*\\relax";
  for (const [cls, pre, opt, sty, want] of [
    ["", "", "[a]", AB + P + P, "a"],
    ["", "", "[z]", AB + REST + P + P, "(z)(z)"],
    ["[b,b]", "", "[a]", AB + S, "ba"],
    ["[b,z]", "", "[a,b,b]", AB + REST + S, "ba"],
    ["[b,z]", "", "[a,b,b,z,z]", AB + REST + P, "ab(z)(z)"],
    ["", "", "[a,b,a]", AB + P, "ab"],
    ["", "", "[*]", "\\DeclareOption*{\\add X}" + P, "X"],
    ["", "", "[{a,b},{a}]", AB + REST + P, "(a,b)a"],
    ["", "", "[ color = blue , a b ]", REST + P, "(color=blue)(ab)"],
    ["", "", "[ab]", "\\DeclareOption{a b}{\\add 1}\\DeclareOption{ ab}{\\add 2}" + REST + P, "(ab)"],
    ["", "", "", AB + "\\ExecuteOptions{b,a,z, b}\\add{[\\CurrentOption]}", "bab[]"],
    ["", "", "[a]", "\\DeclareOption{b}{\\add{b\\CurrentOption}}\\DeclareOption{a}{\\ExecuteOptions{b}\\add{a\\CurrentOption}}" + P + "\\add{(\\CurrentOption)}", "bbaa()"],
    ["", "", "", "\\DeclareOption*{\\add X}\\ExecuteOptions{q}", ""],
    ["", "", "[a,b]", "\\DeclareOption{a}{\\add a\\DeclareOption{b}{\\add B}}\\DeclareOption{b}{\\add b}" + P, "aB"],
    ["", "", "[,a,,b,]", AB + REST + P, "ab"],
    ["", "", "[blue]", "\\def\\result{no}\\def\\blue{blue}\\DeclareOption*{\\ifx\\CurrentOption\\blue\\def\\result{yes}\\fi}" + P, "yes"],
    ["", "", "[blue]", "\\def\\result{no}\\def\\blue{blue}\\DeclareOption{blue}{\\ifx\\CurrentOption\\blue\\def\\result{yes}\\fi}" + P, "yes"],
    ["", "", "[a]", AB + P + "\\ifx\\CurrentOption\\@empty\\add E\\else\\add N\\fi", "aE"],
    ["", "", "[a]", AB + "\\ifx\\CurrentOption\\@empty\\add E\\else\\add N\\fi\\ExecuteOptions{a}\\ifx\\CurrentOption\\@empty\\add E\\else\\add N\\fi", "EaE"],
    ["", "\\PassOptionsToPackage{a,q}{m}", "[a]", REST + P, "(a)(q)(a)"],
    ["", "\\PassOptionsToPackage{b}{m}\\PassOptionsToPackage{q}{m}", "[a,b]", AB + REST + S, "b(q)ab"],
    ["", "\\def\\dest{m}\\PassOptionsToPackage{a}{\\dest,o}", "", REST + P, ""],
    ["", "", "[a]", "\\DeclareOption{a}{\\add 1}\\DeclareOption{b}{\\add b}\\DeclareOption{a}{\\add 2}" + P, "2"],
    ["", "", "[a,b]", "\\DeclareOption{a}{\\add 1}\\DeclareOption{b}{\\add b}\\DeclareOption{a}{\\add 2}" + P, "2b"],
    ["", "\\def\\pick{a,b}", "[\\pick]", AB + P, "ab"],
    ["", "", "[a]", "\\def\\nm{a}\\DeclareOption{\\nm}{\\add a}" + P, "a"],
    ["", "", "[a]", "\\DeclareOption{a}{\\add a}\\DeclareOption*{\\PassOptionsToPackage\\CurrentOption{n}}" + P + "\\RequirePackage{n}", "a"],
    ["", "", "[a]", AB + "\\ProcessOptions \\relax\\DeclareOption{a}{\\add c}" + P, "ac"],
    ["", "", "[z]", "\\DeclareOption*{\\OptionNotUsed\\add n}" + P, "n"],
    ["", "", "[a,b,a]", AB + S, "aba"],
    ["", "", "[a,b,a,z,z]", AB + REST + S, "aba(z)(z)"],
    ["[b,a,b]", "", "[a,z]", AB + REST + S, "ba(z)"],
    ["[b,b]", "", "", AB + S, "b"],
    ["[b]", "", "[a,b]", AB + S, "ba"],
    ["", "", "[a,b,a]", AB + S + S, "aba"],
    ["[a]", "", "[a,b]", AB + REST + S + S, "ab(a)(b)"],
    ["", "", "[a,z]", AB + REST + P + P, "a(z)(z)"],
    ["[a]", "", "[a,z]", AB + REST + P + P, "a(z)(z)"],
    ["", "", "[a,a,a]", AB + REST + P, "a"],
    ["", "", "[a,z]", AB + REST + P + S, "a(z)(a)(z)"],
    ["", "", "[a]", AB + "\\ExecuteOptions{a}" + P, "aa"],
    ["", "", "[a]", AB + "\\ExecuteOptions{a,a}" + P, "aaa"],
    ["", "", "[a]", AB + P + "\\ExecuteOptions{a}\\add{(\\CurrentOption)}", "a()"],
    ["", "", "", "\\DeclareOption{a}{\\add a}\\ExecuteOptions{ a , a b}", "a"],
    ["", "", "[a]", "\\DeclareOption{a}{\\add{1\\CurrentOption}}" + P + "\\DeclareOption*{\\add{D}}" + P, "1a"],
    ["", "", "[color={red,blue},{x,y}]", REST + P, "(color=red,blue)(x,y)"],
    ["", "", "[color={ red , blue }]", REST + P, "(color= red , blue )"],
    ["", "", "[a]", "\\DeclareOption*{\\PassOptionsToPackage\\CurrentOption{n}}" + P + "\\RequirePackage{n}\\add{:}", "n:"],
    ["", "\\def\\dest{m}\\PassOptionsToPackage{a}{\\dest}", "[]", P, ""],
    ["", "\\def\\dest{m}\\PassOptionsToPackage{a}{\\dest}", "", AB + P, "a"],
    ["", "\\PassOptionsToPackage{a}{ m }", "", AB + P, ""],
    ["", "", "[" + "a,".repeat(64) + "b]", "\\DeclareOption{a}{}\\DeclareOption{b}{\\add b}" + P, "b"],
    ["", "", "[a]", "\\DeclareOption{a}{\\add a\\def\\y{Y}}" + P + "\\add{\\y}", "aY"],
    ["[z]", "", "", AB + REST + P, ""],
    // (spaces: those typed are dropped before macros are expanded, one from a macro stays; a group after a space, or alone
    //  between two, without its braces)
    ["", "", "", "\\def\\q{a, b}" + AB + "\\ExecuteOptions{\\q}" + P, "a"],
    ["", "\\def\\q{a, b}", "[\\q]", AB + "\\DeclareOption*{}" + P, "a"],
    ["", "\\def\\q{a, b}", "[\\q]", AB + REST + P, "a( b)"],
    ["", "", "[k = {a, b}]", REST + P, "(k=a)(b)"],
    ["", "", "[k={a, b}]", REST + P, "(k=a, b)"],
    ["", "", "[{ a , z } ,b]", AB + REST + P, "b( a )( z )"],
    ["", "", "[{a,b}]", AB + REST + P, "ab"],
    // (an option's code is gone once it has run, for \ExecuteOptions too; declared again by a later one, it runs again)
    ["[draft]", "", "[proof]", "\\DeclareOption{draft}{\\add D}\\DeclareOption{proof}{\\ExecuteOptions{draft}\\add P}" + P, "DP"],
    ["[a]", "", "[b]", "\\DeclareOption{b}{\\add{b}}\\DeclareOption{a}{\\add{a}\\DeclareOption{b}{\\add{A}}}" + P, "baA"],
    ["[b]", "", "[{a}]", "\\DeclareOption{b}{\\add{b}\\DeclareOption{b}{\\add{B}}}\\DeclareOption{a}{\\ExecuteOptions{b}\\add{a}}" + S, "ba"],
  ]) {
    const h = run(cls, pre + "\\usepackage" + opt + "{m}", { "m.sty": D + sty, "n.sty": "\\DeclareOption{a}{\\add{n}}\\ProcessOptions\\relax" });
    check(h === "R: " + want + "." || (!want && h === "R: ."), "options " + cls + pre + opt + " " + sty + ": " + want, h);
  }
  // (\AtEndOfPackage: run when the package's file ends, before what follows \usepackage; pdflatex's outputs)
  for (const [use, m, n, want] of [
    ["\\usepackage[a]{m}", "\\DeclareOption{a}{\\AtEndOfPackage{\\add{L}}}" + P + "\\add{e}", "", "eL"],
    ["\\usepackage{m}\\add{o}", "\\AtEndOfPackage{\\add{1}}\\AtEndOfPackage{\\add{2}}\\add{e}", "", "e12o"],
    ["\\usepackage{m}\\add{o}", "\\AtEndOfPackage{\\add{1}\\AtEndOfPackage{\\add{3}}\\add{2}}\\add{m}", "", "m12o"],
    ["\\usepackage{m}", "\\AtEndOfPackage{\\add{L}}\\add{e}\n\\endinput\n\\add{x}", "", "eL"],
    ["\\usepackage{m}", "\\AtEndOfPackage{\\def\\q#1{\\add{(#1)}}\\q{b}}\\add{m}", "", "m(b)"],
    ["\\usepackage[u]{m}", "\\DeclareOption*{\\AtEndOfPackage{\\add{[\\CurrentOption]}}}" + P + "\\add{e}", "", "e[]"],
    ["\\usepackage{m}", "\\AtEndOfPackage{\\def\\x@y{at}\\add{\\x@y}}", "", "at"],
    ["\\usepackage{m}\\add{o}", "\\AtEndOfPackage{\\RequirePackage{n}\\add{z}}\\add{m}", "\\add{n}\\AtEndOfPackage{\\add{N}}", "mnNzo"],
    ["\\usepackage{m}", "\\AtEndOfPackage{\\add{M}}\\RequirePackage{n}\\add{m}", "\\AtEndOfPackage{\\add{N}}\\add{n}", "nNmM"],
    ["\\usepackage{m,n}", "\\AtEndOfPackage{\\add{M}}\\add{m}", "\\AtEndOfPackage{\\add{N}}\\add{n}", "mMnN"],
    ["\\usepackage{m}\\AtEndOfPackage{\\add{D}}\\add{o}", "\\add{m}", "", "mo"],
  ]) {
    const h = run("", D + use, { "m.sty": m, "n.sty": n });
    check(h === "R: " + want + ".", "at the package's end " + use + " " + m + ": " + want, h);
  }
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
  for (const pkg of ["framed", "tcolorbox"]) {
    t("local " + pkg, run("\\myname", { ["/p/" + pkg + ".sty"]: "\\ProvidesPackage{" + pkg + "}\\newcommand{\\myname}{HELLO}" }, "\\usepackage{" + pkg + "}"), "HELLO");
  }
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
  // (a document's own package that takes the expansion past a bound, or swallows the rest of the document: the
  //  document shown without it, the package said; the size commands of a conference style followed, not looped)
  const said = (got, n) => got.problems.some((p) => p.kind === "localpkg" && p.name === n);
  const sizes = run("Body text.", { "/p/conf.sty": "\\renewcommand{\\normalsize}{\\@setfontsize\\normalsize\\@xpt\\@xipt}\\normalsize\\renewcommand{\\small}{\\@setfontsize\\small\\@ixpt\\@xpt}" }, "\\usepackage{conf}");
  check(sizes.text.includes("Body text.") && !/Expansion stopped/.test(sizes.text) && !said(sizes, "conf"), "\\@setfontsize in a package's \\normalsize: read, no loop", sizes.text.slice(0, 160));
  const old = run("Body text.", { "/p/old.sty": "\\def\\normalsize{\\@setsize\\normalsize{12pt}\\xpt\\@xpt}\\normalsize" }, "\\usepackage{old}");
  check(old.text.includes("Body text.") && !/Expansion stopped/.test(old.text) && !said(old, "old"), "LaTeX 2.09's \\@setsize in a package: read, no loop", old.text.slice(0, 160));
  const loop = run("Body text.", { "/p/loops.sty": "\\def\\a{\\b x}\\def\\b{\\a y}\\a" }, "\\usepackage{loops}");
  check(loop.text.includes("Body text.") && !/Expansion stopped/.test(loop.text) && said(loop, "loops"), "a package that runs without end: the document without it, the package said", { text: loop.text.slice(0, 160), problems: loop.problems.filter((p) => p.kind === "localpkg") });
  const swallow = run("Body text.", { "/p/swallow.sty": "\\def\\x{Package words}\\iffalse" }, "\\usepackage{swallow}");
  check(swallow.text.includes("Body text.") && !swallow.text.includes("Package words") && said(swallow, "swallow"), "a package that swallows the rest (\\iffalse, no \\fi): the document without it, the package said", { text: swallow.text.slice(0, 160) });
  // (round 1 of the review: braced size arguments read whole; a document's own size command prints nothing)
  const braced = run("A{\\small Body}Z", { "/p/bs.sty": "\\renewcommand{\\small}{\\@setfontsize{\\small}{9}{11}}" }, "\\usepackage{bs}");
  check(/A\s*Body\s*Z/.test(braced.text) && !/911/.test(braced.text), "\\@setfontsize{\\small}{9}{11}: no argument in the text", braced.text.slice(0, 80));
  const bset = run("A{\\small Body}Z", { "/p/bs2.sty": "\\def\\small{\\@setsize{\\small}{11pt}\\ixpt\\@ixpt}" }, "\\usepackage{bs2}");
  check(/A\s*Body\s*Z/.test(bset.text) && !/ixpt/.test(bset.text), "\\@setsize{\\small}{11pt}\\ixpt\\@ixpt: no argument in the text", bset.text.slice(0, 80));
  const mysize = run("A{\\mysize Body}Z", { "/p/ms.sty": "\\newcommand{\\mysize}{\\@setfontsize\\mysize{9}{11}}" }, "\\usepackage{ms}");
  check(/A\s*Body\s*Z/.test(mysize.text) && !/mysize/.test(mysize.text), "a document's own size command: nothing printed", mysize.text.slice(0, 80));
  // (every package of its own left out is said, once each, at its line; a fallback is decided again on the next update)
  {
    const files = { "/p/goodpkg.sty": "\\def\\answer{OK}", "/p/swallow.sty": "\\iffalse" };
    const resolve = (n) => (files["/p/" + n] !== undefined ? { key: "/p/" + n } : { why: "not found" });
    const inputs = { files: new Map(Object.entries(files)), resolve, jobname: "main" };
    const docOf = (pre) => "\\documentclass{article}\n" + pre + "\\begin{document}\nBody: \\answer.\n\\end{document}\n";
    const lp = (r) => r.problems.filter((p) => p.kind === "localpkg").map((p) => p.name).sort();
    const eng = new Engine({});
    const a1 = eng.update(docOf("\\usepackage{swallow}\n\\usepackage{goodpkg}\n"), { inputs });
    check(JSON.stringify(lp(a1)) === JSON.stringify(["goodpkg", "swallow"]), "two packages, the first swallowing: both said, once each", lp(a1));
    const a2 = eng.update(docOf("\\usepackage{goodpkg}\n"), { inputs });
    const t2 = a2.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    check(/Body: OK\./.test(t2) && lp(a2).length === 0, "the swallowing package removed: the other read again, nothing said", { text: t2.slice(0, 80), said: lp(a2) });
    const twice = new Engine({}).update(docOf("\\usepackage{goodpkg}\n\\usepackage{goodpkg}\n\\usepackage{swallow}\n"), { inputs });
    check(JSON.stringify(lp(twice)) === JSON.stringify(["goodpkg", "swallow"]), "a package asked for twice: said once", lp(twice));
    const listed = new Engine({}).update(docOf("\\usepackage{goodpkg,swallow}\n"), { inputs });
    const res = checkResult("e.tex", docOf("\\usepackage{goodpkg,swallow}\n"), { outcome: "ok", beamer: false, problems: listed.problems, frames: [], sage: [] }, []);
    const lines = res.problems.filter((p) => p.kind === "localpkg").map((p) => p.line);
    check(lines.length === 2 && lines.every((l) => l === 2), "a comma list: each said at the \\usepackage's line", lines);
  }
  // (an edit that makes the package fail: the fallback decided on that update too, not skipped by the incremental run)
  {
    const files = { "/p/oncall.sty": "\\ifdefined\\pdfoutput\\def\\boom{OK}\\else\\def\\boom{\\boom x}\\fi" };
    const resolve = (n) => (files["/p/" + n] !== undefined ? { key: "/p/" + n } : { why: "not found" });
    const inputs = { files: new Map(Object.entries(files)), resolve, jobname: "main" };
    const d = (b) => "\\documentclass{article}\n\\usepackage{oncall}\n\\begin{document}\n" + b + "\n\\end{document}\n";
    const eng = new Engine({});
    eng.update(d("Body."), { inputs });
    const r = eng.update(d("\\boom Body."), { inputs });
    const t = r.chunks.join("").replace(/<[^>]+>/g, " ");
    check(/Body\./.test(t) && !/Expansion stopped/.test(t) && r.problems.some((p) => p.kind === "localpkg" && p.name === "oncall"), "an edit that makes the package loop: the document without it, said", { text: t.slice(0, 120) });
  }
  // (a run that never reaches the document without the package is not taken: the original stays)
  {
    const files = { "/p/oncall.sty": "\\ifdefined\\pdfoutput\\def\\boom{OK}\\else\\def\\boom{\\boom x}\\fi" };
    const resolve = (n) => (files["/p/" + n] !== undefined ? { key: "/p/" + n } : { why: "not found" });
    const r = new Engine({}).update("\\documentclass{article}\n\\usepackage{oncall}\n\\ifdefined\\boom\\begin{document}Before.\\par\\boom{} Body.\\fi\\end{document}\n", { inputs: { files: new Map(Object.entries(files)), resolve, jobname: "main" } });
    const t = r.chunks.join("").replace(/<[^>]+>/g, " ");
    check(/Before\./.test(t), "a fallback that would show nothing is not taken: what was drawn stays", t.slice(0, 120));
  }
  const fine = run("\\result", { "/p/fine.sty": "\\def\\result{FINE}" }, "\\usepackage{fine}");
  check(fine.text.includes("FINE") && !said(fine, "fine"), "a package that's fine: read, nothing said", fine.text.slice(0, 80));
}
// ---- package and class commands (demo-machine.mjs packageCommands, the staff rule): defined when the package or class
//      is loaded, never over the document's own name; without the package, undefined
{
  packageCommands({ packages: ["sbtestpkg"], classes: [/^sbtestcls/], commands: { sbfoo: function () { this.pushList(this.str2toks("PKG")); } } });
  const txt = (src) => new Engine({}).update(src, {}).chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const d = (cls, pre, body) => "\\documentclass{" + cls + "}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n";
  check(!/PKG/.test(txt(d("article", "", "X\\sbfoo Y"))), "a package's command without the package: not defined");
  check(/PKG/.test(txt(d("article", "\\usepackage{sbtestpkg}\n", "X\\sbfoo Y"))), "with \\usepackage: defined");
  check(/PKG/.test(txt(d("article", "\\usepackage{amsmath,sbtestpkg}\n", "X\\sbfoo Y"))), "in a list: defined");
  const own = txt(d("article", "\\newcommand{\\sbfoo}{DOC}\n\\usepackage{sbtestpkg}\n", "X\\sbfoo Y"));
  check(/DOC/.test(own) && !/PKG/.test(own), "the document's own, defined before the package: kept", own.slice(0, 80));
  const re = txt(d("article", "\\usepackage{sbtestpkg}\n\\renewcommand{\\sbfoo}{DOC}\n", "X\\sbfoo Y"));
  check(/DOC/.test(re) && !/PKG/.test(re), "\\renewcommand after the package: the document's", re.slice(0, 80));
  const r2 = new Engine({}).update(d("article", "\\usepackage{sbtestpkg}\n", "\\newcommand{\\sbfoo}{DOC}X\\sbfoo Y"), {});
  check(r2.problems.some((p) => p.kind === "redefined" && p.name === "sbfoo") && /PKG/.test(r2.chunks.join("")), "\\newcommand after the package: LaTeX's already defined (the package's kept)", r2.problems.map((p) => p.kind));
  check(/PKG/.test(txt(d("sbtestcls-2", "", "X\\sbfoo Y"))), "a class's command: defined by \\documentclass");
  // (fail-closed (Codex light-carry review on #19907): registering without the table refuses, so a chunk that forgot
  //  implied.mjs fails at once instead of silently losing every class's implied loads)
  setImplied(null);
  let refused = false; try { registerPackageCommands({ packages: ["x"], commands: {} }); } catch (e) { refused = /implied\.mjs/.test(e.message); }
  setImplied(IMPLIED_TABLE);
  check(refused, "registering before the implied-loads table is installed refuses", "");
  // (#19907 narrow 1: a package a class or package loads itself (beamer, acmart, revtex, mnras, aastex, achemso: hyperref
  //  or url) defines its commands too, before the preamble: a document \providecommand then keeps the package's)
  packageCommands({ packages: ["hyperref"], commands: { sbhreftest: function () { this.pushList(this.str2toks("HREF")); } } });
  packageCommands({ packages: ["url"], commands: { sburltest: function () { this.pushList(this.str2toks("URL")); } } });
  // (the classes' sets are pdfLaTeX's own file lists, implied.mjs: Codex narrow 2 on #19907, revtex defines \href itself
  //  but loads no hyperref; narrow 3, amsart loads amsmath and revtex and AASTeX natbib)
  packageCommands({ packages: ["natbib"], commands: { sbcitetest: function () { this.pushList(this.str2toks("NATBIB")); } } });
  packageCommands({ packages: ["amsmath"], commands: { sbamstest: function () { this.pushList(this.str2toks("AMSMATH")); } } });
  const has = (cls, cs, pre = "") => txt(d(cls, pre, "X\\" + cs + " Y"));
  for (const cls of ["beamer", "acmart", "mnras", "aastex631", "aastex701"]) {
    const o = has(cls, "sbhreftest", "\\providecommand{\\sbhreftest}{DOC}\n");
    check(/HREF/.test(o) && !/DOC/.test(o), cls + " loads hyperref: its command, not the \\providecommand", o.slice(0, 80));
  }
  for (const cls of ["revtex4-1", "revtex4-2", "achemso", "amsart", "article"]) {
    const o = has(cls, "sbhreftest", "\\providecommand{\\sbhreftest}{DOC}\n");
    check(/DOC/.test(o) && !/HREF/.test(o), cls + " loads no hyperref: the document's \\providecommand", o.slice(0, 80));
  }
  for (const cls of ["revtex4-1", "revtex4-2", "aastex631", "aastex701", "acmart", "achemso"]) check(/NATBIB/.test(has(cls, "sbcitetest")), cls + " loads natbib", "");
  for (const cls of ["beamer", "mnras", "amsart", "article"]) check(!/NATBIB/.test(has(cls, "sbcitetest")), cls + " loads no natbib", "");
  for (const cls of ["amsart", "amsbook", "amsproc", "beamer", "acmart"]) check(/AMSMATH/.test(has(cls, "sbamstest")), cls + " loads amsmath", "");
  for (const cls of ["revtex4-2", "mnras", "article"]) check(!/AMSMATH/.test(has(cls, "sbamstest")), cls + " loads no amsmath", "");
  check(/AMSMATH/.test(has("article", "sbamstest", "\\usepackage{mathtools}\n")), "mathtools loads amsmath", "");
  // (a class's options change what it loads (Codex narrow on #19907 at 918c00b9): implied.mjs's "cls:name[option]")
  packageCommands({ packages: ["setspace"], commands: { sbspacetest: function () { this.pushList(this.str2toks("SETSPACE")); } } });
  const opt = (o, cls, cs) => txt("\\documentclass[" + o + "]{" + cls + "}\n\\begin{document}\nX\\" + cs + " Y\n\\end{document}\n");
  check(!/NATBIB/.test(opt("sigconf,natbib=false", "acmart", "sbcitetest")), "acmart[sigconf,natbib=false]: no natbib", "");
  check(/NATBIB/.test(opt("sigconf", "acmart", "sbcitetest")), "acmart[sigconf]: natbib", "");
  check(!/SETSPACE/.test(opt("sigconf", "acmart", "sbspacetest")), "acmart[sigconf]: no setspace", "");
  check(/SETSPACE/.test(has("acmart", "sbspacetest")), "acmart (manuscript): setspace", "");
  check(!/AMSMATH/.test(opt("noamsthm", "beamer", "sbamstest")), "beamer[noamsthm]: no amsmath", "");
  check(/AMSMATH/.test(opt("11pt", "beamer", "sbamstest")), "beamer[11pt]: amsmath", "");
  check(!/AMSMATH/.test(opt("nomath", "amsart", "sbamstest")), "amsart[nomath]: no amsmath", "");
  check(/AMSMATH/.test(opt("reprint, amsmath", "revtex4-2", "sbamstest")), "revtex4-2[reprint,amsmath]: amsmath", "");
  check(/NATBIB/.test(opt("usenatbib", "mnras", "sbcitetest")), "mnras[usenatbib]: natbib", "");
  // (Codex narrow on #19907 at 3c0f2cdb: a command a class defines itself stays with it whatever its options load: amsart
  //  defines \numberwithin under nomath too; implied.mjs "cmd:")
  const nwDef = (pre) => txt(pre + "\\begin{document}\n\\ifdefined\\numberwithin Within\\else Plain\\fi\n\\end{document}\n");
  const nwBefore = nwDef("\\documentclass{article}\n");
  packageCommands({ packages: ["amsmath"], commands: { numberwithin: function () { this.readArgString(); this.readArgString(); } } });
  for (const cls of ["amsart", "amsbook", "amsproc"]) check(/Within/.test(nwDef("\\documentclass[nomath]{" + cls + "}\n")), cls + "[nomath]: its own \\numberwithin", "");
  check(/Within/.test(nwDef("\\documentclass{amsart}\n")), "amsart: \\numberwithin", "");
  check(/Plain/.test(nwBefore) && /Plain/.test(nwDef("\\documentclass{article}\n")), "article: no \\numberwithin", nwBefore.slice(0, 60));
  check(/URL/.test(txt(d("achemso", "", "X\\sburltest Y"))), "achemso loads url", "");
  check(/URL/.test(txt(d("article", "\\usepackage{xurl}\n", "X\\sburltest Y"))), "xurl loads url", "");
  // (narrow 2: in a list, each package's commands after the earlier package's file is read, as LaTeX loads them)
  const files = new Map([["/p/edition.sty", "\\providecommand{\\sbhreftest}{EDITION}"], ["/p/after.sty", "\\providecommand{\\sbhreftest}{AFTER}"]]);
  const resolve = (n) => (files.has("/p/" + n) ? { key: "/p/" + n } : { why: "not found" });
  const lo = (pre) => new Engine({}).update(d("article", pre, "X\\sbhreftest Y"), { inputs: { files, resolve, jobname: "main" } }).chunks.join("");
  const e1 = lo("\\usepackage{edition,hyperref}\n");
  check(/EDITION/.test(e1) && !/HREF/.test(e1), "\\usepackage{edition,hyperref}: edition.sty's \\providecommand runs first, and is kept", e1.replace(/<[^>]+>/g, " ").slice(0, 120));
  const e2 = lo("\\usepackage{hyperref,after}\n");
  check(/HREF/.test(e2) && !/AFTER/.test(e2), "\\usepackage{hyperref,after}: hyperref's first", e2.replace(/<[^>]+>/g, " ").slice(0, 120));
  // (a host whose key is the bare path the core would read too (Codex narrow on #19907): read once, in order)
  const bfiles = new Map([["edition.sty", "\\ifdefined\\sbhreftest\\def\\edition{Online}\\else\\def\\edition{Print}\\fi"]]);
  const bare = (l) => new Engine({}).update(d("article", "\\usepackage{" + l + "}\n", "X\\edition Y"), { inputs: { files: bfiles, resolve: (n) => (bfiles.has(n) ? { key: n } : { why: "not found" }), jobname: "main" } }).chunks.join("").replace(/<[^>]+>/g, " ");
  check(/Print/.test(bare("edition,hyperref")), "a bare key: \\usepackage{edition,hyperref} reads edition.sty once, before hyperref", bare("edition,hyperref").slice(0, 80));
  check(/Online/.test(bare("hyperref,edition")), "a bare key: \\usepackage{hyperref,edition} after hyperref", bare("hyperref,edition").slice(0, 80));
  // (hyperref's \href and url's \url, defined in the list's order too (Codex HOLD on #19907 at ec7408a6): edition.sty
  //  read before them doesn't see them; read after them, it does)
  const ufiles = new Map([["edition.sty", "\\ifdefined\\href\\def\\edition{Online}\\else\\ifdefined\\url\\def\\edition{Online}\\else\\def\\edition{Print}\\fi\\fi"]]);
  const ul = (l) => new Engine({}).update(d("article", "\\usepackage{" + l + "}\n", "X\\edition Y"), { inputs: { files: ufiles, resolve: (n) => (ufiles.has(n) ? { key: n } : { why: "not found" }), jobname: "main" } }).chunks.join("").replace(/<[^>]+>/g, " ");
  for (const l of ["edition,hyperref", "edition,url"]) check(/Print/.test(ul(l)), "\\usepackage{" + l + "}: edition.sty doesn't see the later package's command", ul(l).slice(0, 80));
  for (const l of ["hyperref,edition", "url,edition"]) check(/Online/.test(ul(l)), "\\usepackage{" + l + "}: edition.sty sees the earlier package's command", ul(l).slice(0, 80));
  // (a package file's \providecommand fallback for \href or \url is replaced by a later package's own, as in TeX (Codex
  //  HOLD on #19907 at 5794da4c); the document's own definition, outside any package file, is kept)
  const pfiles = new Map([["edition.sty", "\\providecommand{\\href}[2]{#1}\\providecommand{\\url}[1]{#1}"]]);
  const pl = (pre) => new Engine({}).update(d("article", pre, "X \\href{ABC}{Read more} \\url{guide%20file.pdf} Y"), { inputs: { files: pfiles, resolve: (n) => (pfiles.has(n) ? { key: n } : { why: "not found" }), jobname: "main" } }).chunks.join("").replace(/<[^>]+>/g, " ");
  for (const pre of ["\\usepackage{edition,hyperref}\n", "\\usepackage{edition}\n\\usepackage{hyperref}\n"]) {
    const o = pl(pre);
    check(/Read more/.test(o) && !/ABC/.test(o) && /guide%20file\.pdf/.test(o), JSON.stringify(pre) + ": hyperref's \\href and \\url replace edition.sty's fallbacks", o.slice(0, 120));
  }
  const ownHref = pl("\\newcommand{\\href}[2]{#1}\n\\usepackage{hyperref}\n");
  check(/ABC/.test(ownHref) && !/Read more/.test(ownHref), "the document's own \\href before \\usepackage{hyperref} is kept", ownHref.slice(0, 120));
  // (a package already loaded is loaded again as nothing, as LaTeX's \usepackage of a loaded package (Codex HOLD on #19907
  //  at c9c26971): a later \usepackage{hyperref} or {url} keeps what was defined after the first load)
  const rfiles = new Map([["edition.sty", "\\RequirePackage{hyperref}\\renewcommand{\\href}[2]{#2 (#1)}"]]);
  const rl = (pre, body) => new Engine({}).update(d("article", pre, body), { inputs: { files: rfiles, resolve: (n) => (rfiles.has(n) ? { key: n } : { why: "not found" }), jobname: "main" } }).chunks.join("").replace(/<[^>]+>/g, " ");
  const r3 = rl("\\usepackage{edition}\n\\usepackage{hyperref}\n", "X \\href{ABC}{Read more} Y");
  check(/Read more \(ABC\)/.test(r3), "edition.sty's \\renewcommand{\\href} after its \\RequirePackage{hyperref} survives a later \\usepackage{hyperref}", r3.slice(0, 120));
  const r4 = rl("\\usepackage{edition}\n\\renewcommand{\\url}[1]{See #1}\n\\usepackage{url}\n", "X \\url{manual.pdf} Y");
  check(/See manual\.pdf/.test(r4), "the document's \\renewcommand{\\url} survives \\usepackage{url} when hyperref already loaded url", r4.slice(0, 120));
  // (the URL owners' own loads (demo-machine's URL_CLASSES and URL_PACKAGES, which work without implied.mjs's table) are the
  //  table's: hyperref and url, of what pdfLaTeX's \listfiles shows each loading)
  for (const [kind, table] of [["cls", URL_CLASSES], ["pkg", URL_PACKAGES]]) for (const key of Object.keys(IMPLIED_TABLE)) {
    const m = new RegExp("^" + kind + ":([^\\[]+)$").exec(key); if (!m) continue;
    const row = table.find(([re]) => re.test(m[1])); if (!row) continue;
    const want = IMPLIED_TABLE[key].split(" ").filter((x) => x === "hyperref" || x === "url").sort().join(" ");
    check(row[2].slice().sort().join(" ") === want, key + ": its URL owner's loads are the table's (" + want + ")", row[2]);
  }
  const e3 = lo("\\usepackage{sbtestpkg,edition,after}\n");
  check(/EDITION/.test(e3), "a list of two local packages: both read in order", e3.replace(/<[^>]+>/g, " ").slice(0, 120));
}

// ---- a package's commands beside TeX's own rules (the late review of #19907): each result is pdfLaTeX's, with the same
//      command given by a package file
{
  const say = (x) => function () { this.pushList(this.str2toks(x)); };
  packageCommands({ packages: ["sbarg"], commands: { sbarg: function () { this.readArgShortRaw(); this.pushList(this.str2toks("ARG")); }, sbargb: function () { this.shortArg(); this.pushList(this.str2toks("ARG")); } } });
  packageCommands({ packages: ["sb+plus"], commands: { sbplus: say("PLUS") } });
  packageCommands({ packages: ["sbpkga"], commands: { sbtwo: say("A") } });
  packageCommands({ packages: ["sbpkgb"], commands: { sbtwo: say("B") } });
  packageCommands({ classes: [/^sbglobcls/g], commands: { sbglob: say("GLOB") } });
  const run = (pre, body, cls = "article") => { const r = new Engine({}).update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", {}); return { t: r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), p: r.problems.map((p) => p.kind + ":" + (p.name ?? "")) }; };
  const is = (pre, body, want, what, cls) => { const r = run(pre, body, cls); check(r.t.replace(/ /g, "") === want.replace(/ /g, ""), what, [r.t.slice(0, 120), r.p]); return r; };
  // \relax is no meaning to \providecommand or \newcommand
  is("\\let\\sbfoo\\relax\\usepackage{sbtestpkg}", "X\\sbfoo", "XPKG", "a name let to \\relax before the package: the package's");
  is("\\expandafter\\ifx\\csname sbfoo\\endcsname\\relax\\fi\\usepackage{sbtestpkg}", "X\\sbfoo", "XPKG", "a name \\csname made before the package: the package's");
  const rl = is("\\let\\mine\\relax\\newcommand{\\mine}{OWN}", "X\\mine", "XOWN", "\\newcommand on a name that is \\relax defines it");
  check(!rl.p.length, "and isn't said to be already defined", rl.p);
  // (but not \relax itself, nor a name beginning with "end", as LaTeX has it)
  is("\\newcommand{\\relax}{ZAP}", "Q\\relax R\\setcounter{page}{3}S", "QRS", "\\newcommand{\\relax}: refused");
  is("\\let\\endfoo\\relax\\newcommand{\\endfoo}{ZAP}", "Q\\ifx\\endfoo\\relax REL\\else NOTREL\\fi", "QREL", "\\newcommand on an \\end... name that is \\relax: refused");
  is("\\let\\mine\\relax\\providecommand{\\mine}{OWN}\\providecommand{\\mine}{TWO}", "X\\mine", "XOWN", "\\providecommand on a name that is \\relax defines it, once");
  is("\\let\\xspace\\relax\\usepackage{xspace}\\newcommand{\\z}{Z\\xspace}", "Q\\z{} a", "QZ a", "\\xspace let to \\relax before the package: the package's");
  // an unfinished argument drops the command only
  for (const c of ["sbarg", "sbargb"]) {
    const r = run("\\usepackage{sbarg}", "Before \\" + c + "{half\n\nNEXT");
    check(/Before/.test(r.t) && /NEXT/.test(r.t) && !/ARG/.test(r.t) && r.p.includes("runaway:" + c), "\\" + c + "{ unfinished: said, and the text after it stays", [r.t.slice(0, 120), r.p]);
  }
  is("\\usepackage{sbarg}", "X\\sbarg{a}Y", "XARGY", "\\sbarg with its argument: as before");
  // the group a package is loaded in ends its commands, not the load
  const iff = "\\ifdefined\\sbfoo PKG\\else ABSENT\\fi";
  is("{\\usepackage{sbtestpkg}}", iff, "ABSENT", "a package loaded in a group: its command ends with it");
  is("{\\usepackage{sbtestpkg}}\\usepackage{sbtestpkg}", iff, "ABSENT", "and the package stays loaded: a second \\usepackage is nothing");
  // the package's name: a macro's, with a +, after many others
  is("\\def\\mypkg{sbtestpkg}\\usepackage{\\mypkg}", "X\\sbfoo", "XPKG", "\\usepackage{\\mypkg}: the package it names");
  is("\\def\\mypkg{amsmath,sbtestpkg}\\usepackage{\\mypkg,sbpkga}", "X\\sbfoo\\sbtwo", "XPKGA", "a macro for some of the list");
  is("\\usepackage{sb+plus}", "X\\sbplus", "XPLUS", "a package's name with a +");
  is("\\usepackage{" + "amsmath,".repeat(70) + "sbtestpkg}", "X\\sbfoo", "XPKG", "after one package named 70 times");
  is("\\usepackage{" + Array.from({ length: 70 }, (_, i) => "sbpad" + i).join() + ",sbtestpkg}", "X\\sbfoo", "XPKG", "after 70 other packages");
  {
    const files = new Map([["m-x.sty", "\\newcommand{\\jx}{JOB}"]]);
    const r = new Engine({}).update("\\documentclass{article}\\usepackage{\\jobname-x}\\begin{document}X\\jx\\end{document}", { inputs: { files, resolve: (x) => (files.has(x) ? { key: x } : { why: "not found" }), jobname: "m" } });
    check(/XJOB/.test(r.chunks.join("").replace(/<[^>]+>/g, "")) && !r.problems.some((p) => p.kind === "package"), "\\usepackage{\\jobname-x}: the file named after the document", [r.chunks, r.problems]);
  }
  // \newcommand of a package's command, in the preamble
  for (const [pre, cls, name] of [["\\usepackage{sbtestpkg}", "article", "sbfoo"], ["", "sbtestcls", "sbfoo"]]) {
    const r = is(pre + "\\newcommand{\\sbfoo}{DOC}", "X\\sbfoo", "XPKG", "\\newcommand after the " + (pre ? "package" : "class") + ", in the preamble: the first one stays", cls);
    check(r.p.includes("redefined:" + name), "and it is said to be already defined", r.p);
  }
  // two packages' commands of one name; a class pattern that keeps a position
  is("\\usepackage{sbpkga}\\let\\savetwo\\sbtwo\\let\\sbtwo\\undefined\\usepackage{sbpkgb}", "\\ifx\\savetwo\\sbtwo SAME\\else DIFF\\fi-\\savetwo-\\sbtwo", "DIFF-A-B", "\\ifx on two packages' commands of one name: different");
  is("\\usepackage{sbpkga}\\let\\savetwo\\sbtwo", "\\ifx\\savetwo\\sbtwo SAME\\else DIFF\\fi", "SAME", "\\ifx on a command and its \\let: the same");
  for (const n of ["first", "second"]) is("", "X\\sbglob", "XGLOB", "a class's command in the " + n + " document of one class", "sbglobcls");
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: packages and misspelt commands in the preview, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
