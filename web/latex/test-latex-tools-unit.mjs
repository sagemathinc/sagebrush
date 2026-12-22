// ci: checks.3 order=111 runner=bun
// Agent-tool report logic moved from test-latex-tools.mjs. No DOM, browser, CLI bundle, clock or saved runner needed.
// Real engine results go through the worker's production reply builder, then the tool's production formatter.
// Every removed browser row has a named case and same-bug negative control recorded in the PR.
import assert from "node:assert/strict";
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installBeamer } from "./engine/render.mjs";
import * as beamer from "./engine/beamer.mjs";
import { itemKey, WRAPPER_VERSION } from "./engine/sagetex.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { previewResult } from "./preview-result.ts";
import { latexCheck } from "./tools.ts";
import { pageSlices } from "./pages.ts";
import { TALK, OV, SAGE, BIG } from "./latex-tools-fixtures.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree); installBeamer(beamer);
const lineOf = (text, needle) => text.slice(0, text.indexOf(needle)).split("\n").length;
const target = (file, text, r, images = {}) => ({ file: () => file, text: () => text,
  lastCheck: () => previewResult(r, text).check, images });
const json = (t) => JSON.parse(latexCheck(t).content[0].text);
const text = (t) => latexCheck(t, "text").content[0].text;
const talk = () => target("/talk.tex", TALK, new Engine({ images: { "wave.svg": "blob:wave" } }).update(TALK),
  { "wave.svg": "blob:wave", "missing.png": { why: "not found" } });
const cases = new Map();
const test = (name, f) => cases.set(name, f);

