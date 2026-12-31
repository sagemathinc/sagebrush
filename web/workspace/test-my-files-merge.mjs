// ci: web-sync.15 order=255 runner=bun
// A file of My files changed in two browsers since both had it alike (merge-both.ts, cloud-volume.ts's `merge`):
//   - rows: what is put together, for text and notebooks, and what is left as two files;
//   - lines drawn from a few texts, so that many are alike: against every one of the shortest ways to see each side's change,
//     each put together by a program of its own, and against the places the lines were really changed at;
//   - a sync cut short right after it put a file together, and what is done to the file before the next one;
//   - the page closed at each write to its storage and each change of a file, and an edit after it;
//   - two browsers at random, their record as text and in IndexedDB, on a volume in memory (a seed gives the same run every time): lines typed and deleted, cells
//     typed, run, added and removed, files deleted; a second tab, requests that fail before or after they were done, pages
//     closed at any wait and opened again. At rest both have the same files, the volume's; every text a person typed and
//     nobody deleted is in one of them; and in a file no copy was made of, nothing deleted is back;
//   - faults planted in it, which those rounds must catch.
//   bun web/workspace/test-my-files-merge.mjs        (SEED=<n> ROUNDS=1: one round again)
import { VolumeSync, sha256 } from "./cloud-volume.ts";
import { CloudError } from "./cloud-client.ts";
import { mockCore } from "./cloud-core-mock.ts";
import { lacking, mergeBoth } from "./merge-both.ts";
import { RecordStore } from "./record-store.ts";
import { fakeIndexedDB, KeyRange } from "./fake-idb.mjs";
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { mergeLines } from "./merge-lines.ts";
import { mergeText } from "./review/merge3.ts";
import { canonical } from "../board/doc.ts";
// (what cuts a sync short here: an error of the whole device. One of a single file only leaves that file out, and the sync goes on)
const diskFull = () => new DOMException("the disk is full", "QuotaExceededError");

globalThis.IDBKeyRange = KeyRange;
const J = JSON.stringify, enc = new TextEncoder(), dec = new TextDecoder();
let checks = 0, fails = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail === undefined ? "" : "  " + J(detail)?.slice(0, 900))); } };

