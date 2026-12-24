import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { render } from "../web/markdown";
import { buildIndex, hook } from "../web/myst";
import { attach, elsewhere, inlineText } from "../web/myst/index";
import { buildBook, BOUNDS, parseToc, titleOf, type BookCap, type Book } from "../web/myst/book";
import { bookFolderOf, chapterFile } from "../web/workspace/book-names";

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
  // (the argument and the body are Sphinx's "argument\n\nbody": two equations, two rows)
  assert.match(one("```{math} a\nb\n```\n").html, /data-tex="\\begin\{aligned\}a\\\\b\\end\{aligned\}"/);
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

test("#5505: a plain Markdown chapter's equations and boxes count for the unnumbered chapters after it", async () => {
  const body = (k: string) => `# ${k}\n` + `\`\`\`{math}\n:label: eq-${k}\nx\n\`\`\`\n` + lemma(`lem-${k}`);
  const toc = "format: jb-book\nroot: a\nchapters:\n- file: b\n";
  const book = await bookOf({ "_toc.yml": toc, "a.md": body("a"), "b.md": MYST_FM + body("b") }, "b.ipynb");
  // (a plain chapter: still no labels in the book, and not a notebook to open)
  assert.deepEqual(["eq-a", "lem-a", "eq-b", "lem-b"].map((l) => book.labels.get(l)?.display), [undefined, undefined, "(2)", "Lemma 2"]);
  assert.equal(book.chapters[0].myst, false);
  const own = book.chapters[book.own];
  const idx = buildIndex([{ id: "x", text: body("b") }], own.number, own.counts);
  assert.deepEqual(["eq-b", "lem-b"].map((l) => idx.labels.get(l)?.display), ["(2)", "Lemma 2"]);
});

test("#5505 review: a plain chapter's front matter, a bad escape, and raw HTML blocks count nothing", async () => {
  const eqlem = (k: string) => `\`\`\`{math}\n:label: ${k}\nx\n\`\`\`\n` + lemma(`lem-${k}`);
  const toc = "format: jb-book\nroot: a\nchapters:\n- file: b\n";
  const b = MYST_FM + "# b\n" + eqlem("eq-b");
  const shown = async (a: string) => {
    const book = await bookOf({ "_toc.yml": toc, "a.md": a, "b.md": b }, "b.ipynb");
    return ["eq-b", "lem-eq-b"].map((l) => book.labels.get(l)?.display);
  };
  // (front matter as myst-parser reads it: trailing blanks, a byte-order mark, longer dashes, a "..." closer)
  const inFm = (eq: string) => "x: |\n" + eqlem(eq).replace(/^(?=.)/gm, "  ");
  for (const [open, close] of [["--- ", "---"], ["\uFEFF---", "---"], ["----", "----"], ["---", "..."]]) {
    assert.deepEqual(await shown(`${open}\n${inFm("eq-a")}${close}\n# a\n`), ["(1)", "Lemma 1"], JSON.stringify(open + close));
  }
  // (an escape past U+10FFFF: no throw that stops the book)
  assert.deepEqual(await shown(`--- \n${inFm('"\\U00110000"')}---\n# a\n`), ["(1)", "Lemma 1"]);
  assert.equal(buildIndex([{ id: "x", text: eqlem('"\\U00110000"') }], 0).labels.has('"\\U00110000"'), true);
  // (CommonMark's HTML blocks 3 to 5: their text isn't Markdown)
  for (const [o, c] of [["<?example", "?>"], ["<![CDATA[", "]]>"], ["<!DOCTYPE x", ">"]]) {
    assert.deepEqual(await shown(`# a\n${o}\n${eqlem("eq-a")}${c}\n`), ["(1)", "Lemma 1"], o);
  }
  // (still counted after a block that closes on its own line)
  assert.deepEqual(await shown(`# a\n<?x ?>\n\n${eqlem("eq-a")}`), ["(2)", "Lemma 2"]);
});

test("#5505 review 2: a later \"---\", a lower-case declaration and \"<?>\" hide nothing", async () => {
  const eqlem = (k: string) => `\`\`\`{math}\n:label: ${k}\nx\n\`\`\`\n\n` + lemma(`lem-${k}`);
  const toc = "format: jb-book\nroot: a\nchapters:\n- file: b\n";
  const b = MYST_FM + "# b\n" + eqlem("eq-b");
  const shown = async (a: string) => {
    const book = await bookOf({ "_toc.yml": toc, "a.md": a, "b.md": b }, "b.ipynb");
    return ["eq-b", "lem-eq-b"].map((l) => book.labels.get(l)?.display);
  };
  // (horizontal rules after a code sample: not front matter, so the sample stays a sample)
  const sample = "# A\n\n````markdown\nsample\n" + eqlem("eq-a") + "````\n\n---\n\nA short break.\n\n---\n";
  assert.deepEqual(await shown(sample), ["(1)", "Lemma 1"]);
  // (a {math} with a "---" options block, then a lemma: both count)
  const opts = "# A\n\n```{math}\n---\nlabel: eq-a\n---\nx\n```\n\n" + lemma("lem-a");
  assert.deepEqual(await shown(opts), ["(2)", "Lemma 2"]);
  // (markdown-it's declaration block wants an upper-case letter; "<?>" closes on its own line)
  for (const o of ["<!doctype x", "<?>"]) {
    const body = `# A\n\n${o}\n\n${eqlem("eq-a")}\n>\n`;
    assert.deepEqual(await shown(MYST_FM + body), ["(2)", "Lemma 2"], "MyST " + o);
    assert.deepEqual(await shown(body), ["(2)", "Lemma 2"], "plain " + o);
  }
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
  // (with a title, a link; without one, its label as text: Sphinx can't title an admonition (Jupyter Book 1.0.4))
  assert.match(html, /<a href="#" class="myst-ref" data-myst-ref="note-a">Read<\/a> and <span class="myst-ref-other">note-a<\/span>/);
});

