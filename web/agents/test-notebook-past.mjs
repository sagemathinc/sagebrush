// ci: web-runner order=499 runner=bun
// The list of a notebook's versions (notebook-past.ts openPast), those made here and Cloud's, on a history and a Cloud made
// up here: one of Cloud's that is the same as its neighbour is there once, and the one looked at never drops out of the
// list, whatever is found, or known of it, while it is; and each is where its save was, whenever its version was made. (With the real ones: test-agents-notebook-past.mjs,
// ../cloud/sync/test-my-files-notebook-past.mjs.)
//   bun web/agents/test-notebook-past.mjs
import { fromNbformat } from "../notebook/nbformat.js";
import { cellsBack, openPast, PAST } from "./notebook-past.ts";

let failures = 0, n = 0;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c ? "  " + JSON.stringify(detail) : ""}`); };
const J = JSON.stringify, cells = (code) => [{ id: "c", code }], turn = () => new Promise((r) => setTimeout(r, 5));
/** `here`: [name, when, its code, when its save was asked for, if its id says that]; `cloud`: [name, when, its code, its size],
 *  found newest first, each once `next()` lets it. */
async function past(here, cloud, held = false, fromFile = (_n, t) => ({ mode: "python", cells: cells(t) })) {
  let go = [], reads = [];
  const own = { versions: () => here.map(([time, ms], index) => ({ time, ms, index })), docAt: (t) => ({ mode: "python", cells: cells(here.find((x) => x[0] === t)[2]) }), metaOf: (t) => { const s = here.find((x) => x[0] === t)?.[3]; return s ? { autosaveId: `a.b.${s}.1` } : null; }, head: () => here.at(-1)[0], docOfHead: () => ({ mode: "python", cells: cells(here.at(-1)[2]) }), versionKey: (d) => d.cells.map((c) => `${c.id}:${c.code}`).join(), on: () => () => {} };
  const p = await openPast({ ref: "r", name: "n.ipynb", main: null, mod: { fromFile }, hist: {}, missed: () => null, writing: async () => null, may: () => true, own, cloud: {
    versions: async () => (async function* () { for (const [snapshot, time, , size = 10] of [...cloud].sort((a, b) => b[1] - a[1])) { if (held) await new Promise((r) => go.push(r)); yield { snapshot, path: "n.ipynb", time, size }; yield null; } })(),
    read: async (v) => { reads.push(v.snapshot); return new TextEncoder().encode(cloud.find((x) => x[0] === v.snapshot)[2]); },
  } });
  await turn();
  return { p, reads, list: (at) => p.versions(at).map((v) => v.time.replace("cloud:", "")).join(" "), next: async () => { go.shift()?.(); await turn(); } };
}

{
  const { p, list } = await past([["L1", 10, "a"], ["L2", 30, "b"], ["L3", 50, "c"]], [["C0", 5, "z"], ["C1", 11, "a"], ["C2", 31, "b"], ["C3", 51, "c"]]);
  ok("NL-once", list() === "C0 L1 L2 L3", "a version Cloud has of one made here is there once", list());
  ok("NL-index", J(p.versions().map((v) => v.index)) === "[0,1,2,3]", "…each with its place", p.versions());
}
{
  const { list } = await past([["L1", 20, "b"]], [["C1", 10, "a"], ["C2", 11, "a"], ["C3", 12, "b"], ["C4", 30, "a"]]);
  ok("NL-back", list() === "C1 L1 C4", "one that is the same as an earlier one, not its neighbour, is there", list());
}
{
  const { p, list } = await past([["L1", 1000, "a"], ["L2", 1001, "b", 20], ["L3", 1002, "c", 40]], [["C1", 10, "a"], ["C2", 21, "b"], ["C3", 41, "c"]]);
  ok("NL-made-late", list() === "L1 L2 L3" && J(p.versions().map((v) => v.ms)) === "[10,20,40]", "versions made here only as it's opened are where their saves were, not after Cloud's", p.versions());
}
{
  const { list } = await past([["L1", 1000, "a"], ["L2", 1001, "b", 20_000], ["L3", 1002, "c", 40_000]], [["C1", 10_000, "a"], ["C2", 21_000, "b"], ["C3", 30_000, "a"], ["C4", 41_000, "c"], ["C5", 60_000, "b"]]);
  ok("NL-made-late-back", list() === "L1 L2 C3 L3 C5", "…and one gone back to elsewhere is there again", list());
}
{
  const { list } = await past([["L1", 20_000, "a"], ["L2", 21_000, "b"], ["L3", 22_000, "c"]], [["C1", 21_050, "a"], ["C2", 22_050, "b"], ["C3", 23_000, "c"]]);
  ok("NL-saved-over", list() === "L1 L2 L3", "saved over here while it went to Cloud: once", list());
}
{
  const { list } = await past([["L1", 20_000, "a"], ["L2", 21_000, "b"], ["L3", 60_000, "c"]], [["C1", 20_050, "a"], ["C2", 21_050, "b"], ["C3", 22_500, "a"], ["C4", 60_050, "c"]]);
  ok("NL-back-elsewhere", list() === "L1 L2 C3 L3", "gone back to on another device just after: there again", list());
}
{
  const { list } = await past([["L1", 20_000, "a"], ["L2", 1000_000, "b", 21_000], ["L3", 60_000, "c"]], [["C1", 19_990, "a"], ["C2", 20_990, "b"], ["C3", 22_500, "a"], ["C4", 60_050, "c"]]);
  ok("NL-back-elsewhere-late", list() === "L1 L2 C3 L3", "…also after one whose place was Cloud's", list());
}
{
  const { list } = await past([["L1", 10_000, "a"], ["L2", 20_000, "b"]], [["C1", 11_000, "a"], ["C2", 21_000, "b"], ["C3", 22_500, "a"]]);
  ok("NL-back-soon", list() === "L1 L2 C3", "gone back at once, after Cloud had the one between: there again", list());
}
{
  // (a file from before cells had ids: another each time it's read)
  let id = 0;
  const { p, list } = await past([["L1", 10, "a"], ["L2", 30, "b"]], [["C0", 5, "z"], ["C1", 11, "a"], ["C2", 31, "b"]], false, (_n, t) => ({ mode: "python", cells: [{ id: `new${++id}`, code: t }] }));
  ok("NL-no-ids", list() === "C0 L1 L2", "cells without ids in Cloud's file: one that says the same is there once", list());
  const d = await p.docAt("cloud:C2");
  ok("NL-no-ids-head", p.isHead(d, true) && !p.isHead(d), "…and it's what the newest says, not that one cell for cell", d);
}
{
  const now = [{ id: "a", code: "x=2", outputs: ["2"], n: 1 }, { id: "b", code: "print(7)", outputs: ["7"], n: 2 }, { id: "t", type: "markdown", code: "text" }, { id: "d", code: "print(7)", outputs: ["7 too"], n: 4 }];
  const old = [{ id: "n1", code: "x=1" }, { id: "n2", code: "print(7)" }, { id: "n3", type: "markdown", code: "text" }, { id: "n4", code: "print(7)" }, { id: "n5", code: "print(7)" }], back = cellsBack(old, now, new Set(old.map((c) => c.id)));
  ok("NL-no-ids-output", J(back.map((c) => [c.id, c.outputs?.[0] ?? null])) === J([["n1", null], ["b", "7"], ["t", null], ["d", "7 too"], ["n5", null]]), "gone back to a version without ids: a cell that says the same keeps its output, each one once", back);
  ok("NL-ids-output", J(cellsBack([{ id: "b", code: "print(7)" }, { id: "a", code: "x=1" }, { id: "z", code: "print(7)" }], now).map((c) => c.outputs?.[0] ?? null)) === J(["7", null, null]), "…with ids: by them alone");
}
{
  // (as files: the same text twice, the first pair deleted since and another put last)
  const file = (cells, minor = 5) => J({ cells: cells.map(([id, source, out]) => ({ cell_type: "code", ...(minor === 5 ? { id } : {}), metadata: {}, execution_count: 1, source, outputs: out ? [{ output_type: "stream", name: "stdout", text: out }] : [] })), metadata: {}, nbformat: 4, nbformat_minor: minor });
  const was = [["a1", "x=1"], ["a2", "print(x)", "1\n"], ["b1", "x=2"], ["b2", "print(x)", "2\n"]], is = [...was.slice(2), ["c1", "x=3"], ["c2", "print(x)", "3\n"]];
  const { p } = await past([["L1", 30, "z"]], [["C1", 10, file(was)], ["C2", 11, file(was, 4)]], false, (_n, t) => fromNbformat(JSON.parse(t)));
  const now = fromNbformat(JSON.parse(file(is))).cells, outs = (cells) => cells.map((c) => [c.id, /\d/.exec(J(c.outputs?.map((x) => x.text ?? x) ?? ""))?.[0] ?? null]);
  const d = await p.docAt("cloud:C1"), back = cellsBack(d.cells, now, d.made);
  ok("NL-own-ids", J(outs(back)) === J([["a1", null], ["a2", "1"], ["b1", null], ["b2", "2"]]), "gone back to one of Cloud's with ids: each cell is itself again, with its own output, not another's of the same text", outs(back));
  // (the versions made here have no outputs)
  const here = cellsBack(fromNbformat(JSON.parse(file(was))).cells.map((c) => ({ ...c, outputs: [] })), now);
  ok("NL-own-ids-here", J(outs(here)) === J([["a1", null], ["a2", null], ["b1", null], ["b2", "2"]]), "…and to one made here: no cell gets another's output", outs(here));
  const e = await p.docAt("cloud:C2"), one = outs(cellsBack(e.cells, now, e.made));
  ok("NL-ids-one-side", d.made.size === 0 && e.made.size === 4 && J(one.map((x) => x[1])) === J([null, "1", null, "2"]) && one[2][0] === "b1", "…and to one of a file without ids: by their text, each with the output the file has", one);
}
{
  // (large ones: read only when they're looked at)
  const big = PAST.read + 1, { p, reads, list } = await past([["L1", 10, "a"], ["L2", 30, "b"]], [["C1", 11, "a", big], ["C2", 31, "b", big]]);
  ok("NL-large", list() === "L1 C1 L2 C2" && !reads.length, "large ones aren't read as they're found", [list(), reads]);
  await p.docAt("cloud:C1");
  ok("NL-looked-large", list("cloud:C1") === "L1 C1 L2 C2", "one looked at that turns out to be its neighbour stays while it is", list("cloud:C1"));
  ok("NL-left-large", list("L2") === "L1 L2 C2", "…and is there once after", list("L2"));
}
{
  const { list, next } = await past([["L1", 20, "b"], ["L2", 30, "c"]], [["C1", 10, "a"], ["C2", 12, "a"]], true);
  await next();
  ok("NL-first-found", list("cloud:C2") === "C2 L1 L2", "Cloud's come one by one, the newest first", list("cloud:C2"));
  await next(); await next();
  ok("NL-looked-found", list("cloud:C2") === "C2 L1 L2", "an older one that is the same, found while this one is looked at, doesn't take its place", list("cloud:C2"));
  ok("NL-left-found", list("L1") === "C1 L1 L2", "…it does once it isn't", list("L1"));
}
{
  const half = PAST.read, many = Array.from({ length: 40 }, (_, i) => [`C${i}`, i, `v${i}`, half]), { p, reads } = await past([["L", 100, "x"]], many);
  await turn();
  ok("NL-bytes", reads.length === Math.floor(PAST.readAll / half) && p.versions().length === 41, "no more is read as they're found than its bound, and all are listed", [reads.length, p.versions().length]);
}
console.log(failures ? `${failures} of ${n} FAILED` : `all ${n} passed`);
process.exit(failures ? 1 : 0);
