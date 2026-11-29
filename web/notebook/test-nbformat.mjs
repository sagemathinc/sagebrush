// ci: web-runner order=371 runner=bun
// nbformat.js: a notebook written as Jupyter's nbformat (as agents write one, the agent sim's F1) made Sagebrush's
// (fromNbformat), the same cells as reading the same .ipynb file (ipynb.js fromFile); Sagebrush's own documents, and
// anything not a notebook, left exactly as they are; a document's mode from its kernel (kernelMode).
//   bun web/notebook/test-nbformat.mjs
import { fromNbformat, kernelMode, cellOf, cellIdFor, withCellIds } from "./nbformat.js";
import { fromFile, toIpynb } from "./ipynb.js";

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 600)); };
const J = JSON.stringify;

const nb = {
  cells: [
    { cell_type: "markdown", metadata: {}, source: ["# Title\n", "text"] },
    { cell_type: "code", id: "c-1", execution_count: 2, metadata: { sagebrush: { ms: 12 }, tags: ["x"] }, outputs: [{ output_type: "execute_result", data: { "text/plain": "4" } }], source: "2 + 2" },
    { cell_type: "raw", id: "r", metadata: {}, source: "raw text" },
    { cell_type: "code", source: 7 },
  ],
  metadata: { kernelspec: { name: "python3", language: "python" } }, nbformat: 4, nbformat_minor: 5,
};
const got = fromNbformat(nb);
check(J(got.cells.map((c) => [c.type ?? "code", c.code])) === J([["markdown", "# Title\ntext"], ["code", "2 + 2"], ["raw", "raw text"], ["code", "7"]]), "each nbformat cell made Sagebrush's: its type and its text (a list of lines joined, a number as text)", got.cells);
check(got.cells.every((c) => typeof c.code === "string" && c.cell_type === undefined && c.source === undefined && /^[a-zA-Z0-9_-]{1,64}$/.test(c.id)), "…no nbformat field left on a cell, and each with an id", got.cells);
check(got.cells[1].id === "c-1" && got.cells[1].n === 2 && got.cells[1].ms === 12 && J(got.cells[1].metadata) === J({ tags: ["x"] }) && got.cells[1].outputs[0].data["text/plain"] === "4", "…a code cell's id, count, run time, metadata and outputs kept", got.cells[1]);
check(got.nbformat === undefined && got.nbformat_minor === undefined && got.metadata.kernelspec.name === "python3", "the document: nbformat's version fields dropped, its metadata kept", got);
check(J(fromNbformat({ ...nb, nbformat_minor: 9 }).nbformat_minor) === "9", "…a minor past 5 kept, as fromFile keeps it", null);

// (the same cells as the file read: fromFile is the oracle, ids aside where the file has none)
const file = fromFile("x.ipynb", J(nb));
const noId = (cs) => cs.map(({ id: _i, ...c }) => c);
check(J(noId(got.cells.slice(0, 3))) === J(noId(file.cells.slice(0, 3))) && got.cells[1].id === file.cells[1].id, "the same cells as reading the same .ipynb file (fromFile)", { got: got.cells.slice(0, 3), file: file.cells.slice(0, 3) });

// (Sagebrush's own: the same object, untouched; a cell in each shape: only the nbformat one converted)
const own = { cells: [{ id: "a", code: "x", outputs: [] }, { id: "b", type: "markdown", code: "*y*" }], mode: "sage" };
check(fromNbformat(own) === own, "a document in Sagebrush's shape: returned as it is", null);
const mixed = fromNbformat({ cells: [{ id: "a", code: "x" }, { cell_type: "markdown", source: "m" }] });
check(J(mixed.cells[0]) === J({ id: "a", code: "x" }) && mixed.cells[1].type === "markdown" && mixed.cells[1].code === "m", "a cell in each shape: only the nbformat one converted", mixed.cells);
// (ids: one nbformat doesn't allow (a space, 65 characters) is replaced by a new one; a valid one is kept: grader's N9)
const ids = fromNbformat({ cells: [{ cell_type: "code", id: "a b", source: "1" }, { cell_type: "code", id: "x".repeat(65), source: "2" }, { cell_type: "code", id: "ok_id-1", source: "3" }] }).cells.map((c) => c.id);
check(ids[0] !== "a b" && ids[1] !== "x".repeat(65) && ids.every((i) => /^[a-zA-Z0-9_-]{1,64}$/.test(i)) && ids[2] === "ok_id-1", "an id nbformat doesn't allow (a space, 65 characters) gets a new one; a valid one is kept", ids);
// (a cell already Sagebrush's (its code text) stays exactly as given, even carrying nbformat's fields too: grader's N4)
const both = { code: "x", type: "markdown", cell_type: "markdown", source: "y" };
const mix = fromNbformat({ cells: [both, { cell_type: "code", source: "z" }] });
check(mix.cells[0] === both && mix.cells[0].code === "x" && mix.cells[1].code === "z", "a cell with its code text stays as given (code x), whatever nbformat fields it also carries; the nbformat one beside it is converted", mix.cells);
const empty = fromNbformat({ cells: [], nbformat: 4, nbformat_minor: 5, metadata: {} });
check(J(empty) === J({ cells: [], metadata: {} }), "no cells, but nbformat's fields: still nbformat's, its fields dropped", empty);
for (const v of [null, undefined, 5, "x", [], { cells: "no" }, { title: "a board", nodes: [] }]) check(fromNbformat(v) === v, `not a notebook (${J(v)}): as it is`, null);
// (a cell whose code isn't text, but with nbformat's source: nbformat's)
check(cellOf({ source: "s" }).type === "raw" && fromNbformat({ cells: [{ source: "s", code: 5 }] }).cells[0].code === "s", "a cell with source and no code text: nbformat's (raw when it names no kind)", null);