test("B1307 #11: a role's content in double backticks", () => {
  const { html } = one("A {math}``x + y`` and {math}`` a`b `` end.\n");
  assert.match(html, /A <span class="math" data-tex="x \+ y">x \+ y<\/span> and <span class="math" data-tex="a`b">a`b<\/span> end\./);
});

// ---- the P2s and P3s

test("B1307 #13: a dotted chapter stem is a name, its file <name>.md", async () => {
  assert.equal(chapterFile("release.v1"), "release.v1.md");
  assert.equal(chapterFile("dir/a.b.c"), "dir/a.b.c.md");
  assert.equal(chapterFile("x.md"), "x.md");
  assert.equal(chapterFile("ch.ipynb"), null);
  const book = await bookOf({ "_toc.yml": "format: jb-book\nroot: intro\nchapters:\n- file: release.v1\n", "intro.md": MYST_FM + "# I\n", "release.v1.md": MYST_FM + "# Release\n" }, "intro.ipynb");
  assert.deepEqual([book.chapters[1].present, book.chapters[1].title], [true, "Release"]);
});

test("B1307 #14: a TOC jupyter-book refuses is refused: a part without chapters, a quoted boolean", () => {
  for (const t of [
    "format: jb-book\nroot: i\nparts:\n- caption: A\n",
    "format: jb-book\nroot: i\nparts:\n- caption: A\n  numbered: 'true'\n  chapters:\n  - file: a\n",
    'format: jb-book\nroot: i\nparts:\n- caption: A\n  numbered: "false"\n  chapters:\n  - file: a\n',
  ]) assert.ok("refused" in parseToc(t), JSON.stringify(t));
  assert.ok("toc" in parseToc("format: jb-book\nroot: i\nparts:\n- caption: A\n  numbered: true\n  chapters:\n  - file: a\n"));
});

test("B1307 #15: labels are case-folded, as Sphinx's", () => {
  const { html } = one("(MixedCase)=\n## Named\n\nSee {ref}`mixedcase` and {ref}`MIXEDCASE`.\n");
  assert.match(html, /data-myst-ref="mixedcase">Named<\/a> and <a href="#" class="myst-ref" data-myst-ref="MIXEDCASE">Named<\/a>/);
});

test("B1307 #16: an indented (label)= target names the heading after it", () => {
  const { html } = one("  (p)=\n## Actual title\n\nSee {ref}`p`.\n");
  assert.doesNotMatch(html, /\(p\)=/);
  assert.match(html, /data-myst-ref="p">Actual title<\/a>/);
});

test("B1307 #17, #18: a heading's text: a literal # kept, its Markdown read as text", () => {
  assert.equal(titleOf("# C#\n"), "C#");
  assert.equal(titleOf("# C# ##\n"), "C#");
  assert.equal(titleOf("# *Named* `C#` [here](x.md)\n"), "Named C# here");
  const { html } = one("(n)=\n## *Named* C#\n\nSee {ref}`n`.\n");
  assert.match(html, /data-myst-ref="n">Named C#<\/a>/);
});

test("B1307 review: a deeply nested blockquote is indexed without recursing per level; nested boxes still counted", () => {
  const deep = ">".repeat(6000) + " x\n";
  assert.doesNotThrow(() => buildIndex([{ id: "a", text: deep }], 0));
  const { idx } = one(`> > ${lemma("lem-a").trimEnd().split("\n").join("\n> > ")}\n\n${lemma("lem-b")}`);
  assert.deepEqual(["lem-a", "lem-b"].map((l) => idx.labels.get(l)?.display), ["Lemma 1", "Lemma 2"]);
});

test("B1307 review: many double-backtick roles on one line render in linear time", () => {
  // (each role's closing run is the next one's opening run: 10000 roles, each a math span)
  const line = "{math}``a ".repeat(20000) + "\n";
  const t = Date.now();
  const html = render(line, { myst: hook(buildIndex([{ id: "a", text: line }], 0), "a") });
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
  assert.equal(html.match(/class="math"/g)?.length, 10000);
});

// ---- Codex's rounds 1 and 2 on #5471

test("B1307 Codex 1: a code sample in a blockquote, its quoted fences literal, counts no box", () => {
  const sample = "> ```text\n> > ```\n> > ```{prf:lemma}\n> > :label: hidden\n> > This is literal.\n> > ```\n> ```\n\n";
  const { idx, html } = one(sample + lemma("visible") + "\nSee {prf:ref}`visible`.\n");
  assert.equal(idx.labels.has("hidden"), false);
  assert.equal(idx.labels.get("visible")?.display, "Lemma 1");
  assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("visible")!.anchor}"`));
});

test("B1307 Codex 2: a box inside a raw HTML block is text, not counted", () => {
  const { idx, html } = one("<div>\n> ```{prf:lemma}\n> :label: hidden\n> H.\n> ```\n</div>\n\n" + lemma("visible") + "\nSee {prf:ref}`visible`.\n", 6);
  assert.equal(idx.labels.get("visible")?.display, "Lemma 6.1");
  assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("visible")!.anchor}"`));
});

test("B1307 Codex 3: a tab after > is the quote's space", () => {
  const { idx } = one(">\t```{prf:lemma}\n>\t:label: q\n>\tQ.\n>\t```\n\n" + lemma("second"), 3);
  assert.equal(idx.labels.get("second")?.display, "Lemma 3.2");
});

test("B1307 Codex 4: book discovery stops when the document it is for isn't open any more", async () => {
  let calls = 0;
  assert.equal(await bookFolderOf("/a/b/c/d/e/f/g/h/x.ipynb", async () => { calls++; return null; }), null);
  assert.equal(calls, 1);
});

test("B1307 Codex 5: a notebook in a subfolder the TOC doesn't list gets no book, before any chapter is read", async () => {
  const big = MYST_FM + "# Big\n" + "x".repeat(BOUNDS.chapter + 1);
  let reads = 0;
  const c = cap({ "_toc.yml": "format: jb-book\nroot: intro\nchapters:\n- file: big\n", "intro.md": MYST_FM + "# I\n", "big.md": big }, "other/x.ipynb");
  const read = c.read;
  c.read = async (n, max) => { reads++; const r = await read(n, max); return r.bytes && r.bytes.length > max ? { refused: "large" } : r; };
  assert.equal(await buildBook(c, new AbortController().signal), null);
  assert.equal(reads, 1);
});

test("B1307 Codex 6: the argument and the body of {math} are two rows", () => {
  assert.match(one("```{math} x=1\ny=2\n```\n").html, /data-tex="\\begin\{aligned\}x=1\\\\y=2\\end\{aligned\}"/);
});

test("B1307 Codex 7: a YAML label's escapes and a comment after its quotes", () => {
  for (const [opt, lab] of [['"eq\\x2Desc"', "eq-esc"], ["'eq-comment' # comment", "eq-comment"], ["eq-plain # comment", "eq-plain"]]) {
    const { html } = one("```{math}\n---\nlabel: " + opt + "\n---\nx\n```\n\nSee {eq}`" + lab + "`.\n");
    assert.match(html, new RegExp(`data-myst-ref="${lab}">\\(1\\)</a>`), opt);
  }
});

test("B1307 Codex 8: a (label)= target right above a table or figure is that object's, numbered", () => {
  const { html } = one("(outside-table)=\n```{table} Cap\n| a |\n|---|\n| 1 |\n```\n\n(outside-figure)=\n```{figure} x.png\nIts caption.\n```\n\n{numref}`outside-table` and {numref}`outside-figure`.\n", 25);
  assert.match(html, /data-myst-ref="outside-table">Table 25\.1<\/a> and <a href="#" class="myst-ref" data-myst-ref="outside-figure">Fig\. 25\.1<\/a>/);
});

test("B1307 Codex 9: a caption read as text: its Markdown, its wrapped lines", () => {
  const { html } = one("```{table} A *fine* table\n:name: t\n| a |\n|---|\n| 1 |\n```\n\n```{figure} x.png\n:name: f\nA wrapped\ncaption.\n```\n\n{ref}`t`, {ref}`f`, {numref}`{name} <f>`.\n");
  assert.match(html, /data-myst-ref="t">A fine table<\/a>, <a href="#" class="myst-ref" data-myst-ref="f">A wrapped caption\.<\/a>, <a href="#" class="myst-ref" data-myst-ref="f">A wrapped caption\.<\/a>/);
});

test("B1307 Codex 10: {numref}'s template: a caption's $& kept, %% is %", () => {
  const a = one("```{table} Revenue $& costs\n:name: t\n| a |\n|---|\n| 1 |\n```\n\n{numref}`{name} ({number}) <t>`.\n", 21).html;
  assert.match(a, /data-myst-ref="t">Revenue \$&amp; costs \(21\.1\)<\/a>/);
  const b = one("```{table} T\n:name: t\n| a |\n|---|\n| 1 |\n```\n\n{numref}`Table %% %s <t>`.\n", 19).html;
  assert.match(b, /data-myst-ref="t">Table % 19\.1<\/a>/);
});

test("B1307 Codex 11: a code cell's fences may be indented up to three spaces", async () => {
  const { fromMyst } = await load();
  for (const body of ["  ~~~{code-cell} python\nx = 1\n~~~\n\nAfter.\n", "~~~{code-cell} python\nx = 1\n  ~~~\n\nAfter.\n", "```{code-cell} python\nx = 1\n  ```\n\nAfter.\n"]) {
    const doc = fromMyst("t.md", MYST_FM + body, newId);
    assert.deepEqual(doc.cells.map((c: any) => [c.type ?? "code", c.code]), [["code", "x = 1"], ["markdown", "After."]], JSON.stringify(body));
  }
});

