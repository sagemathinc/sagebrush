import test from "node:test";
import assert from "node:assert/strict";
import { render } from "../web/markdown";
import { buildIndex, hook } from "../web/myst";
import { buildBook, parseToc, type BookCap, type Book } from "../web/myst/book";

// MyST notebooks and books against jupyter-book 1.0.4 (MyST-Parser 3.0.1, sphinx-proof 0.2.1): the silent wrong
// results of audit B1370, one test each, and the {ref} rule found beside them.

const enc = (s: string) => new TextEncoder().encode(s);
// one cell rendered as the notebook renders it
const one = (text: string, chapter = 0) => {
  const idx = buildIndex([{ id: "a", text }], chapter);
  return { idx, html: render(text, { myst: hook(idx, "a") }) };
};
let books = 0;
function cap(files: Record<string, string>, self: string): BookCap & { reads: string[] } {
  const m = new Map(Object.entries(files).map(([k, v]) => [k, enc(v)]));
  const reads: string[] = [];
  return {
    book: `/b1370-${++books}`, self, live: () => true, reads,
    has: async (x) => m.has(x),
    read: async (x) => { reads.push(x); return m.has(x) ? { bytes: m.get(x)! } : { refused: "missing" }; },
    open: async () => "opened", take: () => null,
  };
}
const bookOf = async (c: BookCap): Promise<Book> => {
  const r = await buildBook(c, new AbortController().signal);
  assert.ok(r && "book" in r, JSON.stringify(r));
  return r.book;
};
const MYST_FM = "---\njupytext:\n  text_representation:\n    extension: .md\n    format_name: myst\nkernelspec:\n  language: python\n  name: python3\n---\n";
const fence = (name: string, lab: string, ind = "") => [`\`\`\`{${name}}`, `:label: ${lab}`, "B.", "```"].map((l) => ind + l).join("\n") + "\n";
const lemma = (lab: string, ind = "") => fence("prf:lemma", lab, ind);
const boxes = (html: string) => [...html.matchAll(/<p class="myst-title">([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").replace(/ \(.*$/, "").trim());
const refs = (html: string) => [...html.matchAll(/class="myst-ref(?:-other)?"[^>]*>([^<]*)</g)].map((m) => m[1]);

test("B1370 #1: a document listed twice is refused, as jupyter-book refuses it; 'a' and 'a.md' are two", () => {
  for (const [toc, why] of [
    ["format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: a\n", "a document listed twice (a)"],
    ["format: jb-book\nroot: a\nchapters:\n- file: a\n", "a document listed twice (a)"],
    ["format: jb-book\nroot: intro\nparts:\n- caption: P\n  chapters:\n  - file: a\n- caption: Q\n  chapters:\n  - file: a\n", "a document listed twice (a)"],
  ]) assert.deepEqual(parseToc(toc), { refused: why }, toc);
  for (const toc of ["format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: a.md\n", "format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: A\n", "format: jb-book\nroot: intro\nchapters:\n- file: a\n- file: a.ipynb\n"])
    assert.ok("toc" in parseToc(toc), toc);
});

test("B1370 #2: a notebook the TOC names as itself (a.ipynb) is the open chapter, with its number; never read", async () => {
  const c = cap({ "_toc.yml": "format: jb-book\nroot: intro\nparts:\n- caption: P\n  numbered: true\n  chapters:\n  - file: a.ipynb\n  - file: b\n", "intro.md": "# I\n", "b.md": MYST_FM + "# B\n" }, "a.ipynb");
  const book = await bookOf(c);
  assert.equal(book.own, 1);
  assert.deepEqual([book.chapters[1].number, book.chapters[1].present, book.chapters[1].file], [1, true, null]);
  assert.deepEqual(book.chapters[2].number, 2);
  assert.deepEqual(c.reads, ["_toc.yml", "intro.md", "b.md"]);
  // (another notebook than the one listed: not that chapter)
  const other = await bookOf(cap({ "_toc.yml": "format: jb-book\nroot: intro\nparts:\n- caption: P\n  numbered: true\n  chapters:\n  - file: a.ipynb\n", "intro.md": "# I\n" }, "z.ipynb"));
  assert.equal(other.own, -1);
});

test("B1370 #3: directives in list items are numbered and reached, as the renderer draws them", () => {
  const text = `- ${lemma("in-list").trimEnd().split("\n").join("\n  ")}\n\n1. Item\n\n${fence("prf:theorem", "in-ol", "   ")}\n${lemma("after")}\n{prf:ref}\`in-list\` {prf:ref}\`in-ol\` {prf:ref}\`after\`\n`;
  const { idx, html } = one(text, 1);
  assert.deepEqual(["in-list", "in-ol", "after"].map((l) => idx.labels.get(l)?.display), ["Lemma 1.1", "Theorem 1.1", "Lemma 1.2"]);
  assert.deepEqual(boxes(html), ["Lemma 1.1", "Theorem 1.1", "Lemma 1.2"]);
  assert.deepEqual(refs(html), ["Lemma 1.1", "Theorem 1.1", "Lemma 1.2"]);
  // (each box carries its own label's anchor)
  const anchors = [...html.matchAll(/aria-label="[^"]*" data-myst-anchor="(\d+)"/g)].map((m) => +m[1]);
  assert.deepEqual(anchors, ["in-list", "in-ol", "after"].map((l) => idx.labels.get(l)!.anchor));
});

test("B1370 #3, neighbours: nesting, tabs, lazy lines, an indented code block and an under-indented fence", () => {
  const cases: [string, string[]][] = [
    // nested list
    [`- outer\n\n  - inner\n\n${lemma("a", "    ")}`, ["Lemma 1"]],
    // a tab after the marker: content at column 4
    [`-\tx\n\n\t${lemma("a").trimEnd().split("\n").join("\n\t")}\n`, ["Lemma 1"]],
    // five spaces after the marker: indented code, then a lemma after the list
    [`-     \`\`\`{prf:lemma}\n      :label: a\n      B.\n      \`\`\`\n\n${lemma("b")}`, ["Lemma 1"]],
    // a lazy line, then a lemma at the margin
    [`- para\nlazy line\n${lemma("a")}`, ["Lemma 1"]],
    // a list inside a quote, a quote inside a list
    [`> - x\n>\n${lemma("a", "  ").trimEnd().split("\n").map((l) => "> " + l).join("\n")}\n\n- x\n\n${lemma("b").trimEnd().split("\n").map((l) => "  > " + l).join("\n")}\n`, ["Lemma 1", "Lemma 2"]],
    // a thematic break is no list
    [`- - -\n\n${lemma("a")}`, ["Lemma 1"]],
  ];
  for (const [t, want] of cases) assert.deepEqual(boxes(one(t).html), want, t);
  // (the five-space case: the code block's text kept, no box drawn for it)
  assert.match(one(cases[2][0]).html, /<li><pre class="code"><code>```\{prf:lemma\}/);
});

test("B1370 #4: a processing instruction, a declaration and a CDATA block are raw HTML: nothing in them counts", () => {
  for (const [open, close] of [["<?php", "?>"], ["<!DOCTYPE", ">"], ["<![CDATA[", "]]>"]]) {
    const text = `${open}\n${lemma("fake")}${close}\n\n${lemma("real")}\n{prf:ref}\`real\`\n`;
    const { idx, html } = one(text, 2);
    assert.equal(idx.labels.has("fake"), false, open);
    assert.equal(idx.labels.get("real")?.display, "Lemma 2.1", open);
    assert.deepEqual(refs(html), ["Lemma 2.1"], open);
    assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("real")!.anchor}"`), open);
  }
  // (one closing on its own first line ends there)
  assert.equal(one(`<?x y ?>\n\n${lemma("a")}`).idx.labels.get("a")?.display, "Lemma 1");
});

test("B1370 #5: a target before a setext heading names the heading's text", () => {
  const { html } = one("(sec)=\nSection title\n-------------\n\n(two)=\nTwo line\ntitle\n=====\n\n(lst)=\n- item\n---\n\n{ref}`sec` {ref}`two` {ref}`lst`\n");
  assert.deepEqual(refs(html), ["Section title", "Two line title", "lst"]);
});

test("B1370 #6: directive and role names in any case, as docutils reads them", () => {
  const { idx, html } = one("```{Note}\nNoted.\n```\n\n```{PRF:Lemma}\n:label: up\nZ\n```\n\n{Math}`x+1` {PRF:REF}`up`\n", 4);
  assert.match(html, /<aside class="myst-box myst-info"[^>]*><p class="myst-title"><b class="myst-kind">Note<\/b><\/p><p>Noted\.<\/p>/);
  assert.equal(idx.labels.get("up")?.display, "Lemma 4.1");
  assert.match(html, /<span class="math" data-tex="x\+1">x\+1<\/span>/);
  assert.deepEqual(refs(html), ["Lemma 4.1"]);
});

test("B1370: {ref} reaches only what Sphinx can title; with a title, any standard label but a box's or an equation's", () => {
  const text = "```{prf:lemma}\n:label: lem\nZ\n```\n\n```{math}\n:label: eqa\nx=1\n```\n\n:::{note}\n:name: nt\nN.\n:::\n\n```{figure} x.png\n:name: fig\nCap fig.\n```\n\n```{figure} y.png\n:name: fignocap\n```\n\n(bare)=\nPara.\n\n" +
    "{ref}`lem` {ref}`eqa` {ref}`nt` {ref}`fig` {ref}`fignocap` {ref}`bare` {ref}`L <lem>` {ref}`E <eqa>` {ref}`N <nt>` {ref}`F <fignocap>` {ref}`B <bare>`\n";
  const html = one(text).html, tail = html.slice(html.lastIndexOf("<p>"));
  // (Jupyter Book 1.0.4: a link for fig, and for each titled reference to a standard label; else the text alone)
  const got = [...tail.matchAll(/<(a|span) [^>]*class="(myst-ref|myst-ref-other)"[^>]*>([^<]*)</g)].map((m) => `${m[2] === "myst-ref" ? "link" : "text"}:${m[3]}`);
  assert.deepEqual(got, ["text:lem", "text:eqa", "text:nt", "link:Cap fig.", "text:fignocap", "text:bare", "text:L", "text:E", "link:N", "link:F", "link:B"]);
});

test("B1370 review: list items at the chapter bound stay within the time of quotes", () => {
  const MB = 2 * 1024 * 1024;
  for (const text of [
    "- x\n".repeat(MB / 4),
    "- ".repeat(MB / 2 - 2) + "x\n",
    Array.from({ length: 70 }, (_, k) => "  ".repeat(k) + "- x\n").join("") + ("  ".repeat(70) + "```{note}\n" + "  ".repeat(70) + "y\n" + "  ".repeat(70) + "```\n").repeat(Math.floor(MB / 450)),
  ]) {
    const t = Date.now();
    buildIndex([{ id: "a", text }], 1);
    assert.ok(Date.now() - t < 20000, `${Date.now() - t} ms`);
  }
});

// ---------------------------------------------------------------- round 1 of the review, against Jupyter Book 1.0.4

test("B1370 final #1: the open notebook is the chapter of the .md whose copy it may be, as on master; else the notebook named as itself", async () => {
  // (a.md listed and present: the open a (2).ipynb, its converted copy, is a.md's chapter 1, though the TOC lists that
  // name too (it can't tell a copy from a notebook of the same name: #9905))
  const toc = "format: jb-book\nroot: intro\nparts:\n- caption: P\n  numbered: true\n  chapters:\n  - file: a.md\n  - file: a (2).ipynb\n  - file: b.md\n";
  const book = await bookOf(cap({ "_toc.yml": toc, "intro.md": "# I\n", "a.md": MYST_FM + "# A\n", "b.md": MYST_FM + "# B\n" }, "a (2).ipynb"));
  assert.equal(book.own, 1);
  assert.deepEqual(book.chapters.slice(1).map((c) => [c.entry, c.number]), [["a.md", 1], ["a (2).ipynb", 2], ["b.md", 3]]);
  // (no .md of its stem: the notebook named as itself is its chapter, present)
  const nb = await bookOf(cap({ "_toc.yml": "format: jb-book\nroot: intro\nparts:\n- caption: P\n  numbered: true\n  chapters:\n  - file: n.ipynb\n", "intro.md": "# I\n" }, "n.ipynb"));
  assert.deepEqual([nb.own, nb.chapters[1].present], [1, true]);
});

test("B1370 r1 #4: a marker alone, then a blank line, is an empty item: the indented sample after it is code", () => {
  for (const ind of ["    ", "\t"]) {
    const { idx, html } = one(`-\n\n${lemma("x", ind)}\n${lemma("l")}\n{prf:ref}\`l\`\n`, 48);
    assert.equal(idx.labels.has("x"), false, JSON.stringify(ind));
    assert.deepEqual([boxes(html), refs(html)], [["Lemma 48.1"], ["Lemma 48.1"]], JSON.stringify(ind));
    assert.match(html, new RegExp(`data-myst-anchor="${idx.labels.get("l")!.anchor}"`));
  }
});

test("B1370 r1 #5: '2.' inside a paragraph is its text, not a list: no target there", () => {
  const { idx, html } = one("Paragraph\n2. (fake)=\n   continuation\n\n(real)=\n## Real\n\n{ref}`Read <fake>` {ref}`real`\n");
  assert.equal(idx.labels.has("fake"), false);
  assert.deepEqual(refs(html), ["Read", "Real"]);
  assert.match(html, /<span class="myst-ref-other">Read<\/span> <a href="#" class="myst-ref" data-myst-ref="real">Real<\/a>/);
});

test("B1370 r1 #6: a processing instruction right after a paragraph is the paragraph's, as the renderer draws it: links still reach their boxes", () => {
  const { idx, html } = one(`Paragraph\n<?literal\n${lemma("x")}?>\n\n${lemma("l")}\n{prf:ref}\`l\`\n`, 25);
  assert.deepEqual(boxes(html), ["Lemma 25.1", "Lemma 25.2"]);
  assert.deepEqual(refs(html), ["Lemma 25.2"]);
  assert.match(html, new RegExp(`aria-label="Lemma 25.2" data-myst-anchor="${idx.labels.get("l")!.anchor}"`));
});

test("B1370 r1 #8: a run of targets all name the heading after them", () => {
  assert.deepEqual(refs(one("(first)=\n(second)=\n## Heading\n\n{ref}`first` {ref}`second`\n").html), ["Heading", "Heading"]);
  // (and the table after them, each numbered as it)
  const { idx } = one("(t1)=\n(t2)=\n```{table} Cap U\n| a |\n|---|\n| 1 |\n```\n");
  assert.deepEqual(["t1", "t2"].map((l) => idx.labels.get(l)?.display), ["Cap U", "Cap U"]);
});

test("B1370 r1 #9, #10: setext titles as written, continued by what doesn't interrupt a paragraph; a pipe table isn't one", () => {
  for (const [title, want] of [["(Overview)", "(Overview)"], ["#1 Topic", "#1 Topic"], ["Topics #", "Topics #"], ["Title\n2. Next steps", "Title 2. Next steps"], ["Title\n    indented", "Title indented"]])
    assert.deepEqual(refs(one(`(sec)=\n${title}\n---\n\n{ref}\`sec\`\n`).html), [want], title);
  assert.match(one("(sec)=\nA | B\n--- | ---\n---\n\n{ref}`sec`\n").html, /<span class="myst-ref-other">sec<\/span>/);
});

test("B1370 r1 #11: a target above {TaBle} or {Figure} takes its caption, in any case", () => {
  assert.deepEqual(refs(one("(tab)=\n```{TaBle} Cap T\n| a |\n|---|\n| 1 |\n```\n\n{ref}`tab`\n").html), ["Cap T"]);
  assert.deepEqual(refs(one("(pic)=\n```{Figure} x.png\nCap F.\n```\n\n{ref}`pic`\n").html), ["Cap F."]);
});

test("B1370 final #2-#4: blank lines after a target, a thematic break before a block, a setext title over an uneven delimiter row", () => {
  assert.deepEqual(refs(one("(sec)=\n" + "\n".repeat(65) + "## Heading\n\n{ref}`sec`\n").html), ["Heading"]);
  const { idx, html } = one(`***\n<?literal\n${lemma("ex")}?>\n\n${lemma("real")}\n{prf:ref}\`real\`\n`, 6);
  assert.deepEqual([boxes(html), refs(html), idx.labels.has("ex")], [["Lemma 6.1"], ["Lemma 6.1"], false]);
  assert.deepEqual(refs(one("***\n2. (sec)=\n   ## Inside\n\n(real)=\n## Outside\n\n{ref}`sec` {ref}`real`\n").html), ["Inside", "Outside"]);
  assert.deepEqual(refs(one("    code line\n2. (sec)=\n   ## In\n\n{ref}`sec`\n").html), ["In"]);
  assert.deepEqual(refs(one("(sec)=\nA | B\n--- | --- | ---\n=======\n\n{ref}`sec`\n").html), ["A | B --- | --- | ---"]);
  assert.match(one("(sec)=\nA | B\n--- | ---\n=======\n\n{ref}`sec`\n").html, /<span class="myst-ref-other">sec<\/span>/);
});

test("B1370 train #5, #6: a setext title may open with inline HTML; an underline outside a list item isn't the item's", () => {
  assert.deepEqual(refs(one("(sec)=\n<em>Title</em>\n---\n\n{ref}`sec`\n").html), ["Title"]);
  assert.deepEqual(refs(one("(sec)=\n<span>x</span> y\n===\n\n{ref}`sec`\n").html), ["x y"]);
  assert.match(one("(sec)=\n<div>\nTitle\n---\n\n{ref}`sec`\n").html, /<span class="myst-ref-other">sec<\/span>/);
  for (const under of ["---", "***", "==="])
    assert.match(one(`- (sec)=\n  Some text\n${under}\n\n{ref}\`sec\`\n`).html, /<span class="myst-ref-other">sec<\/span>/, under);
  assert.deepEqual(refs(one("- (sec)=\n  Some text\n  ---\n\n{ref}`sec`\n").html), ["Some text"]);
});

const plain = (html: string) => refs(html).map((r) => r.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
test("B1370 train: inline tags leave math and code spans alone in titles", () => {
  assert.deepEqual(plain(one("(m)=\n## Why $x<y \\implies -x>-y$\n\n{ref}`m`\n").html), ["Why $x<y \\implies -x>-y$"]);
  assert.deepEqual(plain(one("(m)=\n## Type `List<T>` and $$a<b>c$$\n\n{ref}`m`\n").html), ["Type List<T> and $$a<b>c$$"]);
  assert.deepEqual(plain(one("(m)=\nWhy $a<b>c$ and <em>this</em>\n---\n\n{ref}`m`\n").html), ["Why $a<b>c$ and this"]);
  assert.deepEqual(plain(one("(m)=\n## Use ``List<T>`` or `a`, <span title=\"x > y\">example</span>\n\n{ref}`m`\n").html), ["Use List<T> or a, example"]);
  assert.deepEqual(plain(one("(m)=\n## Costs $5, or $10 <b>now</b>\n\n{ref}`m`\n").html), ["Costs $5, or $10 now"]);
});