test("frames-titles-lines", () => {
  const j = json(talk());
  assert.equal(j.class, "beamer");
  assert.equal(j.frames.map((f) => f.title).join("|"), "|A picture|Math|Too much");
  assert.equal(j.frames[1].line, lineOf(TALK, "\\begin{frame}{A picture}"));
});
test("problem-severity-lines", () => {
  const j = json(talk()), p = (kind, name) => j.problems.find((x) => x.kind === kind && x.name === name);
  assert.equal(p("image", "missing.png")?.severity, "error");
  assert.equal(p("image", "missing.png")?.line, lineOf(TALK, "{missing.png}"));
  assert.equal(p("command", "mystery")?.line, lineOf(TALK, "\\mystery"));
  assert.equal(j.ok, false);
});
test("found-image", () => { assert(json(talk()).images.some((i) => i.name === "wave.svg" && i.found)); });
test("compiler-text", () => {
  const ct = text(talk());
  assert.match(ct, /^\/talk\.tex: beamer, 4 frames; 2 problems\n/);
  assert(ct.includes(`/talk.tex:${lineOf(TALK, "{missing.png}")}: error:`));
});
test("overlay-steps", () => {
  assert.equal(json(target("/ov.tex", OV, new Engine().update(OV))).frames.map((f) => f.steps).join(","), "3,1");
});
test("saved-code-states", () => {
  const e = new Engine(), initial = e.update(SAGE);
  e.opts.sage = { saved: initial.sageItems.map((it) => ({ key: itemKey(it), s: "ok", latex: "3x" })) };
  const j = json(target("/sage.tex", SAGE, e.update(SAGE)));
  assert.equal(j.code.map((x) => x.state).join(","), "ok,ok,ok");
  assert(!j.problems.some((x) => x.kind === "code"));
});
test("edited-code-states", () => {
  const e = new Engine(), initial = e.update(SAGE);
  e.opts.sage = { saved: initial.sageItems.map((it) => ({ key: itemKey(it), s: "ok", latex: "3x" })) };
  const edited = SAGE.replace("x^3 - 2*x", "x^3 - 3*x");
  const j = json(target("/sage.tex", edited, e.update(edited)));
  assert(j.code.every((x) => x.state === "not run"));
  assert(j.problems.some((x) => /sagebrush latex run/.test(x.message)));
});
test("input-file-lines", () => {
  const src = "\\documentclass{article}\n\\begin{document}\nA.\n\\input{part}\n\\end{document}\n";
  const opts = { inputs: { files: new Map([["/doc/part.tex", "One from part.\n\\zzq here.\n"]]), resolve: () => ({ key: "/doc/part.tex" }), jobname: "/doc/art.tex", version: "one" } };
  const t = target("/doc/art.tex", src, new Engine().update(src, opts));
  const zq = json(t).problems.find((x) => x.name === "zzq");
  assert.equal(zq?.file, "/doc/part.tex"); assert.equal(zq?.line, 2); assert.equal(zq?.input_line, 4);
  assert(text(t).includes("/doc/part.tex:2: warning: \\zzq"));
});
test("oversize-frame-warning", () => {
  const e = new Engine(), initial = e.update(BIG);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><!--' + "x".repeat(140000) + '--></svg>';
  e.opts.sage = { saved: initial.sageItems.map((it) => ({ key: itemKey(it), s: "ok", src: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64") })) };
  const r = e.update(BIG);
  assert(r.chunks.some((h) => h.includes('class="sageplot') && Buffer.byteLength(h) > 128 * 1024));
  const reply = previewResult(r, BIG);
  assert(reply.items.some((it) => it.h.includes('class="sageplot')));
  const t = target("/big.tex", BIG, r);
  const big = json(t).problems.filter((x) => x.kind === "toolarge");
  assert.equal(big.length, 1); assert.equal(big[0].severity, "warning");
  assert.equal(big[0].line, lineOf(BIG, "\\begin{frame}{Long}"));
  assert.match(big[0].message, /slide is too large/); assert.match(big[0].message, /128 KiB/);
});
test("document-bound-warning", () => {
  // 257 equal paragraphs, each 64 KiB of text plus its wrapper. Over 16 MiB, below the per-piece limit:
  // exactly 255 paragraphs fit with the final note; paragraph 256 starts at source line 256.
  const src = "paragraph\n".repeat(257), chunk = '<div class="p">' + "x".repeat(65536) + "</div>";
  const r = { chunks: Array(257).fill(chunk), chunkPos: Array.from({ length: 257 }, (_, i) => i * 10),
    stats: { outcome: "ok" }, beamer: false, frames: [], problems: [], sageItems: [] };
  const reply = previewResult(r, src), note = reply.items.at(-1).h;
  assert.equal(reply.tooLarge, true); assert.match(note, /from line 256 of/);
  const j = json({ file: () => "/long.tex", text: () => src, lastCheck: () => reply.check, images: {} });
  const tl = j.problems.filter((x) => x.kind === "toolong");
  assert.equal(tl.length, 1); assert.equal(tl[0].severity, "warning"); assert.equal(tl[0].line, 256);
  assert.match(tl[0].message, /16 MiB/);
});
test("errored-item-no-code", () => {
  // (an item the preview refuses keeps its error and name in the report, never its code, though the item holds it: a
  //  \\sageplot option the preview can't apply, which is refused before it runs; the editor's Run must not run it)
  const src = "\\documentclass{article}\n\\begin{document}\n\\sageplot[bogus=1]{plot(x)}\n\n$\\sage{2 + 2}$\n\\end{document}\n";
  const r = new Engine().update(src);
  assert.equal(r.sageItems[0].err, "plotopts"); assert.equal(typeof r.sageItems[0].code, "string");
  const sage = previewResult(r, src).check.sage;
  assert.equal(sage[0].err, "plotopts"); assert.equal(sage[0].name, "bogus=1"); assert(!("code" in sage[0]), JSON.stringify(sage[0]));
  assert.equal(sage[1].err, null); assert.equal(sage[1].code, "2 + 2");
});
test("worker-reply-past-bound", async () => {
  // The worker's own message handler (worker.ts), run here with a stand-in for the page's sagebrush-math.js: a document
  // whose saved plots take the preview past 16 MiB. Its reply cuts there, with the note at the source line of the first
  // plot not shown, read from the text the page sent.
  const dir = mkdtempSync(join(tmpdir(), "sb-latex-worker-"));
  try {
    writeFileSync(join(dir, "sagebrush-math.js"), `import k from ${JSON.stringify(import.meta.resolve("katex"))}; export const renderToString = k.renderToString; export const __renderToHTMLTree = k.__renderToHTMLTree;`);
    globalThis.location = { href: pathToFileURL(dir + "/").href };
    const got = []; globalThis.postMessage = (m) => got.push(m);
    await import("./worker.ts");
    // (1.2 MiB of comment lines first: the note's line is read from all of the text sent, not a prefix of it (#13736))
    const src = "\\documentclass{article}\n" + "% a comment line that the engine skips, here to make the source long\n".repeat(18000) + "\\begin{document}\n" + Array.from({ length: 100 }, (_, k) => "\\sageplot{plot(x^" + k + ")}\n\n").join("") + "\\end{document}\n";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><!--' + "x".repeat(140000) + "--></svg>";
    const plot = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
    const saved = new Engine().update(src).sageItems.map((it) => ({ key: itemKey(it), s: "ok", src: plot }));
    await self.onmessage({ data: { doc: 7, rev: 3, text: src, sage: { wrapper: WRAPPER_VERSION, saved } } });
    const r = got[0];
    assert.equal(r.ok, true, r.error); assert.equal(r.doc, 7); assert.equal(r.rev, 3); assert.equal(r.tooLarge, true);
    const shown = r.items.filter((it) => it.h.includes('class="sageplot')).length;
    assert(shown > 10 && shown < 100, String(shown));
    const line = lineOf(src, "plot(x^" + shown + ")");
    assert.match(r.items.at(-1).h, new RegExp("from line " + line + " of"));
    const tl = r.check.problems.filter((x) => x.kind === "toolong");
    assert.equal(tl.length, 1); assert.equal(lineOf(src.slice(0, tl[0].at) + "\uffff", "\uffff"), line);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// (a document's pages, pages.ts: cut at each page break, then by the page height; a part or a piece with nothing drawn
//  is no page; whole pixels)
test("page-slices-breaks-then-height", () => {
  const P = 1000;
  assert.deepEqual(pageSlices(600, [], P, 60), [{ y: 0, h: 600 }], "no break, shorter than a page: one page");
  assert.deepEqual(pageSlices(2500, [], P, 60).map((p) => p.h), [1000, 1000, 500], "no break: cut by the height");
  // (two \newpage's in a short document: three pages, not the one its 600 px make)
  assert.deepEqual(pageSlices(600, [[180, 200], [380, 400]], P, 60), [{ y: 0, h: 180 }, { y: 200, h: 180 }, { y: 400, h: 200 }]);
  // (a part taller than a page: cut again)
  assert.deepEqual(pageSlices(1700, [[1500, 1520]], P, 60).map((p) => [p.y, p.h]), [[0, 1000], [1000, 500], [1520, 180]]);
  // (out of order, and at most `most`; none when most is 0)
  assert.deepEqual(pageSlices(600, [[380, 400], [180, 200]], P, 60).map((p) => p.y), [0, 200, 400]);
  assert.equal(pageSlices(100000, [], P, 7).length, 7);
  assert.deepEqual(pageSlices(600, [], P, 0), []);
  // (whole pixels: a fractional remainder is its own piece, never 0 high)
  const f = pageSlices(1000.4, [[999.6, 1000.2]], P, 60);
  assert.ok(f.every((p) => p.h >= 1 && Number.isInteger(p.y) && Number.isInteger(p.h)), JSON.stringify(f));
});
test("page-slices-nothing-drawn-no-page", () => {
  const P = 1000;
  // (A, then 1077 px of \vspace, a break, B: two pages, the space's own piece dropped)
  assert.deepEqual(pageSlices(1200, [[1110, 1130]], P, 60, [[50, 70], [1140, 1160]]).map((p) => p.y), [0, 1130]);
  // (a break at the end, or the start, with nothing after or before it: one page)
  assert.equal(pageSlices(300, [[100, 120]], P, 60, [[50, 70]]).length, 1);
  assert.equal(pageSlices(300, [[100, 120]], P, 60, [[150, 170]]).length, 1);
  // (A, a break, only a \bigskip, a break, B: two pages)
  assert.equal(pageSlices(400, [[100, 120], [160, 180]], P, 60, [[50, 70], [200, 220]]).length, 2);
  // (nothing drawn at all: the one page the preview shows)
  assert.equal(pageSlices(300, [], P, 60, []).length, 1);
});
test("newpage-twocolumn-is-a-column-break", () => {
  const html = (cls, body) => new Engine({}).update("\\documentclass" + cls + "\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join("");
  const n = (h) => (h.match(/class="newpage"/g) || []).length;
  assert.equal(n(html("{article}", "A\\newpage B")), 1, "one column: a page break");
  assert.equal(n(html("[twocolumn]{article}", "A\\newpage B")), 0, "two columns: \\newpage ends the column");
  assert.equal(n(html("[twocolumn]{article}", "A\\clearpage B")), 1, "two columns: \\clearpage still ends the page");
  // (the second column's \newpage ends the page; after \onecolumn, \newpage ends the page again; \twocolumn begins a
  //  page in its first column)
  assert.equal(n(html("[twocolumn]{article}", "A\\newpage B\\newpage C")), 1, "two columns, A | B, then C on page 2");
  assert.equal(n(html("[twocolumn]{article}", "A\\newpage B\\newpage C\\newpage D\\newpage E")), 2, "two columns: A|B, C|D, E");
  assert.equal(n(html("[twocolumn]{article}", "Paper\\clearpage\\onecolumn Appendix A\\newpage Appendix B")), 2, "after \\onecolumn: each \\newpage a page");
  assert.equal(n(html("{article}", "A\\twocolumn B\\newpage C\\newpage D")), 2, "\\twocolumn: a page, then B | C, then D");
  // (\twocolumn[...]: its text drawn at the top, across the page: \twocolumn[\maketitle]'s title and author, a
  //  \section*'s heading)
  const tit = html("[twocolumn]{article}", "\\title{The Title}\\author{An Author}\\twocolumn[\\maketitle]Body.");
  assert.ok(/The Title/.test(tit) && /An Author/.test(tit) && /Body\./.test(tit), "\\twocolumn[\\maketitle]: title and author drawn");
  const sec = html("{article}", "Intro.\\twocolumn[\\section*{Wide heading}]Body.");
  assert.ok(/Wide heading/.test(sec) && n(sec) === 1, "\\twocolumn[\\section*{...}]: the heading drawn, after the page break");
  // (its text in a group and a paragraph of its own: the declarations end with it, the body a paragraph after it)
  const iso = html("[twocolumn]{article}", "\\twocolumn[\\centering\\Large\\bfseries Annual Report]Body text.");
  const paras = [...iso.matchAll(/<div class="p([^"]*)">([\s\S]*?)<\/div>/g)].map((m) => [m[1], m[2].replace(/<[^>]+>/g, "")]);
  const title = paras.find((p) => /Annual Report/.test(p[1])), body = paras.find((p) => /Body text/.test(p[1]));
  assert.ok(title && body && title !== body, "the title and the body: two paragraphs, not 'Annual ReportBody text.'");
  assert.ok(/al-c/.test(title[0]) && !/al-c/.test(body[0]), "\\centering: the title's paragraph only");
  const bodyHtml = iso.slice(iso.indexOf("Body text") - 200, iso.indexOf("Body text"));
  assert.ok(!/sz-Large|class="b"/.test(bodyHtml.slice(bodyHtml.lastIndexOf('<div class="p'))), "\\Large and \\bfseries: not on the body");
});

const only = process.argv[2];
assert(!only || cases.has(only), `unknown case ${only}`);
let failures = 0;
for (const [name, f] of cases) if (!only || name === only) {
  try { await f(); console.log("ok", name); } catch (e) { failures++; console.error("FAIL", name, e); }
}
// (an explicit exit: the worker's module, once imported, keeps the event loop open)
process.exit(failures ? 1 : 0);