// ---- rows
const both = (path, ...three) => { const r = mergeBoth(path, ...three.map((x) => (typeof x === "string" ? enc.encode(x) : x))); return r && dec.decode(r.bytes); };
const cell = (id, code, o = {}) => ({ id, type: "code", code, outputs: o.out ? [{ output_type: "stream", name: "stdout", text: o.out }] : [], n: o.n ?? null });
const book = (cells, more = {}) => toIpynb({ mode: "python", ...more, cells });
const brief = (t) => t && fromFile("n.ipynb", t).cells.map((c) => `${c.id}:${c.code}:${(c.outputs ?? []).map((o) => [o.text].flat().join("")).join("")}`).join(" / ");
{
  const t = "1\n2\n3\n4\n5\n";
  ok(both("a.txt", t, "1\nmine\n3\n4\n5\n", "1\n2\n3\n4\ntheirs\n") === "1\nmine\n3\n4\ntheirs\n", "text: a line changed here, another there: both");
  ok(both("a.txt", t, "0\n" + t, t + "6\n") === "0\n" + t + "6\n", "text: a line added at each end: both");
  ok(both("a.txt", t, "1\nmine\n3\n4\n5\n", "1\ntheirs\n3\n4\n5\n") === null, "text: one line changed on both sides: two files");
  ok(both("a.txt", t, "1\nmine\n3\n4\n5\n", "1\n2\ntheirs\n4\n5\n") === null, "text: lines side by side: two files");
  ok(both("a.txt", t, t + "mine\n", t + "theirs\n") === null, "text: both added at the end, which comes first isn't known: two files");
  ok(both("a.txt", t, "1\nsame\n3\n4\n5\n", "1\nsame\n3\n4\n5\nmore\n") === null, "text: the same change on both, once or twice isn't known: two files");
  ok(both("a.txt", "0\n".repeat(8), "1\n0\n1\n0\n0\n0\n0\n0\n", "1\n0\n0\n0\n0\n1\n0\n0\n") === null, "text: lines all alike, one changed on each side: two files");
  ok(both("a.txt", "a\n\n\n\nb\n", "a\n\n\n\n\nb\n", "a\n\n\nb\n") === null, "text: an empty line added among others here, one taken out there: two files");
  ok(both("a.txt", "a {\n}\n}\nb\nc\n", "a {\n}\nb\nc\n", "a {\n}\n}\nb\nC\n") === "a {\n}\nb\nC\n", "text: one of two alike taken out here, a line further on changed there: both");
  ok(both("a.txt", t, "1\n3\n4\n5\n", "1\n2 changed\n3\n4\n5\n") === null, "text: a line deleted here and changed there: two files");
  ok(both("a.txt", t.replaceAll("\n", "\r\n"), "0\r\n" + t.replaceAll("\n", "\r\n"), t.replaceAll("\n", "\r\n") + "6") === "0\r\n" + t.replaceAll("\n", "\r\n") + "6", "text: its line ends as they were, and none at the end");
  { const r = mergeBoth("a.txt", ...["\ufeff" + t, "\ufeff" + t + "6\n", "\ufeff" + t.replace("2", "two")].map((x) => enc.encode(x)));
    ok(r && J([...r.bytes]) === J([...enc.encode("\ufeff" + t.replace("2", "two") + "6\n")]), "text: a byte order mark stays", r && [...r.bytes]); }
  ok(both("a.bin", new Uint8Array([0, 1, 10, 2]), new Uint8Array([0, 9, 10, 2]), new Uint8Array([0, 1, 10, 3])) === null, "bytes that aren't text: two files");
  ok(both("a.bin", new Uint8Array([255, 10, 2]), new Uint8Array([254, 10, 2]), new Uint8Array([255, 10, 3])) === null, "…nor UTF-8: two files");
  ok(both("a.txt", "x\0\n2\n3\n", "x\0\n2\n3!\n", "y\0\n2\n3\n") === null, "bytes that only look like lines: two files");
  const j = (o) => J(o, null, 1);
  for (const p of ["a.json", "a.geojson", "a.txt"]) ok(both(p, j({ a: 1, b: 2, c: 3 }), j({ a: 9, b: 2, c: 3 }), j({ a: 1, b: 2, c: 8 })) === null, "JSON, whatever its name: two files", p);
  ok(both("a.jsonl", '{"a":1}\n{"b":1}\n{"c":1}\n', '{"a":2}\n{"b":1}\n{"c":1}\n', '{"a":1}\n{"b":1}\n{"c":2}\n') === null, "JSON lines: two files");
  const a = cell("a", "x = 1", { out: "1", n: 1 }), b = cell("b", "y = 2", { out: "2", n: 2 }), base = book([a, b]);
  ok(brief(both("d/n.ipynb", base, book([cell("a", "x = 10", { out: "10", n: 3 }), b]), book([a, cell("b", "y = 20", { out: "20", n: 3 })]))) === "a:x = 10:10 / b:y = 20:20", "a notebook: a cell changed and run in each browser: both, each with its output", brief(both("d/n.ipynb", base, book([cell("a", "x = 10", { out: "10", n: 3 }), b]), book([a, cell("b", "y = 20", { out: "20", n: 3 })]))));
  ok(brief(both("n.ipynb", base, book([a, cell("m", "mine"), b]), book([a, b, cell("t", "theirs")]))) === "a:x = 1:1 / m:mine: / b:y = 2:2 / t:theirs:", "a notebook: a cell added in each: both");
  ok(both("n.ipynb", base, book([cell("a", "x = 10"), b]), book([cell("a", "x = 11"), b])) === null, "a notebook: one line of a cell changed in both: two files");
  {
    const code = "a\nb\nc\nd", at = (c, o = {}, id = "a") => book([cell(id, c, o), cell("b", "y = 2", { out: "2", n: 2 })]), was = at(code, { out: "old", n: 1 }), mine = at("A\nb\nc\nd", { out: "mine", n: 3 }), theirs = at("a\nb\nc\nD", { out: "theirs", n: 3 });
    const of = (...x) => mergeBoth("n.ipynb", ...x.map((t) => enc.encode(t))), one = of(was, mine, theirs), c = one && fromFile("n.ipynb", dec.decode(one.bytes)).cells;
    ok(one?.keepCopy && brief(dec.decode(one.bytes)) === "a:A\nb\nc\nD: / b:y = 2:2" && c[0].n == null, "a notebook: two lines of one cell, one changed in each: both, with no result, and this side's notebook is to be kept too", c);
    const back = of(was, theirs, mine);
    ok(back && dec.decode(back.bytes) === dec.decode(one.bytes), "…the same from the other side");
    ok(!("keepCopy" in of(was, mine, at(code, { out: "old", n: 1 }).replace("y = 2", "y = 3"))), "…two cells, one changed in each: no copy");
    ok(both("n.ipynb", was, at("A\nb\nc\nd"), at("a\nB\nc\nd")) === null, "…two lines beside each other: two files");
    ok(both("n.ipynb", was, at("A\nb\nc\nd"), at("A\nb\nc\nd\ne")) === null, "…the same change in both, and one more: two files");
    ok(both("n.ipynb", was, at("A\nb\nc\nd"), book([cell("b", "y = 2", { out: "2", n: 2 })])) === null && both("n.ipynb", was, at("A\nb\nc\nd"), at(code, { out: "again", n: 7 })) === null, "…the other side deleted it, or ran it as it was: two files");
    const typed = (t, x) => { const j = JSON.parse(t); Object.assign(j.cells[0].metadata, x); return JSON.stringify(j); };
    const tags = (r) => r && fromFile("n.ipynb", r).cells[0].metadata?.tags;
    ok(J(tags(both("n.ipynb", was, typed(mine, { tags: ["m"] }), theirs))) === J(["m"]) && J(tags(both("n.ipynb", was, mine, typed(theirs, { tags: ["t"] })))) === J(["t"]) && both("n.ipynb", was, typed(mine, { tags: ["m"] }), typed(theirs, { tags: ["t"] })) === null, "…a tag of one side is there too; another on each: two files");
    // (its mark of a failed run goes with the result, and leaves nothing: the next run's time is in the file)
    const failed = (t) => typed(t, { sagebrush: { failed: true } }), done = both("n.ipynb", failed(was), failed(mine), failed(theirs)), again = done && fromFile("n.ipynb", done);
    if (again) again.cells[0].ms = 10;
    ok(again && !("sagebrush" in (JSON.parse(done).cells[0].metadata ?? {})) && JSON.parse(toIpynb(again)).cells[0].metadata.sagebrush?.ms === 10, "…its last run had failed: that mark goes, and the next run's time is kept", done);
    // (line ends of Windows, in all three or in the first alone)
    const crlf = (t) => { const j = JSON.parse(t); j.cells[0].source = j.cells[0].source.join("").replaceAll("\n", "\r\n").split(/(?<=\n)/); return JSON.stringify(j); };
    for (const [m, th, how] of [[crlf(mine), crlf(theirs), "in all"], [mine, theirs, "before"], [typed(mine, { tags: ["m"] }), crlf(theirs), "before and there, a tag here"]]) {
      const x = both("n.ipynb", crlf(was), m, th);
      ok(brief(x)?.startsWith("a:A\nb\nc\nD: / "), "…with Windows line ends " + how + ": as one too", x && brief(x));
    }
  }
  ok(both("n.ipynb", base, book([b]), book([cell("a", "x = 11"), b])) === null, "a notebook: a cell deleted here and changed there: two files");
  ok(brief(both("n.ipynb", base, book([cell("a", "x = 1", { out: "first", n: 3 }), b]), book([cell("a", "x = 1", { out: "second", n: 9 }), b]))) === "a:x = 1:first / b:y = 2:2", "a notebook: one cell run in both, its code the same: this browser's result, sent later (the other is in the versions)");
  ok(both("n.ipynb", base, book([cell("a", "x = 10"), b]), book([cell("a", "x = 1", { out: "again", n: 3 }), b])) === null, "a notebook: a cell changed here and run there: two files");
  ok(brief(both("n.ipynb", base, book([b, a]), book([cell("a", "x = 11"), b]))) === "b:y = 2:2 / a:x = 11:", "a notebook: a cell moved here and changed there: both");
  ok(brief(both("n.ipynb", base, book([cell("a", "x = 11"), b]), book([b, a]))) === "b:y = 2:2 / a:x = 11:", "…and the other way round");
  ok(both("n.ipynb", base, book([cell("p", "other"), cell("q", "book")]), book([cell("a", "x = 11"), b])) === null && both("n.ipynb", base, book([cell("p", "other")]), book([a, b, cell("t", "theirs")])) === null
    && both("n.ipynb", base, book([a, b, cell("t", "theirs")]), book([cell("p", "other")])) === null, "a notebook that is another one as a whole on one side: two files");
  ok(both("n.ipynb", base, "{", book([a])) === null, "a notebook that can't be read: two files");
  // (what both were made from isn't known: each came by another way)
  const ran = (x, y) => book([cell("a", "x = 1", { out: x, n: x ? 1 : null }), cell("b", "y = 2", { out: y, n: y ? 2 : null })]);
  ok([[ran("one", ""), ran("", "two")], [ran("one", ""), ran("one", "two")], [ran("one", "two"), ran("", "")]].every(([x, y], i) => [[x, y], [y, x]].every((two) => brief(both("n.ipynb", null, ...two)) === "a:x = 1:one / b:y = 2:two")), "nothing known of before, a notebook with the same cells: one, with the results of the side that has any");
  ok(both("n.ipynb", null, ran("mine", ""), ran("theirs", "also")) === null && both("n.ipynb", null, ran("theirs", "also"), ran("mine", "")) === null, "…a cell with other results on each side, which are newer isn't known: two files");
  { const it = (o, more = {}) => book([{ ...cell("a", "f()"), n: o?.execution_count ?? null, outputs: o ? [o] : [], ...more }]), v = (n, x = "7", md = {}) => ({ output_type: "execute_result", execution_count: n, data: { "text/plain": x, "text/html": "<b>7</b>" }, metadata: md });
    const turned = { metadata: {}, data: { "text/html": "<b>7</b>", "text/plain": "7" }, execution_count: 1, output_type: "execute_result" }, one = (x, y) => [[x, y], [y, x]].map((two) => both("n.ipynb", null, ...two));
    for (const [what, x, y] of [["run once more", it(v(1)), it(v(2))], ["its number alone", it(v(1)), it(v(2), { n: 1 })], ["its fields in another order", it(v(1)), it(turned)]])
      ok(one(x, y).every((r) => r !== null && JSON.parse(r).cells[0].outputs[0].data["text/plain"] === "7"), `…the same result on each side, ${what}: one`, one(x, y));
    ok(one(it(v(1)), it(v(2))).every((r) => r !== null && JSON.parse(r).cells[0].execution_count === 2 && J(JSON.parse(r).cells[0].outputs) === J(JSON.parse(it(v(2))).cells[0].outputs)), "…the one with the higher number, as it was, whichever side has it", one(it(v(1)), it(v(2))));
    const timed = (t) => it(v(1), { metadata: { tags: ["k"], execution: { "iopub.execute_input": t }, ExecuteTime: { start_time: t }, executionInfo: { timestamp: t }, outputId: t } });
    ok(one(timed("1"), timed("2")).every((r) => r !== null) && one(timed("1"), it(v(1), { metadata: { tags: ["other"] } })).every((r) => r === null), "…with another time of the run and another output's id in its metadata: one; with another tag: two files");
    for (const [what, x, y] of [["another value", it(v(1)), it(v(1, "8"))], ["another field", it(v(1)), it(v(1, "7", { isolated: true }))], ["two outputs in another order", it(null, { outputs: [v(1), v(1, "8")] }), it(null, { outputs: [v(1, "8"), v(1)] })]]) ok(one(x, y).every((r) => r === null), `…${what}: two files`, one(x, y));
    const failed = it(null, { metadata: { sagebrush: { failed: true } } }), marks = (r) => r && JSON.parse(r)?.cells[0].metadata?.sagebrush?.failed;
    ok(one(failed, it(v(1))).every((r) => r === null) && one(failed, it(null)).every((r) => marks(r) === true), "…a run that failed without a word is a result too: two files beside another, and it stays beside none", [one(failed, it(v(1))), one(failed, it(null))]); }
  ok([book([b, a]), book([a]), book([cell("a", "x = 2"), b]), book([a, b], { mode: "sage" })].every((x) => both("n.ipynb", null, base, x) === null) && both("a.txt", null, "1\n", "1\n2\n") === null, "…other cells, another order or another kernel, or no notebook: two files");
  const was = (mine, x) => !!lacking("n.ipynb", enc.encode(mine))?.(enc.encode(x));
  const failed = book([{ ...cell("a", "x = 1"), metadata: { sagebrush: { failed: true } } }, cell("b", "y = 2")]);
  ok(was(ran("", ""), ran("1", "2")) && was(ran("", ""), ran("", "")), "a notebook without results is an earlier one with them");
  ok(!was(ran("1", ""), ran("1", "2")) && !was(failed, ran("1", "2")) && !was(ran("", ""), book([cell("a", "x = 9"), cell("b", "y = 2")])) && !lacking("a.txt", enc.encode("1")), "…not one with a result of its own, or a run that failed, nor of other cells");
  // (a run that prints nothing, by a kernel that gives no time: only its count. One that is the cell's place, where there was
  //  none, is what opening a notebook leaves)
  const x1 = (n) => book([cell("a", "x = 1", { n }), b]), x3 = (n) => book([cell("a", "x = 3", { n }), b]);
  for (const [was, now] of [[null, 7], [5, 1], [5, 6]]) ok(both("n.ipynb", x1(was), x3(was), x1(now)) === null && both("n.ipynb", x1(was), x1(now), x3(was)) === null, "a notebook: a cell changed on one side, and run without a word on the other: two files", [was, now]);
  ok([[x3(null), x1(1)], [x1(1), x3(null)]].every((two) => brief(both("n.ipynb", x1(null), ...two)) === "a:x = 3: / b:y = 2:2"), "…only opened on the other, which numbers its cells by their places: the change");
  ok(brief(both("n.ipynb", book([cell("a", "x = 1", { n: 1 }), cell("b", "y = 2", { n: 2 })]), book([cell("m", "mine", { n: 1 }), cell("a", "x = 1", { n: 2 }), cell("b", "y = 2", { n: 3 })]), book([cell("a", "x = 1", { n: 1 }), cell("b", "y = 20", { n: 2 })]))) === "m:mine: / a:x = 1: / b:y = 20:", "…but cells numbered by their places, one added above: both");
  const meta = (more) => J({ ...JSON.parse(base), metadata: { ...JSON.parse(base).metadata, ...more } }), md = (x) => x && JSON.parse(x).metadata;
  { const ab = both("n.ipynb", base, meta({ title: "trial" }), meta({ tag: null })), ba = both("n.ipynb", base, meta({ tag: null }), meta({ title: "trial" }));
    ok(ab !== null && ab === ba && md(ab).title === "trial" && md(ab).tag === null && "tag" in md(ab), "a notebook: a field added on each side, one of them null: both, whichever side it is", [md(ab), md(ba)]); }
  { const sb = JSON.parse(base).metadata.sagebrush ?? {}, one = meta({ sagebrush: { ...sb, seed: 11 } }), two = meta({ sagebrush: { ...sb, seed: 7 } }), r = both("n.ipynb", base, one, two);
    ok(r !== null && r === both("n.ipynb", base, two, one), "…the seed of its random numbers, made on each side: one of them, whichever side it is", [md(r)]); }
  ok(both("n.ipynb", base, meta({ tag: 1 }), meta({ tag: 2 })) === null && both("n.ipynb", meta({ tag: 1 }), meta({ tag: null }), meta({ tag: 2 })) === null, "…one field changed on both sides: two files");
  const node = (id, text, x = 0) => ({ id, type: "text", text, x, y: 0, width: 100, height: 50 }), board = (...nodes) => canonical({ nodes, edges: [] });
  ok(both("b.board.json", board(node("a", "one"), node("b", "two")), board(node("a", "ONE"), node("b", "two")), board(node("a", "one"), node("b", "two", 40))) === null, "a board: two files");
}

