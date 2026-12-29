// ci: web-runner order=489 runner=bun
// What two notebooks' code and a person write to the same files while saves are slow (web/notebook/page-kernel.ts, Shared.keep):
// at random, in virtual time, each text ever written is in the end in the file, in an earlier version or in Trash; or its own
// code wrote over it, or deleted it and made the file anew, one that its cell made for itself; or the page said that it isn't.
// And both Pythons have then what is there. The workspace and Python's
// files are stand-ins with the rules of web/workspace/api.ts and web/worker.ts; Shared is the page's own.
//   bun web/notebook/test-page-files-random.mjs [ROUNDS] [FIRST SEED]
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("page-kernel.ts", import.meta.url), "utf8");
const { normPath, parentOf, TRASH, within } = await import("../workspace/paths.ts"), { covers } = await import("./confine.js");
const ROUNDS = Number(process.argv[2] ?? 4000), FIRST = Number(process.argv[3] ?? 1);
let body = src.slice(src.indexOf("type Interp = {"), src.indexOf("\n}\n", src.indexOf("class Shared {")) + 3);
body = new Bun.Transpiler({ loader: "ts" }).transformSync(`const makeShared = () => {\n${body}\nreturn Shared; }; globalThis.made = makeShared;`);
const makeShared = (env, ...a) => { new Function("SCRATCH", "QUEUE_MAX", "CHANGES_MAX", "BUSY_MS", "normPath", "parentOf", "TRASH", "within", "covers", body)(/^\/(tmp|\$pyjs)(\/|$)/, env.max, env.many ?? 10_000, 1000, ...a); return globalThis.made(); };
const env = { max: 256 * 2 ** 20 }, Shared = makeShared(env, normPath, parentOf, TRASH, within, covers), Tight = makeShared({ max: 60 }, normPath, parentOf, TRASH, within, covers), Few = makeShared({ max: env.max, many: 100 }, normPath, parentOf, TRASH, within, covers);
const enc = (t) => new TextEncoder().encode(t), dec = (b) => new TextDecoder().decode(b), J = JSON.stringify;
const words = (t) => t.match(/\w+;/g) ?? [];

