// ci: web-sync.10 order=48
// My files' sync (web/workspace/cloud-volume.ts) with each of its requests failing in turn, on the real core
// (CLOUD_CORE=<module>, or the pinned Wasm module) and its stand-in: a read that failed is never taken for "no such file"
// or for an empty folder. For a first save, a save, a save of a part, a removal, a restore, a pull with changes on both
// sides and one file changed on both: every request once, and every object read for good, each failing as a broken
// connection, 503, 403, 404, 410, or an answer cut short, changed or empty. Then HEAD has exactly what it had, or exactly
// what the save should make; nothing here is lost or half done; it says "idle" only if all is done; and the next sync,
// with nothing failing, ends as if nothing had.
//
//   node web/cloud/sync/test-cloud-reads-fail.mjs
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildEntry } from "./test-harness.mjs";

const load = (f) => import("data:text/javascript," + encodeURIComponent(buildEntry(f)));
const { VolumeSync, CloudError, sha256, mockCore, wasmCore, useCoreModule } = await load("test-cloud-reads-fail-entry.ts");
const WASM = new URL("../../../wasm/sagebrush-cloud-core.wasm", import.meta.url);
let checks = 0, bad = 0;
const ok = (c, what) => { checks++; if (!c && ++bad <= 40) console.log("FAIL", what); };
const enc = new TextEncoder(), dec = new TextDecoder();

