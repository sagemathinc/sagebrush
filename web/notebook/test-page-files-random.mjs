// ci: web-runner order=489 runner=bun
// What two notebooks' code and a person write to the same files while saves are slow (web/notebook/page-kernel.ts, Shared.keep):
// at random, in virtual time, each text ever written is in the end in the file, in an earlier version or in Trash; or its own
// code wrote over it, or deleted it and made the file anew, one that nobody had yet; or the page said that it isn't. And both Pythons have then what is there. The workspace and Python's
// files are stand-ins with the rules of web/workspace/api.ts and web/worker.ts; Shared is the page's own.
//   bun web/notebook/test-page-files-random.mjs [ROUNDS] [FIRST SEED]
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("page-kernel.ts", import.meta.url), "utf8");
const { normPath, parentOf, TRASH, within } = await import("../workspace/paths.ts"), { covers } = await import("./confine.js");
const ROUNDS = Number(process.argv[2] ?? 4000), FIRST = Number(process.argv[3] ?? 1);
let body = src.slice(src.indexOf("type Interp = {"), src.indexOf("\n}\n", src.indexOf("class Shared {")) + 3);
body = new Bun.Transpiler({ loader: "ts" }).transformSync(`const makeShared = () => {\n${body}\nreturn Shared; }; globalThis.made = makeShared;`);
const makeShared = (env, ...a) => { new Function("SCRATCH", "QUEUE_MAX", "BUSY_MS", "normPath", "parentOf", "TRASH", "within", "covers", body)(/^\/(tmp|\$pyjs)(\/|$)/, env.max, 1000, ...a); return globalThis.made(); };
const env = { max: 256 * 2 ** 20 }, Shared = makeShared(env, normPath, parentOf, TRASH, within, covers), Tight = makeShared({ max: 60 }, normPath, parentOf, TRASH, within, covers);
const enc = (t) => new TextEncoder().encode(t), dec = (b) => new TextDecoder().decode(b), J = JSON.stringify;
const words = (t) => t.match(/\w+;/g) ?? [];

