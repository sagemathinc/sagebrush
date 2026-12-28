// ci: web-runner order=403 runner=bun
// Snapshots of a history (tt-snap.ts, tt-reader.ts): random histories of two browsers and one that is offline for a month,
// each with a log of its own, read with their snapshots, without any, and with some of them damaged: the same every time. And
// how much of a long one is read to show its last versions, counted in files and bytes.
//   bun web/workspace/test-tt-snap.mjs [first seed] [count]
import "./tt-on-suites.mjs";
import { createImmerDbCodec } from "patchflow";
import * as L from "./tt-logs";
import * as S from "./tt-snap";
import { Reader } from "./tt-reader";
import { envLine, historyOf, linesFor, openHistory, valueAt } from "./tt-history";
import { kindLine, parted, whoLine } from "./tt-store";

const codec = createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] }), textOf = (d) => d?.getOne({ type: "text" })?.text ?? null;
let count = 0, failed = 0;
const ok = (c, what, detail) => { count++; if (!c) failed++; console.log((c ? "ok   " : "FAIL ") + what + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : "")); };
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** A history's place: its files, each with a tag that is new whenever it's written; and what was asked of it. */
function place() {
  const files = new Map(), snaps = new Map();
  let tags = 0;
  const put = (m, n, bytes) => m.set(n, { bytes, tag: `t${++tags}` }), list = (m) => [...m].map(([name, x]) => ({ name, size: x.bytes.length, tag: x.tag }));
  return {
    files, snaps, put,
    async add(log, lines) { const p = await L.addTo({ list: list(files), get: async (n) => files.get(n).bytes }, log, lines); for (const n of p.remove) files.delete(n); for (const [n, b] of p.write) put(files, n, b); },
    logs: () => new Map([...files].map(([n, x]) => [n, x.bytes])),
    opened: (s = snaps) => ({ parts: list(files), snaps: list(s), get: async (names) => new Map(names.map((n) => { const x = files.get(n) ?? s.get(n); if (!x) throw new Error("no file " + n); return [n, x.bytes]; })) }),
  };
}
/** What a history says, read whole at once, as an app without snapshots does. */
async function plain(p) {
  const r = await L.readLogs(p.logs()), h = historyOf(parted(r).versions, codec), s = await openHistory(h, codec);
  const out = { whole: h.whole, l: h.envs.map((e) => [e.time, textOf(valueAt(s, [e.time])), JSON.stringify(e.parents)]) };
  s.close();
  return out;
}
const all = async (r) => { while (await r.back()); await r.settle(); const l = []; for (const { env } of r.list()) l.push([env.time, textOf(await r.value(env.time)), JSON.stringify(env.parents)]); return { whole: r.whole, l }; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const TT0 = { ...L.TT }, SNAP0 = { ...S.SNAP }, stats = { versions: 0, snaps: 0, late: 0, merges: 0, partly: 0 };
// ---- the same logs read one piece at a time and in full
{
  const id = (i) => (1_700_000_000_000 + i * 1000).toString(36).padStart(11, "0") + "_one";
  const doc = (i) => codec.fromString(JSON.stringify({ type: "text", text: "edit " + i }));
  const edit = (i, parent = i - 1) => ({ time: id(i), parents: i ? [id(parent)] : [], patch: codec.makePatch(i ? doc(parent) : codec.fromString(""), doc(i)) });
  const rows = (start, end) => Array.from({ length: end - start }, (_, j) => envLine(edit(start + j)));
  const save = async (p) => {
    const r = await Reader.open(p.opened(), codec), s = await r.snapshot();
    r.close();
    if (!s?.bytes) throw new Error("no snapshot: " + JSON.stringify(s));
    p.put(p.snaps, s.name, s.bytes);
    return S.parseSnap(s.name);
  };
  const start = async (n) => {
    const p = place(), log = L.newId();
    await p.add(log, rows(0, n));
    await save(p);
    return { p, log };
  };
  {
    const p = place(), log = L.newId(), clear = () => { for (const f of p.files.values()) f.tag = ""; };
    await p.add(log, rows(0, 330)); clear();
    await save(p);
    await p.add(log, rows(330, 331)); clear();
    const r = await Reader.open(p.opened(), codec), got = await all(r);
    ok(got.l.length === 331 && same(got, await plain(p)), "a last part without a tag: the new edit in it is there", got.l.at(-1));
    r.close();
  }
  {
    const { p } = await start(20);
    await p.add(L.newId(), [envLine(edit(10.5, 10))]);
    const r = await Reader.open(p.opened(), codec), at = () => r.list()[19 - r.earlier]?.env.time, first = at();
    await r.value(id(10.5));
    ok(first === id(18) && at() === first, "an offline edit in the middle: the same version at position 19 before and after reading its text", [first, at()]);
    r.close();
  }
  {
    const { p } = await start(601);
    await p.add(L.newId(), [envLine(edit(0)), ...rows(601, 721)]);
    const n = await save(p);
    ok(n.versions === 721, "an edit sent again from before the last 600: counted just once in the next snapshot", n.versions);
  }
  {
    const { p, log } = await start(20), h = historyOf(rows(0, 22), codec);
    await p.add(log, (await linesFor(h, [edit(21)], codec, 0, new Set([id(20)]))).lines);
    const r = await Reader.open(p.opened(), codec), got = await all(r);
    ok(!got.whole && got.l.length === 21 && textOf(await r.value(id(21))) === "edit 21", "a full document after a missing edit can be shown, but the history is incomplete", [got.whole, got.l.length]);
    r.close();
  }
  {
    const p = place(), text = "x".repeat(40_000), log = L.newId();
    const last = codec.fromString(JSON.stringify({ type: "text", text }));
    await p.add(log, [...rows(0, 40), envLine({ ...edit(40), patch: codec.makePatch(doc(39), last) })]);
    await save(p);
    const sizes = await Promise.all([...p.files.values()].map(async (x) => (await L.unpack(x.bytes)).size));
    const exact = sizes.reduce((a, b) => a + b, 0);
    const reads = async (opened, limit, replay = false) => {
      let r;
      try {
        r = await Reader.open(opened, codec, limit);
        const at = textOf(await r.value(id(40)));
        if (replay) while (await r.back());
        return at === text && r.whole;
      } catch (e) { if (!/too long/.test(e.message)) throw e; return false; }
      finally { r?.close(); }
    };
    const raw = await reads(p.opened(new Map()), 35_000), snap = await reads(p.opened(), 35_000);
    ok(!raw && !snap && sizes.includes(40_000) && await reads(p.opened(), exact, true), "a separate long text read through a snapshot counts against the limit, once", { raw, snap, sizes });
  }
  {
    const { p } = await start(12);
    await p.add(L.newId(), rows(12, 24));
    const sizes = await Promise.all([...p.files.values()].map(async (x) => (await L.unpack(x.bytes)).size));
    let rejected = false;
    try { await all(await Reader.open(p.opened(), codec, Math.max(...sizes) + 5)); }
    catch (e) { if (!/too long/.test(e.message)) throw e; rejected = true; }
    ok(rejected, "the limit on unpacked logs counts both sides of a snapshot", sizes);
  }
  {
    const p = place(), log = L.newId();
    await p.add(log, [...rows(0, 20), envLine({ ...edit(19.5, 19), meta: { journal: true } })]);
    await save(p);
    await p.add(log, [envLine(edit(20, 19.5))]);
    const r = await Reader.open(p.opened(), codec);
    ok(r.base(id(20)) === id(19), "an edit after a run at a snapshot compares with the preceding edit", r.base(id(20)));
    r.close();
  }
  {
    L.TT.tail = 700;
    const p = place(), log = L.newId(), random = rng(78);
    const large = rows(0, 17).map(({ at }, i) => envLine({ ...at, meta: { note: Array.from({ length: i < 15 ? 600 : 9000 }, () => String.fromCharCode(65 + Math.floor(random() * 26))).join("") } }));
    await p.add(log, large.slice(0, 15));
    const a = await save(p);
    await p.add(log, large.slice(15));
    const b = await save(p);
    ok(a.lines === 14 && b.lines === 0 && S.newestFirst(p.opened().snaps)[0].is.versions === 17, "after seventeen parts become one the newer snapshot still comes first", [a, b]);
    Object.assign(L.TT, TT0);
  }
  {
    const p = place();
    await p.add(L.newId(), [...rows(0, 2), envLine({ ...edit(2), time: "zzzzzzzzzzz_x" })]);
    const r = await Reader.open(p.opened(), codec);
    await r.settle();
    ok(r.list().length === 2 && !r.whole, "an id outside the range of dates is absent from the list too", r.list().length);
    r.close();
  }
}

async function run(seed) {
  const names = rng(seed ^ 0x5bd1e995), real = crypto.getRandomValues;
  crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = names() * 256; return a; };
  try {
    const r = rng(seed), int = (n) => Math.floor(r() * n), p = place(), DAY = 86_400_000, fails = [];
    const bs = [0, 1, 2].map((i) => ({ i, log: L.newId(), envs: new Map(), sent: new Set(), away: false, skew: (i - 1) * 3 * DAY }));
    let now = 1_800_000_000_000, words = 0;
    const edit = async (b) => {
      const s = await openHistory({ envs: [...b.envs.values()].sort((x, y) => (x.time < y.time ? -1 : 1)) }, codec, { clientId: `c${b.i}`, clock: () => now + b.skew });
      const t = textOf(s.getCommittedDocument()) ?? "", ls = t.split("\n");
      if (s.getHeads().length > 1) stats.merges++;
      for (let k = 1 + int(3); k > 0; k--) { if (r() < 0.6 || ls.length < 3) ls.splice(int(ls.length + 1), 0, `w${++words}` + "x".repeat(int(30))); else ls.splice(int(ls.length), 1); }
      const e = JSON.parse(JSON.stringify(s.commit(s.getCommittedDocument().set({ type: "text", text: ls.join("\n") }))));
      s.close();
      b.envs.set(e.time, e);
      now += int(60_000);
    };
    const send = async (b) => {
      const l = [...b.envs.values()].filter((e) => !b.sent.has(e.time));
      if (!l.length) return;
      await p.add(b.log, [...(b.sent.size ? [] : [whoLine({ log: b.log, name: `browser ${b.i}` }), kindLine("text")]), ...l.map(envLine)]);
      for (const e of l) b.sent.add(e.time);
      stats.versions += l.length;
      // (it makes a snapshot as it's due, or as what it sent has its base far back)
      const o = p.opened(), due = S.isDue(o.parts, o.snaps), got = await (await Reader.open(o, codec)).snapshot(!due);
      if (got?.bytes) { stats.snaps++; if (!due) stats.late++; if (!(await S.checkSnap(got.name, got.bytes))) fails.push("a snapshot that isn't what its name says"); p.put(p.snaps, got.name, got.bytes); }
    };
    // (some of it once more, by a browser that lost its note of what it sent)
    const again = async (b) => { const l = [...b.envs.values()].filter((e) => b.sent.has(e.time)), i = int(l.length); if (l.length) { await p.add(b.log, l.slice(i, i + 1 + int(9)).map(envLine)); stats.again = (stats.again ?? 0) + 1; } };
    // (everything the others sent, as a document open in both gets it: it's kept here too, and sent once more)
    const take = async (b) => { for (const [id, l] of (await L.readLogs(p.logs())).lines) if (id.startsWith("e ")) b.envs.set(l.at.time, l.at); };
    for (let k = 0; k < 130; k++) {
      const b = bs[int(3)];
      if (k === 30) { bs[2].away = true; await take(bs[2]); }
      if (k === 110) { bs[2].away = false; now += 30 * DAY; }
      await edit(b);
      if (!b.away) { if (r() < 0.7) await send(b); if (r() < 0.08) await again(b); if (r() < 0.5) await take(b); }
    }
    for (const b of bs) { await send(b); if (r() < 0.5) await take(b); }
    const want = await plain(p), part = await Reader.open(p.opened(), codec), first = part.list();
    if (!want.whole) fails.push("not whole to begin with");
    // (what is shown first is right, the newest is among it, and how many there are is known)
    const by = new Map(want.l.map((x) => [x[0], x[1]]));
    if (part.more) stats.partly++;
    if (first.at(-1)?.env.time !== want.l.at(-1)[0]) fails.push("the newest version isn't there at once");
    if (part.earlier + first.length !== want.l.length) stats.off = (stats.off ?? 0) + 1;
    for (const { env } of first) if (textOf(await part.value(env.time)) !== by.get(env.time)) { fails.push(`another text at ${env.time}, or none`); break; }
    // (one far back, straight away: the list from there on, and its document)
    { const x = await Reader.open(p.opened(), codec), n = int(want.l.length), t = want.l[n][0]; while (x.more && !x.list().some((v) => v.env.time === t)) await x.back(n); if (textOf(await x.value(t)) !== by.get(t)) fails.push(`straight to ${t}: another text, or none`); x.close(); }
    // (every way of having it reads the same)
    const ways = { "with its snapshots": p.snaps, "without any": new Map(), "each cut short": new Map([...p.snaps].map(([n, x]) => [n, { ...x, bytes: x.bytes.slice(0, int(x.bytes.length)) }])),
      "some with another byte": new Map([...p.snaps].map(([n, x]) => { const y = x.bytes.slice(); if (r() < 0.6) y[int(y.length)] ^= 1 << int(8); return [n, { ...x, bytes: y }]; })), "some gone": new Map([...p.snaps].filter(() => r() < 0.5)) };
    for (const [what, m] of Object.entries(ways)) { const x = await Reader.open(p.opened(m), codec), got = await all(x); if (!same(got, want)) fails.push(`${what}: ${got.l.length} of ${want.l.length}, whole ${got.whole}, first other ${JSON.stringify(got.l.find((y, i) => !same(y, want.l[i])))}`); x.close(); }
    return fails;
  } finally { crypto.getRandomValues = real; }
}
{
  Object.assign(L.TT, { tail: 500, fan: 3, most: 8_000 }); Object.assign(S.SNAP, { every: 6, recent: 12 });
  const first = Number(process.argv[2] ?? 1), many = Number(process.argv[3] ?? 10), bad = [];
  for (let seed = first; seed < first + many && bad.length < 4; seed++) { let f; try { f = await run(seed); } catch (e) { f = [String(e?.stack ?? e).slice(0, 900)]; } if (f.length) bad.push([seed, ...f]); }
  ok(!bad.length, `${many} histories of two browsers and one a month behind read the same with their snapshots, without, and with damaged ones`, bad);
  ok(stats.snaps > many && stats.late > 0 && stats.merges > 0 && stats.partly > many / 2, "…with snapshots in all of them, late versions and merges among them", stats);
  console.log(JSON.stringify(stats));
  Object.assign(L.TT, TT0); Object.assign(S.SNAP, SNAP0);
}

