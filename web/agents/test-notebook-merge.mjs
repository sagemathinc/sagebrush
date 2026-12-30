// ci: web-runner order=498 runner=bun
// web/agents/notebook-merge.ts: a notebook changed here and in its file, put together where that is plain, else asked.
//   - rows: what is merged, and what is asked;
//   - a model: two tabs of one notebook, edits, runs (with output, without, unfinished), cells moved, added and removed, at
//     random, a page loaded again with its save on its way. What is saved without asking has each side's edits, the order
//     of the side that moved cells, and each cell's result as the run of the side that ran it left it; and nothing is asked
//     that is plain. Apart from that rule, by what was really run: never the results of two interpreters, and where both
//     sides ran all they have, the outputs are what the saved cells print, run in their order;
//   - faults planted in the merge, each of which a row and the model must catch.
//   bun web/agents/test-notebook-merge.mjs [seed [rounds]]
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeNotebookText } from "./notebook-merge.ts";
import * as mod from "../notebook/ipynb.js";

let fails = 0, checks = 0;
const J = JSON.stringify;
const ok = (id, cond, what, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${what}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 1500) : ""}`); };
/** `n`: its count; `sb`: Sagebrush's marks of it */
const cell = (id, source, out = null, sb = null, n = null) => ({ cell_type: "code", id, metadata: sb ? { sagebrush: sb } : {}, source: [source], execution_count: n, outputs: out ? [{ output_type: "stream", name: "stdout", text: [out] }] : [] });
const book = (cells, sagebrush = null) => mod.toIpynb(mod.fromFile("a.ipynb", JSON.stringify({ cells, metadata: { kernelspec: { name: "python3", display_name: "Python 3" }, ...(sagebrush ? { sagebrush } : {}) }, nbformat: 4, nbformat_minor: 5 })));
const brief = (j) => j && j.cells.map((c) => `${c.id}|${[].concat(c.source).join("")}|${c.outputs.map((o) => [].concat(o.text).join("")).join("")}|${c.execution_count ?? ""}`).join("/");
const host = { hostOutputs: true };

function rows(merge) {
  const out = [], row = (id, cond, what, detail) => out.push([id, !!cond, what, detail]);
  const merged = (b, m, t, own = false) => { const x = merge(mod, "a.ipynb", b, m, t, own); return x === null ? null : JSON.parse(x); };
  const base = book([cell("a", "x = 1", "1", host, 1), cell("b", "y = 2", "2", host, 2)]), b2 = cell("b", "y = 2", "2", host, 2), a1 = cell("a", "x = 1", "1", host, 1);
  let r = merged(base, book([cell("a", "x = 10", "1", host, 1), b2]), book([a1, cell("b", "y = 20", "2", host, 2)]));
  row("NM-edits", brief(r) === "a|x = 10|1|1/b|y = 20|2|2", "a cell edited here and another in the file: both", brief(r));
  r = merged(base, book([cell("a", "x = 10", "1", host, 1), b2]), book([cell("a", "x = 11", "1", host, 1), b2]));
  row("NM-clash", r === null, "one cell edited differently on both sides: asked", brief(r));
  // (this page's own earlier write, landing late: the same run, further on here; b, run before it, is only there. As it's
  //  written while a cell runs, its count and time are those of the run before)
  r = [true, false].map((own) => merged(base, book([cell("a", "x = 1", "t0 t1 t2 t3", { ms: 12 }, 1), b2]), book([cell("a", "x = 1", "t0 t1", host, 1), cell("b", "y = 2", "two", { ms: 4 }, 2)]), own));
  row("NM-own-write", brief(r[0]) === "a|x = 1|t0 t1 t2 t3|1/b|y = 2|two|2" && r[0].cells[0].metadata.sagebrush.ms === 12, "this page's own save from before it was loaded again: a run further on here is this page's, nothing asked", brief(r[0]));
  row("NM-like-own", r[1] === null, "…the same from another tab, or not known to be its own: asked", brief(r[1]));
  r = merged(base, book([cell("a", "x = 1", "one", { ms: 12 }, 5), b2]), book([cell("a", "x = 1", "two", { ms: 9 }, 4), b2]));
  row("NM-both-ran", r === null, "one cell run on both sides, with different results: which is the newer isn't known: asked", brief(r));
  r = merged(base, book([cell("a", "x = 1", "one", { ms: 12 }, 5), b2]), book([a1, cell("b", "y = 2", "two", { ms: 9 }, 4)]));
  row("NM-two-kernels", r === null, "a cell run here, another there: results of two interpreters in one notebook: asked", brief(r));
  r = merged(base, book([cell("a", "x = 10", "1", host, 1), b2]), book([cell("a", "x = 1", "1", { ms: 9 }, 3), b2]));
  row("NM-edit-run", r === null, "a cell edited here and run there as it was: asked", brief(r));
  r = merged(base, book([cell("a", "x = 10", "1", host, 1), b2]), book([a1, cell("b", "y = 2", "two", { ms: 7 }, 3)]));
  row("NM-their-run", brief(r) === "a|x = 10|1|1/b|y = 2|two|3" && r.cells[1].metadata.sagebrush.ms === 7, "a cell run only there, another typed in here: its new result isn't put back to the old one", [brief(r), r?.cells[1].metadata]);
  r = merged(base, book([cell("a", "x = 10", "1", host, 1), b2]), book([a1, cell("c", "z = 3")]));
  row("NM-removed", brief(r) === "a|x = 10|1|1/c|z = 3||", "a cell removed there, another added: so here", brief(r));
  r = merged(base, book([cell("a", "x = 1", "one", { ms: 3 }, 3), b2]), book([b2]));
  row("NM-removed-ran", r === null, "a cell removed there and run here: asked", brief(r));
  r = merged(base, book([a1, b2], { seed: "aa" }), book([a1, b2], { seed: "bb", figures: "svg" }));
  row("NM-seed", r?.metadata.sagebrush.seed === "bb" && r.metadata.sagebrush.figures === "svg", "each side's seed of random numbers: the file's", r?.metadata);
  r = merged(book([a1], { figures: "png" }), book([a1], { figures: "svg" }), book([a1], { figures: "auto" }));
  row("NM-setting", r === null, "a setting changed differently on both sides: asked", r?.metadata);
  const noId = JSON.stringify({ cells: [{ cell_type: "code", metadata: {}, source: ["x = 1"], execution_count: null, outputs: [] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  row("NM-no-ids", merged(noId, base, noId) === null && merged(base, base, book([cell("a", "x = 1"), cell("c", "x = 2")]).replace(/"id": "[^"]*"/g, '"id": "a"')) === null, "cells with no id, or one id twice: asked");
  row("NM-no-notebook", merged(base, base, "not a notebook") === null, "a file that isn't a notebook now: asked");

  // ---- a newer result stays: an imported notebook has no mark on its cells, and this page puts one on each as it opens it
  const im = (sb) => [cell("a", "x = 1", null, sb, 1), cell("b", "print(x)", "1", sb, 2)];
  r = merged(book([...im(null), cell("c", "y = 0")]), book([...im(host), cell("c", "y = 3", null, host)]), book([cell("a", "x = 2", null, { ...host, ms: 1 }, 3), cell("b", "print(x)", "2", { ...host, ms: 1 }, 4), cell("c", "y = 0", null, host)]));
  row("NM-newer", brief(r) === "a|x = 2||3/b|print(x)|2|4/c|y = 3||", "an imported notebook open in two tabs, edited and run in one, another cell edited in the other: both edits, and the new result", brief(r));
  // ---- a reactive notebook numbers its cells by their place: a cell added on top changes every count, and runs nothing
  const nums = (l) => book(l.map((c, i) => ({ ...c, execution_count: i + 1 }))), [k1, k2] = [cell("a", "x = 1", "1", host), cell("b", "y = 2", "2", host)];
  r = merged(nums([k1, k2]), nums([cell("d", "z = 0", null, host), k1, k2]), nums([k1, cell("b", "y = 2", "two", { ms: 4 })]));
  row("NM-numbered", /^d\|z = 0\|\|1\/a\|x = 1\|1\|\d\/b\|y = 2\|two\|\d$/.test(brief(r)), "cells numbered by their place, one added on top here, another run there: the added one, and the new result", brief(r));
  // ---- a run that left no output is a run
  const im2 = [cell("a", "x = 1", null, host, 1), cell("b", "if x: print(x)", "1", host, 2)], ran0 = [cell("a", "x = 0", null, { ms: 1 }, 3), cell("b", "if x: print(x)", null, { ms: 1 }, 4)];
  const y0 = cell("c", "y = 0", null, host), y3 = cell("c", "y = 3", null, host), none = "a|x = 0||3/b|if x: print(x)||4/c|y = 3||";
  r = [merged(book([...im2, y0]), book([...ran0, y0]), book([...im2, y3])), merged(book([...im2, y0]), book([...im2, y3]), book([...ran0, y0]))].map(brief);
  row("NM-no-output", r.every((x) => x === none), "a cell run again that writes nothing now, here or there: its old output doesn't come back", r);
  // ---- a run can leave the output and the count as they were: the code that ran has a time, and that is a run's
  const three = (x, y, out, xms = 3, yms = 3) => nums([cell("a", `x = ${x}`, null, { ...host, ...(xms === null ? {} : { ms: xms }) }), cell("b", `y = ${y}`, null, { ...host, ...(yms === null ? {} : { ms: yms }) }), cell("c", "print(x * y)", out, { ...host, ms: 3 })]);
  const both = (b, m, t) => [merged(b, m, t), merged(b, t, m)].map(brief), asks = (l) => l.every((x) => x === null);
  r = both(three(0, 1, "0"), three(2, 1, "2"), three(0, 0, "0"));
  row("NM-two-reruns", asks(r), "x to 2 in one tab and y to 0 in the other, both run whole: asked, in either order (one output is as it was)", r);
  r = both(three(0, 0, "0"), three(2, 0, "0"), three(0, 3, "0"));
  row("NM-two-reruns-same", asks(r), "…and where neither run changed an output", r);
  r = [merged(three(0, 1, "0"), three(2, 1, "2"), three(0, 0, "0", 3, null)), merged(three(0, 1, "0"), three(0, 0, "0", 3, null), three(2, 1, "2"))];
  row("NM-not-run", r.every((x) => brief(x) === "a|x = 2||1/b|y = 0||2/c|print(x * y)|2|3" && x.cells[0].metadata.sagebrush.ms === 3 && x.cells[1].metadata.sagebrush.ms === undefined), "…one of them only edited, not run: both edits, and still told apart in the file", r.map(brief));
  r = both(three(0, 1, "0"), three(0, 1, "0", 900), three(0, 0, "0"));
  row("NM-time", asks(r), "a run that changed only a cell's time, and a run of other code on the other side: asked", r);
  const added = (l) => nums(l.map(([id, code, out, ms]) => cell(id, code, out, { ...host, ...(ms ? { ms } : {}) }))), was = [["a", "x = 0", null, 3], ["b", "y = 1", null, 3], ["c", "print(x * y)", "0", 3]];
  r = both(added(was), added([["a", "x = 2", null, 3], was[1], ["c", "print(x * y)", "2", 3]]), added([was[0], ["d", "y = 0", null, 3], was[2]]));
  row("NM-new-cell-ran", asks(r), "…a cell taken out and a new one run in its place: asked too", r);
  // (a page loaded again during a rerun that writes what the file had: its own save of a part of it comes after)
  const whole3 = (out) => nums([cell("a", "count()", out, { ...host, ms: 3 })]);
  r = [new Set(["a"]), new Set()].map((ended) => brief(JSON.parse(merge(mod, "a.ipynb", whole3("0 1 2"), whole3("0 1 2"), whole3("0"), true, ended))));
  row("NM-own-same", r[0] === "a|count()|0 1 2|1" && r[1] === "a|count()|0|1", "this page's own save of half a result, landing after the run ended with what the file had before: the whole one stays (and the part, while it runs)", r);
  // ---- an order that was saved stays
  const [p, q, z, z1] = [cell("a", "x = 1"), cell("b", "x = 2"), cell("c", "print(x)"), cell("c", "print(x + 1)")], moved = "b|x = 2||/a|x = 1||/c|print(x + 1)||";
  r = [merged(book([p, q, z]), book([p, q, z1]), book([q, p, z])), merged(book([p, q, z]), book([q, p, z]), book([p, q, z1]))].map(brief);
  row("NM-moved", r.every((x) => x === moved), "two cells swapped on one side, a third edited on the other: the new order, and the edit", r);
  r = [merged(book([p, q, z]), book([q, p, z]), book([p, z, q])), merged(book([p, q, z]), book([q, p, z]), book([p, q, cell("d", "x = 4"), z]))].map(brief);
  row("NM-moved-asks", r.every((x) => x === null), "moved on both sides, or moved on one and a cell added on the other: asked", r);
  return out;
}

// ---- the model. A tab has cells {id, code, n, out, ms} (n null: not run; a run that hasn't ended has the count of the one
// before it, as in a file; ms: its time, of the code `timed`), and knows them as they were when it last read or wrote the
// file; `text` is what it would save, with the marks a page adds. `run`: which run this result is really of, what no file says.
function model(merge, seed, rounds) {
  let s = seed >>> 0;
  const rnd = (n) => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  const pick = (l) => l[rnd(l.length)], copy = (l) => l.map((c) => ({ ...c })), key = (c) => JSON.stringify(c), eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const code = () => pick([() => `x = ${rnd(4)}`, () => `y = ${rnd(4)}`, () => "print(x)", () => "print(x, y)", () => "if x: print(x)", () => "print(x * y)"])();
  const write = (cells, marks, sagebrush) => book(inFile(cells).map((c) => cell(c.id, c.code, c.out, marks || c.ms ? { ...(marks ? host : {}), ...(c.ms ? { ms: c.ms } : {}) } : null, c.n)), sagebrush);
  const read = (text) => JSON.parse(text).cells.map((c) => ({ id: c.id, code: [].concat(c.source).join(""), n: c.execution_count, out: c.outputs.map((o) => [].concat(o.text).join("")).join(""), ms: c.metadata.sagebrush?.ms ?? null }));
  /** The cells as the page puts them in the file: a time only with the code it is of (notebook.js timeOf). */
  const inFile = (cells) => cells.map((c) => (c.ms && c.timed === c.code ? { ...c } : { ...c, ms: null, timed: null }));
  const bare = (cells) => cells.map(({ id, code, n, out }) => ({ id, code, n, out }));
  /** A run of `c` that took `ms`, kept as the page keeps it (notebook.js rememberTime): a time about as long as the one before isn't. */
  let runs = 0;
  const took = (c, ms) => { if (!c.ms || Math.abs(ms - c.ms) > Math.max(50, c.ms / 4)) c.ms = ms; c.timed = c.code; c.run = ++runs; };
  const time = () => (rnd(8) ? 1 + rnd(9) : 100 * (1 + rnd(9)));
  const count = { merged: 0, asked: 0, moved: 0, newer: 0, silent: 0, own: 0, unseen: 0, whole: 0 };
  for (let round = 0; round < rounds; round++) {
    let ids = 0;
    const numbered = !rnd(3); // (a reactive notebook: each cell's count is its place)
    const number = (l) => { if (numbered) l.forEach((c, i) => (c.n = i + 1)); return l; };
    const evaluate = (env, code) => {
      const set = /^(\w) = (\d)$/.exec(code), [x, y] = [env.x ?? 0, env.y ?? 0];
      if (set) { env[set[1]] = +set[2]; return ""; }
      return code === "print(x * y)" ? `${x * y}` : code === "print(x)" ? `x is ${x}` : code === "print(x, y)" ? `x is ${x} and ${y}` : x ? `x is ${x}` : "";
    };
    const first = Array.from({ length: 2 + rnd(4) }, () => ({ id: `c${++ids}`, code: code(), n: null, out: "", ms: null, timed: null, run: 0 }));
    // (run whole, here or, with no times, by another program; or not)
    const here = rnd(2);
    if (rnd(3)) { const env = {}; let n = 0; for (const c of first) { Object.assign(c, { out: evaluate(env, c.code), n: ++n }); if (here) took(c, time()); } }
    number(first);
    // (imported: no marks; or saved by a page before)
    let file = { text: write(first, rnd(2), null), cells: copy(first), whole: false };
    const tabs = [0, 1].map((i) => ({ i, env: {}, n: rnd(2) * 6, seed: null, base: file, cells: copy(first), ended: new Set(), whole: false })), log = [];
    const seedOf = (text) => JSON.parse(text).metadata.sagebrush?.seed ?? null;
    const textOf = (t) => write(number(t.cells), true, t.seed ? { seed: t.seed } : null);
    const act = (t, what = rnd(14)) => {
      const at = rnd(t.cells.length || 1), c = t.cells[at];
      t.whole = what >= 12; // (run whole, and nothing done after)
      if (what < 3 && c) { c.code = code(); log.push(`${t.i} edit ${c.id} ${c.code}`); }
      else if (what < 7 && c) {
        t.seed ??= String(t.i);
        const from = rnd(2) ? 0 : at; // (alone, or with all before it)
        for (const x of t.cells.slice(from, at + 1)) { Object.assign(x, { out: evaluate(t.env, x.code), n: ++t.n }); took(x, time()); t.ended.add(x.id); }
        log.push(`${t.i} run ${t.cells.slice(from, at + 1).map((x) => x.id)} -> ${c.n} ${c.out}`);
      } else if (what < 8 && t.cells.length > 1) { const [x] = t.cells.splice(at, 1), to = rnd(t.cells.length + 1); t.cells.splice(to, 0, x); log.push(`${t.i} move ${x.id} to ${to}`); }
      else if (what < 9 && t.cells.length > 1) { t.cells.splice(at, 1); log.push(`${t.i} remove ${c.id}`); }
      else if (what < 10) { const x = { id: `c${++ids}`, code: code(), n: null, out: "", ms: null, timed: null, run: 0 }; t.cells.splice(rnd(t.cells.length + 1), 0, x); log.push(`${t.i} add ${x.id} ${x.code}`); }
      else if (what >= 12) {
        t.seed ??= String(t.i); t.env = {}; t.n = 0;
        for (const x of t.cells) { Object.assign(x, { out: evaluate(t.env, x.code), n: ++t.n }); took(x, time()); t.ended.add(x.id); }
        log.push(`${t.i} runs all in a new interpreter -> ${t.cells.map((x) => x.out)}`);
      }
    };
    /** What is wrong with `r`, saved (null: asked) of what both had and each side's; "" if nothing. */
    const wrong = (b, m, t, r, own, ended) => {
      const at = (l, id) => l?.find((c) => c.id === id), res = (c) => (c ? key([c.n, c.out]) : key([null, ""])), sides = [m, t], place = (l, c) => l.indexOf(c) + 1;
      const ran = (l) => l.filter((c) => { const x = at(b, c.id); return c.out !== (x?.out ?? "") || (c.n !== (x?.n ?? null) && c.n !== place(l, c)) || (c.ms && (c.ms !== x?.ms || c.code !== x?.code)) || (own && l === m && ended.has(c.id)); }).map((c) => c.id), edited = (l) => l.filter((c) => at(b, c.id)?.code !== c.code).map((c) => c.id);
      const gone = (l) => b.filter((c) => !at(l, c.id)).map((c) => c.id), added = (l) => l.filter((c) => !at(b, c.id));
      const [rm, rt] = sides.map(ran), [em, et] = sides.map(edited), [gm, gt] = sides.map(gone);
      const all = b.filter((c) => at(m, c.id) && at(t, c.id)).map((c) => c.id), seq = (l) => l.map((c) => c.id).filter((id) => all.includes(id)), moves = sides.map((l) => !eq(seq(l), seq(b)));
      let why = "";
      for (const id of new Set([...em, ...rm, ...gm])) {
        const x = at(m, id), y = at(t, id), alike = x && y && x.code === y.code;
        if (![...et, ...rt, ...gt].includes(id) || (!x && !y)) continue;
        if (!alike) why = `${id} changed on both`;
        else if (rm.includes(id) && rt.includes(id) && res(x) !== res(y) && !own) why = `${id} run on both`;
      }
      if (!own && rm.some((id) => !rt.includes(id)) && rt.some((id) => !rm.includes(id))) why = "two interpreters";
      if (moves[0] && moves[1] ? !eq(seq(m), seq(t)) : moves[0] ? added(t).length : moves[1] ? added(m).length : 0) why = "the order";
      // (what was really run, by its code or output another than both had: on both sides, it's of two interpreters)
      const [dm, dt] = sides.map((l) => l.filter((c) => { const x = at(b, c.id); return c.run !== (x?.run ?? 0) && c.timed === c.code && (c.code !== x?.code || c.out !== x?.out); }).map((c) => c.id));
      if (!own && dm.some((id) => !dt.includes(id)) && dt.some((id) => !dm.includes(id))) {
        if (r) return `saved with results of two interpreters: ${dm} and ${dt}`;
        if ([m, t].some((l) => l.every((c) => c.out === (at(b, c.id)?.out ?? "")))) count.unseen++;
      }
      if (r === null) return why ? "" : "asked, and it's plain";
      if (why) return `saved, and it isn't plain: ${why}`;
      for (const l of sides) {
        for (const id of edited(l)) if (at(r, id)?.code !== at(l, id).code) return `an edit of ${id} is lost`;
        for (const id of gone(l)) if (at(r, id)) return `${id} is back`;
      }
      if (r.length !== b.length - new Set([...gm, ...gt]).size + added(m).length + added(t).length) return "cells too many or too few";
      for (const c of r) {
        const [x, y] = [at(m, c.id), at(t, c.id)], by = [rm.includes(c.id) && x, rt.includes(c.id) && y].filter(Boolean);
        if (!by.length ? c.out !== (at(b, c.id)?.out ?? "") : by.length === 1 ? res(c) !== res(by[0]) : res(c) !== res(x) || (!own && res(x) !== res(y))) return `${c.id} has another result than its last run's`;
        if (by.length === 1 && c.ms !== by[0].ms) return `${c.id} has another time than its last run's`;
        if (![x, y].some((z) => z && key(bare([z])) === key(bare([c])))) return `${c.id} has the result of another code`;
      }
      const has = (l) => l.map((c) => c.id).filter((id) => at(r, id));
      for (const [i, l] of sides.entries()) if ((moves[i] || !moves[1 - i]) && !eq(has(l), r.map((c) => c.id).filter((id) => at(l, id)))) return "another order";
      if (moves[0] !== moves[1]) count.moved++;
      if (rm.length || rt.length) count.newer++;
      if ([...rm.map((id) => at(m, id)), ...rt.map((id) => at(t, id))].some((c) => c.n !== null && !c.out && at(b, c.id)?.out)) count.silent++;
      return "";
    };
    const both = !rnd(2);
    // (both tabs run whole what they have, changed or not, before either saves)
    if (both) for (const t of tabs) { if (rnd(3)) act(t, 0); act(t, 13); }
    for (let step = 0; step < 10; step++) {
      const t = both && step < 2 ? tabs[step] : pick(tabs);
      // (a page that has only results its file hasn't, loaded again as it saves them: it shows the file, a cell that ran goes
      //  on, and the save lands then, if nothing else was saved)
      const only = t.cells.filter((c, i) => t.base.cells[i]?.id === c.id && t.base.cells[i].code === c.code);
      if (!(both && step < 2) && !rnd(4) && t.cells.length && only.length === t.cells.length && t.cells.length === t.base.cells.length) {
        const x = pick(t.cells), was = t.base.cells.find((c) => c.id === x.id), whole = evaluate(t.env, x.code) || "";
        Object.assign(x, { n: was.n, ms: was.ms, timed: was.timed, run: ++runs, out: whole.slice(0, rnd(whole.length + 1)) });
        const sent = { text: textOf(t), cells: inFile(t.cells), whole: false }, lands = t.base === file;
        t.base = file; t.cells = copy(file.cells); t.late = sent.text; t.ended = new Set(); t.whole = false; t.seed = seedOf(file.text);
        const here = t.cells.find((c) => c.id === x.id);
        if (here?.code === x.code) { Object.assign(here, { out: whole, n: ++t.n }); took(here, time()); t.ended.add(x.id); }
        if (lands) file = sent;
        log.push(`${t.i} loaded again, ${x.id} running; its save ${lands ? "lands" : "doesn't"}`);
      }
      if (!(both && step < 2)) {
        for (let k = rnd(4); k > 0; k--) act(t);
        if (rnd(2)) continue;
      }
      // (it saves)
      const mine = textOf(t);
      if (t.base === file) { file = { text: mine, cells: inFile(t.cells), whole: t.whole }; t.base = file; log.push(`${t.i} saves`); continue; }
      const own = file.text === t.late, text = merge(mod, "a.ipynb", t.base.text, mine, file.text, own, t.ended), r = text === null ? null : read(text);
      log.push(`${t.i} saves on another's: ${r ? "merged" : "asked"}`);
      const [b, m] = [t.base.cells, inFile(t.cells)];
      let bad = wrong(b, m, file.cells, r, own, t.ended);
      // (each side run whole after its last change, and only cells edited or added: the outputs are those of the cells saved)
      if (!bad && r && !own && t.whole && file.whole && [m, file.cells].every((l) => eq(l.map((c) => c.id).filter((id) => b.some((c) => c.id === id)), b.map((c) => c.id)))) {
        const env = {}, prints = r.map((c) => evaluate(env, c.code));
        count.whole++;
        if (!eq(prints, r.map((c) => c.out))) bad = `the cells saved print ${prints}`;
      }
      if (bad) return { bad, round, log, base: bare(t.base.cells), mine: bare(t.cells), file: bare(file.cells), saved: r, count };
      count[r ? "merged" : "asked"]++;
      if (r && own) count.own++;
      // (asked: this page's kept, or the file's)
      const whose = (c) => { const x = [...m, ...file.cells].find((x) => x.id === c.id && x.code === c.code && x.out === c.out && x.ms === c.ms); return { ...c, timed: c.ms ? c.code : null, run: x?.run ?? 0 }; };
      if (r) file = { text, cells: r.map(whose), whole: false };
      else if (rnd(2)) file = { text: mine, cells: m, whole: t.whole };
      t.cells = copy(file.cells); t.base = file; t.seed = seedOf(file.text);
    }
  }
  return { bad: "", count };
}

