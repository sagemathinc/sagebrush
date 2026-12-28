// ci: web-runner order=401 runner=bun
// TimeTravel in every browser, piece by piece: the logs' files (tt-logs.ts), the index of names (tt-names.ts) and a
// history from its lines (tt-history.ts). The random runs of three browsers are test-tt-logs-model.mjs.
//   bun web/workspace/test-tt-logs.mjs
import "./tt-on-suites.mjs";
import { Session, MemoryPatchStore, decodePatchId } from "patchflow";
import { notebookCodec as codec } from "../notebook/history.js";
import { createImmerDbCodec } from "../notebook/history.js";
import { SCHEMA as BOARD, toRecords, fromRecords } from "../board/history";
import { boardMerge3 } from "../board/merge";
import { boardCodec } from "./tt-board";
import { mergeLines } from "./tt-lines";
import { byLines, fields } from "./tt-records";
import { readdirSync, readFileSync } from "node:fs";
import * as L from "./tt-logs";
import * as N from "./tt-names";
import * as H from "./tt-history";

let n = 0;
const bad = [];
const is = (got, want, what) => { n++; const [a, b] = [got, want].map((x) => JSON.stringify(x)); if (a !== b) bad.push(`${what}: ${String(a).slice(0, 200)}, not ${String(b).slice(0, 200)}`); };
const ok = (x, what) => is(!!x, true, what);
const row = (i, at = i) => ({ id: "x " + i, at });
const apply = (files, plan) => { for (const p of plan.remove) files.delete(p); for (const [p, b] of plan.write) files.set(p, b); };
const ids = (read) => [...read.lines.keys()].sort();