// ---- a line sent again, whose number is another one's than its first: the piece before a snapshot ends where the snapshot
// was made, not where that line was first
{
  const doc = (i) => codec.fromString(JSON.stringify({ type: "text", text: `state ${i}` })), id = (i) => (1_700_000_000_000 + i * 1000).toString(36).padStart(11, "0") + "_one";
  const l = Array.from({ length: 640 }, (_, i) => envLine({ time: id(i), wall: 1_700_000_000_000 + i * 1000, patch: codec.makePatch(i ? doc(i - 1) : codec.fromString(""), doc(i)), parents: i ? [id(i - 1)] : [], userId: 0, version: i + 1 }));
  for (const [what, n, ...sent] of [["none", 400], ["the last one", 400, [399, 400]], ["one of before it", 400, [395, 396]], ["some of long before", 640, [18, 35]]]) for (const more of [false, true]) {
    const p = place(), log = L.newId(), whole = l.slice(0, n - (more ? 40 : 0));
    await p.add(log, [whoLine({ log, name: "one" }), kindLine("text"), ...whole.slice(0, 18)]); await p.add(log, whole.slice(18, 318)); await p.add(log, whole.slice(318));
    for (const [i, j] of sent) await p.add(log, l.slice(i, j).filter((x) => whole.includes(x)));
    const snap = await (await Reader.open(p.opened(), codec)).snapshot();
    p.put(p.snaps, snap.name, snap.bytes);
    // (…and what is written after it, some of it twice too)
    if (more) { await p.add(log, l.slice(n - 40, n)); for (const [i, j] of sent) await p.add(log, l.slice(i, j)); }
    const want = await plain(p), x = await Reader.open(p.opened(), codec), first = x.earlier + x.list().length, got = await all(x);
    ok(want.l.length === n && got.whole && same(got, want) && (more || first === n), `${n} versions, ${what} sent again${more ? ", and more after the snapshot" : ""}: read back to the first, all are there`, [want.l.length, got.l.length, got.whole, first]);
    x.close();
  }
}

