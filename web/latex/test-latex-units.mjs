// ci: checks.3 order=106 runner=bun
// The LaTeX editor's pure parts, without a browser: the bytes <-> text rules (save.ts), the image resolver and sniffer
// (images.ts), the chunk splitter (split.ts), the highlighter's tokenizer (highlight.ts), the flag (boot.ts) and the
// request gate (gate.ts); and the renderer's unclosed formulas (engine/render.mjs, KaTeX stubbed).
//   bun web/latex/test-latex-units.mjs   (in CI since #622: the engine's render checks, short verbatim among them)
import { openBytes, encodeText, EDIT_MAX } from "./save.ts";
import { imageCandidates, graphicsPathOf, notFoundWhy, relativePath, sniffImage, admitImageBytes, IMAGE_BOUNDS } from "./images.ts";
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
import { Engine, withBeamer, withLists, once, declaresBeamer, declaresLists } from "./engine/pipeline.mjs";
import { coldRun, incremental } from "./engine/incremental-demo.mjs";
import { setKatex, render, installBeamer, installFigures, installLists, NEWPAGE, BOX_MAX, BOX_KEY, boxCost, fitsBoxes, NAME_MAX, NAME_TOTAL } from "./engine/render.mjs";
import { itemKey } from "./engine/sagetex.mjs";
import * as beamerCode from "./engine/beamer.mjs";
import * as figuresCode from "./engine/figures.mjs";
import * as listsCode from "./engine/lists.mjs";
// (TikZ's drawing, a lazy chunk in the browser: installed here from the start, as the CLI does; its laziness is
//  test-latex-tikz.mjs's)
installFigures(figuresCode);

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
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
  const wrong = [["\\usepackage{enumitem}", true], ["\\usepackage[shortlabels]{amsmath, enumitem}", true], ["\\usepackage{enumerate}", true], ["\\usepackage{calc}", true], ["\\usepackage{mathtools}", true], ["% \\usepackage{enumitem}", false], ["\\usepackage{geometry}", false], ["\\usepackage{calculator}", false]].filter(([t, w]) => declaresLists(t) !== w);
  check("lists-preload", !wrong.length, wrong);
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
  const gp = graphicsPathOf("\\documentclass{article}\n% \\graphicspath{{no/}}\n\\graphicspath{ {figs/} {../shared/} }\n\\begin{document}\n\\graphicspath{{late/}}\n");
  check("graphicspath-of", JSON.stringify(gp) === JSON.stringify(["figs/", "../shared/"]) && graphicsPathOf("\\begin{document}x").length === 0, gp);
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
  // title, no date unless one is given, each author's address and email at the end, in amsart's order whatever the
  // source's, and \subjclass and \keywords as the first page's notes after them, each closed by a period (TeX's text order:
  // the body, the addresses, then the page's foot)
  const fm = new Engine().update("\\documentclass{amsart}\n\\title{T}\n\\author[A. One]{Ann One}\n\\email{ann@x.org}\n\\address{Dept.~One}\n\\author{Bo Two}\n\\address{Dept.~Two}\n\\email{bo@y.org}\n\\keywords{forms, twists}\n\\subjclass[2010]{Primary 11F30}\n\\begin{document}\n\\begin{abstract}Abs text.\\end{abstract}\n\\maketitle\nBody.\n\\end{document}\n").chunks.join("");
  const tb = fm.slice(fm.indexOf('<div class="titleblock">'), fm.indexOf("Body."));
  const end = fm.slice(fm.indexOf('class="amsaddr"'));
  check("amsart-front-matter", (tb.match(/class="auth"/g) || []).length === 2 && tb.includes("Ann One") && tb.includes("Bo Two") && tb.indexOf("Abs text.") > tb.indexOf('class="title"')
    && (fm.match(/Abs text\./g) || []).length === 1 && !tb.includes("Mathematics Subject Classification") && end.includes("2010 Mathematics Subject Classification.</i> Primary 11F30.") && end.includes("Key words and phrases.</i> forms, twists.")
    && !tb.includes('class="date"') && fm.indexOf('class="amsaddr"') > fm.indexOf("Body.") && end.indexOf("Dept.") < end.indexOf("ann@x.org") && end.indexOf("ann@x.org") < end.indexOf("Dept.\u00a0Two") && end.indexOf("Dept.\u00a0Two") < end.indexOf("bo@y.org"), [tb.slice(0, 500), end.slice(0, 400)]);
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
    for (const [cls, want] of [["llncs", "1 A 1.1 B"], ["acmart", "1 A 1.1 B"], ["amsproc", "1 A"], ["elsarticle", "1 A 1.1 B 1.1.1 C"], ["scrartcl", "1 A 1.1 B 1.1.1 C"]]) is("toc-depth-" + cls, toc("|\\section{A}\\subsection{B}\\subsubsection{C}\\paragraph{D}x", cls), "Contents " + want);
    is("toc-names", toc("|\\section*{\\refname}\\addcontentsline{toc}{section}{\\refname}"), "Contents References");
    is("bibitem-labels-natbib-counts-all", words("\\cite{b}\\begin{thebibliography}{9}\\bibitem[Knuth(1984)]{a}A\\bibitem{b}B\\end{thebibliography}", "article", "\\usepackage{natbib}").slice(0, 3), "[2]");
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
      ["doi-package-href-percent", "article", "\\usepackage{doi}", "A \\href{my%20guide.pdf}{Read} B.", "A Read B."],
    ];
    for (const [name, cls, pre, body, want] of rows) {
      const r = new Engine().update("\\documentclass{" + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n", { cold: true });
      const t = r.chunks.join("").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim();
      check(name, t.endsWith(want) && !r.problems.some((p) => /url|href/.test(p.name)), [t, r.problems.map((p) => p.kind + ":" + p.name)]);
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
    // (and a format the preview can't give right is said, never a made-up value: a counter the preview doesn't have (the
    //  page's), a name that isn't a counter, one given through a macro, and values LaTeX refuses)
    const said = [
      ["Page [\\arabic{page}].", "arabic"], ["A[\\arabic{missing}].", "arabic"],
      ["\\newcounter{q}\\stepcounter{q}\\def\\which{q}A[\\arabic{\\which}].", "arabic"], ["\\newcounter{q}\\setcounter{q}{10}A[\\fnsymbol{q}].", "fnsymbol"],
      ["\\newcounter{q}\\setcounter{q}{27}A[\\alph{q}].", "alph"], ["\\newcounter{q}\\setcounter{q}{100001}A[\\Roman{q}].", "Roman"],
    ];
    // (a counter reset within one the renderer numbers, \newcounter{ex}[enumi], from 0 again at each item; one reset
    //  within a section too: as pdflatex)
    { const r = one("\\newcounter{ex}[enumi]\\begin{enumerate}\\item \\stepcounter{ex}A[\\arabic{ex}] \\item \\stepcounter{ex}B[\\arabic{ex}]\\end{enumerate} \\newcounter{sub}[section]\\section{X}\\stepcounter{sub}S[\\arabic{sub}].");
      check("format-of-a-counter-reset-by-an-item", /A\[1\].*B\[1\].*S\[1\]\.$/.test(txt(r)) && !r.problems.length, [txt(r)]); }
    check("formats-it-cant-give-are-said", said.every(([b, cmd]) => { const r = one(b); return r.problems.some((p) => p.kind === "command" && p.name === cmd) && !/\[[\d∗†‡§¶‖]+\]/.test(txt(r).replace(/\\\w+/g, "")); }), said.map(([b]) => txt(one(b))));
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
    // (\value of a counter the renderer steps isn't known where it is read: alone it is followed by its name; in an
    //  expression or a test, said, never a made-up number)
    const said = [["", "\\value{enumi}"], ["\\usepackage{calc}", "\\value{enumi}"], ["\\usepackage{calc}", "\\value{enumi}*2"], ["", "\\ifnum\\value{enumi}>5 1\\else 2\\fi"]].map(([p, x]) => new Engine().update("\\documentclass{article}" + p + "\\newcounter{n}\\begin{document}\\begin{enumerate}\\item A\\setcounter{n}{" + x + "}\\end{enumerate}\\end{document}", { cold: true }).problems.map((x) => x.name).filter((x) => x === "value").length);
    check("num-value-of-an-item-is-said", said.join() === "0,0,1,1", said);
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
    && B.citedKeys(["\\nocite{*}"]).all === true && B.citedKeys(["\\%\\cite{k} 100\\% % \\cite{no}"]).keys.join() === "k", null);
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
  // ---- the keys the render cites, as BibTeX reads them from the .aux (inputs.ts renderInputs, the worker's way): a \cite
  // inside a macro gets its entry; a \nocite{*} inside \verb is text, not a citation (pdfLaTeX with BibTeX's plain: [1]
  // and only that entry, each)
  const { renderInputs, inputsVersion } = await import("./inputs.ts");
  const KNOWN = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: FIX }]]);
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
  const pastP = past.problems.filter((p) => p.kind === "cites");
  check("bib-cite-keys-bound", CITE_KEYS === 4096 && atCap.cites.keys.length === CITE_KEYS && !atCap.cites.over && !atCap.problems.some((p) => p.kind === "cites")
    && past.cites.keys.length === CITE_KEYS && past.cites.over && pastP.length === 1 && pastP[0].name === "k" + (CITE_KEYS + 1), { at: atCap.cites.keys.length, past: past.cites.keys.length, pastP });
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
  // (without natbib's numbers, a \bibitem's own label, as before)
  check("natbib-labels-kept", /\[Ann\(2001\)\]/.test(plain(new Engine().update(NAT("sort").replace("\\usepackage[sort]{natbib}", ""), { cold: true }).chunks.join(""))), null);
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
  const { EXPR_DEPTH } = await import("./engine/render.mjs");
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

// ---- a \label in or after a display with no number (issues #18821, #18864): each pair \autoref, \ref as pdflatex prints it (its \autoref names a section in small letters)
{
  const see = (b, cls = "article") => new Engine().update(String.raw`\documentclass{${cls}}\usepackage{amsmath,hyperref}\begin{document}\section{A}\begin{equation}p\end{equation}\section{B}` + "\n" + b + String.raw` See [\autoref{s}] [\ref{s}]\end{document}`).chunks.join("").replace(/<math\b[\s\S]*?<\/math>/g, "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").replace(/^.*See /, "").trim();
  const E = (e, x, y = "") => String.raw`\begin{${e}}${x}\end{${e}}${y}`, L = String.raw`\label{s}`, sec = "[Section 2] [2]", eq = "[Equation 2] [2]", un = "[??] [??]", N = String.raw`\notag`, Q = String.raw`\tag{Q}`;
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

const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}: ${failed.join(", ")}` : `ok: the LaTeX editor's units, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