// ---- a log's files
{
  const log = L.newId(), files = new Map();
  ok(L.isId(log) && log !== L.newId(), "a name is 128 random bits");
  let wrote = 0, all = [];
  for (let i = 0; i < 3000; i++) {
    const l = row(i, { text: "t".repeat(600) + i });
    all.push(l.id);
    const p = await L.addTo(files, log, [l]);
    for (const b of p.write.values()) wrote += (await L.unpack(b)).text.length;
    apply(files, p);
  }
  const read = await L.readLogs(files), size = 3000 * 620;
  is([ids(read).length, read.damaged], [3000, []], "3,000 lines sent one by one are all there");
  is(ids(read), all.sort(), "…each of them");
  ok(files.size <= 2 * L.TT.fan, `…in few files (${files.size})`);
  // (a line is written again with the tail (half of it on average), and once for each size of part)
  ok(wrote < 3000 * (L.TT.tail / 2 + 3000) + 3 * size, `…and little written again (${(wrote / size).toFixed(1)} times)`);
  const ks = [...files.keys()].map((f) => L.parseName(f).k).sort((a, b) => a - b);
  is(new Set(ks).size, ks.length, "no two parts have one number");
}
{
  // parts packed again and again stop growing
  const was = { ...L.TT }, files = new Map(), log = L.newId();
  Object.assign(L.TT, { tail: 100, fan: 4, most: 2000 });
  for (let i = 0; i < 600; i++) apply(files, await L.addTo(files, log, [row(i, "z".repeat(i % 40))]));
  const sizes = await Promise.all([...files.values()].map(async (b) => (await L.unpack(b)).text.length));
  Object.assign(L.TT, was);
  is((await L.readLogs(files)).lines.size, 600, "all lines are in them");
  ok(Math.max(...sizes) <= 4000 && Math.max(...sizes) > 1000 && sizes.length < 40, `no part is much longer than the most (${Math.max(...sizes)}, ${sizes.length} parts)`);
  ok(3 * (L.TT.line + L.TT.tail) < L.TT.unpacked && 3 * 2 * L.TT.most < L.TT.unpacked, "what is written can always be read");
}
{
  // many lines at once, as one paste or a first push: packed as if they had been sent one by one; and small parts between
  // large ones too
  for (const [count, len, most] of [[256, 16384, 1], [512, 16384, 2], [20_000, 600, 40]]) {
    const files = new Map(), log = L.newId();
    apply(files, await L.addTo(files, log, Array.from({ length: count }, (_, i) => row(i, "a".repeat(len)))));
    ok(files.size <= most, `${count} lines of ${len} at once: ${files.size} files, at most ${most}`);
    is((await L.readLogs(files)).lines.size, count, "…with all of them");
  }
  const files = new Map(), log = L.newId();
  // (a text with half a character stays in its line, so this makes long rows)
  for (let i = 0; i < 40; i++) apply(files, await L.addTo(files, log, [...Array.from({ length: 12 }, (_, j) => row(`${i} ${j}`, "s".repeat(17_000))), row(`${i} long`, "\ud800" + "l".repeat(300_000))]));
  ok(files.size <= 2 * L.TT.fan + 6, `520 parts, each 13th a large one: ${files.size} files`);
  is((await L.readLogs(files)).lines.size, 520, "…with all lines");
}
{
  // cut short anywhere, or with any byte changed: what is read is right, and never said to be whole
  const files = new Map(), log = L.newId();
  const rows = Array.from({ length: 40 }, (_, i) => row(i, { s: "é".repeat(i) + "€", i }));
  apply(files, await L.addTo(files, log, rows));
  const [name, bytes] = [...files][0];
  let wrong = 0, whole = 0, most = 0;
  for (let i = 0; i < bytes.length; i++) for (const b of [bytes.slice(0, i), ...[1, 16].map((x) => Object.assign(bytes.slice(), { [i]: bytes[i] ^ x }))]) {
    const r = await L.readLogs(new Map([[name, b]]));
    for (const l of r.lines.values()) if (JSON.stringify(l) !== JSON.stringify(rows[Number(l.id.slice(2))])) wrong++;
    if (b.length < bytes.length) most = Math.max(most, r.lines.size);
    // (the header's time, flags and system say nothing of the lines)
    if (!r.damaged.length && (b.length < bytes.length || i >= 10)) whole++;
  }
  is([wrong, whole], [0, 0], "a part cut short or with a byte changed gives only lines as they were written, and is never taken for whole");
  ok(most > 30, "…and most of them are read");
  // (a long one: what comes out of it before the damage shows can be another text, in good JSON)
  const long = Array.from({ length: 700 }, (_, i) => row(i, { s: `thing ${i} fresh ` + "abcdefgh".repeat(100) })), l0 = new Map();
  apply(l0, await L.addTo(l0, log, long));
  const [ln, lb] = [...l0][0], seen = [0, 0, 0];
  for (let i = 100; i < lb.length; i += Math.ceil(lb.length / 60)) {
    const r = await L.readLogs(new Map([[ln, Object.assign(lb.slice(), { [i]: lb[i] ^ 1 })]]));
    seen[0] += r.lines.size;
    for (const l of r.lines.values()) if (l.at.s !== long[Number(l.id.slice(2))].at.s) seen[1]++;
    // (in a text that repeats itself another byte can say the same)
    if (!r.damaged.length && r.lines.size !== long.length) seen[2]++;
  }
  is([l0.size, seen[0] > 1000, seen[1], seen[2]], [1, true, 0, 0], `a long part with a byte changed: its good lines (${seen[0]} at 60 places), and no other`);
  // its own browser writes it anew: all is there, and nothing is damaged any more
  const mine = new Map([[name, await L.sha256(bytes)]]), broken = bytes.slice();
  broken[60] ^= 1;
  files.set(name, broken);
  const r = await L.readLogs(files), lost = L.unsent(rows, r.lines);
  ok(lost.length > 0 && r.damaged.length === 1, `what was in the damaged part is to be sent again (${lost.length} of 40)`);
  is([await L.stillMine(files, log, mine), await L.stillMine(files, log, mine, r.damaged), await L.stillMine(files, log, new Map([["x", ""]]), r.damaged)], [false, true, false], "a log with a damaged part is still this browser's, for one that says so");
  const left = new Map(files);
  apply(left, await L.addTo(left, log, lost));
  is([(await L.readLogs(left)).lines.size, (await L.readLogs(left)).damaged, left.has(name)], [40, r.damaged, true], "one that doesn't leaves the part as it is, and it's still said");
  apply(files, await L.addTo(files, log, lost, r.damaged));
  const again = await L.readLogs(files);
  is([again.lines.size, again.damaged, [...again.lines.values()].every((l) => JSON.stringify(l) === JSON.stringify(rows[Number(l.id.slice(2))]))], [40, [], true], "…written anew: every line as it was, nothing damaged");
}
{
  // two browsers' logs, a line in both, in any order; one id written in two ways
  const files = new Map(), a = L.newId(), b = L.newId();
  apply(files, await L.addTo(files, a, [row(1), row(2), row(3, { x: 1, y: 2 })]));
  apply(files, await L.addTo(files, b, [row(2), row(4), row(3, { x: 1, y: 3 })]));
  const r = await L.readLogs(files), q = await L.readLogs(new Map([...files].reverse()));
  is(L.canon([...r.lines].sort()), L.canon([...q.lines].sort()), "the order of the files doesn't matter");
  is(ids(r), ["x 1", "x 2", "x 3", "x 4"], "every line once");
  is(L.unsent([row(1), row(9)], r.lines).map((l) => l.id), ["x 9"], "what no log has");
  const p = await L.addTo(files, a, [row(5)]);
  ok([...p.write.keys(), ...p.remove].every((f) => f.startsWith(a)), "a browser writes its own log only");
  const sha = async () => new Map(await Promise.all([...files].filter(([f]) => f.startsWith(a)).map(async ([f, x]) => [f, await L.sha256(x)])));
  const mine = await sha();
  ok(await L.stillMine(files, a, mine), "a log as this browser left it");
  apply(files, p);
  ok(!(await L.stillMine(files, a, mine)), "…and one something else wrote to");
  is([await L.stillMine(new Map(), a, mine), await L.stillMine(new Map(), a, new Map())], [false, true], "…or that is gone; and one never written");
}
{
  // long texts, once; objects that look like one; a text lost
  const files = new Map(), log = L.newId(), big = "p".repeat(L.TT.big), at = { a: big, b: [big, { $big: "no", x: { $big: null, of: 1 } }], ["__proto__"]: 1, constructor: 2 };
  apply(files, await L.addTo(files, log, [row(1, JSON.parse(JSON.stringify(at))), row(2, { again: big })]));
  is(files.size, 2, "a long text is there once");
  const r = await L.readLogs(files);
  is(L.canon(r.lines.get("x 1").at), L.canon(JSON.parse(JSON.stringify(at))), "…and read back in its places, and what only looks like one as it was");
  const name = [...files.keys()].find((f) => f.includes(".big."));
  for (const b of [undefined, files.get(name).slice(0, 20), await L.pack("another")]) {
    const f = new Map(files);
    if (b) f.set(name, b); else f.delete(name);
    const q = await L.readLogs(f);
    ok(!q.lines.size && q.damaged.length >= 2 && !q.unread.length, "lost or changed: its lines aren't given, and it's said");
    const p = await L.addTo(f, log, [row(3, { again: big })]);
    apply(f, p);
    is((await L.readLogs(f)).lines.size, 3, "…and written again with the next line that has it");
  }
  const most = L.TT.line;
  L.TT.line = 1000;
  is((await L.addTo(files, log, [row(8, "y".repeat(2000)), row(9)])).tooLong, ["x 8"], "a line too long for the drive is said, and the rest sent");
  // (its long texts count, all of them together)
  L.TT.line = 100_000;
  const two = await L.addTo(new Map(), log, [row(8, ["y".repeat(60_000), "z".repeat(60_000)]), row(9, "y".repeat(60_000))]);
  is([two.tooLong, two.write.size], [["x 8"], 2], "…also one of two long texts, each short enough by itself; and nothing of it is written");
  L.TT.line = most;
}
{
  // texts that UTF-8 or its reader would change
  const long = "x".repeat(L.TT.big), texts = ["\ufeff" + long, "\ud800" + long, long + "\udc00", "\ufeff", "\ud83d", "\ufeff\ufeff" + long + "\u{1f600}\u2028\0\r\n", "\ufffd" + long];
  const files = new Map();
  apply(files, await L.addTo(files, L.newId(), texts.map((t, i) => row(i, { t }))));
  const r = await L.readLogs(files);
  is([texts.map((t, i) => r.lines.get("x " + i)?.at.t === t), r.damaged, r.unread], [texts.map(() => true), [], []], "a byte order mark first, or half a character: every text comes back as it was");
}
{
  // what isn't a line of this app's, and lines nested as deep as no document is
  const log = L.newId(), good = new Map();
  apply(good, await L.addTo(good, log, [row(1)]));
  const sum = async (row) => `${row.slice(0, -1)},"${(await L.sha256(row)).slice(0, 16)}"]`;
  const nest = (n) => "[".repeat(n) + "]".repeat(n), pack = async (...rows) => new Map([...good, [L.partName(L.newId(), 0), await L.pack(rows.join("\n") + "\n")]]);
  for (const [what, rows] of [["another form", ['["x 2",2]', '["x 3",3,"",4]', '["x 4",4,"no sum"]', "{}", "null", "no JSON"]], ["nested too deep", [await sum(`["x 2",${nest(L.TT.deep + 2)}]`), await sum(`["x 3",${nest(200_000)}]`)]]]) {
    const r = await L.readLogs(await pack(...rows));
    is([ids(r), r.unread.length, r.damaged], [["x 1"], rows.length, []], `lines in ${what}: said, and the others are read`);
  }
  is((await L.readLogs(await pack(await sum(`["x 2",${nest(L.TT.deep - 1)}]`)))).unread, [], "…one a little less deep is read");
  // a row changed and packed again, so that the part itself is in order: its sum says it all the same
  const at = N.byHistory("ab".repeat(16)), entry = (await N.placed({ at: 1, k: 0, by: "cd".repeat(16), h: "ab".repeat(16), path: "old.ipynb" })).find((x) => x.folder === at).line, f = new Map();
  apply(f, await L.addTo(f, log, [row(1), entry, row(2)]));
  const [fn, fb] = [...f][0];
  f.set(fn, await L.pack((await L.unpack(fb)).text.replace("old.ipynb", "new.ipynb")));
  const c = await L.readLogs(f), again = L.unsent([entry], c.lines);
  is([ids(c), c.damaged, c.unread, again.length], [["x 1", "x 2"], [fn], [], 1], "a line changed in a part that is in order: not read, said, and to be sent again");
  apply(f, await L.addTo(f, log, again, c.damaged));
  is([(await L.readLogs(f)).lines.get(entry.id)?.at.path, (await L.readLogs(f)).damaged], ["old.ipynb", []], "…and then it is as it was");
  // …also where nothing is to be sent again, as another browser's log has the line; and where the damaged part isn't the last
  const g = new Map(), other = L.newId(), many = Array.from({ length: 60 }, (_, i) => row(i, "m".repeat(900) + i)), torn = async (n) => { const [name] = [...g.keys()].filter((x) => x.startsWith(log)).sort((x, y) => L.parseName(x).k - L.parseName(y).k); g.set(name, await L.pack((await L.unpack(g.get(name))).text.replace(`m${n}"`, `m${n}0"`))); return L.readLogs(g); };
  for (const l of many) apply(g, await L.addTo(g, log, [l]));
  apply(g, await L.addTo(g, other, many.slice(0, 5)));
  const t1 = await torn(3);
  is([g.size > 4, L.unsent(many, t1.lines).length, t1.damaged.length], [true, 0, 1], "(a line of an earlier part changed, that another log has)");
  apply(g, await L.addTo(g, log, [], t1.damaged));
  is([(await L.readLogs(g)).damaged, (await L.readLogs(g)).lines.size], [[], 60], "a damaged part is written anew though nothing is to be sent");
  const t2 = await torn(7);
  apply(g, await L.addTo(g, log, L.unsent(many, t2.lines), t2.damaged));
  is([t2.damaged.length, (await L.readLogs(g)).damaged, (await L.readLogs(g)).lines.size], [1, [], 60], "…and so is one that isn't the last");
  let deep = 1;
  for (let i = 0; i < 100_000; i++) deep = [deep];
  is((await L.addTo(good, log, [row(2, deep), row(3)])).tooLong, ["x 2"], "…and none is written that couldn't be read");
  is((await L.readLogs(new Map([...good, ["index.v2.gz", new Uint8Array(3)]]))).unread, ["index.v2.gz"], "a file this app doesn't know is said");
  // the most a folder may be, unpacked
  const files = new Map();
  for (let i = 0; i < 4; i++) apply(files, await L.addTo(files, L.newId(), [row(i, "a".repeat(100_000) + i)]));
  const size = 4 * 100_000, tried = async (unpacked) => { try { return (await L.readLogs(files, { unpacked })).lines.size; } catch (e) { return e.message; } };
  is([await tried(size * 1.1), await tried(size * 0.9), await tried(1000)], [4, "this history is too long to be read here", "this history is too long to be read here"], "a folder longer than its reader allows is an error, not a part of it");
}
{
  const h = "ab" + "cd" + "0".repeat(28), part = L.partName(L.newId(), 0);
  is(L.placeOf(`${L.docFolder(h)}/${part}`)?.folder, `.sagebrush/history/doc/ab/cd/${h}`, "a history's folder");
  for (const p of [`x/${part}`, `.sagebrush/history/${part}`, `${L.docFolder(h)}/notes.txt`, `.sagebrush/history/doc/ab/ce/${h}/${part}`, `.sagebrush/history/names/q/ab/c/${part}`, `.sagebrush/history/names/p/ab/c/../${part}`]) is(L.placeOf(p), null, `not ours: ${p}`);
  for (const f of [N.MOVES, N.byHistory(h), await N.byPath("a/b.ipynb"), N.bySha("f".repeat(64))]) is(L.placeOf(`${f}/${part}`)?.folder, f, `ours: ${f}`);
}

