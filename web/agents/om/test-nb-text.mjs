// ci: web-runner order=613 runner=bun
// A notebook as an agent reads and writes it (nb-text.ts: Markdown with {code-cell} fences, never its JSON), and
// notebook_check's look at its Markdown cells (nb-check.ts: math typeset, lost or doubled escapes, commands without
// their backslash). William, Dec 20: an agent wrote a notebook's JSON and its LaTeX came out as "fracN_pp", "\n" and a
// form feed.
//   bun web/agents/om/test-nb-text.mjs
import katex from "katex";
import { notebookText, notebookFromText, cellsOfText, looksLikeJson, NotebookTextError, readOnlyBlocks, roundTrips } from "./nb-text.ts";
import { markdownProblems, markdownLines, mathSpans } from "./nb-check.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); if (!c) failures++; };

const NB = {
  cells: [
    { cell_type: "markdown", id: "m1", metadata: {}, source: ["# Elliptic curves\n", "\n", "Its rank, $r$, and $\\frac{N_p}{p}$.\n", "```python\n", "not a cell\n", "```"] },
    { cell_type: "code", id: "c1", metadata: { tags: ["setup"] }, source: ["E = EllipticCurve([0, 0, 0, -1, 1])\n", "print(E.rank())"], outputs: [{ output_type: "stream", name: "stdout", text: ["1\n"] }], execution_count: 1 },
    { cell_type: "code", id: "c2", metadata: {}, source: ["s = '''\n", "```\n", "'''"], outputs: [{ output_type: "execute_result", data: { "text/plain": ["'\\n```\\n'"] }, metadata: {}, execution_count: 2 }], execution_count: 2 },
    { cell_type: "markdown", id: "m2", metadata: {}, source: ["A second note."] },
    { cell_type: "raw", id: "r1", metadata: {}, source: ["raw text"] },
  ],
  metadata: { kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" }, language_info: { name: "sage" } },
  nbformat: 4, nbformat_minor: 5,
};
const IPYNB = JSON.stringify(NB, null, 1);
const parse = (t) => JSON.parse(t);

// ---- read: plain text, never JSON
const text = notebookText("rank.ipynb", IPYNB);
ok(typeof text === "string" && text.startsWith("<!-- sagebrush-notebook rank.ipynb:") && !looksLikeJson(text), "a notebook reads as text: its head line first, no JSON", text?.slice(0, 200));
ok(/\n```\{code-cell\} sage\nE = EllipticCurve/.test(text) && /\$\\frac\{N_p\}\{p\}\$/.test(text), "…a code cell is a {code-cell} fence in the notebook's language; the Markdown's LaTeX as it is (one backslash)", text);
ok(/\n````\{code-cell\} sage\ns = '''\n```\n'''\n````\n/.test(text), "…a code cell with a ``` line: a longer fence", text);
ok(/<!-- sagebrush-output \(read only\):\n1\n-->/.test(text), "…a code cell's output follows it, read only", text);
ok(/\n\+\+\+ id=m2\n\nA second note\./.test(text) && /```\{raw-cell\}\nraw text\n```/.test(text), "…a Markdown cell after another cell starts with +++; a raw cell is a {raw-cell} fence", text);

// ---- written back unchanged: the same notebook (ids, text, outputs, metadata)
const back = parse(notebookFromText("rank.ipynb", text, IPYNB));
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
ok(canon(back.cells) === canon(NB.cells), "the text written back unchanged: the same cells (ids, text byte for byte, outputs, metadata)", { back: back.cells, was: NB.cells });
ok(back.metadata.kernelspec.name === "sagemath", "…and the notebook's kernel", back.metadata);
ok(cellsOfText("rank.ipynb", text).length === 5, "…5 cells: the ```python fence in the Markdown is Markdown, the outputs' comment no cell");

// ---- an edit of one code cell: it keeps its id (its outputs dropped); the other keeps its outputs
const edited = text.replace("print(E.rank())", "print(E.rank(), E.conductor())");
const e = parse(notebookFromText("rank.ipynb", edited, IPYNB));
ok(e.cells[1].id === "c1" && e.cells[1].outputs.length === 0 && e.cells[1].metadata.tags?.[0] === "setup" && /conductor/.test(e.cells[1].source.join("")), "a code cell changed: its id and metadata kept, its old outputs dropped", e.cells[1]);
ok(e.cells[2].id === "c2" && e.cells[2].outputs.length === 1 && e.cells[2].execution_count === 2, "…the cell it didn't change keeps its outputs", e.cells[2]);
// ---- a cell added, one removed
const added = text.replace("+++ id=m2", "+++\n\nA new note, with $\\sim C_E$.\n\n```{code-cell} sage\nprint(2)\n```\n\n+++ id=m2")
  .replace(/\+\+\+ id=c2[\s\S]*?(?=\+\+\+ id=m2|\+\+\+\n)/, "");
const a = parse(notebookFromText("rank.ipynb", added, IPYNB));
ok(a.cells.map((c) => c.cell_type).join(",") === "markdown,code,markdown,code,markdown,raw" && a.cells[1].outputs.length === 1 && a.cells[4].id === "m2", "cells added and one removed: the others keep their ids and outputs", a.cells.map((c) => [c.cell_type, c.id, c.source.join("").slice(0, 20)]));
ok(a.cells[2].source.join("") === "A new note, with $\\sim C_E$." && JSON.stringify(a).includes('"A new note, with $\\\\sim C_E$."'), "…the new Markdown's LaTeX written as it was typed: \\sim (one backslash in the cell, the JSON's own escape in the file)", a.cells[2]);
// ---- a new notebook from text alone
const fresh = parse(notebookFromText("new.ipynb", "# Title\n\n```{code-cell} python\nx = 1\n```\n", null));
ok(fresh.cells.length === 2 && fresh.cells[1].cell_type === "code" && fresh.cells[1].source.join("") === "x = 1" && fresh.nbformat === 4, "a new notebook from text: its cells, valid nbformat 4", fresh);
ok(looksLikeJson('  {"cells": []}') && !looksLikeJson("# {not json}"), "JSON is told from the text form (a raw JSON write still works)");

// ---- notebook_check's Markdown lines: the exact broken case (LaTeX through JSON escaping)
// (the model's JSON: "\f" of \frac is a form feed, "\\n" an over-escaped newline, other backslashes lost)
const broken = JSON.parse('{"s": "Let $\\frac{N_p}{p}$ and $fracN_pp \\\\sim C_E$, $simC_E$, $logx$ and $mathrmrank$.\\\\n\\\\nDone."}').s;
const bp = markdownProblems(broken, katex);
ok(bp.some((x) => /form feed/.test(x)), "a form feed (\\f of \\frac, through JSON) is found", bp);
ok(bp.some((x) => /literal "\\n"/.test(x)), "a literal \\n (an over-escaped newline) is found", bp);
ok(bp.some((x) => /frac \(in "fracN"\)/.test(x)) && bp.some((x) => /sim \(in "simC"\)/.test(x)) && bp.some((x) => /log \(in "logx"\)/.test(x)) && bp.some((x) => /mathrm \(in "mathrmrank"\)/.test(x)), "commands without their backslash, in math: fracN_pp, simC_E, logx, mathrmrank", bp);
const good = "Let $\\frac{N_p}{p} \\sim C_E \\log x$ and $\\mathrm{rank}(E) = r$, with $\\text{the integer } n$.\n\n$$\\sum_{n \\le x} a_n \\neq 0$$\n\nPlain words: sum, log, frac, pixel.";
ok(markdownProblems(good, katex).length === 0, "good LaTeX and plain words outside math: nothing found", markdownProblems(good, katex));
const ke = markdownProblems("Bad $\\frac{1}{2$ math.", katex);
ok(ke.length === 1 && /math error in "\\\\frac\{1\}\{2"/.test(ke[0]), "a span KaTeX can't typeset: a math error, with the span", ke);
{
  const n = (t) => markdownProblems(t, katex).filter((x) => /math error/.test(x)).length;
  ok([String.raw`$$\frac{1}{2$$`, String.raw`\(\sqrt{x\)`, String.raw`| $10 | $\frac{1}{2$ |`, String.raw`$\sqrt{x$ and $y$`, "$x^{2$", "$x_{i+1$", String.raw`|x|y|`+"\n|-|-|\n"+String.raw`|$10|($\frac{1}{2$)|`].every((t) => n(t) === 1) && [String.raw`from $5 {or \alpha} to $6`, "`$\\frac{1}{2$`", String.raw`$x$ and \frac{1}{2 and $y$`, "a set {of $5 and $6", "| $5 x^{2 | $6 |"].every((t) => n(t) === 0), "a brace not closed, which the page shows as text: told, between any delimiters; not a price, code or words between formulas");
}
ok(markdownProblems("A tab:\theta lost.", katex).some((x) => /a tab before a letter/.test(x)) && markdownProblems("Code: `\\n` and \\nabla $\\nabla f$", katex).length === 0, "a tab before a letter is found; \\nabla, and code spans, are not", markdownProblems("Code: `\\n` and \\nabla $\\nabla f$", katex));
ok(mathSpans("Price \\$5 and `$x$` and\n```\n$y$\n```\n$z$").map((s) => s.tex).join(",") === "z", "math spans: an escaped dollar and code (inline, fenced) are no math");
// (a price's "$" and a formula in another item of a list, another row or cell of a table, another paragraph or heading; two prices)
for (const [md, tex] of [["- Cost: $10\n- Tax ($\\frac{a}$)", "\\frac{a}"], ["| a | b |\n|---|---|\n| $10 | x |\n| y | ($\\frac{a}$) |", "\\frac{a}"], ["| a | b |\n|---|---|\n| $10 | ($\\frac{a}$) |", "\\frac{a}"], ["1. Costs $5\n2. So\n   $\\frac{a}$", "\\frac{a}"], ["# Costs $5\nand ($\\frac{a}$)", "\\frac{a}"], ["> pays $5\n\n($\\frac{a}$)", "\\frac{a}"]]) {
  const p = markdownProblems(md, katex);
  ok(mathSpans(md).map((s) => s.tex).join("|") === tex && p.length === 1 && /math error/.test(p[0]), `a price before a formula in another block: the formula is read (${JSON.stringify(md.slice(0, 40))})`, [mathSpans(md), p]);
}
ok(mathSpans("Pay $10 or $20 today").length === 0 && mathSpans("a $x +\ny$ b").length === 1 && mathSpans("a \\(x\\), \\\\(y\\\\) and \\[z\\]").map((s) => s.tex).join("") === "xyz", "two prices are none; a formula over a line break is one; \\(…\\) with one backslash or two", mathSpans("a \\(x\\), \\\\(y\\\\) and \\[z\\]"));
const ml = markdownLines([{ index: 0, code: good }, { index: 3, code: broken }], katex);
ok(ml.bad === 1 && ml.lines[0] === "cell 1 (Markdown): ok" && /^cell 4 \(Markdown\): .*form feed/.test(ml.lines[1]), "one line a Markdown cell: ok, or what was found", ml);

// ---- a final reply that tells the person to run open(<address>): the address alone (a chip)

// ---- the round trip, unchanged: a notebook's text written back as it was read gives back every cell exactly (its kind,
//      text byte for byte, id, metadata, outputs, attachments), whatever its cells hold of the form's own structure
{
  let n = 0;
  const md = (s, extra = {}) => ({ id: "m" + ++n, cell_type: "markdown", metadata: {}, source: s, ...extra });
  const code = (s, extra = {}) => ({ id: "c" + ++n, cell_type: "code", metadata: {}, source: s, execution_count: 3, outputs: [{ output_type: "stream", name: "stdout", text: "out\n" }], ...extra });
  const raw = (s, extra = {}) => ({ id: "r" + ++n, cell_type: "raw", metadata: {}, source: s, ...extra });
  const cases = {
    crlf_marker: [code("s = \'\'\'\r\n+++ id=fake\r\n\'\'\'")],
    literal_markers: [md("+++ id=fake\n\\+++ id=again"), raw("+++ id=fake"), code("s = \'\'\'\n+++ id=fake\n\'\'\'")],
    plusplus_in_md: [md("a\n+++\nb"), code("x=1")],
    codecell_fence_in_md: [md("Example:\n\n```{code-cell} python\nprint(1)\n```\n\nend"), code("x=1")],
    out_comment_in_md: [md("<!-- sagebrush-output note\nhidden\n-->\nvisible"), code("x=1")],
    head_line_in_md: [md("<!-- sagebrush-notebook x -->\ntext"), code("y")],
    out_comment_in_code: [code("s = '''\n<!-- sagebrush-output\n-->\n'''"), code("z")],
    leading_blank_md: [md("\n\n# T\n\n"), code("\nx=1\n\n")],
    empty_cells: [md(""), code(""), md("")],
    lone_empty_md: [md("")],
    two_md: [md("one"), md("two"), code("z")],
    raw_meta: [raw("raw text", { metadata: { raw_mimetype: "text/latex" } }), code("x")],
    raw_with_fence: [raw("```{raw-cell}\n+++"), code("x")],
    first_md_frontmatter: [md("---\ntitle: x\n---\nbody"), code("q")],
    md_directive: [md("```{note}\nhi\n```"), code("q")],
    md_plus_meta: [md("+++ {\"a\": 1}\nz"), code("q")],
    md_plusplusplus_more: [md("++++\nz"), code("q")],
    md_escaped_already: [md("\\+++\n\\<!-- sagebrush-output\n```\\{code-cell} python\n```"), code("q")],
    code_with_backticks: [code("s = '''\n```\n'''"), md("t")],
    md_trailing_ws: [md("line  \n\t"), code("x")],
    code_tilde: [code("~~~\nx\n~~~"), md("t")],
    md_only_spaces: [md("   "), code("x")],
    code_crlf: [code("a=1\r\nb=2"), md("t")],
    md_crlf: [md("a\r\nb"), code("x")],
    code_meta_tags: [code("x", { metadata: { tags: ["hide"] } }), code("y", { metadata: { tags: ["t2"] } })],
    md_attachments: [md("![](attachment:a.png)", { attachments: { "a.png": { "image/png": "AAAA" } } }), code("x")],
    output_with_structure: [code("print(s)", { outputs: [{ output_type: "stream", name: "stdout", text: "```{code-cell} python\n+++\n<!-- sagebrush-output\n-->\n" }] }), code("after")],
  };
  const bad = [];
  for (const [name, cells] of Object.entries(cases)) {
    const nb = { cells, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" }, custom: { k: 1 } }, nbformat: 4, nbformat_minor: 5 };
    const ipynb = JSON.stringify(nb);
    const text = notebookText("t.ipynb", ipynb);
    let back;
    try { back = JSON.parse(notebookFromText("t.ipynb", text, ipynb)); } catch (e) { bad.push([name, e.message]); continue; }
    const norm = (c) => JSON.stringify({ t: c.cell_type, s: Array.isArray(c.source) ? c.source.join("") : c.source, o: (c.outputs ?? null) && c.outputs.map((x) => ({ ...x, text: Array.isArray(x.text) ? x.text.join("") : x.text })), n: c.execution_count ?? null, md: c.metadata ?? {}, id: c.id, at: c.attachments ?? null });
    if (cells.map(norm).join() !== back.cells.map(norm).join() || JSON.stringify(back.metadata.custom) !== '{"k":1}' || !roundTrips("t.ipynb", ipynb)) bad.push([name, text]);
  }
  ok(!bad.length, `every one of ${Object.keys(cases).length} notebooks is given back exactly through its text: cells, ids, outputs, metadata`, bad);
  // (an output comment whose closing line is removed: refused, never read on into the cells after it)
  const nb = JSON.stringify({ cells: [code("x"), md("important"), code("y")], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  const t = notebookText("t.ipynb", nb);
  let err = null;
  try { notebookFromText("t.ipynb", t.replace("out\n-->", "out"), nb); } catch (e) { err = e; }
  ok(err instanceof NotebookTextError && /no closing "-->"/.test(err.message), "an output comment left open is refused (NotebookTextError), never read on into the cells after it", err?.message);
  ok(readOnlyBlocks(t).length === 2 && readOnlyBlocks(t).every((b) => b.startsWith("<!-- sagebrush-output") && b.endsWith("-->")), "readOnlyBlocks: each output comment whole", readOnlyBlocks(t));
}

// ---- executed cells with indistinguishable or absent output summaries, and an edited attachment (#21554, 31–33)
{
  const code = (id, source, execution_count, outputs = []) => ({ id, cell_type: "code", source, execution_count, outputs, metadata: { tags: [id] } });
  const image = (data) => [{ output_type: "display_data", data: { "image/png": data }, metadata: {} }];
  const edit = (cells, change) => {
    const old = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells });
    return JSON.parse(notebookFromText("test.ipynb", change(notebookText("test.ipynb", old)), old)).cells;
  };
  const display = "display(Image(path))";
  const images = [code("red", 'path = "red.png"', 1), code("first", display, 2, image("cmVk")), code("blue", 'path = "blue.png"', 3), code("second", display, 4, image("Ymx1ZQ=="))];
  const blue = edit(images, t => t.slice(t.lastIndexOf("+++ id=", t.indexOf("blue.png"))));
  ok(blue.length === 2 && blue[1].id === "second" && blue[1].execution_count === 4 && blue[1].outputs[0]?.data["image/png"] === "Ymx1ZQ==", "31: deleting the first image preserves the second image despite identical summaries", blue);
  // Without the path assignments there is no neighboring cell to break a tie between identical summaries.
  const onlySecond = edit([images[1], images[3]], t => t.slice(t.lastIndexOf("+++ id=")));
  ok(onlySecond.length === 1 && onlySecond[0].id === "second" && onlySecond[0].outputs[0]?.data["image/png"] === "Ymx1ZQ==", "31: identical adjacent display calls retain the surviving image", onlySecond);
  const silent = [code("setup", "x = 1", 1), code("blank", "print()", 2, [{ output_type: "stream", name: "stdout", text: "\n" }])];
  silent[0].metadata.tags = ["parameters"];
  for (const heading of ["", "# Intro\n\n"]) {
    const [setup, blank] = edit(silent, t => t.replace("+++ id=setup", heading + "+++ id=setup")).slice(-2);
    ok(setup.id === "setup" && setup.execution_count === 1 && setup.metadata.tags?.[0] === "parameters" && blank.id === "blank" && blank.execution_count === 2 && [].concat(blank.outputs[0]?.text).join("") === "\n", "32: silent runs and newline outputs survive " + (heading ? "a heading inserted" : "an unchanged write"), { setup, blank });
  }
  const plot = { id: "plot", cell_type: "markdown", source: "![Plot](attachment:plot.png)", metadata: { tags: ["plot"] }, attachments: { "plot.png": { "image/png": "AAAA" } } };
  for (const before of [false, true]) {
    const caption = "![Result](attachment:plot.png)";
    const changed = edit([plot, images[1]], t => t.replace("+++ id=plot\n\n" + plot.source,
      before ? "Discussion.\n\n+++ id=plot\n\n" + caption : "+++ id=plot\n\n" + caption + "\n\n+++\n\nDiscussion."));
    const result = changed[Number(before)];
    ok(result.id === "plot" && result.attachments?.["plot.png"]?.["image/png"] === "AAAA" && result.metadata.tags?.[0] === "plot" && !changed[Number(!before)].attachments, "33: changed caption keeps the attachment with discussion inserted " + (before ? "before" : "after"), changed);
  }
}

// Attachment ownership across arbitrary permutations. Even duplicate captions move by marker.
{
  let seed = 39, trials = 0, bad = null;
  // (mulberry32: the low bits of a linear congruential generator repeat after a few draws)
  const pick = n => { let t = (seed = (seed + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
  for (let t = 0; t < 500 && !bad; t++) {
    const cells = Array.from({ length: 4 + pick(8) }, (_, i) => {
      const id = `fig${i}`, label = i < 2 ? 0 : pick(5), file = label % 2 ? "plot.png" : "image.png";
      const source = t % 2 ? `![Caption ${label}](attachment:${file})` : `<img src="attachment:${file}" alt="Caption ${label}">`;
      return { cell_type: "markdown", id, source, metadata: { tags: [id] }, attachments: { [file]: { "image/png": btoa(`${t}-${id}`) } } };
    });
    const shuffled = [...cells];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const old = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells });
    const saved = JSON.parse(notebookFromText("p.ipynb", shuffled.map(c => `+++ id=${c.id}\n\n${c.source}`).join("\n\n"), old)).cells;
    if (saved.length !== cells.length || saved.some((c, i) => {
      const owner = shuffled[i];
      return c.source.join("") !== owner.source || c.id !== owner.id || c.metadata.tags?.[0] !== owner.id ||
        JSON.stringify(c.attachments) !== JSON.stringify(owner.attachments);
    })) bad = { t, shuffled, ids: saved.map(c => c.id) };
    trials++;
  }
  ok(!bad && trials === 500, "39: 500 shuffled notebooks with duplicate captions retain source IDs, tags and exact attachment bytes in marker order", bad);
}

// Every successful operation must conserve the entire attachment map of each surviving source ID, including
// unreferenced data. Exercise deletion, moves, link removal, adjacent changes and inserted cells.
{
  let seed = 41, accepted = 0, bad = null;
  const pick = n => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  for (let t = 0; t < 700 && !bad; t++) {
    const cells = Array.from({ length: 4 + pick(8) }, (_, i) => ({
      id: `source${i}`, cell_type: "markdown", metadata: { tags: [`tag${i}`], slideshow: { slide_type: "slide" } },
      source: `Caption ${i}\n![Plot](attachment:plot.png)`,
      attachments: { "plot.png": { "image/png": btoa(`png-${t}-${i}`) }, "extra.svg": { "image/svg+xml": `<svg id="s${i}"/>` } },
    }));
    // Both shared and distinct filenames are independent of marker identity.
    const op = t < 600 ? t % 6 : 6;
    if (op === 6) cells.forEach((c, k) => {
      const name = `plot-${k}.png`;
      c.source = c.source.replace("plot.png", name);
      c.attachments[name] = c.attachments["plot.png"];
      delete c.attachments["plot.png"];
    });
    const old = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells });
    const order = [...cells], i = 1 + pick(cells.length - 2);
    if (op === 0 || op === 6) order.splice(i, 1);
    if (op === 1) [order[0], order[i]] = [order[i], order[0]];
    if (op === 2) order.unshift({ source: "# Overview" });
    const proposed = order.map(c => c.source);
    const index = order.indexOf(cells[i]);
    if (index >= 0) proposed[index] = op === 3 ? "Caption revised" : proposed[index].replace("Plot", "Updated");
    if (op === 4) proposed[index + 1] += " changed";
    const marked = proposed.map((text, k) => order[k].id ? `+++ id=${order[k].id}\n\n${text}` : text);
    const saved = JSON.parse(notebookFromText("p.ipynb", marked.join("\n\n"), old)).cells;
    accepted++;
    if (saved.length !== proposed.length || cells.some(c => {
      const k = order.indexOf(c), got = saved[k];
      if (k < 0) return saved.some(s => s.id === c.id);
      return got?.id !== c.id || got.source.join("") !== proposed[k] ||
        JSON.stringify(got.metadata) !== JSON.stringify(c.metadata) || JSON.stringify(got.attachments) !== JSON.stringify(c.attachments);
    })) bad = { t, ids: saved.map(c => c.id) };
  }
  ok(!bad && accepted === 700, "every success preserves surviving attachment bytes under the original ID (700 edits)", bad);
}

