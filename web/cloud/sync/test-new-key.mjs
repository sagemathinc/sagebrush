// ci: web-sync.8 order=250
// A volume whose key changes (cloud-core.ts Repo.turn, volume-following.ts), on the pinned Wasm core and its stand-in: what was
// written under the older keys is read as before, what is new is under the new key only, and no file is taken for missing
// because it can't be opened. First the core alone, then browsers of one account that sync through a Cloud in memory: one of
// them away meanwhile, both changing the key at once, a save under way, a key nobody has made yet, a page that knows nothing
// of a second key, and each request of the save that changes it failing once.
//
// With OLD_PAGE=<the bundle of test-new-key-entry.ts, or of what of it there was, at an earlier commit> (and OLD_CORE=<its
// .wasm>) also that earlier page beside this one, in one account: what it does where the key changed, or where Cloud asks it
// for a key it doesn't know.
//
//   node web/cloud/sync/test-new-key.mjs [--mock]
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildEntry } from "./test-harness.mjs";

const { VolumeSync, CloudError, sha256, following, KeyWaits, mockCore, wasmCore, useCoreModule } = await import("data:text/javascript," + encodeURIComponent(buildEntry("test-new-key-entry.ts")));
const WASM = new URL("../../../wasm/sagebrush-cloud-core.wasm", import.meta.url);
let checks = 0, bad = 0;
const ok = (c, what, more) => { checks++; if (!c) { bad++; console.log("FAIL", what, more === undefined ? "" : JSON.stringify(more)); } };
const enc = new TextEncoder(), dec = new TextDecoder();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const kindOf = async (p) => { try { await p; return null; } catch (e) { return e.kind ?? e.code ?? `other: ${e}`; } };

