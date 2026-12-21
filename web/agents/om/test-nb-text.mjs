// ci: web-runner order=613 runner=bun
// A notebook as an agent reads and writes it (nb-text.ts: Markdown with {code-cell} fences, never its JSON), and
// notebook_check's look at its Markdown cells (nb-check.ts: math typeset, lost or doubled escapes, commands without
// their backslash). William, Dec 20: an agent wrote a notebook's JSON and its LaTeX came out as "fracN_pp", "\n" and a
// form feed.
//   bun web/agents/om/test-nb-text.mjs
import katex from "katex";
import { notebookText, notebookFromText, cellsOfText, looksLikeJson } from "./nb-text.ts";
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
ok(/\n\+\+\+\n\nA second note\./.test(text) && /```\{raw-cell\}\nraw text\n```/.test(text), "…a Markdown cell after another cell starts with +++; a raw cell is a {raw-cell} fence", text);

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
const added = text.replace("+++\n\nA second note.", "+++\n\nA new note, with $\\sim C_E$.\n\n```{code-cell} sage\nprint(2)\n```\n\n+++\n\nA second note.").replace(/````\{code-cell\} sage\ns = '''\n```\n'''\n````\n/, "");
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
ok(markdownProblems("A tab:\theta lost.", katex).some((x) => /a tab before a letter/.test(x)) && markdownProblems("Code: `\\n` and \\nabla $\\nabla f$", katex).length === 0, "a tab before a letter is found; \\nabla, and code spans, are not", markdownProblems("Code: `\\n` and \\nabla $\\nabla f$", katex));
ok(mathSpans("Price \\$5 and `$x$` and\n```\n$y$\n```\n$z$").map((s) => s.tex).join(",") === "z", "math spans: an escaped dollar and code (inline, fenced) are no math");
const ml = markdownLines([{ index: 0, code: good }, { index: 3, code: broken }], katex);
ok(ml.bad === 1 && ml.lines[0] === "cell 1 (Markdown): ok" && /^cell 4 \(Markdown\): .*form feed/.test(ml.lines[1]), "one line a Markdown cell: ok, or what was found", ml);

// ---- a final reply that tells the person to run open(<address>): the address alone (a chip)

console.log(failures ? `test-nb-text: ${failures} failed` : "test-nb-text: all passed");
process.exit(failures ? 1 : 0);