for (const r of rows(mergeNotebookText)) ok(...r);
const seed = +(process.argv[2] ?? 24724), rounds = +(process.argv[3] ?? 1500);
{
  const m = model(mergeNotebookText, seed, rounds);
  ok("NM-model", !m.bad, `two tabs at random (seed ${seed}, ${rounds} notebooks): what's saved unasked has each side's edits, order and results, and nothing plain is asked: ${JSON.stringify(m.count)}`, m);
  ok("NM-model-enough", m.bad || Object.values(m.count).every((n) => n >= rounds / 50), "…with enough of each: merged, asked, moved on one side, newer results, runs that left no output, a page's own late save, a run on both sides that one side's outputs don't show, both run whole", m.count);
}

// ---- faults planted in the merge: each caught by its row, and by the model
{
  const dir = mkdtempSync(join(tmpdir(), "sb-notebook-merge-")), src = readFileSync(new URL("./notebook-merge.ts", import.meta.url), "utf8");
  const faults = [
    ["NM-newer", "the mark put on every cell as it's opened is taken for a run", "!!c && markOf(c).failed === true]), count", "!!c && markOf(c).failed === true, !!c && markOf(c).hostOutputs === true]), count"],
    ["NM-no-output", "the side that has an output is preferred", "  if (!here && !elsewhere)", "  if (was && mine && there && words(was) === words(mine) && words(mine) === words(there) && !mine.outputs?.length !== !there.outputs?.length) return mine.outputs?.length ? mine : there;\n  if (!here && !elsewhere)"],
    ["NM-moved", "the order is always this page's", "const [first, other] = movedThere && !movedHere ? [T, M] : [M, T];", "const [first, other] = [M, T];"],
    ["NM-both-ran", "run on both sides: this page's", "own || runs ? mine : ASK;", "mine;"],
    ["NM-own-write", "this page's own late save is taken for another's", "own = false, ended?: ReadonlySet<string>, runs = false, texts?: Texts): string | null {", "_own = false, ended?: ReadonlySet<string>, runs = false): string | null {\n  const own = false;"],
    ["NM-numbered", "a count that is only the cell's place is taken for a run", " && count(c) !== x.place.get(id)", ""],
    ["NM-two-reruns", "a run is told only by its output and its count", " || (c.ms != null && (c.ms !== was?.ms || c.code !== was?.code))", ""],
    ["NM-two-reruns-same", "…or by another time", "|| c.code !== was?.code)", ")"],
    ["NM-own-same", "what this page knows of its own runs is left out", "if (own) M.ended = ended;", ""],
    ["NM-two-kernels", "results of two interpreters are mixed", "if (ranHere && ranThere && !own && !runs) return null;", ""],
    ["NM-moved-asks", "moved on both sides: this page's order", "if (movedHere && movedThere && order(M) !== order(T)) return null;", ""],
  ];
  for (const [i, [id, what, a, b]] of faults.entries()) {
    const file = join(dir, `fault${i}.ts`);
    if (src.split(a).length !== 2) { ok(`${id}-fault`, false, `${what}: the line it's planted in is there once`, a); continue; }
    writeFileSync(file, src.replace(a, () => b));
    const { mergeNotebookText: merge } = await import(file), red = rows(merge).filter((r) => !r[1]).map((r) => r[0]), m = model(merge, seed, rounds);
    ok(`${id}-fault`, red.includes(id) && m.bad, `planted: ${what}: its row and the model fail (${m.bad}, notebook ${m.round})`, [red, m.bad]);
  }
  rmSync(dir, { recursive: true, force: true });
}

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`);
process.exit(fails ? 1 : 0);