// ---- two browsers at random
function memClient() {
  const objects = new Map(), bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  let head = { generation: 0, snapshot: null, index: [] }, pushes = 0, key = null, config = null;
  const stale = () => new CloudError(409, "conflict", "HEAD moved", head);
  return {
    /** the data of a file that was `text` is no longer kept */
    gone(text, status) { let n = 0; for (const [id, b] of objects) if (dec.decode(b) === "D" + text) { objects.set(id, status); n++; } return n; },
    async createVolume(o) { config = bytes(o.config); key = bytes(o.key); return { vid: "a".repeat(26) }; },
    async keys() { return ["0".repeat(64)]; },
    async head() { return head; },
    async push(_v, base) { if (base !== head.generation) throw stale(); return { push_id: "p" + ++pushes, lease_ms: 60000 }; },
    async renew() { return { lease_ms: 60000 }; },
    async putObject(_v, _p, name, b) { objects.set(name, b); },
    async commit(_v, c) { if (c.base_generation !== head.generation) throw stale(); head = { generation: head.generation + 1, snapshot: c.snapshot, index: c.index }; return { generation: head.generation }; },
    async read(_v, kind, id) { if (kind === "config") return config; if (kind === "keys") return key; const o = objects.get(id) ?? 404; if (typeof o === "number") throw new CloudError(o, "missing", id); return o; },
  };
}
// ---- lines drawn from a few texts, a few changes on each side
{
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; };
  /** every shortest way from `b` to `x`: for each line of b its place in x, or -1 */
  const ways = (b, x) => {
    const memo = new Map(), best = (i, j) => {
      if (i === b.length || j === x.length) return 0;
      const k = i * 100 + j;
      if (!memo.has(k)) memo.set(k, Math.max(best(i + 1, j), best(i, j + 1), b[i] === x[j] ? 1 + best(i + 1, j + 1) : 0));
      return memo.get(k);
    };
    const out = [], go = (i, j, way) => {
      if (i === b.length) return void out.push(way);
      if (best(i + 1, j) === best(i, j)) go(i + 1, j, [...way, -1]);
      for (let at = j; at < x.length; at++) if (b[i] === x[at] && 1 + best(i + 1, at + 1) === best(i, j)) go(i + 1, at + 1, [...way, at]);
    };
    go(0, 0, []);
    return out;
  };
  /** both sides' changes made to `b`, each as `way` says; null: at one place, or at two that touch */
  const by = (b, sides) => {
    const spots = sides.map(({ x, way }) => {
      const put = b.map(() => []).concat([[]]), at = new Set();
      let to = 0;
      for (let i = 0; i <= b.length; i++) {
        const next = i === b.length ? x.length : way[i];
        if (next === -1) { at.add(i); at.add(i + 1); continue; }
        // (what was put in before this line: after the last one taken out, or right there)
        if (next > to) { let g = i; while (g > 0 && way[g - 1] === -1) g--; for (let k = to; k < next; k++) put[g].push(x[k]); at.add(g); }
        to = next + 1;
      }
      return { put, at, way };
    });
    if ([...spots[0].at].some((p) => spots[1].at.has(p))) return null;
    return b.concat([null]).flatMap((l, i) => [...spots[0].put[i], ...spots[1].put[i], ...(l === null || spots.some((s) => s.way[i] === -1) ? [] : [l])]);
  };
  const text = (l) => l.map((x) => x + "\n").join(""), count = { merged: 0, asked: 0, real: 0, moved: 0 }, wrong = [];
  const lines = (seed, merge) => {
    const random = rng(seed), of = ["", "}", "x", "y"].slice(0, 2 + Math.floor(random() * 3)), some = () => of[Math.floor(random() * of.length)];
    const b = Array.from({ length: 2 + Math.floor(random() * 9) }, some);
    const sides = [0, 1].map(() => {
      // (each line of b's where it went to, as it was really changed)
      let l = b.map((t, i) => ({ t, i }));
      for (let n = 1 + Math.floor(random() * 2); n > 0; n--) {
        const at = Math.floor(random() * (l.length + 1)), how = random();
        if (how < 0.5 || at === l.length) l.splice(at, 0, { t: some(), i: -1 });
        else if (how < 0.8) l.splice(at, 1);
        else l.splice(at, 1, { t: some(), i: -1 });
      }
      const x = l.map((o) => o.t), all = ways(b, x), real = b.map((_, i) => l.findIndex((o) => o.i === i));
      return { x, all, real, short: all.some((w) => J(w) === J(real)) };
    });
    const got = merge(text(b), text(sides[0].x), text(sides[1].x)), say = (what) => ({ seed, what, b, mine: sides[0].x, theirs: sides[1].x, got });
    const each = new Set(sides[0].all.flatMap((v) => sides[1].all.map((w) => J(by(b, [{ x: sides[0].x, way: v }, { x: sides[1].x, way: w }])))));
    if (got === null) { count.asked++; return null; }
    count.merged++;
    if (each.size !== 1 || J(text(JSON.parse([...each][0]) ?? ["?"])) !== J(got)) return say("another way to see the changes gives " + [...each].join(" or "));
    // (what was really done, where it is one of those ways: a line taken out and typed again elsewhere can't be told)
    if (sides.every((s) => s.short)) { count.real++; const r = by(b, sides.map((s) => ({ x: s.x, way: s.real }))); if (!r || text(r) !== got) return say("by the places really changed: " + J(r)); }
    // (looked at in the narrowest table first: nothing outside a row of it is read)
    if ([0, 1, 2].some((first) => merge(text(b), text(sides[0].x), text(sides[1].x), first) !== got)) return say("not the same when less is looked at first");
    return got === merge(text(b), text(sides[1].x), text(sides[0].x)) ? null : say("not the same from the other side");
  };
  for (let seed = 1; seed <= 20000; seed++) { const w = lines(seed, mergeLines); if (w) wrong.push(w); }
  console.log("lines from a few texts: " + J(count));
  ok(!wrong.length, wrong.length + " wrong", wrong[0]);
  ok(count.merged > 1000 && count.real > 1000 && count.asked > 1000, "put together, and left as two, often enough", count);
  // (planted: the places of one shortest way alone, as another merge of lines here has it)
  let caught = 0;
  for (let seed = 1; seed <= 3000 && !caught; seed++) if (lines(seed, (...three) => { const r = mergeText(...three); return r.conflicts ? null : r.parts.map((p) => p.text).join(""); })) caught = seed;
  ok(caught > 0, "planted, and not caught: a change counts at one of its places only");
  // (long texts)
  const long = Array.from({ length: 50000 }, (_, i) => (i % 3 ? "}" : "line " + i)), t0 = Date.now();
  const r = mergeLines(text(long), text(["first", ...long]), text([...long.slice(0, 40000), ...long.slice(40003)]));
  ok(r === text(["first", ...long.slice(0, 40000), ...long.slice(40003)]), "50,000 lines", r?.length);
  console.log(`50,000 lines: ${Date.now() - t0} ms`);
  ok(mergeLines(text(long), text(long.map((l) => l + "!")), text(["first", ...long])) === null, "every line of them changed: two files, not a page that hangs");
  // (as many lines more on one side as the table can tell, and more than that: right, or two files)
  for (const n of [65533, 65534, 65535, 65536, 70000, 300000]) {
    const more = Array.from({ length: n }, (_, i) => i + 1).join("\n");
    ok([["5", more], [more, "5"]].every((two) => mergeLines("price\n", ...two.map((x) => "price\n" + x)) === null), n + " lines added on one side, and one there on the other: two files");
    const both = [mergeLines("a\nb\n", "A\nb\n", "a\nb\n" + more), mergeLines("a\nb\n", "a\nb\n" + more, "A\nb\n")];
    ok(both.every((x) => x === (n <= 65534 ? "A\nb\n" + more : null)), n + " lines added on one side, another changed on the other: both, or two files", both.map((x) => x?.slice(0, 20)));
    ok(mergeLines(more, more, "x\n") === null || mergeLines(more, more, "x\n") === "x\n", n + " lines gone: right, or two files");
  }
  ok(mergeLines("", "", "a\n") === "a\n" && mergeLines("a", "a", "") === "" && mergeLines("a\nb\nc", "A\nb\nc", "a\nb\nC") === "A\nb\nC", "nothing on a side, and a last line without an end");
}
// ---- the page closed at each write to its storage and each change of a file: what the person does then is never undone
//      without a word, nor put together with what it wasn't made from
{
  const B = "0\n1\n2\n3\n4\n5\n", M = "0\n1\n2\n3\n4\nB\n5\n", T = "0\n1\nA\n2\n3\n4\n5\n", R = "0\n1\nA\n2\n3\n4\nB\n5\n", T2 = T.replace("0\n", "0\nA2\n");
  const own = (l) => (t) => t && l.reduce((x, f) => f(x), t), out = (x) => (t) => t.replace(x + "\n", "");
  const acts = {
    nothing: (t) => t, "its line out": own([out("A")]), "both lines out": own([out("A"), out("B")]), "own line out": own([out("B")]),
    "a line more": own([(t) => t.replace("5\n", "5\n6\n")]), "its line out, and one more": own([out("A"), (t) => t.replace("5\n", "5\n6\n")]),
    "the 0 back, and one more": own([(t) => (t.includes("0\n") ? t : "0\n" + t).replace("5\n", "5\n6\n")]), "all as it was": (t) => t && B, "as Cloud has it": (t) => t && T, deleted: () => null,
  };
  const DEAD = Symbol("closed"), never = () => new Promise(() => {});
  /** what `merge` says two sides are, or both */
  const right = (was, x, there) => (x === null ? [null] : x === there || x === was ? [there] : there === was ? [x] : [mergeLines(was, x, there) ?? null]);
  const at = async (stop, act, { mine, there, again, meanwhile, away, still }) => {
    const typed = meanwhile;
    const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), dev = {};
    let left = Infinity, dead = false, close;
    const closed = new Promise((r) => (close = () => { dead = true; r(DEAD); }));
    const step = () => { if (!dead && --left < 0) close(); return dead; };
    const open_ = async (name) => {
      const d = (dev[name] ??= { files: new Map(), m: new Map() }), { files, m } = d, live = name === "b" && !d.again, is = async (p) => (files.has(p) ? sha256(files.get(p)) : null), gone = () => live && dead;
      const change = async (f) => { if (gone()) return never(); if (live && step()) return never(); const r = f(); if (live && step()) return never(); return r; };
      const local = {
        async list() { const l = new Map(); for (const [p, b] of files) l.set(p, await sha256(b)); return l; },
        sha: is, async read(p) { return files.get(p); },
        async write(p, b, expect) { if (live && !gone() && meanwhile && dec.decode(b) === R) { files.set(p, enc.encode(meanwhile)); meanwhile = null; } if ((await is(p)) !== expect) return false; return change(() => (files.set(p, new Uint8Array(b)), true)); },
        async remove(p, expect) { if ((await is(p)) !== expect) return false; return change(() => files.delete(p)); },
        async rename(from, to) { return change(() => { files.set(to, files.get(from)); files.delete(from); return "done"; }); },
      };
      const set = (k, v) => { if (gone()) return; if (live && step()) return; m.set(k, v); if (live) step(); };
      const client = Object.fromEntries(Object.entries(base).map(([k, f]) => [k, (...x) => (gone() ? never() : f(...x))]));
      d.sync = new VolumeSync(local, { vid, client, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: name, merge: mergeBoth, ...(still ? { now: () => 1e12 } : {}), store: { get: (k) => m.get(k) ?? null, set } });
      return d;
    };
    const a = await open_("a"), b = await open_("b"), put = (d, t) => (t === null ? d.files.delete("a.txt") : d.files.set("a.txt", enc.encode(t))), txt = (x) => (x ? dec.decode(x) : null);
    put(a, B); a.files.set("z.txt", enc.encode("z\n"));
    await a.sync.sync(); await b.sync.sync();
    put(a, there); a.files.set("z.txt", enc.encode("zz\n"));
    await a.sync.sync();
    put(b, mine);
    left = stop;
    const sent = (await base.head()).generation;
    const r = await Promise.race([b.sync.sync(), closed]);
    if (r !== DEAD) return "over";
    // (reopened: what is there, and what the person makes of it)
    b.again = true;
    const x = txt(b.files.get("a.txt")), y = act(x);
    const copied = [...b.files.keys()].length > 2;
    if (y !== x) put(b, y);
    // (its commit may have landed before it was closed: that is what both have then)
    const landed = (await base.head()).generation > sent;
    let head = landed ? x : there;
    if (away || again) { if (away === "renamed") a.files.set("r.txt", a.files.get("a.txt")); put(a, away ? null : again); const s = await a.sync.sync(); if (s.state !== "idle") return "a: " + J(s); head = txt(a.files.get("a.txt")); }
    const b2 = await open_("b");
    for (let i = 0; i < 2; i++) for (const d of [b2, a]) { const s = await d.sync.sync(); if (s.state !== "idle") return "not at rest: " + J(s); }
    // (renamed there: that one is there, as it was)
    if (away === "renamed") for (const d of [b2, a]) { if (![T, x].includes(txt(d.files.get("r.txt")))) return "the renamed one is gone, or another"; d.files.delete("r.txt"); }
    const all = (d) => [...d.files].filter(([p]) => p !== "z.txt").map(([, t]) => txt(t)).sort(), have = all(b2);
    if (J(have) !== J(all(a))) return "not the same on both: " + J([have, all(a)]);
    // (gone there: here as Cloud had it it's gone too; else it stays)
    if (head === null) return y === null || [there, B].includes(y) || have.includes(y) || copied ? null : "changed here, and gone";
    if (copied) return y !== x || have.includes(head) ? null : "mine was put aside, and Cloud's is gone";
    // (what is there was written by the sync when it is neither what the person had)
    const from = landed ? x : x === mine || x === typed || x === B ? B : there, want = right(from, y, head);
    if (have.length > 1) return have.includes(head) ? (y === null || (y === B && mine !== null) || have.includes(y) ? null : "the person's isn't there") : "Cloud's isn't there";
    if (y === null) return have.length === 0 || have[0] === head ? null : "deleted, and something else is there";
    // (written, and not known to be: as it was before is taken for the change not made)
    if (y === B && mine === B && have[0] === head) return null;
    // (typed just as Cloud had it: that version, which Cloud's is made from)
    if (y === there && have[0] === head) return null;
    // (nothing to put together, only brought; undone there since: what the person made of it stands, as without `merge`:
    // "a change that failed, undone there" in test-cloud-volume.mjs)
    if (mine === B && again === B && have[0] === y) return null;
    return want.includes(have[0]) ? null : `${J(x)} -> ${J(y)}, Cloud ${J(head)}: ${J(have)}, not ${J(want)}`;
  };
  const all = async () => {
    const wrong = []; let n = 0;
    for (const [what, kind] of Object.entries({
      "deleted here, a line added in Cloud": { mine: null, there: T },
      "deleted here, a line removed in Cloud": { mine: null, there: B.replace("0\n", "") },
      "both changed": { mine: M, there: T }, "both changed, and Cloud's again": { mine: M, there: T, again: T2 }, "both changed, and here once more as it's written": { mine: M, there: T, meanwhile: T.replace("A", "C") }, "both changed, and Cloud's undone": { mine: M, there: T, again: B }, "both changed, and Cloud's undone, its time too": { mine: M, there: T, again: B, still: true }, "changed in Cloud, and undone, its time too": { mine: B, there: B.replace("0\n", ""), again: B, still: true }, "both changed, a line gone in Cloud and there again": { mine: M, there: B.replace("1\n", ""), again: B },
      "both changed, and gone in Cloud": { mine: M, there: T, away: "removed" }, "both changed, and renamed in Cloud": { mine: M, there: T, away: "renamed" }, "changed in Cloud, and undone": { mine: B, there: B.replace("0\n", ""), again: B }, "changed in Cloud": { mine: B, there: B.replace("0\n", "") }, "changed in Cloud twice": { mine: B, there: B.replace("0\n", ""), again: T.replace("0\n", "") } }))
      for (const [name, act] of Object.entries(acts)) for (let stop = 0; ; stop++) {
        const r = await at(stop, act, kind);
        if (r === "over") break;
        n++;
        if (r) wrong.push(`${what}; ${name}; closed at ${stop}: ${r}`);
      }
    return { n, wrong };
  };
  const { n, wrong } = await all();
  console.log("closed at each step: " + n + " times");
  ok(n > 300 && !wrong.length, `${wrong.length} of ${n} went wrong`, wrong.slice(0, 5));
  for (const w of wrong.slice(0, 12)) console.log("  " + w);
}
// ---- a sync cut short right after it put a file together: what is done to that file, here or there, before the next one
//      (`full`: the store takes no more of the journal from the moment that file is written, until the sync ends; `anew`: the
//      next one is a page opened again)
const cutShort = async (then, { note = true, full = false, anew = false } = {}) => {
  const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), two = [];
  let broken = false, refuses = false, refused = 0;
  for (const name of ["a", "b"]) {
    const files = new Map(), m = new Map(), is = async (p) => (files.has(p) ? sha256(files.get(p)) : null);
    const own = {
      async list() { const out = new Map(); for (const [p, b] of files) out.set(p, await sha256(b)); return out; },
      sha: is, async read(p) { return files.get(p); },
      async write(p, b, expect) { if (broken && p === "z.txt") throw diskFull(); if ((await is(p)) !== expect) return false; files.set(p, new Uint8Array(b)); if (broken && full && p === "a.txt") refuses = true; return true; },
      async remove(p, expect) { if ((await is(p)) !== expect) return false; files.delete(p); return true; },
      async rename(from, to) { files.set(to, files.get(from)); files.delete(from); return "done"; },
    };
    const set = (k, v) => { if (refuses && k.endsWith(":pull")) { refused++; throw new Error("the store is full"); } if (note || !k.endsWith(":joined")) m.set(k, v); };
    const open_ = async () => new VolumeSync(own, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: name, merge: mergeBoth, store: { get: (k) => m.get(k) ?? null, set } });
    two.push({ sync: await open_(), open_, put: (p, t) => void (t === null ? files.delete(p) : files.set(p, enc.encode(t))), all: () => [...files].map(([p, b]) => p + ": " + dec.decode(b).trimEnd().replaceAll("\n", " ")).sort().join("; ") });
  }
  const [a, b] = two;
  a.put("a.txt", "1\n2\n3\n4\n5\n"); a.put("z.txt", "z\n");
  await a.sync.sync(); await b.sync.sync();
  a.put("a.txt", "1\nA\n2\n3\n4\n5\n"); a.put("z.txt", "zz\n");
  await a.sync.sync();
  b.put("a.txt", "1\n2\n3\n4\nB\n5\n");
  broken = true;
  const s = await b.sync.sync(), was = b.all();
  broken = refuses = false;
  if (full && !refused) return "not as this test needs it: the store refused nothing";
  if (anew) b.sync = await b.open_();
  if (s.state !== "error" || was !== "a.txt: 1 A 2 3 4 B 5; z.txt: z") return "not as this test needs it: " + s.state + " " + was;
  await then(a, b);
  for (let i = 0; i < 2; i++) for (const x of [b, a]) await x.sync.sync();
  return a.all() === b.all() ? a.all() : "not the same: " + a.all() + " / " + b.all();
};
{
  const drop = (_a, b) => b.put("a.txt", "1\n2\n3\n4\nB\n5\n");
  let r = await cutShort(() => {});
  ok(r === "a.txt: 1 A 2 3 4 B 5; z.txt: zz", "put together, then cut short: the next sync goes on", r);
  r = await cutShort(drop);
  ok(r === "a.txt: 1 2 3 4 B 5; z.txt: zz", "…the other browser's line deleted here before the next sync: it stays deleted", r);
  r = await cutShort((_a, b) => b.put("a.txt", "1\n2\n3\n4\n5\n"));
  ok(r === "a.txt: 1 2 3 4 5; z.txt: zz", "…both lines deleted here, so the file is as it was before either: it stays so", r);
  r = await cutShort((_a, b) => b.put("a.txt", null));
  ok(r === "z.txt: zz", "…the file deleted here: it stays deleted", r);
  const undo = async (a) => { a.put("a.txt", "1\n2\n3\n4\n5\n"); await a.sync.sync(); };
  r = await cutShort(undo);
  ok(r === "a.txt: 1 2 3 4 B 5; z.txt: zz", "…its line taken out again in the other browser: it isn't back", r);
  ok((await cutShort(undo, { note: false })) === "a.txt: 1 A 2 3 4 B 5; z.txt: zz", "(planted: what it was put together with isn't noted, and that line is back)");
  r = await cutShort(async (a) => { a.put("a.txt", "1\nA\n2\n3\n4\n5\n6\n"); await a.sync.sync(); });
  ok(r === "a.txt: 1 A 2 3 4 B 5 6; z.txt: zz", "…another line there: that too, once", r);
  // (the journal's line that says what that file is by now refused: the note of it stays as it was written before, and what
  //  the person makes of the file is never taken for what the sync left there)
  for (const anew of [false, true]) {
    const o = { full: true, anew }, what = `…its line refused by the store${anew ? ", in a page opened again" : ""}: `;
    r = await cutShort(() => {}, o);
    ok(r === "a.txt: 1 A 2 3 4 B 5; z.txt: zz", what + "goes on", r);
    r = await cutShort((_a, b) => b.put("a.txt", "1\n2\n3\n4\n5\n"), o);
    ok(r === "a (conflict, b).txt: 1 2 3 4 5; a.txt: 1 A 2 3 4 5; z.txt: zz", what + "both lines deleted here: both files are kept", r);
    r = await cutShort((_a, b) => b.put("a.txt", null), o);
    ok(r === "a.txt: 1 A 2 3 4 5; z.txt: zz", what + "the file deleted here: there again, as Cloud has it", r);
  }
}
// ---- one cell of a notebook edited in both browsers: put together, this browser's own notebook beside it, and said. Also with
//      one more edit here as it is written
for (const typed of [false, true]) {
  const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), two = [];
  const at = (code) => enc.encode(book([cell("a", code), cell("b", "y = 2")]));
  for (const name of ["a", "b"]) {
    const files = new Map(), m = new Map(), is = async (p) => (files.has(p) ? sha256(files.get(p)) : null), d = { files, puts: [], late: null };
    const own = {
      async list() { const out = new Map(); for (const [p, b] of files) out.set(p, await sha256(b)); return out; },
      sha: is, async read(p) { return files.get(p); },
      async write(p, b, expect) { if (d.late && p === "n.ipynb") { files.set(p, d.late); d.late = null; } if ((await is(p)) !== expect) return false; files.set(p, new Uint8Array(b)); return true; },
      async put(p, b, expect) { const r = await own.write(p, b, expect); if (r) d.puts.push(p); return r; },
      async remove(p, expect) { if ((await is(p)) !== expect) return false; files.delete(p); return true; },
      async rename(from, to) { files.set(to, files.get(from)); files.delete(from); return "done"; },
    };
    d.sync = new VolumeSync(own, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: name, merge: mergeBoth, store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) } });
    two.push(d);
  }
  const [a, b] = two, all = (d) => Object.fromEntries([...d.files].map(([p, x]) => [p, brief(dec.decode(x)).split(" / ")[0].slice(2, -1)]).sort());
  a.files.set("n.ipynb", at("1\n2\n3\n4\n5"));
  await a.sync.sync(); await b.sync.sync();
  a.files.set("n.ipynb", at("A\n2\n3\n4\n5")); await a.sync.sync();
  const mine = typed ? "1\n2\n3\n4\nB!" : "1\n2\n3\n4\nB";
  b.files.set("n.ipynb", at("1\n2\n3\n4\nB")); if (typed) b.late = at(mine);
  const s = await b.sync.sync(), copy = [...b.files.keys()].find((p) => p !== "n.ipynb"), t = await b.sync.sync(), r = await a.sync.sync();
  const want = J({ [copy]: mine, "n.ipynb": "A\n2\n3\n4\n" + mine.slice(8) });
  ok(s.state === "idle" && J(s.conflicts) === J([copy]) && /conflict/.test(copy) && J(all(b)) === want && J(all(a)) === want, "one cell edited in both" + (typed ? ", and here once more as it's written" : "") + ": as one in both browsers, with this one's own notebook as a conflict copy, said", [s, all(a), all(b)]);
  ok(b.puts.includes(copy) && b.puts.includes("n.ipynb"), "…and neither taken for one read from Cloud", b.puts);
  ok(t.state === "idle" && !t.conflicts.length && r.state === "idle" && !r.conflicts.length && b.files.size === 2, "…said once, and at rest", [t, r]);
}
// ---- a fresh name for the local file if a merge cannot finish, even when a copy was already made
{
  const start = async (o = {}) => {
    const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), two = [], at = (code, y = "y = 2", o) => enc.encode(book([cell("a", code, o), cell("b", y)]));
    for (const name of ["a", "b"]) {
      const files = new Map(), m = new Map(), is = async (p) => (files.has(p) ? sha256(files.get(p)) : null), d = { files, late: null, meanwhile: null, fail: 0, refuse: false };
      const ids = new Map(), which = (p) => files.has(p) ? ids.get(p) ?? p : null;
      d.ids = ids;
      let serial = 0, failed = false, firstCopy;
      const editCopy = () => {
        if (!firstCopy || !files.has(firstCopy)) throw new Error("missing first copy");
        files.set(firstCopy, at("copy edited"));
        firstCopy = undefined;
        failed = false;
      };
      const own = {
        async list() { const out = new Map(); for (const [p, b] of files) out.set(p, await sha256(b)); return out; },
        sha: is,
        async read(p) { return files.get(p); },
        async write(p, b, expect, ident, version, copy) {
          if (p === "n.ipynb" && (expect || failed)) {
            if (d.meanwhile) { d.meanwhile(); d.meanwhile = null; return false; }
            if (d.late || d.fail) firstCopy ??= [...files.keys()].find((q) => q !== p);
            if (d.late) { files.set(p, d.late); d.late = null; }
            if (d.fail) { d.fail--; failed = true; throw new Error("the disk is full"); }
            if (failed && o.edit === "write") editCopy();
          }
          if ((await is(p)) !== expect || (version !== undefined && version !== which(p)) || (copy && (await is(copy)) !== expect)) return false;
          // (an editor saves after the last comparison, just as the write commits)
          if (p === "n.ipynb" && firstCopy && o.edit === "commit") editCopy();
          if (ident !== undefined) ids.set(p, ident);
          files.set(p, new Uint8Array(b));
          return true;
        },
        async remove(p, expect, version) {
          if ((await is(p)) !== expect || (version !== undefined && version !== which(p))) return false;
          ids.delete(p); files.delete(p); return true;
        },
        async rename(from, to, expect) {
          if ((await is(from)) !== expect) return "changed";
          if (files.has(to)) return "taken";
          ids.set(to, which(from)); ids.delete(from);
          files.set(to, files.get(from)); files.delete(from); return "done";
        },
      };
      // (on retry, when the sync decides whether to keep the local file under a new name)
      if (o.edit === "checked") own.foreign = async (p, idents) => {
        if (failed && !idents && p === "n.ipynb") editCopy();
        return false;
      };
      if (o.identity) Object.assign(own, {
        ident: () => name + ++serial, version: async (p) => which(p),
        which: async (p, some) => !some || some.includes(which(p)) ? which(p) : null,
      });
      d.sync = new VolumeSync(own, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: name, merge: mergeBoth, pause: () => 0, store: { get: (k) => m.get(k) ?? null, set: (k, v) => { if (d.refuse && k.endsWith(":joined") && v) throw new Error("refused"); m.set(k, v); } } });
      two.push(d);
    }
    const [a, b] = two;
    a.files.set("n.ipynb", at("1\n2\n3"));
    await a.sync.sync(); await b.sync.sync();
    a.files.set("n.ipynb", at("A\n2\n3")); await a.sync.sync();
    b.files.set("n.ipynb", at("1\n2\nB", ...(o.mine ?? [])));
    if (o.late) b.late = at(...[o.late].flat());
    if (o.meanwhile) b.meanwhile = () => o.meanwhile(b, at);
    Object.assign(b, { fail: o.fail ?? 0, refuse: !!o.refuse });
    const said = [];
    for (let i = 0; i < 4; i++) { said.push(...((await b.sync.sync()).conflicts ?? [])); if (o.between) o.between(b, at); }
    b.refuse = false;
    for (const d of [a, b, a]) await d.sync.sync();
    const all = (d) => [...d.files.values()].map((x) => fromFile("n.ipynb", dec.decode(x)).cells[0].code.replaceAll("\n", " ")).sort();
    return { a: all(a), b: all(b), said: new Set(said).size, names: [...b.files.keys()], replacement: [...b.ids].find(([, id]) => id === "replacement")?.[0], whole: [a, b].map((d) => [...d.files.values()].map((x) => brief(dec.decode(x))).sort()) };
  };
  for (const [what, o, want, copies = 1] of [
    ["another edit here in the other's line as it's written: the first copy and the later edit stay", { late: "X\n2\nB" }, ["1 2 B", "A 2 3", "X 2 B"], 2],
    ["…and a save to the first copy just as Cloud's file is written: all three stay", { late: "X\n2\nB", edit: "commit" }, ["A 2 3", "X 2 B", "copy edited"], 2],
    ["the edit here taken back as it's written: the other's file alone", { late: "1\n2\n3" }, ["A 2 3"], 0],
    ["the write fails once: the earlier copy and the local file both stay", { fail: 1 }, ["1 2 B", "1 2 B", "A 2 3"], 2],
    ["…three times: the same two copies and Cloud's file", { fail: 3 }, ["1 2 B", "1 2 B", "A 2 3"], 2],
    ["the note of it refused: the first copy stays beside the local file", { refuse: true }, ["1 2 B", "1 2 B", "A 2 3"], 2],
  ]) { const r = await start(o); ok(J(r.a) === J(want) && J(r.b) === J(want) && r.said === copies, "one cell edited in both, " + what, r); }
  // (the first write fails after the copy was made. Only the copy changes on the retry)
  for (const edit of ["checked", "write", "commit"]) {
    const r = await start({ fail: 1, edit });
    ok(J(r.a) === J(["1 2 B", "A 2 3", "copy edited"]) && J(r.b) === J(r.a), "the copy edited on retry (" + edit + "): both edits and Cloud's stay", r);
  }
  // (the copy moved and another notebook with the very same bytes in its place: neither trashed nor written over)
  for (const undo of [true, false]) {
    let original;
    const r = await start({ identity: true, meanwhile: (b, at) => {
      const copy = [...b.files.keys()].find((p) => p !== "n.ipynb");
      original = copy;
      b.files.set("moved.ipynb", b.files.get(copy)); b.ids.set("moved.ipynb", b.ids.get(copy));
      b.ids.set(copy, "replacement");
      b.files.set("n.ipynb", at(undo ? "1\n2\n3" : "X\n2\nB"));
    } });
    const want = ["1 2 B", "1 2 B", "A 2 3", ...(undo ? [] : ["X 2 B"])];
    ok(r.replacement === original && r.names.includes(original) && r.names.includes("moved.ipynb") && J(r.a) === J(want) && J(r.b) === J(want),
      "a replacement with the same bytes stays when the edit is " + (undo ? "undone" : "changed again"), r);
  }
  // (the copy edited, and the notebook saved again as it was, before the two together are written: the copy doesn't keep it)
  const c = await start({ mine: ["y = 2", { out: "mine", n: 1 }], meanwhile: (b, at) => b.files.set([...b.files.keys()].find((p) => p !== "n.ipynb"), at("copy, edited")) });
  ok(c.whole.every((l) => l.length === 3 && l.some((x) => x.includes("copy, edited")) && l.some((x) => /mine/.test(x) && /1\n2\nB/.test(x))), "…the copy edited meanwhile, the notebook as it was: another copy of it, its output too", c);
  // (the edit taken back, but the copy edited, or another file under its name by then: neither goes)
  for (const moved of [false, true]) {
    const r = await start({ meanwhile: (b, at) => { const copy = [...b.files.keys()].find((p) => p !== "n.ipynb"); if (moved) b.files.set("moved.ipynb", b.files.get(copy)); b.files.set(copy, at("another")); b.files.set("n.ipynb", at("1\n2\n3")); } });
    ok(J(r.a) === J([...(moved ? ["1 2 B"] : []), "A 2 3", "another"]) && J(r.b) === J(r.a), "…the edit here taken back, " + (moved ? "another file under the copy's name" : "the copy edited") + ": it stays", r);
  }
  // (what the copy was for is undone, and another cell's edit stays)
  const u = await start({ mine: ["z"], late: ["1\n2\n3", "z"] });
  ok(J(u.a) === J(["A 2 3"]) && J(u.b) === J(u.a) && u.whole.every((l) => /b:z/.test(l[0])), "…its edit taken back meanwhile, another cell's not: one file with both, and no copy", u);
}
// ---- …and one cut short as it met Cloud's files for the first time: nothing is noted then of what it put together
//      (`closed`: the page closed too, what is noted from its first file on, or from that one, lost)
const firstCut = async (then, { closed = false, gone = false } = {}) => {
  const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), two = [];
  let broken = false, lost = false;
  for (const name of ["a", "b"]) {
    const files = new Map(), m = new Map(), is = async (p) => (files.has(p) ? sha256(files.get(p)) : null);
    const own = {
      async list(...[, , , , , empty]) { if (!files.has("z.txt")) empty?.add("z.txt"); /* (an empty folder there: so it comes last) */ const out = new Map(); for (const [p, b] of files) out.set(p, await sha256(b)); return out; },
      sha: is, async read(p) { return files.get(p); },
      async write(p, b, expect) { if (broken && p === "z.txt") throw diskFull(); if ((await is(p)) !== expect) return false; files.set(p, new Uint8Array(b)); lost ||= broken && (closed === true || closed === p); return true; },
      async remove(p, expect) { if ((await is(p)) !== expect) return false; files.delete(p); return true; },
      async rename(from, to) { files.set(to, files.get(from)); files.delete(from); return "done"; },
    };
    const put = (p, t) => void (t === null ? files.delete(p) : files.set(p, typeof t === "string" ? enc.encode(t) : t)), txt = (p) => (p.endsWith(".ipynb") ? brief(dec.decode(files.get(p))) : dec.decode(files.get(p)).trimEnd());
    const open = async () => new VolumeSync(own, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: name, merge: mergeBoth, store: { get: (k) => m.get(k) ?? null, set: (k, v) => void (lost || m.set(k, v)) } });
    two.push({ files, put, all: () => [...files.keys()].map((p) => (/conflict/.test(p) ? "copy" : p) + ": " + txt(p)).sort().join("; "), open, sync: await open() });
  }
  const [a, b] = two;
  a.put("t.txt", "old\n"); a.put("z.txt", "z\n");
  await a.sync.sync();
  if (gone) { a.put("t.txt", null); await a.sync.sync(); }
  a.put("n.ipynb", book([cell("p", "1"), cell("q", "2", { out: "two", n: 2 })])); a.put("t.txt", "new\n");
  await a.sync.sync();
  b.put("n.ipynb", book([cell("p", "1", { out: "one", n: 1 }), cell("q", "2")])); b.put("t.txt", "old\n");
  broken = true;
  const s = await b.sync.sync(), was = b.all();
  broken = lost = false;
  if (s.state !== "error" || was !== (gone ? "copy: old; " : "") + "n.ipynb: p:1:one / q:2:two; t.txt: new") return "not as this test needs it: " + s.state + " " + was;
  if (closed) b.sync = await b.open();
  await then(a, b);
  for (let i = 0; i < 2; i++) for (const x of [b, a]) { const r = await x.sync.sync(); if (r.state !== "idle") return "not at rest: " + J(r); }
  return a.all() === b.all() ? a.all() : "not the same: " + a.all() + " / " + b.all();
};
{
  const N = "n.ipynb: p:1:one / q:2:two", Z = "z.txt: z";
  let r = await firstCut(() => {});
  ok(r === `${N}; t.txt: new; ${Z}`, "a first sync, put together and cut short: the next one goes on, and makes no copy", r);
  r = await firstCut((_a, b) => { b.put("t.txt", "mine\n"); b.put("n.ipynb", book([cell("p", "1+1"), cell("q", "2")])); });
  ok(r === `n.ipynb: p:1+1: / q:2:; t.txt: mine; ${Z}`, "…both edited here before the next one: edits of what was put together, so no copy", r);
  r = await firstCut((_a, b) => { b.put("t.txt", "mine\n"); b.put("n.ipynb", book([cell("p", "1+1"), cell("q", "2")])); }, { closed: true });
  ok(r === `copy: mine; copy: p:1+1: / q:2:; n.ipynb: p:1: / q:2:two; t.txt: new; ${Z}`, "…closed before it was known to be written, and both edited: Cloud's, and the person's beside it", r);
  r = await firstCut((_a, b) => b.put("t.txt", "old\n"), { closed: "t.txt" });
  ok(r === `copy: old; ${N}; t.txt: new; ${Z}`, "…closed there, and the text put back as it was: that is the person's, and stays", r);
  r = await firstCut(() => {}, { closed: true });
  ok(r === `${N}; t.txt: new; ${Z}`, "…closed there, and nothing edited: no copy", r);
  r = await firstCut(async (a) => { a.put("t.txt", "newer\n"); await a.sync.sync(); });
  ok(r === `${N}; t.txt: newer; ${Z}`, "…one edited again in the other browser: that one", r);
  r = await firstCut(async (a) => { a.put("t.txt", null); a.put("n.ipynb", null); await a.sync.sync(); });
  ok(r === `${N}; ${Z}`, "…both deleted in the other browser: the notebook with this one's own result stays", r);
  r = await firstCut((_a, b) => { b.put("t.txt", null); b.put("n.ipynb", null); });
  ok(r === Z, "…both deleted here: they stay deleted", r);
  r = await firstCut(() => {}, { gone: true });
  ok(r === `copy: old; ${N}; t.txt: new; ${Z}`, "a text Cloud had there before that file was deleted, and another made: another file, so both", r);
}
// ---- three browsers that each have their own when they meet Cloud's: a copy for each other one, once, and not one a browser
{
  const nb = (x, n = 1) => book([cell("a", "f()", { out: x, n })]), T = (x) => x + "\n";
  const three = async (texts, between = async () => {}) => {
    const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), all = [];
    for (const [i, own3] of texts.entries()) {
      const files = new Map(), m = new Map(), is = async (p) => (files.has(p) ? sha256(files.get(p)) : null);
      const own = {
        async list() { const out = new Map(); for (const [p, b] of files) out.set(p, await sha256(b)); return out; },
        sha: is, async read(p) { return files.get(p); },
        async write(p, b, expect) { if ((await is(p)) !== expect) return false; files.set(p, new Uint8Array(b)); return true; },
        async remove(p, expect) { if ((await is(p)) !== expect) return false; files.delete(p); return true; },
        async rename(from, to) { files.set(to, files.get(from)); files.delete(from); return "done"; },
      };
      for (const [p, t] of Object.entries(own3)) files.set(p, enc.encode(t));
      const open = async () => new VolumeSync(own, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: "d" + i, merge: mergeBoth, store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) } });
      all.push({ files, open, sync: await open() });
    }
    for (const [i, d] of all.entries()) { if (i === 2) await between(all); await d.sync.sync(); }
    for (let i = 0; i < 2; i++) { for (const d of all) { const r = await d.sync.sync(); if (r.state !== "idle") return "not at rest: " + J(r); } for (const d of all) d.sync = await d.open(); }
    const says = all.map((d) => [...d.files].map(([p, b]) => `${p.replace(/ \(conflict, .*\)/, "+")}=${p.endsWith(".ipynb") ? brief(dec.decode(b)).split(":").pop() : dec.decode(b).trimEnd()}`).sort().join(" "));
    return says.every((x) => x === says[0]) ? says[0] : says;
  };
  const at = (x) => ({ "n.ipynb": nb(x), "d/e/t.txt": T(x) }), here = (x) => `d/e/t.txt=${x}`;
  let r = await three([at("7"), at("8"), at("8")]);
  ok(r === `d/e/t+.txt=8 ${here("7")} n+.ipynb=8 n.ipynb=7`, "three browsers, two with the same other result, and text: one copy, in all three, and none more after a restart", r);
  r = await three([at("7"), at("8"), at("9")]);
  ok(r === `d/e/t+.txt=8 d/e/t+.txt=9 ${here("7")} n+.ipynb=8 n+.ipynb=9 n.ipynb=7`, "…three different ones: a copy of each other one", r);
  r = await three([at("7"), at("8"), at("8")], async ([, b]) => { for (const [p] of b.files) if (/conflict/.test(p)) b.files.set(p, enc.encode(p.endsWith("txt") ? T("8, edited") : nb("88"))); await b.sync.sync(); });
  ok(r === `d/e/t+.txt=8 d/e/t+.txt=8, edited ${here("7")} n+.ipynb=8 n+.ipynb=88 n.ipynb=7`, "…the copy was changed since: the third browser's own is kept too", r);
}
// ---- what both were made from is no longer in the volume: two files, and the sync comes to rest. And what is kept of a file
//      put together goes with the record of the volume (forget)
for (const status of [404, 410]) {
  const base = memClient(), vid = await VolumeSync.create(base, mockCore, "pass"), two = [];
  for (const name of ["a", "b"]) {
    const files = new Map(), m = new Map(), is = async (p) => (files.has(p) ? sha256(files.get(p)) : null);
    const own = {
      async list() { const out = new Map(); for (const [p, b] of files) out.set(p, await sha256(b)); return out; },
      sha: is, async read(p) { return files.get(p); },
      async write(p, b, expect) { if ((await is(p)) !== expect) return false; files.set(p, new Uint8Array(b)); return true; },
      async remove(p, expect) { if ((await is(p)) !== expect) return false; files.delete(p); return true; },
      async rename(from, to) { files.set(to, files.get(from)); files.delete(from); return "done"; },
    };
    two.push({ files, m, sync: new VolumeSync(own, { vid, client: base, repo: await VolumeSync.open(base, mockCore, vid, "pass"), device: name, merge: mergeBoth, store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) } }) });
  }
  const [a, b] = two, was = "1\n2\n3\n4\n5\n";
  a.files.set("a.txt", enc.encode(was));
  await a.sync.sync(); await b.sync.sync();
  a.files.set("a.txt", enc.encode("1\nA\n2\n3\n4\n5\n"));
  await a.sync.sync();
  b.files.set("a.txt", enc.encode("1\n2\n3\n4\nB\n5\n"));
  const n = base.gone(was, status), s = await b.sync.sync(), texts = [...b.files.values()].map((x) => dec.decode(x)).sort();
  ok(n === 1 && s.state === "idle" && J(texts) === J(["1\n2\n3\n4\nB\n5\n", "1\nA\n2\n3\n4\n5\n"]), "the version both were made from is no longer kept: both files are there, and the sync is at rest", { status, n, s, texts });
  const key = [...a.m.keys()].find((k) => a.m.has(k + ":pull")) + ":joined";
  a.m.set(key, "a note");
  await a.sync.forget(new Map());
  ok(a.m.get(key) === "", "forgotten with the volume's record: what a file here was put together with", a.m.get(key));
}

