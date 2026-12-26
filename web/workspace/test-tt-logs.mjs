// ci: web-runner order=401 runner=bun
// TimeTravel in every browser, piece by piece: the logs' files (tt-logs.ts), the index of names (tt-names.ts) and a
// history from its lines (tt-history.ts). The random runs of three browsers are test-tt-logs-model.mjs.
//   bun web/workspace/test-tt-logs.mjs
import { Session, MemoryPatchStore, decodePatchId } from "patchflow";
import { notebookCodec as codec } from "../notebook/history.js";
import { createImmerDbCodec } from "../notebook/history.js";
import { dbMerge3 } from "../notebook/db-merge3.ts";
import { SCHEMA as BOARD } from "../board/history";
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
  // cut short anywhere, or with any byte changed: what is read is right, and never said to be whole
  const files = new Map(), log = L.newId();
  const rows = Array.from({ length: 40 }, (_, i) => row(i, { s: "é".repeat(i) + "€", i }));
  apply(files, await L.addTo(files, log, rows));
  const [name, bytes] = [...files][0];
  let wrong = 0, whole = 0, most = 0;
  for (let i = 0; i < bytes.length; i++) for (const b of [bytes.slice(0, i), Object.assign(bytes.slice(), { [i]: bytes[i] ^ 16 })]) {
    const r = await L.readLogs(new Map([[name, b]]));
    if (b.length < bytes.length) { for (const l of r.lines.values()) if (JSON.stringify(l) !== JSON.stringify(rows[Number(l.id.slice(2))])) wrong++; most = Math.max(most, r.lines.size); }
    // (the header's time, flags and system say nothing of the lines)
    if (!r.damaged.length && (b.length < bytes.length || i >= 10)) whole++;
  }
  is([wrong, whole], [0, 0], "a part cut short gives only its own lines, and is never taken for whole, nor is one with a byte changed");
  ok(most > 30, "…and most of them are read");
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
    ok(!q.lines.size && q.damaged.length >= 2, "lost or changed: its lines aren't given, and it's said");
    const p = await L.addTo(f, log, [row(3, { again: big })]);
    apply(f, p);
    is((await L.readLogs(f)).lines.size, 3, "…and written again with the next line that has it");
  }
  const most = L.TT.line;
  L.TT.line = 1000;
  is((await L.addTo(files, log, [row(8, "y".repeat(2000)), row(9)])).tooLong, ["x 8"], "a line too long for the drive is said, and the rest sent");
  L.TT.line = most;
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
  const w = new N.Names(x.lines);
  is(await Promise.all(["a.ipynb", "b.ipynb", "c.ipynb", "d.ipynb"].map((p) => w.at(p))), [undefined, hid(11), undefined, hid(10)], "renamed twice: the last word holds, for every name");
  await x.add(said(5, hid(12), "b.ipynb"));
  is([await w.at("b.ipynb"), (await w.entry(hid(11))).path], [hid(12), "b.ipynb"], "a path has the history given it last");
  await x.add({ at: 6, k: 0, by, h: hid(12), forgotten: true }, said(9, hid(12), "b.ipynb"));
  is([await w.at("b.ipynb"), (await w.entry(hid(12))).forgotten], [hid(11), true], "forgotten is forgotten, whatever is said later");
  // folders: a rename is one line; what is said later isn't moved by it
  await x.add(said(10, hid(20), "p/q/x.ipynb"), { at: 11, k: 0, by, move: "p", to: "r" }, said(12, hid(21), "p/q/x.ipynb"), said(12, hid(22), "p/z.ipynb"), { at: 13, k: 0, by, move: "r/q", to: "s" }, { at: 14, k: 0, by, move: "s", to: "p/q" });
  const y = new N.Names(x.lines);
  is([(await y.entry(hid(20))).path, (await y.entry(hid(21))).path, await y.at("p/q/x.ipynb"), await y.at("r/q/x.ipynb"), await y.at("p/z.ipynb")], ["p/q/x.ipynb", "p/q/x.ipynb", hid(21), undefined, hid(22)], "folders renamed one after another, and back");
  const z = new N.Names(x.lines, [N.renameFolder([], by, "p/q", "t"), { ...said(N.LATER, hid(20), "one.ipynb"), k: 1 }]);
  is([await z.at("t/x.ipynb"), await z.at("one.ipynb"), await z.at("p/q/x.ipynb")], [hid(21), hid(20), undefined], "…and what isn't sent yet comes last");
  is(N.numbered([{ ...said(N.LATER, hid(1), "b"), k: 7 }, { ...said(N.LATER, hid(2), "a"), k: 3 }], 40, by2).map((e) => [e.h, e.at, e.k, e.by]), [[hid(2), 40, 0, by2], [hid(1), 40, 1, by2]], "numbered in their order as they're sent");
  // lines that aren't an index's
  const odd = index();
  for (const at of [null, 5, {}, { h: hid(1) }, said(0, hid(1), "a"), said(1, "short", "a"), said(1, hid(1), "/a"), said(1, hid(1), ""), { ...said(1, hid(1), "a"), forgotten: true }, said(1.5, hid(1), "a")]) for (const f of [N.byHistory(hid(1)), await N.byPath("a"), N.MOVES]) odd.m.set(f, [...(odd.m.get(f) ?? []), { id: at?.h ? `i ${at.h} ${at.at} ${at.k} ${at.by}` : "i", at }]);
  is([await new N.Names(odd.lines).at("a"), await new N.Names(odd.lines).entry(hid(1))], [undefined, undefined], "a line that isn't one says nothing");
}
{
  // found by its contents: one history and one file, or nothing
  const x = index(), s = "ab".repeat(32), t = "cd".repeat(32);
  await x.add(said(1, hid(30), "a.ipynb"), said(1, hid(31), "b.ipynb"), said(1, hid(32), "c.ipynb"), { lost: s, h: hid(30) }, { lost: t, h: hid(31) }, { lost: t, h: hid(32) });
  const w = new N.Names(x.lines), none = () => false;
  is(await N.foundAgain(w, new Map([["n.ipynb", s]]), none), [{ h: hid(30), path: "n.ipynb" }], "moved by another program");
  is(await N.foundAgain(w, new Map([["n.ipynb", s], ["m.ipynb", s]]), none), [], "two files have them: not guessed");
  is(await N.foundAgain(w, new Map([["n.ipynb", t]]), none), [], "two histories had them: not guessed");
  is(await N.foundAgain(w, new Map([["n.ipynb", s]]), (p) => p === "a.ipynb"), [], "its file is there again: a copy, not a move");
  is(await N.foundAgain(w, new Map([["n.ipynb", "0".repeat(64)]]), none), [], "other contents: another file");
}
{
  // a drive with many: what one file costs
  const x = index(), COUNT = 100_000;
  const put = (f, line) => { const l = x.m.get(f); if (l) l.push(line); else x.m.set(f, [line]); };
  for (let i = 0; i < COUNT; i++) for (const { folder, line } of await N.placed(said(1, (await L.sha256("h" + i)).slice(0, 32), `big/d${i % 100}/f${i}.ipynb`))) put(folder, line);
  const longest = Math.max(...[...x.m.values()].map((l) => l.length));
  ok(longest < 80, `100,000 histories: the longest piece of the index has ${longest} lines`);
  await x.add({ at: 2, k: 0, by, move: "big", to: "large" });
  const w = new N.Names(x.lines);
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
  is(await H.mergeEdits(again, [a[0].time], [b[0].time], [b[0].time], codec), null, "…but nothing is merged by it");
  s.close();
  for (const e of [{ ...a[0], time: "x" }, { ...a[0], parents: ["../x"] }, null]) is(H.historyOf([{ id: "e " + e?.time, at: e }], codec).envs.length, 0, "a line that isn't a version is none");
}
{
  // a file changed outside: one step, the same in every browser
  const a = await typed([["x"], ["x\ny"]]), h = { envs: a }, next = cells("x\ny\nout", "new");
  const s1 = await H.stepTo(h, next, codec, 77, { outside: true }), s2 = await H.stepTo({ envs: [...a].reverse() }, cells("x\ny\nout", "new"), codec, 77, { outside: true });
  is(JSON.stringify(s1), JSON.stringify(s2), "two browsers make one step of it");
  is([s1.parents, s1.wall, s1.meta], [[a[1].time], 77, { outside: true }], "…on the last version, with the file's time");
  is(decodePatchId(s1.time).timeMs, decodePatchId(a[1].time).timeMs + 1, "…and right after it: no clock is asked");
  is(await H.stepTo(h, cells("x\ny"), codec, 77, { outside: true }), null, "nothing changed: no step");
  is(await H.stepTo({ envs: [] }, codec.fromString(""), codec, 77, { outside: true }), null, "an empty file: no step");
  ok((await H.stepTo(h, cells("x"), codec, 77, { outside: true })).time > a[1].time, "an older version put back is one more step");
  const m = H.markLine({ sha: "s", at: [a[1].time] });
  is(H.versionsOf(H.historyOf([...linesOf(a), m], codec), "s"), [a[1].time], "a file known by its contents");
  is(H.versionsOf(H.historyOf([...linesOf(a.slice(0, 1)), m], codec), "s"), null, "…not if the version isn't here");
}
{
  // two edits at once
  const a = await typed([["one\ntwo\nthree", "k"]]), m = await typed([["one\nTWO\nthree", "k"]], a, "browserA"), t = await typed([["one\ntwo\nthree\nfour", "k2"]], a, "browserB");
  const h = H.historyOf(linesOf([...a, ...m, ...t]), codec), r = await H.mergeEdits(h, [a[0].time], [m[0].time], [t[0].time], codec);
  ok(r.doc.isEqual(cells("one\nTWO\nthree\nfour", "k2")), "both edits are in it");
  is(r.both, [{ type: "cell", id: "c0" }], "…and which cell both changed");
  const step = r.steps[0], h2 = H.historyOf(linesOf([...h.envs, step]), codec);
  is([r.steps.length, step.parents, step.meta], [1, [m[0].time, t[0].time].sort(), { merged: true }], "…made one version");
  is(JSON.stringify((await H.mergeEdits(h, [a[0].time], [t[0].time], [m[0].time], codec)).steps), JSON.stringify(r.steps), "…the same one in the other browser");
  // a side that is two tabs' versions is what its file says, first: a cell one of them deleted and the other wrote in
  const del = await (async () => { const s = new Session({ codec, patchStore: new MemoryPatchStore([...a]), clientId: "browserT" }); await s.init(); const e = s.commit(s.getCommittedDocument().delete({ type: "cell", id: "c0" })); s.close(); return JSON.parse(JSON.stringify(e)); })();
  const h3 = H.historyOf(linesOf([...a, ...m, ...t, del]), codec), q = await H.mergeEdits(h3, [a[0].time], [m[0].time, del.time], [t[0].time], codec);
  is([q.steps.length, q.steps[1].parents.includes(q.steps[0].time)], [2, true], "each side is one version before the two are merged");
  ok(["TWO", "four"].every((w) => JSON.stringify(q.doc.get({})).includes(w)), "…and what either file had is in it");
  is(await H.stepTo(h2, r.doc, codec, 1, { merged: true }), null, "…once");
  const orphan = { ...t[0], time: t[0].time.replace("browserB", "browserO"), parents: [a[0].time.replace("browserA", "browserL")] };
  const part = H.historyOf(linesOf([...h.envs, orphan]), codec);
  is([part.aside, await H.mergeEdits(part, [a[0].time], [m[0].time], [t[0].time], codec)], [[orphan.time], null], "with a version missing nothing is merged, whichever it is");
  const u = await typed([["one\ntwo\nthree", "k"]], [], "browserC");
  is(await H.mergeEdits(H.historyOf(linesOf([...a, ...m, ...u]), codec), [a[0].time], [m[0].time], [u[0].time], codec), null, "two histories with nothing in common aren't merged");
}
{
  // a whiteboard: merged by its own records with the notebook's rule (dbMerge3); by a codec without one, never
  const plain = createImmerDbCodec(BOARD), exact = { ...plain, merge3: dbMerge3((x) => plain.fromString(x), (d) => plain.toString(d), BOARD) };
  const item = (d, id, f) => d.set({ type: "item", page: "p1", id, ...f }), root = item(item(plain.fromString("").set({ type: "doc", page: "", id: "", title: "B" }), "a", { text: "one", x: 1 }), "b", { text: "two", x: 2 });
  const from = async (envs, who, change) => { const s = new Session({ codec: exact, patchStore: new MemoryPatchStore(envs), clientId: who }); await s.init(); const e = s.commit(change(s.getCommittedDocument())); s.close(); return JSON.parse(JSON.stringify(e)); };
  const a = await from([], "browserA", () => root), m = await from([a], "browserA", (d) => item(d, "a", { x: 9 })), t = await from([a], "browserB", (d) => item(d, "a", { text: "one more" }));
  const h = H.historyOf(linesOf([a, m, t]), exact), r = await H.mergeEdits(h, [a.time], [m.time], [t.time], exact);
  ok(r.doc.isEqual(item(root, "a", { x: 9, text: "one more" })), "a note moved here and written in there: both");
  is(r.both, [{ type: "item", page: "p1", id: "a" }], "…and which note");
  is(await H.mergeEdits(h, [a.time], [m.time], [t.time], plain), null, "a kind of document with no rule for merging isn't merged");
}
{
  // the whole document, now and then: never much more than the steps themselves
  const texts = Array.from({ length: 400 }, (_, i) => ["a".repeat(3000) + "\n" + "line ".repeat(200) + i, "x".repeat(i * 5)]), a = await typed(texts), h = H.historyOf(linesOf(a), codec);
  const every = H.VALUES.every;
  H.VALUES.every = 20_000;
  const { lines } = await H.linesFor(h, a, codec, null), vs = lines.filter((l) => l.id.startsWith("v ")), size = (l) => l.reduce((s, x) => s + JSON.stringify(x.at).length, 0);
  H.VALUES.every = every;
  ok(vs.length >= 1 && size(vs) * 3 < size(lines), `the document ${vs.length} times in ${a.length} versions, ${((100 * size(vs)) / size(lines)).toFixed(0)}% of it`);
}
for (const b of bad) console.log("NOT OK " + b);
console.log(`${n} checks, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
