// ci: web-runner order=371 runner=bun
// nbformat.js: a notebook written as Jupyter's nbformat (as agents write one, the agent sim's F1) made Sagebrush's
// (fromNbformat), the same cells as reading the same .ipynb file (ipynb.js fromFile); Sagebrush's own documents, and
// anything not a notebook, left exactly as they are; a document's mode from its kernel (kernelMode).
//   bun web/notebook/test-nbformat.mjs
import { fromNbformat, kernelMode, cellOf, cellIdFor, withCellIds, upgradeV3Output } from "./nbformat.js";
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
// (ids: one nbformat doesn't allow (a space, 65 characters) is replaced by a new one; a valid one is kept: the test review's N9)
const ids = fromNbformat({ cells: [{ cell_type: "code", id: "a b", source: "1" }, { cell_type: "code", id: "x".repeat(65), source: "2" }, { cell_type: "code", id: "ok_id-1", source: "3" }] }).cells.map((c) => c.id);
check(ids[0] !== "a b" && ids[1] !== "x".repeat(65) && ids.every((i) => /^[a-zA-Z0-9_-]{1,64}$/.test(i)) && ids[2] === "ok_id-1", "an id nbformat doesn't allow (a space, 65 characters) gets a new one; a valid one is kept", ids);
// (a cell already Sagebrush's (its code text) stays exactly as given, even carrying nbformat's fields too: the test review's N4)
const both = { code: "x", type: "markdown", cell_type: "markdown", source: "y" };
const mix = fromNbformat({ cells: [both, { cell_type: "code", source: "z" }] });
check(mix.cells[0] === both && mix.cells[0].code === "x" && mix.cells[1].code === "z", "a cell with its code text stays as given (code x), whatever nbformat fields it also carries; the nbformat one beside it is converted", mix.cells);
const empty = fromNbformat({ cells: [], nbformat: 4, nbformat_minor: 5, metadata: {} });
check(J(empty) === J({ cells: [], metadata: {} }), "no cells, but nbformat's fields: still nbformat's, its fields dropped", empty);
for (const v of [null, undefined, 5, "x", [], { cells: "no" }, { title: "a board", nodes: [] }]) check(fromNbformat(v) === v, `not a notebook (${J(v)}): as it is`, null);
// (a cell whose code isn't text, but with nbformat's source: nbformat's)
check(cellOf({ source: "s" }).type === "raw" && fromNbformat({ cells: [{ source: "s", code: 5 }] }).cells[0].code === "s", "a cell with source and no code text: nbformat's (raw when it names no kind)", null);

// (nbformat 3's heading cells: a level 1 to 6 (none given, 1), anything else refused before any text is made, by fromFile
// and the workspace alike: the correctness review's NBF928-1)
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
// nbformat.convert(nb, 4)'s outputs, validated as 4, but for application/json: 5.10.4 returns the v3 JSON text unparsed
// (its upgrade_output parses it into a copy it doesn't return); Sagebrush keeps the parsed value, on purpose (v3Json).
// Compared as JSON with keys in any order.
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