function folder(o) {
  const m = new Map(Object.entries(o).map(([p, t]) => [p, enc.encode(t)])), trash = [];
  const still = async (p, expect) => { const was = m.get(p), sha = was ? await sha256(was) : null; return expect === undefined || (m.get(p) === was && sha === expect); };
  return {
    trash,
    async list() { const out = new Map(); for (const [p, b] of m) out.set(p, await sha256(b)); return out; },
    async sha(p) { return m.has(p) ? sha256(m.get(p)) : null; },
    async read(p) { if (!m.has(p)) throw new Error("no " + p); return m.get(p); },
    async write(p, b, expect) { if (!(await still(p, expect))) return false; m.set(p, new Uint8Array(b)); return true; },
    async remove(p, expect) { if (!(await still(p, expect))) return false; trash.push(p); m.delete(p); return true; },
    async rename(a, b, expect) { if (!(await still(a, expect))) return "changed"; if (m.has(b)) return "taken"; m.set(b, m.get(a)); m.delete(a); return "done"; },
    watch() { return () => {}; },
    set(o) { for (const [p, t] of Object.entries(o)) if (t === null) m.delete(p); else m.set(p, enc.encode(t)); },
    now() { return Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, b]) => [p, dec.decode(b)])); },
  };
}
const memStore = (from) => { const m = new Map(from?.all()); return { all: () => m, get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };

/** Cloud, with the checks it makes of a commit's key; `log`: the key of each commit taken. */
function cloud(from) {
  const objects = new Map(from?.all().objects), log = [];
  let head = from?.all().head ?? { generation: 0, snapshot: null, index: [] };
  // (`asks`: the number that nothing may be saved under less than)
  const old = (n) => { if (c.asks && (n ?? 1) < c.asks()) { c.refused++; throw new CloudError(403, "key_needed", "Reload this page"); } };
  const c = {
    asks: null, refused: 0,
    log, all: () => ({ objects, head }), say: (h) => { head = h; },
    head: async () => ({ ...head, index: [...head.index] }),
    push: async (_v, _g, o) => { old(o.key_gen); return { push_id: "p", lease_ms: 60000 }; },
    renew: async () => ({ lease_ms: 60000 }),
    putObject: async (_v, _p, name, b) => { objects.set(name, new Uint8Array(b)); },
    commit: async (_v, x) => {
      if (x.base_generation !== head.generation) throw new CloudError(409, "conflict", "HEAD moved", head);
      if ((x.key_gen ?? 1) < (head.key_gen ?? 1)) throw new CloudError(400, "key_lower", "an older key");
      old(x.key_gen);
      if ((x.key_gen ?? 1) > 1 && !objects.has(x.before)) throw new CloudError(400, "before_missing", "no list");
      for (const id of [x.snapshot, ...x.index, ...x.packs]) if (!objects.has(id)) throw new CloudError(410, "gone", id);
      head = { generation: head.generation + 1, snapshot: x.snapshot, index: x.index, ...(x.key_gen ? { key_gen: x.key_gen, before: x.before } : {}) };
      log.push(x.key_gen ?? 1);
      return { generation: head.generation };
    },
    read: async (_v, _kind, id, range) => {
      if (!objects.has(id)) throw new CloudError(404, "missing", id);
      return range ? objects.get(id).slice(range[0], range[1] + 1) : objects.get(id).slice();
    },
  };
  return c;
}

/** An account's keys for one volume: `needed`, the number to write under; made: those there are. */
async function account(core, like) {
  const { config, key } = like ? { config: like.config, key: like.made.get(1) } : await core.newVolume(), made = new Map(), print = (n) => sha256(made.get(n));
  made.set(1, key);
  const a = {
    needed: 1, config, made, print,
    make(n) { made.set(n, crypto.getRandomValues(new Uint8Array(64))); },
    next(n) { a.make(n); a.needed = n; },
    known: async (older) => { for (const k of older) if (k.print !== (await print(k.number))) throw new Error(`key ${k.number} isn't this volume's`); },
    open: async (n, known = a.known) => core.openWithKey(config, made.get(n).slice(), { number: n, print: await print(n), known }),
    repo: async (known) => following(await a.open(1), {
      open: (n) => a.open(n, known), print, needed: async () => a.needed,
      key: async (n) => { if (!made.has(n)) throw new KeyWaits("sign_in"); return { number: n, print: await print(n), key: made.get(n).slice() }; },
    }),
  };
  return a;
}
const files = async (repo, snap, fetch) => {
  const out = {}, dirs = [""];
  while (dirs.length) { const d = dirs.pop(); for (const n of await repo.list(snap, d, fetch)) { const p = d ? `${d}/${n.name}` : n.name; if (n.type === "dir") dirs.push(p); else out[p] = dec.decode(await repo.read(snap, p, fetch)); } }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
};

async function coreAlone(label, core) {
  const t = (s) => `${label}, core: ${s}`, a = await account(core), m = new Map();
  const fetch = async (k, r) => { if (!m.has(k)) throw Object.assign(new Error("404 " + k), { status: 404 }); const b = m.get(k); return r ? b.slice(r.start, r.end + 1) : b.slice(); };
  const put = (s) => { for (const o of s.objects) m.set(o.key, o.bytes); return { snapshot: s.snapshot, index: s.index, ...(s.key_gen ? { key_gen: s.key_gen, before: s.before } : {}) }; };
  const f = (path, text) => ({ path, bytes: text === null ? null : enc.encode(text), mtime_ms: 1 });
  const lists = (s) => s.objects.filter((o) => o.role === "before").length;
  let time = 1;
  const edit = (repo, base, changes) => repo.edit(base, changes, fetch, { device: "d", time_ms: time++ });
  const one = await a.open(1), s1 = await edit(one, null, [f("a", "A"), f("d/b", "B")]), h1 = put(s1);
  await one.loadIndex(h1.index, fetch, h1);
  const s2 = await edit(one, await one.snapshot(h1.snapshot, fetch), [f("a", "A2")]), h2 = put(s2);
  ok(s1.key_gen === undefined && s1.before === undefined && !lists(s1), t("with the first key nothing says a number"));
  await one.loadIndex(h2.index, fetch, h2);
  a.make(2); a.make(3);
  const newest = await one.snapshot(h2.snapshot, fetch), to = async (n) => ({ number: n, print: await a.print(n), key: a.made.get(n).slice() });
  ok(await kindOf(one.turn(await to(1), await a.print(1), newest, fetch)) === "BadKey" && one.key === 1, t("no turn to the key it has"));
  await one.turn(await to(2), await a.print(1), newest, fetch);
  const s3 = await edit(one, newest, [f("c", "C")]);
  ok(one.key === 2 && s3.key_gen === 2 && lists(s3) === 1 && s3.objects.find((o) => o.role === "before").key === `before/${s3.before}`, t("the turn: the next push says key 2 and sends the list"));
  const again = await edit(one, newest, [f("c", "C again")]);
  ok(lists(again) === 1 && again.before === s3.before, t("a push made anew before any HEAD names the list sends it again"));
  const h3 = put(s3);
  await one.loadIndex(h3.index, fetch, h3);
  const s4 = await edit(one, await one.snapshot(h3.snapshot, fetch), [f("d/b", null), f("e", "E")]), h4 = put(s4);
  ok(!lists(s4) && s4.before === s3.before && s4.key_gen === 2, t("once HEAD names it, it isn't sent again"));
  // (a reader that opens it now: all there is, of both keys, and the older states)
  const reader = async (h, n = h.key_gen ?? 1) => { const r = await a.open(n); await r.loadIndex(h.index, fetch, h); return r; };
  const r = await reader(h4), was = async (id) => files(r, await r.snapshot(id, fetch), fetch);
  ok(same(await was(h4.snapshot), { a: "A2", c: "C", e: "E" }), t("a new reader has the files of both keys"), await was(h4.snapshot));
  ok(same(await was(h2.snapshot), { a: "A2", "d/b": "B" }) && same(await was(h1.snapshot), { a: "A", "d/b": "B" }), t("and the older states, under the older key"));
  // (what it must refuse, each in an error, never as an empty volume)
  ok(await kindOf(reader(h4, 1)) === "OtherKey", t("who has the first key only is told so"));
  ok(await kindOf(reader({ ...h4, key_gen: undefined }, 1)) !== null, t("and also where HEAD doesn't say the number"));
  ok(await kindOf(reader(h2, 2)) === "OtherKey", t("a HEAD under the older key isn't read by the newer"));
  ok(await kindOf(reader({ ...h2, key_gen: 2 })) !== null, t("a HEAD that says 2 of a snapshot under 1 is refused"));
  { const k = `before/${h4.before}`, had = m.get(k), off = had.slice(); off[off.length >> 1] ^= 1;
    m.delete(k); const gone = await kindOf(reader(h4)); m.set(k, off); const changed = await kindOf(reader(h4)); m.set(k, had);
    ok(gone === "MissingBlob" && changed === "CorruptBlob", t("the list gone, or changed: an error"), [gone, changed]); }
  { const real = a.made.get(1); a.made.set(1, new Uint8Array(64).fill(7)); const k = await kindOf(reader(h4)); a.made.set(1, real);
    ok(/isn't this volume's/.test(k), t("an older key that the account doesn't know: refused"), k); }
  // (a third key: the list has both)
  const third = await reader(h4), top = await third.snapshot(h4.snapshot, fetch);
  await third.turn(await to(3), await a.print(2), top, fetch);
  const h5 = put(await edit(third, top, [f("a", "A3")])), last = await reader(h5);
  ok(h5.key_gen === 3 && h5.before !== h4.before, t("a third key, with a list of its own"));
  const each = []; for (const h of [h1, h2, h4, h5]) each.push(await files(last, await last.snapshot(h.snapshot, fetch), fetch));
  ok(same(each, [{ a: "A", "d/b": "B" }, { a: "A2", "d/b": "B" }, { a: "A2", c: "C", e: "E" }, { a: "A3", c: "C", e: "E" }]), t("read by it: the states of all three"), each);
  // (many index files made one, in the new key: read by it alone)
  const merged = await last.mergeIndex(h5.index, fetch), id = await sha256(merged);
  m.set(`index/${id}`, merged);
  const alone = await reader({ ...h5, index: [id] });
  ok(same(await files(alone, await alone.snapshot(h5.snapshot, fetch), fetch), each[3]), t("index files of three keys made one"));
  // (five versions, and the third comes broken once as the key is changed: nothing is left out of the list for that)
  { const v = await account(core), w = await v.open(1), hs = [];
    for (let i = 1; i <= 5; i++) { const base = hs.length ? await w.snapshot(hs.at(-1).snapshot, fetch) : null; hs.push(put(await edit(w, base, [f("n", `${i}`)]))); await w.loadIndex(hs.at(-1).index, fetch, hs.at(-1)); }
    v.make(2);
    let asked = 0, broken = true;
    const third = `snapshots/${hs[2].snapshot}`, bad = async (k, r) => { asked++; const b = await fetch(k, r); if (k === third && broken) { broken = false; const x = b.slice(); x[x.length >> 1] ^= 1; return x; } return b; };
    const c = await v.open(1); await c.loadIndex(hs[4].index, fetch, hs[4]);
    const top = await c.snapshot(hs[4].snapshot, fetch), turn = async () => c.turn({ number: 2, print: await v.print(2), key: v.made.get(2).slice() }, await v.print(1), top, bad);
    const stopped = await turn().then(() => null, (e) => e), at = c.key ?? 1;
    await turn();
    const h = put(await edit(c, top, [f("n", "6")])), n = await v.open(2); await n.loadIndex(h.index, fetch, h);
    const all = []; for (const x of [...hs, h]) all.push((await files(n, await n.snapshot(x.snapshot, fetch), fetch)).n);
    ok(stopped?.kind === "CorruptBlob" && /came damaged from Cloud, so nothing went up/.test(stopped.message) && at === 1 && all.join() === "1,2,3,4,5,6", t("an earlier version that comes broken as the key changes: the change waits, and then all of them are there"), [String(stopped), at, all]);
  }
}

async function browsers(label, core) {
  let clock = 1.7e12;
  const t = (s) => `${label}: ${s}`;
  const page = async (a, c, files, o = {}) => new VolumeSync(files, { vid: "a".repeat(26), client: o.client ?? c, repo: o.repo ?? await a.repo(), device: o.device ?? "dev-a", store: o.store ?? memStore(), now: () => (clock += 1000), hooks: o.hooks, told: o.told });
  const contents = async (a, c) => { const h = await c.head(), r = await a.open(h.key_gen ?? 1), fetch = (k) => c.read("", "", k.split("/").at(-1)); await r.loadIndex(h.index, fetch, h); return files(r, await r.snapshot(h.snapshot, fetch), fetch); };
  /** Two browsers in step under key 1. */
  const two = async (o = {}) => {
    const a = await account(core), c = cloud(), A = folder({ a: "a", "d/b": "b" }), B = folder({}), sa = memStore(), sb = memStore();
    const pa = await page(a, c, A, { store: sa, ...o }), pb = await page(a, c, B, { store: sb, device: "dev-b" });
    await pa.sync(); A.set({ "d/c": "c" }); await pa.sync(); await pb.sync();
    return { a, c, A, B, pa, pb, sa, sb };
  };
  const settle = async (...ps) => { let s; for (let i = 0; i < 4; i++) for (const p of ps) s = await p.sync(); return s; };
  {
    const { a, c, A, B, pa, pb } = await two();
    ok(same(B.now(), A.now()) && c.log.every((n) => n === 1), t("two browsers under the first key"));
    a.next(2);
    const at = (await c.head()).generation, quiet = await pa.sync();
    ok(quiet.state === "idle" && (await c.head()).generation === at, t("a new key alone saves nothing"));
    A.set({ a: "a2", new: "new" });
    const s = await pa.sync();
    ok(s.state === "idle" && c.log.at(-1) === 2, t("the next save is under the new key"), [s, c.log]);
    B.set({ "d/b": "b2" });
    await settle(pb, pa);
    ok(same(A.now(), { a: "a2", "d/b": "b2", "d/c": "c", new: "new" }) && same(A.now(), B.now()) && same(await contents(a, c), A.now()), t("a browser that was away with a change of its own: both have all"), [A.now(), B.now()]);
    ok(!A.trash.length && !B.trash.length && c.log.at(-1) === 2, t("and nothing went to Trash"));
    a.next(3); B.set({ a: null, last: "x" });
    await settle(pb, pa);
    ok(same(A.now(), { "d/b": "b2", "d/c": "c", last: "x", new: "new" }) && same(A.now(), B.now()) && c.log.at(-1) === 3, t("a third key, with a file removed: removed for both"), [A.now(), B.now(), c.log]);
    const C = folder({}), pc = await page(a, c, C, { device: "dev-c" });
    ok((await pc.sync()).state === "idle" && same(C.now(), A.now()), t("a new browser gets all the files"), C.now());
  }
  {
    const { a, c, A, B, pa, pb } = await two();
    a.needed = 2; // (asked for, and nobody has made it)
    A.set({ a: "waits" });
    const at = (await c.head()).generation, s = await pa.sync();
    ok(s.state !== "idle" && /sign in again/.test(JSON.stringify(s)) && (await c.head()).generation === at && A.now().a === "waits", t("no key made yet: the save waits, and says why"), s);
    ok((await pb.sync()).state === "idle" && same(B.now(), { a: "a", "d/b": "b", "d/c": "c" }), t("reading goes on meanwhile"));
    a.make(2);
    await settle(pa, pb);
    ok(B.now().a === "waits" && c.log.at(-1) === 2 && !c.log.slice(0, -1).includes(2), t("made: it goes up"), c.log);
  }
  {
    // (the key is asked for between the upload and the commit)
    let acc, n = 0;
    const { a, c, A, B, pa, pb } = await two({ hooks: { beforeCommit: async () => { if (acc && !n++) acc.next(2); } } });
    acc = a; A.set({ a: "under way" });
    const had = c.log.length;
    await settle(pa, pb);
    ok(same(c.log.slice(had), [2]) && B.now().a === "under way", t("asked for while a save is under way: that save is under the new key"), c.log);
  }
  {
    // (never beside files that are listed only: their contents could be under a key that nobody has kept)
    const { a, c, A } = await two(), h = await c.head(), was = A.now();
    const p = new VolumeSync(A, { vid: "a".repeat(26), client: c, repo: { ...(await a.repo()), turns: true }, device: "dev-l", store: memStore(), listOnly: true });
    const s = await p.sync(), let_go = await p.letGo(new Map([["a", "x"]])).then(() => null, (e) => e.message);
    ok(s.state === "error" && /not before/.test(s.message) && /not before/.test(let_go ?? "") && same(await c.head(), h) && same(A.now(), was), t("files listed only, and keys that change: refused, with why"), [s, let_go]);
  }
  for (const where of ["push", "commit"]) {
    // (Cloud asks for the newer key before this page has seen that there is one)
    const { a, c, A, B, pa, pb } = await two(), f = c[where];
    c.asks = () => a.needed;
    c[where] = async (...x) => { c[where] = f; a.next(2); return f(...x); };
    A.set({ a: "refused once" });
    const s = await pa.sync();
    await settle(pb);
    ok(s.state === "idle" && c.refused === 1 && B.now().a === "refused once" && c.log.at(-1) === 2, t(`refused at the ${where} for its key: made anew under the newer one, in the same sync`), [s, c.refused, c.log]);
  }
  {
    // (both take the key with a save of their own, at once)
    const { a, c, A, B, pa, pb } = await two();
    a.next(2); A.set({ a: "from a" }); B.set({ "d/b": "from b" });
    await Promise.all([pa.sync(), pb.sync()]);
    await settle(pa, pb);
    ok(same(A.now(), { a: "from a", "d/b": "from b", "d/c": "c" }) && same(A.now(), B.now()) && !A.trash.length && !B.trash.length, t("both change the key at once: both changes are kept"), [A.now(), B.now()]);
  }
  {
    // (a page that knows of one key only)
    const { a, c, A, B, pa, sb } = await two();
    a.next(2); A.set({ a: "a2" }); await pa.sync();
    const h = await c.head(), old = await page(a, c, B, { store: sb, device: "dev-b", repo: await a.open(1) }), was = B.now();
    B.set({ mine: "mine" });
    const s = await old.sync();
    ok(s.state !== "idle" && same(B.now(), { ...was, mine: "mine" }) && !B.trash.length && same(await c.head(), h), t("a page with the first key only: it stops, and changes nothing here or there"), s);
    // (…and before the volume has the new key, where Cloud asks for it)
    { const { a, c, B, sb } = await two(), old = await page(a, c, B, { store: sb, device: "dev-b", repo: await a.open(1) }), h = await c.head();
      a.next(2); c.asks = () => 2; B.set({ mine: "mine" });
      const s = await old.sync();
      ok(s.state === "error" && /Reload this page/.test(s.message) && !s.trouble && B.now().mine === "mine" && same(await c.head(), h) && c.refused === 1, t("refused, it shows what Cloud says, and doesn't try at once again"), [s, c.refused]); }
    const now = await page(a, c, B, { store: sb, device: "dev-b" });
    await settle(now, pa);
    ok(same(B.now(), { a: "a2", "d/b": "b", "d/c": "c", mine: "mine" }) && same(A.now(), B.now()), t("reloaded, it goes on"), B.now());
  }
  {
    // (the list of what was before can't be read)
    const { a, c, A, B, pa, pb } = await two();
    a.next(2); A.set({ a: "a2" }); await pa.sync();
    const { before } = await c.head(), { objects } = c.all(), had = objects.get(before), was = B.now();
    for (const [how, bytes] of [["gone", null], ["changed", had.map((x, i) => (i === had.length >> 1 ? x ^ 1 : x))], ["empty", new Uint8Array(0)]]) {
      if (bytes) objects.set(before, bytes); else objects.delete(before);
      const s = await pb.sync();
      ok(s.state !== "idle" && same(B.now(), was) && !B.trash.length, t(`the list ${how}: an error, and no file here is touched`), s);
    }
    objects.set(before, had);
    await settle(pb);
    ok(B.now().a === "a2", t("the list there again: it goes on"));
  }
  {
    // (this browser was given another key than the others for one number, and saved under it: they never had those files. A
    //  later key's list says which one was right)
    const { a, c, A, B, pa } = await two();
    a.next(2); A.set({ a: "a2", "from/others": "o" }); await pa.sync();
    // (its own: another Cloud, from the same start, with another key 2)
    const b = await account(core, a), d = cloud(c), D = folder(B.now()), store = memStore();
    b.next(2);
    const other = cloud(); await (await page(b, other, D, { store, device: "dev-d" })).sync();
    D.set({ a: "a, mine", only: "only here", "d/c": null }); await (await page(b, other, D, { store, device: "dev-d" })).sync();
    ok(other.log.at(-1) === 2 && !(await b.print(2) === await a.print(2)), t("(a browser with another key of the same number, whose files the others never had)"));
    a.next(3); A.set({ later: "l" });
    const pd0 = await page(a, d, folder(A.now()), { device: "dev-a2" }); await pd0.sync(); // (Cloud as the others have it, under key 3)
    const h = await d.head(), was = D.now();
    let taken = 0;
    const known = async (older) => { if (!taken && older.some((k) => k.number === 2)) throw Object.assign(new Error("another key"), { why: "earlier_other", accept: async () => { taken++; } }); };
    // (as one that can't yet be told which is right: it stops)
    const stop = await (await page(a, d, D, { store: memStore(store), device: "dev-d", repo: await a.repo(async () => { throw Object.assign(new Error("another key"), { why: "other_commitment" }); }) })).sync();
    ok(stop.state === "error" && same(D.now(), was) && same(await d.head(), h) && !D.trash.length, t("another key than it saw first: it stops, and nothing is changed"), stop);
    const told = [], pd = await page(a, d, D, { store, device: "dev-d", repo: await a.repo(known), told: (x) => told.push(x) }), s = await settle(pd), now = D.now();
    ok(s.state === "idle" && taken === 1 && told.length === 1 && told[0].what === "other_key", t("a later key says which was right: it begins anew, once, and says so"), [s, taken, told]);
    ok(now.only === "only here" && now["from/others"] === "o" && now.later === "l" && Object.values(now).includes("a, mine") && Object.values(now).includes("a2") && !D.trash.length, t("what it had saved under the other key is still here, beside the others' files"), now);
    ok(same(await contents(a, d), now), t("and has gone up under the new key"), await contents(a, d));
  }
  {
    // (the state before the new key says that files were removed: whoever was removed may have written it)
    const { a, c, A, B, pa, sb } = await two(), told = [], pb = await page(a, c, B, { store: sb, device: "dev-b", told: (x) => told.push(x) });
    A.set({ "d/b": null, moved: "a", a: null }); await pa.sync();
    a.next(2);
    await pb.sync();
    ok(same(told, [{ what: "removed", paths: ["d/b"] }]) && B.trash.includes("d/b") && B.now().moved === "a", t("files removed by a state under the older key: in Trash, and named; one moved isn't"), [told, B.trash]);
    B.set({ x: "x" }); await pb.sync(); A.set({ y: "y" }); await settle(pa, pb); A.set({ y: null }); await settle(pa, pb);
    ok(told.length === 1 && c.log.at(-1) === 2 && !("y" in B.now()), t("under the new key, a removal is one like any"), told);
  }
  for (const who of ["this browser", "another"]) {
    // (index files made one for a save, and the key changes before its commit: they are made one again, under the new key.
    //  Another's change comes with an index file far bigger than those, so the same ones are to be made one)
    let turn = null, met = 0;
    const { a, c, A, B, pa, pb } = await two({ hooks: { beforeCommit: async () => { const f = turn; turn = null; await f?.(); } } });
    for (let i = 0; (await c.head()).index.length < 8; i++) { A.set({ [`f${i}`]: `${i}` }); await pa.sync(); }
    await pb.sync();
    const { mergeIndex } = pa.repo;
    pa.repo.mergeIndex = async (...x) => { met++; return mergeIndex(...x); };
    turn = async () => { ok(met === 1, t(`(${who}) several index files were made one`), met); a.next(2); if (who === "another") { B.set(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`many/${i}`, `many ${i}`]))); await pb.sync(); } };
    A.set({ late: "late" });
    const { warn } = console, said = [];
    console.warn = (...x) => said.push(x.join(" "));
    const s = await pa.sync();
    console.warn = warn;
    ok(!said.length && (await c.head()).index.length < 8, t(`(${who}) one again, and no file made under the older key is taken for one`), said);
    await settle(pb, pa);
    const C = folder({}), pc = await page(a, c, C, { device: "dev-c" }), z = await pc.sync(), log = [...c.log];
    ok(turn === null && s.state === "idle" && z.state === "idle" && C.now().late === "late" && same(C.now(), A.now()) && same(B.now(), A.now()) && log.at(-1) === 2, t(`(${who}) changed the key: a new browser still reads everything`), [s, z, log]);
  }
  for (const wiped of [false, true]) {
    // (somebody who has the first key alone, and a Cloud that takes what they send as the newest: with the number of a later state,
    //  a later time, and the state this browser knows as the one before)
    const { a, c, A, B, pa, pb, sa } = await two(), theirs = cloud(c);
    a.next(2); A.set({ a: "a2" }); await settle(pa, pb);
    if (wiped) { const l = await A.list(); A.set({ a: null, "d/b": null, "d/c": null }); await pa.forget(l); }
    const E = folder({}), e = await page(a, theirs, E, { device: "dev-e", repo: await a.open(1) });
    clock += 1e6; await e.sync(); E.set({ a: null, "d/b": "theirs", new: "theirs" }); await e.sync();
    const was = A.now(), h = await theirs.head(), at = (await c.head()).generation;
    ok(theirs.log.length > 0 && !h.key_gen, t("(a state under the first key, later than the second's)"), h);
    for (const [k, b] of theirs.all().objects) c.all().objects.set(k, b);
    c.say({ ...h, generation: at + 5 });
    const s = await pa.sync(), again = await (await page(a, c, A, { store: memStore(sa) })).sync();
    ok(s.state === "error" && again.state === "error" && /older key/.test(s.message) && same(A.now(), was) && !A.trash.length && (await c.head()).generation === at + 5, t(`files under an earlier key than this browser has seen${wiped ? " before its copies were let go of" : ""}: refused, and nothing is changed`), [s, again, A.now()]);
  }
  {
    // (each request of the save that changes the key fails once; then the same page goes on, or one opened again)
    const base = await two();
    base.a.next(2);
    const run = async (at, fail, reopened) => {
      const c = cloud(base.c), A = folder(base.A.now()), sa = memStore(base.sa);
      let n = 0;
      const client = Object.fromEntries(Object.entries(c).map(([k, g]) => [k, typeof g === "function" && k !== "all" ? async (...x) => (n++ === at ? fail(() => g(...x)) : g(...x)) : g]));
      A.set({ a: "a2", "d/b": null });
      const p = await page(base.a, c, A, { client, store: sa }), first = await p.sync(), asked = n, mid = A.now();
      const q = reopened ? await page(base.a, c, A, { store: memStore(sa) }) : p, s = await settle(q);
      return { asked, first, mid, half: c.log.includes(1), s, here: A.now(), there: await contents(base.a, c), trash: A.trash, key: (await c.head()).key_gen };
    };
    const want = { a: "a2", "d/c": "c" }, plain = await run(-1), total = plain.asked;
    ok(plain.first.state === "idle" && same(plain.there, want), t("the save that changes the key"), plain.first);
    const status = (n) => () => { throw new CloudError(n, "http", `HTTP ${n}`); };
    const FAULTS = { "no network": () => { throw new TypeError("Failed to fetch"); }, 503: status(503), 404: status(404), "done, and no answer": async (go) => { await go(); throw new TypeError("Failed to fetch"); } };
    let runs = 0;
    for (let i = 0; i < total; i++) for (const [name, fail] of Object.entries(FAULTS)) for (const reopened of [false, true]) {
      const r = await run(i, fail, reopened); runs++;
      ok(same(r.mid, want) && same(r.here, want) && same(r.there, want) && !r.trash.length && r.key === 2 && !r.half && r.s.state === "idle", t(`request ${i} fails (${name}${reopened ? ", opened again" : ""})`), [r.first, r.s, r.here, r.there]);
    }
    ok(runs > 30, t("requests were met"), runs);
  }
}