// (nbformat 3's heading cells: a level 1 to 6 (none given, 1), anything else refused before any text is made, by fromFile
// and the workspace alike: astra's NBF928-1)
const head = (level) => fromNbformat({ cells: [{ cell_type: "heading", source: "T", ...(level === undefined ? {} : { level }) }] }).cells[0];
check(head(undefined).type === "markdown" && head(undefined).code === "# T" && head(3).code === "### T" && head(6).code === "###### T", "a heading cell: Markdown, its level's #s (none given: 1)", [head(undefined), head(3)]);
const refused = (f) => { try { f(); return false; } catch (e) { return e instanceof Error && /^a heading cell's level is 1 to 6, not /.test(e.message); } };
check(head(null).code === "# T", "…a level of null (JSON's none): 1", head(null));
for (const level of [NaN, Infinity]) check(refused(() => fromNbformat({ cells: [{ cell_type: "heading", source: "T", level }] })), `a heading level of ${level} (not in JSON, but in a page's own call): refused`, null);
for (const level of [0, 7, 1e9, -1, 2.5, "3"]) {
  check(refused(() => fromNbformat({ cells: [{ cell_type: "heading", source: "T", level }] })) && refused(() => fromFile("h.ipynb", JSON.stringify({ worksheets: [{ cells: [{ cell_type: "heading", source: "T", level }] }], nbformat: 3 }))),
    `a heading level of ${String(level)}${typeof level === "string" ? " (text)" : ""}: refused, by the workspace's conversion and fromFile alike`, null);
}

// (the mode a kernel names, or none; round trip: written as .ipynb, read back as the same cells)
check(kernelMode(nb) === "python" && kernelMode({ metadata: { kernelspec: { name: "sagemath" } } }) === "sage" && kernelMode({ metadata: { language_info: { name: "octave" } } }) === "matlab" && kernelMode({ metadata: {} }) === undefined && kernelMode({ cells: [] }) === undefined && kernelMode(null) === undefined,
  "kernelMode: the mode a document's kernel names (sage, matlab, python), none when it names none", null);
const back = fromNbformat(JSON.parse(toIpynb({ ...got, mode: "python" })));
check(J(back.cells.map((c) => [c.id, c.type ?? "code", c.code])) === J(got.cells.map((c) => [c.id, c.type ?? "code", c.code])), "written as .ipynb (toIpynb) and made Sagebrush's again: the same cells", back.cells);

// ---- a stored cell without an id (cellIdFor, withCellIds): given one, the same for the same notebook and place on every
// device and load, valid for nbformat, never one the notebook already uses; cells with ids kept as they are
{
  const REF = "8a35a43a-a3b7-4a6a-87e1-b5d5507e1753";
  const idless = [{ code: "a" }, { code: "b", id: "keep-me" }, { code: "c" }, { code: "d", id: 7 }, { code: "e", id: "not valid" }];
  const once = withCellIds(REF, idless), again = withCellIds(REF, idless.map((c) => ({ ...c })));
  check(J(once) === J(again), "the same notebook's cells given the same ids each time (another load, another device)", { once, again });
  check(once.every((c) => /^[a-zA-Z0-9_-]{1,64}$/.test(c.id)) && new Set(once.map((c) => c.id)).size === once.length, "every id valid for nbformat, and all different", once);
  check(once[1].id === "keep-me" && J(once.map((c) => c.code)) === J(idless.map((c) => c.code)), "a valid id kept, and every cell's text and order kept", once);
  check(once[3].id !== 7 && once[4].id !== "not valid", "an id nbformat wouldn't take (a number, a space) replaced", once);
  check(J(idless[0]) === J({ code: "a" }), "the cells given are not changed (a new array, new cells)", idless[0]);
  const all = [{ id: "x1", code: "" }, { id: "x2", code: "" }];
  check(withCellIds(REF, all) === all && withCellIds(REF, "not cells") === "not cells", "cells that all have ids, or anything not a list, given back as they are");
  // (an id the next one would be, already taken by another cell: never given twice)
  // (two cells with one id: the second given its own, the first keeping it; what isn't a cell left as it is)
  const dup = withCellIds(REF, [{ code: "a", id: "same" }, { code: "b", id: "same" }]);
  check(dup[0].id === "same" && /^[0-9a-f]{12}$/.test(dup[1].id) && dup[1].id !== "same" && dup[1].id === withCellIds(REF, [{ code: "a", id: "same" }, { code: "b", id: "same" }])[1].id, "a repeated id: the later cell given its own (the same on every load), the first keeping it", dup);
  const odd = withCellIds(REF, [null, "ab", { code: "c" }]);
  check(odd[0] === null && odd[1] === "ab" && /^[0-9a-f]{12}$/.test(odd[2].id), "what isn't a cell (null, a string) left as it is", odd);
  const next = cellIdFor(REF, 0, new Set());
  const taken = withCellIds(REF, [{ code: "first" }, { code: "second", id: next }]);
  check(taken[1].id === next && taken[0].id !== next && /^[0-9a-f]{12}$/.test(taken[0].id), "an id another cell already has is never given: the next one is", taken);
  const otherRef = withCellIds("another-notebook", [{ code: "a" }]);
  check(otherRef[0].id !== once[0].id, "another notebook's first cell gets another id", { otherRef, once });
  const used = new Set();
  const many = Array.from({ length: 2000 }, (_, i) => cellIdFor(REF, i, used));
  check(new Set(many).size === 2000 && used.size === 2000, "2000 cells of one notebook: 2000 different ids, each taken into `used`");
}

// nbformat 3's outputs as nbformat 4's (Codex B06-p2 F2: they were copied unchanged into a 4.5 export, schema-invalid,
// and pyout/pyerr didn't show). The source: a notebook nbformat 5.10.4 writes and validates as 3; the reference:
// nbformat.convert(nb, 4)'s outputs, validated as 4. Compared as JSON with keys in any order.
{
  const canonOf = (v) => (Array.isArray(v) ? v.map(canonOf) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonOf(v[k])])) : v);
  const same = (a, b) => J(canonOf(a)) === J(canonOf(b));
  const V3 = {"nbformat": 3, "nbformat_minor": 0, "worksheets": [{"cells": [{"cell_type": "code", "language": "python", "input": "x", "prompt_number": 3, "outputs": [{"output_type": "stream", "text": "warn\n", "stream": "stderr"}, {"output_type": "pyout", "metadata": {"png": {"width": 10}}, "text": "42", "png": "iVBORw0KGgo=", "html": "<b>42</b>", "latex": "$42$", "json": "{\"a\": [1, 2]}", "prompt_number": 3}, {"output_type": "display_data", "metadata": {}, "text": "pic", "svg": "<svg/>", "javascript": "1"}, {"output_type": "pyerr", "ename": "ValueError", "evalue": "bad", "traceback": ["line 1", "line 2"]}], "collapsed": false, "metadata": {}}], "metadata": {}}], "metadata": {}};
  const REF = [{"output_type": "stream", "text": "warn\n", "name": "stderr"}, {"output_type": "execute_result", "metadata": {"image/png": {"width": 10}}, "execution_count": 3, "data": {"text/plain": "42", "text/html": "<b>42</b>", "image/png": "iVBORw0KGgo=", "text/latex": "$42$", "application/json": {"a": [1, 2]}}}, {"output_type": "display_data", "metadata": {}, "data": {"text/plain": "pic", "image/svg+xml": "<svg/>", "application/javascript": "1"}}, {"output_type": "error", "ename": "ValueError", "evalue": "bad", "traceback": ["line 1", "line 2"]}];
  const doc = fromFile("old.ipynb", J(V3));
  check(same(doc.cells[0].outputs, REF), "nbformat 3: each output as nbformat 4's, as nbformat's own upgrade makes it (stream name, pyout to execute_result with its data by MIME type and parsed JSON, display_data's data, pyerr to error)", doc.cells[0].outputs);
  const out = JSON.parse(toIpynb(doc));
  // (a stream's text exported as nbformat's list of lines, one of its two forms: joined to compare)
  const joined = (os) => os.map((o) => (o.output_type === "stream" && Array.isArray(o.text) ? { ...o, text: o.text.join("") } : o));
  check(out.nbformat === 4 && same(joined(out.cells[0].outputs), REF), "nbformat 3: …and exported as 4 with those outputs", out.cells[0].outputs);
  const viaNb = fromNbformat({ nbformat: 3, nbformat_minor: 0, metadata: {}, cells: V3.worksheets[0].cells });
  check(same(viaNb.cells[0].outputs, REF), "nbformat 3 written as cells (fromNbformat): the same outputs", viaNb.cells[0].outputs);
  // (nbformat 4's outputs untouched: display_data and execute_result already keep their data)
  const v4 = fromFile("new.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "code", id: "a", metadata: {}, source: "x", execution_count: 1, outputs: REF }] }));
  check(same(v4.cells[0].outputs, REF), "nbformat 4: the outputs exactly as written (not upgraded again)", v4.cells[0].outputs);
}

const bad = results.filter(([ok]) => !ok);
if (bad.length) { console.log(`FAIL: ${bad.length} of ${results.length}`); process.exit(1); }
console.log(`ok: nbformat.js, ${results.length} checks`);