// Markers are stable even for legacy imports. They do not become metadata.
{
  const legacy = JSON.stringify({ nbformat: 4, cells: NB.cells.map(({ id, ...cell }) => cell), metadata: {} });
  const view = notebookText("legacy.ipynb", legacy);
  const saved = parse(notebookFromText("legacy.ipynb", view, legacy)).cells;
  ok(view === notebookText("legacy.ipynb", legacy) && new Set(saved.map(c => c.id)).size === saved.length &&
    saved.every((c, i) => view.includes("+++ id=" + c.id + "\n") && canon(c.metadata) === canon(NB.cells[i].metadata)),
    "legacy cells get stable, unique markers across reads and write");
}

const cleared = parse(notebookFromText("empty.ipynb", "", IPYNB));
ok(cleared.cells.length === 1 && !cleared.cells[0].source.join("") && !NB.cells.some(c => c.id === cleared.cells[0].id),
  "deleting every cell yields a fresh blank cell");

// Shuffle mixed notebooks, removing cells and editing marked survivors.
// Compare against the original objects by ID, even with equal captions and output summaries.
{
  let seed = 43;
  // (mulberry32: the low bits of a linear congruential generator repeat after a few draws)
  const pick = n => { let t = (seed = (seed + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
  let bad = null;
  for (let trial = 0; trial < 300 && !bad; trial++) {
    const cells = Array.from({ length: 6 + pick(7) }, (_, i) => {
      const id = `cell-${i}`, metadata = { tags: [id], custom: { trial } };
      const image = { "image/png": btoa(`${trial}-${i}`) };
      if (i % 4 === 3) return { id, metadata, cell_type: "raw", source: "Plot", attachments: { "image.png": image } };
      return i % 2 ? { id, metadata, cell_type: "markdown", source: "![Plot](attachment:image.png)", attachments: { "image.png": image } }
        : { id, metadata, cell_type: "code", source: "display(x)", execution_count: i + 1,
          outputs: [{ output_type: "display_data", data: image, metadata: {} }] };
    });
    const old = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells });
    const parts = notebookText("mixed.ipynb", old).trim().split(/\n\n(?=\+\+\+ id=)/).slice(1);
    const order = cells.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.splice(0, pick(3));
    const proposal = order.map(i => parts[i].replace("Plot]", "Edited]")).join("\n\n");
    const saved = parse(notebookFromText("mixed.ipynb", proposal, old)).cells;
    // nbformat supports attachments on raw and Markdown cells. If an extension
    // supplies attachments anyway, no successful conversion may lose them.
    const code = order.find(i => cells[i].cell_type === "code");
    if (code !== undefined) {
      const attachments = { "extra.png": { "image/png": btoa(`extra-${trial}`) } };
      const extended = JSON.stringify({ ...parse(old), cells: cells.map((c, i) => i === code ? { ...c, attachments } : c) });
      try {
        const converted = parse(notebookFromText("mixed.ipynb", proposal, extended));
        if (canon(converted.cells[order.indexOf(code)].attachments) !== canon(attachments)) bad = { trial, code };
      } catch (e) {
        if (!(e instanceof NotebookTextError) || !/attachment bytes/.test(e.message)) throw e;
      }
    }
    if (saved.length !== order.length || saved.some((c, i) => {
      const original = cells[order[i]];
      return canon({ ...c, source: c.source.join("") }) !== canon({ ...original, source: original.source.replace("Plot]", "Edited]") });
    })) bad = { trial, order, saved };
  }
  ok(!bad, "300 mixed permutations keep each surviving Markdown, raw and code marker's ID, metadata, execution and image bytes", bad);
}

// ---- outputs never move (#21554 r3-30): random deletes, inserts, duplicates, code changes and dropped comments over
//      code cells (from a few sources, so copies are common), each with its own output. Written back, every output is
//      on the cell it was produced by (that cell, its code as it was), or dropped: never on another cell.
{
  let seed = 30;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const POOL = ["x = 1", "print(x)", "x += 1", "y = x", "print(y)"];
  const fence = (src) => "```{code-cell} python\n" + src + "\n```\n";
  const comment = (k) => `<!-- sagebrush-output (read only):\nout-${k}\n-->\n`;
  let bad = null, trials = 0, moved = 0, kept = 0, rejected = 0;
  for (let t = 0; t < 800 && !bad; t++) {
    if (t === 400) seed = 30;
    const n = 2 + Math.floor(rnd() * 6);
    const orig = Array.from({ length: n }, (_, k) => ({ k, src: pick(POOL) }));
    const ipynb = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "md", cell_type: "markdown", metadata: {}, source: "# T" }, ...orig.map((c) => ({ id: `c${c.k}`, cell_type: "code", metadata: { tags: [`tag${c.k}`] }, source: c.src, execution_count: c.k + 1, outputs: [{ output_type: "stream", name: "stdout", text: `out-${c.k}\n` }] }))] });
    // (the text as read gives it: checked against notebookText, then edited block by block)
    let blocks = orig.map((c) => ({ src: c.src, k: c.k, same: true, comment: true }));
    const render = (bs) => notebookText("p.ipynb", ipynb).split("\n")[0] + "\n\n+++ id=md\n\n# T\n\n" + bs.map((b) => (b.k === null ? "" : `+++ id=c${b.k}\n\n`) + fence(b.src) + (b.comment && b.k !== null ? "\n" + comment(b.k) : "")).join("\n");
    if (render(blocks) !== notebookText("p.ipynb", ipynb)) { bad = { why: "the test's rendering isn't read's", got: render(blocks), want: notebookText("p.ipynb", ipynb) }; break; }
    for (let e = 1 + Math.floor(rnd() * 3); e > 0; e--) {
      const op = pick(["delete", "insert", "duplicate", "change", "uncomment"]), i = Math.floor(rnd() * blocks.length);
      if (op === "delete" && blocks.length > 1) blocks.splice(i, 1);
      else if (op === "insert") blocks.splice(Math.floor(rnd() * (blocks.length + 1)), 0, { src: pick(POOL), k: null, same: false, comment: false });
      else if (op === "duplicate" && blocks.length) blocks.splice(Math.floor(rnd() * (blocks.length + 1)), 0, { src: blocks[i].src, k: null, same: false, comment: false });
      else if (op === "change" && blocks.length) { const src = pick(POOL.filter((x) => x !== blocks[i].src)); blocks[i] = { ...blocks[i], src, same: blocks[i].k !== null && src === orig[blocks[i].k].src }; }
      else if (op === "uncomment" && blocks.length) blocks[i] = { ...blocks[i], comment: false };
    }
    // Replay the same edits with the surviving blocks in reverse order, comments still attached.
    if (t >= 400) blocks.reverse();
    trials++;
    const droppedCopy = blocks.some(b => b.k === null && orig.some(c => c.src === b.src && !blocks.some(x => x.k === c.k)));
    let cells;
    try { cells = JSON.parse(notebookFromText("p.ipynb", render(blocks), ipynb)).cells.filter((c) => c.cell_type === "code"); }
    catch (e) {
      if (!droppedCopy || !(e instanceof NotebookTextError) || !/Keep the \+\+\+ id=/.test(e.message)) throw e;
      rejected++;
      continue;
    }
    const outs = cells.map((c) => (c.outputs ?? []).map((o) => [].concat(o.text ?? []).join("")).join(""));
    const ok1 = !droppedCopy && cells.length === blocks.length && cells.every((c, i) => {
      const b = blocks[i];
      return [].concat(c.source).join("") === b.src && c.execution_count === (b.same && b.comment ? b.k + 1 : null) &&
        (b.k === null ? !orig.some(o => c.id === `c${o.k}`) : c.id === `c${b.k}` && c.metadata.tags[0] === `tag${b.k}`);
    });
    // (an output only on the block it came from, that block's code unchanged; each output at most once)
    const wrong = outs.findIndex((o, i) => o && !(blocks[i].k !== null && blocks[i].same && o === `out-${blocks[i].k}\n`));
    if (!ok1 || wrong >= 0 || new Set(outs.filter(Boolean)).size !== outs.filter(Boolean).length) bad = { t, blocks, outs, src: cells.map((c) => [].concat(c.source).join("")) };
    kept += outs.filter(Boolean).length; moved += blocks.filter((b) => b.k !== null && b.same && b.comment).length;
  }
  ok(!bad && trials === 800 && kept > 0, `outputs never move: 400 random edits and their reversals (${trials - rejected} accepted, ${rejected} refused)`, bad);
  ok(!bad && kept === moved, "…and every cell left as read gave it (its code and its output comment) keeps its output", { kept, untouched: moved });
}

console.log(failures ? `test-nb-text: ${failures} failed` : "test-nb-text: all passed");
process.exit(failures ? 1 : 0);
