// ci: checks.3 order=106 runner=bun
// The LaTeX editor's pure parts, without a browser: the bytes <-> text rules (save.ts), the image resolver and sniffer
// (images.ts), the chunk splitter (split.ts), the highlighter's tokenizer (highlight.ts), the flag (boot.ts) and the
// request gate (gate.ts); and the renderer's unclosed formulas (engine/render.mjs, KaTeX stubbed).
//   bun web/latex/test-latex-units.mjs   (in CI since #622: the engine's render checks, short verbatim among them)
import { openBytes, encodeText, EDIT_MAX } from "./save.ts";
import { imageCandidates, imageRef, notFoundWhy, relativePath, sniffImage, admitImageBytes, IMAGE_BOUNDS } from "./images.ts";
import { splitChunk, PIECE_MAX, CHUNK_MAX, SPLIT_DEPTH, bytes, weight, tooLargeProblem, boundRender, RENDER_BOUNDS } from "./split.ts";
import { watchdog, WATCHDOG_MS, LATE_MS } from "./watchdog.ts";
import { autoClose } from "./envclose.ts";
import { tokenizeLine } from "./highlight.ts";
import { desktopApp, APP_NO_RUN, texSandboxFor } from "./boot.ts";
import { latexChecks, LATEX_CHECKS } from "../notebook/selftest-latex.js";
import { readFileSync } from "node:fs";
import { RenderGate } from "./gate.ts";
import { boxClass } from "./boxclass.mjs";
import { EXAMPLES } from "../../scripts/latex-examples.mjs";
import { makeAnchor, locate } from "./comments.ts";
import { Engine, withBeamer, withLists, once, declaresBeamer, declaresLists, declaresInternals } from "./engine/pipeline.mjs";
import { coldRun, incremental } from "./engine/incremental-demo.mjs";
import { safePreviewHtml } from "../safe-preview.ts";
import { PMap } from "./core/pmap.mjs";
import { setKatex, installTables, installLengths, render, installBeamer, installExam, installBoxes, installFigures, installJournals, installLists, installNatbib, NEWPAGE, BOX_MAX, BOX_KEY, boxCost, fitsBoxes, installInternals } from "./engine/render.mjs";
installInternals(await import("./engine/internals.mjs"));
installTables(await import("./engine/tables.mjs"));
// (a heading's afterskip by a length, with the lengths' code not there yet: asked for, no throw; checked below)
const gapDoc = "\\documentclass{article}\\makeatletter\\def\\p{\\@startsection{paragraph}{4}{0pt}{1ex}{\\gap}{}}\\makeatother\\newlength{\\gap}\\setlength{\\gap}{-1em}\\begin{document}\\p{Title} Body.\\end{document}";
const gapFirst = new Engine().update(gapDoc, { cold: true });
installLengths(await import("./engine/lengths.mjs"));
import { itemKey } from "./engine/sagetex.mjs";
import * as beamerCode from "./engine/beamer.mjs";
import * as figuresCode from "./engine/figures.mjs";
import * as listsCode from "./engine/lists.mjs";
import * as journalsCode from "./engine/journals.mjs";
import { JOURNAL_NAMES } from "./engine/symbols.mjs";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
import { NAME_MAX, NAME_TOTAL } from "./engine/refnames.mjs";
installRefNames(refNamesCode); installSageShow(sageShowCode);
// (TikZ's drawing, a lazy chunk in the browser: installed here from the start, as the CLI does; its laziness is
//  test-latex-tikz.mjs's)
installFigures(figuresCode);
installJournals(journalsCode);
// natbib's citations are a chunk (engine/natbib.mjs): before it is installed the render asks for it and cites as LaTeX's
// own \cite, numbered, never blank or a crash; loaded once, the same text rendered again; preloaded where natbib is declared
const NATCHUNK = [];
{
  const { withChunks, declaresNatbib } = await import("./engine/pipeline.mjs");
  const doc = (pre, cls = "article") => "\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\nA: \\citep[see][p.~2]{a}.\n\\begin{thebibliography}{1}\n\\bibitem[Ann(2000)]{a} A.\n\\end{thebibliography}\n\\end{document}\n";
  const text = (r) => r.chunks.join("").replace(/<[^>]+>/g, ""), N = doc("\\usepackage{natbib}"), eng = new Engine(), before = eng.update(N, { cold: true });
  let loads = 0; const failed = await withChunks(new Engine().update(N, { cold: true }), { natbib: () => Promise.reject(new Error("offline")) }, () => null);
  NATCHUNK.push(["natbib-chunk-asked-for", before.needNatbib === true && /A: \[/.test(text(before)) && !new Engine().update(doc(""), { cold: true }).needNatbib && new Engine().update(doc("", "aastex631"), { cold: true }).needNatbib, text(before).slice(0, 200)],
    ["natbib-chunk-that-fails-is-said", failed.problems.some((p) => p.kind === "natbib") && /natbib's citations could not be loaded/.test(text(failed)), text(failed).slice(0, 200)]);
  // (the chunk not to be had: an author or a year isn't known, so "?", never the number of a section with that \label)
  const FA = "\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n\\section{One}\\label{a}By \\citeauthor{a} in \\citeyear{a} \\citeyearpar{a}, \\citealt{a}.\n\\begin{thebibliography}{1}\n\\bibitem[Ann(2000)]{a} A.\n\\end{thebibliography}\n\\end{document}\n";
  const fa = await withChunks(new Engine().update(FA, { cold: true }), { natbib: () => Promise.reject(new Error("offline")) }, () => null);
  NATCHUNK.push(["natbib-chunk-that-fails-no-section-number", /By \[\?\] in \[\?\] \[\?\], \[/.test(text(fa)) && fa.problems.some((p) => p.kind === "natbib"), text(fa).slice(0, 200)]);
  const after = await withChunks(before, { natbib: async () => { loads++; installNatbib(await import("./engine/natbib.mjs")); } }, () => eng.update(N));
  NATCHUNK.push(["natbib-chunk-loaded-and-rendered-again", loads === 1 && !after.needNatbib && /A: \(see Ann, 2000, p\.\s2\)/.test(text(after)), text(after).slice(0, 200)]);
  const pre = [[N, true], [doc("\\usepackage[round,\n sort]{amsmath, natbib}"), true], [doc("", "aastex701"), true], [doc("", "elsarticle"), true], ...["revtex4", "revtex4-1", " revtex4-2 ", "acmart"].map((c) => [doc("", c), true]), [doc("", "revtex4-3"), false], [doc("%\\usepackage{natbib}"), false], [doc("\\usepackage{natbibx}"), false], [doc(""), false]].filter(([t, w]) => declaresNatbib(t) !== w);
  NATCHUNK.push(["natbib-chunk-preloaded-where-declared", pre.length === 0, pre]);
}

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
for (const [k, ok, d] of NATCHUNK) check(k, ok, d);
// (bytes of strings and byte lists, joined without spreading: a fixture is 3 MiB)
const u8 = (...parts) => { const bs = parts.map((p) => (typeof p === "string" ? new TextEncoder().encode(p) : Uint8Array.from(p))); const out = new Uint8Array(bs.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of bs) { out.set(b, at); at += b.length; } return out; };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---- the lists' code (engine/lists.mjs), a lazy chunk in the browser: until it is there, LaTeX's own labels and a result
// that asks for it (needLists), and only for a document that needs it; a failed fetch is said; the preload's names
{
  const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", one = "\\begin{enumerate}[label=(\\alph*)]\\item A\\end{enumerate}";
  const D = doc("\\usepackage{enumitem}", one), CALC = doc("\\usepackage{calc}\\newcounter{n}\\setcounter{n}{3*4+1}", "\\arabic{n}");
  const need = (d) => !!new Engine().update(d).needLists;
  check("lists-asked-for-only-when-needed", need(D) && need(CALC) && need(doc("\\usepackage{enumerate}", "\\begin{enumerate}[(a)]\\item A\\end{enumerate}")) && !need(doc("", "\\begin{enumerate}\\item A\\end{enumerate}")) && !need(doc("\\newcounter{n}\\setcounter{n}{3}", "x")), [need(D), need(CALC)]);
  // (what else asks: a format of the document's own, a counter's value from another's, \numexpr, a caption outside a float,
  //  a line added to the contents, an itemize's own mark; not what most documents have)
  const T = "\\newtheorem{t}{T}[section]\\newcounter{n}", F = "\\begin{t}x\\end{t}\\begin{equation}y\\end{equation}";
  const asked = [["\\renewcommand{\\thesection}{\\Roman{section}}", ""], ["\\def\\theequation{\\arabic{equation}a}", ""], ["\\counterwithin{equation}{section}", ""], ["\\usepackage{amsmath}\\numberwithin{equation}{section}", ""], ["\\renewcommand{\\labelitemi}{--}", "\\begin{itemize}\\item a\\end{itemize}"],
    ["", "\\setcounter{n}{\\value{section}}"], ["", "\\setcounter{n}{\\numexpr 1+1\\relax}"], ["", "\\captionof{figure}{C}"], ["", "\\addcontentsline{toc}{section}{X}"]].filter(([p, b]) => !need(doc(T + p, F + b)));
  const plain = ["\\setcounter{tocdepth}{2}\\setcounter{section}{3}\\addtocounter{equation}{-1}", "\\tableofcontents\\begin{itemize}\\item a\\end{itemize}\\listoffigures\\appendix\\section{A}"].filter((b) => need(doc(T, F + b)));
  check("lists-asked-for-by-formats-and-values", !asked.length && !plain.length, [asked, plain]);
  const wrong = [["\\renewcommand{\\thesection}{\\Roman{section}}", true], ["\\begin{subequations}", true], ["\\setcounter{n}{\\value{m}}", true], ["\\setcounter{tocdepth}{2}\\newcommand{\\R}{x}", false], ["\\usepackage{enumitem}", true], ["\\usepackage[shortlabels]{amsmath, enumitem}", true], ["\\usepackage{enumerate}", true], ["\\usepackage{calc}", true], ["\\usepackage{mathtools}", true], ["% \\usepackage{enumitem}", false], ["\\usepackage{geometry}", false], ["\\usepackage{calculator}", false]].filter(([t, w]) => declaresLists(t) !== w);
  check("lists-preload", !wrong.length, wrong);
  check("internals-preload", ["\\@startsection{a}", "x\\@for\\y:=a,b\\do{}", "\\g@addto@macro\\x{y}", "\\MakeShortVerb{\\|}"].every(declaresInternals) && !["\\section{A}", "\\usepackage[a]{b}\\PassOptionsToPackage{a}{b}", "@for x@startsection.y"].some(declaresInternals));
  const e0 = new Engine(), bad = await withLists(e0.update(D), () => Promise.reject(new Error("offline")), () => e0.update(D));
  check("lists-chunk-failed-is-said", bad.chunks.join("").includes(">1.<") && JSON.stringify(bad.problems).includes("lists"), bad.problems);
  const e1 = new Engine(), e2 = new Engine(), load = once(() => Promise.resolve(listsCode).then(installLists));
  const a = e1.update(D), c = e2.update(CALC);
  const a2 = await withLists(a, load, () => e1.update(D)), c2 = await withLists(c, load, () => e2.update(CALC));
  check("lists-chunk-then-the-same-text-again", a2.chunks.join("").includes(">(a)<") && !a2.needLists && /13/.test(c2.chunks.join("")) && !c2.needLists, [a2.chunks, c2.chunks]);
}

// ---- save.ts: the fixtures, each opened, its text encoded back unedited (the open-time assertion), then edited
const BOM = [0xef, 0xbb, 0xbf];
const FIXTURES = [
  ["lf", u8("\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n"), "\n"],
  ["crlf", u8("\\documentclass{article}\r\n\\begin{document}\r\nx\r\n\\end{document}\r\n"), "\r\n"],
  ["bom", u8(BOM, "\\begin{document}\nx\n\\end{document}\n"), "\n"],
  ["bom-crlf", u8(BOM, "a\r\nb\r\n"), "\r\n"],
  ["no-final-newline", u8("a\nb"), "\n"],
  ["large-3MiB", u8("x".repeat(3 * 2 ** 20 - 2) + "\n"), "\n"],
  ["non-ascii", u8("Résumé: ∑ 𝔸 € — ok\n"), "\n"],
];
for (const [name, b, eol] of FIXTURES) {
  const o = openBytes(b);
  check("open-" + name, o.kind === "text" && o.saveable && o.eol === eol && same(encodeText(o.text, o.eol), b), { kind: o.kind, saveable: o.saveable, why: o.why, eol: o.eol });
  // edited: a line appended, saved, read back
  if (o.kind === "text") {
    const edited = o.text + "added\n", out = encodeText(edited, o.eol);
    const back = openBytes(out);
    const bomCount = out.reduce((n, x, i) => n + (x === 0xef && out[i + 1] === 0xbb && out[i + 2] === 0xbf ? 1 : 0), 0);
    check("edit-" + name, back.kind === "text" && back.text === edited && back.eol === o.eol && bomCount === (b[0] === 0xef ? 1 : 0) && (b[0] !== 0xef || (out[0] === 0xef && out[1] === 0xbb && out[2] === 0xbf)), { bomCount });
  }
}
check("fixture-count-computed", FIXTURES.length === 7, FIXTURES.length);
check("open-mixed-endings-no-save", (() => { const o = openBytes(u8("a\r\nb\nc\r\n")); return o.kind === "text" && !o.saveable && /mixes/.test(o.why); })(), null);
check("open-lone-cr-no-save", (() => { const o = openBytes(u8("a\rb\n")); return o.kind === "text" && !o.saveable; })(), null);
check("open-nul-binary", openBytes(u8("a", [0], "b")).kind === "binary", null);
check("open-invalid-utf8-binary", openBytes(new Uint8Array([0x61, 0xff, 0x62])).kind === "binary", null);
check("open-over-4MiB-no-save", (() => { const o = openBytes(u8("y".repeat(EDIT_MAX + 1))); return o.kind === "text" && !o.saveable; })(), null);
check("encode-never-prepends-bom", same(encodeText("abc", "\n"), u8("abc")) && same(encodeText("\ufeffabc", "\n"), u8(BOM, "abc")), null);

// ---- images.ts: the resolver (as TeX: the file's folder, then \graphicspath's; up with ../, never above the top) and the sniffer
const doc = "/papers/a/main.tex";
const ok = (arg) => { const r = imageCandidates(arg, doc); return r.ok ? r.paths : r.why; };
check("img-plain", JSON.stringify(ok("fig.png")) === JSON.stringify(["/papers/a/fig.png"]), ok("fig.png"));
check("img-no-ext", ok("fig").length === 7 && ok("fig")[0] === "/papers/a/fig" && ok("fig")[1] === "/papers/a/fig.png", ok("fig"));
check("img-subfolder", ok("img/x.svg")[0] === "/papers/a/img/x.svg", ok("img/x.svg"));
for (const [n, a] of [["url", "https://x/y.png"], ["pct", "fig%2f..%2fx.png"], ["pct-dot", "%2e%2e/x.png"], ["backslash", "a\\b.png"], ["above-top", "../../../x.png"], ["nul", "a\u0000b"], ["data", "data:image/png;base64,AAAA"]])
  check("img-refused-" + n, typeof ok(a) === "string", ok(a));
// (William's L2, Nov 2: cv.tex in "LaTeX examples/", images.png at the top: TeX names it ../images.png)
check("img-parent", JSON.stringify(ok("../fig.png")) === JSON.stringify(["/papers/fig.png"]) && ok("../../top.png")[0] === "/top.png", [ok("../fig.png"), ok("../../top.png")]);
// (William, Nov 2: a leading "/" is the workspace's top folder, never the real filesystem's; searched alone, as TeX does)
check("img-leading-slash", JSON.stringify(ok("/abs.png")) === JSON.stringify(["/abs.png"]) && ok("/d/x")[0] === "/d/x" && imageCandidates("/x.png", doc, ["figs/"]).searched.join() === "/"
  && imageCandidates("/x.png", "/c/w/a.tex", [], "/c/w").paths[0] === "/c/w/x.png" && typeof ok("/../x.png") === "string" && !imageCandidates("/../x.png", "/c/w/a.tex", [], "/c/w").ok, [ok("/abs.png"), imageCandidates("/x.png", "/c/w/a.tex", [], "/c/w")]);
check("img-leading-slash-hint", notFoundWhy("/ex/cv.tex", ["/"], [], false, "/images.png") === "not found in the top folder (a leading / is the workspace's top folder)", notFoundWhy("/ex/cv.tex", ["/"], [], false, "/images.png"));
check("img-dot-and-sibling", ok("./x.png")[0] === "/papers/a/x.png" && ok("a//b.png")[0] === "/papers/a/a/b.png" && ok("../ab/x.png")[0] === "/papers/ab/x.png", [ok("./x.png"), ok("../ab/x.png")]);
{
  const r = imageCandidates("fig", doc, ["figs/", "../shared/", "/abs/", "../../../../up/"]);
  check("img-graphicspath", r.ok && r.paths[0] === "/papers/a/fig" && r.paths.includes("/papers/a/figs/fig.png") && r.paths.includes("/papers/shared/fig.png") && JSON.stringify(r.searched) === JSON.stringify(["/papers/a", "/papers/a/figs", "/papers/shared"]), r);
  // (every folder with one extension before the next extension, as graphics tries them: B6088 #18)
  const at = (x) => r.paths.indexOf(x);
  check("img-extension-before-folder", at("/papers/a/figs/fig.png") < at("/papers/a/fig.jpg") && at("/papers/a/fig.png") < at("/papers/a/figs/fig.png"), r.paths);
  // (each picture with the folders of the \graphicspath in force where it stands, local to its group: B6088 #19)
  const refs = (pre, body) => new Engine().update("\\documentclass{article}\\usepackage{graphicx}" + pre + "\\begin{document}" + body + "\\end{document}", {}).imageRefs.map(imageRef);
  const P = "\\includegraphics{plot}", is = (n, got, want) => check("graphicspath-" + n, JSON.stringify(got) === JSON.stringify(want.map((dirs) => ({ name: "plot", dirs }))), got);
  is("none", refs("", P), [[]]);
  is("preamble", refs("% \\graphicspath{{no/}}\n\\graphicspath{ {figs/} {../shared/} }", P), [["figs/", "../shared/"]]);
  is("changed", refs("", P + "\\graphicspath{{red/}}" + P + "\n\n\\graphicspath{{blue/}}" + P), [[], ["red/"], ["blue/"]]);
  is("in-a-group", refs("\\graphicspath{{red/}}", "{\\graphicspath{{blue/}}" + P + "}" + P), [["blue/"], ["red/"]]);
  is("in-a-figure", refs("\\graphicspath{{red/}}", "\\begin{figure}\\graphicspath{{blue/}}" + P + "\\end{figure}" + P), [["blue/"], ["red/"]]);
  is("in-begingroup", refs("\\graphicspath{{red/}}", "\\begingroup\\graphicspath{{blue/}}" + P + "\\endgroup" + P), [["blue/"], ["red/"]]);
  // (a title's picture: with those in force at its \maketitle)
  const T = "\\title{T " + P + "}\\author{" + P + "}\\date{}";
  is("title", refs(T + "\\graphicspath{{red/}}", "\\maketitle " + P), [["red/"]]);
  is("title-body", refs("\\graphicspath{{red/}}" + T, "\\graphicspath{{blue/}}\\maketitle " + P), [["blue/"]]);
  is("title-group", refs("\\graphicspath{{red/}}" + T, "{\\graphicspath{{blue/}}\\maketitle}" + P), [["blue/"], ["red/"]]);
  is("title-second", refs(T, "\\graphicspath{{red/}}\\maketitle\\graphicspath{{blue/}}" + P), [["red/"], ["blue/"]]);
  // (one the title sets itself wins, for the rest of its group)
  const logo = "\\graphicspath{{red/}}\\newcommand{\\coverlogo}{{\\graphicspath{{blue/}}" + P + "}}", other = "\\includegraphics{other}";
  check("graphicspath-title-own", JSON.stringify(refs(logo + "\\title{T \\coverlogo " + other + "}\\author{" + other + "}\\date{}", "\\maketitle " + P)) === JSON.stringify([{ name: "plot", dirs: ["blue/"] }, { name: "other", dirs: ["red/"] }, { name: "plot", dirs: ["red/"] }]));
  is("title-own-bare", refs("\\graphicspath{{red/}}\\title{\\graphicspath{{blue/}}" + P + "}\\author{" + P + "}\\date{}", "\\maketitle"), [["blue/"], ["red/"]]);
  is("title-own-begingroup", refs("\\graphicspath{{red/}}\\title{\\begingroup\\graphicspath{{blue/}}" + P + "\\endgroup " + P + "}\\author{A}\\date{}", "\\maketitle"), [["blue/"], ["red/"]]);
  is("a-macro", refs("\\newcommand{\\figs}{red}\\graphicspath{{\\figs/}}", "\\begin{tabular}{c}" + P + "\\end{tabular}\\footnote{" + P + "}"), [["red/"]]);
  {
    const src = "\\documentclass{article}\\usepackage{graphicx}\\begin{document}\\graphicspath{{red/}}" + P + "\n\n\\graphicspath{{blue/}}" + P + "\\end{document}";
    const h = new Engine({ images: { "plot\0red/": "blob:red", "plot\0blue/": "blob:blue", plot: "blob:other" } }).update(src, {}).chunks.join("");
    check("graphicspath-two-folders-drawn", h.indexOf("blob:red") > 0 && h.indexOf("blob:blue") > h.indexOf("blob:red") && !h.includes("blob:other") && !h.includes("\0"), h.slice(0, 500));
  }
  const w = notFoundWhy("/LaTeX examples/cv.tex", ["/LaTeX examples"], ["/images.png"]);
  check("img-not-found-why", w === 'not found in "LaTeX examples/"; it is in the top folder: write {../images.png}, or move the file into "LaTeX examples/"' && notFoundWhy("/cv.tex", ["/"]) === "not found in the top folder"
    && notFoundWhy("/p/a/cv.tex", ["/p/a", "/p/a/figs"], ["/p/x.png"], true) === 'not found in this file\'s folder, "figs/"; it is in "../": write {../x.png}, or move the file into this file\'s folder', [w, notFoundWhy("/p/a/cv.tex", ["/p/a", "/p/a/figs"], ["/p/x.png"], true)]);
  check("not-found-top-relative", notFoundWhy("/ex/cv.tex", ["/ex"], ["/top.svg"], true) === 'not found in this file\'s folder; it is in "../": write {../top.svg}, or move the file into this file\'s folder', notFoundWhy("/ex/cv.tex", ["/ex"], ["/top.svg"], true));
  check("relative-path", relativePath("/a/b", "/a/c/x.png") === "../c/x.png" && relativePath("/", "/x.png") === "x.png" && relativePath("/a", "/a/x.png") === "x.png", null);
}
const png = u8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], "IHDR", [0, 0, 0x10, 0, 0, 0, 0x10, 0, 8, 6, 0, 0, 0]);
check("sniff-png", (() => { const s = sniffImage(png); return s.ok && s.mime === "image/png" && s.pixels === 4096 * 4096; })(), sniffImage(png));
check("sniff-svg", sniffImage(u8('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')).ok, null);
check("sniff-html-not-image", !sniffImage(u8("<html><script>x</script></html>")).ok, null);
// (the bytes actually read, checked before a blob is made: at the 64 MiB cap, a short or long read, an 8 MiB image)
const MiB = 2 ** 20;
check("img-bytes-at-cap", admitImageBytes(4 * MiB, 4 * MiB, 60 * MiB) === null, admitImageBytes(4 * MiB, 4 * MiB, 60 * MiB));
check("img-bytes-over-cap", admitImageBytes(4 * MiB, 4 * MiB, 60 * MiB + 1) === "too large", admitImageBytes(4 * MiB, 4 * MiB, 60 * MiB + 1));
check("img-bytes-not-the-stat", admitImageBytes(10, 9, 0) === "changed while it was read" && admitImageBytes(8, 9, 0) === "changed while it was read" && admitImageBytes(10, undefined, 0) === "changed while it was read", null);
check("img-bytes-per-image", admitImageBytes(IMAGE_BOUNDS.perImage, IMAGE_BOUNDS.perImage, 0) === null && admitImageBytes(IMAGE_BOUNDS.perImage + 1, IMAGE_BOUNDS.perImage + 1, 0) === "too large", null);
check("sniff-gif", (() => { const s = sniffImage(u8("GIF89a", [10, 0, 20, 0], [0, 0, 0])); return s.ok && s.pixels === 200; })(), null);

// ---- split.ts: pieces of at most PIECE_MAX; containers copied; tables and huge inline elements as placeholders
const para = '<div class="p">' + Array.from({ length: 12000 }, (_, k) => "word" + k + " <b>b</b> ").join("") + "</div>";
const ps = splitChunk(para);
check("split-paragraph", bytes(para) > PIECE_MAX && ps.length > 1 && ps.every((p) => bytes(p) <= PIECE_MAX) && ps[0].startsWith('<div class="p">') && ps.slice(1).every((p) => p.startsWith('<div class="p cont">')) && ps.map((p) => p.replace(/^<div class="p( cont)?">|<\/div>$/g, "")).join("") === para.replace(/^<div class="p">|<\/div>$/g, ""), { n: ps.length });
const list = '<ol class="list enum d1">' + Array.from({ length: 3000 }, (_, k) => '<li id="i' + k + '"><span class="lbl">' + (k + 1) + ".</span>" + "item text ".repeat(6) + "</li>").join("") + "</ol>";
const ls = splitChunk(list);
check("split-list-container-copied-labels-kept", ls.length > 1 && ls.every((p) => bytes(p) <= PIECE_MAX) && ls.slice(1).every((p) => p.startsWith('<ol class="list enum d1 cont">')) && (ls.join("").match(/<span class="lbl">/g) || []).length === 3000, { n: ls.length, heads: ls.map((p) => p.slice(0, 40)) });
const thm = '<div class="thm thm-plain" id="t1"><div class="thmhead">Theorem 1.</div>' + Array.from({ length: 2500 }, () => '<div class="p">' + "x ".repeat(30) + "</div>").join("") + "</div>";
const ts = splitChunk(thm);
check("split-theorem-container-copied", ts.length > 1 && ts.every((p) => bytes(p) <= PIECE_MAX) && ts.slice(1).every((p) => p.startsWith('<div class="thm thm-plain cont">')) && ts[0].includes("thmhead") && !ts.slice(1).some((p) => p.includes("thmhead")), { n: ts.length });
const table = '<table class="tabular"><tbody>' + Array.from({ length: 6000 }, () => "<tr><td>aaaaaaaaaaaaaaaa</td><td>b</td></tr>").join("") + "</tbody></table>";
check("split-table-placeholder", (() => { const t = splitChunk(table); return t.length === 1 && /too large/.test(t[0]); })(), null);
const huge = '<div class="p"><span class="katex">' + "x".repeat(PIECE_MAX + 10) + "</span></div>";
check("split-one-huge-inline-placeholder", (() => { const t = splitChunk(huge); return t.length === 1 && /too large/.test(t[0]); })(), null);
check("split-over-2MiB-placeholder", (() => { const t = splitChunk('<div class="p">' + "y ".repeat(CHUNK_MAX) + "</div>"); return t.length === 1 && /too large/.test(t[0]); })(), null);
// (a theorem whose list is over PIECE_MAX, each item under it: the list split in turn, every piece a whole element, no
//  placeholder, the theorem's head and id in the first piece only, every item and label kept in order; an item over it,
//  that can't be split, still the placeholder, said; containers nested past SPLIT_DEPTH, the same)
{
  const item = (k) => '<li id="it' + k + '"><span class="lbl">(T' + (k + 1) + ")</span>" + '<div class="p">' + '<span class="katex">' + "m".repeat(40 * 1024) + "</span></div></li>";
  const thmList = '<div class="thm thm-definition" id="thm-9"><div class="p"><span class="thmhead">Hypothesis 1.</span> For every tuple:</div><ol class="list enum d1">' + Array.from({ length: 8 }, (_, k) => item(k)).join("") + "</ol></div>";
  let told = 0;
  const tp = splitChunk(thmList, () => told++);
  const plain = (x) => x.replace(/<[^>]+>/g, "");
  check("split-theorem-list-in-turn", bytes(thmList) > PIECE_MAX && tp.length > 1 && told === 0 && tp.every((p) => weight(p) <= PIECE_MAX && !/too large/.test(p)) && tp[0].startsWith('<div class="thm thm-definition" id="thm-9">') && tp[0].includes("thmhead") && tp.slice(1).every((p) => p.startsWith('<div class="thm thm-definition cont">') && !p.includes("thmhead") && !p.includes('id="thm-9"')) && plain(tp.join("")) === plain(thmList) && JSON.stringify(tp.join("").match(/\(T\d+\)/g)) === JSON.stringify(Array.from({ length: 8 }, (_, k) => "(T" + (k + 1) + ")")), { n: tp.length, told, heads: tp.map((p) => p.slice(0, 60)) });
  const bigItem = thmList.replace(item(3), '<li id="it3"><span class="lbl">(T4)</span><span class="katex">' + "m".repeat(PIECE_MAX + 10) + "</span></li>");
  let told2 = 0; const bp = splitChunk(bigItem, () => told2++);
  check("split-theorem-list-item-too-large", bp.length === 1 && /too large/.test(bp[0]) && told2 === 1, { n: bp.length, told2 });
  // (SPLIT_DEPTH containers deep, then two paragraphs over PIECE_MAX together: split; one more level: the placeholder)
  const nest = (d) => '<div class="x">'.repeat(d) + '<div class="p">' + "a ".repeat(70 * 1024) + '</div><div class="p">' + "b ".repeat(70 * 1024) + "</div>" + "</div>".repeat(d);
  const atDepth = splitChunk(nest(SPLIT_DEPTH)), pastDepth = splitChunk(nest(SPLIT_DEPTH + 1));
  check("split-depth-bound", atDepth.length > 1 && atDepth.every((p) => weight(p) <= PIECE_MAX) && pastDepth.length === 1 && /too large/.test(pastDepth[0]), { at: atDepth.length, past: pastDepth.length });
  // (deeply nested, no stack trouble: a bounded time and a placeholder)
  const t0 = performance.now(); const dp = splitChunk('<div class="x">'.repeat(5000) + "z ".repeat(80 * 1024) + "</div>".repeat(5000));
  check("split-deep-nesting-bounded", dp.length === 1 && /too large/.test(dp[0]) && performance.now() - t0 < 2000, { n: dp.length, ms: Math.round(performance.now() - t0) });
}
// (a beamer slide is one box: kept whole up to PIECE_MAX, however many paragraphs it has; over it, a placeholder)
{
  const slide = (k) => '<section class="slide" data-frame="1" id="frame-1" style="aspect-ratio:128/96;--sfs:3.032"><div class="slide-body">' + '<div class="p">' + "z ".repeat(400) + "</div>".repeat(1) + "".padEnd(0) + '<div class="p">w</div>'.repeat(k) + "</div></section>";
  const whole = splitChunk(slide(4000)), big = splitChunk(slide(40000));
  check("split-slide-kept-whole", whole.length === 1 && whole[0] === slide(4000) && bytes(slide(4000)) > 32 * 1024, bytes(slide(4000)));
  check("split-slide-over-max-placeholder", big.length === 1 && /this slide is too large/.test(big[0]) && bytes(slide(40000)) > PIECE_MAX, bytes(slide(40000)));
  // (the placeholder is still that slide, its own open tag: Present and the tools count every frame; and the warning
  //  latex check gives, at the chunk's place, with the size and the limit)
  const open = slide(0).slice(0, slide(0).indexOf("<div"));
  const told = []; const big2 = splitChunk(slide(40000), (why, size) => told.push(tooLargeProblem(why, size, 61)));
  check("split-slide-placeholder-is-the-slide", big2.length === 1 && big2[0].startsWith(open) && big2[0].endsWith("</section>") && /class="placeholder toolarge"/.test(big2[0]), big2[0].slice(0, 300));
  check("split-too-large-told", told.length === 1 && told[0].kind === "toolarge" && told[0].at === 61 && /^this slide is too large \(\d+ KiB, over 128 KiB\)$/.test(told[0].name), told);
  // (a \sageplot's data: URL over PIECE_MAX: not counted, the slide kept whole, nothing told; the same in a paragraph)
  const plot = '<img class="sageplot" alt="a plot" src="data:image/svg+xml;base64,' + "A".repeat(PIECE_MAX * 2) + '" style="width:50%">';
  const ps2 = slide(0).replace('<div class="slide-body">', '<div class="slide-body">' + plot), told2 = [];
  const kept = splitChunk(ps2, () => told2.push(1));
  check("split-slide-data-url-not-counted", bytes(ps2) > 2 * PIECE_MAX && kept.length === 1 && kept[0] === ps2 && told2.length === 0, { n: bytes(ps2), pieces: kept.length, told: told2.length });
  const pp = '<div class="p">a ' + plot + " b</div>";
  check("split-paragraph-data-url-not-counted", (() => { const t = splitChunk(pp); return t.length === 1 && t[0] === pp; })(), null);
  // (but the markup still counts: the same plot with a slide too large otherwise, a placeholder; and CHUNK_MAX counts it all)
  check("split-slide-data-url-markup-still-counted", /this slide is too large/.test(splitChunk(slide(40000).replace('<div class="slide-body">', '<div class="slide-body">' + plot))[0]), null);
  check("split-data-url-over-chunk-max-placeholder", (() => { const t = splitChunk('<div class="p"><img src="data:image/png;base64,' + "B".repeat(CHUNK_MAX) + '"></div>'); return t.length === 1 && /too large/.test(t[0]); })(), null);
  const over = slide(0).replace('<div class="slide-body">', '<div class="slide-body"><div class="p">' + "q ".repeat(CHUNK_MAX / 2 + 10) + "</div>"), told3 = [];
  const ov = splitChunk(over, (why, size) => told3.push(tooLargeProblem(why, size, 5)));
  check("split-slide-over-chunk-max-still-the-slide", bytes(over) > CHUNK_MAX && ov.length === 1 && ov[0].startsWith(open) && ov[0].endsWith("</section>") && /this slide is too large/.test(ov[0]) && /over 2048 KiB/.test(told3[0]?.name ?? ""), { head: ov[0].slice(0, 200), told3 });
  check("split-weight", weight('<div class="p"><img class="sageplot" src="data:abc" alt="x"> é</div>') === bytes('<div class="p"><img class="sageplot" src="data:abc" alt="x"> é</div>') - "data:abc".length && weight("src=\"data:zz\" text") === bytes("src=\"data:zz\" text"), null);
  // (a placeholder over a data: URL image says the weight it is over PIECE_MAX by, never the bytes with the image's
  //  URL: a table too large by its markup, a plot of 600 KiB in it, under CHUNK_MAX; to latex check and on the page)
  const tbl = '<table class="tabular"><tr><td>' + plot.replace("A".repeat(PIECE_MAX * 2), "C".repeat(600 * 1024)) + "</td></tr>" + "<tr><td>cell</td></tr>".repeat(7000) + "</table>", told4 = [];
  const tp = splitChunk(tbl, (why, size) => told4.push(size));
  check("split-placeholder-says-weight", bytes(tbl) < CHUNK_MAX && weight(tbl) > PIECE_MAX && bytes(tbl) - weight(tbl) >= 600 * 1024 && tp.length === 1
    && told4.length === 1 && told4[0] === weight(tbl) && tp[0].includes("(" + Math.ceil(weight(tbl) / 1024) + " KiB)") && !tp[0].includes("(" + Math.ceil(bytes(tbl) / 1024) + " KiB)"),
    { n: bytes(tbl), w: weight(tbl), told4, ph: tp[0]?.slice(0, 120) });
}
check("split-small-unchanged", splitChunk('<div class="p">hi</div>')[0] === '<div class="p">hi</div>', null);
// (issue 623: a table float of amsldoc's, 50 KiB, was "too large (50 KiB, over 128 KiB)". KaTeX's MathML writes
//  <mtd class ="mtr-glue"> (a space before "="), which the tag pattern didn't take as a tag: its close tags unmatched,
//  the float wasn't one element, and that was a placeholder at any size over the 32 KiB aimed for. Now such tags are
//  tags; a chunk that fits one piece is never a placeholder; and the size a placeholder says is over the limit it says)
{
  const gather = '<span class="katex-display"><math><semantics><mtable><mtr><mtd class ="mtr-glue"></mtd><mtd><mi>a</mi></mtd><mtd class ="mml-eqn-num"></mtd></mtr></mtable></semantics></math></span>';
  const float = '<div class="float">' + Array.from({ length: 160 }, (_, k) => '<div class="p">row ' + k + " " + gather.repeat(2) + "</div>").join("") + "</div>";
  const told = [], fp = splitChunk(float, (why, size) => told.push(tooLargeProblem(why, size, 0)));
  check("split-katex-spaced-attributes-are-tags", bytes(float) > 32 * 1024 && bytes(float) < PIECE_MAX && told.length === 0 && fp.length > 1 && !fp.some((p) => /toolarge/.test(p)) && fp.slice(1).every((p) => p.startsWith('<div class="float cont">')), { n: bytes(float), told, pieces: fp.length });
  // (not one element (two siblings), over the target, under the maximum: kept whole, nothing said)
  const two = '<div class="p">' + "a ".repeat(12000) + '</div><div class="p">' + "b ".repeat(12000) + "</div>", told2 = [];
  const tw = splitChunk(two, (why, size) => told2.push(size));
  check("split-fits-one-piece-never-a-placeholder", bytes(two) > 32 * 1024 && bytes(two) < PIECE_MAX && tw.length === 1 && tw[0] === two && told2.length === 0, { n: bytes(two), told2, pieces: tw.length });
  // (every placeholder's size over the limit it names)
  const said = [];
  for (const h of [table, huge, '<div class="p">' + "y ".repeat(CHUNK_MAX) + "</div>"]) splitChunk(h, (why, size) => said.push(tooLargeProblem(why, size, 0).name));
  const over = said.map((s) => /\((\d+) KiB, over (\d+) KiB\)$/.exec(s)).map((m) => m && +m[1] > +m[2]);
  check("split-placeholder-size-over-its-limit", said.length === 3 && over.every(Boolean), said);
}

// ---- a render over RENDER_BOUNDS (16 MiB of HTML, 20,000 chunks): the document up to there, whole chunks, then one
// note where it stops, from its source line on; never part of a chunk, never past either bound with the note; was
// the whole document replaced by one line, nothing of it shown. latex check is told only of placeholders shown.
{
  const MiB = 2 ** 20, sum = (r) => r.items.reduce((a, it) => a + it.b, 0);
  const lines = (n) => Array.from({ length: n }, (_, k) => "line " + k).join("\n"), offs = (n) => { const o = []; let at = 0; for (let k = 0; k < n; k++) { o.push(at); at += ("line " + k).length + 1; } return o; };
  // (under both: as before, every chunk, its own positions, nothing cut)
  const small = boundRender(['<div class="p">a</div>', '<div class="p">b</div>'], [0, 10], "x\ny");
  check("bound-render-under", small.cut === null && small.groups === 2 && small.items.length === 2 && JSON.stringify(small.pos) === "[0,10]", small);
  // (16 MiB exactly in chunks of 16 KiB: all of it, no room kept back; one chunk more: the note in place of the last
  //  one, which its room needs, within 16 MiB with it, at that chunk's line)
  const k16 = '<div class="p">' + "y".repeat(16384 - 21) + "</div>";
  const n = RENDER_BOUNDS.html / 16384, exact = boundRender(Array(n).fill(k16), offs(n), lines(n));
  check("bound-render-exactly-16-mib", bytes(k16) === 16384 && exact.cut === null && exact.groups === n && sum(exact) === RENDER_BOUNDS.html, { b: bytes(k16), cut: exact.cut, sum: sum(exact) });
  // (the chunk left first is a table too large: its placeholder isn't shown, so latex check isn't told of it)
  const table = '<table class="tabular">' + "<tr><td>t</td></tr>".repeat(9000) + "</table>", told = [];
  const over = boundRender(Array(n).fill(k16).concat([table]), offs(n + 1), lines(n + 1), (g, why) => told.push(g));
  const last = over.items[over.items.length - 1];
  check("bound-render-note-takes-room", over.cut !== null && over.groups === n && sum(over) <= RENDER_BOUNDS.html && last.g === n - 1 && /^<div class="bounderr">The preview stops here: it shows at most 16 MiB of a document, and the rest, from line \d+ of the source on, is past that\./.test(last.h)
    && last.h.includes("from line " + n + " of") && over.cut.line === n && over.pos.length === n && over.pos[n - 1] === offs(n)[n - 1] && told.length === 0,
    { cut: over.cut, groups: over.groups, sum: sum(over), told, note: last.h.slice(0, 160) });
  // (20,000 chunks: all of them; 20,001: 19,999 and the note, the chunks' bound kept)
  const tiny = '<div class="p">t</div>';
  const at20k = boundRender(Array(RENDER_BOUNDS.chunks).fill(tiny), undefined, ""), past = boundRender(Array(RENDER_BOUNDS.chunks + 1).fill(tiny), undefined, "");
  check("bound-render-chunks", at20k.cut === null && at20k.groups === RENDER_BOUNDS.chunks && past.cut !== null && past.groups === RENDER_BOUNDS.chunks && past.items.length === RENDER_BOUNDS.chunks
    && /bounderr/.test(past.items[past.items.length - 1].h) && !/from line/.test(past.items[past.items.length - 1].h) && past.pos.every((p) => p === -1), { a: at20k.groups, b: past.groups, n: past.items.length });
  // (a long article's 18 MiB in paragraphs of 60 KB, each split into pieces: whole chunks only, every one kept with all
  //  its pieces, the most that fit with the note; a placeholder in a shown chunk still told, at its chunk)
  const para = '<div class="p">' + "x ".repeat(30000) + "</div>", m = 300, told2 = [];
  const chunks = [table].concat(Array(m - 1).fill(para)), big = boundRender(chunks, offs(m), lines(m), (g, why, size) => told2.push([g, size]));
  const K = big.groups - 1, gs = [...new Set(big.items.map((it) => it.g))];
  const per = (h) => splitChunk(h).reduce((a, p) => a + bytes(p), 0);
  check("bound-render-whole-chunks", big.cut !== null && K > 0 && sum(big) <= RENDER_BOUNDS.html && gs.length === K + 1 && gs.every((g, k) => g === k)
    && big.items.filter((it) => it.g === 1).length === splitChunk(para).length && sum(big) - bytes(big.items[big.items.length - 1].h) + per(para) + 1024 > RENDER_BOUNDS.html
    && told2.length === 1 && told2[0][0] === 0 && big.cut.line === K + 1, { K, sum: sum(big), told2, line: big.cut?.line });
  // (and latex check says it, at the line the preview stops)
  const { checkResult } = await import("./check.ts");
  const ck = checkResult("a.tex", lines(m), { outcome: "ok", beamer: false, problems: [{ kind: "toolong", name: "the rest of the document", at: offs(m)[K] }], frames: [], sage: [] }, []);
  check("bound-render-check", ck.problems.length === 1 && ck.problems[0].kind === "toolong" && ck.problems[0].line === K + 1 && /16 MiB/.test(ck.problems[0].message ?? ""), ck.problems);
}

// ---- watchdog.ts (issue 619): the preview's watchdog judges the worker by the page's time; a timer the page's own
// blocking made late waits once more (LATE_MS) for a reply already queued, then the worker is hung. A fake clock: `run`
// moves time on, firing what is due; `block` moves it on with nothing run (the main thread blocked), then fires
{
  const fake = () => { let t = 0, n = 0; const due = new Map();
    const c = { now: () => t, set: (f, ms) => { const h = ++n; due.set(h, { at: t + ms, f }); return h; }, clear: (h) => due.delete(h) };
    const fire = () => { for (;;) { const next = [...due.entries()].filter(([, d]) => d.at <= t).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) return; due.delete(next[0]); next[1].f(); } };
    return { c, run: (ms) => { const end = t + ms; for (;;) { const next = [...due.values()].filter((d) => d.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) { t = end; return; } t = next.at; fire(); } }, block: (ms) => { t += ms; fire(); }, pending: () => due.size };
  };
  // (on time: hung at WATCHDOG_MS, not before)
  { const k = fake(), d = watchdog({ clock: k.c }); let hung = 0; d.start(() => hung++);
    k.run(WATCHDOG_MS - 1); const before = hung; k.run(1);
    check("watchdog-on-time-hung", before === 0 && hung === 1 && k.pending() === 0, { before, hung }); }
  // (the page blocked past the due time: not hung then; a reply in the grace stops it, never hung)
  { const k = fake(), d = watchdog({ clock: k.c }); let hung = 0; d.start(() => hung++);
    k.block(WATCHDOG_MS + 5000); const at = hung; d.stop(); k.run(10 * LATE_MS);
    check("watchdog-late-waits-for-a-queued-reply", at === 0 && hung === 0 && k.pending() === 0, { at, hung }); }
  // (late, and no reply in the grace: hung after it, once)
  { const k = fake(), d = watchdog({ clock: k.c }); let hung = 0; d.start(() => hung++);
    k.block(WATCHDOG_MS + 5000); const at = hung; k.run(LATE_MS);
    check("watchdog-late-then-hung", at === 0 && hung === 1 && k.pending() === 0, { at, hung }); }
  // (one grace only: blocked again past it, hung)
  { const k = fake(), d = watchdog({ clock: k.c }); let hung = 0; d.start(() => hung++);
    k.block(WATCHDOG_MS + 5000); k.block(LATE_MS + 5000);
    check("watchdog-one-grace-only", hung === 1 && k.pending() === 0, { hung }); }
  // (a little late, within LATE_MS: on time; stop() and a new start: only the new request's)
  { const k = fake(), d = watchdog({ clock: k.c }); let a = 0, b = 0; d.start(() => a++); k.block(WATCHDOG_MS + LATE_MS - 1);
    d.start(() => b++); d.stop(); k.run(2 * WATCHDOG_MS);
    check("watchdog-slightly-late-hung-and-stop", a === 1 && b === 0 && k.pending() === 0, { a, b }); }
}

// ---- highlight.ts: the tokenizer's states
const run = (line, st) => { const g = tokenizeLine(line, st); const toks = []; for (;;) { const r = g.next(); if (r.done) return { toks, end: r.value }; toks.push(r.value); } };
check("hl-normal", run("Hello \\emph{x} % c", "N").end === "N" && run("Hello \\emph{x} % c", "N").toks.some(([c, t]) => c === "c-cmt" && t === "% c"), null);
check("hl-math-open", run("text $x+1", "N").end === "M" && run("y$ more", "M").end === "N", null);
check("hl-verbatim-state", run("\\begin{verbatim}", "N").end === "V:verbatim" && run("$ % \\x", "V:verbatim").end === "V:verbatim" && run("\\end{verbatim} after", "V:verbatim").end === "N", null);
check("hl-display", run("\\[ a", "N").end === "D" && run("b \\]", "D").end === "N" && run("$$ a", "N").end === "D", null);
check("hl-mathenv", run("\\begin{align}", "N").end === "E:align" && run("\\end{align}", "E:align").end === "N", null);
// (a math environment's \begin and \end in the same color, math's, as $ and \[ \] are; a non-math environment's both
//  plain commands; one nested in math, both math)
{
  const cls = (line, st) => run(line, st).toks.find(([, t]) => t.startsWith("\\begin") || t.startsWith("\\end"))?.[0];
  check("hl-mathenv-begin-end-same-color", cls("\\begin{align}", "N") === "c-math c-cmd" && cls("\\end{align}", "E:align") === "c-math c-cmd" && cls("\\begin{itemize}", "N") === "c-cmd" && cls("\\end{itemize}", "N") === "c-cmd" && cls("\\begin{pmatrix}", "E:align") === "c-math c-cmd" && cls("\\end{pmatrix}", "E:align") === "c-math c-cmd",
    { begin: cls("\\begin{align}", "N"), end: cls("\\end{align}", "E:align") });
}
// (a blank line ends inline and display math, as in TeX; not a math environment, not verbatim)
check("hl-blank-ends-math", run("", "M").end === "N" && run("  \t", "D").end === "N" && run("", "E:align").end === "E:align" && run("", "V:verbatim").end === "V:verbatim" && run("% c", "M").end === "M", null);

// ---- beamer's code, a chunk of its own (engine/beamer.mjs; first here, as installing it is for the process): until it is
//      installed, a document that needs it (the class beamer, or an overlay command in any class) says so and renders
//      without it; installed, the same text renders its frames and steps, without being expanded again
{
  setKatex((src) => src);
  const beamerDoc = "\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{T}\nA \\pause B\n\\end{frame}\n\\end{document}\n";
  const e = new Engine(), before = e.update(beamerDoc);
  const overlay = new Engine().update("\\documentclass{article}\n\\begin{document}\nX \\only<2>{Y}\n\\end{document}\n");
  const plain = new Engine().update("\\documentclass{article}\n\\begin{document}\nX \\alert{Y}\n\\end{document}\n");
  // (a beamer document's frame environment, \frame{} and blocks, before the chunk: rendered as unknown ones, no error)
  const early = new Engine().update("\\documentclass{beamer}\n\\begin{document}\n\\frame{F}\n\\begin{frame}G\\end{frame}\n\\begin{block}{T}H\\end{block}\n\\end{document}\n");
  const eh = early.chunks.join("");
  check("beamer-chunk-before-install", early.needBeamer && early.stats.outcome === "ok" && ["F", "G", "H"].every((x) => eh.includes(x)) && !eh.includes('class="slide') && !eh.includes("bblock"), eh.slice(0, 400));
  check("beamer-chunk-needed", before.needBeamer && !before.chunks.join("").includes('class="slide') && overlay.needBeamer && !plain.needBeamer, { before: before.needBeamer, overlay: overlay.needBeamer, plain: plain.needBeamer });
  // (needed however the overlay command or the class is reached: from a macro, from an \input file, the class with options)
  const needs = (doc, ei) => new Engine().update(doc, ei ? { inputs: { files: ei.files, resolve: ei.resolve, version: 1 } } : {}).needBeamer;
  const art = (body) => "\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}\n";
  const viaInput = (await import("./inputs.ts")).engineInputs("/b/doc.tex", new Map([["/b/part.tex", { text: "P \\uncover<2>{Q}\n" }]]));
  const ways = { macro: needs(art("\\newcommand{\\later}[1]{\\pause #1}\\later{Z}")), input: needs(art("\\input{part}"), viaInput),
    options: needs("\\documentclass[handout,aspectratio=169,11pt]{beamer}\n\\begin{document}\nX\n\\end{document}\n"), preamble: needs("\\documentclass{article}\n\\only<1>{}\n\\begin{document}\nX\n\\end{document}\n"),
    each: ["only", "uncover", "visible", "invisible", "pause", "onslide", "alt"].every((c) => needs(art("\\" + c + "<2>{A}{B}"))) };
  check("beamer-chunk-needed-every-way", Object.values(ways).every(Boolean), ways);
  // (a chunk that can't be loaded: the render without it, saying why; one that can: the render again)
  const failed = await withBeamer(new Engine().update(beamerDoc), () => Promise.reject(new Error("HTTP 404")), () => null);
  check("beamer-chunk-load-failed", failed.chunks[0].includes("could not be loaded (HTTP 404); reload the page to try again.") && failed.problems.some((p) => p.kind === "beamer" && p.name === "HTTP 404")
    && failed.chunkPos[0] === -1 && failed.chunkPos.length === failed.chunks.length, { first: failed.chunks[0], pos: failed.chunkPos.length, chunks: failed.chunks.length });
  // (the reason is the error's text: escaped in the notice, and cut at 200 characters)
  const tagged = await withBeamer(new Engine().update(beamerDoc), () => Promise.reject(new Error("<b>x</b>")), () => null);
  const long = await withBeamer(new Engine().update(beamerDoc), () => Promise.reject(new Error("y".repeat(300))), () => null);
  const longWhy = long.problems.find((p) => p.kind === "beamer")?.name;
  check("beamer-chunk-load-failed-why", tagged.chunks[0].includes("(&lt;b&gt;x&lt;/b&gt;)") && !tagged.chunks[0].includes("<b>x") && longWhy === "y".repeat(200) && long.chunks[0].includes("(" + "y".repeat(200) + ")"), { tagged: tagged.chunks[0], longWhy: longWhy?.length });
  let again = 0, plainLoads = 0; const ok = await withBeamer(new Engine().update(beamerDoc), async () => {}, () => (again++, "again")), none = await withBeamer(plain, async () => { plainLoads++; }, () => "again");
  check("beamer-chunk-loaded-renders-again", ok === "again" && again === 1 && none === plain && plainLoads === 0, { ok, again, plainLoads });
  // (the worker's fetch, once(): one load for every caller, a failed one too; each later render says reload)
  let loads = 0; const fail = once(() => (++loads, Promise.reject(new Error("x")))), good = once(() => (++loads, Promise.resolve("m")));
  const r1 = await fail().catch((e) => e.message), r2 = await fail().catch((e) => e.message), r3 = await good(), r4 = await good();
  const again1 = await withBeamer(new Engine().update(beamerDoc), fail, () => null);
  check("beamer-chunk-once", r1 === "x" && r2 === "x" && r3 === "m" && r4 === "m" && loads === 2 && again1.chunks[0].includes("(x); reload the page to try again."), { r1, r2, r3, r4, loads });
  // (the worker's early fetch: a source that declares beamer, with options, spaces, after blank or comment lines, its first
  //  \documentclass the one read (a later one is text, here in \verb); not one in a
  //  comment, another class, or beamer only mentioned)
  const decl = ["\\documentclass{beamer}", "\n  \\documentclass[handout, 11pt] {beamer}\n", "\\documentclass [t]{beamer}", "\\documentclass{beamer}\n\\begin{document}\nWrite \\verb|\\documentclass{article}| for a paper.",
    "% a talk\n\n  %% (draft)\n\\documentclass{beamer}", "\ufeff\\documentclass{beamer}",
    "\\RequirePackage{fix-cm}\n\\PassOptionsToClass{t}{beamer} % for the slides\n\\RequirePackage[l2tabu]{nag}\n\\documentclass{beamer}",
    "% my talk\n\\documentclass{beamer}", "\\documentclass{beamer} % x"].map(declaresBeamer);
  // (and the hardening review's, BEAMER641-DECL-1: a declaration quoted or stored before the file's own, or after a \\; anything
  //  else first (\listfiles), or on \RequirePackage's line, isn't known either: needBeamer's; nor a class beamerx, nor {beamer}
  //  later after another class (the test review S7), nor { beamer }, which TeX's own reading fails (it looks for "beamer .cls"))
  const notDecl = ["% \\documentclass{beamer}", "\\documentclass{article}\n\\usepackage{beamerarticle}", "\\documentclass{beamerposter}", "beamer", "x % y \\documentclass{beamer}",
    "\\verb|\\documentclass{beamer}|\n\\documentclass{article}", "\\newcommand{\\x}{%\n\\documentclass{beamer}}\n\\documentclass{article}", "\\\\documentclass{beamer}",
    "x\\\\\n\\documentclass{beamer}", "\\begin{verbatim}\n\\documentclass{beamer}\n\\end{verbatim}\n\\documentclass{article}", "%\\documentclass{beamer}",
    "\\listfiles\n\\documentclass{beamer}", "\\RequirePackage{fix-cm}\\documentclass{beamer}", "\\documentclass{beamerx}",
    "\\verb|\\documentclass{beamer}|", "\\begin{verbatim}\n\\documentclass{beamer}\n\\end{verbatim}", "\\newcommand{\\x}{%\n\\documentclass{beamer}}",
    "\\\\documentclass{beamer}\n\\documentclass{article}", "\\documentclass{article}\\title{beamer}", "\\documentclass{article}\n\\title{beamer}",
    "\\documentclass{ beamer }"].map(declaresBeamer);
  check("beamer-chunk-declared", decl.every(Boolean) && !notDecl.some(Boolean), { decl, notDecl });
  // (linear on malformed declarations a MiB long (the correctness review BEAMER641-SCAN-1: the regex before was quadratic in them, over 3 s
  //  at 64 KiB): spaces with no class, an option list never closed, a class brace never closed)
  const MiB = 1 << 20, bad = ["\n".repeat(MiB) + "x\\documentclass{beamer}", "%\n".repeat(MiB / 2) + "\\documentclass" + " ".repeat(MiB), "\\documentclass" + " ".repeat(MiB) + "x", "\\documentclass[" + "a ".repeat(MiB / 2), "\\documentclass  {" + " ".repeat(MiB), " ".repeat(MiB) + "\\documentclass" + " \t".repeat(MiB / 2)];
  const t0 = performance.now(), badRes = bad.map(declaresBeamer), scanMs = performance.now() - t0;
  check("beamer-chunk-declared-linear", !badRes.some(Boolean) && scanMs < 250, { badRes, scanMs });
  // (the window: a class past 1 KiB after \documentclass isn't looked for (needBeamer finds it); within it, it is)
  check("beamer-chunk-declared-window", !declaresBeamer("\\documentclass" + " ".repeat(2000) + "{beamer}") && declaresBeamer("\\documentclass" + " ".repeat(900) + "{beamer}"));
  installBeamer(beamerCode);
  const after = e.update(beamerDoc);
  check("beamer-chunk-installed", !after.needBeamer && after.stats.mode === "unchanged" && after.frames.length === 1 && after.frames[0].steps === 2 && after.chunks.join("").includes('class="slide'), { need: after.needBeamer, mode: after.stats.mode, frames: after.frames });
}

// ---- exam. Minimal documents run twice through pdfLaTeX (TeX Live 2025), pdftotext -layout,
// whitespace folded. Point labels show with or without addpoints (it only decides the totals); decimal input is tested separately.
{
  installExam(await import("./engine/exam.mjs"));
  const doc = (body, pre = "", opt = "addpoints") => "\\documentclass[" + opt + "]{exam}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}";
  const html = (r) => r.chunks.join("");
  const text = (r) => html(r).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const row = (name, src, expected, engine = new Engine()) => {
    const r = engine.update(src);
    check("exam-" + name, text(r) === expected && !r.stats.renderErrors && !r.problems.some((p) => p.kind !== "quietpackage"), [text(r), r.problems]);
    return html(r);
  };
  row("levels-and-totals", doc(String.raw`Q=\numquestions, P=\numparts, N=\numpoints, B=\numbonuspoints.
\begin{questions}
\question[1] A \totalpoints.
\begin{parts}
\part[2] B
\begin{subparts}\subpart[3] C
\begin{subsubparts}\subsubpart[4] D \subsubpart E \end{subsubparts}
\bonussubpart[1] F\end{subparts}
\bonuspart[2] G \part H
\end{parts}
\bonusquestion[3] I \totalpoints.
\begin{parts}\part[1] J \bonuspart[1] K\end{parts}
\titledquestion{Test}[5] L \totalpoints.
\question M \totalpoints.
\end{questions}
First=\pointsofquestion{1}, second=\pointsofquestion{2}, third=\pointsofquestion{3}, last=\pointsofquestion{4}, missing=\pointsofquestion{9}.`),
    "Q=4, P=5, N=16, B=7. 1. (1 point) A 10. (a) (2 points) B i. (3 points) C α) (4 points) D β) E ii. (1 point (bonus)) F (b) (2 points (bonus)) G (c) H " +
    "2. (3 points (bonus)) I 1. (a) (1 point) J (b) (1 point (bonus)) K 3. (5 points) L 5. 4. M 0. First=10, second=1, third=5, last=0, missing=??.");
  // (answers, examdoc 7: printed with the option answers or \printanswers only, else what they leave; \ifprintanswers; the
  //  question counter stepped and added to: B6088 #5 and #11. What pdfLaTeX, TeX Live 2023, prints)
  const plain = (h) => h.replace(/<annotation[^]*?<\/annotation>|<span class="katex-html"[^]*?<\/span><\/span><\/span><\/span>/g, "").replace(/<[^>]*>/g, " ").replace(/\\tag\{(\d+)\}/g, "($1)").replace(/\s/g, "");
  for (const [n, o, p, b, want] of [
    ["option-none", "", "", "\\begin{solution}Ans\\end{solution}", "1. X 2. W"],
    ["option-answers", "answers", "", "\\begin{solution}Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["printanswers", "", "\\printanswers", "\\begin{solution}Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["switched", "", "", "\\begin{solution}Ans\\end{solution}\\printanswers\\begin{solution}Ans\\end{solution}\\noprintanswers\\begin{solution}Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["group", "", "", "{\\printanswers}\\begin{solution}Ans\\end{solution}", "1. X 2. W"],
    ["space", "", "", "\\begin{solution}[1in]Ans\\end{solution}", "1. X 2. W"],
    ["if", "", "", "\\ifprintanswers YES\\else NO\\fi", "1. X NO 2. W"],
    ["if-option", "answers", "", "\\ifprintanswers YES\\else NO\\fi", "1. X YES 2. W"],
    ["flag", "", "", "\\printanswerstrue\\begin{solution}Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["title", "answers", "\\renewcommand{\\solutiontitle}{Sol. }", "\\begin{solution}Ans\\end{solution}", "1. X Sol. Ans 2. W"],
    ["unframed", "answers", "\\unframedsolutions", "\\begin{solution}Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["box", "", "", "\\begin{solutionorbox}[1in]Ans\\end{solutionorbox}", "1. X 2. W"],
    ["box-on", "answers", "", "\\begin{solutionorbox}[1in]Ans\\end{solutionorbox}", "1. X Solution: Ans 2. W"],
    ["lines", "", "", "\\begin{solutionorlines}[1in]Ans\\end{solutionorlines}", "1. X 2. W"],
    ["lines-on", "answers", "", "\\begin{solutionorlines}[1in]Ans\\end{solutionorlines}", "1. X Solution: Ans 2. W"],
    ["dotted", "", "", "\\begin{solutionordottedlines}[1in]Ans\\end{solutionordottedlines}", "1. X 2. W"],
    ["dotted-on", "answers", "", "\\begin{solutionordottedlines}[1in]Ans\\end{solutionordottedlines}", "1. X Solution: Ans 2. W"],
    ["grid", "", "", "\\begin{solutionorgrid}[1in]Ans\\end{solutionorgrid}", "1. X 2. W"],
    ["grid-on", "answers", "", "\\begin{solutionorgrid}[1in]Ans\\end{solutionorgrid}", "1. X Solution: Ans 2. W"],
    ["box-no-size", "", "", "\\begin{solutionorbox}Ans\\end{solutionorbox}", "1. X 2. W"],
    ["step", "", "", "\\stepcounter{question}\\question Z", "1. X 3. Z 4. W"],
    ["add", "", "", "\\addtocounter{question}{2}\\question Z", "1. X 4. Z 5. W"],
    ["numbers", "", "", "\\begin{solution}\\begin{equation}x\\label{e}\\end{equation}\\end{solution}\\begin{equation}y\\label{f}\\end{equation}\\ref{e} \\ref{f}", "1. X y (2) ?? 2 2. W"],
    ["in-parts", "", "", "\\begin{parts}\\part P \\begin{solution}Ans\\end{solution}\\part Q\\end{parts}", "1. X (a) P (b) Q 2. W"],
    ["space-on", "answers", "", "\\begin{solution}[1in]Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["step-in-a-group", "", "", "{\\stepcounter{question}}\\question Z", "1. X 3. Z 4. W"],
    ["add-in-parts", "", "", "\\begin{parts}\\part P\\addtocounter{question}{2}\\end{parts}", "1. X (a) P 4. W"],
    ["set-in-parts", "", "", "\\begin{parts}\\part P\\setcounter{question}{6}\\part R\\end{parts}", "1. X (a) P (b) R 7. W"],
    ["step-hidden", "", "", "\\begin{solution}\\stepcounter{question}Ans\\end{solution}", "1. X 3. W"],
    ["now-step", "", "", "\\stepcounter{question}Now \\thequestion.", "1. X Now 2. 3. W"],
    ["now-add", "", "", "\\addtocounter{question}{2}Now \\thequestion.", "1. X Now 3. 4. W"],
    ["now-arabic", "", "", "\\stepcounter{question}Now \\arabic{question}, \\number\\value{question}, \\Roman{question}.", "1. X Now 2, 2, II. 3. W"],
    ["begingroup", "", "", "\\begingroup\\printanswers L\\endgroup\\ifprintanswers YES\\else NO\\fi\\begin{solution}Ans\\end{solution}", "1. X LNO 2. W"],
    ["begingroup-off", "answers", "", "\\begingroup\\noprintanswers\\endgroup\\begin{solution}Ans\\end{solution}", "1. X Solution: Ans 2. W"],
    ["title-counts", "", "\\newcounter{ans}\\renewcommand{\\solutiontitle}{\\stepcounter{ans}Answer. }", "\\begin{solution}Ans\\end{solution}C=\\arabic{ans} \\printanswers\\begin{solution}Ans\\end{solution}C=\\arabic{ans}", "1. X C=0 Answer. Ans C=1 2. W"],
  ]) {
    const src = `\\documentclass[${o}]{exam}${p}\\begin{document}\\begin{questions}\\question X\n\n${b}\n\n\\question W\\end{questions}\\end{document}`;
    const r = new Engine().update(src);
    check("exam-answers-" + n, plain(html(r)) === want.replace(/\s/g, "") && !r.stats.renderErrors && !r.problems.some((q) => q.kind !== "quietpackage"), [plain(html(r)), want, r.problems]);
  }
  {
    // (typed: the switch put in and taken out again, as a fresh engine draws it)
    const e = new Engine(), at = (sw) => doc("\\begin{questions}\\question A\n\n\\begin{solution}Secret\\end{solution}\\end{questions}", sw, "");
    const seen = ["", "\\printanswers", ""].map((sw) => html(e.update(at(sw))).includes("Secret"));
    check("exam-answers-typed", JSON.stringify(seen) === "[false,true,false]", seen);
    const spaced = html(new Engine().update(doc("\\begin{questions}\\question A\\begin{solution}[1in]B\\end{solution}\\end{questions}", "", "")));
    check("exam-answers-space", /class="exam-space" style="height:(1in|72\.27pt)"/.test(spaced), spaced);
    // (a part of the text's width, 6.5in; a length of the document's own; one it doesn't know, said)
    installLengths(await import("./engine/lengths.mjs"));
    const room = (len, pre = "") => { const r = new Engine().update(doc("\\begin{questions}\\question A\\begin{solution}[" + len + "]B\\end{solution}\\question C\\end{questions}", pre, "")); return [/class="exam-space" style="height:([^";]*)/.exec(html(r))?.[1] ?? "", r.problems.some((p) => /answer-space/.test(p.name))]; };
    const rooms = [room(".25\\textwidth"), room("\\answerlen", "\\newlength{\\answerlen}\\setlength{\\answerlen}{1in}"), room("\\stretch{1}"), room("2\\answerlen", "\\newlength{\\answerlen}\\setlength{\\answerlen}{1in}"), room("\\answerlen]\\setlength{\\answerlen}{2in}[", "\\newlength{\\answerlen}\\setlength{\\answerlen}{1in}")];
    check("exam-answers-space-lengths", /^(1\.625\d*in|117\.\d+pt)$/.test(rooms[0][0]) && /^(1in|72\.27pt|6\.\d+em|96px)$/.test(rooms[1][0]) && !rooms[0][1] && !rooms[1][1] && rooms[2][0] === "" && rooms[2][1] && /^144\.5\d*pt$/.test(rooms[3][0]) && /^(1in|72\.27pt)$/.test(rooms[4][0]), rooms);
    const frame = html(new Engine().update(doc("\\begingroup\\unframedsolutions\\endgroup\\begin{solution}B\\end{solution}", "", "answers")));
    check("exam-answers-frame-local", frame.includes("border:1px solid"), frame);
    const toc = plain(html(new Engine().update(doc("\\tableofcontents\\section{Public}\\begin{solution}\\section{Secret}\\end{solution}\\section{More}", "", ""))));
    check("exam-answers-contents", !toc.includes("Secret") && toc.split("3More").length === 3, toc);
  }
  // A box in an exam question (pdfLaTeX, TeX Live 2023).
  installBoxes(await import("./engine/boxes.mjs"));
  const boxed = row("box", doc(String.raw`\begin{questions}\question[2] A\begin{tcolorbox}[title=Hint]B\end{tcolorbox}\end{questions}`,
    "\\usepackage{tcolorbox}", ""), "1. (2 points) A Hint B");
  check("exam-box-title", boxed.includes('class="tcb-title"'), boxed);
  const titles = row("titles", doc(String.raw`\begin{questions}
\titledquestion{Stars}[2] A
\question B\begin{parts}\part[3] C\end{parts}
\bonusquestion[1] D
\end{questions}`,
    String.raw`\qformat{\textbf{Q\thequestion: \thequestiontitle}\dotfill\thepoints\hfill T=\totalpoints}`),
    "Q1: Stars 2 points T=2 A Q2: 2 T=3 B (a) (3 points) C 3. (1 point (bonus)) D");
  check("exam-format-fill", titles.includes("border-bottom:1px dotted") && titles.includes('style="flex:1"') && titles.includes('class="b">Q1'), titles);
  // Review fixtures, exam 2.704 (pdfLaTeX twice, pdftotext -layout). Check the sanitized
  // layout too: a label outside its piece is clipped, a fill inside a style span has no width.
  row("article-headings", String.raw`\documentclass{article}
\newenvironment{questions}{}{}\newenvironment{parts}{}{}
\begin{document}\begin{questions}\begin{parts}\part{Review}\end{parts}\end{questions}\end{document}`, "Part I Review");
  const margins = safePreviewHtml(row("margin-order", doc(String.raw`\begin{questions}
\pointsinmargin\question[10] A\question[5] B\bonusquestion[10] C
\pointsinrightmargin\question[10] D\bonusquestion[10] E\end{questions}`),
    "(10) 1. A (5) 2. B (10 (bonus)) 3. C 4. D (10) 5. E (10 (bonus))"));
  check("exam-margin-layout", !margins.includes("position:absolute") && margins.match(/display:flex;gap:/g)?.length === 5 &&
    margins.match(/flex:1;min-width:0/g)?.length === 5 && margins.match(/flex:none/g)?.length === 5, margins);
  for (const fill of ["dotfill", "hfill"]) {
    const title = safePreviewHtml(row(fill, doc(String.raw`\begin{questions}\question[4] A\end{questions}`,
      String.raw`\qformat{\textbf{Question \thequestion\FILL\thepoints}}`.replace("FILL", fill)), "Question 1 4 points A"));
    check("exam-styled-" + fill, /display:flex;align-items:baseline"><span class="b">Question 1<\/span><span style="flex:1[^"]*"><\/span><span class="b">4 points/.test(title) &&
      title.includes("border-bottom:1px dotted") === (fill === "dotfill"), title);
  }
  row("counter-boundary", doc(String.raw`\begin{questions}\question[1] A \setcounter{question}{4}2 more. \question B\end{questions}`),
    "1. (1 point) A 2 more. 5. B");
  row("grouped-questions", doc(String.raw`Q=\numquestions, N=\numpoints\begin{questions}{\question[3] A}\question[2] B\end{questions}`),
    "Q=2, N=5 1. (3 points) A 2. (2 points) B");
  row("grouped-parts", doc(String.raw`N=\numpoints\begin{questions}\question A\begin{parts}{\part[3] B}\part[1] C\end{parts}\end{questions}`),
    "N=4 1. A (a) (3 points) B (b) (1 point) C");
  row("grouped-nesting", doc(String.raw`Q=\numquestions, N=\numpoints\begin{questions}
\question X{\question[3] A\begin{parts}{\part[2] C}\part D\end{parts}}\question[2] B\end{questions}`),
    "Q=3, N=7 1. X 2. (3 points) A (a) (2 points) C (b) D 3. (2 points) B");
  const grouped = row("grouped-style", doc(String.raw`\begin{questions}{\question[3] \bfseries A}\question[2] B\end{questions}`),
    "1. (3 points) A 2. (2 points) B");
  check("exam-grouped-style-scope", grouped.includes('class="b">A</span>') && grouped.match(/class="b"/g)?.length === 1, grouped);
  row("after-list", doc(String.raw`\begin{questions}\question[4] A\end{questions}Q=\thequestion, T=\totalpoints.`),
    "1. (4 points) A Q=1, T=4.");
  row("text-labels", doc(String.raw`\begin{questions}\question[10\%] A \question[extra credit] B\end{questions}`, "", ""),
    "1. (10% points) A 2. (extra credit points) B");
  row("empty-label", doc(String.raw`N=\numpoints.\begin{questions}\question[] A\question[2] B\end{questions}`),
    "N=2. 1. ( points) A 2. (2 points) B");
  row("singular-labels", doc(String.raw`\begin{questions}\question[1] A\question[01] B\question[\half] C\question[0\half] D\end{questions}`,
    String.raw`\pointpoints{mark}{marks}`), "1. (1 mark) A 2. (01 marks) B 3. (½ mark) C 4. (0½ marks) D");
  // Default text width 469.755pt. Two dotted rows in the PDF, 34 for stretch to the page break.
  const relative = safePreviewHtml(row("relative", doc(String.raw`\begin{questions}\question A\fillwithdottedlines{.1\textwidth}\question B\end{questions}`), "1. A 2. B"));
  check("exam-relative-height", relative.includes("height:46.98pt;background:repeating-linear-gradient(90deg"), relative);
  const stretch = new Engine().update(doc(String.raw`\begin{questions}\question A\fillwithdottedlines{\stretch{1}}\newpage\end{questions}`));
  check("exam-stretch", text(stretch) === "1. A" && stretch.problems.some((p) => p.kind === "not-rendered" && p.name === "unknown exam answer-space length"), stretch.problems);
  const styles = row("styles", doc(String.raw`\begin{questions}
\question[1] A \bracketedpoints\question[2] B
\pointsinmargin\question[3] C
\boxedpoints\question[4] D
\pointsinrightmargin\question[5] E
\nopointsinmargin\question[6] F
\bonusquestion[1] G\bonusquestion[3] H
\bracketedpoints\question[7] I \droppoints
\end{questions}`,
    String.raw`\pointpoints{pt}{pts}\bonuspointpoints{star}{stars}`),
    "1. (1 pt) A 2. [2 pts] B [3] 3. C 4 4. D 5. E 5 6. 6 pts F 7. 1 star G 8. 3 stars H 9. [7 pts] I [7 pts]");
  check("exam-margins-box-and-drop", /white-space:nowrap">\[3\]/.test(styles) && /white-space:nowrap"><span class="tex-fbox">5/.test(styles) && /float:right">\[7 pts\]/.test(styles), styles);
  row("separate-lists", doc(String.raw`N=\numpoints, Q=\numquestions.
\begin{questions}\question[2] A\end{questions}
\begin{questions}\setcounter{question}{2}\question[3] B\end{questions}`), "N=5, Q=2. 1. (2 points) A 3. (3 points) B");
  row("restarted-number", doc(String.raw`\begin{questions}\question[1] A \totalpoints.\end{questions}
\begin{questions}\question[2] B \totalpoints.\end{questions}
N=\numpoints, A=\pointsofquestion{1}, B=\pointsofquestion{2}.`), "1. (1 point) A 2. 1. (2 points) B 2. N=3, A=2, B=??.");
  row("switches-across-lists", doc(String.raw`\begin{questions}\question[3] A\begin{parts}\part[1] B\bracketedpoints\part[2] C\end{parts}
\question[1] D \pointsinmargin\question[3] E\end{questions}\begin{questions}\question[4] F\end{questions}`), "1. (3 points) A (a) (1 point) B (b) [2 points] C 2. [1 point] D [3] 3. E [4] 1. F");
  row("nested-labels", doc(String.raw`\begin{questions}
\question[1] A \thepoints.\label{a}
\begin{parts}\part[2] B \thepoints.\label{b}
\begin{subparts}\subpart[3] C \thepoints.\label{c}
\begin{subsubparts}\subsubpart[4] D \thepoints.\label{d}
\end{subsubparts}\end{subparts}\end{parts}
\question E \thepoints.
\end{questions}
Refs: \ref{a}, \ref{b}, \ref{c}, \ref{d}.`),
    "1. (1 point) A . (a) (2 points) B . i. (3 points) C . α) (4 points) D . 2. E . Refs: 1 , a , i , α .");
  row("halves", doc(String.raw`All=\numpoints.\begin{questions}\question[1\half] A\question[\half] B\end{questions}`), "All=2. 1. (1½ points) A 2. (½ point) B");
  const engine = new Engine(), source = doc(String.raw`N=\numpoints, Q=\numquestions, A=\pointsofquestion{1}, B=\pointsofquestion{2}.
\begin{questions}\question[2] X \totalpoints.\question Y
\begin{parts}\part[4] Z\end{parts}\end{questions}`);
  row("ahead", source, "N=6, Q=2, A=2, B=4. 1. (2 points) X 2. 2. Y (a) (4 points) Z", engine);
  row("edited", source.replace("[4]", "[7]"), "N=9, Q=2, A=2, B=7. 1. (2 points) X 2. 2. Y (a) (7 points) Z", engine);
  row("switches", doc(String.raw`N=\numpoints, Q=\numquestions, P=\numparts, B=\numbonuspoints.
\begin{questions}
\question[1] A \addpoints\question[2] B
\noaddpoints\question[4] C \bonusquestion[1] D
\addpoints\question[3] E\end{questions}`, "", ""), "N=5, Q=5, P=0, B=0. 1. (1 point) A 2. (2 points) B 3. (4 points) C 4. (1 point (bonus)) D 5. (3 points) E");
  row("switch-in-parts", doc(String.raw`\begin{questions}\question[1] A\begin{parts}\part[2] B\noaddpoints\part[3] C\end{parts}\question[4] D\end{questions} N=\numpoints.`), "1. (1 point) A (a) (2 points) B (b) (3 points) C 2. (4 points) D N=3.");
  // The class accepts \half for counting, the preview also accepts decimals and counts bonus questions.
  row("decimal-and-bonus", doc(String.raw`\numpoints, \numbonuspoints, \numbonusquestions.
\begin{questions}\question[1.5] A \totalpoints.\bonusquestion[2.5] B\end{questions}`),
    "1.5, 2.5, 1. 1. (1.5 points) A 1.5. 2. (2.5 points (bonus)) B");
  const boxes = row("answer-space", doc(String.raw`A\makeemptybox{1in}B\fillwithlines{2cm}C\fillwithdottedlines{36pt}D\fillwithgrid{3em}E`), "A B C D E");
  const safe = safePreviewHtml(boxes);
  check("exam-heights-and-patterns", /height:72.27pt;border:/.test(safe) && /height:56.91pt;background:repeating-linear-gradient\(transparent/.test(safe) &&
    /height:36.00pt;background:repeating-linear-gradient\(90deg/.test(safe) && /height:3.000em;background:[^"]*5mm[^"]*5mm/.test(safe), safe);
  const unknown = new Engine().update(doc(String.raw`\begin{questions}\question A \untestedexamcommand\answerline\end{questions}`));
  check("exam-unknown", unknown.problems.filter((p) => p.kind === "command").map((p) => p.name).join() === "untestedexamcommand,answerline", unknown.problems);
}

// ---- saved boxes (the correctness review's fidelity digest, gap 3: \sbox, \savebox and \usebox were dropped, with no problem said). The
//      first is the correctness review's M14 as is; TeX's text for it: "VisibleText"
{
  setKatex((src) => src);
  const run = (body, pre = "") => new Engine().update("\\documentclass{article}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n");
  const text = (r) => r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const m14 = run("\\newsavebox{\\saved}\\sbox{\\saved}{VisibleText}\\usebox{\\saved}");
  check("savebox-m14", text(m14) === "VisibleText" && !m14.problems.length, [text(m14), m14.problems]);
  // (each \usebox shows it again; saved in the preamble, shown in the body; nothing where it's saved)
  const twice = run("A \\usebox{\\bx} B \\usebox{\\bx}", "\\newsavebox{\\bx}\\sbox{\\bx}{\\textbf{Kept}}\n");
  check("savebox-reused-from-preamble", text(twice) === "A Kept B Kept", text(twice));
  // (\savebox's width and position as \makebox's; lrbox's body; a box never saved: nothing shown, a problem said)
  const sb = run("\\newsavebox{\\w}\\savebox{\\w}[3cm][r]{Wide}[\\usebox{\\w}]").chunks.join("");
  const lr = run("\\newsavebox{\\l}\\begin{lrbox}{\\l}Inside \\emph{it}\\end{lrbox}Out: \\usebox{\\l}");
  const none = run("X \\usebox{\\nothere} Y");
  check("savebox-width-lrbox-unsaved", /<span class="mkbox" style="width:[^"]*;text-align:right">Wide<\/span>/.test(sb) && /\[<span class="mkbox"/.test(sb) && text(lr) === "Out: Inside it"
    && text(none) === "X Y" && none.problems.some((p) => p.kind === "box" && p.name.includes("\\nothere")), [sb.slice(0, 300), text(lr), text(none), none.problems]);
  // (a minipage, and beamer's column (which shares its code), still show their content: lrbox is a case of its own)
  const mp = text(run("\\begin{minipage}{3cm}InMini\\end{minipage}"));
  const col = new Engine().update("\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{F}\\begin{columns}\\begin{column}{0.5\\textwidth}InColumn\\end{column}\\end{columns}\\end{frame}\n\\end{document}\n").chunks.join("");
  check("savebox-minipage-column-unchanged", mp === "InMini" && /class="minipage[^"]*"[^>]*>[\s\S]*InColumn/.test(col), [mp, col.slice(0, 300)]);
  // (a box's SageTeX: shown where the box is used, hidden (as before) if it never is)
  const sageBox = (use) => run("\\newsavebox{\\sb}\\sbox{\\sb}{\\sage{1+1}}" + (use ? "\\usebox{\\sb}" : "Z"), "\\usepackage{sagetex}\n").sageItems.map((x) => x.err ?? "ok");
  check("savebox-sage", sageBox(true).join() === "ok" && sageBox(false).join() === "hidden", [sageBox(true), sageBox(false)]);
  // (a box's SageTeX is shown only where the box is: not by a \usebox inside a box never used, nor in a title never
  //  printed, nor in the preamble (the hardening review BOX653-SAGE-CAPTURE-1, the correctness review BOX653-HIDDEN-2); controls: used in the body,
  //  in a printed title)
  const sageOf = (pre, body) => run(body, "\\usepackage{sagetex}\n\\newsavebox{\\a}\\newsavebox{\\b}\\sbox{\\a}{\\sage{1+1}}\n" + pre).sageItems.map((x) => x.err ?? "ok").join();
  const capture = { nested: sageOf("", "\\sbox{\\b}{\\usebox{\\a}}Z"), nestedUsed: sageOf("", "\\sbox{\\b}{\\usebox{\\a}}\\usebox{\\b}"),
    title: sageOf("\\title{\\usebox{\\a}}\n", "Z"), titlePrinted: sageOf("\\title{\\usebox{\\a}}\n", "\\maketitle Z"), preamble: sageOf("\\usebox{\\a}\n", "Z") };
  // (a box saved again holds its new content, as in TeX, and the old content's SageTeX isn't shown by its use (the test review
  //  X7); the name as written, spaces around it aside (X3))
  const redef = run("\\newsavebox{\\s}\\sbox{\\s}{\\sage{1+1}A}\\sbox{\\s}{B}\\usebox{\\s}", "\\usepackage{sagetex}\n");
  const trim = text(run("\\newsavebox{\\saved}\\sbox{\\saved}{T}\\usebox{ \\saved }"));
  const body = (r) => r.chunks.filter((c) => !c.includes('class="sagestate"')).join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  check("savebox-redefined-and-trimmed", body(redef) === "B" && redef.sageItems.map((x) => x.err).join() === "hidden" && trim === "T", [body(redef), redef.sageItems.map((x) => x.err), trim]);
  check("savebox-sage-where-shown", capture.nested === "hidden" && capture.nestedUsed === "ok" && capture.title === "hidden" && capture.titlePrinted === "ok" && capture.preamble === "hidden", capture);
  // (the copies' budget (the correctness review BOX653-EXPAND-1): exactly BOX_MAX fits, one over doesn't; a box doubled into itself 12
  //  times (16.8M characters before) stops within it, said once; repeated uses count too)
  check("savebox-budget-edge", fitsBoxes(BOX_MAX - 10, 10) && !fitsBoxes(BOX_MAX - 10, 11) && fitsBoxes(0, BOX_MAX) && !fitsBoxes(0, BOX_MAX + 1));
  const dbl = run("\\newsavebox{\\s}\\sbox{\\s}{" + "x".repeat(4096) + "}" + "\\sbox{\\s}{\\usebox{\\s}\\usebox{\\s}}".repeat(12) + "\\usebox{\\s}");
  const many = run("\\newsavebox{\\s}\\sbox{\\s}{" + "y".repeat(4096) + "}" + "\\usebox{\\s} ".repeat(300) + "End.");
  const dblH = dbl.chunks.join(""), manyH = many.chunks.join(""), over = (r) => r.problems.filter((p) => p.kind === "box" && /over the budget/.test(p.name)).length;
  check("savebox-budget-copies", dbl.stats.outcome === "ok" && dblH.length < 2 * 2 ** 20 && over(dbl) === 1 && manyH.length < 2 * 2 ** 20 && over(many) === 1 && manyH.includes("End.") && (manyH.match(/y{4096}/g) || []).length === Math.floor(BOX_MAX / 4096),
    { dbl: dblH.length, many: manyH.length, copies: (manyH.match(/y{4096}/g) || []).length, overs: [over(dbl), over(many)] });
  // (a box's SageTeX items count too, each once in the box (the correctness review, BOX653-EXPAND-1's residual): a box with no HTML, a
  //  completed sagesilent in an lrbox, doubled into itself 18 times held 262,144 keys before, and now holds 1. A key
  //  costs BOX_KEY: 256 completed items in a box, no HTML, cost exactly 4,096, so 256 uses fit BOX_MAX exactly and a 257th
  //  is left out, said once)
  check("savebox-key-cost", BOX_KEY === 16 && boxCost({ h: "ab", keys: [1, 2, 3] }) === 2 + 3 * BOX_KEY && boxCost({ h: "", keys: [] }) === 0);
  const sdoc = (body) => "\\documentclass{article}\n\\usepackage{sagetex}\n\\newsavebox{\\kb}\n\\begin{document}\n" + body + "\n\\end{document}\n";
  // (the items run, as a Run leaves them: their states from the box used once, before any copies)
  const okRun = (box, uses) => {
    const d = sdoc(box + uses), states = new Engine().update(sdoc(box + "\\usebox{\\kb}Z")).sageItems.map((it) => ({ s: "ok", key: itemKey(it) })), kept = [], set = Map.prototype.set;
    // (each box as saved, seen as the renderer's map stores it: its HTML and its keys' count)
    Map.prototype.set = function (k, v) { if (v && typeof v.h === "string" && Array.isArray(v.keys)) kept.push([v.h.length, v.keys.length]); return set.call(this, k, v); };
    try { return { r: new Engine({ sage: { states } }).update(d), kept }; } finally { Map.prototype.set = set; }
  };
  const silent = (i) => "\\begin{sagesilent}\nx" + i + " = " + i + "\n\\end{sagesilent}\n";
  const zero = okRun("\\begin{lrbox}{\\kb}" + silent(0) + "\\end{lrbox}", "\\sbox{\\kb}{\\usebox{\\kb}\\usebox{\\kb}}".repeat(18) + "\\usebox{\\kb}Z");
  const keysAt = (n) => okRun("\\begin{lrbox}{\\kb}" + Array.from({ length: 256 }, (_, i) => silent(i)).join("") + "\\end{lrbox}", "\\usebox{\\kb}".repeat(n) + "Z");
  const fit = keysAt(256), past = keysAt(257);
  check("savebox-keys-zero-html-doubling", zero.r.stats.outcome === "ok" && zero.kept.length === 19 && zero.kept.every(([h, k]) => h === 0 && k === 1)
    && zero.r.sageItems.every((x) => !x.err) && over(zero.r) === 0, { kept: zero.kept.slice(-3), n: zero.kept.length, items: zero.r.sageItems.map((x) => x.err), overs: over(zero.r) });
  check("savebox-keys-budget-edge", fit.kept.length === 1 && fit.kept[0][0] === 0 && fit.kept[0][1] === 256 && over(fit.r) === 0 && over(past.r) === 1
    && fit.r.sageItems.length === 256 && fit.r.sageItems.every((x) => !x.err), { kept: [fit.kept, past.kept], overs: [over(fit.r), over(past.r)], errs: [...new Set(fit.r.sageItems.map((x) => x.err))] });
}

// ---- beamer's furniture (engine/beamer.mjs): what each theme draws around a frame, against TeX Live's beamer. The
//      words of frame 2's headline, sidebar and footline in the probe deck below are those of TeX's page 2 (pdftotext),
//      for a theme of each kind (probed 2026-11-04, all 27 themes the chunk knows of, TeX Live 2025)
{
  const deck = (pre, frames) => "\\documentclass{beamer}\n" + pre + "\\title[ShortTitle]{LongTitleWords}\n\\author[ShortAuthor]{LongAuthorName}\n" +
    "\\institute[ShortInst]{LongInstituteName}\n\\date[ShortDate]{LongDateText}\n\\begin{document}\n" + (frames ?? "\\begin{frame}\\titlepage\\end{frame}\n" +
    "\\section[SecOneShort]{SectionOneLong}\n\\subsection{SubOneA}\n\\begin{frame}{FrameTwo}BodyTwo\\end{frame}\n\\section{SectionTwo}\n" +
    "\\subsection{SubTwoA}\n\\begin{frame}{FrameThree}BodyThree\\end{frame}\n") + "\\end{document}\n";
  const html = (src) => new Engine().update(src).chunks.join("");
  const frameOf = (h, k) => (new RegExp('<section class="slide[^"]*" data-frame="' + k + '"[\\s\\S]*?</section>').exec(h) ?? [""])[0];
  const words = (h) => (h.replace(/<header class="slide-title">[\s\S]*?<\/header>|<div class="slide-body">[\s\S]*?<\/div><\/div>(?=<div class="slide-foot|<\/section>)/g, " ").replace(/<[^>]+>/g, " ").match(/[A-Za-z0-9]+|\//g) ?? []).sort().join(" ");
  const tex = { // (TeX's page 2, less FrameTwo and BodyTwo)
    Madrid: "/ 2 3 ShortAuthor ShortDate ShortInst ShortTitle", AnnArbor: "/ 2 3 SecOneShort ShortAuthor ShortDate ShortInst ShortTitle SubOneA",
    Antibes: "SecOneShort ShortTitle SubOneA", Berkeley: "SecOneShort SectionTwo ShortAuthor ShortTitle SubOneA SubTwoA",
    Berlin: "SecOneShort SectionTwo ShortAuthor ShortInst ShortTitle SubOneA", Darmstadt: "SecOneShort SectionTwo SubOneA",
    Szeged: "SecOneShort SectionTwo ShortInst ShortTitle SubOneA", Frankfurt: "SecOneShort SectionTwo",
    Warsaw: "SecOneShort SectionTwo ShortAuthor ShortTitle SubOneA", default: "", Rochester: "" };
  const got = Object.fromEntries(Object.keys(tex).map((t) => [t, words(frameOf(html(deck("\\usetheme{" + t + "}\n")), 2))]));
  check("beamer-furniture-as-tex", Object.keys(tex).every((t) => got[t] === tex[t]), Object.fromEntries(Object.keys(tex).filter((t) => got[t] !== tex[t]).map((t) => [t, got[t]])));
  // (the current section and subsection marked; the sidebar's room; an outer theme by name; frame 3 in its own section)
  const darm = html(deck("\\usetheme{Darmstadt}\n")), berk = html(deck("\\usetheme{Berkeley}\n"));
  check("beamer-furniture-current", /<span class="cur">SecOneShort<\/span> <span>SectionTwo<\/span>/.test(frameOf(darm, 2)) && /<span>SecOneShort<\/span> <span class="cur">SectionTwo<\/span>/.test(frameOf(darm, 3))
    && frameOf(berk, 2).startsWith('<section class="slide sbar"') && !frameOf(darm, 2).includes("sbar"), [frameOf(darm, 3).slice(0, 400), frameOf(berk, 2).slice(0, 80)]);
  const outer = words(frameOf(html(deck("\\useoutertheme{infolines}\n")), 3));
  check("beamer-furniture-outer-theme", outer === "/ 3 3 SectionTwo ShortAuthor ShortDate ShortInst ShortTitle SubTwoA", outer);
  // (the title page: the long forms, the short ones only in the furniture; \title[..] once showed "[")
  const tp = frameOf(html(deck("\\usetheme{Madrid}\n")), 1);
  check("beamer-short-forms-title-page", /<div class="title">LongTitleWords<\/div>/.test(tp) && tp.includes("LongAuthorName") && tp.includes("LongInstituteName") && tp.includes("LongDateText") && !/>\[</.test(tp) && tp.includes("ShortAuthor (ShortInst)"), tp.slice(0, 600));
  // (none on a plain frame; none of ours where the document sets the template; [frame number]: the number)
  const one = "\\begin{frame}[plain]{P}Q\\end{frame}\n\\begin{frame}{R}S\\end{frame}\n";
  const plain = html(deck("\\usetheme{Warsaw}\n", one));
  check("beamer-furniture-plain-frame", !/slide-(head|foot)/.test(frameOf(plain, 1)) && /slide-head/.test(frameOf(plain, 2)) && /slide-foot/.test(frameOf(plain, 2)), frameOf(plain, 1).slice(0, 300));
  const own = html(deck("\\usetheme{Warsaw}\n\\setbeamertemplate{footline}{mine}\n\\setbeamertemplate{headline}{mine too}\n", one)), num = html(deck("\\usetheme{Madrid}\n\\setbeamertemplate{footline}[frame number]\n", one));
  check("beamer-furniture-own-templates", !/slide-(head|foot)/.test(frameOf(own, 2)) && !own.includes("mine") && words(frameOf(num, 2)) === "/ 2 2", [frameOf(own, 2).slice(0, 300), words(frameOf(num, 2))]);
  const side = html(deck("\\usetheme{Berkeley}\n\\setbeamertemplate{sidebar left}{}\n", one));
  check("beamer-furniture-own-sidebar", !/slide-side|sbar/.test(frameOf(side, 2)), frameOf(side, 2).slice(0, 200));
  // (starred sections listed too, as TeX's beamer lists them (not in the contents); a short form's markup dropped, as
  //  TeX's text of it; a frame before any section: every section, none marked. TeX's: "Hidden Sh ort" on both frames)
  const secs = html(deck("\\usetheme{Frankfurt}\n", "\\begin{frame}{A}a\\end{frame}\n\\section*{Hidden}\n\\section[Sh \\emph{ort}]{Long}\n\\begin{frame}{B}b\\end{frame}\n"));
  check("beamer-furniture-sections", words(frameOf(secs, 1)) === "Hidden Sh ort" && !frameOf(secs, 1).includes('class="cur"') && /<span>Hidden<\/span> <span class="cur">Sh ort<\/span>/.test(frameOf(secs, 2)), [frameOf(secs, 1).slice(0, 300), frameOf(secs, 2).slice(0, 300)]);
  // (a section's second subsection: the current one, and split's list of them; a frame before the first: none current)
  const two = "\\section{A}\n\\begin{frame}{F0}x\\end{frame}\n\\subsection{A1}\n\\begin{frame}{F1}x\\end{frame}\n\\subsection{A2}\n\\begin{frame}{F2}x\\end{frame}\n";
  const dar2 = html(deck("\\usetheme{Darmstadt}\n", two)), war2 = html(deck("\\usetheme{Warsaw}\n", two));
  check("beamer-furniture-subsections", words(frameOf(dar2, 1)) === "A" && words(frameOf(dar2, 3)) === "A A2" && words(frameOf(war2, 3)) === "A A1 A2 ShortAuthor ShortTitle"
    && /<span>A1<\/span> <span class="cur">A2<\/span>/.test(frameOf(war2, 3)), [words(frameOf(dar2, 1)), words(frameOf(dar2, 3)), words(frameOf(war2, 3))]);
  // (the names read as words, as the page's text and a copy read them (innerText): spaced, not only apart)
  const text = (h) => h.replace(/<\/?(div|section|header)\b[^>]*>/g, "\n").replace(/<[^>]+>/g, "");   // (blocks a line apart, as innerText)
  check("beamer-furniture-words-spaced", text(frameOf(darm, 2)).includes("SecOneShort SectionTwo") && text(frameOf(berk, 2)).includes("SubOneA") && !/SubOneASectionTwo|SecOneShortSectionTwo/.test(text(frameOf(berk, 2) + frameOf(war2, 3))) && text(frameOf(war2, 3)).includes("A1 A2")
    && text(frameOf(html(deck("\\usetheme{Berkeley}\n", two)), 3)).includes("A1 A2"), [text(frameOf(darm, 2)), text(frameOf(berk, 2))]);
  // (a template set in the document's body: its argument read, not shown)
  const body = html(deck("\\usetheme{Warsaw}\n", "\\setbeamertemplate{footline}{mine}\n" + one));
  check("beamer-furniture-template-in-body", !body.includes("mine") && !/slide-foot/.test(frameOf(body, 2)), frameOf(body, 2).slice(0, 300));
  // (SageTeX in the furniture's fields (the hardening review, FURN644-SAGE-1): a field the furniture shows, long or short, is shown,
  //  not hidden, and its saved result drawn; one the theme doesn't draw stays hidden, as before)
  const sageDeck = (theme, title) => "\\documentclass{beamer}\n\\usetheme{" + theme + "}\n\\usepackage{sagetex}\n" + title + "\n\\begin{document}\n\\begin{frame}{F}x\\end{frame}\n\\end{document}\n";
  const sageRun = (src) => { const it = new Engine().update(src).sageItems; return new Engine({ sage: { saved: it.map((x) => ({ key: itemKey(x), s: "ok", latex: "42" })) } }).update(src); };
  const longF = sageRun(sageDeck("Madrid", "\\title{Long \\sage{6*7}}")), shortF = sageRun(sageDeck("Madrid", "\\title[Short \\sage{6*7}]{Long}")), unused = sageRun(sageDeck("Rochester", "\\title{Long \\sage{6*7}}"));
  const hiddenNote = (r) => /class="sagestate"><span class="sagechip s-error">\d+ Sage code item/.test(r.chunks.join(""));
  check("beamer-furniture-sage-shown", !hiddenNote(longF) && !hiddenNote(shortF) && /slide-foot[\s\S]*42/.test(frameOf(longF.chunks.join(""), 1)) && /slide-foot[\s\S]*Short[\s\S]*42/.test(frameOf(shortF.chunks.join(""), 1))
    && longF.sageItems.every((x) => x.err !== "hidden") && shortF.sageItems.every((x) => x.err !== "hidden") && hiddenNote(unused) && unused.sageItems.every((x) => x.err === "hidden"),
    { long: [hiddenNote(longF), longF.sageItems.map((x) => x.err)], short: [hiddenNote(shortF), shortF.sageItems.map((x) => x.err)], unused: [hiddenNote(unused), unused.sageItems.map((x) => x.err)] });
  // (acmart's and IEEEtran's \\maketitle print no date, but a valid \\sage in it never blocks the body's: both items are
  //  given to the run, as before, and each gets its result (a hidden item would stop the runners, issue #3594))
  const { runnable, statesOf } = await import("./run-core.mjs");
  const dateDoc = (cls) => "\\documentclass{" + cls + "}\n\\usepackage{sagetex}\n\\title{T}\\author{A}\\date{Computed $\\sage{2+3}$}\n\\begin{document}\n\\maketitle\nBody value $\\sage{2+3}$.\n\\end{document}\n";
  const dRun = (cls) => { const its = new Engine().update(dateDoc(cls)).sageItems.map((x, k) => ({ ...x, key: "k" + k })); const q = runnable(its); return q.length + ":" + statesOf(its, q.map(() => ({ s: "ok", latex: "5" })), "").map((x) => x.s).join(); };
  check("title-date-sage-never-blocks-body", ["acmart", "IEEEtran", "article"].every((c) => dRun(c) === "2:ok,ok") && !/Computed/.test(new Engine().update(dateDoc("acmart")).chunks.join("")), ["acmart", "IEEEtran", "article"].map(dRun));
  // (the frame number is beamer's counter, which [noframenumbering] doesn't step (the hardening review, FURN644-FRAME-NO-1): TeX's
  //  1/2, 1/2, 2/2; a plain frame steps it, unless [noframenumbering] too; data-frame stays the frame's index)
  const nums = (src) => [...html(src).matchAll(/<span class="fno">([^<]*)<\/span>/g)].map((m) => m[1]);
  const nf = nums(deck("\\usetheme{Madrid}\n", "\\begin{frame}{A}a\\end{frame}\n\\begin{frame}[noframenumbering]{B}b\\end{frame}\n\\begin{frame}{C}c\\end{frame}\n"));
  const pf = nums(deck("\\usetheme{Madrid}\n", "\\begin{frame}[plain]{A}a\\end{frame}\n\\begin{frame}[plain,noframenumbering]{B}b\\end{frame}\n\\begin{frame}{C}c\\end{frame}\n"));
  const ids = html(deck("\\usetheme{Madrid}\n", "\\begin{frame}{A}a\\end{frame}\n\\begin{frame}[noframenumbering]{B}b\\end{frame}\n")).match(/data-frame="\d+"/g);
  check("beamer-furniture-frame-numbers", nf.join(",") === "1 / 2,1 / 2,2 / 2" && pf.join(",") === "2 / 2" && ids.join(",") === 'data-frame="1",data-frame="2"', { nf, pf, ids });
  // (the furniture's budget (the correctness review, BEAMER644-FURN-1): exactly FURN_MAX fits, one byte over doesn't; a deck whose full
  //  headlines would be frames x sections of long names gets the short form, a problem saying so, its HTML bounded)
  check("beamer-furniture-budget-edge", beamerCode.fitsFurniture(beamerCode.FURN_MAX / 4, 4) && !beamerCode.fitsFurniture(beamerCode.FURN_MAX / 4 + 1, 4) && beamerCode.fitsFurniture(1, beamerCode.FURN_MAX) && !beamerCode.fitsFurniture(1, beamerCode.FURN_MAX + 1));
  const big = Array.from({ length: 384 }, (_, k) => "\\section{" + ("Section" + k + " ").padEnd(128, "x") + "}\n\\begin{frame}{F" + k + "}b\\end{frame}\n").join("");
  const bigR = new Engine().update(deck("\\usetheme{Berlin}\n", big)), bigH = bigR.chunks.join(""), small = html(deck("\\usetheme{Berlin}\n"));
  const f1 = frameOf(bigH, 1).match(/<div class="slide-head[^"]*"><div>([\s\S]*?)<\/div>/)?.[1] ?? "";
  check("beamer-furniture-budget-short-form", bigR.stats.outcome === "ok" && bigH.length < 3 * 2 ** 20 && (f1.match(/<span/g) || []).length === 1 && /Section0 x+\u2026/.test(f1)
    && bigR.problems.some((p) => p.kind === "furniture") && !new Engine().update(deck("\\usetheme{Berlin}\n")).problems.some((p) => p.kind === "furniture") && /SecOneShort<\/span> <span>SectionTwo/.test(small),
    { len: bigH.length, f1: f1.slice(0, 300), problems: bigR.problems.filter((p) => p.kind === "furniture") });
  // (the furniture's budget is for all of it, as built, escaping included (the correctness review, FURN-1 residual): 10,000 Madrid frames
  //  with four fields of 80 "&" each was 19 MB; now the furniture stops within FURN_MAX, one problem saying from which
  //  frame. And SageTeX in a field the short form cuts stays hidden, the notice said (the hardening review, FURN644-SAGE-CUT-1); one
  //  within the cut is shown)
  const amp = "&".repeat(80), tenK = "\\title{" + amp + "}\\author{" + amp + "}\\institute{" + amp + "}\\date{" + amp + "}\n";
  const huge = new Engine().update(deck("\\usetheme{Madrid}\n" + tenK, "\\begin{frame}{F}Body\\end{frame}\n".repeat(10000))), hugeH = huge.chunks.join("");
  const furnBytes = (hugeH.match(/<div class="slide-foot">[\s\S]*?<\/div><\/div>/g) || []).join("").length, left = huge.problems.filter((p) => p.kind === "furniture" && /left out from frame \d+ on/.test(p.name));
  check("beamer-furniture-budget-all", huge.stats.outcome === "ok" && furnBytes <= beamerCode.FURN_MAX && left.length === 1 && hugeH.length < 4 * 2 ** 20 && /slide-foot/.test(frameOf(hugeH, 1)) && !/slide-foot/.test(frameOf(hugeH, 10000)),
    { furnBytes, html: hugeH.length, left });
  const bigSecs = Array.from({ length: 384 }, (_, k) => "\\section{" + ("S" + k).padEnd(128, "x") + "}\n\\begin{frame}{F}b\\end{frame}\n").join("");
  const cutDeck = (title) => "\\documentclass{beamer}\n\\usetheme{Madrid}\n\\usepackage{sagetex}\n" + title + "\n\\begin{document}\n" + bigSecs + "\\end{document}\n";
  // (a plain frame's furniture isn't drawn, so its fields' SageTeX stays hidden)
  const plainOnly = sageRun("\\documentclass{beamer}\n\\usetheme{Madrid}\n\\usepackage{sagetex}\n\\title{T \\sage{6*7}}\n\\begin{document}\n\\begin{frame}[plain]{F}x\\end{frame}\n\\end{document}\n");
  check("beamer-furniture-sage-plain", plainOnly.sageItems.every((x) => x.err === "hidden") && !/slide-foot/.test(plainOnly.chunks.join("")), plainOnly.sageItems.map((x) => x.err));
  const cutR = sageRun(cutDeck("\\title{" + "A".repeat(100) + " \\sage{6*7}}")), inR = sageRun(cutDeck("\\title{Short \\sage{6*7}}"));
  check("beamer-furniture-sage-cut", cutR.problems.some((p) => p.kind === "furniture") && cutR.sageItems.every((x) => x.err === "hidden") && hiddenNote(cutR) && !/42/.test(frameOf(cutR.chunks.join(""), 1)) && /A{70,}\u2026/.test(frameOf(cutR.chunks.join(""), 1))
    && inR.sageItems.every((x) => x.err !== "hidden") && !hiddenNote(inR) && /slide-foot[\s\S]*Short[\s\S]*42/.test(frameOf(inR.chunks.join(""), 1)),
    { cut: [cutR.sageItems.map((x) => x.err), hiddenNote(cutR)], within: [inR.sageItems.map((x) => x.err), hiddenNote(inR)], f1: frameOf(cutR.chunks.join(""), 1).slice(-300) });
  // (the footline templates' numbers as TeX's (TeX Live 2025): [frame number] "0/1" then "1/1" after a [noframenumbering]
  //  frame; [page number] each overlay step a page: "1/4", "2/4", "4/4" for frames of 1, 2 and 1 steps)
  const fnums = (src) => [...html(src).matchAll(/<div class="fno">([^<]*)<\/div>/g)].map((m) => m[1]).join(",");
  const fno = fnums(deck("\\setbeamertemplate{footline}[frame number]\n", "\\begin{frame}[noframenumbering]{A}a\\end{frame}\n\\begin{frame}{B}b\\end{frame}\n"));
  // ([page number] on a frame of 2 steps: "2/4" on step 1 and "3/4" on step 2, each an overlay of its step, as Present
  //  and each step's picture show them (the hardening review, PAGE644-OVERLAY-1))
  const pnoH = html(deck("\\setbeamertemplate{footline}[page number]\n", "\\begin{frame}[noframenumbering]{A}a\\end{frame}\n\\begin{frame}{B}b \\pause c\\end{frame}\n\\begin{frame}{C}d\\end{frame}\n"));
  const pno = [...pnoH.matchAll(/<div class="fno">([\s\S]*?)<\/div>/g)].map((m) => m[1]).join(",");
  check("beamer-furniture-number-templates", fno === "0/1,1/1" && pno === '1/4,<span class="ov" data-ov="1" data-ovm="only">2/4</span> <span class="ov" data-ov="2" data-ovm="only">3/4</span>,4/4', { fno, pno });
  // (the pages counted once a render, not once a frame (the correctness review): 10,000 frames of [page number] take about as long as of
  //  [frame number]; counted per frame they took about 3 times as long)
  const tenKFrames = "\\begin{frame}{F}b\\end{frame}\n".repeat(10000), timeOf = (tpl) => { const t0 = performance.now(); new Engine().update(deck("\\setbeamertemplate{footline}[" + tpl + "]\n", tenKFrames)); return performance.now() - t0; };
  timeOf("frame number");
  const msFrame = timeOf("frame number"), msPage = timeOf("page number");
  check("beamer-furniture-page-numbers-linear", msPage < 1.6 * msFrame + 100, { frameMs: Math.round(msFrame), pageMs: Math.round(msPage) });
  // (the short form's cut text is escaped (the test review F8: a field over the cut, decoded to measure it, is never HTML again)
  //  and cut to exactly 80 characters, the last "\u2026" (F10))
  const evil = "\\title{<img src=x onerror=alert(1)> \\& " + "B".repeat(100) + "}\\author{" + "C".repeat(100) + "}\n";
  const evilH = new Engine().update("\\documentclass{beamer}\n\\usetheme{Madrid}\n" + evil + "\\begin{document}\n" + bigSecs + "\\end{document}\n").chunks.join(""), evilF = frameOf(evilH, 1);
  const cells = [...(evilF.match(/<div class="slide-foot">([\s\S]*?)<\/div><\/div>/)?.[1] ?? "").matchAll(/<div>([\s\S]*?)<\/div>/g)].map((m) => m[1]);
  const visible = (h) => h.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  check("beamer-furniture-short-form-escaped", !/<img/.test(evilH) && /&lt;img src=x onerror=alert\(1\)&gt; &amp; B+\u2026/.test(evilF) && visible(cells[1] ?? "").length === 80 && visible(cells[0] ?? "") === "C".repeat(79) + "\u2026",
    { title: cells[1], author: cells[0], lens: cells.map((c) => visible(c).length) });
  // (in another class: \usetheme's and \setbeamertemplate's arguments read and dropped, \title[..] as TeX reads it there:
  //  its argument the "[")
  const art = new Engine().update("\\documentclass{article}\n\\usetheme{Madrid}\\setbeamertemplate{footline}{F}\n\\title[S]{T}\n\\begin{document}\n\\maketitle X \\only<2>{Y}\n\\end{document}\n").chunks.join("");
  check("beamer-furniture-other-class", !/Madrid|>F</.test(art) && !/slide-(head|foot)/.test(art) && art.includes("X") && /<div class="title">\[<\/div>/.test(art), art.slice(0, 300));
}

// ---- counters (the correctness review's fidelity digest, gap 1: the renderer's numbering ignored \setcounter and \footnote[n], silently).
//      M01..M06 as the correctness review reduced them, with TeX Live's text for each; then \addtocounter, enumii, a footnote after [n]
{
  setKatex((src, o) => '<span class="K' + (o.displayMode ? "D" : "I") + '">' + src + "</span>");
  const text = (body) => new Engine().update("\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const cases = [
    ["ctr-m01-footnote-optional", "X\\footnote[7]{NoteText.}", (t) => /^X 7 .*7 NoteText\.$/.test(t)],
    ["ctr-m02-footnote-counter", "\\setcounter{footnote}{4}X\\footnote{NoteText.}", (t) => /^X 5 .*5 NoteText\.$/.test(t)],
    ["ctr-m03-figure", "\\setcounter{figure}{7}\\begin{figure}\\caption{CaptionText.}\\end{figure}", (t) => t.includes("Figure 8: CaptionText.")],
    ["ctr-m04-equation", "\\setcounter{equation}{9}\\begin{equation}1=1\\end{equation}", (t) => /\\tag\{10\}/.test(t) && !/\\tag\{1\}/.test(t)],
    ["ctr-m05-section", "\\setcounter{section}{4}\\section{HeadingText}", (t) => t === "5 HeadingText"],
    ["ctr-m06-enumerate", "\\begin{enumerate}\\setcounter{enumi}{3}\\item EntryText.\\end{enumerate}", (t) => t === "4. EntryText."],
    ["ctr-addtocounter", "\\section{A}\\addtocounter{section}{2}\\section{B}", (t) => t === "1 A 4 B"],
    ["ctr-enumii", "\\begin{enumerate}\\item P\\begin{enumerate}\\setcounter{enumii}{2}\\item Q\\end{enumerate}\\end{enumerate}", (t) => t === "1. P (c) Q"],
    ["ctr-enumi-from-inner", "\\begin{enumerate}\\item P\\begin{enumerate}\\item Q\\setcounter{enumi}{5}\\end{enumerate}\\item R\\end{enumerate}", (t) => /^1\. P .*Q .*6\. R$/.test(t) && !/2\. Q/.test(t)],
    ["ctr-footnote-after-optional", "A\\footnote[7]{N7.}B\\footnote{N1.}", (t) => /A 7 B 1 .*7 N7\. .*1 N1\./.test(t)],
  ];
  for (const [name, body, ok] of cases) { const t = text(body); check(name, ok(t), t); }
  // (#673 r2, each against TeX Live 2025's text for it: the hardening review CTR673-FOOTNOTE-SIGNED-1, a signed \footnote[n] and the
  //  ordinary one after it, not stepped by it; CTR673-SECNUMDEPTH-1, secnumdepth both ways; the test review's R7, enumi from an
  //  enumerate inside an itemize; enumiii and enumiv; TeX's limit: 99999999999 is "Number too big", 2147483647, and the
  //  \section's step after it wraps as TeX's does)
  const texCases = [
    ["ctr-footnote-signed", "A\\footnote[-2]{Neg}B\\footnote{Next}", "A -2 B 1 -2 Neg 1 Next"],
    ["ctr-secnumdepth-0", "\\setcounter{secnumdepth}{0}\\section{Sec}\\subsection{Sub}", "Sec Sub"],
    ["ctr-secnumdepth-4", "\\setcounter{secnumdepth}{4}\\section{Sec}\\subsection{Sub}\\subsubsection{SubSub}\\paragraph{Para} text", "1 Sec 1.1 Sub 1.1.1 SubSub 1.1.1.1 Para text"],
    ["ctr-secnumdepth-5", "\\setcounter{secnumdepth}{5}\\section{S}\\subsection{T}\\subsubsection{U}\\paragraph{P} x \\subparagraph{Q} y", "1 S 1.1 T 1.1.1 U 1.1.1.1 P x 1.1.1.1.1 Q y"],
    ["ctr-secnumdepth-default", "\\section{A}\\paragraph{P} x", "1 A P x"],
    ["ctr-secnumdepth-add", "\\addtocounter{secnumdepth}{-2}\\section{A}\\subsection{B}", "1 A B"],
    ["ctr-enumi-in-itemize", "\\begin{itemize}\\item A\\begin{enumerate}\\setcounter{enumi}{3}\\item B\\end{enumerate}\\end{itemize}", "\u2022 A 4. B"],
    ["ctr-enumiii", "\\begin{enumerate}\\item P\\begin{enumerate}\\item Q\\begin{enumerate}\\setcounter{enumiii}{3}\\item R\\end{enumerate}\\end{enumerate}\\end{enumerate}", "1. P (a) Q iv. R"],
    ["ctr-enumiv", "\\begin{enumerate}\\item P\\begin{enumerate}\\item Q\\begin{enumerate}\\item R\\begin{enumerate}\\setcounter{enumiv}{1}\\item S\\end{enumerate}\\end{enumerate}\\end{enumerate}\\end{enumerate}", "1. P (a) Q i. R B. S"],
    ["ctr-number-too-big", "\\setcounter{section}{99999999999}\\section{Big}", "-2147483648 Big"],
    ["ctr-number-too-big-negative", "\\setcounter{section}{-99999999999}\\section{BigNeg}", "-2147483646 BigNeg"],
  ];
  for (const [name, body, want] of texCases) { const t = text(body); check(name, t === want, [t, want]); }
  // (#673 r3, against TeX Live 2025: the hardening review CTR673-CLASS-DEPTH-2, secnumdepth from the class (book, report 2, memoir
  //  1), so \addtocounter on it starts there; CTR673-PART-STEP-2, \part's step wraps as TeX's, and a part numbered 0 or
  //  less says "Part" with no numeral)
  const clsText = (cls, body) => new Engine().update("\\documentclass{" + cls + "}\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const clsCases = [
    ["ctr-class-depth-book-add", "book", "\\addtocounter{secnumdepth}{-1}\\chapter{C}\\section{S}\\subsection{T}", "Chapter 1 C 1.1 S T"],
    ["ctr-class-depth-report-add", "report", "\\addtocounter{secnumdepth}{-1}\\chapter{C}\\section{S}\\subsection{T}", "Chapter 1 C 1.1 S T"],
    ["ctr-class-depth-book", "book", "\\chapter{C}\\section{S}\\subsection{T}\\subsubsection{U}", "Chapter 1 C 1.1 S 1.1.1 T U"],
    ["ctr-class-depth-memoir", "memoir", "\\chapter{C}\\section{S}\\subsection{T}", "Chapter 1 C 1.1 S T"],
    ["ctr-part-wrap", "article", "\\setcounter{part}{2147483647}\\part{P}", "Part P"],
    ["ctr-part-negative", "article", "\\setcounter{part}{-1}\\part{Q}", "Part Q"],
    ["ctr-part-too-big", "article", "\\setcounter{part}{99999999999}\\part{R}", "Part R"],
    ["ctr-part-starred", "article", "\\part{One}\\part*{Star}", "Part I One Star"],
  ];
  for (const [name, cls, body, want] of clsCases) { const t = clsText(cls, body); check(name, t === want, [t, want]); }
  // (the test review's r2 pins: \footnote[n] past TeX's limit is "Number too big", clamped both ways, as TeX Live 2025 sets it; and a
  //  fragment with no \documentclass starts from article's secnumdepth, 3)
  check("ctr-footnote-too-big", text("A\\footnote[99999999999]{Big.}") === "A 2147483647 2147483647 Big.", text("A\\footnote[99999999999]{Big.}"));
  check("ctr-footnote-too-big-negative", text("A\\footnote[-99999999999]{Neg.}") === "A -2147483647 -2147483647 Neg.", text("A\\footnote[-99999999999]{Neg.}"));
  const frag = new Engine().update("\\addtocounter{secnumdepth}{-2}\\section{A}\\subsection{B}\n").chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  check("ctr-secnumdepth-no-class", frag === "1 A B", frag);
  // (the test review K6: KOMA's scrbook and scrreprt are 2 deep too: TeX's "1 C 1.1 S 1.1.1 T U". The numbering only: KOMA's chapter
  //  heading has no "Chapter" word, which the preview still prints, a separate gap)
  for (const c of ["scrbook", "scrreprt"]) { const t = clsText(c, "\\chapter{C}\\section{S}\\subsection{T}\\subsubsection{U}"); check("ctr-class-depth-" + c, t.endsWith("1 C 1.1 S 1.1.1 T U"), t); }
  // (the test review's R6: an optional argument that isn't a whole signed number is the counter, as before, and check says so; TeX
  //  would read its leading digits, \footnote[2a] as 2, and set the "a" as text)
  const notNum = new Engine().update("\\documentclass{article}\n\\begin{document}\nA\\footnote[2a]{X}B\n\\end{document}\n");
  const notNumT = notNum.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  check("ctr-footnote-not-a-number", notNumT === "A 1 B 1 X" && notNum.problems.filter((p) => p.kind === "footnote" && /\\footnote\[2a\]: not a number/.test(p.name)).length === 1, [notNumT, notNum.problems]);
}

// ---- references (the correctness review's fidelity digest, gap 2: \\nameref gave a number, \\cref{a,b} and a \\label after \\section* gave ??,
//      silently). the correctness review's M07..M09, then two documents' every reference against TeX Live 2025's text for them (hyperref,
//      cleveref with its defaults; pdftotext, 2026-11-04)
{
  setKatex((src) => src);
  const text = (src) => new Engine().update(src).chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const art = (body, pre = "") => "\\documentclass{article}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n";
  const spaced = (src) => new Engine().update(src).chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const m07 = spaced(art("\\section{HeadingText}\\label{s}\\nameref{s}")), m08 = spaced(art("\\section{Alpha}\\label{a}\\section{Beta}\\label{b}\\cref{a,b}")), m09 = spaced(art("\\section{Alpha}\\section*{Beta}\\label{b}\\ref{b}"));
  check("ref-m07-m08-m09", m07 === "1 HeadingText HeadingText" && m08 === "1 Alpha 2 Beta sections 1 and 2" && m09 === "1 Alpha Beta 1", [m07, m08, m09]);
  const tex = { // (each document, then TeX's text from its "A[" on)
    c: ["\\documentclass{article}\n\\usepackage{hyperref}\n\\usepackage{cleveref}\n\\pagestyle{empty}\n\\begin{document}\n\\section{Alpha}\\label{s1}\n\\begin{equation}x\\label{e1}\\end{equation}\n\\begin{equation}y\\label{e2}\\end{equation}\n\\begin{figure}\\caption{Cap}\\label{f1}\\end{figure}\n\\section{Beta}\\label{s2}\n\\section{Gamma}\\label{s3}\n\\section*{Starred}\\label{st}\n\\subsection{Sub}\\label{ss}\nA[\\cref{s1}] B[\\cref{e1}] C[\\cref{f1}] D[\\cref{s1,s2}] E[\\cref{s1,s2,s3}] F[\\cref{e1,e2}] G[\\cref{s1,f1}] H[\\Cref{e1}] I[\\Cref{s1,s3}] J[\\cref{ss}] K[\\nameref{st}] L[\\ref{st}] M[\\nameref{e1}] N[\\nameref{f1}] O[\\cref{s3,s1}] P[\\cref{s1,nokey}]\n\\end{document}\n", "A[section 1] B[eq. (1)] C[fig. 1] D[sections 1 and 2] E[sections 1 to 3] F[eqs. (1) and (2)] G[section 1 and fig. 1] H[Equation (1)] I[Sections 1 and 3] J[section 3.1] K[Starred] L[3] M[Alpha] N[Cap] O[sections 1 and 3] P[section 1 and ??]"],
    d: ["\\documentclass{article}\n\\usepackage{hyperref}\n\\usepackage{cleveref}\n\\pagestyle{empty}\n\\begin{document}\n\\section{Alpha}\\label{s1}\n\\begin{equation}x\\label{e1}\\end{equation}\n\\begin{equation}y\\label{e2}\\end{equation}\n\\begin{equation}z\\label{e3}\\end{equation}\n\\begin{table}\\caption{T}\\label{t1}\\end{table}\n\\begin{figure}\\caption{Cap}\\label{f1}\\end{figure}\n\\section{Beta}\\label{s2}\n\\begin{enumerate}\\item a\\label{i1}\\item b\\label{i2}\\end{enumerate}\nA[\\Cref{s1,f1}] B[\\cref{e1,e2,e3}] C[\\cref{t1}] D[\\cref{s1,e2,s2}] E[\\cref{i1,i2}] F[\\Cref{t1,f1,s2}] G[\\cref{nokey}] H[\\cref{e3,e1}]\n\\end{document}\n", "A[Section 1 and fig. 1] B[eqs. (1) to (3)] C[table 1] D[sections 1 and 2 and eq. (2)] E[items 1 and 2] F[Table 1, fig. 1, and section 2] G[??] H[eqs. (1) and (3)]"],
  };
  tex.e = ["\\documentclass{article}\n\\usepackage{hyperref}\n\\usepackage{cleveref}\n\\pagestyle{empty}\n\\begin{document}\n\\section{S1}\\label{s1}\\subsection{A}\\subsection{B}\\label{ss12}\\subsubsection{C}\\paragraph{D}\\label{p}\n\\section{S2}\\label{s2}\\subsection{E}\\subsection{F}\\subsection{G}\\label{ss23}\\subsection{H}\\label{ss24}\n\\section{S3}\\label{s3}\\section{S4}\\section{S5}\\label{s5}\nA[\\cref{s1,s3,s5}] B[\\cref{nokey,nokey2}] C[\\ref{p}] D[\\cref{ss12,ss23,ss24}] E[$\\cref{zz}$]\n\\end{document}\n", "A[sections 1, 3 and 5] B[????] C[1.2.1] D[sections 1.2, 2.3 and 2.4] E[??]"];
  // (and a \\ref's link goes to the numbered heading it names, not to a starred one after it)
  const link = new Engine().update(art("\\section{Alpha}\\section*{Beta}\\label{b}\\ref{b}")).chunks.join("");
  check("ref-starred-link", /<h2 id="(sec-\d+)">[\s\S]*<a class="ref" href="#\1">1<\/a>/.test(link), link.slice(0, 400));
  // (a reference in math: KaTeX stubbed, so its source, \\text{..})
  for (const [k, [src, want]] of Object.entries(tex)) { const t = text(src).replace(/\\text\{([^}]*)\}/g, "$1"); check("ref-as-tex-" + k, t.slice(t.indexOf("A[")) === want, t.slice(t.indexOf("A["))); }
  // (#682 r2, each against TeX Live 2025 with hyperref and cleveref: the hardening review, a heading with a \ref in it, named by
  //  \nameref: its reference resolved ("See 1"), no placeholder left; a nested \nameref ("Cf. Beta"); a title that names
  //  itself is "??" (TeX: the heading "Loop ??", the \nameref "??"))
  const refDoc = (pre, body) => new Engine().update("\\documentclass{article}\n\\usepackage{hyperref}\n\\usepackage{cleveref}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n");
  const refText = (r) => r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (const [name, body, want] of [
    ["ref-nameref-with-ref", "\\section{Alpha}\\label{a}\\section{See \\ref{a}}\\label{b}X \\nameref{b} Y", "1 Alpha 2 See 1 X See 1 Y"],
    ["ref-nameref-nested", "\\section{Beta}\\label{a}\\section{Cf.\\ \\nameref{a}}\\label{b}X \\nameref{b} Y", "1 Beta 2 Cf. Beta X Cf. Beta Y"],
    ["ref-nameref-cycle", "\\section{Loop \\nameref{c}}\\label{c}X \\nameref{c} Y", "1 Loop ?? X ?? Y"],
  ]) { const r = refDoc("", body), h = r.chunks.join(""); check(name, refText(r) === want && !/[\u0001\u0002]/.test(h), [refText(r), want, /[\u0001\u0002]/.test(h)]); }
  // (and the text a \nameref brings in is escaped as the rest: "A \& B" named through another title)
  { const r = refDoc("", "\\section{A \\& B}\\label{a}\\section{Cf.\\ \\nameref{a}}\\label{b}X \\nameref{b} Y"), h = r.chunks.join("");
    check("ref-nameref-nested-escaped", refText(r).replace(/&amp;/g, "&") === "1 A & B 2 Cf. A & B X Cf. A & B Y" && !/A & B/.test(h), [refText(r), h.match(/Cf\.[^<]{0,20}/g)]); }
  // (the correctness review REF682-EXPAND-1: \nameref's titles within bounds. Titles naming the one before twice each would double per level
  //  (depth 18: 3.1 MB before): each title at most NAME_MAX, cut and said once; titles that stay empty are worked out
  //  once each (depth 20: about 4 s without that, milliseconds with it); a chain of titles naming titles deeper than
  //  NAME_DEPTH is refused by name, and one within it resolves; all of a document's \nameref's together at most
  //  NAME_TOTAL characters, said once)
  {
    const dbl = (n, leaf, sep) => { let b = "\\section{" + leaf + "}\\label{s0}"; for (let k = 1; k <= n; k++) b += "\\section{\\nameref{s" + (k - 1) + "}" + sep + "\\nameref{s" + (k - 1) + "}}\\label{s" + k + "}"; return b + "X \\nameref{s" + n + "} Y"; };
    const fwd = (n) => { let b = ""; for (let k = 0; k < n; k++) b += "\\section{\\nameref{f" + (k + 1) + "}}\\label{f" + k + "}"; return b + "\\section{End}\\label{f" + n + "}X \\nameref{f0} Y"; };
    const said = (r, re) => r.problems.filter((p) => p.kind === "expansion" && re.test(p.name)).length;
    const d18 = refDoc("", dbl(18, "Leaf", " and ")), d18h = d18.chunks.join("");
    check("ref-nameref-doubling-bounded", d18.stats.outcome === "ok" && d18h.length < 25 * (NAME_MAX + 200) && said(d18, /a title past 4096 characters, cut/) === 1, { len: d18h.length, problems: d18.problems.map((p) => p.name) });
    const t0 = performance.now(), d20 = refDoc("", dbl(20, "", "")), ms = performance.now() - t0;
    check("ref-nameref-empty-titles-once", ms < 1500 && refText(d20).endsWith("X Y"), { ms: Math.round(ms), tail: refText(d20).slice(-20) });
    const deep = refDoc("", fwd(100)), within = refDoc("", fwd(63));
    // (the boundary (the test review #682 R7): the first heading works its title out from the next label down, so a chain of 64
    //  below it is 64 titles deep, resolved, nothing said; 65 is one past the cut, refused there and said once)
    const at64 = refDoc("", fwd(64)), at65 = refDoc("", fwd(65));
    check("ref-nameref-depth-boundary", !at64.problems.length && refText(at64).endsWith("X End Y") && said(at65, /titles naming titles past 64 deep/) === 1 && !within.problems.length,
      [at64.problems.map((p) => p.name), at65.problems.map((p) => p.name)]);
    // (the cut is met, and said once, where the first heading works its title out from the top; the body's \nameref{f0},
    //  worked out after the headings below it have their titles whole, is "End", as TeX gives it: a title cut by depth
    //  is never kept for a shallower use (#682 r3, the hardening review))
    check("ref-nameref-deep-refused", refText(deep).endsWith("X End Y") && said(deep, /titles naming titles past 64 deep/) === 1 && refText(within).endsWith("X End Y") && !within.problems.length,
      [refText(deep).slice(-12), deep.problems.map((p) => p.name), refText(within).slice(-12), within.problems]);
    // (the hardening review, #682 r3: a title worked out where the depth cut met it is kept only for that depth: the first heading's
    //  chain reaches x with one level left and cuts x's own \nameref{y} (??); x named directly afterwards is only two
    //  titles deep, so it is x's whole title, "End", as TeX gives it (with the cut kept for every depth: "P ?? Q");
    //  the other order too)
    const chain = (first) => { let b = ""; for (let k = 0; k < 64; k++) b += "\\section{\\nameref{" + (k < 63 ? "c" + (k + 1) : "x") + "}}\\label{c" + k + "}";
      b += "\\section{\\nameref{y}}\\label{x}\\section{End}\\label{y}"; const deepRef = "D \\nameref{c0} E", direct = "P \\nameref{x} Q"; return b + (first === "deep" ? deepRef + " " + direct : direct + " " + deepRef); };
    const dFirst = refText(refDoc("", chain("deep"))), sFirst = refText(refDoc("", chain("direct")));
    check("ref-nameref-depth-cut-not-kept", /D End E P End Q$/.test(dFirst) && /P End Q D End E$/.test(sFirst), [dFirst.slice(-24), sFirst.slice(-24)]);
    // (the hardening review R29, #682 r4: a hit on a title kept for its depth is depth-bound for the title that used it too. p0,
    //  the first heading, reaches x with one level left, its \nameref{y} cut, x kept for that depth; the q chain's
    //  heading, next, reaches x through b at that same depth and hits it, so b's title is kept for that depth only, not
    //  as b's whole title; b named directly is "End" (b kept as clean: "Q ?? R"). The lengths are exact: p0..p63 to x,
    //  q0..q62 to b, so both chains meet x with one level left)
    const r29 = (() => { const p = (k) => "\\section{\\nameref{" + (k < 63 ? "p" + (k + 1) : "x") + "}}\\label{p" + k + "}"; let b = p(0);
      for (let k = 0; k < 63; k++) b += "\\section{\\nameref{" + (k < 62 ? "q" + (k + 1) : "b") + "}}\\label{q" + k + "}";
      for (let k = 1; k < 64; k++) b += p(k);
      return refDoc("", b + "\\section{\\nameref{y}}\\label{x}\\section{End}\\label{y}\\section{\\nameref{x}}\\label{b}Q \\nameref{b} R"); })();
    check("ref-nameref-depth-hit-taints-caller", refText(r29).endsWith("Q End R") && said(r29, /titles naming titles past 64 deep/) === 1, [refText(r29).slice(-12), r29.problems.map((p) => p.name)]);
    const many = refDoc("", "\\section{" + "W ".repeat(3000) + "}\\label{w}" + "\\nameref{w} ".repeat(400)), manyH = many.chunks.join("");
    // (a literal title past NAME_MAX, no reference in it: shown cut, as said (the correctness review, #682 r3))
    const lit = refDoc("", "\\section{" + "L".repeat(6000) + "}\\label{l}X \\nameref{l} Y"), litA = (lit.chunks.join("").match(/<a class="ref"[^>]*>([^<]*)<\/a>/) || [])[1] ?? "";
    check("ref-nameref-literal-cut-shown", litA.length === NAME_MAX + 1 && litA.endsWith("\u2026") && said(lit, /a title past 4096 characters, cut/) === 1, { len: litA.length, problems: lit.problems.map((p) => p.name) });
    check("ref-nameref-total-bounded", manyH.length < NAME_TOTAL + 64 * 1024 && said(many, /past 1048576 characters of titles in all/) === 1, { len: manyH.length, problems: many.problems.map((p) => p.name) });
  }
  // (a title naming another that has markup: the outer one's text is the inner's text, its markup stripped, never its
  //  HTML escaped as text (the test review #682 R13))
  { const h = refDoc("", "\\section{An \\emph{Em} title}\\label{a}\\section{Cf.\\ \\nameref{a}}\\label{b}Z \\nameref{b} Q").chunks.join("");
    check("ref-nameref-nested-markup-stripped", /Z <a class="ref" href="#[^"]+">Cf\. An Em title<\/a> Q/.test(h) && !/&lt;span/.test(h), h.match(/Z .{0,120}/)); }
  // (and a title with no references in it keeps its markup in \nameref's link, as hyperref keeps it: \emph's italic)
  { const h = refDoc("", "\\section{An \\emph{Em} title}\\label{e}X \\nameref{e} Y").chunks.join("");
    check("ref-nameref-keeps-markup", /<a class="ref" href="#[^"]+">An <span class="it">Em<\/span> title<\/a>/.test(h), h.match(/X .{0,120}/)); }
  // (the correctness review REF682-HTML-1: a theorem's name is the document's own text, escaped wherever \cref and \Cref name it, singular
  //  and plural; and a plain one named as TeX names it ("lemma 1", "Lemma 1", "lemmas 1 and 2", "Lemmas 1 and 2"))
  const evil = refDoc("\\newtheorem{evil}{<img src=x onerror=alert(1)>}", "\\begin{evil}\\label{x}A\\end{evil}\\begin{evil}\\label{y}B\\end{evil}P \\cref{x} Q \\Cref{x} R \\cref{x,y} S \\Cref{x,y}").chunks.join("");
  const lem = refText(refDoc("\\newtheorem{lemma}{Lemma}", "\\begin{lemma}\\label{l}A\\end{lemma}\\begin{lemma}\\label{m}B\\end{lemma}P \\cref{l} Q \\Cref{l} R \\cref{l,m} S \\Cref{l,m}"));
  check("ref-cref-theorem-name-escaped", !/<img/i.test(evil) && (evil.match(/&lt;img src=x onerror=alert\(1\)&gt;/g) || []).length >= 4, (evil.match(/&lt;img[^&]*/g) || []).length);
  check("ref-cref-theorem-name-plain", lem.endsWith("P lemma 1 Q Lemma 1 R lemmas 1 and 2 S Lemmas 1 and 2"), lem);
}

// ---- render.mjs: an unclosed formula ends at a blank line (KaTeX stubbed: each formula drawn as its source)
{
  setKatex((src, o) => '<span class="K' + (o.displayMode ? "D" : "I") + '">' + src.replace(/[&<>]/g, "") + "</span>");
  const html = (body) => new Engine().update("\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("");
  const count = (h, s) => h.split(s).length - 1;
  const cases = [
    ["math-dd-open", "$$x^\n\nAfter text here.\n\n$$y$$", (h) => count(h, "$$ not closed") === 1 && h.includes("After text here.") && count(h, 'class="KD"') === 2 && h.includes('<span class="KD">y</span>')],
    ["math-d-open", "A $x+\n\nNext para $z$.", (h) => count(h, "$ not closed") === 1 && h.includes("Next para") && h.includes('<span class="KI">z</span>')],
    ["math-bracket-open", "\\[ a\n\nB text", (h) => count(h, "\\[ not closed") === 1 && h.includes("B text")],
    ["math-paren-open", "\\( a\n\nC text", (h) => count(h, "\\( not closed") === 1 && h.includes("C text")],
    ["math-explicit-par", "A $a \\par Text after.", (h) => count(h, "$ not closed") === 1 && h.includes("Text after.") && h.includes('<span class="KI">a </span>')],
    ["math-group-end", "{$a} after group", (h) => count(h, "$ not closed") === 1 && h.includes("after group") && h.includes('<span class="KI">a</span>')],
    ["math-list-item", "\\begin{itemize}\\item $a\n\n\\item b text\\end{itemize}", (h) => count(h, "$ not closed") === 1 && h.includes("b text") && count(h, "<li") === 2],
    ["math-grouped-closed", "{$a$} and {$$b$$}", (h) => !h.includes("mathopen") && count(h, 'class="KI"') === 1 && count(h, 'class="KD"') === 1],
    ["math-closed-unchanged", "$a$ and $$b$$ and \\[c\\] \\(d\\) and $$\ne\n$$", (h) => !h.includes("mathopen") && count(h, 'class="KI"') === 2 && count(h, 'class="KD"') === 3],
    // (Codex W05: a page break, as TeX's: \newpage, \clearpage, \cleardoublepage, \pagebreak (and [4]) each end the page
    //  there, the paragraph too; \pagebreak[n] below 4 is a hint: nothing, its [n] not shown as text; \nopagebreak nothing)
    ["newpage-breaks", "One.\\newpage Two.\n\n\\clearpage Three.\\cleardoublepage Four.\n\n\\pagebreak Five.\n\n\\pagebreak[4] Six.", (h) => count(h, NEWPAGE) === 5 && h.includes('One.</div>' + NEWPAGE + '<div class="p">Two.') && h.includes("Six.")],
    // (TeX: \pagebreak within a paragraph breaks the page after its line, the paragraph whole (TeX Live: "One.\pagebreak
    //  Two.\clearpage Three." is 2 pages, "One.Two." on the first: the space after a control word skipped))
    ["pagebreak-in-par", "One.\\pagebreak Two.\\clearpage Three.", (h) => count(h, NEWPAGE) === 1 && h.includes('One.Two.</div>' + NEWPAGE + '<div class="p">Three.')],
    // (no blank page: a break before anything, two in a row, or one after everything, is none, as in TeX)
    ["newpage-collapse", "\\newpage\\clearpage A.\\newpage\\newpage\n\n\\clearpage B.\\newpage", (h) => count(h, NEWPAGE) === 1 && h.includes('A.</div>' + NEWPAGE + '<div class="p">B.</div>') && !h.trimEnd().endsWith(NEWPAGE)],
    // (the test review's #816 pins, each page layout TeX Live 2025's (pdflatex): "One.\pagebreak Two." then "Three." is 2 pages,
    //  "One.Two." | "Three." (N5); "A." then a paragraph of a tie and \pagebreak, then "B.", is 2 pages, "A." | "B.": the
    //  paragraph left empty, its break kept (N6); \mbox{C\pagebreak D}: one page, no break (N9). \newpage in a box
    //  isn't pinned: TeX errs ("Missing } inserted") and then breaks, which this doesn't (a known gap, in #816's body))
    ["pagebreak-par-only", "One.\\pagebreak Two.\n\nThree.", (h) => count(h, NEWPAGE) === 1 && h.includes('One.Two.</div>' + NEWPAGE + '<div class="p">Three.')],
    ["pagebreak-empty-par", "A.\n\n~\\pagebreak\n\nB.", (h) => count(h, NEWPAGE) === 1 && h.includes('A.</div>' + NEWPAGE + '<div class="p">B.')],
    ["pagebreak-in-mbox", "Before.\n\n\\mbox{C\\pagebreak D}\n\nAfter.", (h) => count(h, "newpage") === 0 && /C\s*D/.test(h.replace(/<[^>]+>/g, ""))],
    ["newpage-said", "A.\\newpage B.", (h) => h.includes('<div class="newpage" role="separator" aria-label="Page break"></div>')],
    ["pagebreak-hint", "A.\\pagebreak[2] B.\\nopagebreak C.\\pagebreak[0]D.\n\n\\pagebreak[3]\n\nE.", (h) => count(h, "newpage") === 0 && !h.includes("[2]") && !h.includes("[0]") && !h.includes("[3]") && /A\.\s*B\.\s*C\.\s*D\.\s*E\./.test(h.replace(/<[^>]+>/g, ""))],
  ];
  for (const [name, body, ok] of cases) { const h = html(body); check(name, ok(h), h.slice(0, 600)); }
  // half-typed arguments (as TeX: a blank line ends a name, an optional [...] or a section title; the command is
  // dropped with a note, and everything after the blank line renders)
  const doc = (pre, body) => new Engine().update(pre + "\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("");
  const half = [
    ["half-begin", "\\begin{\n\nAfter text here.\n\n\\section{Later}\nMore.", (h) => h.includes("\\begin{ not finished") && h.includes("After text here.") && h.includes("Later") && h.includes("More.")],
    ["half-begin-partial", "\\begin{itemiz\n\\item gone\n\nAfter text.", (h) => h.includes("\\begin{itemiz") && h.includes("not finished") && h.includes("After text.") && !h.includes("<li")],
    ["half-section", "\\section{Half title\n\nBody text.", (h) => h.includes("\\section{Half title") && h.includes("not finished") && h.includes("Body text.") && !h.includes("<h2")],
    ["half-label", "Text \\label{sec\n\nNext para.", (h) => h.includes("\\label{sec") && h.includes("Next para.")],
    ["half-end", "\\begin{center}\nX\n\\end{cen\n\nAfter.", (h) => h.includes("\\end{cen") && h.includes("not finished") && h.includes("After.")],
    ["closed-env-unchanged", "\\begin{itemize}\n\\item one\n\\end{itemize}\nAfter.", (h) => !h.includes("not finished") && h.includes("one") && h.includes("After.") && count(h, "<li") === 1],
    ["open-env-still-shows", "\\begin{itemize}\n\\item one\n\nStill here.", (h) => !h.includes("not finished") && h.includes("one") && h.includes("Still here.")],
  ];
  for (const [name, body, ok] of half) { const h = doc("\\documentclass{article}\n", body); check(name, ok(h), h.slice(0, 600)); }
  { const h = doc("\\documentclass[a4paper\n\n", "Body survives."); check("half-documentclass-opt", h.includes("Body survives."), h.slice(0, 600)); }
  // short verbatim (#622): "|" made \verb by \MakeShortVerb or by the class (amsldoc's |\begin{aligned}| opened an
  // environment that took the rest of the document); \index reads "|" as makeindex's; plain "|" stays a character
  const V = (s) => '<code class="verb">' + s + "</code>";
  const shortv = [
    ["shortverb-class-amsldoc", "\\documentclass{amsldoc}\n", "using |\\!\\begin{aligned}| as before.\n\nAfter para.", (h) => h.includes(V("\\!\\begin{aligned}")) && h.includes("After para.")],
    ["shortverb-class-ltxdoc", "\\documentclass{ltxdoc}\n", "Text |x y| end.", (h) => h.includes(V("x y")) && h.includes("end.")],
    ["shortverb-class-l3doc-quote", "\\documentclass{l3doc}\n", 'A "\\cs_new:Npn" b.', (h) => h.includes(V("\\cs_new:Npn")) && h.includes("b.")],
    ["shortverb-make", "\\documentclass{article}\n\\usepackage{shortvrb}\\MakeShortVerb{\\|}\n", "A |\\begin{x}| b.\n\nNext.", (h) => h.includes(V("\\begin{x}")) && h.includes("Next.")],
    ["shortverb-make-bare-cs", "\\documentclass{article}\n\\MakeShortVerb\\+\n", "A +\\end{x}+ b.", (h) => h.includes(V("\\end{x}")) && h.includes("b.")],
    ["shortverb-define-fancyvrb", "\\documentclass{article}\n\\DefineShortVerb[commandchars=\\\\\\{\\}]{\\|}\n", "A |\\x| b.", (h) => h.includes(V("\\x")) && h.includes("b.")],
    ["shortverb-delete", "\\documentclass{article}\n\\MakeShortVerb{\\|}\n", "A |a| \\DeleteShortVerb{\\|}$|x|$ c.", (h) => h.includes(V("a")) && !h.includes(V("x")) && h.includes("c.")],
    ["shortverb-undefine", "\\documentclass{article}\n\\def\\p#1|{[#1]}\\DefineShortVerb{\\|}\n", "\\UndefineShortVerb{\\|}A|b| \\p cd|e.", (h) => !h.includes('class="verb"') && h.includes("A|b| [cd]e.")],
    ["shortverb-unterminated-line", "\\documentclass{ltxdoc}\n", "A |open to the line end\n\nNext para.", (h) => h === doc("\\documentclass{ltxdoc}\n", "A \\verb|open to the line end\n\nNext para.") && h.includes("Next para.")],
    ["shortverb-in-argument", "\\documentclass{ltxdoc}\n", "\\section{Use |\\foo|}\nText.", (h) => h.includes('class="verb"') && h.includes("\\foo") && h.includes("Text.")],
    ["shortverb-index-makeindex-bar", "\\documentclass{amsldoc}\n", "One.\\index{amsmath@\\texttt{amsmath} package|(}\n\nTwo |\\foo| x.", (h) => h.includes("One.") && h.includes(V("\\foo")) && h.includes("x.") && !h.includes("package|(")],
    ["shortverb-make-star", "\\documentclass{article}\n\\MakeShortVerb*{\\|}\n", "A |a b| c.", (h) => h.includes(V("a b")) && h.includes("c.") && !h.includes("*")],
    ["shortverb-make-twice-delete", "\\documentclass{article}\n\\MakeShortVerb{\\|}\\MakeShortVerb{\\|}\n", "A |a| \\DeleteShortVerb{\\|}b|c|d.", (h) => h.includes(V("a")) && !h.includes(V("c")) && h.includes("b|c|d.")],
    ["shortverb-arg-not-one-char", "\\documentclass{article}\n\\MakeShortVerb{\\foo}\n", "fine |text| here.", (h) => !h.includes('class="verb"') && h.includes("fine |text| here.")],
    ["shortverb-delete-restores-catcode", "\\documentclass{article}\n\\catcode`\\!=13 \\def!{BANG}\\DeleteShortVerb{\\!}\n", "x!y \\MakeShortVerb{\\!}\\DeleteShortVerb{\\!}\\MakeShortVerb{\\!}\\DeleteShortVerb{\\!}z!w", (h) => h.includes("xBANGy") && h.includes("zBANGw")],
    ["shortverb-remake-after-catcode", "\\documentclass{article}\n\\catcode`\\!=13 \\def!{BANG}\n", "\\MakeShortVerb{\\!}\\DeleteShortVerb{\\!}\\catcode`\\!=12 \\MakeShortVerb{\\!}\\DeleteShortVerb{\\!}a!b.", (h) => h.includes("a!b.") && !h.includes("BANG")],
    ["shortverb-macro-body", "\\documentclass{ltxdoc}\n", "\\newcommand{\\x}{A |q r| B}\\x.", (h) => h.includes(V("q r")) && h.includes("B.")],
    ["shortverb-macro-body-par", "\\documentclass{ltxdoc}\n", "\\long\\def\\y{|q\\par Z}\\y", (h) => h.includes(V("q")) && h.includes("Z") && !h.includes(V("q Z")) && !h.includes(V("q\\par Z"))],
    ["atbegindocument-deferred", "\\documentclass{article}\n\\usepackage{doc}\\AtBeginDocument{\\MakeShortVerb{\\|}}\\def\\q{a|b}\n", "\\q{} |x| y.", (h) => h.includes("a|b") && h.includes(V("x")) && h.includes("y.")],
    ["atbegindocument-in-order", "\\documentclass{article}\n\\AtBeginDocument{Hook1 }\\AtBeginDocument{Hook2 }\n", "Body.", (h) => /Hook1 Hook2 Body\./.test(h)],
    ["atbegindocument-in-document", "\\documentclass{article}\n", "Before \\AtBeginDocument{Now }after.", (h) => h.includes("Before Now after.")],
    ["atbegindocument-global-brace", "\\documentclass{article}\n{\\AtBeginDocument{Hook }}\n", "Body.", (h) => h.includes("Hook Body.")],
    ["atbegindocument-global-begingroup", "\\documentclass{article}\n\\begingroup\\AtBeginDocument{Hook }\\endgroup\n", "Body.", (h) => h.includes("Hook Body.")],
    ["atbegindocument-grouped-then-ungrouped", "\\documentclass{article}\n{\\AtBeginDocument{Hook1 }}\\AtBeginDocument{Hook2 }\n", "Body.", (h) => h.includes("Hook1 Hook2 Body.")],
    ["shortverb-make-global", "\\documentclass{article}\n{\\MakeShortVerb{\\|}}\n", "A |\\x| b.", (h) => h.includes(V("\\x")) && h.includes("b.")],
    ["shortverb-delete-global", "\\documentclass{article}\n\\def\\p#1|{[#1]}\\MakeShortVerb{\\|}\n", "{\\DeleteShortVerb{\\|}}A|b| \\p cd|e.", (h) => !h.includes('class="verb"') && h.includes("A|b| [cd]e.")],
    ["shortverb-none-plain-bar", "\\documentclass{article}\n", "Plain $|x|$ and a|b.", (h) => !h.includes('class="verb"') && h.includes("a|b.")],
  ];
  for (const [name, pre, body, ok] of shortv) { const h = doc(pre, body); check(name, ok(h), h.slice(0, 600)); }
  // \AtBeginDocument's hook is one token list (#631 LATEX631-HOOK-1): bounded as one, a refusal keeping the hook before;
  // each append's copy charged as work
  {
    const hookRun = (hooks, limits) => coldRun(new Map([["main.tex", "\\documentclass{article}\n" + hooks.map((x) => "\\AtBeginDocument{" + x + "}").join("") + "\n\\begin{document}\nBody.\n\\end{document}\n"]]), "main.tex", { Tmin: 100, limits });
    const hookLen = (r) => r.m.getS("m:sb@bdhook")?.body.length;
    const at = hookRun(["abcd", "efgh"], { tokenList: 8 }), over = hookRun(["abcd", "efghi"], { tokenList: 8 });
    check("atbegindocument-hook-at-bound", at.outcome === "ok" && hookLen(at) === 8, { outcome: at.outcome, len: hookLen(at) });
    check("atbegindocument-hook-one-over", over.outcome === "E-BOUND-TOKENS" && hookLen(over) === 4, { outcome: over.outcome, len: hookLen(over) });
    const many = Array.from({ length: 300 }, () => "x"), one = hookRun([many.join("")]), each = hookRun(many);
    const extra = each.counters.work - one.counters.work;   // (the 300 copies: 1 + 2 + ... + 300, less the one of 300)
    check("atbegindocument-hook-copies-charged", one.outcome === "ok" && each.outcome === "ok" && extra >= 300 * 301 / 2 - 300, { extra });
    // (memory: checked before the store, setS's 64 bytes included, so a refusal keeps the hook before; each
    //  document ends with its last append, so its run's total is exactly what that append needs)
    const bare = (hooks, limits) => coldRun(new Map([["main.tex", hooks.map((x) => "\\AtBeginDocument{" + x + "}").join("")]]), "main.tex", { Tmin: 100, limits });
    const memAll = bare(["abcd", "efgh"]).counters.memBytes, memOk = bare(["abcd", "efgh"], { memBytes: memAll }), memShort = bare(["abcd", "efgh"], { memBytes: memAll - 1 });
    check("atbegindocument-hook-memory-exact", memOk.outcome === "ok" && hookLen(memOk) === 8, { outcome: memOk.outcome, len: hookLen(memOk) });
    check("atbegindocument-hook-memory-one-short", memShort.outcome === "E-BOUND-MEMORY" && hookLen(memShort) === 4, { outcome: memShort.outcome, len: hookLen(memShort) });
    const capped = hookRun(many, { safetyWork: one.counters.work + 1000 });
    check("atbegindocument-hook-work-budget", capped.outcome === "E-BOUND-SAFETY" && hookRun([many.join("")], { safetyWork: one.counters.work + 1000 }).outcome === "ok", { outcome: capped.outcome });
  }
  // \long commands keep paragraphs (the kernel's \@footnotetext, \@caption, \thanks are \long); a short one with a
  // literal \par is a runaway, as in TeX; a short command that runs away is dropped before any effect
  const longs = [
    ["long-footnote-two-paragraphs", "Text\\footnote{First fn para.\n\nSecond fn para.} after.", (h) => !h.includes("not finished") && h.includes("First fn para.") && h.includes("Second fn para.") && h.includes("after.")],
    ["long-footnote-literal-par", "Text\\footnote{Alpha \\par Beta} after.", (h) => !h.includes("not finished") && h.includes("Beta") && h.includes("after.")],
    ["long-caption-two-paragraphs", "\\begin{figure}\\caption{Cap one.\n\nCap two.}\\end{figure}\nAfter.", (h) => !h.includes("not finished") && h.includes("Cap two.") && h.includes("After.")],
    ["long-thanks-two-paragraphs", "Text\\thanks{Th one.\n\nTh two.} After.", (h) => !h.includes("not finished") && h.includes("After.")],
    ["short-section-literal-par", "\\section{A \\par B}\nAfter.", (h) => h.includes("\\section{A") && h.includes("not finished") && h.includes("After.")],
    // (a counter of the test's own, read with \number: the renderer keeps its own section numbers, and \arabic and \the aren't
    // shown by this prototype; the two closed controls show the reading works)
    ["counter-stepcounter-control", "\\stepcounter{foo}Value: \\number\\csname c@foo\\endcsname.", (h) => !h.includes("not finished") && h.includes("Value: 1.")],
    ["counter-stepcounter-no-effect", "\\stepcounter{foo\n\nValue: \\number\\csname c@foo\\endcsname.", (h) => h.includes("\\stepcounter{foo not finished") && h.includes("Value: 0.")],
    ["counter-setcounter-control", "\\setcounter{foo}{5}Value: \\number\\csname c@foo\\endcsname.", (h) => !h.includes("not finished") && h.includes("Value: 5.")],
    ["counter-setcounter-multiarg-no-effect", "\\setcounter{foo\n\n{5}Value: \\number\\csname c@foo\\endcsname.", (h) => h.includes("\\setcounter{foo not finished") && h.includes("Value: 0.")],
    ["opt-newcounter-runaway", "\\newcounter{bar}[sec\n\nAfter opt.", (h) => h.includes("\\newcounter[sec") && h.includes("not finished") && h.includes("After opt.")],
    // (per argument, as the kernel reads them: a footnote's [n] is short, its text long; a \newenvironment's name, [n]
    // and [default] short, its bodies long; a \newcommand's name and [n] short, its [default] and body long)
    ["opt-footnote-runaway", "Before.\\footnote[1\n\nAfter words.\n\\section{Later}\nEnd text. Fn: \\number\\csname c@footnote\\endcsname.", (h) => h.includes("\\footnote[1 not finished") && h.includes("After words.") && h.includes("Later") && h.includes("Fn: 0.")],
    ["footnote-counter-control", "Before.\\footnote{Note.} Fn: \\number\\csname c@footnote\\endcsname.", (h) => !h.includes("not finished") && h.includes("Fn: 1.")],
    ["newenv-name-runaway", "\\newenvironment{boxy\n\nAfter env.", (h) => h.includes("\\newenvironment{boxy not finished") && h.includes("After env.")],
    ["newenv-default-runaway", "\\newenvironment{boxy}[1][x\n\nAfter env.", (h) => h.includes("\\newenvironment[x not finished") && h.includes("After env.")],
    ["newenv-long-bodies", "\\newenvironment{boxy}{Begin one.\n\nBegin two.}{End mark.}\\begin{boxy}Inside.\\end{boxy} After env.", (h) => !h.includes("not finished") && h.includes("Begin two.") && h.includes("Inside.") && h.includes("End mark.") && h.includes("After env.")],
    ["newcmd-name-runaway", "\\newcommand{\\foo\n\nAfter cmd.", (h) => h.includes("\\newcommand{\\foo") && h.includes("not finished") && h.includes("After cmd.")],
    ["newcmd-count-runaway", "\\newcommand{\\foo}[1\n\nAfter cmd.", (h) => h.includes("\\newcommand[1 not finished") && h.includes("After cmd.")],
    ["newcmd-long-default", "\\newcommand{\\foo}[1][Def one.\n\nDef two.]{(#1)}\\foo After cmd.", (h) => !h.includes("not finished") && h.includes("Def two.") && h.includes("After cmd.")],
    ["caption-long-optional", "\\begin{figure}\\caption[Short one.\n\nShort two.]{Cap text.}\\end{figure}\nAfter.", (h) => !h.includes("not finished") && h.includes("Cap text.") && h.includes("After.")],
    ["opt-cite-runaway", "See \\cite[page\n\nNext para.", (h) => h.includes("\\cite[page") && h.includes("not finished") && h.includes("Next para.")],
  ];
  for (const [name, body, ok] of longs) { const h = doc("\\documentclass{article}\n\\newcounter{foo}\n", body); check(name, ok(h), h.slice(0, 700)); }
}

// ---- amsart's front matter and a bibliography with author-year labels (as an arXiv paper's): \title[short]{long} and
// \author[short]{long} show the long form only; the labels' column as wide as its widest label; a \cite note typeset
{
  setKatex((src) => '<span class="KI">' + src.replace(/[&<>]/g, "") + "</span>");
  const h = new Engine().update("\\documentclass{amsart}\n\\title[Short T]{Long title}\n\\author[N. K.]{Narasimha K}\n\\begin{document}\n\\maketitle\nSee \\cite[\\S B]{Nek12} and \\cite[p.~3, $x^2$]{BM03}.\n\\begin{thebibliography}{abcd999}\n\\bibitem[BM03]{BM03} Baba.\n\\bibitem[Nek12]{Nek12} Nekov.\n\\end{thebibliography}\n\\end{document}\n").chunks.join("");
  check("amsart-title-short-form", h.includes("Long title") && h.includes("Narasimha K") && !h.includes("Short T") && !h.includes("N. K.") && !h.includes('class="title">[') && !h.includes('class="auth">['), h.slice(0, 600));
  const pad = /<ol class="bib" style="padding-left:(\d+\.\d+)em">/.exec(h);
  check("bib-label-column-widest", pad && +pad[1] >= 3.5, /<ol class="bib"[^>]*>/.exec(h)?.[0]);
  const see = h.slice(h.indexOf("See"), h.indexOf("See") + 600);
  check("cite-note-typeset", see.includes("Nek12</a>, §B]") && see.includes('p.\u00a03, <span class="KI">x^2</span>]') && !see.includes("\\S"), see);
  // amsart's front matter (the arXiv paper's): every \author, an abstract written before \maketitle printed after the
  // title, no date unless one is given, each author's address and email at the end, in the source's order
  // (as pdflatex prints this document), and \subjclass and \keywords as the first page's notes after them, each closed by a period (TeX's text order:
  // the body, the addresses, then the page's foot)
  const fm = new Engine().update("\\documentclass{amsart}\n\\title{T}\n\\author[A. One]{Ann One}\n\\email{ann@x.org}\n\\address{Dept.~One}\n\\author{Bo Two}\n\\address{Dept.~Two}\n\\email{bo@y.org}\n\\keywords{forms, twists}\n\\subjclass[2010]{Primary 11F30}\n\\begin{document}\n\\begin{abstract}Abs text.\\end{abstract}\n\\maketitle\nBody.\n\\end{document}\n").chunks.join("");
  const tb = fm.slice(fm.indexOf('<div class="titleblock">'), fm.indexOf("Body."));
  const end = fm.slice(fm.indexOf('class="amsaddr"'));
  check("amsart-front-matter", (tb.match(/class="auth"/g) || []).length === 2 && tb.includes("Ann One") && tb.includes("Bo Two") && tb.indexOf("Abs text.") > tb.indexOf('class="title"')
    && (fm.match(/Abs text\./g) || []).length === 1 && !tb.includes("Mathematics Subject Classification") && end.includes("2010 Mathematics Subject Classification.</i> Primary 11F30.") && end.includes("Key words and phrases.</i> forms, twists.")
    && !tb.includes('class="date"') && fm.indexOf('class="amsaddr"') > fm.indexOf("Body.") && end.indexOf("ann@x.org") < end.indexOf("Dept.\u00a0One") && end.indexOf("Dept.\u00a0One") < end.indexOf("Dept.\u00a0Two") && end.indexOf("Dept.\u00a0Two") < end.indexOf("bo@y.org"), [tb.slice(0, 500), end.slice(0, 400)]);
  // (an \address or another author's data starts a paragraph, the rest a line; elsewhere these commands are unknown, as in LaTeX)
  {
    const g = new Engine().update("\\documentclass{amsart}\\title{T}\\author{A}\\address{A1}\\email{e1}\\address{A2}\\author{B}\\email{e2}\\begin{document}\\maketitle X\\end{document}").chunks.join("");
    const ps = g.slice(g.indexOf('class="amsaddr"')).split('<div class="p">').slice(1).map((x) => x.replace(/<br>/g, "|").replace(/<[^>]+>/g, ""));
    check("amsart-address-paragraphs", ps.join("/") === "A1|Email address: e1/A2/Email address: e2", ps);
    // (a \\ in one is a comma, the space before it gone, two are two; a \newline ends the line; amsart's \dedicatory prints no \thanks)
    const adr = (c, a) => /class="amsaddr"[^>]*><div class="p">([\s\S]*?)<\/div>/.exec(new Engine().update("\\documentclass{" + c + "}\\title{T}\\author{A}" + a + "\\begin{document}\\maketitle X\\end{document}").chunks.join(""))[1].replace(/<br>/g, "|").replace(/<[^>]+>/g, "").replace(/ ?\| ?/g, "|");
    const ad = ["\\address{P \\\\ Q}", "\\address{P~\\\\Q}", "\\address{P\\\\Q}", "\\email{P~ \\\\ Q}", "\\address{P \\\\ \\\\ Q}", "\\address{P \\newline Q}"].flatMap((a) => ["amsart", "amsbook"].map((c) => adr(c, a)));
    check("ams-address-commas", JSON.stringify(ad) === JSON.stringify(["P, Q", "P, Q", "P, Q", "Email address: P, Q", "P,, Q", "P|Q"].flatMap((x) => [x, x])), ad);
    const dth = ["amsart", "amsproc", "amsbook"].map((c) => new Engine().update("\\documentclass{" + c + "}\\title{T}\\author{A}\\dedicatory{Ded\\thanks{Note}}\\begin{document}\\maketitle X\\end{document}").chunks.join("").includes("Note"));
    check("ams-dedicatory-thanks", dth.join() === "false,false,true", dth);
    const bare = new Engine().update("\\documentclass{amsart}\\title{}\\address{Lab}\\begin{document}\\maketitle X\\end{document}").chunks.join("");
    check("amsart-address-alone-no-title", !bare.includes("titleblock") && bare.includes("Lab"), bare);
    // (the whole page's text as pdfLaTeX prints it (a class's small capitals apart), and the citations' order)
    const T1 = "\\title{Sky}\\author{Robin}";
    for (const [name, c, p, b, want, ck, pre = ""] of [
      ["titling-date", "amsart", "\\usepackage{titling}" + T1 + "\\date{May \\cite{a}}", "Body.", "Sky/May [?]/Body.", "a"],
      ["titling-title-only", "amsbook", "\\usepackage{titling}" + T1 + "\\date{May}\\keywords{K \\cite{k}}\\thanks{N \\cite{x}}\\dedicatory{D \\cite{b}}\\address{L}\\translator{J \\cite{e}}", "Body.", "Sky/May/Body.", ""],
      ["empty-title", "amsbook", "\\title{}\\address{Lab}\\dedicatory{Ded}\\translator{Kim}", "Body.", "Lab/Ded/Translated by: Kim/Body.", ""],
      ["empty-title-ded", "amsproc", "\\title{}\\dedicatory{Ded}", "Body.", "Ded/Body.", ""],
      ["empty-email", "amsart", T1 + "\\email[R \\cite{b}]{}\\curraddr[R \\cite{e}]{}", "Body.", "Sky/Robin/Body.", ""],
      ["named-empty-address", "amsart", T1 + "\\address[Robin \\cite{a}]{}\\address{Two}", "Body.", "Sky/Robin/Body./(Robin [?])/Two", "a"],
      ["translators", "amsart", T1 + "\\translator{Kim \\and Max}\\translator{Jo}", "Body.", "Sky/Robin/Body./Translated by Kim, Max, and Jo", ""],
      ["and", "amsbook", T1 + "\\dedicatory{John \\and Mary}\\address{East \\and West}", "Body.", "Sky/Robin/East and West/John and Mary/Body.", ""],
      ["translator-thanks", "amsbook", T1 + "\\translator{Kim\\thanks{Note}}", "Body.", "Sky/Robin/Translated by: Kim/Note./Body.", ""],
      ["notes-order", "amsbook", "\\title{Sky\\thanks{Tn}}\\author{Robin\\thanks{An}}\\address{Lab\\thanks{Ad}}\\translator{Kim\\thanks{Tr}}\\dedicatory{Ded\\thanks{Dn}}\\thanks{Loose}", "Body.", "Sky/Robin/Lab/Ded/Translated by: Kim/Loose./Tn./An./Ad./Dn./Tr./Body.", ""],
      ["address-star", "amsart", T1 + "\\address{Lab\\\\[3pt]Road}", "Body.", "Sky/Robin/Body./Lab, [3pt]Road", ""],
      ["email-nocite", "amsart", T1 + "\\email{\\nocite{a}}", "Body.", "Sky/Robin/Body./Email address:", "a"],
      ["translator-thanks-text", "amsart", T1 + "\\translator{Kim\\thanks{Note}}", "Body.", "Sky/Robin/Body./Translated by KimNote", ""],
      ["only-address", "amsbook", "\\title{}\\address{Lab \\cite{b}}", "Body \\cite{c}.", "Lab [?]/Body [?].", "b,c"],
      ["dedication-footnote-not-printed", "amsart", T1 + "\\dedicatory{Ded\\footnote{Note \\cite{b}}}", "Body\\footnote{Two}.", "Sky/Robin/Ded/Body1./1 Two", "b"],
      ["title-footnote", "amsbook", "\\title{Sky\\footnote{Note}}\\author{Robin}", "Body\\footnote{Two}.", "Sky1/Robin/1 Note/Body1./1 Two", ""],
      ["footnote-before", "amsbook", "", "Body.", "Front1./1 Pre/Sky2/Robin/2 Note/Body.", "", "Front\\footnote{Pre}.\\title{Sky\\footnote{Note}}\\author{Robin}"],
    ]) {
      const r = new Engine().update("\\documentclass{" + c + "}" + p + "\\begin{document}" + pre + "\\maketitle " + b + "\\end{document}", { cold: true });
      const t = r.chunks.join("").replace(/<\/(?:div|p)>/g, "/").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\[[^\]3]*\]/g, "[?]").replace(/\s+/g, " ").replace(/ ?\/[ /]*/g, "/").replace(/^\/|\/$/g, ""), k = (r.cites?.keys ?? []).join();
      check("ams-page-" + name, t === want && k === ck, [t, k]);
    }
    const u = new Engine().update("\\documentclass{article}\\begin{document}\\dedicatory{D} \\translator{K}\\end{document}");
    check("ams-commands-elsewhere", ["dedicatory", "translator"].every((n) => u.problems.some((x) => x.kind === "command" && x.name === n)), u.problems);
  }
  // (the classes' title notes, headings and matter, as pdflatex prints them (each expected text is pdftotext's of the
  //  same document, run twice, compared without spaces or case; amsart sets its title in capitals; a page number TeX
  //  prints is left out): \thanks's notes after the body with the first page's footnotes, marked by the footnote symbols;
  //  amsart's date, subject classes, key words and \thanks as unmarked notes; amsart's authors joined with "and"; its
  //  numbered headings closed by periods, run in below \section, "Appendix" before an appendix section's letter; book's
  //  \frontmatter and \backmatter chapters unnumbered. Each failed before: the notes sat in the title block, every mark
  //  was *, the date sat under the authors, the authors ran together, the periods and "Appendix" were missing, and the
  //  front matter's chapter took number 1)
  {
    const compact = (h) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, "").toLowerCase();
    const D = (cls, pre, body) => "\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\\pagestyle{empty}\n" + body + "\n\\end{document}\n";
    for (const [name, doc, tex] of [
      ["classes-thanks-after-body", D("article", "\\title{Rain}\\author{Robin\\thanks{With help.}}\\date{}", "\\maketitle\\thispagestyle{empty} Body."), "Rain Robin\u2217 Body. \u2217With help."],
      ["classes-thanks-symbols", D("article", "\\title{Clouds\\thanks{Sky.}}\\author{Robin\\thanks{Rain.} \\and Lee\\thanks{Snow.}}\\date{}", "\\maketitle\\thispagestyle{empty}Body.\\footnote{Fn.}"), "Clouds\u2217 Robin\u2020 Lee\u2021 Body.1 \u2217 Sky. \u2020 Rain. \u2021 Snow. 1 Fn."],
      ["classes-amsart-date-note", D("amsart", "\\title{Rain}\\author{Robin}\\date{May}", "\\begin{abstract}A summary.\\end{abstract}\\maketitle\\thispagestyle{empty} Body."), "RAIN ROBIN Abstract. A summary. Body. Date: May."],
      ["classes-amsart-notes-order", D("amsart", "\\title{Rain}\\author{Robin}\\thanks{With help.}\\thanks{Second.}\\date{May}\\keywords{clouds}\\subjclass[2010]{00A00}", "\\begin{abstract}A summary.\\end{abstract}\\maketitle\\thispagestyle{empty} Body.\\footnote{A note.}"), "RAIN ROBIN Abstract. A summary. Body.1 Date: May. 2010 Mathematics Subject Classification. 00A00. Key words and phrases. clouds. With help. Second. 1 A note."],
      ["classes-ams-art", D("amsart", "\\title{Sky}\\author{Robin}\\address[A. One]{Dept. One\\\\Town}\\email[Ann]{ann}\\address{Dept. Two}\\curraddr[Ann]{Home}\\urladdr[U]{web}\\author{Lee}\\email{lee}\\curraddr{}\\address{Sea}\\dedicatory{Old}\\dedicatory{To rain}\\translator{Kim}\\translator{Max}\\keywords{kw}", "\\maketitle\\thispagestyle{empty}Text."), "SKY ROBIN AND LEE To rain Text. Translated by KIM and MAX (A. One) Dept. One, Town Email address, Ann: ann Dept. Two Current address, Ann: Home URL, U: web Email address: lee Sea Key words and phrases. kw."],
      ["classes-ams-proc", D("amsproc", "\\title{Sky}\\author{Robin}\\dedicatory{To rain}\\address{Sea}\\translator{Kim}\\date{May}", "\\maketitle\\thispagestyle{empty}Text."), "Sky Robin To rain Text. Translated by KIM Sea"],
      ["classes-ams-book", D("amsbook", "\\title{Sky}\\author{Robin}\\address[A. One]{Dept. One\\\\Town}\\email[Ann]{ann}\\address{Dept. Two}\\curraddr[Ann]{Home}\\urladdr[U]{web}\\author{Lee}\\email{lee}\\curraddr{}\\address{Sea}\\dedicatory{To rain\\thanks{Ded}}\\translator{Kim}\\translator{Max}\\translator{Ed}\\keywords{kw}\\thanks{Thx}", "\\maketitle Text."), "Sky Robin Lee (A. One) Dept. One, Town Email address, Ann: ann Dept. Two Current address, Ann: Home URL, U: web Email address: lee Sea To rain Key words and phrases. kw Translated by: KIM, MAX, and ED Thx. Ded. Text."],
      ["classes-ams-late", D("amsart", "\\title{Sky}\\author{Robin}", "\\maketitle\\thispagestyle{empty}One \\dedicatory{two} \\address{three} \\curraddr{four} \\email{five}\\urladdr{web}\\translator{Kim} six."), "SKY ROBIN One two three four five six. Translated by KIM URL: web"],
      ["classes-ams-book-late", D("amsbook", "\\title{Sky}\\author{Robin}\\translator{Max}\\address{Sea}", "\\maketitle One \\dedicatory{two} \\address{three}\\urladdr{web}\\translator{Kim} six."), "Sky Robin Sea Translated by: MAX One two three six."],
      ["classes-ams-book-untitled", D("amsbook", "\\title{Sky}\\author{Robin}\\address{Sea}\\dedicatory{To rain}\\translator{Kim}", "\\thispagestyle{empty}Text."), "Text."],
      ["classes-ams-book-titling", D("amsbook", "\\usepackage{titling}\\title{Sky}\\author{Robin}\\address{Sea}\\dedicatory{To rain}\\translator{Kim}", "\\maketitle\\thispagestyle{empty}Text."), "Sky Text."],
      ["classes-ams-art-untitled", D("amsart", "\\title{Sky}\\address{Sea}\\dedicatory{To rain}\\translator{Kim}", "\\thispagestyle{empty}Text."), "Text. Translated by KIM Sea"],
      ["classes-amsart-two-authors", D("amsart", "\\title{Sky}\\author{Robin}\\author{Lee}", "\\maketitle\\thispagestyle{empty}Text."), "SKY ROBIN AND LEE Text."],
      ["classes-amsart-three-authors", D("amsart", "\\title{Sky}\\author{Robin}\\author{Lee}\\author{Kim}", "\\maketitle\\thispagestyle{empty}Text."), "SKY ROBIN, LEE, AND KIM Text."],
      ["classes-amsart-headings", D("amsart", "", "\\thispagestyle{empty}\\section{Results}\\subsection{First case}Text.\\subsubsection{Deeper}More.\\subsection*{Star}S.\\section*{Starred}T.\\paragraph{Para}P.\\appendix\\section{First}\\subsection{Sub}X.\\label{b}See \\ref{b}."), "1. Results 1.1. First case. Text. 1.1.1. Deeper. More. Star. S. Starred T. Para. P. Appendix A. First A.1. Sub. X.See A.1."],
      ["classes-book-matter", D("book", "", "\\frontmatter\\chapter{Preface}\\section{Why}\\thispagestyle{empty}\\mainmatter\\chapter{Story}\\section{Start}\\thispagestyle{empty}\\backmatter\\chapter{Notes}\\section{More}\\thispagestyle{empty}"), "Preface 0.1 Why Chapter 1 Story 1.1 Start Notes 1.2 More"],
      ["classes-amsart-notes-before-newpage", D("amsart", "\\title{Rain}\\author{Robin}\\thanks{With help.}", "\\maketitle\\thispagestyle{empty}\\newpage Body."), "RAIN ROBIN With help. Body."],
      ["classes-book-matter-toc", D("book", "", "\\tableofcontents\n\\frontmatter\\chapter{Preface}\\mainmatter\\chapter{Story}\\appendix\\chapter{Extra}\\backmatter\\chapter{Notes}"), "Contents Preface 1 Story A Extra Notes Preface Chapter 1 Story Appendix A Extra Notes"],
    ]) {
      const got = compact(new Engine().update(doc, { cold: true }).chunks.join(""));
      check(name, got === compact(tex), [got, compact(tex)]);
    }
    // (round 1 of the review: each input pdflatex's text, as above. Book's matter under \thechapter and \ref too; the
    //  title on a page of its own (book, report, article's titlepage option) numbering its notes, which come before the
    //  body; notitlepage keeping the symbols; a page break ending the title's page (its notes) and the footnotes'; the
    //  marks in \maketitle's order, a replaced author's notes gone; amsart's and amsproc's notes closed by a period unless
    //  punctuated, amsbook's as written, amsart's \and joined, amsproc without the date; headings' punctuation kept, no
    //  period for an empty title)
    for (const [name, doc, tex] of [
      ["classes-r1-matter-counters", D("book", "", "\\frontmatter\\chapter{Preface}\\mainmatter\\chapter{Story}\\label{x}See \\ref{x} and \\thechapter."), "Preface Chapter 1 Story See 1 and 1."],
      ["classes-r1-titlepage-book", D("book", "\\title{Rain}\\author{Robin\\thanks{Writer}}\\date{}", "\\maketitle\\thispagestyle{empty} Body."), "Rain Robin1 1 Writer Body."],
      ["classes-r1-titlepage-report", D("report", "\\title{Rain}\\author{Robin\\thanks{Writer}}\\date{}", "\\maketitle\\thispagestyle{empty} Body."), "Rain Robin1 1 Writer Body."],
      ["classes-r1-titlepage-option", D("article", "\\title{Rain}\\author{Robin\\thanks{Writer}}\\date{}", "\\maketitle\\thispagestyle{empty} Body.").replace("{article}", "[titlepage]{article}"), "Rain Robin1 1 Writer Body."],
      ["classes-r1-notitlepage", D("report", "\\title{Rain}\\author{Robin\\thanks{Writer}}\\date{}", "\\maketitle\\thispagestyle{empty} Body.").replace("{report}", "[notitlepage]{report}"), "Rain Robin∗ Body. ∗ Writer"],
      ["classes-r1-pagebreak-notes", D("article", "\\title{Rain}\\author{Robin\\thanks{Writer}}\\date{}", "\\maketitle\\thispagestyle{empty} Body.\\par\\pagebreak Next."), "Rain Robin∗ Body. ∗ Writer Next."],
      ["classes-r1-marks-field-order", D("article", "\\author{Robin\\thanks{Writer}}\\title{Rain\\thanks{Title}}\\date{}", "\\maketitle\\thispagestyle{empty} Body."), "Rain∗ Robin† Body. ∗ Title † Writer"],
      ["classes-r1-replaced-author", D("article", "\\title{Rain}\\author{Robin\\thanks{Writer}}\\author{Lee\\thanks{Other}}\\date{}", "\\maketitle\\thispagestyle{empty} Body."), "Rain Lee∗ Body. ∗ Other"],
      ["classes-r1-amsart-thanks-period", D("amsart", "\\title{T}\\author{Ann}\\thanks{Help}", "\\maketitle\\thispagestyle{empty} Body."), "T ANN Body. Help."],
      ["classes-r1-amsart-and-punct", D("amsart", "\\title{T}\\author{Ann \\and Lee \\and Kim}\\thanks{Help}\\date{May:}\\keywords{Data;}", "\\maketitle\\thispagestyle{empty} Body."), "T ANN, LEE, AND KIM Body. Date: May: Key words and phrases. Data; Help."],
      ["classes-r1-amsproc", D("amsproc", "\\title{T}\\author{Ann}\\author{Lee}\\author{Kim}\\thanks{Help}\\date{May}\\keywords{clouds}", "\\maketitle\\thispagestyle{empty} Body."), "T Ann, Lee, and Kim Body. Key words and phrases. clouds. Help."],
      ["classes-r1-amsbook-title", D("amsbook", "\\title{T}\\author{Ann}\\author{Lee}\\keywords{clouds}\\thanks{Help.}\\date{May}", "\\maketitle\\thispagestyle{empty} Body."), "T Ann Lee Key words and phrases. clouds Help. Body."],
      ["classes-r1-heading-punct", D("amsart", "", "\\section{One}\\subsection{Next,}A.\\subsection{}B.\\subsection{Why?}C."), "1. One 1.1. Next, A. 1.2. B. 1.3. Why? C."],
      ["classes-r1-footnote-before-address", D("amsart", "\\title{T}\\author{A}\\address{North}", "\\maketitle\\thispagestyle{empty} First.\\footnote{Note.}\\newpage Next."), "T A First.1 1 Note. Next. North"],
      ["classes-r1-footnote-before-newpage", D("article", "", "First.\\footnote{Fn.}\\newpage Second."), "First.1 1 Fn. Second."],
      ["classes-r1-amsart-date-pagebreak", D("amsart", "\\title{T}\\author{A}\\date{May}", "\\maketitle\\thispagestyle{empty} First.\\par\\pagebreak Second."), "T A First. Date: May. Second."],
    ]) {
      const got = compact(new Engine().update(doc, { cold: true }).chunks.join(""));
      check(name, got === compact(tex), [got, compact(tex)]);
    }
    // (round 2: a document's own \frontmatter outside book stays its own; a footnote before a held page break and a
    //  chapter set once; a page break inside a list ends its page too; amsbook's \thanks closed by periods)
    for (const [name, doc, tex] of [
      ["classes-r2-own-frontmatter", "\\documentclass{article}\\title{Guide}\\author{Ann}\\date{}\\newcommand{\\frontmatter}{\\maketitle}\\begin{document}\\frontmatter Body.\\end{document}", "Guide Ann Body."],
      ["classes-r2-footnote-once", "\\documentclass{report}\\begin{document}First.\\footnote{Note.}\\pagebreak\\chapter{Next}Second.\\end{document}", "First.1 1 Note. Chapter 1 Next Second."],
      ["classes-r2-break-in-list", "\\documentclass{article}\\title{Rain}\\author{Robin\\thanks{Writer}}\\date{}\\begin{document}\\maketitle\\begin{enumerate}\\item First.\\newpage\\item Second.\\end{enumerate}\\end{document}", "Rain Robin∗ 1. First. ∗ Writer 2. Second."],
      ["classes-r2-amsbook-thanks", "\\documentclass{amsbook}\\title{T}\\author{Ann}\\thanks{Help}\\thanks{Thanks}\\date{May}\\keywords{Data}\\begin{document}\\maketitle Body.\\end{document}", "T Ann Key words and phrases. Data Help. Thanks. Body."],
    ]) {
      const h = new Engine().update(doc, { cold: true }).chunks.join(""), got = compact(h);
      check(name, got === compact(tex) && (h.match(/id="fn-1"/g) || []).length <= 1, [got, compact(tex)]);
    }
    // (\frontmatter outside the book classes: LaTeX has no such command there; the numbering stays the article's)
    const art = compact(new Engine().update(D("article", "", "\\frontmatter\\section{One}Text."), { cold: true }).chunks.join(""));
    check("classes-matter-only-in-book-classes", art === "1onetext.", art);
  }
  // (the numbers of the classes with chapters, each its own way, in and out of \frontmatter, \backmatter and \appendix:
  //  the last string is pdftotext's of pdflatex's output for the same document, every page \thispagestyle{empty} (report's part page, which
  //  prints its number all the same: left out). Compared
  //  without spaces, case, and a period or colon ending a word (amsbook's "Figure 1." is "Figure 1:" here). @E, @F and @T
  //  are an equation, a figure and a theorem. Each failed before: amsbook had no chapter numbers, and the others counted
  //  front and back matter chapters; a chapter didn't count again what is numbered within its sections); num-scrbook-chapterprefix didn't: it keeps the option's "Chapter")
  {
    const X = { "@E": "\\begin{equation}a\\end{equation}", "@F": "\\begin{figure}[h]F\\caption{Cap}\\end{figure}", "@T": "\\begin{thm}M\\end{thm}" };
    const flat = (h) => h.replace(/\\tag\{(.*?)\}/g, "($1)").replace(/<[^>]+>/g, " ").replace(/[.:](?=\s|$)/g, "").replace(/\s+/g, "").toLowerCase();
    for (const [name, cls, opt, pre, body, tex] of [
      ["num-amsbook-chapters", "amsbook", "reqno", "\\newtheorem{thm}{Theorem}[chapter]", "\\chapter{One}\\label{c}\\section{S}\\subsection{T}\\label{t}@E@F@T\\chapter{Two}@E@F@T\\section{S}\\ref{c} \\ref{t} \\thesection", "CHAPTER 1 One 1. S 1.1. T. a (1) F Figure 1. Cap Theorem 1.1. M CHAPTER 2 Two a (2) F Figure 1. Cap Theorem 2.1. M 1. S 1 1.1 1"],
      ["num-amsbook-appendix", "amsbook", "", "\\newtheorem{thm}{Theorem}[chapter]", "\\chapter{One}\\appendix\\chapter{Ap}\\label{a}\\section{S}\\label{b}@T\\ref{a} \\ref{b} \\thechapter", "CHAPTER 1 One APPENDIX A Ap 1. S Theorem A.1. M A1A"],
      ["num-amsbook-matter", "amsbook", "reqno", "", "\\frontmatter\\chapter{Pre}\\section{S}@E@F\\mainmatter\\chapter{One}\\section{S}\\label{s}@E@F\\backmatter\\chapter{Notes}\\section{S}@E@F\\chapter{More}\\ref{s} \\thechapter@E@F", "CHAPTER 1 Pre 1. S a (1) F Figure 1. Cap CHAPTER 2 One 1. S a (2) F Figure 1. Cap 3 Notes 1. S a (3) F Figure 1. Cap 4 More 14 a (4) F Figure 1. Cap"],
      ["num-memoir-matter", "memoir", "", "", "\\frontmatter\\chapter{Pre}\\section{S}@E@F\\mainmatter\\chapter{One}\\section{S}\\label{s}@E@F\\backmatter\\chapter{Notes}\\section{S}@E@F\\chapter{More}\\ref{s} \\thechapter@E@F", "Pre S a (1) F Figure 1: Cap Chapter 1 One 1.1 S a (1.1) F Figure 1.1: Cap Notes S a (1.2) F Figure 1: Cap More 1.1 1 a (1.3) F Figure 2: Cap"],
      ["num-scrbook-matter", "scrbook", "", "", "\\frontmatter\\chapter{Pre}\\section{S}@E@F\\mainmatter\\chapter{One}\\section{S}\\label{s}@E@F\\backmatter\\chapter{Notes}\\section{S}@E@F\\chapter{More}\\ref{s} \\thechapter@E@F", "Pre 1 S a (1) F Figure 1: Cap 1 One 1.1 S a (1.1) F Figure 1.1: Cap Notes 1 S a (1) F Figure 1: Cap More 1.1 1 a (1) F Figure 1: Cap"],
      ["num-book-before-chapter-1", "book", "", "", "@E@F\\frontmatter\\chapter{Pre}@E@F\\mainmatter\\chapter{One}@E@F", "a (1) F Figure 1: Cap Pre a (2) F Figure 2: Cap Chapter 1 One a (1.1) F Figure 1.1: Cap"],
      ["num-memoir-before-chapter-1", "memoir", "", "", "@E@F", "a (1) F Figure 0.1: Cap"],
      ["num-scrreprt-before-chapter-1", "scrreprt", "", "", "@E@F", "a (0.1) F Figure 1: Cap"],
      ["num-scrreprt-appendix", "scrreprt", "numbers=noenddot", "", "\\chapter{One}\\section{S}\\appendix\\chapter{Ap}\\section{S}@E@F", "1 One 1.1 S A Ap A.1 S a (A.1) F Figure A.1: Cap"],
      ["num-scrbook-chapterprefix", "scrbook", "chapterprefix,numbers=noenddot", "", "\\chapter{One}\\appendix\\chapter{Ap}", "Chapter 1 One Appendix A Ap"],
      ["num-scrreprt-appendixprefix", "scrreprt", "appendixprefix=true,numbers=noenddot", "", "\\chapter{One}\\appendix\\chapter{Ap}", "1 One Appendix A Ap"],
      ["num-scrbook-unnumbered-resets", "scrbook", "", "", "\\chapter{One}@E\\setcounter{secnumdepth}{-1}\\chapter{Two}@E", "1 One a (1.1) Two a (1.1)"],
      ["num-memoir-maxsecnumdepth", "memoir", "", "\\maxsecnumdepth{subsection}", "\\chapter{A}\\section{S}\\subsection{T}\\subsubsection{U}\\mainmatter\\chapter{A}\\section{S}\\subsection{T}\\subsubsection{U}", "Chapter 1 A 1.1 S 1.1.1 T U Chapter 2 A 2.1 S 2.1.1 T U"],
      ["num-memoir-setsecnumdepth", "memoir", "", "", "\\setsecnumdepth{subsection}\\chapter{A}\\section{S}\\subsection{T}\\subsubsection{U}\\mainmatter\\chapter{A}\\section{S}\\subsection{T}\\subsubsection{U}", "Chapter 1 A 1.1 S 1.1.1 T U Chapter 2 A 2.1 S T U"],
      ["num-memoir-front-setsecnumdepth", "memoir", "", "", "\\frontmatter\\setsecnumdepth{section}\\chapter{A}\\section{S}\\subsection{T}\\subsubsection{U}\\mainmatter\\chapter{A}\\section{S}\\subsection{T}\\subsubsection{U}", "A 0.1 S T U Chapter 1 A 1.1 S T U"],
      ["num-amsbook-numberwithin", "amsbook", "reqno", "\\numberwithin{equation}{chapter}\\numberwithin{figure}{section}", "\\chapter{A}@E@F\\chapter{B}\\section{S}@E@F\\section{T}@F", "CHAPTER 1 A a (1.1) F Figure 0.1. Cap CHAPTER 2 B 1. S a (2.1) F Figure 1.1. Cap 2. T F Figure 2.1. Cap"],
      ["num-article-numberwithin-subsection", "article", "", "\\usepackage{amsmath}\\numberwithin{equation}{subsection}\\newtheorem{thm}{Theorem}[subsection]", "\\section{A}\\subsection{B}@E@T\\section{D}@E@T", "1 A 1.1 B a (1.1.1) Theorem 1.1.1 M 2 D a (2.0.1) Theorem 2.0.1 M"],
      ["num-report-section-theorem", "report", "", "\\newtheorem{thm}{Theorem}[section]", "\\chapter{A}\\section{S}@T\\chapter{B}@T\\thesubsection", "Chapter 1 A 1.1 S Theorem 1.1.1 M Chapter 2 B Theorem 2.0.1 M 2.0.0"],
      ["num-amsbook-parts", "amsbook", "", "", "\\part{I}\\label{p}\\ref{p} \\thepart", "Part 1 I 11"],
      ["num-report-thepart", "report", "", "", "\\part{I}\\thepart", "Part I I I"],
      ["num-scrbook-title-notes", "scrbook", "", "\\title{Rain\\thanks{Sky.}}\\author{Robin}\\date{May}", "\\maketitle Body.", "Rain∗ Robin May ∗ Sky. Body."],
      ["num-scrreprt-title-notes", "scrreprt", "", "\\title{Rain\\thanks{Sky.}}\\author{Robin}\\date{May}", "\\maketitle Body.", "Rain∗ Robin May ∗ Sky. Body."],
      ["num-scrbook-titlepage-false", "scrbook", "titlepage=false", "\\title{Rain\\thanks{Sky.}}\\author{Robin}\\date{May}", "\\maketitle Body.", "Rain∗ Robin May Body. ∗ Sky."],
      ["num-scrartcl-titlepage", "scrartcl", "titlepage", "\\title{Rain\\thanks{Sky.}}\\author{Robin}\\date{May}", "\\maketitle Body.", "Rain∗ Robin May ∗ Sky. Body."],
      // (the review's: parts numbered 1 in some classes (beamer prints no heading for one and mnras "PART ONE": Part 1 here,
      //  \thepart and \ref as TeX's); a document's own \thesection kept; \newtheorem{thm}[equation], the equations' counter)
      ["num-thepart-beamer", "beamer", "", "", "\\part{P}\\begin{frame}Part \\thepart\\end{frame}", "Part 1 P Part 1"],
      ["num-thepart-mnras", "mnras", "", "", "\\part{P}\\label{p}\\thepart{} \\ref{p}", "Part 1 P 1 1"],
      ["num-scrbook-own-thesection", "scrbook", "", "\\renewcommand{\\thesection}{\\Roman{section}}", "\\frontmatter\\setcounter{section}{1}(\\thesection)\\mainmatter(\\thesection)", "(I)(I)"],
      ["num-scrreprt-komaoptions", "scrreprt", "numbers=noenddot", "\\KOMAoptions{chapterprefix=true}", "\\chapter{One}\\appendix\\chapter{Ap}", "Chapter 1 One Appendix A Ap"],
      ["num-footnote-numberwithin", "article", "", "\\usepackage{amsmath}\\numberwithin{footnote}{section}", "\\section{A}x\\footnote{N}\\section{B}y\\footnote{O\\label{f}}\\ref{f}", "1 A x1.1 2 B y2.1 2.1 1.1 N 2.1 O"],
      ["num-shared-equation", "amsart", "reqno", "\\numberwithin{equation}{section}\\newtheorem{thm}[equation]{Theorem}\\newtheorem{lem}[equation]{Lemma}", "\\section{A}\\begin{equation}a\\label{e}\\end{equation}\\begin{thm}M\\label{t}\\end{thm}\\begin{lem}L\\label{l}\\end{lem}@E\\section{B}\\begin{thm}M\\label{u}\\end{thm}@E\\ref{e} \\ref{t} \\ref{l} \\ref{u}", "1. A a (1.1) Theorem 1.2. M Lemma 1.3. L a (1.4) 2. B Theorem 2.1. M a (2.2) 1.1 1.2 1.3 2.1"],
      ["num-shared-equation-within-after", "amsart", "reqno", "\\newtheorem{thm}[equation]{Theorem}\\newtheorem{lem}[equation]{Lemma}\\numberwithin{equation}{section}", "\\section{A}\\begin{equation}a\\label{e}\\end{equation}\\begin{thm}M\\label{t}\\end{thm}\\begin{lem}L\\label{l}\\end{lem}@E\\section{B}\\begin{thm}M\\label{u}\\end{thm}@E\\ref{e} \\ref{t} \\ref{l} \\ref{u}", "1. A a (1.1) Theorem 1.2. M Lemma 1.3. L a (1.4) 2. B Theorem 2.1. M a (2.2) 1.1 1.2 1.3 2.1"],
      ["num-shared-equation-book", "book", "", "\\newtheorem{thm}[equation]{Theorem}\\newtheorem{lem}[equation]{Lemma}", "\\chapter{C}\\section{A}\\begin{equation}a\\label{e}\\end{equation}\\begin{thm}M\\label{t}\\end{thm}\\begin{lem}L\\label{l}\\end{lem}@E\\section{B}\\begin{thm}M\\label{u}\\end{thm}@E\\ref{e} \\ref{t} \\ref{l} \\ref{u}", "Chapter 1 C 1.1 A a (1.1) Theorem 1.2 M Lemma 1.3 L a (1.4) 1.2 B Theorem 1.5 M a (1.6) 1.1 1.2 1.3 1.5"],
      ["num-shared-subsection", "amsart", "", "\\newtheorem{thm}[subsection]{Theorem}", "\\section{A}\\subsection{Q}@T\\subsection{R}", "1. A 1.1. Q. Theorem 1.2. M 1.3. R."],
      ["num-shared-figure", "article", "", "\\newtheorem{thm}[figure]{Theorem}", "\\section{A}@F@T", "1 A F Figure 1: Cap Theorem 2 M"],
      ["num-amsbook-section-within-chapter", "amsbook", "reqno", "\\numberwithin{section}{chapter}\\numberwithin{equation}{section}\\newtheorem{thm}{Theorem}[section]", "\\chapter{C}\\section{S}\\subsection{T}@E@T(\\thesection)(\\thesubsection)\\chapter{D}\\section{S}\\label{s}@E@T\\ref{s}", "CHAPTER 1 C 1.1. S 1.1.1. T. a (1.1.1) Theorem 1.1.1. M (1.1)(1.1.1) CHAPTER 2 D 2.1. S a (2.1.1) Theorem 2.1.1. M 2.1"],
      ["num-amsbook-chapter-past-secnumdepth", "amsbook", "", "\\setcounter{secnumdepth}{-1}", "\\chapter{One}\\label{c}(\\thechapter) Ref \\ref{c}. \\chapter*{St}(\\thechapter)\\chapter{Two}(\\thechapter)", "One (1) Ref 1. St (1) Two (2)"],
      ["num-shared-equation-addtocounter", "article", "", "\\newtheorem{thm}[equation]{Theorem}", "@T@E\\addtocounter{equation}{-1}\\begin{thm}M\\label{t}\\end{thm}Ref \\ref{t}\\setcounter{equation}{7}@T\\stepcounter{equation}@T", "Theorem 1 M a (2) Theorem 2 M Ref 2 Theorem 8 M Theorem 10 M"],
      ["num-align-addtocounter", "article", "", "\\usepackage{amsmath}", "\\begin{align}a\\\\b\\end{align}\\addtocounter{equation}{-1}\\begin{equation}a\\label{x}\\end{equation}\\ref{x}", "\\begin{align*}a (1)\\\\b (2)\\end{align*} a (2) 2"],
      ["num-memoir-numberwithin-and-matter", "memoir", "", "\\usepackage{amsmath}\\numberwithin{figure}{section}\\numberwithin{equation}{section}", "\\frontmatter\\chapter{P}@F\\mainmatter\\chapter{One}\\section{Sec}@F@E\\section{Sec}@F\\backmatter\\chapter{E}@F", "P F Figure 1: Cap Chapter 1 One 1.1 Sec F Figure 1.1: Cap a (1.1.1) 1.2 Sec F Figure 1.1: Cap E F Figure 1: Cap"],
      ["num-scrbook-prefix-last-option", "scrbook", "chapterprefix=true,appendixprefix=false,numbers=noenddot", "", "\\chapter{One}\\appendix\\chapter{App}\\KOMAoptions{appendixprefix}\\chapter{Bpp}\\KOMAoptions{chapterprefix=false}\\chapter{Cpp}", "Chapter 1 One A App Appendix B Bpp C Cpp"],
      ["num-within-macro-name", "article", "", "\\usepackage{amsmath}\\newcommand{\\by}{section}\\numberwithin{equation}{\\by}", "\\section{A}\\begin{equation}x\\label{x}\\end{equation}See \\ref{x}", "1 A x (1.1) See 1.1"],
      ["num-shared-macro-name", "article", "", "\\newcommand{\\sh}{thm}\\newtheorem{thm}{Theorem}\\newtheorem{lem}[\\sh]{Lemma}", "@T\\begin{lem}L\\end{lem}@T", "Theorem 1 M Lemma 2 L Theorem 3 M"],
      ["num-shared-subsection-macro-name", "amsart", "", "\\newcommand{\\sh}{subsection}\\newtheorem{thm}[\\sh]{Theorem}", "\\section{S}@T(\\thesubsection)", "1. S Theorem 1.1. M (1.1)"],
      ["num-scrreprt-komaoptions-appendixprefix", "scrreprt", "numbers=noenddot", "\\KOMAoptions{appendixprefix=true,chapterprefix={false}}", "\\chapter{One}\\appendix\\chapter{App}", "1 One Appendix A App"],
      ["num-within-macro-names-itself", "article", "", "\\usepackage{amsmath}\\def\\r{\\r}\\def\\s{a\\s\\s}\\def\\p#1{section}\\numberwithin{equation}{\\r}\\numberwithin{equation}{\\s}\\numberwithin{equation}{\\p}\\numberwithin{equation}{\\csname p\\endcsname}", "\\section{A}Text@E", "1 A Text a (1)"],
      ["num-scrreprt-prefixes-after-appendix", "scrreprt", "numbers=noenddot", "", "\\chapter{One}\\appendix\\chapter{App}\\KOMAoptions{appendixprefix=false,chapterprefix=true}\\chapter{Bpp}\\KOMAoptions{appendixprefix=true,chapterprefix=false}\\chapter{Cpp}", "1 One A App Appendix B Bpp C Cpp"],
      ["num-scrreprt-appendixprefix-then-chapterprefix", "scrreprt", "numbers=noenddot,appendixprefix=false", "\\KOMAoptions{chapterprefix}", "\\chapter{One}\\appendix\\chapter{App}", "Chapter 1 One A App"],
      ["num-scrbook-appendixprefix-wins", "scrbook", "appendixprefix=true,chapterprefix=false,numbers=noenddot", "", "\\chapter{One}\\appendix\\chapter{App}", "1 One Appendix A App"],
      ["num-scrbook-chapter-past-secnumdepth", "scrbook", "", "", "\\chapter{One}\\section{Sec}\\setcounter{secnumdepth}{-1}\\chapter{Two}\\setcounter{secnumdepth}{2}\\section{Sec}(\\thesection)", "1 One 1.1 Sec Two 1.1 Sec (1.1)"],
      ["num-shared-subsection-in-text", "amsart", "", "\\newtheorem{thm}[subsection]{Theorem}", "\\section{Sec}\\subsection{Q}@T(\\thesubsection)\\subsection{R}(\\thesubsection)", "1. Sec 1.1. Q. Theorem 1.2. M (1.2) 1.3. R. (1.3)"],
      ["num-shared-part", "article", "", "\\newtheorem{thm}[part]{Theorem}", "\\part{P}@T\\part{Q}(\\thepart)", "Part I P Theorem II M Part III Q (III)"],
      ["num-within-part", "article", "", "\\newtheorem{thm}{Theorem}[part]", "\\part{P}@T\\part{Q}@T", "Part I P Theorem I.1 M Part II Q Theorem II.1 M"],
      ["num-appendix-section-first-amsbook", "amsbook", "", "\\numberwithin{section}{chapter}", "\\chapter{One}\\section{Sec}\\appendix\\section{Sec}(\\thesection)", "Chapter 1 One 1.1. Sec .1. Sec (.1)"],
      ["num-appendix-subsection-first", "article", "", "", "\\section{One}\\subsection{Sec}\\appendix\\subsection{Sec}(\\thesubsection)\\section{A}", "1 One 1.1 Sec .1 Sec (.1) A A"],
      ["num-footnote-given-numberwithin", "article", "", "\\usepackage{amsmath}\\numberwithin{footnote}{section}", "\\section{Sec}X\\footnote[7]{Note\\label{n}}Y\\footnote{Next} Ref \\ref{n}", "1 Sec X1.7 Y1.1 Ref 1.7 1.7 Note 1.1 Next"],
      ["num-article-part-unnumbered", "article", "", "", "\\setcounter{secnumdepth}{-1}\\part{P}\\section{S}\\setcounter{secnumdepth}{0}\\part{Q}(\\thepart)", "P S Part I Q (I)"],
    ]) {
      const got = flat(new Engine().update("\\documentclass[" + opt + "]{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body.replace(/@[EFT]/g, (m) => X[m]) + "\n\\end{document}\n", { cold: true }).chunks.join(""));
      check(name, got === flat(tex), [got, flat(tex)]);
    }
  }
  // (in the article class, TeX's own: the last \author is the author, the abstract where it is written, the date shown)
  const ar = new Engine().update("\\documentclass{article}\n\\title{T}\n\\author{Ann One}\n\\author{Bo Two}\n\\begin{document}\n\\begin{abstract}Abs text.\\end{abstract}\n\\maketitle\nBody.\n\\end{document}\n").chunks.join("");
  check("article-front-matter-unchanged", !ar.includes("Ann One") && ar.includes("Bo Two") && ar.indexOf("Abs text.") < ar.indexOf('class="titleblock"') && ar.includes('class="date"'), ar.slice(0, 500));
  // (a numeric bibliography keeps the page's own column)
  const hn = new Engine().update("\\documentclass{article}\n\\begin{document}\n\\cite{a}\n\\begin{thebibliography}{9}\n\\bibitem{a} A.\n\\end{thebibliography}\n\\end{document}\n").chunks.join("");
  check("bib-label-column-numeric", /<ol class="bib">/.test(hn), /<ol class="bib"[^>]*>/.exec(hn)?.[0]);
  // (the {widest} argument alone widens it: {abcd999} with numeric labels)
  const hw = new Engine().update("\\documentclass{article}\n\\begin{document}\n\\cite{a}\n\\begin{thebibliography}{abcd999}\n\\bibitem{a} A.\n\\end{thebibliography}\n\\end{document}\n").chunks.join("");
  const pw = /<ol class="bib" style="padding-left:(\d+\.\d+)em">/.exec(hw);
  check("bib-label-column-widest-argument", pw && +pw[1] >= 4.5, /<ol class="bib"[^>]*>/.exec(hw)?.[0]);
  // (a \cite in math before the bibliography, and a \ref in math before its \label: their numbers, as in text (#3607))
  const cm = new Engine().update("\\documentclass{article}\n\\begin{document}\nSee $x\\cite{tr}$ and \\cite{tr}.\n\\begin{thebibliography}{9}\n\\bibitem{tr} T. R.\n\\end{thebibliography}\n\\end{document}\n").chunks.join("");
  check("cite-in-math-before-bibliography", cm.includes("x\\text{[1]}") && !/\[\?\]/.test(cm), cm.slice(0, 400));
  const rm = new Engine().update("\\documentclass{article}\n\\begin{document}\nBy $\\ref{s}+\\eqref{e}$.\n\\section{Two}\\label{s}\n\\begin{equation}a\\label{e}\\end{equation}\n\\end{document}\n").chunks.join("");
  check("ref-in-math-before-label", rm.includes("\\text{1}+\\text{(1)}") && !/\?\?/.test(rm), rm.slice(0, 400));
  // (one in a section title: its number in \nameref's copy too)
  const nm = new Engine().update("\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\n\\section{On $x\\cite{tr}$}\\label{s}\nSee \\nameref{s}.\n\\begin{thebibliography}{9}\n\\bibitem{tr} T.\n\\end{thebibliography}\n\\end{document}\n").chunks.join("");
  check("cite-in-math-in-a-nameref-title", (nm.match(/x\\text\{\[1\]\}/g) || []).length === 2 && !/\[\?\]/.test(nm), nm.slice(0, 600));
  // (real KaTeX from here: its macros and its text as shown)
  const katexReal = (await import("katex")).default;
  setKatex(katexReal.renderToString, katexReal.__renderToHTMLTree);
  const shown = (h) => h.replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
  // (an edit that reorders them: the numbers stay the bibliography's, the same engine reused)
  const ed = new Engine(), bibAB = "\\begin{thebibliography}{9}\n\\bibitem{tr} T.\n\\bibitem{b} B.\n\\end{thebibliography}\n\\end{document}\n";
  const opDoc = (one, two) => "\\documentclass{article}\n\\usepackage{amsmath}\n" + one + "\n" + two + "\n\\begin{document}\n$\\foo+\\barq$\n" + bibAB;
  const opA = "\\DeclareMathOperator{\\foo}{A\\cite{tr}}", opB = "\\DeclareMathOperator{\\barq}{B\\cite{b}}";
  const e1 = ed.update(opDoc(opA, opB)).chunks.join(""), e2 = ed.update(opDoc(opB, opA)).chunks.join("");
  check("cite-in-math-after-an-edit", [e1, e2].every((h) => shown(h).includes("A[1]+B[2]")), [shown(e1).slice(0, 120), shown(e2).slice(0, 120)]);
  // (a label's text as text in math: & and markup as the label shows them)
  const lb = (o) => new Engine().update("\\documentclass{article}\n\\begin{document}\n$x\\cite{tr}$\n\\begin{thebibliography}{9}\n\\bibitem[" + o + "]{tr} T.\n\\end{thebibliography}\n\\end{document}\n").chunks.join("");
  const la = lb("A\\&B"), lt = lb("\\textbf{A}");
  check("cite-in-math-label-as-text", shown(la).startsWith("x[A&B]") && shown(lt).startsWith("x[A]"), [shown(la).slice(0, 80), shown(lt).slice(0, 80)]);
  // (round 2: a label with math in it, as alpha's [ABC$^{+}$23]; a list with a missing key; a \ref key with a comma; a
  //  declared operator in the title)
  const lm = lb("ABC$^{+}$23");
  check("cite-in-math-label-with-math", shown(lm).startsWith("x[ABC+23]") && (shown(lm).match(/\+/g) || []).length === 2, shown(lm).slice(0, 80));
  const pl = shown(new Engine().update("\\documentclass{article}\n\\begin{document}\n$x\\cite{tr,missing}$ and \\cite{tr,missing}.\n\\begin{thebibliography}{9}\n\\bibitem{tr} T.\n\\end{thebibliography}\n\\end{document}\n").chunks.join(""));
  check("cite-in-math-list-with-a-missing-key", /^x\[1,\s?\?\] and \[1,\s?\?\]/.test(pl), pl.slice(0, 80));
  const ck = shown(new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nSee $\\eqref{eq:x,y}$ and \\eqref{eq:x,y}.\n\\begin{equation}x=y\\label{eq:x,y}\\end{equation}\n\\end{document}\n").chunks.join(""));
  check("ref-in-math-key-with-a-comma", ck.startsWith("See (1) and (1)."), ck.slice(0, 80));
  // (#16340: a \tag's text is its label's, as amsmath's \eqref and \ref print it, and takes no number)
  const tg = shown(new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\begin{equation}a\\tag{Z}\\label{e}\\end{equation}\n\\begin{equation}b\\label{f}\\end{equation}\n\\begin{align}c&=d\\label{x}\\tag*{A1}\\\\g&=h\\label{y}\\end{align}\nSee \\eqref{e}, \\ref{e}, \\eqref{f}, \\eqref{x}, \\eqref{y}.\n\\end{document}\n").chunks.join(""));
  check("eqref-of-a-tag", /See \(Z\), Z, \(1\), \(A1\), \(2\)\./.test(tg), tg.slice(tg.indexOf("See"), tg.indexOf("See") + 60));
  // (Codex round 1: a \label after a tagged display is the section's again; the display's own citations keep their order)
  const ts = shown(new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\section{S}\n\\begin{equation*}a\\tag{Z}\\end{equation*}\\label{s}\n\\begin{align*}b\\tag{W}\\end{align*}\\label{t}\nSee \\ref{s}, \\ref{t}.\n\\end{document}\n").chunks.join(""));
  check("label-after-a-tagged-display-is-the-section", /See 1, 1\./.test(ts), ts.slice(ts.indexOf("See"), ts.indexOf("See") + 30));
  // (#18285: a display is a group, and LaTeX restores \@currentlabel at its end: a \label after a numbered display refers
  //  to its section, as pdfLaTeX prints "See 3, 3, 1, 3." here (it was "See 1, 2, 1, 2.": the displays' last numbers))
  {
    const src = "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\section{One}\\section{Two}\\section{Three}\n\\begin{align}a&=b\\label{a}\\end{align}\\label{s}\n\\begin{equation}c\\end{equation}\\label{t}\n\\begin{equation*}d\\end{equation*}\\label{u}\nSee \\ref{s}, \\ref{t}, \\ref{a}, \\ref{u}.\n\\end{document}\n";
    const h = new Engine().update(src).chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    const see = h.slice(h.indexOf("See"), h.indexOf("See") + 20);
    check("label-after-a-numbered-display-is-the-section", see.startsWith("See 3, 3, 1, 3."), see);
  }
  // (the label text is local to every group and environment, as \@currentlabel is, and cleveref's type with it; hyperref's
  //  link and \autoref's type are global: each row as pdfLaTeX prints it, with section 3 so no number coincides (the
  //  review of #18733: restoring the whole target gave "Section 3" for \autoref, and a closed list's or group's number))
  {
    const P = "\\documentclass{article}\n\\usepackage{amsmath}\\usepackage{amsthm}\\usepackage{hyperref}\\usepackage{cleveref}\n\\begin{document}\n\\section{A}\\section{B}\\section{C}\n";
    const see = (b) => { const h = new Engine().update(P + b + "\n\\end{document}\n").chunks.join(""); const t = h.replace(/<math\b[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " "); const i = t.indexOf("See "); return [t.slice(i, t.indexOf(".", i) + 1), [...h.slice(h.indexOf("See ")).matchAll(/class="ref" href="#([^"-]+)-/g)].map((m) => m[1]).join(",")]; };
    const rows = [
      ["autoref-after-an-equation", "\\begin{equation}x\\end{equation}\\label{s}\nSee \\autoref{s}.", "See Equation 3.", "eq"],
      ["autoref-after-an-align", "\\begin{align}x\\end{align}\\label{s}\nSee \\autoref{s}.", "See Equation 3.", "eq"],
      ["cref-after-an-equation", "\\begin{equation}x\\end{equation}\\label{s}\nSee \\cref{s}.", "See section 3.", "eq"],
      ["label-after-a-list", "\\begin{enumerate}\\item X\\item Y\\end{enumerate}\\label{s}\nSee \\ref{s}.", "See 3.", "it"],
      ["a-list-then-an-equation", "\\begin{enumerate}\\item X\\item Y\\end{enumerate}\n\\begin{equation}x\\end{equation}\\label{s}\nSee \\ref{s}.", "See 3.", "eq"],
      ["a-grouped-subsection-then-an-equation", "{\\subsection{B}Text}\n\\begin{equation}x\\end{equation}\\label{s}\nSee \\ref{s}.", "See 3.", "eq"],
      ["label-after-a-figure", "\\begin{figure}\\caption{C}\\end{figure}\\label{s}\nSee \\ref{s}.", "See 3.", "figure"],
      ["label-in-an-item-is-the-item", "\\begin{enumerate}\\item X\\item Y\\label{s}\\end{enumerate}\nSee \\ref{s}.", "See 2.", "it"],
    ];
    for (const [name, body, text, link] of rows) { const [t, l] = see(body); check(name, t === text && l === link, [t, l]); }
    // (with no section before it: pdfLaTeX "See eq. (A)."; the type was the empty one inherited, and the name dropped)
    // (\cref to a tagged starred display after a numbered one: pdfLaTeX "See eq. (A)." with a section before it and
    //  without one; the tag's label kept the type inherited from the target ("section (A)", or none: "(A)"))
    const tagged = (sec, env) => { const h = new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\\usepackage{hyperref}\\usepackage{cleveref}\n\\begin{document}\n" + sec + "\\begin{equation}x\\end{equation}\\begin{" + env + "}y\\tag{A}\\label{t}\\end{" + env + "}\nSee \\cref{t}.\n\\end{document}\n").chunks.join(""); const t = h.replace(/<math\b[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " "); const i = t.indexOf("See "); return t.slice(i, i + 12); };
    check("cref-to-a-tagged-starred-display-after-a-numbered-one", tagged("\\section{A}\n", "equation*") === "See eq. (A).", tagged("\\section{A}\n", "equation*"));
    check("cref-to-a-tagged-align-star-with-no-section", tagged("", "align*") === "See eq. (A).", tagged("", "align*"));
  }
  const tc = new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\begin{equation}x\\cite{b}\\tag{Y\\cite{a}}\\end{equation}\n\\end{document}\n");
  check("a-tag-keeps-the-citation-order", JSON.stringify(tc.cites?.keys) === '["b","a"]', tc.cites);
  // (Codex round 2: a tag's text typeset in the reference as the tag is; one-token and empty tags; an equation's
  //  reference type even in a starred display)
  const tdoc = (body, pk = "") => { const h = shown(new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}" + pk + "\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("")); return h.slice(h.indexOf("See")).replace(/\s+/g, " "); };
  check("tag-formatted-in-ref", tdoc("\\begin{equation}a\\tag{$\\ast$}\\label{e}\\end{equation}\nSee \\ref{e}, \\eqref{e}.").startsWith("See ∗, (∗)."), tdoc("\\begin{equation}a\\tag{$\\ast$}\\label{e}\\end{equation}\nSee \\ref{e}, \\eqref{e}."));
  check("tag-with-escaped-amp-in-ref", tdoc("\\begin{equation}a\\tag{A\\&B}\\label{e}\\end{equation}\nSee \\ref{e}.").startsWith("See A&B."), tdoc("\\begin{equation}a\\tag{A\\&B}\\label{e}\\end{equation}\nSee \\ref{e}."));
  check("tag-with-a-ref-in-ref", tdoc("\\begin{equation}q\\label{a}\\end{equation}\\begin{equation}b\\tag{\\ref{a}a}\\label{e}\\end{equation}\nSee \\ref{e}.").startsWith("See 1a."), tdoc("\\begin{equation}q\\label{a}\\end{equation}\\begin{equation}b\\tag{\\ref{a}a}\\label{e}\\end{equation}\nSee \\ref{e}."));
  // (a tag's reference in math: the tag typeset as written, its subscript kept: pdfLaTeX "See H₀, (H₀)." (it was "(H0)");
  //  in text and in math alike; and a section title's control character never reads as the tag's mark)
  {
    const mdoc = (body, pk = "") => { const h = new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}" + pk + "\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join(""); const see = h.slice(h.indexOf("See")); return [...see.matchAll(/annotation encoding="application\/x-tex">([^<]*)</g)].map((m) => m[1]).join(" | ") + (see.includes("katex-error") ? " ERR" : ""); };
    const m1 = mdoc("\\begin{equation}a\\tag{$H_0$}\\label{e}\\end{equation} See \\ref{e}, $\\eqref{e}$ and $\\ref{e}$.");
    check("tag-math-in-a-math-ref", m1 === "\\text{$H_0$} | \\text{($H_0$)} | \\text{$H_0$}", m1);
    const m2 = mdoc("\\section{S}\\begin{equation}a\\tag{A\\&B}\\label{e}\\end{equation} See $\\cref{e}$, $\\autoref{e}$.", "\n\\usepackage{hyperref}\n\\usepackage{cleveref}");
    check("tag-in-math-cref-and-autoref", m2 === "\\text{eq. (A\\&amp;B)} | \\text{Equation A\\&amp;B}", m2);
    const m3 = mdoc("\\section{A\u0001B}\\label{s}\\begin{equation}a\\tag{Z}\\label{e}\\end{equation} See $\\nameref{s}\\eqref{e}$.", "\n\\usepackage{hyperref}");
    check("tag-mark-not-in-text", m3 === "\\text{AB}\\text{(Z)}", m3);
  }
  check("tag-one-token", tdoc("\\begin{align}a&=b\\tag Z\\label{e}\\end{align}\nSee \\ref{e}.").startsWith("See Z."), tdoc("\\begin{align}a&=b\\tag Z\\label{e}\\end{align}\nSee \\ref{e}."));
  check("tag-empty", tdoc("\\begin{equation}a\\tag{}\\label{e}\\end{equation}\nSee [\\ref{e}], \\eqref{e}.").startsWith("See [], ()."), tdoc("\\begin{equation}a\\tag{}\\label{e}\\end{equation}\nSee [\\ref{e}], \\eqref{e}."));
  check("tag-starred-display-is-an-equation", tdoc("\\section{S}\\begin{equation*}x\\tag{Z}\\label{e}\\end{equation*}\nSee \\autoref{e}.", "\\usepackage{hyperref}").startsWith("See Equation Z.") && tdoc("\\section{S}\\begin{equation*}x\\tag{Z}\\label{e}\\end{equation*}\nSee \\cref{e}.", "\\usepackage{cleveref}").startsWith("See eq. (Z)."), [tdoc("\\section{S}\\begin{equation*}x\\tag{Z}\\label{e}\\end{equation*}\nSee \\autoref{e}.", "\\usepackage{hyperref}"), tdoc("\\section{S}\\begin{equation*}x\\tag{Z}\\label{e}\\end{equation*}\nSee \\cref{e}.", "\\usepackage{cleveref}")]);
  // (numbers as pdflatex prints them, each document's text: a \bibitem with its own label takes no number; a minipage's
  //  footnotes are lettered, at its foot, and the page's own numbers go on after it; the contents: short forms,
  //  \addcontentsline, tocdepth, no starred heading but in the AMS classes)
  {
    const words = (body, cls = "article", pre = "") => shown(new Engine().update("\\documentclass{" + cls + "}" + pre + "\\begin{document}" + body + "\\end{document}").chunks.join("")).replace(/\s+/g, " ").trim();
    const is = (name, got, want) => check(name, got.replace(/ /g, "") === want.replace(/ /g, ""), got);
    is("bibitem-label-takes-no-number", words("\\cite{a} \\cite{b} \\cite{c}\\begin{thebibliography}{9}\\bibitem{a}A\\bibitem[Lab]{b}B\\bibitem{c}C\\end{thebibliography}"), "[1] [Lab] [2] References [1] A [Lab] B [2] C");
    is("bibitem-labels-revtex-counts-all", words("\\cite{b}\\begin{thebibliography}{9}\\bibitem[Knuth(1984)]{a}A\\bibitem{b}B\\end{thebibliography}", "revtex4-2").slice(0, 3), "[2]");
    is("bibitem-labels-natbib-numbers", words("\\cite{b}\\begin{thebibliography}{9}\\bibitem[A(2001)]{a}A\\bibitem[B(2002)]{b}B\\end{thebibliography}", "article", "\\usepackage[numbers]{natbib}"), "[2] References [1] A [2] B");
    is("minipage-footnotes-are-its-own", words("p\\footnote{P} \\begin{minipage}{5cm}x\\footnote{M}y\\footnote{N\\label{m}}\\end{minipage} q\\footnote{Q\\label{q}} \\ref{m} \\ref{q}"), "p1 xa yb a M b N q2 b 2 1 P 2 Q");
    const toc = (body, cls, pre) => words("\\tableofcontents" + body, cls, pre).split("|")[0];
    const S = "|\\section[Short]{A}\\subsection{B}\\subsubsection{C}\\paragraph{D}\\section*{Star}";
    is("toc-short-form-and-depth", toc(S), "Contents 1 Short 1.1 B 1.1.1 C");
    is("toc-tocdepth", toc(S, "article", "\\setcounter{tocdepth}{1}"), "Contents 1 Short");
    is("toc-unnumbered-headings", toc(S, "article", "\\setcounter{secnumdepth}{0}"), "Contents Short B C");
    is("toc-ams-starred", toc(S, "amsart"), "Contents 1 A 1.1 B Star");
    is("toc-addcontentsline", toc("|\\section*{N}\\addcontentsline{toc}{section}{Added}\\addcontentsline{toc}{section}{\\protect\\numberline{X}Y}\\addcontentsline{lof}{section}{No}"), "Contents Added X Y");
    const F = "\\begin{figure}A\\caption[Sh]{Long}\\label{a}\\end{figure}\\begin{figure}B\\caption*{Un}\\end{figure}\\begin{figure}C\\caption{Two}\\label{b}\\end{figure}\\ref{a} \\ref{b}", P = "\\usepackage{caption}";
    is("caption-star-takes-no-number", words(F, "article", P), "A Figure 1: Long B Un C Figure 2: Two 1 2");
    is("caption-star-without-the-package", words(F), "A Figure 1: Long B Figure 2: * Un C Figure 3: Two 1 3");
    is("list-of-figures", words("\\listoffigures\\listoftables " + F + "\\addcontentsline{lof}{figure}{Added}\\begin{table}\\caption{Tab}\\end{table}", "article", P), "List of Figures 1 Sh 2 Two Added List of Tables 1 Tab A Figure 1: Long B Un C Figure 2: Two 1 2 Table 1: Tab");
    is("captionof-and-continued", words("\\captionof{figure}{Out}\\label{a}\\captionof{table}[s]{T}\\captionof*{figure}{N}\\begin{figure}\\ContinuedFloat\\caption{C}\\end{figure}\\ref{a}", "article", P), "Figure 1: Out Table 1: T N Figure 1: C 1");
    is("toc-short-form-expanded", toc("|\\section[Over $\\Q$, \\foo\\ and Erd\\H{o}s \\ref{a}]{Long\\label{a}}", "article", "\\newcommand{\\Q}{Q}\\newcommand{\\foo}{Foo}"), "Contents 1 Over Q, Foo and Erdős 1");
    is("toc-ams-long-form", toc("|\\section[Short]{Long}", "amsart"), "Contents 1 Long");
    is("toc-beamer-long-form", words("\\begin{frame}\\tableofcontents\\end{frame}\\section[Shrt]{Long name}", "beamer").includes("Shrt") ? "short" : "long", "long");
    is("toc-depth-where-it-stands", toc("|\\section{A}\\subsection{B}\\setcounter{tocdepth}{1}\\subsection{C}"), "Contents 1 A 1.1 B 1.2 C");
    for (const [cls, want] of [["llncs", ""], ["acmart", "1 A 1.1 B"], ["amsproc", "1 A"], ["elsarticle", "1 A 1.1 B 1.1.1 C"], ["scrartcl", "1 A 1.1 B 1.1.1 C"]]) is("toc-depth-" + cls, toc("|\\section{A}\\subsection{B}\\subsubsection{C}\\paragraph{D}x", cls), ("Contents " + want).trim());
    is("toc-names", toc("|\\section*{\\refname}\\addcontentsline{toc}{section}{\\refname}"), "Contents References");
    is("bibitem-labels-natbib-counts-all", words("\\cite{b}\\begin{thebibliography}{9}\\bibitem[Knuth(1984)]{a}A\\bibitem{b}B\\end{thebibliography}", "article", "\\usepackage{natbib}").slice(0, 3), "(2)");
    const fg = (t) => "\\begin{figure}[h]" + t + "\\end{figure}", cp = "\\usepackage{caption}";
    is("continued-float-without-a-number", words(fg("\\caption{A}") + fg("\\ContinuedFloat\\caption*{Go}") + fg("\\caption{C}\\label{c}") + "see \\ref{c}", "article", cp), "Figure 1: A Go Figure 2: C see 2");
    is("continued-float-star", words(fg("\\caption{A}") + fg("\\ContinuedFloat*\\caption{B}") + fg("\\ContinuedFloat\\caption{C}") + fg("\\caption{D}"), "article", cp), "Figure 1: A Figure 2: B Figure 2: C Figure 3: D");
    is("captionof-other-kinds", words(fg("\\caption{F}") + "\\captionof{algorithm}{Al}\\captionof{lstlisting}{Ls}" + fg("\\caption{G}\\label{g}") + "\\ref{g}", "article", cp), "Figure 1: F Algorithm 1: Al Listing 1: Ls Figure 2: G 2");
    is("caption-star-subfig-acmart", words(fg("\\caption*{P}") + fg("\\caption{N}"), "article", "\\usepackage{subfig}") + "|" + words(fg("\\caption*{P}") + fg("\\caption{N}"), "acmart"), "P Figure 1: N|P Figure 1: N");
    is("longtable-caption-is-a-tables", words("\\listoffigures\\listoftables" + fg("\\caption{F}") + "\\begin{longtable}{l}\\caption{LL}\\\\a\\end{longtable}" + fg("\\caption{G}") + "\\begin{longtable}{l}\\caption*{NN}\\\\b\\end{longtable}", "article", "\\usepackage{longtable}"), "List of Figures 1 F 2 G List of Tables 1 LL Figure 1: F Table 1: LL a Figure 2: G NN b");
    is("subfigures-not-in-the-list", "" + /List of Figures\s*\d\s*Main(?!.*List)/.test(words("\\listoffigures" + fg("\\begin{subfigure}{2cm}\\caption{Sa}\\end{subfigure}\\caption{Main}"), "article", "\\usepackage{subcaption}")), "true");
    is("toc-revtex", toc("|\\section{A}\\subsection{B}\\subsubsection{C}\\paragraph{D}", "revtex4-2").replace(/[^A-D]/g, ""), "CABC");
    is("toc-starred-chapter", toc("|\\chapter{K}\\chapter*{Pre}", "report"), "Contents 1 K");
  }
  // (\[..\] with a \tag: the same; a \label after it is the section's, and so is one in $$..$$, which has no \tag in LaTeX)
  const tagged = (o, c) => tdoc("\\section{S}" + o + "x\\tag{Z}\\label{e}" + c + "\\label{s}\nSee \\ref{e}, \\eqref{e}, \\ref{s}.");
  check("tag-in-bracket-display", tagged("\\[", "\\]").startsWith("See Z, (Z), 1."), tagged("\\[", "\\]"));
  check("tag-in-dollars-is-not-a-label", tagged("$$", "$$").startsWith("See 1, (1), 1."), tagged("$$", "$$"));
  const brk = tdoc("\\begin{equation*}\\begin{aligned}a\\\\tag{b}\\end{aligned}\\tag{Z}\\label{e}\\end{equation*}\nSee \\ref{e}.");
  check("tag-not-after-a-line-break", brk.startsWith("See Z."), brk);
  // (Codex round 1 of #23016, each text pdflatex's: a footnote's label in the display is the footnote's; a longer command
  //  isn't \tag; an unbraced tag makes a label in align, gather and multline alone; \theequation in a tag; its spaces)
  for (const [n, b, want] of [
    ["footnote-label", "\\section{S}\\[x\\footnote{Note\\label{f}}\\tag{Z}\\label{e}\\]See \\ref{f}, \\eqref{e}.", "See 1, (Z)."],
    ["second-footnote-label", "\\section{S}Q\\footnote{q}\\begin{equation}x\\footnote{Note\\label{f}}\\tag{Z}\\label{e}\\end{equation}See \\ref{f}, \\eqref{e}.", "See 2, (Z)."],
    ["only-a-footnote-label", "\\begin{equation*}x\\footnote{Note\\label{e}}\\tag{Z}\\end{equation*}See \\ref{e}.", "See 1."],
    ["longer-name", "\\[\\tagger(x)\\tag{Z}\\label{e}\\]See \\ref{e}, \\eqref{e}.", "See Z, (Z)."],
    ["unbraced", "\\[x\\tag Z\\label{e}\\]See \\ref{e}, \\eqref{e}.", "See ??, (??)."],
    ["unbraced-equation", "\\begin{equation}x\\tag Z\\label{e}\\end{equation}See \\ref{e}.", "See ??."],
    ["unbraced-gather", "\\begin{gather}x\\tag Z\\label{e}\\end{gather}See \\ref{e}.", "See Z."],
    ["theequation", "\\begin{equation}a\\end{equation}\\[x\\tag{\\theequation}\\label{e}\\]See \\ref{e}, \\eqref{e}.", "See 1, (1)."],
    ["theequation-numbered", "\\begin{equation}a\\end{equation}\\begin{equation}b\\tag{\\theequation a}\\label{e}\\end{equation}\\begin{equation}c\\label{c}\\end{equation}See \\ref{e}, \\ref{c}.", "See 1a, 2."],
    ["theequation-align", "\\begin{align}p\\\\x\\tag{\\theequation'}\\label{e}\\end{align}See \\ref{e}.", "See 1’."],
    ["alph-equation", "\\setcounter{equation}{2}\\[x\\tag{\\alph{equation}}\\label{e}\\]See \\ref{e}.", "See b."],
    ["forward-in-a-tag", "See $\\eqref{e}$. \\[x\\tag{\\ref{a}a}\\label{e}\\]\\begin{equation}y\\label{a}\\end{equation} Then \\eqref{e}.", "See (1a)."],
    ["forward-cite-in-a-tag", "See $\\eqref{e}$. \\[x\\tag{A\\cite{k}}\\label{e}\\] Then.\\begin{thebibliography}{9}\\bibitem{k}K\\end{thebibliography}", "See (A[1])."],
  ]) { const t = tdoc(b, "\\DeclareMathOperator{\\tagger}{tag}"); check("tag-" + n, t.startsWith(want) && !t.includes("arabic"), t.slice(0, 200)); }
  // (\numberthis and its like: the counter's change inside the formula, then the tag)
  const nt = (c) => "\\newcommand\\numberthis{" + c + "\\tag{\\theequation}}\\begin{equation}z\\end{equation}\\begin{align*}a&=b\\\\c&=d\\numberthis\\label{a}\\\\e&=f\\\\g&=h\\numberthis\\label{b}\\end{align*}\\begin{equation}y\\label{c}\\end{equation}\\[u\\numberthis\\label{d}\\]\\[\\setcounter{equation}{8}k\\tag{\\theequation}\\label{f}\\]See \\ref{a}, \\ref{b}, \\ref{c}, \\ref{d}, \\ref{f}.";
  for (const [n, c] of [["addtocounter", "\\addtocounter{equation}{1}"], ["stepcounter", "\\stepcounter{equation}"], ["refstepcounter", "\\refstepcounter{equation}"]]) { const t = tdoc(nt(c)); check("tag-numberthis-" + n, t.startsWith("See 2, 3, 4, 5, 8."), t); }
  // (Codex round 2: \theequation in a tag has the section or chapter the equations are numbered within, a document's own
  //  \arabic{equation} hasn't; each text pdflatex's)
  {
    const wdoc = (cls, pre, body) => { const h = shown(new Engine().update("\\documentclass{" + cls + "}\n\\usepackage{amsmath}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("")); return h.slice(h.lastIndexOf("See ")).split(".}")[0]; };
    const nw = "\\numberwithin{equation}{section}", end = "\\begin{equation}y\\label{f}\\end{equation}\nSee \\eqref{e}, \\eqref{f}.";
    for (const [n, cls, pre, body, want] of [
      ["section", "article", nw, "\\section{S}\\[x\\stepcounter{equation}\\tag{\\theequation}\\label{e}\\]" + end, "See (1.1), (1.2)."],
      ["section-refstep", "article", nw, "\\section{S}\\[x\\refstepcounter{equation}\\tag{\\theequation}\\label{e}\\]" + end, "See (1.1), (1.2)."],
      ["section-numberthis", "article", nw + "\\newcommand\\numberthis{\\addtocounter{equation}{1}\\tag{\\theequation}}", "\\section{S}\\section{T}\\begin{align*}a&=b\\\\c&=d\\numberthis\\label{e}\\end{align*}" + end, "See (2.1), (2.2)."],
      ["section-prime", "article", nw, "\\section{S}\\begin{equation}a\\end{equation}\\begin{equation}b\\tag{\\theequation$'$}\\label{e}\\end{equation}" + end, "(1.2)."],
      ["section-arabic", "article", nw, "\\section{S}\\[x\\stepcounter{equation}\\tag{\\arabic{equation}}\\label{e}\\]" + end, "See (1), (1.2)."],
      ["own-format", "article", "\\renewcommand{\\theequation}{E\\arabic{equation}}", "\\[x\\stepcounter{equation}\\tag{\\theequation}\\label{e}\\]\nSee \\eqref{e}.", "See (E1)."],
      ["chapter", "book", "", "\\chapter{C}\\[x\\stepcounter{equation}\\tag{\\theequation}\\label{e}\\]" + end, "See (1.1), (1.2)."],
      ["before-a-chapter", "book", "", "\\[x\\stepcounter{equation}\\tag{\\theequation}\\label{e}\\]" + end, "See (1), (2)."],
      ["appendix", "book", "", "\\appendix\\chapter{C}\\[x\\stepcounter{equation}\\tag{\\theequation}\\label{e}\\]" + end, "See (A.1), (A.2)."],
    ]) { const t = wdoc(cls, pre, body); check("tag-theequation-" + n, t.includes(want) && !t.includes("arabic"), t.slice(0, 200)); }
  }
  // (a footnote in a formula: the mark there, after a superscript too, its text at the foot, the next one's number)
  const fnm = new Engine().update("\\documentclass{article}\\begin{document}$x^2\\footnote{Two $y\\footnote{In}$ $z$.}+\\text{w\\footnote{Tx}}$ C\\footnote{Six}\\end{document}").chunks.join("");
  check("footnote-in-math", !fnm.includes("katex-error") && ["Two ", "In", "Tx", "Six"].every((x) => fnm.slice(fnm.indexOf('<div class="footnotes">')).includes("</sup> " + x)) && !fnm.slice(0, fnm.indexOf('<div class="footnotes">')).includes("Tx") && />4<\/a><\/sup>/.test(fnm), fnm.replace(/<math[^]*?<\/math>/g, "").slice(-900));
  const sp = tdoc("\\[x\\tag{ Z }\\label{e}\\]See [\\ref{e}], \\eqref{e}.").replace(/\u00a0/g, " ");
  check("tag-spaces", sp.startsWith("See [ Z ], ( Z )."), sp.slice(0, 60));
  // (the labels a tag looks at are its display's only: thousands of displays in a document with as many labels)
  {
    const big = (n) => { const t = "\\documentclass{article}\\usepackage{amsmath}\\begin{document}" + Array.from({ length: n }, (_, i) => "\\label{l" + i + "}T \\[x\\]\n\n").join("") + "\\end{document}"; new Engine().update(t, { cold: true }); const t0 = performance.now(); new Engine().update(t, { cold: true }); return performance.now() - t0; };
    const a = Math.min(big(1000), big(1000)), b = Math.min(big(4000), big(4000));
    check("displays-linear-in-labels", b < 12 * a + 200, { a, b });
  }
  const tt = shown(new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n\\DeclareMathOperator{\\foo}{A\\cite{tr}}\n\\title{On $\\foo$}\\author{A}\\date{}\n\\begin{document}\n\\maketitle\n$\\foo$\n\\begin{thebibliography}{9}\n\\bibitem{tr} T.\n\\end{thebibliography}\n\\end{document}\n").chunks.join(""));
  check("cite-in-declared-operator-in-title", tt.includes("On A[1]") && !tt.includes("[?]"), tt.slice(0, 120));
  // (a title that names itself through math: rendered, ?? as LaTeX's first run)
  let cy = null; try { cy = new Engine().update("\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\n\\section{Loop $\\nameref{c}$}\\label{c}X \\nameref{c} Y\n\\end{document}\n").chunks.join(""); } catch (e) { cy = "THREW " + e.message; }
  check("nameref-cycle-in-math-title", !cy.startsWith("THREW") && cy.includes("Loop") && cy.includes("X "), cy.slice(0, 300));
}

// ---- source position markers: each main-file line is marked at most once (a resume inside an \input that a main
// line started in the middle; the main file read again)
{
  const posAts = (res) => res.units.flatMap((u) => (u.ev || []).filter((e) => typeof e !== "number" && e.k === "pos").map((e) => e.at));
  const dups = (a) => a.filter((x, i) => a.indexOf(x) !== i);
  const sub = Array.from({ length: 120 }, (_, k) => "Sub paragraph " + k + " with several words here.").join("\n\n") + "\n";
  const main = "\\documentclass{article}\n\\begin{document}\nBefore \\input{b} after on the same line.\n\nTail para.\n\\end{document}\n";
  const files = new Map([["main.tex", main], ["b.tex", sub]]);
  const c0 = coldRun(files, "main.tex", { Tmin: 100 });
  const a0 = posAts(c0);
  check("pos-unique-cold", c0.outcome === "ok" && dups(a0).length === 0 && a0.filter((x) => x === main.indexOf("Before")).length === 1, { outcome: c0.outcome, dups: dups(a0) });
  const s = main.indexOf("Tail para.");
  const r1 = incremental(c0, { start: s, end: s + 10, text: "Tail para changed." });
  const main2 = main.slice(0, s) + "Tail para changed." + main.slice(s + 10);
  const a1 = posAts(r1.res);
  check("pos-unique-after-resume-in-input", r1.res.outcome === "ok" && dups(a1).length === 0 && a1.filter((x) => x === main2.indexOf("Before")).length === 1, { mode: r1.stats.mode, resumedFrom: r1.stats.resumedFrom, dups: dups(a1) });
  const reread = "\\documentclass{article}\n\\begin{document}\n\\ifx\\sbdone\\undefined\\def\\sbdone{}\\input{main.tex}\\fi\nPara once.\n\\end{document}\n";
  const c2 = coldRun(new Map([["main.tex", reread]]), "main.tex", { Tmin: 100 });
  const a2 = posAts(c2);
  check("pos-unique-main-reread", dups(a2).length === 0, { outcome: c2.outcome, dups: dups(a2) });
  // the combination (the correctness review POS-A4-1): the main file reads itself once, the inner read takes in many lines and returns
  // by \endinput (no \end{document} inside it), and the outer continuation reads those lines again. An edit then
  // resumes (A) from a checkpoint in the outer second pass, behind the lines the inner read marked; (B) from a
  // checkpoint inside the inner read. (Edits of the same length: offsets after them don't move, so reused events
  // compare with a cold run's as they are.) Each: the resume reached (the checkpoint's main readers as named), ok, no line
  // marked twice, and the same markers as a cold run of the edited text
  const P = Array.from({ length: 200 }, (_, k) => "Para " + k + " with several words.").join("\n\n");
  const self = "\\ifx\\sbdone\\undefined\\documentclass{article}\\fi\n\\ifx\\sbdone\\undefined\\begin{document}\\fi\nOuter start.\n" +
    // (the \input runs after its \fi, as \sbnext: no conditional is open during the inner read, so it has checkpoints)
    "\\ifx\\sbdone\\undefined\\def\\sbnext{\\input{main.tex}}\\else\\def\\sbnext{}\\fi\\def\\sbdone{}\\sbnext\n" + P + "\n\\ifx\\sbback\\undefined\\def\\sbback{}\\endinput\\fi\nOuter tail.\n\\end{document}\n";
  const c3 = coldRun(new Map([["main.tex", self]]), "main.tex", { Tmin: 100 });
  const a3 = posAts(c3);
  check("pos-reread-cold", c3.outcome === "ok" && dups(a3).length === 0 && a3.includes(self.indexOf("Para 150 ")) && a3.includes(self.indexOf("Outer tail.")), { outcome: c3.outcome, dups: dups(a3).slice(0, 5), n: a3.length });
  const mains = (ck) => ck.readers.filter((r) => r.path === "main.tex").length;
  const sorted = (a) => a.slice().sort((x, y) => x - y).join(",");
  for (const [name, word, repl, want] of [["pos-reread-resume-outer-pass", "Outer tail.", "Outer tall.", 1], ["pos-reread-resume-inner", "Para 150 ", "Pxra 150 ", 2]]) {
    const at = self.indexOf(word);
    const r = incremental(c3, { start: at, end: at + word.length, text: repl });
    const edited = self.slice(0, at) + repl + self.slice(at + word.length);
    const cold = coldRun(new Map([["main.tex", edited]]), "main.tex", { Tmin: 100 });
    const ai = posAts(r.res), ac = posAts(cold);
    const ck = r.stats.resumedFrom >= 0 ? c3.checkpoints[r.stats.resumedFrom] : null;
    check(name, r.stats.mode !== "full" && ck && mains(ck) === want && r.res.outcome === "ok" && cold.outcome === "ok" && dups(ai).length === 0 && sorted(ai) === sorted(ac),
      { mode: r.stats.mode, resumedFrom: r.stats.resumedFrom, mains: ck && mains(ck), outcome: r.res.outcome, dups: dups(ai).slice(0, 5), n: [ai.length, ac.length] });
  }
  // (the correctness review POS-A4-2) the resume base must precede the END of the main file's consumed source, not the start of its
  // last token. Two edits in the inner pass, each just before a checkpoint, compared by rendered HTML with a cold run:
  //   - inside a control word (\oldname -> \olxname): the correctness review's case. In this core a line ending in a control word (or
  //     a comment) loads the next line inside readTok, so no checkpoint follows it: the case is guarded but not
  //     reachable, and the r3 guard passes it too (run-mutations.txt)
  //   - inside a line's trailing spaces: loadLine trims them, so the line-end token's offset is before them and
  //     before the newline; a space made "X" there passes seen < edit.start, and the r3 guard resumes after the line
  //     was read (reachable: the r3-guard mutation fails this case)
  {
    const html = (res) => render(res.units.flatMap((u) => u.ev || []), res.intern, {}).chunks.join("");
    const head = "\\ifx\\sbdone\\undefined\\documentclass{article}\\fi\n\\ifx\\sbdone\\undefined\\begin{document}\\fi\n" +
      "\\ifx\\sbdone\\undefined\\def\\oldname{OLD}\\def\\olxname{NEW}\\fi\nOuter start.\n" +
      "\\ifx\\sbdone\\undefined\\def\\sbnext{\\input{main.tex}}\\else\\def\\sbnext{}\\fi\\def\\sbdone{}\\sbnext\n";
    const tail = "After word.\n\n\\ifx\\sbback\\undefined\\def\\sbback{}\\endinput\\fi\nOuter tail.\n\\end{document}\n";
    for (const [name, mid, find, off, repl, want, gone] of [
      ["pos-reread-edit-inside-control-word", "Inner para one.\n\nInner para two.\n\n\\oldname\n\n", "\\oldname\n\n", 3, "x", "NEW", "OLD"],
      ["pos-reread-edit-in-trailing-spaces", "Inner para one.\n\nInner para two.   \n\n", "Inner para two.   \n", 16, "X", "two. X", null]]) {
      const cw = head + mid + tail;
      const c4 = coldRun(new Map([["main.tex", cw]]), "main.tex", { Tmin: 1 });
      const at = cw.indexOf(find) + off;
      const r = incremental(c4, { start: at, end: at + 1, text: repl });
      const edited = cw.slice(0, at) + repl + cw.slice(at + 1);
      const cold = coldRun(new Map([["main.tex", edited]]), "main.tex", { Tmin: 1, intern: c4.intern });
      const ck = r.stats.resumedFrom >= 0 ? c4.checkpoints[r.stats.resumedFrom] : null;
      const hi = html(r.res), hc = html(cold);
      check(name, c4.outcome === "ok" && r.stats.mode !== "full" && ck && mains(ck) === 2 && r.res.outcome === "ok" && cold.outcome === "ok" &&
        hi === hc && hc.split(want).length - 1 === 2 && (gone === null || !hc.includes(gone)) && dups(posAts(r.res)).length === 0,
        { mode: r.stats.mode, resumedFrom: r.stats.resumedFrom, mains: ck && mains(ck), outcome: r.res.outcome, same: hi === hc, inc: hi.slice(0, 260), cold: hc.slice(0, 260) });
    }
  }
  // (the hardening review DB2-UX2-R4-1) many checkpoints whose high-water mark is on one long main line (an \input at its start
  // reads a file with many paragraphs): the line's end is found once per edit, not once per checkpoint
  {
    const longLine = "\\input{b}" + " word".repeat(100000);
    const sub2 = Array.from({ length: 300 }, (_, k) => "B para " + k + ".").join("\n\n") + "\n";
    const doc = "\\documentclass{article}\n\\begin{document}\n" + longLine + "\nTail line.\n\\end{document}\n";
    const c5 = coldRun(new Map([["main.tex", doc], ["b.tex", sub2]]), "main.tex", { Tmin: 1 });
    const at = doc.indexOf("Tail line.");
    const r = incremental(c5, { start: at, end: at + 4, text: "Tall" });
    const shared = c5.checkpoints.filter((k) => { const v = k.srcSeen.get("main.tex"); return v !== undefined && v > doc.indexOf("\\input{b}") && v < at; }).length;
    check("pos-guard-line-end-scanned-once", c5.outcome === "ok" && r.res.outcome === "ok" && shared >= 100 && r.stats.lineEndScans <= 3 && r.stats.lineEndScanned <= doc.length,
      { ckpts: c5.checkpoints.length, shared, scans: r.stats.lineEndScans, scanned: r.stats.lineEndScanned, n: doc.length, mode: r.stats.mode });
  }
}
// A definition made in a footnote, a heading, a caption or a cell of a table or alignment ends there (pdflatex's text)
{
  const doc = (b) => "\\documentclass{article}\n\\usepackage{amsmath,mathtools}\n\\newcommand\\x{old}\n\\newenvironment{mt}{\\begin{tabular}{l|l}}{\\\\ \\hline\\end{tabular}}\n\\begin{document}\n" + b + "\n\\end{document}\n", D = "\\renewcommand\\x{new}\\x";
  const all = (r) => r.chunks.join("\n").replace(/<annotation[^>]*>[^<]*<\/annotation>/g, "").replace(/<[^>]+>/g, " ");
  const rows = [["footnote", "\\footnote{@} \\x", "old new"], ["heading", "\\section*{@} \\x", "new old"], ["section", "\\section{@} \\x", "new old"], ["thanks", "A\\thanks{@} \\x", "old"],
    ["caption", "\\begin{figure}\\caption{@}\\x\\end{figure} \\x", "new old old"],
    ["tabular", "\\begin{tabular}{l|l}@ & \\x\\\\ \\x & @\\end{tabular} \\x", "new old old new old"], ["tabularnewline", "\\begin{tabular}{l}@\\tabularnewline \\x\\end{tabular} \\x", "new old old"],
    ["user-env", "\\begin{mt}@ & \\x\\\\ \\x & @\\end{mt} \\x", "new old old new old"], ["user-end-code", "\\newenvironment{me}{\\begin{tabular}{l|l}}{\\x & \\x\\end{tabular}}\\begin{me}@{} \\end{me} \\x", "new new old old"], ["nested", "\\begin{tabular}{l}\\begin{tabular}{l}@\\\\ \\x\\end{tabular} \\x\\end{tabular} \\x", "new old old old"],
    ["braces", "\\begin{tabular}{l|l}{@{} \\x} \\x & \\x\\end{tabular} \\x", "new new old old old"], ["global", "\\begin{tabular}{l|l}\\gdef\\x{new}\\x & \\x\\end{tabular} \\x", "new new new"],
    ["group-around-a-table", "\\begin{center}@{} \\begin{tabular}{l}a\\end{tabular}\\end{center} \\x", "new old"], ["braces-with-a-line-break", "{@{} \\\\ \\x} \\x", "new new old"], ["parbox-in-a-cell", "\\begin{tabular}{l}\\parbox{2cm}{@{} \\\\ \\x} \\x\\end{tabular}", "new new old"],
    ["own-environment", "\\newenvironment{tabulary}{\\renewcommand\\x{new}}{}\\begin{tabulary}\\x{} \\\\ \\x\\end{tabulary} \\x", "new new old"]];
  for (const [n, b, want] of rows) { const got = all(new Engine().update(doc(b.replaceAll("@", D)), { cold: true })).match(/\b(?:old|new)\b/g)?.join(" "); check("local-definition-in-" + n, n === "thanks" ? /old$/.test(got) : got === want, got); }
  setKatex((src) => src);
  for (const [n, m] of [["align", "\\begin{align*}@&=\\x\\\\ \\x\\end{align*} \\x"], ["multline", "\\begin{multline*}@\\\\ \\x\\\\ \\x\\end{multline*} \\x"], ["dcases", "$\\begin{dcases}@&\\x\\\\ \\x\\end{dcases}$ \\x"],
    ["group-around-a-mismatched-end", "\\begin{center}\\renewcommand\\x{new}$\\x$ \\begin{align}a&b\\\\c\\end{align*}\\end{center} \\x{} old old"], ["pmatrix", "$\\begin{pmatrix}@&\\x\\\\ \\x\\end{pmatrix}$ \\x"]]) { const got = all(new Engine().update(doc(m.replaceAll("@", D)), { cold: true })).match(/old|new/g)?.join(" "); check("local-definition-in-" + n, got === "new old old old", got); }
  // (a formula is a group, however it is written; \bgroup and \egroup are { and }, for \@ifnextchar and \ifx too)
  for (const [n, b, want] of [["dollars", "$@$ \\x", "new old"], ["display", "$$@$$ \\x", "new old"], ["parens", "\\(@\\) \\x", "new old"], ["brackets", "\\[@\\] \\x", "new old"], ["text-in-math", "$\\text{$@$\\x} \\x$ \\x", "new old old old"],
    ["math-kept-through", "$@ \\mbox{$\\x$} \\x$ $\\x$", "new new new old"], ["two-formulas", "$a$$b$ $@$ \\x", "new old"], ["display-then-formula", "$$a$$$@$ \\x", "new old"], ["two-displays", "$$a$$ $$@$$ \\x", "new old"], ["empty-in-a-box", "\\mbox{$$@} \\x", "new old"],
    ["not-closed", "$a\n\n\\renewcommand\\x{new}$b$ \\x", "new"], ["after-a-display", "$$a$$ \\renewcommand\\x{new}$b$ \\x", "new"], ["not-closed-in-a-box", "{@ \\mbox{$$a}} \\x", "new old"], ["not-closed-in-a-cell", "\\begin{center}@ \\begin{tabular}{l}$a\\end{tabular}\\end{center} \\x", "new old"],
    ["nothing-in-a-formula", "$\\gdef\\y{1}$ \\renewcommand\\x{new}\\x\n\n$b$ \\x", "new new"], ["dollar-macros", "\\def\\bi{$}\\def\\ei{$}\\bi\\ei \\renewcommand\\x{new}\\x\n\n$b$ \\x", "new new"], ["display-end-over-two-lines", "$$a$%\n$\\renewcommand\\x{new}\\x\n\n$b$ \\x", "new new"],
    ["display-end-by-macros", "\\def\\ei{$}$$a\\ei\\ei \\renewcommand\\x{new}\\x\n\n$b$ \\x", "new new"],
    ["extra-brace", "\\renewcommand\\x{new}a} \\x", "new"], ["extra-egroup", "\\renewcommand\\x{new}a\\egroup{} \\x", "new"], ["not-closed-before-a-list", "$a \\begin{itemize}\\item b\\end{itemize}\\renewcommand\\x{new}\\x\n\n$b$ \\x", "new new"],
    ["not-closed-before-a-heading", "$a\n\\section{S}\\renewcommand\\x{new}\\x\n\n$b$ \\x", "new new"], ["not-closed-before-a-cell", "\\begin{tabular}{l|l}$a@ & \\x\\\\ \\x\\end{tabular} \\x", "new old old old"],
    ["bgroup", "\\bgroup@ \\egroup\\x", "new old"], ["bgroup-and-brace", "\\bgroup@ }\\x", "new old"], ["brace-and-egroup", "{@ \\egroup\\x", "new old"],
    ["bgroup-in-math", "$\\bgroup@\\egroup\\x$ \\x", "new old old"], ["ifnextchar-bgroup", "\\makeatletter\\def\\t{\\@ifnextchar\\bgroup{\\x}{no}}\\makeatother\\t{a} \\t b", "old"], ["ifx-bgroup", "\\def\\t{\\ifx\\n\\bgroup\\x\\fi}\\futurelet\\n\\t{a}", "old"]]) {
    const h = all(new Engine().update(doc(b.replaceAll("@", D).replaceAll("\\@".replace("@", D), "\\@")), { cold: true })), got = h.match(/old|new/g)?.join(" ");
    check("local-definition-in-" + n, got === want && !/[be]group/.test(h), h.slice(0, 200));
  }
  // (\\ after \centering in a cell, \aftergroup in a heading, a cell or a formula, $$ in one line of text, a } too many, a
  //  name \let to $, and the other alignments and row ends: the words pdflatex prints, in order)
  const doc2 = (b) => "\\documentclass{article}\n\\usepackage{amsmath,mathtools,amscd,url,array}\n\\def\\x{old}\\def\\setx{\\def\\x{new}}\n\\begin{document}\n" + b + "\n\\end{document}\n";
  const text2 = (b) => all(new Engine().update(doc2(b), { cold: true })).replace(/\s+/g, " ").trim();
  for (const [n, b, want] of [["centering-in-a-cell", "\\begin{tabular}{p{5cm}}\\centering\\def\\x{new}\\x\\\\ \\x\\end{tabular} \\x", "new new old"],
    ["raggedright-in-a-cell", "\\begin{tabular}{p{5cm}}\\raggedright\\def\\x{new}\\x\\\\ \\x\\end{tabular} \\x", "new new old"],
    ["centering-arraybackslash", "\\begin{tabular}{p{5cm}}\\centering\\arraybackslash\\def\\x{new}\\x\\\\ \\x\\end{tabular} \\x", "new old old"],
    ["centering-tabularnewline", "\\begin{tabular}{p{5cm}}\\centering\\def\\x{new}\\x\\\\ \\x\\tabularnewline \\x\\end{tabular} \\x", "new new old old"],
    ["centering-next-cell", "\\begin{tabular}{p{2cm}p{2cm}}\\centering \\def\\x{new}\\x & \\x\\\\ \\x\\end{tabular} \\x", "new old old old"],
    ["centering-in-braces", "\\begin{tabular}{p{5cm}}{\\centering a} \\def\\x{new}\\x\\\\ \\x\\end{tabular} \\x", "new old old"],
    ["centering-around", "\\begin{center}\\centering \\begin{tabular}{l}\\def\\x{new}\\x\\\\ \\x\\end{tabular} \\x\\end{center}", "new old old"],
    ["aftergroup-heading", "\\section*{A\\aftergroup\\setx} \\x", "old"], ["aftergroup-heading-value", "\\section*{\\def\\x{new}A\\aftergroup\\x} \\x", "old old"],
    ["aftergroup-footnote", "T\\footnote{A\\aftergroup\\setx} \\x", "old"], ["aftergroup-twice", "\\def\\s{\\aftergroup\\setx}\\section*{A\\aftergroup\\s} \\x", "new"],
    ["aftergroup-cell", "\\begin{tabular}{ll}A\\aftergroup\\setx&\\x\\end{tabular} \\x", "old old"],
    ["aftergroup-cell-value", "\\begin{tabular}{ll}\\def\\x{new}A\\aftergroup\\x&\\x\\end{tabular} \\x", "old old old"],
    ["aftergroup-last-cell", "\\begin{tabular}{ll}A&B\\aftergroup\\setx\\end{tabular} \\x", "old"],
    ["aftergroup-last-cell-value", "\\begin{tabular}{ll}A&\\def\\x{new}B\\aftergroup\\x\\end{tabular} \\x", "old old"],
    ["aftergroup-row", "\\begin{tabular}{l}A\\aftergroup\\setx\\\\ \\x\\end{tabular} \\x", "old old"], ["aftergroup-caption", "\\begin{figure}[h]\\caption[S]{A\\aftergroup\\setx} \\x\\end{figure}", "old"],
    ["aftergroup-braces", "{A\\aftergroup\\setx} \\x", "new"], ["aftergroup-brackets", "\\[A\\aftergroup\\setx\\] \\x", "old"], ["aftergroup-display-set", "$$A\\aftergroup\\setx$$ \\x", "new"],
    ["mbox-empty", "\\mbox{$$\\def\\x{new}$$ \\x} \\x", "new old"], ["makebox-empty", "\\makebox[3cm][l]{$$\\def\\x{new}$$ \\x} \\x", "new old"],
    ["raisebox-empty", "\\raisebox{2pt}{$$\\def\\x{new}$$ \\x} \\x", "new old"], ["raisebox-opt", "\\raisebox{2pt}[3pt][4pt]{$$\\def\\x{new}$$ \\x} \\x", "new old"],
    ["fbox-inner-braces", "\\fbox{a {$$\\def\\x{new}$$ \\x} \\x} \\x", "new old old"], ["cell-empty", "\\begin{tabular}{l}$$\\def\\x{new}$$ \\x\\end{tabular} \\x", "new old"],
    ["pcell-display", "\\begin{tabular}{p{5cm}}$$\\def\\x{new}\\x$$ \\x\\end{tabular} \\x", "new old old"], ["parbox-display", "\\parbox{5cm}{$$\\def\\x{new}\\x$$ \\x} \\x", "new old old"],
    ["mbox-minipage", "\\mbox{\\begin{minipage}{5cm}$$\\def\\x{new}\\x$$ \\x\\end{minipage}} \\x", "new old old"], ["char-dollar", "\\char`$ \\def\\x{new}\\par\\x", "new"],
    ["char-dollar-2", "\\char`$ a $\\def\\x{new}\\x$ \\x", "new old"], ["char-escaped", "\\char`\\$ \\def\\x{new}\\par\\x", "new"], ["url-bars", "\\url|a$b| \\def\\x{new}\\par\\x", "new"],
    ["url-braces", "\\url{a$b} \\def\\x{new}\\par\\x", "new"], ["egroup-in-begingroup", "\\def\\x{mid}\\begingroup\\def\\x{new}\\egroup\\x\\endgroup{} \\x", "new mid"],
    ["brace-in-begingroup", "\\def\\x{mid}\\begingroup\\def\\x{new}}\\x\\endgroup{} \\x", "new mid"], ["brace-in-env", "\\begin{quote}\\def\\x{new}a}\\x\\end{quote} \\x", "new old"],
    ["brace-in-math", "$\\def\\x{new}a}\\x$ \\x", "new old"], ["let-display", "\\let\\D=$\\D\\D\\def\\x{new}A\\D\\D \\x", "old"], ["let-inline", "\\let\\D=$\\D\\def\\x{new}\\x\\D \\x", "new old"],
    ["let-display-mixed", "\\let\\D=$$$\\def\\x{new}A\\D$ \\x", "old"], ["subarray", "\\[\\begin{subarray}{c}\\def\\x{new}A\\\\ \\x\\end{subarray}\\] \\x", "old old"],
    ["CD", "\\[\\begin{CD}\\def\\x{new}A\\\\ @VVV\\\\ \\x\\end{CD}\\] \\x", "old old"], ["CD-arrow", "\\[\\begin{CD}\\def\\x{new}A @>>> \\x\\end{CD}\\] \\x", "old old"],
    ["substack", "$\\substack{\\def\\x{new}\\x\\\\ \\x}$ \\x", "new old old"], ["shortstack", "\\shortstack{\\def\\x{new}\\x\\\\ \\x} \\x", "new old old"],
    ["shortstack-opt", "\\shortstack[l]{\\def\\x{new}\\x\\\\ \\x} \\x", "new old old"], ["braces-break", "{\\def\\x{new}\\x\\\\ \\x} \\x", "new new old"],
    ["crcr", "\\begin{tabular}{l}\\def\\x{new}A\\crcr \\x\\end{tabular} \\x", "old old"], ["cr", "\\begin{tabular}{l}\\def\\x{new}A\\cr \\x\\end{tabular} \\x", "old old"],
    ["crcr-after", "\\begin{tabular}{l}\\def\\x{new}A\\\\ \\crcr \\x\\end{tabular} \\x", "old old"],
    ["cr-crcr", "\\begin{tabular}{ll}\\def\\x{new}A&\\x\\cr\\crcr \\x&B\\crcr\\end{tabular} \\x", "old old old"], ["array-crcr", "$\\begin{array}{l}\\def\\x{new}A\\crcr \\x\\end{array}$ \\x", "old old"],
    ["egroup-in-cell-brace", "\\begin{tabular}{ll}{\\def\\x{new}\\x} \\x & \\x\\end{tabular} \\x", "new old old old"],
    ["bold-cell", "\\begin{tabular}{ll}\\bfseries\\def\\x{new} \\x & \\x\\end{tabular} \\x", "new old old"],
    ["twice-cell", "\\def\\s{\\aftergroup\\setx}\\begin{tabular}{ll}A\\aftergroup\\s&\\x\\end{tabular} \\x", "new old"],
    ["twice-row", "\\def\\s{\\aftergroup\\setx}\\begin{tabular}{ll}A\\aftergroup\\s\\\\ \\x&\\x\\end{tabular} \\x", "new old old"],
    ["twice-foot", "\\def\\s{\\aftergroup\\setx}T\\footnote{A\\aftergroup\\s} \\x", "new"],
    ["twice-caption", "\\def\\s{\\aftergroup\\setx}\\begin{figure}[h]\\caption{A\\aftergroup\\s} \\x\\end{figure} \\x", "old old"], ["brackets-Z", "\\[A\\aftergroup Z\\] \\x", "old"],
    ["parens-set", "\\(A\\aftergroup\\setx\\) \\x", "new"], ["brackets-value", "\\[\\def\\x{new}A\\aftergroup\\x\\] \\x", "old old"],
    ["align-set", "\\begin{align*}A\\aftergroup\\setx\\end{align*} \\x", "old"], ["align-set-row", "\\begin{align*}A\\aftergroup\\setx\\\\ \\x\\end{align*} \\x", "old old"],
    ["center-set", "\\begin{center}A\\aftergroup\\setx\\end{center} \\x", "new"], ["substack-after", "$\\substack{A\\aftergroup\\setx\\\\ \\x}$ \\x", "old old"],
    ["shortstack-next-line", "\\shortstack\n{\\def\\x{new}\\x\\\\ \\x} \\x", "new old old"], ["mbox-next-line", "\\mbox\n{$$\\def\\x{new}$$ \\x} \\x", "new old"], ["shortstack-last-row", "\\shortstack{\\x\\\\ A\\aftergroup\\setx} \\x", "old old"], ["shortstack-after", "\\shortstack{A\\aftergroup\\setx\\\\ \\x} \\x", "old old"], ["pmatrix-after", "$\\begin{pmatrix}A\\aftergroup\\setx&\\x\\end{pmatrix}$ \\x", "old old"],
    ["math-in-cell-after", "\\begin{tabular}{ll}$A\\aftergroup\\setx$ \\x&\\x\\end{tabular} \\x", "new old old"], ["thanks", "\\section*{B $A\\aftergroup\\setx$ \\x} \\x", "new old"],
    ["nested-heading-foot", "\\section*{A\\footnote{\\def\\x{new}B\\aftergroup\\x} \\x} \\x", "old old old"],
    ["semi-in-braces", "\\def\\x{mid}{\\begingroup\\def\\x{new}\\egroup\\x\\endgroup{} \\x} \\x", "new mid mid"],
    ["semi-in-braces-2", "\\def\\x{mid}{\\def\\x{new}\\begingroup a}\\x\\endgroup} \\x", "new mid"], ["arg-loop", "\\def\\a{\\aftergroup\\a}\\section*{A\\a} \\x", "old"]]) { const h = text2(b), got = (h.match(/old|new|mid/g) || []).join(" "); check("group-end-" + n, got === want && !/not closed|\\crcr/.test(h), h.slice(0, 200)); }
  // (amsmath's \] is an environment's end, wherever amsmath comes from)
  for (const [cls, pkg, want] of [["article", "", "new"], ["article", "amsmath", "old"], ["article", "mathtools", "old"], ["article", "empheq", "old"], ["amsart", "", "old"], ["amsbook", "", "old"], ["amsproc", "", "old"], ["beamer", "", "old"], ["acmart", "", "old"], ["article", "amssymb", "new"]]) {
    const h = new Engine().update(`\\documentclass{${cls}}${pkg ? `\\usepackage{${pkg}}` : ""}\n\\begin{document}\n\\def\\x{old}\\def\\setx{\\def\\x{new}}\\[A\\aftergroup\\setx\\] B\\x.\n\\end{document}\n`, { cold: true }).chunks.join("");
    check(`group-end-brackets-${cls}-${pkg || "alone"}`, h.includes("B" + want), h.slice(0, 200)); }
  // (the deferred letter after the display, not in it; and tokens that defer themselves again end)
  { const h = text2("$$A\\aftergroup Z$$ B"), l = text2("\\def\\a{\\aftergroup\\a}\\begin{tabular}{ll}A\\a&\\x\\\\ B\\end{tabular} \\begin{figure}\\caption{A\\a} \\x\\end{figure} \\x"); check("group-end-aftergroup-display", /A\s+Z\s+B/.test(h) && !/\$/.test(h), h); check("group-end-aftergroup-itself", (l.match(/old/g) || []).length === 3, l); }
  { const html = (b) => new Engine().update(doc2(b), { cold: true }).chunks.join(""), nrows = (b) => (html(b).match(/<tr\b/g) || []).length;
    check("group-end-crcr-after-a-row-adds-none", nrows("\\begin{tabular}{l}A\\\\ \\crcr B\\end{tabular}") === 2 && nrows("\\begin{tabular}{l}A\\cr B\\crcr C\\end{tabular}") === 3, html("\\begin{tabular}{l}A\\\\ \\crcr B\\end{tabular}"));
    check("group-end-crcr-after-a-row-end-and-space", nrows("\\begin{tabular}{l}A\\\\\n\\crcr B\\end{tabular}") === 2 && nrows("\\begin{tabular}{l}A\\\\[3pt]\\hline\n\\crcr B\\end{tabular}") === 2, html("\\begin{tabular}{l}A\\\\\n\\crcr B\\end{tabular}"));
    // (\cr and \crcr take no [length]: a bracket after one is the next row's text; and a row of brackets or \verb is a row)
    const rowsOf = (b) => { const h = html(b).replace(/<annotation[^>]*>[^<]*<\/annotation>/g, ""); return [...h.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).join("/"); };
    for (const [n, b, want] of [["cr", "\\begin{tabular}{lr}Interval & Count\\cr\n[0,1] & 5\\cr\n[2,3] & 8\\end{tabular}", "Interval Count/[0,1] 5/[2,3] 8"], ["crcr", "\\begin{tabular}{lr}Interval & Count\\crcr\n[0,1] & 5\\crcr [2,3] & 8\\crcr\\end{tabular}", "Interval Count/[0,1] 5/[2,3] 8"],
      ["after-a-rule", "\\begin{tabular}{l}A\\cr\\hline [x]\\crcr B\\end{tabular}", "A/[x]/B"], ["alone", "\\begin{tabular}{l}A\\cr [x]\\crcr [y]\\crcr B\\end{tabular}", "A/[x]/[y]/B"], ["in-braces", "\\begin{tabular}{l}A\\cr{[x]}\\cr B\\end{tabular}", "A/[x]/B"],
      ["verb", "\\begin{tabular}{l}Code\\crcr \\verb|hello|\\crcr End\\end{tabular}", "Code/hello/End"], ["length", "\\begin{tabular}{l}A\\tabularnewline[3pt] \\crcr B\\end{tabular}", "A/B"]]) { const g = rowsOf(b); check("group-end-row-of-brackets-" + n, g === want, g); }
    { const h = text2("$\\begin{array}{l}a\\cr [0,1]\\crcr [2]\\end{array}$"); check("group-end-row-of-brackets-math", /a\\cr ?\\relax ?\[0,1\]\\cr ?\\relax ?\[2\]/.test(h), h); }
    // (a display in a \parbox in a box, and in a repeated paragraph column; $$ in a tabular*'s l column; a format in a \shortstack)
    for (const [n, b, want] of [["parbox-in-fbox", "\\fbox{\\parbox{5cm}{$$\\def\\x{new}\\x$$ \\x}} \\x", "new old old"], ["repeated-paragraph-column", "\\begin{tabular}{*{2}{p{4cm}}}$$\\def\\x{new}\\x$$ \\x & \\x\\end{tabular}", "new old old"], ["starred-l-column", "\\begin{tabular*}{5cm}{l}$$\\def\\x{new}$$ \\x\\end{tabular*} \\x", "new old"]]) { const g = (text2(b).match(/old|new/g) || []).join(" "); check("group-end-display-in-" + n, g === want, g); }
    { const h = text2("$\\substack{a\\\\ b}$ c"); check("group-end-substack-keeps-its-braces", /\\substack ?\{a\\\\ ?b\} c$/.test(h), h); }
    { const h = text2("\\shortstack{\\renewcommand{\\thesection}{Q}A\\\\ B}\\section{Hello}"); check("group-end-format-in-a-shortstack", /1 Hello/.test(h) && !/Q/.test(h), h); }
    // (\left...\right is a group: the usual spacing fix for them, whose \bgroup is closed by \aftergroup\egroup, ends with
    //  the formula, and the text and headings after it are there; unmatched, each ends with its formula;
    //  the KaTeX here says which commands it knows as the real one does: \left alone is an error)
    { const { default: katex } = await import("katex");
      setKatex((src, o) => { if (/^\\[A-Za-z]+(?:\{a\}(?:\{b\})?|\()?$/.test(src)) katex.renderToString(src, { ...o, throwOnError: true }); return src; });
      const fix = "\\let\\originalleft\\left\\let\\originalright\\right\\renewcommand{\\left}{\\mathopen{}\\mathclose\\bgroup\\originalleft}\\renewcommand{\\right}{\\aftergroup\\egroup\\originalright}", inner = "\\let\\ol\\left\\let\\oR\\right\\def\\left{\\mathinner\\bgroup\\ol}\\def\\right{\\aftergroup\\egroup\\oR}";
      const tail = " Tail \\x.\n\n\\section{North}\\label{n}\nMid \\x.\n\n\\section{South}\nSee \\ref{n}.", P = "\\left(\\def\\x{new}\\x\\right)";
      for (const [pn, pre] of [["", ""], ["-fixed", fix], ["-inner", inner]]) for (const [n, b, want] of [["inline", "$" + P + "\\x$", "new old"], ["dollars", "$$" + P + "\\x$$", "new old"], ["brackets", "\\[" + P + "\\x\\]", "new old"], ["equation", "\\begin{equation*}" + P + "\\x\\end{equation*}", "new old"], ["align", "\\begin{align*}" + P + "&=\\x\\\\ \\x&=" + P + "\\end{align*}", "new old old new"],
        ["cell", "\\begin{tabular}{l|l}$" + P + "$ & \\x\\\\ \\x & $" + P + "$\\end{tabular}", "new old old new"], ["nested", "$\\left[\\def\\x{new}\\left(\\x\\right)\\x\\right]\\x$", "new new old"], ["in-a-fraction", "$\\left(\\frac{" + P + "}{2}\\x\\right)\\x$", "new old old"], ["middle", "$\\left\\{\\def\\x{new}\\x\\middle|\\x\\right.\\x$", "new old old"], ["array", "$\\left\\{\\begin{array}{l}\\def\\x{new}\\x\\\\ \\x\\end{array}\\right.\\x$", "new old old"],
        ["no-right", "$\\left(\\def\\x{new}\\x$ \\x", "new old"], ["no-left", "$\\def\\x{new}\\x\\right)$ \\x", "new old"], ["no-delimiter", "$\\left(\\def\\x{new}\\x\\right$ \\x", "new old"], ["no-egroup", "$\\x\\bgroup\\def\\x{new}\\x$ \\x", "old new old"], ["no-egroup-in-display", "$$\\x\\bgroup\\left(\\x\\right)$$ \\x", "old old old"], ["no-egroup-in-align", "\\begin{align*}\\x&\\bgroup\\x\\\\ \\x\\end{align*} \\x", "old old old old"], ["no-left-hbox", "$\\hbox\\bgroup\\def\\x{new}$\\x$ \\x\\egroup$ \\x", "new new old"], ["definition-after-bgroup-and-brace", "$\\left(\\x\\right)\\bgroup\\x}\\def\\x{new}\\x$ \\x", "old old new old"], ["bgroup-and-brace", "$\\left(\\x\\right)\\bgroup\\def\\x{new}\\x}\\x$ \\x", "old new old old"], ["then-definition-in-a-fraction", "$\\frac{\\left(\\x\\right)\\def\\x{new}\\x}{\\x}$ \\x", "old new old old"], ["middle-then-definition", "$\\left(\\x\\middle|\\def\\x{new}\\x\\right)\\x$ \\x", "old new old old"],
        ["no-right-list", "$\\left(\\def\\x{new}\\x\\begin{itemize}\\item \\x\\end{itemize} \\x", "new old old"], ["no-egroup-in-a-user-environment", "\\newenvironment{rcase}{\\left.\\begin{aligned}}{\\end{aligned}\\right\\rbrace}$$\\begin{rcase}\\x&\\bgroup \\x\\\\ \\x\\end{rcase}$$ \\x", "old old old old"], ["no-left-bgroup-and-brace", "$\\bgroup\\def\\x{new}\\x}\\x$ \\x", "new old old"], ["no-left-brace-and-egroup", "${\\def\\x{new}\\x\\egroup\\x$ \\x", "new old old"],
        ["definition-then-middle", "$\\left(\\def\\x{new}\\x\\middle|\\x\\right)$ \\x", "new old old"], ["relax-before-delimiter", "\\def\\rz{\\relax\\rangle}$\\left(\\def\\x{new}\\x\\right\\rz\\x$ \\x", "new old old"], ["space-before-delimiter", "\\def\\sp{ }$\\left(\\def\\x{new}\\x\\right\\sp)\\x$ \\x", "new old old"], ["no-egroup-in-left", "$\\left(\\bgroup\\def\\x{new}\\x\\right)$ \\x", "new old"], ["no-right-paragraph", "$\\left(\\def\\x{new}\\x\n\n\\x", "new old"], ["no-right-in-a-fraction", "$\\frac{\\left(\\x}{2}\\x$ \\x", "old old old"], ["no-right-in-a-cell", "\\begin{tabular}{l|l}$\\left(\\x$ & \\x\\end{tabular}", "old old"], ["no-right-in-equation", "\\begin{equation*}\\left(\\x\\end{equation*} \\x", "old old"], ["no-right-in-bold", "\\textbf{$\\left(\\x\\right$ \\x}", "old old"]]) {
        const h = text2(pre + b + tail), got = (h.split("Tail")[0].replace(/middle/g, "").match(/old|new/g) || []).join(" "); check("group-end-left-right-" + n + pn, got === want && / 1 North/.test(h) && / 2 South/.test(h) && /Tail old\./.test(h) && /Mid old\./.test(h) && /See 1 ?\.$/.test(h), h);
        if (pn && !n.startsWith("no-")) { const o = (h.split("Tail")[0].match(/\\math(?:close|inner) ?\{/g) || []).length, k = (h.split("Tail")[0].match(/\\left /g) || []).length; check("group-end-left-right-balanced-" + n + pn, o === k && k > 0 && !/[be]group|not closed|\\right ?(?:\\relax ?)?\}/.test(h), h); } }
      // (a \bgroup in a box's text in a formula isn't the formula's; without its \egroup, it ends with the cell, the
      //  environment, the argument or the braces around it; ulem's \ULon has the \egroup in it)
      for (const [n, b, want] of [["text-in-a-formula", "$\\text{\\bgroup\\def\\x{new}\\x{} $\\x$ \\x\\egroup{} \\x}$ \\x", "new new new old old"],
        ["hbox-to-in-a-formula", "$\\hbox to 5cm\\bgroup\\def\\x{new}\\hfil$\\x$ \\x\\hfil\\egroup\\x$ \\x", "new new old old"],
        ["minipage-in-a-display", "\\[\\begin{minipage}{5cm}\\bgroup\\def\\x{new}$\\x$ \\x\\egroup{} \\x\\end{minipage}\\] \\x", "new new old old"],
        ["ulem-in-a-cell", "\\begin{tabular}{l|l}\\hh{\\def\\x{new}\\x}&\\x\\\\ \\x&\\x\\end{tabular} \\x", "new old old old old"],
        ["ulem-in-items", "\\begin{itemize}\\item\\hh{\\x} \\x\\item\\def\\x{new}\\hh{\\x}\\item\\x\\end{itemize} \\x", "old old new new old"],
        ["ulem-in-text-in-align", "\\begin{align*}\\x&=\\text{\\hh{\\x}}\\\\ \\x&=\\x\\end{align*} \\x", "old old old old old"],
        ["no-egroup-in-a-cell", "\\begin{tabular}{l|l}\\bgroup\\def\\x{new}\\x&\\x\\\\ \\bgroup\\def\\x{new}\\x\\\\ \\x\\end{tabular} \\x", "new old new old old"],
        ["no-egroup-in-the-last-cell", "\\begin{tabular}{l|l}\\x&\\bgroup\\def\\x{new}\\x\\end{tabular} \\x", "old new old"], ["no-egroup-in-a-new-environment", "\\newenvironment{own}{A}{B}\\begin{own}\\bgroup\\def\\x{new}\\x\\end{own} \\x", "new old"],
        ["and-brace-in-begingroup", "\\begingroup\\def\\x{new}\\bgroup\\def\\x{old}\\x}\\x\\endgroup{} \\x", "old new old"], ["no-egroup-in-a-heading", "\\section*{\\bgroup\\def\\x{new}\\x} \\x", "new old"],
        ["no-egroup-in-an-environment", "\\begin{center}\\bgroup\\def\\x{new}\\x\\end{center} \\x", "new old"],
        ["let-next", "\\newcommand\\zz{\\bgroup\\bf\\let\\next=}{\\def\\x{new}A \\zz{w} \\x} \\x", "new old"], ["let-next-in-a-parbox", "\\newcommand\\zz{\\bgroup\\bf\\let\\next=}\\fbox{\\parbox{3cm}{\\def\\x{new}A \\zz{w} \\x}} \\x", "new old"],
        ["let-next-in-a-cell", "\\newcommand\\zz{\\bgroup\\bf\\let\\next=}\\begin{tabular}{l|l}{\\def\\x{new}\\zz{w} \\x}&\\x\\\\ \\zz{w}&\\x\\end{tabular} \\x", "new old old old"], ["centering-in-a-cell", "\\begin{tabular}{p{3cm}|l}\\bgroup\\centering\\def\\x{new}\\x\\\\ \\x\\egroup&\\x\\\\ \\x&\\x\\end{tabular} \\x", "new new old old old old"],
        ["centering-ends-in-a-cell", "\\begin{tabular}{p{3cm}|l}\\bgroup\\centering A\\egroup\\def\\x{new}\\x\\\\ \\x&\\x\\end{tabular} \\x", "new old old old"], ["halign-in-a-cell", "\\begin{tabular}{l|l}\\vbox\\bgroup\\def\\x{new}\\halign\\bgroup#&#\\cr\\x&\\x\\cr\\x&\\x\\cr\\egroup\\egroup&\\x\\end{tabular} \\x", "new new new new old old"]]) {
        const h = text2("\\newcommand\\hh{\\bgroup\\markoverwith{\\rule{2pt}{1pt}}\\ULon}" + b + tail), got = (h.split("Tail")[0].match(/old|new/g) || []).join(" ");
        check("group-end-bgroup-" + n, got === want && / 1 North/.test(h) && / 2 South/.test(h) && /Tail old\./.test(h) && !/not closed|ULon|markoverwith|&/.test(h.replace(/&=|\\halign.*?\\cr old/g, "")), h); }
      // (each leaves no group open: 255 are the most)
      for (const [n, b] of [["cells", "\\begin{tabular}{l}\\bgroup a\\end{tabular} "], ["environments", "\\begin{own}\\bgroup a\\end{own} "]]) { const h = text2("\\newenvironment{own}{A}{B}" + b.repeat(300) + tail); check("group-end-bgroup-300-" + n, /Tail old\./.test(h) && !/stopped/.test(h), h.slice(0, 200)); }
      check("group-end-ulem-300-times", /Tail old/.test(text2("\\newcommand\\hh{\\bgroup\\markoverwith{x}\\ULon}" + "w \\hh{q}\n\n".repeat(300) + tail)), "");
      // (and drawn by the real KaTeX: each row of an alignment keeps its number)
      setKatex(katex.renderToString, katex.__renderToHTMLTree);
      for (const [pn, pre] of [["", ""], ["-fixed", fix], ["-inner", inner]]) {
        const h = new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n" + pre + "\n\\begin{document}\n\\begin{align}a&=\\left(b\\right)\\label{x}\\\\c&=\\left[d\\middle|e\\right]\\label{y}\\end{align}\\begin{equation}z\\label{z}\\end{equation}\n\nSee \\ref{x} \\ref{y} \\ref{z}.\n\\end{document}\n", { cold: true }).chunks.join("");
        check("group-end-left-right-numbers" + pn, /See (?:<[^>]+>)*1(?:<[^>]+>|\s)*2(?:<[^>]+>|\s)*3(?:<[^>]+>)*\./.test(h) && !/katex-error|#cc0000/.test(h), h.slice(-400)); }
      setKatex((src) => src); }
    // (a $ before \verb: \verb still reads its text from the line)
    for (const [n, b, want] of [["", "A $\\verb|a%b|$ B", /A \\texttt\{a\\%b\} B/], ["-braces", "A $\\verb|a}b|=1$ and $\\verb|{|$ then $c$ B", /and \\texttt\{\\\{\} then c B/], ["-let", "\\let\\D=$A \\D\\verb|a%b|\\D{} B", /A \\texttt\{a\\%b\} B/], ["-next-line", "A $%\n\\verb|a%b|$ B", /a\\%b\} B/], ["-cell", "\\begin{tabular}{l|l}$\\verb|&|$ & B\\end{tabular}", /\\& ?\} B/]]) { const h = text2(b); check("group-end-dollar-before-verb" + n, want.test(h) && !/not closed/.test(h), h); }
    // (a $$ over lines and after names; a line's end or a blank line between is none)
    for (const [n, b, want] of [["comment", "$%\n  $\\def\\x{new}\\x$$ \\x", "new old"], ["names-over-lines", "\\let\\D=$\\D \n \\D\\def\\x{new}\\x\\D\\D \\x", "new old"], ["names-with-spaces", "\\let\\D=$\\D  \\D\\def\\x{new}\\x\\D \\D{} \\x", "new old"], ["a-blank-line", "$%\n\n$\\def\\x{new}\\x$ $a$ \\x", "new old"], ["two-dollars-apart", "$ $\\def\\x{new}\\x{} $a$ \\x", "new new"]]) { const g = (text2(b).match(/old|new/g) || []).join(" "); check("group-end-display-by-" + n, g === want, g); }
    // (\bgroup and \egroup in a column's insertions)
    for (const [n, b, want] of [["spec", "\\begin{tabular}{>{\\bgroup\\bfseries}l<{\\egroup}r}a & b\\\\ d & e\\end{tabular} \\x", "a b d e old"], ["multicolumn", "\\begin{tabular}{ll}\\multicolumn{1}{>{\\bgroup\\bfseries}c<{\\egroup}}{A} & b\\end{tabular}", "A b"], ["starred", "\\begin{tabular*}{5cm}{>{\\bgroup\\bfseries}l<{\\egroup}r}a & b\\end{tabular*}", "a b"]]) { const h = text2(b); check("group-end-bgroup-in-a-column-" + n, h === want, h); }
    // (many braces too many, or unmatched brackets, take time in proportion)
    { const t = (k, b) => { const d = doc2("\\begin{center}" + b.repeat(k) + "\\end{center}"); let m = 1e9; for (let i = 0; i < 3; i++) { const a = performance.now(); new Engine().update(d, { cold: true }); m = Math.min(m, performance.now() - a); } return m; };
      for (const [n, b] of [["braces", "a {b} } "], ["brackets", "a]{b & c} "]]) { const a = t(2000, b), c = t(20000, b); check("group-end-extra-" + n + "-in-proportion", c < 25 * a + 50, [a, c]); } }
    const u = text2("\\url|a$b| c"); check("group-end-url-bars-text", u === "a$b c", u);
    const v = ["\\url|a$b c$ d", "\\url|{a}$b$| d"].map((b) => text2(b + "\n\nTail \\x.")); check("group-end-url-bars-not-an-address", v.every((h) => /d Tail old\.$/.test(h)) && /^\| ?ab c d/.test(v[0]) && /^\| ?ab\| d/.test(v[1]), v);
    const c = text2("\\def\\s{\\aftergroup\\x}\\begin{figure}\\caption{A\\aftergroup\\s} B\\end{figure}"); check("group-end-twice-in-a-caption", /A\s*old\s+B/.test(c), c);
    const m = text2("\\title{T}\\author{\\begingroup A}\\maketitle Body \\textbf{\\begingroup b} text."); check("group-end-begingroup-left-in-an-argument", /A.*Body b text\./.test(m), m); }
  // (left open in an environment of the document's own: the text after it is text)
  { const got = all(new Engine().update(doc("\\newenvironment{nt}{\\itshape}{}\\begin{nt}cost 5$ a\\end{nt} after $b$ end"), { cold: true })); check("formula-not-closed-in-own-environment", /not closed\s+after\s+b\s+end/.test(got), got); }
}
{
  // source positions (sync): each chunk's pos is the offset of the line where it begins; after an edit above them
  // (incremental: the later units' events are reused), the positions follow the text
  {
    const paras = Array.from({ length: 400 }, (_, k) => "Paragraph number " + k + " with some words in it.");
    const text = "\\documentclass{article}\n\\begin{document}\n\\section{Start}\n" + paras.join("\n\n") + "\n\\end{document}\n";
    const eng = new Engine();
    const where = (r, t, word) => { const k = r.chunks.findIndex((c) => c.includes(word)); return { k, pos: k >= 0 ? r.chunkPos[k] : -2, want: t.indexOf(word) }; };
    const r1 = eng.update(text);
    const a = where(r1, text, "Paragraph number 300 "), b = where(r1, text, "Start");
    check("pos-aligned", Array.isArray(r1.chunkPos) && r1.chunkPos.length === r1.chunks.length, { n: r1.chunks.length, p: r1.chunkPos?.length });
    check("pos-paragraph", a.k >= 0 && a.pos === a.want, a);
    check("pos-heading", b.k >= 0 && b.pos === text.indexOf("\\section{Start}"), b);
    // (the test review's N12: a page break's chunk begins where its \newpage is)
    {
      const t = "\\documentclass{article}\n\\begin{document}\nFirst words.\n\n\\newpage\nSecond words.\n\\end{document}\n";
      const r = new Engine().update(t), k = r.chunks.findIndex((c) => c === NEWPAGE);
      check("pos-newpage", k > 0 && r.chunkPos[k] === t.indexOf("\\newpage") && r.chunkPos[k + 1] === t.indexOf("Second words."), { k, pos: r.chunkPos[k], want: t.indexOf("\\newpage"), next: r.chunkPos[k + 1], chunks: r.chunks.length });
    }
    const text2 = text.replace("Paragraph number 0 ", "Inserted words here.\n\nParagraph number 0 ");
    const r2 = eng.update(text2);
    const c = where(r2, text2, "Paragraph number 300 "), d = where(r2, text2, "Inserted words");
    check("pos-after-edit", c.k >= 0 && c.pos === c.want && d.pos === d.want, { c, d, mode: r2.stats.mode, reused: r2.stats.reused });
    check("pos-edit-reused-units", r2.stats.reused > 0, { mode: r2.stats.mode, reused: r2.stats.reused });
    const text3 = text2.replace("Inserted words here.\n\n", "");
    const r3 = eng.update(text3);
    const e = where(r3, text3, "Paragraph number 300 ");
    check("pos-after-delete", e.k >= 0 && e.pos === e.want, { e, mode: r3.stats.mode });
  }
}

// ---- boxclass.mjs: the page test's box class; the packet's frozen BOXCLASS wins over an inherited LATEX_BOX_CLASS
check("box-file-wins-timing", boxClass("build", "timing\n").box === "timing" && /ignored/.test(boxClass("build", "timing\n").note), boxClass("build", "timing\n"));
check("box-file-wins-build", boxClass("timing", "build\n").box === "build" && /ignored/.test(boxClass("timing", "build\n").note), boxClass("timing", "build\n"));
check("box-file-same-env", boxClass("timing", "timing").box === "timing" && boxClass("timing", "timing").note === "", null);
check("box-file-bad-refused-even-with-env", !!boxClass("timing", "fast\n").error && !boxClass("timing", "fast\n").box, boxClass("timing", "fast\n"));
check("box-no-file-env", boxClass("build", null).box === "build" && boxClass("timing", null).box === "timing", null);
check("box-none-refused", !!boxClass(undefined, null).error && !!boxClass("", null).error && !!boxClass("fast", null).error, null);

// ---- boot.ts: the editor has no host list: it is on wherever a build has it (William, Nov 2 2026 and Dec 17); the
// guard against its return is test-latex-app's (the page on 127.0.0.1) and test-cli-assets' (the CLI's page)
// (the desktop app: the flag only its desktop build sets (app/src-tauri/src/lib.rs, cfg(desktop)); not the phone apps
// (window.__TAURI__ alone), not the CLI's page on the same 127.0.0.1 (neither), not a flag without the app's bridge)
const T = {};
check("desktop-app-flag", desktopApp({ __TAURI__: T, __SB_DESKTOP_APP__: true }) && !desktopApp({ __TAURI__: T }) && !desktopApp({ __SB_DESKTOP_APP__: true }) && !desktopApp({}) && !desktopApp({ __TAURI__: T, __SB_DESKTOP_APP__: "true" }) && !desktopApp({ __TAURI__: T, __SB_DESKTOP_APP__: 1 }), null);
check("app-run-why", /desktop app/.test(APP_NO_RUN) && /sagebrush\.space/.test(APP_NO_RUN), APP_NO_RUN);
// (Run's sandbox, index.html texSandbox (#4317): the runner's worker with the runner; in the desktop app without it, the
// app's engine, never the browser runner's worker; neither: none. The runner wins, and the kernel is the page's in both)
{
  const WK = class WK {}, RW = class RW {}, AW = class AW {}, W = { WorkerKernel: WK, RunnerWorker: RW, AppTexWorker: AW };
  const runner = texSandboxFor({ runner: true, desktop: false }, W), both = texSandboxFor({ runner: true, desktop: true }, W);
  const app = texSandboxFor({ runner: false, desktop: true }, W), none = texSandboxFor({ runner: false, desktop: false }, W);
  check("tex-sandbox-runner", runner?.WorkerKernel === WK && runner?.RunnerWorker === RW && Object.keys(runner).length === 2, runner && Object.keys(runner));
  check("tex-sandbox-runner-wins", both?.WorkerKernel === WK && both?.RunnerWorker === RW, both && Object.keys(both));
  check("tex-sandbox-desktop-app-engine", app?.WorkerKernel === WK && app?.RunnerWorker === AW && app?.RunnerWorker !== RW && Object.keys(app).length === 2, app && String(app.RunnerWorker?.name));
  check("tex-sandbox-none", none === null, none);
  // (the page chooses with it, not a copy of its own: the mutation of #4317 then fails here)
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  check("tex-sandbox-page-uses-it", /const texSandbox = \(\) => texSandboxFor\(\{ runner: !!RUNNER, desktop: desktopApp\(\) \}, \{ WorkerKernel, RunnerWorker, AppTexWorker \}\);/.test(page), null);
}
// (the app self-test's LaTeX checks, web/notebook/selftest-latex.js: none outside the desktop app, so a phone's report has
// none; in it, its four rows, named as the desktop report's judge requires them, app/selftest/android-report.py DESKTOP)
const judgeNames = [...(/DESKTOP = \[([\s\S]*?)\]/.exec(readFileSync(new URL("../../app/selftest/android-report.py", import.meta.url), "utf8"))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
check("selftest-latex-phone-none", (await latexChecks({ desktop: false, on: true, menu: null, ws: null })).length === 0 && (await latexChecks({ on: true, menu: null, ws: null })).length === 0, null);
const deskRows = await latexChecks({ desktop: true, on: false, menu: null, ws: null });
check("selftest-latex-desktop-rows", deskRows.length === 4 && deskRows.every((r, i) => r[0] === LATEX_CHECKS[i] && r[1] === false), deskRows);
// (\numexpr where a number is read, each value as pdfLaTeX prints it: e-TeX's rounding, x*y/z whole, its end, 0 past TeX's numbers)
{
  const nx = [["7/2", 4], ["-7/2", -4], ["7/-2", -4], ["5/3*2", 4], ["2*3/4", 2], ["100000*100000/50000", 200000], ["100000*100000", 0], ["1+(100000*100000)", 0], ["1/0", 0], ["1/0+5", 0], ["100000*100000*0+5", 0], ["2147483647+1", 0], ["-2147483647", -2147483647],
    [" ( 1 + 2 ) * 3 - 4", 5], ["10-2-3", 5], ["5-2+3", 6], ["-2147483647-1", 0], ["2+3*4", 14], ["\\value{q}*2", -14], ["-\\value{q}", 7], ["1+\\numexpr2*3\\relax*2", 13], ["`A+\"F", 80], ["((2))", 2]];
  const out = (b) => new Engine().update("\\documentclass{article}\\newcounter{q}\\newcounter{x}\\setcounter{q}{-7}\\begin{document}" + b + "\\end{document}", { cold: true }), txt = (r) => r.chunks.join("").replace(/<[^>]+>/g, "").trim();
  const got = nx.map(([e]) => txt(out("\\setcounter{x}{\\numexpr" + e + "\\relax}\\arabic{x}")));
  check("numexpr", nx.every(([, v], k) => got[k] === String(v)), got);
  const more = out("\\setcounter{x}{-\\numexpr3+4\\relax}\\arabic{x}: \\ifnum\\numexpr1+1\\relax=2 yes\\else no\\fi: \\number\\numexpr2+3 x");
  check("numexpr-around", txt(more) === "-7: yes: 5x" && !more.problems.some((x) => x.name === "numexpr"), [txt(more), more.problems]);
  // (its end by \relax's meaning, the primitive by any name, parentheses to any depth, a note's number, what TeX has as errors said, in math and the preamble too)
  const said = (r) => r.problems.filter((x) => x.kind === "expansion").map((x) => x.name.slice(10)).join(";"), deep = "(".repeat(5000) + "42" + ")".repeat(5000), over = "arithmetic overflow, read as 0";
  for (const [id, b, want, err = ""] of [
    ["relax-alias", "\\let\\endnum=\\relax\\ifnum\\numexpr2+3\\endnum=5 YES\\else NO\\fi", "YES"],
    ["constructed", "\\number\\numexpr\\csname numexpr\\endcsname2+3\\relax*4\\relax", "20"],
    ["alias", "\\let\\nx\\numexpr\\number\\numexpr\\nx2+3\\relax*4\\relax", "20"],
    ["defined", "\\ifdefined\\numexpr Y\\else N\\fi", "Y"],
    ["deep", "\\number\\numexpr" + deep + "\\relax", "42"],
    ["product-in-parentheses", "\\number\\numexpr7-(100000*(1+99999)/(2*25000)-1)*2/3\\relax", "-133326"],
    ["footnote", "A\\footnote[\\numexpr2+3]{Hello}B tail.", "A5B tail.5 Hello"],
    ["footnote-relax", "A\\footnote[\\numexpr2+3\\relax]{Hello}B tail.", "A5B tail.5 Hello"],
    ["footnotemark", "A\\footnotemark[\\numexpr2+3]B\\footnotetext[\\numexpr2*3]{Hi}C tail.", "A5BC tail.6 Hi"],
    ["by-0", "a\\number\\numexpr1/0\\relax b", "a0b", over],
    ["too-big", "\\number\\numexpr(2147483647+1)*0\\relax", "0", over],
    ["unclosed", "\\number\\numexpr((1+2 x", "3x", "a ) is missing"],
    ["in-math", "$x_{\\number\\numexpr1/0\\relax}$", null, over],
  ]) { const r = out(b); check("numexpr-" + id, (want === null || txt(r).replace(/\s+/g, " ") === want) && said(r) === err, [txt(r).slice(0, 200), r.problems.slice(0, 5)]); }
  // (before a unit or a register in a length, and after \\the: each width and text pdflatex's)
  {
    const wide = [["\\hspace{\\numexpr2+3\\relax pt}", "5.00pt"], ["\\hspace{-\\numexpr-2-3\\relax pt}", "5.00pt"], ["\\hspace{\\numexpr-2-3\\relax pt}", "-5.00pt"], ["\\hspace{\\numexpr2*\\value{q}\\relax pt}", "14.00pt"], ["\\hspace{\\the\\numexpr\\value{q}*2\\relax pt}", "14.00pt"], ["\\hskip\\numexpr2+3\\relax pt ", "5.00pt"], ["\\kern\\numexpr2 + 3 pt ", "5.00pt"],
      ["\\rule{\\numexpr20+30\\relax pt}{5pt}", "50.00pt"], ["\\hspace{\\dimexpr2pt*\\numexpr2+1\\relax\\relax}", "6.00pt"], ["\\hspace{\\dimexpr\\textwidth/\\numexpr2+3\\relax\\relax}", "20.00%"], ["\\hspace{\\numexpr3\\relax\\lx}", "9.00pt"], ["\\lx=\\numexpr4*2\\relax pt \\hspace{\\lx}", "8.00pt"], ["\\multiply\\lx by \\numexpr2+3\\relax \\hspace{\\lx}", "15.00pt"],
      ["\\hspace{\\numexpr32*65536\\relax sp}", "32.00pt"], ["\\let\\nx\\numexpr\\hspace{\\nx2+3\\relax pt}", "5.00pt"], ["\\lx=1sp \\multiply\\lx by 2097152 \\hspace{\\lx}", "32.00pt"], ["\\makeatletter\\hspace{\\numexpr\\z@+3\\relax pt}", "3.00pt"]];
    const r = wide.map(([b]) => new Engine().update("\\documentclass{article}\\newcounter{q}\\setcounter{q}{7}\\newlength{\\lx}\\setlength{\\lx}{3pt}\\begin{document}\nA{" + b + "}B\n\\end{document}", { cold: true }));
    const off = wide.map(([b, w], k) => [b, w, /width:([^;"]*)/.exec(r[k].chunks.join(""))?.[1], r[k].problems.length, txt(r[k])]).filter(([, w, g, n, t]) => g !== w || n || t !== "AB"); check("numexpr-in-a-length", off.length === 0, off);
    const the = [["\\the\\numexpr2+3\\relax B", "5B"], ["\\the\\numexpr\\value{x}*2 \\relax C", "0C"], ["\\edef\\z{\\the\\numexpr3*4\\relax}\\z{} D", "12 D"], ["\\the\\numexpr 7/2\\relax pt", "4pt"], ["\\the\\numexpr-2-3 I", "-5I"], ["\\the\\numexpr1/0\\relax x", "0x", over], ["\\makeatletter\\the\\numexpr\\z@+3\\relax", "3"], ["\\makeatletter\\the\\numexpr3+\\z@\\relax", "3"], ["\\let\\nx\\numexpr\\the\\nx2+3\\relax", "5"], ["\\the\\numexpr\\count1+1\\relax", "1"], ["\\count7=3 \\the\\numexpr\\number\\count7+\\the\\count7\\relax", "6"], ["\\the\\numexpr1\\number\\value{x} \\number\\numexpr1\\relax\\relax", "101"]].map(([b, w, e]) => { const o = out(b); return [b, w, txt(o), said(o), e]; }).filter(([, w, g, s, e]) => g !== w || (s || undefined) !== e);
    const pi = out("A\\hspace{\\numexpr2+3\\relax\\parindent}B"); check("numexpr-of-a-length-not-known-is-said", pi.problems.some((x) => x.name === "parindent"), pi.problems);
    check("numexpr-after-the", the.length === 0, the);
    // (an operand not read, a length or the page's number, is said, never a number without a word; a length with glue or \relax after it too)
    const quiet = [["\\the\\numexpr\\textwidth/65536\\relax", "\\textwidth is not"], ["\\the\\numexpr\\count0+1\\relax", "\\count is not"], ["\\number\\numexpr2+\\count0\\relax", "\\count is not"], ["\\the\\numexpr2+\\baselineskip\\relax", "\\baselineskip is not"], ["\\makeatletter\\the\\numexpr\\c@page+1\\relax", "\\c@page is not"], ["\\the\\numexpr2+x\\relax", "x is not"], ["\\hspace{\\numexpr\\textwidth/65536\\relax pt}", "\\textwidth is not"],
      ["\\hspace{\\numexpr2+3\\relax\\parindent plus 1pt}", "parindent"], ["\\hspace{\\numexpr2+3\\relax\\parindent\\relax}", "parindent"], ["\\hspace{\\parindent minus 1pt}", "parindent"],
      ["\\the\\numexpr\\number\\linewidth/65536\\relax", "\\linewidth is not"], ["\\the\\numexpr\\number\\count0+1\\relax", "\\count is not"], ["\\hspace{\\numexpr\\number\\textwidth/2\\relax sp}", "\\textwidth is not"], ["\\the\\numexpr2+(\\number\\number\\linewidth)\\relax", "\\linewidth is not"], ["\\the\\numexpr1\\number\\count0 \\number\\numexpr1\\relax\\relax", "\\count is not"], ["\\countdef\\mypage=0 \\the\\numexpr\\mypage+1\\relax", "\\mypage is not"], ["\\hspace{\\numexpr2+3\\relax\\parindent PLUS 1pt}", "parindent"], ["\\hspace{--\\numexpr2+3\\relax\\parindent plus 1pt}", "parindent"]].filter(([b, w]) => !out(b).problems.some((x) => (x.name ?? "").includes(w)));
    check("numexpr-operand-not-read-is-said", quiet.length === 0, quiet);
  }
  const bare = out("a \\numexpr b"); check("numexpr-where-no-number-is-read", bare.problems.some((x) => x.kind === "command" && x.name === "numexpr"), bare.problems);
  const pe = new Engine().update("\\documentclass{article}\\begingroup\\begin{center}\\end{quote}\\endgroup\\begin{document}x\\end{document}", { cold: true }).problems.filter((x) => x.kind === "envend"); check("envend-not-said-in-preamble", pe.length === 0, pe);
  const pre = new Engine().update("\\documentclass{article}\\newcounter{x}\\setcounter{x}{\\numexpr1/0\\relax}\\begin{document}\\arabic{x}\\end{document}", { cold: true });
  check("numexpr-in-preamble", txt(pre) === "0" && said(pre) === over, [txt(pre), pre.problems]);
}
check("selftest-latex-names-are-the-judge's", judgeNames.length === 4 && JSON.stringify(judgeNames) === JSON.stringify(LATEX_CHECKS), judgeNames);

// ---- the examples (the corpus's, scripts/latex-examples.mjs; William, Oct 29: "good tests to illustrate the breadth of editor support"): each one
// rendered by the pipeline the page uses, and its result recorded (one line each): it renders (outcome ok), with no
// command unknown to the preview and no "not finished" note, its key text shown, and what it can't do said in the
// document itself (sagetex: its code items found, not run; pythontex: the "not run" chip; tikz: the placeholder);
// the figure's image named and a real PNG
{
  setKatex((src, o) => '<span class="K' + (o.displayMode ? "D" : "I") + '">' + src.replace(/[&<>]/g, "") + "</span>");
  const want = {
    article: ["Sums of Squares", "Contents", "Theorem", "Proof"], beamer: ["A Short Talk", "Overlays", "Two columns", "A math slide"],
    sagetex: ["In this preview", "sagebrush latex run"], pythontex: ["In this preview", "Python item 2: not run"],
    matlab: ["MATLAB in LaTeX", "eig(A)"], figure: ["Figure 1", "The function"], cv: ["Ada Example", "Education", "Publications"],
    tikz: ["[tikzpicture: the axis environment", "TikZ pictures are drawn"], bibliography: ["[1]", "Diamond"], homework: ["Homework 3", "(10 points)"],
  };
  const record = [];
  for (const ex of EXAMPLES) {
    const r = new Engine().update(ex.files[0][1]);
    const h = r.chunks.join(""), text = h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    const missing = (want[ex.id] ?? ["(no expectations)"]).filter((w) => !text.includes(w));
    const res = { id: ex.id, outcome: r.stats.outcome, unknown: r.stats.unknownCommands, notFinished: (h.match(/not finished/g) || []).length, sage: r.sageItems.length, images: r.imageRefs, missing };
    record.push(res);
    let ok = res.outcome === "ok" && res.unknown === 0 && res.notFinished === 0 && missing.length === 0;
    if (ex.id === "sagetex") ok &&= res.sage === 8;
    if (ex.id === "figure") {
      const png = ex.files.find(([n]) => n === "plot.png");
      const sn = png && sniffImage(Uint8Array.from(atob(png[1]), (c) => c.charCodeAt(0)));
      ok &&= JSON.stringify(res.images) === JSON.stringify(["plot.png"]) && !!png?.[2] && !!sn?.ok && sn.mime === "image/png";
    }
    check("example-" + ex.id, ok, res);
  }
  console.log("examples:", JSON.stringify(record));
  check("examples-ten", EXAMPLES.length === 10 && new Set(EXAMPLES.map((e) => e.id)).size === 10, EXAMPLES.map((e) => e.id));
}

// ---- comments.ts (cut 1): an anchor's quote and context; located at its offsets while they hold its quote, else at
// the nearest occurrence of the quote, else nowhere (null)
{
  const T = "Let n be even. Then n squared is even. Then we are done.";
  const a = makeAnchor(T, T.indexOf("Then"), T.indexOf("Then") + 4, "Then");
  check("cm-anchor", a.quote === "Then" && a.prefix === T.slice(Math.max(0, a.start - 32), a.start) && a.suffix === T.slice(a.end, a.end + 32) && a.shown === undefined, a);
  check("cm-anchor-shown", makeAnchor(T, 0, 3, "rendered math").shown === "rendered math" && makeAnchor("x".repeat(400), 0, 400).quote.length === 300);
  check("cm-locate-frozen", JSON.stringify(locate(a, T)) === JSON.stringify({ start: a.start, end: a.end }));
  const moved = "Intro. " + T;
  check("cm-locate-nearest", JSON.stringify(locate(a, moved)) === JSON.stringify({ start: moved.indexOf("Then"), end: moved.indexOf("Then") + 4 }), locate(a, moved));
  const far = makeAnchor(T, T.lastIndexOf("Then"), T.lastIndexOf("Then") + 4);
  check("cm-locate-nearest-of-two", locate(far, "x" + T).start === ("x" + T).lastIndexOf("Then"), locate(far, "x" + T));
  check("cm-locate-gone", locate(a, "Nothing of it here.") === null);
}

// ---- gate.ts
{
  const g = new RenderGate();
  const a = g.load(); check("gate-no-send-while-loading", !g.canSend(), null);
  const b = g.load(); check("gate-stale-load-not-loaded", !g.loaded(a) && g.loaded(b) && g.canSend(), null);
  const t = g.token(); g.edit();
  check("gate-reply-other-revision", g.accept({ doc: t.doc, rev: t.rev }).patch && !g.accept({ doc: t.doc, rev: t.rev }).current && !g.accept({ doc: a.doc, rev: a.rev }).patch, null);
}

// ---- our stylesheets never style KaTeX's own classes (William, Nov 2: $n \neq 0$ with its slash below the "="; the
// preview's .rlap rule, for LaTeX's \rlap, also matched the .rlap KaTeX builds \not from): the classes the real KaTeX
// emits for math touching its boxes, against every class the preview's, the print and the standalone CSS select
{
  const { default: katex } = await import("katex");
  const { PAGE_CSS } = await import("./style.ts");
  const { readFileSync } = await import("node:fs");
  const literal = (file, name) => readFileSync(new URL(file, import.meta.url), "utf8").match(new RegExp("const " + name + " = `([^`]*)`"))?.[1] ?? "";
  const css = [PAGE_CSS, literal("./page.ts", "PRINT_CSS"), literal("../../src/latex-cli.ts", "STANDALONE_CSS")];
  const math = String.raw`a \neq b \not\in \notin \not= \not\subset \nleq \ne \boxed{x} \fbox{y} \cancel{x} \sout{x} \xrightarrow{a} \overbrace{ab}^c \sqrt[3]{x} \frac12 \binom{a}{b} \left(\frac ab\right) \widehat{xy} \vec v \overline{x} \colorbox{red}{x} \fcolorbox{red}{blue}{x} \mathbb{R} \text{hi} \operatorname{sp} \sum_{i=1}^n \int_0^1 \rlap{x} \llap{y} \mathrlap{z} \clap{z} \phantom{x} \smash{y} \raisebox{2pt}{x} \rule{1em}{1pt} \tag{1} \begin{matrix}a&b\\c&d\end{matrix} \begin{array}{|c|}a\\\hline b\end{array} \begin{cases}a\\b\end{cases} \begin{aligned}a&=b\\&=c\end{aligned} \stackrel{a}{=} \hspace{1em} \quad`;
  const emitted = new Set();
  for (const displayMode of [false, true]) for (const m of katex.renderToString(math, { displayMode, throwOnError: false, strict: false }).matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) emitted.add(c);
  const selected = new Set(css.flatMap((s) => [...s.replace(/\{[^}]*\}/g, "{}").matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1])));
  // (the wrappers on purpose: .katex's size and color, .katex-display's margins, .katex-error's color)
  const allowed = new Set(["katex", "katex-display", "katex-error"]);
  const clash = [...emitted].filter((c) => selected.has(c) && !allowed.has(c));
  check("css-not-katex-classes", emitted.has("rlap") && emitted.has("fbox") && selected.has("tex-rlap") && clash.length === 0, { clash, emitted: emitted.size });
  // (and the renderer's own boxes use the prefixed classes)
  const h = new Engine().update("\\documentclass{article}\n\\begin{document}\n\\rlap{a}\\llap{b}\\fbox{c}\\framebox[2cm]{d}\n\\end{document}\n").chunks.join("");
  check("tex-boxes-prefixed", /class="tex-rlap"/.test(h) && /class="tex-llap"/.test(h) && /class="tex-fbox"/.test(h) && !/class="(fbox|rlap|llap)[ "]/.test(h), h.slice(0, 600));
}

// ---- \input and \include (William's L4, Nov 2: silently ignored, which broke his shared macros file): found as TeX
// finds them (inputs.ts, images.ts texCandidates), read from the host's snapshot; macros from them apply everywhere
// after; a file not read is a visible note, in the body or (from the preamble) at the top; a cycle stops with a note
{
  const { engineInputs, admitInput, INPUT_BOUNDS } = await import("./inputs.ts");
  const { texCandidates } = await import("./images.ts");
  const tc = texCandidates("macros", "/ex/doc.tex"), tc2 = texCandidates("../shared/defs.tex", "/ex/doc.tex"), tc3 = texCandidates("/top", "/ex/doc.tex");
  check("tex-candidates", tc.ok && tc.paths.join() === "/ex/macros.tex,/ex/macros" && tc2.ok && tc2.paths.join() === "/shared/defs.tex" && tc3.ok && tc3.paths[0] === "/top.tex" && !texCandidates("../../x", "/ex/doc.tex").ok, [tc, tc2, tc3]);
  const enc = (t) => new TextEncoder().encode(t);
  const known = new Map([
    ["/shared/macros.tex", admitInput(enc("\\newcommand{\\RR}{\\mathbb{R}}\n\\input{../shared/more}\n"), 0, 0)],
    ["/shared/more.tex", { text: "\\newcommand{\\NN}{\\mathbb{N}}\n" }],
    ["/ex/body.tex", { text: "Included body text $\\NN$.\n" }],
    ["/ex/loop.tex", { text: "x\\input{loop}" }],
    ["/ex/nope.tex", { absent: true }], ["/ex/nope", { absent: true }],
    ["/ex/gone.tex", { absent: true }], ["/ex/gone", { absent: true }],
    ["/ex/big.tex", { why: "too large" }],
  ]);
  const ei = engineInputs("/ex/doc.tex", known);
  const doc = "\\documentclass{article}\n\\input{../shared/macros}\n\\input{gone}\n\\begin{document}\nReals $\\RR$.\n\\include{body}\n\\input{nope}\n\\input{big}\n\\input{loop}\n\\end{document}\n";
  const r = new Engine().update(doc, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, version: 1 } });
  const h = r.chunks.join("");
  check("input-macros-apply", /\\mathbb ?\{R\}/.test(h) && h.includes("Included body text") && /\\mathbb ?\{N\}/.test(h), h.slice(0, 900));
  check("input-missing-visible", h.includes("[input: nope: not found in &quot;ex/&quot;]") && h.includes("[input: big: too large]") && /Not read: \\input\{gone\}: not found in &quot;ex\/&quot;/.test(h), h.slice(0, 900));
  check("input-cycle-stopped", h.includes("an \\input cycle: stopped 16 deep") && r.stats.outcome === "ok", { outcome: r.stats.outcome, h: h.slice(-600) });
  check("input-problems", r.problems.some((p) => p.kind === "input" && p.name === "nope") && r.problems.some((p) => p.kind === "input" && p.name === "gone"), r.problems);
  check("input-refs", ["../shared/macros", "../shared/more", "body", "nope", "gone"].every((n) => r.inputRefs.includes(n)), r.inputRefs);
  // (what the host reads next: an unknown candidate, for each name, up to the first that might be it)
  const e2 = engineInputs("/ex/doc.tex", new Map([["/ex/a.tex", { absent: true }]]));
  check("input-wanted", JSON.stringify(e2.wanted(["a", "b", "../x/c.tex", "doc"])) === JSON.stringify(["/ex/a", "/ex/b.tex", "/x/c.tex"]) && e2.resolve("doc").key === "main.tex" && e2.resolve("b").why === "not read yet", e2.wanted(["a", "b", "../x/c.tex", "doc"]));
  check("input-admit", "why" in admitInput(new Uint8Array([0, 1]), 0, 0) && admitInput(enc("x"), INPUT_BOUNDS.total, 0).why === "too large" && /too many/.test(admitInput(enc("x"), 0, INPUT_BOUNDS.files).why), null);
  // (the same text, the inputs changed: expanded again from the start, with the new macro)
  const k2 = new Map(known); k2.set("/shared/more.tex", { text: "\\newcommand{\\NN}{\\mathbb{Z}}\n" });
  const ei2 = engineInputs("/ex/doc.tex", k2), eng = new Engine();
  eng.update(doc, { inputs: { files: ei.files, resolve: ei.resolve, version: 1 } });
  const r2 = eng.update(doc, { inputs: { files: ei2.files, resolve: ei2.resolve, version: 2 } });
  check("input-change-rerenders", r2.stats.mode === "cold" && /\\mathbb ?\{Z\}/.test(r2.chunks.join("")), r2.stats.mode);
  // A value of the state that is a string is compared as one: \frontmatter made \mainmatter changes every chapter after it
  // (the text after the edit was kept as it was, its chapters numbered as before)
  {
    const doc = (m) => "\\documentclass{book}\n\\begin{document}\n\\chapter{Zero}\nText.\n\n" + m + "\nWords.\n\n\\chapter{One}\nMore.\n\n\\chapter{Two}\nEnd.\n\\end{document}\n";
    const heads = (r) => r.chunks.join("\n").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").match(/(?:Chapter \d+ )?(?:Zero|One|Two)/g)?.join("; "), cold = (m) => heads(new Engine().update(doc(m), { cold: true }));
    const e = new Engine(); e.update(doc("\\frontmatter"), { cold: true });
    const got = ["\\mainmatter", "\\backmatter", "\\mainmatter", "\\frontmatter"].map((m) => heads(e.update(doc(m))));
    check("string-state-after-an-edit", got[0] === "Chapter 1 Zero; Chapter 2 One; Chapter 3 Two" && got[1] === "Chapter 1 Zero; One; Two" && got[2] === got[0] && got[3] === got[1] && got[0] === cold("\\mainmatter") && got[1] === cold("\\backmatter"), got);
    // (a \let of a symbol to another; a definition made again in a group, the one before it back after the group)
    setKatex((src) => src);
    const seq = (...ds) => { const en = new Engine(), f = (r) => r.chunks.join("\n").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); let r; ds.forEach((d, i) => { r = en.update("\\documentclass{article}\n\\begin{document}\n" + d + "\n\\end{document}\n", { cold: !i }); }); return [f(r), f(new Engine().update("\\documentclass{article}\n\\begin{document}\n" + ds.at(-1) + "\n\\end{document}\n", { cold: true }))]; };
    const sym = seq(...["\\vartheta", "\\Theta"].map((x) => "\\section{A}\n\\let\\theta" + x + "\nText.\n\\section{B}\nAngle $\\theta$.")), loc = seq(...[["one", ""], ["two", ""], ["two", " \\thefoo."]].map(([v, u]) => "\\section{A}\n\\def\\thefoo{" + v + "} text\n\\section{B}\n{\\def\\thefoo{x}} text\n\\section{C}\nend" + u));
    check("symbol-let-after-an-edit", sym[0] === sym[1] && /Theta/.test(sym[0]) && !/vartheta/.test(sym[0]), sym);
    check("group-restores-the-edited-definition", loc[0] === loc[1] && /end two\./.test(loc[0]), loc);
    const t0 = performance.now(), sv = new Engine().update("\\documentclass{article}\n\\usepackage{shortvrb}\n\\begin{document}\n" + "\\MakeShortVerb{\\|}\\DeleteShortVerb{\\|}\n".repeat(8000) + "Last\n\\end{document}\n", { cold: true });
    check("short-verbs-made-again", /Last/.test(sv.chunks.join("")) && performance.now() - t0 < 2500, Math.round(performance.now() - t0));
    // (what the units after a checkpoint read is kept once for the document, not once for each unit: 200 headings before
    //  2,000 definitions in groups took 400,000 entries for one edit)
    {
      const big = (w) => "\\documentclass{article}\n\\begin{document}\n" + Array.from({ length: 200 }, (_, i) => "\\section*{A}\n" + (i === 5 ? w : "Text") + ".\n").join("\n") + "\n" + Array.from({ length: 2000 }, (_, i) => "{\\def\\thelocal" + String(i).replace(/\d/g, (d) => "abcdefghij"[d]) + "{x}}").join("\n") + "\nEnd.\n\\end{document}\n";
      const en = new Engine(), add = Set.prototype.add; let n = 0, r; en.update(big("Word"), { cold: true });
      Set.prototype.add = function (x) { n++; return add.call(this, x); };
      try { r = en.update(big("Work")); } finally { Set.prototype.add = add; }
      check("an-edit-keeps-later-reads-once", n < 40000 && r.chunks.join("") === new Engine().update(big("Work"), { cold: true }).chunks.join(""), n);
    }
    const s = (v) => PMap.empty().set("k", v);
    check("string-state-hash", !s("front").hashEquals(s("main")) && s("main").hashEquals(s("ma" + "in")) && !s("").hashEquals(s("x")) && s("a").set("k", "b").hashEquals(s("b")), "");
  }
}

// ---- starred references, hyperref's \ref*{key} (and \pageref*, \autoref*, \nameref*, cleveref's \cref*): the same text
// as the plain form, without a link, as pdflatex with hyperref prints this source ("Theorem 1 (Hypothesis 1)", "A: 1. C: 1.
// D: 1*. E: ??. F: Sec."); the "*" never taken for the key, and one after the argument left as text
{
  const DOC = "\\documentclass{article}\n\\usepackage{amsthm,hyperref}\n\\newtheorem{theorem}{Theorem}\n\\newtheorem{hypothesis}{Hypothesis}\n\\begin{document}\n" +
    "\\section{Sec}\\label{s}\n\\begin{hypothesis}\\label{h}A hypothesis.\\end{hypothesis}\n\\begin{theorem}[Hypothesis~\\ref*{h}]Its proof.\\end{theorem}\n" +
    "\\begin{equation}\\label{e}x=1\\end{equation}\n" +
    "A: \\ref*{h}. C: \\ref{h}. D: \\ref{h}*. E: \\ref*{nokey}. F: \\nameref*{s}.\n\\end{document}\n";
  const r = new Engine().update(DOC, { cold: true }), h = r.chunks.join(""), t = h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  check("ref-star-text", /Theorem 1 \(Hypothesis 1\)/.test(t) && /A: 1\. C: 1\. D: 1\*\. E: \?\?\. F: Sec\./.test(t), t.slice(t.indexOf("Theorem"), t.indexOf("Theorem") + 160));
  const links = [...h.matchAll(/<a class="ref"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
  check("ref-star-no-link", JSON.stringify(links) === JSON.stringify(["1", "1"]), links);
  check("ref-star-no-key-star", !/\*\s*\?\?|\?\? ?h|\?\? ?e\b/.test(t) && !r.problems.some((p) => /\*/.test(p.name ?? "")), t.slice(0, 300));
  // (natbib's \cite*, \citet*, \citep*: their "*" read, never the key, and still linked, as pdflatex with natbib and
  //  hyperref links them)
  const NAT = "\\documentclass{article}\n\\usepackage[numbers]{natbib}\n\\usepackage{hyperref}\n\\begin{document}\nA \\cite*{k}. B \\citet*{k}. C \\citep*{k}.\n\\begin{thebibliography}{1}\n\\bibitem[Knuth(1984)]{k} D. Knuth.\n\\end{thebibliography}\n\\end{document}\n";
  const hn = new Engine().update(NAT, { cold: true }).chunks.join("");
  const citeLinks = (hn.match(/<a href="#bib-1">/g) || []).length;
  check("cite-star-linked", citeLinks === 3 && !/class="missing">\*</.test(hn) && !/>\*</.test(hn), { citeLinks, t: hn.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").slice(0, 160) });
}

// ---- an accent before a font command with its argument, unbraced: $\bar\F_q$ with \newcommand{\F}{\mathbb F} (TeX
// takes the macro as \bar's one-token argument; the preview has expanded it), and $\bar\mathbb F_q$ written out (plain
// LaTeX takes it; amsmath refuses it): typeset as TeX reads them, \bar{\mathbb{F}}, where KaTeX alone refuses them. A
// font command as the argument brings its own (\mathbf\mathit x), and the pairs inside an argument are braced too
// (\bar\mathrm{\hat\mathcal O}), at most ACCENT_NEST deep; a source TeX would refuse is left as written
{
  const { braceAccentFonts, ACCENT_NEST } = await import("./engine/render.mjs");
  const cases = [["\\bar\\mathbb F_q", "\\bar{\\mathbb{F}}_q"], ["\\hat\\mathcal O", "\\hat{\\mathcal{O}}"], ["\\tilde\\mathrm{x}", "\\tilde{\\mathrm{x}}"],
    ["x\\in \\bar \\mathbb F_g^\\times", "x\\in \\bar{\\mathbb{F}}_g^\\times"], ["\\overline\\mathbb{Q}", "\\overline{\\mathbb{Q}}"], ["\\bar\\mathbf\\alpha", "\\bar{\\mathbf{\\alpha}}"],
    ["\\bar\\mathbb F\\hat\\mathcal O", "\\bar{\\mathbb{F}}\\hat{\\mathcal{O}}"], ["\\vec\\boldsymbol v", "\\vec{\\boldsymbol{v}}"],
    ["\\bar\\mathrm{\\hat\\mathcal O}", "\\bar{\\mathrm{\\hat{\\mathcal{O}}}}"], ["\\bar\\mathbf\\mathit x", "\\bar{\\mathbf{\\mathit{x}}}"], ["\\bar\\mathbf\\mathit\\mathrm{y}", "\\bar{\\mathbf{\\mathit{\\mathrm{y}}}}"],
    ["x^{\\hat\\mathcal O_K}", "x^{\\hat{\\mathcal{O}}_K}"],
    ["\\bar{\\mathbb F}_q", "\\bar{\\mathbb F}_q"], ["\\barx\\mathbb F", "\\barx\\mathbb F"], ["\\bar\\mathbbx F", "\\bar\\mathbbx F"], ["\\bar\\mathbb", "\\bar\\mathbb"],
    ["\\bar\\mathbb{F", "\\bar\\mathbb{F"], ["\\bar\\mathbb ^2", "\\bar\\mathbb ^2"], ["\\bar\\mathbb{\\{F\\}}", "\\bar{\\mathbb{\\{F\\}}}"], ["\\bar\\mathbb{\\{}x", "\\bar{\\mathbb{\\{}}x"], ["a+b", "a+b"]];
  const bad = cases.filter(([a, b]) => braceAccentFonts(a) !== b).map(([a, b]) => [a, b, braceAccentFonts(a)]);
  check("accent-font-braced", bad.length === 0, bad);
  // (deeper than ACCENT_NEST: left as written past it, in a bounded time, never a thrown stack overflow)
  const deep = "\\bar\\mathrm{".repeat(5000) + "x" + "}".repeat(5000);
  const t0 = performance.now(); let deepOk = true, dr = "";
  try { dr = braceAccentFonts(deep); } catch { deepOk = false; }
  check("accent-font-depth-bound", deepOk && performance.now() - t0 < 1000 && (dr.match(/\\bar\{/g) || []).length === ACCENT_NEST + 1, { ok: deepOk, n: (dr.match(/\\bar\{/g) || []).length });
  // (in the preview, with the real KaTeX for these rows: each drawn as its fully braced form is, no error, no problem
  //  for check; the stub put back after)
  const { default: katex } = await import("katex");
  setKatex((src, o) => katex.renderToString(src, o));
  try {
    const drawn = (h) => [...h.matchAll(/<span class="katex-html"[\s\S]*?<\/span><\/span><\/span>/g)].map((m) => m[0]).join("|");
    const one = (m, pre = "") => { const r = new Engine().update("\\documentclass{article}\n\\usepackage{amssymb}\n" + pre + "\\begin{document}\n$" + m + "$\n\\end{document}\n", { cold: true }); const h = r.chunks.join(""); return { d: drawn(h), err: /katex-error/.test(h), p: r.problems }; };
    const pairs = cases.slice(0, 12).map(([a, b]) => [a, one(a), one(b)]);
    pairs.push(["\\bar\\F_q (a macro)", one("\\bar\\F_q", "\\newcommand{\\F}{\\mathbb F}\n"), one("\\bar{\\mathbb{F}}_q")]);
    const off = pairs.filter(([, x, y]) => !x.d || x.d !== y.d || x.err || y.err || x.p.some((p) => p.kind === "math")).map(([a, x, y]) => [a, x.err, y.err, x.d.slice(0, 60), y.d.slice(0, 60)]);
    check("accent-font-typeset", off.length === 0, off);
  } finally { setKatex((src) => src); }
}

// ---- enumitem's options on a list: label= (with \arabic*, \alph*, \Alph*, \roman*, \Roman*), ref= and start= read,
// the rest (spacing, nosep) accepted; none of it shown as text; each item's label, and what \ref gives, as pdflatex
// with enumitem gives them for this source (checked): (i), (C6), "A" by ref=, a)a under a list of enumitem's label
{
  const DOC = "\\documentclass{article}\n\\usepackage{enumitem}\n\\begin{document}\n" +
    "\\begin{enumerate}[label=\\textup{(\\roman*)},leftmargin=*]\n\\item\\label{a1} A1.\n\\item\\label{a2} A2.\n\\end{enumerate}\n" +
    "\\begin{enumerate}[label=(C\\arabic*),start=6,leftmargin=*]\n\\item\\label{c6} C6.\n\\item\\label{c7} C7.\n\\end{enumerate}\n" +
    "\\begin{enumerate}[label=\\Alph*.,ref=\\Alph*]\n\\item\\label{b1} B1.\n\\end{enumerate}\n" +
    "\\begin{enumerate}[label=\\Roman*)]\n\\item R1.\n\\item R2.\n\\end{enumerate}\n" +
    "\\begin{enumerate}[label=\\alph*),nosep]\n\\item\\label{n1} N1.\n  \\begin{enumerate}\n  \\item\\label{n1a} N1a.\n  \\end{enumerate}\n\\end{enumerate}\n" +
    "\\begin{enumerate}[nosep]\n\\item\\label{p1} P1.\n\\end{enumerate}\n" +
    "\\begin{itemize}[label=--]\n\\item Dash.\n\\end{itemize}\n" +
    "\\begin{enumerate}[label=\\textbf{Step \\arabic*.}]\n\\item\\label{s1} S1.\n\\end{enumerate}\n" +
    "Refs: \\ref{a1}, \\ref{a2}, \\ref{c6}, \\ref{c7}, \\ref{b1}, \\ref{n1}, \\ref{n1a}, \\ref{p1}, \\ref{s1}.\n\\end{document}\n";
  const r = new Engine().update(DOC, { cold: true }), h = r.chunks.join("");
  const lbls = [...h.matchAll(/<span class="lbl">([\s\S]*?)<\/span>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
  check("enumitem-labels", JSON.stringify(lbls) === JSON.stringify(["(i)", "(ii)", "(C6)", "(C7)", "A.", "I)", "II)", "a)", "(a)", "1.", "–", "Step 1."]), lbls);
  check("enumitem-bold-label", /<span class="lbl"><b>Step 1\.<\/b><\/span>/.test(h), h.slice(h.indexOf("Step"), h.indexOf("Step") + 80));
  const refs = h.replace(/<[^>]+>/g, "").match(/Refs: [^\n]*/)?.[0].replace(/\s+/g, " ");
  check("enumitem-refs", refs === "Refs: (i), (ii), (C6), (C7), A, a), a)a, 1, Step 1..", refs);
  check("enumitem-options-not-shown", !/label=|leftmargin|nosep|start=/.test(h.replace(/<[^>]+>/g, "")) && !/class="unk"/.test(h) && !r.problems.some((p) => p.kind === "command"), r.problems.slice(0, 4));
  // (references four levels deep, as LaTeX composes them, \p@enumN\theenumN, with enumitem's \theenum: under label=
  //  and under ref=, a custom level between, and plain; the expected line is pdflatex's for this source, two passes)
  const DEEP = "\\documentclass{article}\n\\usepackage{enumitem}\n\\begin{document}\n\\begin{enumerate}[label=T\\arabic*)]\n\\item\\label{t1} a\n \\begin{enumerate}\n \\item\\label{t2} b\n  \\begin{enumerate}\n  \\item\\label{t3} c\n   \\begin{enumerate}\n   \\item\\label{t4} d\n   \\end{enumerate}\n  \\end{enumerate}\n \\end{enumerate}\n\\end{enumerate}\n\\begin{enumerate}[ref=Q\\arabic*]\n\\item\\label{q1} a\n \\begin{enumerate}\n \\item\\label{q2} b\n  \\begin{enumerate}\n  \\item\\label{q3} c\n   \\begin{enumerate}\n   \\item\\label{q4} d\n   \\end{enumerate}\n  \\end{enumerate}\n \\end{enumerate}\n\\end{enumerate}\n\\begin{enumerate}[label=T\\arabic*)]\n\\item\\label{m1} a\n \\begin{enumerate}[label=S\\alph*)]\n \\item\\label{m2} b\n  \\begin{enumerate}\n  \\item\\label{m3} c\n  \\end{enumerate}\n \\end{enumerate}\n\\end{enumerate}\n\\begin{enumerate}\n\\item\\label{p1} a\n \\begin{enumerate}\n \\item\\label{p2} b\n  \\begin{enumerate}\n  \\item\\label{p3} c\n   \\begin{enumerate}\n   \\item\\label{p4} d\n   \\end{enumerate}\n  \\end{enumerate}\n \\end{enumerate}\n\\end{enumerate}\nRefs: \\ref{t1}; \\ref{t2}; \\ref{t3}; \\ref{t4}; \\ref{q1}; \\ref{q2}; \\ref{q3}; \\ref{q4}; \\ref{m1}; \\ref{m2}; \\ref{m3}; \\ref{p1}; \\ref{p2}; \\ref{p3}; \\ref{p4}.\n\\end{document}\n";
  const deep = new Engine().update(DEEP, { cold: true }).chunks.join("").replace(/<[^>]+>/g, "").match(/Refs: [^\n]*/)?.[0].replace(/\s+/g, " ").trim();
  check("enumitem-refs-deep", deep === "Refs: T1); T1)a; T1)(a)i; T1)(a)iA; Q1; Q1a; Q1(a)i; Q1(a)iA; T1); Sa); T1)(Sa))i; 1; 1a; 1(a)i; 1(a)iA.", deep);
  // (the astronomy classes' journal abbreviations, as their .bbl files use them (\apj, \aap, \mnras): unknown commands,
  //  grey chips in every reference, before. Each class's own forms, as pdflatex prints them (mnras "Phys. Rev. D", AASTeX
  //  "PhRvD"); under another class they are undefined, as in LaTeX, and said)
  {
    const one = (cls) => new Engine().update("\\documentclass{" + cls + "}\n\\begin{document}\nIn \\apj, \\apjl, \\aap\\ and \\mnras; \\prd, \\na.\n\\end{document}\n", { cold: true });
    const txt = (r) => r.chunks.join("").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    const mn = one("mnras"), aas = one("aastex631"), art = one("article");
    check("astronomy-journal-abbreviations-mnras", txt(mn) === "In ApJ, ApJ, A&A and MNRAS; Phys. Rev. D, New Astron..", txt(mn));
    check("astronomy-journal-abbreviations-aastex", txt(aas) === "In ApJ, ApJL, A&A and MNRAS; PhRvD, NewA.", txt(aas));
    // (the unversioned aastex class is AASTeX 5.x, whose forms differ from 6's (pdflatex: "ApJ, Phys. Rev. D."): not given
    //  AASTeX 6's, said as unknown as before; aastex62 and aastex701 take AASTeX 6's)
    {
      const old = one("aastex"), a62 = one("aastex62"), a701 = one("aastex701");
      check("astronomy-journal-abbreviations-not-aastex6-under-aastex5", !/ApJL|PhRvD/.test(txt(old)) && ["apjl", "prd"].every((n) => old.problems.some((p) => p.kind === "command" && p.name === n)), [txt(old), old.problems.map((p) => p.name)]);
      check("astronomy-journal-abbreviations-aastex62-and-701", txt(a62) === txt(aas) && txt(a701) === txt(aas), [txt(a62), txt(a701)]);
    }
    // (\value{q} as a number: \setcounter{p}{\value{q}} set 0)
    {
      const v = txt(new Engine().update("\\documentclass{article}\n\\newcounter{q}\\newcounter{p}\\setcounter{q}{4}\\setcounter{p}{\\value{q}}\n\\begin{document}\n\\arabic{p}, \\setcounter{section}{\\value{p}}\\addtocounter{q}{\\value{q}}\\arabic{q}, \\ifnum\\value{q}>7 more\\fi\\section{A}\n\\end{document}\n", { cold: true })).replace(/\s+/g, "");
      check("a-counters-value-as-a-number", v === "4,8,more5A", v);
      // (a figure's counter, which only the renderer has: its value there, as pdfLaTeX prints it)
      const fv = new Engine().update("\\documentclass{article}\n\\newcounter{p}\n\\begin{document}\n\\begin{figure}\\caption{x}\\end{figure}\\setcounter{p}{\\value{figure}}\\arabic{p}\n\\end{document}\n", { cold: true });
      check("a-renderers-counters-value", /Figure 1:.*1$/s.test(txt(fv)) && !fv.problems.length, [txt(fv), fv.problems]);
    }
    // (a class's own commands have a meaning before they are drawn: \ifdefined, \let, \providecommand, as pdflatex)
    {
      const run = (cls, pre, b) => txt(new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true }));
      const b = "\\ifdefined\\apj YES\\else NO\\fi. \\apj. \\alias. \\apjl.", pre = "\\let\\alias\\apj\\providecommand{\\apjl}{Fallback}";
      const got = [run("aastex631", pre, b), run("article", "\\providecommand{\\apjl}{Fallback}", "\\ifdefined\\apj YES\\else NO\\fi. \\apjl."), run("mnras", "\\renewcommand{\\apj}{Mine}", "\\apj."), run("aastex631", "\\providecommand{\\affiliation}[1]{none}", "\\ifdefined\\affiliation YES\\else NO\\fi")];
      check("class-commands-have-a-meaning", JSON.stringify(got) === JSON.stringify(["YES. ApJ. ApJ. ApJL.", "NO. Fallback.", "Mine.", "YES"]), got);
    }
    check("astronomy-journal-abbreviations-undefined-in-article", ["apj", "aap", "prd"].every((n) => art.problems.some((p) => p.kind === "command" && p.name === n)), art.problems.map((p) => p.name));
    // (Codex's final round of #19610: a note's own macros expanded, as LaTeX typesets it, and a journal's name in a note in
    //  its class's form, each line pdflatex's)
    const note = (cls, pre, b) => txt(new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + b + "\n\\begin{thebibliography}{1}\\bibitem{test} Author, 2020.\\end{thebibliography}\n\\end{document}\n", { cold: true })).replace(/\s+/g, " ").match(/See [^.]*\./)?.[0];
    check("cite-note-expands-the-documents-macro", note("article", "\\newcommand{\\apj}{Local}", "See \\cite[\\apj]{test}.") === "See [1, Local].", note("article", "\\newcommand{\\apj}{Local}", "See \\cite[\\apj]{test}."));
    // (the note's text as pdflatex's "See (1, ApJ)." has it; mnras's round brackets are the class's citation style, apart)
    check("cite-note-journal-in-the-class-form", /^See .1, ApJ.\.$/.test(note("mnras", "", "See \\cite[\\apj]{test}.") ?? ""), note("mnras", "", "See \\cite[\\apj]{test}."));
    // (every name the renderer takes for a journal has its text in both classes' tables, and no table has another: a name
    //  missing from one would draw "undefined")
    {
      const names = [...JOURNAL_NAMES].sort().join(" "), tb = journalsCode.install();
      check("astronomy-journal-names-are-the-tables", ["mnras", "aastex"].every((f) => Object.keys(tb[f]).sort().join(" ") === names && Object.values(tb[f]).every((v) => typeof v === "string" && v)), names);
      const h = new Engine().update("\\documentclass{mnras}\n\\begin{document}\nSee \\cite[\\aap]{k}, in \\araa.\n\\begin{thebibliography}{1}\\bibitem{k} A.\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("");
      check("astronomy-journal-ampersand-escaped", h.includes(", A&amp;A") && h.includes("ARA&amp;A") && !/&(?!amp;|nbsp;|#?\w+;)/.test(h), h.slice(0, 400));
    }
    // (a note's tie, after the note is expanded: still a non-breaking space, as LaTeX's ~ is; pdflatex "See [1, p. 5].")
    {
      const r = new Engine().update("\\documentclass{article}\n\n\\begin{document}\nSee \\cite[p.~5]{test}.\n\\begin{thebibliography}{1}\\bibitem{test} Author, 2020.\\end{thebibliography}\n\\end{document}\n", { cold: true });
      const t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").match(/See [^\n]*?\]\./)?.[0];
      check("cite-note-tie-stays-a-non-breaking-space", t === "See [1, p.\u00a05].", JSON.stringify(t));
    }
  }
  // (xspace's \xspace: a space unless the next token is one its documentation excepts; it was an unknown command, a grey
  //  chip after every such macro (943 of them in one corpus paper); the expected line is pdflatex's for this source, its
  //  ~ a no-break space)
  {
    const r = new Engine().update("\\documentclass{article}\n\\usepackage{xspace}\n\\newcommand\\sam{SAM\\xspace}\n\\begin{document}\nA \\sam is. A \\sam, B. (\\sam) C \\sam. D \\sam! E \\sam? F \\sam; G \\sam: H \\sam' I \\sam/ J \\sam- K \\sam~L. M {\\sam} N. P \\sam\\ Q. R \\sam\\sam S. T \\sam\\textbf{U} V \\sam$x$.\n\\end{document}\n", { cold: true }), t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/[ \n]+/g, " ").trim();
    check("xspace-as-the-package-spaces", t === "A SAM is. A SAM, B. (SAM) C SAM. D SAM! E SAM? F SAM; G SAM: H SAM\u2019 I SAM/ J SAM- K SAM\u00a0L. M SAM N. P SAM Q. R SAM SAM S. T SAM U V SAM x." && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
  }
  // (Codex round 1 of #19575, each line pdflatex's, spaces compared as they are: \xspace is xspace's only with the package,
  //  never over a document's own; a following \verb is left to its reader; a brace, an expanded macro or conditional, a
  //  \let alias and an active character are judged as the package judges them)
  {
    const P = "\\usepackage{xspace}\\newcommand\\sam{SAM\\xspace}";
    for (const [name, pre, b, want] of [
      ["xspace-own-definition-without-the-package", "\\newcommand{\\xspace}{XYZ}", "A\\xspace B.", "AXYZB."],
      ["xspace-undefined-without-the-package", "", "\\ifdefined\\xspace YES\\else NO\\fi.", "NO."],
      ["xspace-before-verb", P, "\\sam\\verb+%+ after.", "SAM % after."],
      ["xspace-before-a-brace", P, "\\sam{}s. \\sam{word}.", "SAMs. SAMword."],
      ["xspace-before-a-macro-and-a-conditional", P + "\\def\\stopper{.}", "\\sam\\stopper{} \\iftrue\\sam\\fi.", "SAM. SAM."],
      ["xspace-before-a-let-alias", P + "\\let\\bang=!", "\\sam\\bang", "SAM!"],
    ]) {
      const r = new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true });
      const t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/^\s+|\s+$/g, "");
      check(name, t === want && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
    }
  }
  // (Codex's final round of #19575: a command with an optional argument or a robust one stops the package's look ahead
  //  (its first step is unexpandable in LaTeX), so the space comes even when its text begins with a group; a plain
  //  \newcommand's group still takes none. pdflatex's line, exactly)
  {
    const pre = "\\usepackage{xspace}\\newcommand\\sam{SAM\\xspace}\\newcommand{\\version}[1][2]{{\\bfseries v#1}}\\DeclareRobustCommand{\\tool}{{\\itshape tool}\\xspace}\\newcommand\\plain{{\\bfseries P}}";
    const r = new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\nUse \\sam\\version[3] now. The \\sam\\tool is ready. X \\sam\\version{} y. Z \\sam\\plain.\n\\end{document}\n", { cold: true });
    const t = r.chunks.join("").replace(/<[^>]+>/g, "").trim();
    check("xspace-before-optional-argument-and-robust-commands", t === "Use SAM v3 now. The SAM tool is ready. X SAM v2 y. Z SAMP." && !r.problems.length, [t, r.problems.map((p) => p.name)]);
    const r2 = new Engine().update("\\documentclass{article}\n\\usepackage{xspace}\\newcommand\\sam{SAM\\xspace}\\DeclareRobustCommand{\\tool}[1]{{\\itshape #1}}\n\\begin{document}\nThe \\sam\\tool{x} works.\n\\end{document}\n", { cold: true });
    const t2 = r2.chunks.join("").replace(/<[^>]+>/g, "").trim();
    check("xspace-before-a-robust-command-with-an-argument", t2 === "The SAM x works." && !r2.problems.length, [t2, r2.problems.map((p) => p.name)]);
  }
  // (the kernel's \space and \spacefactor, as the bibliography styles' .bbl preambles use them (apsrev's \EOS and
  //  \bibitemNoStop; \@mmm is the style's own): they were unknown commands, shown as "\space"; \@m, \@M and \@MM are the
  //  kernel's numbers; the expected line is pdflatex's for this source)
  {
    const src = "\\documentclass{article}\n\\makeatletter\n\\mathchardef\\@mmm=3000\n\\providecommand \\EOS [0]{\\spacefactor3000\\relax}\n\\def\\bibitemNoStop{.\\spacefactor\\@mmm\\space}\n\\makeatother\n\\begin{document}\nA\\space B. C.\\EOS\\space D. E\\bibitemNoStop F. G\\spacefactor=3000 H. I\\spacefactor 1000\\relax\\ J.\n\\makeatletter K\\spacefactor\\@m\\ L\\spacefactor\\@M\\ M\\spacefactor\\@MM\\ N.\\makeatother\n\\end{document}\n";
    const r = new Engine().update(src, { cold: true }), t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    check("kernel-space-and-spacefactor", t === "A B. C. D. E. F. GH. I J. K L M N." && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
  }
  // (a document's own \mathchardef is a math symbol, not one of the kernel's numbers: it still reaches the renderer, in a
  //  formula's source and said in text, never silently gone (the owner read of the \mathchardef change))
  {
    const r = new Engine().update("\\documentclass{article}\n\\mathchardef\\foo=\"0123\n\\begin{document}\n$a\\foo b$ and \\foo.\n\\end{document}\n", { cold: true });
    const h = r.chunks.join("");
    check("own-mathchardef-is-kept", /a\\foo b/.test(h) && r.problems.some((p) => p.kind === "command" && p.name === "foo"), [h.replace(/<[^>]+>/g, "").trim(), r.problems.map((p) => p.kind + ":" + p.name)]);
  }
  // (Codex round 1 of #19506, each line pdflatex's: \ifx sees a \mathchardef as the kernel's number of the same value; \the
  //  reaches its argument (its name, a counter-class key, was read where it wasn't installed), and \mathchardef's target
  //  is read after spaces)
  {
    const one = (pre, b) => new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true });
    const txt = (r) => r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    for (const [name, pre, b, want] of [["mathchardef-ifx-equals-the-kernels", "\\makeatletter\\mathchardef\\foo=1000", "\\ifx\\foo\\@m YES\\else NO\\fi. \\ifx\\foo\\@M YES\\else NO\\fi.", "YES. NO."], ["the-of-the-kernels-numbers", "\\makeatletter", "\\the\\@m/\\the\\@M/\\the\\@MM.", "1000/10000/20000."], ["the-of-a-mathchardef-in-ifnum", "\\makeatletter\\mathchardef\\foo=1000", "\\ifnum\\the\\foo=1000 YES\\else NO\\fi.", "YES."], ["mathchardef-target-after-spaces", "\\makeatletter", "\\def\\declare#1{\\mathchardef#1=42\\relax}\\declare{ \\foo}\\number\\foo.", "42."], ["the-of-a-counter-register", "\\makeatletter", "\\newcounter{q}\\setcounter{q}{5}[\\the\\c@q].", "[5]."]]) { const r = one(pre, b); check(name, txt(r) === want && !r.problems.length, [txt(r), r.problems.map((p) => p.kind + ":" + p.name)]); }
    // (and a read of \spacefactor, which TeX sets after every character and the preview doesn't follow, is said where it
    //  is, never a silently chosen branch, and never an assignment that takes the text after it)
    const a = one("\\makeatletter", "a\\the\\spacefactor 42."), b = one("\\makeatletter", "a.\\ifnum\\spacefactor>\\@m YES\\else NO\\fi.");
    // (\the of a counter the renderer numbers itself (the page's, a footnote's, an equation's, an item's) is said, never
    //  the machine's stale value; the sections' are the machine's own, \the\c@section.\the\c@subsection 1.1 as pdflatex)
    const own = one("\\makeatletter", "P[\\the\\c@page] F[\\the\\c@footnote] M[\\the\\c@mpfootnote] E[\\the\\c@equation] I[\\the\\c@enumi]."), sec = one("\\makeatletter", "\\section{A}\\subsection{B}S[\\the\\c@section.\\the\\c@subsection].");
    check("the-of-renderer-numbered-counters-is-said", !/\[\d+\]/.test(txt(own)) && ["c@page", "c@footnote", "c@mpfootnote", "c@equation", "c@enumi"].every((n) => own.problems.some((p) => p.name === n)) && /S\[1\.1\]\.$/.test(txt(sec)), [txt(own), txt(sec)]);
    // (Codex's final round of #19506, each line pdflatex's: a read right after \setcounter isn't taken into its value; an
    //  unnumbered heading (past secnumdepth) doesn't step its counter; \the of the page register by number or alias is said)
    for (const [name, pre, b, want] of [["the-right-after-setcounter", "\\makeatletter\\newcounter{q}", "\\setcounter{q}{5}\\the\\c@q. Later [\\the\\c@q].", "5. Later [5]."],
      ["the-of-section-after-an-unnumbered-heading", "\\makeatletter\\setcounter{secnumdepth}{0}", "\\section{Intro}Section [\\the\\c@section].", "IntroSection [0]."]]) {
      const r = one(pre, b); check(name, txt(r) === want && !r.problems.length, [txt(r), r.problems.map((p) => p.kind + ":" + p.name)]);
    }
    const pg = one("\\makeatletter", "Page \\the\\count0. \\let\\mypage\\c@page Q \\the\\mypage.");
    check("the-of-the-page-register-is-said", !/Page \d|Q \d/.test(txt(pg)) && pg.problems.some((p) => p.name === "count") && pg.problems.some((p) => p.name === "mypage"), [txt(pg)]);
    check("spacefactor-reads-are-said", /42\.$/.test(txt(a)) && a.problems.some((p) => p.name === "spacefactor") && b.problems.some((p) => p.name === "spacefactor"), [txt(a), txt(b)]);
  }
  // (a rule as wide as the line, a length of the document's own, a sum of lengths: pdflatex's \the\wd of each; the text is
  //  345pt wide there, 100% here)
  {
    const css = (pre, b, cls = "article") => { const r = new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true }); return [...r.chunks.join("").matchAll(/style="(?:display:inline-block;position:relative;)?(?:width|bottom|height):([^;"]+(?:;height:[^;"]*%?)?)/g)].map((m) => m[1].replace(/;height:(?:1\.00pt|1\.000ex|0\.40pt|1\.00ex)$/, "")).join(" ") + (r.problems.length ? " " + r.problems.map((p) => p.name).join() : ""); };
    const N = "\\newlength{\\tw}\\setlength{\\tw}{200pt}", N20 = "\\newlength{\\tw}\\setlength{\\tw}{20pt}", U = "\\rule{\\tw}{1pt}", bad = [];
    for (const [pre, b, want, cls] of [
      ["", "\\rule{\\linewidth}{1ex}\\rule{\\textwidth}{0.4pt}\\rule{\\columnwidth}{1pt}\\rule{0.5\\linewidth}{1pt}", "100.00% 100.00% 100.00% 50.00%"],
      ["", "\\begin{frame}\\rule{\\linewidth}{1ex}\\end{frame}", "100.00%", "beamer"],
      [N, U + "\\rule{.5\\tw}{1pt}\\hspace{\\tw}\\raisebox{.1\\tw}{a}\\makebox[\\tw]{a}", "200.00pt 100.00pt 200.00pt 20.00pt 200.00pt"],
      ["\\newlength{\\tw}\\setlength{\\tw}{.8\\textwidth}", U + "\\rule{.5\\tw}{1pt}", "80.00% 40.00%"],
      ["\\newlength{\\ta}\\newlength{\\tb}\\setlength{\\ta}{2cm}\\setlength{\\tb}{3\\ta}\\addtolength{\\tb}{1cm}\\addtolength{\\tb}{-\\ta}", "\\rule{\\tb}{1pt}", "142.26pt"],
      ["\\newlength{\\tw}", U, "0.00pt"],
      ["\\newlength{\\tw}\\setlength{\\tw}{10pt}", "{\\setlength{\\tw}{20pt}" + U + "}" + U, "20.00pt 10.00pt"],
      ["\\newlength{\\tw}\\setlength{\\tw}{10pt plus 2pt}", U, "10.00pt"],
      ["\\usepackage{calc}\\newlength{\\tw}\\setlength{\\tw}{\\textwidth-2cm}", U + "\\rule{\\linewidth-1cm}{1pt}", "calc(100.00% + -56.91pt) calc(100.00% + -28.45pt) calc"],
      ["\\newlength{\\tw}\\setlength{\\tw}{\\dimexpr\\textwidth-2cm\\relax}", U, "calc(100.00% + -56.91pt)"],
      ["\\usepackage{tabularx}" + N, "\\begin{tabularx}{\\tw}{XX}a & b\\end{tabularx}", "200.00pt 50.00% 50.00%"],
      [N, "\\begin{minipage}{\\tw}a\\end{minipage}\\parbox{.5\\tw}{a}", "200.00pt 100.00pt"],
      ["\\usepackage{graphicx}" + N, "\\includegraphics[width=\\textwidth]{a}\\includegraphics[width=\\tw]{a}", "100.00% 200.00pt"],
      // (a length measured from text, and one of LaTeX's the preview doesn't keep: said)
      ["\\newlength{\\tw}", "\\settowidth{\\tw}{abc}" + U, "0 settowidth"],
      ["", "\\rule{\\parindent}{1pt}", "0 parindent"],
      // (a share of the line less some of LaTeX's own lengths, set or not; pandoc's columns; a term over a number)
      ["\\usepackage{calc}", "\\parbox{0.3\\textwidth-2\\tabcolsep}{a}\\parbox{\\dimexpr0.48\\textwidth-\\fboxsep-\\fboxrule\\relax}{a}{\\setlength{\\tabcolsep}{4pt}\\rule{\\tabcolsep}{1pt}}\\rule{\\tabcolsep}{1pt}", "calc(30.00% + -12.00pt) calc(48.00% + -3.40pt) 4.00pt 6.00pt calc"],
      ["\\usepackage{calc,array}", "\\begin{tabular}{@{}p{(\\columnwidth - 2\\tabcolsep) * \\real{0.5000}}@{}}a\\end{tabular}\\rule{\\linewidth/4}{1pt}\\rule{2cm*3}{1pt}", "calc(50.00% + -6.00pt) 25.00% 170.72pt calc"],
      ["\\usepackage{calc}", "\\parbox{0.3\\textwidth-\\parindent}{a}", "30.00% calc"],
      // (in the box it sized, a length is as wide as the box; \linewidth there is the box's)
      ["\\newlength{\\tw}\\setlength{\\tw}{.5\\textwidth}", "\\begin{minipage}{\\tw}" + U + "\\rule{\\linewidth}{1pt}\\setlength{\\tw}{.5\\linewidth}" + U + "\\end{minipage}" + U, "50.00% 100.00% 100.00% 50.00% 50.00%"],
      ["\\newlength{\\tw}\\setlength{\\tw}{.4\\textwidth}", "\\begin{tabular}{p{\\tw}}" + U + "\\end{tabular}\\parbox{.5\\tw}{\\rule{.25\\tw}{1pt}}", "calc(40.00% + 1.000em) 100.00% 100.00% 20.00% 50.00%"],
      ["\\newlength{\\tw}\\setlength{\\tw}{.25\\textwidth}", "\\begin{frame}\\begin{columns}\\column{.5\\textwidth}" + U + "\\end{columns}\\end{frame}", "50.00% 50.00%", "beamer"],
      // (TeX's assignments, \newdimen, a length in \kern and \hskip; a group's end; a length made in a group is made everywhere)
      ["\\newlength{\\tw}\\tw=5cm", "\\parbox{\\tw}{a}\\tw 40pt " + U + "\\kern.5\\tw\\hskip\\tw b", "142.26pt 40.00pt 20.00pt 40.00pt"],
      ["\\newdimen\\tw\\tw=30pt", U, "30.00pt"],
      ["\\newdimen\\tw\\tw=\\textwidth\\advance\\tw by -2cm", U + "\\divide\\tw by 2" + U + "\\multiply\\tw 2" + U + "\\advance\\tw 1pt" + U, "calc(100.00% + -56.91pt) calc(50.00% + -28.45pt) calc(100.00% + -56.91pt) calc(100.00% + -55.91pt)"],
      ["", "\\count255=3\\advance\\count255 by 2 \\ifnum\\count255=5 \\rule{5pt}{1pt}\\fi\\advance\\parindent by 5pt\\rule{1pt}{1pt}", "5.00pt 1.00pt"],
      [N, "\\begingroup\\setlength{\\tw}{20pt}" + U + "\\endgroup" + U, "20.00pt 200.00pt"],
      ["", "{\\newlength{\\tw}\\setlength{\\tw}{5pt}}\\setlength{\\tw}{7pt}" + U, "7.00pt"],
      // (Codex's round 1 of #22894, each as pdflatex measures it, the line 345pt: \multiply's number read to its end and no
      //  further, signed or a counter's; nested expressions, and a part of one; a decimal comma, units in capitals, true,
      //  dd and cc; a \glueexpr's terms after a stretch; em by the size it was set in; a height a share of the line)
      [N20, "\\multiply\\tw by -2\\relax\\rule{-\\tw}{1pt}\\divide\\tw by +2 \\rule{-\\tw}{1pt}\\count255=3\\relax\\multiply\\tw by \\count255\\relax\\rule{-\\tw}{1pt}", "40.00pt 20.00pt 60.00pt"],
      [N20, "\\setlength{\\tw}{\\dimexpr40pt-\\dimexpr20pt-5pt\\relax\\relax}" + U + "\\tw=20pt\\rule{.5\\dimexpr\\tw-4pt\\relax}{1pt}", "25.00pt 8.00pt"],
      [N20, ["1,5cm", "10PT", "10truept", "10 true pt", "10dd", "2cc", "- -3pt"].map((x) => "\\tw=" + x + "\\relax" + U).join(""), "42.68pt 10.00pt 10.00pt 10.00pt 10.70pt 25.68pt 3.00pt"],
      [N20, "\\setlength{\\tw}{\\glueexpr10pt plus 1pt + 5pt\\relax}" + U, "15.00pt"],
      [N20, "\\setlength{\\tw}{2em}" + U + "{\\Huge" + U + "}{\\Huge\\setlength{\\tw}{1em}" + U + "}", "2.000em 0.803em 1.000em"],
      [N20, "\\setlength{\\tw}{.5\\linewidth}\\rule{\\tw}{\\tw}\\rule{1pt}{.1\\linewidth}", "50.00%;height:172.50pt 1.00pt;height:34.50pt"],
      // (a box its width: \minipage's less a part, \makebox's, a lone X column's; one as wide as its text)
      [N20, "\\setlength{\\tw}{\\dimexpr\\linewidth-10pt\\relax}\\begin{minipage}{\\tw}" + U + "\\end{minipage}", "calc(100.00% + -10.00pt) 100.00%"],
      [N20, "\\setlength{\\tw}{.5\\linewidth}\\makebox[\\tw]{" + U + "}\\fbox{" + U + "}", "50.00% 100.00% 172.50pt"],
      ["\\usepackage{tabularx}" + N20, "\\setlength{\\tw}{.5\\linewidth}\\begin{tabularx}{\\tw}{@{}X@{}}" + U + "\\end{tabularx}", "50.00% 100.00% 100.00%"],
      // (a name with fil in it; what a measuring command leaves unknown, said by its own name)
      // (a word or a box wider than its column: the columns their shares and the rules their lengths, the table not sized; a
      //  share of a column whose width isn't known; without a length of its own, a table as before)
      ["\\newlength{\\tw}\\setlength{\\tw}{.05\\linewidth}", "\\begin{tabular}{p{\\tw}}incomprehensibilities\\\\" + U + "\\end{tabular}", "5.00% 5.00% 17.25pt"],
      ["\\newlength{\\tw}\\setlength{\\tw}{.1\\linewidth}", "\\begin{tabular}{p{\\tw}}\\mbox{a rather long box}\\\\" + U + "\\end{tabular}", "10.00% 10.00% 34.50pt"],
      ["\\usepackage{tabularx}\\newlength{\\tw}", "\\begin{tabularx}{\\linewidth}{lX}A&\\setlength{\\tw}{.4\\linewidth}" + U + "\\end{tabularx}", "100.00% 0 100.00% 40.00%"],
      ["\\usepackage{tabularx}", "\\begin{tabular}{p{.4\\linewidth}}\\rule{\\linewidth}{1pt}\\end{tabular}", "40.00% 138.00pt"],
      ["\\newlength{\\filter}\\setlength{\\filter}{20pt}", "A\\kern\\filter B\\hskip\\filter C", "20.00pt 20.00pt"],
      [N20, "\\settoheight{\\tw}{X}" + U, "0 settoheight"], [N20, "\\settodepth{\\tw}{g}" + U, "0 settodepth"],
      // (one that can't be read: \setlength said, not \settowidth)
      ["\\newlength{\\tw}\\setlength{\\tw}{\\parindent}", U, "0 setlength"],
    ]) { const got = css(pre, b, cls); if (got !== want) bad.push([pre + b, got, want]); }
    check("lengths-named-relative-and-summed", !bad.length, bad);
    // (what a length's command leaves of the text around it, as pdflatex prints it)
    const text = (b) => new Engine().update("\\documentclass{article}\n" + N20 + "\\newskip\\gaplen\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]+>/g, "").trim(), badt = [];
    for (const [b, want] of [["A\\multiply\\tw by 2. B", "A. B"], ["A\\multiply\\tw by 2 B", "AB"], ["\\the\\tw=10pt\\relax,\\the\\tw", "20.0pt=10pt,20.0pt"], ["\\tw=.1pt\\the\\tw\\divide\\tw 3 /\\the\\tw\\tw=-1.5cm/\\the\\tw", "0.1pt/0.03333pt/-42.67912pt"],
      ["A\\gaplen=10pt plus 2pt minus 1pt\\relax B", "AB"], ["A\\advance\\gaplen by 1pt plus 2fil\\relax B", "AB"], ["A\\setlength{\\tw}{3pt}\\tw=4pt plus 1pt B", "AB"], ["\\newdimen\\dd A\\dd=4pt plus 1pt B", "Aplus 1pt B"],
      // (\global: past its group, in the order they are set)
      ["{\\global\\advance\\tw by 5pt}\\the\\tw", "25.0pt"], ["{\\global\\tw=7pt}\\the\\tw", "7.0pt"], ["{\\global\\multiply\\tw by 3 }\\the\\tw", "60.0pt"], ["{\\global\\setlength\\tw{3pt}\\tw=1pt\\relax\\the\\tw}/\\the\\tw", "1.0pt/3.0pt"],
      ["{\\global\\tw=7pt}{\\tw=1pt }\\the\\tw\\tw=2pt /\\the\\tw{\\tw=5pt \\def\\x{in}}/\\the\\tw", "7.0pt/2.0pt/2.0pt"], ["\\def\\x{out}{\\global\\tw=7pt \\def\\x{in}\\tw=9pt}\\x/\\the\\tw", "out/7.0pt"]]) { const got = text(b); if (got !== want) badt.push([b, got, want]); }
    check("lengths-leave-the-text-around-them", !badt.length, badt);
    // (one of TeX's own changed in a formula is no part of it, in the text neither)
    { const h = new Engine().update("\\documentclass{article}\n\\begin{document}\nA $x{\\advance\\lineskip 2pt}y$ B\\advance\\unknownlen C\n\\end{document}\n", { cold: true }).chunks.join(""); check("lengths-in-a-formula", !/advance|lineskip|unknownlen/.test(h) && /BC/.test(h.replace(/<[^>]+>/g, "")), h.slice(0, 600)); }
    const t0 = performance.now(); css("\\newlength{\\tw}", "\\setlength{\\tw}{" + "1".repeat(200000) + "}\\rule{" + "(".repeat(200000) + "1pt}{1pt}\\rule{" + "1".repeat(200000) + "\\tw}{1pt}");
    check("lengths-long-input-bounded", performance.now() - t0 < 4000, performance.now() - t0);
    const c = new Engine().update("\\documentclass{article}\n\\usepackage{xcolor}\n\\begin{document}\n\\textcolor{red}{a}\\colorbox{red!50}{b}\\textcolor{blue!50!red}{c}\\textcolor{purple}{d}\n\\end{document}\n", { cold: true }).chunks.join("");
    check("xcolor-base-colours", ["#f00", "rgb(255,128,128)", "rgb(128,0,128)", "#bf0040"].every((x) => c.includes(x)), c);
  }
  // (natbib's two notes, \citep[see][p.~5]{k}: the first before the citation, the second after, either one empty and left
  //  out; a single note is the one after; under natbib \cite takes two as well; a class that loads natbib (revtex4-2) the
  //  same. Each line pdflatex's, natbib's numbers; before, the second note was read as the key: "[?, see]p. 5]k.")
  {
    const bib = "\\begin{thebibliography}{2}\n\\bibitem[Jones(2020)]{k} Jones, 2020.\n\\bibitem[Smith(2021)]{m} Smith, 2021.\n\\end{thebibliography}\n";
    const lines = (cls, pre, body, b = bib) => { const r = new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n" + b + "\\end{document}\n", { cold: true });
      return [(r.chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").match(/^\s*[A-H]: .*$/gm) || []).map((x) => x.trim().replace(/\u00a0/g, " ")).join(" | "), r.problems.filter((p) => !/\.cls$/.test(p.name)).map((p) => p.name)]; };
    const [nat, np] = lines("article", "\\usepackage[numbers]{natbib}", "A: \\citep[see][p.~5]{k}.\n\nB: \\citep[see][]{k}.\n\nC: \\citep[p.~5]{k}.\n\nD: \\citet[see][p.~5]{k}.\n\nE: \\citet[see][]{k}.\n\nF: \\cite[see][p.~5]{k}.\n\nG: \\citep[][p.~5]{k}.\n\nH: \\citep[see][p.~5]{k,m}.");
    check("natbib-two-notes-numbers", nat === "A: [see 1, p. 5]. | B: [see 1]. | C: [1, p. 5]. | D: Jones [see 1, p. 5]. | E: Jones [see 1]. | F: [see 1, p. 5]. | G: [1, p. 5]. | H: [see 1, 2, p. 5]." && !np.length, [nat, np]);
    const [rv, rp] = lines("revtex4-2", "", "A: \\citep[see][p.~5]{k}.", "\\begin{thebibliography}{1}\n\\bibitem{k} Jones, 2020.\n\\end{thebibliography}\n");
    check("natbib-two-notes-under-a-class-that-loads-it", rv === "A: [see 1, p. 5]." && !rp.length, [rv, rp]);
  }
  // (Codex round 1 of #20640, each line pdflatex's: \citet's prenote in every bracket; a note that is an empty group is
  //  left out; elsarticle loads natbib; acmart's natbib=false doesn't)
  {
    const bib2 = "\\begin{thebibliography}{2}\n\\bibitem[Jones(2020)]{k} Jones, 2020.\n\\bibitem[Smith(2021)]{m} Smith, 2021.\n\\end{thebibliography}\n";
    const bib1 = "\\begin{thebibliography}{1}\n\\bibitem{k} Jones, 2020.\n\\end{thebibliography}\n";
    const lineOf = (cls, pre, body, bib) => { const r = new Engine().update("\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\n" + body + "\n" + bib + "\\end{document}\n", { cold: true });
      return (r.chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").match(/^\s*[A-H]: .*$/gm) || []).map((x) => x.trim().replace(/\u00a0/g, " ")).join(" | "); };
    const N = "\\usepackage[numbers]{natbib}";
    const multi = lineOf("{article}", N, "A: \\citet[see][p.~5]{k,m}.\n\nB: \\citet*[see][p.~5]{k,m}.", bib2);
    check("natbib-citet-prenote-in-every-bracket", multi === "A: Jones [see 1], Smith [see 2, p. 5]. | B: Jones [see 1], Smith [see 2, p. 5].", multi);
    const empty = lineOf("{article}", N, "C: \\citep[see][{}]{k}.\n\nD: \\citep[{}][p.~5]{k}.\n\nE: \\citep[{}]{k}.", bib2);
    check("natbib-empty-group-notes-left-out", empty === "C: [see 1]. | D: [1, p. 5]. | E: [1].", empty);
    const els = lineOf("{elsarticle}", "", "G: \\citep[see][p.~5]{k}.", bib1);
    check("natbib-two-notes-under-elsarticle", els === "G: [see 1, p. 5].", els);
    // (the class options, each line pdflatex's: acmart's last natbib= setting, braces and all, decides; other classes
    //  ignore natbib=false; elsarticle's citations are natbib's numbers)
    const opts = [
      ["natbib-false-acmart-reads-one-note", "[natbib=false]{acmart}", "A: \\cite[see][p.~5]{k}.", bib1, "A: [?, see]p. 5]k."],
      ["natbib-grouped-false-acmart-keeps-latexs-note", "[natbib={false}]{acmart}", "D: \\cite[{}]{k}.", bib1, "D: [1, ]."],
      ["natbib-last-setting-wins-in-acmart", "[natbib=false,natbib=true]{acmart}", "E: \\cite[see][p.~5]{k}.", bib1, "E: [see 1, p. 5]."],
      ["natbib-false-ignored-by-revtex", "[natbib=false]{revtex4-2}", "F: \\citep[see][p.~5]{k}.", bib1, "F: [see 1, p. 5]."],
      // (Codex's final round: elsarticle's [nonatbib] leaves LaTeX's own \cite, the label as given; its sort and compress
      //  reach natbib)
      ["natbib-nonatbib-elsarticle-keeps-labels", "[nonatbib]{elsarticle}", "A: \\cite{k}.\n\nB: \\cite[p.~5]{k}.", "\\begin{thebibliography}{1}\n\\bibitem[Jon20]{k} Jones, 2020.\n\\end{thebibliography}\n", "A: [Jon20]. | B: [Jon20, p. 5]."],
      ["natbib-sort-and-compress-from-elsarticle", "[sort&compress]{elsarticle}", "C: \\citep[see][p.~5]{n,k,m}.", "\\begin{thebibliography}{3}\n\\bibitem{k} Jones, 2020.\n\\bibitem{m} Smith, 2021.\n\\bibitem{n} Ng, 2022.\n\\end{thebibliography}\n", "C: [see 1–3, p. 5]."],
      ["natbib-sort-from-elsarticle", "[sort]{elsarticle}", "D: \\citep[see][p.~5]{m,k}.", "\\begin{thebibliography}{3}\n\\bibitem{k} Jones, 2020.\n\\bibitem{m} Smith, 2021.\n\\bibitem{n} Ng, 2022.\n\\end{thebibliography}\n", "D: [see 1, 2, p. 5]."],
      ["natbib-numbers-under-elsarticle", "{elsarticle}", "A: \\citep[see][p.~5]{k}.\n\nB: \\citet[see][p.~5]{k,m}.", bib2, "A: [see 1, p. 5]. | B: Jones [see 1], Smith [see 2, p. 5]."],
    ];
    for (const [name, cls, body, bib, want] of opts) { const got = lineOf(cls, "", body, bib); check(name, got === want, got); }
  }
  // (natbib's author-year citations, from each entry's \bibitem[Short(Year)Long] label: before, the raw label in brackets,
  //  "[Jones et al.(1990)Jones, Baker, and Williams]". Each line pdflatex's (two passes) for this source; a label with
  //  nested braces and \natexlab's year letters (2020a), and one that is a single group; aastex's without the comma)
  {
    const AYBIB = "\\begin{thebibliography}{6}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Jones et~al.(1990)Jones, Baker, and Williams]{jon90} Jones, Baker, Williams. 1990.\n\\bibitem[Jones et~al.(1991)Jones, Baker, and Williams]{jon91} Jones again. 1991.\n\\bibitem[James(1991)]{jam91} James. 1991.\n\\bibitem[{{\\v{S}}mith} \\& {Br{\\\"o}wn}(2020{\\natexlab{a}})]{smi20a} Smith a.\n\\bibitem[{{\\v{S}}mith} \\& {Br{\\\"o}wn}(2020{\\natexlab{b}})]{smi20b} Smith b.\n\\bibitem[{Lone(2001)}]{lone} Lone.\n\\end{thebibliography}\n";
    const AYBODY = "A: \\citep{jon90}.\n\nB: \\citet{jon90}.\n\nC: \\citep[see][chap.~2]{jon90}.\n\nD: \\citet[p.~5]{jon90}.\n\nE: \\citep{jon90,jam91,jon91}.\n\nF: \\citep{jon90,jon91}.\n\nG: \\citep*{jon90}.\n\nH: \\cite{jon90}.\n\nI: \\citep{jon90,nos,jam91}.\n\nJ: \\citep[p.~2]{smi20a,smi20b}.\n\nK: \\citet{smi20a,smi20b}.\n\nL: \\citet[see][p.~3]{smi20a,jam91}.\n\nM: \\citep{lone}.\n\nN: \\cite[p.~2]{jam91}.\n\nO: \\citet*{jon90}.";
    const ayOf = (cls, pre) => { const r = new Engine().update("\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\n" + AYBODY + "\n" + AYBIB + "\\end{document}\n", { cold: true });
      const h = r.chunks.join("\n"); return [(h.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").match(/^\s*[A-O]: .*$/gm) || []).map((x) => x.trim().replace(/\s+/g, " ")).join(" | "), h]; };
    const [nat, nh] = ayOf("{article}", "\\usepackage{natbib}");
    const AYNAT = "A: (Jones et al., 1990). | B: Jones et al. (1990). | C: (see Jones et al., 1990, chap. 2). | D: Jones et al. (1990, p. 5). | E: (Jones et al., 1990; James, 1991; Jones et al., 1991). | F: (Jones et al., 1990, 1991). | G: (Jones, Baker, and Williams, 1990). | H: Jones et al. (1990). | I: (Jones et al., 1990; ?; James, 1991). | J: (Šmith & Bröwn, 2020a,b, p. 2). | K: Šmith & Bröwn (2020a,b). | L: Šmith & Bröwn (see 2020a); James (see 1991, p. 3). | M: (Lone, 2001). | N: (James, 1991, p. 2). | O: Jones, Baker, and Williams (1990).";
    check("natbib-author-year-labels", nat === AYNAT, nat);
    // (natbib's author-year list has no labels: no "[Jones et al.(1990)...]" before an entry)
    check("natbib-author-year-list-unlabelled", !/class="biblab"/.test(nh) && /<a href="#bib-1">1990<\/a>/.test(nh), nh.slice(nh.indexOf("bibhead"), nh.indexOf("bibhead") + 300));
    const [aas] = ayOf("{aastex701}", "");
    check("natbib-author-year-aastex", aas === "A: (Jones et al. 1990). | B: Jones et al. (1990). | C: (see Jones et al. 1990, chap. 2). | D: Jones et al. (1990, p. 5). | E: (Jones et al. 1990; James 1991; Jones et al. 1991). | F: (Jones et al. 1990, 1991). | G: (Jones, Baker, and Williams 1990). | H: Jones et al. (1990). | I: (Jones et al. 1990; ?; James 1991). | J: (Šmith & Bröwn 2020a,b, p. 2). | K: Šmith & Bröwn (2020a,b). | L: Šmith & Bröwn (see 2020a); James (see 1991, p. 3). | M: (Lone 2001). | N: (James 1991, p. 2). | O: Jones, Baker, and Williams (1990).", aas);
    const [els] = ayOf("[authoryear]{elsarticle}", "");
    check("natbib-author-year-elsarticle", els === AYNAT, els);
    // (one entry without natbib's label, \bibitem{k}, and natbib numbers them all, as pdflatex's "(1)": never author-year)
    const one = new Engine().update("\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\nA: \\citep{k}.\n\\begin{thebibliography}{2}\n\\bibitem[Jones(1990)]{k} J.\n\\bibitem{m} M.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]+>/g, "");
    check("natbib-author-year-needs-every-label", one.replace(/\s+/g, "") === "A:(1).References[1]J.[2]M.", one.slice(0, 120));
    // (Codex's pre-review, each line pdflatex's: natbib's bracket and separator options; longnamesfirst; an empty short
    //  form in a list of its own before another (before: a crash); {Smith} and Smith one author; \citet's note after a
    //  missing last key)
    {
      const OBIB = "\\begin{thebibliography}{2}\n\\bibitem[Ann(2000)]{a} A.\n\\bibitem[Bob(2001)]{b} B.\n\\end{thebibliography}\n";
      const OBODY = "A: \\citep{b,a}.\n\nB: \\citet[see][p.~2]{a,b}.\n\nC: \\citep[see][p.~2]{a}.\n\nD: \\citet{a}.";
      const optOf = (pre, body, bib) => (new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n" + bib + "\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").match(/^\s*[A-E]: .*$/gm) || []).map((x) => x.trim().replace(/\s+/g, " ")).join(" | ");
      for (const [o, want] of [
        ["square,comma", "A: [Bob, 2001, Ann, 2000]. | B: Ann [see 2000], Bob [see 2001, p. 2]. | C: [see Ann, 2000, p. 2]. | D: Ann [2000]."],
        ["curly", "A: {Bob, 2001; Ann, 2000}. | B: Ann {see 2000}; Bob {see 2001, p. 2}. | C: {see Ann, 2000, p. 2}. | D: Ann {2000}."],
        ["angle", "A: <Bob, 2001; Ann, 2000>. | B: Ann <see 2000>; Bob <see 2001, p. 2>. | C: <see Ann, 2000, p. 2>. | D: Ann <2000>."],
        ["square,colon", "A: [Bob, 2001; Ann, 2000]. | B: Ann [see 2000]; Bob [see 2001, p. 2]. | C: [see Ann, 2000, p. 2]. | D: Ann [2000]."],
      ]) { const got = optOf("\\usepackage[" + o + "]{natbib}", OBODY, OBIB); check("natbib-author-year-option-" + o.replace(",", "-"), got === want, got); }
      const lnf = optOf("\\usepackage[longnamesfirst]{natbib}", "A: \\citep{k}.\n\nB: \\citep{k}.\n\nC: \\citet{k}.\n\nD: \\citep*{k}.", "\\begin{thebibliography}{1}\n\\bibitem[Jones et~al.(1990)Jones, Baker, and Williams]{k} K.\n\\end{thebibliography}\n");
      check("natbib-author-year-longnamesfirst", lnf === "A: (Jones, Baker, and Williams, 1990). | B: (Jones et al., 1990). | C: Jones et al. (1990). | D: (Jones, Baker, and Williams, 1990).", lnf);
      // (an edit that removes a key's first citation: the next is the first now, every author, as a cold run's)
      {
        const lb = "\\begin{thebibliography}{1}\n\\bibitem[Jones et~al.(1990)Jones, Baker, and Williams]{k} K.\n\\end{thebibliography}\n";
        const fill = (t) => Array.from({ length: 60 }, (_, i) => "\\section{" + t + i + "}\nFiller " + t + i + " and some more words of it, enough for a checkpoint.\n\n").join("");
        const ld = (a) => "\\documentclass{article}\n\\usepackage[longnamesfirst]{natbib}\n\\begin{document}\n" + fill("P") + a + "\n\n" + fill("Q") + "B: \\citep{k}.\n\n" + lb + "\\end{document}\n";
        const lt = (r) => (r.chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").match(/^\s*[AB]: .*$/gm) || []).map((x) => x.trim()).join(" | ");
        const le = new Engine(), l0 = lt(le.update(ld("A: \\citep{k}."), { cold: true })), r1 = le.update(ld("A: none.")), l1 = lt(r1);
        // (a true incremental run: units reused, not a full one)
        check("natbib-author-year-longnamesfirst-after-an-edit", r1.stats.reused > 0 && l0 === "A: (Jones, Baker, and Williams, 1990). | B: (Jones et al., 1990)." && l1 === "A: none. | B: (Jones, Baker, and Williams, 1990).", [l0, l1, r1.stats.mode, r1.stats.reused]);
      }
      // (Codex's second pre-review, each line pdflatex's: a key's first citation in the document's order, one in math
      //  before (the body's then short) or a footnote's where it stands; a key twice in one citation; natbib's super,
      //  numbers as superscripts, not the raw label)
      {
        const LB = "\\begin{thebibliography}{3}\n\\bibitem[Ann(2000)Ann and Al]{a} X.\n\\bibitem[Cat(2001)Cat and Co]{c} Y.\n\\bibitem[Dan(2002)Dan and Di]{d} Z.\n\\end{thebibliography}\n";
        const LP = "\\usepackage{amsmath}\n\\usepackage[longnamesfirst]{natbib}";
        const ord = new Engine().update("\\documentclass{article}\n" + LP + "\n\\begin{document}\nA: $\\text{\\citep{a}}$ \\citet{a}.\n\nB: One\\footnote{F: \\citep{c}}. \\citet{c}.\n\nC: \\citep{d,d}.\n" + LB + "\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
        check("natbib-author-year-longnamesfirst-in-document-order", / Ann \(2000\)\. B: One.{0,3}\. Cat \(2001\)\. C: \(Dan and Di, 2002; Dan, 2002\)\./.test(ord) && ord.includes("F: (Cat and Co, 2001)"), ord);
        // (a citation in math after the key's first: the short form. One that is the first, in an inline \\text: the long
        //  form here, the short one in pdflatex, whose amsmath sets \\text four times and shows a later one: a known difference)
        const after = optOf(LP, "A: \\citep{a} $\\text{\\citet{a}}$.", LB);
        check("natbib-author-year-longnamesfirst-math-after", after.startsWith("A: (Ann and Al, 2000) ") && after.includes("Ann (2000)") && !after.includes("Ann and Al (2000)"), after);
        // (super: each form's line pdflatex's, what it raises between ^{ and }: its order, sort, ranges, authors in a row
        //  together, notes, stars, separators and brackets)
        const SBIB = "\\begin{thebibliography}{4}\n\\bibitem[Ann(2000)Ann and Al]{a} A.\n\\bibitem[Bob(2001)Bob and Bo]{b} B.\n\\bibitem[Cat(2002)Cat and Co]{c} C.\n\\bibitem[Ann(2003)Ann and Ava]{d} D.\n\\end{thebibliography}\n";
        const SBODY = ["A: \\citet[see][p.~7]{a}.", "B: \\citet*{a}.", "C: \\citet{c,a,b}.", "D: \\citet{a,d}.", "E: \\citep{b,a}.", "F: \\citep[see][p.~2]{b,a}.", "G: \\citet[see][p.~7]{a,d,b}.", "H: \\citep{a,b,c}.", "I: \\cite{a}."].join("\n\n");
        const supOf = (o, body = SBODY) => { const r = new Engine().update("\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage[" + o + "]{natbib}\n\\begin{document}\n" + body + "\n" + SBIB + "\\end{document}\n", { cold: true });
          const h = r.chunks.join("\n"); return [(h.replace(/<sup>(.*?)<\/sup>/g, "^{$1}").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").match(/^\s*[A-I]: .*$/gm) || []).map((x) => x.trim().replace(/\s+/g, " ")).join(" | "), h]; };
        for (const [o, want] of [
          ["super", "A: Ann see ^{1}, p. 7. | B: Ann and Al^{1}. | C: Cat^{3}; Ann^{1}; Bob^{2}. | D: Ann^{1},^{4}. | E: ^{2;1}. | F: see ^{2;1} p. 2. | G: Ann see ^{1}, see ^{4}; Bob see ^{2}, p. 7. | H: ^{1;2;3}. | I: ^{1}."],
          ["super,sort&compress", "A: Ann see ^{1}, p. 7. | B: Ann and Al^{1}. | C: Ann^{1}; Bob^{2}; Cat^{3}. | D: Ann^{1},^{4}. | E: ^{1;2}. | F: see ^{1;2} p. 2. | G: Ann see ^{1}; Bob see ^{2}; Ann see ^{4}, p. 7. | H: ^{1–3}. | I: ^{1}."],
          ["numbers,super", "A: Ann see ^{1}, p. 7. | B: Ann and Al^{1}. | C: Cat^{3}, Ann^{1}, Bob^{2}. | D: Ann^{1},^{4}. | E: ^{2,1}. | F: see ^{2,1} p. 2. | G: Ann see ^{1}, see ^{4}, Bob see ^{2}, p. 7. | H: ^{1,2,3}. | I: ^{1}."],
          ["super,square", "A: Ann ^{[}see ^{1}, p. 7^{]}. | B: Ann and Al^{[1]}. | C: Cat^{[3]}; Ann^{[1]}; Bob^{[2]}. | D: Ann^{[1},^{4]}. | E: ^{[2;1]}. | F: see ^{[2;1]} p. 2. | G: Ann ^{[}see ^{1}, see ^{4]}; Bob ^{[}see ^{2}, p. 7^{]}. | H: ^{[1;2;3]}. | I: ^{[1]}."],
          ["super,longnamesfirst", "A: Ann and Al see ^{1}, p. 7. | B: Ann and Al^{1}. | C: Cat and Co^{3}; Ann^{1}; Bob and Bo^{2}. | D: Ann^{1}; Ann and Ava^{4}. | E: ^{2;1}. | F: see ^{2;1} p. 2. | G: Ann see ^{1}, see ^{4}; Bob see ^{2}, p. 7. | H: ^{1;2;3}. | I: ^{1}."],
        ]) { const [got, h] = supOf(o); check("natbib-super-" + o.replace(/[^a-z]+/g, "-"), got === want && /\[1\]/.test(h.replace(/<[^>]+>/g, "")) && !/Ann\(2000\)/.test(h), got); }
        // (in math the numbers are raised by TeX's own ^)
        const [, sm] = supOf("super", "A: $\\text{See\\citep{b,a}}$ $\\text{\\citet{b}}$.");
        check("natbib-super-in-math", sm.includes("$^{2;1}$") && sm.includes("Bob$^{2}$"), sm.slice(0, 400));
      }
      // (Codex's review of the PR, each the whole text pdflatex prints, two passes, spaces aside: a label of LaTeX's own kept
      //  under super and numbers; every list numbered from 1; one entry without author and year, in any list, and all are
      //  numbered; a title's citation counted where it is printed, or not at all; an empty long form or year; one year's
      //  letters; the class's options, and \\bibliographystyle's punctuation, unless an option or the class sets it)
      {
        const E = (...ls) => "\\begin{thebibliography}{9}\n" + ls.map(([k, l]) => "\\bibitem" + (l === null ? "" : "[" + l + "]") + "{" + k + "} " + k.toUpperCase() + ".\n").join("") + "\\end{thebibliography}\n";
        const A = ["a", "Ann(2000)"], B = ["b", "Bob(2001)"], L = ["a", "Ann(2000)Ann and Al"], C = ["c", "Cat(2002)"], D = ["d", "Dee(2003)"], N = "\\usepackage{natbib}", S = (n) => "\\bibliographystyle{" + n + "}";
        const GR = "QA \\cite{a}. QB \\onlinecite{a}. QC \\textcite{a,b,c}. QD \\cite{a,b,c}. QE \\onlinecite{a,b,c}. QF \\citet{c}. QG \\cite[p. 2]{a}. QH \\citep{a}. QI";
        const REV = "\\cite{a,b} \\onlinecite{a} \\onlinecite{a,b} \\onlinecite{a,b,c,d} \\onlinecite{a,b,d} \\textcite{a,b}";
        const PT = "\\citep{a,b} \\citet{a,b} ", yr = (...ys) => E(...ys.map((y, i) => ["ab"[i], "Ann(" + y + ")"]));
        const bad = [];
        for (const [cls, pre, body, lists, want] of [
          ["{article}", "\\usepackage[super]{natbib}", "\\citep{a}", E(["a", "AB20"]), "AB20 References [AB20] A."],
          ["{article}", "\\usepackage[super]{natbib}", PT, E(["a", "AB20"], B), "AB20;2 (author?)AB20;Bob2 References [AB20]A.[2]B."],
          ["{article}", "\\usepackage[numbers]{natbib}", PT, E(["a", "AB20"], ["b", null]), "[AB20, 2] (author?) [AB20, 2] References [AB20] A. [2] B."],
          ["{article}", "\\usepackage[numbers]{natbib}", "\\citet{a,b}", E(A, ["b", "Ann(2001)"]), "Ann [1, 2] References [1] A. [2] B."],
          ["{article}", "\\usepackage[numbers]{natbib}", PT, E(["a", ""], ["b", "(2001)"]), "[1, 2] (author?) [1, 2] References [1] A. [2] B."],
          ["{article}", "\\usepackage[numbers,sort&compress]{natbib}", "\\citealp{a,b,c}. \\citealt{a,b,c}. \\citealp[see][p. 2]{c,a,b}. \\citeauthor{c,a}. \\citeyear{c,a}.", E(A, B, ["c", "Cat(2001)"]), "1\u20133. Ann 1, Bob 2, Cat 3. see 1\u20133, p. 2. Ann, Cat. 2000, 2001. References [1] A. [2] B. [3] C."],
          ["{article}", N, PT, E(A) + E(["b", null]), "(1; 1) Ann (1); (author?) (1) References [1] A. References [1] B."],
          ["{article}", N, PT, E(["b", null]) + E(A), "(1; 1) Ann (1); (author?) (1) References [1] B. References [1] A."],
          ["{article}", N, "\\citep{a,b} \\cite{a}", E(A, ["b", null]), "(1; 2) (1) References [1] A. [2] B."],
          ["{article}", N, PT, E(A) + E(B), "(Ann, 2000; Bob, 2001) Ann (2000); Bob (2001) References A. References B."],
          ["{article}", "\\usepackage[super]{natbib}", "\\citep{a,b}", E(A) + E(B), "1;1 References [1] A. References [1] B."],
          ["{article}", "", "\\cite{a,b}", E(["a", null]) + E(["b", null]), "[1, 1] References [1] A. References [1] B."],
          ["{article}", "", "\\cite{a,b,c}", E(["a", null], ["b", "XX"], ["c", null]), "[1, XX, 2] References [1] A. [XX] B. [2] C."],
          ["{article}", "\\usepackage[longnamesfirst]{natbib}", "\\title{On \\citet{a}} \\citet{a}", E(L), "Ann and Al (2000) References A."],
          ["{article}", "\\usepackage[longnamesfirst]{natbib}\\title{On \\citet{a}}\\author{By \\citet{a}}\\date{}", "\\maketitle \\citet{a}", E(L), "On Ann and Al (2000) By Ann (2000) Ann (2000) References A."],
          ["{article}", "\\usepackage[longnamesfirst]{natbib}\\date{}", "\\title{On \\citet{a}} \\citet{a} \\maketitle", E(L), "Ann and Al (2000) On Ann (2000) References A."],
          ["{article}", N, "\\citep*{a} \\citet*{a}", E(["a", "Ann(2000){}"]), "(Ann, 2000) Ann (2000) References A."],
          // (the options passed on to natbib)
          ["{article}", "\\PassOptionsToPackage{numbers}{natbib}\\usepackage{natbib}", "\\citep{a,b} \\citet{b,a}", E(A, B), "[1, 2] Bob [2], Ann [1] References [1] A. [2] B."],
          ["{article}", "\\PassOptionsToPackage{numbers}{natbib}\\usepackage[authoryear]{natbib}", "\\citep{a,b}", E(A, B), "(Ann, 2000; Bob, 2001) References A. B."],
          ["{article}", "\\PassOptionsToPackage{square,comma}{natbib}\\usepackage[round]{natbib}", "\\citep{a,b} \\citet{b,a}", E(A, B), "[Ann, 2000, Bob, 2001] Bob [2001], Ann [2000] References A. B."],
          ["{article}", "\\usepackage{natbib}\\PassOptionsToPackage{numbers}{natbib}", "\\citep{a,b}", E(A, B), "(Ann, 2000; Bob, 2001) References A. B."],
          ["{article}", "\\PassOptionsToPackage{numbers}{url,natbib}\\usepackage{url,natbib}", "\\citep{a,b}", E(A, B), "(Ann, 2000; Bob, 2001) References A. B."],
          ["{article}", "\\def\\o{square}\\PassOptionsToPackage{\\o}{natbib}\\usepackage{natbib}", "\\citep{a}", E(A), "[Ann, 2000] References A."],
          ["{article}", "\\usepackage[longnamesfirst]{natbib}", "\\citep{a}", E(["a", "Ann(2000){}"]), "(Ann, 2000) References A."],
          ["{article}", N, PT + "\\citet[see][p. 2]{a} \\citep[see][p. 2]{a}", E(["a", "Ann()"], B), "(Ann; Bob, 2001) Ann; Bob (2001) Ann, p. 2 (see Ann, p. 2) References A. B."],
          ["{article}", N, PT, yr("2020A", "2020B"), "(Ann, 2020A,B) Ann (2020A,B) References A. B."],
          ["{article}", N, PT, yr("2020", "2020a"), "(Ann, 2020,a) Ann (2020,a) References A. B."],
          // (natbib prints "2000,?" here, with a warning: the two entries' years can't be told apart; a "?" is an unknown key's)
          ["{article}", N, PT, yr("2000", "2000"), "(Ann, 2000, 2000) Ann (2000, 2000) References A. B."],
          ["[longnamesfirst]{aastex631}", "", "\\citep{a} \\citep{a}", E(L), "(Ann and Al 2000) (Ann 2000) References A."],
          ["[square,comma,numbers]{aastex631}", "", "\\citep{a,b}", E(A, B), "(Ann 2000; Bob 2001) References A. B."],
          ["[square,comma]{article}", N, PT, E(A, B), "[Ann, 2000, Bob, 2001] Ann [2000], Bob [2001] References A. B."],
          ["[numbers]{article}", N, PT, E(A, B), "[1, 2] Ann [1], Bob [2] References [1] A. [2] B."],
          ["[numbers]{article}", "\\usepackage[authoryear]{natbib}", "\\citep{a,b}", E(A, B), "(Ann, 2000; Bob, 2001) References A. B."],
          ["[round]{elsarticle}", "", PT, E(A, B), "(1, 2) Ann (1), Bob (2) References [1] A. [2] B."],
          ["{article}", N, PT + S("plainnat"), E(A, B), "[Ann, 2000, Bob, 2001] Ann [2000], Bob [2001] References A. B."],
          ["{article}", N, "\\citep{a,b} \\citep[see][p. 2]{a}" + S("agu") + S("plainnat"), E(A, B), "[Ann, 2000; Bob, 2001] [see Ann, 2000, p. 2] References A. B."],
          ["{article}", N, PT + S("plain"), E(A, B), "[1, 2] Ann [1], Bob [2] References [1] A. [2] B."],
          ["{article}", N, PT + S("aa"), E(A, B), "(Ann 2000; Bob 2001) Ann (2000); Bob (2001) References A. B."],
          ["{article}", N, PT + S("nature"), E(A, B), "1,2 Ann 1, Bob 2 References 1. A. 2. B."],
          ["{article}", N, PT + S("esa"), E(A, B), "(Ref. 1, 2) Ann (Ref. 1), Bob (Ref. 2) References 1. A. 2. B."],
          // (a second review's: the labels apalike, chicago and named write; natbib asked for under a class that loads it;
          //  a title's \\thanks set after the title; natbib after the list, which stops pdflatex)
          ...["", "[numbers]", "[super]"].map((o, i) => ["{article}", "\\usepackage" + o + "{natbib}", "\\citep{a,b,c} \\citet{b,c}", E(["a", "Ann et~al., 2000"], ["b", "Bob and Cat, 2001a"], ["c", "Bob and Cat, 2001b"]),
            ["(Ann et al., 2000; Bob and Cat, 2001a,b) Bob and Cat (2001a,b) References A. B. C.", "[1, 2, 3] Bob and Cat [2, 3] References [1] A. [2] B. [3] C.", "1;2;3 Bob and Cat2,3 References [1] A. [2] B. [3] C."][i]]),
          ["{elsarticle}", "", PT, E(["a", "Ann et~al., 2000"], ["b", "Bob, 2001"]), "[1, 2] Ann et al. [1], Bob [2] References [1] A. [2] B."],
          ["{article}", N, PT, E(["a", "Ann, 2000"], B), "(Ann, 2000; Bob, 2001) Ann (2000); Bob (2001) References A. B."],
          ["{article}", N, PT, E(["a", "Ann,2000"], B), "(Ann,2000; 2) (author?) (Ann,2000); Bob (2) References [Ann,2000] A. [2] B."],
          ["{article}", N, PT + "\\citep*{a}", E(["a", "\\protect\\citeauthoryear{Ann, Al, and Abe}{Ann et~al.}{2000}"], ["b", "\\protect\\citeauthoryear{Bob}{2001}"]), "(Ann et al., 2000; Bob, 2001) Ann et al. (2000); Bob (2001) (Ann, Al, and Abe, 2000) References A. B."],
          ["{article}", "\\usepackage[numbers]{natbib}", PT, E(["a", "\\protect\\citeauthoryear{Ann, Al, and Abe}{Ann et~al.}{2000}"], B), "[1, 2] Ann et al. [1], Bob [2] References [1] A. [2] B."],
          ["{article}", N, PT, E(["a", "\\protect\\astroncite{Ann}{2000}"], ["b", "\\protect\\citename{Bob, }2001"]), "(Ann, 2000; Bob, 2001) Ann (2000); Bob (2001) References A. B."],
          ["{revtex4-2}", N, PT, E(L, B), "[1, 2] Ann [1], Bob [2] References [1] A. [2] B."],
          ["{revtex4-2}", "\\usepackage[round]{natbib}", "\\citep{a,b}", E(["a", null], ["b", null]), "[1, 2] References [1] A. [2] B."],
          ["{article}", N, PT, E(["a", "\\protect\\citeauthoryear{Bee and Dee}{Bee}{2003}{a}"], ["b", "\\protect\\citeauthoryear{Bee and Dee}{Bee}{2003}{b}"]), "(Bee, 2003a,b) Bee (2003a,b) References A. B."],
          ["{article}", N, PT, E(["a", "\\protect\\citename{Ann (Ed.), }2000"], ["b", "\\protect\\astroncite{Bee}{2003}{a}"]), "(Ann (Ed.), 2000; Bee, 2003a) Ann (Ed.) (2000); Bee (2003a) References A. B."],
          // (their options, not the document's: sorted and in ranges; revtex's rmp and aip)
          ...["{revtex4-2}", "{revtex4-1}", "{acmart}"].map((c) => [c, N, "\\citep{c,a,b} \\cite{b,a} \\citet{c,a}", E(L, B, ["c", "Cat(2002)"]), "[1\u20133] [1, 2] Ann [1], Cat [3] References [1] A. [2] B. [3] C."]),
          ["{achemso}", N, "\\citep{c,a,b} \\citep[see][p. 2]{b}", E(L, B, ["c", "Cat(2002)"]), "1\u20133 see 2 p. 2 References [1] A. [2] B. [3] C."],
          ["[aps,rmp]{revtex4-2}", N, "\\citep{c,a,b} \\cite{b,a} \\citet{c,a}", E(L, B, ["c", "Cat(2002)"]), "(Ann, 2000; Bob, 2001; Cat, 2002) (Ann, 2000; Bob, 2001) Ann (2000); Cat (2002) References A. B. C."],
          ["[aip,jcp]{revtex4-2}", N, "\\citep{c,a,b} \\citep[see][p. 2]{b} \\citet[see][p. 2]{b}", E(L, B, ["c", "Cat(2002)"]), "1\u20133 2 (p. 2) Bob see 2, p. 2 References 1 A. 2 B. 3 C."],
          // (REVTeX and acmart with no \\usepackage{natbib}: they load it, so [1, 2], never "[Ann(2000)Ann and Al, Bob(2001)]";
          //  revtex4's prb raised, 4-2's not; [superbib]'s list numbers raised; its \\onlinecite on the line and \\textcite,
          //  "and" before the last in 4-1 and 4-2 but not in revtex4, nor before a range or in AIP's author-year)
          ...["{revtex4}", "{revtex4-1}", "[aps,prl]{revtex4-2}", "{acmart}", "[natbib=false]{revtex4-2}", "[natbib=false,natbib]{acmart}"].map((c) => [c, "", "\\citep{c,a,b} \\cite[see][]{a} \\citet{c,a} \\citealp{a}", E(L, B, ["c", "Cat(2002)"]), "[1\u20133] [see 1] Ann [1], Cat [3] 1 References [1] A. [2] B. [3] C."]),
          ["[prb]{revtex4}", "", REV, E(L, B, C, D), "1,2 1 1,2 1\u20134 1,2,4 Ann 1, Bob 2 References 1 A. 2 B. 3 C. 4 D."],
          ["[prb]{revtex4-1}", "", REV, E(L, B, C, D), "1,2 1 1 and 2 1\u20134 1, 2, and 4 Ann 1 and Bob 2 References 1 A. 2 B. 3 C. 4 D."],
          ["[prb]{revtex4-2}", "", REV, E(L, B, C, D), "[1, 2] 1 1 and 2 1\u20134 1, 2, and 4 Ann [1] and Bob [2] References [1] A. [2] B. [3] C. [4] D."],
          ["{revtex4-1}", "", "\\onlinecite{a,b,c,e} \\onlinecite{a,c,d,e} \\onlinecite[see][p. 2]{a,c}", E(L, B, C, D, ["e", "Eve(2004)"]), "1\u20133, and 5 1, 3\u20135 see 1 and 3, p. 2 References [1] A. [2] B. [3] C. [4] D. [5] E."],
          ["[superbib]{revtex4-2}", "", "\\cite{a,b} \\onlinecite{a,b,c}", E(L, B, C), "[1, 2] 1\u20133 References 1 A. 2 B. 3 C."],
          ["[rmp]{revtex4-2}", "", REV, E(L, B, C, D), "(Ann, 2000; Bob, 2001) Ann, 2000 Ann, 2000 and Bob, 2001 Ann, 2000; Bob, 2001; Cat, 2002; and Dee, 2003 Ann, 2000; Bob, 2001; and Dee, 2003 Ann (2000) and Bob (2001) References A. B. C. D."],
          ["[aip,author-year]{revtex4-1}", "", "\\cite{a,b} \\onlinecite{a,b} \\textcite{a,b}", E(L, B), "Ann (2000); Bob (2001) Ann, 2000; Bob, 2001 Ann (2000); Bob (2001) References A. B."],
          // (which options count, and in what order; a grouped last author has no "and" before it)
          ["[prb,rmp]{revtex4}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA (Ann, 2000). QB Ann, 2000. QC Ann (2000); Bob (2001, 2002). QD (Ann, 2000; Bob, 2001, 2002). QE Ann, 2000; Bob, 2001, 2002. QF Bob (2002). QG (Ann, 2000, p. 2). QH (Ann, 2000). QI References A. B. C."],
          ["[prl,prb]{revtex4}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA [1]. QB 1. QC Ann [1], Bob [2, 3]. QD [1–3]. QE 1–3. QF Bob [3]. QG [1, p. 2]. QH [1]. QI References [1] A. [2] B. [3] C."],
          // (revtex4 loads natbib too: a \providecommand of its names changes nothing)
          ["{revtex4}", "\\providecommand{\\citep}[1]{OWN}\\providecommand{\\citet}[1]{OWN}", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA [1]. QB 1. QC Ann [1], Bob [2, 3]. QD [1–3]. QE 1–3. QF Bob [3]. QG [1, p. 2]. QH [1]. QI References [1] A. [2] B. [3] C."],
          ["{revtex4-1}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA [1]. QB 1. QC Ann [1], Bob [2, 3]. QD [1–3]. QE 1–3. QF Bob [3]. QG [1, p. 2]. QH [1]. QI References [1] A. [2] B. [3] C."],
          ["[prb,author-year]{revtex4-1}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA1 . QB 1. QC Ann1, Bob2,3 . QD1–3 . QE 1–3. QF Bob3 . QG1 (p. 2). QH1 . QI References 1 A. 2 B. 3 C."],
          ["[aapm,author-year]{revtex4-1}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA [1]. QB 1. QC Ann [1], Bob [2, 3]. QD [1–3]. QE 1–3. QF Bob [3]. QG [1, p. 2]. QH [1]. QI References [1] A. [2] B. [3] C."],
          ["[prb,rmp]{revtex4-1}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA1 . QB 1. QC Ann1, Bob2,3 . QD1–3 . QE 1–3. QF Bob3 . QG1 (p. 2). QH1 . QI References 1 A. 2 B. 3 C."],
          ["[prl,prb]{revtex4-1}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA [1]. QB 1. QC Ann [1], Bob [2, 3]. QD [1–3]. QE 1–3. QF Bob [3]. QG [1, p. 2]. QH [1]. QI References [1] A. [2] B. [3] C."],
          ["[aps,author-year]{revtex4-2}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA [1]. QB 1. QC Ann [1], Bob [2, 3]. QD [1–3]. QE 1–3. QF Bob [3]. QG [1, p. 2]. QH [1]. QI References [1] A. [2] B. [3] C."],
          ["[aapm,author-year]{revtex4-2}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA1 . QB 1. QC Ann1, Bob2,3 . QD1–3 . QE 1–3. QF Bob3 . QG1 (p. 2). QH1 . QI References 1 A. 2 B. 3 C."],
          ["[aip,author-year,numerical]{revtex4-2}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA1 . QB 1. QC Ann1, Bob2,3 . QD1–3 . QE 1–3. QF Bob3 . QG1 (p. 2). QH1 . QI References 1 A. 2 B. 3 C."],
          ["[aip,numerical,author-year]{revtex4-2}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA Ann (2000). QB Ann, 2000. QC Ann (2000); Bob (2001, 2002). QD Ann (2000); Bob (2001, 2002). QE Ann, 2000; Bob, 2001, 2002. QF Bob (2002). QG (Ann, 2000, p. 2). QH (Ann, 2000). QI References A. B. C."],
          ["[sor,author-numerical,author-year]{revtex4-2}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA1 . QB 1. QC Ann1, Bob2,3 . QD1–3 . QE 1–3. QF Bob3 . QG1 (p. 2). QH1 . QI References 1 A. 2 B. 3 C."],
          ["[aip,rmp]{revtex4-2}", "", GR, E(["a", "Ann(2000)"], ["b", "Bob(2001)"], ["c", "Bob(2002)"]), "QA1 . QB 1. QC Ann1, Bob2,3 . QD1–3 . QE 1–3. QF Bob3 . QG1 (p. 2). QH1 . QI References 1 A. 2 B. 3 C."],
          ["[natbib=false]{acmart}", "", "\\cite{a}", E(["a", "AB"]), "[AB] References [AB] A."],
          // (their natbib set again: REVTeX's raised \\citep has no brackets, its note in parentheses, \\citet's keeps them; AIP's
          //  list numbers raised; acmart's \\cite in brackets by author and year, and its own two styles)
          ["[prl]{revtex4-2}", "\\setcitestyle{super}", "\\cite{a,b} \\citet{a} \\cite[p. 2]{a}", E(L, B), "1,2 Ann[1] 1 (p. 2) References [1] A. [2] B."],
          ["[aip,author-year]{revtex4-2}", "\\setcitestyle{numbers}", "\\cite{a,b} \\citet{a}", E(L, B), "(1; 2) Ann (1) References 1 A. 2 B."],
          ["{article}", "\\usepackage[super]{natbib}\\citestyle{aa}", "\\citeyearpar{a} \\citep{a}", E(["a", "Ann(2000)"]), "(2000) (Ann 2000) References A."],
          ["{article}", "\\usepackage[super]{natbib}\\setcitestyle{numbers}", "\\citeyearpar{a} \\citep{a}", E(["a", "Ann(2000)"]), "2000 1 References [1] A."],
          ["{article}", "\\usepackage{natbib}\\setcitestyle{super}\\setcitestyle{numbers}", "\\citeyearpar{a} \\citep{a}", E(["a", "Ann(2000)"]), "(2000) (1) References [1] A."],
          ["{article}", "\\usepackage{natbib}\\setcitestyle{super}", "\\setcitestyle{numbers}\\citeyearpar{a} \\citep{a}", E(["a", "Ann(2000)"]), "2000 (1) References [1] A."],
          // (macros in them: expanded, but for \\bibpunct's letter, compared as written)
          // (a setting in \\AtBeginDocument or its hook comes after the preamble's; acmart's own two styles)
          ["{article}", "\\usepackage[square]{natbib}\\AtBeginDocument{\\setcitestyle{round}}\\setcitestyle{curly}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "(Ann, 2000) Ann (2000) References A."],
          ["{article}", "\\AtBeginDocument{\\setcitestyle{round}}\\usepackage[square]{natbib}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "(Ann, 2000) Ann (2000) References A."],
          ["{article}", "\\usepackage[square]{natbib}\\AddToHook{begindocument}{\\setcitestyle{round}}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "(Ann, 2000) Ann (2000) References A."],
          ["{acmart}", "\\citestyle{acmauthoryear}", "\\cite{a} \\citet{a}", E(["a", "Ann(2000)"]), "[Ann 2000] Ann [2000] References A."],
          ["{acmart}", "\\AtBeginDocument{\\citestyle{acmauthoryear}}", "\\cite{a} \\citet{a}", E(["a", "Ann(2000)"]), "[Ann 2000] Ann [2000] References A."],
          ["{acmart}", "\\citestyle{acmauthoryear}\\citestyle{acmnumeric}", "\\cite{a} \\citet{a}", E(["a", "Ann(2000)"]), "[1] Ann [1] References [1] A."],
          ["{article}", "\\usepackage{natbib}\\newcommand{\\md}{numbers}\\setcitestyle{\\md,open={[},close={]}}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "[1] Ann [1] References [1] A."],
          ["{article}", "\\usepackage{natbib}\\def\\s{aysep}\\def\\o{[}\\setcitestyle{\\s={:},open=\\o}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "[Ann: 2000) Ann [2000) References A."],
          ["{article}", "\\usepackage{natbib}\\newcommand{\\n}{n}\\def\\o{[}\\bibpunct{\\o}{]}{,}{\\n}{}{;}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "[Ann 2000] Ann [2000] References A."],
          ["{article}", "\\usepackage{natbib}\\newcommand{\\st}{plain}\\citestyle{\\st}", "\\citep{a} \\citet{a}", E(["a", "Ann(2000)"]), "[1] Ann [1] References [1] A."],
          ["{acmart}", "\\citestyle{acmauthoryear}", "\\cite{a,b} \\citet{a} \\citep[p. 2]{a}", E(L, B), "[Ann 2000; Bob 2001] Ann [2000] [Ann 2000, p. 2] References A. B."],
          ["{acmart}", "\\setcitestyle{authoryear}\\citestyle{acmnumeric}", "\\cite{a,b} \\citet{a}", E(L, B), "[1, 2] Ann [1] References [1] A. [2] B."],
          ["{acmart}", "\\setcitestyle{authoryear}", "\\cite{a,b} \\citet{a}", E(L, B), "[Ann, 2000, Bob, 2001] Ann [2000] References A. B."],
          ["[prb,author-year]{revtex4}", "", "\\cite{a,b} \\onlinecite{a,b}", E(L, B), "1,2 1,2 References 1 A. 2 B."],
          ["[rmp]{revtex4-2}", "", "\\onlinecite{c,b,e} \\onlinecite{b,e,a} \\textcite{a,b,e}", E(L, B, ["e", "Bob(2004)"], C), "Bob, 2001, 2004; and Cat, 2002 Ann, 2000; Bob, 2001, 2004 Ann (2000); Bob (2001, 2004) References A. B. E. C."],
          ["[rmp,longnamesfirst]{revtex4-1}", "", "\\onlinecite{n} \\citep{n}", E(["n", "Ann et~al.(2000)Ann, Bob, and Cat"]), "Ann, Bob, and Cat, 2000 (Ann et al., 2000) References N."],
          ["[authoryear]{revtex4-2}", N, "\\citep{a,b}", E(L, B), "[1, 2] References [1] A. [2] B."],
          ["{acmart}", N, "\\citep{a,b}", E(["a", null], ["b", null]), "[1, 2] References [1] A. [2] B."],
          ["[natbib=false]{acmart}", N, "\\citep{a,b}", E(A, B), "(Ann, 2000; Bob, 2001) References A. B."],
          ["{article}", "\\usepackage[round]{natbib}\\usepackage[square]{natbib}", "\\citep{a,b}", E(A, B), "(Ann, 2000; Bob, 2001) References A. B."],
          ["{article}", "\\usepackage[longnamesfirst]{natbib}\\title{T\\thanks{N \\citep{a}} \\citet{a}}\\date{}", "\\maketitle", E(L), "T\u2217 Ann and Al (2000) References A. \u2217 N (Ann, 2000)"],
          ["{article}", "", "\\cite{a}", E(["a", "AB"]) + N, "[AB] References [AB] A."],
          ["{article}", "\\usepackage[round]{natbib}", PT + S("plainnat"), E(A, B), "(Ann, 2000; Bob, 2001) Ann (2000); Bob (2001) References A. B."],
          ["[authoryear]{elsarticle}", "", PT + S("plainnat"), E(A, B), "(Ann, 2000; Bob, 2001) Ann (2000); Bob (2001) References A. B."],
        ]) {
          const got = new Engine().update("\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\n" + body + "\n" + lists + "\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
          if (got.replace(/\s+/g, "") !== want.replace(/\s+/g, "")) bad.push([cls, pre, body, got, want]);
        }
        let rec = ""; try { rec = new Engine().update("\\documentclass{article}\n" + N + "\\title{A\\maketitle}\n\\begin{document}\n\\maketitle Text.\n\\end{document}\n", { cold: true }).chunks.join(""); } catch (e) { rec = String(e); }
        check("natbib-maketitle-inside-its-title-ends", rec.includes("Text.") && !/RangeError/.test(rec), rec.slice(0, 200));
        check("natbib-whole-documents-as-pdflatex", bad.length === 0, [bad.length, ...bad]);
      }
      const two = optOf("\\usepackage{natbib}", "A: \\citep{m}.\n\nB: \\citet[see][p.~2]{a,x}.\n\nC: \\citep{a,b}.", "\\begin{thebibliography}{1}\n\\bibitem[(1999)]{m} M.\n\\end{thebibliography}\n\\begin{thebibliography}{2}\n\\bibitem[{Smith}(2000)]{a} A.\n\\bibitem[Smith(2001)]{b} B.\n\\end{thebibliography}\n");
      check("natbib-author-year-two-lists-and-one-author", two === "A: (, 1999). | B: Smith (see 2000); ?, p. 2. | C: (Smith, 2000, 2001).", two);
    }
    // (natbib's \citealt, \citealp, \citeauthor, \citeyear, \citeyearpar and their starred forms: before, undefined to the
    //  preview, their arguments shown raw, "\citealt[e.g.,][eq. (1–3)]Castor1972RTE". Each line pdflatex's (two passes) for
    //  this source: author-year, aastex's, [numbers] (by number, the label's author and year), [numbers,sort&compress], and
    //  natbib's numbers for want of labels ("(author?)", "(year?)"))
    const ALTBIB = "\\begin{thebibliography}{5}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Jones et~al.(1990)Jones, Baker, and Williams]{jon90} J.\n\\bibitem[Jones et~al.(1991)Jones, Baker, and Williams]{jon91} J2.\n\\bibitem[James(1991)]{jam91} James.\n\\bibitem[{{\\v{S}}mith} \\& {Br{\\\"o}wn}(2020{\\natexlab{a}})]{smi20a} Sa.\n\\bibitem[{{\\v{S}}mith} \\& {Br{\\\"o}wn}(2020{\\natexlab{b}})]{smi20b} Sb.\n\\end{thebibliography}\n";
    const ALTBODY = ["A: \\citealt{jon90}.", "B: \\citealp{jon90}.", "C: \\citealt[e.g.,][eq.~1]{jon90}.", "D: \\citealp[see][p.~2]{jon90,jam91}.", "E: \\citeauthor{jon90}.", "F: \\citeauthor*{jon90}.", "G: \\citeyear{jon90}.", "H: \\citeyearpar{jon90}.", "I: \\citealt*{jon90}.", "J: \\citealp*{jon90}.", "K: \\citeauthor{jon90,jam91}.", "L: \\citeyear{smi20a,smi20b}.", "M: \\citealt{jon90,jon91}.", "N: \\citeyear[p.~3]{jam91}.", "O: \\citeauthor{nos}.", "P: \\citeyearpar[see][]{jam91}.", "Q: \\citealt{jon90,jam91}.", "R: \\citealt[p.~4]{jam91,jon90}.", "S: \\citealp[p.~2]{jam91}.", "T: \\citeyearpar[p.~3]{jam91}.", "U: \\citeauthor[p.~3]{jam91}.", "V: \\citeyearpar{jam91,jon90}."].join("\n\n");
    const altOf = (cls, pre, bib = ALTBIB) => (new Engine().update("\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\n" + ALTBODY + "\n" + bib + "\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").match(/^\s*[A-V]: .*$/gm) || []).map((x) => x.trim().replace(/\s+/g, " ")).join(" | ");
    const altRows = [
      ["natbib-citealt-family-author-year", "{article}", "\\usepackage{natbib}", ALTBIB, "A: Jones et al. 1990. | B: Jones et al., 1990. | C: Jones et al. e.g., 1990, eq. 1. | D: see Jones et al., 1990; James, 1991, p. 2. | E: Jones et al.. | F: Jones, Baker, and Williams. | G: 1990. | H: (1990). | I: Jones, Baker, and Williams 1990. | J: Jones, Baker, and Williams, 1990. | K: Jones et al.; James. | L: 2020a; 2020b. | M: Jones et al. 1990, 1991. | N: 1991, p. 3. | O: ?. | P: (see 1991). | Q: Jones et al. 1990; James 1991. | R: James 1991; Jones et al. 1990, p. 4. | S: James, 1991, p. 2. | T: (1991, p. 3). | U: James, p. 3. | V: (1991; 1990)."],
      ["natbib-citealt-family-aastex", "{aastex701}", "", ALTBIB, "A: Jones et al. 1990. | B: Jones et al. 1990. | C: Jones et al. e.g., 1990, eq. 1. | D: see Jones et al. 1990; James 1991, p. 2. | E: Jones et al.. | F: Jones, Baker, and Williams. | G: 1990. | H: (1990). | I: Jones, Baker, and Williams 1990. | J: Jones, Baker, and Williams 1990. | K: Jones et al.; James. | L: 2020a; 2020b. | M: Jones et al. 1990, 1991. | N: 1991, p. 3. | O: ?. | P: (see 1991). | Q: Jones et al. 1990; James 1991. | R: James 1991; Jones et al. 1990, p. 4. | S: James 1991, p. 2. | T: (1991, p. 3). | U: James, p. 3. | V: (1991; 1990)."],
      // (L left out under [numbers]: pdflatex's "2020, 2020" drops \natexlab's letter, which the .bbl's own \natexlab has
      //  already put in by then; a difference kept)
      ["natbib-citealt-family-numbers", "{article}", "\\usepackage[numbers]{natbib}", ALTBIB, "A: Jones et al. 1. | B: 1. | C: Jones et al. e.g., 1, eq. 1. | D: see 1, 3, p. 2. | E: Jones et al.. | F: Jones, Baker, and Williams. | G: 1990. | H: [1990]. | I: Jones, Baker, and Williams 1. | J: 1. | K: Jones et al., James. | M: Jones et al. 1, 2. | N: 1991. | O: ?. | P: [see 1991]. | Q: Jones et al. 1, James 3. | R: James 3, Jones et al. 1, p. 4. | S: 3, p. 2. | T: [1991, p. 3]. | U: James. | V: [1991, 1990]."],
      ["natbib-citealt-family-numbers-sorted", "{article}", "\\usepackage[numbers,sort&compress]{natbib}", ALTBIB, "A: Jones et al. 1. | B: 1. | C: Jones et al. e.g., 1, eq. 1. | D: see 1, 3, p. 2. | E: Jones et al.. | F: Jones, Baker, and Williams. | G: 1990. | H: [1990]. | I: Jones, Baker, and Williams 1. | J: 1. | K: Jones et al., James. | M: Jones et al. 1, 2. | N: 1991. | O: ?. | P: [see 1991]. | Q: Jones et al. 1, James 3. | R: Jones et al. 1, James 3, p. 4. | S: 3, p. 2. | T: [1991, p. 3]. | U: James. | V: [1990, 1991]."],
      ["natbib-citealt-family-without-labels", "{article}", "\\usepackage{natbib}", ALTBIB.replace(/\\bibitem\[(?:[^\[\]{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*\]/g, "\\bibitem"), "A: (author?) 1. | B: 1. | C: (author?) e.g., 1, eq. 1. | D: see 1; 3, p. 2. | E: (author?). | F: (author?). | G: (year?). | H: ((year?)). | I: (author?) 1. | J: 1. | K: (author?); (author?). | L: (year?); (year?). | M: (author?) 1, 2. | N: (year?). | O: ?. | P: (see (year?)). | Q: (author?) 1, 3. | R: (author?) 3, 1, p. 4. | S: 3, p. 2. | T: ((year?), p. 3). | U: (author?). | V: ((year?); (year?))."],
    ];
    for (const [name, cls, pre, bib, want] of altRows) { const got = altOf(cls, pre, bib), cmp = name.includes("numbers") ? got.replace(/ \| L: [^|]*\./, "") : got; check(name, cmp === want, got); }
    // (an entry without a year, [{NoYear()}]: "(year?)" by number, nothing among authors and years, as pdflatex's)
    {
      const got = ["", "numbers", "super"].map((o) => new Engine().update("\\documentclass{article}\n\\usepackage[" + o + "]{natbib}\n\\begin{document}\nY \\citeyear{ny}; P \\citeyearpar{ny}; Q \\citeyearpar[see][p. 2]{ny,a}; A \\citeauthor{ny}.\n\\begin{thebibliography}{2}\n\\bibitem[{Ann(2000)}]{a} A.\n\\bibitem[{NoYear()}]{ny} B.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "").match(/Y .*NoYear\./)?.[0]);
      check("natbib-citeyear-without-a-year", got.join(" | ") === "Y ; P (); Q (see ; 2000, p. 2); A NoYear. | Y (year?); P [(year?)]; Q [see (year?), 2000, p. 2]; A NoYear. | Y (year?); P (year?); Q (year?); 2000; A NoYear.", got);
    }
    // (natbib's \\setcitestyle, \\bibpunct and \\citestyle and elsarticle's \\biboptions, ignored before: each line pdflatex's,
    //  two passes, its spaces apart; the last with one in a group, one in a footnote and one in the text)
    // (settings that act on each other, each line pdflatex's, spaces aside: \\biboptions after punctuation only or after the
    //  list, commas in braces, \\bibpunct's macros as they are at the citation, one group's setting given again)
    {
      const off = [
        ["{elsarticle}", "\\setcitestyle{square}\\biboptions{authoryear}", "\\citep{c}. \\citep{d}.", "", "[Doe,2001a].[Doe,2001b]."],
        ["{elsarticle}", "\\setcitestyle{square}", "\\citep{c}. \\biboptions{authoryear}\\citep{d}.", "", "[Doe,2001a].[Doe,2001b]."],
        ["{elsarticle}", "\\setcitestyle{numbers}\\biboptions{authoryear}", "\\citep{c}. \\citep{d}.", "", "(3).(4)."],
        ["{elsarticle}", "\\bibpunct{(}{)}{;}{n}{,}{,}\\biboptions{authoryear}", "\\citep{c}. \\citep{d}.", "", "(3).(4)."],
        ["{elsarticle}", "\\setcitestyle{comma}", "{\\biboptions{authoryear}}\\citep{c}. \\citep{d}.", "", "(Doe,2001a).(Doe,2001b)."],
        ["{elsarticle}", "", "\\citep{c}. \\setcitestyle{square}\\biboptions{authoryear}\\citep{d}.", "", "(Doe,2001a).[Doe,2001b]."],
        ["{article}", "\\usepackage{natbib}", "\\setcitestyle{notesep={, {p.} }}\\citep[5]{a}", "", "(Ann,2000,p.5)"],
        ["{article}", "\\usepackage{natbib}", "\\setcitestyle{{square}}\\citep[5]{a}", "", "[Ann,2000,5]"],
        ["{article}", "\\usepackage{natbib}", "\\setcitestyle{open={a={b,c}},square,close=x}\\citep[5]{a}", "", "[Ann,2000,5x"],
        ["{article}", "\\usepackage{natbib}\\def\\op{[}\\def\\cl{]}\\bibpunct{\\op}{\\cl}{;}{a}{,}{,}", "\\def\\op{(}\\def\\cl{)}\\citep{a}", "", "(Ann,2000)"],
        ["{article}", "\\usepackage{natbib}\\def\\op{[}\\def\\cl{]}\\bibpunct{\\op}{\\cl}{;}{a}{,}{,}", "\\citep{a} {\\def\\op{<}\\citep{a}} \\citep{a}", "", "[Ann,2000]<Ann,2000][Ann,2000]"],
        ["{article}", "\\usepackage{natbib}\\def\\op{[}\\setcitestyle{open=\\op}", "\\def\\op{(}\\citep{a}", "", "[Ann,2000)"],
        ["{article}", "\\usepackage{natbib}\\def\\s{: }\\bibpunct{(}{)}{\\s}{a}{\\s}{\\s}", "\\citep{a,b} \\def\\s{+}\\citep{a,b} \\citet{a,b} \\citep{c,d}", "", "(Ann:2000:Bob:2001)(Ann+2000+Bob+2001)Ann(2000)+Bob(2001)(Doe+2001a+b)"],
        ["{article}", "\\usepackage{natbib}", "{\\citestyle{plain}}\\setcitestyle{square}\\citep{a} {\\citestyle{plain}}\\citep{a}", "", "[1][1]"],
        ["{article}", "\\usepackage{natbib}", "{\\bibpunct{<}{>}{;}{n}{,}{,}}\\setcitestyle{square}\\citep{a} {\\bibpunct{<}{>}{;}{n}{,}{,}}\\citep{a}", "", "[1]<1>"],
        ["{elsarticle}", "", "\\citep{a}", "\\biboptions{round}", "(1)"],
        ["[authoryear]{elsarticle}", "", "\\citep{a}", "\\biboptions{square}", "[Ann,2000]"],
        ["{article}", "\\usepackage[numbers]{natbib}\\citestyle{copernicus}", "\\citep{a} \\citep{a,b} \\citet[p]{a}", "", "(Ann,2000)(Ann,2000;Bob,2001)Ann(2000,p)"],
        ["{article}", "\\usepackage[numbers]{natbib}\\citestyle{egs}", "\\citep{a} \\citep{a,b} \\citet[p]{a}", "", "(Ann,2000)(Ann,2000;Bob,2001)Ann(2000,p)"],
        ["{article}", "\\usepackage[numbers]{natbib}", "\\citestyle{egs}\\citep{a} \\citep{a,b}", "", "(Ann,2000)(Ann,2000;Bob,2001)"],
        ["{article}", "\\usepackage{natbib}\\def\\m{: }\\bibpunct[\\m]{(}{)}{;}{a}{,}{,}", "\\citep[5]{a}", "", "(Ann,2000:5)"],
        ["{article}", "\\usepackage{natbib}\\def\\m{: }\\bibpunct[\\m]{(}{)}{;}{a}{,}{,}", "\\def\\m{!}\\citep[5]{a}", "", "(Ann,2000!5)"],
        ["{revtex4-2}", "", "\\setcitestyle{authoryear}\\citep{a}", "", "[Ann2000]"],
        ["{revtex4-2}", "", "\\setcitestyle{authoryear}\\citep{a,b} \\citet{a} \\citep{c,d}", "", "[Ann2000,Bob2001]Ann[2000][Doe2001a,b]"],
        ["{revtex4-2}", "", "\\setcitestyle{authoryear,round}\\citep{a} \\setcitestyle{aysep={,}}\\citep{a}", "", "(Ann2000)(Ann,2000)"],
        ["[aip]{revtex4-2}", "", "\\setcitestyle{authoryear}\\citep{a}", "", "Ann2000"],
        ["[aps,rmp]{revtex4-1}", "", "\\setcitestyle{numbers}\\citep{a}\\setcitestyle{authoryear}\\citep{a}", "", "(1)(Ann,2000)"],
        ["[prb]{revtex4-1}", "", "\\setcitestyle{authoryear}\\citep{a}", "", "Ann2000"],
        ["{revtex4}", "", "\\setcitestyle{authoryear}\\citep{a}", "", "[Ann2000]"],
        ["{article}", "\\usepackage{natbib}", "\\setcitestyle{open={\\lbrack},close={\\rbrack}}\\citep{a}", "", "[Ann,2000]"],
        ["{article}", "\\usepackage[numbers]{natbib}\\citestyle{anngeo}", "\\citep{a}", "", "(Ann,2000)"],
        ["{article}", "\\usepackage[numbers]{natbib}\\citestyle{egs}", "\\citep{c}. \\citep{d}", "", "(Doe,2001a).(Doe,2001b)"],
        ["{article}", "\\usepackage[numbers]{natbib}\\citestyle{anngeo}", "\\citep{c}. \\citep{d}", "", "(Doe,2001a).(Doe,2001b)"],
        ["{article}", "\\usepackage{natbib}\\makeatletter\\def\\my@o{[}\\bibpunct{\\my@o}{]}{;}{a}{,}{,}\\makeatother", "\\citep{a}", "", "[Ann,2000]"],
        ["{elsarticle}", "", "{\\setcitestyle{numbers}\\citep{c}}\\biboptions{authoryear} \\citep{c}. \\citep{d}", "", "(3)(Doe,2001a).(Doe,2001b)"],
        ["{article}", "\\usepackage{natbib}\\setcitestyle{numbers}", "{\\bibpunct{(}{)}{;}{a}{,}{,}}".repeat(70) + "\\citep{a}", "", "(1)"]].map(([cls, pre, body, after, want]) => {
        const src = "\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\nQQ " + body + " ZZ\n\n\\begin{thebibliography}{4}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Ann(2000)]{a} J.\n\\bibitem[Bob(2001)]{b} K.\n\\bibitem[Doe(2001{\\natexlab{a}})]{c} L.\n\\bibitem[Doe(2001{\\natexlab{b}})]{d} M.\n\\end{thebibliography}\n" + after + "\n\\end{document}\n";
        return [cls, pre, body, after, /QQ(.*?)ZZ/.exec(new Engine().update(src, { cold: true }).chunks.join("").replace(/<[^>]+>|&nbsp;|\s/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">"))?.[1], want];
      }).filter((x) => x[4] !== x[5]);
      check("natbib-settings-that-act-on-each-other", off.length === 0, off);
      const late = new Engine().update("\\documentclass{elsarticle}\n\\begin{document}\nQQ \\citep{a} ZZ\n\\begin{thebibliography}{1}\\bibitem[Ann(2000)]{a} J.\\end{thebibliography}\n\\biboptions{authoryear,round}\n\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]+>/g, "");
      check("natbib-authors-asked-for-after-the-list-stay-numbers", /QQ \(1\) ZZ/.test(late), late.slice(0, 80));
      setKatex((src) => "<m>" + src.trim() + "</m>");
      const own = new Engine().update("\\documentclass{article}\\usepackage{natbib}\n\\begin{document}\nQQ \\setcitestyle{open={$\\langle$},close={$\\rangle$},notesep={ $\\cdot$ }}\\citep[5]{a} ZZ\n\\begin{thebibliography}{1}\\bibitem[Ann(2000)]{a} J.\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("");
      setKatex((src) => src);
      const bare = own.replace(/<(?!\/?m>)[^>]+>/g, "").replace(/\s/g, "");
      check("natbib-punctuation-in-math", bare.startsWith("QQ<m>\\langle</m>Ann,2000<m>\\cdot</m>5<m>\\rangle</m>ZZ"), bare.slice(0, 200));
      check("natbib-punctuation-in-math-keeps-its-spaces", own.includes(" <m>\\cdot</m> 5"), own.slice(0, 300));
    }
    {
      const SBIB = "\\begin{thebibliography}{9}\n\\bibitem[Ann(2000)]{a} A.\n\\bibitem[Bob et~al.(2001)Bob, Cy, and Di]{b} B.\n\\bibitem[Eve(2002{\\natexlab{a}})]{c} C.\n\\bibitem[Eve(2002{\\natexlab{b}})]{d} D.\n\\bibitem[Eve(2003)]{e} E.\n\\end{thebibliography}\n";
      const SBODY = "\\citep{a,b}; \\citet[p. 2]{a}; \\citep{c,d,e}; \\citep[see][p. 2]{b,a}; \\citealp{a,b}";
      const docOf = (cls, pre, body) => "\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\nQQ " + (body || SBODY) + ". QE\n\n" + SBIB + "\\end{document}\n";
      const lineOf = (r) => /QQ([\s\S]*?)QE/.exec(r.chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">"))?.[1].replace(/\s+/g, "");
      for (const [cls, pre, body, want] of [
      ["{article}", "\\usepackage{natbib}\\setcitestyle{square,comma}", 0, "[Ann, 2000, Bob et al., 2001]; Ann [2000, p. 2]; [Eve, 2002a,b, 2003]; [see Bob et al., 2001, Ann, 2000, p. 2]; Ann, 2000, Bob et al., 2001."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{numbers,open={(},close={)}}", 0, "(1; 2); Ann (1, p. 2); (3; 4; 5); (see 2; 1, p. 2); 1; 2."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{super}", 0, "(1;2) ; Ann (1 , p. 2) ; (3;4;5) ; see (2;1) p. 2; 1;2 ."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{notesep={; },round,aysep={},yysep={;}}", 0, "(Ann 2000; Bob et al. 2001); Ann (2000; p. 2); (Eve 2002a;b; 2003); (see Bob et al. 2001; Ann 2000; p. 2); Ann 2000; Bob et al. 2001."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{numbers, square}", 0, "(1; 2); Ann (1, p. 2); (3; 4; 5); (see 2; 1, p. 2); 1; 2."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{open=<,close=>,citesep={ and},aysep={ in }}", 0, "<Ann in 2000 and Bob et al. in 2001>; Ann <2000, p. 2>; <Eve in 2002a,b, 2003>; <see Bob et al. in 2001 and Ann in 2000, p. 2>; Ann in 2000 and Bob et al. in 2001."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{super}\\setcitestyle{authoryear,curly}", 0, "{Ann, 2000; Bob et al., 2001}; Ann {2000, p. 2}; {Eve, 2002a,b, 2003}; {see Bob et al., 2001; Ann, 2000, p. 2}; Ann, 2000; Bob et al., 2001."],
      ["{article}", "\\usepackage{natbib}\\bibpunct[: ]{[}{]}{,}{a}{}{;}", 0, "[Ann 2000, Bob et al. 2001]; Ann [2000: p. 2]; [Eve 2002a;b; 2003]; [see Bob et al. 2001, Ann 2000: p. 2]; Ann 2000, Bob et al. 2001."],
      ["{article}", "\\usepackage{natbib}\\bibpunct{(}{)}{;}{n}{,}{,}", 0, "(1; 2); Ann (1, p. 2); (3; 4; 5); (see 2; 1, p. 2); 1; 2."],
      ["{article}", "\\usepackage{natbib}\\citestyle{agu}", 0, "[Ann, 2000; Bob et al., 2001]; Ann [2000, p. 2]; [Eve, 2002a, b, 2003]; [see Bob et al., 2001; Ann, 2000, p. 2]; Ann, 2000; Bob et al., 2001."],
      ["{article}", "\\usepackage{natbib}\\citestyle{nature}", 0, "1,2 ; Ann 1 , p. 2; 3,4,5 ; see 2,1 p. 2; 1,2 ."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{square}\\citestyle{nosuch}", 0, "[Ann, 2000; Bob et al., 2001]; Ann [2000, p. 2]; [Eve, 2002a,b, 2003]; [see Bob et al., 2001; Ann, 2000, p. 2]; Ann, 2000; Bob et al., 2001."],
      ["{article}", "\\usepackage{natbib}\\newcommand\\mysty{\\setcitestyle{square,aysep={:}}}\\mysty", 0, "[Ann: 2000; Bob et al.: 2001]; Ann [2000, p. 2]; [Eve: 2002a,b, 2003]; [see Bob et al.: 2001; Ann: 2000, p. 2]; Ann: 2000; Bob et al.: 2001."],
      ["{article}", "\\usepackage[numbers,sort&compress]{natbib}\\setcitestyle{authoryear,round}", 0, "(Ann, 2000, Bob et al., 2001); Ann (2000, p. 2); (Eve, 2002a,b, 2003); (see Ann, 2000, Bob et al., 2001, p. 2); Ann, 2000, Bob et al., 2001."],
      ["{article}", "\\usepackage[super]{natbib}\\setcitestyle{authoryear}", 0, "Ann, 2000; Bob et al., 2001; Ann 2000, p. 2; Eve, 2002a,b, 2003; see Bob et al., 2001; Ann, 2000, p. 2; Ann, 2000; Bob et al., 2001."],
      ["{revtex4-2}", "\\usepackage{natbib}\\setcitestyle{authoryear,round}", 0, "(Ann 2000, Bob et al. 2001); Ann (2000, p. 2); (Eve 2002a,b, 2003); (see Ann 2000, Bob et al. 2001, p. 2); Ann 2000, Bob et al. 2001."],
      ["{aastex631}", "\\setcitestyle{square}", 0, "[Ann 2000; Bob et al. 2001]; Ann [2000, p. 2]; [Eve 2002a,b, 2003]; [see Bob et al. 2001; Ann 2000, p. 2]; Ann 2000; Bob et al. 2001."],
      ["[authoryear]{elsarticle}", "\\setcitestyle{numbers,square}", 0, "[1; 2]; Ann [1, p. 2]; [3; 4; 5]; [see 2; 1, p. 2]; 1; 2."],
      ["{elsarticle}", "\\biboptions{round,sort&compress}", 0, "(1, 2); Ann (1, p. 2); (3–5); (see 1, 2, p. 2); 1, 2."],
      ["{elsarticle}", "\\biboptions{super}", 0, "1,2 ; Ann 1 , p. 2; 3,4,5 ; see 2,1 p. 2; 1,2 ."],
      ["[authoryear]{elsarticle}", "\\biboptions{square,comma,sort}", 0, "[Ann, 2000, Bob et al., 2001]; Ann [2000, p. 2]; [Eve, 2002a,b, 2003]; [see Ann, 2000, Bob et al., 2001, p. 2]; Ann, 2000, Bob et al., 2001."],
      ["{elsarticle}", "\\biboptions{authoryear}", "\\citep{a,b}; \\citet[p. 2]{a}; \\citep[see][p. 2]{b,a}", "(Ann, 2000; Bob et al., 2001); Ann (2000, p. 2); (see Bob et al., 2001; Ann, 2000, p. 2)."],
      ["{article}", "\\usepackage{natbib}", "\\citep{a}; {\\setcitestyle{square}\\citep{a}}; \\citep{a}\\footnote{F \\citep{a}.} \\setcitestyle{numbers}\\citep{a}", "(Ann, 2000); [Ann, 2000]; (Ann, 2000)1 (1)."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{comma}\\setcitestyle{semicolon}", 0, "(Ann, 2000; Bob et al., 2001); Ann (2000, p. 2); (Eve, 2002a,b, 2003); (see Bob et al., 2001; Ann, 2000, p. 2); Ann, 2000; Bob et al., 2001."],
      ["{article}", "\\usepackage{natbib}\\setcitestyle{aysep={;},citesep={,},round}", 0, "(Ann; 2000, Bob et al.; 2001); Ann (2000, p. 2); (Eve; 2002a,b, 2003); (see Bob et al.; 2001, Ann; 2000, p. 2); Ann; 2000, Bob et al.; 2001."],
      ["{article}", "\\usepackage{natbib}", "\\citep{a}; {\\setcitestyle{numbers}\\citep{a,b}, \\citet{b}}; \\citep{b}", "(Ann, 2000); (1; 2), Bob et al. (2); (Bob et al., 2001)."],
      // (by number, one author's numbers: the years' separator between)
      ["{article}", "\\usepackage{natbib}", "\\setcitestyle{numbers,yysep={;}}\\citet{c,d,e}; \\citet[see][p. 2]{c,e}; \\citealt{d,c}; \\citep{c,d}", "Eve (3; 4; 5); Eve (see 3; see 5, p. 2); Eve 4; 3; (3; 4)."],
      ["{article}", "\\usepackage{natbib}", "\\bibpunct{/}{/}{:}{s}{,}{;}\\citet{c,d,e}; \\citet[see][p. 2]{c,e}; \\citealt{d,c}; \\citep{c,d}", "Eve/3 ;4 ;5/ ; Eve/ see3 ;see5 , p. 2/ ; Eve4 ;3 ;/3:4/ ."],
      ["{article}", "\\usepackage{natbib}", "\\citestyle{esa}\\citet{c,d,e}; \\citet[see][p. 2]{c,e}; \\citealt{d,c}; \\citep{c,d}", "Eve (Ref. 3 4 5); Eve (Ref. see 3 see 5, p. 2); Eve 4 3; (Ref. 3, 4)."],
      ["{article}", "\\usepackage{natbib}\\citestyle{nature}", "\\citet{c,d,e}; \\citealt{d,c}; \\citep{c,d}", "Eve3,4,5; Eve4,3; 3,4."],
      // (what outlives its group, as pdflatex has it: open=, close=, the separators, \\bibpunct's and \\citestyle's; not round
      //  and comma, nor numbers, though \\cite and the next \\setcitestyle go by the last \\bibpunct or \\citestyle; and super's mark on \\citeyearpar)
      ["{article}", "\\usepackage{natbib}", "{\\setcitestyle{open={/},close={/},citesep={ and}}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; /Ann, 2000 and Bob et al., 2001/; /Eve, 2002a,b, p. 2/; Ann /2000/."],
      ["{article}", "\\usepackage{natbib}", "{\\setcitestyle{aysep={:},yysep={;},notesep={; }}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; (Ann: 2000; Bob et al.: 2001); (Eve: 2002a;b; p. 2); Ann (2000)."],
      ["{article}", "\\usepackage{natbib}", "{\\setcitestyle{square,comma}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; (Ann, 2000; Bob et al., 2001); (Eve, 2002a,b, p. 2); Ann (2000)."],
      ["{article}", "\\usepackage{natbib}", "{\\bibpunct[: ]{<}{>}{,}{n}{.}{*}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; <Ann. 2000, Bob et al.. 2001>; <Eve. 2002a*b: p. 2>; <Ann. 2000>."],
      ["{article}", "\\usepackage{natbib}", "{\\citestyle{cospar}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; /Ann 2000, Bob et al. 2001/; /Eve 2002ab, p. 2/; /Ann 2000/."],
      ["{article}", "\\usepackage{natbib}", "{\\citestyle{esa}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; (Ref. Ann 2000, Bob et al. 2001); (Ref. Eve 2002ab, p. 2); (Ref. Ann 2000)."],
      ["{article}", "\\usepackage{natbib}", "{\\citestyle{plain}}; \\citep{a,b}; \\citep[p. 2]{c,d}; \\cite{a}", "; [Ann 2000, Bob et al. 2001]; [Eve 2002a,b, p. 2]; [Ann 2000]."],
      ["{article}", "\\usepackage{natbib}", "{\\setcitestyle{open={/},round}\\citep{a}}; \\citep{b}; {\\setcitestyle{square}{\\setcitestyle{close={!}}}\\citep{a}}; \\citep{b}", "(Ann, 2000); /Bob et al., 2001); [Ann, 2000!; /Bob et al., 2001!."],
      ["{article}", "\\usepackage{natbib}", "\\setcitestyle{square}{\\setcitestyle{round}{\\setcitestyle{square}}\\citep{a}}; \\citep{a}", "(Ann, 2000); [Ann, 2000]."],
      ["{article}", "\\usepackage{natbib}", "{\\bibpunct{(}{)}{;}{n}{,}{,}} \\citep{a}; \\cite{a}; \\cite[p. 2]{a}; \\setcitestyle{square}\\citep{a}", "(Ann, 2000); (Ann, 2000); (Ann, 2000, p. 2); [1]."],
      ["{article}", "\\usepackage[numbers]{natbib}", "{\\citestyle{agu}} \\cite{a}; \\cite[p. 2]{a}; \\citep{a}; \\setcitestyle{round}\\cite{a}", "Ann [1]; [1, p. 2]; [1]; Ann (2000)."],
      ["{article}", "\\usepackage{natbib}", "\\citeyearpar{a}; {\\setcitestyle{super}\\citeyearpar{a}}; \\citeyearpar{a}; \\setcitestyle{super}\\setcitestyle{authoryear}\\citeyearpar{a}; \\citep{a}", "(2000); 2000; (2000); 2000; (Ann, 2000)."],
      ["{article}", "\\usepackage{natbib}", "T\\footnote{\\setcitestyle{open={/},numbers}F} \\citep{a}", "T1 /Ann, 2000)."],
      ]) { const got = lineOf(new Engine().update(docOf(cls, pre, body), { cold: true })); check("natbib-setcitestyle " + cls + pre, got === want.replace(/\s+/g, ""), got); }
      // (the list, under the one in force where it begins: numbered or not, one in a group before it nothing to it)
      const lists = ["\\setcitestyle{numbers}", "\\setcitestyle{numbers}\\setcitestyle{authoryear}", ""].map((x) => /class="biblab"/.test(new Engine().update(docOf("{article}", "\\usepackage{natbib}" + x, "{\\setcitestyle{numbers}\\citep{a}}"), { cold: true }).chunks.join("")));
      // (the list's labels, "1." once a \\bibliographystyle or \\citestyle says so, unless the preamble's settings replace it, as pdflatex has them)
      const dots = [["\\bibliographystyle{cospar}", ""], ["\\bibliographystyle{cospar}\\citestyle{plain}", ""], ["\\bibliographystyle{cospar}", "\\citestyle{plain}"], ["\\bibliographystyle{cospar}", "{\\bibpunct{(}{)}{;}{n}{,}{,}}"], ["", "\\citestyle{cospar}"]].map(([pre, x]) => /class="biblab">([^<]*)/.exec(new Engine().update(docOf("{article}", "\\usepackage{natbib}" + pre, x + "\\citep{a}"), { cold: true }).chunks.join(""))?.[1]);
      check("natbib-setcitestyle-the-lists-labels", dots.join() === "1.,[1],1.,1.,1.", dots);
      // (a setting given again and again never pushes out another still in force)
      const again = lineOf(new Engine().update(docOf("{article}", "\\usepackage{natbib}", "\\setcitestyle{aysep={:}}" + "\\setcitestyle{square}\\setcitestyle{round}".repeat(40) + "\\citep{a}"), { cold: true }));
      check("natbib-setcitestyle-again-and-again", again === "(Ann:2000).", again);
      check("natbib-setcitestyle-the-list", lists.join() === "true,false,false", lists);
      // (an edit of the preamble's, then of one in the text: as a cold run's)
      const e = new Engine(), D = [docOf("{article}", "\\usepackage{natbib}\\setcitestyle{square}"), docOf("{article}", "\\usepackage{natbib}\\setcitestyle{numbers}"), docOf("{article}", "\\usepackage{natbib}", "\\citep{a} \\setcitestyle{square}\\citep{a}"), docOf("{article}", "\\usepackage{natbib}", "\\citep{a} \\setcitestyle{curly}\\citep{a}"), docOf("{article}", "\\usepackage{natbib}", "\\citep{a} \\citep{a}")];
      const seq = D.map((x, i) => lineOf(e.update(x, i ? {} : { cold: true }))), cold = D.map((x) => lineOf(new Engine().update(x, { cold: true })));
      check("natbib-setcitestyle-after-an-edit", JSON.stringify(seq) === JSON.stringify(cold) && cold[3] === "(Ann,2000){Ann,2000}." && cold[4] === "(Ann,2000)(Ann,2000).", { seq, cold });
      // (an item named as something JavaScript's objects have is no item; one not closed is said so, the text after it kept; a
      //  long argument, or thousands of \biboptions, read in a moment)
      const odd = lineOf(new Engine().update(docOf("{article}", "\\usepackage{natbib}\\setcitestyle{constructor,toString}\\setcitestyle{__proto__}", "\\citep{a,b}"), { cold: true }));
      check("natbib-setcitestyle-unknown-items", odd === "(Ann,2000;Bobetal.,2001).", odd);
      for (const cmd of ["\\setcitestyle{square", "\\bibpunct{(}{", "\\citestyle{agu", "\\biboptions{square"]) {
        const got = new Engine().update(docOf(/^.bib/.test(cmd) && !/punct/.test(cmd) ? "{elsarticle}" : "{article}", "\\usepackage{natbib}", cmd + "\n\nParaTwo \\citep{a}.\n\nParaThree"), { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "");
        check("natbib-setcitestyle-not-closed " + cmd, /not finished/.test(got) && !got.includes("sb@") && /ParaTwo (\(Ann, 2000\)|\[1\])\./.test(got) && /ParaThree/.test(got), got.slice(0, 200));
      }
      const t0 = performance.now(), long = [["{article}", "\\usepackage{natbib}\\setcitestyle{" + ",".repeat(1e5) + "}"], ["{article}", "\\usepackage{natbib}\\setcitestyle{citesep=" + "~".repeat(1e5) + "}"], ["{elsarticle}", Array.from({ length: 8000 }, (_, i) => "\\biboptions{x" + i + "}").join("")]].map(([c, p]) => lineOf(new Engine().update(docOf(c, p, "\\citep{a}"), { cold: true })));
      check("natbib-setcitestyle-long-arguments", performance.now() - t0 < 2500 && long[0] === "(Ann,2000)." && /Ann,2000/.test(long[1]) && long[2] === "[1].", [Math.round(performance.now() - t0), long]);
      // (an edit before a section: the citations after it change too)
      const sdoc = (s) => "\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n\\section{Intro}\nText.\n\n" + s + " X.\n\n\\section{S}\nQQ \\citep{a}. QE\n\n" + SBIB + "\\end{document}\n", se = new Engine();
      se.update(sdoc("\\setcitestyle{numbers}"), { cold: true }); const after = lineOf(se.update(sdoc("\\citestyle{agu}")));
      check("natbib-setcitestyle-after-an-edit-before-a-section", after === "[Ann,2000].", after);
      // (without natbib these names are the document's own)
      const own = lineOf(new Engine().update(docOf("{article}", "\\newcommand\\setcitestyle[1]{own-#1}", "\\setcitestyle{square}"), { cold: true }));
      check("natbib-setcitestyle-a-documents-own", own === "own-square.", own);
    }
    // (natbib's bracket and separator options, as \citep's: pdflatex's under [square,comma])
    {
      const sq = new Engine().update("\\documentclass{article}\n\\usepackage[square,comma]{natbib}\n\\begin{document}\nE: \\citeyearpar{a}.\n\nF: \\citealp{a,b}.\n\nG: \\citealt{a,b}.\n\\begin{thebibliography}{2}\n\\bibitem[Ann(2000)]{a} A.\n\\bibitem[Bob(2001)]{b} B.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "");
      const got = (sq.match(/^\s*[E-G]: .*$/gm) || []).map((x) => x.trim()).join(" | ");
      check("natbib-citealt-family-options", got === "E: [2000]. | F: Ann, 2000, Bob, 2001. | G: Ann 2000, Bob 2001.", got);
    }
    // (the same under [super], the numbers raised and \citeyearpar's brackets and notes gone, and which of a key's
    //  citations names every author under [longnamesfirst]: its first, \citeauthor's and \citealt's too, \citealp's only
    //  author-year. Each line pdflatex's, spaces left out: TeX's around raised numbers aren't in the page's text)
    const LNFBODY = ["\\citeauthor{a}; \\citet{a}; \\citet{a}.", "\\citeyear{b}; \\citet{b}.", "\\citeyearpar{c}; \\citet{c}.", "\\citealp{d}; \\citet{d}; \\citealt{d}.", "\\citep{e}; \\citealt{e}.", "\\citealt*{f}; \\citealt{f}.", "\\citeauthor*{g}; \\citeauthor{g}; \\citet{g}.", "\\citealt{h}; \\citeauthor{h}; \\citealp{h}.", "\\citealt{i,i}; \\citeauthor{j,i}."].map((x, n) => n + 1 + ": " + x).join("\n\n") + "\n\\begin{thebibliography}{9}\n" + [..."abcdefghij"].map((c, n) => "\\bibitem[N" + c + "~et~al.(" + (1990 + n) + ")N" + c + ", Baker, and Other]{" + c + "} X.\n").join("") + "\\end{thebibliography}\n";
    const optRows = [
      ["natbib-citealt-family-super", "super", ALTBODY + "\n" + ALTBIB, "A:Jonesetal.1. | B:1. | C:Jonesetal.e.g.,1,eq.1. | D:see1;3p.2. | E:Jonesetal.. | F:Jones,Baker,andWilliams. | G:1990. | H:1990. | I:Jones,Baker,andWilliams1. | J:1. | K:Jonesetal.;James. | M:Jonesetal.1,2. | N:1991. | O:?. | P:1991. | Q:Jonesetal.1;James3. | R:James3;Jonesetal.1,p.4. | S:3p.2. | T:1991. | U:James. | V:1991;1990."],
      ["natbib-citealt-family-super-square-comma", "super,square,comma", ALTBODY + "\n" + ALTBIB, "A:Jonesetal.1. | B:1. | C:Jonesetal.e.g.,1,eq.1. | D:see1,3p.2. | E:Jonesetal.. | F:Jones,Baker,andWilliams. | G:1990. | H:1990. | I:Jones,Baker,andWilliams1. | J:1. | K:Jonesetal.,James. | M:Jonesetal.1,2. | N:1991. | O:?. | P:1991. | Q:Jonesetal.1,James3. | R:James3,Jonesetal.1,p.4. | S:3p.2. | T:1991. | U:James. | V:1991,1990."],
      ["natbib-citealt-family-longnamesfirst", "longnamesfirst", LNFBODY, "1:Na,Baker,andOther;Naetal.(1990);Naetal.(1990). | 2:1991;Nbetal.(1991). | 3:(1992);Ncetal.(1992). | 4:Nd,Baker,andOther,1993;Ndetal.(1993);Ndetal.1993. | 5:(Ne,Baker,andOther,1994);Neetal.1994. | 6:Nf,Baker,andOther1995;Nfetal.1995. | 7:Ng,Baker,andOther;Ngetal.;Ngetal.(1996). | 8:Nh,Baker,andOther1997;Nhetal.;Nhetal.,1997. | 9:Ni,Baker,andOther1998;Nietal.1998;Nj,Baker,andOther;Nietal.."],
      ["natbib-citealt-family-numbers-longnamesfirst", "numbers,longnamesfirst", LNFBODY, "1:Na,Baker,andOther;Naetal.[1];Naetal.[1]. | 2:1991;Nbetal.[2]. | 3:[1992];Ncetal.[3]. | 4:4;Ndetal.[4];Ndetal.4. | 5:[5];Neetal.5. | 6:Nf,Baker,andOther6;Nfetal.6. | 7:Ng,Baker,andOther;Ngetal.;Ngetal.[7]. | 8:Nh,Baker,andOther8;Nhetal.;8. | 9:Ni,Baker,andOther9,Nietal.9;Nj,Baker,andOther,Nietal.."],
      ["natbib-citealt-family-super-longnamesfirst", "super,longnamesfirst", LNFBODY, "1:Na,Baker,andOther;Naetal.1;Naetal.1. | 2:1991;Nbetal.2. | 3:1992;Ncetal.3. | 4:4;Ndetal.4;Ndetal.4. | 5:5;Neetal.5. | 6:Nf,Baker,andOther6;Nfetal.6. | 7:Ng,Baker,andOther;Ngetal.;Ngetal.7. | 8:Nh,Baker,andOther8;Nhetal.;8. | 9:Ni,Baker,andOther9;Nietal.9;Nj,Baker,andOther;Nietal.."],
    ];
    for (const [name, opt, body, want] of optRows) {
      const h = new Engine().update("\\documentclass{article}\n\\usepackage[" + opt + "]{natbib}\n\\begin{document}\n" + body + "\\end{document}\n", { cold: true }).chunks.join("\n");
      const got = (h.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").match(/^\s*[A-KM-V1-9]: .*$/gm) || []).map((x) => x.replace(/\s+/g, "")).join(" | ");
      check(name, got === want && (!opt.includes("super") || / al\.\s*<sup>/.test(h.replace(/&nbsp;|\u00a0/g, " "))), got);
    }
    // (by number, the note before at each of one author's: "Ann see 1, see 3")
    {
      const h = new Engine().update("\\documentclass{article}\n\\usepackage[numbers]{natbib}\n\\begin{document}\nA: \\citealt[see][p.~2]{a,c}.\n\\begin{thebibliography}{3}\n\\bibitem[Ann(2000)]{a} A.\n\\bibitem[Bob(2001)]{b} B.\n\\bibitem[Ann(2002)]{c} C.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ");
      check("natbib-citealt-family-numbers-note-at-each", h.includes("A: Ann see 1, see 3, p. 2."), h.slice(0, 200));
    }
    // ([numbers] with natbib's other options: their brackets and separators, sort for \citet too, one author's numbers
    //  together, \citet*'s and longnamesfirst's long names; and a document that defines these names itself, without
    //  natbib or over it. Each pdflatex's)
    {
      const NUMBIB = "\\begin{thebibliography}{9}\n\\bibitem[Ann et~al.(2000)Ann, Bob, and Cy]{a} A.\n\\bibitem[Dee(2001)]{b} B.\n\\bibitem[Ann et~al.(2002)Ann, Bob, and Cy]{c} C.\n\\end{thebibliography}\n";
      const lines = (cls, pre, body) => (new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body.map((x, n) => (n + 1) + ": " + x).join("\n\n") + "\n" + NUMBIB + "\\end{document}\n", { cold: true }).chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").match(/^\s*[1-9]: .*$/gm) || []).map((x) => x.trim().slice(3)).join(" | ");
      const BODY = ["\\citeyearpar{b,a}", "\\citealp{c,b,a}", "\\citeauthor{c,b,a}", "\\citep[see][p. 2]{c,b}", "\\citet[p. 2]{c,b}", "\\citet{a,c}", "\\citet[see][p. 9]{c,a}", "\\citet*{a}"];
      for (const [name, opt, want] of [
        ["round", "numbers,round", "(2001, 2000) | 3, 2, 1 | Ann et al., Dee, Ann et al. | (see 3, 2, p. 2) | Ann et al. (3), Dee (2, p. 2) | Ann et al. (1, 3) | Ann et al. (see 3, see 1, p. 9) | Ann, Bob, and Cy (1)"],
        ["square-semicolon", "numbers,square,semicolon", "[2001; 2000] | 3; 2; 1 | Ann et al.; Dee; Ann et al. | [see 3; 2, p. 2] | Ann et al. [3]; Dee [2, p. 2] | Ann et al. [1, 3] | Ann et al. [see 3, see 1, p. 9] | Ann, Bob, and Cy [1]"],
        ["angle", "numbers,angle", "<2001, 2000> | 3, 2, 1 | Ann et al., Dee, Ann et al. | <see 3, 2, p. 2> | Ann et al. <3>, Dee <2, p. 2> | Ann et al. <1, 3> | Ann et al. <see 3, see 1, p. 9> | Ann, Bob, and Cy <1>"],
        ["sort", "numbers,sort", "[2000, 2001] | 1, 2, 3 | Ann et al., Dee, Ann et al. | [see 2, 3, p. 2] | Dee [2], Ann et al. [3, p. 2] | Ann et al. [1, 3] | Ann et al. [see 1, see 3, p. 9] | Ann, Bob, and Cy [1]"],
      ]) { const got = lines("article", "\\usepackage[" + opt + "]{natbib}", BODY); check("natbib-numbers-options-" + name, got === want, got); }
      const OWN = "\\newcommand{\\citeauthor}[1]{AUTH-#1}\\newcommand*{\\citeyear}[1]{YR-#1}\\providecommand{\\citealp}[1]{ALP-#1}";
      const own = lines("article", OWN, ["\\citeauthor{a}, \\citeyear{b}, \\citealp{c}", "\\ifdefined\\citealt yes\\else no\\fi"]);
      const over = lines("article", "\\usepackage{natbib}\\providecommand{\\citealp}[1]{ALP-#1}\\renewcommand{\\citeyear}[1]{YR-#1}", ["\\citealp{b}, \\citeyear{b}"]);
      check("natbib-names-a-documents-own", own === "AUTH-a, YR-b, ALP-c | no" && over === "Dee, 2001, YR-b", { own, over });
      // (a class whose natbib the preview doesn't follow (achemso): said unsupported, never a "??" or a \label's number;
      //  \onlinecite is REVTeX's own, unsupported elsewhere, and a document's own before that)
      const rev = new Engine().update("\\documentclass{achemso}\n\\begin{document}\\section{One}\\label{a} \\citeauthor{a} \\citealt{b}\n" + NUMBIB + "\\end{document}\n", { cold: true }).chunks.join("");
      const sp = new Engine().update("\\documentclass[prb]{revtex4}\n\\begin{document}\\onlinecite{a,b}\n" + NUMBIB + "\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]+>/g, "");
      check("onlinecite-revtex4-prb-no-space", sp.startsWith("1,2"), sp.slice(0, 80));
      const onl = ["\\documentclass{article}\\usepackage{natbib}", "\\documentclass{acmart}", "\\documentclass{article}\\newcommand{\\onlinecite}[1]{OWN-#1}"].map((h) => new Engine().update(h + "\n\\begin{document}\\onlinecite{a}\n" + NUMBIB + "\\end{document}\n", { cold: true }).chunks.join(""));
      check("onlinecite-only-revtex", /class="unk"[^>]*>\\onlinecite/.test(onl[0]) && /class="unk"[^>]*>\\onlinecite/.test(onl[1]) && onl[2].includes("OWN-a"), onl.map((x) => x.slice(0, 200)));
      check("natbib-names-in-achemso-said-unsupported", /class="unk"[^>]*>\\citeauthor/.test(rev) && /class="unk"[^>]*>\\citealt/.test(rev) && !rev.includes("??"), rev.slice(0, 300));
      // (a name with math inside \text: its text once, not KaTeX's copies)
      setKatex((src) => src.includes("text") ? src : "<span><math><semantics><mi>Wey</mi><annotation>W-in</annotation></semantics></math><span>Wey</span></span>");
      const mt = new Engine().update("\\documentclass{article}\n\\usepackage{natbib,amsmath}\n\\begin{document}\n$x \\text{ by \\citeauthor{n}}$\n\\begin{thebibliography}{1}\n\\bibitem[{$\\alpha$-Co}(2003)]{n} N.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("");
      // (a stand-in for KaTeX: its MathML, with the TeX in an annotation, and then its HTML)
      check("natbib-author-with-math-in-math", (mt.match(/Wey-Co/g) || []).length === 1 && !/WeyWey|W-in/.test(mt.replace(/<li[\s\S]*$/, "")), mt.slice(0, 900));
      setKatex((src) => src);
    }
    // (text and links as pdflatex's with hyperref: by author and year both parts are linked, \citet's and \citep's too, by
    //  number the number, and \citeauthor's author always; an entry without an author, [(2000)], nothing for it, or
    //  "(author?)" by number; \citeyear and \citeyearpar have no starred form, so their key is the "*". [x] is a link)
    {
      const L = ["\\citeauthor{a}", "\\citeauthor*{l}", "\\citeyear{a}", "\\citet{a}", "\\citep{a}", "\\citealt{a,b}", "\\citealp{a}", "L\\citeauthor{e}R", "L\\citeauthor*{e}R", "\\citealt{e}", "\\citeauthor{y}", "Y \\citeyear*{a}", "P \\citeyearpar*{a}", "Q \\citeyearpar*[p]{a}"];
      const BIB = "\\begin{thebibliography}{9}\n\\bibitem[Ann(2000)]{a} X.\n\\bibitem[Ann(2001)]{b} X.\n\\bibitem[(2000)]{e} X.\n\\bibitem[Ann()]{y} X.\n\\bibitem[Lee et~al.(2003)Lee, Moe, and Poe]{l} X.\n\\end{thebibliography}\n";
      for (const [opt, want] of [
        ["", "[Ann]|[Lee, Moe, and Poe]|[2000]|[Ann] ([2000])|([Ann], [2000])|[Ann] [2000], [2001]|[Ann], [2000]|LR|LR|[2000]|[Ann]|Y a|P ()a|Q ()[p]a"],
        ["numbers", "[Ann]|[Lee, Moe, and Poe]|[2000]|Ann [[1]]|[[1]]|Ann [1], [2]|[1]|L[(author?)]R|L[(author?)]R|(author?) [3]|[Ann]|Y (year?)a|P [(year?)]a|Q [(year?)][p]a"],
      ]) {
        const h = new Engine().update("\\documentclass{article}\n\\usepackage[" + opt + "]{natbib}\n\\usepackage{hyperref}\n\\begin{document}\n" + L.map((x, n) => n + ": " + x + ";").join("\n\n") + "\n" + BIB + "\\end{document}\n", { cold: true }).chunks.join("\n");
        const got = [...h.replace(/<a [^>]*>/g, "[").replace(/<\/a>/g, "]").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").matchAll(/^\s*\d+: (.*);\s*$/gm)].map((m) => m[1].trim()).join("|");
        check("natbib-links-and-empty-parts-" + (opt || "author-year"), got === want, got);
      }
      // (a label's own \\href gives way to the citation's link: none inside another)
      const nest = new Engine().update("\\documentclass{article}\n\\usepackage{natbib,hyperref}\n\\begin{document}\nA: \\citet{h}, \\citeauthor{h}.\n\\begin{thebibliography}{1}\n\\bibitem[{\\href{http://y.org}{Web}(2015)}]{h} X.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join("").split("<h2")[0];
      check("natbib-links-not-nested", (nest.match(/<a /g) || []).length === 3 && !/<a [^>]*>(?:(?!<\/a>).)*<a /.test(nest) && /A: Web \(2015\), Web\./.test(nest.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ")), nest);
      // (natbib loaded again defines nothing: the document's own \citeauthor stays, as in LaTeX)
      const again = ["\\usepackage{natbib}", "\\RequirePackage{natbib}"].map((x) => new Engine().update("\\documentclass{article}\n\\usepackage{natbib}\n\\renewcommand{\\citeauthor}[1]{Local-#1}\n" + x + "\n\\begin{document}\nA: \\citeauthor{a}, \\citeyear{a}.\n" + BIB + "\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]+>/g, ""));
      check("natbib-loaded-again-keeps-the-documents", again.every((x) => x.includes("A: Local-a, 2000.")), again.map((x) => x.slice(0, 80)));
    }
    // (without natbib they are undefined, as in LaTeX: left as they were, not drawn as citations)
    const noNat = new Engine().update("\\documentclass{article}\n\\begin{document}\nA: \\citealt{jon90}.\n" + ALTBIB + "\\end{document}\n", { cold: true });
    check("natbib-citealt-family-only-under-natbib", /class="unk"[^>]*>\\citealt/.test(noNat.chunks.join("")) && !/Jones et al\. 1990/.test(noNat.chunks.join("")), noNat.chunks.join("").slice(0, 300));
  }
  // (a .bbl's own \url and \href (apsrev's, natbib-style), \providecommand'ed over the renderer's: their \endgroup closed
  //  more than they opened, ending the bibliography's group and every \providecommand in it, so each \bibinfo,
  //  \bibnamefont and \BibitemShut after the first \url was shown as an unknown command; the expected text is pdflatex's)
  {
    const r = new Engine().update("\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\nSee \\cite{a}.\n\\begin{thebibliography}{2}%\n\\makeatletter\n\\providecommand \\href [0]{\\begingroup \\@sanitize@url \\@href}%\n\\providecommand \\@href[1]{\\@@startlink{#1}\\@@href}%\n\\providecommand \\@@href[1]{\\endgroup#1\\@@endlink}%\n\\providecommand \\@sanitize@url [0]{\\catcode `\\\\12\\catcode `\\$12\\catcode\n  `\\&12\\catcode `\\#12\\catcode `\\^12\\catcode `\\_12\\catcode `\\%12\\relax}%\n\\providecommand \\@@startlink[1]{}%\n\\providecommand \\@@endlink[0]{}%\n\\providecommand \\url  [0]{\\begingroup\\@sanitize@url \\@url }%\n\\providecommand \\@url [1]{\\endgroup\\@href {#1}{\\urlprefix }}%\n\\providecommand \\urlprefix  [0]{URL }%\n\\providecommand \\bibinfo  [0]{\\@secondoftwo}%\n\\providecommand \\bibnamefont  [1]{#1}%\n\\providecommand \\BibitemOpen [0]{}%\n\\providecommand \\BibitemShut  [1]{}%\n\\makeatother\n\\bibitem{a}\\BibitemOpen \\bibinfo{author}{\\bibnamefont{Ada}}, \\bibinfo{howpublished}{\\url{https://example.org/x}} (\\bibinfo{year}{1843}).\\BibitemShut{NoStop}\n\\bibitem{b}\\BibitemOpen \\bibinfo{author}{\\bibnamefont{Bob}}, \\href{https://example.org/y}{\\bibinfo{title}{Notes}} (\\bibinfo{year}{1900}).\\BibitemShut{NoStop}\n\\end{thebibliography}\n\\end{document}\n", { cold: true }), t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    check("bbl-providecommand-keeps-the-hosts-url", t === "See [1].References[1] Ada, https://example.org/x (1843).[2] Bob, Notes (1900)." && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
  }
  // (and a document that never loads url or hyperref and provides its own \url: the renderer's is kept, an intended
  //  divergence from LaTeX (which would use the document's), and the address is still shown, never dropped)
  {
    const r = new Engine().update("\\documentclass{article}\n\\providecommand{\\url}[1]{\\texttt{#1}}\n\\begin{document}\nSee \\url{https://example.org/z} now.\n\\end{document}\n", { cold: true });
    const t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    check("own-providecommand-url-still-shows-the-address", t === "See https://example.org/z now." && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
  }
  // (Codex round 1 of #19527: \url and \href are the machine's, read as hyperref reads them, so \providecommand leaves
  //  them and only them; \ifdefined, \let and an unrelated \providecommand behave as before, and a % in an address is kept;
  //  each line is pdflatex's)
  {
    const rows = [
      ["href-percent-address-in-a-provided-bbl-href", "\\usepackage{hyperref}", "\\begin{thebibliography}{2} \\providecommand{\\href}{\\begingroup\\catcode37=12\\relax\\linktext} \\providecommand{\\linktext}[2]{\\endgroup#2} \\bibitem{a}\\href{a%20b.pdf}{Read} End. \\bibitem{b}Next. \\end{thebibliography}", "References [1] Read End. [2] Next."],
      ["provided-href-is-defined-to-ifdefined", "\\usepackage{hyperref}\\providecommand{\\href}[2]{#2}", "\\ifdefined\\href \\href{doc.pdf}{Read}\\else Missing\\fi.", "Read."],
      ["let-to-a-provided-command-keeps-it", "\\usepackage{hyperref}\\providecommand{\\texorpdfstring}[2]{#1}\\let\\mytitle\\texorpdfstring", "A \\mytitle{word}{PDF}.", "A word."],
      ["unrelated-providecommand-keeps-its-content", "\\providecommand{\\note}[1]{#1}", "Before \\note{important} after.", "Before important after."],
      ["beamer-name-providecommand-in-an-article", "\\providecommand{\\alt}[2]{#2}", "A \\alt{draft}{final} B.", "A final B."],
      ["href-options-dropped", "\\usepackage{hyperref}", "A \\href[page=2]{doc.pdf}{word} B.", "A word B."],
      ["href-percent-address", "\\usepackage{hyperref}", "\\href{a%20b.pdf}{Read} End.", "Read End."],
      ["own-url-without-the-package", "\\newcommand{\\url}{guide.pdf}", "See \\url{} for details.", "See guide.pdf for details."],
      ["ifdefined-href-without-hyperref", "", "\\ifdefined\\href\\href{guide.pdf}{Guide}\\else Guide (guide.pdf)\\fi.", "Guide (guide.pdf)."],
      ["href-options-then-a-comment", "\\usepackage{hyperref}", "A \\href[page=2]% print edition\n  {guide.pdf}{Read} B.", "A Read B."],
    ];
    for (const [name, pre, body, want] of rows) {
      const r = new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", { cold: true });
      const t = r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim();
      check(name, t === want && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
    }
  }
  // (the #19527 narrow: a class or package that loads hyperref or url defines \href and \url as the package does, as
  //  pdflatex's \ifdefined reports them: beamer, achemso, the doi package; each line pdflatex's)
  {
    const rows = [
      ["beamer-href-options-in-a-frame", "beamer", "", "\\begin{frame}{T}\nA \\href[page=2]{guide.pdf}{Read} B.\nNext line.\n\\end{frame}", "T A Read B. Next line."],
      ["beamer-href-percent-in-a-fragile-frame", "beamer", "", "\\begin{frame}[fragile]{U}\nC \\href{my%20guide.pdf}{Read} D.\nNext line.\n\\end{frame}", "U C Read D. Next line."],
      ["achemso-url-percent", "achemso", "", "See \\url{a%2Fb} after.", "See a%2Fb after."],
      ["revtex4-url-percent", "revtex4", "", "See \\url{my%20guide.pdf} for details.", "See my%20guide.pdf for details."],
      ["doi-package-href-percent", "article", "\\usepackage{doi}", "A \\href{my%20guide.pdf}{Read} B.", "A Read B."],
    ];
    // (revtex4's own \\href reads % as a comment, as pdflatex does)
    // (and it is no unknown class)
    { const known = (c) => !new Engine().update("\\documentclass{" + c + "}\n\\begin{document}\nA\n\\end{document}\n", { cold: true }).problems.some((p) => p.kind === "class"); check("revtex4-is-a-known-class", known("revtex4") && !known("revtex5"), null); }
    check("revtex4-href-comment", new Engine().update("\\documentclass{revtex4}\n\\begin{document}\nA \\href{http://x.org/%\ny}{Read} B.\n\\end{document}\n", { cold: true }).chunks.join("").includes('href="http://x.org/y"'), null);
    for (const [name, cls, pre, body, want] of rows) {
      const r = new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", { cold: true });
      const t = r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim();
      check(name, t.endsWith(want) && !r.problems.some((p) => /url|href/.test(p.name)), [t, r.problems.map((p) => p.kind + ":" + p.name)]);
    }
  }
  // (url's \path, \Url, \urldef and \DeclareUrlCommand and hyperref's \nolinkurl: the address as written, "%" no comment;
  //  each line pdflatex's. Without the packages \path is no command, and said; TikZ's own in a picture stays its own)
  {
    const run = (pk, b) => { const r = new Engine().update("\\documentclass{article}" + (pk && "\\usepackage{" + pk + "}") + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true }); return [r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim(), r.problems.map((p) => p.kind + ":" + p.name).join()]; };
    for (const [pk, b, want] of [
      ["url", "A \\path{src/a_b%c#d.txt} B", "A src/a_b%c#d.txt B"],
      ["url", "A \\path|C:\\a_b| B", "A C:\\a_b B"],
      ["url", "A \\path+a{b+ B", "A a{b B"],
      ["hyperref", "A \\path|a%b| \\path{src/a_b~c.txt} B", "A a%b src/a_b~c.txt B"],
      ["url", "\\path{a\\_b} \\path{a\\b} \\path{a b c} B", "a\\_b a\\b abc B"],
      ["url", "A\\footnote{\\path{x\\y_z}} B", "A 1 B 1 x\\y_z"],
      ["hyperref", "A \\nolinkurl{a_b%c#d} \\nolinkurl{a\\_b\\%c} B", "A a_b%c#d a_b%c B"],
      ["url", "\\urldef{\\myurl}\\url{http://a.b/c%d_e}A \\myurl\\ B", "A http://a.b/c%d_e B"],
      ["url", "\\urldef\\myurl\\path{a_b%c}A\\footnote{See \\myurl.} B", "A 1 B 1 See a_b%c."],
      ["url", "\\urldef{\\a}\\path|a%b_c|\\a B", "a%b_c B"],
      ["url", "\\DeclareUrlCommand\\email{\\urlstyle{rm}}A \\email{a_b@c.d} \\email|a%b| B", "A a_b@c.d a%b B"],
      ["url", "\\DeclareUrlCommand\\p{\\def\\x{in}}\\def\\x{out}\\p{c} \\x", "c out"],
      ["url", "\\path{C:\\d\\} B", "C:\\d\\ B"],
      ["url", "\\DeclareUrlCommand\\q{Q:}\\q{c} B", "Q: c B"],
      ["url", "\\newcommand{\\email}{\\begingroup\\urlstyle{rm}\\Url}A \\email{a_b%c@d} B", "A a_b%c@d B"],
      ["url", "A \\url(a%b( B", "A a%b B"],
      ["hyperref", "A {\\catcode37=12 \\nolinkurl{test}} B %hidden", "A test B"],
      ["url", "{\\catcode37=12 \\url{x} \\path{y}} A %hidden", "x y A"],
      ["url", "\\urldef{\\site}{\\url}{a%b}A \\site{} B", "A a%b B"],
      ["hyperref", "\\def\\base{one}\\urldef{\\site}\\url{\\base/a}\\def\\base{two}A \\site{} B", "A one/a B"],
      ["hyperref", "\\urldef{\\site}\\nolinkurl{a\\%b}A \\site{} B", "A a%b B"],
      ["url", "\\urldef{\\site}\\path{a##b###c}A \\site{} \\path{a##b} B", "A a#b##c a##b B"],
      ["url", "A \\path~a%b~ \\path(c%d( \\path[e%f[ \\path^g%h^ \\path xi%jx B", "A a%b c%d e%f g%h i%j B"],
      ["url", "\\DeclareUrlCommand\\f{}A \\f~a%b~ \\f_c%d_ B", "A a%b c%d B"],
      ["url", "\\newcommand\\file[1]{\\path|#1|}A \\file{a_b} \\textbf{\\path|x_y| z} B", "A a_b x_y z B"],
      ["url", "\\newcommand\\g[1]{\\url|#1|}A \\g{a/b} B", "A a/b B"],
      ["hyperref", "\\let\\showme\\nolinkurl A \\showme{a%b} B", "A a%b B"],
      ["hyperref", "A \\nolinkurl{a b c} \\nolinkurl{a##b} \\nolinkurl{a\\\\b} B", "A abc a#b a\\b B"],
      ["bookmark", "A \\path{a_b%c} B", "A a_b%c B"],
      ["hyperref", "A \\url|a/b| B", "A | a/b| B"],
      ["hyperref", "\\newcommand{\\file}{Project Plan.pdf}\\urldef{\\plan}\\url{\\file}A \\plan{} \\nolinkurl{\\file} B", "A ProjectPlan.pdf ProjectPlan.pdf B"],
      ["hyperref", "\\newcommand{\\file}[1]{\\nolinkurl{x#1}}A \\file{a##b\\#c##1} B", "A xa#b#c#1 B"],
    ]) { const [t, e] = run(pk, b); check("url-command " + pk + " " + b, t === want && e === (pk === "bookmark" ? "package:bookmark" : ""), [t, e]); }
    for (const [b, want, hy] of [["A \\path{a b} \\path|c d| B", "A a b c d B"], ["\\urldef\\x\\path{a b}\\DeclareUrlCommand\\f{}A \\x{} \\f{c d} B", "A a b c d B"],
      ["A \\nolinkurl{Project Plan.pdf} B", "A Project Plan.pdf B", 1], ["\\urldef{\\p}\\url{Project Plan.pdf}\\urldef{\\q}\\nolinkurl{a b}A \\p{} \\q{} B", "A Project Plan.pdf a b B", 1]])
      for (const [o, pre] of [["", "\\usepackage[obeyspaces]{url}"], ["", "\\PassOptionsToPackage{obeyspaces}{url}\\usepackage{url}"], ["[obeyspaces]", "\\usepackage{url}"]]) {
        const r = new Engine().update("\\documentclass" + o + "{article}" + pre + (hy ? "\\usepackage{hyperref}" : "") + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true }), t = r.chunks.join("").replace(/<[^>]+>/g, "").trim(); check("url-command-obeyspaces " + o + pre + b, t === want && !r.problems.length, [t, r.problems]);
      }
    check("url-command-path-without-the-package", run("", "\\path{a}")[1] === "command:path", run("", "\\path{a}"));
    check("url-command-path-alone-said", run("url", "\\path a")[1] === "command:path", run("url", "\\path a"));
    for (const pic of ["\\begin{tikzpicture}\\path (0,0) -- (1,1) (2,0) -- (3,1);\\path[draw] (0,0) -- (1,1);\\path |a| b;\\end{tikzpicture}", "\\tikz\\path (0,0) -- (1,1); C", "\\tikz \\path node {green}; C"]) { const [a, b] = ["tikz", "url,tikz"].map((p) => run(p, pic + " D").join()); check("url-command-tikz-path " + pic, a === b, [a, b]); }
    { const [t, e] = run("url,tikz", "\\begin{tikzpicture}\\path (0,0);\\end{tikzpicture} \\path{a_b}"); check("url-command-path-after-a-picture", t === "a_b" && !e.includes("path"), [t, e]); }
  }
  // (a package's commands the machine reads itself, \citep, \cref, \eqref, \autoref, \py, ...: undefined until the document
  //  loads the package or a class or package that loads it, so the document's own definition is the one used, where it was
  //  dropped without a word; loading replaces an earlier definition, or keeps it, as pdflatex's \meaning shows for each)
  {
    const text = (r) => r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const run = (cls, pre, body, files, first = "\\documentclass" + cls) => {
      const f = Object.fromEntries(Object.entries(files ?? {}).map(([k, v]) => ["/p/" + k, v]));
      const inputs = { files: new Map(Object.entries(f)), resolve: (n) => (f["/p/" + n] !== undefined ? { key: "/p/" + n } : { why: "not found" }), jobname: "main" };
      return new Engine().update(first + "\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", { cold: true, ...(files ? { inputs } : {}) });
    };
    const A = "{article}", kinds = (r) => r.problems.map((p) => p.kind + ":" + p.name), redefined = (r) => kinds(r).filter((k) => k.startsWith("redefined"));
    for (const how of ["newcommand", "providecommand", "DeclareRobustCommand"])
      for (const nm of ["citep", "citet", "cref", "Cref", "autoref", "nameref", "eqref", "hyperlink", "py", "Verb", "lstinline", "needspace", "import"]) {
        const r = run(A, "\\" + how + "{\\" + nm + "}[1]{(see #1)}", "A \\" + nm + "{k} B.");
        check("own-" + nm + "-by-" + how, text(r) === "A (see k) B." && !r.problems.length, [text(r), kinds(r)]);
      }
    const CITEP = "\\ifdefined\\citep Yes\\else No\\fi.", EQREF = "\\ifdefined\\eqref Yes\\else No\\fi.";
    const S = "\\section{S}\\label{k}", D = "\\makeatletter\\ifdefined\\citep Yes\\else No\\fi, \\@ifundefined{cref}{no}{yes}, \\ifx\\eqref\\undefined no\\else yes\\fi.";
    for (const [name, cls, pre, body, want, files, first] of [
      ["owned-undefined-without-the-package", A, "", D, "No, no, no."],
      ["owned-defined-with-the-package", A, "\\usepackage{natbib,cleveref,mathtools}", D, "Yes, yes, yes."],
      ["owned-unloaded-still-drawn", A, "", "A \\citep{k} B \\cref{s} C \\Verb|a_b|.", "A [k] B ?? C a_b."],
      ["owned-let-without-the-package", A, "\\let\\old\\citep\\renewcommand{\\citep}[1]{see \\old{#1}}", "A \\citep{k}.", "A see [k]."],
      ["owned-renewed-after-the-package", A, "\\usepackage{natbib}\\renewcommand{\\citep}[1]{OWN #1}", "A \\citep{k}.", "A OWN k."],
      ["owned-provided-after-the-package", A, "\\usepackage{natbib}\\providecommand{\\citep}[1]{OWN #1}", "A \\citep{k}.", "A (k)."],
      ["natbib-replaces-an-earlier-citep", A, "\\providecommand{\\citep}[1]{OWN #1}\\usepackage{natbib}", "A \\citep{k}.", "A (k)."],
      ["cleveref-replaces-an-earlier-cref", A, "\\providecommand{\\cref}[1]{OWN #1}\\usepackage{cleveref}", S + "A \\cref{k}.", "1SA section 1."],
      ["amsmath-replaces-an-earlier-eqref", A, "\\newcommand{\\eqref}[1]{OWN #1}\\usepackage{amsmath}", S + "A \\eqref{k}.", "1SA (1)."],
      ["hyperref-replaces-an-earlier-nameref", A, "\\providecommand{\\nameref}[1]{OWN #1}\\usepackage{hyperref}", S + "A \\nameref{k}.", "1SA S."],
      ["hyperref-keeps-an-earlier-autoref", A, "\\providecommand{\\autoref}[1]{OWN #1}\\usepackage{hyperref}", S + "A \\autoref{k}.", "1SA OWN k."],
      ["loaded-again-keeps-the-renewed", A, "\\usepackage{amsmath}\\renewcommand{\\eqref}[1]{R #1}\\usepackage{mathtools}\\usepackage{amsmath}", "A \\eqref{k}.", "A R k."],
      ["amsart-has-eqref", "{amsart}", "", "\\ifdefined\\eqref Yes\\else No\\fi.", "Yes."],
      ["amsart-nomath-has-none", "[nomath]{amsart}", "", "\\ifdefined\\eqref Yes\\else No\\fi.", "No."],
      ["acmart-without-natbib", "[sigconf,natbib=false]{acmart}", "", "\\ifdefined\\citep Yes\\else No\\fi\\ifdefined\\autoref Yes\\else No\\fi.", "NoYes."],
      ["revtex-has-citep", "{revtex4-2}", "", "\\ifdefined\\citep Yes\\else No\\fi\\ifdefined\\eqref Yes\\else No\\fi.", "YesNo."],
      ["own-sty-defines-them", A, "\\usepackage{mine}", "A \\citep{k} \\cref{k}.", "A (see k) Sec k.", { "mine.sty": "\\newcommand{\\citep}[1]{(see #1)}\\providecommand{\\cref}[1]{Sec #1}" }],
      ["own-sty-loads-the-package", A, "\\usepackage{mine}\\providecommand{\\cref}[1]{DOC}", S + "A \\cref{k}.", "1SA section 1.", { "mine.sty": "\\RequirePackage{cleveref}" }],
      // (a class or package named by a macro, and options forwarded, taken from the class, in a macro, or turned off later)
      ["package-named-by-a-macro", A, "\\def\\pkg{cleveref}\\usepackage{\\pkg}\\providecommand{\\cref}[1]{Mine #1}", S + "A \\cref{k}.", "1SA section 1."],
      ["class-named-by-a-macro", "{article}", "", "\\ifdefined\\eqref Y\\else N\\fi.", "Y.", null, "\\def\\mycls{amsart}\\documentclass{\\mycls}"],
      ["options-forwarded", A, "\\PassOptionsToPackage{natbib=true}{biblatex}\\usepackage{biblatex}", CITEP, "Yes."],
      ["options-forwarded-to-a-class", "", "", EQREF, "No.", null, "\\PassOptionsToClass{nomath}{amsart}\\documentclass{amsart}"],
      ["options-forwarded-then-off", A, "\\PassOptionsToPackage{natbib=true}{biblatex}\\usepackage[natbib=false]{biblatex}", CITEP, "No."],
      ["class-options-to-tcolorbox", "[theorems]{article}", "\\usepackage{tcolorbox}", EQREF, "Yes."],
      ["class-options-not-to-biblatex", "[natbib=true]{article}", "\\usepackage{biblatex}", CITEP, "No."],
      ["option-in-a-macro", A, "\\def\\opt{theorems}\\usepackage[\\opt]{tcolorbox}", EQREF, "Yes."],
      ["last-natbib-option-decides", A, "\\usepackage[natbib=true,natbib=false]{biblatex}\\providecommand{\\citep}[1]{Mine #1}", "A \\citep{k}.", "A Mine k."],
      ["natbib-false-then-true", A, "\\usepackage[natbib=false,natbib={true}]{biblatex}", CITEP, "Yes."],
      // (tcolorbox's libraries, as options and by \tcbuselibrary)
      ["tcolorbox-all", A, "\\usepackage[all]{tcolorbox}", EQREF + "\\ifdefined\\autoref Yes\\fi\\ifdefined\\mintinline Yes\\fi", "Yes.YesYes"],
      ["tcolorbox-alone", A, "\\usepackage{tcolorbox}", EQREF, "No."],
      ["tcolorbox-listingsutf8", A, "\\usepackage[listingsutf8]{tcolorbox}", "\\ifdefined\\lstinline Yes\\else No\\fi.", "Yes."],
      ["tcbuselibrary", A, "\\usepackage{tcolorbox}\\tcbuselibrary{skins, theorems}", EQREF, "Yes."],
      ["own-tcbuselibrary", A, "\\newcommand{\\tcbuselibrary}[1]{(#1)}", "A \\tcbuselibrary{theorems} " + EQREF, "A (theorems) No."],
      // (doc loads hyperref at \begin{document}, unless told not to)
      ["doc-loads-hyperref-later", A, "\\usepackage{doc}\\ifdefined\\autoref\\def\\was{Yes}\\else\\def\\was{No}\\fi", "\\was, \\ifdefined\\autoref Yes\\else No\\fi.", "No, Yes."],
      ["doc-nohyperref", A, "\\usepackage[nohyperref]{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "No."],
      ["doc-nohyperref-true", "[nohyperref=true]{ltxdoc}", "\\AtBeginDocument{\\providecommand{\\autoref}[1]{Part~\\ref{#1}}}", S + "A \\autoref{k}.", "1SA Part 1."],
      ["doc-nohyperref-true-package", A, "\\usepackage[nohyperref=true]{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "No."],
      ["doc-nohyperref-false", A, "\\usepackage[nohyperref,nohyperref=false]{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "Yes."],
      ["doc-last-hyperref-option-decides", A, "\\usepackage[nohyperref=true,hyperref=true]{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "Yes."],
      ["doc-hyperref-then-off", A, "\\usepackage[hyperref=true,nohyperref=true]{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "No."],
      ["doc-again-without-hyperref", "{ltxdoc}", "\\usepackage[nohyperref]{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "No."],
      ["doc-again-keeps-nohyperref", "[nohyperref]{ltxdoc}", "\\usepackage{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "No."],
      ["doc-again-with-hyperref", "[nohyperref]{ltxdoc}", "\\usepackage[hyperref]{doc}\\usepackage{doc}", "\\ifdefined\\autoref Yes\\else No\\fi.", "Yes."],
      // (memoir has a \hyperlink of its own, and provides \Cref at \begin{document})
      ["memoir-has-hyperlink-and-Cref", "{memoir}", "\\providecommand{\\hyperlink}[2]{M#2}", "\\hyperlink{a}{T}. \\ifdefined\\Cref Yes\\else No\\fi\\ifdefined\\cref Yes\\else No\\fi\\ifdefined\\hypertarget Yes\\else No\\fi.", "T. YesNoNo."],
      ["memoir-provides-Cref", "{memoir}", "\\providecommand{\\Cref}[1]{Mine #1}", "A \\Cref{k}.", "A Mine k."],
      ["subfiles-the-class", "{subfiles}", "\\providecommand{\\subfile}[1]{Mine #1}", "A \\subfile{k}\\ifdefined\\import Yes\\fi.", "A Mine kYes."],
      ["ltxdoc-loads-hyperref-later", "{ltxdoc}", "", "\\ifdefined\\autoref Yes\\else No\\fi.", "Yes."],
      // (a \let to a name nobody defined, and a name \csname or \let made \relax: undefined to \providecommand)
      ["let-to-undefined-is-undefined", A, "\\let\\cref\\Cref\\providecommand{\\cref}[1]{Mine #1}", S + "A \\cref{k}.", "1SA Mine k."],
      ["let-to-undefined-ifdefined", A, "\\let\\saved\\citep\\let\\again\\saved", "\\ifdefined\\saved Yes\\else No\\fi\\ifx\\again\\undefined No\\else Yes\\fi. \\again{k}", "NoNo. [k]"],
      ["let-to-undefined-in-a-group", A, "", "{\\let\\zz\\citep \\zz{k}} \\providecommand{\\zz}[1]{Mine #1}\\zz{k}\\let\\zz\\undefined.", "[k] Mine k."],
      ["provided-by-csname", A, "\\expandafter\\providecommand\\csname cref\\endcsname[1]{Mine #1}", "A \\cref{k}.", "A Mine k."],
      ["new-by-csname", A, "\\expandafter\\newcommand\\csname cref\\endcsname[1]{Mine #1}", "A \\cref{k}.", "A Mine k."],
      ["new-over-relax", A, "\\newcommand{\\norm}[1]{A#1}\\let\\norm\\relax\\newcommand{\\norm}[1]{B#1}", "\\norm{x}.", "Bx."],
      ["provided-over-relax", A, "\\let\\cref\\relax\\providecommand{\\cref}[1]{Mine #1}", "A \\cref{k}.", "A Mine k."],
      ["own-sty-provides-then-natbib", A, "\\usepackage{mine,natbib}", "A \\citep{k}.", "A (k).", { "mine.sty": "\\providecommand{\\citep}[1]{OWN}" }],
    ]) { const r = run(cls, pre, body, files, first); check(name, text(r) === want && !redefined(r).length, [text(r), kinds(r)]); }
    for (const [name, cls, pre] of [["natbib", A, "\\usepackage{natbib}"], ["elsarticle", "{elsarticle}", ""]]) {
      const r = run(cls, pre, "\\newcommand{\\citep}[1]{OWN #1}A \\citep{k}.");
      check("newcommand-citep-already-defined-with-" + name, text(r).endsWith(name === "natbib" ? "A (k)." : "A [k].") && redefined(r).length === 1, [text(r), kinds(r)]);
    }
    // (an edit, the document expanded again from a checkpoint: as a cold run gives it)
    const pad = Array.from({ length: 30 }, (_, i) => "\\section{S" + i + "}\\label{s" + i + "} text \\citep{a} \\cref{s1}.\n\n").join("");
    for (const [name, text2] of [["definition", "{T}\\newcommand{\\cref}[1]{OWN #1}"], ["let", "{T}\\let\\cref\\citep"], ["title", "{T}"]]) {
      const src = "\\documentclass{article}\n\\begin{document}\n" + pad + "\\end{document}\n", at = src.indexOf("{S15}"), after = src.slice(0, at) + text2 + src.slice(at + 5);
      const inc = incremental(coldRun(new Map([["m.tex", src]]), "m.tex"), { start: at, end: at + 5, text: text2 }), cold = coldRun(new Map([["m.tex", after]]), "m.tex");
      check("owned-incremental-" + name, inc.stats.mode !== "full" && JSON.stringify(inc.res.unitDigests) === JSON.stringify(cold.unitDigests), inc.stats.mode);
    }
  }
  // (\arabic, \roman, \Roman, \alph, \Alph and \fnsymbol of a counter in the text and in a \the of the document's own: they
  //  were unknown commands (installed where the machine never read them), so \renewcommand\theqn{\arabic{qn}} printed
  //  "\arabicqn"; the expected line is pdflatex's for this source; enumitem's \arabic* stays the item's, above)
  {
    const src = "\\documentclass{article}\n\\begin{document}\n\\newcounter{qn}\\renewcommand\\theqn{\\arabic{qn}}\\stepcounter{qn}Q\\theqn. \\refstepcounter{qn}\\label{a}R\\theqn, see \\ref{a}.\n\\setcounter{qn}{7}S\\arabic{qn} \\roman{qn} \\alph{qn} \\Roman{qn} \\Alph{qn}.\n\\newcounter{fn}" + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => "\\setcounter{fn}{" + k + "}[\\fnsymbol{fn}]").join("") + "\n\\newcounter{sub}[qn]\\setcounter{sub}{4}\\renewcommand\\thesub{\\theqn.\\alph{sub}}T\\thesub. \\stepcounter{qn}U\\thesub.\n\\end{document}\n";
    const r = new Engine().update(src, { cold: true }), t = r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    check("counter-formats-in-text-and-the", t === "Q1. R2, see 2. S7 vii g VII G. [∗][†][‡][§][¶][‖][∗∗][††][‡‡] T7.d. U8.." && !r.problems.length, [t, r.problems.map((p) => p.kind + ":" + p.name)]);
  }
  // (Codex round 1 of #19499: \setcounter's and \addtocounter's value ends at the argument, as LaTeX's \relax ends it, so
  //  digits formatted right after are never read into it; each line is pdflatex's)
  {
    const one = (b) => new Engine().update("\\documentclass{article}\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true });
    const txt = (r) => r.chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const rows = [
      ["format-right-after-setcounter", "\\newcounter{q}\\setcounter{q}{7}\\arabic{q}. \\refstepcounter{q}\\label{x}See \\ref{x}.", "7. See 8."],
      ["format-right-after-addtocounter", "\\newcounter{q}\\stepcounter{q}\\addtocounter{q}{2}\\theq. \\refstepcounter{q}\\label{x}See \\ref{x}.", "3. See 4."],
      ["format-after-a-negative-addtocounter", "\\newcounter{q}\\setcounter{q}{3}\\addtocounter{q}{-1}Z[\\arabic{q}][\\alph{q}][\\Roman{q}].", "Z[2][b][II]."],
      ["formats-of-zero-and-a-negative", "\\newcounter{q}\\setcounter{q}{-2}D[\\roman{q}] \\setcounter{q}{0}E[\\alph{q}][\\fnsymbol{q}][\\Roman{q}].", "D[] E[][][]."],
    ];
    for (const [name, b, want] of rows) { const r = one(b); check(name, txt(r) === want && !r.problems.length, [txt(r), r.problems.map((p) => p.kind + ":" + p.name)]); }
    // (and a format the preview can't give right is said, never a made-up value: a name that isn't a counter, and values LaTeX
    //  refuses; the page's is the page mark, sweep-thepage-known-difference)
    const said = [
      ["A[\\arabic{missing}].", "arabic"],
      ["\\newcounter{q}\\setcounter{q}{10}A[\\fnsymbol{q}].", "fnsymbol"],
      ["\\newcounter{q}\\setcounter{q}{27}A[\\alph{q}].", "alph"], ["\\newcounter{q}\\setcounter{q}{100001}A[\\Roman{q}].", "Roman"],
    ];
    // (a counter reset within one the renderer numbers, \newcounter{ex}[enumi], from 0 again at each item; one reset
    //  within a section too: as pdflatex)
    { const r = one("\\newcounter{ex}[enumi]\\begin{enumerate}\\item \\stepcounter{ex}A[\\arabic{ex}] \\item \\stepcounter{ex}B[\\arabic{ex}]\\end{enumerate} \\newcounter{sub}[section]\\section{X}\\stepcounter{sub}S[\\arabic{sub}].");
      check("format-of-a-counter-reset-by-an-item", /A\[1\].*B\[1\].*S\[1\]\.$/.test(txt(r)) && !r.problems.length, [txt(r)]); }
    check("formats-it-cant-give-are-said", said.every(([b, cmd]) => { const r = one(b); return r.problems.some((p) => p.kind === "command" && p.name === cmd) && !/\[[\d∗†‡§¶‖]+\]/.test(txt(r).replace(/\\\w+/g, "")); }), said.map(([b]) => txt(one(b))));
  }
  // (the structure sweep, rank 3, each line pdflatex's for the probe: \footnotemark and \footnotetext, a minipage's own
  //  lettered notes, a theorem's counter set, \verb*'s visible spaces; \thepage a documented difference)
  {
    const T = (d) => new Engine().update(d, { cold: true }).chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,)\]])/g, "$1").trim();
    const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\n\\begin{document}\\pagestyle{empty}\n" + body + "\n\\end{document}\n";
    for (const [name, d, want] of [
      ["sweep-footnotetext-after-footnotemark", doc("", "Leaf\\footnotemark{} and stem.\\footnotetext{Green.}"), "Leaf 1 and stem. 1 Green."],
      ["sweep-footnotemark-with-a-number", doc("", "First\\footnote{Shared.} and next\\footnotemark[1]."), "First 1 and next 1. 1 Shared."],
      ["sweep-footnotemarks-step-and-numbered-texts", doc("", "A\\footnotemark{} B\\footnotemark.\\footnotetext[1]{Red.}\\footnotetext[2]{Blue.}"), "A 1 B 2. 1 Red. 2 Blue."],
      ["sweep-minipage-footnotes-lettered-apart", doc("", "\\begin{minipage}{4cm}Leaf\\footnote{Green.}\\end{minipage}\\par Stem\\footnote{Brown.}."), "Leaf a a Green. Stem 1. 1 Brown."],
      ["sweep-minipage-numbered-notes-and-texts", doc("", "\\begin{minipage}{6cm}A\\footnote{Red.} B\\footnotemark{} C\\footnotetext{Blue.} D\\footnote[3]{Gold.} E\\footnotetext[2]{Grey.}\\end{minipage}"), "A a B 1 C D c E a Red. a Blue. c Gold. b Grey."],
      ["sweep-title-notes-not-in-a-minipage", doc("\\title{T\\thanks{Note.}}\\author{A}\\date{}", "\\maketitle\\begin{minipage}{6cm}Box.\\end{minipage}\\par After."), "T ∗ A Box. After. ∗ Note."],
      ["sweep-note-text-is-a-group", doc("", "\\def\\m{Outer}A\\footnotemark.\\footnotetext{\\def\\m{Inner}\\m} \\m\\footnote{\\def\\m{In}\\m} \\m."), "A 1. Outer 2 Outer. 1 Inner 2 In"],
      ["sweep-mark-with-the-counters-value", doc("", "A\\footnote{Shared.} B\\footnotemark[\\value{footnote}] C\\footnote{New.}"), "A 1 B 1 C 2 1 Shared. 2 New."],
      ["sweep-addtocounter-after-marks", doc("", "A\\footnotemark{} B\\footnotemark.\\addtocounter{footnote}{-1}\\footnotetext{Red.}"), "A 1 B 2. 1 Red."],
      ["sweep-addtocounter-after-a-minipage", doc("", "\\begin{minipage}{6cm}A\\footnote{Note.}\\end{minipage}\\addtocounter{footnote}{1}B\\footnote{Page.}"), "A a a Note. B 2 2 Page."],
      ["sweep-footnotetext-of-two-paragraphs", doc("", "A\\footnotemark.\\footnotetext{First.\\par Second.\n\nThird.} Tail."), "A 1. Tail. 1 First. Second. Third."],
      ["sweep-footnotetext-label", doc("", "\\section{S}A\\footnotemark[5].\\footnotetext[5]{Note.\\label{n}}See \\ref{n}."), "1 S A 5.See 5. 5 Note."],
      ["sweep-minipage-text-at-zero-label", doc("", "\\section{S}\\begin{minipage}{6cm}\\footnotetext{Note.\\label{z}}See [\\ref{z}].\\end{minipage}"), "1 S See []. Note."],
      ["sweep-note-number-in-braces", doc("", "A\\footnotetext{Zero.} B\\footnotemark[\\value{footnote}] C\\footnote[{7}]{Seven.} D\\footnote{One.}"), "A B 0 C 7 D 1 0 Zero. 7 Seven. 1 One."],
      ["sweep-footnotetext-steps-nothing-in-a-minipage", doc("", "\\begin{minipage}{6cm}A\\footnotetext{Zero.} B\\footnotemark[\\value{mpfootnote}] C\\footnote{One.}\\end{minipage}"), "A B 0 C a Zero. a One."],
      ["sweep-mark-with-the-counters-own-format", doc("", "A\\footnote{One.\\label{f}} B\\footnotemark[\\thefootnote] C\\footnotemark[\\arabic{footnote}] D\\footnotemark[{1}] E\\footnotemark[\\ref{f}] F\\footnote{Two.}"), "A 1 B 1 C 1 D 1 E 1 F 2 1 One. 2 Two."],
      ["sweep-counter-left-by-texts-and-numbers", doc("", "A\\footnote[7]{x}\\footnotetext{y}\\footnotemark[8]\\addtocounter{footnote}{1}B\\footnote{z}"), "A 7 8 B 2 7 x 0 y 2 z"],
      ["sweep-each-minipage-from-a", doc("", "\\begin{minipage}{6cm}A\\footnote{One.}\\end{minipage}\\par\\begin{minipage}{6cm}B\\footnote{Two.}\\end{minipage}\\par\\begin{minipage}{6cm}\\addtocounter{mpfootnote}{1}C\\footnote{Three.}\\end{minipage}"), "A a a One. B a a Two. C b b Three."],
      ["sweep-note-number-from-a-macro", doc("", "\\def\\m{3}A\\footnotemark[\\m].\\footnotetext[\\m]{Note.} B\\footnote[\\m]{Again.} C\\footnote{One.}"), "A 3. B 3 C 1 3 Note. 3 Again. 1 One."],
      ["sweep-minipage-text-at-zero-unnumbered", doc("", "\\begin{minipage}{6cm}A\\footnotemark.\\footnotetext{Note.}\\end{minipage}"), "A 1. Note."],
      ["sweep-minipage-counter-set-and-stepped", doc("", "\\begin{minipage}{6cm}\\setcounter{mpfootnote}{2}A\\footnote{Note.\\label{q}} \\stepcounter{mpfootnote}B\\footnote{Next.} See \\ref{q}.\\end{minipage}"), "A c B e See c. c Note. e Next."],
      ["sweep-nested-minipages-count-on", doc("", "\\begin{minipage}{6cm}\\begin{minipage}{6cm}A\\footnote{Inner.}\\end{minipage}\\par C\\footnote{Last.}\\end{minipage}"), "A a a Inner. C b b Last."],
      // (a number given, in the document's own \thefootnote)
      ["note-mark-in-its-own-format", doc("\\renewcommand{\\thefootnote}{\\alph{footnote}}", "x\\footnote{a}y\\footnotemark[3] \\addtocounter{footnote}{2}z\\footnotemark[\\value{footnote}]"), "x a y c z c a a"],
      // (\\maketitle starts the footnotes again, \\value{footnote}'s too, but not beamer's, which counts the title's notes)
      ["note-numbers-after-the-title", doc("\\title{T}\\author{Al}\\date{}", "A\\footnote{a}\\maketitle B\\footnotemark\\addtocounter{footnote}{1}\\footnotetext{t} C\\footnote{c} D\\footnotemark[\\value{footnote}]"), "A 1 T Al B 1 C 3 D 3 1 a 2 t 3 c"],
      ["note-value-after-the-title", doc("\\title{T\\thanks{x}}\\author{Al\\footnote{y}}\\date{}", "\\maketitle B\\footnotemark[\\value{footnote}] \\addtocounter{footnote}{2}C\\footnotemark"), "T ∗ Al † B 0 C 3 ∗ x † y"],
      ["sweep-footnotetext-star-is-its-text", doc("", "A\\footnotemark.\\footnotetext* Tail."), "A 1. Tail. 1 *"],
      ["sweep-footnotemark-by-another-name", doc("", "\\let\\fm\\footnotemark A\\fm[4] B\\fm."), "A 4 B 1."],
      ["sweep-notes-counted-again-by-chapter", doc("", "\\chapter{A}X\\footnote{a.}\\chapter{B}\\addtocounter{footnote}{2}Y\\footnotemark.\\footnotetext{b.}").replace("{article}", "{report}"), "Chapter 1 A X 1 1 a. Chapter 2 B Y 3. 3 b."],
      ["sweep-setcounter-on-a-theorem", doc("\\usepackage{amsthm}\\newtheorem{claim}{Claim}", "\\setcounter{claim}{4}\\begin{claim}\\label{c}One.\\end{claim}See \\ref{c}."), "Claim 5. One. See 5."],
      ["sweep-setcounter-on-a-shared-theorem-counter", doc("\\newtheorem{thm}{Theorem}\\newtheorem{lem}[thm]{Lemma}", "\\setcounter{thm}{2}\\begin{lem}A.\\end{lem}\\addtocounter{thm}{3}\\begin{thm}B.\\end{thm}"), "Lemma 3 A. Theorem 7 B."],
      ["sweep-verb-star-shows-its-spaces", doc("", "Use \\verb*|a b| here."), "Use a␣b here."],
    ]) { const g = T(d); check(name, g === want, g); }
    // (in math, a display's rows and \\text too: pdflatex sets the marks 1 and 2 and the notes 2 and 3)
    { const r = new Engine().update(doc("\\usepackage{amsmath}", "\\begin{align} x&=1 \\footnotemark\\\\ y&=\\text{b\\footnotemark}\\end{align}\\footnotetext{One.} B\\footnote{Two.} $z\\footnotemark[1]$"), { cold: true }), m = r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); check("sweep-footnotemark-in-math", !r.problems.length && /1 *\\text\{\$\^\{1\}\$\}.*b\\text\{\$\^\{2\}\$\}.* B 3 z *\\text\{\$\^\{1\}\$\} 2 One\. 3 Two\./.test(m), [m, r.problems]); }
    { const z = new Engine().update(doc("", "\\begin{minipage}{6cm}\\footnotetext{Note.}\\end{minipage}"), { cold: true }).chunks.join(""); check("sweep-minipage-text-at-zero-no-mark", /<div class="fn"[^>]*>Note\./.test(z), z); }
    // (latex check: \setcounter or \addtocounter of a theorem's counter, its own or shared, is no problem)
    {
      const { checkResult: cr3 } = await import("./check.ts");
      const probs = (src) => { const r = new Engine().update(src, { cold: true }); return [r.problems.length, cr3("a.tex", src, { outcome: "ok", beamer: false, problems: r.problems, frames: [], sage: [] }, []).problems.length]; };
      const a = probs(doc("\\newtheorem{claim}{Claim}", "\\setcounter{claim}{4}\\begin{claim}A.\\end{claim}")), b = probs(doc("\\newtheorem{thm}{Theorem}\\newtheorem{lem}[thm]{Lemma}", "\\addtocounter{thm}{2}\\begin{lem}A.\\end{lem}"));
      check("sweep-setcounter-on-a-theorem-is-no-check-problem", a[0] === 0 && a[1] === 0 && b[0] === 0 && b[1] === 0, { a, b });
    }
    // (\thepage, a documented difference pinned side by side: pdflatex "Page 1. Page 2."; the preview doesn't lay out
    //  pages, so a mark saying why, data-thepage for a pass after layout, never a made-up number nor \arabic shown)
    const r = new Engine().update(doc("", "Page \\thepage.\\clearpage Page \\thepage."), { cold: true }), h = r.chunks.join("");
    check("sweep-thepage-known-difference", /<span class="thepage" data-thepage="" title="page numbers aren’t known until the document is laid out in pages">#<\/span>/.test(h) && !r.problems.length && !/arabic/.test(h), [h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), "pdflatex: Page 1. Page 2."]);
  }
  // (the structure sweep against pdfLaTeX, rank 2, each expected line pdflatex's for the probe's source)
  {
    const txt = (d) => { const r = new Engine().update(d, { cold: true }); return [r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,)])/g, "$1").trim(), r]; };
    const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\n\\begin{document}\\pagestyle{empty}\n" + body + "\n\\end{document}\n";
    // (item 12: LaTeX's own theorem heads have no period, "Claim 1 Text."; amsthm's (the package or an AMS class) do)
    const [t12] = txt(doc("\\newtheorem{claim}{Claim}", "\\begin{claim}Text.\\end{claim}\\begin{claim}[Rain]More.\\end{claim}"));
    check("sweep-plain-theorem-head-has-no-period", t12 === "Claim 1 Text. Claim 2 (Rain) More.", t12);
    const [t12a] = txt(doc("\\usepackage{amsthm}\\newtheorem{claim}{Claim}", "\\begin{claim}Text.\\end{claim}\\begin{claim}[Rain]More.\\end{claim}"));
    check("sweep-amsthm-theorem-head-keeps-its-period", t12a === "Claim 1. Text. Claim 2 (Rain). More.", t12a);
    const [t12b] = txt(doc("\\newtheorem{thm}{Theorem}[section]", "\\section{Red}\\begin{thm}One.\\end{thm}\\section{Blue}\\begin{thm}Two.\\end{thm}"));
    check("sweep-plain-theorem-within-section", t12b === "1 Red Theorem 1.1 One. 2 Blue Theorem 2.1 Two.", t12b);
    // (and the classes that load amsthm themselves, as pdflatex's heads show: acmart and elsarticle "Claim 1.", revtex4-2
    //  and llncs "Claim 1")
    const head = (cls, env) => { const [s] = txt("\\documentclass{" + cls + "}\n\\newtheorem{" + env + "}{Claim}\n\\begin{document}\n\\begin{" + env + "}Text.\\end{" + env + "}\n\\end{document}\n"); return /Claim 1\.? ?Text/.exec(s)?.[0] ?? s; };
    const heads = { acmart: head("acmart", "claim"), elsarticle: head("elsarticle", "claim"), revtex: head("revtex4-2", "claim"), llncs: head("llncs", "myclaim") };
    check("sweep-theorem-head-by-class", heads.acmart === "Claim 1. Text" && heads.elsarticle === "Claim 1. Text" && heads.revtex === "Claim 1 Text" && heads.llncs === "Claim 1 Text", heads);
    // (item 4: the document's own \thesection, in the heading and in \ref; a subsection under it, I.1)
    const [t4] = txt(doc("\\renewcommand{\\thesection}{\\Roman{section}}", "\\section{North}\\label{n}See \\ref{n}.\\subsection{Sub}\\label{s}See \\ref{s}."));
    check("sweep-roman-thesection-in-heading-and-ref", t4 === "I North See I. I.1 Sub See I.1.", t4);
    // (item 2: the document's own \labelenumi, \labelenumii with \theenumii; \ref stays \theenumi, 1)
    const [t2] = txt(doc("\\renewcommand{\\labelenumi}{(\\alph{enumi})}", "\\begin{enumerate}\\item Red\\label{r}\\item Blue\\end{enumerate} See \\ref{r}."));
    check("sweep-own-labelenumi", t2 === "(a) Red (b) Blue See 1.", t2);
    const [t2b] = txt(doc("\\renewcommand{\\labelenumi}{\\Roman{enumi}:}\\renewcommand\\labelenumii{[\\theenumii]}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}"));
    check("sweep-own-labelenumi-and-ii", t2b === "I: A [a] B", t2b);
    // (item 7: an explicit page break sets the page's footnotes first)
    const [t7] = txt(doc("", "First\\footnote{Short.}.\\newpage Second."));
    check("sweep-footnote-before-newpage", t7 === "First 1. 1 Short. Second.", t7);
    // (in two columns \newpage ends the column, and the column's footnotes come first: "A1 1x B.")
    const [t7b] = txt("\\documentclass[twocolumn]{article}\n\\begin{document}\\pagestyle{empty}\nA\\footnote{x}\\newpage B.\n\\end{document}\n");
    check("sweep-footnote-before-newpage-in-twocolumn", t7b === "A 1 1 x B.", t7b);
    // (a format naming itself, or two naming each other, many times over: LaTeX stops with an error; here LaTeX's own
    //  number, at once, never a string growing n-fold a round (it hung the preview))
    {
      const six = (c) => ("\\the" + c).repeat(6), t0 = performance.now();
      const [self] = txt(doc("\\renewcommand{\\thesection}{" + six("section") + "}", "\\section{A}\\label{a}See \\ref{a}."));
      const [mut] = txt(doc("\\renewcommand{\\thesection}{" + six("subsection") + "}\\renewcommand{\\thesubsection}{" + six("section") + "}", "\\section{A}\\subsection{B}\\label{b}See \\ref{b}."));
      check("fmt-naming-itself-gives-latexs-number", /^1 ?A ?See 1\.$/.test(self), self);
      check("fmt-naming-each-other-gives-latexs-number", /^1 ?A ?1\.1 ?B ?See 1\.1\.$/.test(mut), [mut, Math.round(performance.now() - t0)]);
    }
    // (item 1, a documented difference, pinned side by side: pdflatex prints "See page 2." and "See page 1."; the preview
    //  doesn't lay out pages, so \pageref is ↑ with a title saying why and data-pageref carrying the key for a pass after
    //  layout; never a made-up number)
    const [t1, r1] = txt(doc("", "See page \\pageref{sec}.\\newpage\\section{Data}\\label{sec}"));
    const h1 = r1.chunks.join("");
    check("sweep-pageref-known-difference", t1 === "See page ↑. 1 Data" && /<a class="ref pageref" data-pageref="sec" title="page numbers aren’t known until the document is laid out in pages"/.test(h1), [t1, "pdflatex: See page 2. 1 Data"]);
  }
  // (Codex round 1 of #20921, each line pdflatex's: the document's formats are filled in by the renderer from its own
  //  counters and scoped by group as TeX scopes them; \providecommand of one LaTeX defines changes nothing; one this can't
  //  read is LaTeX's default; amsthm through ntheorem's option or a macro; a minipage's break leaves the page's footnotes)
  {
    const T = (d) => new Engine().update(d, { cold: true }).chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,)\]])/g, "$1").replace(/\[ /g, "[").trim();
    const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\n\\begin{document}\\pagestyle{empty}\n" + body + "\n\\end{document}\n";
    for (const [name, d, want] of [
      ["fmt-unnumbered-heading-doesnt-step", doc("", "\\setcounter{secnumdepth}{0}\\section{Skip}\\setcounter{secnumdepth}{3}\\section{First}\\label{x}See \\ref{x}."), "Skip 1 First See 1."],
      ["fmt-skipped-level-resets", doc("", "\\section{A}\\subsubsection{X}\\section{B}\\subsubsection{Y}\\label{y}See \\ref{y}."), "1 A 1.0.1 X 2 B 2.0.1 Y See 2.0.1."],
      ["fmt-label-in-a-group-ends-with-it", doc("", "{\\renewcommand\\labelenumi{X}\\begin{enumerate}\\item A\\end{enumerate}}\\begin{enumerate}\\item B\\end{enumerate}"), "X A 1. B"],
      ["fmt-providecommand-of-a-latex-label-is-nothing", doc("", "\\providecommand\\labelenumi{X}\\begin{enumerate}\\item More\\end{enumerate}"), "1. More"],
      ["fmt-unreadable-label-is-latexs", doc("", "\\renewcommand\\labelenumi{X}\\renewcommand\\labelenumi{\\textbf{\\arabic{enumi}.}}\\begin{enumerate}\\item More\\end{enumerate}"), "1. More"],
      ["fmt-amsthm-through-ntheorem", doc("\\usepackage[amsthm]{ntheorem}\\newtheorem{claim}{Claim}", "\\begin{claim}Text.\\end{claim}"), "Claim 1. Text."],
      ["fmt-amsthm-through-a-macro", doc("\\newcommand{\\thmpkg}{amsthm}\\usepackage{\\thmpkg}\\newtheorem{claim}{Claim}", "\\begin{claim}Text.\\end{claim}"), "Claim 1. Text."],
      ["fmt-minipage-break-keeps-the-pages-footnotes", doc("", "A\\footnote{Note.}\\par\\begin{minipage}{3cm}B\\newpage C\\end{minipage}\\par D."), "A 1 B C D. 1 Note."],
      ["fmt-empty-thesection", doc("", "\\section{A}\\renewcommand{\\thesection}{}\\section{B}\\label{x}See [\\ref{x}]."), "1 A B See []."],
      ["fmt-from-a-figure-counter", doc("", "\\renewcommand\\thesection{\\arabic{figure}.\\arabic{section}}\\begin{figure}[h]\\caption{A}\\end{figure}\\section{B}"), "Figure 1: A 1.1 B"],
      ["fmt-after-appendix-wins", doc("", "\\appendix\\renewcommand\\thesection{S\\arabic{section}}\\section{Data}\\label{x}See \\ref{x}."), "S1 Data See S1."],
      ["fmt-appendix-letters-own-subsection", doc("", "\\renewcommand{\\thesubsection}{\\thesection-\\roman{subsection}}\\appendix\\section{Data}\\subsection{More}"), "A Data A-i More"],
      ["fmt-chain-to-subparagraph", doc("", "\\renewcommand\\thesection{\\Roman{section}}\\setcounter{secnumdepth}{5}\\section{A}\\subparagraph{B}C."), "I A I.0.0.0.1 B C."],
      // (Codex's final round: \begingroup...\endgroup ends a format too, as TeX's groups do (the machine scopes it);
      //  after \appendix, \thesection is \Alph for a later \thesubsection of the document's own)
      ["fmt-endgroup-ends-a-format", doc("", "\\begingroup\\renewcommand\\theenumi{\\Roman{enumi}}\\begin{enumerate}\\item A\\end{enumerate}\\endgroup\\begin{enumerate}\\item B\\label{b}\\end{enumerate}See \\ref{b}."), "I. A 1. B See 1."],
      ["fmt-appendix-letter-under-own-subsection", doc("", "\\appendix\\renewcommand\\thesubsection{\\thesection.\\arabic{subsection}}\\section{North}\\subsection{More}\\label{x}See \\ref{x}."), "A North A.1 More See A.1."],
      ["fmt-appendix-letter-under-own-alph-subsection", doc("", "\\appendix\\renewcommand\\thesubsection{\\thesection.\\alph{subsection}}\\section{North}\\subsection{More}\\label{x}See \\ref{x}."), "A North A.a More See A.a."],
      // (the pre-review of the final round: a format given back to LaTeX's own by a group's end keeps the formats built on
      //  it working; \appendix's \Alph is the machine's too, so a group's end after it gives \Alph back)
      ["fmt-default-given-back-keeps-dependent-format", doc("", "\\renewcommand\\thesubsection{\\thesection.\\alph{subsection}}{\\renewcommand\\thesection{S\\arabic{section}}\\section{One}}\\section{North}\\subsection{More}\\label{x}See \\ref{x}."), "S1 One 2 North 2.a More See 2.a."],
      ["fmt-label-given-back-uses-later-theenumi", doc("", "{\\renewcommand\\labelenumi{[\\theenumi]}\\begin{enumerate}\\item A\\end{enumerate}}\\renewcommand\\theenumi{\\Roman{enumi}}\\begin{enumerate}\\item B\\label{b}\\end{enumerate}See \\ref{b}."), "[1] A I. B See I."],
      ["fmt-group-after-appendix-gives-alph-back", doc("", "\\renewcommand\\thesection{S\\arabic{section}}\\appendix{\\renewcommand\\thesection{T\\arabic{section}}\\section{One}}\\section{North}\\subsection{More}\\label{x}See \\ref{x}."), "T1 One B North B.1 More See B.1."],
      // (the second pre-review: a \global\let of a format keeps it past the group, as TeX keeps the macro; a theorem's,
      //  an equation's or a figure's number within a level uses the document's format for it)
      ["fmt-global-let-keeps-thesection", doc("", "\\begingroup\\renewcommand\\thesection{S\\arabic{section}}\\global\\let\\thesection\\thesection\\endgroup\\section{One}\\label{x}See \\ref{x} and \\thesection."), "S1 One See S1 and S1."],
      ["fmt-global-let-keeps-theenumi", doc("", "\\begingroup\\renewcommand\\theenumi{\\Roman{enumi}}\\global\\let\\theenumi\\theenumi\\endgroup\\begin{enumerate}\\item A\\label{x}\\end{enumerate}See \\ref{x}."), "I. A See I."],
      ["fmt-global-let-keeps-labelenumi", doc("", "\\begingroup\\renewcommand\\labelenumi{[\\theenumi]}\\global\\let\\labelenumi\\labelenumi\\endgroup\\begin{enumerate}\\item A\\end{enumerate}"), "[1] A"],
      ["fmt-theorem-within-own-subsection", doc("\\newtheorem{thm}{Theorem}[subsection]", "\\appendix\\renewcommand\\thesubsection{\\thesection.\\alph{subsection}}\\section{North}\\subsection{More}\\begin{thm}Test.\\label{x}\\end{thm}See \\ref{x}."), "A North A.a More Theorem A.a.1 Test. See A.a.1."],
      // (the final round: a nested list's format given back at its group's end is LaTeX's default for that level, \alph,
      //  \roman, \Alph, not the machine's \arabic; a later list at the level and its \ref)
      ["fmt-nested-list-format-given-back-level-2", doc("", "\\begin{enumerate}\n\\item A\n\\begin{enumerate}\\renewcommand\\theenumii{\\Roman{enumii}}\\item B\\end{enumerate}\n\\item C\n\\begin{enumerate}\\item D\\label{d}\\end{enumerate}\n\\end{enumerate}See \\ref{d}."), "1. A (I) B 2. C (a) D See 2a."],
      ["fmt-nested-list-format-given-back-level-3", doc("", "\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\begin{enumerate}\\renewcommand\\theenumiii{\\Alph{enumiii}}\\item C\\end{enumerate}\\item D\\begin{enumerate}\\item E\\label{e}\\end{enumerate}\\end{enumerate}\\end{enumerate}See \\ref{e}."), "1. A (a) B A. C (b) D i. E See 1(b)i."],
      ["fmt-nested-list-format-given-back-level-4", doc("", "\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\begin{enumerate}\\item C\\begin{enumerate}\\renewcommand\\theenumiv{\\roman{enumiv}}\\item D\\end{enumerate}\\item E\\begin{enumerate}\\item F\\label{f}\\end{enumerate}\\end{enumerate}\\end{enumerate}\\end{enumerate}See \\ref{f}."), "1. A (a) B i. C i. D ii. E A. F See 1(a)iiA."],
      // (the third pre-review: LaTeX's default is the class's own meaning, taken at \documentclass, so a format the document
      //  set earlier by \def or \global\let is given back at a group's end, not taken for the default)
      ["fmt-earlier-global-let-given-back", doc("", "\\newcommand\\myformat{S\\arabic{section}}\\global\\let\\thesection\\myformat{\\renewcommand\\thesection{L\\arabic{section}}\\section{One}}\\section{Two}\\label{d}See \\ref{d}."), "L1 One S2 Two See S2."],
      ["fmt-earlier-def-given-back", doc("", "\\def\\thesection{S\\arabic{section}}{\\renewcommand\\thesection{L\\arabic{section}}\\section{One}}\\section{Two}\\label{d}See \\ref{d}."), "L1 One S2 Two See S2."],
      ["fmt-earlier-global-let-theenumii-given-back", doc("", "\\newcommand\\myformat{\\Roman{enumii}}\\global\\let\\theenumii\\myformat\\begin{enumerate}\\item A\\begin{enumerate}\\renewcommand\\theenumii{\\Alph{enumii}}\\item B\\end{enumerate}\\item C\\begin{enumerate}\\item D\\label{d}\\end{enumerate}\\end{enumerate}See \\ref{d}."), "1. A (A) B 2. C (I) D See 2I."],
      ["fmt-earlier-global-let-labelenumi-given-back", doc("", "\\newcommand\\myformat{[\\theenumi]}\\global\\let\\labelenumi\\myformat{\\renewcommand\\labelenumi{X}\\begin{enumerate}\\item A\\end{enumerate}}\\begin{enumerate}\\item B\\end{enumerate}"), "X A [1] B"],
      ["fmt-own-theenumi-in-label-and-ref", doc("", "\\renewcommand\\theenumi{\\Roman{enumi}}\\renewcommand\\labelenumi{[\\theenumi]}\\begin{enumerate}\\item A\\label{a}\\end{enumerate}See \\ref{a}."), "[I] A See I."],
    ]) { const g = T(d); check(name, g === want, g); }
  }
  // (the formats of equations, floats, footnotes and theorems, amsmath's subequations and enumitem's resume and series:
  //  each line's last entry is pdflatex's text, its spaces left out)
  {
    const N = (d) => new Engine().update(d, { cold: true }).chunks.join("").replace(/<[^>]+>/g, "").replace(/\\(?:begin|end)\{(?:align|gather)\*\}|\\label\{\w+\}|\\\\|&nbsp;|\$|[\s\u200b]/g, "").replace(/\\text\{([^{}]*)\}/g, "$1").replace(/\\tag\{([^{}]*)\}/g, "($1)");
    for (const [name, cls, pre, body, want] of [
      ["eq1", "article", "\\renewcommand{\\theequation}{\\thesection.\\Alph{equation}}", "\\section{S}\\begin{equation}a\\label{a}\\end{equation} See \\ref{a}.", "1Sa(1.A)See1.A."],
      ["fig", "article", "\\renewcommand{\\thefigure}{\\thesection.\\Alph{figure}}\\renewcommand{\\thetable}{T\\Roman{table}}", "\\section{S}\\begin{figure}[h]\\caption{F}\\label{f}\\end{figure}\\begin{table}[h]\\caption{G}\\label{t}\\end{table}See \\ref{f} and \\ref{t}.", "1SFigure1.A:FTableTI:GSee1.AandTI."],
      ["fn", "article", "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}", "A\\footnote{N.\\label{n}} B\\footnote{M.} see \\ref{n}. C\\footnote[5]{K.} D\\footnote{L.}", "A∗B†see∗.C¶D‡∗N.†M.¶K.‡L."],
      ["group", "article", "", "\\section{S}\\begin{equation}a\\label{a}\\end{equation}{\\renewcommand\\theequation{\\roman{equation}}\\begin{equation}b\\label{b}\\end{equation}}\\begin{equation}c\\label{c}\\end{equation}See \\ref{b}.", "1Sa(1)b(ii)c(3)Seeii."],
      ["app", "article", "\\renewcommand\\theequation{\\thesection.\\arabic{equation}}", "\\section{S}\\begin{equation}a\\label{a}\\end{equation}\\appendix\\section{T}\\setcounter{equation}{0}\\begin{equation}b\\label{b}\\end{equation}See \\ref{b}.", "1Sa(1.1)ATb(A.1)SeeA.1."],
      ["defin", "article", "", "\\section{S}\\def\\theequation{E\\arabic{equation}}\\begin{equation}a\\label{a}\\end{equation}{\\gdef\\theequation{G\\arabic{equation}}}\\begin{equation}b\\label{b}\\end{equation}\\let\\theequation\\thesection \\begin{equation}c\\label{c}\\end{equation}", "1Sa(E1)b(G2)c(1)"],
      ["renwthennw", "article", "\\usepackage{amsmath}\\renewcommand\\theequation{X\\arabic{equation}}\\numberwithin{equation}{section}", "\\section{S}{\\renewcommand\\theequation{Y\\arabic{equation}}\\begin{equation}a\\label{a}\\end{equation}}\\begin{equation}b\\label{b}\\end{equation}\\section{T}\\begin{equation}c\\label{c}\\end{equation}", "1Sa(Y1)b(1.2)2Tc(2.1)"],
      ["nwthenre", "article", "\\usepackage{amsmath}\\numberwithin{equation}{section}", "\\section{S}{\\renewcommand\\theequation{X\\arabic{equation}}\\begin{equation}a\\label{a}\\end{equation}}\\begin{equation}b\\label{b}\\end{equation}\\section{T}\\begin{equation}c\\label{c}\\end{equation}", "1Sa(X1)b(1.2)2Tc(2.1)"],
      ["nwopt", "article", "\\usepackage{amsmath}\\numberwithin[\\Alph]{equation}{section}", "\\section{S}\\begin{equation}a\\label{a}\\end{equation}\\begin{equation}b\\label{b}\\end{equation}See \\ref{b}.", "1Sa(1.A)b(1.B)See1.B."],
      ["rep", "report", "", "\\thispagestyle{empty}\\begin{equation}z\\label{z}\\end{equation}\\chapter{C}\\begin{figure}[h]\\caption{F}\\label{f}\\end{figure}\\begin{equation}a\\label{a}\\end{equation}\\chapter{D}\\begin{equation}b\\label{b}\\end{equation}See \\ref{b} \\ref{f} \\ref{z}.", "z(1)Chapter1CFigure1.1:Fa(1.1)Chapter2Db(2.1)See2.11.11."],
      ["prime", "article", "\\renewcommand\\theequation{\\arabic{equation}$'$}", "\\begin{equation}a\\label{a}\\end{equation}See \\ref{a}.", "a(1')See1'."],
      ["se", "article", "\\usepackage{amsmath}", "\\begin{subequations}\\label{p}\\begin{align}a\\label{a}\\\\b\\label{b}\\end{align}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}See \\eqref{p} \\ref{a} \\eqref{b} \\eqref{c}.", "a(1a)b(1b)c(2)See(1)1a(1b)(2)."],
      ["seren", "article", "\\usepackage{amsmath}\\numberwithin{equation}{section}", "\\section{S}\\begin{equation}z\\label{z}\\end{equation}\\begin{subequations}\\label{p}\\renewcommand{\\theequation}{\\theparentequation-\\roman{equation}}\\begin{align}a\\label{a}\\\\b\\nonumber\\\\c\\label{b}\\end{align}text \\begin{equation}d\\label{d}\\end{equation}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}See \\eqref{p} \\ref{a} \\eqref{b} \\eqref{d} \\eqref{c}.", "1Sz(1.1)a(1.2-i)bc(1.2-ii)textd(1.2-iii)c(1.3)See(1.2)1.2-i(1.2-ii)(1.2-iii)(1.3)."],
      ["seown", "article", "\\usepackage{amsmath}\\renewcommand\\theequation{E\\arabic{equation}}", "\\begin{subequations}\\label{p}\\begin{equation}a\\label{a}\\end{equation}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}See \\ref{p} \\ref{a}.", "a(E1a)c(E2)SeeE1E1a."],
      ["separ", "article", "\\usepackage{amsmath}", "\\begin{subequations}\\renewcommand\\theequation{\\arabic{parentequation}.\\arabic{equation}}\\begin{equation}a\\label{a}\\end{equation}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}See \\ref{a}.", "a(1.1)c(2)See1.1."],
      ["setxt", "article", "\\usepackage{amsmath}", "\\begin{equation}z\\label{z}\\end{equation}\\begin{subequations}In \\theparentequation: \\begin{equation}a\\label{a}\\end{equation}\\end{subequations}Now \\theequation.", "z(1)In2:a(2a)Now2."],
      ["seafter", "article", "\\usepackage{amsmath}", "\\section{S}\\begin{subequations}\\begin{align}a\\end{align}\\label{q}\\end{subequations}\\label{r}\\begin{subequations}\\begin{equation}b\\end{equation}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}See \\ref{q} \\ref{r}.", "1Sa(1a)b(2a)c(3)See11."],
      ["r1", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A \\item B\\end{enumerate}Mid\\begin{enumerate}[resume]\\item C \\item D\\end{enumerate}Mid\\begin{enumerate}\\item E\\end{enumerate}\\begin{enumerate}[resume]\\item F\\end{enumerate}", "1.A2.BMid3.C4.DMid1.E2.F"],
      ["rstar", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=(\\alph*)]\\item A \\item B\\end{enumerate}Mid\\begin{enumerate}[resume*]\\item C \\item D\\end{enumerate}Mid\\begin{enumerate}[resume]\\item E\\end{enumerate}Mid\\begin{enumerate}[resume*]\\item F\\end{enumerate}", "(a)A(b)BMid(c)C(d)DMid5.EMid6.F"],
      ["rstar2", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=(\\alph*),start=3]\\item A \\item B\\end{enumerate}\\begin{enumerate}[resume*]\\item C\\end{enumerate}\\begin{enumerate}[resume*,label=\\Roman*.]\\item D\\end{enumerate}\\begin{enumerate}[resume*]\\item E\\end{enumerate}", "(c)A(d)B(e)CVI.D(g)E"],
      ["rstar3", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=(\\alph*)]\\item A \\item B\\end{enumerate}\\begin{enumerate}\\item X\\end{enumerate}\\begin{enumerate}[resume*]\\item C\\end{enumerate}", "(a)A(b)B1.X2.C"],
      ["series", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=S\\arabic*,series=foo]\\item A \\item B\\end{enumerate}Mid\\begin{enumerate}\\item X\\end{enumerate}\\begin{enumerate}[resume=foo]\\item C\\end{enumerate}Mid\\begin{enumerate}[resume*=foo]\\item D\\end{enumerate}Mid\\begin{enumerate}[resume]\\item E\\end{enumerate}", "S1AS2BMid1.X3.CMidS4DMid5.E"],
      ["seriesb", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=S\\arabic*.,series=foo]\\item A \\item B\\end{enumerate}Mid\\begin{enumerate}[resume*=foo]\\item C\\end{enumerate}\\begin{enumerate}[resume*=foo]\\item D\\end{enumerate}\\begin{enumerate}[resume=foo]\\item E\\end{enumerate}\\begin{enumerate}[resume=foo]\\item F\\end{enumerate}", "S1.AS2.BMidS3.CS4.D5.E6.F"],
      ["seriesn", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A\\begin{enumerate}[series=q]\\item P \\item Q\\end{enumerate}\\end{enumerate}\\begin{enumerate}[resume=q]\\item D\\end{enumerate}\\begin{enumerate}\\item X\\begin{enumerate}[resume=q]\\item Y\\end{enumerate}\\end{enumerate}", "1.A(a)P(b)Q1.D1.X(a)Y"],
      ["rnest", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item P \\item Q\\end{enumerate}\\item B\\begin{enumerate}[resume]\\item R\\end{enumerate}\\item C\\end{enumerate}Mid\\begin{enumerate}[resume]\\item D\\end{enumerate}", "1.A(a)P(b)Q2.B(c)R3.CMid4.D"],
      ["rgroup", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A\\end{enumerate}{\\begin{enumerate}\\item A \\item B \\item C\\end{enumerate}}\\begin{enumerate}[resume]\\item D\\end{enumerate}\\begin{center}\\begin{enumerate}[resume]\\item E \\item F\\end{enumerate}\\end{center}\\begin{enumerate}[resume]\\item G\\end{enumerate}", "1.A1.A2.B3.C2.D3.E4.F3.G"],
      ["rstart", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[start=4]\\item A \\item B\\end{enumerate}\\begin{enumerate}[resume,start=9]\\item C\\end{enumerate}\\begin{enumerate}[start=2,resume]\\item D\\end{enumerate}\\begin{enumerate}[resume]\\item E\\end{enumerate}", "4.A5.B9.C10.D11.E"],
      ["rset", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A \\item B\\end{enumerate}\\setcounter{enumi}{7}\\begin{enumerate}[resume]\\item C\\end{enumerate}", "1.A2.B3.C"],
      ["rfirst", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[resume]\\item A \\item B\\end{enumerate}\\begin{enumerate}[resume=zz]\\item C\\end{enumerate}\\begin{enumerate}[resume=zz]\\item D\\end{enumerate}", "1.A2.B1.C2.D"],
      ["rlabel", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=(\\roman*)]\\item A \\item B\\end{enumerate}\\begin{enumerate}[resume,label=\\Alph*)]\\item C\\label{c}\\end{enumerate}See \\ref{c}.", "(i)A(ii)BC)CSeeC)."],
      ["ritem", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A \\item B\\end{enumerate}\\begin{itemize}\\item z\\end{itemize}\\begin{enumerate}[resume]\\item C\\end{enumerate}", "1.A2.B•z3.C"],
      ["atc", "article", "\\makeatletter\\def\\theequation{\\thesection.\\@arabic\\c@equation}\\def\\thefigure{\\number\\c@figure a}\\makeatother", "\\section{S}\\begin{equation}a\\label{a}\\end{equation}\\begin{figure}[h]\\caption{f}\\label{f}\\end{figure}See \\ref{a} \\ref{f}.", "1Sa(1.1)Figure1a:fSee1.11a."],
      ["brace", "article", "\\renewcommand{\\theequation}{{\\thesection}.{\\arabic{equation}}}", "\\section{S}\\begin{equation}a\\label{a}\\end{equation}See \\ref{a}.", "1Sa(1.1)See1.1."],
      ["fnstar", "report", "\\renewcommand\\thefootnote{[\\thechapter:\\arabic{footnote}]}", "\\chapter{C}A\\footnote{N.}\\chapter{D}A\\footnote{M.\\label{m}}See \\ref{m}.", "Chapter1CA[1:1][1:1]N.Chapter2DA[2:1]See[2:1].[2:1]M."],
      ["segrp", "article", "\\usepackage{amsmath}", "\\begin{subequations}{\\renewcommand\\theequation{\\theparentequation.\\arabic{equation}}\\begin{equation}a\\label{a}\\end{equation}}\\begin{equation}b\\label{b}\\end{equation}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}See \\ref{a}.", "a(1.1)b(1b)c(2)See1.1."],
      ["selab", "article", "\\usepackage{amsmath}", "\\section{S}\\begin{subequations}\\begin{gather}a\\label{a}\\tag{X}\\\\b\\label{b}\\end{gather}\\end{subequations}\\begin{subequations}\\label{q}\\begin{equation}c\\label{c}\\end{equation}\\end{subequations}See \\ref{a} \\ref{b} \\ref{q} \\ref{c}.", "1Sa(X)b(1a)c(2a)SeeX1a22a."],
      ["sgroup", "article", "\\usepackage{enumitem}", "{\\begin{enumerate}[series=q,label=S\\arabic*]\\item A \\item B\\end{enumerate}}\\begin{enumerate}[resume=q]\\item C\\end{enumerate}\\begin{enumerate}[resume*=q]\\item D\\end{enumerate}", "S1AS2B3.CS4D"],
      ["sstar", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[series=q,label=S\\arabic*]\\item A \\item B\\end{enumerate}\\begin{enumerate}[resume=q]\\item C\\end{enumerate}\\begin{enumerate}[resume*=q]\\item D\\end{enumerate}\\begin{enumerate}[resume*]\\item F\\end{enumerate}\\begin{enumerate}[resume=q,label=T\\arabic*]\\item G\\end{enumerate}\\begin{enumerate}[resume*=q]\\item H\\end{enumerate}", "S1AS2B3.CS4D5.FT5GS6H"],
      ["rsstart", "article", "\\usepackage{enumitem}", "\\begin{enumerate}[label=S\\arabic*]\\item A \\item B\\end{enumerate}\\begin{enumerate}[resume*,start=9]\\item C\\end{enumerate}\\begin{enumerate}[start=5,resume*]\\item D\\end{enumerate}\\begin{enumerate}[series=q,start=3]\\item X\\end{enumerate}\\begin{enumerate}[resume]\\item Y\\end{enumerate}\\begin{enumerate}[resume=q]\\item Z\\end{enumerate}", "S1AS2BS9CS5D3.X4.Y4.Z"],
      ["rlvl", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A\\begin{enumerate}[label=x\\arabic*]\\item P \\item Q\\end{enumerate}\\end{enumerate}\\begin{enumerate}[resume]\\item B\\begin{enumerate}[resume]\\item R\\end{enumerate}\\begin{enumerate}[resume*]\\item S\\end{enumerate}\\end{enumerate}", "1.Ax1Px2Q2.B(a)R(b)S"],
      ["rin", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A \\begin{enumerate}[resume]\\item P \\item Q\\end{enumerate}\\setcounter{enumi}{5}\\item B\\end{enumerate}\\begin{enumerate}[resume]\\item C\\end{enumerate}", "1.A(a)P(b)Q6.B7.C"],
      ["rwrap", "article", "\\usepackage{enumitem}\\newenvironment{my}{\\begin{enumerate}[resume]}{\\end{enumerate}}", "\\begin{my}\\item A\\end{my}\\begin{my}\\item B\\end{my}", "1.A1.B"],
      ["t1", "article", "\\newtheorem{thm}{Theorem}\\renewcommand{\\thethm}{\\Alph{thm}}", "\\begin{thm}A\\label{a}\\end{thm}\\begin{thm}A\\label{b}\\end{thm}See \\ref{a} \\ref{b}.", "TheoremAATheoremBASeeAB."],
      ["t2", "article", "\\newtheorem{thm}{Theorem}", "\\begin{thm}A\\label{a}\\end{thm}{\\renewcommand{\\thethm}{\\ref{a}$'$}\\begin{thm}A\\label{p}\\end{thm}}\\begin{thm}A\\label{c}\\end{thm}See \\ref{a} \\ref{p} \\ref{c}.", "Theorem1ATheorem1'ATheorem3ASee11'3."],
      ["t3", "article", "\\newtheorem{thm}{Theorem}\\newtheorem{cor}[thm]{Corollary}\\renewcommand{\\thethm}{\\Roman{thm}}", "\\section{S}\\begin{thm}A\\label{a}\\end{thm}\\begin{cor}B\\label{b}\\end{cor}Now \\thethm\\ and \\thecor. See \\ref{b}.", "1STheoremIACorollaryIIBNowIIandII.SeeII."],
      ["t4", "article", "\\newtheorem{thm}{Theorem}[section]\\renewcommand{\\thethm}{\\thesection-\\Alph{thm}}", "\\section{S}\\begin{thm}A\\label{a}\\end{thm}\\section{U}\\begin{thm}A\\label{b}\\end{thm}Now \\thethm. See \\ref{b}.", "1STheorem1-AA2UTheorem2-AANow2-A.See2-A."],
      ["t5", "article", "\\newtheorem{thm}{Theorem}", "\\begin{thm}A\\label{a}\\end{thm}Now \\thethm, \\theequation, \\thefigure. \\begin{equation}e\\label{e}\\end{equation}Now \\theequation.", "Theorem1ANow1,0,0.e(1)Now1."],
      ["t7", "article", "\\newtheorem{thm}{Theorem}\\newtheorem{cor}{Corollary}\\renewcommand{\\thecor}{\\thethm.\\alph{cor}}", "\\begin{thm}A\\label{a}\\end{thm}\\begin{cor}B\\label{b}\\end{cor}See \\ref{b}.", "Theorem1ACorollary1.aBSee1.a."],
      ["t8", "article", "\\usepackage{amsthm}\\newtheorem{thm}{Theorem}", "{\\renewcommand{\\thethm}{\\ref{z}$'$}\\begin{thm}A\\label{p}\\end{thm}}\\begin{thm}A\\label{z}\\end{thm}See \\ref{p} \\ref{z}.", "Theorem2'.ATheorem2.ASee2'2."],
      ["e1", "article", "\\usepackage{amsmath}", "\\begin{equation}a\\label{a}\\end{equation}{\\renewcommand{\\theequation}{\\ref{a}$'$}\\begin{equation}b\\label{b}\\end{equation}}\\begin{equation}c\\label{c}\\end{equation}See \\eqref{b} \\eqref{c}.", "a(1)b(1')c(3)See(1')(3)."],
      // (short labels, the enumerate package's and beamer's, \setlist and \newlist: engine/lists.mjs)
      ["s_short", "article", "\\usepackage[shortlabels]{enumitem}", "\\begin{enumerate}[(a)]\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\begin{enumerate}[(i)]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}[A.]\\item g\\label{g} \\item h\\label{h}\\end{enumerate}[\\ref{g} \\ref{h}]\\begin{enumerate}[\\bfseries 1.]\\item i\\label{i} \\item j\\label{j}\\end{enumerate}[\\ref{i} \\ref{j}]\\begin{enumerate}[Step 1:]\\item k\\label{k} \\item l\\label{l}\\end{enumerate}[\\ref{k} \\ref{l}]\\begin{enumerate}[{Example} 1]\\item m\\label{m} \\item n\\label{n}\\end{enumerate}[\\ref{m} \\ref{n}]\\begin{enumerate}[I]\\item o\\label{o} \\item p\\label{p}\\end{enumerate}[\\ref{o} \\ref{p}]\\begin{enumerate}[a)]\\item q\\label{q} \\item r\\label{r}\\end{enumerate}[\\ref{q} \\ref{r}]", "(a)c(b)d[(a)(b)](i)e(ii)f[(i)(ii)]A.gB.h[A.B.]1.i2.j[1.2.]Step1:kStep2:l[Step1:Step2:]Example1mExample2n[Example1Example2]IoIIp[III]a)qb)r[a)b)]"],
      ["s_enum", "article", "\\usepackage{enumerate}", "\\begin{enumerate}[(a)]\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\begin{enumerate}[(i)]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}[A.]\\item g\\label{g} \\item h\\label{h}\\end{enumerate}[\\ref{g} \\ref{h}]\\begin{enumerate}[\\bfseries 1.]\\item i\\label{i} \\item j\\label{j}\\end{enumerate}[\\ref{i} \\ref{j}]\\begin{enumerate}[Step 1:]\\item k\\label{k} \\item l\\label{l}\\end{enumerate}[\\ref{k} \\ref{l}]\\begin{enumerate}[{Example} 1]\\item m\\label{m} \\item n\\label{n}\\end{enumerate}[\\ref{m} \\ref{n}]\\begin{enumerate}[I]\\item o\\label{o} \\item p\\label{p}\\end{enumerate}[\\ref{o} \\ref{p}]\\begin{enumerate}[a)]\\item q\\label{q} \\item r\\label{r}\\end{enumerate}[\\ref{q} \\ref{r}]", "(a)c(b)d[ab](i)e(ii)f[iii]A.gB.h[AB]1.i2.j[12]Step1:kStep2:l[12]Example1mExample2n[12]IoIIp[III]a)qb)r[ab]"],
      ["s_ref", "article", "\\usepackage[shortlabels]{enumitem}", "\\begin{enumerate}[(a),ref=\\roman*]\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]\\begin{enumerate}[(a),start=3]\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\begin{enumerate}[(i),resume]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}[label=(\\alph*)]\\item g\\label{g} \\item h\\label{h}\\end{enumerate}[\\ref{g} \\ref{h}]\\begin{enumerate}[(1),nosep]\\item i\\label{i} \\item j\\label{j}\\end{enumerate}[\\ref{i} \\ref{j}]\\begin{enumerate}[1.,series=q]\\item k\\label{k} \\item l\\label{l}\\end{enumerate}[\\ref{k} \\ref{l}]\\begin{enumerate}[resume*=q]\\item m\\label{m} \\item n\\label{n}\\end{enumerate}[\\ref{m} \\ref{n}]", "(a)a(b)b[iii](c)c(d)d[(c)(d)](v)e(vi)f[(v)(vi)](a)g(b)h[(a)(b)](1)i(2)j[(1)(2)]1.k2.l[1.2.]3.m4.n[3.4.]"],
      ["s_nest", "article", "\\usepackage[shortlabels]{enumitem}", "\\begin{enumerate}[(a)]\\item A\\begin{enumerate}[i.]\\item b\\label{b} \\item c\\label{c}\\end{enumerate}[\\ref{b} \\ref{c}]\\end{enumerate}\\begin{enumerate}\\item D\\begin{enumerate}[i.]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\end{enumerate}", "(a)Ai.bii.c[i.ii.]1.Di.eii.f[i.ii.]"],
      ["s_nest2", "article", "\\usepackage{enumerate}", "\\begin{enumerate}[(a)]\\item A\\begin{enumerate}[i.]\\item b\\label{b} \\item c\\label{c}\\end{enumerate}[\\ref{b} \\ref{c}]\\end{enumerate}\\begin{enumerate}\\item D\\begin{enumerate}[i.]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}\\item g\\label{g}\\end{enumerate}[\\ref{g}]\\end{enumerate}\\begin{enumerate}[1)]\\item H\\begin{enumerate}\\item i\\label{i}\\end{enumerate}[\\ref{i}]\\end{enumerate}", "(a)Ai.bii.c[aiaii]1.Di.eii.f[1i1ii](a)g[1a]1)H(a)i[1a]"],
      ["s_text", "article", "\\usepackage[shortlabels]{enumitem}", "\\begin{enumerate}[Case a]\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]\\begin{enumerate}[Part A:]\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\begin{enumerate}[{Case} a]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}[*]\\item g\\label{g}\\end{enumerate}[\\ref{g}]\\begin{enumerate}[Q\\arabic*.]\\item h\\label{h} \\item i\\label{i}\\end{enumerate}[\\ref{h} \\ref{i}]\\begin{enumerate}[Claim 1a]\\item j\\label{j} \\item k\\label{k}\\end{enumerate}[\\ref{j} \\ref{k}]", "CaseaaCbsebb[CaseaCbseb]PartA:cPbrtB:d[PartA:PbrtB:]CaseaeCasebf[CaseaCaseb]*g[*]Q1.hQ2.i[Q1.Q2.]Claim1ajClbiim2bk[Claim1aClbiim2b]"],
      ["l1", "article", "\\usepackage{enumitem}\\setlist[enumerate,1]{label=(\\roman*)}\\setlist[enumerate,2]{label=(\\alph*),ref=\\theenumi.\\alph*}\\setlist[itemize]{label=--}", "\\begin{enumerate}\\item A\\label{A}\\item B\\begin{enumerate}\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\end{enumerate}\\ref{A} \\begin{itemize}\\item x\\begin{itemize}\\item y\\end{itemize}\\end{itemize}\\begin{enumerate}[label=\\Alph*.]\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}[resume]\\item g\\label{g}\\end{enumerate}[\\ref{g}]", "(i)A(ii)B(a)c(b)d[(ii).a(ii).b](i)–x–yA.eB.f[A.B.](iii)g[(iii)]"],
      ["l2", "article", "\\usepackage{enumitem}\\setlist{nosep,label=\\Roman*}\\setlist[2]{label=\\alph*)}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\end{enumerate}", "IAa)cb)d[a)b)]"],
      ["l4", "article", "\\usepackage{enumitem}\\setlist[enumerate]{label=(\\alph*),start=3}\\setlist[enumerate]{leftmargin=*}", "\\begin{enumerate}\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]{\\setlist[enumerate]{label=\\Roman*}\\begin{enumerate}\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]}\\begin{enumerate}\\item e\\label{e} \\item f\\label{f}\\end{enumerate}[\\ref{e} \\ref{f}]\\begin{enumerate}[resume]\\item g\\label{g}\\end{enumerate}[\\ref{g}]", "1.a2.b[12]IcIId[III]1.e2.f[12]3.g[3]"],
      ["l5", "article", "\\usepackage[shortlabels]{enumitem}\\setlist[enumerate]{(a)}\\setlist[enumerate,1]{1)}", "\\begin{enumerate}\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]", "1)a2)b[1)2)]"],
      ["l6", "article", "\\usepackage{enumitem}\\setenumerate[1]{label=(\\roman*)}\\setitemize{label=+}\\SetLabelAlign{x}{#1}", "\\begin{enumerate}\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]\\begin{itemize}\\item x\\end{itemize}", "(i)a(ii)b[(i)(ii)]+x"],
      ["l7", "article", "\\usepackage{enumitem}\\setlist[enumerate]{label=(\\alph*)}\\setlist[enumerate,1]{label=\\arabic*)}\\setlist{label=Z}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\end{enumerate}\\begin{itemize}\\item x\\end{itemize}", "1)A(a)c(b)d[(a)(b)]Zx"],
      ["l8", "article", "\\usepackage{enumitem}\\setlist[enumerate,1,2]{label=\\Alph*}\\setlist[1]{label=u}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item b\\begin{enumerate}\\item c\\end{enumerate}\\end{enumerate}\\end{enumerate}\\begin{itemize}\\item x\\end{itemize}", "AAAbi.cux"],
      ["m1", "article", "\\usepackage{enumitem}\\setlist[2]{label=L}", "\\begin{enumerate}\\item A\\begin{itemize}\\item x\\begin{itemize}\\item y\\end{itemize}\\end{itemize}\\end{enumerate}", "1.ALx–y"],
      ["m2", "article", "\\usepackage{enumitem}\\setlist[enumerate]{label=(\\alph*),ref=\\alph*}", "\\begin{enumerate}\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]\\begin{enumerate}[label=\\Roman*]\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\begin{enumerate}[start=4]\\item e\\label{e}\\end{enumerate}[\\ref{e}]\\begin{enumerate}[ref=R\\arabic*]\\item f\\label{f}\\end{enumerate}[\\ref{f}]", "(a)a(b)b[ab]IcIId[III](d)e[d](a)f[R1]"],
      ["m3", "article", "\\usepackage{enumitem}\\setlist[enumerate]{label=\\Alph*,start=3}", "\\begin{enumerate}\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]\\begin{enumerate}[resume]\\item c\\label{c}\\end{enumerate}[\\ref{c}]\\begin{enumerate}[resume*]\\item d\\label{d}\\end{enumerate}[\\ref{d}]", "CaDb[CD]Ec[E]Fd[F]"],
      ["m4", "article", "\\usepackage{enumitem}\\setlist[enumerate]{resume}", "\\begin{enumerate}\\item a\\label{a} \\item b\\label{b}\\end{enumerate}[\\ref{a} \\ref{b}]\\begin{enumerate}\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]", "1.a2.b[12]3.c4.d[34]"],
      ["m5", "article", "\\usepackage{enumitem}\\setlist[enumerate,2]{label=\\theenumi.\\arabic*,ref=\\theenumi.\\arabic*}", "\\begin{enumerate}\\item A\\item B\\begin{enumerate}\\item c\\label{c} \\item d\\label{d}\\end{enumerate}[\\ref{c} \\ref{d}]\\end{enumerate}\\begin{enumerate}[label=(\\roman*)]\\item E\\begin{enumerate}\\item f\\label{f} \\item g\\label{g}\\end{enumerate}[\\ref{f} \\ref{g}]\\begin{enumerate}[label=\\arabic{enumi}-\\alph*]\\item h\\label{h}\\end{enumerate}[\\ref{h}]\\end{enumerate}", "1.A2.B2.1c2.2d[2.12.2](i)E(i).1f(i).2g[(i).1(i).2]1-ah[1-a]"],
      ["m6", "article", "\\usepackage{enumitem}\\newlist{steps}{enumerate}{1}\\setlist[steps,1]{label=S\\arabic*}\\setlist[enumerate]{label=\\alph*}", "\\begin{steps}\\item A\\begin{enumerate}\\item b\\label{b} \\item c\\label{c}\\end{enumerate}[\\ref{b} \\ref{c}]\\end{steps}\\begin{enumerate}\\item D\\begin{steps}\\item E\\label{E}\\end{steps}\\end{enumerate}[\\ref{E}]", "S1Aabbc[ab]aDS1E[S1]"],
      ["m7", "article", "\\usepackage{enumitem}\\setlist[enumerate,itemize]{label=Q}\\setlist[itemize,2]{label=W}", "\\begin{enumerate}\\item a\\end{enumerate}\\begin{itemize}\\item x\\begin{itemize}\\item y\\end{itemize}\\end{itemize}", "QaQxWy"],
      ["m8", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\setlist[enumerate]{label=\\Alph*}\\item A\\begin{enumerate}\\item b\\label{b}\\end{enumerate}[\\ref{b}]\\end{enumerate}\\begin{enumerate}\\item c\\label{c}\\end{enumerate}[\\ref{c}]", "1.AAb[A]1.c[1]"],
      ["m9", "article", "\\usepackage{enumerate}", "\\begin{enumerate}[(a)]\\item A\\item[z] B\\item C\\end{enumerate}\\begin{enumerate}[A]\\item d\\label{d}\\end{enumerate}[\\ref{d}]\\begin{enumerate}[{\\bf Q1}]\\item E\\end{enumerate}\\begin{enumerate}[Q-1.a]\\item F\\label{F}\\item G\\end{enumerate}\\ref{F}", "(a)AzB(b)CAd[A]Q1EQ-a.aFQ-b.bGa"],
      ["m10", "article", "\\usepackage[shortlabels]{enumitem}", "\\begin{itemize}[--]\\item x\\end{itemize}\\begin{enumerate}[(a), nosep, start=2]\\item b\\label{b} \\item c\\label{c}\\end{enumerate}[\\ref{b} \\ref{c}]\\begin{enumerate}[label=\\alph*),nosep]\\item d\\label{d}\\end{enumerate}[\\ref{d}]\\begin{enumerate}[\\S 1]\\item e\\label{e}\\end{enumerate}[\\ref{e}]\\begin{enumerate}[1]\\item f\\label{f}\\end{enumerate}[\\ref{f}]\\begin{enumerate}[\\itshape a)]\\item g\\label{g}\\end{enumerate}[\\ref{g}]", "–x(b)b(c)c[(b)(c)]a)d[a)]§1e[§1]1f[1]a)g[a)]"],
      ["m12", "article", "\\usepackage{enumitem}\\setlist[description]{style=nextline}\\setlist[enumerate]{label*=\\arabic*.}", "\\begin{enumerate}\\item A\\begin{enumerate}\\item b\\label{b} \\item c\\label{c}\\end{enumerate}[\\ref{b} \\ref{c}]\\end{enumerate}", "1.A1.1.b1.2.c[1.1.1.2.]"],
      ["n1", "article", "\\usepackage{enumitem}\\setlist[enumerate,1]{label=\\Alph*}\\setlist[enumerate,2]{label=\\roman*}", "\\begin{itemize}\\item x\\begin{enumerate}\\item a\\label{a}\\end{enumerate}[\\ref{a}]\\end{itemize}", "•xAa[A]"],
      ["n2", "article", "\\usepackage{enumitem}", "\\begin{enumerate}\\item A\\begin{enumerate}[label*=\\arabic*.]\\item b\\label{b} \\item c\\label{c}\\end{enumerate}[\\ref{b} \\ref{c}]\\end{enumerate}\\begin{enumerate}[label=(\\alph*)]\\item D\\begin{enumerate}[label*=\\arabic*.]\\item e\\label{e}\\end{enumerate}[\\ref{e}]\\begin{enumerate}[label=\\theenumi.\\arabic*]\\item f\\label{f}\\end{enumerate}[\\ref{f}]\\end{enumerate}", "1.A1.1.b1.2.c[1.1.1.2.](a)D(a)1.e[(a)1.](a).1f[(a).1]"],
      ["n4", "article", "\\usepackage{enumitem}\\setlist[enumerate,1]{label=\\thesection.\\arabic*}", "\\section{S}\\begin{enumerate}\\item a\\label{a}\\end{enumerate}[\\ref{a}]\\section{T}\\begin{enumerate}\\item b\\label{b}\\end{enumerate}[\\ref{b}]\\begin{enumerate}[label=\\thesection\\alph*]\\item c\\label{c}\\end{enumerate}[\\ref{c}]", "1S1.1a[1.1]2T2.1b[2.1]2ac[2a]"],
      ["n6", "article", "\\usepackage[shortlabels]{enumitem}\\newlist{qs}{enumerate}{1}\\setlist[qs]{(a)}", "\\begin{qs}\\item A\\end{qs}\\begin{qs}[resume]\\item B\\end{qs}\\begin{qs}[1.,resume]\\item C\\end{qs}\\begin{qs}[i)]\\item D\\end{qs}", "(a)A(b)B3.Ci)D"],
      ["bm", "beamer", "", "\\begin{frame}\\begin{enumerate}[(a)]\\item A\\label{A}\\item B\\begin{enumerate}[i.]\\item C\\label{C}\\end{enumerate}\\end{enumerate}\\begin{enumerate}[<+->][Q 1:]\\item G\\label{G}\\end{enumerate}X\\ref{A}Y\\ref{C}W\\ref{G}V\\end{frame}", "(a)A(b)Bi.CQ1:GXaYiW1V"],
    ]) { const g = N("\\documentclass{" + cls + "}\n" + pre + "\\DeclareMathOperator{\\numfixture}{x}\\pagestyle{empty}\n\\begin{document}\n" + body + "\n\\end{document}\n"); check("num-" + name, g === want, [g, want]); }
    const D = (pre, b) => N("\\documentclass{article}\\usepackage{amsmath}" + pre + "\\DeclareMathOperator{\\numfixture}{x}\\begin{document}" + b + "\\end{document}");
    const eq = (l) => "\\begin{equation}" + l + "\\label{" + l + "}\\end{equation}";
    // (calc's expressions; without the package LaTeX reads the leading number and prints the rest)
    const calc = (p, xs) => N("\\documentclass{article}" + p + "\\newcounter{n}\\newcounter{m}\\setcounter{m}{5}\\begin{document}" + xs.map((x) => "\\setcounter{n}{" + x + "}\\arabic{n}").join(",") + "\\end{document}");
    const c1 = calc("\\usepackage{calc}", ["3*4+1", "(1+2)*(3-5)", "\\value{m}*2-1", "-7/2", "7*\\real{1.5}", "10*\\ratio{3pt}{2pt}", " 2 + 3 * 4 ", "2-(3-(4-1))", "7*\\real{-0.5}", "-3*-2", "\\maxof{3}{4}+1", "10*\\real{0.7}", "100*\\real{1.1}", "10/\\real{0.3}", "10*\\ratio{1pt}{3pt}*3", "100*\\real{0.29}", "24/4/3", "\\minof{3}{2*4}", "-\\value{m}+1", "\\them+1", "10*\\ratio{2cm}{1cm}"]);
    check("num-calc-expressions", c1 === "13,-6,9,-3,10,15,14,2,-3,6,5,6,110,33,9,28,2,3,-4,6,20", c1);
    const c2 = calc("", ["\\value{m}", "-\\value{m}", "3*4+1"]), c3 = calc("\\usepackage{calc}", ["(".repeat(5000) + "1", "7/0", "2)3", "(1"]);
    check("num-calc-only-when-loaded-and-bounded", c2 === "5,-5,*4+13" && /^0,7,2,1$/.test(c3), [c2, c3]);
    // (\value of a counter the renderer steps is followed: known in an expression and a test too; a page's isn't, and said)
    const said = [["", "\\value{enumi}"], ["\\usepackage{calc}", "\\value{enumi}"], ["\\usepackage{calc}", "\\value{enumi}*2"], ["", "\\ifnum\\value{enumi}>5 1\\else 2\\fi"], ["", "\\ifnum\\value{page}>5 1\\else 2\\fi"]].map(([p, x]) => new Engine().update("\\documentclass{article}" + p + "\\newcounter{n}\\begin{document}\\begin{enumerate}\\item A\\setcounter{n}{" + x + "}\\end{enumerate}\\end{document}", { cold: true }).problems.map((x) => x.name).filter((x) => x === "value").length);
    check("num-value-of-a-page-is-said", said.join() === "0,0,0,0,1", said);
    // (\addtocounter of a counter the renderer steps: from its value there; each as pdflatex)
    const add = [["\\begin{align}a\\\\b\\end{align}\\addtocounter{equation}{-1}" + eq("c"), "a(1)b(2)c(2)"], ["\\begin{figure}\\caption{F}\\end{figure}\\addtocounter{figure}{-1}\\begin{figure}\\caption{G}\\end{figure}", "Figure1:FFigure1:G"],
      ["\\begin{enumerate}\\item A\\addtocounter{enumi}{2}\\item B\\end{enumerate}", "1.A4.B"]].map(([b, w]) => [D("", b), w]);
    check("num-addtocounter-from-the-count-so-far", add.every(([g, w]) => g === w), add);
    // (TeX in a number is typeset, in the display's tag and where it is referred to)
    const bold = new Engine().update("\\documentclass{article}\\renewcommand\\theequation{\\textbf{\\arabic{equation}}}\\begin{document}\\begin{equation}a\\label{a}\\end{equation}\\ref{a}\\end{document}", { cold: true }).chunks.join("");
    check("num-bold-equation", /\\tag\{\\textbf ?\{1\}\}/.test(bold) && /\\text\{\\textbf ?\{1\}\}/.test(bold), bold);
    // (formats that go round, or double at each step through \ref: LaTeX's own number, at once)
    const t0 = performance.now(), six = (c) => ("\\the" + c).repeat(6);
    const l1 = D("\\renewcommand\\theequation{" + six("equation") + "}\\renewcommand\\thefigure{" + six("table") + "}\\renewcommand\\thetable{" + six("figure") + "}", eq("a") + "\\begin{figure}\\caption{F}\\end{figure}\\ref{a}");
    const l2 = D("\\numberwithin{equation}{section}\\renewcommand\\thesection{" + six("equation") + "}\\let\\theequation\\undefined", "\\section{S}" + eq("a"));
    const l3 = D("", eq("a0") + Array.from({ length: 60 }, (_, i) => "{\\renewcommand\\theequation{\\ref{a" + i + "}\\ref{a" + i + "}}" + eq("a" + (i + 1)) + "}").join(""));
    check("num-formats-that-go-round-are-bounded", l1 === "a(1)Figure1:F1" && /a\(1\)$/.test(l2) && l3.length < 40000 && performance.now() - t0 < 3000, [l1, l2, l3.length, Math.round(performance.now() - t0)]);
    // (an edit of a format, at the top, in a group or in subequations, renders as a cold run)
    const par = (k) => Array.from({ length: 8 }, (_, i) => "Text " + k + i + ".\n" + eq(k + i) + "\n{\\small x}\n").join("\n");
    const E3 = (x, y, z, s) => "\\documentclass{article}\n\\usepackage{amsmath}\n\\newtheorem{thm}{Theorem}\n\\begin{document}\n\\section{S}\n" + par("a") + "\n" + x + "\n\n" + par("b") + "\n{" + y + eq("g") + "}\n\n\\begin{subequations}\n" + z + "\n" + eq("h") + "\n\\end{subequations}\n\n" + par("c") + "\n" + s + "\\begin{thm}T\\label{t}\\end{thm}\n\n\\ref{a1} \\ref{b1} \\ref{g} \\ref{h} \\ref{c1} \\ref{t}\n\\end{document}\n";
    const R = "\\renewcommand", steps = [["", "", "", ""], [R + "\\theequation{A\\arabic{equation}}", "", "", ""], [R + "\\theequation{B\\arabic{equation}}", "", "", ""], [R + "\\theequation{B\\arabic{equation}}", R + "\\theequation{C\\roman{equation}}", "", ""],
      [R + "\\theequation{B\\arabic{equation}}", R + "\\theequation{D\\roman{equation}}", R + "\\theequation{\\theparentequation.\\arabic{equation}}", ""], ["\\numberwithin{equation}{section}", "", R + "\\theequation{\\theparentequation-\\arabic{equation}}", R + "\\thethm{\\Alph{thm}}"],
      ["\\def\\theequation{F\\arabic{equation}}", "", "", R + "\\thethm{\\Roman{thm}}"], ["", "", "", ""]];
    const inc = new Engine(), off = steps.filter((s) => { const d = E3(...s); return inc.update(d).chunks.join("") !== new Engine().update(d, { cold: true }).chunks.join(""); });
    check("num-incremental-edits-of-formats-as-cold", off.length === 0, off);
  }
  // (the lists' options, engine/lists.mjs: a \setlist edited renders as a cold run does, half-typed ones too; a label that
  //  names itself ends; enumerate is no longer a package the preview says it doesn't know)
  {
    const L = (set, opt) => "\\documentclass{article}\n\\usepackage[shortlabels]{enumitem}\n" + set + "\n\\begin{document}\n" + Array.from({ length: 9 }, (_, i) => "Text " + i + ".\n\n\\begin{enumerate}" + (i === 4 ? opt : "") + "\\item A\\label{l" + i + "}\\item B\\end{enumerate}\nSee \\ref{l" + i + "}.\n").join("\n") + "\\end{document}\n";
    const inc = new Engine(), off = [["", ""], ["\\setlist[enumerate,1]{label=(\\roman*)}", ""], ["\\setlist[enumerate,1]{label=(\\alph*)}", ""], ["\\setlist[enumerate,1]{label=(\\alph*)}", "[Q1.]"], ["\\setlist[enumerate]{(A)}", "[Q1.,resume]"], ["\\setlist{", ""], ["", "[resume"], ["", ""]]
      .filter((a) => inc.update(L(...a)).chunks.join("") !== new Engine().update(L(...a), { cold: true }).chunks.join(""));
    check("lists-incremental-edits-as-cold", off.length === 0, off);
    const t0 = performance.now(), loop = new Engine().update("\\documentclass{article}\\usepackage{enumitem}\\begin{document}\\begin{enumerate}[label=\\theenumi\\theenumii\\theenumi,ref=\\theenumi\\theenumi]\\item A\\begin{enumerate}[label=\\theenumii\\theenumi]\\item B\\label{b}\\end{enumerate}\\end{enumerate}\\ref{b}\\end{document}", { cold: true }).chunks.join("");
    check("lists-label-naming-itself-ends", loop.length < 5000 && performance.now() - t0 < 1000, loop.length);
    const names = (p) => new Engine().update("\\documentclass{article}\\usepackage{" + p + "}\\begin{document}x\\end{document}", { cold: true }).problems.map((x) => x.name);
    check("lists-enumerate-package-known", names("enumerate").length === 0 && names("nosuchpkg").length === 1, [names("enumerate"), names("nosuchpkg")]);
  }
  // (the incremental engine compares string state (the class, natbib's, a format's text) by value: an edit of
  //  \documentclass, or of a format inside a group, gives what a cold run gives)
  {
    const txt = (r) => r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const body = Array.from({ length: 12 }, (_, k) => "\\section{S" + k + "}Para " + k + ".\n").join("\n");
    const d1 = (c) => "\\documentclass{" + c + "}\n\\begin{document}\n" + body + "\\end{document}\n";
    const d2 = (f) => "\\documentclass{article}\n\\begin{document}\n\\section{A}x\n\n\\begingroup\\renewcommand\\thesection{" + f + "}\\section{B}\\label{b}\\endgroup\n\n" + body + "See \\ref{b}.\n\\end{document}\n";
    const e1 = new Engine(); e1.update(d1("article")); const i1 = e1.update(d1("amsart"));
    const e2 = new Engine(); e2.update(d2("\\Roman{section}")); const i2 = e2.update(d2("\\Alph{section}"));
    // (two edits in one engine, the second inside a group: the state hash tells strings apart, so the later units aren't
    //  reused with the first edit's format; "See Y5." as a cold run and pdflatex)
    {
      const base = (x, z) => "\\documentclass{article}\n\\begin{document}\\pagestyle{empty}\n\\section{A}\n\\renewcommand\\thesection{" + x + "\\arabic{section}}\n\\section{B}\n\\section{C}\n{" + z + "\\section{D}}\n\\section{E}\\label{e}See \\ref{e}.\n\\end{document}\n";
      const e3 = new Engine(); e3.update(base("X", "")); e3.update(base("Y", "")); const i3 = e3.update(base("Y", "\\renewcommand\\thesection{Z\\arabic{section}}"));
      check("incremental-two-edits-format-in-a-group", /See Y5 ?\./.test(txt(i3)) && txt(i3) === txt(new Engine().update(base("Y", "\\renewcommand\\thesection{Z\\arabic{section}}"), { cold: true })), txt(i3).slice(-30));
    }
    // (book: \global\let of \thechapter after \appendix, and a figure numbered within the document's \thechapter)
    {
      const bk = (body) => txt(new Engine().update("\\documentclass{book}\n\\begin{document}\\pagestyle{empty}\n" + body + "\n\\end{document}\n", { cold: true })).replace(/ ([.,:])/g, "$1");
      const g1 = bk("\\appendix\\begingroup\\renewcommand\\thechapter{S\\arabic{chapter}}\\global\\let\\thechapter\\thechapter\\endgroup\\chapter{One}\\thispagestyle{empty}\\label{x}See \\ref{x} and \\thechapter.");
      const g2 = bk("\\appendix\\renewcommand\\thechapter{S\\arabic{chapter}}\\chapter{Data}\\thispagestyle{empty}\\begin{figure}[h]\\caption{Graph}\\label{x}\\end{figure}See \\ref{x}.");
      check("fmt-book-global-let-and-figure-within-chapter", /See S1 and S1\./.test(g1) && /Figure S1\.1: Graph See S1\.1\./.test(g2), [g1, g2]);
    }
    // (the state's string values told apart: the hash and both canonical forms, and a scoped edit still reuses units)
    {
      const { valueHash } = await import("./core/pmap.mjs"), inc1 = await import("./core/incremental.mjs"), inc2 = await import("./engine/incremental-demo.mjs");
      const I = { name: (x) => String(x) }, strOk = valueHash("article") !== valueHash("amsart") && JSON.stringify(inc1.canonValue("X", I)) !== JSON.stringify(inc1.canonValue("Y", I)) && JSON.stringify(inc2.canonValue("X", I)) !== JSON.stringify(inc2.canonValue("Y", I)) && JSON.stringify(inc1.canonValue("X", I)) === JSON.stringify(inc1.canonValue("X", I));
      const body = Array.from({ length: 30 }, (_, k) => "\\section{S" + k + "}Para " + k + ".\n").join("\n");
      const dd = (x) => "\\documentclass{article}\n\\begin{document}\n" + body + "\n{\\renewcommand\\thesection{" + x + "\\arabic{section}}\\section{Z}}\n\n" + body + "\\end{document}\n";
      const e4 = new Engine(); e4.update(dd("X")); const r4 = e4.update(dd("Y"));
      check("incremental-strings-told-apart-and-reuse-kept", strOk && r4.stats.reused > 0 && txt(r4) === txt(new Engine().update(dd("Y"), { cold: true })), { strOk, reused: r4.stats.reused });
    }
    check("incremental-string-state-by-value", txt(i1) === txt(new Engine().update(d1("amsart"), { cold: true })) && txt(i2) === txt(new Engine().update(d2("\\Alph{section}"), { cold: true })), [txt(i2).slice(0, 80)]);
  }
  // (an optional argument that isn't enumitem's (the enumerate package's [(a)] and [i] shorthands): as before, shown; a
  //  start= that isn't a number: the list starts at 1)
  const r2 = new Engine().update("\\documentclass{article}\n\\begin{document}\n\\begin{enumerate}[(a)]\n\\item X.\n\\end{enumerate}\n\\begin{enumerate}[i]\n\\item I.\n\\end{enumerate}\n\\begin{enumerate}[start=x]\n\\item Y.\n\\end{enumerate}\n\\end{document}\n", { cold: true }).chunks.join("");
  const l2 = [...r2.matchAll(/<span class="lbl">([\s\S]*?)<\/span>/g)].map((m) => m[1]), t2 = r2.replace(/<[^>]+>/g, "");
  check("enumitem-not-its-own", /\[\(a\)\]/.test(t2) && /\[i\]/.test(t2) && JSON.stringify(l2) === JSON.stringify(["1.", "1.", "1."]), { l2, t: t2.replace(/\s+/g, " ").slice(0, 200) });
}

// ---- \bibliography{refs} with no .bbl beside the .tex and refs.bib read: the .bbl BibTeX's plain style would make
// (bib.ts), given to the engine as that .bbl (inputs.ts), so each \cite is its number; a key with no entry "?". The
// entries checked against BibTeX 0.99d's plain.bst for the same .bib (FIX: @string's, # joins, braces, quotes, (...)
// entries, @comment and stray text, von and Jr names, "others", an organization, editors, special characters, every
// type plain knows). A child with an unlisted parent inherits the parent's available fields. Plain omits the
// DOI, eprint and URL fields.
{
  const { engineInputs, admitInput } = await import("./inputs.ts");
  const B = await import("./bib.ts");
  const FIX = "@string{ams = \"American Mathematical Society\"}\n@string{jams = \"J. Amer. Math. Soc.\"}\n@comment{this is ignored}\nSome stray text outside entries.\n@article{knuth84,\n  author = {Donald E. Knuth},\n  title = {Literate Programming},\n  journal = {The Computer Journal},\n  volume = 27, number = {2}, pages = {97-111},\n  year = 1984, month = may\n}\n@book{lamport94,\n  author = \"Leslie Lamport\",\n  title = \"{\\LaTeX}: A Document Preparation System\",\n  publisher = {Addison-Wesley}, address = {Reading, Massachusetts},\n  edition = {Second}, year = {1994}\n}\n@inproceedings{vonneumann,\n  author = {John von Neumann and Oskar Morgenstern and others},\n  title = {On the {Theory} of Games: the {Zero-Sum} case},\n  booktitle = {Proceedings of the {ICM}},\n  editor = {A. Editor and B. Editor},\n  pages = {1--10}, year = {1950}, publisher = ams, address = {Providence}\n}\n@phdthesis{thesis, author={Ann Student}, title={Primes in Progressions}, school={Acme Institute}, year={2010}}\n@techreport{tr, author={Bob Writer}, title={A Report}, institution={MIT}, number={42}, year={1999}}\n@misc{web, author={Carol Author}, title={A Web Page}, howpublished={\\url{https://example.org}}, year={2020}, note={Accessed 2021}}\n@article{jamsart, author={Zed Zeta}, title={On Zeta Functions}, journal=jams, volume={1}, pages={1--2}, year={1988}, month=jan # \"~1\"}\n@unpublished{unp, author={Dan Draft}, title={A Draft}, note={Preprint}, year={2023}}\n@STRING(pub = \"Spring\" # \"er\")\n@Article(paren,\n  Author = \"M{\\\"u}ller, Hans and {\\'E}mile Zola\",\n  Title = \"A {G}ood {Title} with $x^2$ Math\",\n  Journal = \"Ann. \" # \"Math.\",\n  Year = \"2005\", Volume = \"161\", Pages = \"1--3\")\n@book{org, author = {{World Health Organization}}, title = {Report}, publisher = pub, year = 2019}\n@book{ed, editor = {Pat Editor and Quinn Editor}, title = {Edited Volume}, publisher = {Wiley}, year = 2000, series = {Lecture Notes}, volume = {7}}\n@article{lower, author = {Ludwig van Beethoven and Charles de la Vall{\\'e}e Poussin}, title = {On Primes}, journal = {J}, year = {1896}, pages = {5}}\n@manual{man, title = {User Guide}, organization = {Acme}, edition = {third}, year = 2020}\n";
  const BIBTEX = ["{man} Acme. \\newblock {\\em User Guide}, third edition, 2020.", "{web} Carol Author. \\newblock A web page. \\newblock \\url{https://example.org}, 2020. \\newblock Accessed 2021.", "{unp} Dan Draft. \\newblock A draft. \\newblock Preprint, 2023.", "{ed} Pat Editor and Quinn Editor, editors. \\newblock {\\em Edited Volume}, volume 7 of {\\em Lecture Notes}. \\newblock Wiley, 2000.", "{knuth84} Donald E. Knuth. \\newblock Literate programming. \\newblock {\\em The Computer Journal}, 27(2):97--111, May 1984.", "{lamport94} Leslie Lamport. \\newblock {\\em {\\LaTeX}: A Document Preparation System}. \\newblock Addison-Wesley, Reading, Massachusetts, second edition, 1994.", "{paren} Hans M{\\\"u}ller and {\\'E}mile Zola. \\newblock A {G}ood {Title} with $x^2$ math. \\newblock {\\em Ann. Math.}, 161:1--3, 2005.", "{thesis} Ann Student. \\newblock {\\em Primes in Progressions}. \\newblock PhD thesis, Acme Institute, 2010.", "{lower} Ludwig van Beethoven and Charles de la Vall{\\'e}e Poussin. \\newblock On primes. \\newblock {\\em J}, page 5, 1896.", "{vonneumann} John von Neumann, Oskar Morgenstern, et al. \\newblock On the {Theory} of games: the {Zero-Sum} case. \\newblock In A. Editor and B. Editor, editors, {\\em Proceedings of the {ICM}}, pages 1--10, Providence, 1950. American Mathematical Society.", "{org} {World Health Organization}. \\newblock {\\em Report}. \\newblock Springer, 2019.", "{tr} Bob Writer. \\newblock A report. \\newblock Technical Report 42, MIT, 1999.", "{jamsart} Zed Zeta. \\newblock On zeta functions. \\newblock {\\em J. Amer. Math. Soc.}, 1:1--2, January 1 1988."];
  const norm = (s) => s.replace(/~/g, " ").replace(/\s+/g, " ").trim();
  const items = (s) => s.split("\\bibitem").slice(1).map((x) => norm(x.replace(/\\end\{thebibliography\}[\s\S]*$/, "")));
  const mine = items(B.bibToBbl([FIX], { all: true, keys: [] }));
  const off = mine.map((x, k) => [x, BIBTEX[k]]).filter(([a, b]) => a !== b);
  check("bib-plain-as-bibtex", mine.length === 13 && off.length === 0, off.slice(0, 2));
  // (a second oracle, independent of FIX: 35 entries over every type plain knows, in test/fixtures/latex/bibtex/, each
  //  .bbl recorded by BibTeX 0.99d (TeX Live 2025) with plain.bst and \nocite{*}: every entry the same (a tie as a space, as above), and in
  //  the same order: an entry with no author or key sorts first; inproceedings' organization; techreport's and
  //  mastersthesis' cases; proceedings; inbook's type; "Number n in series")
  // (probe3: only some keys cited, so BibTeX's min-crossrefs (a parent of two cited children listed, the children
  //  "In Tan \\cite{proc}") and a lone child's parent not listed; "@" at a line start inside braces; plain's journal
  //  macro ipl; the sort key's spacing, "Cruz, Zed" before "Cruz Baker, Ada")
  const P3 = ["pa", "pb", "ic", "ja", "jb", "v1", "v2", "at", "ipl1", "short", "long"];
  for (const [n, cites] of [["probe", null], ["probe2", null], ["probe3", P3]]) {
    const dir = new URL("../../test/fixtures/latex/bibtex/", import.meta.url).pathname;
    const raw = (s) => s.split("\\bibitem").slice(1).map((x) => x.replace(/\\end\{thebibliography\}[\s\S]*$/, "").replace(/~/g, " ").replace(/\s+/g, " ").trim());
    const want = raw(readFileSync(dir + n + ".bbl", "utf8")), got = raw(B.bibToBbl([readFileSync(dir + n + ".bib", "utf8")], cites ? { all: false, keys: cites } : { all: true, keys: [] }));
    const diff = want.map((x, k) => [x, got[k]]).filter(([x, y]) => x !== y);
    check("bib-plain-differential-" + n, want.length >= 14 && got.length === want.length && diff.length === 0, diff.slice(0, 2));
  }
  // (natbib's labels, \bibitem[Baker et~al.(2003)Baker, Dunn, and Fox]{three}: my own 73 entries (test/fixtures/latex/
  //  bibtex/authoryear.bib) as BibTeX (TeX Live 2023) writes them with \nocite{*}: plainnat's, abbrvnat's and unsrtnat's labels, with
  //  their letters, in order; elsarticle-harv's and apalike's order. Without natbib, or with a numbered style, plain's)
  {
    const { labelStyle } = await import("./bib-plain.ts");
    const dir = new URL("../../test/fixtures/latex/bibtex/", import.meta.url).pathname, AY = readFileSync(dir + "authoryear.bib", "utf8"), rec = JSON.parse(readFileSync(dir + "authoryear.json", "utf8"));
    const labels = (s) => [...s.matchAll(/\\bibitem\s*\[((?:[^\[\]{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)\]\s*\{([^}]*)\}/g)].map((m) => m[2] + " " + m[1].replace(/\s+/g, " "));
    for (const [st, want] of Object.entries(rec)) {
      const got = labels(B.bibToBbl([AY], { all: true, keys: [] }, labelStyle(st))), g = typeof want === "string" ? got.map((x) => x.split(" ")[0]).join(" ") : got;
      const w = typeof want === "string" ? want.split(" ") : want, bad = w.map((x, k) => [x, (typeof g === "string" ? g.split(" ") : g)[k]]).filter(([x, y]) => x !== y);
      check("bib-author-year-labels-" + st, got.length === 73 && w.length === 73 && bad.length === 0, bad.slice(0, 3));
    }
    const S = (...t) => { const g = B.natGuess(t), st = g ? labelStyle(g.style) : undefined, s = st && { style: st, numbers: g.numbers }; return s ? (s.style.sort ? s.style.tie : "cited") + (s.style.amp ? "&" : "") + (s.numbers ? "#" : "") : null; };
    const styles = [S("\\usepackage[round]{natbib}\n\\bibliographystyle{plainnat}"), S("\\usepackage{amsmath, natbib}", "\\bibliographystyle{unsrtnat}"), S("\\bibliographystyle{plainnat}"), S("%\\usepackage{natbib}\n\\bibliographystyle{plainnat}"),
      S("\\usepackage{natbib}\\bibliographystyle{plain}"), S("\\usepackage{natbib}\\bibliographystyle{mystyle}"), S("\\documentclass[twocolumn]{aastex631}"), S("\\documentclass[authoryear]{elsarticle}\\bibliographystyle{elsarticle-harv}"), S("\\documentclass{elsarticle}\\bibliographystyle{elsarticle-harv}"), S("\\documentclass{aa}\\usepackage{natbib}\\bibliographystyle{aa}")];
    check("bib-author-year-only-where-natbib-reads-it", JSON.stringify(styles) === JSON.stringify(["key", "cited", null, null, null, null, "cite&", "title", "title#", "cite&"]), styles);
    // (cited by number some way the preview doesn't follow: the numbered list, never authors where LaTeX has numbers)
    const PN = "\\bibliographystyle{plainnat}", NAT = "\\usepackage{natbib}";
    // (whole documents as the worker renders them, the .bbl made again for the style and numbers the first render found: a
    //  \\bibliographystyle that never runs, in a macro, or read by one; natbib's options from the class, twice, or both ways;
    //  an entry whose key is its label. Each line as pdflatex and bibtex set it)
    {
      const R = "@misc{a,author={A Young},year=2020,title={Alpha}}\n@misc{b,author={A Young},year=2020,title={Beta}}\n@misc{c,author={A Fox},year=2002,title={Study}}\n", O = "@misc{a,author={others},title={Work},year=2002}\n@misc{b,author={A Fox},title={B},year=2020}\n", K = R.replace("{Alpha}", "{Alpha},key={Young}"), off = [], { renderInputs: settled } = await import("./inputs.ts");
      for (const [bib, pre, body, want] of [
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\iffalse\\bibliographystyle{unsrtnat}\\fi", "\\citep{a,c}\\bibliographystyle{plain}", "[2, 1]"],
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}", "\n\\begin{verbatim}\n\\bibliographystyle{unsrtnat}\n\\end{verbatim}\n\\citep{a,c}\\bibliographystyle{plain}", "\\bibliographystyle{unsrtnat} [2, 1]"],
      [O, "\\documentclass{article}", "\\cite{a,b}\\bibliographystyle{plain}", "[1, 2]"],
      [K, "\\documentclass{article}\\usepackage[round]{natbib}", "\\citep{a} and \\citep{b}\\bibliographystyle{plainnat}", "(Young) and (Young, 2020)"],
      [K, "\\documentclass{article}\\usepackage[round]{natbib}", "\\citep{a}\\bibliographystyle{abbrvnat}", "(Young)"],
      [K, "\\documentclass{article}\\usepackage[round]{natbib}", "\\citep{a}\\bibliographystyle{unsrtnat}", "(Young)"],
      [R, "\\documentclass{article}\\usepackage[numbers,authoryear]{natbib}", "\\citep{a,b} and \\citeyear{b}\\bibliographystyle{plainnat}", "[Young, 2020a,b] and 2020b"],
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\usepackage{natbib}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{unsrtnat}", "[1, 2] and Young [1]"],
      [R, "\\documentclass[numbers]{article}\\usepackage{natbib}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{unsrtnat}", "[1, 2] and Young [1]"],
      [R, "\\documentclass{article}\\usepackage[round]{natbib}\\newcommand{\\bst}{plainnat}", "\\bibliographystyle{\\bst}\\citep{a,b}", "(Young, 2020a,b)"],
      [R, "\\documentclass{article}\\usepackage[round]{natbib}\\newcommand{\\bst}{plainnat}\\bibliographystyle{\\bst}", "\\citep{a,b}", "(Young, 2020a,b)"],
      [R, "\\documentclass{article}\\PassOptionsToPackage{numbers,compress}{natbib}\\usepackage{natbib}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{unsrtnat}", "[1, 2] and Young [1]"],
      [R, "\\documentclass{elsarticle}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{elsarticle-harv}", "[2, 1] and Young [2]"],
      [R, "\\documentclass{elsarticle}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{unsrtnat}", "[1, 2] and Young [1]"],
      [R, "\\documentclass[authoryear]{elsarticle}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{elsarticle-harv}", "(Young, 2020; Fox, 2002) and Young (2020)"],
      [R, "\\documentclass[authoryear,nonatbib]{elsarticle}", "\\cite{a,c}\\bibliographystyle{plain}", "[2, 1]"],
      [R, "\\documentclass{revtex4-2}\\usepackage{natbib}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{unsrtnat}", "[1, 2] and Young [1]"],
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\newcommand\\refs[1]{\\bibliographystyle{#1}}", "\\refs{unsrtnat}\\citep{a,c} and \\citet{a}", "[1, 2] and Young [1]"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\newif\\ifzz\\zztrue\\ifzz\\bibliographystyle{unsrtnat}\\else\\bibliographystyle{plain}\\fi", "\\citep{a,c} and \\citet{a}", "[Young, 2020, Fox, 2002] and Young [2020]"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\bibliographystyle{plainnat}\\bibliographystyle{plain}", "\\citep{a,c} and \\citet{a}", "[Young, 2020, Fox, 2002] and Young [2020]"],
      [R, "\\documentclass{article}\\usepackage[authoryear]{natbib}", "\\citep{a,c} and \\citet{a}\\bibliographystyle{plain}", "[2, 1] and (author?) [2]"],
      [R, "\\documentclass{article}\\usepackage[round]{natbib}", "\\citep{a,b} \\nocite{*}\\bibliographystyle{plainnat.bst}", "(Young, 2020a,b)"],
      [R, "\\documentclass{article}\\PassOptionsToPackage{numbers}{natbib}\\usepackage{natbib}", "\\citep{a,b}, \\citeyear{a}\\bibliographystyle{plainnat}", "[1, 2], 2020"],
      [O.replace("A Fox", "E Tam"), "\\documentclass{article}\\usepackage[numbers]{natbib}", "\\citep{a}, \\citep{b}\\bibliographystyle{plainnat}", "[1], [2]"],
      // (by number or not as natbib's \\setcitestyle, \\bibpunct, \\citestyle and \\biboptions leave it where the list begins)
      [R, "\\documentclass{article}\\usepackage{natbib}\\setcitestyle{numbers,square}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "[2; 3], Fox [1], 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\setcitestyle{numbers,open={[},close={]}}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "[2; 3], Fox [1], 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\setcitestyle{super,open={},close={}}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "2;3 , Fox1 , 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\bibpunct{[}{]}{,}{n}{}{;}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "[2, 3], Fox [1], 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\citestyle{nature}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "2,3 , Fox1 , 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\setcitestyle{numbers}\\bibpunct{(}{)}{;}{a}{,}{,}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\citestyle{nosuch}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\setcitestyle{round, numbers}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{article}\\usepackage{natbib}{\\setcitestyle{numbers}}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{article}\\usepackage{natbib}{\\setcitestyle{numbers}}\\setcitestyle{round}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{article}\\usepackage{natbib}{\\bibpunct{(}{)}{;}{n}{,}{,}}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(2; 3), Fox (1), 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}{\\citestyle{plain}}\\setcitestyle{round}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(2, 3), Fox (1), 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\AtBeginDocument{\\setcitestyle{numbers}}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "[2, 3], Fox [1], 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\newcommand{\\sty}{\\setcitestyle{numbers}}\\sty", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "(2; 3), Fox (1), 2020"],
      [R, "\\documentclass{article}\\usepackage{natbib}\\newcommand{\\sty}{\\setcitestyle{numbers}}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "[Young, 2020a,b], Fox [2002], 2020a"],
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\setcitestyle{authoryear}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "[Young, 2020a,b], Fox [2002], 2020a"],
      [R, "\\documentclass{article}\\usepackage{natbib}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\setcitestyle{numbers}, \\citep{c}\\setcitestyle{authoryear}\\bibliographystyle{plainnat}", "[Young, 2020a,b], Fox [2002], 2020a , [1]"],
      [R, "\\documentclass{article}\\usepackage{natbib}", "\\{ \\setcitestyle{numbers}\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{plainnat}", "{ [2, 3], Fox [1], 2020"],
      [R, "\\documentclass{elsarticle}\\biboptions{round,authoryear}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{elsarticle-harv}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{elsarticle}\\setcitestyle{authoryear,round}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{elsarticle-harv}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{elsarticle}\\biboptions{authoryear}\\setcitestyle{numbers}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{elsarticle-harv}", "(2; 3), Fox (1), 2020a"],
      [R, "\\documentclass[authoryear]{elsarticle}\\biboptions{numbers}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{elsarticle-harv}", "(Young, 2020a,b), Fox (2002), 2020a"],
      [R, "\\documentclass{elsarticle}\\biboptions{round}", "\\citep{a,b}, \\citet{c}, \\citeyear{a}\\bibliographystyle{elsarticle-harv}", "(2, 3), Fox (1), 2020a"],
      // (\\bibliographystyle in the preamble runs at \\begin{document}, with its macros as they are then; one in a title counts
      //  if the title is printed, a hook's not; an option by a macro, the package's or the class's; the command by \\let)
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\newcommand{\\bst}{unsrtnat}\\bibliographystyle{\\bst}\\renewcommand{\\bst}{plain}", "\\citep{a,c}", "[2, 1]"],
      ...["\\title{\\bibliographystyle{\\bst}}", "\\AddToHook{cmd/maketitle/after}{\\bibliographystyle{\\bst}}", "\\AddToHook{cmd/maketitle/after}[x]{\\bibliographystyle{\\bst}}"].map((t) => [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\newcommand{\\bst}{unsrtnat}" + t + "\\bibliographystyle{plain}", "\\citep{a,c}", "[2, 1]"]),
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\newcommand{\\bst}{unsrtnat}\\title{T\\bibliographystyle{\\bst}}\\author{X}", "\\citep{a,c} QE\\maketitle\\bibliographystyle{plain}", "[1, 2]"],
      [R, "\\newcommand{\\modeopt}{numbers}\\newcommand{\\bst}{plainnat}\\documentclass{article}\\usepackage[\\modeopt]{natbib}", "\\citep{a,b}\\bibliographystyle{\\bst}", "[1, 2]"],
      // (apalike's letter is no \natexlab: shown by number too)
      [R, "\\newcommand{\\modeopt}{numbers}\\documentclass{article}\\usepackage[\\modeopt]{natbib}", "\\citeyearpar{b}; \\citet{a}\\bibliographystyle{apalike}", "[2020b]; Young [1]"],
      [R, "\\newcommand{\\modeopt}{numbers}\\documentclass[\\modeopt]{article}\\usepackage{natbib}", "\\citep{a,b}\\bibliographystyle{plainnat}", "[1, 2]"],
      ...["", "/before", "/end"].map((h) => [R, "\\documentclass{article}\\usepackage[round]{natbib}\\AddToHook{begindocument" + h + "}{\\bibliographystyle{unsrtnat}}", "\\citep{a,c}", "(Young, 2020; Fox, 2002)"]),
      [R, "\\documentclass{article}\\usepackage[numbers]{natbib}\\let\\mybst\\bibliographystyle\\mybst{unsrtnat}", "\\citep{a,c}", "[1, 2]"],
      [R, "\\documentclass{article}\\usepackage[round]{natbib}\\newcommand{\\bst}{plain}\\bibliographystyle{\\bst}\\AtBeginDocument{\\renewcommand{\\bst}{plainnat}}", "\\citep{a,c}", "(2; 1)"],
      // (AASTeX not in TeX Live: its own style, as its journals print citations)
      [R, "\\documentclass{aastex631}", "\\citep{a,b}, \\citet{c}", "(Young 2020a,b), Fox (2002)"],
      ]) {
        const main = pre + "\n\\begin{document}\nQQ " + body + " QE\n\\bibliography{refs}\n\\end{document}\n", known = new Map([["/ex/a.bbl", { absent: true }], ["/ex/refs.bib", { text: bib }]]);
        const { r } = settled((c) => engineInputs("/ex/a.tex", known, false, main, B.bblFor, c), (x) => new Engine().update(main, { cold: true, inputs: { files: x.files, resolve: x.resolve, jobname: x.jobname, version: 1 } }));
        const got = /QQ([\s\S]*?)QE/.exec(r.chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " "))?.[1].replace(/\s+/g, " ").trim();
        if (got.replace(/ /g, "") !== want.replace(/ /g, "")) off.push([pre, got, want]);
      }
      check("bib-author-year-as-the-document-runs", off.length === 0, off);
      // (the key as the style writes the label: with "&", with an "et al." in a font (jss2), all in one (agu))
      const Y = (st, author, key) => labels(B.bibToBbl(["@misc{k, title={A}, author={" + author + "}, key={" + key + "}, year=2020}"], { all: true, keys: [] }, labelStyle(st)))[0].slice(2);
      const ys = [Y("plainnat", "A Fox and B Lee", "Fox and Lee"), Y("worlddev", "A Fox and B Lee", "Fox and Lee"), Y("plainnat", "A One and B Two and C Six", "One et~al."), Y("jss2", "A One and B Two and C Six", "One et~al."), Y("jss2", "A Fox", "Fox"), Y("agu", "A Fox", "Fox"), Y("plainnat", "A Fox", "fox"), Y("mnras", "A Fox", "Fox")];
      check("bib-author-year-key-as-the-label", JSON.stringify(ys) === JSON.stringify(["Fox and Lee()", "Fox \\& Lee(2020)", "One et~al.()One, Two, and Six", "One et~al.(2020)One, Two, and Six", "Fox()", "Fox(2020)", "Fox(2020)", "Fox(2020)"]), ys);
    }
    const ays = [S(NAT + "\\bibpunct{(}{)}{;}{a}{,}{,}" + PN), S(NAT + "\\setcitestyle{round,citesep={;}}" + PN), S("\\usepackage[numbers]{natbib}" + PN), S(NAT + "\\verb|\\bibliographystyle{plain}|" + PN)];
    check("bib-author-year-where-cited-by-number", JSON.stringify(ays) === JSON.stringify(["key", "key", "key#", "key"]), ays);
    // (bounded on text written to be slow: 100,000 options never closed)
    const t0 = performance.now(); for (const x of ["\\documentclass[", "\\usepackage[", "\\bibliographystyle{ ", "\\verb|"]) B.natGuess([x.repeat(1e5)]);
    const slow = performance.now() - t0; check("bib-style-scan-bounded", slow < 8000, Math.round(slow));
    // (three letters of an organization, its braces closed, as bibtex writes unsrtnat's; elsarticle-harv's the citation
    //  key's; chicago's whole; and letters: none for chicago where the authors differ, none across plainnat's {Smith})
    const ORG = (st, o) => labels(B.bibToBbl(["@manual{a1, title={A}, organization={" + o + "}, year=2020}"], { all: true, keys: [] }, labelStyle(st)))[0].slice(3);
    const orgs = ["{World Health Organization}", "{\\\"E}cole Normale", "The {\\\"E}{\\\"a}{\\\"o}u", "A{B}{C D}E", "The {IEEE} Group", "{The} Org"].map((o) => ORG("unsrtnat", o));
    check("bib-author-year-organization", JSON.stringify(orgs) === JSON.stringify(["{Wor}(2020)", "{\\\"E}co(2020)", "{\\\"E}{\\\"a}{\\\"o}(2020)", "A{B}{C}(2020)", "{IEE}(2020)", "{The}(2020)"]) && ORG("elsarticle-harv", "{World}") === "a1(2020)" && ORG("chicago", "{World Health}") === "{World Health}(2020)" && ORG("chicago", "The ACM Group") === "The ACM Group(2020)", orgs);
    const LT = "@misc{k1, author={Al Kim and Bo Lee and C Dow}, title={A}, year=2002}\n@misc{k2, author={Al Kim and Bo Fox and C Gee}, title={B}, year=2002}\n@misc{s1, author={Al Smith}, title={A}, year=2020}\n@misc{s2, author={Al {Smith}}, title={A}, year=2020}\n@misc{s3, author={Zed Smith}, title={A}, year=2020}\n";
    const lt = (st) => labels(B.bibToBbl([LT], { all: true, keys: [] }, labelStyle(st))).filter((x) => /natexlab/.test(x)).map((x) => x.split(" ")[0]).join(",");
    check("bib-author-year-letters-as-bibtex", lt("plainnat") === "k2,k1" && !/k/.test(lt("chicago")), [lt("plainnat"), lt("chicago")]);
    // (a key for want of names: it takes the year's place in plainnat's labels, not in apalike's, chicago's, mnras's; a
    //  @misc's organization only in IEEEtranN's; three authors' long form not in apalike's and authordate's; as bibtex's)
    const KO = "@misc{keyone, key={KEYX}, title={B}, year=2020}\n@manual{keyorg, key={KMAN}, organization={Orgman}, title={C}, year=2001}\n@misc{orgmisc, organization={W3C}, title={E}, year=2003}\n@article{three, author={Al Baker and Bo Dunn and Cy Fox}, title={G}, journal={J}, year=2005}\n";
    const ko = (st) => labels(B.bibToBbl([KO], { all: true, keys: [] }, labelStyle(st))).map((x) => x.slice(x.indexOf(" ") + 1)).sort().join(" | "), L3 = "Baker et al.(2005)", LONG = "Baker, Dunn, and Fox";
    const kos = Object.fromEntries(["plainnat", "IEEEtranN", "elsarticle-harv", "apalike", "authordate1", "chicago", "mnras", "aasjournal"].map((st) => [st, ko(st).replace(/~/g, " ")]));
    const koWant = { plainnat: `${L3}${LONG} | KEYX() | KMAN() | org(2003)`, IEEEtranN: `${L3}${LONG} | KEYX() | KMAN() | W3C(2003)`, "elsarticle-harv": `${L3}Baker, Dunn and Fox | KEYX() | KMAN() | org(2003)`, apalike: `${L3} | KEYX(2020) | KMAN(2001) | org(2003)`, authordate1: `${L3} | KEYX(2020) | KMAN(2001) | org(2003)`,
      chicago: `${L3}${LONG} | KEYX(2020) | Orgman(2001) | org(2003)`, mnras: `${L3}Baker, Dunn \\& Fox | KEYX(2020) | KMAN(2001) | org(2003)`, aasjournal: `${L3}Baker, Dunn, \\& Fox | KEYX(2020) | KMAN(2001) | org(2003)` };
    check("bib-author-year-keys-and-organizations", JSON.stringify(kos) === JSON.stringify(koWant), kos);
    // (the long form as bibtex writes it, style by style: whether a comma stands before "and" and before "et al.", and what
    //  is left of more names than the style takes; aasjournalv7's without its initials)
    const LF = (st, author) => labels(B.bibToBbl(["@misc{k, title={A}, author={" + author + "}, year=2020}"], { all: true, keys: [] }, labelStyle(st)))[0].slice(2).replace(/~/g, " ").replace(/^.*?\(2020\)/, "");
    const N3 = "A One and B Two and C Six", many = (n) => [..."abcdefghijkl"].slice(0, n).map((c) => "X M" + c).join(" and "), M = (n) => [..."abcdefghijkl"].slice(0, n).map((c) => "M" + c).join(", ");
    const lfs = Object.fromEntries(["plainnat", "chicago", "aasjournal", "agu", "agufull", "agecon", "cjs-rcs-en", "itaxpf", "jss2", "tandfx", "perception", "worlddev", "oega", "ier", "jae", "apecon", "ecca", "regstud", "erae", "newcastle", "cas-model2-names", "elsarticle-harv", "mnras"].map((st) => [st, LF(st, N3) + " | " + LF(st, "A One and B Two and others")]));
    const lfWant = {}; for (const [sts, w] of [["plainnat chicago", "One, Two, and Six | One, Two, et al."], ["aasjournal", "One, Two, \\& Six | One, Two, et al."], ["agu agufull agecon cjs-rcs-en itaxpf jss2 tandfx", "One, Two, and Six | One, Two et al."], ["perception worlddev", "One, Two, \\& Six | One, Two et al."],
      ["oega ier jae apecon ecca regstud erae newcastle cas-model2-names elsarticle-harv", "One, Two and Six | One, Two et al."], ["mnras", "One, Two \\& Six | One, Two et al."]]) for (const st of sts.split(" ")) lfWant[st] = w;
    check("bib-label-long-form-commas", Object.keys(lfWant).length === 23 && Object.keys(lfWant).every((k) => lfs[k] === lfWant[k]), lfs);
    const mst = [["apsrev", 10], ["apsrev", 11], ["agu", 9], ["agu", 10], ["agufull", 12], ["mnras", 8], ["mnras", 9]].map(([st, n]) => LF(st, many(n)));
    check("bib-label-long-form-many-names", JSON.stringify(mst) === JSON.stringify([M(9) + ", and Mj", M(10) + " et al.", M(8) + ", and Mi", "", M(11) + ", and Ml", M(7) + " \\& Mh", "Ma et al.,"]), mst);
    const v7 = ["A One", "A One and B Two", "A One and others", N3].map((a) => LF("aasjournalv7", a));
    check("bib-label-long-form-without-initials", JSON.stringify(v7) === JSON.stringify(["One", "One \\& Two", "One et al.", "One, Two, \\& Six"]), v7);
    // (apalike's, chicago's and mnras's years by their last four letters and digits; the years of no year)
    const YL = (st, year) => labels(B.bibToBbl(["@misc{k, title={A}, author={A Fox}, year={" + year + "}}"], { all: true, keys: [] }, labelStyle(st)))[0].slice(2);
    const yl = ["apalike", "apalike2", "chicago", "mnras", "elsarticle-harv"].map((st) => ["in press", "1999--2000", "c. 1990?", "{2001a}", "99"].map((y) => YL(st, y).replace(/^Fox\(|\)$/g, "")).join(" | "));
    check("bib-label-year-cut", yl.slice(0, 4).every((x) => x === "ress | 2000 | 1990 | 001a | 99") && yl[4] === "in press | 1999--2000 | c. 1990? | {2001a} | 99", yl);
    const yn = ["authordate1", "perception", "aasjournalv7", "elsarticle-harv"].map((st) => YL(st, ""));
    // (mnras's letters run as cited, though its list is by title; only for years written alike)
    const ML = (years, order) => { const b = years.map((y, i) => `@misc{k${i}, author={${["Zed", "Bob", "Ann"][i]} Cc}, title={${"cba"[i]} t}, year={${y}}}`).join("\n"); return [...B.bibToBbl([b], { all: false, keys: order }, labelStyle("mnras")).matchAll(/bibitem\[Cc\((\d*)(?:\{\\natexlab\{(\w)\}\})?.*?\]\{(\w+)\}/g)].map((m) => m[3] + (m[2] ?? "-")).join(" "); };
    const ml = [ML([2002, 2002, 2002], ["k0", "k1", "k2"]), ML([2002, 2002, 2002], ["k1", "k2", "k0"]), ML([2002, "c. 2002", 2002], ["k0", "k1", "k2"])];
    check("bib-label-letters-as-cited", JSON.stringify(ml) === JSON.stringify(["k2c k1b k0a", "k2b k1a k0c", "k2b k0a k1-"]), ml);
    // (letters where labels nearly meet, each as bibtex gives them: mnras's names in either case or in braces, its years as
    //  written; a sorted style's by the year as cut or "n.d.", then the title, though its list goes by the whole year)
    const NEAR = (sts, es, want) => sts.split(" ").map((st) => { const b = es.map(([au, ti, yr, k], i) => `@misc{k${i}, author={${au}}, title={${ti}}${yr ? `, year={${yr}}` : ""}${k ? `, key={${k}}` : ""}}`).join("\n"), by = new Map(labels(B.bibToBbl([b], { all: false, keys: es.map((_, i) => "k" + i) }, labelStyle(st))).map((x) => [x.slice(0, 2), x.replace(/\{\\natexlab\{(\w)\}\}/g, "$1")])); const got = es.map((_, i) => /\((.*?)\)/.exec(by.get("k" + i) ?? "")?.[1] ?? by.get("k" + i)).join(" | "); return [st, got, want]; }).filter(([, g, w]) => g !== w);
    const near = [NEAR("mnras", [["Al Fox", "Alpha", "1999"], ["Al FOX", "Zulu", "1999"], ["Al Fox", "Beta", "1999"]], "1999a | 1999 | 1999b"), NEAR("mnras", [["Al Fox", "Alpha", "1999"], ["Al Fox", "Beta", "1999?"], ["Al Fox", "Mu", "{1999}"]], "1999 | 1999 | 1999"),
      NEAR("mnras", [["Al Fox", "Alpha", "1999"], ["Al {Fox}", "Beta", "1999"]], "1999a | 1999b"), NEAR("apalike apalike2 apalike-letters apalike-ejor chicago chicagoa apsrmp4-1 aipauth4-1", [["Al Fox", "Zulu", "1999"], ["Al Fox", "Alpha", "c. 1999"]], "1999b | 1999a"),
      NEAR("authordate1 authordate2 authordate3 authordate4", [["Al Fox", "Zulu", ""], ["Al Fox", "Alpha", "n.d."]], "n.d.b | n.d.a"), NEAR("perception", [["Al Fox", "Alpha", "", "Fox"], ["Bo Fox", "Beta", "2000", "Fox"], ["Al Gee", "Mu", "2001", "Gee"]], "????a | ????b | ????"),
      NEAR("apalike chicago mnras apsrev4-1", [["Al Fox", "Alpha", "pr\u00e9"], ["Al Gee", "Beta", "\u00e9t\u00e9 1999"]], "pr\u00e9 | 1999"), NEAR("apsrmp4-1", [["Al Fox", "Zulu", "????"], ["Al Gee", "Mu", ""]], " | ????"), NEAR("ACM-Reference-Format", [["Al Fox", "Zulu", "????"], ["Al Gee", "Mu", ""]], "{[n.\\,d.]} | {[n.\\,d.]}"),
      NEAR("ACM-Reference-Format", [["Bo Fox", "Alpha", "1999"], ["Al Fox", "Zulu", "1999"], ["Al Gee", "Zulu", "1999"], ["Al Gee", "Alpha", "c. 1999"]], "1999b | 1999a | 1999b | 1999a"), NEAR("ACM-Reference-Format", [["Al Fox", "Zulu", ""], ["Al Fox", "Mu", "n.d."], ["Al Fox", "Beta", ""]], "{[n.\\,d.]}b | nd | {[n.\\,d.]}a"),
      NEAR("plainnat abbrvnat", [["Al Fox", "Alpha", "2000", "Fox"], ["Al Fox", "Beta", "1999", "Fox"]], "b | a"), NEAR("apalike ACM-Reference-Format", [["Al Fox", "Beta", "c. 1999"], ["Al Fox", "Beta", "1999"]], "1999a | 1999b")];
    check("bib-label-letters-of-near-labels", near.every((x) => !x.length), near);
    check("bib-label-no-year", JSON.stringify(yn) === JSON.stringify(["Fox(n.d.)", "Fox(????)", "A.~Fox(????)Fox", "Fox()"]), yn);
    // (elsarticle-harv and its kind sort by the surname without its "van", then the first name, year and title: bibtex's order)
    const VAN = ["Hal Dam", "Hal van Dam", "Zed Dam", "Zed van Dam", "Hal von Dam", "Hal Dama", "Hal A. Dam", "Hal van der Dam"].flatMap((n, i) => [2004, 2005].flatMap((y, j) => ["B", "A"].map((t, k) => `@article{k${String(4 * i + 2 * j + k + 1).padStart(2, "0")}, author={${n}}, title={${t} t}, journal={J}, year=${y}}\n`))).join("");
    const van = ["elsarticle-harv", "newcastle", "erae", "cas-model2-names", "apsrmp"].map((st) => labels(B.bibToBbl([VAN], { all: true, keys: [] }, labelStyle(st))).map((x) => x.slice(1, 3)).join(" "));
    check("bib-author-year-order-without-von", van.every((x) => x === "01 05 17 29 02 06 18 30 03 07 19 31 04 08 20 32 25 26 27 28 09 13 10 14 11 15 12 16 21 22 23 24"), van);
    const numbered = B.bblFor(["\\usepackage[numbers]{natbib}\\cite{s1,s3}" + PN + "\\bibliography{x}"], () => "@misc{s1, author={Al Smith}, title={A}, year=2020}\n@misc{s3, author={Zed Smith}, title={A}, year=2020}\n").bbl;
    check("bib-numbers-no-letters-in-the-entries", !/natexlab\{[ab]\}/.test(numbered) && /2020\.\n/.test(numbered), numbered);
  }
  // (the cited ones only, each with the key as cited (BibTeX's keys match whatever their case); one not in the .bib left out)
  const some = B.bibToBbl([FIX], B.citedKeys(["\\cite{Knuth84} \\nocite{tr} % \\cite{thesis}\n\\citep[p.~2]{nosuch, lamport94}"]));
  check("bib-cited-only", JSON.stringify(items(some).map((x) => /^\{([^}]*)\}/.exec(x)[1])) === JSON.stringify(["Knuth84", "lamport94", "tr"]), items(some));
  // The unlisted parent supplies a publisher and year. BibTeX leaves out "In ..." when booktitle is absent.
  // The plain style omits DOI, eprint and URL fields.
  const CR = "@incollection{part, author={John Doe}, title={A Chapter}, crossref={coll}, pages={5-9}}\n@book{coll, editor={Ed Itor}, title={The Collection}, publisher={Springer}, year=2001}\n@misc{arx, author={Ann Arx}, title={A Preprint}, eprint={2401.00001}, archivePrefix={arXiv}, year={2024}, doi={10.1000/xyz}, url={https://example.org/a}}";
  const cr = items(B.bibToBbl([CR], { all: false, keys: ["part", "arx"] }));
  check("bib-crossref-and-links", cr.length === 2 && cr[1] === "{part} John Doe. \\newblock A chapter. \\newblock pages 5--9. Springer, 2001."
    && cr[0] === "{arx} Ann Arx. \\newblock A preprint, 2024.", cr);
  // (a malformed entry ends at the next "@"; a repeated key keeps the first, as BibTeX does; @string's seen by the files after)
  const bad = B.parseBib("@article{x, title = {Unclosed\n@article{y, title={Y}}\n@article{y, title={Second}}\n@string{s={Shared}}");
  const two = B.parseBib("@misc{z, title = s}", bad);
  check("bib-recover-first-wins", two.entries.get("y")?.fields.get("title") === "Y" && two.entries.get("z")?.fields.get("title") === "Shared", [...two.entries.keys()]);
  // (#5734: BibTeX stops once it has read a .bib's last line, so nothing after the command that ends there is read; the
  //  keys each .bib gives as BibTeX 0.99d (TeX Live) lists them with plain and \nocite{*}. A "\r" ends a line as "\n" does,
  //  and a line end that is the last character starts no line; an empty line after, or a "\r\n", is a line of its own)
  const ln = (t) => [...B.parseBib(t).entries.keys()].sort().join(), S = '@misc{y,title="T"} @misc{x,title="U"}', W = '@misc{w,title="W"}\n';
  const LAST = [['@string{label="Prefix"} @misc{x,title=label}\n', ""], ['@string{label="Prefix"}\n@misc{x,title=label}\n', "x"],
    [S + "\n", "y"], [S, "y"], [S + "\r", "y"], [S + "\n\n", "x,y"], [S + "\r\n", "x,y"], [S + "\n  \n", "x,y"], [S + "\n@misc{z,title=\"V\"}\n", "x,y,z"],
    [W + S + "\n", "w,y"], ['@misc{w,\ntitle="W"} ' + S + "\n", "w"], ['@misc{y,title="T"} @misc{x,\ntitle="U"}\n', "x,y"], ['@misc{y,title="T"}\r@misc{x,title="U"}\n', "x,y"],
    ['@misc(y,title="T") @misc(x,title="U")\n', "y"], ['@string(s="S") @misc(x,title=s)\n', ""], ['@preamble{"p"} @misc{x,title="U"}\n', ""],
    ['@comment{c} @misc{x,title="U"}\n', ""], ['@comment @misc{x,title="U"}\n', ""], [W + '@misc x @misc{y,title="T"}\n', "w"], [W + '@misc{w,title="dup"} @misc{y,title="T"}\n', "w"],
    ['@misc{y, title="T" junk} @misc{x,title="U"}\n', "y"], ['@misc{y,title="T" @misc{x,title="U"}\n', "y"], ["", ""], ["\n", ""],
    // (a command that goes wrong on the last line, though it began on the line before: BibTeX stops there too; only an
    //  unclosed value's recovery, sagebrush's own, ends its entry on the line before)
    ['@string{\n=} @misc{x,title="X"}\n', ""], ['@string{\n=} @misc{x,title="X"}\n\n', "x"], ['@string{s\n"x"} @misc{y,title="T"}\n', ""], ["@misc\nx " + S + "\n", ""],
    ['@misc{v,title="V"\n @misc{y,title="T"}\n', "v"], ['@misc{v,\n,} @misc{y,title="T"}\n', "v"], ['@misc{v,\ntitle="V" junk} @misc{y,title="T"}\n', "v"],
    ['@misc{v,title={Unclosed\n@misc{y,title="T"}\n', "v,y"], ['@misc{v,title="Unclosed\n@misc{y,title="T"}\n', "v,y"]];
  const lastOff = LAST.filter(([t, want]) => ln(t) !== want).map(([t, want]) => [t, want, ln(t)]);
  const twoFiles = B.bibToBbl([S, '@misc{z,title="V"} @misc{v,title="W"}\n'], { all: true, keys: [], allAt: 0 });
  check("bib-last-line", lastOff.length === 0 && JSON.stringify([...twoFiles.matchAll(/\\bibitem\{(\w+)\}/g)].map((m) => m[1])) === '["y","z"]'
    && !/\\bibitem/.test(B.bibToBbl(['@string{label="Prefix"} @misc{x,title=label}'], { all: true, keys: [], allAt: 0 })), { lastOff, twoFiles });
  // (the same through the host's reading of the file's bytes (admitInput), whose text has LF line ends only: a .bib whose
  //  bytes end with CRLF has an empty line after its last CR, as BibTeX reads it, so its last entries are read and cited)
  const crlfBbl = (bytes) => engineInputs("/ex/paper.tex", new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", admitInput(new TextEncoder().encode(bytes), 0, 0)]]), false,
    "\\cite{x}\\nocite{*}\\bibliography{refs}", B.bblFor).bbl ?? "";
  const crlfKeys = (bytes) => [...crlfBbl(bytes).matchAll(/\\bibitem\{(\w+)\}/g)].map((m) => m[1]).join();
  const CRLF = [[S + "\r\n", "y,x"], [S + "\n", "y"], [S, "y"], [W.replace("\n", "\r\n") + S + "\r\n", "y,x,w"], [W + S + "\r\n", "y,x,w"], [W.replace("\n", "\r\n") + S, "y,w"]];
  const crlfOff = CRLF.filter(([t, want]) => crlfKeys(t) !== want).map(([t, want]) => [t, want, crlfKeys(t)]);
  check("bib-last-line-crlf-file", crlfOff.length === 0 && admitInput(new TextEncoder().encode(S + "\r\n"), 0, 0).crlfEnd === true && admitInput(new TextEncoder().encode(S + "\n"), 0, 0).crlfEnd === false, crlfOff);
  // (a worker from before #5734, still open when the new .bib chunk is fetched after a deploy, gives bblFor each .bib's
  //  text alone: still read)
  const oldRead = B.bblFor(["\\cite{x}\\bibliography{refs}"], (nm) => nm === "refs.bib" ? '@misc{x,title="X"}\n' : undefined);
  check("bib-bblfor-text-read", oldRead !== null && /\\bibitem\{x\}\s*X\./.test(oldRead.bbl), oldRead);
  // (#5735: a field given twice in an entry, whatever its case, keeps its first value, as BibTeX does ("I'm ignoring x's
  //  extra "title" field"), and the fields after the repeat are still read; an @string given twice is the later one)
  const dup = B.parseBib('@string{s = "One"}\n@string{s = "Two"}\n@article{x,author={Jane Doe},title={First},Title={Second},journal=s,year={2020},year=1999,note={N}}\n');
  const df = dup.entries.get("x")?.fields;
  check("bib-repeated-field-first-wins", df?.get("title") === "First" && df?.get("year") === "2020" && df?.get("journal") === "Two" && df?.get("note") === "N", df && [...df]);
  const dupBbl = B.bibToBbl(["@article{x,author={Jane Doe},title={First},title={Second},journal={Journal},year={2020}}\n"], { all: false, keys: ["x"] });
  check("bib-repeated-field-bbl", /\\newblock First\./.test(dupBbl) && !/Second/.test(dupBbl), dupBbl);
  // (a key with parentheses, "#", "=" or a quote in it; a quoted value with a line starting "@"; the @preambles, joined, before
  //  the list: BibTeX 0.99d's .bbl for each, its lines as they are)
  {
    const all = (t) => B.bibToBbl([t], { all: true, keys: [], allAt: 0 }).replace(/\s+/g, " ").trim(), list = (n, t) => "\\begin{thebibliography}{" + n + "} " + t + " \\end{thebibliography}";
    for (const [name, bib, want] of [
      ["key-with-parentheses", '@misc{key(v2),title="X", author="A B"}\n@misc{k2,title="Y"}\n', list(1, "\\bibitem{k2} Y. \\bibitem{key(v2)} A~B. \\newblock X.")],
      ["key-in-a-parenthesized-entry", '@misc(p1,title="Paren")\n@misc(p(2),title="Paren2")\n', list(1, "\\bibitem{p1} Paren. \\bibitem{p(2)} Paren2.")],
      ["key-with-other-signs", '@misc{key#1,title="H"}\n@misc{a=b,title="E"}\n@misc{a"b,title="Q"}\n', list(1, "\\bibitem{a=b} E. \\bibitem{key#1} H. \\bibitem{a\"b} Q.")],
      ["quoted-line-starting-at", '@misc{k1,title="First line\n@example second line", note="N"}\n@misc{k2,title="Y"}\n', list(1, "\\bibitem{k1} First line @example second line. \\newblock N. \\bibitem{k2} Y.")],
      ["quoted-line-starting-at-to-the-end", '@misc{y,title="Contact\n@example"}\n@misc{x,title="X"}\n', list(1, "\\bibitem{y} Contact @example. \\bibitem{x} X.")],
      ["preambles", '@preamble{"\\newcommand{\\noop}[1]{}" # " and more"}\n@string{s="Str"}\n@PREAMBLE(s # "tail")\n@misc{k2,title="\\noop{z}Y"}\n@preamble{"late"}\n', "\\newcommand{\\noop}[1]{} and moreStrtaillate " + list(1, "\\bibitem{k2} \\noop{z}y.")],
    ]) { const got = all(bib); check("bib-" + name, got === want, got); }
    // (the lines too, as BibTeX's .bbl has them: over 79 characters, broken at a space, so a "%" in a @preamble ends with its
    //  line. A quoted value's line may end in "x=", be of any length, and an unclosed one ends at the "}" of its entry)
    const raw = (t) => B.bibToBbl([t], { all: true, keys: [], allAt: 0 }), good = "\\begin{thebibliography}{1}\n\n\\bibitem{g}\nGood.\n\n\\end{thebibliography}\n", x55 = "x".repeat(55);
    for (const [name, bib, want] of [
      ["preamble-wrapped", '@preamble{"\\newcommand{\\xyz}{%' + x55 + ' Hello}"}\n@misc{g,title="Good"}\n', "\\newcommand{\\xyz}{%" + x55 + "\n  Hello}\n" + good],
      ["preamble-of-79-characters", '@preamble{"' + "ab ".repeat(26) + 'c"}\n@misc{g,title="Good"}\n', "ab ".repeat(26) + "c\n" + good],
      ["preamble-of-80-characters", '@preamble{"' + "ab ".repeat(26) + 'cd"}\n@misc{g,title="Good"}\n', "ab ".repeat(25) + "ab\n  cd\n" + good],
      ["preamble-of-79-bytes", '@preamble{"' + "\u00e9".repeat(38) + ' ab"}\n@misc{g,title="Good"}\n', "\u00e9".repeat(38) + " ab\n" + good],
      ["preamble-of-80-bytes", '@preamble{"' + "\u00e9".repeat(38) + ' abc"}\n@misc{g,title="Good"}\n', "\u00e9".repeat(38) + "\n  abc\n" + good],
      ["preamble-ending-where-it-breaks", '@preamble{"' + "123456789 ".repeat(8) + '"}\n@misc{g,title="Good"}\n', "123456789 ".repeat(8).trim() + "\n" + good],
      ["preamble-two-spaces-after-a-long-word", '@preamble{"' + "z".repeat(80) + ' "}\n@preamble{" abc"}\n@misc{g,title="Good"}\n', "z".repeat(80) + "\n  abc\n" + good],
      ["key-with-one-parenthesis-far-from-its-comma", '@misc(p)' + " ".repeat(300) + ',title="Paren")\n', "\\begin{thebibliography}{1}\n\n\\bibitem{p)}\nParen.\n\n\\end{thebibliography}\n"],
      ["quoted-line-ending-in-equals", '@misc{a,title="Contact\n@example x=",note="Keep"}\n', "\\begin{thebibliography}{1}\n\n\\bibitem{a}\nContact @example x=.\n\\newblock Keep.\n\n\\end{thebibliography}\n"],
      ["key-ends-in-a-parenthesis", '@misc(p(2) )\n', "\\begin{thebibliography}{1}\n\n\\bibitem{p(2)}\n\n\n\\end{thebibliography}\n"],
      ["key-far-from-its-comma", '@misc(p(2)' + " ".repeat(300) + ',title="Paren")\n', "\\begin{thebibliography}{1}\n\n\\bibitem{p(2)}\nParen.\n\n\\end{thebibliography}\n"],
      ["key-with-a-no-break-space", '@misc{foo\u00a0bar,title="X"}\n', "\\begin{thebibliography}{1}\n\n\\bibitem{foo\u00a0bar}\nX.\n\n\\end{thebibliography}\n"],
    ]) { const got = raw(bib); check("bib-" + name, got === want, got); }
    const fields = (t, k) => Object.fromEntries(B.parseBib(t).entries.get(k)?.fields ?? []);
    const long = "x ".repeat(5100), lf = fields('@misc{a,note="See\n@example ' + long + 'end",title="Title"}\n', "a");
    check("bib-quoted-line-long", lf.title === "Title" && lf.note === "See @example " + long + "end", [lf.title, lf.note?.length]);
    const ub = '@misc{a,title="Open}\n@misc{b,title=jan # ", 2025"}\n';
    check("bib-unclosed-quote-ends-at-its-brace", fields(ub, "a").title === "Open" && fields(ub, "b").title === "January, 2025", [fields(ub, "a"), fields(ub, "b")]);
    // (a "}" too many takes neither the entries after it nor, unlike BibTeX, the fields after its value)
    const ks = (t) => [...B.parseBib(t).entries.keys()].join(), eb = fields('@misc{a,title="A {B}} C",author={X Y},year=1999}\n@misc{d,title={Dee}}\n', "a");
    check("bib-unclosed-quote-then-a-brace", ks('@misc{a,title="A {B",year=1999}\n@misc{b,title={Bee}}\n@misc{c,title={Cee}}\n}\n@misc{d,title={Dee}}\n') === "a,b,c,d" && ks('@misc{a,title="A {B",year=1999}\n@misc{b,title={Bee}}}\n@misc{d,title={Dee}}\n') === "a,b,d", ks('@misc{a,title="A {B",year=1999}\n@misc{b,title={Bee}}}\n@misc{d,title={Dee}}\n'));
    const sg = ['@misc{a,title="Un}\n@misc(d,title="# Dee")\n', '@misc{a,title="A {B",year=1999}\n@misc{b,title={Bee}}}\n@misc(d,title="# Dee")\n'].map(ks);
    check("bib-unclosed-quote-then-a-sign-in-parentheses", sg.join(" ") === "a,d a,b,d", sg);
    check("bib-quoted-with-a-brace-too-many", eb.title === "A {B}} C" && eb.author === "X Y" && eb.year === "1999", eb);
    // (of the @preambles, only one whose group stays open is left out: here a comment has the "}", on a line of its own or not)
    check("bib-preamble-open-by-a-comment", raw('@preamble{"\\newcommand{\\xyz}{%\nHello}"}\n@misc{g,title="Good"}\n') === good && raw('@preamble{"\\def\\a{A}"}\n@preamble{"\\newcommand{\\xyz}{%\nHello}"}\n@misc{g,title="Good"}\n') === "\\def\\a{A}\n" + good, raw('@preamble{"\\def\\a{A}"}\n@preamble{"\\newcommand{\\xyz}{%\nHello}"}\n@misc{g,title="Good"}\n'));
    { const got = raw('@preamble{"\\newcommand{\\xyz}{%' + x55 + ' Hello}"}\n@preamble{"\\newcommand{\\abc}{%\nHello}"}\n@misc{g,title="Good"}\n'); check("bib-preamble-wrapped-kept", got === "\\newcommand{\\xyz}{%" + x55 + "\n  Hello}\n" + good, got); }
    // (and those which only together close a group are kept, as TeX reads them)
    { const got = raw('@preamble{"\\def\\a{{\\}}"}\n@preamble{"\\{}"}\n@misc{g,title="Good"}\n'); check("bib-preambles-close-together", got === "\\def\\a{{\\}}\\{}\n" + good, got); }
    // (a file of values never closed: each looked through once, not to the file's end each time)
    const t1 = performance.now(); for (const u of ['@misc{k,title="Un\n', '@misc(k,title="\n@x {"} ', '@misc{k,title="\n@x {', '@misc(k,title="a\n@x b "c ', '@preamble{"{%\n"}\n', "@a{"]) raw(u.repeat(40000));
    check("bib-unclosed-values-quick", performance.now() - t1 < 4000, Math.round(performance.now() - t1));
    // (never closed, the entries after it still read, unlike BibTeX, which stops there; many of them in a moment)
    const un = B.parseBib('@misc{k1,title="Unclosed\n@misc{k2,title="Y"}\n@misc{k3,title="W"}\n@misc{k4,title="Open\n@misc(k5,title="V")\n'), t0 = performance.now(), many = B.parseBib('@misc{k,title="{Unclosed\n'.repeat(100000) + '@misc{z,title="Z"}\n@misc{end,title={E}}\n');
    check("bib-quoted-never-closed", [...un.entries.keys()].join() === "k1,k2,k3,k4,k5" && un.entries.get("k5").fields.get("title") === "V" && un.entries.get("k1").fields.get("title") === "Unclosed" && un.entries.get("k2").fields.get("title") === "Y" && many.entries.has("end") && performance.now() - t0 < 2000, [[...un.entries.keys()], Math.round(performance.now() - t0)]);
    // (unlike BibTeX, whose .bbl LaTeX stops at: an entry without a key, or a @preamble with a group left open, takes nothing
    //  after it; a next entry's value starting with a sign isn't the open quote's end; "@misc(k)" is k)
    const shown = (t) => new Engine().update("\\documentclass{article}\n\\begin{document}\nA.\n\n" + B.bibToBbl([t], { all: true, keys: [], allAt: 0 }) + "\n\\end{document}\n", { cold: true }).chunks.join("");
    const G = '@misc{g,title="Good"}\n@misc{h,title="Fine"}\n';
    for (const [name, t] of [["no-key", '@article{author={A B}, title={T}, year={2001}}\n' + G], ["no-key-next-line", '@article{\n author={A B}, title={T}}\n' + G], ["key-in-braces", '@misc{{a},title="A"}\n' + G], ["open-preamble", '@preamble("\\newcommand{\\x}[1]{#1")\n' + G], ["open-quote-then-a-sign", '@misc{a,title="Un}\n@misc{g,title="# Good"}\n@misc{h,title="Fine"}\n'], ["open-quote-then-quoted-comment", '@misc{a,title="Un}\n@misc{g,title={Good}} a comment "quoted" here\n@misc{h,title="Fine"}\n']]) { const h = shown(t); check("bib-goes-on-after-" + name, /Good/i.test(h) && /Fine/.test(h) && !(name.startsWith("open-quote") && B.parseBib(t).entries.size !== 3), h.slice(0, 300)); }
    // (lines are measured in bytes: the accents in this comment move the break before "Revue", so TeX reads the whole name)
    const revue = raw('@preamble{"\\def\\revue{% nom de la revue pour les r\u00e9f\u00e9rences r\u00e9dig\u00e9es en fran\u00e7ais\n  Revue des sciences}"}\n@article{a,author="A. Martin",title="Test",journal="\\revue",year=2025}\n');
    check("bib-preamble-wrapped-by-bytes", revue.startsWith("\\def\\revue{% nom de la revue pour les r\u00e9f\u00e9rences r\u00e9dig\u00e9es en fran\u00e7ais\n  Revue des sciences}\n\\begin{thebibliography}")
      && /Revue des sciences, 2025\./.test(new Engine().update("\\documentclass{article}\n\\begin{document}\nA.\n\n" + revue + "\n\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]*>/g, "")), revue);
    check("bib-parenthesized-key-alone", [...B.parseBib("@misc(k)\n@misc( j , title={J})\n").entries.keys()].join() === "k,j", [...B.parseBib("@misc(k)\n@misc( j , title={J})\n").entries.keys()]);
    // (the preamble's macro is the list's: nothing said of it, nothing shown)
    const doc = new Engine().update("\\documentclass{article}\n\\begin{document}\nA \\cite{k}.\n\n" + B.bibToBbl(['@preamble{"\\newcommand{\\noop}[1]{}"}\n@misc{k,title={{\\noop{1973}Title}}}\n'], { all: false, keys: ["k"] }) + "\n\\end{document}\n", { cold: true });
    check("bib-preamble-macro-runs", !doc.problems.length && /Title\./.test(doc.chunks.join("")) && !/noop|1973/.test(doc.chunks.join("")), doc.problems.map((p) => p.name));
  }
  // (#10123 review: only A-Z is folded, as BibTeX does; a field named with the Kelvin sign K (U+212A) is another field,
  //  before or after booktitle, so booktitle's value is used: "In {\em Proceedings}")
  const kelvin = B.bibToBbl(["@inproceedings{x,author={Jane Doe},title={Title},boo\u212Atitle={Extra},booktitle={Proceedings},year=2020}\n"
    + "@inproceedings{y,author={Jane Roe},title={Title},booktitle={Proceedings},boo\u212Atitle={Extra},year=2021}\n"], { all: false, keys: ["x", "y"] });
  check("bib-field-name-ascii-fold", (kelvin.match(/In \{\\em Proceedings\}/g) ?? []).length === 2 && !/Extra/.test(kelvin), kelvin);
  // (names, as BibTeX splits them)
  const np = (n) => { const p = B.nameParts(n); return [p.first, p.von, p.last, p.jr].join("|"); };
  check("bib-names", np("Charles Louis Xavier Joseph de la Vall{\\'e}e Poussin") === "Charles Louis Xavier Joseph|de la|Vall{\\'e}e Poussin|"
    && np("van Beethoven, Ludwig") === "Ludwig|van|Beethoven|" && np("Doe, Jr., John") === "John||Doe|Jr." && np("{World Health Organization}") === "||{World Health Organization}|"
    && np("Ludwig {van} Beethoven") === "Ludwig {van}||Beethoven|", [np("Charles Louis Xavier Joseph de la Vall{\\'e}e Poussin"), np("Ludwig {van} Beethoven")]);
  // (a title's case: braces, math and control sequences kept, the first letter and one after ": " as written)
  check("bib-title-case", B.titleCase("On the {Theory} of Games: The {Zero-Sum} Case with $X^2$ and \\LaTeX") === "On the {Theory} of games: The {Zero-Sum} case with $X^2$ and \\LaTeX", B.titleCase("On the {Theory} of Games: The {Zero-Sum} Case with $X^2$ and \\LaTeX"));
  check("bib-names-and-cites", JSON.stringify(B.bibNames(["\\bibliography{a, b.bib}\n% \\bibliography{c}\n\\bibliography{a}"])) === JSON.stringify(["a.bib", "b.bib"])
    && B.citedKeys(["\\nocite{*}"]).all === true && B.citedKeys(["\\%\\cite{k} 100\\% % \\cite{no}"]).keys.join() === "k" && B.citedKeys(["\\citestyle{aa}\\cite{b}"]).keys.join() === "b", null);
  // ---- in the engine: the numbers, the list, "?" for a key with no entry; the host asked for refs.bib
  const DOC = "\\documentclass{article}\n\\begin{document}\nA \\cite{knuth84,lamport94}. B \\cite{vonneumann}. C \\cite{nosuch}.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n";
  const run = (known, main = DOC) => { const ei = engineInputs("/ex/paper.tex", known, false, main, B.bblFor); return new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: 1 } }); };
  const plain = (h) => h.replace(/<span class="katex-mathml">[\s\S]*?<\/span>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const r = run(new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: FIX }]])), h = r.chunks.join(""), t = plain(h);
  check("bib-engine", /A \[1, 2\]\. B \[3\]\. C \[\?\]\./.test(t) && /\[1\] Donald E\. Knuth\. Literate programming\. The Computer Journal, 27\(2\):97–111, May 1984\./.test(t)
    && /\[3\] John von Neumann, Oskar Morgenstern, et al\./.test(t) && !/BibTeX is not run/.test(t) && /<span class="missing" title="nosuch">\?<\/span>/.test(h), t.slice(0, 600));
  // (a .bib read but none of the cited keys in it: "?" all the same, as LaTeX shows, never the key)
  const mo = run(new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: FIX }]]), DOC.replace(/A \\cite[\s\S]*?C \\cite\{nosuch\}\./, "Only \\cite{missing}."));
  check("bib-only-missing", /Only \[\?\]\./.test(plain(mo.chunks.join(""))) && !/\[missing\]/.test(plain(mo.chunks.join(""))), plain(mo.chunks.join("")).slice(0, 200));
  check("bib-asked", r.inputRefs.includes("paper.bbl") && r.inputRefs.includes("refs.bib") && JSON.stringify(engineInputs("/ex/paper.tex", new Map()).wanted(["refs.bib"])) === JSON.stringify(["/ex/refs.bib"]), r.inputRefs);
  // (a .bbl beside it wins: BibTeX's own; before the host knows whether there is one, or before refs.bib is read, or with
  //  no text given, nothing is made: the placeholder, keys in brackets, as before)
  const BBL = "\\begin{thebibliography}{1}\n\\bibitem{knuth84} FROM_BBL.\n\\end{thebibliography}\n";
  const wb = plain(run(new Map([["/ex/paper.bbl", { text: BBL }], ["/ex/refs.bib", { text: FIX }]])).chunks.join(""));
  const none = [new Map([["/ex/refs.bib", { text: FIX }]]), new Map([["/ex/paper.bbl", { absent: true }]]), new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { absent: true }]])]
    .map((k) => run(k).chunks.join(""));
  const noMain = engineInputs("/ex/paper.tex", new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: FIX }]]));
  check("bib-bbl-wins-and-waits", /FROM_BBL/.test(wb) && !/Literate/.test(wb) && none.every((x) => /BibTeX is not run/.test(x) && /class="missing">knuth84</.test(x)) && !noMain.files.has("/ex/paper.bbl"), { wb: wb.slice(0, 200) });
  // (the \bibliography and the \cite's in an \input file count too)
  const MAIN = "\\documentclass{article}\n\\begin{document}\n\\input{body}\n\\end{document}\n";
  const ib = plain(run(new Map([["/ex/body.tex", { text: "See \\cite{tr}.\n\\bibliography{refs}\n" }], ["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: FIX }]]), MAIN).chunks.join(""));
  check("bib-from-input", /See \[1\]\./.test(ib) && /\[1\] Bob Writer\. A report\. Technical Report 42, MIT, 1999\./.test(ib), ib.slice(0, 300));
  // (a .bbl as BibTeX writes it, two entries of one author and year: by number the letters go, \natexlab's, from \citeyear
  //  and from the entries too, whatever the .bbl's \providecommand or the document says; apalike writes them as text, and
  //  they stay; by author and year they are there. Each as pdflatex sets it)
  {
    const NB = "\\begin{thebibliography}{3}\n\\providecommand{\\natexlab}[1]{#1}\n\\providecommand{\\url}[1]{\\texttt{#1}}\n\\expandafter\\ifx\\csname urlstyle\\endcsname\\relax\n  \\providecommand{\\doi}[1]{doi: #1}\\else\n  \\providecommand{\\doi}{doi: \\begingroup \\urlstyle{rm}\\Url}\\fi\n\n\\bibitem[Fox(2002)]{c}\nA~Fox.\n\\newblock Study, 2002.\n\n\\bibitem[Young(2020{\\natexlab{a}})]{a}\nA~Young.\n\\newblock Alpha, 2020{\\natexlab{a}}.\n\n\\bibitem[Young(2020{\\natexlab{b}})]{b}\nA~Young.\n\\newblock Beta, 2020{\\natexlab{b}}.\n\n\\end{thebibliography}\n", AB = "\\begin{thebibliography}{}\n\n\\bibitem[Fox, 2002]{c}\nFox, A. (2002).\n\\newblock Study.\n\n\\bibitem[Young, 2020a]{a}\nYoung, A. (2020a).\n\\newblock Alpha.\n\n\\bibitem[Young, 2020b]{b}\nYoung, A. (2020b).\n\\newblock Beta.\n\n\\end{thebibliography}\n", T = "\\citep{a,b}, \\citet{c}, \\citeyear{b}, \\citeyearpar{a}";
    const show = (pre, bbl) => new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\nQQ " + T + " QE\n" + bbl + "\\end{document}\n", { cold: true }).chunks.join(" ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const got = [show("\\usepackage[numbers]{natbib}", NB), show("\\usepackage[super]{natbib}", NB), show("\\usepackage[numbers]{natbib}\\newcommand{\\natexlab}[1]{(#1)}", NB), show("\\usepackage[numbers]{natbib}", AB), show("\\usepackage{natbib}\\bibliographystyle{plainnat}", NB)];
    const list = " QE References [1] A Fox. Study, 2002.[2] A Young. Alpha, 2020.[3] A Young. Beta, 2020.", num = "QQ [2, 3], Fox [1], 2020, [2020]" + list;
    const want = [num, "QQ 2;3, Fox1, 2020, 2020" + list, num, "QQ [2, 3], Fox [1], 2020b, [2020a] QE References [1] Fox, A. (2002). Study.[2] Young, A. (2020a). Alpha.[3] Young, A. (2020b). Beta.", "QQ [Young, 2020a,b], Fox [2002], 2020b, [2020a] QE References A Fox. Study, 2002.A Young. Alpha, 2020a.A Young. Beta, 2020b."];
    check("natbib-letters-by-number", JSON.stringify(got) === JSON.stringify(want), got);
    // (natbib defines \natexlab at \begin{document}, over the document's own, and there only; everywhere by number it drops
    //  its letter, in the text, a note, a formula, by another name; kept, and the list without numbers, where \setcitestyle or
    //  its like asks for authors and years; undefined without natbib, and said)
    const M = "\\usepackage[numbers]{natbib}", N = "\\usepackage{natbib}", BL = "\\begin{thebibliography}{2}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Doe(2001{\\natexlab{a}})]{a} J, 2001{\\natexlab{a}}.\n\\end{thebibliography}\n", bad = [];
    const Y = "\\citeyear{a}; 2001{\\natexlab{a}}; \\citep[2002{\\natexlab{b}}]{a}", by = "2001; 2001; [1, 2002] / [1] J, 2001.", ay = "2001a; 2001a; (Doe, 2001a, 2002b) / J, 2001a.";
    for (const [pre, body, want] of [[M, Y, by], [N, Y, ay], [M + "\\def\\natexlab#1{#1}", Y, by], [N + "\\newcommand{\\natexlab}[1]{(#1)}", Y, ay],
      [M + "\\AtBeginDocument{\\def\\natexlab#1{(#1)}}", Y, "2001(a); 2001(a); [1, 2002(b)] / [1] J, 2001(a)."],
      [M + "\\edef\\store{\\ifdefined\\natexlab YES\\else NO\\fi}", "\\store, \\ifdefined\\natexlab YES\\fi", "NO, YES/ [1] J, 2001."],
      [M + "\\newcommand{\\natexlab}[1]{(#1)}\\edef\\saved{2001\\natexlab{a}}", "\\saved", "2001(a)/ [1] J, 2001."],
      ["\\newcommand{\\natexlab}[1]{(#1)}", "2001\\natexlab{a}", "2001(a) / [Doe(2001(a))] J, 2001(a)."],
      [M, "\\let\\sv\\natexlab 2001\\sv{a}; 2001\\natexlab ab", "2001; 2001b / [1] J, 2001."],
      ...["\\setcitestyle{authoryear}", "\\citestyle{plainnat}", "\\bibpunct{(}{)}{;}{a}{,}{,}"].map((c) => [M + c, "\\citeyear{a}", "2001a / J, 2001a."])]) {
      const got = new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + " /\n" + BL + "\\end{document}\n", { cold: true }).chunks.join(" ").replace(/<h2.*?<\/h2>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
      if (got !== want) bad.push([pre, got, want]);
    }
    check("natbib-letters-where-natbib-defines-them", bad.length === 0, bad);
    // (two papers of one author and year, cited in either order, told apart however the document asks for numbers)
    {
      const TWO = "\\begin{thebibliography}{2}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Doe(2001{\\natexlab{a}})]{a} Jane Doe. Alpha, 2001{\\natexlab{a}}.\n\\bibitem[Doe(2001{\\natexlab{b}})]{b} Jane Doe. Beta, 2001{\\natexlab{b}}.\n\\end{thebibliography}\n", bad = [];
      const see = (pre, x, y, cls = "{article}") => new Engine().update("\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\nQQ A \\citep{" + x + "}, \\citet{" + x + "} differs from B \\citep{" + y + "}, \\citet{" + y + "}. /\n" + TWO + "\\end{document}\n", { cold: true }).chunks.join(" ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").replace(/^.*?QQ | \/.*$/g, "");
      const num = ["A [1], Doe [1] differs from B [2], Doe [2].", "A [2], Doe [2] differs from B [1], Doe [1]."], ay = ["A (Doe, 2001a), Doe (2001a) differs from B (Doe, 2001b), Doe (2001b).", "A (Doe, 2001b), Doe (2001b) differs from B (Doe, 2001a), Doe (2001a)."];
      const round = (o, c) => (x) => x.replace(/\[/g, o).replace(/\]/g, c), up = (x) => x.replace(/Doe \[/g, "Doe[").replace(/\[(\d)\]/g, "($1)");
      for (const [pre, want] of [[M, num], [M + "\\setcitestyle{square}", num], [N, ay], ...["\\setcitestyle{numbers,square}", "\\bibpunct{[}{]}{,}{n}{}{;}", "\\citestyle{plain}"].map((c) => [N + c, num]), [N + "\\setcitestyle{super}", num.map(up)], [N + "\\AtBeginDocument{\\setcitestyle{numbers}}", num.map(round("(", ")"))]]) {
        const got = [see(pre, "a", "b"), see(pre, "b", "a")]; if (JSON.stringify(got) !== JSON.stringify(want)) bad.push([pre, got]);
      }
      // (and by a class's own numbers, or where its citations show the label as it is)
      for (const cls of ["{revtex4-2}", "[aip]{revtex4-1}", "{acmart}", "{achemso}"]) { const got = [see("", "a", "b", cls), see("", "b", "a", cls)]; if (got[0] === got[1] || /2001a.*2001b/.test(got[0]) !== (cls === "{achemso}")) bad.push([cls, got]); }
      check("natbib-letters-tell-two-papers-apart", bad.length === 0, bad);
    }
    // (a macro, as natbib's: its argument read before it is expanded, and dropped without running; gone in an \edef and a
    //  note. Defined again at each setting in the document, for its group. Each as pdflatex sets it)
    {
      const P = M + "\\def\\natexlab#1{}", bad = [], one = (cls, pre, body) => new Engine().update("\\documentclass" + cls + "\n" + pre + "\n\\begin{document}\nQQ " + body + " /\n\\begin{thebibliography}{1}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Doe(2001)]{a} J.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join(" ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").replace(/^.*?QQ | \/.*$/g, "");
      const macro = [["\\def\\suffix{}2001\\natexlab\\suffix{ ed 2}.", "2001 ed 2.", "2001 ed 2."], ["\\def\\suffix{ab}2001\\natexlab\\suffix.", "2001.", "2001ab."],
        ["2001\\natexlab{\\gdef\\flag{A}}. \\ifdefined\\flag YES\\else NO\\fi{}", "2001. NO", "2001. YES"], ["\\edef\\saved{2001\\natexlab{a}}\\def\\natexlab#1{(#1)}\\saved.", "2001.", "2001a."],
        ["\\citep[2001\\natexlab a]{a}. \\citep[2001\\natexlab{{b}}]{a}", "[1, 2001]. [1, 2001]", "(Doe, 2001, 2001a). (Doe, 2001, 2001b)"], ["\\let\\sv\\natexlab\\citep[2001\\sv{a}]{a}", "[1, 2001]", "(Doe, 2001, 2001a)"],
        ["\\citep[\\natexlab{a}]{a}. \\citet[\\natexlab{b}]{a}", "[1]. Doe [1]", "(Doe, 2001, a). Doe (2001, b)"]];
      for (const [body, num, ay] of macro) for (const [pre, want] of [[P, num], [M, num], [N, ay]]) { const got = one("{article}", pre, body); if (got !== want) bad.push([pre, body, got, want]); }
      const Z = "2001\\natexlab{z}", K = "2001z", X = "2001", bp = (m) => "\\bibpunct{(}{)}{;}{" + m + "}{,}{,}", set = (o) => "\\setcitestyle{" + o + "}", sty = (o) => "\\citestyle{" + o + "}";
      const mode = [[M + set("square"), X], [N + set("square"), K], [N + set("numbers"), X], [N + set("super"), X], [M + set("authoryear"), K], [M + set("numbers,authoryear"), K], [M + set("authoryear,numbers"), X], [M + set("authoryear, numbers"), K],
        [N + bp("n"), X], [N + bp("s"), X], [M + bp("a"), K], [N + sty("plain"), X], [M + sty("plainnat"), K], [M + sty("nosuch"), X], [M + sty("acmauthoryear"), X], [M + set("authoryear") + set("super"), X], [M + bp("a") + bp("s"), X], [M + sty("plainnat") + sty("plain"), X], [N + sty("nosuch"), K], [M + "{" + set("authoryear") + "}", X], [M + "{" + bp("a") + "}", K], [N + "{" + sty("plain") + "}", X],
        [N + "\\AtBeginDocument{" + set("numbers") + "}", X], ["\\usepackage[numbers,authoryear]{natbib}", K], ["\\usepackage[super]{natbib}", X], [N, X, "[numbers]{article}"], [M, K, "[authoryear]{article}"], [M + "\\usepackage[authoryear]{natbib}", X], [M + "\\newcommand{\\md}{authoryear}" + set("\\md"), K],
        ["", X, "{elsarticle}"], ["", K, "[authoryear]{elsarticle}"], ["\\biboptions{authoryear}", K, "{elsarticle}"], ["\\biboptions{sort}", X, "{elsarticle}"], [sty("acmauthoryear"), X, "{elsarticle}"], [set("numbers") + "\\biboptions{authoryear}", X, "{elsarticle}"], [set("numbers"), X, "[authoryear]{elsarticle}"],
        ["", X, "{revtex4-2}"], ["", K, "[rmp]{revtex4-2}"], ["", K, "[aip,author-year]{revtex4-2}"], ["", K, "[sor,author-year]{revtex4-2}"], ["", X, "[sor,author-year]{revtex4-1}"], ["", X, "[aps,author-year]{revtex4-2}"], ["", X, "[aip,author-year,numerical]{revtex4-2}"], ["", K, "[aip,numerical,author-year]{revtex4-1}"], ["", X, "[prb,rmp]{revtex4-1}"], ["", K, "[prb,rmp]{revtex4}"], ["", K, "{achemso}"], ["", X, "{acmart}"], [sty("acmauthoryear"), K, "{acmart}"], [sty("acmnumeric"), X, "{acmart}"], [sty("acmauthoryear") + sty("acmnumeric"), X, "{acmart}"], [N + sty("acmnumeric"), K], ["", X, "[aip]{revtex4-2}"], [N, K, "[natbib=false]{acmart}"]];
      for (const [pre, want, cls = "{article}"] of mode) { const got = one(cls, pre, Z); if (got !== want) bad.push([cls, pre, got, want]); }
      // (in the document: from there on, for the group; over the document's own definition, except by a \citestyle natbib doesn't know)
      const own = "\\def\\natexlab#1{(#1)}", seen = [[M, set("authoryear") + Z, K], [N, "{" + set("numbers") + Z + "}" + Z, X + K], [N, Z + bp("n") + Z, K + X], [M, "\\let\\sv\\natexlab" + set("authoryear") + "2001\\sv{z}", X], [M, "{" + set("authoryear") + Z + "}" + Z, K + X], [M, set("authoryear") + Z + set("numbers") + Z, K + X], [M, own + set("square") + Z, X], [M, own + sty("nosuch") + Z, "2001(z)"]];
      for (const [pre, body, want] of seen) { const got = one("{article}", pre, body).replace(/\\(setcitestyle(authoryear|numbers|square)|citestylenosuch|bibpunct\(\);n,,)/g, ""); if (got !== want) bad.push([pre, body, got, want]); }
      check("natexlab-a-macro-as-natbib-defines-it", bad.length === 0, bad);
      // (elsarticle's \\biboptions in the document is the whole document's from LaTeX's second run on, given in a group too:
      //  two papers of a year keep their letters)
      const els = (cls, body) => new Engine().update("\\documentclass" + cls + "\n\\begin{document}\nQQ \\citep{a}. " + body + " \\citep{b}, " + Z + " /\n\\begin{thebibliography}{2}\n\\bibitem[Doe(2001\\natexlab{a})]{a} J.\n\\bibitem[Doe(2001\\natexlab{b})]{b} K.\n\\end{thebibliography}\n\\end{document}\n", { cold: true }).chunks.join(" ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").replace(/^.*?QQ | \/.*$/g, "");
      const inDoc = [["{elsarticle}", "\\biboptions{authoryear}", "(Doe, 2001a). (Doe, 2001b), 2001z"], ["{elsarticle}", "{\\biboptions{authoryear}}", "(Doe, 2001a). (Doe, 2001b), 2001z"], ["{elsarticle}", "\\biboptions{round}", "(1). (2), 2001"], ["{elsarticle}", "\\setcitestyle{numbers}\\biboptions{authoryear}", "(Doe, 2001). (2), 2001"], ["[authoryear]{elsarticle}", "\\biboptions{numbers}", "(Doe, 2001a). (Doe, 2001b), 2001z"]];
      const off = inDoc.map(([cls, body, want]) => [cls, body, els(cls, body).replace(/ (?=[,.])|(?<=\.) (?= )/g, ""), want]).filter(([, , got, want]) => got !== want);
      check("biboptions-in-the-document-as-pdflatex", off.length === 0, off);
    }
    const none = new Engine().update("\\documentclass{article}\n\\begin{document}\nYear 2001{\\natexlab{a}}.\n\\end{document}\n", { cold: true });
    check("natexlab-undefined-without-natbib", none.problems.some((p) => p.name === "natexlab"), none.problems);
    setKatex((src) => "<i>" + src.replace(/[<>&]/g, "") + "</i>");
    const mth = [M, N].map((p) => new Engine().update("\\documentclass{article}\n" + p + "\n\\begin{document}\n$2001\\mathrm{\\natexlab{a}}$\n\\end{document}\n", { cold: true }).chunks.join(""));
    check("natexlab-in-a-formula", mth.every((x) => !x.includes("natexlab")) && !/mathrm *\{a|\{ *\{a/.test(mth[0]) && /a/.test(mth[1].replace(/<[^>]*>|mathrm/g, "")), mth);
    setKatex((src) => src);
  }

  // ---- the keys the render cites, as BibTeX reads them from the .aux (inputs.ts renderInputs, the worker's way): a \cite
  // inside a macro gets its entry; a \nocite{*} inside \verb is text, not a citation (pdfLaTeX with BibTeX's plain: [1]
  // and only that entry, each)
  const { renderInputs, inputsVersion, citesWanted } = await import("./inputs.ts");
  const KNOWN = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: FIX }]]);
  // (a natbib document whose \bibliography has no .bbl: authors and years, letters in the text and the list, as pdflatex
  //  and bibtex set the same source; before, numbers whatever the style, "[3]")
  {
    const NB = "@article{x1, author={Ann Baker and Carl Dunn and Eve Fox}, title={One}, journal={J}, year=2003}\n@article{x2, author={Zed Young}, title={Two}, journal={J}, year=2005}\n@article{x3, author={Zed Young}, title={Three}, journal={J}, year=2005}\n@article{x4, author={Al Lee and Bo Kim}, title={Four}, journal={J}, year=1999}\n";
    const doc = (st, pkg = "\\usepackage[round]{natbib}") => "\\documentclass{article}\n" + pkg + "\n\\begin{document}\nA: \\citep{x1}; \\citet{x4}; \\citep{x2,x3}; \\citet[p.~5]{x3}; \\citeauthor*{x1}.\n\\bibliographystyle{" + st + "}\n\\bibliography{nb}\n\\end{document}\n";
    const go = (main) => { const known = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/nb.bib", { text: NB }]]), ei = engineInputs("/ex/paper.tex", known, false, main, B.bblFor); return new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: 1 } }).chunks.join("\n").replace(/<li\b[^>]*>/g, " # ").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " "); };
    const pn = go(doc("plainnat")), pl = go(doc("plain")), no = go(doc("plainnat", ""));
    check("bib-author-year-cited", pn.includes("A: (Baker et al., 2003); Lee and Kim (1999); (Young, 2005a,b); Young (2005b, p. 5); Baker, Dunn, and Fox.") && /# Ann Baker[^#]*# Al Lee[^#]*# Zed Young\. Two\. J, 2005a\.[^#]*# Zed Young\. Three\. J, 2005b\./.test(pn), pn.slice(0, 700));
    // (no bracket or separator option: \\bibliographystyle's, as pdflatex: plainnat's "[ ]" and ",", agu's "[ ]", aa's no comma)
    const bare = ["plainnat", "agu", "aa", "apalike"].map((st) => /A: (.*?) # /.exec(go(doc(st, "\\usepackage{natbib}")).replace(/ ?References/, ""))?.[1].slice(0, 62));
    const opt = go(doc("plainnat", "\\usepackage[semicolon]{natbib}")).includes("A: (Baker et al., 2003)");
    check("natbib-brackets-by-style", opt && JSON.stringify(bare) === JSON.stringify(["[Baker et al., 2003]; Lee and Kim [1999]; [Young, 2005a,b]; You", "[Baker et al., 2003]; Lee and Kim [1999]; [Young, 2005a, b]; You", "(Baker et al. 2003); Lee & Kim (1999); (Young 2005a,b); Young (", "(Baker et al., 2003); Lee and Kim (1999); (Young, 2005b,a); You"].map((x) => x.slice(0, 62))), bare);
    // (whole documents again, each piece as pdflatex and bibtex set it: a parent cited in its child's entry, its authors
    //  once; apalike with an entry without a year, all by number; \\setcitestyle's numbers with braces inside)
    {
      const NC = "@article{b, author={Bo Young}, title={T}, journal={J}, year=2005}\n@misc{n, author={Di Gray}, title={U}}\n@misc{w, key={WHO}, title={V}, year=2020}\n@misc{x, key={WHO}, title={X}, year=2021}\n@inproceedings{c, author={Cy Child}, title={A}, crossref={P}}\n@inbook{i, author={Ey Child}, title={M}, chapter=3, crossref={Q}}\n@book{Q, editor={Ed Quill and Em Quoin}, title={Qbook}, volume=4, booktitle={Qbook}, publisher={Pub}, year=2008}\n@article{l, author={Xi Ray}, title={L}, journal={J}, year=2010}\n@article{m, author={Xi Ray}, title={M}, journal={J}, year=2010}\n@article{g, author={Ty Noy}, title={G}, journal={J}}\n@article{h, author={Ty Noy}, title={H}, journal={J}}\n@proceedings{P, editor={Ed Itor}, title={B}, booktitle={B}, year=2007}\n";
      const gc = (opt, st, body, pre = "") => { const main = "\\documentclass{article}\n\\usepackage" + opt + "{natbib}" + pre + "\n\\begin{document}\nA: " + body + ".\n\\bibliographystyle{" + st + "}\n\\bibliography{nb}\n\\end{document}\n", known = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/nb.bib", { text: NC }]]), ei = engineInputs("/ex/paper.tex", known, false, main, B.bblFor); return new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: 1 } }).chunks.join("\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " "); };
      const CR = "\\citep{c}; \\citep{P}; \\citet{i}; \\citet{Q}", cr = ["plainnat", "elsarticle-harv", "apalike"].map((st) => gc("[round]", st, CR)), cn = gc("[numbers]", "plainnat", CR);
      check("bib-author-year-crossref-names-once", cr.every((x) => x.includes("A: (Child, 2007); (Itor, 2007); Child (2008); Quill and Quoin (2008).") && x.includes("In Itor (2007)") && x.includes("Volume 4 of Quill and Quoin (2008)")) && cn.includes("A: [1]; [3]; Child [2]; Quill and Quoin [4].") && cn.includes("In Itor [3]") && cn.includes("of Quill and Quoin [4]"), { cr, cn });
      const got = [gc("", "apalike", "\\citep{b}; \\citet{b}; \\citep{n}"), gc("", "apalike", "\\citep{w}; \\citet{x}"), gc("", "plainnat", "\\citep{b}", "\\setcitestyle{numbers,open={[},close={]}}"), gc("[numbers]", "plainnat", "\\citeyearpar{m}; \\citeyear{l}; \\citet{m}"), gc("", "apalike", "\\citep{b}; \\citet{g}; \\citep{h}; \\citeyear{h}"), ...["apalike", "elsarticle-harv"].map((st) => gc("[numbers]", st, "\\citeyearpar{m}; \\citeyear{l}; \\citet{m}")), gc("[numbers]", "apalike", "\\citet{h}")].map((x) => /A: (.*?)\. ?Ref/.exec(x)?.[1]);
      check("bib-author-year-apalike-years-and-keys", JSON.stringify(got) === JSON.stringify(["(2); Young (2); (Gray)", "(WHO, 2020); WHO (2021)", "[1]", "[2010]; 2010; Ray [2]", "(Young, 2005); Noy (a); (Noy, b); b", "[2010b]; 2010a; Ray [2]", "[2010b]; 2010a; Ray [2]", "Noy [1]"]), got);
    }
    // (REVTeX from a .bib with no .bbl and no \\bibliographystyle: the class's own, numbered as cited, rmp's and AIP's
    //  author-year by author; \\onlinecite's keys are cited ones; RMP's "????" for no year, AIP's three authors in full, a
    //  year's last four letters or digits)
    {
      const NR = "@article{z, author={Zed Young}, title={Zeta}, journal={J}, year=2005}\n@article{t, author={Ann Baker and Carl Dunn and Eve Fox}, title={Tau}, journal={J}, year={submitted 2003}}\n@misc{n, author={Di Gray}, title={Nu}}\n@misc{o, author={Al One and Bo Two and others}, title={Om}, year={2001A}}\n";
      const gr = (cls) => { const main = "\\documentclass" + cls + "\n\\begin{document}\nA: \\onlinecite{z}; \\textcite{t}; \\cite{n}; \\citet*{o}.\n\\bibliography{nr}\n\\end{document}\n", known = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/nr.bib", { text: NR }]]);
        return /A: .*?\./.exec(renderInputs((c) => engineInputs("/ex/paper.tex", known, false, main, B.bblFor, c), (ei) => new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, 1) } })).r.chunks.join("").replace(/et(&nbsp;|\u00a0)al\./g, "et al").replace(/<[^>]+>/g, ""))?.[0]; };
      const got = ["{revtex4}", "{revtex4-1}", "{revtex4-2}", "[aapm]{revtex4-2}", "[rmp]{revtex4}", "[rmp]{revtex4-1}", "[aip]{revtex4-2}", "[aip,author-year]{revtex4-2}", "[aip,author-numerical]{revtex4-1}"].map(gr);
      const want = ["A: 1; Baker et al [2]; [3]; One, Two et al [4].", "A: 1; Baker et al [2]; [3]; One, Two et al [4].", "A: 1; Baker et al [2]; [3]; One, Two et al [4].", "A: 1; Baker, Dunn, and Fox2; 3; One, Two et al4.", "A: Young, 2005; Baker et al (submitted 2003); (Gray); One, Two et al (2001A).",
        "A: Young, 2005; Baker et al (2003); (Gray, ????); One, Two et al (001A).", "A: 1; Baker, Dunn, and Fox2; 3; One, Two et al4.", "A: Young, 2005; Baker, Dunn, and Fox (2003); Gray; One, Two et al (001A).", "A: 4; Baker, Dunn, and Fox1; 2; One, Two et al3."];
      check("bib-revtex-own-style", JSON.stringify(got) === JSON.stringify(want), got);
    }
    // (what else pdflatex and bibtex make of these classes: SOR's styles; a year whole where REVTeX's control entry says so, rmp's
    //  list then by full first names; ACM's own style, its names, order and bare letters; a \\citestyle keeps the names)
    {
      const NR = "@article{z, author={Zed Young}, title={Zeta}, journal={J}, year=2005}\n@article{t, author={Ann Baker and Carl Dunn and Eve Fox}, title={Tau}, journal={J}, year={submitted 2003}}\n@misc{n, author={Di Gray}, title={Nu}}\n@misc{o, author={Al One and Bo Two and others}, title={Om}, year={2001A}}\n@article{y, author={Ann Young}, title={Al}, journal={J}, year={in press}}\n@article{x, author={Al Young and Bo Lee}, title={Xi}, journal={J}, year=2004}\n@article{e, editor={Ed Art}, title={Ed}, journal={J}, year=2017}\n@article{w, author={Ann Young}, title={Zo}, journal={J}, year={in press}}\n@proceedings{p, organization={The Org}, title={Pro}, year=2014}\n@article{x2, author={Al Young and others}, title={Xb}, journal={J}, year=2004}\n@article{x3, author={Al Young}, title={Xc}, journal={J}, year=2005}\n@article{x4, author={Al Young and Bo Ames}, title={Xd}, journal={J}, year=2003}\n@manual{m, editor={Di Moss}, title={Man}, year=2010}\n@article{l1, author={Al Lee and Bo Zorn and Cy Dee}, title={L}, journal={J}, year=2002}\n@article{l2, author={Zed Lee and Bo Ames and Cy Dee}, title={L}, journal={J}, year=2002}\n", bad = [];
      for (const [cls, st, body, want] of [
        ["[sor,author-year]{revtex4-2}", "", "\\onlinecite{z}; \\textcite{t}; \\cite{n}; \\citet*{o}", "A: Young, 2005; Baker, Dunn, and Fox (2003); Gray; One, Two et al (001A) QQ"],
        ["[sor,author-numerical]{revtex4-2}", "", "\\onlinecite{z}; \\textcite{t}; \\cite{n}; \\citet*{o}", "A: 4; Baker, Dunn, and Fox1 ;2 ; One, Two et al3 QQ"],
        ["[rmp]{revtex4-2}", "", "\\onlinecite{z}; \\textcite{t}; \\cite{n}; \\citet*{o}", "A: Young, 2005; Baker et al (submitted 2003); (Gray, ????); One, Two et al (2001A) QQ"],
        ["[rmp]{revtex4-2}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: (Young and Lee, 2004; Young, in press); Young (in press, 2005); submitted 2003 QQ"],
        ["[rmp,nolongbibliography]{revtex4-2}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: (Young, ress; Young and Lee, 2004); Young (ress, 2005); 2003 QQ"],
        ["[rmp,longbibliography]{revtex4-1}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: (Young and Lee, 2004; Young, in press); Young (in press, 2005); submitted 2003 QQ"],
        ["[longbibliography]{revtex4-1}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: [1, 2]; Young [1, 3]; submitted 2003 QQ"],
        ["[longbibliography]{revtex4-2}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: [1, 2]; Young [1, 3]; 2003 QQ"],
        ["{acmart}", "ACM-Reference-Format", "\\cite{z}; \\citet{t,y}; \\citeyear{y}; \\citeyear{o}; \\citeauthor{e,p}; \\citet{x}; \\citeyear{n}", "A: [8]; Baker et al [2], Young [6]; ress; 001A; Art, The Org; Young and Lee [7]; [n.d.] QQ"],
        ["{acmart}\\citestyle{acmnumeric}", "ACM-Reference-Format", "\\cite{z}; \\citet{t,y,w}; \\citeyear{y,w}; \\citeyear{o}; \\citeauthor{e,p}; \\citet{x}; \\citeyear{n}", "A: [9]; Baker et al [2], Young [6, 7]; ressa, ressb; 001A; Art, The Org; Young and Lee [8]; [n.d.] QQ"],
        ["[aapm,aip,author-year]{revtex4-2}", "", "\\onlinecite{z}; \\textcite{t}; \\cite{n}; \\citet*{o}", "A: 1; Baker, Dunn, and Fox2 ;3 ; One, Two et al4 QQ"],
        ["[aip,aapm,author-year]{revtex4-2}", "", "\\onlinecite{z}; \\textcite{t}; \\cite{n}; \\citet*{o}", "A: Young, 2005; Baker, Dunn, and Fox (2003); Gray; One, Two et al (001A) QQ"],
        ["[aip,longbibliography]{revtex4-1}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A:1,2 ; Young1,3 ; 2003 QQ"],
        ["[aip]{revtex4}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: [1, 2]; Young [1, 3]; submitted 2003 QQ"],
        ["[rmp]{revtex4-2}\\usepackage{natbib}", "", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: (Young and Lee, 2004; Young, in press); Young (in press, 2005); submitted 2003 QQ"],
        ["[rmp]{revtex4-2}", "apsrmp4-2", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: (Young, ress; Young and Lee, 2004); Young (ress, 2005); 2003 QQ"],
        ["[rmp,longbibliography]{revtex4-1}", "apsrev4-1", "\\cite{y,x}; \\citet{z,y}; \\citeyear{t}", "A: (Young, ress; Young and Lee, 2004); Young (ress, 2005); 2003 QQ"],
        ["{acmart}", "ACM-Reference-Format", "\\citet{x,x2,x3,x4}; \\citeauthor{m}; \\citeyear{l1}; \\citeyear{l2}; \\cite{l1}", "A: Young [4], Young et al [5], Young and Ames [6], Young and Lee [7]; Moss; 2002b; 2002a; [1] QQ"],
        ["{acmart}\\citestyle{acmnumeric}", "plainnat", "\\citet{t,z}; \\cite{x}", "A: Baker et al [1], Young [3]; [2] QQ"],
      ]) {
        const main = "\\documentclass" + cls + "\n\\begin{document}\n" + "A: " + body + " QQ\n" + (st ? "\\bibliographystyle{" + st + "}" : "") + "\\bibliography{nr}\n\\end{document}\n", known = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/nr.bib", { text: NR }]]);
        const got = /A: .*?QQ/.exec(renderInputs((c) => engineInputs("/ex/paper.tex", known, false, main, B.bblFor, c), (ei) => new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, 1) } })).r.chunks.join("").replace(/&nbsp;|\u00a0/g, " ").replace(/et al\./g, "et al").replace(/<[^>]+>/g, ""))?.[0];
        if (got?.replace(/\s/g, "") !== want.replace(/\s/g, "")) bad.push([cls, st, body, got, want]);
      }
      check("bib-revtex-years-and-acm-style", bad.length === 0, bad);
    }
    check("bib-author-year-not-for-plain-or-without-natbib", !/2005a/.test(pl) && /\[1\]/.test(pl) && !/2005a/.test(no) && /\[1\]/.test(no), { pl: pl.slice(0, 300), no: no.slice(0, 300) });
  }
  const live = (eng, main, version = 1, cold = false) => renderInputs((cited) => engineInputs("/ex/paper.tex", KNOWN, false, main, B.bblFor, cited),
    (ei) => eng.update(main, { cold, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, version) } })).r;
  const doc = (body, pre = "") => "\\documentclass{article}\n" + pre + "\\begin{document}\n" + body + "\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n";
  const mc = plain(live(new Engine(), doc("See \\sourcecite{tr}.", "\\newcommand{\\sourcecite}[1]{\\cite{#1}}\n"), 1, true).chunks.join(""));
  check("bib-cite-in-macro", /See \[1\]\./.test(mc) && /\[1\] Bob Writer\. A report\./.test(mc) && !/\[tr\]/.test(mc), mc.slice(0, 300));
  const vb = plain(live(new Engine(), doc("\\verb|\\nocite{*}| and \\cite{tr}."), 1, true).chunks.join(""));
  check("bib-nocite-in-verb", /and \[1\]\./.test(vb) && /\[1\] Bob Writer/.test(vb) && !/Knuth|Lamport/.test(vb), vb.slice(0, 300));
  // (an edit that changes the citations, the host's version the same: rendered on the new .bbl, as a cold render is)
  const eng = new Engine();
  live(eng, doc("See \\cite{knuth84}."), 7, true);
  const edited = plain(live(eng, doc("See \\cite{tr}."), 7).chunks.join("")), cold = plain(live(new Engine(), doc("See \\cite{tr}."), 7, true).chunks.join(""));
  check("bib-edit-not-stale", edited === cold && /See \[1\]\./.test(edited) && /Bob Writer/.test(edited) && !/Knuth/.test(edited), { edited: edited.slice(0, 200), cold: cold.slice(0, 200) });
  // (the render records CITE_KEYS different keys, each once whatever its case; the first past them is a "cites" problem,
  //  said once, and the .bbl lists every entry, as \\nocite{*} (inputs.ts citesWanted): a valid key cited past the bound,
  //  through a macro, still gets its entry)
  const { CITE_KEYS } = await import("./engine/render.mjs");
  const ks = (n, from = 1) => Array.from({ length: n }, (_, k) => "k" + (k + from)).join(",");
  const atCap = new Engine().update(doc("\\nocite{" + ks(CITE_KEYS) + "}\\cite{K1,k1,k" + CITE_KEYS + "}"), { cold: true });
  const past = new Engine().update(doc("\\nocite{" + ks(CITE_KEYS + 2) + "}"), { cold: true });
  const all = new Engine().update(doc("\\nocite{*}\\nocite{" + ks(CITE_KEYS) + "}"), { cold: true }).cites;
  check("bib-nocite-all-takes-no-place", all.all && all.allAt === 0 && !all.over && all.keys.length === CITE_KEYS, [all.allAt, all.over, all.keys.length]);
  const star = new Engine().update(doc("\\nocite{" + ks(CITE_KEYS) + "}\\nocite{*}"), { cold: true }).cites;
  check("bib-nocite-all-past-the-bound", star.all && star.allAt === CITE_KEYS && !star.over, [star.all, star.allAt, star.over]);
  const pastP = past.problems.filter((p) => p.kind === "cites");
  check("bib-cite-keys-bound", CITE_KEYS === 4096 && atCap.cites.keys.length === CITE_KEYS && !atCap.cites.over && !atCap.problems.some((p) => p.kind === "cites")
    && past.cites.keys.length === CITE_KEYS && past.cites.over && pastP.length === 1 && pastP[0].name === "k" + (CITE_KEYS + 1)
    && citesWanted({ all: false, keys: [], over: true, nat: { style: "x", numbers: true } }).nat.style === "x", { at: atCap.cites.keys.length, past: past.cites.keys.length, pastP });
  // (latex_check's message for it names the bound, CITE_KEYS written as 4,096 in check.ts)
  const { checkResult: cr2 } = await import("./check.ts");
  const msg = cr2("p.tex", "", { outcome: "ok", beamer: false, problems: past.problems, frames: [], sage: [] }, []).problems.find((p) => p.kind === "cites")?.message ?? "";
  check("bib-cite-keys-message", msg.includes(CITE_KEYS.toLocaleString("en-US")) && msg.includes("k" + (CITE_KEYS + 1)) && /nocite/.test(msg), msg);
  for (const [nm, pre] of [["macro", ""], ["nocite-all", "\\nocite{*}"]]) {
    const r = live(new Engine(), doc(pre + "\\nocite{" + ks(CITE_KEYS + 1) + "}See \\sourcecite{tr}.", "\\newcommand{\\sourcecite}[1]{\\cite{#1}}\n"), 1, true), t = plain(r.chunks.join(""));
    check("bib-cite-keys-over-" + nm, /See \[\d+\]\./.test(t) && /Bob Writer/.test(t) && /Knuth/.test(t) && (nm === "macro" ? r.problems.some((p) => p.kind === "cites") : true), { t: t.slice(0, 200), probs: r.problems.slice(0, 3) });
  }
  // (Codex's fourth review, each against BibTeX 0.99d plain and pdfLaTeX: a \cite in math is cited (both
  //  listed; the number shown in the math itself is backlog, see the PR); entries that sort the same keep the .aux's order (b cited before \latercite's a: b [1], a [2]); a parent
  //  declared Proc and cross-referenced as proc is "In Tan [n]", never [?])
  const mathC = plain(live(new Engine(), doc("See $x\\cite{tr}$. Also see \\cite{knuth84}."), 1, true).chunks.join(""));
  check("bib-cite-in-math", /Also see \[1\]\./.test(mathC) && /\[2\] Bob Writer/.test(mathC) && /\[1\] Donald E\. Knuth/.test(mathC), mathC.slice(0, 300));
  const TIE = "@book{a, author={Same Author}, title={Same}, publisher={P}, year=2000, note={A}}\n@book{b, author={Same Author}, title={Same}, publisher={P}, year=2000, note={B}}\n";
  const KT = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: TIE }]]);
  const liveK = (known, main) => renderInputs((cited) => engineInputs("/ex/paper.tex", known, false, main, B.bblFor, cited),
    (ei) => new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, 1) } })).r;
  const tie = plain(liveK(KT, doc("First \\cite{b}, then \\latercite.", "\\newcommand{\\latercite}{\\cite{a}}\n")).chunks.join(""));
  check("bib-tie-keeps-cite-order", /First \[1\], then \[2\]\./.test(tie) && /\[1\][^\[]*B\./.test(tie) && /\[2\][^\[]*A\./.test(tie), tie.slice(0, 400));
  const CRX = "@inproceedings{c1, author={Ann Tan}, title={One}, crossref={proc}, pages={1--2}}\n@inproceedings{c2, author={Bo Tan}, title={Two}, crossref={proc}, pages={3--4}}\n@proceedings{Proc, editor={Eve Tan}, title={The Proceedings}, year=2001, publisher={P}}\n";
  const crx = plain(liveK(new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: CRX }]]), doc("See \\cite{c1,c2}.")).chunks.join(""));
  check("bib-crossref-case", (crx.match(/In Tan \[\d\]/g) || []).length === 2 && !/\?/.test(crx), crx.slice(0, 500));
  // ---- the list in the order cited, for a style that keeps it (pdfLaTeX and TeX Live's bibtex, each document; a style no one
  // has, mystyle, by author as before): the first
  // \bibliographystyle that runs decides, in the preamble too, by a path or with .bst, named by a macro; not one in a
  // verbatim, in a macro never used or in a comment; and none after the first
  {
    const { listsAsCited } = await import("./bib-plain.ts"), { citesDiffer, citesWanted } = await import("./inputs.ts");
    const ORD = "@misc{a, author={Ann Abel}, title={First}, year=2001}\n@misc{b, author={Bo Berg}, title={Second}, year=2002}\n@misc{c, author={Cy Cole}, title={Third}, year=2003}\n@misc{d, author={Di Dorn}, title={Fourth}, year=2004}\n";
    const KO = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: ORD }]]);
    const order = (body, pre = "", cls = "article") => plain(liveK(KO, "\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\bibliography{refs}\n\\end{document}\n").chunks.join("")).replace(/\s*References/, " |").replace(/\. [A-Z][a-z]+, 200\d\.?/g, "").replace(/\s*(\[\d\]) ?(?=[A-Z])/g, " $1 ").trim();
    const CB = "C \\cite{c}, A \\cite{a,b}.", BY = "C [1], A [2, 3]. | [1] Cy Cole [2] Ann Abel [3] Bo Berg", SORTED = "C [3], A [1, 2]. | [1] Ann Abel [2] Bo Berg [3] Cy Cole", bst = (s) => "\n\\bibliographystyle{" + s + "}";
    const rows = [
      ...["unsrt", "IEEEtran", "ieeetr", "elsarticle-num", "vancouver", "naturemag", "unsrt.bst", "styles/IEEEtran", "./bst/unsrt.bst"].map((s) => ["style-" + s, order(CB + bst(s)), BY]),
      ...["plain", "abbrv", "siam", "IEEEtranS", "splncs04", "mystyle"].map((s) => ["style-" + s, order(CB + bst(s)), SORTED]),
      ["preamble", order(CB, bst("unsrt")), BY],
      ["macro-name", order(CB + bst("\\mybst"), "\\newcommand{\\mybst}{unsrt}"), BY],
      ["macro-whole", order(CB + "\\refs{ieeetr}", "\\newcommand{\\refs}[1]{\\bibliographystyle{#1}}"), BY],
      ["first-counts", order(CB + bst("plain") + bst("unsrt")), SORTED],
      ["first-counts-unsrt", order(CB + bst("unsrt") + bst("plain")), BY],
      ["never-used", order(CB + bst("plain"), "\\newcommand{\\no}{\\bibliographystyle{unsrt}}"), SORTED],
      ["commented", order(CB + "\n%\\bibliographystyle{unsrt}" + bst("plain")), SORTED],
      ["iffalse", order("\\iffalse\\bibliographystyle{unsrt}\\fi " + CB + bst("plain")), SORTED],
      ["nocite", order("\\nocite{d}" + CB + bst("unsrt")), "C [2], A [3, 4]. | [1] Di Dorn [2] Cy Cole [3] Ann Abel [4] Bo Berg"],
      ["nocite-all", order("B \\cite{b}. \\nocite{*} D \\cite{d}." + bst("unsrt")), "B [1]. D [4]. | [1] Bo Berg [2] Ann Abel [3] Cy Cole [4] Di Dorn"],
      ["natbib-numbers", order(CB + bst("unsrtnat"), "\\usepackage[numbers]{natbib}"), BY],
      ["elsarticle", order(CB + bst("elsarticle-num"), "", "elsarticle"), "C [1], A [2, 3]. | [1] Cy Cole [2] Ann Abel [3] Bo Berg"],
    ];
    for (const [n, got, want] of rows) check("bib-order-" + n, got === want, got);
    // (the keys in the order LaTeX's last run writes them: a contents list's headings and captions where the list is, to its
    //  depth; a title's fields where \\maketitle prints them, their notes after; \\AtEndDocument's last; what isn't printed, not
    //  cited. Each list as latex and bibtex, run until nothing changed, make it)
    const listOf = (cls, pre, body) => { let made; const main = "\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\bibliography{refs}\n\\end{document}\n"; renderInputs((cited) => engineInputs("/ex/paper.tex", KO, false, main, (...x) => (made = B.bblFor(...x)), cited), (ei) => new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, 1) } })); return [...made.bbl.matchAll(/\\bibitem(?:\[[^\n]*\])?\{(\w)\}/g)].map((m) => m[1]).join(); };
    for (const [n, cls, pre, body, want] of [
      ["style-in-begindocument-0", "article", "\\AddToHook{begindocument}{\\bibliographystyle{unsrt}}\\bibliographystyle{plain}", "\\cite{c,a,b}", "c,a,b"],
      ["style-in-begindocument-1", "article", "\\AddToHook{begindocument}{\\bibliographystyle{plain}}\\bibliographystyle{unsrt}", "\\cite{c,a,b}", "a,b,c"],
      ["style-in-begindocument-2", "article", "\\bibliographystyle{plain}\\AddToHook{begindocument}{\\bibliographystyle{unsrt}}", "\\cite{c,a,b}", "a,b,c"],
      ["style-in-begindocument-3", "article", "\\AddToHook{begindocument/before}{\\bibliographystyle{unsrt}}\\bibliographystyle{plain}", "\\cite{c,a,b}", "a,b,c"],
      ["style-in-begindocument-4", "article", "\\AddToHook{begindocument/end}{\\bibliographystyle{plain}}\\bibliographystyle{unsrt}", "\\cite{c,a,b}", "c,a,b"],
      ["style-in-begindocument-5", "article", "\\AddToHook{begindocument/before}{\\bibliographystyle{unsrt}}", "\\cite{c,a,b}", "c,a,b"],
      ["style-in-begindocument-6", "article", "\\AddToHook{begindocument/custom}{\\bibliographystyle{plain}}\\bibliographystyle{unsrt}", "\\cite{c,a,b}", "c,a,b"],
      ["style-in-begindocument-7", "article", "\\newcommand{\\bst}{unsrt}\\AddToHook{begindocument}{\\bibliographystyle{\\bst}}\\renewcommand{\\bst}{plain}", "\\cite{c,a,b}", "a,b,c"],
      ["style-in-begindocument-8", "article", "\\AddToHook{ begindocument }[x]{\\bibliographystyle{unsrt}}\\bibliographystyle{plain}", "\\cite{c,a,b}", "c,a,b"],
      ["style-in-a-hook-not-run", "article", "\\AddToHook{cmd/maketitle/after}{\\bibliographystyle{unsrt}}\\bibliographystyle{plain}", "\\cite{c,a,b}", "a,b,c"],
      ["style-natbib-cited", "article", "\\usepackage{natbib}", "\\citep{c,a,b}\n\\bibliographystyle{unsrtnat}", "c,a,b"],
      ["style-natbib-sorted", "article", "\\usepackage[numbers]{natbib}", "\\citep{c,a,b}\n\\bibliographystyle{plainnat}", "a,b,c"],
      ["style-natbib-plain-cited", "article", "\\usepackage[numbers]{natbib}", "\\tableofcontents\\citep{c}\\section{\\citep{b}}\n\\bibliographystyle{unsrt}", "b,c"],
      ["style-in-title", "article", "\\title{T\\bibliographystyle{plain}}", "\\cite{c,a,b}\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["title-ams-authors", "amsart", "\\title{T}\\author{B \\cite{b}}\\author{A \\cite{a}}", "\\maketitle C \\cite{c}\n\\bibliographystyle{unsrt}", "b,a,c"],
      ["title-authors-replaced", "article", "\\title{T}\\author{B \\cite{b}}\\author{A \\cite{a}}", "\\maketitle C \\cite{c}\n\\bibliographystyle{unsrt}", "a,c"],
      ["figures-empty-short", "article", "", "\\listoffigures B \\cite{b}. \\begin{figure}F\\caption[]{C \\cite{c}}\\end{figure}\n\\bibliographystyle{unsrt}", "b,c"],
      ["tables-empty-short", "article", "", "\\listoftables B \\cite{b}. \\begin{table}F\\caption[]{C \\cite{c}}\\end{table}\n\\bibliographystyle{unsrt}", "b,c"],
      ["contents-empty-short", "article", "", "\\tableofcontents B \\cite{b}. \\section[]{C \\cite{c}}\n\\bibliographystyle{unsrt}", "b,c"],
      ["figures-starred", "article", "\\usepackage{caption}", "\\listoffigures B \\cite{b}. \\begin{figure}F\\caption{T}\\caption*{C \\cite{c}}\\end{figure}\n\\bibliographystyle{unsrt}", "b,c"],
      ["contents-own-line", "article", "", "\\tableofcontents B \\cite{b}. \\section*{C \\cite{c}}\\addcontentsline{toc}{section}{C \\cite{c}}\n\\bibliographystyle{unsrt}", "c,b"],
      ["contents-own-line-deep", "article", "", "\\tableofcontents\\listoffigures B \\cite{b}. \\addcontentsline{toc}{paragraph}{C \\cite{c}}\\addcontentsline{lof}{figure}{A \\cite{a}}\n\\bibliographystyle{unsrt}", "a,b"],
      ["contents-and-figures-own-line", "article", "", "\\tableofcontents\\listoffigures\\addcontentsline{lof}{figure}{A \\cite{a}}\\section{S \\cite{c}} B \\cite{b}.\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["nocite-all-twice", "article", "", "\\tableofcontents\\section{S \\cite{c}}\\addcontentsline{toc}{section}{S \\cite{c}\\protect\\nocite{*}} D \\cite{d}.\\nocite{*}\n\\bibliographystyle{unsrt}", "c,a,b,d"],
      ["no-contents-own-line", "article", "", "B \\cite{b}. \\addcontentsline{toc}{section}{C \\cite{c}}\n\\bibliographystyle{unsrt}", "b"],
      ["title-ams-notes", "amsart", "\\title{T}\\author{A \\cite{a}}\\date{B \\cite{b}}\\keywords{D \\cite{d}}\\thanks{C \\cite{c}}", "\\maketitle\n\\bibliographystyle{unsrt}", "b,d,c,a"],
      ["title-ams-address", "amsart", "\\title{T}\\author{A}\\address{C \\cite{c}}", "\\maketitle B \\cite{b}\n\\bibliographystyle{unsrt}", "b,c"],
      ["title-thanks-after-author", "article", "\\title{T}\\author{A \\cite{a}}", "\\thanks{B \\cite{b}}\\maketitle\n\\bibliographystyle{unsrt}", "a,b"],
      ["style-macro-late", "article", "\\newcommand{\\sty}{unsrt}\\bibliographystyle{\\sty}\\renewcommand{\\sty}{plain}", "\\cite{c,a,b}", "a,b,c"],
      ["style-macro-later", "article", "\\def\\sty{plain}\\bibliographystyle{\\sty}\\def\\sty{unsrt}", "\\cite{c,a,b}", "c,a,b"],
      ["style-unbraced", "article", "\\def\\sty{unsrt}", "B \\cite{b}. A \\cite{a}. \\bibliographystyle\\sty", "b,a"],
      ["style-alias", "article", "\\let\\bst\\bibliographystyle", "\\cite{b,a}\\bst{unsrt}", "b,a"],
      ["contents", "article", "", "\\tableofcontents B \\cite{b}. \\section{A \\cite{a}}\n\\bibliographystyle{unsrt}", "a,b"],
      ["contents-tocdepth", "article", "\\setcounter{tocdepth}{1}", "\\tableofcontents D \\cite{d}. \\subsection{C \\cite{c}}\\section*{B \\cite{b}}\\section{A \\cite{a}}\n\\bibliographystyle{unsrt}", "a,d,c,b"],
      ["contents-subsubsection", "article", "", "\\tableofcontents D \\cite{d}. \\subsubsection{A \\cite{a}}\n\\bibliographystyle{unsrt}", "a,d"],
      ["contents-report", "report", "", "\\tableofcontents D \\cite{d}. \\subsubsection{A \\cite{a}}\\chapter{B \\cite{b}}\n\\bibliographystyle{unsrt}", "b,d,a"],
      ["contents-memoir", "memoir", "", "\\tableofcontents D \\cite{d}. \\subsection{A \\cite{a}}\\section{B \\cite{b}}\n\\bibliographystyle{unsrt}", "b,d,a"],
      ["contents-ams", "amsart", "", "\\tableofcontents D \\cite{d}. \\section*{A \\cite{a}}\n\\bibliographystyle{unsrt}", "a,d"],
      ["contents-amsproc", "amsproc", "", "\\tableofcontents D \\cite{d}. \\subsection{A \\cite{a}}\\section*{B \\cite{b}}\n\\bibliographystyle{unsrt}", "b,d,a"],
      ["contents-short", "article", "", "\\tableofcontents D \\cite{d}. \\section[S \\cite{b}]{A \\cite{a}}\\section[T]{C \\cite{c}}\n\\bibliographystyle{unsrt}", "b,d,a,c"],
      ["no-contents-short", "article", "\\pagestyle{empty}", "D \\cite{d}. \\section[S \\cite{b}]{A \\cite{a}}\n\\bibliographystyle{unsrt}", "d,a"],
      ["figures", "article", "", "\\listoffigures B \\cite{b}. \\begin{table}T\\caption{C \\cite{c}}\\end{table}\\begin{figure}F\\caption{A \\cite{a}}\\end{figure}\n\\bibliographystyle{unsrt}", "a,b,c"],
      ["tables", "article", "", "\\listoftables B \\cite{b}. \\begin{figure}F\\caption{C \\cite{c}}\\end{figure}\\begin{table}T\\caption{A \\cite{a}}\\end{table}\n\\bibliographystyle{unsrt}", "a,b,c"],
      ["figures-tocdepth", "article", "\\setcounter{tocdepth}{0}", "\\listoffigures B \\cite{b}. \\begin{figure}F\\caption{A \\cite{a}}\\end{figure}\n\\bibliographystyle{unsrt}", "b,a"],
      ["figures-memoir", "memoir", "\\setcounter{tocdepth}{0}", "\\listoffigures B \\cite{b}. \\begin{figure}F\\caption{A \\cite{a}}\\end{figure}\n\\bibliographystyle{unsrt}", "a,b"],
      ["title-fields", "article", "\\author{B \\cite{b}}\\title{A \\cite{a}}", "\\maketitle\n\\bibliographystyle{unsrt}", "a,b"],
      ["title-thanks", "article", "\\title{T\\thanks{B \\cite{b}}}\\author{A \\cite{a}\\thanks{C \\cite{c}}}", "\\maketitle\n\\bibliographystyle{unsrt}", "a,b,c"],
      ["title-later", "article", "\\title{B \\cite{b}}\\date{}", "\\section{A \\cite{a}}\\maketitle\n\\bibliographystyle{unsrt}", "a,b"],
      ["title-replaced", "article", "\\title{B \\cite{b}}\\title{C \\cite{c}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,a"],
      ["title-unprinted", "article", "\\title{B \\cite{b}}", "A \\cite{a}\n\\bibliographystyle{unsrt}", "a"],
      ["title-ams-date", "amsart", "\\title{T}\\author{A \\cite{a}}\\date{B \\cite{b}}", "\\maketitle\n\\bibliographystyle{unsrt}", "b,a"],
      ["ams-ded-addr", "amsbook", "\\title{T}\\author{A}\\dedicatory{X \\cite{b}}\\address{X \\cite{c}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,b,a"],
      ["ams-no-date", "article", "\\title{T}\\date{X \\cite{b}}\\author{A \\cite{c}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,b,a"],
      ["ams-addr", "amsbook", "\\title{T}\\author{A \\cite{c}}\\address{X \\cite{b}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,b,a"],
      ["ams-addr-name", "amsbook", "\\title{T}\\author{A}\\address[N \\cite{b}]{X \\cite{c}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "b,c,a"],
      ["ams-ded-thanks", "amsart", "\\title{T}\\author{A}\\dedicatory{D\\thanks{N \\cite{b}}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "a"],
      ["ams-ded-footnote", "amsart", "\\title{T}\\author{A}\\dedicatory{D\\footnote{F \\cite{c}\\thanks{\\cite{d}}} \\cite{b}\\thanks{N\\footnote{\\cite{d}}}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,b,a"],
      ["title-footnote-after", "article", "\\title{T\\footnote{F \\cite{b}}}\\author{A \\cite{c}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,b,a"],
      ["ams-ded-footnote-proc", "amsproc", "\\title{T}\\author{A}\\dedicatory{D\\footnote{F \\cite{b}}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "b,a"],
      ["ams-all", "amsbook", "\\title{T}\\author{A}\\thanks{X \\cite{b}}\\translator{$x\\nocite{a}$}\\keywords{K \\cite{d}}\\dedicatory{X \\cite{c}}", "\\maketitle A\n\\bibliographystyle{unsrt}", "c,d,a,b"],
      ["ams-notes", "amsbook", "\\title{T\\thanks{\\cite{a}}}\\author{A}\\thanks{X \\cite{b}}\\subjclass{\\cite{c}}", "\\maketitle A \\cite{d}\n\\bibliographystyle{unsrt}", "c,b,a,d"],
      ["ams-date", "amsbook", "\\title{T}\\date{X \\cite{b}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "a"],
      ["ams-procdate", "amsproc", "\\title{T}\\author{A}\\date{X \\cite{b}}\\subjclass{\\cite{c}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "c,a"],
      ["ams-ded", "amsart", "\\title{T}\\author{A \\cite{c}}\\dedicatory{X \\cite{b}}\\keywords{\\cite{d}}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "d,c,b,a"],
      ["ams-trans", "amsart", "\\title{T}\\author{A}\\address{X \\cite{b}}\\translator{$x\\nocite{c}$}\\translator{$x\\nocite{d}$}", "\\maketitle A \\cite{a}\n\\bibliographystyle{unsrt}", "a,c,d,b"],
      ["ams-untitled", "amsbook", "\\title{T}\\address{X \\cite{b}}\\translator{$x\\nocite{c}$}", "A \\cite{a}\n\\bibliographystyle{unsrt}", "a"],
      ["llncs-contents", "llncs", "", "\\tableofcontents A \\cite{a} \\section[S \\cite{d}]{L \\cite{c}} \\section{B \\cite{b}}\n\\bibliographystyle{unsrt}", "a,c,b"],
      ["llncs-figures", "llncs", "", "\\listoffigures A \\cite{a} \\begin{figure}\\caption[S \\cite{d}]{L \\cite{c}}\\end{figure} B \\cite{b}\n\\bibliographystyle{unsrt}", "a,c,b"],
      ["llncs-tables", "llncs", "", "\\listoftables A \\cite{a} \\begin{table}\\caption{L \\cite{c}}\\end{table} B \\cite{b}\n\\bibliographystyle{unsrt}", "a,c,b"],
      ["llncs-contents-depth", "llncs", "\\setcounter{tocdepth}{1}", "\\tableofcontents A \\cite{a} \\section[S \\cite{d}]{L \\cite{c}} B \\cite{b}\n\\bibliographystyle{unsrt}", "d,a,c,b"],
      ["llncs-figures-depth", "llncs", "\\setcounter{tocdepth}{1}", "\\listoffigures A \\cite{a} \\begin{figure}\\caption[S \\cite{d}]{L \\cite{c}}\\end{figure} B \\cite{b}\n\\bibliographystyle{unsrt}", "d,a,c,b"],
      ["llncs-tables-added-depth", "llncs", "\\addtocounter{tocdepth}{1}", "\\listoftables A \\cite{a} \\begin{table}\\caption{L \\cite{c}}\\end{table} B \\cite{b}\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["llncs-added-depth", "llncs", "\\addtocounter{tocdepth}{1}", "\\tableofcontents A \\cite{a} \\section{P}\\subsection{L \\cite{c}} B \\cite{b}\n\\bibliographystyle{unsrt}", "a,c,b"],
      ["llncs-stepped-depth", "llncs", "", "\\stepcounter{tocdepth}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{F \\cite{d}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["llncs-stepped-depth-preamble", "llncs", "\\stepcounter{tocdepth}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{F \\cite{d}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["llncs-depth-in-a-group", "llncs", "", "\\makeatletter\\begingroup\\c@tocdepth=1 \\listoffigures\\endgroup\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{F \\cite{d}}\n\\bibliographystyle{unsrt}", "d,a"],
      ["llncs-depth-set-then-local", "llncs", "\\setcounter{tocdepth}{1}", "\\makeatletter\\c@tocdepth=0 \\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{F \\cite{d}}\n\\bibliographystyle{unsrt}", "a"],
      ["stepped-depth", "article", "", "\\stepcounter{tocdepth}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{paragraph}{L \\cite{c}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["amsbook-contents-depth", "amsbook", "", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{subsection}{L \\cite{c}}\\addcontentsline{toc}{section}{L \\cite{d}}\n\\bibliographystyle{unsrt}", "d,a"],
      ["depth-in-a-group", "article", "", "\\makeatletter\\begingroup\\c@tocdepth=0 \\tableofcontents\\endgroup\\listoffigures A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{F \\cite{d}}\n\\bibliographystyle{unsrt}", "d,a"],
      ["depth-set-then-local", "article", "\\setcounter{tocdepth}{0}", "\\makeatletter\\c@tocdepth=3 \\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{F \\cite{d}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["book-stepped-depth", "book", "", "\\stepcounter{tocdepth}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{b}}\\addcontentsline{toc}{subsection}{M \\cite{c}}\\addcontentsline{toc}{subsubsection}{N \\cite{d}}\n\\bibliographystyle{unsrt}", "b,c,d,a"],
      ["report-stepped-depth", "report", "", "\\stepcounter{tocdepth}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{b}}\\addcontentsline{toc}{subsection}{M \\cite{c}}\\addcontentsline{toc}{subsubsection}{N \\cite{d}}\n\\bibliographystyle{unsrt}", "b,c,d,a"],
      ["amsart-lowered-depth", "amsart", "", "\\addtocounter{tocdepth}{-1}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{b}}\\addcontentsline{toc}{subsection}{M \\cite{c}}\\addcontentsline{toc}{subsubsection}{N \\cite{d}}\n\\bibliographystyle{unsrt}", "b,a"],
      ["amsproc-stepped-depth", "amsproc", "", "\\stepcounter{tocdepth}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{b}}\\addcontentsline{toc}{subsection}{M \\cite{c}}\\addcontentsline{toc}{subsubsection}{N \\cite{d}}\n\\bibliographystyle{unsrt}", "b,c,a"],
      ["amsbook-depth-after-a-group", "amsbook", "", "\\makeatletter\\begingroup\\c@tocdepth=0 \\listoffigures\\endgroup\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{b}}\\addcontentsline{toc}{subsection}{M \\cite{c}}\\addcontentsline{toc}{subsubsection}{N \\cite{d}}\n\\bibliographystyle{unsrt}", "b,a"],
      ["amsart-depth-after-a-group", "amsart", "", "\\makeatletter\\begingroup\\c@tocdepth=0 \\listoffigures\\endgroup\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{b}}\\addcontentsline{toc}{subsection}{M \\cite{c}}\\addcontentsline{toc}{subsubsection}{N \\cite{d}}\n\\bibliographystyle{unsrt}", "b,c,a"],
      ["amsart-paragraph-listed", "amsart", "\\setcounter{tocdepth}{3}", "\\tableofcontents\\listoffigures A \\cite{a}\\addcontentsline{toc}{paragraph}{P \\cite{b}}\\addcontentsline{lof}{figure}{F \\cite{c}}\n\\bibliographystyle{unsrt}", "b,c,a"],
      ["amsart-paragraph-not-listed", "amsart", "\\setcounter{tocdepth}{2}", "\\tableofcontents\\listoffigures A \\cite{a}\\addcontentsline{toc}{paragraph}{P \\cite{b}}\\addcontentsline{lof}{figure}{F \\cite{c}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["amsart-headings-listed", "amsart", "\\setcounter{tocdepth}{3}", "\\tableofcontents\\listoffigures A \\cite{a} \\section{S \\cite{d}} \\paragraph{P \\cite{b}} x \\begin{figure}\\caption{F \\cite{c}}\\end{figure}\n\\bibliographystyle{unsrt}", "d,b,c,a"],
      ["acmart-figure-at-0", "acmart", "\\setcounter{tocdepth}{0}", "\\tableofcontents\\listoffigures A \\cite{a}\\addcontentsline{toc}{paragraph}{P \\cite{b}}\\addcontentsline{lof}{figure}{F \\cite{c}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["memoir-figure-below-0", "memoir", "\\setcounter{tocdepth}{-1}", "\\tableofcontents\\listoffigures A \\cite{a}\\addcontentsline{toc}{paragraph}{P \\cite{b}}\\addcontentsline{lof}{figure}{F \\cite{c}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["memoir-caption-below-0", "memoir", "\\setcounter{tocdepth}{-1}", "\\tableofcontents\\listoffigures A \\cite{a} \\section{S \\cite{d}} \\paragraph{P \\cite{b}} x \\begin{figure}\\caption{F \\cite{c}}\\end{figure}\n\\bibliographystyle{unsrt}", "c,a,d,b"],
      ["mnras-section-at-0", "mnras", "\\setcounter{tocdepth}{0}", "\\tableofcontents\\listoffigures A \\cite{a}\\addcontentsline{toc}{section}{P \\cite{b}}\\addcontentsline{lof}{figure}{F \\cite{c}}\n\\bibliographystyle{unsrt}", "b,a"],
      ["article-figure-at-0", "article", "\\setcounter{tocdepth}{0}", "\\tableofcontents\\listoffigures A \\cite{a}\\addcontentsline{toc}{paragraph}{P \\cite{b}}\\addcontentsline{lof}{figure}{F \\cite{c}}\n\\bibliographystyle{unsrt}", "a"],
      ["book-computed-depth", "book", "\\setcounter{tocdepth}{\\numexpr\\value{tocdepth}-1\\relax}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{chapter}{L \\cite{c}}\\addcontentsline{toc}{subsection}{M \\cite{b}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["llncs-computed-depth", "llncs", "\\setcounter{tocdepth}{\\numexpr\\value{tocdepth}+1\\relax}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{toc}{subsection}{M \\cite{b}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["book-computed-depth-chapter", "book", "\\setcounter{tocdepth}{\\numexpr\\value{tocdepth}-1\\relax}", "\\tableofcontents A \\cite{a} \\chapter{More \\cite{c}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["amsart-computed-depth-figure", "amsart", "\\setcounter{tocdepth}{\\numexpr\\value{tocdepth}-1\\relax}", "\\listoffigures A \\cite{a} \\begin{figure}\\caption[S \\cite{c}]{L \\cite{b}}\\end{figure}\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["amsbook-computed-depth-figure", "amsbook", "\\setcounter{tocdepth}{\\numexpr\\value{tocdepth}-1\\relax}", "\\listoffigures A \\cite{a} \\begin{figure}\\caption[S \\cite{c}]{L \\cite{b}}\\end{figure}\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["memoir-figure-at-any-depth", "memoir", "\\setcounter{tocdepth}{-2}", "\\listoffigures A \\cite{a} \\begin{figure}\\caption[S \\cite{c}]{L \\cite{b}}\\end{figure}\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["mnras-section-at-any-depth", "mnras", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{part}{Q \\cite{b}}\\addcontentsline{toc}{section}{S \\cite{d}}\\addcontentsline{toc}{subsubsection}{T \\cite{c}}\n\\bibliographystyle{unsrt}", "b,d,a"],
      ["ieeetran-section-at-any-depth", "IEEEtran", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{part}{Q \\cite{b}}\\addcontentsline{toc}{section}{S \\cite{d}}\\addcontentsline{toc}{subsubsection}{T \\cite{c}}\n\\bibliographystyle{unsrt}", "b,d,a"],
      ["revtex-sections-at-any-depth", "revtex4-2", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{part}{Q \\cite{b}}\\addcontentsline{toc}{section}{S \\cite{d}}\\addcontentsline{toc}{subsubsection}{T \\cite{c}}\n\\bibliographystyle{unsrt}", "b,d,c,a"],
      ["llncs-chapter-at-any-depth", "llncs", "\\setcounter{tocdepth}{-1}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{chapter}{C \\cite{c}}\\addcontentsline{toc}{section}{S \\cite{b}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["revtex-short-title", "revtex4-2", "", "\\tableofcontents A \\cite{a}\\section[Short \\cite{b}]{Long \\cite{c}} X\n\\bibliographystyle{unsrt}", "c,a"],
      ["revtex-short-title-any-depth", "revtex4-1", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a}\\subsubsection[Short \\cite{b}]{Long \\cite{c}} X\n\\bibliographystyle{unsrt}", "c,a"],
      ["revtex-short-title-plain-long", "revtex4", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a}\\section[Short \\cite{b}]{Long} X\n\\bibliographystyle{unsrt}", "a"],
      ["revtex-part-short-title", "revtex4-2", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a}\\part[Short \\cite{b}]{Long \\cite{c}} X\n\\bibliographystyle{unsrt}", "b,a,c"],
      ["revtex-paragraph-short-title", "revtex4-2", "\\setcounter{tocdepth}{4}", "\\tableofcontents A \\cite{a}\\paragraph[Short \\cite{b}]{Long \\cite{c}} X\n\\bibliographystyle{unsrt}", "a,c"],
      ["revtex-paragraph-by-hand", "revtex4-1", "\\setcounter{tocdepth}{5}", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{paragraph}{P \\cite{b}}\\addcontentsline{toc}{subparagraph}{Q \\cite{c}}\n\\bibliographystyle{unsrt}", "a"],
      ["revtex-paragraph-not-listed", "revtex4-2", "", "\\setcounter{tocdepth}{2}\\tableofcontents A \\cite{a}\\addcontentsline{toc}{subsubsection}{C \\cite{c}}\\addcontentsline{toc}{paragraph}{S \\cite{b}}\n\\bibliographystyle{unsrt}", "c,a"],
      ["no-stepped-depth", "article", "", "\\tableofcontents A \\cite{a}\\addcontentsline{toc}{paragraph}{L \\cite{c}}\n\\bibliographystyle{unsrt}", "a"],
      ["llncs-part", "llncs", "", "\\tableofcontents A \\cite{a} \\part[S \\cite{d}]{L \\cite{c}} B \\cite{b}\n\\bibliographystyle{unsrt}", "d,a,c,b"],
      ["llncs-part-low", "llncs", "\\setcounter{tocdepth}{-2}", "\\tableofcontents A \\cite{a} \\part{L \\cite{c}} B \\cite{b}\n\\bibliographystyle{unsrt}", "c,a,b"],
      ["llncs-by-hand", "llncs", "", "\\tableofcontents \\listoffigures A \\cite{a} \\addcontentsline{toc}{section}{L \\cite{c}}\\addcontentsline{lof}{figure}{L \\cite{d}} B \\cite{b}\n\\bibliographystyle{unsrt}", "a,b"],
      ["end-document", "article", "\\AtEndDocument{\\nocite{b}}\\AtEndDocument{\\nocite{d}}", "A \\cite{a}\n\\bibliographystyle{unsrt}", "a,b,d"],
      ["end-document-in-text", "article", "", "\\AtEndDocument{\\nocite{b}} A \\cite{a}\n\\bibliographystyle{unsrt}", "a,b"],
      ["marginpar", "article", "", "\\marginpar[A \\cite{a}]{B \\cite{b}} C \\cite{c}, \\cite{a}.\n\\bibliographystyle{unsrt}", "a,b,c"],
      ["math-nocite", "article", "", "$x\\nocite{a}$ B \\cite{b}. A \\cite{a}.\n\\bibliographystyle{unsrt}", "a,b"]]) { const got = listOf(cls, pre, body); check("bib-order-" + n, got === want, got); }
    const ended = plain(liveK(KO, "\\documentclass{article}\n\\AtEndDocument{Last words \\cite{b}.}\n\\begin{document}\nA \\cite{a}.\n\\bibliographystyle{unsrt}\\bibliography{refs}\n\\end{document}\n").chunks.join(""));
    check("at-end-document-printed-once", /A \[1\]\.[\s\S]*Second[\s\S]*Last words \[2\]\.\s*$/.test(ended) && ended.split("Last words").length === 2, ended);
    // (more keys than are kept: every entry, \\nocite{*}'s place among them kept)
    const cw = citesWanted({ all: true, allAt: 0, keys: ["b"], over: true, bst: "unsrt" }), wide = B.bibToBbl([ORD], cw);
    check("bib-order-over-keeps-nocite-all", cw.allAt === 0 && [...wide.matchAll(/\\bibitem\{(\w)\}/g)].map((m) => m[1]).join() === "a,b,c,d", [cw, wide]);
    // (an edit of the style alone: rendered on the new list, not the old one's)
    const eng2 = new Engine(), to = (s, cold) => plain(renderInputs((cited) => engineInputs("/ex/paper.tex", KO, false, doc(CB).replace("{plain}", "{" + s + "}"), B.bblFor, cited), (ei) => eng2.update(doc(CB).replace("{plain}", "{" + s + "}"), { cold, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, 3) } })).r.chunks.join(""));
    const e1 = to("plain", true), e2 = to("unsrt", false), e3 = to("plain", false);
    check("bib-order-style-edited", /C \[3\], A \[1, 2\]/.test(e1) && /C \[1\], A \[2, 3\]/.test(e2) && e3 === e1, [e1, e2, e3]);
    // (a render from before the style was said, a worker still open after a deploy: the texts' first)
    const old = B.bblFor([CB + bst("unsrt") + "\\bibliography{refs}"], () => ORD, { all: false, keys: ["c", "a"] }).bbl, over = B.bblFor([CB + bst("plain") + "\\bibliography{refs}"], () => ORD, { all: false, keys: ["c", "a"], bst: "unsrt" }).bbl;
    check("bib-order-older-worker", /\{c\}[\s\S]*\{a\}/.test(old) && /\{c\}[\s\S]*\{a\}/.test(over), { old, over });
    const c0 = { all: false, keys: ["a"] };
    check("bib-order-style-kept", B.bibStyle(["% \\bibliographystyle{unsrt}\n", "\\bibliographystyle{ plain }\\bibliographystyle{unsrt}"]) === "plain" && B.bibStyle(["x"]) === ""
      && !citesDiffer({ ...c0, bst: "unsrt" }, c0) && citesDiffer({ ...c0, bst: "unsrt" }, { ...c0, bst: "" }) && citesWanted({ ...c0, over: true, bst: "unsrt" }).bst === "unsrt", null);
    // (the styles: TeX Live's, each as its .bst listed four entries)
    const cited = "unsrturl aunsrt babunsrt-lf gerunsrt is-unsrt plunsrt IEEEtranM IEEEtranN IEEEtranMN jIEEEtran apsrev apsrev4-2 aipnum4-1 elsarticle-num-names iopart-num quantum achemso angew rsc naturemagdoi gbt7714-numerical gost2008l ugost2003 thuthesis-numeric ieeetr-fr".split(" "), not = "plain abbrv alpha acm siam amsplain IEEEtranSA IEEEtranSN IEEEtranS splncs04 plainnat apsrmp4-2 aipauth4-1 apalike gost2008s gost2003s ugost2008ls unsrthtml ACM-Reference-Format elsarticle-harv tugboat vancouverx myunsrt unsrt-sorted".split(" ");
    check("bib-order-styles", cited.every(listsAsCited) && !not.some(listsAsCited), [cited.filter((x) => !listsAsCited(x)), not.filter(listsAsCited)]);
  }
  // (Codex's final review, against BibTeX 0.99d plain and pdfLaTeX: an unused \DeclareMathOperator whose body cites a
  //  doesn't cite it (First [1], only b listed); with \nocite{*}, tied entries keep the cite order (First [1]. Then [2]:
  //  b, a, then c))
  const TIE3 = TIE + "@book{c, author={Same Author}, title={Same}, publisher={P}, year=2000, note={C}}\n";
  const K3 = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: TIE3 }]]);
  const op = plain(liveK(K3, doc("First \\cite{b}.", "\\usepackage{amsmath}\n\\DeclareMathOperator{\\qop}{q\\cite{a}}\n")).chunks.join(""));
  check("bib-unused-operator-not-cited", /First \[1\]\./.test(op) && /\[1\][^\[]*B\./.test(op) && !/ A\./.test(op), op.slice(0, 300));
  const all3 = plain(liveK(K3, doc("First \\cite{b}. Then \\latercite. \\nocite{*}", "\\newcommand{\\latercite}{\\cite{a}}\n")).chunks.join(""));
  // (and used, the operator cites a: x[1] before First [2], a and b listed; a \\cite in the title's math, printed by
  //  \\maketitle, is cited: y[1] in the title, First [2], a and b listed)
  const opU = plain(liveK(K3, doc("$\\qop$ First \\cite{b}.", "\\usepackage{amsmath}\n\\DeclareMathOperator{\\qop}{q\\cite{a}}\n")).chunks.join(""));
  check("bib-used-operator-cited", /First \[2\]\./.test(opU) && /\[1\][^\[]*A\.[\s\S]*\[2\][^\[]*B\./.test(opU), opU.slice(0, 300));
  const ttl = plain(liveK(K3, doc("\\maketitle First \\cite{b}.", "\\title{A result $x$ from $y\\cite{a}$}\\author{Ann}\n")).chunks.join(""));
  check("bib-title-math-cited", /First \[2\]\./.test(ttl) && /\[1\][^\[]*A\.[\s\S]*\[2\][^\[]*B\./.test(ttl), ttl.slice(0, 300));
  // (\\nocite{*} where it comes: before the citations, the .bib's order (First [2]. Then [1], a b c); between them, b
  //  first, then the rest from the .bib (First [1]. Then [2], b a c))
  const pre3 = plain(liveK(K3, doc("\\nocite{*}First \\cite{b}. Then \\latercite.", "\\newcommand{\\latercite}{\\cite{a}}\n")).chunks.join(""));
  const mid3 = plain(liveK(K3, doc("First \\cite{b}. \\nocite{*}Then \\latercite.", "\\newcommand{\\latercite}{\\cite{a}}\n")).chunks.join(""));
  check("bib-nocite-all-where-it-comes", /First \[2\]\. Then \[1\]\./.test(pre3) && /\[1\][^\[]*A\.[\s\S]*\[2\][^\[]*B\.[\s\S]*\[3\][^\[]*C\./.test(pre3)
    && /First \[1\]\. Then \[2\]\./.test(mid3) && /\[1\][^\[]*B\.[\s\S]*\[2\][^\[]*A\.[\s\S]*\[3\][^\[]*C\./.test(mid3), [pre3.slice(0, 200), mid3.slice(0, 200)]);
  check("bib-nocite-all-keeps-cite-order", /First \[1\]\. Then \[2\]\./.test(all3) && /\[1\][^\[]*B\.[\s\S]*\[2\][^\[]*A\.[\s\S]*\[3\][^\[]*C\./.test(all3), all3.slice(0, 400));
  // (past the bound: a key cited within it keeps its spelling, Early for early, so it resolves; the "cites" problem said
  //  even past the 500 problems)
  const EL = "@misc{early, author={Ed Early}, title={E}, year=2000}\n@misc{late, author={Lu Late}, title={L}, year=2001}\n";
  const over = liveK(new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: EL }]]), doc("Early \\cite{Early}. \\nocite{" + ks(CITE_KEYS) + "}"));
  const overT = plain(over.chunks.join(""));
  check("bib-cite-keys-over-keeps-spelling", /Early \[\d+\]\./.test(overT) && over.problems.some((p) => p.kind === "cites"), overT.slice(0, 200));
  const noisy = new Engine().update(doc("\\unknowncmd ".repeat(500) + "\\nocite{" + ks(CITE_KEYS + 1) + "}"), { cold: true });
  check("bib-cite-keys-said-past-500-problems", noisy.problems.length > 500 && noisy.problems.some((p) => p.kind === "cites"), noisy.problems.length);
  // (unclosed fields: each "{"'s "}" found once, so 20,000 malformed entries read in one pass, the valid one after them
  //  still read)
  const bad20 = "@article{bad, title = {Unclosed\n".repeat(20000) + "@misc{good, title={Good}}\n";
  const t0 = performance.now(), pb = B.parseBib(bad20), dt = performance.now() - t0;
  check("bib-unclosed-linear", pb.entries.get("good")?.fields.get("title") === "Good" && dt < 3000, Math.round(dt));
  // (17 .bib files, each read: a key in the last one gets its entry)
  const many = new Map([["/ex/paper.bbl", { absent: true }]]);
  for (let k = 1; k <= 17; k++) many.set("/ex/b" + k + ".bib", { text: "@misc{k" + k + ", author={Ann Author" + k + "}, title={T" + k + "}, year=2000}" });
  const M17 = "\\documentclass{article}\n\\begin{document}\nSee \\cite{k17}.\n\\bibliographystyle{plain}\n\\bibliography{" + Array.from({ length: 17 }, (_, k) => "b" + (k + 1)).join(",") + "}\n\\end{document}\n";
  const r17 = run(many, M17), t17 = plain(r17.chunks.join(""));
  check("bib-seventeen-files", /See \[1\]\./.test(t17) && /Ann Author17/.test(t17) && ["b1.bib", "b17.bib"].every((x) => r17.inputRefs.includes(x)), { t: t17.slice(0, 200), refs: r17.inputRefs });
}

// ---- \bibliography{refs} reads \jobname.bbl, the thebibliography BibTeX wrote beside the .tex (inputs.ts jobname, the
// expander's \bibliography): the references listed and each \cite resolved; without one, or before the host has read
// it, the placeholder as before, and the host asked for it. natbib's numbers, sort&compress and \citet as TeX Live's
// natbib sets them (checked against pdflatex): [3, 1]; [1, 3], [1, 2], [1–3]; "Ann [1]"; a note inside the brackets.
// \newblock is a space, \penalty0 is dropped (plainnat writes both; TeX prints "156:\penalty0 2399" as "156:2399")
{
  const { engineInputs } = await import("./inputs.ts");
  const BBL = "\\begin{thebibliography}{1}\n\\providecommand{\\natexlab}[1]{#1}\n\\providecommand{\\url}[1]{\\texttt{#1}}\n\\expandafter\\ifx\\csname urlstyle\\endcsname\\relax\n  \\providecommand{\\doi}[1]{doi: #1}\\else\n  \\providecommand{\\doi}{doi: \\begingroup \\urlstyle{rm}\\Url}\\fi\n\n\\bibitem[Knuth(1984)]{knuth84}\nDonald~E. Knuth.\n\\newblock \\emph{The {\\TeX}book}.\n\\newblock Addison-Wesley, 1984, 1:\\penalty0 2--3.\n\n\\end{thebibliography}\n";
  const DOC = "\\documentclass{article}\n\\usepackage[numbers]{natbib}\n\\begin{document}\nAs shown in \\cite{knuth84}.\n\\bibliographystyle{plainnat}\n\\bibliography{refs}\n\\end{document}\n";
  const run = (known, docPath = "/ex/paper.tex") => { const ei = engineInputs(docPath, known); return new Engine().update(DOC, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: 1 } }); };
  const plain = (h) => h.replace(/<span class="katex-mathml">[\s\S]*?<\/span>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const r = run(new Map([["/ex/paper.bbl", { text: BBL }]]));
  const h = r.chunks.join(""), t = plain(h);
  check("bbl-read", /As shown in \[1\]\./.test(t) && /References/.test(t) && /\[1\] Donald E\. Knuth\. The TeXbook\. Addison-Wesley, 1984, 1:2–3\./.test(t) && !/BibTeX is not run/.test(h) && !/newblock|penalty/.test(h), t.slice(0, 500));
  check("bbl-cite-links", /<a href="#bib-1">1<\/a>/.test(h) && /<li id="bib-1"/.test(h), h.slice(0, 600));
  check("bbl-asked", r.inputRefs.includes("paper.bbl"), r.inputRefs);
  check("bbl-jobname", engineInputs("/ex/My Paper.tex", new Map()).jobname === "My Paper" && engineInputs("/a/b/c.TEX", new Map()).jobname === "c" && engineInputs("/a/notes", new Map()).jobname === "notes", null);
  // (none beside it, or not read yet: the placeholder, as before; the host still asked)
  for (const [nm, known] of [["absent", new Map([["/ex/paper.bbl", { absent: true }]])], ["unread", new Map()]]) {
    const r0 = run(known), h0 = r0.chunks.join("");
    check("bbl-none-" + nm, /\[bibliography from refs\.bib: BibTeX is not run/.test(h0) && r0.inputRefs.includes("paper.bbl") && /class="missing">knuth84</.test(h0) && !r0.problems.some((p) => p.kind === "input"), plain(h0).slice(0, 300));
  }
  // (\jobname.bbl by its exact name, as pdflatex reads it: a paper.bbl.tex beside it is never read instead, nor alone;
  //  the host is asked for paper.bbl only)
  const SHADOW = "\\begin{thebibliography}{1}\n\\bibitem{knuth84} SHADOW_TEX.\n\\end{thebibliography}\n";
  const both = run(new Map([["/ex/paper.bbl.tex", { text: SHADOW }], ["/ex/paper.bbl", { text: BBL }]])), hb = both.chunks.join("");
  check("bbl-exact-both", /Donald E\. Knuth/.test(plain(hb)) && !/SHADOW_TEX/.test(hb), plain(hb).slice(0, 300));
  const only = run(new Map([["/ex/paper.bbl.tex", { text: SHADOW }], ["/ex/paper.bbl", { absent: true }]])), ho = only.chunks.join("");
  check("bbl-exact-only-tex", /BibTeX is not run/.test(ho) && !/SHADOW_TEX/.test(ho), plain(ho).slice(0, 300));
  const e0 = engineInputs("/ex/paper.tex", new Map()), eTop = engineInputs("/paper.tex", new Map());
  check("bbl-exact-wanted", JSON.stringify(e0.wanted(["paper.bbl"])) === JSON.stringify(["/ex/paper.bbl"]) && JSON.stringify(eTop.wanted(["paper.bbl"])) === JSON.stringify(["/paper.bbl"]) && e0.resolve("paper.bbl").why === "not read yet" && JSON.stringify(e0.wanted(["other.bbl"])) === JSON.stringify(["/ex/other.bbl.tex"]), [e0.wanted(["paper.bbl"]), eTop.wanted(["paper.bbl"]), e0.wanted(["other.bbl"])]);
  // (another document's .bbl is not this one's: \jobname is the .tex's own name)
  const rOther = run(new Map([["/ex/other.bbl", { text: BBL }], ["/ex/paper.bbl", { absent: true }]]));
  check("bbl-own-jobname", /BibTeX is not run/.test(rOther.chunks.join("")), null);
  // (no host inputs at all, as before)
  check("bbl-no-host", /BibTeX is not run/.test(new Engine().update(DOC, { cold: true }).chunks.join("")), null);
  // natbib, against pdflatex's output for the same source
  const NAT = (opts) => "\\documentclass{article}\n\\usepackage[" + opts + "]{natbib}\n\\begin{document}\nA \\cite{c,a}. B \\cite{a,b}. C \\cite{a,b,c}. D \\cite{d,a,b,c}. E \\cite[Thm.~2]{a}. F \\citep{a,c}. G \\citet{a}.\n\\begin{thebibliography}{9}\n\\bibitem[Ann(2001)]{a} A.\n\\bibitem[Bob(2002)]{b} B.\n\\bibitem[Cat(2003)]{c} C.\n\\bibitem[Dan(2004)]{d} D.\n\\end{thebibliography}\n\\end{document}\n";
  const nt = (opts) => plain(new Engine().update(NAT(opts), { cold: true }).chunks.join("")).replace(/\[\s*/g, "[").replace(/\s*\]/g, "]").replace(/\s*,\s*/g, ", ").replace(/\s*–\s*/g, "–");
  const sc = nt("numbers,sort&compress"), nu = nt("numbers");
  check("natbib-sort-compress", sc.includes("A [1, 3]. B [1, 2]. C [1–3]. D [1–4]. E [1, Thm. 2]. F [1, 3]. G Ann [1].") && /\[1\] ?A\. ?\[2\] ?B\./.test(sc), sc.slice(0, 200));
  check("natbib-numbers", nu.includes("A [3, 1]. B [1, 2]. C [1, 2, 3]. D [4, 1, 2, 3]. E [1, Thm. 2]. F [1, 3]. G Ann [1]."), nu.slice(0, 200));
  // (natbib's \citenum, \citetext, \citefullauthor, the capital forms, and its aliases: each line pdflatex's for this source,
  //  but "Élan", where natbib makes the letter after the accent the capital, "éLan")
  {
    const LINES = ["\\citenum{m,k}", "\\citenum{n,k,m}", "\\Citet{k}", "\\Citet*{k}", "\\Citep{k,n}", "\\Citep*[see][p.~5]{k,n}", "\\Citealt*[p.~2]{k}", "\\Citealp{k}", "\\Citeauthor{k}", "\\citefullauthor{k,n}", "\\citetext{see \\citealp{n}, or \\emph{better} \\citealp{k}}", "{\\defcitealias{n}{Local}}\\citetalias{n}", "\\defcitealias{n}{\\emph{Paper}~I}\\citetalias[p.~5]{n}", "\\citepalias[see][p.~5]{n}", "\\citepalias{n,k}", "\\citet[p.~5]{n,k}", "\\Citeauthor{m}", "\\citepalias{zz}"];
    const BIB = "\\begin{thebibliography}{9}\n\\bibitem[de~la~Cruz et~al.(2001)de~la~Cruz, Abe, and Li]{k} J.\n\\bibitem[{\\'e}lan(2002)]{m} S.\n\\bibitem[Smith(2003)]{n} S3.\n\\end{thebibliography}\n";
    const L = "de la Cruz, Abe, and Li", D = "de la Cruz et al.", U = "De la Cruz, Abe, and Li", C = "De la Cruz et al.";
    for (const [opts, want] of [
      ["numbers", ["2, 1", "3, 1, 2", D + " [1]", L + " [1]", "[1, 3]", "[see 1, 3, p. 5]", L + " 1, p. 2", "1", D, L + ", Smith", "[see 3, or better 1]", "(alias?)", "Paper I", "[see Paper I, p. 5]", "[Paper I, (alias?)]", "Smith [3], " + D + " [1, p. 5]", "élan", "[?]"]],
      ["numbers,sort&compress", ["1, 2", "1–3", D + " [1]", L + " [1]", "[1, 3]", "[see 1, 3, p. 5]", L + " 1, p. 2", "1", D, L + ", Smith", "[see 3, or better 1]", "(alias?)", "Paper I", "[see Paper I, p. 5]", "[(alias?), Paper I]", D + " [1], Smith [3, p. 5]", "élan", "[?]"]],
      ["authoryear", ["2; 1", "3; 1; 2", C + " (2001)", U + " (2001)", "(" + C + ", 2001; Smith, 2003)", "(see " + U + ", 2001; Smith, 2003, p. 5)", U + " 2001, p. 2", C + ", 2001", C, L + "; Smith", "(see Smith, 2003, or better " + D + ", 2001)", "(alias?)", "Paper I, p. 5", "(see Paper I, p. 5)", "(Paper I; (alias?))", "Smith (2003); " + D + " (2001, p. 5)", "Élan", "(?)"]],
      ["super", ["2;1", "3;1;2", D + "^{1}", L + "^{1}", "^{1;3}", "see ^{1;3} p. 5", L + "^{1}, p. 2", "^{1}", D, L + "; Smith", "see ^{3}, or better ^{1}", "(alias?)", "Paper I", "see ^{Paper I} p. 5", "^{Paper I;(alias?)}", "Smith^{3}; " + D + "^{1}, p. 5", "élan", "^{?}"]],
      ["super,square", { 10: "[see ^{3}, or better ^{1}]", 14: "^{[Paper I;(alias?)]}" }],
    ]) {
      const h = new Engine().update("\\documentclass{article}\n\\usepackage[" + opts + "]{natbib}\n\\begin{document}\n" + LINES.map((l, i) => "L" + i + ": " + l + " ;;").join("\n\n") + "\n" + BIB + "\\end{document}\n", { cold: true }).chunks.join("");
      const got = [...h.replace(/<sup>/g, "^{").replace(/<\/sup>/g, "}").replace(/<[^>]+>/g, "").replace(/[\s\u00a0]+/g, " ").matchAll(/L\d+: (.*?) ;;/g)].map((m) => m[1]);
      for (const [i, w] of Object.entries(want)) check("natbib-more-" + opts + "-" + i, got[i] === w, [LINES[i], got[i], w]);
    }
    const N = (b) => new Engine().update("\\documentclass{article}\n" + b, { cold: true }).chunks.join("").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    check("natbib-more-capital-not-in-markup", N("\\usepackage{natbib}\n\\begin{document}\nA \\Citet{b}, \\Citet{c}.\n\\begin{thebibliography}{9}\n\\bibitem[{\\em van} Li(2005)]{b} B.\n\\bibitem[{van der Berg}(2006)]{c} C.\n\\end{thebibliography}\n\\end{document}\n").startsWith("A van Li (2005), Van der Berg (2006)."), null);
    // (an alias is text: its macros, accents, fonts and citations; a label of its own under \citenum; "'T Hooft"; what
    //  \citetext holds not in a group of its own; its own \citetext and \defcitealias kept by a document that has them)
    const AB = "\\begin{thebibliography}{9}\n\\bibitem[Smith(2003)]{n} N.\n\\bibitem['t~Hooft(2001)]{k} K.\n\\end{thebibliography}\n", ZB = AB.replace("\\end{the", "\\bibitem[ABC]{z} Z.\n\\end{the");
    for (const [name, pre, body, bib, want] of [
      ["alias-macro", "\\newcommand{\\pone}{Paper I}\\usepackage{natbib}", "\\defcitealias{k}{\\pone}\\citetalias{k}, \\citepalias{k}.", AB, "Paper I, (Paper I)."],
      ["alias-fonts-accents", "\\usepackage{natbib}", "\\defcitealias{k}{\\textsc{Poincar\\'e} and Erd\\H{o}s}\\citepalias[see][p.~2]{k}.", AB, "(see Poincaré and Erdős, p. 2)."],
      ["alias-citation", "\\usepackage{natbib}", "\\defcitealias{k}{see \\citet{n}}\\citetalias{k}.", AB, "see Smith (2003)."],
      ["alias-in-math", "\\usepackage{natbib}", "$\\mbox{\\defcitealias{k}{Paper}\\citepalias{k}}$.", AB, "(Paper)."],
      ["alias-long", "\\usepackage{natbib}", "\\defcitealias{k}{" + "long ".repeat(300) + "end}\\citetalias{k}.", AB, "long ".repeat(300) + "end."],
      ["citenum-own-label", "\\usepackage[numbers]{natbib}", "\\citenum{z}, \\citenum{n}.", ZB, "ABC, 1."],
      ["capital-after-an-apostrophe", "\\usepackage{natbib}", "\\Citet{k}, \\citet{k}.", AB, "’T Hooft (2001), ’t Hooft (2001)."],
      ["citetext-not-a-group", "\\usepackage{natbib}", "\\citetext{a\\defcitealias{k}{X}} \\citetalias{k}.", AB, "(a) X."],
      ["own-citetext-before", "\\newcommand{\\citetext}[1]{OWN #1}\\newcommand{\\defcitealias}[2]{#1-#2}\\usepackage{natbib}", "\\citetext{k} \\defcitealias{a}{b}.", AB, "OWN k a-b."],
    ]) {
      const t = N(pre + "\n\\begin{document}\n" + body + "\n" + bib + "\\end{document}\n").replace(/<!--.*?-->/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&#x27;/g, "'"), got = t.slice(0, t.indexOf("References")).trim();
      check("natbib-more-" + name, name === "alias-in-math" ? /\(Paper\)/.test(got) && !/alias/.test(got) : got === want, got.slice(0, 200));
    }
    const nest = new Engine().update("\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n\\defcitealias{k}{see \\citet{n}}\\citetalias{k}.\n" + AB + "\\end{document}\n", { cold: true }).chunks.join("");
    check("natbib-more-no-link-in-a-link", /<a\b/.test(nest) && !/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/.test(nest), nest.slice(0, 200));
    // (the first letter, after a digit too; longnamesfirst's long list once, an alias's own)
    check("natbib-more-capital-after-a-digit", N("\\usepackage{natbib}\n\\begin{document}\n\\Citet{g}, \\citet{g}.\n\\begin{thebibliography}{1}\n\\bibitem[3d Group(2001)]{g} J.\n\\end{thebibliography}\n\\end{document}\n").replace(/<!--.*?-->/g, "").replace(/&nbsp;|\u00a0/g, " ").startsWith("3D Group (2001), 3d Group (2001)."), null);
    check("natbib-more-capital-after-punctuation", N("\\usepackage{natbib}\n\\begin{document}\n\\Citet{g}, \\Citet{h}.\n\\begin{thebibliography}{1}\n\\bibitem[\"van Li\"(2001)]{g} J.\n\\bibitem[~van Li(2001)]{h} J.\n\\end{thebibliography}\n\\end{document}\n").replace(/<!--.*?-->/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&quot;/g, '"').startsWith('"Van Li" (2001), Van Li (2001).'), null);
    check("natbib-more-raised-alias-in-revtex-unbracketed", /<sup>(?:<a[^>]*>)?One(?:<\/a>)?<\/sup> \(p\.(?:\u00a0|&nbsp;)5\)/.test(new Engine().update("\\documentclass{revtex4-2}\n\\defcitealias{k}{One}\\setcitestyle{super,square}\n\\begin{document}\n\\citepalias[see][p.~5]{k}\n" + AB + "\\end{document}\n", { cold: true }).chunks.join("")), null);
    const big = new Engine().update("\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n\\defcitealias{k}{" + "ab ".repeat(300) + "}\\citetalias{" + "k,".repeat(8000) + "k}\n" + AB + "\\end{document}\n", { cold: true }).chunks.join("").length;
    check("natbib-more-alias-bounded", big < 2e7, big);
    // (the classes that load natbib themselves, and settings in the document: each line pdflatex's, spaces aside)
    {
      const LN = ["\\Citet{k}", "\\Citep[see][p. 2]{k,m}", "\\citenum{k}", "\\citetext{see \\citealp{k}, or \\citealp{m}}", "\\citepalias{k}", "\\citepalias[see][p. 2]{k}", "\\citetalias[p. 2]{k}", "{\\setcitestyle{authoryear,square}\\citetext{a \\citenum{m}} \\Citet{k}}", "\\setcitestyle{numbers,curly}\\citetext{b \\citealp{m}} \\Citet{k} \\citenum{k}"];
      const off = [
        ["{revtex4-2}", "", "delaCruzetal.[1]", "[see1,2,p.2]", "1", "[see1,or2]", "[PaperI]", "[seePaperI,p.2]", "PaperI", "[a2]DelaCruzetal.[2001]", "{b2}delaCruzetal.{1}1"],
        ["[aps,rmp]{revtex4-2}", "", "DelaCruzetal.(2001)", "(seeDelaCruzetal.,2001;Smith,2003,p.2)", "1", "(seedelaCruzetal.,2001,orSmith,2003)", "(PaperI)", "(seePaperI,p.2)", "PaperI,p.2", "[a2]DelaCruzetal.[2001]", "{b2}delaCruzetal.{1}1"],
        ["[aps,prb]{revtex4-1}", "", "delaCruzetal.1", "1,2(p.2)", "1", "see1,or2", "PaperI", "PaperI(p.2)", "PaperI", "[a2]DelaCruzetal.[2001]", "{b2}delaCruzetal.{1}1"],
        ["{acmart}", "", "delaCruzetal.[1]", "[see1,2,p.2]", "1", "[see1,or2]", "[PaperI]", "[seePaperI,p.2]", "PaperI", "[a2]DelaCruzetal.[2001]", "{b2}delaCruzetal.{1}1"],
        ["{acmart}", "\\citestyle{acmauthoryear}", "DelaCruzetal.[2001]", "[seeDelaCruzetal.2001;Smith2003,p.2]", "1", "[seedelaCruzetal.2001,orSmith2003]", "[PaperI]", "[seePaperI,p.2]", "PaperI,p.2", "[a2]DelaCruzetal.[2001]", "{b2}delaCruzetal.{1}1"],
        ["[authoryear]{elsarticle}", "", "DelaCruzetal.(2001)", "(seeDelaCruzetal.,2001;Smith,2003,p.2)", "1", "(seedelaCruzetal.,2001,orSmith,2003)", "(PaperI)", "(seePaperI,p.2)", "PaperI,p.2", "[a2]DelaCruzetal.[2001]", "{b2}delaCruzetal.{1}1"]].flatMap(([cls, pre, ...want]) => {
        const src = "\\documentclass" + cls + "\n" + pre + "\n\\defcitealias{k}{Paper~I}\n\\begin{document}\n" + LN.map((l, j) => "Q" + j + "Q " + l + " ZZ\n\n").join("") + "\\begin{thebibliography}{3}\n\\bibitem[{de la Cruz et~al.(2001)de la Cruz, Abe, and Li}]{k} J.\n\\bibitem[{Smith(2003)}]{m} K.\n\\end{thebibliography}\n\\end{document}\n";
        const t = new Engine().update(src, { cold: true }).chunks.join(" ").replace(/<[^>]+>|&nbsp;|\s/g, "");
        return want.map((w, j) => [cls, LN[j], new RegExp("Q" + j + "Q(.*?)ZZ").exec(t)?.[1], w]).filter(([, , g, w]) => g !== w);
      });
      check("natbib-more-in-the-classes-that-load-it", off.length === 0, off);
    }
    // (settings with math, a font or braces of their own, wherever they are printed: each line pdflatex's, "." for a
    //  \cdot; and the note after \citeyearpar, once super)
    {
      const LB = "\\begin{thebibliography}{4}\n\\providecommand{\\natexlab}[1]{#1}\n\\bibitem[Ann(2000)]{a} J.\n\\bibitem[Bob(2001)]{b} K.\n\\bibitem[Doe(2001{\\natexlab{a}})]{c} L.\n\\end{thebibliography}\n";
      const line = (pre, body) => { const h = new Engine().update("\\documentclass{article}\n\\usepackage" + pre + "\n\\begin{document}\n" + body + " ZZ\n\n" + LB + "\\end{document}\n", { cold: true }).chunks.join(""); return h.slice(0, h.indexOf("ZZ")).replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/\\cdot|⋅|·/g, ".").trim(); };
      for (const [name, pre, body, want] of [
        ["citetext-math-bracket", "{natbib}", "\\setcitestyle{open={$|$},close={$!$}}\\citetext{see \\citealp{a}}", "|see Ann, 2000!"],
        ["citenum-math-separator", "{natbib}", "\\bibpunct{(}{)}{$\\cdot$}{n}{}{}\\citenum{a,b}", "1. 2"],
        ["alias-math-bracket", "{natbib}", "\\defcitealias{a}{P1}\\setcitestyle{open={$|$},close={$!$}}\\citepalias{a}", "|P1!"],
        ["paren-math-bracket", "{natbib}", "\\bibpunct{\\(|\\)}{\\(!\\)}{;}{a}{:}{,}\\citep{a}", "|Ann: 2000!"],
        ["note-tie-after-a-font", "{natbib}", "\\bibpunct[, \\textit{p.}~]{(}{)}{;}{a}{,}{,}\\citep[5]{a}", "(Ann, 2000, p. 5)"],
        ["mode-in-braces", "[numbers]{natbib}", "\\setcitestyle{{authoryear},{round}}\\citep{c}", "(Doe, 2001a)"],
        ["mode-in-braces-in-the-preamble", "[numbers]{natbib}\\setcitestyle{{authoryear}}", "\\citep{c}", "[Doe, 2001a]"],
        ["number-mode-in-braces", "{natbib}", "\\setcitestyle{{numbers}}\\citeyear{c}\\citep{c}", "2001(3)"],
        ["mode-inside-another-items-braces", "[authoryear]{natbib}", "\\setcitestyle{notesep={,numbers}}\\citep{c}, \\setcitestyle{round,{numbers,square}}\\citep{c}", "(Doe, 2001a), (Doe, 2001a)"],
        ["numbers-in-braces-with-others", "{natbib}", "\\setcitestyle{{round},{numbers}}\\citeyear{c}\\citep{c}", "2001(3)"],
        ["punctuation-in-math", "{natbib}", "\\bibpunct{\\(|\\)}{$!$}{;}{a}{:}{,}\\defcitealias{b}{Two}$\\mbox{\\citepalias{b}}$, $\\mbox{\\citep{b}}$", "\\mbox {\\text{$|$Two$!$}}, \\mbox {\\text{$|$Bob: 2001$!$}}"],
        ["punctuation-in-math-raised", "{natbib}", "\\setcitestyle{super,open={$|$},close={$!$},citesep={$+$}}$\\mbox{\\citep{a,b}}$", "\\mbox {\\text{$^{|1+2!}$}}"],
        ["settings-all-in-braces", "[numbers]{natbib}", "\\setcitestyle{{authoryear,round}}\\citep{c}", "(Doe, 2001a)"],
        ["mode-deep-in-braces", "{natbib}", "\\setcitestyle{notesep={,numbers,{{p}}}}\\citep{c}", "(Doe, 2001a)"],
        ["bibpunct-braces-in-the-mode", "{natbib}", "\\bibpunct{[}{]}{;}{{n}}{,}{,}\\citep{c}", "[Doe, 2001a]"],
        ["punctuation-control-words-raised", "{natbib}", "\\setcitestyle{super,open={$\\langle$},close={$\\rangle$},citesep={$\\cdot$}}\\defcitealias{a}{One}\\defcitealias{b}{Two}$\\mbox{\\citepalias{a,b}}$", "\\mbox {\\text{$^{\\langle One. Two\\rangle }$}}"],
        ["alias-key-twice", "{natbib}", "\\newcounter{p}\\defcitealias{a}{\\stepcounter{p}P\\arabic{p}}\\citepalias{a,a}, \\citetalias{a,z,a}", "(P1; P2), P3; ?; P4"],
        ["alias-keys-from-macros", "{natbib}", "\\newcommand{\\mykey}{a}\\defcitealias{\\mykey}{P}\\citetalias{a}, \\citetalias{\\mykey}", "P, P"],
        ["alias-text-under-super", "[super]{natbib}", "\\defcitealias{a}{First}\\defcitealias{b}{Second}\\citetalias{a,b} \\citepalias{a,b}", "First; Second First;Second"],
        ["yearpar-note-once-super", "{natbib}", "\\setcitestyle{super}\\citestyle{aa}\\citeyearpar[see][p.~5]{a,b}", "2000; 2001, p. 5"],
        ["yearpar-note-under-super", "{natbib}", "\\setcitestyle{super}\\citeyearpar[p.~5]{a,b}", "2000; 2001"],
      ]) { const got = line(pre, body); check("natbib-more-" + name, got === want, got); }
      // (an alias cited by a macro that isn't defined: no other alias's text is typeset for it, so nothing in one is cited)
      { const c = new Engine().update("\\documentclass{article}\\usepackage{natbib}\\begin{document}\\defcitealias{c}{\\citeauthor{c} model}\\citetalias{\\nokey}\\citep{b}\\bibliography{r}\\end{document}", { cold: true }).cites?.keys.join(); check("natbib-more-alias-unread-key-cites-nothing-else", c === "\\nokey,b", c); }
      // (past the last private character, a setting's text as it is)
      { const R = {}; (await import("./engine/natbib.mjs")).install(R, {}); const at = (n) => R.natText.call({ natKeys: new Map(), natOwn: { length: n, push() {} }, labelHtml: (s) => s }, "$x$"); check("natbib-more-settings-past-the-last-character", at(0xFFFD) === "\u{FFFFD}" && at(0xFFFE) === "$x$", [at(0xFFFD), at(0xFFFE)]); }
      // (thousands of different settings, each typeset once: every citation is there, in its own)
      const many = (n, f) => new Engine().update("\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n" + Array.from({ length: n }, (_, i) => f(i)).join("\n\n") + "\n\n" + LB + "\\end{document}\n", { cold: true }).chunks.join("");
      for (const [name, n, f] of [["open", 2100, (i) => "\\setcitestyle{open={$w_{7" + i + "}$}}\\citep{a}"], ["bibpunct", 400, (i) => "\\bibpunct[$n" + i + "$]{$a" + i + "$}{$b" + i + "$}{$c" + i + "$}{a}{$d" + i + "$}{$e" + i + "$}\\citep[5]{a}"]]) {
        setKatex((src) => "<i>" + src + "</i>"); const h = many(n, f), cited = (h.match(/href="#[^"]*">Ann/g) || []).length;
        check("natbib-more-many-settings-" + name, cited === n && (name !== "open" || (h.match(/<i>w_\{\d+\}<\/i><a/g) || []).length === n) && !/[\u{F0000}-\u{FFFFD}]/u.test(h), cited);
      }
      setKatex((src) => src);
    }
    check("natbib-more-own-citenum", N("\\newcommand{\\citenum}[1]{own #1}\n\\begin{document}\nA \\citenum{k}.\n\\end{document}\n") === "A own k.", null);
    check("natbib-more-cited", (await import("./bib.ts")).citedKeys(["\\Citet{a} \\citetext{see \\citealp{b}}, \\citenum{c}"]).keys.join() === "a,b,c", (await import("./bib.ts")).citedKeys(["\\Citet{a} \\citetext{see \\citealp{b}}, \\citenum{c}"]));
  }
  // (without natbib's numbers, a \bibitem's own label, as before)
  check("natbib-labels-kept", /\[Ann\(2001\)\]/.test(plain(new Engine().update(NAT("sort").replace("\\usepackage[sort]{natbib}", ""), { cold: true }).chunks.join(""))), null);
}
// ---- a \sage in a natbib label is run only where a citation prints it (code the reader can't see is never run)
{
  const seen = (opt, body, label) => new Engine().update(String.raw`\documentclass{article}\usepackage${opt}{natbib}\usepackage{sagetex}\begin{document}` + body + String.raw`\begin{thebibliography}{9}\bibitem[` + label + "]{a} A.\\end{thebibliography}\\end{document}", { cold: true }).sageItems.map((x) => x.err ?? "shown").join();
  const LONG = "Ann(2000)Ann and \\sage{2+3}", SHORT = "Ann\\sage{2+3}(2000)", YEAR = "Ann(\\sage{2+3}0)";
  const rows = [["", "\\citep{a}", LONG, "hidden"], ["", "\\citep*{a}", LONG, "shown"], ["", "\\citep{a} \\citet*{a}", LONG, "shown"], ["[longnamesfirst]", "\\citep{a}", LONG, "shown"], ["", "\\citet{a}", SHORT, "shown"], ["", "x", SHORT, "hidden"],
    ["", "\\citep{a}", YEAR, "shown"], ["", "$\\citep{a}$", SHORT, "shown"], ["", "\\title{\\citet{a}}x", SHORT, "hidden"], ["", "\\title{\\citet{a}}\\maketitle x", SHORT, "shown"],
    ["[numbers]", "\\citep{a}", SHORT, "hidden"], ["[numbers]", "\\citet{a}", SHORT, "shown"], ["[numbers]", "\\citet{a}", LONG, "hidden"], ["[numbers]", "\\citet*{a}", LONG, "shown"], ["[numbers]", "\\citet{a}", YEAR, "hidden"], ["[numbers]", "\\cite{a}", "A\\sage{1}", "shown"],
    ["[super]", "\\citep{a}", SHORT, "hidden"], ["[super]", "\\citet{a}", SHORT, "shown"],
    ...["", "[numbers]", "[super]"].flatMap((o) => [["\\citeauthor{a}", SHORT, "shown"], ["\\citeauthor{a}", LONG, "hidden"], ["\\citeauthor{a}", YEAR, "hidden"], ["\\citeauthor*{a}", LONG, "shown"], ["\\citeyear{a}", YEAR, "shown"], ["\\citeyear{a}", SHORT, "hidden"], ["\\citeyearpar{a}", YEAR, "shown"], ["\\citeyear*{a}", YEAR, "hidden"]].map((r) => [o, ...r])),
    ["", "\\defcitealias{a}{\\sage{2+3}}\\citetalias{a}", "Ann(2000)", "shown"], ["", "\\defcitealias{z}{\\sage{2+3}}\\citetalias{z}", "Ann(2000)", "hidden"], ["", "\\defcitealias{z}{\\sage{2+3}}$\\citepalias{z}$", "Ann(2000)", "hidden"],
    ["", "\\citealt{a}", SHORT, "shown"], ["", "\\citealp{a}", YEAR, "shown"], ["[numbers]", "\\citealp{a}", SHORT, "hidden"]];
  const bad = rows.filter(([o, b, l, want]) => seen(o, b, l) !== want);
  check("natbib-label-code-shown-or-hidden", bad.length === 0, bad.map((r) => [...r, seen(...r)]));
}

// ---- latex check: a problem in an \input file is reported at that file and its own line (and the main file's line it
// was read from, input_line), in reading order; text after the \input on the same line is the main file's again; the
// file named from the main file's folder, as the main file is named
{
  const { engineInputs } = await import("./inputs.ts");
  const { checkResult, checkText, inputFileName } = await import("./check.ts");
  const names = [["/sec/x.tex", "/main.tex", "main.tex", "sec/x.tex"], ["/paper/sec/x.tex", "/paper/main.tex", "paper/main.tex", "paper/sec/x.tex"],
    ["/shared/defs.tex", "/ex/doc.tex", "doc.tex", "../shared/defs.tex"], ["/a.tex", "/a/b/doc.tex", "doc.tex", "../../a.tex"], ["/w/sec/x.tex", "/w/main.tex", "/w/main.tex", "/w/sec/x.tex"]];
  const badN = names.filter(([k, d, f, want]) => inputFileName(k, d, f) !== want).map(([k, d, f, want]) => [k, d, f, want, inputFileName(k, d, f)]);
  check("check-input-file-name", badN.length === 0, badN);
  const MAIN = "\\documentclass{article}\n\\begin{document}\nA \\zza.\n\\input{part} \\zzb.\n\\zzc.\n\\end{document}\n";
  const known = new Map([["/ex/part.tex", { text: "One.\n\\zzd.\n\\input{nothere}\n\\input{sub/deep}\nTwo \\zze.\n" }], ["/ex/sub/deep.tex", { text: "\n\n\\zzf.\n" }],
    ["/ex/nothere.tex", { absent: true }], ["/ex/nothere", { absent: true }]]);
  const ei = engineInputs("/ex/main.tex", known), r = new Engine().update(MAIN, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, version: 1 } });
  const res = checkResult("main.tex", MAIN, { outcome: String(r.stats.outcome), beamer: false, problems: r.problems, frames: r.frames, sage: [] }, [], "/ex/main.tex");
  const got = res.problems.filter((p) => p.kind === "command" || p.kind === "input").map((p) => [p.name, p.file ?? "main.tex", p.line, p.input_line ?? null]);
  check("check-input-lines", JSON.stringify(got) === JSON.stringify([["zza", "main.tex", 3, null], ["zzd", "part.tex", 2, 4], ["nothere", "part.tex", 3, 4], ["zzf", "sub/deep.tex", 3, 4], ["zze", "part.tex", 5, 4], ["zzb", "main.tex", 4, null], ["zzc", "main.tex", 5, null]]), got);
  check("check-input-text", /^part\.tex:2: warning: \\zzd is not supported/m.test(checkText(res)) && /^sub\/deep\.tex:3: warning: \\zzf/m.test(checkText(res)) && /^main\.tex:4: warning: \\zzb/m.test(checkText(res)), checkText(res));
  // (without the main file's path: as before, every problem at the main file's line)
  const old = checkResult("main.tex", MAIN, { outcome: "ok", beamer: false, problems: r.problems, frames: [], sage: [] }, []);
  check("check-input-no-docpath", old.problems.every((p) => p.file === undefined && p.input_line === undefined) && old.problems.filter((p) => ["zzd", "zze", "zzf"].includes(p.name)).every((p) => p.line === 4), old.problems.map((p) => [p.name, p.line]));
}

// ---- latex check: a \documentclass whose class is neither TeX Live's nor a .cls beside the .tex is said, at its line
// (#5850: pdfLaTeX stops with "File `fubarnoclass.cls' not found"; check said "no problems"); a known class, with
// options or spaces, or one whose .cls is beside the .tex, says nothing, and a known one isn't asked of the host
{
  const { engineInputs } = await import("./inputs.ts");
  const { checkResult } = await import("./check.ts");
  const run = (src, known = new Map(), resolve = null) => {
    const ei = engineInputs("/ex/main.tex", known), r = new Engine().update(src, { cold: true, inputs: { files: ei.files, resolve: resolve ?? ei.resolve, version: 1 } });
    return { r, res: checkResult("main.tex", src, { outcome: String(r.stats.outcome), beamer: !!r.beamer, problems: r.problems, frames: r.frames, sage: [] }, [], "/ex/main.tex") };
  };
  const cls = (res) => res.problems.filter((p) => p.kind === "class");
  const BODY = "\n\\begin{document}Body.\\end{document}\n";
  const gone = new Map([["/ex/fubarnoclass.cls", { absent: true }]]);
  const miss = run("\\documentclass{fubarnoclass}" + BODY, gone);
  const p = cls(miss.res);
  check("check-class-missing", p.length === 1 && p[0].name === "fubarnoclass" && p[0].line === 1 && p[0].severity === "warning" && /File `fubarnoclass\.cls' not found/.test(p[0].message) && /fubarnoclass\.cls not found in /.test(p[0].message), miss.res.problems);
  check("check-class-asked-of-host", miss.r.inputRefs.includes("fubarnoclass.cls"), miss.r.inputRefs);
  // (on a later line, with options: that line)
  const later = cls(run("% a paper\n\\documentclass[11pt,a4paper]{fubarnoclass}" + BODY, gone).res);
  check("check-class-missing-line", later.length === 1 && later[0].line === 2, later);
  // (beside the .tex: found, nothing said)
  const here = run("\\documentclass{fubarnoclass}" + BODY, new Map([["/ex/fubarnoclass.cls", { text: "\\LoadClass{article}\n" }]]));
  check("check-class-local", cls(here.res).length === 0, here.res.problems);
  // (review of #10220, 3: a name in another case than the file beside it: found by its lower-case name, as kpathsea's
  //  case-folding finds it; 4: only a .cls.tex there is no class file (TeX looks for the name with its extension))
  const fold = run("\\documentclass{ReviewLocal}" + BODY, new Map([["/ex/ReviewLocal.cls", { absent: true }], ["/ex/reviewlocal.cls", { text: "\\LoadClass{article}\n" }]]));
  check("check-class-local-case", cls(fold.res).length === 0, fold.res.problems);
  const dotTex = cls(run("\\documentclass{reviewlocal}" + BODY, new Map([["/ex/reviewlocal.cls", { absent: true }], ["/ex/reviewlocal.cls.tex", { text: "\\LoadClass{article}\n" }]])).res);
  check("check-class-cls-tex-is-not-it", dotTex.length === 1 && dotTex[0].name === "reviewlocal", dotTex);
  // (8 and 1: said only when the host looked and found no file: not when it couldn't look (the .tex outside the folder
  //  the command runs in, the included files' bound reached), nor before it has looked)
  const noLook = [["outside", () => ({ why: "the .tex is outside the folder the command runs in" })], ["bound", null, new Map([["/ex/fubarnoclass.cls", { why: "too many included files (64)" }]])], ["not-yet", null, new Map()]]
    .map(([w, rs, kn]) => [w, cls(run("\\documentclass{fubarnoclass}" + BODY, kn ?? new Map(), rs).res)]).filter(([, ps]) => ps.length);
  check("check-class-only-when-absent", noLook.length === 0, noLook);
  // (1: the .cls is asked for only once no \input file is wanted, so it never takes an included file's place)
  {
    const ei = engineInputs("/ex/main.tex", new Map([["/ex/part01.tex", { text: "x" }]]));
    const w1 = ei.wanted(["reviewlocal.cls", "part01", "part02"]), w2 = ei.wanted(["reviewlocal.cls", "part01"]);
    check("check-class-asked-last", JSON.stringify(w1) === JSON.stringify(["/ex/part02.tex"]) && JSON.stringify(w2) === JSON.stringify(["/ex/reviewlocal.cls"]), [w1, w2]);
  }
  // (2: a name LaTeX expands (\documentclass{\whichclass}): not taken for a file name, nothing said or asked)
  const mac = run("\\def\\whichclass{article}\n\\documentclass{\\whichclass}" + BODY, new Map([["/ex/\\whichclass.cls", { absent: true }]]));
  check("check-class-macro", cls(mac.res).length === 0 && !mac.r.inputRefs.some((n) => n.endsWith(".cls")), [mac.res.problems, mac.r.inputRefs]);
  // (6: spaces as pdfLaTeX reads the name: a leading one dropped, a trailing one kept: "File `article .cls' not found")
  const sp = (c) => cls(run("\\documentclass{" + c + "}" + BODY, new Map([["/ex/article .cls", { absent: true }]])).res);
  check("check-class-spaces", sp(" article").length === 0 && sp("article ").length === 1 && sp(" article ").length === 1 && sp(" article ")[0].name === "article ", [sp("article "), sp(" article ")]);
  // (7: a \documentclass over several lines: said at the line it starts on)
  const multi = cls(run("\\documentclass[\n11pt\n]{fubarnoclass%\n}" + BODY, gone).res);
  check("check-class-multiline", multi.length === 1 && multi[0].line === 1, multi);
  // (5: names that are not TeX Live files aren't taken for its classes; the final round's seven, absent from TeX Live
  //  2025's catalog, where pdfLaTeX says "File `aastex631.cls' not found")
  const notTL = ["kaohandt", "aastex", "svjour3", "aastex631", "aa", "eptcs", "kaobook", "lipics-v2021", "oasics-v2021", "scrdoc"].filter((c) => cls(run("\\documentclass{" + c + "}" + BODY, new Map([["/ex/" + c + ".cls", { absent: true }]])).res).length !== 1);
  check("check-class-not-texlive", notTL.length === 0, notTL);
  // (TeX Live's: nothing said, nothing asked)
  const bad = [];
  for (const c of ["article", "report", "book", "amsart", "scrartcl", "memoir", "beamer", "revtex4-2", "IEEEtran", "acmart", " article", "[12pt]{article"]) {
    const src = (c.startsWith("[") ? "\\documentclass" + c + "}" : "\\documentclass{" + c + "}") + BODY, { r, res } = run(src);
    if (cls(res).length || r.inputRefs.some((n) => n.endsWith(".cls"))) bad.push([c, res.problems, r.inputRefs]);
  }
  check("check-class-known", bad.length === 0, bad);
}

// ---- envclose.ts (P1a): the close a "}" typed after \begin{X} adds, or none
{
  const at = (t) => [t.replace("|", ""), t.indexOf("|")];
  const ac = (t) => autoClose(...at(t));
  check("envclose-basic", ac("\\begin{itemize}|\n") === "\n\\end{itemize}", ac("\\begin{itemize}|\n"));
  check("envclose-indent-starred", ac("x\n  \\begin{align*}|") === "\n  \\end{align*}", ac("x\n  \\begin{align*}|"));
  check("envclose-trailing-blank-ok", ac("\\begin{enumerate}|   \nmore") === "\n\\end{enumerate}", null);
  check("envclose-not-before-text", ac("\\begin{itemize}|x") === null, null);
  check("envclose-not-a-comment", ac("% \\begin{itemize}|") === null && ac("a % b \\begin{x}|") === null, null);
  check("envclose-escaped-percent-is-not-a-comment", ac("50\\% \\begin{x}|") === "\n\\end{x}", ac("50\\% \\begin{x}|"));
  check("envclose-not-after-a-line-break", ac("a\\\\begin{x}|") === null && ac("\\\\\\begin{x}|") === "\n\\end{x}", [ac("a\\\\begin{x}|"), ac("\\\\\\begin{x}|")]);
  check("envclose-not-in-verbatim", ac("\\begin{verbatim}\n\\begin{x}|\n\\end{verbatim}") === null && ac("\\begin{sageblock}\n\\begin{x}|") === null, null);
  check("envclose-after-a-closed-verbatim", ac("\\begin{verbatim}\nv\n\\end{verbatim}\n\\begin{x}|") === "\n\\end{x}", null);
  check("envclose-existing-close-kept", ac("\\begin{x}|\n\n  \\end{x}") === null && ac("\\begin{x}|\n\\end{y}") === "\n\\end{x}", null);
  check("envclose-names-as-latex", ac("\\begin{foo2}|") === "\n\\end{foo2}" && ac("\\begin{foo-bar}|") === "\n\\end{foo-bar}" && ac("\\begin{foo:bar*}|") === "\n\\end{foo:bar*}" && ac("\\begin{a b}|") === null, [ac("\\begin{foo2}|"), ac("\\begin{foo-bar}|")]);
  check("envclose-commented-literal-is-text", ac("% \\begin{verbatim}\n\\begin{x}|") === "\n\\end{x}" && ac("a % b \\begin{lstlisting}\n\\begin{x}|") === "\n\\end{x}", ac("% \\begin{verbatim}\n\\begin{x}|"));
  check("envclose-escaped-literal-is-text", ac("\\\\begin{verbatim}\n\\begin{x}|") === "\n\\end{x}" && ac("\\\\\\begin{verbatim}\n\\begin{x}|") === null, [ac("\\\\begin{verbatim}\n\\begin{x}|"), ac("\\\\\\begin{verbatim}\n\\begin{x}|")]);
  // (DB3-P1A-2b: a % after an even run of backslashes starts a comment, after an odd run it is text: 0..5)
  {
    const got = [0, 1, 2, 3, 4, 5].map((k) => ac("\\".repeat(k) + "% \\begin{verbatim}\n\\begin{x}|"));
    check("envclose-comment-backslash-parity", JSON.stringify(got) === JSON.stringify(["\n\\end{x}", null, "\n\\end{x}", null, "\n\\end{x}", null]), got);
  }
  check("envclose-percent-inside-verbatim-is-text", ac("\\begin{verbatim}\n% \\end{verbatim}\n\\begin{x}|") === "\n\\end{x}", null);
  check("envclose-only-on-brace", autoClose("\\begin{x", 8) === null && ac("\\begin{x}{cc}|") === null && ac("\\end{x}|") === null, null);
}

// ---- doc.ts's readCapped (#656, the correctness review DOC656-FETCH-1): a published document's body read at most `max` bytes, chunk by
//      chunk, cancelled at the chunk that crosses it, never read whole first; Content-Length an early refusal only.
//      Each case: what it returns, how many chunks were pulled, and whether the stream was cancelled
{
  const { readCapped } = await import("./doc.ts");
  // (a body of `chunks` chunks of `size` bytes, its pulls counted, its cancel seen; `len`: a Content-Length to claim)
  const body = (chunks, size, len) => {
    const st = { pulled: 0, cancelled: false };
    const stream = new ReadableStream({
      pull(c) { if (st.pulled === chunks) return c.close(); st.pulled++; c.enqueue(new Uint8Array(size).fill(65)); },
      cancel() { st.cancelled = true; },
    }, { highWaterMark: 0 });
    return { st, r: new Response(stream, len === undefined ? {} : { headers: { "content-length": String(len) } }) };
  };
  const at = async (chunks, size, max, len) => { const b = body(chunks, size, len), got = await readCapped(b.r, max); return { n: got ? got.length : null, ...b.st }; };
  const exact = await at(4, 256, 1024), over = await at(4, 256, 1023);
  check("doc-read-capped-exact-and-one-over", exact.n === 1024 && exact.pulled === 4 && !exact.cancelled && over.n === null && over.pulled === 4 && over.cancelled, { exact, over });
  // (16 chunks of 1 MiB with no Content-Length, against 4 MiB: stopped at the 5th, cancelled, the rest never pulled)
  const chunked = await at(16, 2 ** 20, 4 * 2 ** 20);
  check("doc-read-capped-chunked-no-length", chunked.n === null && chunked.pulled === 5 && chunked.cancelled, chunked);
  // (a header that understates the body: counted, not trusted; one over the cap: refused before any pull; one exactly at
  //  it: read (the test review C5))
  const lies = await at(16, 2 ** 20, 4 * 2 ** 20, 1000), says = await at(16, 2 ** 20, 4 * 2 ** 20, 16 * 2 ** 20), atCap = await at(4, 256, 1024, 1024);
  check("doc-read-capped-false-and-oversize-header", lies.n === null && lies.pulled === 5 && lies.cancelled && says.n === null && says.pulled === 0 && says.cancelled && atCap.n === 1024 && !atCap.cancelled, { lies, says, atCap });
  // (the bytes kept, in order, across chunks; an empty body)
  const two = await readCapped(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2])); c.enqueue(new Uint8Array([3])); c.close(); } })), 3), none = await readCapped(new Response(null), 3);
  check("doc-read-capped-bytes", JSON.stringify(Array.from(two ?? [])) === "[1,2,3]" && none?.length === 0, [two, none]);
}

// ---- src/latex-cli.ts's removeTemp: the CLI's scratch folders (the browser's profile, a run's folder) removed, retried, and
//      never an error, so a render that worked isn't reported failed because a helper process still wrote into its
//      profile (a CI flake on #672: png_error "ENOTEMPTY, Directory not empty")
{
  const { removeTemp } = await import("../../src/latex-cli.ts");
  const { mkdtempSync, writeFileSync, existsSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  let opts = null, threw = false, ok;
  try { ok = removeTemp("/nowhere", (d, o) => { opts = o; const e = new Error("ENOTEMPTY: directory not empty"); e.code = "ENOTEMPTY"; throw e; }); } catch { threw = true; }
  check("cli-remove-temp-never-throws", !threw && ok === false && opts?.recursive === true && opts?.force === true && opts?.maxRetries > 0, { threw, ok, opts });
  const d = mkdtempSync(join(tmpdir(), "sb-rt-")); mkdirSync(join(d, "sub")); writeFileSync(join(d, "sub", "f"), "x");
  check("cli-remove-temp-removes", removeTemp(d) === true && !existsSync(d), existsSync(d));
  // (and every scratch folder of the CLI goes through it: no direct rmSync of the profile or a run's folder left)
  const src = (await import("node:fs")).readFileSync(new URL("../../src/latex-cli.ts", import.meta.url), "utf8");
  check("cli-remove-temp-used", !/rmSync\((tmp|profile)\b/.test(src) && (src.match(/removeTemp\((tmp|profile)\)/g) || []).length === 3, src.match(/rmSync\([a-z]+/g));
}

// ---- src/latex-cli.ts's loadWait: --png and --pdf wait for the browser's load by the HTML's size (a long article's 40 MB
//      took over 30 s to load on a busy computer, and the PDF failed), 30 s and 10 s per MiB begun, at most 600 s
{
  const { loadWait, LOAD_WAIT_MIN, LOAD_WAIT_PER_MIB, LOAD_WAIT_MAX } = await import("../../src/latex-cli.ts");
  const M = 2 ** 20, got = [0, 1, M, M + 1, 40 * M, 56 * M, 57 * M, 58 * M, 2 ** 31].map(loadWait);
  check("cli-load-wait-by-size", LOAD_WAIT_MIN === 30 && LOAD_WAIT_PER_MIB === 10 && LOAD_WAIT_MAX === 600 && JSON.stringify(got) === JSON.stringify([30, 40, 40, 50, 430, 590, 600, 600, 600]), got);
}

// ---- SageTeX's code arguments: read from the file, the code is the source between the braces (a backslash, a ~ or a
// run of spaces in it is Sage's), its line ends joined with one space; from a macro, the inline subset's rules still
{
  const sd = (b, pre = "") => "\\documentclass{article}\n\\usepackage{sagetex}\n" + pre + "\\begin{document}\n" + b + "\n\\end{document}\n";
  const its = (src) => new Engine().update(src).sageItems.map((x) => (x.err ? { mode: x.mode, err: x.err, name: x.name } : { mode: x.mode, code: x.code }));
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // (an agent's document, as it wrote it: a label with \sin in a Python string, and the call over three lines)
  const plot = its(sd("$f'(x) = \\sage{diff(sin(x^2), x)}$.\n\\begin{center}\n\\sageplot[width=0.9\\textwidth]{plot(sin(x^2), (x,\n-2*pi, 2*pi), axes_labels=['$x$', '$\\sin(x^2)$'],\n  gridlines=True)}\n\\end{center}"));
  check("sagetex-source-args-plot", eq(plot, [{ mode: "sage", code: "diff(sin(x^2), x)" }, { mode: "plot", code: "plot(sin(x^2), (x, -2*pi, 2*pi), axes_labels=['$x$', '$\\sin(x^2)$'], gridlines=True)" }]), plot);
  const kinds = its(sd("$\\sage{print('a\\nb')}$ $\\sage{'a  b'}$ $\\sage{~5}$ $\\sage{1 +\n   2}$ \\sage{\\left}"));
  check("sagetex-source-args-escapes-spaces-tilde-lines", eq(kinds.map((x) => x.code), ["print('a\\nb')", "'a  b'", "~5", "1 + 2", "\\left"]), kinds);
  // (where the text and TeX's reading could differ: a % comment, and an argument a macro made, keep the subset's rules)
  const pct = its(sd("$\\sage{7 % 3}$\n\n$\\sage{1}$"));
  const mac = its(sd("$\\x$", "\\newcommand{\\x}{\\sage{1+\\foo}}\n"));
  check("sagetex-source-args-comment-and-macro-keep-the-subset", pct[0].err === "par" && pct[1].code === "1" && eq(mac, [{ mode: "sage", err: "cs", name: "foo" }]), { pct, mac });
}

// ---- amsthm's \qedhere (issue 1800): in a proof, the end-of-proof symbol where it is, and not again at the proof's end:
// in a display, KaTeX's tag on the very row it is in (an align*'s first row, or its last, as amsthm places it); in a
// list item or the text, there; never sent to KaTeX (no math problem); a numbered display can't take it (said, the
// symbol at the proof's end); outside a proof, nothing. A proof without it: the symbol at its end, as before
{
  const doc = (body) => "\\documentclass{article}\n\\usepackage{amsthm}\n\\begin{document}\n" + body + "\n\\end{document}\n";
  const run = (body) => { const r = new Engine().update(doc(body)); return { h: r.chunks.join(""), problems: r.problems || [] }; };
  // (KaTeX's visible HTML only: its MathML, for screen readers, holds the symbol again)
  const seen = (h) => h.replace(/<span class="katex-mathml">[\s\S]*?<\/math><\/span>/g, "");
  const qeds = (h) => (h.match(/class="qed"/g) || []).length, tags = (h) => (seen(h).match(/\u25a0/g) || []).length;
  // (the tag's row: the vertical offset KaTeX gives the tag column's entry holding the symbol)
  const rowTop = (h0) => { const h = seen(h0), i = h.indexOf("\u25a0"); const t = [...h.slice(Math.max(0, i - 400), i).matchAll(/top:(-?[\d.]+)em/g)]; return t.length ? +t[t.length - 1][1] : null; };
  const noMath = (r) => !r.problems.some((p) => p.kind === "math" || p.kind === "command") && !/katex-error|qedhere/.test(r.h);
  const disp = run("\\begin{proof}\nIt follows that\n\\[ a = b. \\qedhere \\]\n\\end{proof}");
  check("qedhere-display", tags(disp.h) === 1 && qeds(disp.h) === 0 && /<div class="dmath">[\s\S]*\u25a0/.test(disp.h) && noMath(disp), { tags: tags(disp.h), qeds: qeds(disp.h), problems: disp.problems });
  const rows = (k) => run("\\begin{proof}\n\\begin{align*} a&=b" + (k === 0 ? " \\qedhere" : "") + " \\\\ c&=d \\\\ e&=f" + (k === 2 ? " \\qedhere" : "") + " \\end{align*}\n\\end{proof}");
  const r0 = rows(0), r2 = rows(2);
  check("qedhere-align-its-own-row", tags(r0.h) === 1 && tags(r2.h) === 1 && qeds(r0.h) + qeds(r2.h) === 0 && rowTop(r0.h) !== null && rowTop(r2.h) !== null && rowTop(r0.h) < rowTop(r2.h) - 1 && noMath(r0) && noMath(r2), { first: rowTop(r0.h), last: rowTop(r2.h) });
  const num = run("\\begin{proof}\n\\begin{align} a&=b \\\\ c&=d \\qedhere \\end{align}\n\\end{proof}");
  check("qedhere-numbered-display-said", tags(num.h) === 0 && qeds(num.h) === 1 && num.problems.some((p) => p.kind === "not-rendered" && /qedhere in a numbered display/.test(p.name)) && !/katex-error|qedhere/.test(num.h), { problems: num.problems });
  const list = run("\\begin{proof}\n\\begin{enumerate}\n\\item one\n\\item two \\qedhere\n\\end{enumerate}\n\\end{proof}");
  const li = list.h.lastIndexOf("<li"), q = list.h.indexOf('class="qed"');
  check("qedhere-list", qeds(list.h) === 1 && q > li && q < list.h.lastIndexOf("</li>") + 5 && !list.problems.some((p) => p.kind === "command"), { qeds: qeds(list.h), problems: list.problems });
  const plain = run("\\begin{proof}\nTrivial.\n\\end{proof}");
  check("qedhere-none-symbol-at-end", qeds(plain.h) === 1 && /Trivial\.[\s\S]*class="qed"/.test(plain.h), qeds(plain.h));
  const outside = run("Not a proof \\qedhere.\n\\[ x \\qedhere \\]");
  check("qedhere-outside-a-proof-nothing", qeds(outside.h) + tags(outside.h) === 0 && noMath(outside), { problems: outside.problems });
  const two = run("\\begin{proof}\n\\[ a \\qedhere \\]\n\\end{proof}\n\\begin{proof}\nAgain.\n\\end{proof}");
  check("qedhere-each-proof-its-own", tags(two.h) === 1 && qeds(two.h) === 1, { tags: tags(two.h), qeds: qeds(two.h) });
}

// ---- length registers met in the text (the census: \textwidth, \linewidth, \columnwidth and \baselineskip were grey
//      chips and problems in 36% of papers, each the argument of a command the preview didn't read): nothing shown and
//      nothing said for the length; the command that wasn't read is still said
{
  setKatex((src) => src);
  const run = (body) => new Engine().update("\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}\n");
  const names = (r) => r.problems.map((p) => p.kind + ":" + p.name);
  const a = run("A \\textwidth B \\linewidth C \\columnwidth D \\baselineskip E \\tabcolsep F.");
  check("length-registers-silent", a.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() === "A B C D E F." && !a.problems.length && !/class="unk"/.test(a.chunks.join("")), [a.chunks.join("").slice(0, 300), names(a)]);
  const b = run("\\resizebox{\\textwidth}{!}{X}");
  check("length-registers-the-command-still-said", names(b).includes("command:resizebox") && !names(b).some((n) => /textwidth/.test(n)), names(b));
  // (an unknown command of a length's look is still said: only LaTeX's own registers are silent)
  const c = run("\\textwidthx y");
  check("length-registers-only-latexs", names(c).includes("command:textwidthx"), names(c));
  // (a register's assignment in the text read whole, as TeX: a number and one unit keyword and its optional space, or a
  //  register, with plus/minus glue; LaTeX prints AB for each)
  const txt = (r) => r.chunks.join("").replace(/<[^>]+>/g, "").trim();
  for (const [k, b] of [["relax", "\\noindent A\\textwidth=10pt\\relax B"], ["space", "\\noindent A\\textwidth=10pt B"], ["glue", "\\noindent A\\parskip 4pt plus 1pt B"],
    ["register", "\\noindent A\\textwidth=\\linewidth B"], ["true", "\\noindent A\\hsize=3truecm B"],
    ["dimexpr", "\\noindent A\\textwidth=\\dimexpr.5\\linewidth-2pt\\relax B"], ["glueexpr", "\\noindent A\\parskip=\\glueexpr(1pt+2\\parskip)*3/2\\relax B"]]) {
    // (an expression ended by its \relax is read exactly now (the expander passes the \relax on): nothing said)
    const r = run(b), said = [];
    check("length-registers-assignment-" + k, txt(r) === "AB" && JSON.stringify(names(r)) === JSON.stringify(said), [txt(r), names(r)]);
  }
  // (an expression's end: the machine drops its \\relax, so \\dimexpr 10pt\\relax + 2pt B (LaTeX: A+ 2pt B) reads the same as
  //  \\dimexpr 10pt + 2pt\\relax B: said, never silent)
  const amb = run("\\noindent A\\textwidth=\\dimexpr 10pt\\relax + 2pt B"), ambg = run("\\noindent A\\parskip=\\glueexpr 10pt\\relax plus 2pt B");
  // (and in a glue's plus and minus parts: \\parskip=1pt plus \\dimexpr 2pt\\relax + 3pt B, LaTeX: A+ 3pt B)
  const tailP = run("\\noindent A\\parskip=1pt plus \\dimexpr 2pt\\relax + 3pt B"), tailM = run("\\noindent A\\parskip=1pt minus \\dimexpr 2pt\\relax + 3pt B");
  // (with the \relax passed on, each ends where TeX ends it, and prints what TeX prints; nothing said. A \glueexpr is a
  //  whole glue: the plus after it is text)
  check("length-registers-expr-end-said", txt(amb) === "A+ 2pt B" && txt(ambg) === "Aplus 2pt B" && txt(tailP) === "A+ 3pt B" && txt(tailM) === "A+ 3pt B"
    && ![amb, ambg, tailP, tailM].some((r) => names(r).some((n) => /lengthexpr/.test(n))), [txt(amb), txt(ambg), txt(tailP), txt(tailM), names(amb)]);
  // (the nesting, parentheses and nested expressions together, at most EXPR_DEPTH: past it the assignment isn't read and
  //  that is said; a nested \\dimexpr doesn't start the count again)
  const { EXPR_DEPTH } = await import("./engine/lengths.mjs");
  const nest = (open, n) => run("\\noindent A\\textwidth=\\dimexpr" + open.repeat(n) + "1pt" + ")".repeat(n) + "\\relax B");
  const okD = nest("(", EXPR_DEPTH - 1), overD = nest("(", EXPR_DEPTH), mixD = nest("\\dimexpr(", EXPR_DEPTH / 2 + 1);
  // (in a glue's plus part too: past the depth, refused and said; the amount before it read)
  const tailD = run("\\noindent A\\parskip=1pt plus \\glueexpr" + "(".repeat(EXPR_DEPTH) + "1pt" + ")".repeat(EXPR_DEPTH) + "\\relax B");
  const refused = (r) => r.problems.some((p) => p.kind === "expansion" && /nested more than 32 deep/.test(p.name));
  check("length-registers-expr-depth", EXPR_DEPTH === 32 && txt(okD) === "AB" && !refused(okD) && refused(overD) && refused(mixD) && !names(overD).some((x) => x.startsWith("lengthexpr")) && refused(tailD), [txt(okD), names(okD), names(overD), names(mixD), names(tailD)]);
  // (a register as an amount: its value isn't kept, so it is said, and the space is none)
  const kern = run("\\setlength{\\parindent}{20pt}\\noindent A\\kern\\parindent{}B"), hs = run("A\\hspace{\\parindent}B"), vs = run("A\\par\\vspace{-\\baselineskip}B");
  check("length-registers-amount-said", names(kern).includes("command:parindent") && names(hs).includes("command:parindent") && names(vs).includes("command:baselineskip"), [names(kern), names(hs), names(vs)]);
  // (scaled or signed, \\kern.5\\parindent and \\kern+\\parindent: said too, as LaTeX gives a 10pt and a 20pt gap; .5pt is
  //  a written amount, read)
  const sc = run("\\setlength{\\parindent}{20pt}\\noindent A\\kern.5\\parindent{}B"), sg = run("\\setlength{\\parindent}{20pt}\\noindent A\\kern+\\parindent{}B"), pt = run("\\noindent A\\kern.5pt B");
  check("length-registers-amount-scaled-signed", names(sc).includes("command:parindent") && names(sg).includes("command:parindent") && !pt.problems.length && /width:0\.50?pt/.test(pt.chunks.join("")), [names(sc), names(sg), names(pt)]);
  // (a \\dimen register's assignment reads no glue: \\textwidth=300pt Plus 1pt shows "Plus 1pt", as LaTeX prints it; a skip's
  //  does, whatever the keyword's case)
  const dg = run("\\noindent\\textwidth=300pt Plus 1pt for the border."), sk = run("\\noindent A\\parskip=3pt Plus 1pt B");
  check("length-registers-dimen-no-glue", txt(dg) === "Plus 1pt for the border." && !dg.problems.length && txt(sk) === "AB", [txt(dg), txt(sk)]);
  // (\\the\\textwidth: \\the said, and the text after the register stays, as LaTeX prints A345.0pt10pt B)
  const th = run("\\noindent A\\the\\textwidth 10pt B"), tht = th.chunks.join("").replace(/<[^>]+>/g, "");
  check("length-registers-the", names(th).includes("command:the") && /10pt B/.test(tht), [tht, names(th)]);
  // (\jot and the other standard registers: \Needspace{4\jot} says nothing, needspace's page-break hint taken silently,
  //  its argument with it)
  const ns = run("\\Needspace{4\\jot}X");
  check("length-registers-jot", JSON.stringify(names(ns)) === "[]", names(ns));
}

// ---- control return and control tab (the census: a backslash ending a line, \^^M, was a grey "\r" chip and a problem
//      in 18% of the papers): each is a space, as plain TeX and LaTeX define \^^M and \^^I, with LF and CRLF ends alike,
//      and in math KaTeX is given a space. TeX's text for each: "Hello world. Tab there."
{
  setKatex((src) => src);
  const doc = (body, nl) => ["\\documentclass{article}", "\\begin{document}", ...body, "\\end{document}", ""].join(nl);
  const text = (r) => r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (const [name, nl] of [["control-return-lf", "\n"], ["control-return-crlf", "\r\n"]]) {
    const r = new Engine().update(doc(["Hello\\", "world. Tab\\\tthere."], nl));
    check(name, text(r) === "Hello world. Tab there." && !r.problems.length && !/class="unk"/.test(r.chunks.join("")), [text(r), r.problems]);
  }
  // (a citation's note, read by its own path: [1, Hello world], as LaTeX prints it)
  for (const nl of ["\n", "\r\n"]) {
    const c = new Engine().update(doc(["See \\cite[Hello\\", "world]{k}.", "\\begin{thebibliography}{1}\\bibitem{k} K.\\end{thebibliography}"], nl));
    check("control-return-in-cite-note" + (nl === "\n" ? "-lf" : "-crlf"), /See \[ ?1 ?, Hello world\]\./.test(text(c)) && !c.problems.length, [text(c).slice(0, 120), c.problems]);
  }
  const m = new Engine().update(doc(["$a\\", "b$ end."], "\r\n"));
  check("control-return-in-math", !m.problems.length && !/\r/.test(m.chunks.join("")) && m.chunks.join("").includes("a\\ b"), [m.chunks.join("").slice(0, 300), m.problems]);
}

// ---- \^^M and \^^I (TeX's ^^ notation in a control sequence's name): control spaces, as plain TeX and LaTeX define them,
//      in text and math, and defined for \ifdefined and \let (#3583)
{
  setKatex((src) => '<span class="KI">' + src.replace(/[&<>]/g, "") + "</span>");
  const D = (b) => new Engine().update("\\documentclass{article}\n\\begin{document}\n" + b + "\n\\end{document}\n").chunks.join("").replace(/<[^>]+>/g, "");
  const tx = D("Hello\\^^Mworld. Tab\\^^Ithere. P\\^^0dQ.");
  check("caret-control-space-text", tx.includes("Hello world. Tab there. P Q.") && !tx.includes("^"), tx);
  const mx = D("$a\\^^Mb+c\\^^Id$");
  check("caret-control-space-math", mx.includes("a\\ b+c\\ d") && !mx.includes("^^"), mx);
  const ifd = D("[\\ifdefined\\\nyes\\else no\\fi]");
  check("return-control-space-ifdefined", ifd.includes("[yes]"), ifd);
  const lt = D("[\\let\\x=\\\n\\x Z]");
  check("return-control-space-let", lt.includes("[ Z]") && !lt.includes("\\x"), lt);
  // (the review's cases: ^^ read wherever the tokenizer reads, after skipped spaces, a comment's line end and a new
  //  line, in a definition's name as in its use, an encoded backslash, a decoded caret starting another ^^, an encoded
  //  letter in a control word; a verbatim's text keeps ^^ as written)
  const R = [
    ["\\def \\^^M{X}A\\^^MB", "AXB"], ["A%\n\\^^MB", "A B"], ["[\\ifdefined \\^^Myes\\else no\\fi]", "[yes]"], ["[\\let\\x \\^^I\\x Z]", "[ Z]"],
    ["\\def\\^^M{X}A^^5c^^MB", "AXB"], ["A\\^^5e^MB", "A B"], ["[\\def\\abc{X}\\^^61bc]", "[X]"], ["\\verb|a^^Mb|", "a^^Mb"],
  ];
  const bad = R.map(([d, want]) => [d, D(d)]).filter(([d, out], k) => !out.includes(R[k][1]));
  check("caret-notation-where-tex-reads-it", bad.length === 0, bad);
  const nl = D("$a\n\\^^Ib$");
  check("caret-control-space-math-after-newline", /a ?\\ b/.test(nl) && !nl.includes("^^"), nl);
}

// ---- a group's end closes an environment begun in it and not ended (IEEEtran's \linebreakand in \author): the rest of
//      the document stays the document's
{
  const D = (pre, b) => new Engine().update("\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n").chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const a = D("", "\\author{A\\begin{x} B}\\maketitle Body text.");
  check("unended-env-in-author-keeps-the-body", a.includes("Body text.") && /\bA\b/.test(a) && /\bB\b/.test(a), a);
  const b = D("\\makeatletter\\newcommand{\\lb}{\\end{@x}\\par\\begin{@x}}\\makeatother", "\\title{T}\\author{A\\lb B}\\maketitle Body text.");
  check("ieee-linebreakand-keeps-the-body", b.includes("Body text.") && b.includes("T"), b);
  const ch = new Engine().update("\\documentclass{article}\n\\begin{document}\n\\begin{center}{One\\end{center} Two} Three.\n\\end{document}\n").chunks.join("");
  const cen = /<div class="center">([\s\S]*?)<\/div><\/div>/.exec(ch)?.[1] ?? "";
  check("an-end-inside-a-group-still-closes-its-env", cen.includes("One") && !cen.includes("Two") && ch.includes("Two") && ch.includes("Three."), ch.slice(0, 300));
  // (review round 1: an environment begun in one argument and ended later stays open, as LaTeX keeps it)
  const B = (b) => new Engine().update("\\documentclass{beamer}\n\\begin{document}\n" + b + "\n\\end{document}\n").chunks.join("");
  const o1 = B("\\begin{frame}\n\\only<1>{\\begin{description}}\n\\item[Cat] Fluffy\\item[Dog] Spot\n\\only<1>{\\end{description}}\n\\end{frame}");
  check("env-begun-in-an-overlay-argument-keeps-its-items", /class="dlabel">Cat</.test(o1) && /class="dlabel">Dog</.test(o1), o1.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200));
  const o2 = B("\\begin{frame}Intro.\n{\\small\\begin{description}\n\\item[Cat] Fluffy\\begin{center}Mid\\only<1>{\\end{center}}\n\\item[Dog] Spot\\end{description}} After.\n\\end{frame}");
  check("env-ended-in-an-argument-leaves-the-outer-list-open", /class="dlabel">(<span class="sz-small">)?Cat</.test(o2) && /class="dlabel">(<span class="sz-small">)?Dog</.test(o2) && /<span class="sz-small">Spot</.test(o2) && o2.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").includes("Spot"), o2.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200));
}

// (#10927: a formula whose text says "katex-error" is no KaTeX error; a real one still is)
{
  const { default: katex } = await import("katex");
  setKatex((src, o) => katex.renderToString(src, o), katex.__renderToHTMLTree);
  const lit = new Engine().update("\\documentclass{article}\n\\begin{document}\nWords $\\texttt{katex-error}$ and $x$.\n\\end{document}\n");
  check("math-literal-katex-error-text-is-no-error", !lit.problems.some((p) => p.kind === "math") && lit.chunks.join("").includes("katex-error"), lit.problems);
  const bad = new Engine().update("\\documentclass{article}\n\\begin{document}\nWords $\\left( x$ more.\n\\end{document}\n");
  check("math-real-katex-error-still-said", bad.problems.some((p) => p.kind === "math"), bad.problems);
}

// ---- a theorem's counter set, added to or stepped by hand (issue #18761), each text pdflatex's
{
  const see = (b) => new Engine().update(String.raw`\documentclass{article}\usepackage{amsthm}\newtheorem{thm}{Theorem}\newtheorem{lem}[thm]{Lemma}\newtheorem{sub}{Sub}[section]\begin{document}` + b + String.raw`\end{document}`).chunks.join("").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ \./g, ".").trim();
  for (const [n, b, want] of [
    ["set", String.raw`\setcounter{thm}{6}\begin{thm}A\label{p}\end{thm} See \ref{p}. \begin{thm}B\end{thm}`, "Theorem 7. A See 7. Theorem 8. B"],
    ["add-shared", String.raw`\begin{thm}A\end{thm}\addtocounter{thm}{3}\begin{lem}B\end{lem}\addtocounter{thm}{-2}\begin{thm}C\end{thm}`, "Theorem 1. A Lemma 5. B Theorem 4. C"],
    ["step", String.raw`\stepcounter{thm}\begin{thm}A\end{thm}\refstepcounter{thm}\begin{lem}B\end{lem}`, "Theorem 2. A Lemma 4. B"],
    ["within", String.raw`\section{S}\setcounter{sub}{4}\begin{sub}A\end{sub}\section{T}\begin{sub}B\end{sub}`, "1 S Sub 1.5. A 2 T Sub 2.1. B"],
    ["global", String.raw`{\setcounter{thm}{20}}\begin{thm}A\end{thm}`, "Theorem 21. A"],
    ["shared-has-none", String.raw`\setcounter{lem}{4}\begin{lem}A\end{lem}`, "Lemma 1. A"], ["not-a-counter", String.raw`\setcounter{nope}{4}W`, "W"],
  ]) { const got = see(b); check("theorem-counter-" + n, got === want, got); }
}

// ---- a \label before anything numbered is defined and empty (issue #18760), as pdflatex prints it; one never made is "??"
{
  const h = new Engine().update(String.raw`\documentclass{article}\usepackage{amsmath,amsthm}\newtheorem*{sth}{Star}\begin{document}\label{p}See [\ref{p}], [\eqref{p}], [\ref{missing}]. \section{A}\begin{sth}Q\label{q}\end{sth}[\ref{q}]\end{document}`).chunks.join("").replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
  check("label-empty", h.includes("See [], [()], [??].") && h.includes("[1]"), h);
}

// ---- a \label in or after a display with no number (issues #18821, #18864): each pair \autoref, \ref as pdflatex prints it
{
  const see = (b, cls = "article") => new Engine().update(String.raw`\documentclass{${cls}}\usepackage{amsmath,hyperref}\begin{document}\section{A}\begin{equation}p\end{equation}\section{B}` + "\n" + b + String.raw` See [\autoref{s}] [\ref{s}]\end{document}`).chunks.join("").replace(/<math\b[\s\S]*?<\/math>/g, "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").replace(/^.*See /, "").trim();
  const E = (e, x, y = "") => String.raw`\begin{${e}}${x}\end{${e}}${y}`, L = String.raw`\label{s}`, sec = "[section 2] [2]", eq = "[Equation 2] [2]", un = "[??] [??]", N = String.raw`\notag`, Q = String.raw`\tag{Q}`;
  for (const [n, b, want] of [
    ["after-align-notag", E("align", "x" + N, L), sec], ["after-gather-notag", E("gather", "x" + N, L), sec], ["after-multline-notag", E("multline", "x" + N, L), sec], ["after-equation-nonumber", E("equation", String.raw`x\nonumber`, L), eq],
    ["after-align-second-notag", E("align", String.raw`x\\y` + N, L), eq], ["after-align-tag", E("align", "x" + Q, L), eq], ["after-equation-star-tag", E("equation*", "x" + Q, L), eq], ["after-bracket-tag", String.raw`\[x` + Q + String.raw`\]` + L, eq],
    ["in-align-star", E("align*", "x" + L), un], ["in-alignat-star", E("alignat*", "{2}x" + L), un], ["in-multline-star", E("multline*", "x" + L), un], ["in-align-notag", E("align", String.raw`y\\x` + N + L), un], ["in-align-star-other-row-tag", E("align*", "x" + Q + String.raw`\\y` + L), un],
    ["in-align-star-tag", E("align*", "x" + Q + L), "[Equation Q] [Q]"], ["in-align", E("align", "x" + L), eq], ["in-equation-notag", E("equation", "x" + N + L), eq], ["in-gather-second-notag", E("gather", String.raw`x\\y` + N + L), eq],
  ]) { const got = see(b).replace(/\[ /g, "[").replace(/ \]/g, "]"); check("label-display-" + n, got === want, got); }
  // (a \label of a row with no number goes to the next row with one: \ref{s} as pdflatex prints it)
  const ref = (b) => see(b).replace(/^.*\] \[/, "").replace(/\]$/, "").trim();
  for (const [n, b, want] of [
    ["next-row", E("align", "x" + L + N + String.raw`\\y\\z`), "2"], ["next-display", E("align*", "x" + L) + E("align", "y"), "2"], ["next-gather", E("align*", "x" + L) + E("gather", "y"), "2"], ["multline-star-then-align", E("multline*", "x" + L) + E("align", "y"), "2"],
    ["next-tag", E("align*", "x" + L + String.raw`\\y\tag{R}`), "R"], ["lost-to-its-own", E("align", "x" + L + N + String.raw`\\y\label{o}\\z`), "??"], ["lost-at-an-equation", E("align*", "x" + L) + E("equation", "y") + E("align", "z"), "??"], ["lost-at-a-bracket", E("align*", "x" + L) + String.raw`\[y\]` + E("align", "z"), "??"],
    ["gather-star-is-the-section", E("align*", "x" + L) + E("gather*", "y") + E("align", "z"), "2"],
  ]) { const got = ref(b); check("label-carried-" + n, got === want, got); }
}

// ---- beamer's enumerate (issue #17912): 1.1 and 1.1.1, a theme's, a [template]'s and the document's own, and \ref the
//      item's own number, each as pdflatex prints it
{
  const run = (pre, o1 = "", o2 = "", o3 = "", cls = "beamer") => new Engine().update(String.raw`\documentclass{${cls}}${pre}\begin{document}` + (cls === "beamer" ? String.raw`\begin{frame}` : "") + String.raw`\begin{enumerate}${o1}\item A\label{a}\begin{enumerate}${o2}\item B\item C\label{c}\begin{enumerate}${o3}\item D\label{d}\end{enumerate}\end{enumerate}\item F\end{enumerate} R \ref{a} \ref{c} \ref{d}` + (cls === "beamer" ? String.raw`\end{frame}` : "") + String.raw`\end{document}`).chunks.join("").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const S = (x) => String.raw`\setbeamertemplate{enumerate ${x}`;
  for (const [n, args, want] of [
    ["default", [""], "1. A 1.1 B 1.2 C 1.2.1 D 2. F R 1 2 1"], ["article", ["", "", "", "", "article"], "1. A (a) B (b) C i. D 2. F R 1 1b 1(b)i"],
    ["outer-template", ["", "[(a)]"], "(a) A (1).1 B (2).2 C (1).2.1 D (b) F R a 2 1"], ["inner-template", ["", "", "[(a)]"], "1. A (a) B (b) C (1).b.1 D 2. F R 1 b 1"], ["three-templates", ["", "[I.]", "[a)]", "[(i)]"], "I. A a) B b) C (i) D II. F R I b i"], ["braced-template", ["", "[{Case} 1:]"], "Case 1: A Case 1:.1 B"],
    ["overlay-template", ["", "[<1->][(a)]"], "(a) A"], ["Madrid", [String.raw`\usetheme{Madrid}`], "1 A 1 B 2 C 1 D 2 F R 1 2 1"], ["circle", [S("items}[circle]")], "1 A 1 B 2 C 1 D 2 F"], ["Madrid-default", [String.raw`\usetheme{Madrid}` + S("items}[default]")], "1. A 1.1 B"],
    ["own-subitem", [S(String.raw`subitem}{(\alph{enumii})}`)], "1. A (a) B (b) C 1.2.1 D 2. F"], ["own-item", [S(String.raw`item}{\Roman{enumi}.}`)], "I. A 1.1 B"], ["own-insert", [S(String.raw`subitem}{(\insertsubenumlabel)}`)], "1. A (1) B (2) C"],
  ]) { const got = run(...args); check("beamer-enumerate-" + n, got.includes(want), got); }
}

// ---- a counter set from another one's value (a theorem's, kept in a \newcounter and set back; an item's, the usual way to
// go on with a list), and beamer's enumerate labels from their own text ([\textbf{Case} 1:], a template with a colour):
// each line pdflatex's
{
  installBeamer(await import("./engine/beamer.mjs"));
  const bad = [];
  for (const [n, d, want] of [
    ["v1", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\begin{thm}x\\end{thm} \\setcounter{thm}{\\value{thm}}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 2. x Theorem 3. x"],
    ["v2", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\begin{thm}x\\end{thm} \\setcounter{thm}{\\arabic{thm}}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 2. x Theorem 3. x"],
    ["v3", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\begin{thm}x\\end{thm} \\setcounter{thm}{\\thethm}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 2. x Theorem 3. x"],
    ["restate", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\begin{thm}x\\end{thm} \\setcounter{old}{\\value{thm}}\\setcounter{thm}{0}\\begin{thm}x\\end{thm} \\setcounter{thm}{\\value{old}}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 2. x Theorem 1. x Theorem 3. x"],
    ["restate2", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\setcounter{old}{\\value{thm}}\\addtocounter{old}{3}\\setcounter{thm}{\\value{old}}\\begin{thm}x\\end{thm} \\setcounter{old}{7}\\setcounter{thm}{\\value{old}}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 5. x Theorem 8. x"],
    ["sec", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\section{A}\\section{B}\\setcounter{thm}{\\value{section}}\\begin{thm}x\\end{thm} ", "1A 2B Theorem 3. x"],
    ["add", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\addtocounter{thm}{\\value{thm}}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 3. x"],
    ["step", "A|\\newtheorem{thm}{Theorem}\\newcounter{old}\\begin{document}\n\\begin{thm}x\\end{thm} \\setcounter{old}{\\value{thm}}\\stepcounter{old}\\stepcounter{old}\\setcounter{thm}{\\value{old}}\\begin{thm}x\\end{thm} ", "Theorem 1. x Theorem 4. x"],
    ["mac", "A|\\newtheorem{thm}{Theorem}\\newcommand{\\thestart}{4}\\begin{document}\n\\setcounter{thm}{\\thestart}\\begin{thm}x\\end{thm} \\setcounter{section}{\\thestart}\\section{S}", "Theorem 5. x 5S"],
    ["enum", "A|\\newcounter{sv}\\begin{document}\n\\begin{enumerate}\\item a\\item b\\setcounter{sv}{\\value{enumi}}\\end{enumerate}\\begin{enumerate}\\setcounter{enumi}{\\value{sv}}\\item c\\end{enumerate}", "1. a 2. b 3. c"],
    ["enum2", "A|\\newcounter{sv}\\begin{document}\n\\begin{enumerate}\\item a\\begin{enumerate}\\item b\\item b\\setcounter{sv}{\\value{enumii}}\\end{enumerate}\\item c\\begin{enumerate}\\setcounter{enumii}{\\value{sv}}\\item d\\end{enumerate}\\end{enumerate}", "1. a (a) b (b) b 2. c (c) d"],
    ["enum3", "A|\\begin{document}\n\\begin{enumerate}\\item a\\setcounter{enumi}{\\value{enumi}}\\item b\\addtocounter{enumi}{2}\\item c\\end{enumerate}", "1. a 2. b 5. c"],
    ["o1", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[\\textbf{Case} 1:]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "Case 1: P Case 2: Q Case 1:.1 R"],
    ["o2", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[\\color{red}(a)]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "(a) P (b) Q (1).1 R"],
    ["o3", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[\\arabic{enumi}.]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1. P 2. Q 2..1 R"],
    ["o4", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[\\{1\\}]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "{1} P {2} Q {1}.1 R"],
    ["o5", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[Part (a)]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "Part (a) P Pbrt (b) Q P1rt (1).1 R"],
    ["o6", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[(1a)]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "(aa) P (bb) Q (11).1 R"],
    ["o7", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "P Q .1 R"],
    ["o8", "B|\\begin{document}\n\\begin{frame}\\begin{enumerate}[\\textcolor{blue}{Step 1}]\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "Step 1 P Step 1 Q Step 1.1 R"],
    ["t1", "B|\\setbeamertemplate{enumerate item}{\\color{red}\\insertenumlabel}\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1 P 2 Q 2.1 R"],
    ["t2", "B|\\setbeamertemplate{enumerate items}{\\textbf{\\insertenumlabel)}}\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1) P 2) Q 2) R"],
    ["t3", "B|\\setbeamertemplate{items}[circle]\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1 P 2 Q 1 R"],
    ["t4", "B|\\setbeamertemplate{items}[default]\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1. P 2. Q 2.1 R"],
    ["t5", "B|\\setbeamertemplate{enumerate item}{(\\insertenumlabel)}\\usetheme{Madrid}\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1 P 2 Q 1 R"],
    ["t6", "B|\\usetheme{Madrid}\\usetheme{default}\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1 P 2 Q 1 R"],
    ["t9", "B|\\setbeamertemplate{enumerate subitem}{\\insertenumlabel--\\insertsubenumlabel}\\begin{document}\n\\begin{frame}\\begin{enumerate}\\item P\\item Q\\begin{enumerate}\\item R\\end{enumerate}\\end{enumerate}\\end{frame}", "1. P 2. Q 2–1 R"],
  ]) {
    const got = new Engine().update(d.replace("A|", "\\documentclass{article}\\usepackage{amsthm}").replace("B|", "\\documentclass{beamer}") + "\n\\end{document}\n", { cold: true }).chunks.join("").replace(/<(?=\/?(?:li|p|div|section|h\d|ol|ul))[^>]*>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replace(/ 1 \/ 1 *$/, "").trim();
    if (got !== want) bad.push([n, got, want]);
  }
  check("counters-from-values-and-enumerate-labels", bad.length === 0, bad);
  const dd = new Engine().update("\\documentclass{article}\\usepackage{amsmath}\\begin{document}\\begin{align*}a\\label{x}\\end{align*}$$c$$\\begin{align}d\\end{align} R [\\ref{x}]\\end{document}", { cold: true }).chunks.join("").replace(/<[^>]+>/g, "");
  check("carried-label-past-a-dollar-display", dd.includes("R [1]"), dd.slice(-60));
}

// (#9164: two titles, each with its own \maketitle: each as its fields are there. Expected values are pdfLaTeX's, but
//  that memoir, beamer and titling list a title's notes again with the next one's, here once; what
//  follows the first title is by class: a second title in beamer, memoir, KOMA's and llncs; its words as text in article,
//  report, book and the AMS classes, whose \maketitle ends the title commands; nothing in IEEEtran and proc)
{
  const two = "\\title{First\\thanks{t1}}\\author{A. One\\thanks{a1}}\\date{May 1}\\maketitle Body one.\\footnote{f1} \\title{Second\\thanks{t2}}\\author{B. Two}\\date{May 2}\\maketitle Body two.\\footnote{f2}";
  const R = (cls, body, opt = "") => new Engine().update("\\documentclass" + opt + "{" + cls + "}\n\\begin{document}\n" + body + "\n\\end{document}\n");
  const words = (r) => r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), blocks = (r) => r.chunks.join("").split('class="titleblock"').length - 1;
  for (const [c, t2, d1, d2] of [["memoir", "†", "May 1", "May 2"], ["scrartcl", "∗", "May 1", "May 2"], ["llncs", "∗", "No Institute Given", "No Institute Given"]]) {
    const r = R(c, two), w = words(r);
    check("two-titles-" + c, blocks(r) === 2 && w === "First ∗ A. One † " + d1 + " Body one. 1 ∗ t1 † a1 1 f1 Second " + t2 + " B. Two " + d2 + " Body two. 1 " + t2 + " t2 1 f2", w);
  }
  for (const [c, o] of [["article", ""], ["article", "[titlepage]"], ["report", ""], ["book", ""]]) {
    const r = R(c, "\\title{First}\\author{A. One}\\date{May 1}\\maketitle Body one. \\title{Second\\thanks{t2}}\\author{B\\and C}\\date{May 2}\\maketitle Body two.", o), w = words(r);
    check("two-titles-words-as-text-" + c + o, blocks(r) === 1 && w === "First A. One May 1 Body one. Secondt2B CMay 2Body two." && !r.problems.length, [w, r.problems]);
  }
  const am = R("amsart", "\\title{First}\\author{A}\\maketitle Body. \\keywords{kw}\\subjclass{11A}\\thanks{late}\\date{May 3} More.");
  check("amsart-title-commands-after-maketitle", words(am) === "First A Body. kw11Alate More.", words(am));
  for (const c of ["IEEEtran", "proc"]) { const r = R(c, two); check("two-titles-first-only-" + c, blocks(r) === 1 && /First/.test(words(r)) && !/Second|B\. Two/.test(words(r)) && /Body two/.test(words(r)), words(r)); }
  const bm = R("beamer", "\\title{First}\\author{A. One}\\date{May 1}\\maketitle\\title{Second}\\maketitle\\begin{frame}\\titlepage\\end{frame}");
  const bt = [...bm.chunks.join("").matchAll(/class="title">([^<]*)<\/div><div class="author"><span class="auth">([^<]*)/g)].map((m) => m[1] + "/" + m[2]).join();
  check("two-titles-beamer-a-field-not-given-again-is-kept", bt === "First/A. One,Second/A. One,Second/A. One", bt);
  // (what the text after one title may still give: llncs's \keywords, in its abstract; a \thanks, by class; titling, whose
  //  \maketitle ends nothing)
  for (const [n, c, body, want] of [
    ["llncs-keywords", "llncs", "\\title{T}\\author{A}\\date{D}\\maketitle\\begin{abstract}Abs.\\keywords{kw1 \\and kw2}\\end{abstract}Body.", "T A No Institute Given Abstract Abs. Keywords: kw1 · kw2 Body."],
    ["ieeetran-thanks", "IEEEtran", "\\title{T}\\author{A}\\maketitle Body.\\thanks{Funded.} More \\title{U\\thanks{q}}.", "T A Body.Funded. More ."],
    ["tufte-thanks", "tufte-handout", "\\title{T}\\author{A}\\date{D}\\maketitle Body.\\thanks{Funded.} More.", "T A D Body. 1 More. 1 Funded."],
    ["titling", "article", "\\usepackage{titling}\\title{First}\\author{A}\\date{D}\\maketitle One. \\title{Second}\\author{B}\\date{E}\\maketitle Two.", "First A D One. Second B E Two."],
    ["titling-ieeetran", "IEEEtran", "\\usepackage{titling}\\title{First}\\author{A}\\date{D}\\maketitle One. \\title{Second}\\author{B}\\date{E}\\maketitle Two.", "First A D One. Second B E Two."],
    ["titling-amsart", "amsart", "\\usepackage{titling}\\title{First}\\author{A}\\date{D}\\maketitle One. \\title{Second}\\author{B}\\date{E}\\maketitle Two.", "First D One. Second E Two."],
    ["amsart-and", "amsart", "\\title{T}\\author{A}\\keywords{red \\and blue}\\maketitle \\keywords{green \\and black} \\author{B \\and C}", "T A green and black B and C Key words and phrases. red and blue."],
    ["proc-no-date", "proc", "\\title{T}\\author{A}\\date{D}\\maketitle Body.", "T A Body."],
    ["llncs-fields-cleared", "llncs", "\\title{T}\\author{A}\\institute{N}\\maketitle One. \\title{U}\\maketitle Two. \\author{B}\\maketitle", "T A N One. U No Author Given No Institute Given Two. No Title Given B No Institute Given"],
    ["llncs-loose-notes", "llncs", "\\title{T}\\author{A}\\institute{N}Pre\\thanks{early}\\maketitle X\\thanks{late}\\title{U\\thanks{u}}\\author{B}\\institute{M}\\maketitle Y", "Pre 1 T A N X 1 ∗ early U ∗ B M Y ∗ late ∗ u"],
    ["scrartcl-loose-notes", "scrartcl", "\\title{T\\thanks{t}}\\author{A}\\date{}\\maketitle X\\thanks{late}\\footnote{body}\\title{U\\thanks{u}}\\maketitle Y\\footnote{g}", "T ∗ A X 1 2 ∗ t 2 body ∗ late U ∗ A Y 1 ∗ u 1 g"],
    ["article-loose-notes", "article", "Pre\\thanks{l1} P\\thanks{l2}\\title{T\\thanks{t}}\\author{A\\thanks{a}}\\date{D}\\maketitle Body\\footnote{f}", "Pre 1 P 2 T ‡ A § D Body 1 ∗ l1 † l2 ‡ t § a 1 f"],
    ["report-footnote-first", "report", "X\\footnote{x}\\title{T\\thanks{t}}\\author{A}\\date{D}\\maketitle Y\\footnote{y}", "X 1 1 x T 2 A D 2 t Y 1 1 y"],
    ["beamer-notes", "beamer", "\\title{T\\thanks{t}}\\subtitle{S\\thanks{s}}\\author{A\\thanks{a}}\\institute{I\\thanks{i}}\\date{D\\thanks{d}}\\maketitle\\title{U}\\maketitle", "T 1 S 2 A 3 I 4 D 5 1 t 2 s 3 a 4 i 5 d U S 6 A 7 I 8 D 9 6 s 7 a 8 i 9 d"],
    ["authblk-notes", "article", "\\usepackage{authblk}\\title{T\\thanks{t}}\\author[1]{A\\thanks{a}}\\date{}\\maketitle B\\footnote{f}", /T ∗ .*∗ t † a 1 f$/],
    ["scrartcl-publishers-note", "scrartcl", "\\title{T\\thanks{t}}\\author{A}\\date{}\\publishers{P\\thanks{p}}\\maketitle B\\footnote{f}", /∗ t † p 1 f$/],
    ["llncs-anonymous", "llncs", "\\title{T}\\author{Anonymous}\\institute{}\\maketitle Body.", "T Anonymous Body."],
    ["paper-footnote-first", "paper", "X\\footnote{x}\\title{T\\thanks{t}}\\author{A}\\date{D}\\maketitle Y\\footnote{y}", "X 1 T ∗ A D Y 1 ∗ t 1 x 1 y"],
    ["acmart-abstract-footnote", "acmart", "\\title{T}\\author{A}\\begin{abstract}Abs\\footnote{x}\\end{abstract}\\maketitle Y\\footnote{y}", /Y 2 1 x 2 y$/],
    ["tufte-notes", "tufte-handout", "X\\footnote{x}\\title{T\\thanks{t}}\\author{A\\thanks{a}}\\date{D}\\maketitle Y\\footnote{y}", "X 1 T 2 A 3 D Y 4 2 t 3 a 1 x 4 y"],
    ["beamer-footer-no-mark", "beamer", "\\usetheme{Madrid}\\title{T\\thanks{t}}\\author{A\\thanks{a}}\\date{D}\\maketitle", /^T 1 A 2 D 1 t 2 a A T D 1 \/ 1$/],
    ["footnotes-in-title-fields", "article", "\\title{T\\thanks{g}\\footnote{t}}\\author{A\\footnote{email}}\\date{}\\maketitle X\\footnote{body}", "T ∗ † A ‡ X 1 ∗ g † t ‡ email 1 body"],
    ["footnotes-in-title-fields-title-page", "report", "\\title{T\\footnote{t}}\\author{A\\footnote{a}}\\date{D}\\maketitle X\\footnote{body}", "T 1 A 2 D 1 t 2 a X 1 1 body"],
    ["footnotes-in-title-fields-beamer", "beamer", "\\title{T\\footnote{t}}\\author{A\\footnote{a}}\\date{D}\\maketitle\\begin{frame}X\\footnote{body}\\end{frame}", "T 1 A 2 D 1 t 2 a X 3 3 body"],
    ["titling-amsart-no-date", "amsart", "\\usepackage{titling}\\title{First}\\author{Alpha}\\maketitle Body.", "First Body."],
    ["titling-llncs", "llncs", "\\usepackage{titling}\\title{First}\\author{Alpha}\\date{}\\maketitle One.\\title{Second}\\maketitle Two.", "First Alpha One. Second Alpha Two."],
    ["scrartcl-publishers-mark", "scrartcl", "\\title{T}\\author{A}\\date{D\\thanks{day}}\\publishers{P\\thanks{pub}}\\maketitle X", /P † .*D ∗ .*∗ day † pub$/],
    ["footnotemark-in-a-title-field", "article", "\\title{T}\\author{A\\footnote{e}\\and B\\footnotemark}\\date{}\\maketitle X\\footnote{body}", "T A ∗ B † X 1 ∗ e 1 body"],
    // (\footnotemark[n]: n as the class marks its title's notes, whichever notes there are, and nothing counted; pdfLaTeX's)
    ...[["article", "\u2217", "\u2020", 1], ["scrartcl", "\u2217", "\u2020", 1], ["report", "1", "2", 1], ["book", "1", "2", 1], ["proc", "\u2217", "\u2020", 1], ["beamer", "1", "2", 3]].flatMap(([c, a, b, f]) => {
      const T = (x) => "\\title{T}\\author{" + x + "}\\date{}" + (c === "beamer" ? "\\begin{frame}\\titlepage\\end{frame}\\begin{frame}X\\footnote{body}\\end{frame}" : "\\maketitle X\\footnote{body}");
      const N = " " + a + " g1 " + b + " g2 ", end = (/^(report|book)$/.test(c) ? N + "X 1" : c === "beamer" ? N + "X 3" : " X 1" + N.trimEnd()) + " " + f + " body";
      return [["mid", "A\\footnote{g1}\\and B\\footnotemark[2]\\and C\\footnote{g2}", [a, b, b]], ["later", "A\\footnotemark[2]\\and B\\footnote{g1}\\and C\\footnote{g2}", [b, a, b]], ["same", "A\\thanks{g1}\\and B\\footnotemark[1]\\and C\\thanks{g2}", [a, a, b]]]
        .map(([n, x, m]) => ["footnotemark-n-" + n + "-" + c, c, T(x), "T A " + m[0] + " B " + m[1] + " C " + m[2] + end]);
    }),
    ["footnotemark-n-in-title-and-date", "article", "\\title{T\\thanks{t}}\\author{A\\footnotemark[1]\\and B\\footnotemark[0]}\\date{D\\footnotemark[2]}\\maketitle X\\footnote{body} Y\\footnotemark[1] Z\\footnotemark[7]", "T \u2217 A \u2217 B D \u2020 X 1 Y 1 Z 7 \u2217 t 1 body"],
    ["ref-to-the-second-titles-note", "beamer", "\\title{T}\\author{A\\footnote{e}}\\date{}\\begin{frame}\\titlepage\\end{frame}\\title{U}\\author{B\\footnote{g\\label{grant}}}\\begin{frame}\\titlepage\\end{frame}\\begin{frame}See \\ref{grant}\\end{frame}", /U B 2 .*2 g .*See 2$/],
    ["ref-to-a-title-note", "article", "\\title{T}\\author{A\\thanks{e\\label{eq}}\\and B\\footnotemark[1]}\\date{}\\maketitle X\\footnote{body} see \\ref{eq}", /see ∗ ∗ e 1 body$/],
    ["footnote-in-revtex-title", "revtex4-2", "\\title{T\\footnote{n}}\\author{A}\\maketitle X", /^T 1 A X 1 n$/],
    ["authblk-affil-note-order", "article", "\\usepackage{authblk}\\title{T}\\author{A\\thanks{an}}\\affil{I\\thanks{in}}\\date{D\\thanks{dn}}\\maketitle X", /D ‡ X ∗ an † in ‡ dn$/],
    ["titling-llncs-no-institute", "llncs", "\\usepackage{titling}\\title{F}\\date{}\\maketitle X", "F No Author Given X"],
    ["scrartcl-loose-then-second", "scrartcl", "\\title{T}\\author{A}\\date{D}\\maketitle X\\thanks{loose}\\title{U\\footnote{u}}\\maketitle Y\\footnote{b}", /∗ loose U ∗ A D Y 1 ∗ u 1 b$/],
    ["beamer-date-only", "beamer", "\\title{}\\date{D}\\maketitle\\title{U}\\maketitle\\title{}\\date{}\\maketitle\\institute{I}\\maketitle", "D U D I"],
  ]) {
    const pk = /^\\usepackage\{\w+\}/.exec(body)?.[0] ?? "", pre = pk && pk + "\n", rest = body.slice(pk.length);
    const w = words(new Engine().update("\\documentclass{" + c + "}\n" + pre + "\\begin{document}\n" + rest + "\n\\end{document}\n"));
    check("after-the-title-" + n, want.test ? want.test(w) : w === want, w);
  }
  // (a \maketitle in the preamble, \patchcmd's, is not the first title)
  for (const c of ["article", "report", "IEEEtran", "scrartcl", "amsart"]) {
    const w = words(new Engine().update("\\documentclass{" + c + "}\n\\usepackage{etoolbox}\n\\patchcmd{\\maketitle}{x}{y}{}{}\n\\title{First}\\author{Ann}\\date{}\n\\begin{document}\n\\maketitle Body.\n\\end{document}\n"));
    check("a-maketitle-in-the-preamble-" + c, w === "First Ann Body.", w);
  }
  // (a \sage in a \thanks after memoir's title isn't printed, so it isn't counted as shown)
  const sg = R("memoir", "\\title{T\\thanks{n}}\\author{A}\\maketitle Body.\\thanks{\\sage{5}}"), sn = R("memoir", "\\title{T\\thanks{n \\sage{5}}}\\author{A}\\maketitle Body.");
  check("after-the-title-hidden-sage", sg.sageItems.length === 1 && sg.sageItems[0].err === "hidden" && sn.sageItems.length === 1 && sn.sageItems[0].err !== "hidden", [sg.sageItems.map((x) => x.err), sn.sageItems.map((x) => x.err)]);
  // (a \\thanks outside the fields is the next title's alone; so many of both don't repeat each other)
  const lo = words(R("scrartcl", "\\title{T}\\author{A}\\date{D}Pre\\thanks{n0}\\maketitle One.\\thanks{n1}\\title{U}\\maketitle Two."));
  check("two-titles-notes-between-them-once", lo.split("n0").length === 2 && lo.split("n1").length === 2 && lo.indexOf("n0") < lo.indexOf("One.") + 12 && lo.indexOf("n1") < lo.indexOf("U A"), lo);
  const many = R("memoir", "\\title{T}\\author{A}" + "\\thanks{nn}\\maketitle\n\n".repeat(200)).chunks.join("");
  check("two-titles-many-notes-linear", many.split("nn<").length - 1 === 200, many.split("nn<").length - 1);
  // (the note's own type ends with it)
  const bf = R("article", "\\title{T}\\author{A}\\date{}\\maketitle Before \\thanks{\\bfseries Bold} After.").chunks.join("");
  check("after-the-title-thanks-is-a-group", /<(b|strong|span)[^>]*>\s*Bold\s*<\/\1>\s*After\./.test(bf), bf);
  // (a replaced title's note isn't printed, so its \sage isn't counted as shown)
  const rp = R("article", "\\title{T\\thanks{\\sage{5}}}\\title{U}\\author{A}\\date{}\\maketitle").sageItems;
  check("a-replaced-titles-note-hidden-sage", rp.length === 1 && rp[0].err === "hidden", rp);
  const one = words(R("article", "\\title{T\\thanks{n}}\\author{A}\\date{}\\maketitle Body.\\footnote{f}"));
  check("one-title-as-before", one === "T ∗ A Body. 1 ∗ n 1 f", one);
}

// a note's mark in the document's own format, \thefootnote and \thempfootnote, however it is defined: pdflatex's text for
// the same document (compared without spaces, in reading order, "*" as the symbol)
{
  const run = (p, t) => { const r = new Engine().update("\\documentclass{article}\\usepackage{xcolor}" + p + "\n\\begin{document}\n" + t + "\n\\end{document}\n", { cold: true }); return [r.chunks.join("").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), r.problems.map((x) => x.kind).join(), r.chunks.join("")]; };
  const z = (s) => s.replace(/\s/g, "").replace(/\*/g, "\u2217");
  for (const [p, t, want] of [
    ["", "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}A\\footnote{x} B\\footnote{y}", "A∗ B† ∗x †y"],
    ["", "\\renewcommand{\\thefootnote}{\\roman{footnote}}A\\footnotemark.\\footnotetext{T.}", "Ai . i T."],
    ["", "\\renewcommand\\thefootnote{\\textcolor{red}{\\arabic{footnote}}}A\\footnote{x}", "A1 1x"],
    ["", "\\renewcommand{\\thefootnote}{}\\footnotetext{Funding.}A\\footnote{q}", "A Funding. q"],
    ["", "{\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}A\\footnote[2]{x}} B\\footnote{y}", "A† B 1 †x 1y"],
    ["", "\\def\\thefootnote{*}A\\footnotetext{Equal contribution.}\\def\\thefootnote{\\arabic{footnote}} B\\footnote{y}", "A B1 * Equal contribution. 1y"],
    ["", "\\renewcommand{\\thempfootnote}{\\arabic{mpfootnote}}\\begin{minipage}{5cm}A\\footnote{x}\\end{minipage}", "A1 1x"],
    ["", "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}A\\footnote{x\\label{k}} see \\ref{k}", "A∗ see ∗ ∗x"],
    ["", "\\let\\thefootnote\\relax\\footnotetext{Funding.} B", "B Funding."],
    ["", "\\renewcommand{\\thefootnote}{$\\dagger$}A\\footnote{x\\label{k}} \\ref{k}", "A† † †x"],
    ["", "\\renewcommand{\\thefootnote}{$^{\\fnsymbol{footnote}}$}A\\footnote{x}", "A ∗ ∗ x"],
    ["", "\\section{S}\\renewcommand{\\thefootnote}{\\thesection.\\arabic{footnote}}A\\footnote{x}", "1 S A 1.1 1.1 x"],
    ["", "\\makeatletter\\def\\thefootnote{\\@fnsymbol\\c@footnote}\\makeatother A\\footnote{x}", "A∗ ∗x"],
    ["", "\\begingroup\\def\\thefootnote{\\fnsymbol{footnote}}A\\footnote[3]{x}\\endgroup B\\footnote{y}", "A‡ B 1 ‡x 1y"],
    ["", "\\renewcommand{\\thefootnote}{\\alph{footnote})}A\\footnote{x}", "Aa) a) x"],
    ["", "\\let\\sv\\thefootnote\\renewcommand{\\thefootnote}{\\Roman{footnote}}A\\footnote{x}\\let\\thefootnote\\sv B\\footnote{y}", "AI B2 Ix 2y"],
    ["", "\\renewcommand{\\thefootnote}{\\ensuremath{\\fnsymbol{footnote}}}A\\footnote{x}", "A∗ ∗x"],
    ["", "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}A\\footnotemark[1] B\\footnotemark[2]\\footnotetext[1]{x}\\footnotetext[2]{y}", "A∗ B† ∗x †y"],
    ["", "\\renewcommand\\thefootnote{}\\footnote{Grant.}\\addtocounter{footnote}{-1}\\renewcommand\\thefootnote{\\arabic{footnote}}B\\footnote{y}", "B1 Grant. 1y"],
    ["", "\\renewcommand{\\thempfootnote}{\\thefootnote}\\begin{minipage}{5cm}A\\footnote{x}\\end{minipage}", "A0 0x"],
    ["", "\\renewcommand{\\thefootnote}{(\\textit{\\alph{footnote}})}A\\footnote{x}", "A(a) (a) x"],
    ["", "\\renewcommand{\\thefootnote}{\\dag}A\\footnote{x}", "A† †x"],
    ["", "\\begin{minipage}{5cm}A\\footnote{x}{\\renewcommand{\\thempfootnote}{\\fnsymbol{mpfootnote}}B\\footnote{y}}C\\footnote{z}\\end{minipage}", "Aa B † C c ax †y cz"],
    ["", "\\def\\blfootnote#1{\\begingroup\\renewcommand\\thefootnote{}\\footnote{#1}\\addtocounter{footnote}{-1}\\endgroup}\\blfootnote{Free.}A\\footnote{x}", "A1 Free. 1x"],
    ["\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}", "A\\footnote{x} B\\footnote{y}", "A∗ B† ∗x †y"],
    ["\\def\\thefootnote{\\alph{footnote}}", "A\\footnote{x} \\begin{minipage}{5cm}B\\footnote{y}\\end{minipage}", "A a B a a y a x"],
    ["", "\\edef\\thefootnote{\\arabic{footnote}}A\\footnote{x}B\\footnote{y}", "A0B0 0x 0y"],
    ["", "{\\xdef\\thefootnote{X\\arabic{footnote}}}A\\footnote{x}", "AX0 X0x"],
    ["", "A\\footnote{x}\\edef\\thefootnote{\\alph{footnote}}B\\footnote{y}{\\edef\\thefootnote{Q\\arabic{footnote}}C\\footnote{z}}D\\footnote{w}", "A1BaCQ2Da 1x ay Q2z aw"],
    ["", "\\makeatletter A\\footnote{x}\\edef\\thefootnote{\\@arabic\\c@footnote}B\\footnote{y}", "A1B1 1x 1y"],
    ["", "\\edef\\thefootnote{\\thefootnote x}A\\footnote{x}", "A0x 0xx"],
    ["", "A\\footnote{x}\\edef\\thefootnote{\\arabic{footnote}}\\let\\old\\thefootnote\\def\\thefootnote{\\alph{footnote}}B\\footnote{y}\\let\\thefootnote\\old C\\footnote{z}", "A1BbC1 1x by 1z"],
    ["", "\\let\\thefootnote=*\\footnotetext{Credit.}A", "A *Credit."],
    ["", "\\let\\thefootnote\\empty A\\footnote{x}", "A x"],
    ["", "\\let\\thefootnote\\dag A\\footnote{x}", "A† †x"],
    ["", "\\let\\thefootnote = a{\\let\\thefootnote\\relax A\\footnote{x}}B\\footnote{y}", "ABa x ay"],
    ["", "\\let\\thempfootnote=*\\begin{minipage}{5cm}A\\footnote{x}\\end{minipage}", "A* *x"],
    ["", "\\global\\let\\thefootnote=\\ddag A\\footnote{x}", "A‡ ‡x"],
    ["", "\\setcounter{mpfootnote}{2}\\let\\thefootnote\\thempfootnote A\\footnote{x}", "Ab bx"],
    ["", "\\part{P}\\renewcommand{\\thefootnote}{\\thepart.\\arabic{footnote}}A\\footnote{n}", "Part I P AI.1 I.1n"],
    ["", "\\renewcommand{\\thepart}{\\alph{part}}\\part{P}\\renewcommand{\\thefootnote}{\\thepart.\\arabic{footnote}}A\\footnote{n}", "Part a P Aa.1 a.1n"],
    ["", "\\renewcommand{\\thefootnote}{\\color{red}\\alph{footnote}}A\\footnote{x}", "Aa ax"],
    ["", "\\renewcommand{\\thefootnote}{\\Roman{footnote}}A\\footnote[5000]{x}", "AMMMMM MMMMMx"],
    ["", "\\appendix\\section{S}\\renewcommand{\\thefootnote}{\\thesection\\arabic{footnote}}A\\footnote{x}", "A S AA1 A1x"],
    ["", "\\def\\thepart{\\arabic{part}}\\part{P}\\renewcommand{\\thefootnote}{\\thepart.\\arabic{footnote}}A\\footnote{n}", "Part 1 P A1.1 1.1n"],
    ["", "\\part{P}\\let\\thefootnote\\thepart A\\footnote{n}", "Part I P AI In"],
    ["", "\\edef\\thefootnote{\\arabic{footnote}}A\\footnote{x}\\edef\\thefootnote{X\\thefootnote}B\\footnote{y}", "A0BX0 0x X0y"],
    ["", "\\makeatletter\\edef\\thefootnote{\\@arabic\\c@footnote}A\\footnote{x}\\edef\\thefootnote{X\\thefootnote}B\\footnote{y}", "A0BX0 0x X0y"],
    ["", "\\section{S}\\renewcommand{\\thepart}{}\\part{P}\\label{p}See [\\ref{p}].", "1 S Part P See []."],
    // (beside url's own commands, which keep \def too)
    ["\\usepackage{url}\\urldef{\\home}\\url{http://x.org/a_b}\\DeclareUrlCommand\\file{\\urlstyle{sf}}\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}", "See \\home\\footnote{x} and \\file{c.d}\\footnote{y} \\def\\thefootnote{\\roman{footnote}}\\let\\old\\thefootnote\\urldef{\\later}\\url{e_f}\\later\\footnote{z}", "See http://x.org/a_b∗ and c.d† e_fiii ∗x †y iiiz"],
  ]) { const [h, e] = run(p, t); check("note-format " + p + t, z(h) === z(want) && !e, [h, e]); }
  // (the title's notes: on a page of their own in the format as it is there, the text's own after it; a \\thanks before the title)
  for (const [c, pre, t, want] of [
    ["article", "\\renewcommand{\\thefootnote}{\\alph{footnote}}\\title{T}\\author{A}\\date{}", "Pre\\thanks{l}\\maketitle B\\footnote{f}", "Pre a T A B a \u2217 l a f"],
    ["report", "\\renewcommand{\\thefootnote}{\\alph{footnote}}\\title{T\\thanks{t}}\\author{A\\thanks{u}}\\date{}", "\\maketitle \\renewcommand{\\thefootnote}{\\Roman{footnote}}B\\footnote{f}", "T a A b a t b u B I I f"],
    ["report", "\\renewcommand{\\thefootnote}{\\alph{footnote}}\\title{T}\\author{A\\footnotemark[1]}\\date{}", "\\renewcommand{\\thefootnote}{\\arabic{footnote}}\\maketitle", "T A 1"],
    ["report", "\\renewcommand{\\thefootnote}{\\thechapter.\\arabic{footnote}}\\title{T\\thanks{n\\protect\\label{k}}}\\author{A}\\date{}", "\\maketitle\\chapter{C}See \\ref{k}.\\appendix\\chapter{D}", "T 0.1 A 0.1 n Chapter 1 C See 0.1. Appendix A D"],
    ["report", "\\renewcommand{\\thefootnote}{\\thechapter.\\arabic{footnote}}\\title{T\\thanks{n}}\\author{A}\\date{}", "\\appendix\\chapter{D}\\maketitle x", "Appendix A D T A.1 A A.1 n x"],
    ["report", "\\renewcommand{\\thefootnote}{\\thechapter.\\arabic{footnote}}\\title{T\\thanks{n}}\\author{A}\\date{}", "\\maketitle\\chapter{C}", "T 0.1 A 0.1 n Chapter 1 C"],
    // (numbered within a chapter after the title: the title's marks as they were)
    ["report", "\\usepackage{amsmath}\\title{T}\\author{A\\thanks{Funding.}}\\date{}", "\\maketitle\\numberwithin{footnote}{chapter}\\chapter{Intro}Text\\footnote{Note.}", "T A 1 1 Funding. Chapter 1 Intro Text 1.1 1.1 Note."],
    ["book", "\\usepackage{amsmath}\\title{T\\thanks{q}}\\author{A\\footnotemark[3]}\\date{}", "\\frontmatter\\maketitle\\mainmatter\\numberwithin{footnote}{chapter}\\chapter{Intro}Text\\footnote{Note.}", "T 1 A 3 1 q Chapter 1 Intro Text 1.1 1.1 Note."],
    ["report", "\\usepackage{amsmath}\\numberwithin{footnote}{chapter}\\title{T\\thanks{q\\protect\\label{k}}}\\author{A}\\date{}", "\\maketitle\\numberwithin{footnote}{section}\\chapter{C}\\section{S}\\ref{k} B\\footnote{y}", "T 0.1 A 0.1 q Chapter 1 C 1.1 S 0.1 B 1.1.1 1.1.1 y"],
    ["article", "\\usepackage{amsmath}\\title{T\\thanks{q}}\\author{A}\\date{}", "\\maketitle\\numberwithin{footnote}{section}\\section{S}B\\footnote{y}", "T \u2217 A 1 S B 1.1 \u2217 q 1.1 y"],
    ["report", "\\usepackage{amsmath}\\title{T\\thanks{q}}\\author{A}\\date{}", "\\chapter{C}X\\footnote{x}\\maketitle\\numberwithin{footnote}{chapter}Y\\footnote{y}", "Chapter 1 C X 1 1 x T 2 A 2 q Y 1.1 1.1 y"],
    ["report", "\\usepackage{amsmath}\\title{T\\thanks{q}}\\author{A}\\date{}", "\\maketitle\\renewcommand{\\thechapter}{\\Roman{chapter}}\\numberwithin{footnote}{chapter}\\chapter{C}Y\\footnote{y}\\appendix\\chapter{D}Z\\footnote{z}", "T 1 A 1 q Chapter I C Y I.1 I.1 y Appendix A D Z A.1 A.1 z"],
    ["report", "\\title{T\\thanks{q}}\\author{A}\\date{}", "\\maketitle\\setcounter{chapter}{4}\\renewcommand{\\thefootnote}{\\thechapter-\\arabic{footnote}}Y\\footnote{y}", "T 1 A 1 q Y 4-1 4-1 y"],
    // (with \numberwithin{footnote}: its format the later of the two; in the other classes' numbers and parts)
    ["article", "\\usepackage{amsmath}", "\\numberwithin{footnote}{section}\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}\\section{S}A\\footnote{x}\\section{T}B\\footnote{y}", "1 S A \u2217 2 T B \u2217 \u2217 x \u2217 y"],
    ["article", "\\usepackage{amsmath}", "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}\\numberwithin{footnote}{section}\\section{S}A\\footnote{x}\\section{T}B\\footnote{y}", "1 S A 1.1 2 T B 2.1 1.1 x 2.1 y"],
    ["article", "\\usepackage{amsmath}", "\\numberwithin{footnote}{section}\\section{S}{\\renewcommand{\\thefootnote}{*}A\\footnote{x}}B\\footnote{y}", "1 S A * B 1.2 * x 1.2 y"],
    ["article", "\\usepackage{amsmath}", "\\numberwithin{footnote}{section}\\section{S}\\begin{minipage}{5cm}A\\footnote{x}\\end{minipage}B\\footnote{y}", "1 S A a a x B 1.1 1.1 y"],
    ["report", "\\usepackage{amsmath}\\numberwithin{footnote}{chapter}\\title{T\\thanks{q}}\\author{A\\footnotemark[3]}\\date{}", "\\maketitle\\chapter{C}A\\footnote{x}", "T 0.1 A 0.3 0.1 q Chapter 1 C A 1.1 1.1 x"],
    ["scrreprt", "\\renewcommand{\\thefootnote}{\\alph{footnote}}\\title{T\\thanks{q}}\\author{A\\footnotemark[1]}\\date{}", "\\maketitle A\\footnote{x}", "T \u2217 A \u2217 \u2217 q A a a x"],
    ["scrartcl", "\\renewcommand{\\thefootnote}{\\alph{footnote}}\\title{T\\thanks{q}}\\author{A}\\date{}", "\\maketitle A\\footnote{x}", "T \u2217 A A a \u2217 q a x"],
    ["amsart", "\\usepackage{amsmath}", "\\part{P}\\renewcommand{\\thefootnote}{\\thepart.\\arabic{footnote}}A\\footnote{n}", "Part 1 P A 1.1 1.1 n"],
    ["amsart", "\\usepackage{amsmath}", "\\renewcommand{\\thepart}{\\Alph{part}}\\part{P}A\\footnote{n}", "Part A P A 1 1 n"],
    ["amsart", "\\newtheorem{thm}{Theorem}[part]", "\\renewcommand{\\thepart}{\\Alph{part}}\\part{P}\\begin{thm}X\\end{thm}", "Part A P Theorem A.1 . X"],
    ["article", "\\newtheorem{thm}{Theorem}[part]", "\\part{P}\\begin{thm}X\\end{thm}\\renewcommand{\\thepart}{\\arabic{part}}\\part{Q}\\begin{thm}Y\\end{thm}", "Part I P Theorem I.1 X Part 2 Q Theorem 2.1 Y"],
    ["article", "\\newtheorem{thm}{Theorem}[part]", "\\def\\thepart{P\\arabic{part}}\\part{P}\\begin{thm}X\\label{t}\\end{thm}\\ref{t}", "Part P1 P Theorem P1.1 X P1.1"],
    ["scrbook", "", "\\frontmatter\\chapter{F}\\section{S}\\renewcommand{\\thefootnote}{\\thesection.\\arabic{footnote}}A\\footnote{x}\\mainmatter\\chapter{C}\\section{S}B\\footnote{y}", "F 1 S A 1.1 1.1 x 1 C 1.1 S B 1.1.1 1.1.1 y"],
    ["amsbook", "\\usepackage{amsmath}", "\\chapter{C}\\section{S}\\renewcommand{\\thefootnote}{\\thesection.\\arabic{footnote}}A\\footnote{x}", "Chapter 1 C 1. S A 1.1 1.1 x"],
    ["amsbook", "\\usepackage{amsmath}", "\\chapter{C}\\renewcommand{\\thefootnote}{\\thechapter.\\arabic{footnote}}A\\footnote{x}\\chapter{D}B\\footnote{y}", "Chapter 1 C A 1.1 1.1 x Chapter 2 D B 2.1 2.1 y"],
    ["memoir", "", "\\chapter{C}\\renewcommand{\\thefootnote}{\\thechapter.\\arabic{footnote}}A\\footnote{x}\\appendix\\chapter{D}B\\footnote{y}", "Chapter 1 C A 1.1 1.1 x Appendix A D B A.1 A.1 y"],
    ["article", "\\usepackage{amsmath}", "\\part{P}\\part{Q}\\numberwithin{footnote}{subsection}\\section{S}\\subsection{U}A\\footnote{x}\\subsection{V}B\\footnote{y}", "Part I P Part II Q 1 S 1.1 U A 1.1.1 1.2 V B 1.2.1 1.1.1 x 1.2.1 y"],
    ["article", "\\usepackage{amsmath}", "\\numberwithin{footnote}{section}\\edef\\thefootnote{\\thefootnote}\\section{S}A\\footnote{x}", "1 S A 0.0 0.0 x"],
    ["article", "\\usepackage{amsmath}", "\\numberwithin{footnote}{section}\\section{S}\\renewcommand{\\thempfootnote}{\\thefootnote.\\alph{mpfootnote}}\\begin{minipage}{5cm}A\\footnote{x}\\end{minipage}", "1 S A 1.0.a 1.0.a x"],
    ["article", "\\title{T\\thanks{q}}\\author{A\\footnotemark[1]}\\date{}", "\\maketitle A\\footnote{x}", "T ∗ A ∗ A 1 ∗ q 1 x"],
  ]) { const h = new Engine().update("\\documentclass{" + c + "}" + pre + "\n\\begin{document}\n" + t + "\n\\end{document}\n", { cold: true }).chunks.join("").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(); check("note-format-title-" + c, h === want, h); }
  // (a format the preview can't read, and a number with no symbol, where LaTeX stops: said, with the number)
  for (const t of ["\\renewcommand{\\thefootnote}{\\fbox{\\arabic{footnote}}}\\setcounter{footnote}{9}A\\footnote{x}", "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}\\setcounter{footnote}{9}A\\footnote{x}"]) { const [h, e] = run("", t); check("note-format-said " + t, h === "A 10 10 x" && e === "footnote", [h, e]); }
  { const [h, , raw] = run("\\renewcommand{\\thefootnote}{}", "A\\footnote{x} B\\footnotemark"); check("note-format-empty-draws-no-mark", h === "A B x" && !/<sup/.test(raw), raw); }
  { const [h] = run("\\usepackage{amsmath}\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}", "$x\\footnotemark$\\footnotetext{n}"); check("note-format-in-math", h.includes("\\text{$^{\u2217}$}"), h); }
  // (a \\footnote in a formula too, inline or displayed, and in a minipage)
  { const [h] = run("\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}", "$x\\footnote{N}$ \\[y\\footnote{M}\\]"); check("note-format-footnote-in-math", h.includes("x\\text{$^{\u2217}$}") && h.includes("y\\text{$^{\u2020}$}") && /\u2217 N \u2020 M$/.test(h), h); }
  { const [h] = run("\\renewcommand{\\thefootnote}{\\alph{footnote})}", "$x\\footnote{N}$"); check("note-format-footnote-in-math-text", h.includes("x\\text{$^{\\text{a)}}$}"), h); }
  { const [h] = run("\\renewcommand{\\thempfootnote}{\\alph{mpfootnote})}", "\\begin{minipage}{5cm}$x\\footnote{N}$\\end{minipage}"); check("note-format-footnote-in-math-minipage", h.includes("x\\text{$^{\\text{a)}}$}"), h); }
  { const [h] = run("\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}", "\\begin{minipage}{5cm}$x\\footnote{N}$\\end{minipage}"); check("note-format-footnote-in-math-minipage-default", h.includes("x\\text{$^{a}$}"), h); }
  // (in math the mark's text, its special characters escaped; a \\ref to a mark with math typeset; one that grows without end said)
  { const [h] = run("\\renewcommand{\\thefootnote}{\\#\\arabic{footnote}}", "$x\\footnotemark$\\footnotetext{n\\label{k}} $\\ref{k}$"); check("note-format-in-math-escaped", h.includes("\\text{$^{\\text{\\#1}}$}") && h.split("\\#1").length === 3, h); }
  { const [h] = run("\\renewcommand{\\thefootnote}{$\\alpha$}", "A\\footnote{n\\label{k}} \\ref{k}"); check("note-format-ref-math", h.includes("\\text{$\\alpha$}"), h); }
  { const [h, e] = run("", "\\def\\thefootnote{" + "\\thefootnote".repeat(9) + "}A\\footnote{x}"); check("note-format-recursive-said", h === "A 1 1 x" && e === "footnote", [h, e]); }
  { const [h, e] = run("", "\\renewcommand{\\thefootnote}{\\fbox{x}}A\\footnote{x}B\\footnote{y}"); check("note-format-said-once", h === "A 1 B 2 1 x 2 y" && e === "footnote", [h, e]); }
}

// ---- \@startsection's afterskip given by a length (#13762), and a formula in a title \nameref copies as text (#16310):
// each as pdflatex sets it
{
  const run = (pre, b) => new Engine().update("\\documentclass{article}\n\\usepackage{hyperref}\n" + pre + "\n\\begin{document}\n" + b + "\n\\end{document}\n", { cold: true }).chunks.join("");
  const p = (set, skip) => "\\makeatletter\\newlength{\\gap}" + set + "\\def\\p{\\@startsection{paragraph}{4}{0pt}{1ex}{" + skip + "}{}}\\makeatother";
  const set1 = (v) => "\\setlength{\\gap}{" + v + "}";
  for (const [set, skip, runin] of [[set1("-1em"), "\\gap", true], [set1("1em"), "\\gap", false], [set1("1em"), "-\\gap", true], [set1("0pt"), "\\gap", true],
    [set1("-1em"), "-\\gap", false], [set1("-1em"), "\\gap\\relax", true], [set1("-1em"), "-\\gap\\relax", false], [set1("-2pt plus 1pt"), ".5\\gap", true],
    // (set again by what the preview may not read, or by a sum, whose sign can hang on TeX's rounding or the font: as before, by its text)
    [set1("-1em") + "\\expandafter\\setlength\\csname gap\\endcsname{1em}", "\\gap", false], [set1("-1em") + "\\let\\sl\\setlength\\sl{\\gap}{1em}", "\\gap", false],
    [set1("-1em") + "\\newdimen\\other\\other=1em\\let\\gap\\other", "\\gap", false], [set1("\\textwidth") + "\\addtolength{\\gap}{-340pt}", "\\gap", false],
    [set1("1ex") + "\\addtolength{\\gap}{-4.3pt}", "\\gap", false], [set1("\\dimexpr1pt-1pt/3*3\\relax"), "\\gap", false], ["\\let\\sl\\setlength\\sl{\\gap}{1em}", "\\gap", false],
    [set1("-1em") + "\\newcommand\\sg[1]{\\expandafter\\setlength\\csname #1\\endcsname{1em}}\\sg{gap}", "\\gap", false], [set1("-1em") + "\\def\\q{ap}\\expandafter\\setlength\\csname g\\q\\endcsname{1em}", "\\gap", false],
    // (the word, another command it ends and a comment are none of its; other units and spellings)
    [set1("-1em") + "\\newlength\\paragap\\setlength\\paragap{1em}% \\gap\n\\def\\n#1{\\csname the#1\\endcsname}", "\\gap", true],
    [set1("-1dd"), "\\gap", true], [set1("-65536sp"), "\\gap", true], [set1("-1PT"), "\\gap", true], [set1("-1,5em"), "\\gap", true], [set1("-1em"), ".5\\gap plus 1pt", true]]) {
    const h = run(p(set, skip), "\\p{Title} Body.");
    check("heading-afterskip-by-a-length " + set + " " + skip, h.includes('class="runin"') === runin && h.includes("Title") && h.includes("Body."), h.slice(0, 300));
  }
  check("heading-afterskip-asks-for-the-lengths", gapFirst.needLengths === true && gapFirst.chunks.join("").includes("Title</h5>") && !new Engine().update(gapDoc, { cold: true }).needLengths, gapFirst.chunks);
  // (a length that isn't known: as before, a heading of its own)
  check("heading-afterskip-by-an-unread-length", !run(p("", "\\skip0"), "\\p{Title} Body.").includes('class="runin"'));
  check("heading-afterskip-the-word-in-the-text", run(p(set1("-1em"), "\\gap"), "\\p{Title} Mind the gap, \\emph{gap}.").includes('class="runin"'));
  check("heading-afterskip-after-a-braced-skip", run("\\makeatletter\\newlength{\\gap}" + set1("-1em") + "\\def\\p{\\@startsection{paragraph}{4}{0pt}{\\stretch{1}}{\\gap}{}}\\makeatother", "\\p{Title} Body.").includes('class="runin"'));
  // (only from where it is set, and in its group (LaTeX runs in the other two too, at 0pt: as before here); the heading's definition over lines ended by %)
  const late = run("\\makeatletter\\newlength{\\gap}\\newcommand\\p{\\@startsection{paragraph}{4}{\\z@}%\n  {1ex}%\n  {\\gap}%\n  {\\bfseries}}\\makeatother", "\\p{One} Body.\n\n{\\setlength{\\gap}{-2pt}\\p{Two} Text.\n\n}\\p{Three} End.");
  check("heading-afterskip-by-a-length-as-it-stands", late.split('class="runin"').length === 2 && /class="runin"[^]*?Two/.test(late) && late.indexOf("Three</span></h5>") > 0, late.slice(0, 600));
  // (the text searched once for a length, not for each heading)
  {
    const { matchAll } = String.prototype; let n = 0;
    String.prototype.matchAll = function (re) { if (String(re.source).includes("gap(?!")) n++; return matchAll.call(this, re); };
    let many; try { many = run(p(set1("-1em"), "\\gap"), "\\p{Title} Body.\n\n".repeat(60)); } finally { String.prototype.matchAll = matchAll; }
    check("heading-afterskip-text-searched-once", many.split('class="runin"').length === 61 && n > 0 && n <= 4, n);
  }
  // (a formula in it set as in the title, once, whatever references the title has)
  const nr = run("", "\\section{See \\ref{a} and \\emph{the} $\\frac{w}{7}\\neq\\cite{tr}$}\\label{s}X \\nameref{s} Y\\section{End <}\\label{a}\\section{In \\nameref{a}}\\label{n}V \\nameref{n} W\\begin{thebibliography}{9}\\bibitem{tr} T.\\end{thebibliography}");
  const t = /X (<a[^>]*>[^]*?<\/a>) Y/.exec(nr)?.[1] ?? "";
  check("nameref-title-with-a-ref-and-a-formula-once", t.split('class="katex"').length === 2 && t.split("<mfrac").length === 2 && /See 2 and /.test(t) && t.includes(">the</span>") && t.includes("[1]") && !/[\u0001\u0002]|<a [^]*<a /.test(t), t);
  // (a link in the title: the copy is one link; a note's formula and an equation's \tag as the title has them)
  const ln = run("\\usepackage{amsmath}", "\\hypertarget{spot}{Here}\\begin{equation}y\\tag{$q^2$}\\label{a}\\end{equation}\\section{See \\ref{a} and \\protect\\hyperlink{spot}{here}, \\cite[$\\frac{1}{2}$]{tr} then more}\\label{b}X \\nameref{b} Y\\begin{thebibliography}{9}\\bibitem{tr} T.\\end{thebibliography}");
  const lc = /X (<a[^]*?<\/a>) Y/.exec(ln)?.[1] ?? "";
  check("nameref-title-with-a-link-one-link", lc.split("<a ").length === 2 && lc.includes("then more") && lc.includes("<mfrac>") && lc.includes("<msup>") && !/[\u0001\u0002]/.test(lc), lc);
  check("nameref-title-with-a-nameref-escaped", /V <a[^>]*>In End &lt;<\/a> W/.test(nr), nr.slice(-900));
}

// (a document's own \thesection in the classes with chapters, with \numberwithin, a group's own and \appendix: the numbers
//  pdfLaTeX writes to the .aux; amsbook's \numberwithin{section}{chapter} replaces the document's)
{
  const body = "\\chapter{C}\\section{S}\\label{s}\\subsection{U}\\label{u}\\begin{equation}x\\label{e}\\end{equation}{\\renewcommand{\\thesection}{G\\arabic{section}}\\section{T}\\label{g}}\\section{V}\\label{v}\\appendix\\chapter{A}\\section{B}\\label{a}\\begin{equation}x\\label{b}\\end{equation}\n\nRefs \\ref{s} \\ref{u} \\ref{e} \\ref{g} \\ref{v} \\ref{a} \\ref{b}.";
  const refs = (cls, pre) => /Refs ([^<]*)\./.exec(new Engine().update("\\documentclass{" + cls + "}\n\\usepackage{amsmath}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n").chunks.join("").replace(/<[^>]+>/g, ""))?.[1];
  const own = "\\renewcommand{\\thesection}{\\Roman{section}}", eq = "\\numberwithin{equation}{section}";
  for (const [n, cls, pre, want] of [
    ["scrbook", "scrbook", own, "I I.1 1.1 G2 III I A.1"], ["scrbook-within", "scrbook", own + eq, "I I.1 I.1 G2 III I I.1"], ["memoir-within", "memoir", own + eq, "I I I.1 G2 III I I.1"],
    ["amsbook", "amsbook", own, "I I.1 1 G2 III I 2"], ["amsbook-within", "amsbook", own + eq + "\\numberwithin{section}{chapter}", "1.1 1.1.1 1.1.1 G2 1.3 A.1 A.1.1"],
    ["scrreprt-then-within", "scrreprt", own + "\\numberwithin{section}{chapter}", "1.1 1.1.1 1.1 G2 1.3 A.1 A.1"], ["amsbook-subsection-within-chapter", "amsbook", "\\numberwithin{subsection}{chapter}", "1 1.1 1 G2 3 1 2"],
    ["scrreprt-chapter", "scrreprt", "\\renewcommand{\\thechapter}{\\Alph{chapter}}", "A.1 A.1.1 A.1 G2 A.3 A.1 A.1"],
  ]) { const r = refs(cls, pre); check("own-heading-format-" + n, r === want, r); }
}

// (\numberwithin{footnote}{section}: \footnotemark, its [n] and \footnote's too with the section's number, a minipage's
//  notes lettered without it; expected values pdfLaTeX's)
for (const [cls, ch, p] of [["article", "", "1."], ["scrbook", "\\chapter{C}", "1.1."]]) {
  const r = new Engine().update("\\documentclass{" + cls + "}\n\\usepackage{amsmath}\\numberwithin{footnote}{section}\n\\begin{document}" + ch + "\\section{S}\n\nA\\footnote{a} B\\footnotemark C\\footnotemark[7] D\\footnote[9]{d}\\begin{minipage}{5cm}M\\footnote{m} N\\footnotemark\\end{minipage} E\\footnote{e}\n\\end{document}\n");
  const got = r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), at = got.indexOf("A " + p);
  check("footnotes-within-a-section-" + cls, got.slice(at) === "A 1 B 2 C 7 D 9 M a N 3 a m E 4 1 a 9 d 4 e".replace(/\d/g, (k) => p + k), got);
}
const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}: ${failed.join(", ")}` : `ok: the LaTeX editor's units, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