const BOOK = (p) => p.includes(".ipynb");
/** A file as its lines, or its cells: each [name, text], every text typed once in a round. */
const parts = (p, text) => (BOOK(p) ? fromFile("n.ipynb", text).cells.flatMap((c) => c.code.split("\n").map((l) => [c.id, l])) : text.split("\n").filter(Boolean).map((l) => [l, l]));
const whole = (p, list) => {
  if (!BOOK(p)) return list.map(([, l]) => l + "\n").join("");
  const cells = [];
  for (const [id, line] of list) if (cells.at(-1)?.[0] === id) cells.at(-1)[1].push(line); else cells.push([id, [line]]);
  return book(cells.map(([id, lines]) => cell(id, lines.join("\n"))));
};

async function round(seed, count, { merge = mergeBoth, plant = null, rows = false } = {}) {
  let a = seed >>> 0;
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const chance = (p) => random() < p, pick = (l) => l[Math.floor(random() * l.length)];
  const PATHS = ["notes.txt", "d/n.ipynb", "k.md"], edits = pick([0, 0.02, 0.06]), others = pick([0, 0.03]), faults = pick([0, 0.03]), closes = pick([0, 0.02]);
  const base = memClient(), pass = "correct horse battery staple", vid = await VolumeSync.create(base, mockCore, pass), log = [], devices = [];
  const alive = new Map(), deleted = new Set(), withFile = new Set();
  const copied = new Set();
  let n = 0, quiet = true, left = 25, depth = 0, clock = 1e12;
  /** a person's edit on `d`: a line or a cell typed, changed or deleted, or now and then a whole file */
  const person = (d) => {
    count.edits++;
    const p = pick(PATHS), was = d.files.get(p);
    if (was && chance(0.04)) {
      for (const [, t] of parts(p, dec.decode(was))) withFile.add(t);
      // (an edit elsewhere of a file deleted here brings it back as it is there: also what was deleted of it here before)
      for (const [t, at] of alive) if (at === p && deleted.delete(t)) withFile.add(t);
      d.files.delete(p);
      log.push(`${d.name} deletes ${p}`);
      return;
    }
    const list = was ? parts(p, dec.decode(was)) : [], text = `t${++n}${d.name}`;
    // (a file is made with several, so that both can be at different places of it; a notebook with one cell of six, and six of one)
    if (!was) for (let i = 0; i < 12; i++) { const x = `t${++n}${d.name}`; alive.set(x, p); list.push([BOOK(p) ? (i % 6 && i < 6 ? list[i - 1][0] : "c" + x) : x, x]); }
    const at = Math.floor(random() * (list.length + 1)), how = random();
    // (half of a notebook's as a line of the cell before it; always, in the middle of one)
    if (how < 0.5 || at >= list.length) { list.splice(at, 0, [BOOK(p) ? (at && ((how * 100) % 1 < 0.5 || list[at]?.[0] === list[at - 1][0]) ? list[at - 1][0] : "c" + text) : text, text]); alive.set(text, p); }
    else if (how < 0.8) { deleted.add(list[at][1]); list[at] = [BOOK(p) ? list[at][0] : text, text]; alive.set(text, p); }
    else if (list.length > 1) deleted.add(list.splice(at, 1)[0][1]);
    const now = whole(p, list);
    // (put back just as it was before a sync wrote it here: were that sync cut short then, this is taken for what it hadn't
    //  written yet, and it's written again, with or without a merge: see Journal)
    if (was && d.were.has(p + now)) for (const [, t] of parts(p, dec.decode(was))) if (deleted.delete(t)) withFile.add(t);
    d.files.set(p, enc.encode(now));
    log.push(`${d.name} edits ${p}: ${list.map(([, t]) => t).join(" ")}`);
  };
  const closed = async (t) => { if (t.closing) return; t.closing = true; t.d.tabs[t.d.tabs.indexOf(t)] = await tab(t.d); t.close(); };
  const wait = async (t, kind) => {
    if (t.dead) { await closed(t); await new Promise(() => {}); }
    if (quiet || left <= 0) return;
    if (chance(edits)) { left--; person(t.d); }
    if (depth < 2 && chance(others)) {
      const o = pick(devices.flatMap((d) => d.tabs).filter((x) => !x.running));
      if (o) { depth++; left--; if (o.d !== t.d) person(o.d); await go(o); depth--; }
    }
    if (chance(closes)) {
      left--; count.closes++;
      log.push(`${t.d.name}'s tab is closed`);
      t.dead = true;
      await closed(t);
      await new Promise(() => {});
    }
    if (kind === "request" && chance(faults)) { left--; count.faults++; throw new CloudError(503, "unavailable", "injected"); }
  };
  const waits = (t, at, names, kind) => { for (const m of names) { const f = at[m]; at[m] = async (...args) => { await wait(t, kind); const out = await f(...args); await wait(t, kind); return out; }; } return at; };
  const tab = async (d) => {
    const t = { d, running: null, dead: false };
    t.closed = new Promise((r) => (t.close = r));
    const { files } = d, is = async (p) => (files.has(p) ? sha256(files.get(p)) : null);
    const still = async (p, expect) => { const was = files.get(p), s = was ? await sha256(was) : null; return expect === undefined || (files.get(p) === was && s === expect); };
    // (counted once it's written: what a merge gave may be put aside again)
    const wrote = (p, text) => { const n = t.gave?.get(p + text); if (n === undefined) return; t.gave.delete(p + text); count.merged++; count.cells += n; };
    const own = {
      async list() { const out = new Map(); for (const [p, b] of [...files]) out.set(p, await sha256(b)); return out; },
      sha: is,
      async read(p) { if (!files.has(p)) throw new Error("no " + p); return files.get(p); },
      // (theirs written over ours, which a conflict copy has as it was: a copy was made of it)
      async write(p, b, expect, _ident, put) { if (!(await still(p, expect))) return false; const was = files.has(p) && dec.decode(files.get(p)); if (was && !put && [...files].some(([q, x]) => q !== p && q.includes("(conflict") && dec.decode(x) === was)) copied.add(p); if (files.has(p)) d.were.add(p + dec.decode(files.get(p))); files.set(p, new Uint8Array(b)); wrote(p, dec.decode(b)); return true; },
      async put(p, b, expect) { const r = await own.write(p, b, expect, undefined, true); if (r === true && expect === null) count.copies++; return r; },
      async remove(p, expect) { if (!(await still(p, expect))) return false; files.delete(p); return true; },
      async rename(from, to, expect) { if (!(await still(from, expect))) return "changed"; if (files.has(to)) return "taken"; files.set(to, files.get(from)); files.delete(from); copied.add(from); count.copies++; log.push(`${d.name} keeps ${from} as ${to}`); return "done"; },
    };
    waits(t, own, ["list", "sha", "read", "write", "remove", "rename"], "files");
    // (closed at a write to its storage, before or after it: what runs on until the next wait changes nothing any more)
    const maybe = () => { if (!quiet && left > 0 && !t.dead && t.running && chance(closes)) { left--; count.closes++; count.stores++; log.push(`${d.name}'s tab is closed at its storage`); t.dead = true; } };
    const store = { ...d.store, set: (k, v) => { maybe(); if (!t.dead) d.store.set(k, v); maybe(); } };
    const record = (key) => new RecordStore(key, null, d.idb.page({ gone: () => t.dead, full: () => { maybe(); if (t.dead) void closed(t); return false; } })); // (its writes never end then)
    const client = waits(t, { ...base }, ["head", "push", "putObject", "commit", "read"], "request");
    const f = merge && ((p, ...three) => { const r = merge(p, ...three); if (r) { (t.gave ??= new Map()).set(p + dec.decode(r.bytes), r.keepCopy ? 1 : 0); log.push(`${d.name} puts ${p} together: ${parts(p, dec.decode(r.bytes)).map(([, x]) => x).join(" ")}`); } return r; });
    t.sync = new VolumeSync(plant?.files ? plant.files(own, d) : own, { vid, client, repo: await VolumeSync.open(base, mockCore, vid, pass), device: "dev-" + d.name, ...(rows ? { record } : { store }), now: () => ++clock, ...(f ? { merge: f } : {}) });
    return t;
  };
  const go = async (t) => {
    t.running = Promise.race([t.sync.sync(), t.closed]);
    const s = await t.running;
    t.running = null;
    if (t.dead) await closed(t);
    if (s) log.push(`${t.d.name} synced: ${s.state} ${s.message ?? s.generation}: ${[...t.d.files].map(([p, b]) => p + "=" + parts(p, dec.decode(b)).map(([, x]) => x).join(" ")).join("; ")}`);
    return s;
  };
  for (const name of ["a", "b"]) {
    const m = new Map(), d = { name, files: new Map(), were: new Set(), store: { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }, idb: fakeIndexedDB(), tabs: [] };
    for (let i = chance(0.3) ? 2 : 1; i > 0; i--) d.tabs.push(await tab(d));
    devices.push(d);
  }
  person(devices[0]); person(devices[0]);
  for (const d of [...devices, ...devices]) await go(d.tabs[0]);
  quiet = false;
  for (let i = 0; i < 8; i++) { const d = pick(devices); for (let k = Math.floor(random() * 4); k > 0; k--) person(d); await go(pick(d.tabs)); }
  quiet = true;
  const fail = (what) => ({ seed, what, log });
  const tabs = devices.flatMap((d) => d.tabs);
  // A tab can close at its storage while waiting for a second tab's sync. That sync is still running.
  await Promise.all(tabs.map((t) => t.running));
  if (tabs.some((t) => t.running)) return fail("still syncing at the start of the checks at rest");
  for (let i = 0, was = ""; ; i++) {
    for (const t of devices.flatMap((d) => d.tabs)) { const s = await go(t); if (s.state !== "idle") return fail("at rest, not in sync: " + J(s)); }
    const now = J(devices.map((d) => [...d.files].map(([p, b]) => [p, dec.decode(b)]).sort()));
    if (now === was) break;
    if (i > 12) return fail("never at rest");
    was = now;
  }
  const [x, y] = devices.map((d) => J([...d.files].map(([p, b]) => [p, dec.decode(b)]).sort()));
  if (x !== y) return fail("not the same files: " + x + " " + y);
  const here = [...devices[0].files].flatMap(([p, b]) => parts(p, dec.decode(b)).map(([, t]) => t)), have = new Set(here);
  const lost = [...alive.keys()].filter((t) => !deleted.has(t) && !withFile.has(t) && !have.has(t));
  if (lost.length) return fail("lost: " + lost.join(" "));
  // (a copy may hold what was deleted: only of files that have none)
  for (const [p, b] of devices[0].files) {
    if (p.includes("(conflict") || copied.has(p)) continue;
    const l = parts(p, dec.decode(b)).map(([, t]) => t), back = l.filter((t) => deleted.has(t)), twice = l.filter((t, i) => l.indexOf(t) !== i);
    if (back.length || twice.length) return fail(`no copy of ${p} was made, and back: ${back.join(" ")}; twice: ${twice.join(" ")}`);
    count.clean++;
  }
  return null;
}
const run = async (first, rounds, o) => {
  const count = { edits: 0, merged: 0, cells: 0, copies: 0, clean: 0, closes: 0, stores: 0, faults: 0 }, wrong = [];
  for (let i = 0; i < rounds; i++) { const w = await round(first + i, count, o); if (w) wrong.push(w); if (o && wrong.length) break; }
  return { count, wrong };
};
{
  const sample = await run(63989, 1);
  ok(!sample.wrong.length, "two browsers, seed 63989", sample.wrong[0]?.what);
  const overlap = await run(68049, 1, { rows: true });
  ok(!overlap.wrong.length, "in rows, seed 68049: after a tab closes, the other finishes before checking the files", overlap.wrong[0]?.what);
  // (b deleted k.md, then received it again and removed just the line a had added, after a close)
  const retry = await run(66679, 1, { rows: true });
  ok(!retry.wrong.length, "in rows, seed 66679: the edit after k.md came back is kept", retry.wrong[0]?.what);
  const first = Number(process.env.SEED ?? 1), rounds = Number(process.env.ROUNDS ?? 600), t0 = Date.now(), { count, wrong } = await run(first, rounds);
  console.log(`two browsers: seeds ${first} to ${first + rounds - 1}, ${((Date.now() - t0) / 1000).toFixed(1)} s: ${J(count)}`);
  for (const w of wrong.slice(0, 4)) console.log(`SEED=${w.seed}: ${w.what}`);
  if (wrong.length) console.log("  " + wrong[0].log.join("\n  "));
  ok(!wrong.length, `${wrong.length} of ${rounds} random rounds went wrong`);
  ok(rounds < 100 || Object.values(count).every((n) => n > 0), "every kind of event came up", count);
  // (…with the record as the page keeps it, in IndexedDB)
  const inRows = await run(first, rounds, { rows: true });
  for (const w of inRows.wrong) console.log(`SEED=${w.seed}, in rows: ${w.what}\n  ${w.log.join("\n  ")}`);
  ok(!inRows.wrong.length, "a random round with the record in IndexedDB went wrong");
  ok(rounds < 100 || Object.values(inRows.count).every((n) => n > 0), "every kind of event came up there", inRows.count);
  if (rounds >= 100) {
    const without = (await run(first, rounds, { merge: null })).count;
    // (`run` with options ends at the first wrong round: without a merge, a round is never wrong)
    // The mix of edits varies. Counting both kinds of copies for seeds 63001–64500, merging saved
    // 32.15% on master, 32.05% after the sync repair and 32.18% here. Keep the third for seeds 1–600.
    if (first === 1 && rounds === 600) ok(count.copies * 3 < without.copies * 2, "a third fewer copies than without it, at least", [count.copies, without.copies]);
    else ok(count.copies * 10 <= without.copies * 7, "at least 30% fewer copies than without merging", [count.copies, without.copies]);
    console.log(`copies: ${count.copies}; without the merge ${without.copies}`);
    const plants = {
      "mine alone": { merge: (_p, _b, m) => ({ bytes: m }) },
      "theirs alone": { merge: (_p, _b, _m, t) => ({ bytes: t }) },
      "both whole": { merge: (p, b, m, t) => (BOOK(p) ? mergeBoth(p, b, m, t) : { bytes: new Uint8Array([...m, ...t]) }) },
      "a notebook without cells as the one both were made from": { merge: (p, b, m, t) => mergeBoth(p, BOOK(p) ? enc.encode(book([])) : b, m, t) },
      "written over an edit made meanwhile": { plant: { files: (own) => ({ ...own, write: (p, b, expect, ...r) => own.write(p, b, expect === null ? null : undefined, ...r), put: (p, b, expect) => own.put(p, b, expect === null ? null : undefined) }) } },
    };
    for (const [name, o] of Object.entries(plants)) ok((await run(first, rounds, o)).wrong.length > 0, "planted, and not caught: " + name);
  }
}
console.log(fails ? `${fails} of ${checks} FAILED` : `ok: ${checks} checks`);
process.exit(fails ? 1 : 0);