// ---- a hundred thousand versions: what is read to show the last ones
{
  const p = place(), log = L.newId(), N = 100_000, id = (i) => (1_700_000_000_000 + i * 1000).toString(36).padStart(11, "0") + "_big", lines = Array.from({ length: 60 }, (_, i) => `line ${i}`);
  const at = (i) => codec.fromString(JSON.stringify({ type: "text", text: lines.join("\n") }));
  let doc = codec.fromString("");
  const env = (i) => { lines[(i * 7) % 60] = `line ${i} ${((i * 2654435761) >>> 0).toString(36)} ${"words and words ".repeat(1 + (i % 4))}`; const next = at(i), e = { time: id(i), wall: 1_700_000_000_000 + i * 1000, patch: codec.makePatch(doc, next), parents: i ? [id(i - 1)] : [], userId: 0, version: i + 1 }; doc = next; return e; };
  const batch = async (from, n) => { const l = from ? [] : [whoLine({ log, name: "one" }), kindLine("text")]; for (let i = from; i < from + n; i++) l.push(envLine(env(i))); await p.add(log, l); };
  // (the first ones only as long as real ones: nothing here may read them)
  await p.add(log, [whoLine({ log, name: "one" }), kindLine("text"), ...Array.from({ length: N - 2000 }, (_, i) => ({ id: `e ${id(i)}`, at: { time: id(i), parents: i ? [id(i - 1)] : [], patch: `no patch ${((i * 2654435761) >>> 0).toString(36)} ${"words and words ".repeat(8 + (i % 9))}` } }))]);
  doc = at(0);
  // (the first by hand, for the browser that makes it would have read all of these, once)
  const o = p.opened(), [[, l]] = S.logsOf(o.parts), last = l.at(-1), end = await L.endOf(p.files.get(last.name).bytes), e = { time: id(N - 2001), wall: 1, parents: [id(N - 2002)], userId: 0, version: N - 2000 };
  const name = { ...S.sizeOf(o.parts), versions: N - 2000, time: e.time.slice(0, 11), id: L.newId() };
  p.put(p.snaps, S.snapName(name), await S.writeSnap(name, { versions: N - 2000, through: { [log]: { n: last.k + end.n, id: end.id, k: last.k, tag: last.tag } }, heads: [{ env: e, log, records: [{ type: "text", text: lines.join("\n") }] }], recent: [], loose: [], who: { [log]: "one" }, kinds: ["text"] }, o.parts));
  let made = 0, most = { files: 0, bytes: 0 };
  for (let i = N - 2000; i < N; i += 20) {
    await batch(i, 20);
    const o = p.opened();
    if (S.isDue(o.parts, o.snaps)) { const r = await Reader.open(o, codec), got = await r.snapshot(); if (got) { made++; p.put(p.snaps, got.name, got.bytes); } for (const k of ["files", "bytes"]) most[k] = Math.max(most[k], r.read[k]); }
  }
  const r = await Reader.open(p.opened(), codec), l1 = r.list(), text = textOf(await r.value(id(N - 1))), first = { ...r.read }, total = [...p.files.values()].reduce((n, x) => n + x.bytes.length, 0);
  console.log(JSON.stringify({ first, most, made, listed: l1.length, earlier: r.earlier, files: p.files.size, total }));
  ok(text === lines.join("\n") && l1.at(-1).env.time === id(N - 1) && r.earlier + l1.length === N, "100,000 versions: the newest is shown, and how many there are is known", [l1.length, r.earlier]);
  ok(first.files <= 12 && first.bytes < 200_000 && first.bytes < total / 20, `…for which ${first.files} files of ${p.files.size + p.snaps.size} are read, ${Math.round(first.bytes / 1000)} KB of ${Math.round(total / 1000)}`, first);
  ok(made >= 4 && most.files <= 24 && most.bytes < 200_000, "…and no more is read to make the next snapshot", [made, most]);
  const before = { ...r.read }, was = l1.length;
  await r.back();
  ok(r.list().length > was && r.list().length < was + 1500 && r.read.bytes - before.bytes < 250_000, "a step back reads what lies between two snapshots, and no more", [was, r.list().length, before, r.read]);
  // (straight to one in the middle of a long stretch: its document costs two snapshots and what is between them)
  const f = await Reader.open(p.opened(), codec);
  await f.back(N - 1900);
  const got = { ...f.read }, L0 = Reader.LONG;
  Reader.LONG = 100;
  const d = textOf(await f.value(id(N - 1000)));
  Reader.LONG = L0;
  ok(typeof d === "string" && d.includes(`line ${N - 1000} `) && !d.includes(`line ${N - 999} `) && f.list().length > 1900 && f.read.files - got.files <= 16, "one far back: the list from there on in one step, and its document from the snapshots next to it", [f.list().length, got, f.read]);

  // (a snapshot of the last version of all, as one is whenever it was just made: that version is known as any other)
  const g = await (await Reader.open(p.opened(), codec)).snapshot(), all = p.opened();
  const top1 = await Reader.open({ ...all, snaps: [...all.snaps, { name: g.name, size: g.bytes.length, tag: "" }], get: async (l) => new Map([...await all.get(l.filter((n) => n !== g.name)), ...(l.includes(g.name) ? [[g.name, g.bytes]] : [])]) }, codec), q = await top1.quick(id(N - 1));
  ok(top1.list().length === 1 && q && textOf(q) === lines.join("\n") && top1.base(id(N - 1)) === id(N - 2) && top1.read.files <= 2, "a snapshot of the newest: its document is known at once, and what it was made on", [top1.list().length, !!q, top1.base(id(N - 1)), top1.read]);

  // ---- the same as a page shows it (web/timetravel/everywhere.ts, worker.ts), with its worker here: the last ones, and the
  //      rest only as somebody goes there
  const { Everywhere, sliderAt } = await import("../timetravel/everywhere.ts"), { answer, ASK } = await import("./tt-ask.ts"), { serve } = await import("../timetravel/worker.ts");
  let page = null, news = () => {};
  globalThis.document ??= { hidden: false };
  globalThis.Worker = class { constructor() { page = this; serve(); } postMessage(m) { globalThis.onmessage({ data: m }); } terminate() { page = null; } };
  globalThis.postMessage = (m) => page?.onmessage?.({ data: m });
  ASK.hereMs = 300;
  const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 10))) if (f()) return true; return false; };
  const read = { files: 0, bytes: 0 }, since = (x) => ({ files: read.files - x.files, bytes: read.bytes - x.bytes });
  const off = answer({ id: "place", read: async () => { throw new Error("all of it was read"); }, watch: (f) => { news = f; return () => {}; },
    open: async () => { const o = p.opened(); return { ...o, get: async (names) => { const m = await o.get(names); for (const b of m.values()) { read.files++; read.bytes += b.length; } return m; } }; } }, () => ({ path: "a", kind: "text" }));
  const v = new Everywhere({ key: () => "k", kind: "text", local: () => null, doc: (x) => x.find((y) => y.type === "text")?.text ?? null, changed() {} });
  await until(() => v.looked);
  const vs = v.versions(), newest = vs.at(-1);
  await until(() => v.docAt(newest.time) !== undefined);
  const opened = { ...read };
  ok(newest.time === id(N - 1) && v.docAt(newest.time) === lines.join("\n") && v.earlier + vs.length === N && v.words === "", "in the panel: the newest version and how many there are, at once", [vs.length, v.earlier, v.words]);
  ok(opened.files <= 12 && opened.bytes < 200_000, `…for which ${opened.files} files are read, ${Math.round(opened.bytes / 1000)} KB`, opened);
  await new Promise((r) => setTimeout(r, 300));
  ok(same(read, opened), "…and none of the earlier ones by itself", [read, opened]);
  // (somebody drags to one that isn't here: the slider stays where it is till that is, and all others keep their numbers)
  const slider = { max: "", value: "" }, tip = sliderAt(slider, vs, null, v), top = [tip?.time, slider.value, slider.max], on = vs[5], number = v.earlier + 5, to = v.earlier - 10;
  sliderAt(slider, vs, { time: on.time, end: false }, v);
  const there = slider.value;
  slider.value = String(to);
  const now = v.goTo(to), meanwhile = [sliderAt(slider, v.versions(), { time: on.time, end: false }, v) ?? null, slider.value, slider.max];
  let got2;
  await until(() => (got2 = sliderAt(slider, v.versions(), { time: on.time, end: false }, v)));
  ok(same([top, there, now, meanwhile], [[newest.time, String(N - 1), String(N - 1)], String(number), null, [null, String(to), String(N - 1)]]), "gone to one before those: the slider stays there while it's read", [top, there, now, meanwhile]);
  ok(got2?.time === id(to) && slider.value === String(to) && slider.max === String(N - 1) && v.versions().findIndex((x) => x.time === on.time) + v.earlier === number, "…then it's shown, and the slider hasn't jumped, nor have the others another number", [got2?.time, slider, v.earlier, v.versions().length]);
  ok(since(opened).files <= 12 && since(opened).bytes < 250_000, "…for which a step is read, not all", since(opened));
  // (told of news: nothing is read again if there is none, and with a new version what was read stays)
  const x0 = { ...read }, had = v.versions().length;
  news(null);
  await new Promise((r) => setTimeout(r, 700));
  const none = since(x0);
  await batch(N, 1);
  news(null);
  ok(none.files === 0 && (await until(() => v.versions().length === had + 1)) && v.versions().at(-1).time === id(N) && v.earlier + v.versions().length === N + 1, "news of nothing new: nothing is read; a new version: it's there, and those before stay", [none, had, v.versions().length, v.earlier]);
  v.close(); off.off();

  // (this browser's own: gone further back while a step is read, that is read too; and one that can't be read is said so)
  {
    let first = 40, reads = null, broken = false;
    const local = { earlier: () => first, versions: () => Array.from({ length: 50 - first }, (_, i) => ({ time: id(first + i), ms: first + i, index: i })), docAt: (t) => `at ${t}`,
      // (who asks while a step is read is given that one)
      back(n) { if (!reads) { const p = Promise.withResolvers(); reads = { promise: p.promise.then(() => { reads = null; if (broken) throw new Error("the database is closed"); first = n; }), end: p.resolve }; } return reads.promise; } };
    const w = new Everywhere({ key: () => null, kind: "text", local: () => local, doc: (x) => x, changed() {} });
    await until(() => w.looked);
    w.goTo(30); w.goTo(0);
    const before = [first, w.arrived()];
    reads.end();
    await until(() => first === 30);
    ok(same(before, [40, null]) && (await until(() => reads, 500)) && (reads.end(), await until(() => first === 0, 500)) && w.arrived()?.time === id(0), "gone further back while a step is read: that one comes too, without another touch", [before, first]);
    // (the place is gone meanwhile: this browser's own still come)
    first = 40; w.goTo(5); w.drop(); const left = w.arrived(); reads.end();
    ok(left === null && (await until(() => first === 5, 500)) && w.arrived()?.time === id(5), "…and where the page that has the other browsers' is closed meanwhile, this browser's own comes", [left, first]);
    first = 40; broken = true;
    w.goTo(3);
    const waits = w.arrived();
    reads.end();
    ok(waits === null && (await until(() => w.words !== "", 500)) && /couldn't be read/.test(w.words) && w.arrived() === undefined, "…and where a step can't be read, that is said, and what is shown stays", [waits, w.words]);
    w.close();
  }
}
console.log(`${count} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