// ---- which history a file has
const hid = (i) => i.toString(16).padStart(32, "0"), by = hid(1), by2 = hid(2);
function index() {
  const m = new Map(), read = [];
  const lines = async (f) => { read.push(f); return m.get(f) ?? []; };
  return { m, read, lines, add: async (...xs) => { for (const x of xs) for (const { folder, line } of await N.placed(x)) m.set(folder, [...(m.get(folder) ?? []), line]); } };
}
const said = (at, h, path, b = by) => ({ at, k: 0, by: b, h, path });
{
  const x = index();
  await x.add(said(1, hid(10), "a.ipynb"), said(2, hid(11), "b.ipynb"), said(4, hid(10), "c.ipynb"), said(4, hid(10), "d.ipynb", by2));
  const w = new N.Names(x.lines, 99);
  is(await Promise.all(["a.ipynb", "b.ipynb", "c.ipynb", "d.ipynb"].map((p) => w.at(p))), [undefined, hid(11), undefined, hid(10)], "renamed twice: the last word holds, for every name");
  await x.add(said(5, hid(12), "b.ipynb"));
  is([await w.at("b.ipynb"), (await w.entry(hid(11))).path], [hid(12), "b.ipynb"], "a path has the history given it last");
  await x.add({ at: 6, k: 0, by, h: hid(12), forgotten: true }, said(9, hid(12), "b.ipynb"));
  is([await w.at("b.ipynb"), (await w.entry(hid(12))).forgotten], [hid(11), true], "forgotten is forgotten, whatever is said later");
  // folders: a rename is one line; what is said later isn't moved by it
  await x.add(said(10, hid(20), "p/q/x.ipynb"), { at: 11, k: 0, by, move: "p", to: "r" }, said(12, hid(21), "p/q/x.ipynb"), said(12, hid(22), "p/z.ipynb"), { at: 13, k: 0, by, move: "r/q", to: "s" }, { at: 14, k: 0, by, move: "s", to: "p/q" });
  const y = new N.Names(x.lines, 99);
  is([(await y.entry(hid(20))).path, (await y.entry(hid(21))).path, await y.at("p/q/x.ipynb"), await y.at("r/q/x.ipynb"), await y.at("p/z.ipynb")], ["p/q/x.ipynb", "p/q/x.ipynb", hid(20), undefined, hid(22)], "folders renamed one after another, and back: what came there last holds");
  const z = new N.Names(x.lines, 99, [N.renameFolder([], by, "p/q", "t"), { ...said(N.LATER, hid(20), "one.ipynb"), k: 1 }]);
  is([await z.at("t/x.ipynb"), await z.at("one.ipynb"), await z.at("p/q/x.ipynb")], [hid(21), hid(20), undefined], "…and what isn't sent yet comes last");
  // two words of one history in one push: the later one holds, before it's sent and after
  const w2 = [];
  for (const p of ["first.ipynb", "second.ipynb", "third.ipynb"]) w2.push(await N.give(new N.Names(x.lines, 99, w2), w2, by, hid(40), p));
  w2.push(N.renameFolder(w2, by, "third.ipynb", "last.ipynb"));
  const after = index();
  await after.add(...N.numbered(w2, 50, by));
  for (const [what, n] of [["not sent", new N.Names(x.lines, 99, w2)], ["sent", new N.Names(after.lines, 50)]]) is([(await n.entry(hid(40))).path, await n.at("last.ipynb"), await n.at("first.ipynb")], ["last.ipynb", hid(40), undefined], `said four times in one push (${what}): the last holds`);
  is(N.numbered([{ ...said(N.LATER, hid(1), "b"), k: 7 }, { ...said(N.LATER, hid(2), "a"), k: 3 }], 40, by2).map((e) => [e.h, e.at, e.k, e.by]), [[hid(2), 40, 0, by2], [hid(1), 40, 1, by2]], "numbered in their order as they're sent");
  // lines that aren't an index's
  const odd = index();
  for (const at of [null, 5, {}, { h: hid(1) }, said(0, hid(1), "a"), said(1, "short", "a"), said(1, hid(1), "/a"), said(1, hid(1), ""), { ...said(1, hid(1), "a"), forgotten: true }, said(1.5, hid(1), "a"), { ...said(1, hid(1), "a"), from: "a" }, { lost: "a", h: hid(1), at: 1 }, { move: "a", to: "", ...{ at: 1, k: 0, by } }]) for (const f of [N.byHistory(hid(1)), await N.byPath("a"), N.MOVES]) odd.m.set(f, [...(odd.m.get(f) ?? []), { id: at?.lost ? `l ${at.lost} ${at.h} ${at.at}` : at?.move ? `m ${at.at} ${at.k} ${at.by}` : at?.h ? `i ${at.h} ${at.at} ${at.k} ${at.by}` : "i ", at }]);
  is([await new N.Names(odd.lines, 99).at("a"), await new N.Names(odd.lines, 99).entry(hid(1))], [undefined, undefined], "a line that isn't one says nothing");
  const other = index();
  await other.add(said(1, hid(1), "a"));
  for (const f of [N.byHistory(hid(1)), await N.byPath("a")]) other.m.get(f).push({ id: `i ${hid(1)} 2 0 ${by}`, at: said(3, hid(1), "b") });
  is([await new N.Names(other.lines, 99).at("a")], [hid(1)], "…nor one whose id is another's");
  // another app's kind of line: it may say anything of these files
  other.m.set(N.MOVES, [{ id: "swap a b", at: {} }]);
  is(await new N.Names(other.lines, 99).at("a").catch((e) => e.message.includes("doesn't know")), true, "a kind of line this app doesn't know is an error, not no history");
}
{
  // numbers above the drive's own
  const x = index();
  await x.add(said(3, hid(1), "a"), said(9, hid(2), "a"), said(N.LATER, hid(3), "a"), { at: 8, k: 0, by, move: "a", to: "b" }, { at: 9, k: 0, by, h: hid(1), forgotten: true });
  is([await new N.Names(x.lines, 7).at("a"), await new N.Names(x.lines, 9).at("a"), (await new N.Names(x.lines, 7).entry(hid(1))).path], [hid(1), hid(2), "a"], "lines numbered above the drive's commit say nothing");
  // paths no file of the person's has
  const odd = ["../a", "a/../b", "./a", "a//b", "a/.", "a\0b", "a\\b", ".sagebrush/history", ".sagebrush/history/doc/x", ".Sagebrush/History/x", ".sagebrush", "/a", "a/", ""], fine = ["a", ".sagebrush/other", ".sagebrush/history2", "x/.sagebrush/history", "a b/…/ü.ipynb", "..a/b.."];
  is([odd.filter(N.isPath), fine.filter((p) => !N.isPath(p))], [[], []], "which paths can have a history");
  const y = index(), ok1 = said(1, hid(1), "a");
  await y.add(ok1, ...odd.flatMap((p, i) => [{ at: 2, k: 2 * i, by, h: hid(1), path: p }, { at: 2, k: 2 * i, by, move: "a", to: p }, { at: 2, k: 2 * i + 1, by, move: p, to: "z" }]));
  is([(await new N.Names(y.lines, 9).entry(hid(1))).path, await new N.Names(y.lines, 9).at("a")], ["a", hid(1)], "…and a line with another one says nothing");
  for (const f of [() => N.give(new N.Names(y.lines, 9), [], by, hid(5), "a/../b"), async () => N.renameFolder([], by, "a", ".sagebrush/history/doc")]) is(await f().then(() => "said", () => "refused"), "refused", "…nor is one written");
}
{
  // a folder renamed onto a path that another history had: what came there last holds
  const x = index();
  await x.add(said(1, hid(1), "d/f"), said(2, hid(2), "e/f"), { at: 3, k: 0, by, move: "d", to: "e" });
  is(await new N.Names(x.lines, 9).at("e/f"), hid(1), "a file that came with its folder has its history, not that of one deleted there");
  await x.add(said(4, hid(3), "e/f"));
  is(await new N.Names(x.lines, 9).at("e/f"), hid(3), "…until another is given there");
  const y = index();
  await y.add(said(1, hid(2), "d/f"), said(2, hid(1), "d/f"), { at: 3, k: 0, by, move: "d", to: "e" }, { at: 4, k: 0, by, move: "e", to: "g" });
  is(await new N.Names(y.lines, 9).at("g/f"), hid(1), "two that came with one folder: the one that had the path before");
  // (a folder whose name only begins alike isn't moved; and folders renamed one after another are followed back in order)
  const z = index();
  await z.add(said(1, hid(1), "ab/f"), said(1, hid(2), "a/f", by2), { at: 2, k: 0, by, move: "a", to: "b" }, { at: 3, k: 0, by, move: "b", to: "c" });
  const w = new N.Names(z.lines, 9);
  is([await w.at("ab/f"), await w.at("c/f"), await w.at("bb/f")], [hid(1), hid(2), undefined], "a folder's name is a whole name; and its files are found after two renames");
  is((await N.give(w, [], by, hid(9), "copy", hid(1))).from, hid(1), "a copy says of which history it is");
  await z.add({ ...said(5, hid(9), "copy"), from: hid(1) });
  is((await N.give(new N.Names(z.lines, 9), [], by, hid(9), "moved")).from, hid(1), "…also once it is moved");
}
{
  // where the file that was at a path went, for who doesn't know yet: with its folder; one that ended, nowhere, and one put in its
  // place is the one that went on; one put back elsewhere is there
  const ended = (at, k, ...l) => ({ at, k, by, ended: l, ms: 1 }), folder = { at: 3, k: 0, by, move: "d", to: "e" }, A = said(1, hid(1), "d/x"), B = { ...said(2, hid(2), "d/x"), k: 1 }, y = { ...said(1, hid(3), "d/y"), k: 1 };
  for (const [what, was, now, ...l] of [
    ["its folder renamed", [hid(1), "e/x"], hid(1)], ["it ended before that", null, undefined, ended(2, 0, "d/x")], ["…with another in its place", [hid(2), "e/x"], hid(2), ended(2, 0, "d/x"), B],
    ["…another ended", [hid(1), "e/x"], hid(1), ended(2, 0, "d/y")], ["it ended after that", null, undefined, ended(4, 0, "e/x")], ["…and was put back elsewhere", [hid(1), "z"], undefined, ended(4, 0, "e/x"), said(5, hid(1), "z")]]) {
    const x = index(); await x.add(A, y, folder, ...l);
    const w = new N.Names(x.lines, 9), got = await w.was("d/x");
    is([got ? [got.h, got.path] : null, await w.at("e/x")], [was, now], `where the file went that was at a path: ${what}`);
  }
}
{
  const a = said(1, hid(1), "d/x"), b = said(2, hid(2), "d/x"), folder = { at: 3, k: 0, by, move: "d", to: "e" };
  const look = async (...lines) => { const x = index(); await x.add(...lines); return new N.Names(x.lines, 9); };
  const w = await look(a, b, folder), reversed = await look(folder, b, a);
  const moved = { h: b.h, path: "e/x" };
  is([await w.was("d/x"), await reversed.was("d/x")], [moved, moved], "the last assignment before a folder move wins in either order of the logs");
  const gone = await look(a, folder, { at: 4, k: 0, by, h: a.h, forgotten: true }, said(5, a.h, "f/x"));
  is([await gone.was("d/x"), await gone.life("d/x", 1)], [undefined, {}], "a stale assignment never brings a forgotten history back under an old name");
  const z = await look(a, folder, said(4, a.h, "z"), said(5, b.h, "e/x"));
  is([await z.life("d/x", 1), await z.life("e/x", 3), await z.life("e/x", 5)], [{ h: a.h }, { h: a.h }, { h: b.h }], "the history in a commit survives both a folder and a file rename, then reuse of the path");
  for (const path of ["e/x", "z"]) {
    const end = { at: 6, k: 0, by, ended: [path], ms: 1 };
    const after = await look(a, folder, said(4, a.h, "z"), said(5, b.h, "e/x"), end);
    const expected = path === "z" ? { h: a.h, over: end } : { h: a.h };
    is(await after.life("d/x", 0), expected, `the history began after the queried commit, then a rename and deletion of ${path}`);
    is(await after.life("d/x", 1), expected, `the renamed file's lifetime after deleting ${path}`);
  }
}
{
  // Follow the owner of x forward, one folder at a time, even where another history already has that name.
  // The index reads those names in shuffled order and must agree at every step and at every earlier commit.
  let seed = 25;
  const pick = (n) => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) % n);
  const lines = [], past = [], wrong = [];
  let folder = "d", owner;
  for (let step = 0; step < 12; step++) {
    const at = lines.length + 1, to = "d" + step;
    lines.push(said(at, hid(at), to + "/x"));
    if (!step || pick(2)) {
      owner = hid(at + 1);
      lines.push(said(at + 1, owner, folder + "/x"));
    }
    const move = { at: lines.length + 1, k: 0, by, move: folder, to };
    lines.push(move);
    past.push({ path: folder + "/x", at: move.at - 1, h: owner });
    const shuffled = [...lines], x = index();
    for (let i = shuffled.length - 1; i; i--) { const j = pick(i + 1); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
    await x.add(...shuffled);
    const w = new N.Names(x.lines, move.at);
    for (const { path, at, h } of past) {
      const got = await w.was(path);
      const life = await w.life(path, at);
      if (got?.h !== h || got.path !== to + "/x" || life.h !== h) wrong.push({ path, at, h, to, got, life });
    }
    folder = to;
  }
  is(wrong, [], "successive folder moves and assignments agree with the file at each commit");
}
{
  // found by its contents: one history and one file, or nothing
  const x = index(), s = "ab".repeat(32), t = "cd".repeat(32);
  await x.add(said(1, hid(30), "a.ipynb"), said(1, hid(31), "b.ipynb"), said(1, hid(32), "c.ipynb"), { lost: s, h: hid(30), at: 3 }, { lost: t, h: hid(31), at: 3 }, { lost: t, h: hid(32), at: 3 });
  const w = new N.Names(x.lines, 9), none = () => false;
  is(await N.foundAgain(w, new Map([["n.ipynb", s]]), none), [{ h: hid(30), path: "n.ipynb" }], "moved by another program");
  is(await N.foundAgain(w, new Map([["n.ipynb", s], ["m.ipynb", s]]), none), [], "two files have them: not guessed");
  is(await N.foundAgain(w, new Map([["n.ipynb", t]]), none), [], "two histories had them: not guessed");
  is(await N.foundAgain(w, new Map([["n.ipynb", s]]), (p) => p === "a.ipynb"), [], "its file is there again: a copy, not a move");
  is(await N.foundAgain(w, new Map([["n.ipynb", "0".repeat(64)]]), none), [], "other contents: another file");
  // gone, put back, edited, gone again: what it was seen with last counts, in whatever order that is said
  const u = "ef".repeat(32);
  await x.add({ lost: u, h: hid(30), at: 6 });
  const v = new N.Names(x.lines, 9);
  is([await N.foundAgain(v, new Map([["n.ipynb", s]]), none), await N.foundAgain(v, new Map([["n.ipynb", s], ["m.ipynb", u]]), none)], [[], [{ h: hid(30), path: "m.ipynb" }]], "only the last contents of a history are its file's");
  is(await N.foundAgain(new N.Names(x.lines, 5), new Map([["n.ipynb", s]]), none), [{ h: hid(30), path: "n.ipynb" }], "…of those the drive can have");
  await x.add({ lost: s, h: hid(30), at: 6 });
  is(await N.foundAgain(new N.Names(x.lines, 9), new Map([["n.ipynb", s], ["m.ipynb", u]]), none), [], "two contents in one commit: not guessed");
  await x.add({ lost: s, h: hid(30), at: 7 }, said(8, hid(30), "else.ipynb"));
  is(await N.foundAgain(new N.Names(x.lines, 9), new Map([["n.ipynb", s]]), none), [], "its file was somewhere else since: what it had there isn't known");
}
{
  // contents seen before the file was given its place say nothing of what it had there; seen there, or before its folder was
  // renamed with it, they do
  const s = "ab".repeat(32), none = () => false, found = async (...lines) => { const x = index(); await x.add(...lines); return (await N.foundAgain(new N.Names(x.lines, 9), new Map([["n.ipynb", s]]), none)).length; };
  const first = said(1, hid(1), "a/f"), then = said(5, hid(1), "b/f");
  is([await found(first, { lost: s, h: hid(1), at: 4 }), await found(first, then, { lost: s, h: hid(1), at: 4 }), await found(first, then, { lost: s, h: hid(1), at: 5 }), await found(first, { lost: s, h: hid(1), at: 4 }, { at: 6, k: 0, by, move: "a", to: "c" })], [1, 0, 1, 1], "contents count from where the file was said to be last, not from anywhere before");
}
{
  // a drive with many: what one file costs
  const x = index(), COUNT = 100_000;
  const put = (f, line) => { const l = x.m.get(f); if (l) l.push(line); else x.m.set(f, [line]); };
  for (let i = 0; i < COUNT; i++) for (const { folder, line } of await N.placed(said(1, (await L.sha256("h" + i)).slice(0, 32), `big/d${i % 100}/f${i}.ipynb`))) put(folder, line);
  const longest = Math.max(...[...x.m.values()].map((l) => l.length));
  ok(longest < 80, `100,000 histories: the longest piece of the index has ${longest} lines`);
  await x.add({ at: 2, k: 0, by, move: "big", to: "large" });
  const w = new N.Names(x.lines, 9);
  await w.at("other.ipynb");
  x.read.length = 0;
  const h = await w.at("large/d42/f4242.ipynb");
  is(h, (await L.sha256("h4242")).slice(0, 32), "…a folder of them renamed is one line, and each is found under its new name");
  ok(x.read.length <= 3 + longest, `…by reading few pieces (${x.read.length})`);
  is(await w.at("big/d42/f4242.ipynb"), undefined, "…and not under the old one");
  is((await w.page(h.slice(0, 3))).find((e) => e.h === h)?.path, "large/d42/f4242.ipynb", "…and listed with it");
}

