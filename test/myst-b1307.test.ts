import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { render } from "../web/markdown";
import { buildIndex, hook } from "../web/myst";
import { buildBook, type BookCap, type Book } from "../web/myst/book";
import { bookFolderOf } from "../web/workspace/book-names";

// MyST notebooks and books against jupyter-book 1.0.4 (MyST-Parser 3.0.1, sphinx-proof 0.2.1, Jupytext 1.18.1): the
// silent wrong results of audit B1307, one test each.

const copies = mkdtempSync(join(tmpdir(), "sb-myst-b1307-"));
writeFileSync(join(copies, "package.json"), '{"type":"module"}\n');
const reader = readFileSync(__dirname + "/../../web/notebook/myst.js", "utf8");
writeFileSync(join(copies, "myst.js"), reader.replace('from "./myst-head.js"', `from ${JSON.stringify(pathToFileURL(__dirname + "/../web/notebook/myst-head.js").href)}`));
const load = () => new Function("u", "return import(u)")(pathToFileURL(join(copies, "myst.js")).href);
const MYST_FM = "---\njupytext:\n  text_representation:\n    extension: .md\n    format_name: myst\nkernelspec:\n  language: python\n  name: python3\n---\n";
const enc = (s: string) => new TextEncoder().encode(s);
let n = 0;
const newId = () => `c${n++}`;

// one cell rendered as the notebook renders it
const one = (text: string, chapter = 0) => {
  const idx = buildIndex([{ id: "a", text }], chapter);
  return { idx, html: render(text, { myst: hook(idx, "a") }) };
};
let books = 0;
function cap(files: Record<string, string>, self: string): BookCap {
  const m = new Map(Object.entries(files).map(([k, v]) => [k, enc(v)]));
  return {
    book: `/b1307-${++books}`, self, live: () => true,
    has: async (x) => m.has(x),
    read: async (x) => (m.has(x) ? { bytes: m.get(x)! } : { refused: "missing" }),
    open: async () => "opened", take: () => null,
  };
}
const bookOf = async (files: Record<string, string>, self: string): Promise<Book> => {
  const r = await buildBook(cap(files, self), new AbortController().signal);
  assert.ok(r && "book" in r, JSON.stringify(r));
  return r.book;
};
const lemma = (lab: string, body = "L.") => `\`\`\`{prf:lemma}\n:label: ${lab}\n${body}\n\`\`\`\n`;

test("B1307 #1: a lemma in a blockquote is counted, so a reference to the next one reaches it", () => {
  const { idx, html } = one(`> ${lemma("lem-a").trimEnd().split("\n").join("\n> ")}\n\n${lemma("lem-b")}\nSee {prf:ref}\`lem-b\`.\n`);
  assert.equal(idx.labels.get("lem-b")?.display, "Lemma 2");
  assert.match(html, /<a href="#" class="myst-ref" data-myst-ref="lem-b">Lemma 2<\/a>/);
  // (its anchor is the second box's, not the quoted one's)
  const boxes = [...html.matchAll(/aria-label="(Lemma \d)" data-myst-anchor="(\d+)"/g)].map((m) => [m[1], +m[2]]);
  assert.deepEqual(boxes, [["Lemma 1", idx.labels.get("lem-a")!.anchor], ["Lemma 2", idx.labels.get("lem-b")!.anchor]]);
});

