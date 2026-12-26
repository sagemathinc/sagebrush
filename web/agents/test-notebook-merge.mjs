// ci: web-runner order=498 runner=bun
// web/agents/notebook-merge.ts: a notebook changed here and in its file, merged by cell. An edit on either side is
// kept; two edits of one cell are the person's to choose between; and what a run left is no edit: the side that ran the
// cell since has its result, this page where both did.
//   bun web/agents/test-notebook-merge.mjs
import { mergeNotebookText } from "./notebook-merge.ts";
import * as mod from "../notebook/ipynb.js";

let fails = 0, checks = 0;
const ok = (id, cond, what, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${what}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`); };
const cell = (id, source, out = null, sb = null) => ({ cell_type: "code", id, metadata: sb ? { sagebrush: sb } : {}, source: [source], execution_count: null, outputs: out === null ? [] : [{ output_type: "stream", name: "stdout", text: [out] }] });
const book = (cells, sagebrush = null) => mod.toIpynb(mod.fromFile("a.ipynb", JSON.stringify({ cells, metadata: { kernelspec: { name: "python3", display_name: "Python 3" }, ...(sagebrush ? { sagebrush } : {}) }, nbformat: 4, nbformat_minor: 5 })));
const merged = (b, m, t) => { const x = mergeNotebookText(mod, "a.ipynb", b, m, t); return x === null ? null : JSON.parse(x); };
const brief = (j) => j && j.cells.map((c) => `${c.id}|${[].concat(c.source).join("")}|${c.outputs.map((o) => [].concat(o.text).join("")).join("")}`).join("/");

const host = { hostOutputs: true };
const base = book([cell("a", "x = 1", "1", host), cell("b", "y = 2", "2", host)]);
let r = merged(base, book([cell("a", "x = 10", "1", host), cell("b", "y = 2", "2", host)]), book([cell("a", "x = 1", "1", host), cell("b", "y = 20", "2", host)]));
ok("NM-edits", brief(r) === "a|x = 10|1/b|y = 20|2", "a cell edited here and another in the file: both", brief(r));
r = merged(base, book([cell("a", "x = 10", "1", host), cell("b", "y = 2", "2", host)]), book([cell("a", "x = 11", "1", host), cell("b", "y = 2", "2", host)]));
ok("NM-clash", r === null, "one cell edited differently on both sides: asked", brief(r));
// (this page's own earlier write, landing late: the same run, further on here)
r = merged(base, book([cell("a", "x = 1", "t0 t1 t2 t3", { ms: 12 }), cell("b", "y = 2", "2", host)]), book([cell("a", "x = 1", "t0 t1", null), cell("b", "y = 2", "2", host)]));
ok("NM-own-write", brief(r) === "a|x = 1|t0 t1 t2 t3/b|y = 2|2" && r.cells[0].metadata.sagebrush.ms === 12 && !r.cells[0].metadata.sagebrush.hostOutputs, "results on both sides: this page's, with its marks, nothing asked", [brief(r), r?.cells[0].metadata]);
r = merged(base, book([cell("a", "x = 10", "1", host), cell("b", "y = 2", "2", host)]), book([cell("a", "x = 1", "1", host), cell("b", "y = 2", "two", { ms: 7 })]));
ok("NM-their-run", brief(r) === "a|x = 10|1/b|y = 2|two" && r.cells[1].metadata.sagebrush.ms === 7, "a cell run only there, another typed in here: its new result isn't put back to the old one", [brief(r), r?.cells[1].metadata]);
r = merged(base, book([cell("a", "x = 1", "one", { ms: 3 }), cell("b", "y = 2", "2", host)]), book([cell("b", "y = 2", "2", host), cell("c", "z = 3")]));
ok("NM-removed", brief(r) === "b|y = 2|2/c|z = 3|", "a cell removed there and only run here: removed; one added there: added", brief(r));
r = merged(base, book([cell("a", "x = 1", "1", host), cell("b", "y = 2", "2", host)], { seed: "aa" }), book([cell("a", "x = 1", "1", host), cell("b", "y = 2", "2", host)], { seed: "bb", figures: "svg" }));
ok("NM-seed", r?.metadata.sagebrush.seed === "bb" && r.metadata.sagebrush.figures === "svg", "each side's seed of random numbers: the file's", r?.metadata);
r = merged(book([cell("a", "x = 1")], { figures: "png" }), book([cell("a", "x = 1")], { figures: "svg" }), book([cell("a", "x = 1")], { figures: "auto" }));
ok("NM-setting", r === null, "a setting changed differently on both sides: asked", r?.metadata);
const noId = JSON.stringify({ cells: [{ cell_type: "code", metadata: {}, source: ["x = 1"], execution_count: null, outputs: [] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
ok("NM-no-ids", merged(noId, base, noId) === null && merged(base, base, book([cell("a", "x = 1"), cell("a", "x = 2")]).replace(/"id": "[^"]*"/g, '"id": "a"')) === null, "cells with no id, or one id twice: asked");
ok("NM-no-notebook", merged(base, base, "not a notebook") === null, "a file that isn't a notebook now: asked");

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`);
process.exit(fails ? 1 : 0);