// ---- a history's versions
const cells = (...inputs) => inputs.reduce((d, t, i) => d.set({ type: "cell", id: "c" + i, pos: i, input: t, cell_type: "code" }), codec.fromString("").set({ type: "settings", kernel: "python3" }));
async function typed(texts, from = [], who = "browserA", ms = 1000) {
  const s = new Session({ codec, patchStore: new MemoryPatchStore(from), clientId: who, clock: () => ms });
  await s.init();
  const made = texts.map((t) => s.commit(cells(...t)));
  s.close();
  return JSON.parse(JSON.stringify(made));
}
const linesOf = (envs) => envs.map(H.envLine);
const same = (h) => JSON.stringify([h.envs, h.marks, h.aside, h.whole]);
/** Two files of a history merged: each as its versions say it is, unless its document is given. */
async function merge(h, base, mine, theirs, c = codec, docs = []) {
  const s = await H.openHistory(h, c), side = (at, doc) => ({ at, doc: doc ?? H.valueAt(s, at) ?? c.fromString("") }), sides = [side(mine, docs[0]), side(theirs, docs[1])];
  s.close();
  return H.mergeEdits(h, base, ...sides, c);
}
{
  const a = await typed([["x"], ["x\ny"], ["x\ny", "z"]]), b = await typed([["x\ny", "zz"]], a, "browserB", 5);
  const all = linesOf([...a, ...b]), h = H.historyOf(all, codec);
  is([h.envs.length, h.whole, same(h) === same(H.historyOf(all.toReversed(), codec))], [4, true, true], "the same history whatever the order of the lines");
  ok(b[0].time > a[2].time, "a version is after those it was made on, whatever the clock said");
  is(H.shownMs(b[0]), 5, "…and shown with its maker's own time");
  // one lost in the middle: what was made on it is aside, until the document is written down again
  const cut = H.historyOf(all.filter((l) => l.id !== "e " + a[1].time), codec);
  is([cut.envs.map((e) => e.time), cut.aside.length, cut.whole], [[a[0].time], 2, false], "what can't be known is aside, and it's said");
  const v = (await H.linesFor(h, [b[0]], codec, null)).lines;
  is(v.length, 2, "a log's first line has the document with it");
  const again = H.historyOf([...all.filter((l) => l.id !== "e " + a[1].time), ...v], codec), s = await H.openHistory(again, codec);
  is([again.envs.length, again.aside, again.whole], [2, [a[2].time], false], "…from there on it's known again");
  ok(s.getCommittedDocument().isEqual(cells("x\ny", "zz")), "…as it was");
  is(s.getHeads(), [b[0].time], "…after all that is known before it");
  is(H.historyOf([...linesOf([a[0], b[0]]), ...v], codec).whole, false, "…and that something is missing is said, though nothing is aside");
  is(await merge(again, [a[0].time], [b[0].time], [b[0].time], codec), null, "…but nothing is merged by it");
  s.close();
  for (const e of [{ ...a[0], time: "x" }, { ...a[0], parents: ["../x"] }, null]) is(H.historyOf([{ id: "e " + e?.time, at: e }], codec).envs.length, 0, "a line that isn't a version is none");
  is([H.shownMs({ time: a[0].time, wall: 1e300 }), H.shownMs({ time: a[0].time, wall: 0 })], [1000, 1000], "a time that is no date isn't shown: its id's is");
  is(H.historyOf([...linesOf(a), { id: "e zzzzzzzzzzz_x", at: { ...a[0], time: "zzzzzzzzzzz_x" } }], codec).envs.length, 3, "a version later than any date is none");
}
{
  // what this app can't read, or doesn't know, may say anything: the rest is shown, and nothing is merged or made by it
  const a = await typed([["x\n\nk"]]), m = await typed([["x\n\nM"]], a, "browserA"), t = await typed([["T\n\nk"]], a, "browserB"), all = linesOf([...a, ...m, ...t]);
  const at = [[a[0].time], [m[0].time], [t[0].time]], full = H.historyOf(all, codec), files = new Map();
  ok(full.whole && !full.strange && (await merge(full, ...at)), "a history of these three versions is whole");
  const odd = [{ id: "z something", at: {} }, { id: "e " + a[0].time.replace("browserA", "browserX"), at: { v: 2 } }, { id: "f s", at: { sha: "s", at: [a[0].time] } }, { id: "v " + a[0].time, at: { time: a[0].time } }];
  for (const l of odd) {
    const h = H.historyOf([...all, l], codec);
    is([h.envs.length, h.whole, await merge(h, ...at), await H.stepTo(h, cells("else"), codec, 1, { outside: true })], [3, false, null, null], `a line it doesn't know (${l.id.slice(0, 11)}): not whole, nothing merged, no step made`);
  }
  // (as they were read: a part damaged or a line unread, though every version of it is known)
  apply(files, await L.addTo(files, L.newId(), all));
  const r = await L.readLogs(files), of = (x) => H.historyOf({ ...r, ...x }, codec);
  is([of({}).whole, of({ damaged: ["x"] }).whole, of({ unread: ["x"] }).whole], [true, false, false], "…nor is one whole if anything in its folder is damaged or unread");
  for (const l of [{ id: "v " + a[0].time.replace("browserA", "browserX"), at: { time: a[0].time.replace("browserA", "browserX"), records: [] } }, H.markLine({ sha: "s", at: [a[0].time.replace("browserA", "browserX")] })]) is(H.historyOf([...all, l], codec).whole, false, `something said of a version that isn't here (${l.id[0]}): not whole`);
  // a hash of a kind it doesn't know: also where what the version was made on is lost, and its document is written down or not
  const e = { id: "e " + m[0].time, at: { ...m[0], hash: "q9:1" } }, v = (await H.linesFor(H.historyOf(linesOf([...a, ...m]), codec), m, codec, null)).lines.find((l) => l.id.startsWith("v "));
  for (const [what, l] of [["", [...linesOf(a), e]], [", its document written down", [e, v]], [", its document lost", [e]]]) {
    const h = H.historyOf(l, codec);
    is([h.whole, h.strange, await H.stepTo(h, cells("else"), codec, 1, { outside: true })], [false, true, null], `a hash this app doesn't know${what}: not whole, and no step made`);
  }
}
{
  // a version whose document isn't what its maker saw: as good as lost, until its document is written down
  const a = await typed([["one\n\ntwo"], ["one\n\ntwo\nthree"], ["one\n\ntwo\nthree", "z"]]), h = H.historyOf(linesOf(a), codec), wrong = JSON.parse(JSON.stringify(a[1]).replace("three", "eight"));
  ok(JSON.stringify(wrong) !== JSON.stringify(a[1]), "(a patch changed)");
  const lines = linesOf([a[0], wrong, a[2]]), bad1 = H.historyOf(lines, codec), t = await typed([["ONE\n\ntwo"]], [a[0]], "browserB");
  is([bad1.envs.map((e) => e.time), bad1.aside, bad1.whole], [[a[0].time], [a[1].time, a[2].time], false], "a version that doesn't fit its hash isn't shown, nor what was made on it");
  is(await merge(H.historyOf([...lines, ...linesOf(t)], codec), [a[0].time], [a[1].time], [t[0].time]), null, "…and nothing is merged by it");
  const v = (await H.linesFor(h, [a[1]], codec, null)).lines.filter((l) => l.id.startsWith("v ")), back = H.historyOf([...lines, ...v], codec), s = await H.openHistory(back, codec);
  is([back.envs.length, back.aside, back.whole, s.versions().map((x) => s.verifyValue(x))], [3, [], false, ["ok", "ok", "ok"]], "…with its document written down it is right again, and what follows");
  s.close();
  is(H.historyOf([...lines, { ...v[0], at: { ...v[0].at, records: v[0].at.records.slice(1) } }], codec).envs.length, 1, "…unless that isn't what its maker saw either");
  is(H.historyOf([...linesOf(a), { id: "e " + t[0].time, at: { ...t[0], parents: [a[0].time], mergeParent: a[1].time } }], codec).whole, false, "a version merged from one it doesn't name is none");
}
{
  // a damaged part, from bytes to versions: 95 cells typed one after another, one byte changed
  const a = await typed(Array.from({ length: 95 }, (_, i) => Array.from({ length: i + 1 }, (_, j) => `thing ${j} fresh ` + "abcdefgh".repeat(100)))), all = linesOf(a), log = L.newId(), files = new Map();
  for (const l of all) apply(files, await L.addTo(files, log, [l]));
  const name = [...files.keys()].sort((x, y) => L.parseName(x).k - L.parseName(y).k)[0], was = files.get(name);
  let wrong = 0, whole = 0, healed = 0, tried = 0;
  for (let i = 20; i < Math.min(was.length, 1000); i += 127) {
    tried++;
    const f = new Map(files), b = was.slice();
    b[i] ^= 1;
    f.set(name, b);
    const r = await L.readLogs(f), h = H.historyOf(r, codec), lost = L.unsent(all, r.lines);
    for (const l of r.lines.values()) if (JSON.stringify(l) !== JSON.stringify(all.find((x) => x.id === l.id))) wrong++;
    if (h.whole || !lost.length) whole++;
    apply(f, await L.addTo(f, log, lost, r.damaged));
    const h2 = H.historyOf(await L.readLogs(f), codec), s = await H.openHistory(h2, codec);
    if (h2.whole && h2.envs.length === 95 && s.versions().every((t) => s.verifyValue(t) === "ok")) healed++;
    s.close();
  }
  is([wrong, whole, healed], [0, 0, tried], `a byte changed at ${tried} places: no line read is another, it's said, and the browser that has them puts them right`);
}
{
  // a file changed outside: one step, the same in every browser
  const a = await typed([["x"], ["x\ny"]]), h = { envs: a }, next = cells("x\ny\nout", "new");
  const s1 = await H.stepTo(h, next, codec, 77, { outside: true }), s2 = await H.stepTo({ envs: [...a].reverse() }, cells("x\ny\nout", "new"), codec, 77, { outside: true });
  is(JSON.stringify(s1), JSON.stringify(s2), "two browsers make one step of it");
  is([s1.parents, s1.wall, s1.meta], [[a[1].time], 77, { outside: true }], "…on the last version, with the file's time");
  is(decodePatchId(s1.time).timeMs, decodePatchId(a[1].time).timeMs + 1, "…and right after it: no clock is asked");
  is(await H.stepTo(h, cells("x\ny"), codec, 77, { outside: true }), null, "nothing changed: no step");
  // (the step's id is that of what it says, after what: not of the order its records come in, and another after another version)
  const other = codec.fromString(next.toString().split("\n").reverse().join("\n"));
  is((await H.stepTo(h, other, codec, 77, { outside: true })).time, s1.time, "…also one that has the file's cells in another order");
  const [p1, p2] = [await typed([["p"]], [a[0]], "browserP"), await typed([["q"]], [a[0]], "browserQ")], after = async (p) => (await H.stepTo({ envs: [a[0], ...p] }, next, codec, 77, { outside: true })).time;
  ok(decodePatchId(p1[0].time).timeMs === decodePatchId(p2[0].time).timeMs && (await after(p1)) !== (await after(p2)), "…and the same change of another version is another step");
  const so = await H.openHistory(h, codec);
  is(H.headsOf(so, [a[1].time, a[0].time, a[1].time]), [a[1].time], "of a version and one made on it, the last");
  so.close();
  is(await H.stepTo({ envs: [] }, codec.fromString(""), codec, 77, { outside: true }), null, "an empty file: no step");
  ok((await H.stepTo(h, cells("x"), codec, 77, { outside: true })).time > a[1].time, "an older version put back is one more step");
  const m = H.markLine({ sha: "s", at: [a[1].time] });
  is(H.versionsOf(H.historyOf([...linesOf(a), m], codec), "s"), [a[1].time], "a file known by its contents");
  is(H.versionsOf(H.historyOf([...linesOf(a.slice(0, 1)), m], codec), "s"), null, "…not if the version isn't here");
  const later = H.historyOf([...linesOf(a), m, H.markLine({ sha: "s", at: [a[0].time] })], codec);
  is(H.versionsOf(later, "s"), [a[1].time], "…the latest, where it was the file twice");
  // two browsers made the same edit: a file said to be one's, then both's
  const [x] = await typed([["same"]], a, "browserA"), [y] = await typed([["same"]], a, "browserB"), l = [...linesOf([...a, x, y]), H.markLine({ sha: "s", at: [y.time] }), H.markLine({ sha: "s", at: [y.time, x.time] })];
  is([H.versionsOf(H.historyOf(l, codec), "s"), H.versionsOf(H.historyOf(l.toReversed(), codec), "s")], [[x.time, y.time], [x.time, y.time]], "…and both versions, where it is two at once");
}
{
  // two edits at once
  const a = await typed([["one\ntwo\nthree\n4\n5", "k"]]), m = await typed([["one\nTWO\nthree\n4\n5", "k"]], a, "browserA"), t = await typed([["one\ntwo\nthree\n4\n5\nfour", "k2"]], a, "browserB");
  const h = H.historyOf(linesOf([...a, ...m, ...t]), codec), r = await merge(h, [a[0].time], [m[0].time], [t[0].time], codec);
  ok(r.doc.isEqual(cells("one\nTWO\nthree\n4\n5\nfour", "k2")), "both edits are in it");
  is(r.both, [{ type: "cell", id: "c0" }], "…and which cell both changed");
  const step = r.steps[0], h2 = H.historyOf(linesOf([...h.envs, step]), codec);
  is([r.steps.length, step.parents, step.meta], [1, [m[0].time, t[0].time].sort(), { merged: true }], "…made one version");
  is(JSON.stringify((await merge(h, [a[0].time], [t[0].time], [m[0].time], codec)).steps), JSON.stringify(r.steps), "…the same one in the other browser");
  // a side that is two tabs' versions is what its file says, first: a cell one of them deleted and the other wrote in
  const del = await (async () => { const s = new Session({ codec, patchStore: new MemoryPatchStore([...a]), clientId: "browserT" }); await s.init(); const e = s.commit(s.getCommittedDocument().delete({ type: "cell", id: "c0" })); s.close(); return JSON.parse(JSON.stringify(e)); })();
  const h3 = H.historyOf(linesOf([...a, ...m, ...t, del]), codec), q = await merge(h3, [a[0].time], [m[0].time, del.time], [t[0].time], codec);
  is([q.steps.length, q.steps[1].parents.includes(q.steps[0].time)], [2, true], "each side is one version before the two are merged");
  ok(["TWO", "four"].every((w) => JSON.stringify(q.doc.get({})).includes(w)), "…and what either file had is in it");
  is(await H.stepTo(h2, r.doc, codec, 1, { merged: true }), null, "…once");
  const orphan = { ...t[0], time: t[0].time.replace("browserB", "browserO"), parents: [a[0].time.replace("browserA", "browserL")] };
  const part = H.historyOf(linesOf([...h.envs, orphan]), codec);
  is([part.aside, await merge(part, [a[0].time], [m[0].time], [t[0].time], codec)], [[orphan.time], null], "with a version missing nothing is merged, whichever it is");
  const u = await typed([["one\ntwo\nthree\n4\n5", "k"]], [], "browserC");
  is(await merge(H.historyOf(linesOf([...a, ...m, ...u]), codec), [a[0].time], [m[0].time], [u[0].time], codec), null, "two histories with nothing in common aren't merged");
  // nothing to merge: the same versions, or one made on the other
  const A = [a[0].time], M = [m[0].time], T = [t[0].time], both = await typed([["one\nTWO\nthree\n4\n5\nfour", "k3"]], [...a, ...m, ...t], "browserB"), h4 = H.historyOf(linesOf([...a, ...m, ...t, ...both]), codec);
  const got = async (r) => (r = await r) && [r.doc.toString(), r.both, r.steps], of = (envs) => typed([], envs).then(() => H.openHistory({ envs }, codec)).then((s) => { const d = s.getCommittedDocument().toString(); s.close(); return d; });
  is(await got(merge(h, A, M, M)), [await of([...a, ...m]), [], []], "the same version on both sides: that document, and no step");
  is(await got(merge(h, A, [...M, ...T], [...T, ...M])), [await of([...a, ...m, ...t]), [], []], "…or the same two");
  is([await got(merge(h4, A, M, [both[0].time])), await got(merge(h4, A, [both[0].time], [...M, ...T]))], Array(2).fill([await of([...a, ...m, ...t, ...both]), [], []]), "…or one made on all of the other's: that one's");
  is(await merge(h, M, M, T), null, "from a version only one side was made from: both files stay");
  // (a field that isn't text, changed on both sides: the later version's, whichever side asks)
  const kernel = async (who, kernel) => { const s = new Session({ codec, patchStore: new MemoryPatchStore([...a]), clientId: who, clock: () => 1000 }); await s.init(); const e = s.commit(s.getCommittedDocument().set({ type: "settings", kernel })); s.close(); return JSON.parse(JSON.stringify(e)); };
  const k1 = await kernel("browserA", "sagemath"), k2 = await kernel("browserB", "magma"), h5 = H.historyOf(linesOf([...a, k1, k2]), codec), r1 = await merge(h5, A, [k1.time], [k2.time]), r2 = await merge(h5, A, [k2.time], [k1.time]);
  is([r1.doc.getOne({ type: "settings" }).kernel, r1.both, JSON.stringify(r1.steps) === JSON.stringify(r2.steps)], ["magma", [{ type: "settings" }], true], "another field changed on both sides: the later version's, and said; the same whoever merges");
  // a version that isn't here; a file that isn't what its versions say
  const gone = t[0].time.replace("browserB", "browserX");
  is([await merge(h, A, M, [gone]), await merge(h, A, [gone], T), await merge(h, [gone], M, T), await merge(h, A, M, [...T, gone]), await merge(h, A, [gone], [gone])], [null, null, null, null, null], "a version that isn't here: both files stay, and no error");
  is([await merge(h, A, M, T, codec, [cells("else")]), await merge(h, A, M, T, codec, [undefined, cells("else")]), await merge(h, A, M, M, codec, [cells("else")])], [null, null, null], "a file that isn't what its versions say isn't merged by them");
}
{
  // one text changed on both sides: by lines, and never on lines that touch, where patchflow's own merge can make a text that
  // nobody wrote
  const from = async (was, mine, theirs, ...rest) => { const a = await typed([[was, "k", ...rest]]), m = await typed([[mine, "k", ...rest]], a, "browserA"), t = await typed([[theirs, "k", ...rest]], a, "browserB"); return merge(H.historyOf(linesOf([...a, ...m, ...t]), codec), [a[0].time], [m[0].time], [t[0].time]); };
  for (const x of [["r = f(7)", "r = f(4) + g(7)", "r = f(4)"], ["r = f(7)", "r = f(4) + g(7)", "r = f(5)"], ["price = 7", "price = 9  # was 7", "price = 9\ntax = 2"], ["x = 7", "x = 4", "x = 4\ny = 7"], ["a\nb", "A\nb", "a\nB"], ["", "one", "two"]]) is([await from(...x), await from(x[0], x[2], x[1])], [null, null], `both files stay: ${JSON.stringify(x)}`);
  const r = await from("a\nb\nc\n", "A\nb\nc\n", "a\nb\nc\nd\n");
  is([r.doc.getOne({ type: "cell", id: "c0" }).input, r.both], ["A\nb\nc\nd\n", [{ type: "cell", id: "c0" }]], "changed apart: both changes, and it's said");
  // two tabs' versions of one cell, as a history shows them, whichever codec it is given: never a text that neither wrote; also
  // once somebody has only moved the cell
  for (const [was, x, y, want] of [["x = 7", "x = 4", "x = 4\ny = 7", "x = 4\nx = 4\ny = 7"], ["r = f(7)", "r = f(4) + g(7)", "r = f(4)", "r = f(4)\nr = f(4) + g(7)"], ["a\nb\nc\n", "A\nb\nc\n", "a\nb\nc\nd\n", "A\nb\nc\nd\n"], ["a\n", "b\n", "c\n", "b\nc\n"], ["a", "", "c", "c"]]) for (const [p, q] of [[x, y], [y, x]]) {
    const a = await typed([[was]]), m = await typed([[p]], a, "browserA"), t = await typed([[q]], a, "browserB"), both = [m[0].time, t[0].time].sort();
    const see = async (envs, at) => { const h = H.historyOf(linesOf(envs), codec), s = await H.openHistory(h, codec), r = [s.getCommittedDocument(), H.valueAt(s, at)].map((d) => d.getOne({ type: "cell", id: "c0" })), v = s.versions().every((z) => s.verifyValue(z) === "ok"); s.close(); return [...r.map((c) => c.input), r[0].pos, h.whole && v]; };
    is(await see([...a, ...m, ...t], both), [want, want, 0, true], `two tabs changed a cell: ${JSON.stringify([was, p, q])}`);
    const s = await H.openHistory({ envs: [...a, ...m, ...t] }, codec, { clientId: "browserC", clock: () => 1000 }), moved = JSON.parse(JSON.stringify(s.commit(s.getCommittedDocument().set({ type: "cell", id: "c0", pos: 9 }))));
    s.close();
    is([await see([...a, ...m, ...t, moved], [moved.time]), moved.parents], [[want, want, 9, true], both], "…and after it was moved");
    // (an older patchflow's, which didn't write down what it merged)
    const { mergeParent: _p, mergePatch: _q, ...older } = moved;
    is(await see([...a, ...m, ...t, older], [moved.time]), [want, want, 9, true], "…also where only its hash says what came out");
  }
  // the other records two tabs changed: deleted and only moved, deleted and written in, made in both
  {
    const cell = (id, pos, input) => ({ type: "cell", id, pos, input }), of = (...rs) => codec.fromString(rs.map((x) => JSON.stringify(x)).join("\n"));
    const all = byLines(codec).merge3(of(cell("a", 0, "a"), cell("b", 1, "b"), cell("c", 2, "c")), of(cell("c", 2, "c"), { type: "settings", id: "", x: 1 }), of(cell("a", 5, "a"), cell("b", 1, "bb"), { type: "settings", id: "", y: 2 }));
    is(codec.toString(all).split("\n").map((l) => JSON.parse(l)).map((x) => [x.type, x.id, x.input, x.x, x.y]).sort(), [["cell", "b", "bb"], ["settings", "", undefined, 1, 2]].map((x) => [...x, ...Array(5 - x.length)]), "two tabs' other records: a cell deleted stays deleted, unless its text was changed; one made in both has both's fields");
    const odd = JSON.parse('{"a":1,"__proto__":{"x":1}}');
    is(JSON.stringify(fields(odd, odd, { a: 1 })), '{"a":1}', "…and a field deleted is gone, whatever its name");
  }
  is((await from("x = 7", "x = 4", "x = 4")).both, [], "changed alike: that, and nothing to say");
  // a cell put in at the top moves those below it, and isn't an edit of them
  const top = await typed([["a", "b"]]), cell = (id, pos, input) => ({ type: "cell", id, pos, input, cell_type: "code" }), put = await (async () => { const s = new Session({ codec, patchStore: new MemoryPatchStore([...top]), clientId: "browserT", clock: () => 1000 }); await s.init(); const d = s.getCommittedDocument(), e = s.commit(d.set(cell("new", 0, "n")).set(cell("c0", 1, "a")).set(cell("c1", 2, "b"))); s.close(); return JSON.parse(JSON.stringify(e)); })(), wrote = await typed([["a", "B"]], top, "browserA");
  const q = await merge(H.historyOf(linesOf([...top, ...wrote, put]), codec), [top[0].time], [wrote[0].time], [put.time]);
  is([q.both, q.doc.get({ type: "cell" }).map((c) => c.input).sort()], [[], ["B", "a", "n"]], "a cell put in above one the other side wrote in: both, and nothing to say");
  is([await from("x\nx\nx\nx\n", "x\nx\nx\n", "x\nx\nx\nx\ny\n"), mergeLines("a\nb\nc", "b\nc", "a\nb\nC"), mergeLines("a", "a", "b")], [null, "b\nC", "b"], "one of some equal lines gone may be any of them");
}
{
  // a whiteboard: merged by its own records and rule; by a codec without one, never
  const plain = createImmerDbCodec(BOARD), of = (doc) => plain.fromString("").withRecords(toRecords(doc));
  const note = (id, f = {}) => ({ id, kind: "text", x: 0, y: 0, text: id, ...f }), group = (id, children = []) => ({ id, kind: "group", x: 0, y: 0, children }), doc = (nodes, f = {}) => ({ title: "B", nodes, edges: [], ...f });
  const from = async (envs, who, d) => { const s = new Session({ codec: boardCodec, patchStore: new MemoryPatchStore(envs), clientId: who, clock: () => 1000 }); await s.init(); const e = s.commit(of(d)); s.close(); return JSON.parse(JSON.stringify(e)); };
  // (merged both ways round; what the board shows, and what the person is told)
  const board = async (...docs) => {
    const a = await from([], "browserA", docs[0]), m = await from([a], "browserA", docs[1]), t = await from([a], "browserB", docs[2]), h = H.historyOf(linesOf([a, m, t]), boardCodec), at = [[a.time], [m.time], [t.time]];
    const r = await merge(h, ...at, boardCodec), q = await merge(h, at[0], at[2], at[1], boardCodec);
    is(JSON.stringify(q?.steps), JSON.stringify(r?.steps), "(the same step in the other browser)");
    if (!r) return null;
    const s = await H.openHistory(H.historyOf(linesOf([...h.envs, ...r.steps]), boardCodec), boardCodec);
    ok(s.getCommittedDocument().isEqual(r.doc), "(and the history says it)");
    s.close();
    const tree = (ns) => ns.map((n) => (n.kind === "group" ? [n.id, ...tree(n.children)] : n.id)), d = fromRecords(r.doc);
    return { tree: d.pages ? d.pages.map((p) => tree(p.nodes)) : tree(d.nodes), told: r.both.map((x) => x.id), d };
  };
  const show = (r) => r && [r.tree, r.told];
  const ab = [note("a", { text: "one" }), note("b", { text: "two" })], moved = await board(doc(ab), doc([note("a", { text: "one", x: 9 }), ab[1]]), doc([note("a", { text: "one more" }), ab[1]]));
  is([moved.d.nodes[0].x, moved.d.nodes[0].text, moved.told], [9, "one more", ["a"]], "a note moved here and written in there: both, and which note");
  is(show(await board(doc([group("g")]), doc([]), doc([group("g", [note("n", { text: "inserted" })])]))), [["n"], ["n"]], "a note put into a group the other side deleted: at the top, and said");
  is(show(await board(doc([group("g"), group("h"), note("n")]), doc([group("h", [group("g")]), note("n")]), doc([group("g", [group("h", [note("n")])])]))), [[["g", ["h", "n"]]], ["g"]], "two groups each moved into the other: all is there, and what was moved out is said");
  is(show(await board(doc([group("g", [note("n")])]), doc([]), doc([group("g", [note("n", { text: "written" })])]))), [["n"], ["n"]], "a note written in while its group was deleted: kept, at the top");
  const edge = { from: "a", to: "b" }, two = await board(doc(ab), doc(ab, { edges: [{ ...edge, label: "x" }] }), doc(ab, { edges: [{ ...edge, label: "y" }] }));
  is([two.d.edges.map((e) => e.label).sort(), two.told.length], [["x", "y"], 2], "two edges added between the same notes: both, and said");
  is((await board(doc(ab), doc([ab[0]]), doc(ab, { edges: [{ ...edge, label: "x" }] }))).told.length > 0, true, "an edge to a note the other side deleted: gone, and said");
  is(await board(doc(ab), doc([note("a", { text: "uno" }), ab[1]]), doc([note("a", { text: "eins" }), ab[1]])), null, "one note's text changed on both sides on one line: both files stay");
  const paged = { title: "B", pages: [{ id: "p", title: "", nodes: ab, edges: [] }] };
  is(await board(doc(ab), paged, doc([...ab, note("n")])), null, "one side gave the board pages: both files stay");
  const A = { ...edge, label: "A" }, B = { ...edge, label: "B" }, thick = { ...B, line: "thick" };
  const arrows = await board(doc(ab, { edges: [A, B] }), doc(ab, { edges: [A, thick] }), doc(ab, { edges: [B, A] }));
  is(arrows?.d.edges, [thick, A], "history follows the edited arrow through a reversal");
  // two tabs' versions, before anyone makes them one: nothing is out of reach there either
  const shown = async (...docs) => { const a = await from([], "browserA", docs[0]), m = await from([a], "browserA", docs[1]), t = await from([a], "browserB", docs[2]), s = await H.openHistory(H.historyOf(linesOf([a, m, t]), boardCodec), boardCodec), d = fromRecords(s.getCommittedDocument()); s.close(); return d; };
  is((await shown(doc([group("g")]), doc([]), doc([group("g", [note("n")])]))).nodes.map((n) => n.id), ["n"], "two tabs' versions together: the note is there");
  is((await shown(doc(ab), doc([note("a", { text: "uno" }), ab[1]]), doc([note("a", { text: "eins" }), ab[1]]))).nodes[0].text.match(/uno|eins/g).sort(), ["eins", "uno"], "…and both texts of a note");
  // one text changed in both tabs: by lines where that is plain, else both texts as they were written; never a third one. Also
  // once somebody has only moved the note
  for (const f of ["code", "text", "title", "detail"]) for (const [was, x, y, want] of [["x = 7", "x = 4", "x = 4\ny = 7", "x = 4\nx = 4\ny = 7"], ["r = f(7)", "r = f(4) + g(7)", "r = f(4)", "r = f(4)\nr = f(4) + g(7)"], ["a\nb\nc\n", "A\nb\nc\n", "a\nb\nc\nd\n", "A\nb\nc\nd\n"]]) for (const [p, q] of [[x, y], [y, x]]) {
    const one = (t, g = {}) => doc([note("n", { [f]: t, ...g })]), a = await from([], "browserA", one(was)), m = await from([a], "browserA", one(p)), t = await from([a], "browserB", one(q)), see = async (envs, at) => { const h = H.historyOf(linesOf(envs), boardCodec), s = await H.openHistory(h, boardCodec), r = [s.getCommittedDocument(), H.valueAt(s, at)].map((d) => fromRecords(d).nodes[0]); const v = s.versions().every((z) => s.verifyValue(z) === "ok"); s.close(); return [...r.map((n) => n[f]), r[0].x, h.whole && v]; };
    const both = [m.time, t.time].sort();
    is(await see([a, m, t], both), [want, want, 0, true], `two tabs changed a note's ${f}: ${JSON.stringify([was, p, q])}`);
    const moved = await from([a, m, t], "browserC", one(want, { x: 50 }));
    is([await see([a, m, t, moved], [moved.time]), moved.parents], [[want, want, 50, true], both], "…and after it was moved");
  }
  // other fields of a note both changed: a map key by key, a value over none, else the later tab's
  const fs = await shown(doc([note("n", { data: { k: 1 }, color: "red" })]), doc([note("n", { data: { k: 1, a: 2 }, color: "blue", w: 1 })]), doc([note("n", { data: { k: 1, b: { c: 3 } }, w: 2 })]));
  is([fs.nodes[0].data, fs.nodes[0].color, fs.nodes[0].w], [{ k: 1, a: 2, b: { c: 3 } }, "blue", 2], "two tabs' other fields");
  for (const [x, y] of [[doc(ab), paged], [paged, doc(ab)]]) { const d = await shown(x, y, x.pages ? { ...x, pages: [{ ...x.pages[0], nodes: [...ab, note("n")] }] } : doc([...ab, note("n")])); is((d.pages ?? [d]).flatMap((p) => p.nodes.map((n) => n.id)).sort(), ["a", "b", "n"], "…and a note added while the other gave the board pages, or took them away"); }
  const more = { ...paged, pages: [{ ...paged.pages[0], nodes: [ab[0], note("m")] }] }, each = await shown(doc(ab), more, doc([...ab, note("n")]));
  is(each.pages?.flatMap((p) => p.nodes.map((n) => n.id)).filter((x) => x !== "a").sort(), ["m", "n"], "…and one added on each side, and one deleted");
  // no rule for merging
  const a = await from([], "browserA", doc(ab)), m = await from([a], "browserA", doc([ab[0]])), p = await from([a, m], "browserA", doc([])), h = H.historyOf(linesOf([a, m, p]), plain);
  is([h.whole, h.envs.length, await merge(h, [a.time], [m.time], [p.time], plain)], [true, 3, null], "a kind of document with no rule for merging isn't merged, even one after another");
  // at random: every note and group is in reach, and every word typed by either side is there, or both files stay
  const rnd = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let merged = 0, wrong = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const r = rnd(seed), int = (n) => Math.floor(r() * n), start = [group("g0", [note("n0"), group("g1", [note("n1")])]), group("g2", [note("n2")]), note("n3")];
    let words = 0;
    const flat = (ns, up = null) => ns.flatMap((n) => [{ n, up }, ...(n.children ? flat(n.children, n) : [])]), edit = (who) => {
      const top = { children: structuredClone(start) };
      for (let i = 0; i < 4; i++) {
        const all = flat(top.children, top), x = all[int(all.length)], groups = [top, ...all.filter((y) => y.n.children).map((y) => y.n)], to = groups[int(groups.length)], k = r();
        if (!x || k < 0.3) to.children.push(note(who + i, { text: `new${who}${words++}` }));
        else if (k < 0.5) x.up.children.splice(x.up.children.indexOf(x.n), 1);
        else if (k < 0.8) { if (x.n !== to && !flat(x.n.children ?? []).some((y) => y.n === to)) { x.up.children.splice(x.up.children.indexOf(x.n), 1); to.children.push(x.n); } }
        else if (x.n.text) x.n.text = `typed${who}${words++}`;
      }
      return doc(top.children);
    };
    const a = await from([], "browserA", doc(start)), docs = [edit("m"), edit("t")], [m, t] = [await from([a], "browserA", docs[0]), await from([a], "browserB", docs[1])];
    if (!m || !t) continue;
    const res = await merge(H.historyOf(linesOf([a, m, t]), boardCodec), [a.time], [m.time], [t.time], boardCodec);
    if (!res) continue;
    merged++;
    const seen = flat(fromRecords(res.doc).nodes).map((x) => x.n), said = JSON.stringify(seen);
    if (seen.length !== res.doc.get({ type: "item" }).length || !docs.every((d) => flat(d.nodes).every((x) => !/^(new|typed)/.test(x.n.text ?? "") || said.includes(x.n.text)))) wrong++;
  }
  ok(merged > 100 && !wrong, `random boards: ${merged} of 150 merged, ${wrong} wrong`);
}
{
  // the whole document, now and then: never much more than the steps themselves
  const texts = Array.from({ length: 400 }, (_, i) => ["a".repeat(3000) + "\n" + "line ".repeat(200) + i, "x".repeat(i * 5)]), a = await typed(texts), h = H.historyOf(linesOf(a), codec);
  const every = H.VALUES.every;
  H.VALUES.every = 20_000;
  const { lines } = await H.linesFor(h, a, codec, null), vs = lines.filter((l) => l.id.startsWith("v ")), size = (l) => l.reduce((s, x) => s + JSON.stringify(x.at).length, 0);
  H.VALUES.every = every;
  ok(vs.length >= 1 && size(vs) * 3 < size(lines), `the document ${vs.length} times in ${a.length} versions, ${((100 * size(vs)) / size(lines)).toFixed(0)}% of it`);
  // both rules: the steps are `every` long, and four times the document
  const one = await typed([["a".repeat(131_072)], ["a".repeat(131_072), "b".repeat(266_240)]]), h1 = H.historyOf(linesOf(one), codec), many = await typed(Array.from({ length: 5 }, (_, i) => ["a".repeat(1000), String(i).repeat(80_000)])), h2 = H.historyOf(linesOf(many), codec);
  const count = async (h, l) => (await H.linesFor(h, l, codec, null)).lines.filter((l) => l.id.startsWith("v ")).length;
  const small = await typed(Array.from({ length: 20 }, (_, i) => [String(i).repeat(500)]));
  is([await count(h1, one), await count(h2, many), await count(H.historyOf(linesOf(small), codec), small)], [0, 1, 0], "…once the steps are both 256 KB and four times the document");
}
{
  // a version that doesn't go (another account's, or too long): the one made on it has its whole document, whatever goes before
  const a = await typed([["one"], ["one\n\nnot yours"], ["one\n\nnot yours\n\nmine"], ["one\n\nnot yours\n\nmine too"]]), h = H.historyOf(linesOf(a), codec), go = [a[0], a[2], a[3]];
  const { lines } = await H.linesFor(h, go, codec, 0, new Set([a[1].time])), back = H.historyOf(lines, codec), s = await H.openHistory(back, codec);
  is([back.envs.map((e) => e.time), back.aside, s.versions().map((x) => s.verifyValue(x)), lines.filter((l) => l.id.startsWith("v ")).length], [go.map((e) => e.time), [], ["ok", "ok", "ok"], 1], "one made on a version that doesn't go is read without it, and so is what follows");
  s.close();
  is(H.historyOf((await H.linesFor(h, go, codec, 0)).lines, codec).envs.length, 1, "(…which it couldn't be by its patch alone)");
}
{
  // …and one made on another file's, whose place this one took: a first version of its own, with nothing missing
  const a = await typed([["another file's"], ["another file's", "typed"], ["typed", "and more"]]), h = H.historyOf(linesOf(a), codec);
  const { lines } = await H.linesFor(h, a.slice(1), codec, null, new Set(), new Set([a[0].time])), back = H.historyOf(lines, codec);
  is([back.whole, back.envs.map((e) => [e.time, e.parents])], [true, [[a[1].time, []], [a[2].time, [a[1].time]]]], "made on another file's version: the first of its own, and all of it is there");
}

