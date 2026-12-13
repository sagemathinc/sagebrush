// ci: checks.3 order=111 runner=bun
// Agent-tool report logic moved from test-latex-tools.mjs. No DOM, browser, CLI bundle, clock or saved runner needed.
// Real engine results go through the worker's production reply builder, then the tool's production formatter.
// Every removed browser row has a named case and same-bug negative control recorded in the PR.
import assert from "node:assert/strict";
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installBeamer } from "./engine/render.mjs";
import * as beamer from "./engine/beamer.mjs";
import { itemKey } from "./engine/sagetex.mjs";
import { previewResult } from "./preview-result.ts";
import { latexCheck } from "./tools.ts";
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

const only = process.argv[2];
assert(!only || cases.has(only), `unknown case ${only}`);
let failures = 0;
for (const [name, f] of cases) if (!only || name === only) {
  try { await f(); console.log("ok", name); } catch (e) { failures++; console.error("FAIL", name, e); }
}
if (failures) process.exitCode = 1;