test("B1307 Codex 12, 13: code-cell YAML as PyYAML reads it: quotes, comments, flow lists, 1.1 booleans and octals, an indented block", async () => {
  const { fromMyst } = await load();
  const want = { note: "after # before", values: ["a,b", "", false, null], count: 10, flag: true };
  const a = fromMyst("t.md", MYST_FM + '```{code-cell} python\n---\nnote: "after # before"\nvalues: ["a,b", "", false, null]\ncount: 012\nflag: yes\n---\nx\n```\n', newId);
  assert.deepEqual(a.cells[0].metadata, want);
  const b = fromMyst("t.md", MYST_FM + '```{code-cell} python\n:note: "after # before"\n:values: ["a,b", "", false, null]\n:count: 012\n:flag: yes\nx\n```\n', newId);
  assert.deepEqual(b.cells[0].metadata, want);
  const c = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\n  editable: false\n---\nx\n```\n", newId);
  assert.deepEqual(c.cells[0].metadata, { editable: false });
});

test("B1307 Codex 14: a :name: is case-folded, as docutils does", () => {
  const { html } = one(":::{note}\n:name: UpperCase\nN.\n:::\n\n{ref}`Here <uppercase>` and {ref}`Too <UpperCase>`.\n");
  assert.match(html, /data-myst-ref="uppercase">Here<\/a> and <a href="#" class="myst-ref" data-myst-ref="UpperCase">Too<\/a>/);
});

test("B1307 Codex 15: a double-backtick role's content may span a line", () => {
  assert.match(one("A {math}``a\nb`` end.\n").html, /<span class="math" data-tex="a b">a b<\/span> end\./);
});

test("B1307 review: a heading's text in linear time, whatever its brackets, backticks, stars, spaces and hashes", () => {
  for (const h of ["[".repeat(160000) + "](", "`".repeat(100000) + "a", "*".repeat(100000) + "a", "_a ".repeat(60000), " ".repeat(200000) + "x", "a" + " #".repeat(100000) + "x"]) {
    const t = Date.now();
    titleOf("# " + h + "\n");
    assert.ok(Date.now() - t < 1000, `${JSON.stringify(h.slice(0, 6))}: ${Date.now() - t} ms`);
  }
  // (and what it reads stays: snake_case, a lone *, code and links as their text)
  assert.equal(titleOf("# snake_case and a * b, **bold**, `x_y`, [l](u)\n"), "snake_case and a * b, bold, x_y, l");
});

// ---- Codex's rounds 1 and 2 on #5473

test("B1307 Codex (#5473) 1, 3: a heading's text keeps a lone *, reads links with parentheses, keeps code as written", () => {
  assert.equal(titleOf("# C++ (*nix)\n"), "C++ (*nix)");
  assert.equal(titleOf("# [*Go*](a(b).md)\n"), "Go");
  assert.equal(titleOf("# Match `*.py` files\n"), "Match *.py files");
  assert.equal(titleOf("# file_name_v1 and `a*b*c` and x_y_z\n"), "file_name_v1 and a*b*c and x_y_z");
  assert.equal(titleOf("# *Named* **bold** _it_ C#\n"), "Named bold it C#");
});

test("B1307 Codex (#5473) 2, 4: a target in quoted code or in raw HTML takes no anchor", () => {
  for (const pre of ["> ```text\n> > ```\n> > (ghost)=\n> > ## Ghost\n> ```\n\n", "<div>\n  (literal)=\n</div>\n\n"]) {
    const { idx, html } = one(pre + "(real)=\n## Real target\n\nSee {ref}`real`.\n");
    const a = idx.labels.get("real")!.anchor;
    assert.match(html, new RegExp(`data-myst-anchor="${a}"`), pre);
    assert.equal(idx.labels.size, 1, pre);
  }
});

test("B1307 Codex (#5473) 5: .myst and .Rmd stems are names too", () => {
  assert.equal(chapterFile("release.myst"), "release.myst.md");
  assert.equal(chapterFile("report.Rmd"), "report.Rmd.md");
  assert.equal(chapterFile("ch.ipynb"), null);
  assert.equal(chapterFile("x.rst"), null);
});

test("B1307 Codex (#5473) 13: code-cell YAML's block lists and nested maps keep their types", async () => {
  const { fromMyst } = await load();
  const d = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\ntags:\n- remove-input\n- hide-output\nconfig:\n  enabled: true\n  n: 010\n---\nx\n```\n", newId);
  assert.deepEqual(d.cells[0].metadata, { tags: ["remove-input", "hide-output"], config: { enabled: true, n: 8 } });
});

test("B1307 Codex (#5473) backlog: a TOC's numbered as YAML's booleans; a numeric caption refused", () => {
  for (const v of ["TRUE", "yes", "On"]) {
    const r = parseToc(`format: jb-book\nroot: i\nparts:\n- caption: A\n  numbered: ${v}\n  chapters:\n  - file: a\n`);
    assert.ok("toc" in r && r.toc.parts[0].numbered, v);
  }
  assert.ok("refused" in parseToc("format: jb-book\nroot: i\nparts:\n- caption: 1\n  chapters:\n  - file: a\n"));
  assert.ok("toc" in parseToc("format: jb-book\nroot: i\nparts:\n- caption: '1'\n  chapters:\n  - file: a\n"));
});

test("B1307 Codex (#5473) backlog: a label in two chapters is said so whatever the reference's case", async () => {
  const toc = "format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: b\n- file: c\n";
  const book = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "a.md": MYST_FM + "# A\n(Dup)=\n## X\n", "b.md": MYST_FM + "# B\n(dup)=\n## Y\n", "c.md": MYST_FM + "# C\n" }, "c.ipynb");
  const text = "{ref}`dup` and {ref}`DUP`.\n";
  const html = render(text, { myst: hook(buildIndex([{ id: "c", text }], 0), "c", undefined, book) });
  assert.equal(html.match(/label in two chapters/g)?.length, 2, html);
});

test("B1307 review: a code cell's metadata block of 200000 lines opens (no spread of its lines)", async () => {
  const { fromMyst } = await load();
  const block = Array.from({ length: 200000 }, (_, i) => `k${i}: ${i}`).join("\n");
  const doc = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\n" + block + "\n---\nx\n```\n", newId);
  assert.equal(doc.cells[0].metadata.k199999, 199999);
});

// ---- Codex's last round on #5471 (coordinator ruling: all block)

test("B1307 last round 1: a YAML options block of 150000 comment lines opens", async () => {
  const { fromMyst } = await load();
  const doc = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\n" + "# note\n".repeat(150000) + "editable: false\n---\nx = 1\n```\n", newId);
  assert.deepEqual([doc.cells[0].code, doc.cells[0].metadata], ["x = 1", { editable: false }]);
});

test("B1307 last round 2: a quoted code sample nested 9 quote levels deep counts no box", () => {
  const sample = "> ```text\n> > ```\n> > ```{prf:lemma}\n> > :label: hidden\n> > This is literal.\n> > ```\n> ```";
  const deep = sample.split("\n").map((l) => "> ".repeat(8) + l).join("\n") + "\n\n";
  const { idx, html } = one(deep + lemma("visible") + "\nSee {prf:ref}`visible`.\n");
  assert.equal(idx.labels.get("visible")?.display, "Lemma 1");
  assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("visible")!.anchor}"`));
});

test("B1307 last round 3: long single-backtick inline math stays math", () => {
  const tex = "x+".repeat(1050) + "x";
  assert.match(one("A {math}`" + tex + "` end.\n").html, new RegExp(`<span class="math" data-tex="${tex.replace(/\+/g, "\\+")}">`));
});