function folder(o) {
  const m = new Map(Object.entries(o).map(([p, t]) => [p, enc.encode(t)])), trash = [];
  const still = async (p, expect) => { const was = m.get(p), sha = was ? await sha256(was) : null; return expect === undefined || (m.get(p) === was && sha === expect); };
  const blocked = (p) => [...m.keys()].some((q) => q.startsWith(p + "/") || p.startsWith(q + "/"));
  return {
    trash,
    async list() { const out = new Map(); for (const [p, b] of m) out.set(p, await sha256(b)); return out; },
    async sha(p) { return m.has(p) ? sha256(m.get(p)) : null; },
    async read(p) { if (!m.has(p)) throw new Error("no " + p); return m.get(p); },
    async write(p, b, expect) { if (!(await still(p, expect)) || blocked(p)) return false; m.set(p, new Uint8Array(b)); return true; },
    async remove(p, expect) { if (!(await still(p, expect))) return false; trash.push(dec.decode(m.get(p))); m.delete(p); return true; },
    async rename(a, b, expect) { if (!(await still(a, expect))) return "changed"; if (m.has(b) || blocked(b)) return "taken"; m.set(b, m.get(a)); m.delete(a); return "done"; },
    watch() { return () => {}; },
    set(o) { for (const [p, t] of Object.entries(o)) if (t === null) m.delete(p); else m.set(p, enc.encode(t)); },
    now() { return Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, b]) => [p, dec.decode(b)])); },
  };
}
const memStore = (from) => { const m = new Map(from?.all()); return { all: () => m, get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };

function cloud(from) {
  const objects = new Map(from?.all().objects);
  let head = from?.all().head ?? { generation: 0, snapshot: null, index: [] };
  return {
    all: () => ({ objects, head }),
    head: async () => ({ ...head, index: [...head.index] }),
    push: async () => ({ push_id: "p", lease_ms: 60000 }),
    renew: async () => ({ lease_ms: 60000 }),
    putObject: async (_v, _p, name, b) => { objects.set(name, new Uint8Array(b)); },
    commit: async (_v, c) => {
      if (c.base_generation !== head.generation) throw new CloudError(409, "conflict", "HEAD moved", head);
      for (const id of [c.snapshot, ...c.index, ...c.packs]) if (!objects.has(id)) throw new CloudError(410, "gone", id);
      head = { generation: head.generation + 1, snapshot: c.snapshot, index: c.index };
      return { generation: head.generation };
    },
    read: async (_v, _kind, id, range) => {
      if (!objects.has(id)) throw new CloudError(404, "missing", id);
      return range ? objects.get(id).slice(range[0], range[1] + 1) : objects.get(id).slice();
    },
  };
}

const START = { "a.txt": "a", "d/one": "one", "d/two": "two", "d/e/deep": "deep", "d/e/deep2": "deep2", "z/z": "z" };
// (in several pushes, so that the lists of the folders d/e, d and the top one are each in another object: one of them that
//  can't be read is the only one missing)
const PUSHES = [["d/e/deep", "d/e/deep2"], ["a.txt", "d/one", "d/two"], ["z/z"]];
// `cloud`: what the volume starts with; `here`: this device's folder (with a base unless `fresh`); then what each changes
const CASES = {
  "a first save": { cloud: null, here: START },
  "a save": { cloud: START, mine: { "d/one": "one, changed", "z/z": "z, changed" } },
  "a save of a part": { cloud: START, mine: { "d/e/new": "new", "d/f/g/h": "h" } },
  "a removal": { cloud: START, mine: { "d/e/deep": null, "d/e/deep2": null, "a.txt": null } },
  "a restore": { cloud: START, here: {}, fresh: true },
  "a restore beside other files": { cloud: START, here: { "a.txt": "another a", "d/e/mine": "mine" }, fresh: true },
  "changes on both sides": { cloud: START, theirs: { "d/one": "one, theirs", "d/e/deep": null, "d/e/theirs": "theirs" }, mine: { "d/two": "two, mine", "d/e/mine": "mine", "z/z": null } },
  "a file changed on both sides": { cloud: START, theirs: { "d/one": "one, theirs" }, mine: { "d/one": "one, mine" } },
  "a file changed on both sides, made one": { cloud: START, theirs: { "d/one": "one, theirs" }, mine: { "d/one": "one, mine" }, merge: (_p, b, m, t) => enc.encode([b, m, t].map((x) => dec.decode(x)).join("|")) },
};
const net = () => { throw new TypeError("Failed to fetch"); }, status = (n, code) => () => { throw new CloudError(n, code, `HTTP ${n}`); };
const FAULTS = { "no network": net, 503: status(503, "http"), 403: status(403, "http"), 404: status(404, "http"), 410: status(410, "http") };
const READS = { "cut short": (b) => b.slice(0, -1), changed: (b) => { b[b.length >> 1] ^= 1; return b; }, empty: () => new Uint8Array(0) };

async function runs(label, core) {
  const { config, key } = await core.newVolume();
  const wrap = (c, f) => Object.fromEntries(Object.entries(c).map(([k, g]) => [k, (...a) => f(k, a, () => g(...a))]));
  const contents = async (c) => {
    const { snapshot, index } = await c.head(), repo = await core.openWithKey(config, key), out = {}, fetch = (k) => c.read("", "", k.split("/").at(-1));
    if (!snapshot) return null;
    await repo.loadIndex(index, fetch);
    const s = await repo.snapshot(snapshot, fetch), dirs = [""];
    while (dirs.length) { const d = dirs.pop(); for (const n of await repo.list(s, d, fetch)) { const p = d ? `${d}/${n.name}` : n.name; if (n.type === "dir") dirs.push(p); else out[p] = dec.decode(await repo.read(s, p, fetch)); } }
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  const total = { requests: 0, runs: 0, errors: 0 };
  for (const [name, t] of Object.entries(CASES)) {
    let clock;
    const sync = async (files, device, client, store, merge) => new VolumeSync(files, { vid: "a".repeat(26), client, repo: await core.openWithKey(config, key), device, store, merge, now: () => (clock += 1000) });
    // (how it starts, made once: each run has a copy of it)
    clock = 1.7e12;
    const c0 = cloud(), other = folder({}), store0 = memStore(), so = await sync(other, "dev-a", c0, memStore()), first = folder(t.here ?? t.cloud);
    if (t.cloud) for (const l of PUSHES) { other.set(Object.fromEntries(l.map((p) => [p, t.cloud[p]]))); await so.sync(); }
    if (t.cloud && !t.fresh) await (await sync(first, "dev-b", c0, store0)).sync();
    if (t.theirs) { other.set(t.theirs); await so.sync(); }
    first.set(t.mine ?? {});
    const from = clock;
    /** The case with `f` around each request of the sync looked at. */
    const run = async (f) => {
      clock = from;
      const c = cloud(c0), files = folder(first.now()), store = memStore(store0);
      const was = { cloud: await contents(c), here: files.now() };
      const s = await (await sync(files, "dev-b", wrap(c, f), store, t.merge)).sync();
      const after = { cloud: await contents(c), here: files.now(), trash: [...files.trash] };
      // (as a page opened again, with nothing failing)
      const again = await sync(files, "dev-b", c, store, t.merge);
      let last;
      const next = async () => { for (let i = 0; i < 3; i++) last = await again.sync(); return { state: last.state, cloud: await contents(c), here: files.now() }; };
      return { was, s, after, next };
    };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), calls = [];
    const plain = await run((k, a, go) => { calls.push(k === "read" ? `${a[1]}/${a[2]}` : k); return go(); }), want = plain.after;
    ok(plain.s.state === "idle" && same(want.cloud, want.here), `${label}, ${name}: with nothing failing: ` + JSON.stringify([plain.s, want]));
    total.requests += calls.length;
    const texts = [...new Set([...Object.values(plain.was.here), ...Object.values(plain.was.cloud ?? {})])];
    const check = async (what, r) => {
      total.runs++;
      if (r.s.state !== "idle") total.errors++;
      const said = `${label}, ${name}: ${what}: `;
      // (a version to put the two together from that's no longer kept: both files are kept instead)
      const both = t.merge && Object.keys(r.after.cloud ?? {}).some((p) => /conflict/.test(p));
      ok(same(r.after.cloud, r.was.cloud) || same(r.after.cloud, want.cloud) || (both && ["one, mine", "one, theirs"].every((x) => Object.values(r.after.cloud).includes(x)) && Object.keys(START).every((p) => p in r.after.cloud)), said + "HEAD has what it had, or what it should have: " + JSON.stringify([r.s.state, r.after.cloud]));
      ok(r.s.state !== "idle" || ((same(r.after.cloud, want.cloud) || both) && same(r.after.here, r.after.cloud)), said + "idle only when it's done: " + JSON.stringify([r.s, r.after]));
      // (each file here is as it was, or as it should be; and nothing in Trash that shouldn't be)
      const names = new Set([...Object.keys(r.was.here), ...Object.keys(r.after.here)]);
      ok(both || [...names].every((p) => [r.was.here[p], want.here[p]].includes(r.after.here[p])) , said + "each file here as it was or should be: " + JSON.stringify(r.after.here));
      ok(Object.values(r.was.here).every((x) => Object.values(r.after.here).some((y) => y.includes(x)) || want.trash.includes(x) || !Object.values(want.here).some((y) => y.includes(x))) && r.after.trash.every((x) => want.trash.includes(x)), said + "nothing here lost: " + JSON.stringify(r.after));
      const n = await r.next();
      ok(n.state === "idle" && same(n.cloud, n.here) && (same(n.cloud, want.cloud) || (t.merge && texts.filter((x) => Object.values(want.cloud).some((y) => y.includes(x))).every((x) => Object.values(n.cloud).some((y) => y.includes(x))))), said + "the next sync ends as if nothing had failed: " + JSON.stringify(n));
    };
    const all = [];
    for (let i = 0; i < calls.length; i++) {
      const nth = (f) => { let n = 0; return (k, a, go) => (n++ === i ? f(k, go) : go()); };
      for (const [how, f] of Object.entries(FAULTS)) all.push([`request ${i} (${calls[i].slice(0, 14)}) ${how}`, nth(async () => f())]);
      if (["commit", "putObject"].includes(calls[i])) all.push([`request ${i} (${calls[i]}) made, its answer lost`, nth(async (_k, go) => { await go(); return net(); })]);
      if (calls[i].includes("/")) for (const [how, f] of Object.entries(READS)) all.push([`request ${i} (${calls[i].slice(0, 14)}) ${how}`, nth(async (_k, go) => f(await go()))]);
    }
    // (by the order they're first asked for: the core seals each run's objects anew, so their names differ)
    const objects = [...new Set(calls.filter((x) => x.includes("/")))];
    for (const [i, c] of objects.entries()) {
      const each = (f) => { const met = new Set(); return (k, a, go) => (k === "read" && [...met.add(a[2])].indexOf(a[2]) === i ? f(go) : go()); };
      for (const [how, f] of Object.entries(FAULTS)) all.push([`object ${i} (${c.slice(0, 14)}) always ${how}`, each(async () => f())]);
      for (const [how, f] of Object.entries(READS)) all.push([`object ${i} (${c.slice(0, 14)}) always ${how}`, each(async (go) => f(await go()))]);
    }
    for (const [what, f] of all) await check(what, await run(f));
  }
  ok(total.errors > total.runs / 2, `${label}: (the faults were met: ${JSON.stringify(total)})`);
  console.log(`${label}: ${JSON.stringify(total)}`);
}
await runs("the stand-in", mockCore);
if (existsSync(WASM)) {
  const bytes = readFileSync(WASM);
  console.log("the Wasm core, sha256 " + createHash("sha256").update(bytes).digest("hex").slice(0, 16));
  useCoreModule(bytes);
  await runs("the Wasm core", wasmCore);
} else ok(process.env.CI !== "true", "under CI the Wasm core is required");
console.log(`${checks - bad} of ${checks} checks passed`);
process.exit(bad ? 1 : 0);