// ---- what a page shows of them (web/timetravel/everywhere.ts, worker.ts), with the worker here
{
  const { Everywhere, ASK, answer, serve } = { ...(await import("../timetravel/everywhere.ts")), ...(await import("./tt-ask.ts")), ...(await import("../timetravel/worker.ts")) };
  let page = null, hold = false, asked = 0;
  globalThis.document ??= { hidden: false };
  globalThis.Worker = class { constructor() { page = this; serve(); } postMessage(m) { asked++; if (!hold) globalThis.onmessage({ data: m }); } terminate() { page = null; } };
  globalThis.postMessage = (m) => page?.onmessage?.({ data: m });
  ASK.hereMs = 200;
  const until = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 10))) if (f()) return true; return false; };
  const shows = (files) => {
    let news = () => {};
    const its = { files }, off = answer({ id: "place", read: async () => its.files, watch: (f) => { news = f; return () => {}; } }, () => ({ path: "a", kind: "notebook" }));
    const all = new Everywhere({ key: () => "k", kind: "notebook", local: () => null, doc: (r) => r, changed() {} });
    return { its, all, off, news: () => news(null), close() { all.close(); off.off(); } };
  };
  const a = await typed([["one"], ["one", "two"], ["one", "two", "three"]]), log = L.newId(), files = async (l) => (await L.addTo(new Map(), log, l)).write;
  // the third there with its whole document, and the second on its way
  const third = (await H.linesFor(H.historyOf(linesOf(a), codec), [a[2]], codec, null, new Set([a[1].time]))).lines, some = await files([...linesOf([a[0]]), ...third]);
  const x = shows(some);
  await until(() => x.all.looked);
  is([x.all.versions().map((v) => [v.time, v.base, !!v.gap]), /couldn't be read/.test(x.all.words)], [[[a[0].time, null, false], [a[2].time, a[1].time, true]], true], "a version that isn't there yet: it is said that some are missing, and what was made on it isn't said to be made on another");
  x.its.files = await files(linesOf(a)); x.news();
  await until(() => x.all.versions().length === 3);
  is([x.all.versions().map((v) => [v.base, !!v.gap]), x.all.words], [[[null, false], [a[0].time, false], [a[1].time, false]], ""], "…and once it is there, nothing is missing");
  x.close();
  // the place closed as the worker is at it, and open again
  hold = true; asked = 0;
  const y = shows(some);
  await until(() => asked > 0);
  y.off.shut();
  await until(() => y.all.looked, 500);
  const shut = [y.all.versions().length, /aren't shown now/.test(y.all.words)];
  hold = false; y.news();
  is([shut, await until(() => y.all.versions().length === 2)], [[0, true], true], "a place closed while its versions are read: none is shown, and once it is open again they are");
  y.close();
}
{
  // no text in this part goes through patchflow's merge of texts, nor what is made of it: it can write what nobody typed
  const files = readdirSync(import.meta.dirname).filter((f) => /^tt-.*\.ts$/.test(f)), of = (f) => readFileSync(`${import.meta.dirname}/${f}`, "utf8").replace(/^\s*(\/\/|\/?\*).*$/gm, "");
  ok(files.length >= 5 && files.includes("tt-board.ts"), `the files of this part (${files})`);
  is(files.filter((f) => /mergeStrings3|mergeDbStrings|dbMerge3|db-merge3|threeWayMerge|exactRecords3|mergeText|patchMake|StringCodec/.test(of(f))), [], "none of them calls a merge of texts but by lines");
}
for (const b of bad) console.log("NOT OK " + b);
console.log(`${n} checks, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
