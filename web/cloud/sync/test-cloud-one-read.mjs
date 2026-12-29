// ci: web-sync.8 order=249
// My files' sync (web/workspace/cloud-volume.ts) between two devices, with one read that fails at any place: the folder's
// list, a file's sum or contents here, HEAD, or any object (contents, a common ancestor, a folder list, a snapshot, an index),
// for some syncs or till it is healed. Small random changes on both; after each sync:
//   GONE   a text that was in this folder isn't any more, nobody took it away, and the other device has it still
// and when all is healed and synced:
//   LOST   a text nobody took away is nowhere      APART   the two folders differ
// First the seeds that were red once, then others, with the stand-in core and the pinned Wasm one.
//
//   node web/cloud/sync/test-cloud-one-read.mjs          (SEED=<n>: that one, told; ROUNDS=<n> more from FROM=<n>)
//   (KIND=own|obj|all: which reads; MERGE=1: texts are put together; RELOAD=1: the page is opened again, with its record only,
//    before some syncs; GOON=1: only the end counts; CORE=mock|wasm)
import { readFileSync } from "node:fs";
import { buildEntry } from "./test-harness.mjs";
const { lineOf, VolumeSync, CloudError, sha256, mockCore, wasmCore, useCoreModule } = await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-reads-fail-entry.ts")));
useCoreModule(readFileSync(new URL("../../../wasm/sagebrush-cloud-core.wasm", import.meta.url)));
const env = (k) => process.env[k];
let core = mockCore, RELOAD = !!env("RELOAD"), MERGE = !!env("MERGE"), KIND = env("KIND") ?? "all";
const enc = new TextEncoder(), dec = new TextDecoder();
const ONE = env("SEED") ? Number(env("SEED")) : null;
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function folder(fault) {
  const m = new Map(), trash = [];
  const still = async (p, x) => { const was = m.get(p), sha = was ? await sha256(was) : null; return x === undefined || (m.get(p) === was && sha === x); };
  const blocked = (p) => [...m.keys()].some((q) => q.startsWith(p + "/") || p.startsWith(q + "/"));
  return { m, trash,
    async list() { fault("list"); const o = new Map(); for (const [p, b] of m) o.set(p, await sha256(b)); return o; },
    async sha(p) { fault("sha", p); return m.has(p) ? sha256(m.get(p)) : null; },
    async read(p) { fault("read", p); if (!m.has(p)) throw new Error("no " + p); return m.get(p); },
    async write(p, b, x) { if (!(await still(p, x)) || blocked(p)) return false; m.set(p, new Uint8Array(b)); return true; },
    async remove(p, x) { if (!(await still(p, x))) return false; trash.push(dec.decode(m.get(p))); m.delete(p); return true; },
    async rename(a, b, x) { if (!(await still(a, x))) return "changed"; if (m.has(b) || blocked(b)) return "taken"; m.set(b, m.get(a)); m.delete(a); return "done"; },
    watch() { return () => {}; },
    now() { return Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, b]) => [p, dec.decode(b)])); } };
}
const memStore = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };
function cloud() {
  const objects = new Map(); let head = { generation: 0, snapshot: null, index: [] };
  return { objects, head: async () => ({ ...head, index: [...head.index] }), push: async () => ({ push_id: "p", lease_ms: 60000 }), renew: async () => ({ lease_ms: 60000 }),
    putObject: async (_v, _p, n, b) => { objects.set(n, new Uint8Array(b)); },
    commit: async (_v, c) => { if (c.base_generation !== head.generation) throw new CloudError(409, "conflict", "HEAD moved", head); head = { generation: head.generation + 1, snapshot: c.snapshot, index: c.index }; return { generation: head.generation }; },
    read: async (_v, _k, id, r) => { if (!objects.has(id)) throw new CloudError(404, "missing", id); return r ? objects.get(id).slice(r[0], r[1] + 1) : objects.get(id).slice(); } };
}
const C = {}; const count = (k) => { C[k] = (C[k] ?? 0) + 1; };
async function story(seed) {
  const r = rng(seed), pick = (l) => l[Math.floor(r() * l.length)], log = [], { config, key } = await core.newVolume(), c = cloud(); let clock = 1.7e12, n = 0, F = null;
  const D = {};
  const hit = (d, what, p) => { const f = F; if (!f || f.d !== d || f.what !== what || (f.p !== undefined && f.p !== p) || f.left <= 0) return; f.hits++; if (--f.left <= 0) f.left = 0; if (what === "obj" && f.how === "damaged") return "damaged"; throw what === "obj" || what === "head" ? new CloudError(pick([500, 503, 403]), "http", "HTTP failed") : new Error("NotReadableError " + what); };
  for (const d of ["a", "b"]) {
    const files = folder((w, p) => hit(d, w, p)), seen = new Set();
    const client = { ...c, head: async () => { hit(d, "head"); return c.head(); }, read: async (v, k, id, x) => { seen.add(id); const h = hit(d, "obj", id), b = await c.read(v, k, id, x); if (h) b[b.length >> 1] ^= 1; return b; } };
    const store = memStore(), open = async () => new VolumeSync(files, { vid: "a".repeat(26), client, repo: await core.openWithKey(config, key), device: "dev-" + d, store, now: () => (clock += 1000), pause: () => 0,
      ...(MERGE ? { merge: (_p, b, m, t) => (b ? { bytes: enc.encode([dec.decode(m), dec.decode(t)].sort().join("+")) } : null) } : {}) });
    D[d] = { files, seen, open, s: await open() };
  }
  const taken = new Set(), has = (d) => new Set(Object.values(D[d].files.now()).flatMap((x) => x.split("+")));
  const word = () => "t" + ++n;
  const act = (d) => {
    const m = D[d].files.m, l = [...m.keys()], k = pick(["new", "new", "edit", "rm", "mv", "mv", "mvedit", "cp"]), ext = pick([".txt", ".txt", ".md"]), name = () => pick(["", "", "d/"]) + pick("abcdxyz") + n + ext;
    const say = (x) => log.push(`${d}: ${x}`), out = (t) => { for (const w of t.split("+")) taken.add(w); };
    if (k === "new" || !l.length) { const p = name(), w = word(); if (m.has(p)) return; m.set(p, enc.encode(w)); return say(`new ${p} ${w}`); }
    const p = pick(l), old = dec.decode(m.get(p));
    if (k === "edit") { const w = word(); m.set(p, enc.encode(w)); say(`edit ${p} ${old} -> ${w}`); return out(old); }
    if (k === "rm") { m.delete(p); say(`rm ${p} ${old}`); return out(old); }
    n++; const q = name(); if (m.has(q)) return;
    if (k === "cp") { m.set(q, m.get(p)); return say(`cp ${p} ${q} ${old}`); }
    m.set(q, m.get(p)); m.delete(p); say(`mv ${p} ${q} ${old}`);
    if (k === "mvedit") { const w = word(); m.set(q, enc.encode(w)); say(`edit ${q} ${old} -> ${w}`); out(old); }
  };
  const sync = async (d) => {
    if (RELOAD && r() < 0.4) { D[d].s = await D[d].open(); log.push(`(${d} reloaded)`); }
    const before = has(d), o = d === "a" ? "b" : "a", h0 = F?.hits ?? 0, s = await D[d].s.sync(), now = has(d), other = has(o), hits = (F?.hits ?? 0) - h0;
    log.push(`sync ${d}: ${s.state}${s.message ? " " + s.message.slice(0, 60) : ""}${s.trouble ? " trouble " + Object.keys(s.trouble) : ""}${hits ? ` (${hits} failed)` : ""} | ${JSON.stringify(D[d].files.now())}`);
    if (hits) { count("syncs with a failure"); if (s.state === "error") count(`STOP ${F.what}${F.role ? ":" + F.role : ""}`); }
    const gone = [...before].filter((w) => !now.has(w) && other.has(w) && !taken.has(w));
    if (gone.length) { count(`gone while ${F ? F.what + (F.d === d ? ' failed here' : ' failed on the other') : 'healed'}`); if (env("GOON")) log.push(`  (GONE ${gone} on ${d})`); else return `GONE ${gone} on ${d}`; }
    return null;
  };
  const rest = async () => { let was = ""; for (let i = 0; i < 6; i++) { for (const d of ["a", "b"]) { const g = await sync(d); if (g) return g; } const now = JSON.stringify([D.a.files.now(), D.b.files.now()]); if (now === was) break; was = now; } return null; };
  for (let i = 0; i < 3 + r() * 3; i++) act("a");
  let red = await rest();
  for (let round = 0; !red && round < 3; round++) {
    const d = pick(["a", "b"]), o = d === "a" ? "b" : "a", known = new Set(c.objects.keys());
    for (let i = 0; i < 1 + r() * 3; i++) act(o);
    if (r() < 0.8) { red = await sync(o); if (red) break; }
    for (let i = 0; i < r() * 2; i++) act(d);
    const kinds = KIND === "own" ? ["sha", "read", "list"] : KIND === "obj" ? ["obj", "obj", "obj", "head"] : ["sha", "read", "list", "obj", "obj", "obj", "obj", "head"], what = pick(kinds);
    const files = [...new Set([...D[d].files.m.keys(), ...D[o].files.m.keys()])], fresh = [...c.objects.keys()].filter((x) => !known.has(x)), all = [...c.objects.keys()];
    const old = r() < 0.3; F = { d, what, hits: 0, left: pick([1, 2, 1e9, 1e9]), how: pick(["damaged", "http"]), ...(what === "obj" ? { p: pick(old || !fresh.length ? all : fresh), role: old || !fresh.length ? "older" : "new" } : what === "sha" || what === "read" ? { p: pick(files) } : {}) };
    log.push(`FAULT ${d} ${what} ${String(F.p ?? "").slice(0, 12)} x${F.left} ${what === "obj" ? F.how : ""}`);
    for (let i = 0; !red && i < 2 + r() * 4; i++) { const x = r() < 0.7 ? d : o; if (r() < 0.45) act(pick(["a", "b"])); red = await sync(x); }
    log.push("HEALED"); F = null;
    if (!red && r() < 0.7) red = await rest();
  }
  if (!red) red = await rest();
  if (!red) {
    const a = D.a.files.now(), b = D.b.files.now(), h = has("a");
    if (JSON.stringify(a) !== JSON.stringify(b)) red = "APART";
    else { const all = new Set(log.join(" ").match(/\bt\d+\b/g) ?? []), l = [...all].filter((w) => !h.has(w) && !taken.has(w)); if (l.length) red = `LOST ${l}`; }
  }
  count("stories");
  if (ONE !== null) console.log(`seed ${seed}\n   ` + log.join("\n   "));
  return red;
}
let bad = 0;
const all = async (what, seeds) => {
  const reds = [];
  for (const s of seeds) { const red = await story(s); if (red) reds.push(`${s}: ${red}`); }
  if (reds.length) bad++;
  console.log(`${reds.length ? "FAIL" : "ok  "} ${what}${reds.length ? `: ${reds.length} of ${seeds.length} red: ${reds.slice(0, 8).join("; ")}` : ""}`);
};
const from = (a, n) => Array.from({ length: n }, (_, i) => a + i);
if (ONE !== null) { if (env("CORE") === "wasm") core = wasmCore; await all(`seed ${ONE}`, [ONE]); }
else {
  const cores = env("CORE") ? [env("CORE")] : ["mock", "wasm"], n = Number(env("ROUNDS") ?? 60), at = Number(env("FROM") ?? 1);
  for (const c of cores) {
    core = c === "wasm" ? wasmCore : mockCore;
    if (!env("ROUNDS")) {
      // (moved there, its new name not to be read, here or in Cloud, in this sync or one before; and moved here, the same)
      await all(`${c}: those that lost a file here once`, [100078, 100157, 100296, 200124, 100001]);
      RELOAD = true;
      await all(`${c}: …the page opened again among the syncs`, [8, 132, 178]);
      RELOAD = !!env("RELOAD");
    }
    await all(`${c}: ${n} others`, from(at, n));
    if (env("ROUNDS")) continue;
    for (const [what, set] of [["texts put together", () => (MERGE = true)], ["the page opened again", () => (RELOAD = true)], ["only this device's own files fail", () => (KIND = "own")]]) {
      set();
      await all(`${c}: ${n / 2} more, ${what}`, from(at + 1000, n / 2));
      [RELOAD, MERGE, KIND] = [!!env("RELOAD"), !!env("MERGE"), env("KIND") ?? "all"];
    }
  }
}
if (ONE === null && !env("ROUNDS")) { await unkept(); words(); }
console.log(`${bad ? `${bad} FAILED` : "all ok"} ${JSON.stringify(C)}`);
process.exit(bad ? 1 : 0);

