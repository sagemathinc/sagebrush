// ci: web-sync.8 order=248
// My files' sync (web/workspace/cloud-volume.ts) with each of its requests failing in turn, on the pinned Wasm core and its
// stand-in: a read that failed is never taken for "no such file" or for an empty folder. For a first save, a save, a save of
// a part, a removal, a restore, a pull with changes on both sides and one file changed on both: every request once, and every
// object read for good, each failing as a broken connection, 503, 403, 404, 410, an upload no longer kept, or an answer cut
// short, changed or empty. Then HEAD has exactly what it had, or exactly what the save should make (CASES' `want`, written
// down here); nothing here is lost or half done, and nothing is removed here before all that comes has come; "idle" is told
// only once all is done; and the very next sync, with nothing failing, ends as if nothing had.
//
// Then random runs of two browsers with one thing that can't be read, at any place, for as long as it lasts (`troubled`).
//
//   node web/cloud/sync/test-cloud-reads-fail.mjs          (SEED=<n> ROUNDS=<n>: only those runs, from that one on)
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildEntry } from "./test-harness.mjs";
import { one } from "./marks-model.mjs";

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
// `cloud`: what the volume starts with; `here`: this device's folder (with a base unless `fresh`); then what each changes.
// `want`: what both have in the end, beside or in place of START's (null: not there); `trash`: what is in Trash here then.
// `or`: that too, but only where a file's bytes couldn't be read or an object wasn't there (the version two changes would be
// put together from may be such a one): both files are kept
const BOTH = { "d/one": "one, theirs", "d/one (conflict, dev-b)": "one, mine" };
const CASES = {
  "a first save": { cloud: null, here: START, want: {} },
  "a save": { cloud: START, mine: { "d/one": "one, changed", "z/z": "z, changed" }, want: { "d/one": "one, changed", "z/z": "z, changed" } },
  "a save of a part": { cloud: START, mine: { "d/e/new": "new", "d/f/g/h": "h" }, want: { "d/e/new": "new", "d/f/g/h": "h" } },
  "a removal": { cloud: START, mine: { "d/e/deep": null, "d/e/deep2": null, "a.txt": null }, want: { "d/e/deep": null, "d/e/deep2": null, "a.txt": null } },
  "a restore": { cloud: START, here: {}, fresh: true, want: {} },
  "a restore beside other files": { cloud: START, here: { "a.txt": "another a", "d/e/mine": "mine" }, fresh: true, want: { "a (conflict, dev-b).txt": "another a", "d/e/mine": "mine" } },
  "changes on both sides": { cloud: START, theirs: { "d/one": "one, theirs", "d/e/deep": null, "d/e/theirs": "theirs" }, mine: { "d/two": "two, mine", "d/e/mine": "mine", "z/z": null }, want: { "d/one": "one, theirs", "d/e/deep": null, "d/e/theirs": "theirs", "d/two": "two, mine", "d/e/mine": "mine", "z/z": null }, trash: ["deep"] },
  "a file changed on both sides": { cloud: START, theirs: { "d/one": "one, theirs" }, mine: { "d/one": "one, mine" }, want: BOTH },
  "a file changed on both sides, made one": { cloud: START, theirs: { "d/one": "one, theirs" }, mine: { "d/one": "one, mine" }, merge: (_p, b, m, t) => ({ bytes: enc.encode([b, m, t].map((x) => dec.decode(x)).join("|")) }), want: { "d/one": "one|one, mine|one, theirs" }, or: BOTH },
};
const net = () => { throw new TypeError("Failed to fetch"); }, status = (n, code) => () => { throw new CloudError(n, code, `HTTP ${n}`); };
const FAULTS = { "no network": net, 503: status(503, "http"), 403: status(403, "http"), 404: status(404, "http"), 410: status(410, "http"), "410, gone": status(410, "gone") };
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
  const sorted = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== null).sort(([a], [b]) => (a < b ? -1 : 1)));
  const total = { requests: 0, runs: 0, errors: 0, left: 0 };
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
      let off = false;
      const c = cloud(c0), files = folder(first.now()), store = memStore(store0);
      const was = { cloud: await contents(c), here: files.now() };
      const v = await sync(files, "dev-b", wrap(c, (k, a, go) => (off ? go() : f(k, a, go))), store, t.merge), told = [], now = () => JSON.stringify([c.all().head, files.now()]);
      v.onState((x) => told.push([x.state, now()]));
      told.length = 0; // (how it stood before)
      const s = await v.sync();
      const after = { cloud: await contents(c), here: files.now(), trash: [...files.trash] };
      // ("idle" told, and something of it done only after that)
      const early = told.some(([x, at]) => x === "idle" && (s.state !== "idle" || at !== now()));
      /** The next sync, with nothing failing: in a page opened again, from a copy of all there is now, or in this one. */
      const next = async (same) => {
        const [c1, f1] = same ? [c, files] : [cloud(c), folder(files.now())];
        off = true;
        const { state } = await (same ? v : await sync(f1, "dev-b", c1, memStore(store), t.merge)).sync();
        return { state, cloud: await contents(c1), here: f1.now(), trash: same ? files.trash : [...after.trash, ...f1.trash] };
      };
      return { was, s, after, told: told.map(([x]) => x), early, next };
    };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), calls = [];
    const want = sorted({ ...START, ...t.want }), trash = t.trash ?? [], or = t.or ? [sorted({ ...START, ...t.or })] : [];
    const done = (x, wants) => wants.some((w) => same(x.cloud, w) && same(x.here, w)) && same(x.trash, trash);
    const plain = await run((k, a, go) => { calls.push(k === "read" ? `${a[1]}/${a[2]}` : k); return go(); });
    ok(plain.s.state === "idle" && !plain.early && same(plain.after, { cloud: want, here: want, trash }), `${label}, ${name}: with nothing failing: ` + JSON.stringify([plain.s, plain.after]));
    total.requests += calls.length;
    const check = async (what, r) => {
      total.runs++;
      if (r.s.state !== "idle" || r.s.trouble) total.errors++;
      const said = `${label}, ${name}: ${what}: `, { was, after } = r, wants = [want, ...(/\(data\/| 4(04|10)/.test(what) ? or : [])];
      // (or all but the files it names, each for an error of its own, and what is to be kept beside one: those are as they
      //  were, here and there. What is gone there may be one it names, under its old name: it goes after that one came. And another text in place of one waits as long)
      const left = Object.keys(r.s.trouble ?? {}), waits = left.length > 0, of = (p) => (waits && t.theirs?.[p] === null && p in after.here) || r.s.replaced?.includes(p) || left.some((q) => p === q || p.startsWith(q.replace(/\.[^./]*$/, "") + " (conflict"));
      const but = (o) => sorted(Object.fromEntries(Object.entries(o).filter(([p]) => !of(p))));
      if (left.length) total.left++;
      ok(same(after.cloud, was.cloud) || (left.length > 0 && wants.some((w) => same(but(after.cloud), but(w)))) || wants.some((w) => same(after.cloud, w)), said + "HEAD has what it had, or what it should have: " + JSON.stringify([r.s.state, after.cloud]));
      ok(r.s.state !== "idle" || (left.length ? wants.some((w) => same(but(after.cloud), but(w)) && same(but(after.here), but(w))) && [...left, ...(r.s.replaced ?? [])].every((p) => after.here[p] === was.here[p]) : done(after, wants)), said + "idle only when it's done: " + JSON.stringify([r.s, after]));
      ok(!r.early && r.told.at(-1) === r.s.state, said + "nor is idle told before that: " + JSON.stringify([r.s.state, r.told]));
      // (each file here is as it was, or as it should be)
      ok(wants.some((w) => [...new Set([...Object.keys(was.here), ...Object.keys(after.here)])].every((p) => [was.here[p], w[p]].includes(after.here[p]))), said + "each file here as it was or should be: " + JSON.stringify(after.here));
      // (a text of this device's is here still, by itself or in one put together, or its file should go; and what goes, goes
      //  last: all that should come is here by then)
      ok(Object.entries(was.here).every(([p, x]) => Object.values(after.here).some((y) => y.split("|").includes(x)) || (want[p] !== x && !Object.values(t.mine ?? t.here ?? {}).includes(x))), said + "nothing here lost: " + JSON.stringify(after));
      ok(same(after.trash, []) || (same(after.trash, trash) && (left.length > 0 || wants.some((w) => same(after.here, w)))), said + "nothing removed here before all is here: " + JSON.stringify(after));
      for (const again of [false, true]) {
        const n = await r.next(again);
        ok(n.state === "idle" && done(n, wants), said + `the very next sync, ${again ? "in the same page" : "the page opened again"}, ends as if nothing had failed: ` + JSON.stringify(n));
      }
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
  ok(total.errors > total.runs / 2 && total.left > 0, `${label}: (the faults were met: ${JSON.stringify(total)})`);
  console.log(`${label}: ${JSON.stringify(total)}`);
}
if (!process.env.SEED) await runs("the stand-in", mockCore);
if (process.env.SEED); else if (existsSync(WASM)) {
  const bytes = readFileSync(WASM);
  console.log("the Wasm core, sha256 " + createHash("sha256").update(bytes).digest("hex").slice(0, 16));
  useCoreModule(bytes);
  await runs("the Wasm core", wasmCore);
} else ok(process.env.CI !== "true", "under CI the Wasm core is required");

// ---- two browsers, a and b, whose people write, move, replace and delete files, while one thing here (at b) can't be read: a
// file's entry, its contents, those the volume has of it now, the version both had, or any one object of the volume (a list of
// a folder, too). At every sync with it: the other files go up and come (but for an object: that may be a list of all), and no
// text that was here, and that the volume still has, is here no more. Once it is healed: both sides the same, and no text
// missing that nobody deleted or wrote over.
const M = { ...(await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-volume-entry.ts")))), shaOf: (b) => createHash("sha256").update(b).digest("hex") };
const TROUBLES = ["entry", "contents", "theirs", "both had", "object", "none"];
const troubled = (seed, count) => one(M, async ({ a, b, browser, client, CoreError, CloudError }) => {
  let x = seed >>> 0 || 1, n = 0, on = false;
  const rnd = (k) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % k; }, pick = (l) => l[rnd(l.length)];
  const log = [], over = new Set(), written = new Set(), word = () => `t${++n}.`, words = (t) => t.match(/t\d+\./g) ?? [];
  const files = (w) => w.ws.files(), texts = (w) => Object.fromEntries(files(w).map((e) => [e.path.slice(1), dec.decode(e.bytes)]).sort()), all = (w) => new Set(Object.values(texts(w)).flatMap(words));
  const make = async (w, p) => { log.push(`${w === a ? "a" : "b"} makes ${p}`); await w.make(p, [word(), "-", word(), "-", word()].join("\n")); };
  // (one of two files with a text of it deleted, or another put over it: that one's text goes by the person's word)
  const replaced = (w, p) => { const l = texts(w), t = words(l[p]); delete l[p]; const more = Object.values(l).flatMap(words); for (const y of t) { over.add(y); if (more.includes(y)) written.add(y); } };
  const act = async (w) => {
    const l = Object.keys(texts(w)).filter((p) => !/^(mine|theirs)/.test(p)), who = w === a ? "a" : "b", p = l.length ? pick(l) : null, name = () => pick(["", "", "n/"]) + "fgh"[rnd(3)] + rnd(3), kind = p?.replace(/.*\./, ".");
    const how = p === null ? "make" : pick(["make", "write", "write", "write", "move", "move", "delete", "replace"]);
    if (how === "make") { const q = name() + pick([".txt", ".md"]); if (!w.ws.entries.has("/" + q)) await make(w, q); return; }
    if (how === "write") { const t = texts(w)[p].split("\n"), i = 2 * rnd((t.length + 1) >> 1); for (const y of words(t[i])) over.add(y), written.add(y); t[i] = word(); log.push(`${who} writes line ${i} of ${p}`); await w.write(p, t.join("\n")); return; }
    if (how === "delete") { log.push(`${who} deletes ${p}`), replaced(w, p), await w.ws.remove("/" + p); return; }
    const q = how === "move" ? name() + kind : pick(l.filter((y) => y !== p && y.endsWith(kind)).concat(name() + kind));
    if (q === p) return;
    if (w.ws.entries.has("/" + q)) { if (how === "move") return; replaced(w, q), await w.ws.remove("/" + q); }
    log.push(`${who} moves ${p} to ${q}`), await w.ws.rename("/" + p, "/" + q);
  };
  for (let i = 0; i < 3 + rnd(4); i++) { const p = ["f0.txt", "f1.txt", "g0.md", "n/f0.txt", "h2.txt", "g1.md"][i]; await make(a, p); }
  await a.sync(), await b.sync();
  // (what is wrong: of a file that both have, or that comes)
  const what = pick(TROUBLES), { read } = b.vs.repo, { stat, contents } = b.ws, get = client.read, met = []; let at = pick(Object.keys(texts(a))), bad = new Set(), nth = rnd(6);
  const no = () => new DOMException("could not be read", "NotReadableError");
  b.vs.repo.read = async (...args) => { const o = await read.apply(b.vs.repo, args); if (on && bad.has(dec.decode(o))) throw new CoreError("CorruptBlob", args[1]); return o; };
  b.ws.stat = async (p, ...rest) => { if (on && what === "entry" && p === "/" + at) throw no(); return stat.call(b.ws, p, ...rest); };
  b.ws.contents = async (e) => { if (on && what === "contents" && e.path === "/" + at) throw no(); return contents.call(b.ws, e); };
  const { list } = b.files;
  b.files.list = async (...args) => {
    // (its SHA-256 isn't known, as a document's: made from its contents)
    const e = on && what === "contents" ? b.ws.entries.get("/" + at) : null, sha = e?.sha256;
    if (e?.bytes) e.sha256 = undefined;
    try { return await list.apply(b.files, args); } finally { if (e?.bytes) e.sha256 = sha; }
  };
  client.read = async (v, k, id, ...rest) => { if (on && what === "object") { if (!met.includes(id)) met.push(id); if (met.indexOf(id) === nth) throw new CloudError(500, "internal", "HTTP 500"); } return get(v, k, id, ...rest); };
  if (what === "both had") bad.add(texts(a)[at]);
  log.push(`what can't be read: ${what} of ${at}`);
  const looks = 2 + rnd(3);
  for (let i = 0; i < looks; i++) {
    for (let k = 1 + rnd(3); k > 0; k--) await act(a);
    await make(a, `theirs${i}.txt`), await a.sync();
    for (let k = rnd(3); k > 0; k--) await act(b);
    await make(b, `mine${i}.md`);
    if (what === "theirs") { const t = texts(a); if (i === 0 || !Object.values(t).some((y) => bad.has(y))) { at = pick(Object.keys(t).filter((p) => !/^(mine|theirs)/.test(p)).concat("none")); if (t[at]) bad.add(t[at]); log.push(`…of ${at}`); } }
    if (what === "object") nth = rnd(met.length + 3);
    const was = all(b);
    on = true;
    if (rnd(3) === 0) b.again(), log.push("b's page is opened again");
    const s = await b.vs.sync(), now = all(b);
    on = false;
    const see = await browser("see" + i); await see.sync();
    const there = all(see), lost = [...was].filter((t) => there.has(t) && !now.has(t) && !written.has(t)); 
    log.push(`b syncs: ${JSON.stringify(s)}; here ${JSON.stringify(texts(b))}; there ${JSON.stringify(texts(see))}`);
    for (const q of Object.keys(s.trouble ?? {})) count.left = (count.left ?? 0) + (q ? 1 : 0);
    count[what] = (count[what] ?? 0) + (s.state !== "idle" || s.trouble ? 1 : 0);
    if (lost.length) return { why: `${lost} was here, the volume has it, and it is here no more`, log };
    if (what !== "object" && (s.state !== "idle" || !b.ws.entries.has(`/theirs${i}.txt`) || !see.ws.entries.has(`/mine${i}.md`))) return { why: "one file stops the others", log };
  }
  for (let i = 0; i < 4; i++) { await b.vs.sync(); await a.vs.sync(); }
  const [s, t] = [await b.vs.sync(), await a.vs.sync()], [y, z] = [texts(b), texts(a)];
  log.push(`in the end b ${JSON.stringify([s, y])}, a ${JSON.stringify([t, z])}`);
  if (s.state !== "idle" || t.state !== "idle" || s.trouble || t.trouble) return { why: "healed, and it still can't sync", log };
  if (JSON.stringify(y) !== JSON.stringify(z)) return { why: "healed, and the two aren't the same", log };
  const has = all(a), gone = Array.from({ length: n }, (_, i) => `t${i + 1}.`).filter((w) => !over.has(w) && !has.has(w));
  return gone.length ? { why: `nobody deleted ${gone}, and it is gone`, log } : null;
});
{
  const from = Number(process.env.SEED ?? 1), rounds = Number(process.env.ROUNDS ?? 1500), count = {};
  let reds = 0;
  for (let seed = from; seed < from + rounds; seed++) {
    const r = await troubled(seed, count).catch((e) => ({ why: e.stack, log: [] }));
    ok(!r, `one thing that can't be read, seed ${seed}: ${r?.why}`);
    if (r && ++reds <= Number(process.env.LOG ?? 0)) console.log(r.log.join("\n"));
  }
  ok(rounds < 500 || TROUBLES.every((w) => w === "none" || count[w] > 0), "each kind was met: " + JSON.stringify(count));
  console.log(`one thing that can't be read: seeds ${from} to ${from + rounds - 1}, ${reds} red, ${JSON.stringify(count)}`);
}
console.log(`${checks - bad} of ${checks} checks passed`);
process.exit(bad ? 1 : 0);
