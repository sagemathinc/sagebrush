import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseFragment } from "parse5";
import { render } from "../web/markdown";
import { buildIndex, hook } from "../web/myst";
import { parseToc, buildBook, titleOf, bookConfig, BOUNDS, type BookCap, type Book } from "../web/myst/book";
import { badChapterName, chapterFile, resolveIn, resolvePart, insideOf } from "../web/workspace/book-names";

// MyST notebooks P2, the book (plan-myst-notebooks-p2 r2): the _toc.yml reader and its refusals, the bounds, the book
// index (numbers from the TOC, labels as each chapter numbers them, the I/O it does), cross-chapter references
// against the published book (test/myst/built-book-p2.json), precedence, the cache, a stopped build, the names'
// rules at their own interfaces (D1, D2, D4), and what the renderer writes for a book, parsed as a browser parses it.

const dir = __dirname + "/../../test/myst/";
const enc = (s: string) => new TextEncoder().encode(s);
// (the reader, web/notebook/myst.js, an ES module: a copy for node importing tsc's build of ./myst-head.js, as
// test/myst-notebooks.test.ts does)
const copies = mkdtempSync(join(tmpdir(), "sb-mystbook-"));
writeFileSync(join(copies, "package.json"), '{"type":"module"}\n');
const reader = readFileSync(__dirname + "/../../web/notebook/myst.js", "utf8");
writeFileSync(join(copies, "myst.js"), reader.replace('from "./myst-head.js"', `from ${JSON.stringify(pathToFileURL(__dirname + "/../web/notebook/myst-head.js").href)}`));
const load = () => new Function("u", "return import(u)")(pathToFileURL(join(copies, "myst.js")).href);
const FIXTURE = ["00-Intro", "03-Number_Theory", "07-Computing_DL", "08-CRT_Bezout", "09-Improving_DL"];
const MYST_FM = "---\njupytext:\n  text_representation:\n    extension: .md\n    format_name: myst\nkernelspec:\n  language: sage\n  name: sage-10.7\n---\n";

// A capability over files in memory, as the page's does it (web/workspace/book-cap.ts): has() by name (no content),
// read() refusing past `max` as readUpTo does; every read recorded
let books = 0;
function fakeCap(files: Map<string, Uint8Array>, self: string, book = `/book${++books}`) {
  const reads: string[] = [];
  let alive = true;
  const cap: BookCap = {
    // (each its own book: the asset's cache holds one book, keyed by it; tests don't share it unless they say so)
    book,
    self,
    live: () => alive,
    has: async (n) => files.has(n),
    read: async (n, max) => {
      reads.push(n);
      const b = files.get(n);
      if (!b) return { refused: "missing" };
      return b.length > max ? { refused: "large" } : { bytes: b };
    },
    open: async () => "opened",
    take: () => null,
  };
  return { cap, reads, kill: () => { alive = false; } };
}
const fixtureFiles = () => new Map<string, Uint8Array>([["_toc.yml", readFileSync(dir + "_toc.yml")], ...FIXTURE.map((c) => [c + ".md", readFileSync(dir + c + ".md")] as [string, Uint8Array])]);
const go = async (cap: BookCap) => buildBook(cap, new AbortController().signal);
const bookOf = (r: any): Book => { assert.ok(r && "book" in r, `a book: ${JSON.stringify(r)}`); return r.book; };

test("R-1: pcimc's _toc.yml read by the closed grammar: its root, its parts, its order", () => {
  const r = parseToc(readFileSync(dir + "_toc.yml", "utf8"));
  assert.ok("toc" in r, JSON.stringify(r));
  const t = (r as any).toc;
  assert.equal(t.root, "00-Intro");
  assert.deepEqual(t.parts.map((p: any) => [p.caption, p.numbered, p.chapters.length]), [["Chapters", true, 17], ["Endmatter", false, 1]]);
  assert.equal(t.parts[0].chapters[8], "09-Improving_DL");
  assert.deepEqual(t.parts[1].chapters, ["18-Homework"]);
  // (the other accepted forms: chapters without parts (unnumbered, as jupyter-book has them), quoted values, comments)
  const flat = parseToc('# a book\nformat: jb-book\nroot: "intro"\nchapters:\n- file: a\n  # between\n- file: \'b.md\'\n');
  assert.deepEqual(flat, { toc: { root: "intro", parts: [{ caption: "", numbered: false, chapters: ["a", "b.md"] }] } });
  const nested = parseToc("format: jb-book\nroot: r\nparts:\n  - caption: A\n    numbered: true\n    chapters:\n      - file: x/a\n  - chapters:\n    - file: c\n    caption: B\n");
  assert.deepEqual(nested, { toc: { root: "r", parts: [{ caption: "A", numbered: true, chapters: ["x/a"] }, { caption: "B", numbered: false, chapters: ["c"] }] } });
});