test("B1307 last round 4: a trailing comma in a flow list adds nothing", async () => {
  const { fromMyst } = await load();
  const doc = fromMyst("t.md", MYST_FM + "```{code-cell} python\n:tags: [skip-execution,]\nx\n```\n", newId);
  assert.deepEqual(doc.cells[0].metadata, { tags: ["skip-execution"] });
});

test("B1307 last round 5: a lone * in a caption stays, emphasis around code is read", () => {
  const { html } = one("```{table} C* overview\n:name: t\n| a |\n|---|\n| 1 |\n```\n\n```{table} **Run `pip install` now**\n:name: u\n| a |\n|---|\n| 1 |\n```\n\n{ref}`t`, {ref}`u`.\n");
  assert.match(html, /data-myst-ref="t">C\* overview<\/a>, <a href="#" class="myst-ref" data-myst-ref="u">Run pip install now<\/a>/);
});

test("B1307 last round 6: an indented code cell's options and body lose the fence's indent; the body reads back", async () => {
  const { fromMyst, mystBody } = await load();
  const body = "  ~~~{code-cell} python\n  ---\n  editable: false\n  ---\n  x = 1\n    y = 2\n  ~~~\n\nAfter.\n";
  const doc = fromMyst("t.md", MYST_FM + body, newId);
  assert.deepEqual(doc.cells.map((c: any) => [c.type ?? "code", c.code, c.metadata]), [["code", "x = 1\n  y = 2", { editable: false }], ["markdown", "After.", undefined]]);
  assert.equal(mystBody(doc), body);
});

test("B1307 last round 7: YAML's escapes in code-cell metadata", async () => {
  const { fromMyst } = await load();
  const doc = fromMyst("t.md", MYST_FM + '```{code-cell} python\n---\nnote: "a\\N b\\_ c\\e"\n---\nx\n```\n', newId);
  assert.equal(doc.cells[0].metadata.note, "a\u0085 b  c\u001b");
});

// ---- Codex's last round on #5473 (coordinator ruling: all block)

test("B1307 last round (#5473) 1, 7: long inline math; emphasis around code in a heading", () => {
  const tex = "x+".repeat(1000) + "x";
  assert.match(one("A {math}`" + tex + "` end.\n").html, /<span class="math" data-tex="x\+x\+/);
  assert.equal(titleOf("# **Run `pip install` now**\n"), "Run pip install now");
  const { html } = one("(p)=\n## **Run `pip install` now**\n\n{ref}`p`\n");
  assert.match(html, /data-myst-ref="p">Run pip install now<\/a>/);
});

test("B1307 last round (#5473) 2: a script block ends at its own closing tag, not another raw tag's", () => {
  const { idx, html } = one('<script type="text/plain">\n</pre>\n  (ghost)=\n</script>\n\n(real)=\n## Real target\n\nSee {ref}`real`.\n');
  assert.equal(idx.labels.size, 1);
  assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("real")!.anchor}"`));
});

test("B1307 last round (#5473) 3: a caption that is YAML text is read; numbers and dates aren't text", () => {
  for (const c of [".", "'1'", "v1.2b", "-"]) assert.ok("toc" in parseToc(`format: jb-book\nroot: i\nparts:\n- caption: ${c}\n  chapters:\n  - file: a\n`), c);
  for (const c of ["1", "1.5", "1:20", "2026-12-07", "true", "~"]) assert.ok("refused" in parseToc(`format: jb-book\nroot: i\nparts:\n- caption: ${c}\n  chapters:\n  - file: a\n`), c);
});

test("B1307 last round (#5473) 4, 5, 6: a trailing comma, a 140000-item block list, an indented cell's body", async () => {
  const { fromMyst } = await load();
  assert.deepEqual(fromMyst("t.md", MYST_FM + "```{code-cell} python\n:tags: [hide-input,]\nx\n```\n", newId).cells[0].metadata, { tags: ["hide-input"] });
  const big = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\nvalues:\n" + "- 0\n".repeat(140000) + "---\nx\n```\n", newId);
  assert.equal(big.cells[0].metadata.values.length, 140000);
  const ind = fromMyst("t.md", MYST_FM + "  ~~~{code-cell} python\n  x = 1\n  ~~~\n", newId);
  assert.equal(ind.cells[0].code, "x = 1");
});

test("B1307 #5507: {numref} to a captionless figure, which has no number, is not a link", () => {
  const { html } = one("```{figure} x.png\n:name: no-caption\n```\n\n{numref}`no-caption` and {numref}`Fig %s <no-caption>`.\n", 4);
  assert.doesNotMatch(html, /myst-ref"/);
  assert.match(html, /<span class="myst-ref-missing">no-caption \(no number\)<\/span> and <span class="myst-ref-other">Fig %s<\/span>/);
  // ({ref} to it, untitled, is its label as text: Sphinx can't title a figure with no caption (Jupyter Book 1.0.4,
  // as B1370's {ref} row)
  assert.match(one("```{figure} x.png\n:name: no-caption\n```\n\n{ref}`no-caption`.\n").html, /<span class="myst-ref-other">no-caption<\/span>/);
});

test("B1307 #5507 review: an unnumbered table or figure's {numref}: its own text kept, aliases, image captions, two chapters", async () => {
  // (an explicit title as text; an untitled table; no claim that a caption is missing)
  const a = one("```{figure} x.png\n:name: overview\n```\n\n```{table}\n:name: t\n| a |\n|---|\n| 1 |\n```\n\n{numref}`the overview <overview>`, {numref}`t`.\n", 1).html;
  assert.match(a, /<span class="myst-ref-other">the overview<\/span>, <span class="myst-ref-missing">t \(no number\)<\/span>/);
  // (two targets on consecutive lines above it both name it)
  const b = one("(first-alias)=\n(second-alias)=\n```{figure} x.png\n```\n\n{numref}`first-alias`, {numref}`second-alias`.\n", 1);
  assert.equal(b.idx.labels.get("first-alias")?.kind, "figure");
  assert.doesNotMatch(b.html, /myst-ref"/);
  const b2 = one("(first-alias)=\n(second-alias)=\n```{figure} x.png\nCap.\n```\n\n{numref}`first-alias`, {numref}`second-alias`.\n", 1).html;
  assert.equal(b2.match(/>Fig\. 1\.1<\/a>/g)?.length, 2, b2);
  // (a caption that is only a picture has no text, its alt text not counted, as Sphinx reads it: no number; the next
  // figure is the first)
  const c = one("```{figure} x.png\n:name: diagram\n![Key](k.png)\n```\n\n```{figure} y.png\n:name: next\nNext.\n```\n\n{numref}`diagram`, {numref}`next`.\n", 1);
  assert.equal(c.idx.labels.get("diagram")?.number, undefined);
  assert.match(c.html, /<span class="myst-ref-missing">diagram \(no number\)<\/span>, <a href="#" class="myst-ref" data-myst-ref="next">Fig\. 1\.1<\/a>/);
  // (a label in two chapters, the first's unnumbered: still said so)
  const toc = "format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: b\n";
  const book = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "a.md": MYST_FM + "# A\n```{figure} x.png\n:name: reused\n```\n", "b.md": MYST_FM + "# B\n```{figure} y.png\n:name: reused\nCap.\n```\n" }, "intro.ipynb");
  const text = "{numref}`reused`.\n";
  const d = render(text, { myst: hook(buildIndex([{ id: "i", text }], 0), "i", undefined, book) });
  assert.match(d, /<span class="myst-ref-missing">reused \(no number\)<\/span><span class="myst-note"> \(label in two chapters\)<\/span>/);
});

test("B1307 #5507 final review: a picture as CommonMark reads one, inside emphasis or a link; a run of aliases stays linear", async () => {
  const two = (cap: string) => one("```{figure} x.png\n:name: f\n" + cap + "\n```\n\n```{figure} y.png\n:name: next\nNext.\n```\n\n{numref}`f`, {numref}`next`.\n", 1);
  // (an address with spaces is no picture: its text is a caption, numbered)
  assert.match(two("![Key](pixel with space.png)").html, /data-myst-ref="f">Fig\. 1\.1<\/a>, <a href="#" class="myst-ref" data-myst-ref="next">Fig\. 1\.2<\/a>/);
  // (a picture in emphasis, in a link, or with a title: no caption text, no number)
  for (const cap of ["*![Key](pixel.png)*", "[![Key](pixel.png)](https://example.org)", '![Key](<a b.png> "T")', "**[![Key](p.png)](u)**"]) {
    const { idx, html } = two(cap);
    assert.equal(idx.labels.get("f")?.number, undefined, cap);
    assert.match(html, /<span class="myst-ref-missing">f \(no number\)<\/span>, <a href="#" class="myst-ref" data-myst-ref="next">Fig\. 1\.1<\/a>/, cap);
  }
  // (20000 targets on consecutive lines: all name the figure, read in linear time)
  const t0 = Date.now();
  const many = one(Array.from({ length: 20000 }, (_, i) => `(alias-${i})=\n`).join("") + "```{figure} x.png\nCap.\n```\n\n{numref}`alias-0`, {numref}`alias-19999`.\n", 1);
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
  assert.equal(many.html.match(/>Fig\. 1\.1<\/a>/g)?.length, 2);
});

test("B1307 last round (#5473) 8: a comment after a key, and block scalars", async () => {
  const { fromMyst } = await load();
  const d = fromMyst("t.md", MYST_FM + "```{code-cell} python\n---\ntags: # render options\n- hide-input\ndescription: >\n  first line\n  second line\nliteral: |-\n  a\n  b\n---\nx\n```\n", newId);
  assert.deepEqual(d.cells[0].metadata, { tags: ["hide-input"], description: "first line second line\n", literal: "a\nb" });
});