// nbformat 3 outputs nbformat's way in the corners (Codex review of the above: HOLD H1, H2). Each reference is nbformat
// 5.10.4's upgrade_output of the same output (application/json parsed, as above), the inputs a valid v3 notebook's unless
// said.
{
  const canonOf = (v) => (Array.isArray(v) ? v.map(canonOf) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonOf(v[k])])) : v);
  const same = (a, b) => J(canonOf(a)) === J(canonOf(b));
  const nb3 = (outputs) => J({ nbformat: 3, nbformat_minor: 0, metadata: {}, worksheets: [{ metadata: {}, cells: [{ cell_type: "code", language: "python", input: "1", prompt_number: 1, collapsed: false, metadata: {}, outputs }] }] });
  const outOf = (o) => fromFile("old.ipynb", nb3([o])).cells[0].outputs[0];
  for (const t of ["pyout", "display_data"]) {
    const n = t === "pyout" ? { prompt_number: 1 } : {}, top = (data, md = {}) => (t === "pyout" ? { output_type: "execute_result", metadata: md, execution_count: 1, data } : { output_type: "display_data", metadata: md, data });
    // (H1: a short key and its MIME type both given: the short one's value, in either order, as to_mime_key's pass after)
    for (const o of [{ output_type: t, ...n, metadata: { png: { width: 1 }, "image/png": { width: 2 } }, text: "SHORT", "text/plain": "FULL" }, { output_type: t, ...n, metadata: { "image/png": { width: 2 }, png: { width: 1 } }, "text/plain": "FULL", text: "SHORT" }])
      check(same(outOf(o), top({ "text/plain": "SHORT" }, { "image/png": { width: 1 } })), `nbformat 3 ${t}: given text and text/plain (and png and image/png in its metadata), the short key's value, in either order`, [Object.keys(o), outOf(o)]);
    // (H2: JSON that isn't refused, as nbformat's json.loads raises; JSON with NaN, as Python writes it, kept as its text)
    for (const json of ["{broken", "", "[1,]"]) {
      let msg = "";
      try { fromFile("old.ipynb", nb3([{ output_type: t, ...n, metadata: {}, json }])); } catch (e) { msg = e.message; }
      check(/^an nbformat 3 output's json is not JSON: /.test(msg), `nbformat 3 ${t}: json ${J(json)} refused, as nbformat refuses it`, msg);
    }
    check(same(outOf({ output_type: t, ...n, metadata: {}, json: '{"x": NaN, "y": [-Infinity, "NaN"]}' }), top({ "application/json": '{"x": NaN, "y": [-Infinity, "NaN"]}' })), `nbformat 3 ${t}: json with NaN and -Infinity (Python's json) kept as its text`);
    for (const json of ["1e400", "-1e400", '{"v": 1e400}', '[1, [-1e400]]'])
      check(same(outOf({ output_type: t, ...n, metadata: {}, json }), top({ "application/json": json })), `nbformat 3 ${t}: json ${json} (past a double's range) kept as its text, not written as null`, outOf({ output_type: t, ...n, metadata: {}, json }));
    check(same(outOf({ output_type: t, ...n, metadata: {}, json: '"word"' }), top({ "application/json": "word" })), `nbformat 3 ${t}: json of a string, the string`);
    // (an unknown key into data, as nbformat moves every key but output_type, execution_count and metadata)
    check(same(outOf({ output_type: t, ...n, metadata: {}, text: "x", custom: "KEEP" }), top({ "text/plain": "x", custom: "KEEP" })), `nbformat 3 ${t}: an unknown key kept, in data`);
  }
  // (not valid v3, but nbformat's answer: prompt_number is pyout's; execution_count is never data, pyout's its prompt_number)
  check(same(upgradeV3Output({ output_type: "display_data", metadata: {}, text: "x", prompt_number: 17, execution_count: 9 }), { output_type: "display_data", metadata: {}, execution_count: 9, data: { "text/plain": "x", prompt_number: 17 } }), "nbformat 3 display_data: its prompt_number in data, an execution_count kept outside it");
  check(same(upgradeV3Output({ output_type: "pyout", metadata: {}, text: "x", prompt_number: 3, execution_count: 9 }), { output_type: "execute_result", metadata: {}, execution_count: 3, data: { "text/plain": "x" } }), "nbformat 3 pyout: the execution_count its prompt_number");
  let msg = "";
  try { upgradeV3Output({ output_type: "pyout", metadata: {}, json: { x: 1 } }); } catch (e) { msg = e.message; }
  check(msg === "an nbformat 3 output's json is JSON text, not object", "nbformat 3: json that isn't text refused, as nbformat refuses it", msg);
  check(same(upgradeV3Output({ output_type: "display_data", metadata: {}, png: new TextEncoder().encode("AQID") }), { output_type: "display_data", metadata: {}, data: { "image/png": "AQID" } }), "nbformat 3: a PNG as bytes (v2's) as its text");
  // (a stream's name its stream's, as nbformat pops it; no stream, stdout)
  check(same(upgradeV3Output({ output_type: "stream", text: "x", name: "stdout", stream: "stderr" }), { output_type: "stream", text: "x", name: "stderr" }) && same(upgradeV3Output({ output_type: "stream", text: "x" }), { output_type: "stream", text: "x", name: "stdout" }), "nbformat 3 stream: its name its stream's (none, stdout)");
}