test("B1307 #2: a chapter in a subfolder finds the book above it, and is its own chapter there", async () => {
  const has = (dirs: string[]) => async (d: string) => dirs.includes(d);
  assert.deepEqual(await bookFolderOf("/w/book/folder/a.ipynb", has(["/w/book"])), { root: "/w/book", self: "folder/a.ipynb" });
  assert.deepEqual(await bookFolderOf("/w/book/a.ipynb", has(["/w/book", "/w"])), { root: "/w/book", self: "a.ipynb" });
  assert.equal(await bookFolderOf("/w/a.ipynb", has([])), null);
  const toc = "format: jb-book\nroot: intro\nchapters:\n- file: folder/a\n- file: folder/b\n";
  const book = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "folder/a.md": MYST_FM + "# A\n", "folder/b.md": MYST_FM + "# B\n" + lemma("lemma-b") }, "folder/a.ipynb");
  assert.equal(book.own, 1);
  assert.equal(book.labels.get("lemma-b")?.display, "Lemma 1");
  // (a notebook in a subfolder of a book that doesn't list it: no book)
  const r = await buildBook(cap({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n" }, "other/x.ipynb"), new AbortController().signal);
  assert.equal(r, null);
});

test("B1307 #3: a math directive's equation on its opening line is kept", () => {
  assert.match(one("```{math} x=1\n```\n").html, /<div class="math display" data-tex="x=1">x=1<\/div>/);
  assert.match(one("```{math} a\nb\n```\n").html, /data-tex="a\nb"/);
});

test("B1307 #5: unnumbered chapters number on through the book", async () => {
  const ch = (k: string) => MYST_FM + `# ${k}\n` + `\`\`\`{math}\n:label: eq-${k}\nx\n\`\`\`\n` + lemma(`lem-${k}`);
  const toc = "format: jb-book\nroot: a\nchapters:\n- file: b\n";
  const book = await bookOf({ "_toc.yml": toc, "a.md": ch("a"), "b.md": ch("b") }, "b.ipynb");
  assert.deepEqual(["eq-a", "lem-a", "eq-b", "lem-b"].map((l) => book.labels.get(l)?.display), ["(1)", "Lemma 1", "(2)", "Lemma 2"]);
  // (the chapter open, numbered as the book has it)
  const own = book.chapters[book.own];
  const idx = buildIndex([{ id: "x", text: ch("b").slice(MYST_FM.length) }], own.number, own.counts);
  assert.deepEqual(["eq-b", "lem-b"].map((l) => idx.labels.get(l)?.display), ["(2)", "Lemma 2"]);
});

test("B1307 #6: a quoted YAML label names its equation", () => {
  for (const q of ["'eq-a'", '"eq-a"']) {
    const { html } = one(`\`\`\`{math}\n---\nlabel: ${q}\n---\nx\n\`\`\`\n\nSee {eq}\`eq-a\`.\n`);
    assert.match(html, /<a href="#" class="myst-ref" data-myst-ref="eq-a">\(1\)<\/a>/, q);
  }
});

test("B1307 #7: {numref} to a table or figure reads as its number; {ref} as its caption", () => {
  const { html } = one("```{table} Caption\n:name: tab-x\n| a |\n|---|\n| 1 |\n```\n\n```{figure} x.png\n:name: fig-x\nIts caption.\n```\n\n{numref}`tab-x`, {ref}`tab-x`, {numref}`fig-x`, {numref}`Tab. %s <tab-x>`, {numref}`Table {number}: {name} <tab-x>`.\n", 3);
  assert.match(html, /data-myst-ref="tab-x">Table 3\.1<\/a>, <a href="#" class="myst-ref" data-myst-ref="tab-x">Caption<\/a>, <a href="#" class="myst-ref" data-myst-ref="fig-x">Fig\. 3\.1<\/a>, <a href="#" class="myst-ref" data-myst-ref="tab-x">Tab\. 3\.1<\/a>, <a href="#" class="myst-ref" data-myst-ref="tab-x">Table 3\.1: Caption<\/a>/);
});

test("B1307 #8: tilde fences: a directive in a cell, a code cell in a notebook", async () => {
  assert.match(one("~~~{note}\nHi\n~~~\n").html, /<aside class="myst-box myst-info"[^>]*><p class="myst-title"><b class="myst-kind">Note<\/b><\/p><p>Hi<\/p>/);
  const { fromMyst } = await load();
  const doc = fromMyst("t.md", MYST_FM + "# T\n\n~~~{code-cell} python\nx = 1\n~~~\n\nAfter.\n", newId);
  assert.deepEqual(doc.cells.map((c: any) => [c.type ?? "code", c.code]), [["markdown", "# T"], ["code", "x = 1"], ["markdown", "After."]]);
});

test("B1307 #9: code-cell options keep their YAML types", async () => {
  const { fromMyst } = await load();
  const a = fromMyst("t.md", MYST_FM + "```{code-cell} python\n:editable: false\n:tags: [one, two]\n:n: 3\n:s: 'false'\nx\n```\n", newId);
  assert.deepEqual(a.cells[0].metadata, { editable: false, tags: ["one", "two"], n: 3, s: "false" });
  const b = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\ntags: [one, two]\neditable: false\n---\nx\n```\n", newId);
  assert.deepEqual(b.cells[0].metadata, { tags: ["one", "two"], editable: false });
});

test("B1307 #10: a named admonition is a reference's target", () => {
  const { idx, html } = one(":::{note}\n:name: note-a\nN.\n:::\n\n{ref}`Read <note-a>` and {ref}`note-a`.\n");
  const e = idx.labels.get("note-a");
  assert.ok(e, "indexed");
  assert.match(html, new RegExp(`<aside class="myst-box myst-info" role="note" aria-label="Note" data-myst-anchor="${e!.anchor}">`));
  assert.match(html, /<a href="#" class="myst-ref" data-myst-ref="note-a">Read<\/a> and <a href="#" class="myst-ref" data-myst-ref="note-a">Note<\/a>/);
});

test("B1307 #11: a role's content in double backticks", () => {
  const { html } = one("A {math}``x + y`` and {math}`` a`b `` end.\n");
  assert.match(html, /A <span class="math" data-tex="x \+ y">x \+ y<\/span> and <span class="math" data-tex="a`b">a`b<\/span> end\./);
});

test("B1307 review: a deeply nested blockquote is indexed without recursing per level; nested boxes still counted", () => {
  const deep = ">".repeat(6000) + " x\n";
  assert.doesNotThrow(() => buildIndex([{ id: "a", text: deep }], 0));
  const { idx } = one(`> > ${lemma("lem-a").trimEnd().split("\n").join("\n> > ")}\n\n${lemma("lem-b")}`);
  assert.deepEqual(["lem-a", "lem-b"].map((l) => idx.labels.get(l)?.display), ["Lemma 1", "Lemma 2"]);
});

test("B1307 review: many unclosed double-backtick roles on one line render in linear time", () => {
  const line = "{math}``a ".repeat(20000) + "\n";
  const t = Date.now();
  render(line, { myst: hook(buildIndex([{ id: "a", text: line }], 0), "a") });
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});