test("#5555: a table or figure named twice by one label, its :name: and a (label)= above it: said, and left unlinked", () => {
  const obj = { table: "```{table} Cap\n:name: t\n\n| a |\n|---|\n| 1 |\n```\n", figure: "```{figure} x.png\n:name: t\n\nCap\n```\n" };
  for (const [kind, o] of Object.entries(obj)) {
    const { idx, html } = one(`(t)=\n${o}\nSee {numref}\`t\`, {numref}\`Here %s <t>\` and {ref}\`t\`.\n\n(T)=\n## Again\n`);
    assert.equal(idx.labels.has("t"), false, kind);
    assert.equal((html.match(/Duplicate label: t/g) ?? []).length, 2, `${kind}: the target above and the later one said`);
    assert.doesNotMatch(html, /data-myst-ref="t"/, kind);
    assert.equal((html.match(/<span class="myst-ref-missing">t \(duplicate label\)<\/span>/g) ?? []).length, 2, kind);
    // (a reference's own text: kept, unlinked, as jupyter-book leaves it)
    assert.match(html, /<span class="myst-ref-other">Here %s<\/span>/, kind);
    // (still numbered: the next one is the second)
    assert.match(one(`(t)=\n${o}\n${o.replace(":name: t", ":name: u")}\n{numref}\`u\`\n`).html, new RegExp(`data-myst-ref="u">${kind === "table" ? "Table" : "Fig\\."} 2</a>`), kind);
  }
  // (a target above it by another name: both its names link; one an earlier object has: the first's, as before)
  const two = one("(s)=\n" + obj.table + "\n{numref}`s` {numref}`t`\n").html;
  assert.match(two, /data-myst-ref="s">Table 1<\/a> <a href="#" class="myst-ref" data-myst-ref="t">Table 1<\/a>/);
  const first = one("(t)=\n## Head\n\n(t)=\n" + obj.table + "\n{ref}`t`\n");
  assert.equal(first.idx.labels.get("t")?.kind, "target");
  assert.match(first.html, /data-myst-ref="t">Head<\/a>/);
});

const TABLE = (name: string, cap = "Cap") => `\`\`\`{table} ${cap}\n${name}\n\n| a |\n|---|\n| 1 |\n\`\`\`\n`;

test("#5555 review 1: a reference's own text to a doubly named table stays, unlinked", () => {
  const { html } = one(`(t)=\n${TABLE(":name: t")}\n{ref}\`Author text <t>\` {numref}\`See %s <t>\`\n`);
  assert.match(html, /<span class="myst-ref-other">Author text<\/span> <span class="myst-ref-other">See %s<\/span>/);
  assert.doesNotMatch(html, /duplicate label\)|data-myst-ref="t"/);
});

test("#5555 review 2, 3: another chapter's definition only, and only one the role reaches", async () => {
  const toc = "format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: b\n";
  const copy = `(t)=\n${TABLE(":name: t")}\n{numref}\`t\` {ref}\`t\` {eq}\`t\` {prf:ref}\`t\`\n`;
  const draw = (book: Book) => render(copy, { myst: hook(buildIndex([{ id: "a", text: copy }], 1), "a", undefined, book) });
  // (chapter a's saved text names its table t once: this notebook, a's copy, still leaves it unlinked)
  const alone = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "a.md": MYST_FM + "# A\n" + TABLE(":name: t"), "b.md": MYST_FM + "# B\n" }, "a.ipynb");
  assert.equal(alone.labels.get("t")?.chapter, alone.own);
  assert.equal(elsewhere(alone, "t", "numref"), null);
  assert.doesNotMatch(draw(alone), /<a /);
  // (b's table: {numref} and {ref} reach it, not {eq} or {prf:ref})
  const tab = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "a.md": MYST_FM + "# A\n" + TABLE(":name: t"), "b.md": MYST_FM + "# B\n" + TABLE(":name: t", "Other") }, "a.ipynb");
  assert.equal(elsewhere(tab, "t", "numref")?.[1].chapter, 2);
  assert.equal(elsewhere(tab, "t", "eq"), null);
  const h1 = draw(tab);
  assert.match(h1, /<a href="#" class="myst-ref myst-ref-book myst-ref-via-numref" data-myst-ref="t">Table 2<\/a> <a href="#" class="myst-ref myst-ref-book myst-ref-via-ref" data-myst-ref="t">Other<\/a> <span class="myst-ref-missing">t \(duplicate label\)<\/span> <span class="myst-ref-missing">t \(duplicate label\)<\/span>/, h1);
  // (b's equation: only {eq} reaches it)
  const eq = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "a.md": MYST_FM + "# A\n", "b.md": MYST_FM + "# B\n```{math}\n:label: t\nx\n```\n" }, "a.ipynb");
  const h2 = draw(eq);
  assert.equal((h2.match(/<a /g) ?? []).length, 1, h2);
  assert.match(h2, /class="myst-ref myst-ref-book myst-ref-via-eq" data-myst-ref="t">\(1\)<\/a>/);
});

test("#5555 review 4, 5: a table's name is its :name:, normalized; :label: isn't one", () => {
  const lab = one(`(t)=\n${TABLE(":name: s\n:label: t")}\n{numref}\`t\` {numref}\`s\`\n`).html;
  assert.doesNotMatch(lab, /Duplicate label/);
  assert.match(lab, /data-myst-ref="t">Table 1<\/a> <a href="#" class="myst-ref" data-myst-ref="s">Table 1<\/a>/);
  const sp = one(`(t)=\n${TABLE(':name: " t "')}\n{numref}\`t\`\n`);
  assert.ok(sp.idx.ambiguous.has("t"));
  assert.match(sp.html, /<span class="myst-ref-missing">t \(duplicate label\)<\/span>/);
});