/** One round; what is wrong with it. `steps`: given ones, instead of random ones. */
async function round(seed, steps, S = seed % 5 ? Shared : Tight) {
  let x = seed * 2654435761 >>> 0; const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  // ---- time: what waits, the earliest first
  let T = 0, id = 0; const due = [];
  const at = (ms, f) => due.push([T + ms, ++id, f]), wait = (ms) => new Promise((r) => at(ms, r));
  const calm = async () => { for (let i = 0; i < 60; i++) await null; };
  const run = async (until) => { for (let n = 0; ; ) { await calm(); if (!due.length || until?.()) return; due.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const [t, , f] = due.shift(); if (++n > 1e6) throw new Error("no end"); T = t; f(); } };
  // ---- the workspace
  const files = new Map(), trash = new Map(), subs = []; let seq = 0, fid = 0, word = 0, hold = 0, quick = 3, late = 0, news = 0, line = Promise.resolve();
  const err = (code) => Object.assign(new Error(code), { code }), texts = (e) => [...e.was, dec(e.data)];
  const tell = (op, o) => { const e = { ...op, kind: "file", seq: ++seq }; o?.collect?.push(e.seq); if (!o?.collect) for (const nb of nbs) for (const p of [op.path, op.to]) { const c = nb.cell.get(p); if (c) c.mine = false; nb.rid.delete(p); } const f = () => { for (const f of subs) f({ ops: [e] }); }; if (!late || o?.collect) return f(); news = Math.max(news, T + rnd(late)); at(news - T, f); };
  const nbs = [];
  const locked = (f, o) => { const r = line.then(async () => { await wait(rnd(quick) + (o?.collect ? hold : 0)); o?.admit?.(); return f(); }); line = r.catch(() => {}); return r; };
  const entry = (p) => { const e = files.get(p); return e && { path: p, kind: "file", fid: e.fid, rev: e.rev }; };
  const ws = {
    limits: { maxFileBytes: 1e8 }, watch(f) { subs.push(f); return () => {}; },
    async stat(p) { await wait(rnd(2)); return entry(p); },
    async list() { return [...files.keys()].map(entry); },
    async read(p) { await wait(rnd(3)); if (!files.has(p)) throw err("missing"); return { entry: entry(p), content: files.get(p).data }; },
    async dataFiles() { return [...files].map(([p, e]) => [p, e.data]); }, async readDataFiles(es) { return es.map((e) => [e.path, files.get(e.path)?.data]); },
    create: (p, o) => locked(() => { if (files.has(p)) throw err("exists"); files.set(p, { fid: "f" + ++fid, rev: 0, data: o.content, was: [], by: o.collect ? "code" : "person" }); tell({ op: "create", path: p }, o); return entry(p); }, o),
    write: (p, data, o = {}) => locked(() => { const e = files.get(p); if (!e) throw err("missing"); if (o.base !== undefined && (o.base !== e.rev || o.fid !== e.fid)) throw err("conflict"); e.was.push(dec(e.data)); e.data = data; e.rev++; if (!o.collect) e.by = "person"; tell({ op: "write", path: p }, o); return { entry: entry(p) }; }, o),
    async putFile(p, data, o = {}) { if (!(await ws.stat(p))) return ws.create(p, { ...o, content: data }).catch(async (e) => { if (e.code === "exists") return (await ws.write(p, data, { ...o })).entry; throw e; }); return (await ws.write(p, data, { collect: o.collect, admit: o.admit })).entry; },
    remove: (p, _x, _y, o) => locked(() => { if (!files.has(p)) throw err("missing"); const e = files.get(p), to = `${TRASH}${p}#${e.fid}`; files.delete(p); trash.set(to, e); tell({ op: "remove", path: p, to }, o); return { path: to, kind: "file", fid: e.fid, rev: e.rev }; }, o),
    emptyTrash: ([p], [e]) => locked(() => { const is = trash.get(p); if (is?.fid === e.fid && is.rev === e.rev) trash.delete(p); }, { collect: [] }),
    mkdir: (_p, o) => locked(() => {}, o),
    rename: (a, b, o) => locked(() => { const e = files.get(a); if (!e) throw err("missing"); if (files.has(b)) throw err("exists"); files.delete(a); files.set(b, e); tell({ op: "rename", path: a, to: b }, o); }, o),
  };
  const P = ["/a.txt", "/b.txt"].slice(0, 1 + rnd(2)), solo = !steps && seed % 3 === 0, shared = new S(ws), said = [], own = new Set(), wrote = new Set(["init0;"]);
  files.set("/a.txt", { fid: "f0", rev: 0, data: enc("init0;"), was: [], by: "person" });
  // ---- a notebook: its Python's files, its worker's numbers, its messages each way in turn, taken only between two cells
  const make = (name) => {
    const nb = { name, py: new Map([...files].map(([p, e]) => [p, dec(e.data)])), n: 0, at: new Map(), gone: new Map(), inbox: [], busy: false, lastOut: 0, /** what its cell did, by file: `mine`, one it made for itself */ cell: new Map(), /** what it deleted last, nobody having made it since */ rid: new Set() };
    nbs.push(nb);
    nb.h = { all: true, given: [], made: new Map(), lacks: new Set() };
    const out = (f) => { const t = (nb.lastOut = Math.max(nb.lastOut, T + rnd(3))); at(t - T, f); };
    nb.take = () => { for (const m of nb.inbox.splice(0)) {
      if (m.given) out(() => shared.read(nb.k, m.given));
      else if (m.fsPut !== undefined && !(typeof m.after === "number" && (nb.at.get(m.fsPut) ?? 0) > m.after)) { if (m.data === null) nb.py.delete(m.fsPut); else nb.py.set(m.fsPut, dec(m.data)); }
    } };
    nb.k = { post(m) { nb.inbox.push(structuredClone(m)); if (!nb.busy) nb.take(); }, has: () => nb.h, sees: () => true, changed() {}, touched(p) { for (const q of [...nb.h.made.keys()]) if (within(q, p)) nb.h.made.delete(q); } };
    const o = { has: nb.h, from: nb.k, may: () => true, reach: () => true, refused() {}, unread() {}, say: (t) => said.push(t) };
    const send = (did, ps, heard) => { const n = ++nb.n; for (const p of ps) nb.at.set(p, n); out(() => { for (const x of nbs) if (x !== nb) for (const p of ps) { const d = x.cell.get(p); if (d) d.mine = false; x.rid.delete(p); } heard?.(); shared.heard(nb.h, n); shared.keep(did, o); }); };
    nb.does = ([op, p, to]) => {
      if (op === "cell") return out(() => { nb.cell.clear(); shared.ended?.(nb.h); });
      if (op === "md") return send({ changes: [], folder: { path: "/d", present: true } }, []);
      const was = nb.py.get(p);
      if ((op === "rm" || op === "mv") && (was === undefined || to === p)) return;
      // (whose a file is, and whether it was there, is as the page hears of it)
      const its = () => {
        const c = nb.cell.get(p) ?? { mine: op !== "mv" && was === undefined && (nb.rid.has(p) || files.get(p)?.by !== "person") };
        nb.cell.set(p, c);
        nb.rid[op === "rm" ? "add" : "delete"](p);
        return c;
      };
      if (op === "rm") { const x = {}; nb.py.delete(p); nb.gone.set(p, x); return send({ changes: [{ path: p, data: null }] }, [p], () => { if (its().mine) { x.of = words(was); if (x.anew) for (const y of x.of) own.add(y); } }); }
      if (op === "mv") { if (was === undefined || to === p) return; for (const w of words(nb.py.get(to) ?? "")) own.add(w); nb.py.delete(p); nb.py.set(to, was); return send({ changes: [{ path: p, data: null }, { path: to, data: enc(was) }], rename: { from: p, to, dirs: [] } }, [p, to], () => { its(); nb.cell.set(to, { mine: false }); }); }
      const w = `${name}${++word};`; wrote.add(w);
      for (const y of words(op === "w" ? was ?? "" : "")) own.add(y);
      { const x = nb.gone.get(p); if (x) { x.anew = true; for (const y of x.of ?? []) own.add(y); } }
      nb.gone.delete(p);
      const t = op === "w" ? w : (was ?? "") + w;
      nb.py.set(p, t); send({ changes: [{ path: p, data: enc(t) }] }, [p], its);
    };
    shared.interps.add(nb.k);
    return nb;
  };
  await Promise.all([shared.all(() => true), run()]);
  const A = make("a"); let B = solo || steps?.some((s) => s[0] === "alone") ? A : make("b");
  const person = async (op, p) => { const w = `p${++word};`, e = files.get(p); try { if (op === "rm") await ws.remove(p); else if (op === "mv") await ws.rename(p, "/moved.txt"); else { await (e ? ws.write(p, enc(op === "w" ? w : dec(e.data) + w)) : ws.create(p, { content: enc(w) })); wrote.add(w); } } catch {} };
  // ---- what each does
  const trace = steps ?? Array.from({ length: 6 + rnd(10) }, () => { const who = "aabbp"[rnd(5)], op = ["a", "a", "a", "w", "w", "rm", ...(who === "p" ? [] : ["mv", "cell", "md"])][rnd(who === "p" ? 6 : 9)], p = P[rnd(P.length)]; return [who, op, p, ...(op === "mv" ? [P[P.length - 1]] : []), rnd(4) ? 0 : rnd(40)]; });
  if (!steps) hold = [0, 10, 60, 300][rnd(4)];
  const each = trace.map((s) => [s[0], s.slice(1, -1), s.at(-1)]);
  for (const [who, s, ms] of each) {
    if (who === "hold") { hold = s[0]; continue; }
    if (who === "quick") { quick = s[0]; continue; }
    // (what the person does is done in another tab, and this page hears of it up to so many ms later)
    if (who === "late") { late = s[0]; continue; }
    if (who === "alone") continue;
    if (who === "opens") { B = make("b"); void shared.all(() => true); continue; }
    // (the cell of notebook a goes on: it takes nothing in)
    if (who === "busy") { A.stuck = s[0]; if (!s[0]) { A.busy = false; A.take(); } continue; }
    if (who === "see") { s[0]({ shared, A, B }); continue; }
    if (who === "p") void person(...s);
    else { const nb = who === "a" ? A : B; nb.busy = !!rnd(2) || !!nb.stuck; nb.does(s); if (nb.stuck) { /* till it ends */ } else if (nb.busy) at(rnd(20), () => { nb.busy = false; nb.take(); }); else nb.take(); }
    if (ms) { const end = T + ms; at(ms, () => {}); await run(() => T >= end); } else await calm();
  }
  await run();
  const there = Object.fromEntries([...files].map(([p, e]) => [p, dec(e.data)])), bad = [], kept = new Set([...files.values(), ...trash.values()].flatMap(texts).flatMap(words));
  // (heard of late: the code's own may have been replaced as it waited; the person's never)
  const lost = [...wrote].filter((w) => !kept.has(w) && !own.has(w) && (!late || w[0] === "p"));
  if (lost.length && !said.some((t) => /too much is waiting|faster than it can be saved|isn't renamed|isn't deleted|isn't saved/.test(t))) bad.push(`lost ${lost}`);
  if (!said.some((t) => /isn't/.test(t))) for (const nb of [A, B]) { const has = Object.fromEntries(nb.py); for (const p of new Set([...Object.keys(there), ...Object.keys(has)])) if (there[p] !== has[p]) bad.push(`${nb.name} has ${p} ${J(has[p])}, there is ${J(there[p])}`); }
  return { bad, there, kept, wrote, said, trace, hold, trash: [...trash.values()].map(texts), was: Object.fromEntries([...files].map(([p, e]) => [p, e.was])) };
}
let failed = 0, checks = 0; const ok = (name, good, why, was) => { checks++; if (!good) failed++; console.log(`${good ? "ok  " : "FAIL"} ${name} ${why}${good ? "" : " " + J(was)}`); };
export { round };
// ---- three of them by hand, with saves that take long: [who, what, file, then so long]
const many = async (name, steps, good, why, times = 200) => { let bad; for (let seed = 1; seed <= times && !bad; seed++) { const r = await round(seed, steps, Shared); if (r.bad.length || !good(r)) bad = { seed, bad: r.bad, there: r.there, said: r.said, was: r.was, trash: r.trash.length > 12 ? r.trash.length : r.trash, kept: r.kept.size }; } ok(name, !bad, why, bad); };
const f = "/a.txt", slow = ["hold", 500, 0];
await many("PF-delete", [slow, ["a", "a", f, 30], ["p", "a", f, 100], ["a", "a", f, 30], ["a", "rm", f, 30]], (r) => !r.there[f], "two appends, an edit between them, then deleted: what the second wrote is in Trash");
await many("PF-other", [slow, ["a", "a", f, 30], ["p", "a", f, 100], ["a", "a", f, 30], ["b", "a", f, 30]], () => true, "…or another notebook appends while both wait: each text is in a version");
await many("PF-truncate", [["hold", 500, 0], ["a", "w", "/b.txt", 20], ["a", "w", f, 5], ["p", "a", f, 0], ["a", "rm", f, 30]], (r) => !r.there[f] && [...r.kept].length === 4, "written over as the person edits it, then deleted: what the code wrote is in Trash");
await many("PF-between", [["hold", 100, 0], ["a", "w", "/b.txt", 5], ["a", "w", "/c.txt", 0], ["a", "w", "/d.txt", 0], ["busy", 1, 0], ["a", "w", f, 5], ["p", "w", f, 150], ["a", "w", f, 0], ["busy", 0, 0]], (r) => r.kept.size === 7, "a save of the person's between two writes of a cell, which hasn't read it yet: all three are there, or in earlier versions");
// (but one that was there before the cell goes to Trash each time it is deleted, and the file made after that is a new one)
const each = (n, p) => Array.from({ length: n }, () => [["a", "w", p, 0], ["a", "rm", p, 0]]).flat();
for (const [name, h] of [["PF-had", slow], ["PF-had-quick", ["quick", 14, 0]]]) await many(name, [h, ["a", "w", "/b.txt", 20], ["a", "w", f, 0], ["a", "rm", f, 0], ["a", "w", f, 0]], (r) => J(r.trash.map((t) => t.length)) === "[2]" && r.trash[0][0] === "init0;" && !r.was[f].length, "the person's file written, deleted and made again: in Trash as it was and with what was written first; the new one is a file of its own");
await many("PF-had-saved", [["a", "w", "/t.txt", 200], slow, ["a", "cell", "", 0], ["a", "w", "/b.txt", 20], ["a", "w", "/t.txt", 0], ["a", "rm", "/t.txt", 0], ["a", "w", "/t.txt", 0]], (r) => J(r.trash.map((t) => t.length)) === "[2]" && !r.was["/t.txt"].length, "…and so with one that an earlier cell made");
await many("PF-had-ten", [["alone", 0], ["a", "w", "/t.txt", 0], ["a", "cell", "", 0], ["quick", 14, 0], ...each(10, "/t.txt")], (r) => r.trash.length === 10, "one that an earlier cell made, written and deleted ten times: ten in Trash", 20);
await many("PF-had-late", [["alone", 0], ["quick", 14, 0], ...each(300, "/u.txt"), ["a", "cell", "", 0], ["a", "w", "/t.txt", 0], ["a", "cell", "", 0], ...each(10, "/t.txt")], (r) => r.trash.length === 11, "…and also while an earlier cell's changes still wait: ten, and the last of that one's temporary file", 5);
// ---- deleted by the person in the moment it is saved: made again with what the code wrote, and that is said, once
await many("PF-missing", [["hold", 20, 0], ["a", "a", f, 0], ["p", "rm", f, 0]], (r) => (r.there[f] === undefined ? !r.said.length : r.there[f].startsWith("init0;a") && !r.said.some((t) => /isn't/.test(t)) && r.said.filter((t) => /was deleted while/.test(t)).length <= 1), "deleted by the person as it is saved: there with what the code wrote, or in Trash with it; never said to be only in Python");
await many("PF-moved", [["hold", 200, 0], ["a", "w", "/b.txt", 20], ["a", "a", f, 0], ["p", "mv", f, 60]], (r) => r.there["/moved.txt"] === "init0;" && !!r.there[f] && !r.said.some((t) => /Trash/.test(t)) && r.said.filter((t) => /was renamed while .* is \/moved.txt now$/.test(t)).length === 1, "renamed by the person while a save of it waits: said, with its new name, and nothing of Trash");
// ---- a temporary file made and deleted over and over: only its last round is in Trash
const last = (n) => (r) => r.trash.length === 1 && r.trash[0].at(-1) === `a${n};` && !r.there["/t.txt"];
for (const [name, n, h, times] of [["PF-loop-300", 300, ["quick", 14, 0], 10], ["PF-loop-1000", 1000, ["quick", 14, 0], 3], ["PF-loop-slow", 300, slow, 10]]) await many(name, [["alone", 0], h, ...each(n, "/t.txt").map((s, i) => [...s.slice(0, 3), i % 2 ? (i * 3) % 7 : 0])], last(n), `a file made and deleted ${n} times, a round every 0 to 6 ms, a save ${h === slow ? "half a second" : "0 to 13 ms"}: one in Trash, the last`, times);
await many("PF-loop-given", [["quick", 14, 0], ...each(20, "/t.txt").map((s) => [...s.slice(0, 3), 30])], (r) => r.trash.length === 1 && !r.there["/t.txt"], "…also with another notebook open that is shown each round", 5);
await many("PF-loop-written", [["quick", 3, 0], ...each(5, "/t.txt").map((s) => [...s.slice(0, 3), 30]), ["b", "w", "/t.txt", 60], ...each(5, "/t.txt").map((s) => [...s.slice(0, 3), 30])], (r) => r.trash.length === 6 && r.trash[1].length === 2, "…but once that has written it, between two rounds: each from then on, and what it wrote is an earlier version", 20);
await many("PF-loop-changed", [["alone", 0], ["a", "w", "/t.txt", 60], ["p", "a", "/t.txt", 60], ...each(5, "/t.txt").map((s) => [...s.slice(0, 3), 60]).slice(1)], (r) => r.trash.length === 5, "…and one that the person has changed since: each", 20);
await many("PF-loop-after", [["alone", 0], ["a", "w", "/t.txt", 60], ["hold", 300, 0], ["a", "w", "/b.txt", 5], ["a", "w", "/c.txt", 5], ["a", "rm", "/t.txt", 0], ["a", "md", "/d", 0], ["a", "w", "/t.txt", 0], ["a", "rm", "/t.txt", 5], ["a", "cell", "", 5], ["p", "a", "/t.txt", 0]], (r) => r.trash.length === 2 && r.trash.some((t) => t.length === 2 && /p\d+;$/.test(t[1])), "…also if the cell has ended by then and its last rounds still wait: the person's change stays in Trash", 20);
await many("PF-loop-after-moved", [["alone", 0], ["a", "w", "/t.txt", 60], ["hold", 300, 0], ["a", "w", "/b.txt", 5], ["a", "w", "/c.txt", 5], ["a", "rm", "/t.txt", 0], ["a", "md", "/d", 0], ["a", "w", "/t.txt", 0], ["a", "rm", "/t.txt", 5], ["a", "cell", "", 5], ["p", "mv", "/t.txt", 0]], (r) => /^a\d+;$/.test(r.there["/moved.txt"] ?? "") && r.trash.length === 1 && r.kept.size === 5, "…and renamed by the person then: it is there under its new name", 20);
await many("PF-loop-opened", [["alone", 0], ["a", "w", "/t.txt", 60], ["opens", 0], ["b", "a", "/t.txt", 60], ["a", "rm", "/t.txt", 60], ["a", "w", "/t.txt", 60], ["a", "rm", "/t.txt", 60]], (r) => r.trash.length === 2 && r.trash.some((t) => t.length === 2 && /b\d+;$/.test(t[1])), "a notebook opened after the cell made it, and changed it: that stays in Trash", 20);
// ---- the person's change comes from another tab, and is heard of after the next save: by the file itself, not by that news
for (const ms of [5, 30, 200]) await many(`PF-late-${ms}`, [["alone", 0], ["late", ms, 0], ["quick", 14, 0], ...each(4, "/t.txt").map((s, i) => [...s.slice(0, 3), (i * 3) % 7]), ["p", "a", "/t.txt", 0], ...each(3, "/t.txt").map((s, i) => [...s.slice(0, 3), (i * 5) % 11]), ["p", "a", "/t.txt", 3], ...each(4, "/t.txt").map((s, i) => [...s.slice(0, 3), (i * 3) % 7])], (r) => [...r.wrote].every((w) => w[0] !== "p" || r.kept.has(w)), `a temporary file that the person changes in another tab, heard of up to ${ms} ms late: what the person wrote is there, or in Trash`, 1500);
// ---- too much waits: what goes is said, is let go of, and goes only if that helps
const held = (x, seen = new Set()) => { if (!x || typeof x !== "object" || seen.has(x)) return 0; seen.add(x); if (x instanceof Uint8Array) return x.length; return (x instanceof Map ? [...x.values()] : x instanceof Set ? [...x] : Object.values(x)).reduce((t, y) => t + held(y, seen), 0); };
{ let has; const text = (n) => enc("x".repeat(n)), did = (p, data) => ({ changes: [{ path: p, data }] });
  const said = [], o = (h) => ({ has: h.h, from: h.k, may: () => true, reach: () => true, refused() {}, unread() {}, say: (t) => said.push(t) });
  await round(1, [["alone", 0], slow, ["see", ({ shared, A }) => { shared.keep(did("/0", text(1)), o(A)); for (let i = 1; i <= 5; i++) { shared.keep(did("/" + i, text(20)), o(A)); shared.keep(did("/" + i, null), o(A)); } has = held(shared.queue); }, 0]], Tight);
  ok("PF-room", has <= 60 && said.length === 2, "five files written and deleted, more than may wait: those let go of are said, and not held any more", [has, said]);
  said.length = 0; let sizes;
  const r = await round(1, [["alone", 0], slow, ["a", "w", "/b.txt", 20], ["see", ({ shared, A }) => { shared.keep(did(f, enc("one;")), o(A)); shared.keep(did(f, null), o(A)); shared.keep(did("/c", text(50)), o(A)); shared.keep(did("/d", text(15)), o(A)); sizes = shared.bytes; }, 0]], Tight);
  ok("PF-no-room", r.kept.has("one;") && sizes === 54 && said.length === 1 && /isn't saved/.test(said[0]), "one that has no room even so: said, and nothing goes for it", [[...r.kept], sizes, said]); }
{ let size; const steps = Array.from({ length: 400 }, () => [["a", "w", "/t.txt", 0], ["a", "rm", "/t.txt", 0], ["a", "md", "/d", 0]]).flat();
  const r = await round(1, [["alone", 0], ["hold", 5000, 0], ...steps, ["see", () => {}, 5], ["see", ({ shared }) => { size = shared.queue.size; }, 0]], Few);
  ok("PF-many", size < 400 + 160 && r.trash.length === 1 && r.said.length === 1 && /faster than/.test(r.said[0]) && !r.there["/t.txt"], "more changes wait than may: the oldest rounds of a temporary file go, said once, and its last is in Trash", [size, r.trash, r.said, r.there]); }
{ let ms; const files = 6000, did = (changes, rename) => ({ changes, ...(rename && { rename }) }), one = enc("x");
  await round(1, [["alone", 0], ["see", ({ shared, A }) => {
    const o = { has: A.h, from: A.k, may: () => true, reach: () => true, refused() {}, unread() {}, say() {} }, t0 = performance.now();
    for (let i = 0; i < files; i++) { shared.keep(did([{ path: `/t${i}`, data: one }]), o); shared.keep(did([{ path: `/t${i}`, data: null }, { path: `/f${i}`, data: one }], { from: `/t${i}`, to: `/f${i}`, dirs: [] }), o); }
    ms = performance.now() - t0; shared.queue.clear();
  }, 0]], Shared);
  ok("PF-quick", ms < 1500, "six thousand files, each written under another name and renamed, all waiting: the time for each doesn't grow with them", Math.round(ms)); console.log(`     (${Math.round(ms)} ms)`); }
{ let left; const steps = Array.from({ length: 30 }, (_, i) => [["a", "w", `/n${i}`, 30], ["a", "rm", `/n${i}`, 30]]).flat();
  await round(1, [["quick", 3, 0], ...steps, ["see", ({ shared, B }) => { left = [shared.others?.get(B.h)?.by?.size ?? 0, shared.unread.get(B.h)?.size ?? 0, shared.waiting?.size ?? 0]; }, 0]], Shared);
  ok("PF-receipts", left.every((n) => !n), "thirty files made and deleted, and all of it read by the other notebook: nothing is kept of them", left); }
// (the shortest of its steps that still go wrong)
const least = async (seed, r) => {
  const S = seed % 5 ? Shared : Tight; let steps = [["hold", r.hold, 0], ...r.trace], was = r;
  for (let again = true; again; ) { again = false; for (let i = 1; i < steps.length; i++) { const t = steps.filter((_, j) => j !== i); for (let k = 0; k < 40; k++) { const n = await round(seed + 5 * k, t, S); if (n.bad.length) { steps = t; was = { ...n, seed: seed + 5 * k }; again = true; i--; break; } } } }
  return { seed: was.seed, tight: S === Tight, bad: was.bad, there: was.there, said: was.said, steps };
};
let bad = 0, first; const kinds = {};
for (let i = FIRST; i < FIRST + ROUNDS; i++) { const r = await round(i); if (r.bad.length) { bad++; const k = r.bad[0].replace(/[\d"].*/, "") + (i % 5 ? "" : " tight"); (kinds[k] ??= []).push(i); first ??= await least(i, r); } }
ok("PF-random", !bad, `${ROUNDS} rounds of two notebooks and a person at random: nothing written is lost unsaid, and each Python has what is there`, [bad, Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, v.slice(0, 5).concat(v.length)])), first]);
console.log(failed ? `page-files-random: ${failed} FAILED of ${checks}` : `page-files-random: all ${checks} passed`);
process.exit(failed ? 1 : 0);