/** One round; what is wrong with it. `steps`: given ones, instead of random ones. */
async function round(seed, steps, S = seed % 5 ? Shared : Tight) {
  let x = seed * 2654435761 >>> 0; const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  // ---- time: what waits, the earliest first
  let T = 0, id = 0; const due = [];
  const at = (ms, f) => due.push([T + ms, ++id, f]), wait = (ms) => new Promise((r) => at(ms, r));
  const calm = async () => { for (let i = 0; i < 60; i++) await null; };
  const run = async (until) => { for (let n = 0; ; ) { await calm(); if (!due.length || until?.()) return; due.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const [t, , f] = due.shift(); if (++n > 20000) throw new Error("no end"); T = t; f(); } };
  // ---- the workspace
  const files = new Map(), kept = new Set(), subs = [], log = []; let seq = 0, fid = 0, hold = 0, line = Promise.resolve();
  const err = (code) => Object.assign(new Error(code), { code }), keep = (d) => { for (const w of words(dec(d))) kept.add(w); };
  const tell = (op, o) => { const e = { ...op, kind: "file", seq: ++seq }; o?.collect?.push(e.seq); for (const f of subs) f({ ops: [e] }); };
  const locked = (f, o) => { const r = line.then(async () => { await wait(rnd(3) + (o?.collect ? hold : 0)); o?.admit?.(); return f(); }); line = r.catch(() => {}); return r; };
  const entry = (p) => { const e = files.get(p); return e && { path: p, kind: "file", fid: e.fid, rev: e.rev }; };
  const ws = {
    limits: { maxFileBytes: 1e8 }, watch(f) { subs.push(f); return () => {}; },
    async stat(p) { await wait(rnd(2)); return entry(p); },
    async list() { return [...files.keys()].map(entry); },
    async read(p) { await wait(rnd(3)); if (!files.has(p)) throw err("missing"); return { entry: entry(p), content: files.get(p).data }; },
    async dataFiles() { return [...files].map(([p, e]) => [p, e.data]); }, async readDataFiles(es) { return es.map((e) => [e.path, files.get(e.path)?.data]); },
    create: (p, o) => locked(() => { if (files.has(p)) throw err("exists"); files.set(p, { fid: "f" + ++fid, rev: 0, data: o.content }); keep(o.content); tell({ op: "create", path: p }, o); return entry(p); }, o),
    write: (p, data, o = {}) => locked(() => { const e = files.get(p); if (!e) throw err("missing"); if (o.base !== undefined && (o.base !== e.rev || o.fid !== e.fid)) throw err("conflict"); e.data = data; e.rev++; keep(data); tell({ op: "write", path: p }, o); return { entry: entry(p) }; }, o),
    async putFile(p, data, o = {}) { if (!(await ws.stat(p))) return ws.create(p, { ...o, content: data }).catch(async (e) => { if (e.code === "exists") return (await ws.write(p, data, { ...o })).entry; throw e; }); return (await ws.write(p, data, { collect: o.collect, admit: o.admit })).entry; },
    remove: (p, _x, _y, o) => locked(() => { if (!files.has(p)) throw err("missing"); files.delete(p); tell({ op: "remove", path: p, to: TRASH + p }, o); }, o),
    rename: (a, b, o) => locked(() => { const e = files.get(a); if (!e) throw err("missing"); if (files.has(b)) throw err("exists"); files.delete(a); files.set(b, e); tell({ op: "rename", path: a, to: b }, o); }, o),
  };
  const P = ["/a.txt", "/b.txt"].slice(0, 1 + rnd(2)), shared = new S(ws), said = [], own = new Set(), wrote = new Set(["init0;"]);
  files.set("/a.txt", { fid: "f0", rev: 0, data: enc("init0;") }); kept.add("init0;");
  // ---- a notebook: its Python's files, its worker's numbers, its messages each way in turn, taken only between two cells
  const make = (name) => {
    const nb = { name, py: new Map([...files].map(([p, e]) => [p, dec(e.data)])), n: 0, at: new Map(), gone: new Map(), inbox: [], busy: false, lastOut: 0 };
    nb.h = { all: true, given: [], made: new Map(), lacks: new Set() };
    const out = (f) => { const t = (nb.lastOut = Math.max(nb.lastOut, T + rnd(3))); at(t - T, f); };
    nb.take = () => { for (const m of nb.inbox.splice(0)) {
      if (m.given) out(() => shared.read(nb.k, m.given));
      else if (m.fsPut !== undefined && !(typeof m.after === "number" && (nb.at.get(m.fsPut) ?? 0) > m.after)) { if (m.data === null) nb.py.delete(m.fsPut); else nb.py.set(m.fsPut, dec(m.data)); }
    } };
    nb.k = { post(m) { nb.inbox.push(structuredClone(m)); if (!nb.busy) nb.take(); }, has: () => nb.h, sees: () => true, changed() {}, touched(p) { for (const q of [...nb.h.made.keys()]) if (within(q, p)) nb.h.made.delete(q); } };
    const o = { has: nb.h, from: nb.k, may: () => true, reach: () => true, refused() {}, unread() {}, say: (t) => said.push(t) };
    const send = (did, ps, heard) => { const n = ++nb.n; for (const p of ps) nb.at.set(p, n); out(() => { heard?.(); shared.heard(nb.h, n); shared.keep(did, o); }); };
    nb.does = ([op, p, to]) => {
      const was = nb.py.get(p);
      if (op === "rm") { if (was === undefined) return; nb.py.delete(p); const x = {}; nb.gone.set(p, x);
        // (nobody had it, as the page hears of this)
        return send({ changes: [{ path: p, data: null }] }, [p], () => { if (!files.has(p)) { x.of = words(was); if (x.anew) for (const y of x.of) own.add(y); } }); }
      if (op === "mv") { if (was === undefined || to === p) return; for (const w of words(nb.py.get(to) ?? "")) own.add(w); nb.py.delete(p); nb.py.set(to, was); return send({ changes: [{ path: p, data: null }, { path: to, data: enc(was) }], rename: { from: p, to, dirs: [] } }, [p, to]); }
      const w = `${name}${++fid};`; wrote.add(w);
      for (const y of words(op === "w" ? was ?? "" : "")) own.add(y);
      { const x = nb.gone.get(p); if (x) { x.anew = true; for (const y of x.of ?? []) own.add(y); } }
      nb.gone.delete(p);
      const t = op === "w" ? w : (was ?? "") + w;
      nb.py.set(p, t); send({ changes: [{ path: p, data: enc(t) }] }, [p]);
    };
    shared.interps.add(nb.k);
    return nb;
  };
  await Promise.all([shared.all(() => true), run()]);
  const A = make("a"), B = make("b");
  const person = async (op, p) => { const w = `p${++fid};`, e = files.get(p); try { if (op === "rm") await ws.remove(p); else { await (e ? ws.write(p, enc(op === "w" ? w : dec(e.data) + w)) : ws.create(p, { content: enc(w) })); wrote.add(w); } } catch {} };
  // ---- what each does
  const trace = steps ?? Array.from({ length: 6 + rnd(10) }, () => { const who = "aabbp"[rnd(5)], op = ["a", "a", "a", "w", "w", "rm", ...(who === "p" ? [] : ["mv"])][rnd(who === "p" ? 6 : 7)], p = P[rnd(P.length)]; return [who, op, p, ...(op === "mv" ? [P[P.length - 1]] : []), rnd(4) ? 0 : rnd(40)]; });
  if (!steps) hold = [0, 10, 60, 300][rnd(4)];
  const each = trace.map((s) => [s[0], s.slice(1, -1), s.at(-1)]);
  for (const [who, s, ms] of each) {
    if (who === "hold") { hold = s[0]; continue; }
    if (who === "p") void person(...s);
    else { const nb = who === "a" ? A : B; nb.busy = !!rnd(2); nb.does(s); if (nb.busy) at(rnd(20), () => { nb.busy = false; nb.take(); }); else nb.take(); }
    if (ms) { const end = T + ms; at(ms, () => {}); await run(() => T >= end); } else await calm();
  }
  await run();
  const there = Object.fromEntries([...files].map(([p, e]) => [p, dec(e.data)])), bad = [];
  const lost = [...wrote].filter((w) => !kept.has(w) && !own.has(w));
  if (lost.length && !said.some((t) => /too much is waiting|faster than it can be saved|isn't renamed|isn't deleted|isn't saved/.test(t))) bad.push(`lost ${lost}`);
  if (!said.some((t) => /isn't/.test(t))) for (const nb of [A, B]) { const has = Object.fromEntries(nb.py); for (const p of new Set([...Object.keys(there), ...Object.keys(has)])) if (there[p] !== has[p]) bad.push(`${nb.name} has ${p} ${J(has[p])}, there is ${J(there[p])}`); }
  return { bad, there, kept, said, trace, hold };
}
let failed = 0, checks = 0; const ok = (name, good, why, was) => { checks++; if (!good) failed++; console.log(`${good ? "ok  " : "FAIL"} ${name} ${why}${good ? "" : " " + J(was)}`); };
export { round };
// ---- three of them by hand, with saves that take long: [who, what, file, then so long]
const many = async (name, steps, good, why) => { let bad; for (let seed = 1; seed <= 200 && !bad; seed++) { const r = await round(seed, steps, Shared); if (r.bad.length || !good(r)) bad = { seed, ...r, kept: [...r.kept] }; } ok(name, !bad, why, bad); };
const f = "/a.txt", slow = ["hold", 500, 0];
await many("PF-delete", [slow, ["a", "a", f, 30], ["p", "a", f, 100], ["a", "a", f, 30], ["a", "rm", f, 30]], (r) => !r.there[f], "two appends, an edit between them, then deleted: what the second wrote is in Trash");
await many("PF-other", [slow, ["a", "a", f, 30], ["p", "a", f, 100], ["a", "a", f, 30], ["b", "a", f, 30]], () => true, "…or another notebook appends while both wait: each text is in a version");
await many("PF-truncate", [["hold", 500, 0], ["a", "w", "/b.txt", 20], ["a", "w", f, 5], ["p", "a", f, 0], ["a", "rm", f, 30]], (r) => !r.there[f] && [...r.kept].length === 4, "written over as the person edits it, then deleted: what the code wrote is in Trash");
// (but one that somebody had, or that was saved before, is kept each time it is deleted)
await many("PF-had", [slow, ["a", "w", "/b.txt", 20], ["a", "w", f, 0], ["a", "rm", f, 0], ["a", "w", f, 0]], (r) => r.kept.size === 4 && r.there[f] === [...r.kept].at(-1), "the person's file written, deleted and written again while a save takes long: what was written first is in Trash");
await many("PF-had-saved", [["a", "w", "/t.txt", 200], slow, ["a", "w", "/b.txt", 20], ["a", "w", "/t.txt", 0], ["a", "rm", "/t.txt", 0], ["a", "w", "/t.txt", 0]], (r) => r.kept.size === 5, "…and so with one that its own code had saved before");
// ---- deleted by the person in the moment it is saved: made again with what the code wrote, and that is said, once
await many("PF-missing", [["hold", 20, 0], ["a", "a", f, 0], ["p", "rm", f, 0]], (r) => (r.there[f] === undefined ? !r.said.length : r.there[f].startsWith("init0;a") && !r.said.some((t) => /isn't/.test(t)) && r.said.filter((t) => /was deleted while/.test(t)).length <= 1), "deleted by the person as it is saved: there with what the code wrote, or in Trash with it; never said to be only in Python");
// ---- a temporary file made and deleted over and over: not one in Trash for each time
{ let puts = 0; const r = await round(3, [slow, ...Array.from({ length: 100 }, () => [["a", "w", "/t.txt", 0], ["a", "rm", "/t.txt", 0]]).flat()], Shared); puts = r.kept.size; ok("PF-again", puts <= 4 && !r.there["/t.txt"], "a file made and deleted a hundred times while a save takes long: only a few of them are kept", [puts, r.there]); }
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