test("R-1: every other TOC refused whole, before any chapter is read", async () => {
  const bad: [string, RegExp][] = [
    ["format: jb-book\nroot: x\nsections:\n- file: a\n", /isn't read/],
    ["format: jb-book\nparts:\n- caption: A\n  sections:\n  - file: a\n", /isn't read/],
    ["format: jb-book\ntitle: My book\n", /isn't read/],
    ["format: jb-article\nroot: x\n", /jb-book/],
    ["root: x\n", /format/],
    ["format: jb-book\nroot: x # a comment\n", /not a plain or quoted value/],
    ["format: jb-book\nroot: &a x\n", /not a plain or quoted value/],
    ["format: jb-book\nroot: *a\n", /not a plain or quoted value/],
    ["format: jb-book\nroot: !!str x\n", /not a plain or quoted value/],
    ["format: jb-book\nchapters: [a, b]\n", /not a plain or quoted value/],
    ["format: jb-book\nroot: {file: x}\n", /not a plain or quoted value/],
    ["format: jb-book\nroot: |\n  x\n", /not a plain or quoted value/],
    ["format: jb-book\nroot: \"a\\\"b\"\n", /not a plain or quoted value/],
    ["---\nformat: jb-book\n", /not "key: value"/],
    ["format: jb-book\nroot: x\nroot: y\n", /twice/],
    ["format: jb-book\n\troot: x\n", /a tab/],
    ["format: jb-book\nchapters:\n- file: a\n  title: A\n", /only/],
    ["format: jb-book\nchapters:\n- url: https://x\n", /file/],
    ["format: jb-book\nparts:\n- caption: A\n  numbered: 2\n", /true or false/],
    ["format: jb-book\nparts:\n- caption: A\nchapters:\n- file: a\n", /a part has chapters/],
    ["format: jb-book\nchapters:\n- file: ../x\n", /dot-segment/],
    ["format: jb-book\nchapters:\n- file: /elsewhere/secret\n", /absolute/],
    ["format: jb-book\nchapters:\n- file: https://x/y\n", /scheme/],
    ["format: jb-book\nchapters:\n- file: //host/x\n", /authority/],
    ["format: jb-book\nchapters:\n- file: file:x\n", /scheme/],
    ["format: jb-book\nchapters:\n- file: a\\b\n", /absolute/],
    ["format: jb-book\nroot: a/./b\n", /dot-segment/],
    // (no root: jupyter-book's MalformedError, whether chapters, parts or neither follow)
    ["format: jb-book\nchapters:\n- file: a\n", /no "root"/],
    ["format: jb-book\nparts:\n- caption: A\n  chapters:\n  - file: a\n", /no "root"/],
    ["format: jb-book\n", /no "root"/],
    ["format: jb-book\nroot: \"\"\nchapters:\n- file: a\n", /dot-segment/],
  ];
  for (const [toc, why] of bad) {
    const r = parseToc(toc);
    assert.ok("refused" in r && why.test((r as any).refused), `${JSON.stringify(toc)}: refused (${why}), got ${JSON.stringify(r)}`);
    // (and through a build: the TOC read, nothing after it)
    const f = fakeCap(new Map([["_toc.yml", enc(toc)], ["a.md", enc(MYST_FM + "# A\n")]]), "a.ipynb");
    const b = await go(f.cap);
    assert.ok(b && "refused" in b, `${JSON.stringify(toc)}: the build refused`);
    assert.deepEqual(f.reads, ["_toc.yml"], `${JSON.stringify(toc)}: no read past the refusal`);
  }
});

test("D1, D2's rule at its own interface: each name refused with its reason; extensions settled", () => {
  const codes: [string, string | null][] = [
    ["07-Computing_DL", null], ["part/ch.md", null], ["a b", null],
    ["../x", "dot-segment"], ["a/../b", "dot-segment"], ["./a", "dot-segment"], ["a//b", "dot-segment"], ["a/", "dot-segment"],
    ["/elsewhere/secret", "absolute"], ["\\x", "absolute"], ["a\\b", "absolute"],
    ["//host/x", "authority"], ["\\\\host\\x", "authority"],
    ["https://x", "scheme"], ["file:x", "scheme"], ["javascript:alert(1)", "scheme"],
    ["a\u0000b", "control"], ["a\nb", "control"], ["a\u007fb", "control"],
    ["x".repeat(255), null], ["x".repeat(256), "length"], ["é".repeat(128), "length"],
    [Array(8).fill("d").join("/"), null], [Array(9).fill("d").join("/"), "segments"],
  ];
  for (const [n, want] of codes) assert.equal(badChapterName(n), want, JSON.stringify(n.slice(0, 40)));
  assert.equal(chapterFile("07-Computing_DL"), "07-Computing_DL.md");
  assert.equal(chapterFile("x/a.MD"), "x/a.MD");
  assert.equal(chapterFile("notes.txt"), "notes.txt.md");
  assert.equal(chapterFile("ch.ipynb"), null);
  // resolveIn: the rule, the extension, normPath, the folder; D4 alone, on a resolved path
  assert.deepEqual(resolveIn("/b", "07-Computing_DL", true), { path: "/b/07-Computing_DL.md" });
  assert.deepEqual(resolveIn("/b", "_toc.yml", false), { path: "/b/_toc.yml" });
  assert.deepEqual(resolveIn("/b", "notes.txt", true), { path: "/b/notes.txt.md" });
  assert.deepEqual(resolveIn("/b", "ch.ipynb", true), { refused: "extension" });
  assert.deepEqual(resolveIn("/b", "x.bin", false), { refused: "extension" });
  assert.deepEqual(resolveIn("/b", "/elsewhere/secret", true), { refused: "absolute" });
  assert.deepEqual(resolveIn("/b", "../x.md", false), { refused: "dot-segment" });
  assert.deepEqual(insideOf("/b", "/elsewhere/secret.md"), { refused: "outside" });
  assert.deepEqual(insideOf("/b", "/bb/x.md"), { refused: "outside" });
  assert.deepEqual(insideOf("/b", "/b/x.md"), { path: "/b/x.md" });
});

test("bounds at equality accepted, one over refused, nothing read past a refusal", async () => {
  const pad = (s: string, n: number) => s + "#".repeat(n - enc(s).length - 1) + "\n";
  // the TOC: 64 KiB / +1
  for (const [size, ok] of [[BOUNDS.toc, true], [BOUNDS.toc + 1, false]] as const) {
    const toc = pad("format: jb-book\nroot: r\nchapters:\n- file: a\n", size);
    assert.equal(enc(toc).length, size);
    const f = fakeCap(new Map([["_toc.yml", enc(toc)], ["a.md", enc(MYST_FM + "# A\n")]]), "a.ipynb");
    const r = await go(f.cap);
    assert.equal(!!r && "book" in r, ok, `a TOC of ${size} B`);
    assert.deepEqual(f.reads, ok ? ["_toc.yml", "a.md"] : ["_toc.yml"]);
  }
  // a scalar: 255 / 256 bytes
  assert.ok("toc" in parseToc(`format: jb-book\nroot: ${"r".repeat(255)}\n`));
  assert.ok("refused" in parseToc(`format: jb-book\nroot: ${"r".repeat(256)}\n`));
  // 8 / 9 segments
  assert.ok("toc" in parseToc(`format: jb-book\nroot: ${Array(8).fill("d").join("/")}\n`));
  assert.ok("refused" in parseToc(`format: jb-book\nroot: ${Array(9).fill("d").join("/")}\n`));
  // chapters: 200 / 201 (the root counts)
  const many = (n: number) => "format: jb-book\nroot: r\nchapters:\n" + Array.from({ length: n - 1 }, (_, i) => `- file: c${i}\n`).join("");
  assert.ok("toc" in parseToc(many(200)));
  assert.deepEqual(parseToc(many(201)), { refused: "large" });
  // a chapter: 2 MiB / +1
  for (const [size, ok] of [[BOUNDS.chapter, true], [BOUNDS.chapter + 1, false]] as const) {
    const md = pad(MYST_FM + "# A\n", size);
    const f = fakeCap(new Map([["_toc.yml", enc("format: jb-book\nroot: r\nchapters:\n- file: a\n- file: b\n")], ["a.md", enc(md)], ["b.md", enc(MYST_FM + "# B\n")]]), "b.ipynb");
    const r = await go(f.cap);
    assert.equal(!!r && "book" in r, ok, `a chapter of ${size} B`);
    assert.deepEqual(f.reads, ok ? ["_toc.yml", "a.md", "b.md"] : ["_toc.yml", "a.md"]);
  }
  // all chapters: 32 MiB / +1 (16 of 2 MiB, then one more byte)
  const big = enc(pad(MYST_FM + "# C\n", BOUNDS.chapter));
  for (const [extra, ok] of [[0, true], [1, false]] as const) {
    const files = new Map<string, Uint8Array>();
    let toc = "format: jb-book\nroot: r\nchapters:\n";
    for (let i = 0; i < 16; i++) { files.set(`c${i}.md`, big); toc += `- file: c${i}\n`; }
    if (extra) { files.set("z.md", enc("x")); toc += "- file: z\n"; }
    files.set("_toc.yml", enc(toc));
    const f = fakeCap(files, "c0.ipynb");
    const r = await go(f.cap);
    assert.equal(!!r && "book" in r, ok, `16 × 2 MiB${extra ? " + 1 B" : ""}`);
    assert.equal(f.reads.length, 1 + 16, "no read past 32 MiB");
  }
  // labels: 20,000 / 20,001
  for (const [n, ok] of [[BOUNDS.labels, true], [BOUNDS.labels + 1, false]] as const) {
    const md = MYST_FM + Array.from({ length: n }, (_, i) => `(l${i})=\n`).join("");
    const f = fakeCap(new Map([["_toc.yml", enc("format: jb-book\nroot: r\nchapters:\n- file: a\n")], ["a.md", enc(md)]]), "x.ipynb");
    const r = await go(f.cap);
    assert.equal(!!r && "book" in r, ok, `${n} labels`);
  }
});

test("the fixture's book: numbers by the TOC (missing chapters keep their places), its own chapter, its I/O exactly", async () => {
  const f = fakeCap(fixtureFiles(), "09-Improving_DL.ipynb");
  const book = bookOf(await go(f.cap));
  assert.deepEqual(f.reads, ["_toc.yml", "00-Intro.md", "03-Number_Theory.md", "07-Computing_DL.md", "08-CRT_Bezout.md", "09-Improving_DL.md"], "1 TOC read + 1 per present .md, in order");
  assert.deepEqual(book.chapters.map((c) => [c.entry, c.number, c.present]), [
    ["00-Intro", 0, true], ...Array.from({ length: 17 }, (_, i) => {
      const e = ["01-WhatIsCrypto", "02-Python", "03-Number_Theory", "04-Modular_Arithmetic", "05-Powers", "06-DH_and_ElGamal", "07-Computing_DL", "08-CRT_Bezout", "09-Improving_DL", "10-RSA", "11-Primality", "12-Factorization", "13-Square_Roots", "14-Quad_Sieve_Index_Calc", "15-Digital_Signatures", "16-Elliptic_Curves", "17-AES"][i];
      return [e, i + 1, FIXTURE.includes(e)];
    }), ["18-Homework", 0, false],
  ]);
  assert.equal(book.chapters[book.own].entry, "09-Improving_DL");
  // (each present chapter's number by the TOC is its name's, as P1 numbered it alone)
  for (const c of book.chapters.filter((c) => c.present)) assert.equal(c.number, +(/^(\d+)-/.exec(c.entry)![1]), c.entry);
  assert.deepEqual(book.chapters.filter((c) => c.present).map((c) => c.title), ["About this Book", "Number Theory", "Computing Discrete Logs", "The Chinese Remainder Theorem and Generalized Bezout's Lemma", "Improvements on Computations of Discrete Logs"]);
  // a rebuild: the same reads again (the cache saves indexing, not reading)
  f.reads.length = 0;
  bookOf(await go(f.cap));
  assert.equal(f.reads.length, 6);
});

// a chapter's Markdown cells rendered in its book, as the notebook renders them: [target chapter, text] of its book links
async function bookRefs(name: string, files = fixtureFiles()) {
  const { fromMyst } = await load();
  let k = 0;
  const doc = fromMyst(name + ".md", new TextDecoder().decode(files.get(name + ".md")!), () => `c${k++}`);
  const book = bookOf(await go(fakeCap(files, name + ".ipynb").cap));
  const md = doc.cells.filter((c: any) => c.type === "markdown");
  const idx = buildIndex(md.map((c: any) => ({ id: c.id, text: c.code })), book.chapters[book.own].number);
  const html = md.map((c: any) => render(c.code, { myst: hook(idx, c.id, undefined, book) })).join("\n");
  const links = [...html.matchAll(/<a href="#" class="myst-ref myst-ref-book" data-myst-ref="([^"]*)">([\s\S]*?)<\/a>/g)].map((m) => {
    const lab = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    return [book.chapters[book.labels.get(lab)!.chapter].entry, text(m[2])];
  });
  return { book, html, links };
}
const text = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const norm = (s: string) => s.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

test("R-3: the 10 cross-chapter references among the fixture's chapters read as the published book's, in order", async () => {
  const built = JSON.parse(readFileSync(dir + "built-book-p2.json", "utf8"));
  let all = 0;
  const want: Record<string, number> = { "00-Intro": 3, "03-Number_Theory": 0, "07-Computing_DL": 0, "08-CRT_Bezout": 1, "09-Improving_DL": 6 };
  for (const name of FIXTURE) {
    const { links } = await bookRefs(name);
    // (the published page's links to other chapters' pages, in order: ours must be among them, in that order)
    const theirs: [string, string][] = built.chapters[name].refs.filter((r: any) => r.to !== "here").map((r: any) => [r.to.replace(/\.html$/, ""), norm(r.text)]);
    let j = 0;
    for (const [to, t] of links) {
      while (j < theirs.length && !(theirs[j][0] === to && theirs[j][1] === norm(t))) j++;
      assert.ok(j < theirs.length, `${name}: "${t}" → ${to}, in the published page's order`);
      j++;
    }
    assert.equal(links.length, want[name], `${name}: its cross-chapter references into the fixture's chapters`);
    all += links.length;
  }
  assert.equal(all, 10);
});

test("{tableofcontents} in the book: a nav, an ol per part, the open chapter current, missing ones by name", async () => {
  const book = bookOf(await go(fakeCap(fixtureFiles(), "09-Improving_DL.ipynb").cap));
  const html = render("```{tableofcontents}\n```", { myst: hook(buildIndex([], 9), "x", undefined, book) });
  assert.match(html, /^<nav class="myst-toc" aria-label="Contents">/);
  const items = [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => [/<a /.test(m[1]) ? "link" : /aria-current="page"/.test(m[1]) ? "current" : "text", text(m[1])]);
  assert.deepEqual(items[0], ["link", "About this Book"]);
  assert.deepEqual(items[3], ["link", "3 · Number Theory"]);
  assert.deepEqual(items[4], ["text", "4 · 04-Modular_Arithmetic (not in this folder)"]);
  assert.deepEqual(items[9], ["current", "9 · Improvements on Computations of Discrete Logs"]);
  assert.deepEqual(items[17], ["text", "17 · 17-AES (not in this folder)"]);
  assert.deepEqual(items[18], ["text", "18-Homework (not in this folder)"]);
  assert.equal(items.length, 19);
  assert.deepEqual([...html.matchAll(/<p class="myst-toc-part">(.*?)<\/p>/g)].map((m) => m[1]), ["Chapters", "Endmatter"]);
  // without a book: P1's note
  assert.match(render("```{tableofcontents}\n```", { myst: hook(buildIndex([], 9), "x") }), /open _toc\.yml's chapters from the file browser/);
});

test("precedence: a label in two chapters, the open one's own label, a chapter of another kind, a non-MyST chapter", async () => {
  const thm = (lab: string, title: string) => `\`\`\`{prf:theorem} ${title}\n:label: ${lab}\nBody.\n\`\`\`\n`;
  const files = new Map<string, Uint8Array>([
    ["_toc.yml", enc("format: jb-book\nroot: r\nparts:\n- caption: P\n  numbered: true\n  chapters:\n  - file: a\n  - file: b\n  - file: c.ipynb\n  - file: d\n  - file: e\n")],
    ["a.md", enc(MYST_FM + "# A\n" + thm("dup", "In A") + thm("onlyA", "Only A"))],
    ["b.md", enc(MYST_FM + "# B\n" + thm("dup", "In B") + thm("mine", "B's"))],
    ["c.ipynb", enc("{}")],
    ["d.md", enc("# Not MyST\n(dlab)=\n")],
    ["e.md", enc(MYST_FM + "# E\n" + thm("mine", "E's own") + "{prf:ref}`dup` {prf:ref}`mine` {prf:ref}`onlyA` {prf:ref}`dlab`\n")],
  ]);
  const f = fakeCap(files, "e.ipynb");
  const book = bookOf(await go(f.cap));
  // (c) listed, never read, no labels; (d) read, listed, not MyST, no labels
  assert.deepEqual(f.reads, ["_toc.yml", "a.md", "b.md", "d.md", "e.md"]);
  assert.deepEqual(book.chapters.map((c) => [c.entry, c.number, c.present, c.myst]), [["r", 0, false, false], ["a", 1, true, true], ["b", 2, true, true], ["c.ipynb", 3, false, false], ["d", 4, true, false], ["e", 5, true, true]]);
  assert.equal(book.labels.has("dlab"), false);
  // (a) the first in the TOC's order, said; (b) the open notebook's own label wins
  assert.deepEqual(book.labels.get("dup"), { chapter: 1, kind: "prf:theorem", display: "Theorem 1.1" });
  assert.ok(book.dups.has("dup") && book.dups.has("mine"));
  const body = MYST_FM.length;
  const md = new TextDecoder().decode(files.get("e.md")!).slice(body);
  const idx = buildIndex([{ id: "e", text: md }], 5);
  const html = render(md, { myst: hook(idx, "e", undefined, book) });
  assert.match(html, /class="myst-ref myst-ref-book" data-myst-ref="dup">Theorem 1\.1<\/a><span class="myst-note"> \(label in two chapters\)<\/span>/);
  assert.match(html, /<a href="#" class="myst-ref" data-myst-ref="mine">Theorem 5\.1<\/a>/, "the open notebook's own, not B's");
  assert.match(html, /class="myst-ref myst-ref-book" data-myst-ref="onlyA">Theorem 1\.2<\/a>/);
  assert.match(html, /myst-ref-missing">dlab \(in another chapter\)/);
});

test("the cache: a chapter edited between builds shows its new display (keyed by its bytes, not its name)", async () => {
  const files = new Map<string, Uint8Array>([
    ["_toc.yml", enc("format: jb-book\nroot: r\nparts:\n- caption: P\n  numbered: true\n  chapters:\n  - file: a\n  - file: b\n")],
    ["a.md", enc(MYST_FM + "# A\n```{prf:theorem} T\n:label: x\nB.\n```\n")],
    ["b.md", enc(MYST_FM + "# B\n")],
  ]);
  const f = fakeCap(files, "b.ipynb", "/cached");
  assert.equal(bookOf(await go(f.cap)).labels.get("x")?.display, "Theorem 1.1");
  files.set("a.md", enc(MYST_FM + "# A\n```{prf:algorithm} T\n:label: x\nB.\n```\n"));
  assert.equal(bookOf(await go(f.cap)).labels.get("x")?.display, "Algorithm 1.1", "the edit seen");
});

test("g2: a build stopped between chapters (the document switched) reads nothing more and publishes nothing", async () => {
  const f = fakeCap(fixtureFiles(), "09-Improving_DL.ipynb");
  const ctl = new AbortController();
  let n = 0;
  (globalThis as any).__sbBookHold = async (phase: string) => { if (phase === "before-read" && ++n === 2) ctl.abort(); };
  try {
    const r = await buildBook(f.cap, ctl.signal);
    assert.equal(r, null, "stopped: no book");
    assert.deepEqual(f.reads, ["_toc.yml", "00-Intro.md"], "after the switch, no chapter read");
  } finally { delete (globalThis as any).__sbBookHold; }
  // (and a capability no longer live: the same)
  const g = fakeCap(fixtureFiles(), "09-Improving_DL.ipynb");
  let m = 0;
  (globalThis as any).__sbBookHold = async (phase: string) => { if (phase === "before-read" && ++m === 2) g.kill(); };
  try {
    assert.equal(await buildBook(g.cap, new AbortController().signal), null);
    assert.deepEqual(g.reads, ["_toc.yml", "00-Intro.md"]);
  } finally { delete (globalThis as any).__sbBookHold; }
});

test("titleOf: the first # heading outside fenced blocks", () => {
  assert.equal(titleOf("```{code-cell}\n# not a title\n```\n\n# The Title #\n"), "The Title");
  assert.equal(titleOf("text\n## sub\n"), "");
});

// ---- what the renderer writes for a book, parsed as a browser parses it, against payloads in the TOC and chapters
const ELEMENTS = new Set("aside p b i div span a nav ol li code".split(" "));
const ATTRS = new Set(["class", "role", "aria-label", "aria-current", "data-myst-anchor", "data-myst-ref", "data-myst-chapter", "href"]);
function problems(html: string): string[] {
  const out: string[] = [];
  const walk = (nd: any) => {
    if (nd.tagName) {
      if (!ELEMENTS.has(nd.tagName)) out.push(`element <${nd.tagName}>`);
      for (const a of nd.attrs ?? []) {
        if (!ATTRS.has(a.name)) out.push(`attribute ${a.name}`);
        if (a.name === "href" && a.value !== "#") out.push(`href=${JSON.stringify(a.value)}`);
        if (a.name === "data-myst-chapter" && !/^\d+$/.test(a.value)) out.push(`chapter ${JSON.stringify(a.value)}`);
        if (a.name === "class" && !a.value.split(/\s+/).every((c: string) => /^myst-[a-z-]+$/.test(c))) out.push(`class=${JSON.stringify(a.value)}`);
      }
    }
    for (const c of nd.childNodes ?? []) walk(c);
  };
  walk(parseFragment(html));
  return out;
}

test("R-5: payloads in a TOC's captions and names, chapters' titles and labels, drawn inert", async () => {
  const P = `"><img src=x onerror=alert(1)><script>alert(2)</script>&amp;'`;
  const files = new Map<string, Uint8Array>([
    ["_toc.yml", enc(`format: jb-book\nroot: r\nparts:\n- caption: '${P.replace(/'/g, "")}'\n  numbered: true\n  chapters:\n  - file: a\n  - file: '${P.replace(/['/\\]/g, "").slice(0, 60)}'\n  - file: e\n`)],
    ["a.md", enc(MYST_FM + `# ${P}\n` + "```{prf:theorem} " + P + "\n:label: __proto__\nB.\n```\n```{prf:theorem} T\n:label: constructor\nB.\n```\n```{prf:theorem} T\n:label: " + P.replace(/\s/g, "") + "\nB.\n```\n")],
    ["e.md", enc(MYST_FM + "# E\n")],
  ]);
  const book = bookOf(await go(fakeCap(files, "e.ipynb").cap));
  assert.ok(book.labels.has("__proto__") && book.labels.has("constructor"), "labels named like Object's own, as data");
  const src = "```{tableofcontents}\n```\n\n{prf:ref}`__proto__` {prf:ref}`constructor` {prf:ref}`" + P.replace(/\s/g, "").replace(/`/g, "") + "` {prf:ref}`toString`\n";
  const html = render(src, { myst: hook(buildIndex([], 3), "x", undefined, book) });
  assert.deepEqual(problems(html), []);
  assert.ok(!/<script|onerror=/i.test(html.replace(/&lt;script|onerror=alert\(1\)&gt;/g, "")), "no live script or handler");
  assert.match(html, /myst-ref-missing">toString \(in another chapter\)/, "an inherited name isn't a label");
});

// What a chapter numbers for the chapters after it, in a book without numbered parts: its text (and other files), then
// the number Jupyter Book 1.0.4 (Sphinx 7.4.7, MyST-Parser 3.0.1, sphinx-proof 0.4.1) gives the next chapter's first
// labelled equation and first lemma.
const EQ = "```{math}\n:label: m\nx\n```\n", LEM = "```{prf:lemma}\n:label: l\nt\n```\n";
const deep = (s: string, n = 4) => s.replace(/^(?=.)/gm, " ".repeat(n));
const inside = (name: string, body = EQ) => `\`\`\`\`{${name}}\n${body}\`\`\`\`\n`;
const COUNTED: [string, number, number, Record<string, string>?][] = [
  ["hi", 1, 1],
  // (#7620: $$ math with a label)
  ["$$\nx=1\n$$ (eq-a)", 2, 1], ["$$x=1$$ (eq-a)", 2, 1], ["$$\nx=1\n\ny=2\n$$(eq-a)", 2, 1], ["$$x$$ (a)\n\n$$y$$ (b)", 3, 1], ["- item\n\n  $$x$$ (a)", 2, 1], ["> $$x$$ (a)", 2, 1],
  ["$$\nx=1\n$$", 1, 1], ["text $$x$$ (a) more", 1, 1], ["text\n$$x$$ (a)", 1, 1], ["```\n$$x$$ (a)\n```", 1, 1], ["    $$x$$ (a)", 1, 1], ["$$x$$ ()", 1, 1], ["$$x$$ (a) tail", 1, 1],
  ["$$\nx (eq-a)\n\n" + EQ, 2, 1], ["$$\n" + EQ + "$$ (a)", 2, 1],
  // (#7621: a list item's, a footnote's, a container's)
  ["1.  Item\n\n" + deep(EQ + "\n" + LEM), 2, 2], ["x[^1]\n\n[^1]: note\n\n" + deep(EQ + "\n" + LEM), 2, 2], ["x\n\n[^1]: note\n\n" + deep(EQ), 1, 1],
  ["`x[^1]`\n\n[^1]: note\n\n" + deep(EQ), 1, 1], ["x\\[^1]\n\n[^1]: note\n\n" + deep(EQ), 1, 1], ["x[^1]\n\n[^1]: note\nlazy\n\n" + deep(EQ), 2, 1], ["x[^1]\n\n[^1]: a[^2]\n\n[^2]: b\n\n" + deep(EQ), 1, 1],
  ["x[^1]\n\n[^1]: a\n\n" + deep(EQ) + "\n[^1]: b\n\n" + deep(EQ), 2, 1], ["```{note}\nx[^1]\n```\n\n[^1]: note\n\n" + deep(EQ), 2, 1], ["x[^1]\n\n" + inside("note", "[^1]: n\n\n" + deep(EQ)), 1, 1],
  [inside("dropdown} T {", EQ + "\n" + LEM).replace("} T {}", "} T"), 2, 2], [inside("dropdown"), 2, 1], [inside("margin"), 2, 1], [inside("epigraph"), 2, 1], [inside("only} latex {").replace("} latex {}", "} latex"), 2, 1],
  [inside("nosuch"), 1, 1], [inside("figure} a.png {").replace("} a.png {}", "} a.png"), 1, 1], [inside("tab-set"), 1, 1], ["`````{tab-set}\n````{tab-item} T\n" + EQ + "````\n`````", 2, 1],
  ["```{math}\n:label: q\n:nonumber:\nx\n```", 2, 1],
  // (#7588: an included file's)
  ["```{include} snippet.txt\n```", 2, 2, { "snippet.txt": EQ + "\n" + LEM }], ["```{include} ./sub/s.txt\n```", 2, 1, { "sub/s.txt": "```{include} t.txt\n```\n", "t.txt": EQ }],
  ["```{include} sub/s.txt\n```", 1, 1, { "sub/s.txt": "```{include} t.txt\n```\n", "sub/t.txt": EQ }], ["```{include} /s.md\n```\n\n```{include} s.md\n```", 3, 1, { "s.md": "---\na: 1\n---\n" + EQ }],
  ["```{include} s.txt\n:start-line: 5\n```", 1, 2, { "s.txt": EQ + "\n" + LEM }], ["```{include} s.txt\n:start-line: -4\n```", 1, 2, { "s.txt": EQ + "\n" + LEM }], ["```{include} s.txt\n:start-after: MARK\n```", 1, 2, { "s.txt": EQ + "\nMARK\n\n" + LEM }],
  ["```{include} s.txt\n:end-before: MARK\n```", 2, 1, { "s.txt": EQ + "\nMARK\n\n" + LEM }], ["```{include} s.txt\n:start-after: NO\n```", 1, 1, { "s.txt": EQ }], ["```{include} s.txt\n:literal:\n```", 1, 1, { "s.txt": EQ }],
  ["```{include} s.txt\n```\n\n" + EQ, 2, 1, { "s.txt": "````\nopen\n" }], ["```{include} none.txt\n```", 1, 1],
  // (#7589: every {math} numbered, not $$ math)
  ["```{math}\nx\n```\n\n$$y$$", 2, 1, { "_config.yml": "title: t\nsphinx:\n  config:\n    math_number_all: true  # all\n" }], ["```{math}\nx\n```", 1, 1, { "_config.yml": "sphinx:\n  config:\n    math_number_all: false\nmath_number_all: true\n" }],
  // (LaTeX environments, a directive's first line, what a paragraph goes on through, footnotes in a block or a file, reStructuredText, tables)
  ["\\begin{equation}\nx\n\\end{equation}\n\n\\begin{align*}\nx\n\\end{align*}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{equation}\nx\n\\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [amsmath, dollarmath]\n"}],
  ["\\begin{equation}\nx\n\\end{equation}\n\n$$y$$ (b)", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n  - amsmath\n"}],
  ["$$y$$ (b)", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: []\n"}],
  ["\\begin{equation}\nx\n\\end{equation}\n\n$$y$$ (b)", 2, 1, {"_config.yml": "sphinx:\n  config:\n    myst_enable_extensions: [amsmath]\n"}], ["\\begin{equation}\nx\n\\end{equation}", 1, 1],
  ["text\n\\begin{equation}\nx\n\\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{align}x\\end{align}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{align}\nx\n\\end{align} tail", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{align}\nx\n\n$$\nx=1\n$$ (eq-a)", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{align}\nx\n\ny\n\\end{align}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{pmatrix}\nx\n\\end{pmatrix}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{split}\nx\n\\end{split}", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["- t\n\n  \\begin{equation}\n  x\n  \\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["> \\begin{equation}\n> x\n> \\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["```{note}\n\\begin{equation}\nx\n\\end{equation}\n```", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["$$\n\\begin{equation}\nx\n\\end{equation}\n$$", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["    \\begin{equation}\n    x\n    \\end{equation}", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["```\n\\begin{equation}\nx\n\\end{equation}\n```", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["```{math}\nx\n```", 2, 1, {"_config.yml": "sphinx:\n  config: {math_number_all: true}\n"}],
  ["```{math}\nx\n```", 2, 1, {"_config.yml": "sphinx: {config: {math_number_all: true}, extra_extensions: [sphinx_proof]}\n"}],
  ["\\begin{equation}\nx\n\\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: ['amsmath', \"dollarmath\"] # c\n"}],
  [":::{note}\n```{math}\n:label: m1\nx\n```\n:::", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - dollarmath\n"}], ["```{note} Some text\n$$x$$ (a)\n```", 1, 1],
  ["```{note} Some text\n\n$$x$$ (a)\n```", 2, 1], ["```{note} $$x$$ (a)\n```", 2, 1], ["```{epigraph} T\n$$x$$ (a)\n```", 1, 1], ["```{tip} See\n$$\nx=1\n$$ (eq-a)\n```", 1, 1],
  ["```{note} T\n:class: c\n$$x$$ (a)\n```", 1, 1], ["```{admonition} T\n$$x$$ (a)\n```", 2, 1], ["```{seealso} T\n$$x$$ (a)\n```", 1, 1], ["```{seealso} $$x$$ (a)\n```", 2, 1],
  ["```{prf:proof} T\n$$x$$ (a)\n```", 1, 1], ["```{prf:lemma} T\n$$x$$ (a)\n```", 2, 2], ["```{compound} T\n$$x$$ (a)\n```", 1, 1], ["```{toggle} T\n$$x$$ (a)\n```", 2, 1],
  ["```{div} T\n$$x$$ (a)\n```", 2, 1], ["`````{grid} 2\n````{grid-item} T\n$$x$$ (a)\n````\n`````", 1, 1], ["```{pull-quote} T\n$$x$$ (a)\n```", 1, 1], ["```{highlights} T\n$$x$$ (a)\n```", 1, 1],
  ["````{note} T\n```{math}\n:label: m1\nx\n```\n````", 2, 1], ["```{aside} T\n$$x$$ (a)\n```", 2, 1], ["```{container} T\n$$x$$ (a)\n```", 2, 1], ["```{margin} T\n$$x$$ (a)\n```", 2, 1],
  ["`````{tab-set} T\n````{tab-item} T\n$$x$$ (a)\n````\n`````", 2, 1], ["```{warning} - x\n\n  $$x$$ (a)\n```", 2, 1], ["> text\n$$\nx=1\n$$ (eq-a)", 1, 1], ["> text\n\n$$\nx=1\n$$ (eq-a)", 2, 1],
  ["> text\n>\n$$\nx=1\n$$ (eq-a)", 2, 1], ["> # H\n$$\nx=1\n$$ (eq-a)", 2, 1], ["> ```\n> x\n> ```\n$$\nx=1\n$$ (eq-a)", 2, 1], ["- text\n$$\nx=1\n$$ (eq-a)", 1, 1],
  ["> - text\n$$\nx=1\n$$ (eq-a)", 1, 1], ["> ```{note}\n> x\n> ```\n$$\nx=1\n$$ (eq-a)", 2, 1], ["> $$x$$ (b)\n$$\nx=1\n$$ (eq-a)", 3, 1], [">     code\n$$\nx=1\n$$ (eq-a)", 2, 1],
  ["% a comment\n$$\nx=1\n$$ (eq-a)", 2, 1], ["+++\n$$\nx=1\n$$ (eq-a)", 2, 1], ["text\n+++\n$$\nx=1\n$$ (eq-a)", 2, 1], ["text\n% c\n$$\nx=1\n$$ (eq-a)", 2, 1],
  ["+++ {\"a\": 1}\n$$\nx=1\n$$ (eq-a)", 2, 1], ["```{card} T\nh\n^^^\n$$x$$ (a)\n+++\n$$y$$ (b)\n```", 3, 1], ["````{card} T\nx\n+++\ny\n+++\n$$y$$ (b)\n````", 2, 1],
  ["^^^\n$$\nx=1\n$$ (eq-a)", 1, 1], ["[a]: http://x.y\n$$x$$ (a)", 2, 1], ["[a]: http://x.y 'T'\n$$x$$ (a)", 2, 1], ["text\n[a]: http://x.y\n$$x$$ (a)", 1, 1], ["[a]: http://x.y z\n$$x$$ (a)", 1, 1],
  ["[a]:\nhttp://x.y\n$$x$$ (a)", 2, 1], ["`````{grid} 2\n````{grid-item-card} T\nh\n^^^\n$$x$$ (a)\n````\n`````", 2, 1], ["- x\n  +++\n  $$x$$ (a)", 2, 1], ["(t)=\n$$x$$ (a)", 2, 1],
  ["text\n(t)=\n$$x$$ (a)", 2, 1], ["<!-- c -->\n$$x$$ (a)", 2, 1], ["---\n$$x$$ (a)", 2, 1], ["T\n---\n$$x$$ (a)", 2, 1], ["| a |\n|---|\n| b |\n$$x$$ (a)", 1, 1],
  ["```{include} r.md\n```", 2, 1, {"r.md": "R[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n"}], ["x[^1]\n\n```{include} r.md\n```", 1, 1, {"r.md": "[^1]: n\n\n    $$x$$ (a)\n"}],
  ["x[^1]\n\n[^1]: q\n\n    ```{math}\n    :label: m9\n    x\n    ```\n\n```{include} r.md\n```", 2, 1, {"r.md": "R[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n"}],
  ["```{note}\nR[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n```", 2, 1], ["```{dropdown} T\nR[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n```", 2, 1],
  ["````{note}\n```{include} r.md\n```\n````", 2, 1, {"r.md": "R[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n"}],
  ["```{include} r.md\n```", 1, 1, {"r.md": "R[^1]\n\n```{include} s.md\n```\n", "s.md": "[^1]: n\n\n    $$x$$ (a)\n"}], ["```{eval-rst}\n.. math::\n   :label: q\n\n   x\n```", 2, 1],
  ["```{eval-rst}\n.. math::\n\n   x\n```", 1, 1], ["```{eval-rst}\n.. math:: x\n   :name: q\n```", 2, 1], ["```{eval-rst}\n.. note::\n\n   .. math::\n      :label: q\n\n      x\n```", 2, 1],
  ["```{eval-rst}\n.. code-block:: rst\n\n   .. math::\n      :label: q\n\n      x\n```", 1, 1], ["```{eval-rst}\n.. prf:lemma:: T\n\n   x\n```", 1, 2],
  ["```{eval-rst}\n.. prf:lemma:: T\n   :nonumber:\n\n   x\n```", 1, 1], ["```{eval-rst}\n.. note that\n\n   .. math::\n      :label: q\n\n      x\n```", 1, 1],
  ["```{eval-rst}\nSo::\n\n   .. math::\n      :label: q\n\n      x\n```", 1, 1], ["```{eval-rst}\n.. math::\n\n   x\n```", 2, 1, {"_config.yml": "sphinx:\n  config:\n    math_number_all: true\n"}],
  ["```{list-table}\n* - a\n  - b\n* - $$x$$ (a)\n  - c\n```", 2, 1], ["```{list-table} T\n:header-rows: 1\n\n* - a\n  - b\n* - t\n\n    $$x$$ (a)\n  - c\n```", 2, 1],
  ["```{list-table}\n* - a\n  - b\n* - $$x$$ (a)\n```", 1, 1], ["```{list-table}\nhi\n\n* - $$x$$ (a)\n```", 1, 1],
  ["$$y$$ (b)", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n  - amsmath\n"}], ["$$y$$ (b)", 1, 1, {"_config.yml": "sphinx:\n  config:\n    myst_enable_extensions: [amsmath]\n"}],
  ["\\begin{equation}\nx\n\\end{equation}", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath]\nsphinx:\n  config:\n    myst_enable_extensions: [amsmath]\n"}],
  ["$$y$$ (b)", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath]\nsphinx:\n  config:\n    myst_enable_extensions: [amsmath]\n"}],
  ["\\begin{equation}\nx\n\\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath,\n    amsmath]  # c\n"}],
  ["> t\n\\begin{equation}\nx\n\\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{equation*}\nx\n\\end{equation*}", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["x[^1]\n\n[^1]: n\n\n    \\begin{equation}\n    x\n    \\end{equation}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["```{eval-rst}\n.. math:: x\n   :label: q\n\n.. math:: y\n   :label: r\n\ntext\n\n.. prf:theorem:: T\n   :label: tt\n\n   .. math:: z\n      :label: s\n```", 4, 1],
  ["```{eval-rst}\n.. nosuch::\n\n   .. math:: x\n      :label: q\n```", 1, 1], ["> R[^1]\n>\n> [^1]: n\n>\n>     $$x$$ (a)", 2, 1], ["```{note}\nR[^1]\n```\n\n[^1]: n\n\n    $$x$$ (a)", 2, 1],
  ["R[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n\n```{note}\nR[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n```", 2, 1],
  ["x[^1]\n\n[^1]: q\n\n    ```{prf:lemma} \n    :label: l9\n    t\n    ```\n\n```{include} r.md\n```", 1, 2, {"r.md": "R[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n"}],
  ["x[^1]\n\n[^1]: q\n\n    ```{prf:lemma} \n    :label: l9\n    t\n    ```\n\n```{note}\nR[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n```", 1, 2],
  ["```{note}\nR[^1]\n\n[^1]: n\n\n    $$x$$ (a)\n```\n\nx[^1]\n\n[^1]: q\n\n    ```{prf:lemma} \n    :label: l9\n    t\n    ```", 1, 2],
  ["````{list-table}\n* - a\n  - - b\n    - c\n* - x\n  - $$x$$ (a)\n````", 2, 1], ["```{list-table}\n:widths: 1 1\n* - $$x$$ (a)\n  - b\n\n* - c\n  - d\n```", 2, 1],
  ["```{list-table}\n*   - $$x$$ (a)\n    - b\n*   - c\n    - d\n```", 2, 1],
  ["\\begin{equation}\nx\n\\end{equation}", 2, 1, {"_config.yml": "parse:\n    myst_enable_extensions:\n    # c\n    - amsmath   # yes\n\n    - dollarmath\n"}],
  ["```{eval-rst}\n.. math:: x\n   :label:\n```", 2, 1], ["```{eval-rst}\n.. list-table::\n\n   * - .. math:: x\n          :label: q\n```", 2, 1],
  ["```{eval-rst}\nterm\n   .. math:: x\n      :label: q\n```", 2, 1], ["[a]: http://x.y\ntext\n$$x$$ (a)", 1, 1],
  ["\\begin{align}\nx\n\\end{align} t\n\\end{align}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["\\begin{align}\n\\begin{split}\nx\n\\end{split}\n\\end{align}\n\\begin{equation}\nx\n\\end{equation}", 3, 1, {"_config.yml": "parse:\n  myst_enable_extensions:\n    - amsmath\n    - dollarmath\n    - colon_fence\n"}],
  ["```{list-table}\n* - a\n  - \n  - b\n* - $$x$$ (q)\n  - c\n  - d\n```", 2, 1], ["```{list-table}\n* - a\n  -\n  - b\n* - $$x$$ (q)\n  - c\n  - d\n```", 2, 1],
  // (a later item, a reference in code, no labels, no ::: fences, a target before math, a file's parts, a fence's blanks
  // and indent, tables, lists and includes in {eval-rst}, a glossary)
  ["1. first\n2. ```{prf:lemma} \n   :label: l1\n   t\n   ```", 1, 2], ["1. first\n2. $$x$$ (q)", 2, 1], ["1. first\n   text\n2) $$x$$ (q)", 2, 1],
  ["- a\n5. $$x$$ (q)", 2, 1], ["1. first\nlazy\n5. $$x$$ (q)", 2, 1], ["    code[^n]\n\n[^n]: note\n\n    ```{prf:lemma} \n    :label: l1\n    t\n    ```", 1, 1],
  ["a `x\n[^n] y` b\n\n[^n]: note\n\n    ```{prf:lemma} \n    :label: l1\n    t\n    ```", 1, 1],
  ["a `x\n\n[^n] y` b\n\n[^n]: note\n\n    ```{prf:lemma} \n    :label: l1\n    t\n    ```", 1, 2],
  ["$$x$$ (q)", 1, 1, {"_config.yml": "sphinx:\n  config:\n    myst_dmath_allow_labels: false\n"}],
  ["$$x$$ (q)\n\n```{math}\n:label: m\nx\n```\n\n$$\n\n```{math}\n:label: m2\nx\n```", 3, 1, {"_config.yml": "sphinx:\n  config:\n    myst_dmath_allow_labels: false\n"}],
  [":::{dropdown} T\n$$x$$ (q)\n:::", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath, amsmath]\n"}],
  [":::{prf:lemma}\nx\n:::", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath, amsmath]\n"}],
  [":::{dropdown} T\n\n$$x$$ (q)\n:::", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath, amsmath]\n"}], ["(my-eq)=\n$$x$$", 2, 1],
  ["(my-eq)=\n\n$$x$$", 2, 1], ["(a)=\n(b)=\n$$x$$", 2, 1], ["(a)=\n$$x$$ (q)", 2, 1], ["(a)=\n```{math}\nx\n```", 2, 1], ["(a)=\n```{math}\n:label: m\nx\n```", 2, 1],
  ["(a)=\n\\begin{align*}x\\end{align*}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath, amsmath, colon_fence]\n"}],
  ["(a)=\n\\begin{align}x\\end{align}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath, amsmath, colon_fence]\n"}], ["(a)=\ntext\n\n$$x$$", 1, 1],
  ["(a)=\n% c\n$$x$$", 1, 1], ["(a)=\n````{note}\n$$x$$\n````", 1, 1], ["````{note}\n(a)=\n$$x$$\n````", 2, 1], ["````{note}\nx\n\n(a)=\n````\n\n$$x$$", 2, 1],
  ["```{math}\n:label:\nx\n```", 2, 1], ["(a)=\n$$x$$\n\n(a)=\n$$y$$", 3, 1], ["(a)=\n```{math}\n:nonumber:\nx\n```", 2, 1], ["- (a)=\n  $$x$$", 2, 1],
  ["(a)=\n- $$x$$", 1, 1], ["(a)=\n> $$x$$", 1, 1], ["(a)=\ntext $$x$$ b", 1, 1], ["(a)=\n```{list-table}\n* - $$x$$\n```", 1, 1], ["```{math}\n:name: z\nx\n```", 2, 1],
  ["(A b)=\n$$x$$", 2, 1], ["\\begin{align}x\\end{align}", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [\n    amsmath,\n    dollarmath,\n  ]\n"}],
  ["```{include} s.txt\n:start-after: MARK\n```", 2, 1, {"s.txt": "$$x$$ (q)\n\nMARK\n\n```{include} s.txt\n:end-before: MARK\n```\n"}],
  ["``` {math}\nx\n```", 2, 1, {"_config.yml": "sphinx:\n  config:\n    math_number_all: true\n"}], ["```` {dropdown} T\n$$x$$ (q)\n````", 2, 1],
  ["```\t{prf:lemma}\nx\n```", 1, 2], ["::: {dropdown} T\n$$x$$ (q)\n:::", 2, 1], ["``` {prf:lemma} T\nx\n```", 1, 2],
  ["  ````{dropdown} T\n    ```{math}\n    :label: q\n    x\n    ```\n  ````", 2, 1],
  ["  ````{dropdown} T\n     ```{math}\n     :label: q\n     x\n     ```\n  ````", 2, 1],
  ["  ````{note}\n      ```{math}\n      :label: q\n      x\n      ```\n  ````", 1, 1], ["  :::{dropdown} T\n    $$x$$ (q)\n    $$y$$ (r)\n  :::", 3, 1],
  ["```{list-table}\n*\n  - $$x$$ (q)\n```", 2, 1], ["````{table} T\n```{list-table}\n* - $$x$$ (q)\n```\n````", 2, 1], ["```{list-table}\n*\n\n  - $$x$$ (q)\n```", 1, 1],
  ["```{list-table}\n* -\n    $$x$$ (q)\n  - b\n```", 2, 1], ["```{eval-rst}\n1. .. math:: x\n      :label: q\n```", 2, 1],
  ["```{eval-rst}\n(a) .. math:: x\n       :label: q\n```", 2, 1], ["```{eval-rst}\n#. .. math:: x\n      :label: q\n```", 2, 1],
  ["```{eval-rst}\niv. .. math:: x\n       :label: q\n```", 2, 1], ["```{eval-rst}\n.. include:: extra.txt\n```", 2, 1, {"extra.txt": ".. math:: x\n   :label: q\n"}],
  ["```{eval-rst}\n.. note::\n\n   .. include:: extra.txt\n```", 2, 1, {"extra.txt": ".. math:: x\n   :label: q\n"}],
  ["```{eval-rst}\n.. include:: extra.txt\n   :literal:\n```", 1, 1, {"extra.txt": ".. math:: x\n   :label: q\n"}],
  ["```{eval-rst}\n.. include:: extra.txt\n   :start-after: M\n```", 2, 1, {"extra.txt": ".. math:: x\n   :label: q\n\nM\n\n.. math:: y\n   :label: q2\n"}],
  ["````{glossary}\nword\n:   definition\n\n    ```{prf:lemma} \n    :label: l1\n    t\n    ```\n````", 1, 2],
  ["````{glossary}\nword\n  definition\n\n  ```{prf:lemma} \n  :label: l1\n  t\n  ```\n````", 1, 2], ["````{glossary}\nword\n  $$x$$ (q)\n\nb\n  $$x$$ (r)\n````", 3, 1],
  ["````{glossary}\nword\n: $$x$$ (q)\n````", 1, 1], ["````{glossary}\nword\n\n  $$x$$ (q)\n````", 2, 1], ["````{glossary}\n```{math}\n:label: m\nx\n```\n````", 1, 1],
  // (tab sets, only whose tabs are in the book; spaced fences; cards' footers)
  [":::: {tab-set}\n```\n:::{tab-item} A\n$$x$$ (q)\n:::\n```\n::::", 1, 1], [":::: {tab-set}\n  ```{tab-item} A\n  $$x$$ (q)\n  ```\n::::", 2, 1],
  [":::: {tab-set}\n- ```{tab-item} A\n  $$x$$ (q)\n  ```\n::::", 1, 1], [":::: {tab-set}\n<!--\n```{tab-item} A\n$$x$$ (q)\n```\n-->\n::::", 1, 1],
  [":::: {tab-set}\n```{tab-item} A\n::: {card} T\nB\n+++\n$$x$$ (q)\n:::\n```\ntext\n````{tab-item} B\n$$y$$ (r)\n````\n::::", 3, 1], [":::: {tab-set}\n$$x$$ (q)\n::::", 1, 1],
  [":::: {tab-set}\n```{math}\n:label: q\nx\n```\n::::", 1, 1], [":::: {tab-set}\n```{tab-item} A\n$$x$$ (q)\n```\n\n$$y$$ (r)\n::::", 2, 1],
  [":::: {tab-set} T\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1], [":::: {tab-set} T\n\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1],
  [":::: {tab-set}\n$$y$$ (r)\n\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1], [":::: {tab-set}\ntext\n\n```{tab-item} A\n$$x$$ (q)\n```\n\n```{tab-item} A\n$$x$$ (r)\n```\n::::", 3, 1],
  [":::: {tab-set}\n```{tab-item} A\n$$x$$ (q)\n```\n\ntext\n\n```{tab-item} A\n$$x$$ (r)\n```\n::::", 3, 1], [":::: {tab-set} $$y$$ (r)\n::::", 1, 1],
  [":::: {tab-set}\n```{note}\n$$x$$ (q)\n```\n::::", 1, 1], [":::: {tab-set}\n(z)=\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1], [":::: {tab-set}\n```{prf:lemma}\nx\n```\n::::", 1, 1],
  [":::: {tab-set} T\n```{prf:lemma}\nx\n```\n::::", 1, 1], [":::: {tab-set} T\n:class: c\n\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1],
  ["````{tab-set}\n```{tab-item} A\n$$x$$ (q)\n```\n````", 2, 1], ["```{tab-item} A\n$$x$$ (q)\n```", 2, 1], ["````{note}\n```{tab-item} A\n$$x$$ (q)\n```\n````", 2, 1],
  [":::: {tab-set}\n\n% c\n\n% d\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1], [":::: {tab-set}\ntext\n\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1],
  [":::: {tab-set}\n<!-- c -->\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1], [":::: {tab-set}\n+++\n```{tab-item} A\n$$x$$ (q)\n```\n::::", 2, 1],
  [":::: {tab-set}\n::: {tab-item} A\n```{math}\n:label: q\nx\n```\n:::\n::: {tab-item} B\nText\n:::\n::::", 2, 1],
  [":::: {tab-set}\n::: {tab-item} A\n```{prf:lemma}\n:label: q\nx\n```\n:::\n::: {tab-item} B\nText\n:::\n::::", 1, 2],
  [":::: {tab-set}\n:::{tab-item} A\n```{math}\n:label: q\nx\n```\n:::\n:::{tab-item} B\nText\n:::\n::::", 2, 1],
  ["::::{tab-set}\n::: {tab-item} A\n```{math}\n:label: q\nx\n```\n:::\n::: {tab-item} B\nText\n:::\n::::", 2, 1],
  ["````` {tab-set}\n```` {tab-item} A\n```{math}\n:label: q\nx\n```\n````\n```` {tab-item} B\nText\n````\n`````", 2, 1],
  ["::::\t{tab-set}\n:::\t{tab-item} A\n```{math}\n:label: q\nx\n```\n:::\n:::\t{tab-item} B\nText\n:::\n::::", 2, 1],
  [":::: {grid} 2\n::: {grid-item-card} T\n```{math}\n:label: q\nx\n```\n:::\n::::", 2, 1], [":::: {tab-set}\n:class: c\n\n::: {tab-item} A\n:sync: k\n```{math}\n:label: q\nx\n```\n:::\n::::", 2, 1],
  ["::::{tab-set}\n\n  :::{tab-item} A\n  $$x$$ (q)\n  :::\n::::", 2, 1], [":::: {tab-set}\n% c\n::: {tab-item} A\n```{math}\n:label: q\nx\n```\n:::\n::::", 2, 1], ["(z)=\n``` {math}\nx\n```", 2, 1],
  ["(z)=\n::: {math}\nx\n:::", 2, 1], ["````{table} T\n``` {list-table}\n* - $$x$$ (q)\n```\n````", 2, 1], ["``` {glossary}\nword\n  $$x$$ (q)\n```", 2, 1],
  ["``` {eval-rst}\n.. math:: x\n   :label: q\n```", 2, 1], ["::: {note}\n::: {tip}\nx\n:::\n$$x$$ (q)\n:::", 2, 1], [":::{card} T\nBody\n+++\n$$x$$ (q)\n:::", 2, 1],
  ["::: {card} T\nH\n^^^\nB\n+++\n$$x$$ (q)\n:::", 2, 1], [":::{card} T\nB\n+++ {\"tags\": [\"remove-cell\"]}\nF\n:::\n\n$$x$$ (q)", 2, 1],
  // (options run on into a nested ::: fence; fences of no directive; carousels)
  ["::::{tab-set}\n:sync-group: os\n:::{tab-item} Linux\n:sync: a\n\n$$x$$ (a)\n:::\n::::", 1, 1], ["````{tab-set}\n:::{tab-item} A\n$$x$$ (a)\n:::\n````", 1, 1],
  ["````{note}\n:::{tip}\n$$x$$ (a)\n:::\n````", 2, 1], ["::::{note}\n:class: c\n:::{tip}\n$$x$$ (a)\n:::\n::::", 2, 1], ["::::{grid} 2\n:gutter: 2\n:::{grid-item-card} T\n$$x$$ (a)\n:::\n::::", 2, 1],
  ["::::{grid} 2\n:gutter: 2\n\n:::{grid-item-card} T\n$$x$$ (a)\n:::\n::::", 2, 1], ["::::{tab-set}\n:::{tab-item} A\nText\n:::\n<br>\n:::{tab-item} B\n$$y$$ (b)\n:::\n::::", 1, 1],
  [":::::{card-carousel} 2\n\n::::{card} T\n$$x$$ (a)\n::::\n:::::", 2, 1], ["````{math}\n:label: q\n:::\nx\n````", 2, 1], ["```{math}\n:label: q\n:foo\nx\n```", 1, 1],
  ["````{note}\n:class: c\n:::{tip}\n$$x$$ (a)\n:::\n````", 2, 1], ["```{prf:lemma} T\n:label: q\n:math:`x` is\n```", 1, 2], ["```{math}\n:foo:bar\n:label: q\nx\n```", 1, 1],
  [":::{math}\n:label: q\nx\n:::", 2, 1], ["```{note}\n:class: a\n\n:::{tip}\n$$x$$ (a)\n:::\n```", 2, 1],
  ["::::{tab-set}\n:class: c\n:::{tab-item} A\n$$x$$ (a)\n:::\n:::{tab-item} B\n$$y$$ (b)\n:::\n::::", 1, 1], ["::::{tab-set}\n```{include} s.md\n```\n::::", 1, 1],
  [":::warning\n$$x$$ (a)\n:::", 2, 1], [":::\n$$x$$ (a)\n:::", 2, 1], ["text\n:::warning\n$$x$$ (a)\n:::\n$$y$$ (b)", 3, 1], ["::::{card-carousel} 2\n$$x$$ (a)\n::::", 2, 1],
  ["::::{card-carousel} x\n$$x$$ (a)\n::::", 1, 1], ["::::{card-carousel} 15\n$$x$$ (a)\n::::", 1, 1], [":::warning x[^1]\ny[^1]\n:::\n\n[^1]: n\n\n    $$x$$ (a)", 2, 1],
  ["(z)=\n:::warning\n$$x$$\n:::", 1, 1], ["(z)=\n:::\n$$x$$\n:::", 1, 1], [":::{note}\n:class: c\n$$x$$ (a)\n:::", 2, 1], ["```{math}\n:label: q\n:nonumber:\nx\n```", 2, 1],
  ["```{math}\n\n:label: q\nx\n```", 1, 1], ["::::{tab-set}\n\n- a\n\n  :::{tab-item} A\n  $$x$$ (a)\n  :::\n::::", 1, 1], ["````{math}\n:label: q\n:::{tip}\nx\n````", 1, 1],
  ["```{math}\n:foo\n:label: q\nx\n```", 1, 1], ["```{math}\n:label: q\n: x\nx\n```", 2, 1], ["  ::::{grid} 2\n  :::{grid-item-card} T\n  $$x$$ (a)\n  :::\n  ::::", 2, 1],
  [":::{note}\n:::{tip}\n$$x$$ (a)\n:::\n$$y$$ (b)\n:::", 3, 1], [":::{note}\n:::{prf:lemma}\nx\n:::\ntext\n:::\n\n$$y$$ (b)", 2, 2], [":::{unknown}\n:::{tip}\n$$x$$ (a)\n:::\n$$y$$ (b)\n:::", 2, 1],
  ["```{prf:lemma} T\n:math:`x` is\n:label: q\n```", 1, 2], ["::::{note}\n\n:::{tip}\n$$x$$ (a)\n:::\n::::", 2, 1], [":::{math}\n:::{tip}\nx\n:::\n:::", 1, 1],
  ["```{prf:lemma} T\n:label: q\n:math:`x` is\nx\n```", 1, 2], [" :::{note}\n   :::{tip}\n   $$x$$ (a)\n   :::\n :::", 2, 1],
  ["::::{tab-set}\n```{include} s.md\n```\n::::", 2, 1, {"s.md": ":::{tab-item} A\n$$x$$ (a)\n:::\n"}],
];
// (a MyST notebook's cells: those its metadata removes)
const CELLS: [string, number, number, Record<string, string>?][] = [
  // (a fence opened on a list item's line, in the cell removed and before it)
  ['+++ {"tags": ["remove-cell"]}\n\nNotes:\n\n1. ```{note}\n   x\n   ```\n\n+++\n\n$$x$$ (q)', 2, 1], ['- ~~~\n  x\n\n+++ {"tags": ["remove-cell"]}\n\n$$x$$ (q)', 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$x$$ (q)\n\n+++\n\n$$y$$ (r)", 2, 1],
  ["+++ {\"tags\": [\"remove_cell\"]}\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\nhi\n\n```{code-cell} ipython3\n1\n```\n\n$$x$$ (q)", 2, 1],
  ["````\n+++ {\"tags\": [\"remove-cell\"]}\n````\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-input\"]}\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"hide-cell\"]}\n\n$$x$$ (q)", 2, 1], ["(a)=\n\n+++\n\n$$x$$", 2, 1], ["(a)=\n\n```{code-cell} ipython3\n1\n```\n\n$$x$$", 1, 1],
  // (a +++ in a colon fence, HTML or math, a card's footer say, is no cell's)
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n- a\n$$\n+++\n$$\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n# H\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n% c\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n---\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n```\nx\n```\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::: {tab-set}\n::: {tab-item} A\n+++\n```{math}\n:label: q\nx\n```\n:::\n::: {tab-item} B\nText\n:::\n::::\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n> $$\n+++\n> $$\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n[a]: http://x.y\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n(z)=\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n| a |\n|---|\n| b |\n$$\n+++\n$$\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n    code\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n<!-- c -->\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<!--\n\n+++\n\n-->\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$a$$\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$\na\n+++\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$\na\n+++\nb\n$$ (p)\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<pre>\n\n+++\n</pre>\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n<div>x\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<b>x</b>\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\ncost $$ 5\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<div>\n$$\n</div>\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$\na\n+++\nb\n$$\n\n$$x$$ (q)", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [colon_fence]\n"}],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$ a\nb $$\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$\na $$ b\n+++\nc\n$$\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<?php\n\n+++\n?>\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n- <!--\n+++\n-->\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\ntext <!--\n+++\n-->\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\ntext\n<div>\n+++\n</div>\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\ntext\n$$\n+++\n$$\n\n$$x$$ (q)", 2, 1], ["<!-- old:\n+++ {\"tags\": [\"remove-cell\"]}\n-->\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\nBody\n+++\nFooter\n:::\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n::: {card} T\nBody\n+++\nFooter\n:::\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n```{card} T\nBody\n+++\nFooter\n```\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n::::{grid} 2\n:::{grid-item-card} T\nB\n+++\nF\n:::\n::::\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\nBody\n+++\nFooter\n:::\n\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{note}\nopen\n\n+++\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{note}\n:::{tip}\nx\n:::\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::\n+++\n:::\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{code-cell} ipython3\n1\n:::\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n- :::{card} T\n  B\n  +++\n  F\n  :::\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\nBody\n+++\nFooter\n:::\n\n$$x$$ (q)", 2, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath]\n"}],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n```{card} T\nBody\n+++\nFooter\n```\n\n$$x$$ (q)", 1, 1, {"_config.yml": "parse:\n  myst_enable_extensions: [dollarmath]\n"}],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n::::{card} T\nx\n:::\n+++\nF\n::::\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\nx\n::::\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\n```\n:::\n```\n+++\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n```\n:::\n```\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\ntext\n:::{card} T\nB\n+++\nF\n:::\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n  :::{card} T\n  B\n+++\n  F\n  :::\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n> :::{card} T\n> B\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n    :::{card} T\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\nB\n+++\nF\n:::  \n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n:::{card} T\nB\n+++\nF\n::: end\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<!--\n+++\n-->\n\n$$x$$ (q)", 1, 1], ["<!--\n+++ {\"tags\": [\"remove-cell\"]}\n\n-->\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<div>\n+++\n</div>\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n<div>\n\n+++\n\n</div>\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$\na\n+++\nb\n$$\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n::: {card} T\n$$a$$ (p)\n+++\n$$b$$ (r)\n:::\n\n+++\n\n$$x$$ (q)", 2, 1],
  [":::{card} T\nBody\n+++\nFooter\n:::\n\n+++ {\"tags\": [\"remove-cell\"]}\n\n\n$$x$$ (q)", 1, 1],
  // (a list item's lines are in no cell's top level; a line that starts with $$ may be a paragraph's)
  ["- item\n\n  <div>note</div>\n+++ {\"tags\": [\"remove-cell\"]}\n\n\n$$y$$ (r)\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["- item\n  <b>x</b>\n+++ {\"tags\": [\"remove-cell\"]}\n\n\n$$y$$ (r)\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\nSetup:\n\n1. run\n\n   ```{code-cell} ipython3\n   1\n   ```\n\n$$x$$ (q)", 1, 1],
  ["$$a$$, so $a$.\n\n+++ {\"tags\": [\"remove-cell\"]}\n\nnotes\n\n+++\n\n$$x$$ (q)\n\n$$y$$ (r)", 3, 1], ["$$a$$, so $a$.\n\n+++ {\"tags\": [\"remove-cell\"]}\n\n\n$$y$$ (r)", 1, 1],
  ["$$a$$, so $a$.\n\n+++ {\"tags\": [\"remove-cell\"]}\n\n$$y$$\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["- item\n\n  <details>\n  <summary>x</summary>\n+++ {\"tags\": [\"remove-cell\"]}\n\n\n$$y$$ (r)\n\n+++\n\n$$x$$ (q)", 2, 1], ["***\n$$\na\n+++\nb\n$$\n\n$$y$$ (r)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n***\n$$\na\n+++\nb\n$$\n\n$$y$$ (r)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n- a\n  - b\n\n    <div>\n    x\n\n$$x$$ (q)\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\ntext\n2. a\n$$\n+++\n$$\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n- - -\n$$\n+++\n$$\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n1. a\n\n   ```\n   x\n\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n-\n  a\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n-\ta\n\n\tb\n\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n- a\n```{code-cell} ipython3\n1\n```\n\n$$x$$ (q)", 2, 1],
  ["- a\n+++ {\"tags\": [\"remove-cell\"]}\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n```inline``` text\n\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n-     code\n\n  x\n\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n- a\nlazy\n```\n+++\n```\n\n$$x$$ (q)", 1, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n<br>\n\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\ntext\n<br>\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n* * a\n\n    ```{code-cell} ipython3\n    1\n    ```\n\n$$x$$ (q)", 1, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$a$$ (p) (s)\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$a$$ $$b$$ (p)\n+++\n\n$$x$$ (q)", 2, 1], ["+++ {\"tags\": [\"remove-cell\"]}\n\n$$ a $$ b\nc $$\n+++\n\n$$x$$ (q)", 2, 1],
  ["+++ {\"tags\": [\"remove-cell\"]}\n\n   - a\n\n     b\n   c\n$$\n+++\n$$\n\n$$x$$ (q)", 2, 1],
];
const PLAIN_TOC = "format: jb-book\nroot: root\nchapters:\n- file: a\n- file: b\n";
const nextOf = (book: Book) => { const m = new Map(book.chapters[2].counts ?? []); return [1 + (m.get("math") ?? 0), 1 + (m.get("prf:lemma") ?? 0)]; };
const plainBook = (a: string, more: Record<string, string> = {}) => new Map(Object.entries({ "_toc.yml": PLAIN_TOC, "root.md": "# R\n", "a.md": "# A\n\n" + a + "\n", "b.md": MYST_FM + "# B\n\n" + EQ + "\n" + LEM, ...more }).map(([k, v]) => [k, enc(v)]));
const withParts = (f: ReturnType<typeof fakeCap>) => { const asked: string[] = []; f.cap.part = async (n, max) => { asked.push(n); const r = await f.cap.read(n, max); f.reads.pop(); return r; }; return { ...f, asked }; };

test("an unnumbered book's counts go on after all a chapter numbers in the published book (#7620, #7621, #7588, #7589)", async () => {
  for (const [a, eq, lem, more] of COUNTED) {
    for (const head of ["", MYST_FM]) {
      const files = plainBook(a, more);
      if (head) files.set("a.md", enc(head + "# A\n\n" + a + "\n"));
      const { cap } = withParts(fakeCap(files, "b.ipynb"));
      assert.deepEqual(nextOf(bookOf(await go(cap))), [eq, lem], (head ? "a MyST notebook: " : "") + a + JSON.stringify(more ?? {}));
    }
  }
  for (const [a, eq, lem, more] of CELLS) {
    const files = plainBook("", more);
    files.set("a.md", enc(MYST_FM + "# A\n\n" + a + "\n"));
    assert.deepEqual(nextOf(bookOf(await go(withParts(fakeCap(files, "b.ipynb")).cap))), [eq, lem], a);
  }
  // (in a page that isn't a notebook, that's a break like any other)
  assert.deepEqual(nextOf(bookOf(await go(withParts(fakeCap(plainBook('+++ {"tags": ["remove-cell"]}\n\n$$x$$ (q)'), "b.ipynb")).cap))), [2, 1]);
});

test("what a chapter includes: read again when it changes, only from the book's folder, within bounds", async () => {
  const files = plainBook("```{include} s.txt\n```", { "s.txt": EQ });
  const f = withParts(fakeCap(files, "b.ipynb"));
  assert.deepEqual(nextOf(bookOf(await go(f.cap))), [2, 1]);
  files.set("s.txt", enc(EQ + "\n" + EQ + "\n" + LEM));
  assert.deepEqual(nextOf(bookOf(await go(f.cap))), [3, 2]);
  files.delete("s.txt");
  assert.deepEqual(nextOf(bookOf(await go(f.cap))), [1, 1]);
  files.set("s.txt", enc(EQ));
  assert.deepEqual(nextOf(bookOf(await go(f.cap))), [2, 1]);
  files.set("_config.yml", enc("sphinx:\n  config:\n    math_number_all: true\n"));
  files.set("s.txt", enc("```{math}\nx\n```\n"));
  assert.deepEqual(nextOf(bookOf(await go(f.cap))), [2, 1]);
  // (never asked for: outside the folder, docutils' own, a URL)
  const out = withParts(fakeCap(plainBook(["../x.txt", "sub/../../x.txt", "/../x.txt", "<isonum.txt>", "http://a.b/x.txt", "a\\\\b.txt"].map((n) => "```{include} " + n + "\n```").join("\n\n")), "b.ipynb"));
  assert.deepEqual(nextOf(bookOf(await go(out.cap))), [1, 1]);
  assert.deepEqual(out.asked, ["_config.yml"]);
  // (a file that includes itself, or two each other: once around)
  const self = withParts(fakeCap(plainBook("```{include} s.txt\n```", { "s.txt": EQ + "\n```{include} t.txt\n```\n", "t.txt": EQ + "\n```{include} s.txt\n```\n" }), "b.ipynb"));
  assert.deepEqual(nextOf(bookOf(await go(self.cap))), [3, 1]);
  // (a large file shown as text isn't read; one too large to count, or a book of very many, still has its numbers)
  const csv = withParts(fakeCap(plainBook("```{include} d.csv\n:literal:\n```\n\n```{include} big.txt\n```\n\n" + EQ, { "d.csv": "1,2\n", "big.txt": "x\n".repeat(1100000) }), "b.ipynb"));
  assert.deepEqual(nextOf(bookOf(await go(csv.cap))), [2, 1]);
  assert.deepEqual(csv.asked, ["_config.yml", "big.txt"]);
  const names = Array.from({ length: 300 }, (_, i) => `p${i}.txt`);
  assert.deepEqual(nextOf(bookOf(await go(withParts(fakeCap(plainBook(names.map((n) => "```{include} " + n + "\n```\n").join("\n"), Object.fromEntries(names.map((n) => [n, EQ]))), "b.ipynb")).cap))), [301, 1]);
  // (a line of a large file, thousands of times; files that include the next one ten times each: counted as far as the
  // bound, never a long wait)
  const many: Record<string, string> = {};
  for (let i = 0; i < 8; i++) many[`f${i}.txt`] = ("```{include} f" + (i + 1) + ".txt\n```\n\n").repeat(10) + "x".repeat(500);
  const t0 = Date.now();
  const big = await go(withParts(fakeCap(plainBook("```{include} f0.txt\n```", many), "b.ipynb")).cap);
  bookOf(big);
  bookOf(await go(withParts(fakeCap(plainBook("```{include} d.txt\n:end-line: 1\n```\n\n".repeat(5000), { "d.txt": "a line of text\n".repeat(130000) }), "b.ipynb")).cap));
  assert.ok(Date.now() - t0 < 10000, `${Date.now() - t0} ms`);
  // (a page whose capability has no part(): as before)
  assert.deepEqual(nextOf(bookOf(await go(fakeCap(plainBook("```{include} s.txt\n```\n\n" + EQ, { "s.txt": EQ }), "b.ipynb").cap))), [2, 1]);
});

test("a chapter's count stays linear in its text", () => {
  const full = { all: false, dollars: true, eqnos: true, amsmath: true, colons: true, include: () => null };
  for (const [name, line] of Object.entries({ open: "$$ a", closed: "$$ a $$ b", note: "[^1]: a", ref: "[^", back: "\\", quote: "> $$x$$ (a)", list: "- $$x$$ (a)", ticks: "`", env: "\\begin{align}", tail: "\\begin{align}\n\\end{align} t", link: "[a]:", card: "````{card} T\n^^^", rst: "```{eval-rst}\n.. math:: x\n   :a:", rows: "* - a" })) {
    for (const text of [(line + "\n").repeat(40000), line.repeat(40000)]) {
      const t0 = Date.now();
      buildIndex([{ id: "b", text }], 0, [], full);
      assert.ok(Date.now() - t0 < 4000, `${name}: ${Date.now() - t0} ms`);
    }
  }
});

test("the names of a book's other files: any extension, never outside its folder", () => {
  for (const n of ["_config.yml", "s.txt", "sub/s.tex", "Makefile"]) assert.deepEqual(resolvePart("/b", n), { path: "/b/" + n });
  for (const n of ["../x", "a/../../x", "/etc/passwd", "//h/x", "a\\b", "file:x", "", "."]) assert.ok("refused" in resolvePart("/b", n), n);
  for (const [text, want] of [["sphinx:\n  config:\n    math_number_all: true", true], ["sphinx:\n  config:\n    math_number_all: Yes", true], ["sphinx:\n  config:\n    math_number_all: 0", false], ["sphinx:\n  other:\n    math_number_all: true", false],
    ["x:\n  sphinx:\n    config:\n      math_number_all: true", false], ["sphinx:\n  config:\n    a:\n      math_number_all: true", false], ["# sphinx:\nsphinx:\n    config:\n        b: 1\n        'math_number_all': on", true], ["sphinx: {config: {math_number_all: false}}", false], ["sphinx: {config: {math_number_all: 'x', a: [1, {b: c}]}}", true], ["sphinx: {config: {math_number_all: true}", false]] as [string, boolean][]) assert.equal(bookConfig(text).all, want, text);
});