test("#5555 review 6, 7: other targets, comments and a cell break between a target and its table", () => {
  // (both targets name the table: s its number, t a duplicate)
  const two = one(`(t)=\n(s)=\n${TABLE(":name: t")}\n{ref}\`t\` {numref}\`s\`\n`);
  assert.ok(two.idx.ambiguous.has("t"));
  assert.match(two.html, /<span class="myst-ref-missing">t \(duplicate label\)<\/span> <a href="#" class="myst-ref" data-myst-ref="s">Table 1<\/a>/);
  for (const gap of ["<!-- a comment -->\n", "<!--\n(u)=\n-->\n\n", "+++\n"]) assert.ok(one(`(t)=\n${gap}${TABLE(":name: t")}`).idx.ambiguous.has("t"), gap);
  // (a heading past another target: what both name)
  assert.equal(one("(t)=\n(s)=\n\n## Head\n").idx.labels.get("t")?.display, "Head");
  // (a target ending one Markdown cell names the next one's table, unless another cell comes between)
  const cells = (apart: boolean) => buildIndex([{ id: "a", text: "Text.\n\n(t)=\n" }, { id: "b", text: TABLE(":name: t") + "\n{numref}`t`\n", apart }], 0);
  const joined = cells(false);
  assert.ok(joined.ambiguous.has("t"));
  assert.match(render(joined.texts.get("b")!, { myst: hook(joined, "b") }), /<span class="myst-ref-missing">t \(duplicate label\)<\/span>/);
  // (apart: the target names what comes between (nothing: a bare label, #9232); the table's own name is the duplicate:
  // neither resolves, as in jupyter-book)
  assert.ok(cells(true).ambiguous.has("t") && !cells(true).labels.has("t"));
  assert.equal(cells(true).directives.get("b")![0].dup, "t");
  // (and still numbers the table, which takes the target's label when its own :name: is another)
  const named = buildIndex([{ id: "a", text: "(t)=\n" }, { id: "b", text: TABLE(":name: u") }], 0);
  assert.equal(named.labels.get("t")?.number, "1");
});

