// ci: web-sync.1 order=19
// The second copy of our published programs (releases.ts), with stand-ins: what is copied, what never happens to the copy,
// and that the copy alone puts everything back.
//   node --test web/cloud/records/test-releases.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { engineIdText } from "../../engine-id.mts";

const pair = () => { const k = generateKeyPairSync("ed25519"); return { pub: Buffer.from(k.publicKey.export({ format: "jwk" }).x, "base64url").toString("base64"), sign: (b) => sign(null, Buffer.from(b), k.privateKey).toString("base64") + "\n" }; };
const ACTIVE = pair(), RECOVERY = pair(), STRANGER = pair(), OURS = { signing: [ACTIVE.pub], recovery: RECOVERY.pub, engines: [] };
const here = dirname(fileURLToPath(import.meta.url));
const { copyReleases, putBack: putOurs } = await import(`data:text/javascript;base64,${Buffer.from(execFileSync("bun", ["build", join(here, "releases.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" })).toString("base64")}`);
const sha = (b) => createHash("sha256").update(b).digest("hex"), md5 = (b) => createHash("md5").update(b).digest("hex"), same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());
const everything = (copy) => [...copy.at].filter(([k]) => k.startsWith("releases-lists/")).flatMap(([, f]) => { try { return JSON.parse(f.bytes).files.map(([n, e]) => [n, e.sha256, "text/plain"]); } catch { return []; } });
/** Put back, with every file of the copy compared by a person: what these rows are about is the copying */
const putBack = ({ copy, into }) => putOurs({ copy, into, ours: { ...OURS, engines: [], compared: everything(copy) } }).then((r) => ({ ...r, tell: r.tell.filter((t) => !/^(\d+ engines|The host's) /.test(t)) }));
const T0 = Date.parse("2026-01-02T03:00:00.000Z"), day = (n) => () => new Date(T0 + n * 86_400_000);

/** A bucket that answers as S3 does, two names at a time.  `log`: what was asked; `on`: called before each request;
 * `ignores`: it takes no notice of "only where nothing is"; `held`: the most bytes handed out and not yet done with */
const PROBE = /^(releases-check\/|dev\/)create-only$/;
function bucket({ ignores = false } = {}) {
  const at = new Map(), log = []; let clock = T0 - 1e9;
  const b = {
    at, log, on: () => {},
    set: (k, text, type = "text/plain") => at.set(k, { bytes: Buffer.from(text), uploaded: new Date((clock += 1000)), httpMetadata: { contentType: type } }),
    text: () => Object.fromEntries([...at].filter(([k]) => !PROBE.test(k)).map(([k, f]) => [k, f.bytes.toString()])),
    asked: (what) => log.filter((l) => l[0] === what && !PROBE.test(l[1])).map((l) => l[1]),
    async list({ prefix = "", cursor }) {
      await b.on("list", prefix); log.push(["list", prefix]);
      const names = [...at.keys()].filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort(), page = names.slice(0, 2);
      return { objects: page.map((key) => ({ key, size: at.get(key).bytes.length, etag: md5(at.get(key).bytes), uploaded: at.get(key).uploaded })), truncated: names.length > 2, ...(names.length > 2 ? { cursor: page[1] } : {}) };
    },
    async get(key) {
      await b.on("get", key); log.push(["get", key]);
      const f = at.get(key); return f ? { key, size: f.bytes.length, etag: md5(f.bytes), uploaded: f.uploaded, httpMetadata: f.httpMetadata, arrayBuffer: async () => Uint8Array.from(f.bytes).buffer } : null;
    },
    async put(key, bytes, o) {
      await b.on("put", key); log.push(["put", key]);
      assert.equal(o.onlyIf.etagDoesNotMatch, "*", "it could overwrite");
      if (at.has(key) && !ignores) return null;
      at.set(key, { bytes: Buffer.from(bytes), uploaded: new Date((clock += 1000)), httpMetadata: o.httpMetadata }); return {};
    },
    delete() { throw new Error("it deletes"); },
  };
  return b;
}
const PUBLISHED = { "engine/e1/a.wasm": "engine one", "engine/e1/manifest.json": "{1}", "lib/x": "library", "wasm/sha256/y": "wasm", "agent/a-1.tgz": "agent", "releases/v1/cli": "cli", newest: "v1", "dev/abc/cli": "a try", "host/stable/exe-1": "host one", "host/stable/manifest.json": "{h1}" };
const site = () => { const from = bucket(), copy = bucket(); for (const [k, v] of Object.entries(PUBLISHED)) from.set(k, v); return { from, copy, run: (n = 0) => copyReleases({ from, copy, now: day(n) }) }; };
const { "dev/abc/cli": _, ...WANTED } = PUBLISHED;
const files = (copy) => [...copy.at.keys()].filter((k) => k.startsWith("releases/")), lists = (copy) => [...copy.at.keys()].filter((k) => k.startsWith("releases-lists/"));

test("all but dev/ is copied once, by name and hash, the host's first; the copy alone puts it back, as it was served", async () => {
  const s = site(), r = await s.run();
  same(files(s.copy), Object.entries(WANTED).map(([k, v]) => `releases/${k}/${sha(v)}`));
  assert.deepEqual([r.files, r.added, r.tell], [9, 9, []]);
  same(s.copy.asked("put").slice(0, 2).map((k) => k.split("/")[1]), ["host", "host"]);
  assert.ok(!s.from.asked("get").some((k) => k.startsWith("dev/")));
  const into = bucket(), back = await putBack({ copy: s.copy, into });
  assert.deepEqual(into.text(), WANTED); assert.deepEqual([back.files, back.put, back.other], [9, 9, []]);
  // (in the order they were published, but what names other files after all of them)
  const last = (k) => /manifest\.json$/.test(k), names = Object.keys(WANTED); assert.deepEqual(into.asked("put"), [...names.filter((k) => !last(k)), ...names.filter(last)]);
  assert.deepEqual(into.at.get("newest").httpMetadata, { contentType: "text/plain" });
  // nothing was written where the files are published
  assert.deepEqual(s.from.asked("put"), []);
});

test("a second run reads and stores only what is new; a changed file is a second one, and the older stays", async () => {
  const s = site(); await s.run(0); s.from.log.length = s.copy.log.length = 0;
  assert.equal((await s.run(1)).added, 0); assert.deepEqual(s.from.asked("get"), []); assert.equal(s.copy.asked("put").length, 1);
  s.from.set("newest", "v2"); s.from.set("releases/v2/cli", "cli two");
  assert.equal((await s.run(2)).added, 2); same(s.from.asked("get"), ["newest", "releases/v2/cli"]);
  for (const v of ["v1", "v2"]) assert.ok(s.copy.at.has(`releases/newest/${sha(v)}`), v);
  const into = bucket(); await putBack({ copy: s.copy, into }); assert.equal(into.text().newest, "v2");
  // the same bytes published again: nothing new to store
  s.from.set("newest", "v2"); s.copy.log.length = 0; assert.equal((await s.run(3)).added, 0); assert.deepEqual(s.copy.asked("put"), lists(s.copy).sort().slice(-1));
});

test("what is no longer published stays in the copy and on the list, is told once, and isn't put back", async () => {
  const s = site(); await s.run(0); const was = s.from.at.get("lib/x"); s.from.at.delete("lib/x");
  assert.deepEqual((await s.run(1)).tell, ["1 files are no longer published. The copy keeps them."]);
  assert.deepEqual((await s.run(2)).tell, []);
  assert.ok(s.copy.at.has(`releases/lib/x/${sha("library")}`));
  const into = bucket(), r = await putBack({ copy: s.copy, into }); assert.ok(!into.at.has("lib/x")); assert.match(r.tell.join(), /^1 files were no longer published/);
  const entry = (n) => new Map(JSON.parse(s.copy.at.get(lists(s.copy).sort().at(n)).bytes).files).get("lib/x"); assert.equal(entry(-1).gone, day(1)().toISOString(), "since when");
  // there again, as it was: no longer gone
  s.from.at.set("lib/x", was); await s.run(3); assert.equal(entry(-1).gone, undefined); const again = bucket(); await putBack({ copy: s.copy, into: again }); assert.ok(again.at.has("lib/x"));
});

test("a run that is cut short writes no list, and the next one goes on from there", async () => {
  const s = site(); let n = 0;
  s.copy.on = (what, k) => { if (what === "put" && !PROBE.test(k) && ++n > 4) throw new Error("https://key:secret@store.example"); };
  await assert.rejects(s.run(0), (e) => /couldn't be stored in the copy$/.test(e.message) && !/secret/.test(e.message));
  assert.deepEqual(lists(s.copy), []); assert.equal(files(s.copy).length, 4);
  await assert.rejects(putBack({ copy: s.copy, into: bucket() }), /has no list/);
  s.copy.on = () => {}; assert.equal((await s.run(1)).added, 5); assert.equal(lists(s.copy).length, 1);
  // (nothing more is begun after the first that failed)
  const t = site(); for (let i = 0; i < 60; i++) t.from.set(`lib/${i}`, `${i}`); t.copy.on = (what, k) => { if (what === "put" && k.startsWith("releases/host/")) throw new Error("no"); };
  for (let i = 0; i < 60; i++) t.from.set(`host/dev/${i}`, `${i}`);
  await assert.rejects(t.run(0), /couldn't be stored/); assert.ok(t.from.asked("get").length <= 16, `${t.from.asked("get").length}`);
});

test("a release published meanwhile: the list is of one moment", async () => {
  const s = site(); let done = false;
  s.from.on = (what, key) => { if (what === "get" && key === "engine/e1/a.wasm" && !done) { done = true; s.from.set("host/stable/exe-2", "host two"); s.from.set("host/stable/manifest.json", "{h2}"); s.from.set("newest", "v2"); } };
  await s.run(0); const into = bucket(); await putBack({ copy: s.copy, into });
  assert.deepEqual(into.text(), { ...WANTED, newest: "v2", "host/stable/exe-2": "host two", "host/stable/manifest.json": "{h2}" });
  // another file for a moment, between the look and the reading: not under the name and time of the one that was seen
  const u = site(); let once = true; const other = bucket(); other.set("newest", "v0");
  await copyReleases({ from: { ...u.from, get: async (k) => (k === "newest" && once ? ((once = false), other.get(k)) : u.from.get(k)) }, copy: u.copy, now: day(0) });
  const then = bucket(); await putBack({ copy: u.copy, into: then }); assert.equal(then.text().newest, "v1");
  // one that has grown since it was listed isn't read before it is listed again
  const g = site(); let read = 0; const get = g.from.get; let grown = false;
  g.from.get = async (k) => { if (k === "lib/x" && !grown) { grown = true; g.from.set(k, "a much larger library"); const f = await get(k); return { ...f, arrayBuffer: () => { read++; return f.arrayBuffer(); } }; } return get(k); };
  await g.run(0); assert.equal(read, 0); assert.ok(g.copy.at.has(`releases/lib/x/${sha("a much larger library")}`));
  // changing all the while: no list
  const t = site(); let i = 0; t.from.on = (what) => { if (what === "list") t.from.set("newest", `v${i++}`); };
  await assert.rejects(t.run(0), /changed all the while/); assert.deepEqual(lists(t.copy), []);
});

test("nothing is overwritten: a file of another size in the copy stops the run, other bytes where files are put back are told", async () => {
  const s = site(), name = `releases/newest/${sha("v1")}`; s.copy.set(name, "something else");
  await assert.rejects(s.run(0), /another size .* a person must look$/); assert.equal(s.copy.text()[name], "something else"); assert.deepEqual(lists(s.copy), []);
  const t = site(); await t.run(0); const into = bucket(); into.set("newest", "v9"); into.set("lib/x", "library");
  const r = await putBack({ copy: t.copy, into }); assert.deepEqual([r.put, r.other], [7, ["newest"]]); assert.equal(into.text().newest, "v9");
});

test("the copy's own damage: a missing file is copied again, a damaged one is never put back, a list that isn't whole isn't used", async () => {
  const s = site(), lib = `releases/lib/x/${sha("library")}`; await s.run(0);
  s.copy.at.delete(lib); assert.equal((await s.run(1)).added, 1);
  s.copy.at.get(lib).bytes = Buffer.from("librarx"); const into = bucket();
  await assert.rejects(putBack({ copy: s.copy, into }), /lib\/x is damaged/); assert.ok(!into.at.has("lib/x"));
  s.copy.at.delete(lib); await assert.rejects(putBack({ copy: s.copy, into: bucket() }), /lib\/x is missing/); await s.run(2);
  const newest = lists(s.copy).sort().at(-1), good = s.copy.at.get(newest).bytes, l = JSON.parse(good);
  for (const bad of ["{", good.subarray(0, -9), JSON.stringify({ ...l, count: 8 }), JSON.stringify({ ...l, files: l.files.slice(1) }), JSON.stringify({ ...l, at: day(1)().toISOString() }), JSON.stringify({ ...l, files: [...l.files].reverse() }), JSON.stringify({ ...l, end: "" })]) {
    s.copy.at.get(newest).bytes = Buffer.from(bad);
    const back = bucket(), r = await putBack({ copy: s.copy, into: back }); assert.match(r.tell.join(), /isn't a whole list: not used/); assert.equal(r.at, day(1)().toISOString()); assert.deepEqual(back.text(), WANTED);
  }
  // (the next run goes by the older list, and writes a new one)
  assert.equal((await s.run(3)).added, 0); assert.deepEqual((await putBack({ copy: s.copy, into: bucket() })).tell, []);
});

test("an empty bucket, a listing that ends too soon, a file that comes cut, and a clock that went back: no list", async () => {
  const s = site(), none = bucket(); await s.run(5);
  await assert.rejects(copyReleases({ from: none, copy: s.copy, now: day(6) }), /right bucket/);
  const more = { ...s.from, list: async (o) => { const r = await s.from.list(o); delete r.cursor; return r; } }, round = { ...s.from, list: async () => ({ ...(await s.from.list({})), cursor: "x" }) };
  let page = 0; const again = { ...s.from, list: async () => { const r = await s.from.list({}); return { ...r, truncated: page++ < 3, cursor: `c${page}` }; } };
  for (const from of [more, round, again]) await assert.rejects(copyReleases({ from, copy: s.copy, now: day(6) }), /the published files couldn't be listed whole/);
  s.from.set("new", "a new file"); const cut = { ...s.from, get: async (k) => ({ ...(await s.from.get(k)), arrayBuffer: async () => new ArrayBuffer(3) }) };
  await assert.rejects(copyReleases({ from: cut, copy: s.copy, now: day(6) }), /^Error: new couldn't be read$/);
  await assert.rejects(s.run(4), /one of the clocks is wrong/);
  assert.equal(lists(s.copy).length, 1);
  // another run's list of the same moment; and one too large to be read
  const both = { ...s.copy, put: async (k, ...a) => (k.startsWith("releases-lists/") ? null : s.copy.put(k, ...a)) };
  await assert.rejects(copyReleases({ from: s.from, copy: both, now: day(6) }), /another run wrote its list/);
  s.copy.log.length = 0; const large = { ...s.copy, list: async (o) => { const r = await s.copy.list(o); if (o.prefix === "releases-lists/") r.objects[0].size = 2 ** 27; return r; } };
  await assert.rejects(putBack({ copy: large, into: bucket() }), /none of the copy's lists can be used/); assert.deepEqual(s.copy.asked("get"), [], "it wasn't read");
});

test("a store that takes no notice of \"only where nothing is\": found out on a name of its own, before anything else is written", async () => {
  const s = site(), bad = bucket({ ignores: true }), only = (b) => [...b.at.keys()].filter((k) => !PROBE.test(k));
  await assert.rejects(copyReleases({ from: s.from, copy: bad }), /writes over what is there/); assert.deepEqual(only(bad), []);
  await s.run(0); const into = bucket({ ignores: true }); into.set("newest", "v9");
  await assert.rejects(putBack({ copy: s.copy, into }), /writes over what is there/); assert.deepEqual(into.text(), { newest: "v9" });
  // (one that says so and yet writes)
  const lies = bucket(), put = lies.put; lies.put = async (k, b, o) => { const r = await put(k, b, o); if (!r) lies.set(k, b); return r; };
  await assert.rejects(copyReleases({ from: s.from, copy: lies }), /writes over what is there/); assert.deepEqual(only(lies), []);
  // (one that keeps what is there, but doesn't say that it didn't write)
  const mute = bucket(), was = mute.put; mute.put = async (k, b, o) => (await was(k, b, o)) ?? {};
  await assert.rejects(copyReleases({ from: s.from, copy: mute }), /writes over what is there/); assert.deepEqual(only(mute), []);
  // the name stays as it was, one for all runs; and it isn't copied from the bucket it was put back into
  await s.run(1); assert.equal([...s.copy.at.keys()].filter((k) => PROBE.test(k)).length, 1);
  const good = bucket(); await putBack({ copy: s.copy, into: good }); const again = bucket(); await copyReleases({ from: good, copy: again }); assert.ok(!files(again).some((k) => /create-only/.test(k)));
});

test("a release published while the names are being listed, whenever: never a manifest without its file", async () => {
  const one = { "host/stable/manifest.json": "old.bin", "host/stable/middle": "m", "host/stable/new.bin": "n", "host/stable/old.bin": "o" }; let seen = 0;
  for (let n = 1; n <= 12; n++) {
    const from = bucket(), copy = bucket(); let lists = 0; for (const [k, v] of Object.entries(one)) from.set(k, v);
    from.on = (what) => { if (what === "list" && ++lists === n) { seen++; from.set("host/stable/manifest.json", "new.bin"); from.at.delete("host/stable/old.bin"); } };
    await copyReleases({ from, copy }); const into = bucket(); await putBack({ copy, into }); const t = into.text();
    assert.ok(t[`host/stable/${t["host/stable/manifest.json"]}`], `at listing ${n}: ${JSON.stringify(t)}`);
  }
  assert.ok(seen >= 4);
});

test("large files go one at a time, small ones eight at once, both ways", async () => {
  const s = site(), MB = 1 << 20; let now = 0, most = 0, many = 0, side = 0;
  for (let i = 0; i < 4; i++) s.from.set(`releases/v1/big${i}`, Buffer.alloc(40 * MB, i));
  const get = s.from.get; s.from.get = async (k) => { const f = await get(k); return { ...f, arrayBuffer: async () => { now += f.size; many++; most = Math.max(most, now); side = Math.max(side, many); return f.arrayBuffer(); } }; };
  s.copy.on = async (what, k) => { if (what === "put" && k.startsWith("releases/")) { const f = s.from.at.get(k.slice(9, -65)); await new Promise((go) => setTimeout(go, 2)); now -= f.bytes.length; many--; } };
  await s.run(0); assert.ok(most <= 64 * MB, `${most / MB} MB at once`); assert.ok(side > 1, "small ones side by side");
});

test("somebody else's bytes under a name of the copy, put there meanwhile: no list", async () => {
  const s = site(); s.copy.on = (what, k) => { if (what === "put" && k.startsWith("releases/lib/x/")) s.copy.set(k, "librarx"); };
  await assert.rejects(s.run(0), /other bytes .* a person must look$/); assert.deepEqual(lists(s.copy), []);
  // (the same bytes, by a run beside this one: fine)
  const t = site(); t.copy.on = (what, k) => { if (what === "put" && k.startsWith("releases/lib/x/")) t.copy.set(k, "library"); };
  assert.equal((await t.run(0)).added, 8); assert.equal(lists(t.copy).length, 1);
});

test("published in the same second: what names other files is still put back last", async () => {
  const s = site(); s.from.set("engine/e1/z.js", "z"); for (const f of s.from.at.values()) f.uploaded = new Date(T0); await s.run(0);
  const into = bucket(); into.on = (what, k) => { if (what === "put" && k === "engine/e1/z.js") throw new Error("cut"); };
  await assert.rejects(putBack({ copy: s.copy, into }), /z\.js couldn't be stored/); assert.ok(!into.at.has("engine/e1/manifest.json") && !into.at.has("newest"));
  into.on = () => {}; await putBack({ copy: s.copy, into }); assert.equal(into.text()["engine/e1/manifest.json"], "{1}");
});

// ---- what is ours: putBack goes by a list that anybody could have written
/** An engine as it is published: its zone data once, for all engines */
function engine(files, types = {}) {
  const all = Object.fromEntries(Object.entries(files).map(([f, t]) => [f, { sha256: sha(t), size: Buffer.byteLength(t), headers: { "Content-Type": types[f] ?? "text/plain" } }])), id = sha(engineIdText(3, all)).slice(0, 20);
  return { id, manifest: { format: "sagebrush-engine", id, api: 3, files: all }, put: (b) => { for (const [f, t] of Object.entries(files)) b.set(f.startsWith("lib/tzdata/") ? f : `engine/${id}/${f}`, t); b.set(`engine/${id}/manifest.json`, JSON.stringify({ format: "sagebrush-engine", id, api: 3, files: all }, null, 1) + "\n"); } };
}
const zone = `lib/tzdata/${sha("zone")}.tzif`, chunk = `lib/core.src.${sha("chunk").slice(0, 16)}.json`, E1 = engine({ "w.js": "worker", "a.wasm": "engine", [chunk]: "chunk", [zone]: "zone" });
OURS.engines.push(E1.id);
/** A channel's release, signed by `key` */
function host(b, { channel = "stable", says = channel, key = ACTIVE, exe = "program", format = "sagebrush-host-release", name = "sagebrush-host-0.1.5-linux-x64" } = {}) {
  const at = (f, t) => b.set(`host/${channel}/${f}`, t), script = "#!/bin/sh\n", m = JSON.stringify({ format, channel: says, files: { "linux-x64": { name, sha256: sha("program"), size: 7 } } });
  at(name, exe); at("install.sh", script); at("install.sh.sig", key.sign(script)); at("install.sh.sha256", `${sha(script)}  install.sh\n`); at("manifest.json", m); at("manifest.sig", key.sign(m));
}
const ours = () => { const b = bucket(); E1.put(b); b.set(chunk, "chunk"); b.set(`wasm/sha256/${sha("module")}.wasm`, "module"); host(b); return b; };
const back = async (from, more = {}) => { const copy = bucket(), into = bucket(); await copyReleases({ from, copy, now: day(0) }); const r = await putOurs({ copy, into, ours: { ...OURS, ...more } }); return { ...r, text: into.text(), left: r.person.map((p) => p[0]), copy }; };

test("what says itself that it is ours is put back: engines, what has its hash in its name, the host's signed release; the rest is left for a person, with its hash, until compared", async () => {
  const from = ours(), all = from.text(), more = { latest: "v1", "install.sh": "echo", "agent/a-1.tgz": "agent", "releases/v1/cli": "cli", "engine/latest.json": "{}", [`engine/${E1.id}/built.json`]: "{}", "host/stable/sagebrush-host-0.1.4-linux-x64": "older" };
  for (const [k, t] of Object.entries(more)) from.set(k, t);
  const r = await back(from); assert.deepEqual(r.text, all); same(r.person.map(String), Object.entries(more).map(([k, t]) => `${k},${sha(t)}`)); assert.deepEqual(r.tell, ["7 files weren't put back: nothing here says that they are ours. A person compares them, or builds them again."]);
  // (compared: with these bytes, not with others, nor under another name)
  const c = await back(from, { compared: [["install.sh", sha("echo")], ["agent/a-1.tgz", sha("another")], ["cli", sha("cli")]] }); assert.deepEqual(c.text, { ...all, "install.sh": "echo" }); assert.equal(c.left.length, 6);
});

test("an engine whose id isn't its manifest's, or of which a file is missing or another: none of it is put back", async () => {
  const dir = `engine/${E1.id}/`, evil = { ...E1.manifest, files: { ...E1.manifest.files, "w.js": { sha256: sha("evil"), size: 4, headers: {} } } }, set = (m) => (b) => b.set(`${dir}manifest.json`, typeof m === "string" ? m : JSON.stringify(m));
  const other = { ...E1.manifest, files: { ...E1.manifest.files, "w.js": { ...E1.manifest.files["w.js"], headers: { "Content-Type": "text/html" } } } }, extra = { ...E1.manifest, files: { ...E1.manifest.files, "w.js": { ...E1.manifest.files["w.js"], more: 1 } } };
  for (const [why, f] of Object.entries({
    "its manifest names another file": (b) => { set(evil)(b); b.set(`${dir}w.js`, "evil"); }, "other headers": set(other), "a field more": set({ ...E1.manifest, more: 1 }), "a file's field more": set(extra), "it says another id": set({ ...E1.manifest, id: "0".repeat(20) }), "another api": set({ ...E1.manifest, api: 4 }), "not JSON": set("{"), "nothing": set("null"),
    "another file": (b) => b.set(`${dir}w.js`, "evil"), "of the same size": (b) => b.set(`${dir}w.js`, "WORKER"), "a file missing": (b) => b.at.delete(`${dir}a.wasm`), "its zone data missing": (b) => b.at.delete(zone),
  })) {
    const from = ours(); f(from); const r = await back(from); assert.ok(!Object.keys(r.text).some((k) => k.startsWith("engine/")), why); assert.match(r.tell.join(), new RegExp(`Engine ${E1.id} isn't put back: (its manifest isn't|1 of its 4 files)`), why); assert.ok(r.text["host/stable/manifest.json"] && r.text[chunk], `${why}: the rest is`);
  }
  // (a whole engine under another's name)
  const from = ours(); for (const [k, v] of [...from.at]) if (k.startsWith(dir)) from.at.set(k.replace(E1.id, "0".repeat(20)), v); const r = await back(from); assert.ok(r.text[`${dir}w.js`] && !Object.keys(r.text).some((k) => k.includes("0".repeat(20))));
});

test("a name that holds another hash than its bytes have: left for a person", async () => {
  const names = [`wasm/sha256/${sha("module")}.wasm`, chunk, zone].map((n, i) => (i === 2 ? n.replace("tzdata/", "tzdata/index-").replace("tzif", "json") : n)), from = ours();
  for (const n of [...names, "wasm/other.wasm", `other/${sha("evil")}.json`, "lib/plain.json", `lib/x.${sha("evil").slice(0, 8)}.json`]) from.set(n, "evil"); from.set(`lib/y-${sha("fine").slice(0, 16)}.json`, "fine");
  const r = await back(from); assert.ok(!Object.values(r.text).includes("evil")); assert.equal(r.left.filter((n) => from.text()[n] === "evil").length, 7); assert.equal(Object.values(r.text).filter((t) => t === "fine").length, 1);
});

test("the host's release: only signed by our key, for its channel, with the programs it names; which keys are ours isn't read from the copy", async () => {
  const release = (r) => Object.keys(r.text).filter((k) => /^host\/.*(manifest|sagebrush-host|page)/.test(k)).length, script = (r) => Object.keys(r.text).filter((k) => /install/.test(k)).length;
  for (const [why, o, scripts] of [["a stranger's key", { key: STRANGER }, 0], ["the recovery key", { key: RECOVERY }, 0], ["another channel's", { says: "dev" }, 3], ["another program", { exe: "PROGRAM" }, 3], ["not a release", { format: "x" }, 3], ["a name that isn't a program's", { name: "page.html" }, 3]]) {
    const from = ours(); host(from, o); const r = await back(from); assert.deepEqual([release(r), script(r)], [0, scripts], why); assert.match(r.tell.join(), /The host's stable release isn't put back/, why);
  }
  const from = ours(), keys = JSON.stringify({ active: [STRANGER.pub] }); host(from, { channel: "dev", key: STRANGER });
  from.set("host/dev/keys.json", keys); from.set("host/dev/keys.sig", STRANGER.sign(keys)); from.set("host/stable/keys.json", keys); from.set("host/stable/keys.sig", RECOVERY.sign(keys)); from.set("host/stable/install.sh.sha256", `${sha("evil")}  install.sh\n`);
  const r = await back(from); assert.ok(!Object.keys(r.text).some((k) => k.startsWith("host/dev/"))); assert.ok(r.text["host/stable/keys.json"] && r.text["host/stable/keys.sig"] && r.left.includes("host/stable/install.sh.sha256")); assert.equal(release(r), 3);
  // (a new key, once whoever puts the files back says so)
  assert.ok((await back(from, { signing: [ACTIVE.pub, STRANGER.pub] })).text["host/dev/manifest.json"]);
});

test("a list that somebody else wrote, newer than ours: nothing of theirs is put back", async () => {
  const { copy } = await back(ours()), add = (name, t) => { copy.set(`releases/${name}/${sha(t)}`, t); return [name, { sha256: sha(t), size: Buffer.byteLength(t), etag: "e", uploaded: day(1)().toISOString(), served: {} }]; }, at = day(1)().toISOString();
  const evil = [`engine/${E1.id}/w.js`, `engine/${E1.id}/manifest.json`, "engine/latest.json", "install.sh", "latest", chunk, `wasm/sha256/${sha("module")}.wasm`, "host/stable/install.sh", "host/stable/manifest.json"].sort().map((n) => add(n, "evil"));
  copy.set(`releases-lists/${at.replace(/[:.]/g, "-")}.json`, JSON.stringify({ kind: "releases", at, count: evil.length, files: evil, end: "releases" }));
  const into = bucket(), r = await putOurs({ copy, into, ours: OURS }); assert.equal(r.at, at); assert.deepEqual([into.text(), r.put, r.person.length], [{}, 0, 9]);
});

test("somebody else's new files on a list, each right in itself: a page or a script with its hash in its name, a whole engine with its own id: for a person", async () => {
  const from = ours(), all = from.text(), evil = engine({ "runner/index.html": "<script>", [`lib/core.src.${sha("evil").slice(0, 16)}.json`]: "evil" }), h = (t) => sha(t).slice(0, 16), lost = "0".repeat(20); evil.put(from);
  const theirs = { [`lib/x.${h("<p>")}.html`]: "<p>", [`lib/x.${sha("<b>")}.html`]: "<b>", [`lib/x.${h("a")}.js`]: "a", [`lib/x.${h("b")}.sh`]: "b", [`lib/x.${h("c")}.svg`]: "c", [`lib/x.json.${h("d")}.htm`]: "d", [`lib/x.${h("e")}.xhtml`]: "e", [`wasm/sha256/${sha("f")}.html`]: "f" };
  for (const [k, t] of Object.entries(theirs)) from.set(k, t);
  const r = await back(from); assert.deepEqual(r.text, all); same(r.left, Object.keys(from.text()).filter((k) => !(k in all))); assert.deepEqual(r.tell.slice(0, 1), [`1 engines aren't put back, as they aren't among the site's releases given: ${evil.id}.`]);
  // (ours isn't put back either unless it's given; one that is given and isn't there is told)
  const none = await back(ours(), { engines: [lost] }); assert.ok(!Object.keys(none.text).some((k) => k.startsWith("engine/"))); assert.deepEqual(none.tell.slice(0, 2), [`Engine ${lost} isn't put back: the copy doesn't have it.`, `1 engines aren't put back, as they aren't among the site's releases given: ${E1.id}.`]);
  // (nor a right name with another's manifest: given or not, the id is worked out)
  const swapped = ours(); swapped.set(`engine/${E1.id}/manifest.json`, JSON.stringify(evil.manifest)); assert.match((await back(swapped)).tell.join(), /its manifest isn't the one/);
});

test("how a file is served comes from its name, or an engine's own manifest, never from the list; one whose name doesn't say it waits for a person to", async () => {
  const from = ours(), page = engine({ "runner/index.html": "<p>", "w.js": "w" }, { "runner/index.html": "text/html; charset=utf-8", "w.js": "text/javascript" }); page.put(from);
  for (const [k, t] of Object.entries({ latest: "v0", "install.sh": "echo", "a/page.html": "<i>", "a/b.html": "<u>", "a/thing": "t", "agent/a-1.tgz": "agent", "host/stable/sagebrush-host-0.1.4-linux-x64": "older" })) from.set(k, t);
  for (const x of from.at.values()) x.httpMetadata = { contentType: "text/html", contentEncoding: "gzip", contentDisposition: "inline" };
  const copy = bucket(), into = bucket(); await copyReleases({ from, copy, now: day(0) }); const c = (n, ...type) => [n, sha(from.text()[n]), ...type];
  const r = await putOurs({ copy, into, ours: { ...OURS, engines: [E1.id, page.id], compared: [c("install.sh"), c("a/page.html"), c("a/thing"), c("a/b.html", "text/html"), c("agent/a-1.tgz"), c("host/stable/sagebrush-host-0.1.4-linux-x64"), c(chunk, "text/html")] } }), how = (n) => into.at.get(n)?.httpMetadata, text = { contentType: "text/plain; charset=utf-8" }, data = { contentType: "application/octet-stream" };
  assert.deepEqual([chunk, zone, `wasm/sha256/${sha("module")}.wasm`, `engine/${E1.id}/manifest.json`, `engine/${E1.id}/w.js`, `engine/${page.id}/runner/index.html`, `engine/${page.id}/w.js`].map(how), [{ contentType: "application/json" }, data, { contentType: "application/wasm", cacheControl: "public, max-age=31536000, immutable" }, { contentType: "application/json" }, { contentType: "text/plain" }, { contentType: "text/html; charset=utf-8" }, { contentType: "text/javascript" }]);
  assert.deepEqual(["manifest.json", "manifest.sig", "install.sh", "install.sh.sig", "install.sh.sha256", "sagebrush-host-0.1.5-linux-x64", "sagebrush-host-0.1.4-linux-x64"].map((n) => how(`host/stable/${n}`)), [{ contentType: "application/json" }, text, text, text, text, data, data]);
  assert.deepEqual([how("install.sh"), how("agent/a-1.tgz"), how("a/b.html")], [{ contentType: "text/plain", cacheControl: "max-age=300" }, data, { contentType: "text/html" }]);
  same(r.person.map((p) => p[0]), ["latest", "a/page.html", "a/thing"]); assert.ok(r.tell.includes("Compared, but not put back, as nobody said how they are served: a/page.html, a/thing."));
});

test("the bucket has other bytes under a name: it isn't overwritten, and no manifest is written that names it, nor one half of what is signed; once those are gone, a second run ends it", async () => {
  const dir = `engine/${E1.id}/`, h = "host/stable/", exe = `${h}sagebrush-host-0.1.5-linux-x64`, src = ours(), k = JSON.stringify({ active: [ACTIVE.pub] }); src.set(`${h}keys.json`, k); src.set(`${h}keys.sig`, RECOVERY.sign(k));
  const copy = bucket(), all = src.text(); await copyReleases({ from: src, copy, now: day(0) });
  for (const [there, held] of [[`${dir}w.js`, [`${dir}manifest.json`]], [zone, [`${dir}manifest.json`]], [`${dir}${chunk}`, [`${dir}manifest.json`]], [`${dir}manifest.json`, []], [exe, [`${h}manifest.json`, `${h}manifest.sig`]],
    [`${h}manifest.sig`, [`${h}manifest.json`]], [`${h}manifest.json`, [`${h}manifest.sig`]], [`${h}install.sh`, [`${h}install.sh.sig`, `${h}install.sh.sha256`]], [`${h}install.sh.sig`, [`${h}install.sh`, `${h}install.sh.sha256`]], [`${h}keys.json`, [`${h}keys.sig`]], [chunk, []]]) for (const was of ["previous", "x".repeat(all[there].length)]) {
    const into = bucket(); into.set(there, was); const { [there]: _, ...rest } = all; for (const n of held) delete rest[n];
    const go = () => putOurs({ copy, into, ours: OURS });
    for (const again of [0, 1]) { const r = await go(); assert.deepEqual(into.text(), { ...rest, [there]: was }, `${there} ${again}`); assert.deepEqual(r.other, [there]); assert.equal(r.tell.filter((t) => t.includes(`aren't in the bucket with the right bytes: ${there}.`)).length, there === chunk ? 0 : 1, there); assert.equal(r.put, again ? 0 : Object.keys(rest).length); }
    into.at.delete(there); const r = await go(); assert.deepEqual(into.text(), all); assert.deepEqual([r.other, r.tell, r.put], [[], [], held.length + 1]);
  }
  // (the same bytes there already, all of them or some: as if it had written them)
  for (const n of [1, 5, 99]) { const into = bucket(), some = Object.entries(all).slice(0, n); for (const [k, t] of some) into.set(k, t); const r = await putOurs({ copy, into, ours: OURS }); assert.deepEqual(into.text(), all); assert.deepEqual([r.other, r.tell, r.put], [[], [], Object.keys(all).length - some.length]); }
});

test("a release that a person compared: its SHA256SUMS only once all it lists is there, then `latest`, and that only for a release with every target", async () => {
  const T = ["x86_64-unknown-linux-gnu.xz", "aarch64-unknown-linux-gnu.xz", "x86_64-apple-darwin.xz", "aarch64-apple-darwin.xz", "x86_64-pc-windows-msvc.zip"].map((t) => `sagebrush-${t}`), v = "releases/v1/", zip = v + T[4], SUMS = `${v}SHA256SUMS`;
  const release = (targets = T, sums = targets) => { const b = bucket(); b.set("latest", "v1\n"); b.set(SUMS, sums.map((t) => `${sha(t)}  ${t}\n`).join("")); for (const t of targets) b.set(v + t, t); b.set("releases/v0/cli", "old"); for (const x of b.at.values()) x.uploaded = new Date(T0); return b; };
  const go = async (b, into = bucket(), but = []) => { const copy = bucket(); await copyReleases({ from: b, copy, now: day(0) }); const r = await putOurs({ copy, into, ours: { ...OURS, compared: everything(copy).filter(([n]) => !but.includes(n)) } }); return { ...r, into, text: into.text() }; };
  const full = release(), done = await go(full); assert.deepEqual(done.text, full.text()); assert.deepEqual(done.into.asked("put").slice(-2), [SUMS, "latest"]);
  // one target not compared yet, or another there, or not listed: neither marker; then both
  const left = await go(full, bucket(), [zip]); assert.ok(!(SUMS in left.text) && !("latest" in left.text)); assert.equal(left.tell.filter((t) => t.includes(`right bytes: ${zip}`)).length, 1); assert.deepEqual((await go(full, left.into)).text, full.text());
  const there = bucket(); there.set(zip, "previous"); const c = await go(full, there); assert.deepEqual(c.other, [zip]); assert.ok(!(SUMS in c.text) && !("latest" in c.text)); there.at.delete(zip); assert.deepEqual((await go(full, there)).text, full.text());
  // (a list that names what isn't published; one with another hash; not a list; the list itself not compared; an old release's file is no part of it)
  const bad = release(); bad.set(SUMS, bad.text()[SUMS].replace(sha(T[0]), sha("evil"))); const none = release(); none.set(SUMS, ""); const odd = release(); odd.set(SUMS, "hello\n" + odd.text()[SUMS]);
  for (const [b, but] of [[release(T.slice(0, 4), T)], [bad], [none], [odd], [full, [SUMS]]]) { const r = await go(b, bucket(), but); assert.ok(!(SUMS in r.text) && !("latest" in r.text)); }
  assert.ok("latest" in (await go(full, bucket(), ["releases/v0/cli"])).text);
  // whole, but without a target: its list goes up, `latest` doesn't
  const four = await go(release(T.slice(0, 4))); assert.ok(SUMS in four.text && !("latest" in four.text)); const lone = release(); lone.at.delete(SUMS); assert.ok(!("latest" in (await go(lone)).text));
});

test("the same for a manifest that a person compared; an engine's own file of such a name is one of its files", async () => {
  const from = bucket(), put = async (into, b = from) => { const copy = bucket(); await copyReleases({ from: b, copy, now: day(0) }); return putBack({ copy, into }); };
  for (const [k, t] of Object.entries({ "x/a": "a", "x/manifest.json": "{}", "x/y/manifest.json": "{ }" })) from.set(k, t);
  for (const [there, held] of [["x/a", ["x/manifest.json"]], ["x/y/manifest.json", []]]) { const into = bucket(); into.set(there, "previous"); const { [there]: _, ...rest } = from.text(); for (const n of held) delete rest[n]; await put(into); assert.deepEqual(into.text(), { ...rest, [there]: "previous" }); }
  const copy = bucket(); await copyReleases({ from, copy, now: day(0) }); const part = bucket(); await putOurs({ copy, into: part, ours: { ...OURS, compared: everything(copy).filter(([n]) => n !== "x/a") } }); assert.deepEqual(part.text(), { "x/y/manifest.json": "{ }" }, "one of its folder not compared yet");
  const e = engine({ "runner/manifest.json": "{}", "w.js": "worker" }), b = bucket(); e.put(b); const more = { engines: [e.id] }; for (const x of b.at.values()) x.uploaded = new Date(T0); const r = await back(b, more); assert.deepEqual(r.text, b.text()); assert.deepEqual(r.tell, []);
});