/** What waits is in the record; where the record can't be kept, nothing is deleted at all, now or when it is opened again. */
async function unkept() {
  core = mockCore;
  for (const cut of [false, true]) {
    const { config, key } = await core.newVolume(), c = cloud(), A = folder(() => {}), B = folder(() => {}), kept = memStore();
    let full = false, no = null;
    const store = { get: kept.get, set: (k, v) => { if (full) throw new Error("the storage is full"); kept.set(k, v); } };
    const open = async (files, store, device, client = c) => new VolumeSync(files, { vid: "a".repeat(26), client, repo: await core.openWithKey(config, key), device, store, pause: () => 0 });
    const read = async (v, k, id, x) => { const b = await c.read(v, k, id, x); if (id === no) b[b.length >> 1] ^= 1; return b; };
    const a = await open(A, memStore(), "dev-a"), there = () => open(B, store, "dev-b", { ...c, read });
    let b = await there();
    A.m.set("old.txt", enc.encode("one")), A.m.set("else.md", enc.encode("two")), await a.sync(), await b.sync();
    const had = new Set(c.objects.keys());
    A.m.set("new.md", A.m.get("old.txt")), A.m.set("new.md", enc.encode("one, and more")), A.m.delete("old.txt"), A.m.delete("else.md"), await a.sync();
    const say = [];
    for (const id of [...c.objects.keys()].filter((x) => !had.has(x))) {
      no = id, full = true;
      for (let i = 0; i < 3; i++) {
        if (cut) b = await there();
        const s = await b.sync();
        if (!B.m.has("new.md") && (!B.m.has("old.txt") || !B.m.has("else.md") || B.trash.length)) say.push(`object ${id.slice(0, 8)}: ${JSON.stringify(s)} ${[...B.m.keys()]}`);
      }
      full = false;
      if (cut) b = await there();
      const s = await b.sync();
      if (!B.m.has("new.md") && (!B.m.has("old.txt") || !B.m.has("else.md"))) say.push(`object ${id.slice(0, 8)}, the record kept again: ${JSON.stringify(s)} ${[...B.m.keys()]}`);
    }
    no = null, b = await there(), await b.sync();
    const end = JSON.stringify(B.now());
    if (end !== '{"new.md":"one, and more"}' || say.length) bad++;
    console.log(`${say.length || end !== '{"new.md":"one, and more"}' ? "FAIL" : "ok  "} a record that can't be kept while a file can't come: nothing is deleted till it is here${cut ? ", the page opened again each time" : ""} ${say.slice(0, 3).join("; ")} ${end}`);
  }
}

/** The status line says how many deletions wait, and for which file. */
function words() {
  const line = (state, trouble, deletions) => lineOf({ state, pending: 0, conflicts: [], trouble: Object.fromEntries(trouble.map((p) => [p, "HTTP 500"])), deletions });
  for (const [l, want] of [
    [line("saved", ["d/a.txt"], 1), /a\.txt: .*; it stays as it is here and in Cloud, and the sync tries again\. 1 deletion waits till then: it may be the deleted file, renamed\. Everything else goes on$/],
    [line("saved", ["a.txt", "b.txt"], 3), /2 files couldn't be synced \(a\.txt, b\.txt\); .*3 deletions wait till then: one of them may be a deleted file, renamed\. Everything else goes on$/],
    [line("saved", ["a.txt"]), /tries again\. Everything else goes on$/],
    [line("error", ["a.txt"], 2), /here and in Cloud$/],
  ]) { if (!want.test(l)) bad++; console.log(`${want.test(l) ? "ok  " : "FAIL"} it says: ${l}`); }
}