// Older notebooks' cells, and a notebook's language, as nbformat keeps them (#2891): each reference is nbformat 5.10.4's
// nbformat.reads(text, as_version=4) of the same file, its cells' cell_type, source and metadata.
{
  const read = (d) => JSON.parse(toIpynb(fromFile("old.ipynb", J(d))));
  const cells = (d) => read(d).cells.map((c) => [c.cell_type, c.source.join(""), c.metadata]);
  const v3 = (c) => ({ nbformat: 3, nbformat_minor: 0, metadata: {}, worksheets: [{ metadata: {}, cells: [c] }] });
  const heading = (source, level = 1) => cells(v3({ cell_type: "heading", metadata: {}, source, level }));
  // (a heading on one line: Python's splitlines, joined by spaces)
  for (const [source, level, want] of [["a\nb", 1, "# a b"], [["a\n", "b"], 2, "## a b"], ["a\r\nb\n", 1, "# a b"], ["a\n\nb", 1, "# a  b"], ["", 1, "# "], ["a\u2028b\u000bc", 1, "# a b c"], ["  a\n  b", 1, "#   a   b"]])
    check(J(heading(source, level)) === J([["markdown", want, {}]]), `nbformat 3 heading ${J(source)}: ${J(want)}, as nbformat joins its lines`, heading(source, level));
  const code = (more) => cells(v3({ cell_type: "code", language: "python", metadata: {}, input: "1", outputs: [], ...more }))[0];
  check(J([code({ collapsed: true }), code({ collapsed: false }), code({ collapsed: true, metadata: { collapsed: false } }), code({})]) === J([["code", "1", { collapsed: true }], ["code", "1", { collapsed: false }], ["code", "1", { collapsed: true }], ["code", "1", {}]]), "nbformat 3 code cell: `collapsed` kept, in its metadata, over one already there", code({ collapsed: true }));
  // (a text split into lines: nbformat 2's have no line ends, 3's have them, or don't, as its first line says)
  const split = (v, cell) => read({ nbformat: v, metadata: {}, worksheets: [{ metadata: {}, cells: [cell] }] }).cells[0];
  const src = (v, lines) => split(v, { cell_type: "code", language: "python", metadata: {}, input: lines, outputs: [] }).source.join("");
  for (const [v, lines, want] of [[2, ["x = 1", "if x:", "    y = 2"], "x = 1\nif x:\n    y = 2"], [2, ["x = 1\n", "y"], "x = 1\n\ny"], [3, ["x = 1", "y"], "x = 1\ny"], [3, ["x = 1\n", "y"], "x = 1\ny"], [3, ["x = 1\n", "\n", "y"], "x = 1\n\ny"], [2, [], ""], [3, [], ""]])
    check(src(v, lines) === want, `nbformat ${v} source ${J(lines)}: ${J(want)}, as nbformat joins it`, src(v, lines));
  check(split(2, { cell_type: "markdown", source: ["a", "", "b"] }).source.join("") === "a\n\nb", "nbformat 2: a Markdown cell's lines the same");
  for (const v of [2, 3]) {
    const outs = split(v, { cell_type: "code", language: "python", metadata: {}, input: "1", outputs: [{ output_type: "stream", stream: "stdout", text: ["a", "b"] }, { output_type: "pyout", prompt_number: 1, metadata: {}, text: ["p", "q"], html: ["<i>", "</i>"] }] }).outputs;
    check(outs[0].text.join("") === "a\nb" && J(outs[1].data) === J({ "text/plain": "p\nq", "text/html": "<i>\n</i>" }), `nbformat ${v}: an output's lines the same`, outs);
  }
  check(J(cells({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "raw", metadata: {}, source: ["a", "b"] }] })) === J([["raw", "ab", {}]]), "nbformat 4: a list's lines joined as they are");
  // (nbformat 1: code and text, prompt_number; nbformat also adds collapsed: false, its default, left out here)
  const v1 = read({ nbformat: 1, cells: [{ cell_type: "code", code: "x", prompt_number: 3 }, { cell_type: "text", text: "hi" }, { cell_type: "code" }] });
  check(J(v1.cells.map((c) => [c.cell_type, c.source.join(""), c.execution_count])) === J([["code", "x", 3], ["markdown", "hi", undefined], ["code", "", null]]), "nbformat 1: a code cell's `code` and a text cell's `text` read", v1.cells);
  // (as nbformat 1's own writer writes one, nbformat.v1.nbjson.writes: no version, which nbformat reads as 1)
  const written = `{
    "cells": [
        {
            "cell_type": "code",
            "code": "print(42)",
            "prompt_number": 1
        },
        {
            "cell_type": "text",
            "text": "hello"
        },
        {
            "cell_type": "code"
        }
    ]
}`;
  const nb1 = [["code", "print(42)", 1], ["markdown", "hello", undefined], ["code", "", null]];
  const file = toIpynb(fromFile("a.ipynb", written)), put = toIpynb({ mode: "python", ...fromNbformat(JSON.parse(written)) });
  for (const [how, text] of [["opened and downloaded", file], ["written in the workspace and exported", put], ["...with its version said", toIpynb({ mode: "python", ...fromNbformat({ nbformat: 1, ...JSON.parse(written) }) })]]) {
    const got = JSON.parse(text);
    check(J(got.cells.map((c) => [c.cell_type, c.source.join(""), c.execution_count])) === J(nb1) && got.nbformat === 4, `nbformat 1 as its writer writes it, ${how}: its code, text and count kept`, got.cells);
  }
  // (no version and other cells: not nbformat 1. Sagebrush's own are left as they are, and nbformat 4's read as 4's, a
  //  cell with only `code` too: its code is never dropped)
  const own = { cells: [{ id: "a", code: "x", outputs: [], n: 2 }, { id: "b", type: "markdown", code: "# t" }] };
  check(J(fromNbformat(own)) === J(own) && J(fromNbformat({ cells: [] })) === J({ cells: [] }), "Sagebrush's own cells, and no cells, with no version: as they are");
  // (a key nbformat 1 doesn't have: Sagebrush's cell, given a cell_type too, its count kept)
  const almost = { cells: [{ cell_type: "code", code: "x", id: "a", n: 2 }] };
  check(J(fromNbformat(almost)) === J(almost), "no version, a code cell with keys nbformat 1 doesn't have: as it is", fromNbformat(almost));
  const err = { output_type: "stream", name: "stderr", text: "E" };
  // (nbformat 4 said, but 3's worksheets: read as 3's, its outputs too)
  const said4 = fromFile("a.ipynb", J({ nbformat: 4, metadata: {}, worksheets: [{ cells: [{ cell_type: "code", input: "x", prompt_number: 2, outputs: [{ output_type: "pyout", prompt_number: 2, metadata: {}, text: ["5"] }] }] }] })).cells;
  check(said4[0].code === "x" && J(said4[0].outputs) === J([{ output_type: "execute_result", metadata: {}, execution_count: 2, data: { "text/plain": "5" } }]), "nbformat 4 with worksheets: read as nbformat 3's", said4);
  const both = fromFile("a.ipynb", J({ nbformat: 4, metadata: {}, worksheets: [], cells: [{ cell_type: "code", metadata: {}, source: "x", outputs: [err] }] })).cells;
  check(J(both[0].outputs) === J([err]), "nbformat 4 with cells and worksheets: its cells, read as 4's", both);
  const mixed = fromFile("a.ipynb", J({ cells: [{ cell_type: "code", code: "x", metadata: {}, outputs: [err] }, { cell_type: "markdown", metadata: {}, source: ["a", "b"] }] })).cells;
  check(mixed[0].code === "x" && J(mixed[0].outputs) === J([err]) && mixed[1].code === "ab", "no version, nbformat 4's cells: read as 4's, a cell's `code` kept", mixed);
  for (const [n, d] of [[2, { nbformat: 2, metadata: {}, worksheets: [{ cells: [{ cell_type: "html", source: "<b>x</b>" }] }] }], [3, v3({ cell_type: "html", metadata: {}, source: "<b>x</b>" })]])
    check(J(cells(d)) === J([["markdown", "<b>x</b>", {}]]), `nbformat ${n}: an HTML cell is a Markdown one`, cells(d));
  // (nbformat 4's own cells: none of that)
  check(J(cells({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "html", metadata: {}, source: "<b>x</b>" }, { cell_type: "code", metadata: {}, collapsed: true, source: "1", outputs: [] }] })) === J([["raw", "<b>x</b>", {}], ["code", "1", {}]]), "nbformat 4: an unknown kind of cell is raw as before, and a cell's own `collapsed` isn't metadata");
  // (a major version nbformat doesn't have: refused, in its words, by both ways in)
  for (const v of [99, 5, 0, "4"]) for (const [way, f] of [["fromFile", (d) => fromFile("new.ipynb", J(d))], ["fromNbformat", fromNbformat]]) {
    let msg = "";
    try { f({ nbformat: v, nbformat_minor: 0, metadata: {}, cells: [] }); } catch (e) { msg = e.message; }
    check(msg === `Unsupported nbformat version ${J(v)}`, `a notebook of nbformat ${J(v)}: refused by ${way}`, msg);
  }
  check(fromFile("x.ipynb", J({ cells: [], metadata: {} })).cells.length === 0, "a notebook with no nbformat field: read, as before");
  // (language_info and no kernelspec: kept whole, no kernel invented; another language chosen here, that one's)
  const info = (language_info) => fromFile("r.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: { language_info }, cells: [] }));
  const R = { name: "R", version: "4.5.3" }, jl = { name: "julia", version: "1.11.2" };
  for (const i of [R, jl]) check(J(JSON.parse(toIpynb(info(i))).metadata) === J({ language_info: i }), `language_info ${J(i)} with no kernelspec: kept as it was, no kernelspec added`, JSON.parse(toIpynb(info(i))).metadata);
  const turned = JSON.parse(toIpynb({ ...info(R), mode: "sage" })).metadata;
  check(turned.kernelspec.name === "sagemath" && J(turned.language_info) === J({ name: "sage" }), "…its language changed here: the new one's kernelspec and language_info", turned);
  const plain = JSON.parse(toIpynb(info({}))).metadata;
  check(plain.kernelspec.name === "python3" && J(plain.language_info) === J({ name: "python" }), "a language_info that names no language: Python's written, as before", plain);
}

const bad = results.filter(([ok]) => !ok);
if (bad.length) { console.log(`FAIL: ${bad.length} of ${results.length}`); process.exit(1); }
console.log(`ok: nbformat.js, ${results.length} checks`);