test("#11454: a table's own name that a target naming nothing has too: no reference links to either", () => {
  // (docutils looks no further than a comment or a paragraph for what a target names; each case read with jupyter-book)
  for (const gap of ["\n% A comment\n\n", "% A comment\n", "\n% A\n\n% B\n\n", "\nSome text.\n\n"]) for (const what of [TABLE(":name: t"), "```{figure} a.png\n:name: t\n\nCap\n```\n"]) {
    const { html, idx } = one(`(t)=\n${gap}${what}\n{ref}\`t\` {numref}\`t\` {ref}\`Mine <t>\`\n`);
    assert.ok(idx.ambiguous.has("t") && !idx.labels.has("t"), gap);
    assert.equal((html.match(/myst-ref-missing">t \(duplicate label\)</g) ?? []).length, 2, html);
    assert.match(html, /<span class="myst-ref-other">Mine<\/span>/);
    assert.doesNotMatch(html, /data-myst-ref="t"/);
  }
  // (a name of its own: the target stays, and names nothing)
  assert.equal(one(`(s)=\n\n% c\n\n${TABLE(":name: t")}`).idx.labels.get("s")?.kind, "label");
  // (the other way round, the table or figure first; and a label with a space in it)
  for (const what of [TABLE(":name: a b"), "```{figure} a.png\n:name: a b\n\nCap\n```\n"]) for (const text of [`${what}\n(a b)=\n\nText.\n`, `(a b)=\n\nText.\n\n${what}`]) {
    const { html, idx } = one(`${text}\n{numref}\`a b\` {ref}\`Mine <a b>\`\n`);
    assert.ok(idx.ambiguous.has("a b") && !idx.labels.has("a b"), text);
    assert.match(html, /<span class="myst-ref-other">Mine<\/span>/);
    assert.doesNotMatch(html, /data-myst-ref|\(a b\)=/);
  }
  assert.match(one("(a b)=\n## Head\n\n{ref}`a b`\n").html, /data-myst-ref="a b">Head<\/a>/);
  // (a heading's label, then a table with its name: the first kept, the second said, as before)
  assert.equal(one(`(t)=\n## Head\n\n${TABLE(":name: t")}`).idx.labels.get("t")?.display, "Head");
});

test("#14324: a caption with a picture: its other ** and __ stay, only the emphasis around the picture goes", () => {
  // (each read with jupyter-book, its caption as {numref}'s {name} shows it)
  const I = "![Key](p.png)";
  for (const [caption, name] of [
    [`${I} before__after`, "before__after"], [`${I} x**2`, "x**2"], [`${I} 2 ** 3 and a__b`, "2 ** 3 and a__b"], [`${I} f(**kw)`, "f(**kw)"],
    [`**${I}** cap`, "cap"], [`*${I} cap*`, "cap"], [`*cap ${I}*`, "cap"], [`${I}*cap*`, "cap"], [`[*${I}*](u) t`, "t"], [`_${I}_ snake_case`, "snake_case"],
    [`${I}**a_b**`, "a_b"], [`**a**${I}**b**`, "ab"], [`${I}**foo **bar** baz**`, "foo bar baz"], [`${I}x**2 + y**2`, "x2 + y2"], [`${I}a__b__c`, "a__b__c"],
    [`${I}f(**kw) and g(**kw)`, "f(**kw) and g(**kw)"], [`${I}x**2 ** 3`, "x**2 ** 3"], [`${I}*a_b*`, "a_b"],
    [`${I}[3*3](a.png) vs [5*5](b.png)`, "3*3 vs 5*5"], [`${I}[**A**](a.png)[**B**](b.png)`, "AB"], [`a [${I} b](u)`, "a b"],
  ]) assert.equal(inlineText(caption, true).trim(), name, caption);
  // (two pictures with a space between them are a caption, so their figure has a number; one alone, or two that touch or have a hard break between, aren't)
  const next = (caption: string) => one(`\`\`\`{figure} q.png\n:name: a\n\n${caption}\n\`\`\`\n\n\`\`\`{figure} q.png\n:name: b\n\nLast\n\`\`\`\n`, 1).idx.labels.get("b")?.number;
  for (const c of [`*${I} ${I}*`, `${I} ${I}`, `${I}\n${I}`, `${I} ${I}  \n${I}`, `${I}  \n${I} ${I}`]) assert.equal(next(c), "1.2", c);
  for (const c of [I, `*${I}*`, `${I}${I}`, `[${I}](u)`, `${I}  \n${I}`, `${I}  \n${I}  \n${I}`]) assert.equal(next(c), "1.1", c);
  // (that space is the figure's {name})
  assert.match(one(`\`\`\`{figure} q.png\n:name: pair\n\n${I} ${I}\n\`\`\`\n\n{numref}\`A{name}Z <pair>\`\n`, 1).html, /data-myst-ref="pair">A Z<\/a>/);
});

test("#14324: emphasis in a title or caption as CommonMark reads it", () => {
  // (each as the spec's own examples have it)
  for (const [s, want] of [
    ["*foo**bar***", "foobar"], ["***foo** bar*", "foo bar"], ["*foo **bar** baz*", "foo bar baz"], ["**foo*bar**", "foo*bar"], ["foo***bar***baz", "foobarbaz"], ["*(**foo**)*", "(foo)"], ["_foo_bar_baz_", "foo_bar_baz"],
    ["пристаням_стремятся_", "пристаням_стремятся_"], ["C* overview and C* use", "C* overview and C* use"], ["*nix and snake_case", "*nix and snake_case"], ["** not bold **", "** not bold **"], ["****foo****", "foo"], ["*foo__bar_*", "foo__bar_"], ["**`a*b`** c", "a*b c"], ["a*\"foo\"*", "a*\"foo\"*"], ["*$a$*b", "*$a$*b"],
    // (a link is read on its own, and an escaped character is only itself)
    ["[3*3](small.png) vs [5*5](large.png) kernels", "3*3 vs 5*5 kernels"], ["[**A**](a.png)[**B**](b.png)", "AB"], ["*[a*](u) b*", "a* b"], ["**[a](u)** [*b*](v)", "a b"], ["*a [b](u)*c", "*a b*c"], ["**a\\*b**", "a*b"], ["snake\\_case\\_name", "snake_case_name"], ["[a\\]b](u) \\[c](u)", "a]b [c](u)"], ["[`a*b`](u)*c*", "a*bc"],
  ]) assert.equal(inlineText(s), want, s);
  const t0 = Date.now();
  for (const u of ["*a ", "a* ", "_a ", "*a_ ", "**a *b", "a**b", "*", "_ *", "a*b_c** "]) inlineText(u.repeat(40000), true);
  assert.ok(Date.now() - t0 < 8000, `${Date.now() - t0} ms`);
});

test("#5555 round 2, 1: a long run of targets above a table is read once, not once per target", () => {
  const n = 12000, text = Array.from({ length: n }, (_, i) => `(a${i})=\n`).join("") + TABLE(":name: a0");
  const t0 = Date.now(), idx = buildIndex([{ id: "a", text }], 0);
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
  assert.ok(idx.ambiguous.has("a0"));
  assert.equal(idx.labels.get(`a${n - 1}`)?.number, "1");
});

test("#5555 round 2, 2: {numref} to a doubly named table doesn't reach another chapter's unnumbered heading", async () => {
  const toc = "format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: b\n";
  const copy = `(t)=\n${TABLE(":name: t")}\n{ref}\`t\` {numref}\`t\`\n`;
  const book = await bookOf({ "_toc.yml": toc, "intro.md": MYST_FM + "# I\n", "a.md": MYST_FM + "# A\n", "b.md": MYST_FM + "# B\n(t)=\n## Chapter section\n" }, "a.ipynb");
  assert.equal(elsewhere(book, "t", "numref"), null);
  assert.equal(elsewhere(book, "t", "ref")?.[1].chapter, 2);
  const html = render(copy, { myst: hook(buildIndex([{ id: "a", text: copy }], 1), "a", undefined, book) });
  assert.match(html, /myst-ref-via-ref" data-myst-ref="t">Chapter section<\/a> <span class="myst-ref-missing">t \(duplicate label\)<\/span>/, html);
});

test("#5555 round 2, 3: targets carried through a Markdown cell of nothing else", () => {
  const md = (a: string, b: string, c: string, apart = false) => buildIndex([{ id: "a", text: a }, { id: "b", text: b, apart }, { id: "c", text: c }], 0);
  const idx = md("Text.\n\n(t)=\n", "(s)=\n", TABLE(":name: t") + "\n{numref}`t` {numref}`s`\n");
  assert.ok(idx.ambiguous.has("t"));
  assert.equal(idx.labels.get("s")?.number, "1");
  assert.match(render(idx.texts.get("c")!, { myst: hook(idx, "c") }), /<span class="myst-ref-missing">t \(duplicate label\)<\/span> <a href="#" class="myst-ref" data-myst-ref="s">Table 1<\/a>/);
  // (a cell of blank lines or comments only, between: the same; another kind of cell after it: the target names nothing,
  // so another name than the table's stays its own, and the table's own is still a duplicate)
  assert.ok(md("(t)=\n", "\n<!-- x -->\n", TABLE(":name: t")).ambiguous.has("t"));
  assert.equal(md("(s)=\n", "\n", TABLE(":name: t"), true).labels.get("s")?.kind, "label");
  assert.ok(md("(t)=\n", "\n", TABLE(":name: t"), true).ambiguous.has("t"));
});

test("#5555 round 2, 4: a code cell moved between Markdown cells: the live notebook's index is built again", () => {
  const g = globalThis as any, had = g.document;
  g.document = { querySelector: () => ({}) };
  try {
    const el = () => ({ classList: { contains: () => false } }) as any;
    const md = (id: string, value: string) => ({ id, type: "markdown", el: el(), md: el(), ta: { value } as any });
    const a = md("a", "Text.\n\n(t)=\n"), b = md("b", "## Head\n\n{ref}`t`\n"), code = { id: "x", type: "code", el: el(), md: el(), ta: { value: "x = 1" } as any };
    let order = [a, code, b];
    const nb = { root: { append() {}, prepend() {}, querySelector: () => null, addEventListener() {}, contains: () => false } as any, cells: () => order, renderMd() {}, h: () => ({ setAttribute() {} }) as any };
    const ui = attach(nb);
    const draw = () => render(b.ta.value, { myst: ui.hookFor(b, false, 0) });
    assert.doesNotMatch(draw(), /data-myst-ref="t"/, "apart: the target names nothing");
    order = [a, b, code];
    assert.match(draw(), /data-myst-ref="t">Head<\/a>/, "together: the heading");
  } finally { g.document = had; }
});

test("#5555 round 3: a Markdown cell cleared: the live notebook's index is built again", () => {
  const g = globalThis as any, had = g.document;
  g.document = { querySelector: () => ({}) };
  try {
    const el = () => ({ classList: { contains: () => false } }) as any;
    const md = (id: string, value: string) => ({ id, type: "markdown", el: el(), md: el(), ta: { value } as any });
    const live = (cells: any[]) => attach({ root: { append() {}, prepend() {}, querySelector: () => null, addEventListener() {}, contains: () => false } as any, cells: () => cells, renderMd() {}, h: () => ({ setAttribute() {} }) as any });
    // (a target ending one cell, a heading in the next, another heading and the reference in the third: the middle
    // cell cleared, the target names the third's heading, as a fresh render does)
    const a = md("a", "Text.\n\n(t)=\n"), b = md("b", "Old title\n---------\n"), c = md("c", "New title\n---------\n\n{ref}`t`\n");
    const ui = live([a, b, c]);
    const draw = (x: any) => render(x.ta.value, { myst: ui.hookFor(x, false, 0) });
    assert.match(draw(c), /data-myst-ref="t">Old title<\/a>/);
    b.ta.value = "";
    ui.hookFor(b, false, 0);
    assert.match(draw(c), /data-myst-ref="t">New title<\/a>/);
    // (the first of two targets above a table cleared: t is the table's own name again, not a duplicate)
    const t = md("t", "(t)=\n"), s2 = md("s", "(s)=\n"), tab = md("tab", TABLE(":name: t") + "\n{numref}`t` {numref}`s`\n");
    const ui2 = live([t, s2, tab]);
    assert.match(render(tab.ta.value, { myst: ui2.hookFor(tab, false, 0) }), /t \(duplicate label\)/);
    t.ta.value = "";
    ui2.hookFor(t, false, 0);
    assert.match(render(tab.ta.value, { myst: ui2.hookFor(tab, false, 0) }), /data-myst-ref="t">Table 1<\/a> <a href="#" class="myst-ref" data-myst-ref="s">Table 1<\/a>/);
  } finally { g.document = had; }
  // (the notebook asks for the hook before it draws an empty cell's placeholder, so a cleared cell reaches it)
  const src = readFileSync(__dirname + "/../../web/notebook/notebook.js", "utf8"), rm = src.slice(src.indexOf("async function renderMd(cell)"));
  assert.match(rm, /^async function renderMd\(cell\) \{\n\s*closeBlocks\(cell\);\n(?:\s*\/\/.*\n)?\s*const mystHook = mystFor\(cell\);\n\s*cell\.md\.innerHTML = cell\.ta\.value\.trim\(\) \? renderMarkdown\([^\n]*myst: mystHook \}\) : /);
});

test("#5504: thousands of nested quotes render, their nesting bounded, instead of overflowing the stack", () => {
  for (const levels of [5000, 10000]) {
    const { html } = one(">".repeat(levels) + " (lab)=\n");
    assert.equal((html.match(/<blockquote>/g) ?? []).length, 64);
    const plain = render("> ".repeat(levels) + "x\n");
    assert.equal((plain.match(/<blockquote>/g) ?? []).length, 64);
    assert.match(plain, /<p>x<\/p>/);
  }
  // (64 levels or fewer are untouched, and a line just short of the bound with text after it is matched in linear time)
  assert.equal((render("> ".repeat(64) + "y\n").match(/<blockquote>/g) ?? []).length, 64);
  assert.equal((render(">".repeat(3) + " z\n").match(/<blockquote>/g) ?? []).length, 3);
});

test("#5504 (review): the bound counts Marked's quotes, so a deep quote after a list marker is bounded and literal \">\" elsewhere is kept", () => {
  const quotes = (h: string) => (h.match(/<blockquote>/g) ?? []).length;
  const gts = (h: string) => (h.match(/&gt;/g) ?? []).length;
  // (literal ">" in fenced code, in fenced code in a quote, and after U+2028 in a paragraph: all 65 kept)
  for (const s of ["~~~text\n" + ">".repeat(65) + " x\n~~~\n", "> ~~~text\n> " + ">".repeat(65) + " x\n> ~~~\n", "middle\u2028" + ">".repeat(65) + " x\n"]) {
    const h = render(s);
    assert.equal(gts(h), 65, s);
    assert.ok(quotes(h) <= 1, s);
  }
  // (quotes in a list item, or in an ordered list's indented continuation, too deep to read: bounded at 64, text kept)
  for (const s of ["- " + ">".repeat(5000) + " x\n", "1. a\n\n   " + ">".repeat(5000) + " x\n"]) {
    const h = render(s);
    assert.equal(quotes(h), 64, s);
    assert.match(h, /<p>x<\/p>/);
  }
});

test("#5504 (final review): a source Marked can read is read as it reads it; one too deep even bounded is shown escaped", () => {
  const quotes = (h: string) => (h.match(/<blockquote>/g) ?? []).length;
  const listQuote = (rows: [number, string][]) => "10. item\n\n" + rows.map(([d, t]) => "    " + "> ".repeat(d) + t + "\n").join("");
  // (65 levels: no bound, so a fence's ">>>" and a lazy "===" past level 64 stay as written)
  let h = render(listQuote([[65, "~~~text"], [65, ">>> literal"], [65, "~~~"]]));
  assert.equal(quotes(h), 65);
  assert.match(h, /<code data-lang="text">&gt;&gt;&gt; literal<\/code>/);
  h = render(listQuote([[65, "text"], [64, "==="]]));
  assert.match(h, /<p>text\n===<\/p>/);
  assert.doesNotMatch(h, /<h1>/);
  assert.equal(quotes(render("- " + ">".repeat(65) + " x\n")), 65);
  // (quotes and list items alternating 2000 deep: no stack overflow, the source shown escaped)
  h = render("> ".repeat(64) + "> - ".repeat(2000) + "x\n");
  assert.match(h, /nested too deeply/);
  assert.match(h, /<pre><code>&gt; &gt; /);
});

test("#5511: a target indented under a list item's text is read there, and the next one keeps its own anchor", () => {
  const { idx, html } = one("1.  Item\n\n    (p)=\n    ## Inside\n\n    See {ref}`p`.\n\n(q)=\n## Outside\n\nSee {ref}`q` and {ref}`p`.\n");
  assert.deepEqual([...idx.labels].map(([k, v]) => [k, v.display]), [["p", "Inside"], ["q", "Outside"]]);
  for (const [lab, h] of [["p", "Inside"], ["q", "Outside"]]) assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get(lab)!.anchor}"></span>\\n<h2>${h}</h2>`));
  assert.doesNotMatch(html, /myst-ref-missing/);
  // (in a nested item, and an indented code block in an item holds no target)
  const n = one("- a\n  - b\n\n    (r)=\n    ## R\n\n- c\n\n      (x)=\n\n(s)=\n## S\n");
  assert.deepEqual([...n.idx.labels].map(([k, v]) => [k, v.display]), [["r", "R"], ["s", "S"]]);
  assert.match(n.html, new RegExp(`data-myst-anchor="${n.idx.labels.get("s")!.anchor}"></span>\\n<h2>S</h2>`));
});

test("#5511 review: list items read as the renderer reads them (empty items, tabs, dedented targets, fences, later items)", () => {
  const out = "\n\n(q)=\n## Outside\n\nSee {ref}`p` and {ref}`q`.\n";
  // [input, p's display (none: unresolved), whether its anchor is right above Inside]: q is always Outside's, its anchor
  // on the Outside heading
  const cases: [string, string | null, boolean?][] = [
    ["-\n\n    (p)=\n    ## Code", null], // an empty item ends at the blank line: an indented code block after it
    ["1.\tItem\n\n        (p)=\n        ## Code", null], // a tab after "1." reaches column 4: 8 columns is code in it
    ["- Item\n(p)=\n## Inside", "Inside", false], // a dedented target names the heading after it (drawn, as before, at the item's end)
    ["- Item\n(p)=\n```{figure} x.png\nCap\n```\n", "Cap"], // or the figure after it
    ["- ```\nText\n(p)=\n## Inside", "Inside"], // a fence in an item ends with the item
    ["1.  First\n2.  Second\n\n    (p)=\n    ## Inside", "Inside"], // the second item of a list
    ["***\n2.  Item\n\n    (p)=\n    ## Inside", "Inside"], // a list after a rule
    ["```\nx\n```\n2.  Item\n\n    (p)=\n    ## Inside", "Inside"], // a list after a fence
    ["1.  Item\n\n\t(p)=\n\t## Inside", "Inside"], // tab-indented lines in an item
    ["1.\tItem\n\n    (p)=\n    ## Inside", "Inside"], // a tab after "1.", 4 spaces in the item
    ["1.  Item\n\n    (p)=\n    Inside\n    ------", "Inside"], // a Setext heading
    ["(p)=\nInside\n------", "Inside"],
  ];
  for (const [text, p, above = true] of cases) {
    const { idx, html } = one(text + out);
    assert.equal(idx.labels.get("p")?.display ?? null, p, text);
    assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("q")!.anchor}"></span>\\n<h2>Outside</h2>`), text);
    if (p === "Inside" && above) assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("p")!.anchor}"></span>\\n<h2>Inside</h2>`), text);
  }
  // (a lemma sample in the code block after an empty item isn't counted: the next lemma is Lemma 1)
  const { idx } = one("-\n\n    ```{prf:lemma}\n    :label: lp\n    L.\n    ```\n\n" + lemma("lq"));
  assert.deepEqual([...idx.labels].map(([k, v]) => [k, v.display]), [["lq", "Lemma 1"]]);
});

test("#5511 review 2: a list item's tabs counted as the renderer counts them; a rule isn't a Setext heading's text", () => {
  const out = "\n\n(q)=\n## Outside\n\nSee {ref}`p` and {ref}`q`.\n";
  // (" \t\t" under "1.\t Item": the renderer reads each leading tab as 4 columns, 9 in all: code in an item at 5)
  for (const [text, p] of [["1.\t Item\n\n \t\t(p)=\n \t\t## Inside", null], ["(p)=\n___\n---", "p"], ["(p)=\n__init__\n---", "init"]] as const) {
    const { idx, html } = one(text + out);
    assert.equal(idx.labels.get("p")?.display ?? null, p, text);
    assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("q")!.anchor}"></span>\\n<h2>Outside</h2>`), text);
  }
});
