// ci: checks.3 order=111 runner=bun
// Agent-tool report logic moved from test-latex-tools.mjs. No DOM, browser, CLI bundle, clock or saved runner needed.
// Real engine results go through the worker's production reply builder, then the tool's production formatter.
// Every removed browser row has a named case and same-bug negative control recorded in the PR.
import assert from "node:assert/strict";
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLengths, installBeamer, NEWPAGE } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
import * as beamer from "./engine/beamer.mjs";
import { itemKey, WRAPPER_VERSION } from "./engine/sagetex.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { previewResult } from "./preview-result.ts";
import { latexCheck } from "./tools.ts";
import { measurePage, pageSlices } from "./pages.ts";
import { TALK, OV, SAGE, BIG } from "./latex-tools-fixtures.mjs";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
installRefNames(refNamesCode); installSageShow(sageShowCode);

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
test("long-document-whole", () => {
  // 257 equal paragraphs of 64 KiB, over 16 MiB together (where the preview once stopped): all of them, nothing said
  const src = "paragraph\n".repeat(257), chunk = '<div class="p">' + "x".repeat(65536) + "</div>";
  const r = { chunks: Array(257).fill(chunk), chunkPos: Array.from({ length: 257 }, (_, i) => i * 10),
    stats: { outcome: "ok" }, beamer: false, frames: [], problems: [], sageItems: [] };
  const reply = previewResult(r, src);
  assert.equal(reply.groups, 257); assert.equal(new Set(reply.items.map((it) => it.g)).size, 257); assert.equal(reply.pos.length, 257);
  assert(!reply.items.some((it) => /bounderr/.test(it.h)));
  assert.deepEqual(json({ file: () => "/long.tex", text: () => src, lastCheck: () => reply.check, images: {} }).problems, []);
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
test("worker-replies", async () => {
  // The worker's own message handler (worker.ts), run here with a stand-in for the page's sagebrush-math.js: a document
  // whose saved plots take the preview past 16 MiB, all of it in the reply; and for a page that keeps what it was given
  // (diff), the first reply whole, then what an edit changed, and all of it again from a worker that has sent nothing.
  const dir = mkdtempSync(join(tmpdir(), "sb-latex-worker-"));
  try {
    writeFileSync(join(dir, "sagebrush-math.js"), `import k from ${JSON.stringify(import.meta.resolve("katex"))}; export const renderToString = k.renderToString; export const __renderToHTMLTree = k.__renderToHTMLTree;`);
    globalThis.location = { href: pathToFileURL(dir + "/").href };
    const got = []; globalThis.postMessage = (m) => got.push(m);
    await import("./worker.ts");
    const src = "\\documentclass{article}\n" + "% a comment line that the engine skips, here to make the source long\n".repeat(18000) + "\\begin{document}\n" + Array.from({ length: 100 }, (_, k) => "\\sageplot{plot(x^" + k + ")}\n\n").join("") + "\\end{document}\n";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><!--' + "x".repeat(140000) + "--></svg>";
    const plot = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
    const saved = new Engine().update(src).sageItems.map((it) => ({ key: itemKey(it), s: "ok", src: plot }));
    await self.onmessage({ data: { doc: 7, rev: 3, text: src, sage: { wrapper: WRAPPER_VERSION, saved } } });
    const r = got[0];
    assert.equal(r.ok, true, r.error); assert.equal(r.doc, 7); assert.equal(r.rev, 3);
    assert.equal(r.items.filter((it) => it.h.includes('class="sageplot')).length, 100);
    const ask = async (rev, text) => { got.length = 0; await self.onmessage({ data: { doc: 7, rev, text, diff: 1 } }); assert.equal(got.length, 1); assert.equal(got[0].rev, rev); return got[0]; };
    const one = "\\documentclass{article}\n\\begin{document}\n" + Array.from({ length: 40 }, (_, k) => "Paragraph " + k + ".\n\n").join("") + "\\end{document}\n";
    const a = await ask(4, one), b = await ask(5, one.replace("Paragraph 20.", "Changed.")), c = await ask(6, one.replace("Paragraph 20.", "Changed."));
    assert.equal(a.items, undefined); assert.equal(a.sent, undefined); assert.equal(a.base, null); assert.deepEqual(a.diff.map((d) => [d.from, d.drop, d.add.length]), [[0, 0, a.groups]]);
    assert.equal(b.base, 4); assert.equal(b.diff.length, 1); assert.equal(b.diff[0].drop, 1); assert.deepEqual(b.diff[0].add.map((f) => f.t), ["Changed."]);
    assert.equal(c.base, 5); assert.deepEqual(c.diff, []);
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
// pdfLaTeX (TeX Live 2023), pdfinfo and pdftotext -bbox: article, \setlength{\textheight}{34pt},
// \noindent A\\B\\C\\D\\E\\F\\G\\H\\I. Stack the three pages' lines at their measured pitch.
// The preview has its own page height: put its limit inside D, then check which lines each slice contains.
// Codex round 1 on #21953, pdfLaTeX (TeX Live 2023) as the reference: a rule after the last line, a long gap before a
// line, a raised word, each never cut through or left on a page of its own.
test("page-slices-ink-not-cut", () => {
  // (A, then a rule, then 900 pt of space: one page holding both, the space's own piece dropped)
  assert.deepEqual(pageSlices(1300, [], 1000, 60, [[10, 25], [30, 31]], [25]).map((p) => p.y), [0]);
  // (Title, a long gap, then ABCD and EFGH, the page's height inside ABCD: ABCD starts page two, intact)
  const g = pageSlices(1300, [], 1000, 60, [[10, 25], [990, 1010], [1015, 1035]], [25, 1010, 1035]);
  assert.deepEqual(g.map((p) => p.y), [0, 990]);
  // (lines above, then a word raised 7 px into the line before its own, the page's height inside its line: the cut
  //  above both lines, the raised word whole on page two)
  const r = pageSlices(1100, [], 1000, 60, [[10, 30], [960, 980], [985, 1005], [973, 990]], [30, 980, 1005]);
  assert.deepEqual(r.map((p) => p.y), [0, 960]);
  // (Codex round 2 on #21953: solid ink is crossed by any amount, an image never split one row from the rest; a float,
  //  a figure with its caption, is solid, so the two are never parted)
  assert.deepEqual(pageSlices(400, [], 179, 60, [[10, 20], [100, 180, true]], [20]).map((p) => p.y), [0, 100]);
  assert.deepEqual(pageSlices(1100, [], 990, 60, [[10, 30], [985, 1000], [900, 980, true], [900, 1000, true]], [30, 1000]).map((p) => p.y), [0, 900]);
});
test("page-slices-first-thing-after-a-tall-space", () => {
  // (a \\vspace taller than the page, then a line, or a rule: TeX drops the space at the page's top, one page)
  assert.deepEqual(pageSlices(1200, [], 1056, 60, [[1046, 1070]], [1070]), [{ y: 1046, h: 154 }]);
  assert.deepEqual(pageSlices(1200, [], 1056, 60, [[1013, 1133, true]], []), [{ y: 1013, h: 187 }]);
  // (a picture taller than the page at its top is cut by the page's height, as before)
  assert.deepEqual(pageSlices(1500, [], 1000, 60, [[0, 1500, true]], []).map((p) => p.y), [0, 1000]);
  assert.deepEqual(pageSlices(2900, [], 1000, 60, [[500, 2900, true]], []).map((p) => p.y), [500, 1500, 2500]);
});
test("page-slices-algorithm-is-solid", () => {
  const asked = [];
  const ownerDocument = { createTreeWalker: () => ({ nextNode: () => null }), createRange: () => ({}) };
  measurePage({ ownerDocument, getBoundingClientRect: () => ({ top: 0, height: 10 }), querySelectorAll: (s) => { asked.push(s); return []; } });
  assert.ok(asked.some((s) => s.includes("img") && s.split(", ").includes(".algorithm")), asked.join("\n"));
});
test("page-slices-whole-lines", () => {
  const slices = (ink, ph, h, most = 60) => {
    const node = { nodeValue: "text" }, top = 18;
    const ownerDocument = {
      createTreeWalker: () => { const nodes = [node]; return { nextNode: () => nodes.pop() }; },
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => ink.map(([a, b]) => ({ top: top + a, bottom: top + b })) }),
    };
    const m = measurePage({ ownerDocument, getBoundingClientRect: () => ({ top, height: h }), querySelectorAll: () => [] });
    return pageSlices(m.h, m.cuts, ph, most, m.ink, m.lines);
  };
  const letters = "ABCDEFGHI";
  const ink = Array.from(letters, (_, i) => [i * 11.955, i * 11.955 + 8.846788]);
  const pages = slices(ink, 40, 110);
  const text = pages.map(({ y, h }) => ink.map(([a, b], i) => a >= y && b <= y + h ? letters[i] : "").join(""));
  assert.deepEqual(text, ["ABC", "DEF", "GHI"]);
  // CLI, 120 "Note 001. The water in the lake is calm today." sentences, numbered consecutively.
  // At 1148 px words 1055–1077 straddle the cut. Start the next slice at the preceding line's bottom.
  const rows = [[1116.984375, 1140.984375], [1139.75, 1163.75], [1162.515625, 1186.515625]];
  assert.deepEqual(slices(rows, 1148, 1372), [{ y: 0, h: 1141 }, { y: 1141, h: 231 }]);
  assert.deepEqual(slices(rows, 1148, 1372, 1), [{ y: 0, h: 1141 }]);
  // A short run in the second line ends inside a taller one. Neither belongs on page one (the cut at the second line's
  // top, the latest place nothing drawn crosses).
  assert.deepEqual(slices([[26, 39], [5, 19.2], [28, 46]], 40, 55), [{ y: 0, h: 26 }, { y: 26, h: 29 }]);
  // No line fits, or a line ends exactly on the boundary: keep advancing, and drop empty space.
  assert.deepEqual(slices([[0, 60], [60, 80]], 40, 150), [{ y: 0, h: 40 }, { y: 40, h: 40 }]);
});

// pdfLaTeX (TeX Live 2023), pdfinfo and pdftotext per page, omitting folios and whitespace.
// Compare the text on each side of the actual page markers, including any spurious empty page.
const documentPages = (cls, body, pre = "") => new Engine().update("\\documentclass" + cls + "\\pagestyle{empty}" + pre +
  "\\begin{document}" + body + "\\end{document}").chunks.join("").split(NEWPAGE).map((s) => s.replace(/<[^>]+>|\s/g, ""));
test("maketitle-page", () => {
  const title = (cls, body = " Body") => documentPages(cls, "\\maketitle" + body, "\\title{Title}\\author{Author}\\date{}");
  for (const cls of ["[titlepage]{article}", "[11pt, titlepage, oneside]{article}", "{report}", "{book}"])
    assert.deepEqual(title(cls), ["TitleAuthor", "Body"], cls);
  for (const cls of ["{article}", "[notitlepage,titlepage]{article}", "[notitlepage]{report}", "[notitlepage]{book}"])
    assert.deepEqual(title(cls), ["TitleAuthorBody"], cls);
  assert.deepEqual(title("{report}", ""), ["TitleAuthor"]);
  // (a \thanks note is the title page's, at its foot, not the next page's)
  const thanks = documentPages("{report}", "\\maketitle Body", "\\title{Title}\\author{Author\\thanks{Funded.}}\\date{}");
  assert.equal(thanks.length, 2, JSON.stringify(thanks));
  assert.ok(/Funded/.test(thanks[0]) && !/Funded/.test(thanks[1]) && /Body/.test(thanks[1]), JSON.stringify(thanks));
  assert.deepEqual(title("{report}", "\\chapter{Alpha}\\clearpage\\chapter{Beta}"), ["TitleAuthor", "Chapter1Alpha", "Chapter2Beta"]);
  // (Codex round 1 on #21953, pdfLaTeX's pages: what comes before a title page is on the page before it; amsbook's
  //  \thanks at the start of the page after the title, ahead of the text; amsbook's title page with notitlepage too)
  for (const cls of ["{report}", "[titlepage]{article}"])
    assert.deepEqual(documentPages(cls, "Preface.\\maketitle Body", "\\title{Title}\\author{Author}\\date{}"), ["Preface.", "TitleAuthor", "Body"], cls);
  const ams = documentPages("{amsbook}", "\\maketitle Body", "\\title{Title}\\author{Author}\\thanks{Funded.}\\date{}");
  assert.ok(ams.length === 2 && !/Funded/.test(ams[0]) && /^Funded.*Body/.test(ams[1]), JSON.stringify(ams));
  assert.deepEqual(title("[notitlepage]{amsbook}").length, 2);
});
test("chapter-pages", () => {
  // Default book prints a blank verso too. The preview shows the two nonempty pages only.
  for (const cls of ["{report}", "{book}", "[openany]{book}"]) {
    assert.deepEqual(documentPages(cls, "\\chapter{Alpha}\\chapter{Beta}"), ["Chapter1Alpha", "Chapter2Beta"], cls);
    assert.deepEqual(documentPages(cls, "\\chapter{Alpha}\\appendix\\chapter{Beta}"), ["Chapter1Alpha", "AppendixABeta"], cls);
  }
  assert.deepEqual(documentPages("{report}", "Intro\\chapter*{Alpha}Text\\chapter{Beta}"), ["Intro", "AlphaText", "Chapter1Beta"]);
  assert.deepEqual(documentPages("{article}", "\\section{Alpha}\\appendix\\section{Beta}"), ["1AlphaABeta"]);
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