/** An earlier page (`old`: its module) in one account with this one. */
async function earlier(label, core, old, oldCore) {
  let clock = 1.7e12;
  const t = (x) => `${label}, an earlier page: ${x}`, vid = "a".repeat(26), now = () => (clock += 1000);
  const theirs = (c, sent) => Object.fromEntries(Object.keys(c).filter((k) => typeof c[k] === "function").map((k) => [k, async (...x) => {
    sent?.push([k, ...x.filter((y) => !(y instanceof Uint8Array))]);
    try { return await c[k](...x); } catch (e) { throw e instanceof CloudError ? new old.CloudError(e.status, e.code, e.message, e.head) : e; }
  }]));
  const was = async (a, c, files, store, sent) => new old.VolumeSync(files, { vid, client: theirs(c, sent), repo: await oldCore.openWithKey(a.config, a.made.get(1).slice()), device: "dev-old", store, now });
  const is = async (a, c, files, store, device = "dev-new") => new VolumeSync(files, { vid, client: c, repo: await a.repo(), device, store, now });
  const start = async () => {
    const a = await account(core), c = cloud(), O = folder({ a: "a", "d/b": "b", "d/c": "c" }), N = folder({}), so = memStore(), sn = memStore();
    const po = await was(a, c, O, so), pn = await is(a, c, N, sn);
    await po.sync(); await pn.sync();
    ok(same(O.now(), N.now()) && c.log.length === 1, t("in step under the first key"));
    return { a, c, O, N, so, sn, po, pn };
  };
  const long = "a new text, whole. ".repeat(4000), changes = { a: long, "d/b": null, mine: "mine" }, want = { a: long, "d/c": "c", mine: "mine" };
  for (const where of ["push", "commit"]) for (const turned of core === mockCore ? [false] : [false, true]) { // (the earlier stand-in knows of no keys: it reads any)
    const { a, c, O, N, so, po, pn } = await start(), said = `${where === "push" ? "Cloud asks for a newer key" : "…asked for while its save goes up"}${turned ? ", which the files have by then" : ""}`;
    const turn = async () => { a.next(2); c.asks = () => 2; if (turned) { N.set({ theirs: "theirs" }); await pn.sync(); } };
    if (where === "push") await turn(); else { const f = c.commit; c.commit = async (...x) => { c.commit = f; await turn(); return f(...x); }; }
    O.set(changes);
    const s1 = await po.sync(), h = await c.head(), r1 = c.refused, s2 = await po.sync(), r2 = c.refused;
    ok(s1.state !== "idle" && s2.state !== "idle" && same(O.now(), want) && !O.trash.length && same(await c.head(), h) && r1 <= 1 && r2 <= 2, t(`${said}: what was changed waits here, and each sync asks once`), [s1, s2, r1, r2]);
    const again = await (await was(a, c, O, memStore(so))).sync();
    ok(again.state !== "idle" && same(O.now(), want) && !O.trash.length && same(await c.head(), h), t(`${said}: and still, loaded again as it was`), again);
    const p = await is(a, c, O, memStore(so), "dev-old");
    let s; for (let i = 0; i < 3; i++) { s = await p.sync(); await pn.sync(); }
    const all = { ...want, ...(turned ? { theirs: "theirs" } : {}) };
    ok(s.state === "idle" && same(O.now(), all) && same(N.now(), all) && !O.trash.length && c.log.at(-1) === 2, t(`${said}: this page then saves it all under the new key`), [s, Object.keys(O.now()), Object.keys(N.now())]);
  }
  {
    // (while there is one key: this page sends just what the earlier one did, and each reads the other's save)
    const { a, c, O, N, po, pn } = await start(), shape = (l) => l.map(([k, ...x]) => [k, ...x.map((y) => (y && typeof y === "object" ? Object.keys(y).sort() : typeof y))]);
    const c1 = cloud(c), c2 = cloud(c), l1 = [], l2 = [], A = folder(O.now()), B = folder(O.now());
    const p1 = await was(a, c1, A, memStore(), l1), p2 = new VolumeSync(B, { vid, client: theirs(c2, l2), repo: await a.repo(), device: "dev-old", store: memStore(), now });
    for (const [F, p] of [[A, p1], [B, p2]]) { await p.sync(); F.set(changes); await p.sync(); }
    ok(l1.length > 4 && same(shape(l1), shape(l2)), t("with one key, this page asks Cloud for the same, with the same fields"), [shape(l1), shape(l2)]);
    N.set({ a: long }); await pn.sync(); await po.sync(); O.set({ "d/c": long + "." }); await po.sync(); await pn.sync();
    ok(N.now()["d/c"] === long + "." && same(O.now(), N.now()) && O.now().a === long, t("with one key, each has the other's save whole"));
  }
}

const cores = [["stand-in", mockCore]];
if (!process.argv.includes("--mock") && existsSync(WASM)) { useCoreModule(readFileSync(WASM)); cores.push(["core", wasmCore]); }
else console.log("(the stand-in only: no wasm/sagebrush-cloud-core.wasm, or --mock)");
const old = process.env.OLD_PAGE ? await import(pathToFileURL(process.env.OLD_PAGE).href) : null;
if (old && process.env.OLD_CORE) old.useCoreModule(readFileSync(process.env.OLD_CORE));
for (const [label, core] of cores) {
  await coreAlone(label, core); await browsers(label, core);
  if (old && (core === mockCore || process.env.OLD_CORE)) await earlier(label, core, old, core === mockCore ? old.mockCore : old.wasmCore);
}
console.log(`${checks - bad} of ${checks} checks passed`);
process.exit(bad ? 1 : 0);
