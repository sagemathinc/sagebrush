// ci: web-sync.1 order=19
// The second copy, from a night to a site put back, with stand-ins (files.ts, copier.ts, putback.ts).  The people, their keys
// and their recovery codes are made by the site's own code; the outside store is made up, and does what the plan expects of a
// real one: it keeps every version, lets a name be hidden, locks for days, and refuses what a key may not do.  It proves
// nothing about a real provider.  In each row everything of the site's is out of reach once it is put back.
//   node --test web/cloud/records/test-second-copy.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { OURS, SITE, bucketOf, database, decrypt, encrypt, good, load, lock, night, pair, reader, sign, site, store } from "./rig.mjs";
import { openByCode, person } from "./rig-people.mjs";

const { copyNight } = await load("copier.ts"), { putBack } = await load("putback.ts"), { writeStanding } = await load("standing.ts"), { forgetUntil } = await load("read.ts");
const sha = (b) => createHash("sha256").update(b).digest("hex"), md5 = (b) => createHash("md5").update(b).digest("hex"), DAY = 24 * 3600_000, T0 = Date.parse("2026-01-01T03:00:00.000Z");
const [ANN, BEN, CAT] = ["ann", "ben", "cat"].map(sha), [VA, VA2, VB] = ["a", "e", "b"].map((x) => "v".repeat(25) + x);

/** The outside store.  Each door has what its key may do, and no more */
function outside(clock) {
  const all = new Map(), LOCK = 21 * DAY, live = (n) => { const v = all.get(n)?.at(-1); return v && !v.hidden ? v : null; };
  const names = async function* (p) { for (const n of [...all.keys()].sort()) if (n.startsWith(p) && live(n)) yield { name: n, size: live(n).bytes.length }; };
  const no = async () => { throw new Error("access denied"); };
  const o = {
    all, live, fail: () => false, log: [],
    copier: { names, get: no, remove: no, add: async (n, b) => { if (o.fail(n)) throw new Error("the store said no"); (all.get(n) ?? all.set(n, []).get(n)).push({ bytes: Buffer.from(b), at: clock.now }); o.log.push(n); }, hide: async (n) => { live(n).hidden = clock.now; }, keeps: async () => true },
    reader: { names, add: no, hide: no, get: async (n, most) => { const v = live(n); if (v && v.bytes.length > most) throw new Error("too large"); return v ? v.bytes : null; } },
    // (the provider's own rule, where it's switched on: 21 days after hiding, and never one that is still locked)
    rule: () => { for (const [n, vs] of all) all.set(n, vs.filter((v) => !(v.hidden && clock.now - v.hidden >= 21 * DAY && clock.now - v.at >= LOCK))); },
    damage: (n, f = (b) => { b[b.length >> 1] ^= 1; return b; }) => { const v = live(n); assert.ok(v, n); v.bytes = f(Buffer.from(v.bytes)); },
    lose: (n) => { assert.ok(live(n), n); all.delete(n); },
  };
  return o;
}
/** The site, its own bucket of nights, the copy's two buckets, and what is done with them */
async function world(during) {
  const s = site(during), clock = { now: T0 }, st = store(), files = outside(clock), records = outside(clock), w = { s, clock, st, files, records };
  s.share.exec("PRAGMA foreign_keys = OFF"); s.now = () => clock.now;
  const ask = async (qs) => qs.map((q) => { const r = s.share.prepare(q).all(); if (r[0]?.what === "number") r[0].ms = clock.now; return r; });
  w.hour = (more = {}) => { st.now = () => new Date(clock.now); return writeStanding({ ask, hash: async (x) => x, store: st, lock, db: s.db, signingKey: OURS.key, site: SITE, ...more }); };
  w.night = (more = {}) => night(s, st, { files: s.buckets, now: () => new Date(clock.now), wait: async () => {}, ...more });
  w.copy = (more = {}) => copyNight({ buckets: s.buckets, nights: st, files: files.copier, records: records.copier, lock, hash: { md5 }, shut: async () => false, holds: async () => false, mayHide: false, wait: async () => {}, ...more });
  /** a whole night, and the next day's morning */
  w.day = async (more = {}) => { await w.night(more.night); await w.hour(); const r = await w.copy(more.copy); clock.now += DAY; return r; };
  w.back = (more = {}) => restore(w, more);
  return w;
}
/** What is there after a restore, made from the copy, the offline key and the public half alone */
async function restore({ files, records, clock }, more = {}) {
  const dbs = new Map(), at = { cloud: new Map(), share: new Map(), folders: new Map() }, asked = [], marks = [];
  const inRecords = { ...records.reader, names: async (p) => { const l = []; for await (const x of records.reader.names(p)) l.push(x.name); return l; }, uploaded: async (n) => new Date(records.live(n).at) };
  const open = (what) => { const db = what.startsWith("db:") ? database(what.slice(3)) : new DatabaseSync(":memory:"); dbs.set(what, db); return { run: (q, v = []) => void db.prepare(q).run(...v), all: (q) => db.prepare(q).all() }; };
  const said = await putBack({
    ...reader(inRecords), decrypt, files: files.reader, md5, night: null, now: () => new Date(clock.now),
    into: { open: async (what) => open(what), close: async () => {}, file: async (b, k, bytes) => { assert.ok(!at[b].has(k), `written twice: ${k}`); at[b].set(k, Buffer.from(bytes)); } },
    agree: async (q) => { asked.push(...q); return true; }, mark: async (t) => void marks.push(t), ...more,
  });
  return { said, dbs, cloud: at.cloud, shared: at.share, folders: at.folders, asked, marks, open: (p) => openByCode({ db: dbs.get(`acct:${p.account}`), files: at.cloud }, p.account, p.code, [...p.volumes.keys()]) };
}
/** What went in, as it is now */
const copyOf = (p) => Object.fromEntries([...p.volumes].map(([v, x]) => [v, Object.fromEntries(Object.entries(x.files).map(([n, b]) => [n, Buffer.from(b)]))]));
const big = (seed, n = 40_000) => Buffer.concat(Array.from({ length: Math.ceil(n / 32) }, (_, i) => createHash("sha256").update(seed + i).digest()));
/** Two people with volumes, one of whom removed a browser between two saves, and one who only shared something */
async function peopled(during) {
  const w = await world(during), { s } = w, ann = await person(s, ANN), ben = await person(s, BEN);
  await ann.volume(VA); await ann.save(VA, { "a.txt": "first", "plot.png": big("png"), "": "", "ünïcode/π.md": "π" });
  const phone = await ann.browser("phone"); await ann.remove(phone); await ann.volume(VA2); await ann.save(VA, { "after.txt": "after the removal" }); await ann.save(VA2, { "second.ipynb": "{}" });
  await ben.volume(VB); await ben.save(VB, { "ben.txt": big("ben", 9000) });
  await s.account(CAT); s.shared.set(`a/${CAT.slice(0, 32)}/k1`, Buffer.from("what cat shared")); s.shared.set(`s/${CAT.slice(0, 32)}/k2`, big("old sync", 5000));
  s.share.prepare("INSERT INTO collections (id, owner, title, created, updated) VALUES ('c1', ?, 't', 1, 1)").run(CAT);
  s.share.prepare("INSERT INTO holdings VALUES (?, ?, 15, ?, 1)").run(CAT, sha("what cat shared"), `a/${CAT.slice(0, 32)}/k1`);
  return { ...w, ann, ben };
}

test("everything back from the copy alone: each file byte by byte, opened with nothing but the recovery code", async () => {
  const w = await peopled(), was = [copyOf(w.ann), copyOf(w.ben)];
  const c = await w.day(); assert.deepEqual([c.whole, c.without, c.missing, c.tell, c.hidden], [[VA, VB, VA2].sort(), [], [], [], []]);
  // (gone: nothing of the site's can be asked any more)
  for (const m of [w.s.files, w.s.shared, w.s.objects, w.st.at]) m.clear();
  const b = await w.back();
  assert.deepEqual(await b.open(w.ann), was[0]); assert.deepEqual(await b.open(w.ben), was[1]);
  assert.equal(b.shared.get(`a/${CAT.slice(0, 32)}/k1`).toString(), "what cat shared"); assert.deepEqual(b.shared.get(`s/${CAT.slice(0, 32)}/k2`), big("old sync", 5000));
  assert.deepEqual([b.said.damaged, b.said.missing, b.said.volumes, b.marks], [[], [], [VA, VB, VA2].sort(), [T0]]);
  await assert.rejects(b.open({ ...w.ann, code: w.ben.code }), "another person's recovery code");
});
test("the copy has every file of the bucket's under its name, nothing twice, and of what isn't sealed nothing to read", async () => {
  const w = await peopled(); await w.day();
  for (const [k, b] of w.s.files) if (/\/(data\/..|index|snapshots)\/[0-9a-f]{64}$/.test(k)) assert.deepEqual(w.files.live(k)?.bytes, b, k);
  for (const [, vs] of [...w.files.all, ...w.records.all]) { assert.equal(vs.length, 1); assert.ok(!vs[0].bytes.includes("what cat shared")); }
  assert.ok(!w.files.live(`v/${VA}/HEAD`)); assert.match(w.records.log.filter((n) => n.startsWith("night/")).at(-1), /list\.age$/);
  // (a second run brings nothing; the next night brings only what is new)
  assert.equal((await w.copy()).added, 0); await w.ben.save(VB, { "new.txt": "n" }); const c = await w.day(); assert.equal(c.added, 3);
  for (const [n, vs] of w.files.all) assert.equal(vs.length, 1, n);
});
const packs = (w, v) => [...w.s.files.keys()].filter((k) => k.startsWith(`v/${v}/data/`)), why = (c, v) => c.without.find((x) => x.volume === v)?.why;
test("a pack freed while HEAD was read, or before it was copied: that volume has no HEAD that night, and opens as of the night before", async () => {
  // (freed between the two lists of its files: in the first only.  `get` of its HEAD is what lies between them)
  const between = async (w, v, f) => { const get = w.s.buckets.cloud.get; let done = false; w.s.buckets.cloud.get = async (k) => { const r = await get(k); if (k === `v/${v}/HEAD` && !done) { done = true; await f(); } return r; }; return () => { w.s.buckets.cloud.get = get; }; };
  for (const when of ["between the lists", "before the copier"]) {
    const w = await peopled(); await w.day(); const was = copyOf(w.ann);
    await w.ann.save(VA, { "a.txt": "second" }); await w.ann.save(VA, { "a.txt": "third" });
    if (when === "between the lists") { const undo = await between(w, VA, () => w.ann.free(VA)); await w.night(); undo(); } else { await w.night(); assert.ok(w.ann.free(VA).length); }
    await w.hour(); const c = await w.copy(); w.clock.now += DAY;
    assert.match(why(c, VA), /^(data|index|snapshots)\/.* was gone, and \d+ more$/, when); assert.ok(!c.whole.includes(VA)); assert.deepEqual(c.whole, [VB, VA2].sort());
    const b = await w.back(); assert.equal(b.said.night, 2);
    assert.deepEqual(b.said.damaged.map((d) => [d.volume, d.earlier]), [[VA, 1]]); assert.ok(!b.cloud.has(`v/${VA}/HEAD`)); assert.match(b.said.tell.join("\n"), new RegExp(`Volume ${VA} isn't there: night 2 hasn't all its files in the copy. Night 1 has it whole`));
    // (a person chose that night for it: the rest stays as of night 2)
    const e = await w.back({ earlier: { [VA]: 1 } }); assert.deepEqual(e.said.damaged, []); assert.deepEqual(await e.open(w.ann), was);
  }
});
test("files saved after the first list and before HEAD was read: that HEAD's files are all in the copy", async () => {
  const w = await peopled(), list = w.s.buckets.cloud.list; let done = false;
  // (the first list of all is ended when HEADs are read: what is saved at its end is in the second list only)
  w.s.buckets.cloud.list = async (o) => { const r = await list(o); if (!done && o.prefix === "" && !r.truncated) { done = true; await w.ann.save(VA2, { "new.txt": "just now" }); } return r; };
  const c = await w.day(); assert.ok(done); assert.deepEqual(c.without, []); assert.deepEqual(await (await w.back()).open(w.ann), copyOf(w.ann));
});
test("a freed pack that the copy already had costs nothing", async () => {
  const w = await peopled(); await w.day(); const get = w.s.buckets.cloud.get;
  await w.ann.save(VA, { "a.txt": "second" }); w.s.buckets.cloud.get = async (k) => { const r = await get(k); if (k === `v/${VA}/HEAD`) w.ann.free(VA); return r; };
  assert.deepEqual((await w.day()).without, []); assert.deepEqual(await (await w.back()).open(w.ann), copyOf(w.ann));
});
test("a browser removed, a key made and files saved at any point of the night: what is in the copy opens", async () => {
  for (const when of [`own:${ANN}`, `vol:${VA}`, `acct:${ANN}`, `own:${BEN}`, "db:share"]) {
    let w, then = null;
    w = await peopled(async (what) => { if (!then && w?.go && what === when) { then = copyOf(w.ann); await w.ann.remove(await w.ann.browser("tablet")); await w.ann.save(VA, { "a.txt": "with the new key" }); } });
    w.go = true; await w.night(); await w.hour(); const c = await w.copy();
    assert.ok(then, when); assert.deepEqual(c.without, [], when); assert.deepEqual(await (await w.back()).open(w.ann), then, when);
  }
});
test("what the records lack of a volume's keys: no HEAD, and which piece it is; the other people's are all there", async () => {
  const cases = [
    ["DELETE FROM e2e_volume_wraps WHERE vid = '" + VA + "'", "its keys aren't in the records", [VA]],
    ["UPDATE e2e_volume_wraps SET key_gen = 3 WHERE vid = '" + VA + "' AND recipient_id = '1'", "the records don't say which came before its key 3", [VA]],
    ["UPDATE e2e_volume_wraps SET recipient_id = '7' WHERE vid = '" + VA + "' AND recipient_id = '1'", "its key is sealed for epoch 7, which its account hasn't begun", [VA]],
    ["DELETE FROM e2e_keyrings WHERE epoch = 1", "its account's keyring 1 isn't in the records", [VA, VA2]],
    ["UPDATE e2e_keyrings SET prev_ring = 'x' WHERE epoch = 1", "its account's keyring 1 doesn't follow the one before", [VA, VA2]],
    ["DELETE FROM e2e_chain WHERE seq = 1", "its account's key chain lacks entry 1", [VA, VA2]],
    ["DELETE FROM e2e_chain WHERE seq = 0", "its account's key chain lacks entry 0", [VA, VA2]],
    ["UPDATE e2e_chain SET head = 'x' WHERE seq = 2", "its account's key chain doesn't end where it says", [VA, VA2]],
    ["UPDATE e2e_head SET base = 1", "its account's key chain begins with a reset, and that one's checkpoint isn't in the records", [VA, VA2]],
    ["DELETE FROM e2e_head", "its account's key chain isn't in the records", [VA, VA2]],
    ["DELETE FROM e2e_wrappers WHERE kind = 'recovery'", "its account's recovery code has no key in the records", [VA, VA2]],
    ["UPDATE e2e_volume_wraps SET recipient_kind = 'x' WHERE vid = '" + VA + "'", "a row of its account's keys is damaged", [VA, VA2]],
  ];
  for (const [sql, says, of] of cases) {
    const w = await peopled(); await w.day(); const was = copyOf(w.ann); w.s.objects.get(`acct:${ANN}`).exec(sql);
    const c = await w.day(); for (const v of of) assert.equal(why(c, v), says, sql); assert.equal(c.without.length, of.length, sql); assert.ok(c.whole.includes(VB)); assert.deepEqual(c.tell, []);
    // (the second night running it is said aloud)
    assert.equal((await w.day()).tell.filter((t) => /no good copy for two nights/.test(t)).length, of.length, sql);
    const b = await w.back(); assert.deepEqual(b.said.damaged.map((d) => d.volume), of.slice().sort()); assert.deepEqual(await b.open(w.ben), copyOf(w.ben));
    // (the night before still opens, whole)
    assert.deepEqual(await (await w.back({ night: 1 })).open(w.ann), was);
  }
});
test("a volume whose key waits to be sealed again: copied, and counted as one that a new browser can't open yet", async () => {
  const w = await peopled(); await w.ann.remove(await w.ann.browser("tablet"), false);
  const c = await w.day(); assert.deepEqual([c.late, c.without], [2, []]); await assert.rejects((await w.back()).open(w.ann), /isn't sealed for the current epoch|sealed for epoch/);
});
test("damaged or missing in the copy: said by name, that volume left out, and the night offered that has it whole", async () => {
  const w = await peopled(); await w.day(); await w.ann.save(VA, { "late.txt": "x" }); const before = new Set(w.files.all.keys()); await w.day();
  const fresh = [...w.files.all.keys()].filter((n) => !before.has(n) && n.startsWith(`v/${VA}/`)), keep = (n) => { const v = w.files.all.get(n), was = v.map((x) => ({ ...x, bytes: Buffer.from(x.bytes) })); return () => w.files.all.set(n, was); };
  assert.equal(fresh.length, 3);
  for (const n of fresh) for (const [f, says] of [[() => w.files.lose(n), /is missing in the copy/], [() => w.files.damage(n), /isn't what its name says/], [() => w.files.damage(n, (b) => b.subarray(1)), /has another size/]]) {
    const undo = keep(n); f(); const b = await w.back(); undo();
    assert.deepEqual(b.said.damaged.map((d) => [d.volume, d.earlier]), [[VA, 1]], n); assert.match(b.said.damaged[0].why, says); assert.ok(b.said.damaged[0].why.includes(n.slice(`v/${VA}/`.length)));
    assert.ok(!b.cloud.has(`v/${VA}/HEAD`)); assert.ok(b.said.tell.some((t) => t.includes(VA))); assert.deepEqual(await b.open(w.ben), copyOf(w.ben));
  }
  // (one that every night needs: no night is offered)
  const old = [...before].find((n) => n.startsWith(`v/${VA}/config/`)), undo = keep(old); w.files.damage(old); const b = await w.back(); undo(); assert.deepEqual(b.said.damaged.map((d) => [d.why, d.earlier]), [["config was changed", null]]);
  // (a shared file)
  const one = [...before].find((n) => n.startsWith("a/")); w.files.damage(one); const c = await w.back(); assert.equal(c.said.missing.length, 1); assert.match(c.said.tell.join(), /1 single file isn't there: a\//); assert.deepEqual(await c.open(w.ann), copyOf(w.ann));
});
test("a damaged or missing part of the records, or of what they say of the files: the restore stops, and says which", async () => {
  const w = await peopled(); await w.day(); const names = [...w.records.all.keys()].filter((n) => n.startsWith("night/")); assert.ok(names.length >= 4);
  for (const n of names) for (const f of [(n) => w.records.damage(n), (n) => w.records.damage(n, (b) => b.subarray(0, -1)), (n) => w.records.lose(n)]) {
    const was = w.records.all.get(n).map((x) => ({ ...x, bytes: Buffer.from(x.bytes) })); f(n);
    await assert.rejects(w.back(), (e) => (n.endsWith("list.age") ? /list\.age|no finished night/ : new RegExp(n)).test(e.message), n); w.records.all.set(n, was);
  }
  await w.back();
});
test("what one night says of the files put beside another's records: refused", async () => {
  const w = await peopled(); await w.day(); await w.ann.save(VA, { "a.txt": "second" }); await w.day();
  const [one, two] = [1, 2].map((n) => `night/${String(n).padStart(12, "0")}/files-000001`); w.records.all.set(two, w.records.all.get(one)); await assert.rejects(w.back(), /files-000001 is another one than its list names/);
});
test("cut off after any number of files: the next run ends it, nothing is stored twice, and until then the night isn't there", async () => {
  const whole = await peopled(); await whole.day(); const n = whole.files.log.length + whole.records.log.length;
  for (let i = 0; i < n; i += 3) {
    const w = await peopled(); let left = i; const cut = () => left-- <= 0; w.files.fail = cut; w.records.fail = cut;
    // (as a machine that is switched off: nothing gets through any more)
    await w.night(); await w.hour(); await assert.rejects(w.copy(), /couldn't be stored in the copy/, `after ${i}`);
    if (!w.records.live("night/000000000001/list.age")) await assert.rejects(w.back(), /no finished night/);
    w.files.fail = w.records.fail = () => false; assert.deepEqual((await w.copy()).without, []); assert.deepEqual(await (await w.back()).open(w.ann), copyOf(w.ann));
    for (const [k, vs] of [...w.files.all, ...w.records.all]) assert.equal(vs.length, 1, k);
  }
});
/** The record of an account's closing, as the site keeps it (share/server.ts, purges): `finished`, in ms, once its last file is gone */
const closing = (w, a, status, finished = null, kind = "admin") => w.s.share.prepare("INSERT OR REPLACE INTO purges (request_id, account_hash, kind, status, created, finished) VALUES (?, ?, ?, ?, 1, ?)").run(`${a}${kind}`, a, kind, status, finished === null ? null : Math.floor(finished / 1000));
const drop = (w, v) => { for (const k of [...w.s.files.keys()]) if (k.startsWith(`v/${v}/`)) w.s.files.delete(k); };
const left = (w, v) => [...w.files.all.keys()].filter((n) => /^(v|heads)\//.test(n) && n.includes(v) && w.files.live(n)).length;
test("a file missing from a volume that is there is never hidden, however long: a person is told each night, and the store's rule takes nothing", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }; await w.files.copier.add("try/versions", Buffer.from("one")); await w.day(hide); await w.day(hide); await w.ann.save(VA, { "a.txt": "second" }); const gone = w.ann.free(VA).sort(); assert.ok(gone.length >= 3);
  const r = []; for (let i = 0; i < 10; i++) r.push(await w.day(hide)); assert.deepEqual(r.flatMap((x) => [...x.hidden, ...x.held]), []); assert.deepEqual(r[0].tell, []);
  for (const x of r.slice(1)) assert.deepEqual(x.tell, [`${gone.length} files of volumes that are there aren't in the site's bucket any more, though nothing removes them: their copies stay: ${gone.slice(0, 5).join(", ")}${gone.length > 5 ? ", …" : ""}.`]);
  assert.ok(gone.every((n) => w.files.live(n))); w.clock.now += 40 * DAY; const n = [...w.files.all.values()].flat().length; w.files.rule(); assert.equal([...w.files.all.values()].flat().length, n);
  assert.deepEqual(await (await w.back()).open(w.ann), copyOf(w.ann));
  // (one that was written anew isn't missing: its older content stays beside it)
  const x = await peopled(), config = `v/${VA}/config`; for (let i = 0; i < 2; i++) await x.day(hide); assert.ok(x.s.files.has(config)); x.s.files.set(config, Buffer.from("another")); for (let i = 0; i < 4; i++) { const c = await x.day(hide); assert.deepEqual([c.hidden, c.tell], [[], []]); } assert.equal([...x.files.all.keys()].filter((k) => k.startsWith(config) && x.files.live(k)).length, 2);
});
test("what is hidden goes only with a person's word, after two finished nights one after the other, and only where the store keeps it; the clock doesn't matter", async () => {
  const hide = { copy: { mayHide: true } };
  for (const jump of [0, 40 * DAY, -40 * DAY]) {
    const w = await peopled(); await w.day(hide); await w.day(hide); const n = left(w, VA2); await w.s.remove(ANN, VA2); drop(w, VA2); assert.deepEqual((await w.day(hide)).hidden, []);
    // (a night begun and never finished: its number is missing)
    await assert.rejects(w.night({ signingKey: "AAAA" })); w.clock.now += DAY + jump; assert.deepEqual((await w.day(hide)).hidden, [], `the clock moved by ${jump / DAY} days`); assert.equal(left(w, VA2), n);
    assert.deepEqual((await w.day()).hidden, [], "no word");
    for (const keeps of [async () => false, async () => { throw new Error("503"); }]) { const yes = w.files.copier.keeps; w.files.copier.keeps = keeps; const c = await w.copy(hide.copy); w.files.copier.keeps = yes; assert.deepEqual(c.hidden, []); assert.match(c.tell.join(), /It can't be seen that the copy's store keeps what is hidden/); }
    const c = await w.copy(hide.copy); assert.equal(c.hidden.length, n); assert.equal(left(w, VA2), 0); assert.deepEqual(await (await w.back()).open({ ...w.ann, volumes: new Map([[VA, w.ann.volumes.get(VA)]]) }), { [VA]: copyOf(w.ann)[VA] });
  }
});
test("a whole volume gone: hidden when the records say it was deleted, or its account closed; else it stays, and a person is told", async () => {
  const hide = { copy: { mayHide: true } };
  const three = async (w) => { const r = []; for (let i = 0; i < 3; i++) r.push(await w.day(hide)); return r; };
  { const w = await peopled(); await three(w); const n = left(w, VB); drop(w, VB); const r = await three(w); assert.equal(left(w, VB), n); assert.deepEqual(r.map((x) => x.tell), [[], [`1 volume isn't in the site's bucket any more, and the records don't say that it was deleted: its copy stays: ${VB}.`], []]); assert.deepEqual(r.flatMap((x) => x.hidden), []); }
  { const w = await peopled(); await three(w); await w.s.remove(ANN, VA2); drop(w, VA2); const r = await three(w); assert.equal(left(w, VA2), 0); assert.deepEqual(r[2].tell, []); assert.ok(left(w, VA)); assert.deepEqual((await (await w.back()).said).damaged, []); }
  { const w = await peopled(); await three(w); drop(w, VB); w.s.close(BEN); w.s.share.prepare("INSERT INTO tombstones VALUES (?, 1)").run(BEN); closing(w, BEN, "done", w.clock.now - 60_000); await three(w); assert.equal(left(w, VB), 0); assert.ok(left(w, VA)); }
});
test("a bucket emptied by somebody: nothing is hidden, and a person is told", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }; for (let i = 0; i < 300; i++) w.s.shared.set(`a/x/${i}`, Buffer.from(`f${i}`)); for (let i = 0; i < 3; i++) await w.day(hide); const n = inCopy(w, "a/").length + inCopy(w, "s/").length;
  // (single files: when they are missing for the first time, and every seventh night)
  w.s.shared.clear(); const r = []; for (let i = 0; i < 10; i++) r.push(await w.day(hide)); assert.deepEqual(r.flatMap((x) => [...x.hidden, ...x.held]), []); assert.equal(inCopy(w, "a/").length + inCopy(w, "s/").length, n);
  const says = `${n} single files of the copy aren't in the site's bucket any more, and no record says that they were removed: their copies stay.`; assert.deepEqual(r.map((x) => x.tell), [[], [says], [], [], [], [], [], [], [says], []]);
  // (and all of My files: nothing goes either)
  w.s.files.clear(); for (let i = 0; i < 4; i++) { const c = await w.day(hide); assert.deepEqual([c.hidden, c.held], [[], []]); } assert.ok(left(w, VA) && left(w, VA2) && left(w, VB));
});
test("one file that can't be read or stored: asked again; then it costs its volume that night's HEAD, or itself, and all the rest is copied, the records too", async () => {
  const breaks = (w, b, re, times) => { const get = w.s.buckets[b].get; let n = 0; w.s.buckets[b].get = async (k) => { if (re.test(k) && n++ < times) throw new Error("503"); return get(k); }; };
  const pack = new RegExp(`^v/${VA}/data/`), sealed = (w) => assert.ok(w.records.live("night/000000000001/list.age"));
  for (const [b, re] of [["cloud", pack], ["share", /./], ["cloud", /HEAD$/]]) { const w = await peopled(); breaks(w, b, re, 2); const c = await w.day(); assert.deepEqual([c.without, c.missing, c.tell], [[], [], []], String(re)); assert.deepEqual(await (await w.back()).open(w.ann), copyOf(w.ann)); }
  { const w = await peopled(); breaks(w, "cloud", pack, 1e9); const c = await w.day(); assert.match(why(c, VA), /^data\/.* couldn't be read from the site, and \d+ more$/); assert.deepEqual(c.whole, [VB, VA2].sort()); sealed(w); assert.deepEqual(await (await w.back()).open(w.ben), copyOf(w.ben)); }
  { const w = await peopled(); breaks(w, "share", /^a\//, 1e9); const c = await w.day(); assert.match(c.missing.join(), /^a\/[^,]* couldn't be read from the site$/); assert.equal(c.whole.length, 3); sealed(w); }
  // (its HEAD, as the night is written)
  { const w = await peopled(); breaks(w, "cloud", new RegExp(`${VA}/HEAD`), 1e9); const c = await w.day(); assert.equal(why(c, VA), "its HEAD couldn't be read from the site"); assert.deepEqual(c.whole, [VB, VA2].sort()); }
  { const w = await peopled(); w.s.files.set(`v/${VA}/HEAD`, Buffer.alloc((16 << 20) + 1)); const c = await w.day(); assert.equal(why(c, VA), "its HEAD is larger than it may be"); assert.deepEqual(c.whole, [VB, VA2].sort()); }
  // (the copy refuses it)
  for (const [f, says] of [[(n) => n.startsWith(`v/${VA}/data/`), /couldn't be stored in the copy/], [(n) => n.startsWith(`heads/${VA}/`), /^its HEAD couldn't be stored in the copy$/]]) { const w = await peopled(); w.files.fail = f; const c = await w.day(); assert.match(why(c, VA), says); assert.deepEqual(c.whole, [VB, VA2].sort()); sealed(w); }
});
test("an answer that was lost: what is in the copy isn't stored twice; a list that fails once is asked again", async () => {
  const w = await peopled(); for (const o of [w.files, w.records]) { const add = o.copier.add; o.copier.add = async (n, b) => { await add(n, b); throw new Error("the answer was lost"); }; }
  for (const o of [w.s.buckets.cloud, w.s.buckets.share]) { const list = o.list; let n = 0; o.list = async (q) => { if (!(n++ % 2)) throw new Error("503"); return list(q); }; }
  assert.deepEqual((await w.day()).without, []); for (const [k, vs] of [...w.files.all, ...w.records.all]) assert.equal(vs.length, 1, k);
});
test("when many files fail it's the store: the copying of files stops, the run fails, and the records are in the copy all the same", async () => {
  const w = await peopled(); for (let i = 0; i < 60; i++) w.s.shared.set(`a/x/${i}`, Buffer.from(`f${i}`)); let n = 0; w.s.buckets.share.get = async () => { n++; throw new Error("503"); };
  await w.night(); await w.hour(); await assert.rejects(w.copy(), /the records of night 1 are in the copy, but not all its files: the files: 21 of \d+ couldn't be read/); assert.ok(n < 40 * 3, String(n)); assert.ok(w.records.live("night/000000000001/list.age")); assert.ok(w.records.live("standing/000000000001.age"));
  const x = await peopled(); await x.night(); x.st.at.delete("night/000000000001/keys"); await assert.rejects(x.copy(), /says nothing of the files/); assert.ok(x.records.live("night/000000000001/list.age"));
});
test("more than a night may hide: none is, also of what the records say was deleted; a person's yes is for just that list", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }; for (let i = 0; i < 300; i++) w.s.files.set(`v/${VB}/data/${sha(`p${i}`).slice(0, 2)}/${sha(`p${i}`)}`, Buffer.from(`p${i}`)); for (let i = 0; i < 3; i++) await w.day(hide);
  const n = [...w.files.all.keys()].filter((k) => k.includes(VB)).length; await w.s.remove(BEN, VB); for (const k of [...w.s.files.keys()]) if (k.startsWith(`v/${VB}/`)) w.s.files.delete(k); await w.day(hide); const c = await w.day(hide);
  assert.deepEqual([c.hidden, c.held[0].names.length], [[], n]); assert.ok(c.tell.some((t) => t.includes(`the yes for just these, tonight, is ${c.held[0].yes}`)));
  assert.deepEqual((await w.copy({ mayHide: true, yes: [sha("another list")] })).hidden, []); assert.deepEqual((await w.copy({ yes: [c.held[0].yes] })).hidden, [], "no word that a restore worked");
  const d = await w.copy({ mayHide: true, yes: [c.held[0].yes] }); assert.deepEqual([d.hidden, d.held], [c.held[0].names, []]); const marks = () => [...w.files.all.keys()].filter((k) => k.startsWith("deleted/") && w.files.live(k)), m = marks(); assert.ok(m.length && m.every((k) => k.startsWith(`deleted/${VB}/`)));
  // (what was written down of it goes once the records no longer say it)
  assert.deepEqual((await w.day(hide)).hidden, []); w.s.objects.get(`acct:${BEN}`).exec("DELETE FROM e2e_volumes_gone"); w.s.objects.get(`vol:${VB}`).exec("DELETE FROM meta"); assert.deepEqual((await w.day(hide)).hidden, m); assert.ok(![...w.files.all.keys()].some((k) => k.includes(VB) && w.files.live(k)));
});
test("folders deleted on two days, a night that failed, or no word to hide yet: what the records once said is remembered", async () => {
  const gone = async (w, a, v) => { await w.s.remove(a, v); for (const k of [...w.s.files.keys()]) if (k.startsWith(`v/${v}/`)) w.s.files.delete(k); w.s.objects.get(`own:${a}`).prepare("DELETE FROM volumes WHERE vid = ?").run(v); }, left = (w, v) => [...w.files.all.keys()].filter((n) => /^(v|heads)\//.test(n) && n.includes(v) && w.files.live(n));
  // (the site's own sweep, weeks later, at the account's next deletion)
  const sweep = (w) => w.s.objects.get(`acct:${ANN}`).prepare("UPDATE e2e_volumes_gone SET at = at - 36 * 86400000").run();
  for (const how of ["two days", "a night failed", "the copier stood still", "no word yet"]) {
    const w = await peopled(), hide = { copy: { mayHide: true } }, first = how === "no word yet" ? {} : hide; for (let i = 0; i < 3; i++) await w.day(hide);
    await gone(w, ANN, VA2); if (how === "the copier stood still") { for (let i = 0; i < 3; i++) { await w.night(); if (i === 0) { sweep(w); await gone(w, ANN, VA); } } } else { await w.day(first); sweep(w); await gone(w, ANN, VA); }
    if (how === "a night failed") await assert.rejects(w.night({ signingKey: "AAAA" })); if (how === "no word yet") for (let i = 0; i < 3; i++) await w.day();
    const r = []; for (let i = 0; i < 4; i++) r.push(await w.day(hide)); assert.deepEqual([left(w, VA2), left(w, VA)], [[], []], how); assert.ok(r.every((x) => !x.tell.some((t) => /don't say/.test(t))), how); assert.ok(left(w, VB).length);
  }
  // (what was deleted by the records and is still in the bucket stays)
  const w = await peopled(), hide = { copy: { mayHide: true } }; for (let i = 0; i < 3; i++) await w.day(hide); const files = new Map(w.s.files); await w.s.remove(ANN, VA2); for (const [k, b] of files) w.s.files.set(k, b); const was = left(w, VA2); for (let i = 0; i < 3; i++) await w.day(hide); assert.deepEqual(left(w, VA2).filter((n) => was.includes(n)), was);
});
test("the site itself forgets a deletion only once a finished night has read it: so none is lost while nights fail", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }, said = () => w.s.objects.get(`acct:${ANN}`).prepare("SELECT vid FROM e2e_volumes_gone ORDER BY vid").all().map((r) => r.vid), left = (v) => [...w.files.all.keys()].filter((n) => /^(v|heads)\//.test(n) && n.includes(v) && w.files.live(n));
  const V3 = "v".repeat(25) + "f"; await w.ann.volume(V3); await w.ann.save(V3, { "x.txt": "x" }); const VX = "v".repeat(25) + "g"; await w.ann.volume(VX); await w.ann.volume("v".repeat(25) + "h");
  const gone = async (v) => { await w.s.remove(ANN, v); w.s.objects.get(`own:${ANN}`).prepare("DELETE FROM volumes WHERE vid = ?").run(v); }, bad = async () => { await assert.rejects(w.night({ signingKey: "AAAA" })); w.clock.now += DAY; };
  for (let i = 0; i < 3; i++) await w.day(hide); await gone(VA2); for (let i = 0; i < 3; i++) await bad(); await gone(V3); assert.deepEqual(said(), [VA2, V3].sort());
  // (a night that finished has read both; the next deletion, more than 35 days later, sweeps them)
  const r = []; for (let i = 0; i < 4; i++) r.push(await w.day(hide)); assert.deepEqual([left(VA2), left(V3)], [[], []]); assert.ok(r.every((x) => !x.tell.some((t) => /don't say/.test(t)))); await gone(VX); assert.deepEqual(said(), [VA2, V3, VX].sort()); w.clock.now += 36 * DAY; await gone("v".repeat(25) + "h"); // (the third was deleted after the last night that finished)
  assert.deepEqual(said(), [VX, "v".repeat(25) + "h"]);
});
test("until when a deletion may be forgotten: where nights are written, never after the newest finished one began; if that can't be asked, not at all", async () => {
  const w = await peopled(), ask = () => forgetUntil(w.s.db, 10 * DAY, DAY), set = (v) => w.s.share.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('records_night_read', ?)").run(v);
  assert.equal(await ask(), 9 * DAY); assert.equal(await forgetUntil(undefined, 10 * DAY, DAY), 9 * DAY); await assert.rejects(w.night({ signingKey: "AAAA" })); assert.equal(await ask(), 0); await w.night({ files: null }); assert.equal(await ask(), 0, "a night that says nothing of the files");
  await w.night(); assert.equal(await forgetUntil(w.s.db, T0 + 10 * DAY, DAY), T0); set(String(9.5 * DAY)); assert.equal(await ask(), 9 * DAY); for (const v of ["", "x", "1e9", "-1"]) { set(v); assert.equal(await ask(), 0, v); }
  assert.equal(await forgetUntil({ prepare: () => ({ first: async () => { throw new Error("down"); } }) }, 10 * DAY, DAY), 0);
  // (the night counts although this couldn't be written)
  const db = { prepare: (q) => { if (/records_night_read/.test(q)) throw new Error("down"); return w.s.db.prepare(q); } }; assert.ok((await w.night({ db })).number > 0);
});
test("a folder deleted, and the site put back from before that: it lives again; when its files vanish later, its copy stays and a person is told", async () => {
  // (with the word to hide, what was written down goes; without it, a later HEAD says that it is no longer so)
  for (const word of [true, false]) {
    const w = await peopled(), hide = { copy: { mayHide: true } }, then = word ? hide : {}; for (let i = 0; i < 3; i++) await w.day(hide);
    const files = new Map(w.s.files), own = w.s.objects.get(`own:${ANN}`), acct = w.s.objects.get(`acct:${ANN}`), rows = (db, t) => db.prepare(`SELECT * FROM ${t}`).all(), was = [[own, "volumes"], [acct, "e2e_volume_wraps"]].map(([db, t]) => [db, t, rows(db, t)]), vol = rows(w.s.objects.get(`vol:${VA2}`), "meta");
    await w.s.remove(ANN, VA2); await w.day(then); const at = () => [...w.files.all.keys()].filter((n) => w.files.live(n)).map((n) => /^(deleted\/[^/]+\/\d+-|back\/[^/]+\/)(\d+)$/.exec(n)).filter(Boolean), marks = () => { const no = at().filter((m) => m[1].startsWith("back")).map((m) => m[2]); return at().filter((m) => m[1].startsWith("deleted") && !no.includes(m[2])).length; }; assert.ok(marks());
    for (const [db, t, all] of [...was, [w.s.objects.get(`vol:${VA2}`), "meta", vol]]) { db.exec(`DELETE FROM ${t}`); for (const x of all) db.prepare(`INSERT INTO ${t} (${Object.keys(x)}) VALUES (${Object.keys(x).map(() => "?")})`).run(...Object.values(x)); }
    acct.exec("DELETE FROM e2e_volumes_gone"); for (const [k, b] of files) w.s.files.set(k, b);
    for (let i = 0; i < 3; i++) assert.ok((await w.day(then)).whole.includes(VA2)); assert.equal(marks(), 0); for (const [n, vs] of w.files.all) assert.equal(vs.length, 1, n);
    for (const k of [...w.s.files.keys()]) if (k.startsWith(`v/${VA2}/`)) w.s.files.delete(k);
    const n = [...w.files.all.keys()].filter((k) => k.startsWith(`v/${VA2}/`) && w.files.live(k)).length; let c; const heard = []; let told; for (let i = 0; i < 10; i++) { c = await w.day(hide); heard.push(c.tell.length); if (c.tell.length) told = c.tell; }
    // (said when it is new, and every seventh night)
    assert.deepEqual(heard, [0, 1, 0, 0, 0, 0, 0, 0, 1, 0]);
    assert.equal([...w.files.all.keys()].filter((k) => k.startsWith(`v/${VA2}/`) && w.files.live(k)).length, n, String(word)); assert.match(told.join(), new RegExp(`^1 volume isn't in the site's bucket any more, and the records don't say that it was deleted: its copy stays: ${VA2}\\.$`));
  }
});
/** Volumes of ANN's that are only files in the bucket: `say` writes a deletion of one into her records, at a time */
const plain = (w) => {
  const db = w.s.objects.get(`acct:${ANN}`); db.exec("CREATE TABLE IF NOT EXISTS e2e_volumes_gone (vid TEXT PRIMARY KEY, at INTEGER NOT NULL)");
  return {
    id: (i) => "w".repeat(24) + "abcdefghijklmnopqrstuvwxyz"[i] + "a", put: (v, n = 1) => { for (let i = 0; i < n; i++) { const b = Buffer.from(v + i), h = sha(b); w.s.files.set(`v/${v}/data/${h.slice(0, 2)}/${h}`, b); } },
    drop: (v) => { for (const k of [...w.s.files.keys()]) if (k.startsWith(`v/${v}/`)) w.s.files.delete(k); }, say: (v, at) => db.prepare("INSERT OR REPLACE INTO e2e_volumes_gone (vid, at) VALUES (?, ?)").run(v, at), left: (v) => [...w.files.all.keys()].filter((n) => n.startsWith(`v/${v}/`) && w.files.live(n)).length,
  };
};
test("a word is for one deletion: files that come back make it void, though the records go on saying it; lost later, the copy keeps them; a new deletion counts", async () => {
  const hide = { copy: { mayHide: true } }, days = async (w, n) => { const r = []; for (let i = 0; i < n; i++) r.push(await w.day(hide)); return r; };
  // (`when`: the copier saw it gone, or hadn't come by; or all of it was hidden and had left the copy)
  for (const when of ["seen", "not seen", "hidden"]) {
    const w = await peopled(), p = plain(w), v = p.id(0); p.put(v); await days(w, 3); p.drop(v); p.say(v, 1000);
    if (when === "not seen") { await w.night(); w.clock.now += DAY; } else await days(w, when === "seen" ? 1 : 3);
    assert.equal(p.left(v), when === "hidden" ? 0 : 1, when); p.put(v); const r = await days(w, 2); p.drop(v); r.push(...(await days(w, 9))); assert.equal(p.left(v), 1, when);
    // (that it has no HEAD is said as of any other)
    assert.match(r[1].tell.join(), new RegExp(`${v} has no good copy`), when); assert.equal(r.filter((x) => x.tell.some((t) => t.includes(`the records don't say that it was deleted: its copy stays: ${v}.`))).length, 2, when);
    p.say(v, 2000); await days(w, 3); assert.equal(p.left(v), 0, when);
  }
  // (whole again, before the word was ever read here)
  const w = await peopled(), p = plain(w); await days(w, 3); p.say(VA2, 1000); assert.ok((await w.day(hide)).whole.includes(VA2)); const n = p.left(VA2); p.drop(VA2); await days(w, 4); assert.equal(p.left(VA2), n);
  // (there again in the very night that first says it: the one before failed, or had seen it gone; or the word is of a deletion or an account's closing that should long be over)
  for (const how of ["the end of it", "seen gone", "begun", "closed", "finished", "just ended"]) {
    const w = await peopled(), p = plain(w), v = how === "closed" || how === "finished" || how === "just ended" ? VB : how === "begun" ? VA2 : p.id(0); if (v === p.id(0)) p.put(v); await days(w, 3); const n = p.left(v), kept = new Map([...w.s.files].filter(([k]) => k.startsWith(`v/${v}/`))); p.drop(v);
    if (how === "seen gone") await days(w, 1); else { await assert.rejects(w.night({ signingKey: "AAAA" })); w.clock.now += 3 * DAY; }
    const at = w.clock.now - (how === "just ended" ? DAY / 24 : 2.5 * DAY); if (how === "the end of it") p.say(v, w.clock.now - 1000); if (how === "seen gone") p.say(v, w.clock.now + 1000);
    if (how === "begun") { await w.s.removing(ANN, VA2); w.s.objects.get(`vol:${VA2}`).prepare("UPDATE meta SET v = ? WHERE k = 'deleting'").run(String(Math.floor(at))); w.s.objects.get(`acct:${ANN}`).prepare("DELETE FROM e2e_volume_wraps WHERE vid = ?").run(VA2); }
    if (how === "finished" || how === "just ended") { w.s.close(BEN); closing(w, BEN, "done", at); } if (how === "closed" || how === "finished" || how === "just ended") { w.s.share.prepare("INSERT INTO tombstones VALUES (?, ?)").run(BEN, Math.floor(at / 1000)); }
    for (const [k, b] of kept) w.s.files.set(k, b); await days(w, 1); p.drop(v); await days(w, 4); assert.equal(p.left(v), n, how);
  }
  // (still being removed when the first night says so: the end of it is a word of its own)
  const x = await peopled(), q = plain(x), v = q.id(1); q.put(v); await days(x, 3); q.say(v, 1000); await days(x, 2); q.drop(v); q.say(v, 1500); await days(x, 3); assert.equal(q.left(v), 0);
  // (that night's copy made twice: files that were there in the very night are none that came back; and one word is written down once)
  const y = await peopled(), o = plain(y), u = o.id(2); o.put(u); await days(y, 3); o.say(u, y.clock.now + 1000); await y.night(); await y.hour(); await y.copy(hide.copy); await y.copy(hide.copy); y.clock.now += DAY; o.drop(u); await days(y, 4); assert.equal(o.left(u), 0);
  assert.equal([...y.files.all.keys()].filter((n) => n.startsWith(`deleted/${u}/`)).length, 1);
});
test("what the nights say of deletions couldn't be read or written down: nothing is hidden, and the next night looks at all of it again", async () => {
  const hide = { copy: { mayHide: true } };
  // (files that came back in a night the copier missed, and were lost again before it came)
  for (const how of ["the mark isn't stored", "a night isn't read", "a night says nothing"]) {
    const w = await peopled(), p = plain(w), v = p.id(0), days = async (n) => { const r = []; for (let i = 0; i < n; i++) r.push(await w.day(hide)); return r; }; p.put(v); await days(3); p.drop(v); p.say(v, 1000); await days(1); p.put(v); await w.night(); w.clock.now += DAY; p.drop(v);
    const five = "night/000000000005/", get = w.st.get, was = w.st.at.get(`${five}keys`); if (how === "the mark isn't stored") w.files.fail = (n) => n.startsWith("back/"); if (how === "a night isn't read") w.st.get = async (n, m) => { if (n.startsWith(`${five}files`)) throw new Error("503"); return get(n, m); }; if (how === "a night says nothing") w.st.at.delete(`${five}keys`);
    const [c] = await days(1); assert.deepEqual(c.hidden, [], how); assert.match(c.tell.join(), /couldn't all be read and written down \(.+\): nothing is hidden tonight/, how); assert.ok(!w.files.live("done/000000000006"), how);
    w.files.fail = () => false; w.st.get = get; w.st.at.set(`${five}keys`, was); await days(4); assert.equal(p.left(v), 1, how);
  }
  // (the same night's number three times, with other volumes each time)
  { const w = await peopled(), p = plain(w), v = Array.from({ length: 12 }, (_, i) => p.id(i)), some = (i) => v.slice(i * 4, i * 4 + 4); for (const x of v) p.put(x); for (let i = 0; i < 3; i++) await w.day(hide); for (const x of v) { p.drop(x); p.say(x, 1000); } await w.day(hide); await w.night(); await w.hour(); const seen = [], names = w.files.copier.names;
    for (let i = 0; i < 3; i++) { w.files.copier.names = async function* (q) { for await (const f of names(q)) if (!v.some((x) => f.name.startsWith(`v/${x}/`)) || some(i).some((x) => f.name.startsWith(`v/${x}/`))) yield f; }; const c = await w.copy(hide.copy); seen.push(c.held.length ? "held" : c.hidden.length); } assert.deepEqual(seen, [4, 4, "held"]); }
  // (the same night made twice: what the first had hidden counts, also with as many again)
  const w = await peopled(), p = plain(w), v = Array.from({ length: 16 }, (_, i) => p.id(i)), left = () => v.reduce((n, x) => n + p.left(x), 0); for (const x of v) p.put(x); for (let i = 0; i < 3; i++) await w.day(hide); for (const x of v.slice(0, 5)) { p.drop(x); p.say(x, 1000); } await w.day(hide); await w.night(); await w.hour();
  const five = await w.copy(hide.copy); assert.equal(five.hidden.length, 5); for (const x of v.slice(0, 5)) for (const [n, vs] of w.files.all) if (n.startsWith(`v/${x}/`)) vs.at(-1).hidden = false;
  assert.equal((await w.copy(hide.copy)).hidden.length, 5); for (const x of v.slice(0, 5)) for (const [n, vs] of w.files.all) if (n.startsWith(`v/${x}/`)) vs.at(-1).hidden = false; const c = await w.copy(hide.copy); assert.deepEqual([c.hidden, c.held[0].names.length, left()], [[], 5, 16]);
});
test("an account's closing, over three nights: it has ended only when its record says so, never because the account's row is gone", async () => {
  const hide = { copy: { mayHide: true } }, says = `The deletion of 1 volume was begun more than 7 days ago, and files are still there: ${VB}.`;
  // (`row`: when the account's own row goes, the site's way is the first day; `same`: the record ends in the night that still sees the last file)
  for (const row of ["first", "last"]) for (const same of [false, true]) {
    const how = `${row} ${same}`, w = await peopled(), days = async (n) => { const r = []; for (let i = 0; i < n; i++) r.push(await w.day(hide)); return r; }; await days(3);
    const all = [...w.s.files.keys()].filter((k) => k.startsWith(`v/${VB}/`)), n = left(w, VB); await w.s.removing(BEN, VB); for (const k of all) w.s.files.set(k, Buffer.from("x")); w.s.share.prepare("INSERT INTO tombstones VALUES (?, ?)").run(BEN, Math.floor((w.clock.now - 3600_000) / 1000)); closing(w, BEN, "files"); if (row === "first") w.s.close(BEN);
    // (what is still to go, less each night)
    const r = []; for (let i = 0; i < 3; i++) { for (const k of all.filter((_, j) => j % 3 < i)) w.s.files.delete(k); if (same && i === 2) { closing(w, BEN, "done", w.clock.now + 60_000); w.s.close(BEN); } r.push(...(await days(1))); }
    assert.ok(left(w, VB) >= n, how); assert.deepEqual(r.flatMap((x) => x.hidden), [], how); await w.s.removed(BEN, VB); drop(w, VB); w.s.close(BEN); if (!same) closing(w, BEN, "done", w.clock.now - 60_000);
    r.push(...(await days(3))); assert.equal(left(w, VB), 0, how); assert.ok(r.every((x) => !x.held.length && !/don't say|7 days ago/.test(x.tell.join())), how); assert.ok(left(w, VA));
  }
  // (a record that isn't done after a week, though the row is long gone: said each day; and no other kind of record ends it)
  for (const more of [() => {}, (x) => closing(x, BEN, "done", x.clock.now, "self")]) {
    const x = await peopled(); for (let i = 0; i < 2; i++) await x.day(hide); x.s.share.prepare("INSERT INTO tombstones VALUES (?, ?)").run(BEN, Math.floor(x.clock.now / 1000)); closing(x, BEN, "files"); x.s.close(BEN); more(x); const n = left(x, VB);
    const heard = []; for (let i = 0; i < 11; i++) { const c = await x.day(hide); assert.deepEqual(c.hidden, []); heard.push(c.tell.filter((t) => t === says).length); } assert.deepEqual(heard, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1]); assert.ok(left(x, VB) >= n);
    assert.deepEqual(JSON.parse(x.st.at.get("night/000000000013/keys")).closed.map((c) => c.length), [2]);
  }
});
test("a volume brought back that the records still call deleted: a restore names it", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }, p = plain(w); for (let i = 0; i < 2; i++) await w.day(hide); const one = new Map([...w.s.files].filter(([k]) => k.startsWith(`v/${VA2}/`))); await w.s.remove(ANN, VA2); await w.day(hide); assert.deepEqual((await w.back()).said.damaged, []); for (const [k, b] of one) w.s.files.set(k, b); await w.day(hide);
  assert.deepEqual((await w.back()).said.damaged.map((d) => [d.volume, d.why]), [[VA2, "its keys aren't in this night's records"]]);
  // (that word is void: a file it loses now is missing without a reason, and is said)
  w.s.files.delete([...one.keys()].find((k) => k.includes("/data/"))); await w.day(hide); const d = await w.day(hide); assert.match(d.tell.join("\n"), /^1 file of volumes that are there isn't in the site's bucket any more, though nothing removes it: its copy stays/m);
});
test("more than ten whole volumes: none goes, though the records call them deleted; a person's yes is for that night alone", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }, p = plain(w), v = Array.from({ length: 11 }, (_, i) => p.id(i)), left = () => v.reduce((n, x) => n + p.left(x), 0); for (const x of v) p.put(x); for (let i = 0; i < 3; i++) await w.day(hide);
  for (const x of v) { p.drop(x); p.say(x, 1000); } await w.day(hide); const c = await w.day(hide); assert.deepEqual([c.hidden, c.held[0].names.length, left()], [[], 11, 11]); assert.match(c.tell.join(), /^11 of the copy's \d+ files, 11 whole volumes among them, would be hidden/);
  // (the next night's list has the same names)
  const d = await w.day({ copy: { mayHide: true, yes: [c.held[0].yes] } }); assert.deepEqual([d.hidden, d.held[0].names], [[], c.held[0].names]); assert.equal((await w.copy({ mayHide: true, yes: [d.held[0].yes] })).hidden.length, 11); assert.equal(left(), 0);
  // (what a person said yes to isn't counted again)
  p.drop(VA2); await w.s.remove(ANN, VA2); await w.day(hide); const e = await w.day(hide); assert.ok(e.hidden.length); assert.deepEqual(e.held, []);
  // ten go
  const x = await peopled(), q = plain(x); for (const y of v.slice(1)) q.put(y); for (let i = 0; i < 3; i++) await x.day(hide); for (const y of v.slice(1)) { q.drop(y); q.say(y, 1000); } await x.day(hide); assert.equal((await x.day(hide)).hidden.length, 10);
});
test("a little each night: the last fourteen nights are added up, and it stops at the same limit; later there is room again", async () => {
  const hide = { copy: { mayHide: true } };
  { const w = await peopled(), p = plain(w), v = Array.from({ length: 12 }, (_, i) => p.id(i)); for (const x of v) p.put(x); for (let i = 0; i < 3; i++) await w.day(hide); const seen = [];
    for (let i = 0; i < 17; i++) { for (const x of v.slice(i * 4, i * 4 + 4)) { p.drop(x); p.say(x, 1000); } const c = await w.day(hide); seen.push(c.held.length ? "held" : c.hidden.length); }
    assert.deepEqual(seen, [0, 4, 4, ...Array(12).fill("held"), 4, 0]); }
  // (by files: three volumes of 80 on three days)
  { const w = await peopled(), p = plain(w), v = [0, 1, 2].map(p.id); for (const x of v) p.put(x, 80); for (let i = 0; i < 3; i++) await w.day(hide); const seen = [];
    for (let i = 0; i < 5; i++) { if (v[i]) { p.drop(v[i]); p.say(v[i], 1000); } const c = await w.day(hide); seen.push(c.held.length ? "held" : c.hidden.length); } assert.deepEqual(seen, [0, 80, 80, "held", "held"]); }
  // (the same night once more, after it was cut short: what it had begun isn't counted twice; and if it can't be written down, nothing goes)
  const w = await peopled(), p = plain(w), v = p.id(0); p.put(v, 152); for (let i = 0; i < 3; i++) await w.day(hide); p.drop(v); p.say(v, 1000); await w.day(hide); await w.night(); await w.hour();
  w.files.fail = (n) => n.startsWith("hidden/"); const no = await w.copy(hide.copy); assert.deepEqual([no.hidden, no.held], [[], []]); assert.match(no.tell.join(), /couldn't be written down/); w.files.fail = () => false;
  const one = w.files.copier.hide; let k = 0; w.files.copier.hide = async (n) => { if (k++ === 100) throw new Error("503"); return one(n); }; await assert.rejects(w.copy(hide.copy), /couldn't be hidden/); w.files.copier.hide = one;
  // (152 were to go and 100 went: 52 more could be others, so a person is asked)
  const c = await w.copy(hide.copy); assert.equal(c.held[0].names.length, 52); const d = await w.copy({ mayHide: true, yes: [c.held[0].yes] }); assert.deepEqual([d.hidden.length, d.held], [52, []]);
});
test("a night whose copying stopped isn't one of the nights that hide: neither it nor the next does", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }, p = plain(w), v = p.id(0); p.put(v); for (let i = 0; i < 3; i++) await w.day(hide); p.drop(v); p.say(v, 1000);
  for (let i = 0; i < 60; i++) w.s.shared.set(`a/y/${i}`, Buffer.from(`y${i}`)); const get = w.s.buckets.share.get; w.s.buckets.share.get = async () => { throw new Error("503"); }; await assert.rejects(w.day(hide), /not all its files/); w.clock.now += DAY; w.s.buckets.share.get = get;
  assert.deepEqual((await w.day(hide)).hidden, []); assert.equal(p.left(v), 1); assert.equal((await w.day(hide)).hidden.length, 1); assert.equal(p.left(v), 0);
});
test("a volume's keys, by the number each says came before it: 1 and 4 are whole, a missing one is said, and so is one of which nothing is said", async () => {
  // (the table is one of a release to come: made here as it is planned; `lines`: null, it isn't there yet)
  const say = async (keys, lines) => {
    const w = await peopled(), db = w.s.objects.get(`acct:${ANN}`), one = db.prepare("SELECT * FROM e2e_volume_wraps WHERE vid = ? LIMIT 1").get(VA2); db.prepare("DELETE FROM e2e_volume_wraps WHERE vid = ?").run(VA2);
    for (const [g, epoch = "1"] of keys) { const x = { ...one, key_gen: g, recipient_id: epoch }; db.prepare(`INSERT INTO e2e_volume_wraps (${Object.keys(x)}) VALUES (${Object.keys(x).map(() => "?")})`).run(...Object.values(x)); }
    if (lines) { db.exec("CREATE TABLE IF NOT EXISTS e2e_volume_before (vid TEXT NOT NULL, key_gen INTEGER NOT NULL, before_gen INTEGER, PRIMARY KEY (vid, key_gen))"); for (const [g, b] of lines) db.prepare("INSERT INTO e2e_volume_before VALUES (?, ?, ?)").run(VA2, g, b); }
    const c = await w.day(); assert.ok(c.whole.includes(VB) && c.whole.includes(VA));
    if (lines?.length) assert.equal((await w.back()).dbs.get(`acct:${ANN}`).prepare("SELECT COUNT(*) AS n FROM e2e_volume_before").get().n, lines.length);
    return why(c, VA2) ?? "yes";
  };
  const all = [[[[1]], null, "yes"], [[[1]], [], "yes"], [[[1], [4]], [[4, 1]], "yes"], [[[1], [2], [4]], [[2, 1], [4, 2]], "yes"], [[[1, "0"], [1], [4, "0"], [4]], [[4, 1]], "yes"], [[[4]], [[4, null]], "yes"], [[[5]], [[5, null]], "yes"], [[[5]], [], "the records don't say which came before its key 5"], [[[4], [6]], [[4, null], [6, 4]], "yes"],
    [[[1], [4]], [[2, 1], [4, 2]], "its key 2 isn't in the records"], [[[4]], [[4, 1]], "its key 1 isn't in the records"], [[[1]], [[4, 1]], "its key 4 isn't in the records"], [[[1], [4]], [[4, 1], [6, 4]], "its key 6 isn't in the records"], [[[1], [6]], [[4, 1], [6, 1]], "its key 4 isn't in the records"], [[[1], [2], [4]], [[2, 1]], "the records don't say which came before its key 4"], [[[1], [2]], null, "the records don't say which came before its key 2"],
    [[[1], [2], [4]], [[2, 1], [4, 1]], "one of its keys is named by none of the later ones"], [[[1], [4]], [[4, null]], "one of its keys is named by none of the later ones"], [[[1], [4]], [[4, 4]], "its key 4 can't have come after the one it names"]];
  for (const [keys, lines, says] of all) assert.equal(await say(keys, lines), says, JSON.stringify([keys, lines]));
});
test("an account that was begun again with its recovery code: its chain starts there, and its volumes have their HEADs", async () => {
  const w = await peopled(), db = w.s.objects.get(`acct:${ANN}`), h = db.prepare("SELECT generation FROM e2e_head").get(); db.exec("DELETE FROM e2e_chain WHERE seq < 2; UPDATE e2e_head SET base = 2"); assert.match(why(await w.day(), VA), /begins with a reset, and that one's checkpoint isn't in the records/);
  const head = db.prepare("SELECT head FROM e2e_chain WHERE seq = 2").get().head, put = db.prepare("INSERT OR REPLACE INTO e2e_checkpoint (id, seq, hash, generation, state_hash) VALUES (1, ?, ?, ?, 'x')");
  for (const other of [[1, head, h.generation], [2, "x", h.generation], [2, head, "x"]]) { put.run(...other); assert.match(why(await w.day(), VA), /the checkpoint in the records is another one's/, String(other)); }
  put.run(2, head, h.generation); assert.deepEqual((await w.day()).without, []);
});
test("a folder of somebody's own computer saved on the site: its key isn't a lost volume; where the night doesn't look at those, the copier and a restore say so", async () => {
  const w = await peopled(), db = w.s.objects.get(`acct:${ANN}`), x = { ...db.prepare("SELECT * FROM e2e_volume_wraps WHERE vid = ? LIMIT 1").get(VA2), vid: `v_${"h".repeat(22)}` }; db.prepare(`INSERT INTO e2e_volume_wraps (${Object.keys(x)}) VALUES (${Object.keys(x).map(() => "?")})`).run(...Object.values(x)); w.s.share.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?, ?, 'h', 1)").run(x.vid, ANN);
  assert.deepEqual((await w.night()).list.between.filter((b) => b.what.includes(x.vid)), []); const c = await w.day(); assert.deepEqual([c.without, c.tell], [[], ["1 saved folder isn't copied: the night didn't look at its files."]]); const b = await w.back(); assert.deepEqual(b.said.damaged, []); assert.ok(b.said.tell.includes("1 saved folder of people's own computers isn't there: that night didn't look at its files.")); assert.equal(b.dbs.get(`acct:${ANN}`).prepare("SELECT COUNT(*) AS n FROM e2e_volume_wraps WHERE vid = ?").get(x.vid).n, 1);
});
test("one volume with keys in two accounts: it alone has no HEAD", async () => {
  const w = await peopled(), of = (a) => w.s.objects.get(`acct:${a}`), x = of(BEN).prepare("SELECT * FROM e2e_volume_wraps WHERE vid = ? LIMIT 1").get(VB); of(ANN).prepare(`INSERT INTO e2e_volume_wraps (${Object.keys(x)}) VALUES (${Object.keys(x).map(() => "?")})`).run(...Object.values(x)); const c = await w.day(); assert.equal(why(c, VB), "it has keys in two accounts"); assert.deepEqual(c.whole, [VA, VA2].sort());
});
test("names that are no volume's are nobody else's either: said each night, and every volume has its HEAD", async () => {
  const w = await peopled(); for (const n of ["v//x", "v/zz", `v/${VA2}`, "v/abc/HEAD", `v/${VA2}/`]) w.s.files.set(n, Buffer.from("x")); const c = await w.day(); assert.deepEqual(c.without, []); assert.equal(c.whole.length, 3); assert.match(c.tell.join(), /nobody has decided on it: cloud: v\/\/x, cloud: v\/abc\/HEAD, cloud: v\/v+e, cloud: v\/v+e\/, cloud: v\/zz\.$/);
});
test("what a night says of the files, from another night or with a piece missing: not taken for this one's", async () => {
  for (const [f, says] of [[(at, n) => at.set(n(2, "files-000001"), at.get(n(1, "files-000001"))), /files-000001 isn't whole, or of another night/], [(at, n) => at.set(n(2, "keys"), at.get(n(1, "keys"))), /keys is of another night/], [(at, n) => at.delete(n(2, "files-000002")), /lacks a part/], [(at, n) => at.delete([...at.keys()].filter((k) => k.startsWith(n(2, "files-"))).sort().at(-1)), /lacks a part/]]) {
    const w = await peopled(); await w.day({ night: { partBytes: 300 } }); await w.night({ partBytes: 300 }); await w.hour(); f(w.st.at, (n, x) => `night/${String(n).padStart(12, "0")}/${x}`); await assert.rejects(w.copy(), says); assert.ok(!w.files.live([...w.files.all.keys()].find((k) => k.startsWith("heads/")).replace("000000000001-", "000000000002-")));
  }
});
test("a place in the bucket that nobody has marked is said every night", async () => {
  const w = await peopled(); w.s.files.set("w/new/thing", Buffer.from("x")); w.s.files.set("up/x/y/z", Buffer.from("x")); assert.match((await w.day()).tell.join(), /nobody has decided on it: cloud: w\/\.$/);
});
test("people's computers: none is let in after a restore, their rows and numbers are all there, and an open pairing certifies nobody", async () => {
  const id = (x) => x.repeat(26), key = (x) => x.repeat(43);
  for (const databases of [["fleet", "share"], ["share", "fleet"]]) {
    const w = await peopled(), fleet = database("fleet"); w.s.objects.set("db:fleet", fleet);
    for (const h of ["b", "c"]) { fleet.prepare("INSERT INTO fleet_hosts VALUES (?, ?, ?, ?, 0)").run(id(h), id("a"), key(h), key(h)); fleet.prepare("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?, ?, 4, ?, 'x')").run(id("a"), id(h), key(h)); }
    fleet.prepare("INSERT INTO fleet_pairings (pairing, code_hash, host, sign_key, enc_key, fingerprint, name, source, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, 'n', 's', 1, ?)").run(id("p"), key("s"), id("d"), key("d"), key("d"), key("d"), T0 + 900 * DAY);
    await w.day({ night: { databases } }); const db = (await w.back()).dbs.get("db:fleet"), all = (q) => db.prepare(q).all().map((r) => Object.values(r));
    assert.deepEqual(all("SELECT host, revoked FROM fleet_hosts ORDER BY 1"), [[id("b"), 1], [id("c"), 1]], databases.join()); assert.deepEqual(all("SELECT host, gen, bytes_len FROM fleet_grants ORDER BY 1"), [[id("b"), 4, 1], [id("c"), 4, 1]]);
    assert.deepEqual(all("SELECT code_hash, expires_ms FROM fleet_pairings"), [[null, 0]]);
  }
});
test("another public key: nothing is copied; a site whose people can't be told isn't put back; without a yes it stops", async () => {
  const w = await peopled(); await w.night(); await w.hour(); await assert.rejects(w.copy({ lock: { ...lock, recipient: "public-2" } }), /nothing was copied/); assert.equal(w.files.all.size + w.records.all.size, 0);
  await w.copy(); await assert.rejects(w.back({ mark: async () => { throw new Error("no such thing here"); } }), /no such thing here/);
  // (everybody closed since the night: the hour's list shuts all)
  w.clock.now += DAY / 24; w.s.share.exec("DELETE FROM accounts"); await w.hour(); await w.copy(); await assert.rejects(w.back({ agree: async () => false }), /wasn't agreed to/);
});
test("put back: nobody is signed in, what ended since the night is shut, nothing shared is shown, and new shares wait", async () => {
  const w = await peopled(); await w.night(); w.clock.now += DAY / 24; w.s.close(BEN); await w.hour(); await w.copy(); const b = await w.back(), db = b.dbs.get("db:share"), of = (a) => db.prepare("SELECT disabled, generation FROM accounts WHERE account_id = ?").get(a);
  assert.deepEqual([of(ANN).disabled, of(ANN).generation], [null, 1]); assert.ok(of(BEN).disabled > 0); assert.ok(db.prepare("SELECT taken_at FROM collections WHERE id = 'c1'").get().taken_at > 0); assert.equal(db.prepare("SELECT v FROM meta WHERE k = 'share_approval'").get().v, "on"); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0);
});

// ---------- its word to the site: what the copy has, before old versions may go (word.ts)
const { say, hear } = await load("word.ts"), COPIER = await pair();
/** The site's side: its volumes' objects as ../sync/volume.ts answers (another life or line: all that was said before is void) */
function told(w, waits) {
  const at = new Map(), calls = [], t = { at, calls, shut: async () => false, keys: [good(COPIER.pub)], during: () => {}, words: [],
    of: (v) => at.get(v) ?? at.set(v, { life: 1, line: "1", owner: [VA, VA2].includes(v) ? ANN : BEN, read: new Map(), copied: null }).get(v),
    volume: (v) => ({
      async trimRead({ owner, line, read }) { const o = t.of(v); calls.push([v, read.length]); t.during(v, read, o); if (owner !== o.owner || line !== o.line) return null; const mark = `${line} ${o.life}`; if (o.mark !== mark) { o.read.clear(); o.copied = null; o.mark = mark; } for (const p of read) o.read.set(p.id, [p.etag, p.at]); return { mark, waits: waits.includes(v) }; },
      async trimCopied({ owner, line, generation }) { const o = t.of(v); assert.ok(owner === o.owner && line === o.line); o.copied = generation; return true; },
    }),
    hear: (word, more = {}) => hear({ keys: t.keys, site: SITE, now: () => new Date(w.clock.now), shut: () => t.shut(), db: w.s.db, volume: t.volume, ...more }, word),
    say: { key: COPIER.key, site: SITE, now: () => new Date(w.clock.now), post: async (b) => { t.words.push(b); return JSON.parse(JSON.stringify(await t.hear(b))); } },
  };
  return t;
}
const packsOf = (w, v) => w.s.buckets.cloud.list({ prefix: `v/${v}/data/`, limit: 1e9 }).then((l) => l.objects.map((f) => [f.key.split("/").at(-1), [f.etag, f.uploaded.getTime()]]).sort()), genOf = (w, v) => JSON.parse(w.s.files.get(`v/${v}/HEAD`)).generation;

test("the word: a volume that waits for it hears of every pack that was read, as it lies there, and then of the night's HEAD; one that doesn't is only asked", async () => {
  const w = await peopled(), t = told(w, [VA]), d = await w.day({ copy: { say: t.say } });
  assert.deepEqual([...t.of(VA).read].sort(), await packsOf(w, VA)); assert.ok(t.of(VA).read.size > 0); assert.equal(t.of(VA).copied, genOf(w, VA)); assert.equal(d.told, 1);
  for (const v of [VA2, VB]) assert.deepEqual([t.of(v).read.size, t.of(v).copied], [0, null]); assert.deepEqual(d.tell, []);
  t.during = (v) => { if (v === VB) throw new Error("?"); }; const e = await w.day({ copy: { say: t.say } }); assert.equal(e.told, 1); assert.deepEqual(e.tell, [`The site took no word of 1 volume, deleted since or not: ${VB}.`]); t.during = () => {};
  // (without a way to say it, nothing is said)
  const n = t.words.length; assert.equal((await w.day()).told, 0); assert.equal(t.words.length, n);
});

test("the word: a volume with a file that couldn't be read again isn't said, and a site that takes no word costs the copy nothing", async () => {
  const w = await peopled(), t = told(w, [VA, VB]); await w.day({ copy: { say: t.say } }); t.of(VA).copied = t.of(VB).copied = null;
  const k = [...w.s.files.keys()].find((x) => x.startsWith(`v/${VA}/data/`)), b = Buffer.from(w.s.files.get(k)); b[0] ^= 1; w.s.files.set(k, b);
  const d = await w.day({ copy: { say: t.say } }); assert.ok(d.whole.includes(VA)); assert.deepEqual([t.of(VA).copied, t.of(VB).copied, d.told], [null, genOf(w, VB), 1]);
  for (const post of [async () => { throw new Error("no line"); }, async () => ({}), async () => ({ answers: [] }), async () => ({ answers: [1, 2, 3] })]) { const e = await w.day({ copy: { say: { ...t.say, post } } }); assert.equal(e.told, 0); assert.ok(e.whole.includes(VB)); assert.match(e.tell.join(), /The site couldn't be told what the copy has, so it removes no old versions by this night: (the site took no word|the site's answer can't be read)\./); }
});

test("the word: when all that was said becomes void meanwhile, it's said once more from the beginning; and again: not to the end that night", async () => {
  for (const [times, copied] of [[1, true], [9, false]]) {
    const w = await peopled(), t = told(w, [VA]); let n = 0; t.during = (v, read, o) => { if (v === VA && read.length && n++ < times) o.life++; };
    const d = await w.day({ copy: { say: t.say } }); assert.equal(t.of(VA).copied !== null, copied); assert.equal(d.told, copied ? 1 : 0); if (copied) assert.deepEqual([...t.of(VA).read].sort(), await packsOf(w, VA));
  }
});

test("the word: more than a thousand packs go in several, each no larger than the site takes; none at all is said too", async () => {
  const head = Buffer.from(JSON.stringify({ v: 1, generation: 7 })).toString("base64"), files = Array.from({ length: 2500 }, (_, i) => { const h = sha(`p${i}`); return [`data/${h.slice(0, 2)}/${h}`, 1, "e", i]; });
  const w = await world(), t = told(w, [VA, VA2]); for (const v of [VA, VA2]) w.s.share.prepare("INSERT INTO copy_heads VALUES (3, ?, ?, ?, 7, '1')").run(v, ANN, sha(Buffer.from(head, "base64")));
  const lines = async function* () { yield { volume: VA, head, files: [["config", 1, "e", 1], ...files] }; yield { volume: VA2, head, files: [] }; yield { volume: `v_${"f".repeat(22)}`, head, files: [] }; };
  assert.equal(await say(t.say, 3, lines, new Set([VA, VA2, `v_${"f".repeat(22)}`])).then((x) => x.told), 2); assert.equal(t.of(VA).read.size, 2500); assert.deepEqual(t.calls.filter((c) => c[1]).map((c) => c[1]), [1000, 1000, 500]); assert.deepEqual([t.of(VA).copied, t.of(VA2).copied], [7, 7]);
});

test("the word: only the copier's key, for this site, fresh, and while it's open; and a HEAD the night didn't write down is nobody's", async () => {
  const w = await peopled(), t = told(w, [VA]); await w.night(); const at = () => new Date(w.clock.now).toISOString(), h = w.s.share.prepare("SELECT * FROM copy_heads WHERE volume = ?").get(VA), one = { volume: VA, head: h.head, read: [] };
  assert.deepEqual([h.account, h.generation, h.line, h.head], [ANN, genOf(w, VA), "1", sha(w.s.files.get(`v/${VA}/HEAD`))]);
  const word = (volumes, head = {}, key = COPIER.key) => sign(key, { v: 1, kind: "copied", site: SITE, at: at(), number: 1, ...head }, typeof volumes === "string" ? volumes : JSON.stringify({ volumes, faults: 0 })), no = async (b, says, more) => { const n = t.calls.length; await assert.rejects(t.hear(await b, more), says); assert.equal(t.calls.length, n); };
  assert.deepEqual(await t.hear(await word([one])), { answers: [{ mark: "1 1", waits: true, copied: false }], faults: 0 });
  const theirs = /isn't the second copy's/; await no(word([one], {}, OURS.key), theirs); await no(word([one], { kind: "night" }), theirs); await no(word([one], { site: "https://other.example" }), theirs); await no(word([one]), theirs, { keys: [] }); await no(word([one]), theirs, { keys: [good(COPIER.pub, { at: at(), night: 9, standing: 9 })] });
  for (const ms of [-11 * 60_000, 11 * 60_000]) await no(word([one], { at: new Date(w.clock.now + ms).toISOString() }), /too old, or a clock is wrong/);
  for (const shut of [async () => true, async () => { throw new Error("?"); }]) await no(word([one]), /the site is shut/, { shut });
  const p = [sha("p"), "e", 1], bad = /can't be read/;
  for (const x of ["{", "null", "{}", Array(101).fill(one), [{ ...one, volume: "x' OR 1" }], [{ ...one, volume: [VA] }], [{ ...one, volume: FA }], [{ ...one, head: "x" }], [{ ...one, read: [["x", "e", 1]] }], [{ ...one, read: [[p[0], 1, 1]] }], [{ ...one, read: [[p[0], "e", "1"]] }], [{ ...one, read: Array(1001).fill(p) }], [{ ...one, all: 1 }], [null]]) await no(word(x), bad);
  await no(word("x".repeat(1 << 20)), /longer than it may be/);
  // (another HEAD, another night, and a mark that isn't the volume's now)
  for (const [x, head] of [[{ ...one, head: sha("none") }], [one, { number: 2 }], [{ ...one, volume: VB }]]) { const n = t.calls.length; assert.deepEqual(await t.hear(await word([x], head)), { answers: [null], faults: 0 }); assert.equal(t.calls.length, n); }
  // (one volume's object that fails costs the others nothing)
  const b = w.s.share.prepare("SELECT head FROM copy_heads WHERE volume = ?").get(VB); t.during = (v) => { if (v === VB) throw new Error("?"); }; assert.deepEqual((await t.hear(await word([{ volume: VB, head: b.head, read: [] }, one]))).answers.map((x) => x?.mark ?? null), [null, "1 1"]); t.during = () => {};
  assert.equal((await t.hear(await word([{ ...one, all: "1 0" }]))).answers[0].copied, false); assert.equal(t.of(VA).copied, null); assert.equal((await t.hear(await word([{ ...one, all: "1 1" }]))).answers[0].copied, true); assert.equal(t.of(VA).copied, h.generation);
});

test("the word: after a restore each volume is on another line, so a number that is reached again isn't the one that was copied", async () => {
  const w = await peopled(), t = told(w, [VA]); w.s.objects.get(`vol:${VA}`).exec("INSERT INTO meta VALUES ('top', '9'), ('trying', '10')"); await w.day({ copy: { say: t.say } }); const g = genOf(w, VA); await w.ann.save(VA, { "more.txt": "2" }); await w.day({ copy: { say: t.say } }); assert.equal(t.of(VA).copied, g + 1);
  const line = (r, v) => r.dbs.get(`vol:${v}`).prepare("SELECT v FROM meta WHERE k = 'line'").get()?.v, a = await w.back({ night: 1 }); w.clock.now += 1000; const b = await w.back({ night: 1 });
  assert.deepEqual(a.dbs.get(`vol:${VA}`).prepare("SELECT k FROM meta WHERE k IN ('top', 'trying')").all(), []);
  assert.equal(JSON.parse(a.cloud.get(`v/${VA}/HEAD`)).generation, g); for (const v of [VA, VA2, VB]) { assert.match(line(a, v), /^b[0-9a-z]+$/); assert.notEqual(line(a, v), line(b, v)); }
  // (the site as it was put back: the next number is the one the copy had; the word of then, sent once more, does nothing, and the night's own word counts anew)
  w.s.objects.get(`vol:${VA}`).prepare("INSERT INTO meta VALUES ('line', ?)").run(line(a, VA)); t.of(VA).line = line(a, VA); t.of(VA).copied = null; w.clock.now -= DAY + 1000;
  const head = w.s.share.prepare("SELECT head FROM copy_heads WHERE volume = ? AND night = 2").get(VA).head; assert.deepEqual(await t.hear(await sign(COPIER.key, { v: 1, kind: "copied", site: SITE, at: new Date(w.clock.now).toISOString(), number: 2 }, JSON.stringify({ volumes: [{ volume: VA, head, read: [], all: "1 1" }], faults: 0 }))), { answers: [null], faults: 0 }); assert.equal(t.of(VA).copied, null);
  w.clock.now += DAY; const d = await w.day({ copy: { say: t.say } }); assert.equal(d.told, 1); assert.equal(t.of(VA).copied, g + 1);
});

test("the word: a volume that answers and then can't take its packs is named", async () => {
  const w = await peopled(), t = told(w, [VA]); t.during = (v, read) => { if (v === VA && read.length) throw new Error("away"); };
  const d = await w.day({ copy: { say: t.say } }); assert.equal(d.told, 0); assert.equal(t.of(VA).copied, null); assert.ok(d.tell.some((x) => x.includes(VA)), d.tell.join("\n"));
});

test("the word: the night writes down each HEAD with the line its volume is on, keeps fourteen nights of them, and counts without that too", async () => {
  const w = await peopled(), t = told(w, [VA]); await w.day(); w.s.objects.get(`vol:${VA}`).prepare("INSERT INTO meta VALUES ('line', '2')").run(); w.s.files.delete(`v/${VB}/HEAD`); t.of(VA).line = "2";
  const d = await w.day({ copy: { say: t.say } }), rows = (n) => w.s.share.prepare("SELECT volume, line FROM copy_heads WHERE night = ? ORDER BY volume").all(n).map((r) => ({ ...r }));
  assert.deepEqual(rows(1), [{ volume: VA, line: "1" }, { volume: VB, line: "1" }, { volume: VA2, line: "1" }].sort((a, b) => (a.volume < b.volume ? -1 : 1))); assert.deepEqual(rows(2), [{ volume: VA, line: "2" }, { volume: VA2, line: "1" }].sort((a, b) => (a.volume < b.volume ? -1 : 1))); assert.equal(d.told, 1);
  for (let i = 0; i < 13; i++) await w.night(); assert.deepEqual(w.s.share.prepare("SELECT DISTINCT night FROM copy_heads ORDER BY 1").all().map((r) => r.night), Array.from({ length: 14 }, (_, i) => i + 2));
  // (an account deleted while a night ran: what that night still wrote of it goes, and nobody else's)
  { const x = await peopled(), of = (a) => x.s.share.prepare("SELECT COUNT(*) AS n FROM copy_heads WHERE account = ?").get(a).n; await x.night(); assert.ok(of(ANN) > 0 && of(BEN) > 0); const n = of(ANN);
    x.s.share.prepare("INSERT INTO tombstones VALUES (?, 1)").run(BEN); await x.night(); assert.equal(of(BEN), 0); assert.ok(of(ANN) > n); }
  // (a HEAD that can't be read, and a volume whose key opens nothing, are nobody's)
  w.s.files.set(`v/${VB}/HEAD`, Buffer.from("{")); w.s.objects.get(`acct:${ANN}`).prepare("UPDATE e2e_volume_wraps SET recipient_id = '99' WHERE vid = ?").run(VA2); const f = await w.day(); assert.deepEqual(rows(f.night), [{ volume: VA, line: "2" }]);
  w.s.share.exec("DROP TABLE copy_heads; CREATE TABLE copy_heads (x)"); const e = await w.day({ copy: { say: t.say } }); assert.ok(e.whole.includes(VA)); assert.equal(e.told, 0); assert.match(e.tell.join(), /couldn't be told/);
});

// ---------- folders saved from people's own computers
const FA = `v_${"f".repeat(21)}a`, FB = `v_${"f".repeat(21)}b`, folderOf = (n) => `v_${"g".repeat(20)}${"abcdefghijklmnopqrstuvwxyz234567"[n >> 5]}${"abcdefghijklmnopqrstuvwxyz234567"[n & 31]}`;
/** A store beside the site, as host/src/drive/save.ts fills it: files first, each named by its hash, and HEAD last */
function computers(w) {
  const files = new Map(); w.s.buckets.folders = bucketOf(files);
  const put = (v, dir, b) => { const h = sha(b); files.set(`vols/${v}/repo/${dir}${dir === "data/" ? `${h.slice(0, 2)}/` : ""}${h}`, Buffer.from(b)); return h; };
  const c = {
    files, of: (v) => Object.fromEntries([...files].filter(([k]) => k.startsWith(`vols/${v}/`))),
    turnOn(a, v) {
      w.s.share.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?, ?, ?, 1)").run(v, a, `host-${v}`);
      for (const p of ["places", "volumes"]) files.set(`_sb/${p}/${v}.json`, Buffer.from(JSON.stringify({ volume: v, of: p }))); files.set(`_sb/usage/sb/${v}/total.json`, Buffer.from("{}"));
    },
    save(v, text, n = 1) {
      if (!files.has(`vols/${v}/repo/config`)) { files.set(`vols/${v}/repo/config`, Buffer.from(`config ${v}`)); put(v, "keys/", `key ${v}`); }
      const was = files.get(`vols/${v}/HEAD`), h = was ? JSON.parse(was) : { generation: 0, index: [] }; for (let i = 0; i < n; i++) put(v, "data/", `${v} ${text} ${i}`);
      files.set(`vols/${v}/HEAD`, Buffer.from(JSON.stringify({ snapshot: put(v, "snapshots/", `snapshot ${v} ${text}`), generation: h.generation + 1, host: `host-${v}`, time: 1, index: [...h.index, put(v, "index/", `index ${v} ${text}`)] })));
    },
    // (hostdrive/server.ts: marked, emptied, the word in the account's object where its keys are, and the row)
    begin: (v) => w.s.share.prepare("UPDATE host_drives SET deleting = ? WHERE volume = ?").run(Math.floor(w.clock.now / 1000), v),
    empty(v) { for (const k of [...files.keys()]) if (k.startsWith(`vols/${v}/`)) files.delete(k); },
    async remove(a, v, word = true) { c.begin(v); c.empty(v); if (word) await w.s.gone(a, v); w.s.share.prepare("DELETE FROM host_drives WHERE volume = ?").run(v); },
    seal: (a, v, epoch) => w.s.objects.get(`acct:${a}`).prepare("INSERT INTO e2e_volume_wraps VALUES (?, 1, 'account-epoch', ?, 1, 'c', x'01', 'd', 's', 'g', 1)").run(v, String(epoch)),
  };
  return c;
}
const epochOf = (w, a) => w.s.objects.get(`acct:${a}`).prepare("SELECT epoch FROM e2e_head").get().epoch;
const inCopy = (w, p) => [...w.files.all.keys()].filter((k) => k.startsWith(p) && w.files.live(k));

test("folders: from the copy alone, byte by byte, as of the last good save; the newest version and the one before are there; and whose password isn't sealed is said", async () => {
  const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.turnOn(BEN, FB); c.save(FA, "one"); c.save(FB, "ben's"); c.seal(ANN, FA, epochOf(w, ANN));
  await w.day(); c.save(FA, "two"); const was = c.of(FA), d = await w.day();
  assert.ok(d.whole.includes(FA) && d.whole.includes(FB)); assert.match(d.tell.join(), /^1 saved folder can't be opened with a recovery code, only by its own computer\.$/);
  for (const m of [w.s.shared, w.s.files, c.files]) m.clear();
  const r = await w.back(); assert.deepEqual(Object.fromEntries([...r.folders].filter(([k]) => k.startsWith(`vols/${FA}/`)).sort()), Object.fromEntries(Object.entries(was).sort()));
  assert.ok(r.said.volumes.includes(FA) && r.said.volumes.includes(FB) && r.said.volumes.includes(VA)); assert.deepEqual([r.said.damaged, r.said.missing], [[], []]);
  assert.equal([...r.folders.keys()].filter((k) => k.startsWith(`vols/${FA}/`)).at(-1), `vols/${FA}/HEAD`); assert.ok(r.folders.has(`_sb/places/${FA}.json`) && r.folders.has(`_sb/volumes/${FA}.json`)); assert.ok(![...r.folders.keys()].some((k) => k.startsWith("_sb/usage/")));
  assert.match(r.said.tell.join("\n"), new RegExp(`1 saved folder can be opened only by its own computer, not with a recovery code: ${FB}\\.`));
  const one = await w.back({ night: 1 }); assert.equal(JSON.parse(one.folders.get(`vols/${FA}/HEAD`)).generation, 1);
});

test("folders: one piece missing in the copy, or damaged: that folder isn't put back, both are named in words, and the earlier night that is whole", async () => {
  for (const [how, says] of [["lose", /is missing in the copy/], ["damage", /isn't what its name says/]]) {
    const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.turnOn(ANN, FB); c.save(FA, "one"); c.save(FB, "b"); await w.day(); const old = new Set(inCopy(w, `vols/${FA}/repo/data/`)); c.save(FA, "two"); await w.day();
    w.files[how](inCopy(w, `vols/${FA}/repo/data/`).find((k) => !old.has(k)));
    const r = await w.back(), [d] = r.said.damaged; assert.equal(r.said.damaged.length, 1); assert.deepEqual([d.volume, d.earlier], [FA, 1]); assert.match(d.why, says); assert.ok(!r.folders.has(`vols/${FA}/HEAD`)); assert.ok(r.said.volumes.includes(FB));
  }
});

test("folders: HEAD names what isn't there, isn't one, or there is no key file: no good copy that night, and it's said", async () => {
  const w = await peopled(), c = computers(w), head = `vols/${FA}/HEAD`; c.turnOn(ANN, FA); c.save(FA, "one"); const good = c.files.get(head), h = JSON.parse(good);
  const cases = [[() => c.files.set(head, Buffer.from(JSON.stringify({ ...h, snapshot: sha("none") }))), /its HEAD names repo\/snapshots\/[0-9a-f]{64}, which the site hasn't got/], [() => c.files.set(head, Buffer.from(JSON.stringify({ ...h, index: [sha("none")] }))), /names repo\/index/],
    [() => c.files.set(head, Buffer.from(JSON.stringify({ ...h, generation: 0 }))), /HEAD can't be read/], [() => c.files.set(head, Buffer.from(JSON.stringify({ ...h, snapshot: null }))), /HEAD can't be read/], [() => c.files.set(head, Buffer.from(JSON.stringify({ ...h, snapshot: "../x" }))), /HEAD can't be read/], [() => c.files.set(head, Buffer.from("{")), /HEAD can't be read/], [() => c.files.delete(head), /it has no HEAD/], [() => c.files.delete(`vols/${FA}/repo/keys/${sha(`key ${FA}`)}`), /it has no key file/]];
  for (const [f, says] of cases) { f(); const d = await w.day(); assert.ok(!d.whole.includes(FA)); assert.match(d.tell.join(), says); c.files.set(head, good); }
});

test("folders: a deleted one goes from the copy only by the records' word, and one that vanished stays; single files are never hidden, and one that is missing is said", async () => {
  const hide = { copy: { mayHide: true } };
  for (const word of [true, false]) {
    const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); c.turnOn(ANN, FB); c.save(FB, "stays"); for (let i = 0; i < 3; i++) await w.day(hide);
    await c.remove(ANN, FA, word); const r = []; for (let i = 0; i < 3; i++) r.push(await w.day(hide));
    assert.equal(inCopy(w, `vols/${FA}/`).length, word ? 0 : 5, String(word)); assert.equal(/don't say that it was deleted/.test(r.map((x) => x.tell.join()).join()), !word); assert.equal(inCopy(w, `vols/${FB}/`).length, 5);
    if (word) assert.ok(inCopy(w, "hidden/folders/").length && !inCopy(w, "hidden/0").length);
  }
  // (a deletion that was begun, two days ago and more, in an account without keys: only the record of its end counts)
  for (const ended of [true, false]) {
    const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); await w.day(hide); c.begin(FA); await w.day(hide); c.empty(FA); w.s.share.exec("DELETE FROM host_drives");
    if (ended) w.s.share.prepare("INSERT INTO host_drives_gone VALUES (?, 1, ?, NULL)").run(FA, Math.floor(w.clock.now / 1000) - 60);
    const r = []; for (let i = 0; i < 3; i++) r.push(await w.day(hide)); assert.equal(inCopy(w, `vols/${FA}/`).length, ended ? 0 : 5); assert.equal(/don't say that it was deleted/.test(r.map((x) => x.tell.join()).join()), !ended);
  }
  const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one", 6); for (let i = 0; i < 3; i++) await w.day(hide); const [lost] = Object.keys(c.of(FA)).filter((k) => k.includes("/data/")); c.files.delete(lost);
  let last; for (let i = 0; i < 4; i++) { last = await w.day(hide); assert.deepEqual(last.hidden, []); } assert.match(last.tell.join(), /1 file of volumes that are there isn't in the site's bucket any more, though nothing removes it: its copy stays: vols/); assert.ok(w.files.live(lost));
});

test("folders: put back in the days of its deletion, or when that was begun and the folder was still whole: every file is there, and nothing goes until its person presses anew; one that had lost files stays deleted", async () => {
  const w = await peopled(), c = computers(w), row = (r, v) => ({ ...r.dbs.get("db:share").prepare("SELECT deleting, goes, put_back FROM host_drives WHERE volume = ?").get(v) }), its = (r, v) => Object.fromEntries([...r.folders].filter(([k]) => k.startsWith(`vols/${v}/`)).sort()), sorted = (x) => Object.fromEntries(Object.entries(x).sort());
  for (const v of [FA, FB]) { c.turnOn(ANN, v); c.save(v, "one"); } const s = Math.floor(w.clock.now / 1000); await w.day();
  w.s.share.prepare("UPDATE host_drives SET asked = ?, goes = ?, press = '{}', put_back = '0' WHERE volume = ?").run(s, s + 7 * 86400, FA); await w.day(); await w.day();
  const a = await w.back(); assert.deepEqual(its(a, FA), sorted(c.of(FA))); assert.deepEqual(row(a, FA), { deleting: null, goes: s + 7 * 86400, put_back: null });
  c.begin(FB); const at = Math.floor(w.clock.now / 1000), was = c.of(FB); await w.day(); const b = await w.back(); assert.deepEqual(its(b, FB), sorted(was)); assert.deepEqual(row(b, FB), { deleting: null, goes: null, put_back: null }); assert.ok(!/Look at these/.test(b.said.tell.join())); assert.match(b.said.tell.join("\n"), new RegExp(`Somebody had these deleted, and they are there again, as nothing of them was gone yet: ${FB}\\.`)); assert.ok(!/Somebody had these/.test(a.said.tell.join()));
  // (its computer has a newer one since: the site allows one of each, so a person must look)
  const newer = folderOf(1); w.s.share.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?, ?, ?, 1)").run(newer, ANN, `host-${FB}`); await w.day(); const e = await w.back(); assert.deepEqual(row(e, FB), { deleting: at, goes: null, put_back: null }); assert.ok(!/Somebody had these/.test(e.said.tell.join())); assert.match(e.said.tell.join("\n"), new RegExp(`Look at these before the site is opened: ${FB}\\.`));
  w.s.share.prepare("DELETE FROM host_drives WHERE volume = ?").run(newer);
  c.begin(FA); const then = Math.floor(w.clock.now / 1000); c.files.delete(Object.keys(c.of(FA)).find((k) => k.includes("/snapshots/"))); await w.day(); assert.ok(!/though nothing removes/.test((await w.day()).tell.join())); const f = await w.back(); assert.deepEqual(its(f, FA), {}); assert.deepEqual(row(f, FA), { deleting: then, goes: null, put_back: null }); assert.match(f.said.tell.join("\n"), new RegExp(`The deletion of these was begun, and no whole copy of them is there: ${FA}\\.`)); assert.ok(![a, b, e].some((x) => /no whole copy/.test(x.said.tell.join()))); assert.deepEqual(f.said.damaged, []); assert.ok(!f.said.tell.some((x) => /Look at these|Somebody had these/.test(x) && x.includes(FA)));
});

test("folders: a begun deletion of a closed account's isn't ended by a restore, though its files are there again: it stands still, and is named apart", async () => {
  for (const [close, account] of [[(w) => closing(w, ANN, "files"), ANN], [(w) => closing(w, ANN, "pending", null, "self"), ANN], [(w) => w.s.share.prepare("INSERT INTO tombstones (account_hash, created) VALUES (?, 1)").run(ANN), ANN], [(w) => w.s.share.prepare("UPDATE host_drives SET account_id = '', host = '' WHERE volume = ?").run(FA), ""], [(w) => closing(w, ANN, "done", 5, "self"), null]]) {
    const w = await peopled(), c = computers(w); for (const v of [FA, FB]) { c.turnOn(v === FA ? ANN : BEN, v); c.save(v, "x"); c.begin(v); } w.s.share.prepare("UPDATE host_drives SET goes = 5, put_back = '0'").run(); const at = Math.floor(w.clock.now / 1000); close(w); await w.day();
    const r = await w.back(), row = (v) => ({ ...r.dbs.get("db:share").prepare("SELECT account_id, deleting, goes, put_back FROM host_drives WHERE volume = ?").get(v) }), says = r.said.tell.join("\n");
    assert.deepEqual(row(FA), account === null ? { account_id: ANN, deleting: null, goes: null, put_back: null } : { account_id: account, deleting: at, goes: null, put_back: null }); assert.equal(row(FB).deleting, null);
    assert.equal(says.includes(`These belong to accounts that were closed, and their deletion was begun: ${FA}. `), account !== null); assert.ok(!says.includes("no whole copy"));
  }
});

test("folders: a password sealed in another account's object doesn't count for the folder's own", async () => {
  const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); c.seal(BEN, FA, epochOf(w, BEN)); assert.match((await w.day()).tell.join(), /^1 saved folder can't be opened with a recovery code/);
  c.seal(ANN, FA, epochOf(w, ANN)); assert.ok(!/recovery code/.test((await w.day()).tell.join()));
});

test("folders: with a deleted one go the store's own small files of it, and nobody else's", async () => {
  const w = await peopled(), c = computers(w), hide = { copy: { mayHide: true } }; for (const v of [FA, FB]) { c.turnOn(ANN, v); c.save(v, "one"); } for (let i = 0; i < 2; i++) await w.day(hide); await c.remove(ANN, FA); for (const p of ["places", "volumes"]) c.files.delete(`_sb/${p}/${FA}.json`);
  const r = []; for (let i = 0; i < 2; i++) r.push(await w.day(hide)); assert.deepEqual(inCopy(w, "_sb/").map((n) => n.split("/")[2]), [`${FB}.json`, `${FB}.json`]); assert.deepEqual(r.flatMap((x) => x.tell).filter((t) => !/recovery code/.test(t)), []);
});

test("the limits on hiding are each store's own: eleven folders are held back, a volume of My files goes the same night, and each yes is for its own list", async () => {
  const hide = { copy: { mayHide: true } }, w = await peopled(), c = computers(w), v = Array.from({ length: 11 }, (_, i) => folderOf(i)); for (const x of v) { c.turnOn(ANN, x); c.save(x, "one"); } await w.day(hide);
  for (const x of v) await c.remove(ANN, x); await w.s.remove(ANN, VA2); await w.day(hide); const d = await w.day(hide);
  assert.ok(d.hidden.length && d.hidden.every((n) => n.includes(VA2)), d.hidden.join()); assert.equal(d.held.length, 1); assert.ok(d.held[0].names.every((n) => !n.includes(VA2))); assert.match(d.tell.join(), /files of saved folders, 11 whole volumes among them, would be hidden/);
  const e = await w.copy({ mayHide: true, yes: [d.held[0].yes] }); assert.deepEqual([e.held, inCopy(w, "vols/")], [[], []]); assert.ok(inCopy(w, "hidden/folders/").at(-1).endsWith("-yes"));
});

test("the last fourteen nights are added up for each store by itself, and a person hears at seven of ten; many files of one folder are held back too, by the share of the folders' files alone", async () => {
  const hide = { copy: { mayHide: true } }, w = await peopled(), c = computers(w), p = plain(w), v = Array.from({ length: 14 }, (_, i) => folderOf(i)), mine = Array.from({ length: 6 }, (_, i) => p.id(i)); for (const x of v) { c.turnOn(ANN, x); c.save(x, "one"); } for (const x of mine) p.put(x); await w.day(hide); await w.day(hide);
  const soon = (r) => r.tell.filter((t) => /hidden whole/.test(t)), away = async (l, m = []) => { for (const x of l) await c.remove(ANN, x); for (const x of m) { p.drop(x); p.say(x, 1000); } await w.day(hide); return w.day(hide); };
  const one = await away(v.slice(0, 6), mine); assert.deepEqual([one.held, soon(one), inCopy(w, "vols/").length], [[], [], 8 * 5]); assert.equal(mine.reduce((n, x) => n + p.left(x), 0), 0);
  assert.deepEqual(soon(await away(v.slice(6, 7))), ["Saved folders hidden whole in the last 14 nights: 7 of the 10 that may go without a person's word."]);
  const three = await away(v.slice(7, 11)); assert.deepEqual([three.hidden, three.held.length, inCopy(w, "vols/").length], [[], 1, 7 * 5]);
  const x = await peopled(), d = computers(x); d.turnOn(ANN, FA); d.save(FA, "one", 240); for (let i = 0; i < 2; i++) await x.day(hide); for (let i = 0; i < 6000; i++) await x.files.copier.add(`a/x/${i}/e.age`, Buffer.from("x")); await d.remove(ANN, FA); await x.day(hide); const r = await x.day(hide); assert.deepEqual([r.hidden, r.held.length], [[], 1]); assert.match(r.tell.join("\n"), /files of saved folders, 1 whole volume among them, would be hidden/);
});

test("a site without that store: the night says that nobody looked at its folders; a copier that can't reach the store stops", async () => {
  const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); const { folders } = w.s.buckets; delete w.s.buckets.folders;
  assert.match((await w.day()).tell.join(), /1 saved folder isn't copied: the night didn't look at its files/); assert.match((await w.back()).said.tell.join(), /1 saved folder of people's own computers isn't there: that night didn't look/);
  w.s.buckets.folders = folders; await w.night(); await w.hour(); delete w.s.buckets.folders; await assert.rejects(w.copy(), /this copier can't reach it/);
});

test("what each volume has in the bucket, once the night is finished: old versions, HEAD and uploads under way too, as of the second look", async () => {
  const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); c.save(FA, "two"); w.s.files.set(`up/${VA}/push1/0`, Buffer.alloc(777)); w.s.files.set(`up/${"w".repeat(26)}/push1/0`, Buffer.alloc(5));
  const sum = (m, ...p) => [...m].filter(([k]) => p.some((x) => k.startsWith(x))).reduce(([n, o], [, b]) => [n + b.length, o + 1], [0, 0]), { sizes } = await w.night(), of = (v) => [sizes.get(v).bytes, sizes.get(v).objects];
  assert.deepEqual(of(FA), sum(c.files, `vols/${FA}/`)); assert.deepEqual(of(VA), sum(w.s.files, `v/${VA}/`, `up/${VA}/`)); assert.deepEqual(of("w".repeat(26)), [5, 1]); assert.equal(sizes.size, 5);
  // (something deleted between the two looks isn't counted)
  const get = w.s.buckets.folders.get, [k] = Object.keys(c.of(FA)).filter((x) => x.includes("/data/")); w.s.buckets.folders.get = async (n) => { c.files.delete(k); return get(n); };
  const { sizes: then } = await w.night(); assert.deepEqual([then.get(FA).bytes, then.get(FA).objects], sum(c.files, `vols/${FA}/`));
  assert.equal((await w.night({ files: null })).sizes, null);
});

test("something beside the night compares each volume with what it has listed a second time, and its uploads right after; what it gives back is what the night says", async () => {
  const w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); w.s.files.set(`up/${VA}/push1/0`, Buffer.alloc(777)); const seen = new Map(), { looks } = await load("files.ts"), all = [];
  const beside = async (v, list) => { await list(); const l = await list(); seen.set(v, l.map((f) => f.key)); return l; };
  for await (const l of looks(w.s.buckets, new Set(), async () => {}, new Map(), beside)) all.push(l);
  assert.deepEqual([...seen.keys()].sort(), [VA, VA2, VB, FA].sort()); assert.deepEqual(seen.get(VA), [...[...w.s.files.keys()].filter((k) => k.startsWith(`v/${VA}/`)).sort(), `up/${VA}/push1/0`]); assert.deepEqual(seen.get(FA), Object.keys(c.of(FA)).sort());
  const plainly = []; for await (const l of looks(w.s.buckets, new Set(), async () => {})) plainly.push(l); assert.deepEqual(all, plainly); assert.ok(!JSON.stringify(all.filter((l) => l.volume)).includes("push1"));
  // (by the night too; and what it says of the files is read back from the store without the key, and only if it's as written)
  const n = await w.night({ beside, partBytes: 300 }), read = async () => { const r = []; for await (const l of n.lines()) r.push(l); return r; }, back = await read(); seen.clear(); assert.ok(n.list.files.parts.length > 2); assert.deepEqual(back.filter((l) => l.volume), all.filter((l) => l.volume));
  assert.deepEqual(new Set(back.filter((l) => l.place === "a/").flatMap((l) => l.files.map((f) => `a/${f[0]}`))), new Set([...w.s.shared.keys()].filter((k) => k.startsWith("a/")))); await w.night({ beside }); assert.equal(seen.size, 4); assert.equal((await w.night({ files: null })).lines, null);
  w.st.at.set(n.list.files.parts[1].name, Buffer.from("other")); await assert.rejects(read(), /is another one than its list names/); await assert.rejects(w.night({ beside: async () => { throw new Error("no list"); } }), /couldn't be looked at/);
  await assert.rejects((async () => { for await (const _ of looks(w.s.buckets, new Set(), async () => {}, new Map(), async () => { throw new Error("no list"); })); })(), /no list/);
});

const goneFile = (w, name, at = w.clock.now - 60_000, prefix = 0) => w.s.share.prepare("INSERT INTO files_gone VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET at = excluded.at").run(name, prefix, at === null ? null : Math.floor(at / 1000));
test("single files that people no longer share: hidden after two nights by the site's record of each, or of a closed account; not without it, nor while it only says that they are about to go", async () => {
  const hide = { copy: { mayHide: true } }, c = CAT.slice(0, 32), d = "d".repeat(32), w = await peopled();
  for (const n of ["named", "about", "unnamed", "stays"]) w.s.shared.set(`a/${c}/${n}`, Buffer.from(n)); for (const p of ["a", "s"]) for (const n of [1, 2]) w.s.shared.set(`${p}/${d}/${n}`, Buffer.from(p + n)); w.s.shared.set(`a/${d}e/1`, Buffer.from("another's"));
  await w.day(hide); await w.day(hide);
  for (const n of ["named", "about", "unnamed"]) w.s.shared.delete(`a/${c}/${n}`); goneFile(w, `a/${c}/named`); goneFile(w, `a/${c}/about`, null);
  for (const p of ["a", "s"]) { for (const n of [1, 2]) w.s.shared.delete(`${p}/${d}/${n}`); goneFile(w, `${p}/${d}/`, w.clock.now - 60_000, 1); } w.s.shared.delete(`a/${d}e/1`);
  const one = await w.day(hide), two = await w.day(hide); assert.deepEqual([one.hidden, two.held], [[], []]);
  assert.deepEqual(two.hidden.map((n) => n.slice(0, n.lastIndexOf("/"))), [`a/${c}/named`, `a/${d}/1`, `a/${d}/2`, `s/${d}/1`, `s/${d}/2`]);
  assert.deepEqual(two.tell, ["3 single files of the copy aren't in the site's bucket any more, and no record says that they were removed: their copies stay."]);
  // (what was written down for it goes too, the night after, for good; and it isn't among the files that are counted)
  assert.ok(inCopy(w, "hidden/").at(-1).endsWith("-5-0")); assert.equal(inCopy(w, "unshared/").length, 3); for (let i = 0; i < 2; i++) await w.day(hide); assert.deepEqual(inCopy(w, "unshared/"), []); assert.equal([...w.files.all].filter(([k]) => k.startsWith("unshared/")).flatMap(([, v]) => v).length, 3);
  for (const n of ["about", "unnamed", "stays"]) assert.equal(inCopy(w, `a/${c}/${n}/`).length, 1, n); assert.equal(inCopy(w, `a/${d}e/`).length, 1);
});
test("a word of a single file is for one deletion: files that come back make it void, also of a closed account; a later deletion counts; and it is remembered while nothing may be hidden", async () => {
  const hide = { copy: { mayHide: true } }, c = CAT.slice(0, 32);
  for (const all of [0, 1]) {
    const w = await peopled(), name = `a/${c}/k1`, was = w.s.shared.get(name), said = all ? `a/${c}/` : name, lies = () => inCopy(w, `${name}/`).length; await w.day(hide); await w.day(hide);
    w.s.shared.delete(name); goneFile(w, said, undefined, all); await w.day(hide);
    w.s.shared.set(name, was); await w.day(hide); w.s.shared.delete(name); for (let i = 0; i < 4; i++) assert.deepEqual((await w.day(hide)).hidden, [], `${all}: the site was put back, and it was lost later`); assert.equal(lies(), 1);
    goneFile(w, said, undefined, all); await w.day(hide); assert.equal(lies(), 0, "a later deletion");
  }
  // (it came back after the site had forgotten the word, or before the word was first read here; then it was lost)
  for (const forgot of [true, false]) {
    const w = await peopled(), name = `a/${c}/k1`, was = w.s.shared.get(name); await w.day(hide); await w.day(hide); goneFile(w, name);
    if (forgot) { w.s.shared.delete(name); await w.day(hide); w.s.share.exec("DELETE FROM files_gone"); w.s.shared.set(name, was); } await w.day(hide); w.s.shared.delete(name);
    for (let i = 0; i < 4; i++) assert.deepEqual((await w.day(hide)).hidden, []); assert.equal(inCopy(w, `${name}/`).length, 1);
  }
  // (deleted between the night's look at the files and its records)
  { let w, go = false; w = await peopled(async (what) => { if (go && what === `acct:${CAT}`) { go = false; w.s.shared.delete(`a/${c}/k1`); goneFile(w, `a/${c}/k1`, w.clock.now + 500); } }); await w.day(hide); go = true; await w.day(hide); await w.day(hide); await w.day(hide); assert.equal(inCopy(w, `a/${c}/k1/`).length, 0); }
  // (nothing may be hidden for a month, and the site forgets)
  { const w = await peopled(); await w.day(); await w.day(); w.s.shared.delete(`a/${c}/k1`); goneFile(w, `a/${c}/k1`); await w.day(); w.s.share.exec("DELETE FROM files_gone"); for (let i = 0; i < 3; i++) await w.day(); assert.equal(inCopy(w, `a/${c}/k1/`).length, 1); await w.day(hide); assert.equal(inCopy(w, `a/${c}/k1/`).length, 0); }
});
test("many files unshared in one night: held back like all others, until a person says yes; the notes about them aren't counted", async () => {
  const hide = { copy: { mayHide: true } }, c = CAT.slice(0, 32);
  for (const n of [200, 201]) {
    const w = await peopled(); for (let i = 0; i < n; i++) w.s.shared.set(`a/${c}/x${i}`, Buffer.from(`x${i}`)); await w.day(hide); await w.day(hide);
    for (let i = 0; i < n; i++) { w.s.shared.delete(`a/${c}/x${i}`); goneFile(w, `a/${c}/x${i}`); } await w.day(hide); const r = await w.day(hide); assert.deepEqual([r.hidden.length, r.held.length], n > 200 ? [0, 1] : [n, 0]);
    if (n === 200) { const e = await w.day(hide); assert.deepEqual([e.held, e.hidden.length, inCopy(w, "unshared/")], [[], 200, []]); }
  }
});

/** Which files are read from the site, by their names */
const reads = (w) => { const l = [], get = w.s.buckets.cloud.get; w.s.buckets.cloud.get = async (k) => { l.push(k); return get(k); }; return { take: () => l.splice(0).filter((k) => !k.endsWith("/HEAD")) }; };
test("a file counts as read while it lies in the site's bucket as it did when it was read; written anew, it's read again, and what is wrong with it then is said and costs the copy nothing", async () => {
  const w = await peopled(), all = [VA, VB, VA2].sort(), r = reads(w); assert.deepEqual((await w.day()).read, all); r.take();
  assert.deepEqual((await w.day()).read, all); assert.deepEqual(r.take(), [], "nothing was read twice");
  const pack = packs(w, VA)[0], was = w.s.files.get(pack), bad = Buffer.from(was); bad[bad.length >> 1] ^= 1;
  w.s.files.set(pack, Buffer.from(was)); const same = await w.day(); assert.deepEqual([same.read, same.added, same.tell], [all, 0, []]); assert.deepEqual(r.take(), [pack]);
  // (damaged at the site, for two nights: the copy's own is good, its HEAD is there, and it isn't said to be read)
  w.s.files.set(pack, bad); for (let i = 0; i < 2; i++) { const c = await w.day(); assert.deepEqual([c.whole, c.read, c.without], [all, all.filter((v) => v !== VA), []]); assert.deepEqual(c.tell, [`1 file in the site's bucket isn't what it was: its copy is as before: ${pack}.`]); assert.ok(r.take().includes(pack)); }
  assert.deepEqual(await (await w.back()).open(w.ann), copyOf(w.ann)); w.s.files.set(pack, Buffer.from(was)); assert.deepEqual((await w.day()).read, all); r.take(); assert.deepEqual((await w.day()).read, all); assert.deepEqual(r.take(), []);
  // (it can't be read: the same, but nobody can say what is wrong)
  w.s.files.set(pack, Buffer.from(was)); const get = w.s.buckets.cloud.get; w.s.buckets.cloud.get = async (k) => { if (k === pack) throw new Error("503"); return get(k); }; const c = await w.day(); w.s.buckets.cloud.get = get; assert.deepEqual([c.whole, c.read, c.tell], [all, all.filter((v) => v !== VA), []]);
  // (that night made again after it could be read: what it once wrote down stays, and the next night reads it)
  w.clock.now += DAY; assert.deepEqual((await w.copy()).read, all.filter((v) => v !== VA)); assert.deepEqual((await w.day()).read, all);
});
test("a night that can't be read any more, or a run that was cut short: what isn't known to have been read is read again", async () => {
  { const w = await peopled(), r = reads(w); await w.day(); r.take(); for (const k of [...w.st.at.keys()]) if (/^night\/0{11}1\/files-/.test(k)) w.st.at.set(k, Buffer.from("x")); const c = await w.day(); assert.equal(c.read.length, 3); assert.ok(r.take().length > 5); assert.match(c.tell.join(), /so the files of 3 volumes were read anew/); }
  // (the note couldn't be stored: no HEAD either)
  { const w = await peopled(); await w.day(); const pack = packs(w, VA)[0], bad = Buffer.from(w.s.files.get(pack)); bad[0] ^= 1; w.s.files.set(pack, bad); w.files.fail = (n) => n.startsWith("unread/"); const c = await w.day(); assert.deepEqual([c.whole.includes(VA), c.read.includes(VA)], [false, false]); assert.match(why(c, VA), /couldn't be stored/); }
});
test("a site that is shut, or doesn't say whether it is: nothing is copied; shut in the middle, nothing is hidden", async () => {
  const w = await peopled(), hide = { copy: { mayHide: true } }; await w.night();
  for (const shut of [async () => true, async () => undefined, async () => { throw new Error("503"); }]) { await assert.rejects(w.copy({ shut }), /the site is shut, or doesn't say that it isn't: nothing was copied/); assert.deepEqual([w.files.all.size, w.records.all.size], [0, 0]); }
  await w.day(hide); await w.day(hide); await w.s.remove(ANN, VA2); drop(w, VA2); await w.day(hide); let n = 0; const c = await w.day({ copy: { mayHide: true, shut: async () => n++ > 0 } }); assert.equal(n, 2); assert.deepEqual(c.hidden, []); assert.ok(left(w, VA2)); assert.match(c.tell.join(), /shut meanwhile/);
  // (open again after its records were put back: it holds deletions back for some days, and hiding waits for a clear no)
  for (const holds of [async () => true, async () => undefined, async () => { throw new Error("no answer"); }, undefined]) { const d = await w.copy({ mayHide: true, holds }); assert.deepEqual(d.hidden, []); assert.match(d.tell.join(), /holds deletions back/); } assert.ok(left(w, VA2));
  // (asked by the word itself: each of its answers has to say no)
  const told = (hold, at) => { let n = 0; return { key: COPIER.key, site: SITE, now: () => new Date(w.clock.now), post: async (b) => ({ answers: JSON.parse(Buffer.from(b).toString().split("\n").at(-1)).volumes.map((v) => ({ mark: "m", waits: true, copied: !!v.all })), ...(n++ === at || at === undefined ? hold : { hold: false }) }) }; };
  for (const say of [told({}), told({ hold: true }), told({ hold: "false" }), told({ hold: true }, 0), told({}, 1), { ...told({}), post: async () => { throw new Error("away"); } }]) { const d = await w.copy({ mayHide: true, holds: undefined, say }); assert.deepEqual(d.hidden, []); assert.match(d.tell.join(), /holds deletions back/); } assert.ok(left(w, VA2));
  assert.ok((await w.copy({ mayHide: true, holds: undefined, say: told({ hold: false }) })).hidden.length); assert.ok(!left(w, VA2));
});

const { writeFolder, copyFolders, hearFolder } = await load("folder.ts"), FC = folderOf(2);
/** One folder put away: the site's list of it, the copier's look for it, and the site's answer, by what it holds */
function away(w, c) {
  const held = new Map(), a = {
    held, words: [], right: new Map(), row: (v) => ({ ...w.s.share.prepare("SELECT * FROM host_drives WHERE volume = ?").get(v) }), head: (v) => sha(c.files.get(`vols/${v}/HEAD`)),
    write(who, v, more = {}) {
      w.st.now = () => new Date(w.clock.now); held.set(v, { head: a.head(v), here: false });
      return writeFolder({ buckets: w.s.buckets, volume: v, head: a.head(v), rows: async () => ({ account: who, drive: a.row(v), wraps: w.s.objects.get(`acct:${who}`).prepare("SELECT * FROM e2e_volume_wraps WHERE vid = ?").all(v).map((r) => ({ ...r })) }), store: w.st, lock, db: w.s.db, signingKey: OURS.key, site: SITE, now: () => new Date(w.clock.now), wait: async () => {}, ...more });
    },
    hear: (word, more = {}) => hearFolder({ keys: [good(COPIER.pub)], site: SITE, now: () => new Date(w.clock.now), shut: async () => false, here: async (v, head, read) => { const h = held.get(v); if (h?.head !== head) return false; h.read = read; return (h.here = true); }, ...more }, word),
    copy: (more = {}) => copyFolders({ buckets: w.s.buckets, nights: w.st, files: w.files.copier, records: w.records.copier, lock, hash: { md5 }, shut: async () => false, wait: async () => {}, right: a.right, say: { key: COPIER.key, site: SITE, now: () => new Date(w.clock.now), post: async (b) => { a.words.push(b); return a.hear(b); } }, ...more }),
  };
  return a;
}
const lost = (w, c) => { for (const m of [w.s.shared, w.s.files, c.files]) m.clear(); }, sorts = (x) => Object.fromEntries(Object.entries(x).sort()), inPlace = (r, v) => sorts(Object.fromEntries([...r.folders].filter(([k]) => k.startsWith(`vols/${v}/`))));

test("one folder ahead of the night: the site is lost before the next one, and it's back byte by byte, with its row, its small files and its password", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(BEN, FB); c.save(FB, "ben's"); await w.day(); w.clock.now -= DAY / 2;
  c.turnOn(ANN, FA); c.save(FA, "one"); c.save(FA, "two", 3); c.seal(ANN, FA, epochOf(w, ANN)); w.s.share.prepare("UPDATE host_drives SET grant_hash = 'way in' WHERE volume = ?").run(FA); c.turnOn(ANN, FC); c.save(FC, "no code");
  for (const v of [FA, FC]) assert.ok((await a.write(ANN, v)).number); assert.equal(a.held.get(FA).here, false);
  const did = await a.copy(); assert.deepEqual(did, { copied: [FA, FC], waits: [] }); assert.equal(a.held.get(FA).here, true); assert.equal(a.words.length, 2);
  assert.deepEqual(await a.copy(), { copied: [], waits: [] }); assert.equal(a.words.length, 2);
  const was = c.of(FA), small = Object.fromEntries([...c.files].filter(([k]) => k.startsWith("_sb/") && !k.startsWith("_sb/usage/"))); lost(w, c);
  const r = await w.back(); assert.deepEqual(r.said.damaged, []); assert.deepEqual(inPlace(r, FA), sorts(was)); for (const [k, b] of Object.entries(small)) assert.deepEqual(r.folders.get(k), b, k);
  const row = { ...r.dbs.get("db:share").prepare("SELECT account_id, host, grant_hash, put_back FROM host_drives WHERE volume = ?").get(FA) }; assert.deepEqual(row, { account_id: ANN, host: `host-${FA}`, grant_hash: null, put_back: null });
  const wraps = (db) => db.prepare("SELECT * FROM e2e_volume_wraps WHERE vid = ?").all(FA).map((x) => ({ ...x })); assert.equal(wraps(r.dbs.get(`acct:${ANN}`)).length, 1); assert.deepEqual(wraps(r.dbs.get(`acct:${ANN}`)), wraps(w.s.objects.get(`acct:${ANN}`)));
  assert.match(r.said.tell.join("\n"), new RegExp(`Folder ${FA} was put away after this night began`)); assert.match(r.said.tell.join("\n"), new RegExp(`can be opened only by their own computers, not with a recovery code: ${[FB, FC].sort().join(", ")}\\.`));
  assert.ok(![...w.records.all].some(([k, v]) => k.startsWith("folder/") && v.some((x) => x.bytes.includes("way in"))));
});

const { heldDo, isHeldNow, readHeld } = await load("../store/held.ts"), HOLD = "ab".repeat(16);
/** The store as held.ts asks it, over a map of names; and a folder that is held there, with the site's note of it (hostdrive/server.ts `noted`) */
const backend = (files) => { const etag = (b) => createHash("md5").update(b).digest("hex"); return {
  get: async (_, k) => { const b = files.get(k); return b ? { size: b.length, etag: etag(b), body: new Uint8Array(b) } : null; }, delete: async (_, k) => void files.delete(k),
  put: async (_, k, b, o) => { const was = files.get(k); if (o.ifNoneMatch ? was : o.ifMatch && (!was || etag(was) !== o.ifMatch)) return { ok: false }; files.set(k, Buffer.from(b)); return { ok: true }; } }; };
const holding = async (w, c, a, v, how, more = {}) => { const e = createHash("md5").update(c.files.get(`vols/${v}/HEAD`)).digest("hex"), of = { host: `host-${v}`, folder: "", account: a, created: 1, signs: true }, r = await heldDo(backend(c.files), { fence: async () => {}, unsettled: async () => 0 }, "sb", v, { do: how, hold: HOLD, ...(how === "hold" ? { head: e, of } : {}), ...more }, w.clock.now);
  assert.ok(r.held && !r.no, r.no); w.s.share.prepare("UPDATE host_drives SET held = ?, held_state = ?, held_n = ?, held_since = 1, held_head = ?, budget = 5 WHERE volume = ?").run(r.held.state === "ended" ? null : HOLD, r.held.state, r.held.n, r.held.sum, v); return r.held; };

test("a folder that is held: the store is lost and put back, and it's held as before, by a night and ahead of one; of two marks the later one counts", async () => {
  // (by the night)
  let w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "only here"); c.turnOn(ANN, FB); c.save(FB, "not held"); await holding(w, c, ANN, FA, "hold"); const final = await holding(w, c, ANN, FA, "final"), d = await w.day(); assert.ok(!d.tell.some((t) => /_sb/.test(t))); let was = c.of(FA); lost(w, c); let r = await w.back(), b = backend(r.folders);
  assert.deepEqual(inPlace(r, FA), sorts(was)); assert.deepEqual((await readHeld(b, "sb", FA)).held, final); assert.equal(await isHeldNow(b, "sb", FA), true); assert.equal(await isHeldNow(b, "sb", FB), false); assert.deepEqual({ ...r.dbs.get("db:share").prepare("SELECT held, held_state, held_n, held_head, budget FROM host_drives WHERE volume = ?").get(FA) }, { held: HOLD, held_state: "final", held_n: 2, held_head: sha(was[`vols/${FA}/HEAD`]), budget: null }); assert.ok(!r.said.tell.some((t) => /what holds them/.test(t)));
  // (its content isn't open to whoever reads the copy)
  assert.ok(![...w.files.all].some(([k, v]) => k.startsWith("_sb/held/") && v.some((x) => x.bytes.includes(ANN))));
  // (ahead of the night, the only word of it)
  w = await peopled(); c = computers(w); a = away(w, c); await w.day(); c.turnOn(ANN, FA); c.save(FA, "away"); c.seal(ANN, FA, epochOf(w, ANN)); const begun = await holding(w, c, ANN, FA, "hold"); await a.write(ANN, FA); assert.deepEqual(await a.copy(), { copied: [FA], waits: [] }); was = c.of(FA); lost(w, c); r = await w.back(); b = backend(r.folders);
  assert.deepEqual(inPlace(r, FA), sorts(was)); assert.deepEqual((await readHeld(b, "sb", FA)).held, begun); assert.equal(r.dbs.get("db:share").prepare("SELECT held FROM host_drives WHERE volume = ?").get(FA).held, HOLD);
  // (both have one: "final" came after the single folder's list, and before the night looked)
  w = await peopled(); c = computers(w); a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "away"); c.seal(ANN, FA, epochOf(w, ANN)); await holding(w, c, ANN, FA, "hold"); w.clock.now += 60_000; await a.write(ANN, FA); w.clock.now -= 60_000; await a.copy(); const later = await holding(w, c, ANN, FA, "final"); await w.day(); r = await w.back(); assert.match(r.said.tell.join(), /was put away after this night/); assert.deepEqual((await readHeld(backend(r.folders), "sb", FA)).held, later);
  // (…and the other way round: the night looked before it was final)
  w = await peopled(); c = computers(w); a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "away"); c.seal(ANN, FA, epochOf(w, ANN)); await holding(w, c, ANN, FA, "hold"); await w.day(); w.clock.now += 60_000; const last = await holding(w, c, ANN, FA, "final"); await a.write(ANN, FA); await a.copy(); r = await w.back(); assert.deepEqual((await readHeld(backend(r.folders), "sb", FA)).held, last);
});

test("a folder that is held, and its mark is lost in the copy: it's named before the site is opened; one that was taken back is held no more", async () => {
  let w = await peopled(), c = computers(w); c.turnOn(ANN, FA); c.save(FA, "only here"); await holding(w, c, ANN, FA, "hold"); await w.day(); w.files.lose(inCopy(w, `_sb/held/${FA}`)[0]); let r = await w.back(); assert.ok(r.said.volumes.includes(FA)); assert.equal(r.said.missing.length, 1); assert.match(r.said.tell.join("\n"), new RegExp(`Look at these before the site is opened: ${FA}\\. They were put away`));
  w = await peopled(); c = computers(w); c.turnOn(ANN, FA); c.save(FA, "one"); await holding(w, c, ANN, FA, "hold"); await w.day(); await holding(w, c, ANN, FA, "take", { from: "begun" }); c.save(FA, "two"); await w.day(); r = await w.back(); assert.equal(await isHeldNow(backend(r.folders), "sb", FA), false); assert.equal((await readHeld(backend(r.folders), "sb", FA)).held.state, "ended"); assert.ok(!r.said.tell.some((t) => /put away/.test(t)));
  // (deleted by its person: the mark goes from the copy with the folder)
  const hide = { copy: { mayHide: true } }; for (let i = 0; i < 3; i++) await w.day(hide); assert.equal(inCopy(w, `_sb/held/${FA}`).length, 2); for (const k of [...c.files.keys()]) if (k.startsWith("_sb/") && k.includes(FA)) c.files.delete(k); await c.remove(ANN, FA);
  const said = []; for (let i = 0; i < 3; i++) said.push(...(await w.day(hide)).tell); assert.deepEqual([inCopy(w, `_sb/held/${FA}`), inCopy(w, `vols/${FA}/`)], [[], []]); assert.ok(!said.some((t) => /isn't in the site's bucket|aren't in the site's bucket/.test(t)), said.join());
});

test("one folder ahead of the night: the next night takes it as any other, and an older list of it counts for nothing then", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); await w.day(); c.turnOn(ANN, FA); c.save(FA, "one"); await a.write(ANN, FA); await a.copy(); w.clock.now += 1000; c.save(FA, "two"); const d = await w.day(); assert.ok(d.whole.includes(FA)); assert.ok(!d.tell.some((t) => t.includes(FA)));
  const was = c.of(FA); lost(w, c); const r = await w.back(); assert.deepEqual(inPlace(r, FA), sorts(was)); assert.ok(!r.said.tell.some((t) => /put away/.test(t)));
  const old = await w.back({ night: 1 }); assert.equal(JSON.parse(old.folders.get(`vols/${FA}/HEAD`)).generation, 1);
});

test("one folder ahead of the night: taken back and saved again before the night looked at it: the night's, which is newer, with its row; but the older one if the copy hasn't all of the newer", async () => {
  for (const good of [true, false]) {
    const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "away"); w.clock.now += 60_000; await a.write(ANN, FA); w.clock.now -= 60_000; const then = c.of(FA); await a.copy();
    c.save(FA, "saved again"); w.s.share.prepare("UPDATE host_drives SET last_used = 77 WHERE volume = ?").run(FA); const now = c.of(FA), k = Object.keys(now).find((x) => x.includes("/data/") && !then[x]); if (!good) w.files.fail = (n) => n === k; await w.day(); w.files.fail = () => false;
    const r = await w.back(); assert.deepEqual(r.said.damaged, []); assert.deepEqual(inPlace(r, FA), sorts(good ? now : then)); assert.equal(r.dbs.get("db:share").prepare("SELECT last_used FROM host_drives WHERE volume = ?").get(FA).last_used, good ? 77 : null); assert.equal(/was put away after this night/.test(r.said.tell.join()), !good);
  }
});

test("one folder ahead of the night: a file that is gone or damaged at the site, or can't be stored: no word, it waits, the others go on; and later it's told once", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); for (const v of [FA, FB]) { c.turnOn(ANN, v); c.save(v, "x"); await a.write(ANN, v); }
  const k = Object.keys(c.of(FA)).find((x) => x.includes("/data/")), b = c.files.get(k), tries = [[() => c.files.delete(k), /was gone$/], [() => c.files.set(k, Buffer.from(b).fill(1)), /isn't what its name says$/], [() => { c.files.set(k, b); w.files.fail = (n) => n === k; }, /couldn't be stored in the copy$/]];
  for (const [i, [f, says]] of tries.entries()) { f(); const d = await a.copy(); assert.deepEqual(d.copied, i ? [] : [FB]); assert.equal(d.waits.length, 1); assert.match(d.waits[0].why, says); assert.equal(a.held.get(FA).here, false); assert.ok(!w.records.live("folder/000000000001/list.age")); }
  w.files.fail = () => false; assert.deepEqual(await a.copy(), { copied: [FA], waits: [] }); assert.equal(a.held.get(FA).here, true);
});

test("one folder ahead of the night: its word is for every file, read at the site for this very version: one that the copy has since an earlier save too; the next try reads only what wasn't right", async () => {
  for (const [how, f, says] of [["a byte of it changed", (b) => { b[0] ^= 1; return b; }, /isn't what its name says$/], ["cut short", (b) => b.subarray(1), /has another size$/], ["gone", () => null, /was gone$/]]) for (const which of ["old", "new"]) {
    const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "one", 3); await w.day(); const from0 = w.s.buckets.folders, old = new Set(Object.keys(c.of(FA))); c.save(FA, "two", 3); await a.write(ANN, FA);
    const pieces = Object.keys(c.of(FA)).filter((k) => k.includes("/data/") && old.has(k) === (which === "old")), k = pieces[1], good = c.files.get(k), got = [], sent = [], buckets = { ...w.s.buckets, folders: { list: (o) => from0.list(o), get: (n) => { got.push(n); return from0.get(n); } } }, files = { ...w.files.copier, add: (n, b) => { sent.push(n); return w.files.copier.add(n, b); } }, right = new Map(), copy = () => a.copy({ buckets, files, right });
    assert.equal(pieces.length, 3); const bad = f(Buffer.from(good)); if (bad) c.files.set(k, bad); else c.files.delete(k);
    for (let i = 0; i < 2; i++) { const d = await copy(); assert.deepEqual(d.copied, [], how); assert.match(d.waits[0].why, says); assert.ok(d.waits[0].why.startsWith(k.slice(`vols/${FA}/`.length))); } assert.equal(a.words.length, 0); assert.equal(a.held.get(FA).here, false);
    c.files.set(k, good); assert.deepEqual(await copy(), { copied: [FA], waits: [] }); assert.equal(a.held.get(FA).here, true); assert.equal(right.size, 0);
    // (what the word says that was read is what its computer makes of the store's own listing, by the names' bytes)
    const text = Object.entries(c.of(FA)).map(([n, b]) => [n.slice(`vols/${FA}/`.length), b]).sort(([x], [y]) => Buffer.compare(Buffer.from(x), Buffer.from(y))).map(([n, b]) => `${sha(b)} ${b.length} ${n}\n`), { from, word, ...read } = a.held.get(FA).read;
    assert.ok(text[0].endsWith(" HEAD\n") && text[1].endsWith(" repo/config\n")); assert.deepEqual(read, { hold: "", made: null, generation: null, sum: sha(text.join("")), files: text.length, bytes: Object.values(c.of(FA)).reduce((n, b) => n + b.length, 0), number: 1 }); assert.equal(from, new Date(w.clock.now).toISOString()); assert.deepEqual(word, a.words[0]);
    // (each was read, those of the earlier save too, and none that was right twice; sent again was none that the copy had)
    for (const n of Object.keys(c.of(FA))) assert.ok(got.includes(n), n); for (const n of got) if (n !== k) assert.equal(got.filter((x) => x === n).length, 1, n); assert.ok(!sent.some((n) => old.has(n)));
  }
});

test("one folder ahead of the night: the word names the hold; one that was taken back or is held anew, or its mark is gone, gets none, also in the middle; HEAD is read too", async () => {
  const go = async (change, when = "before") => {
    const w = await peopled(), c = computers(w), a = away(w, c), right = new Map(); c.turnOn(ANN, FA); c.save(FA, "x"); await holding(w, c, ANN, FA, "hold"); await a.write(ANN, FA); if (when === "before") await change(w, c);
    const from = w.s.buckets.folders; let n = 0; const buckets = { ...w.s.buckets, folders: { list: (o) => from.list(o), get: async (k) => { if (when === "middle" && k.includes("/data/") && !n++) await change(w, c); return from.get(k); } } }; return { w, c, a, right, d: await a.copy({ buckets, right }) };
  };
  const good = await go(() => {}); assert.deepEqual(good.d, { copied: [FA], waits: [] }); assert.equal(good.a.held.get(FA).read.hold, HOLD);
  const back = (w, c) => holding(w, c, ANN, FA, "take", { from: "begun" }), anew = async (w, c) => { await back(w, c); await holding(w, c, ANN, FA, "hold", { hold: "cd".repeat(16) }); }, dropped = (w, c) => c.files.delete(`_sb/held/${FA}`);
  for (const change of [back, anew, dropped]) for (const when of ["before", "middle"]) { const { a, d, right } = await go(change, when); assert.deepEqual(d, { copied: [], waits: [] }); assert.equal(a.words.length, 0); assert.equal(right.size, 0); assert.deepEqual(await a.copy(), { copied: [], waits: [] }); }
  // (a hold that is of another version than its list, or that had ended when the list was written)
  for (const change of [(w, c) => c.save(FA, "y"), back]) { const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "x"); await holding(w, c, ANN, FA, "hold"); await change(w, c); await a.write(ANN, FA); assert.deepEqual(await a.copy(), { copied: [], waits: [] }); assert.equal(a.words.length, 0); }
  // (held anew: its own list gets its own word)
  const x = await go(anew); await x.a.write(ANN, FA); assert.deepEqual(await x.a.copy(), { copied: [FA], waits: [] }); assert.deepEqual([x.a.held.get(FA).read.hold, x.a.held.get(FA).read.number], ["cd".repeat(16), 2]);
  for (const [f, says] of [[(w, c) => c.files.set(`vols/${FA}/HEAD`, Buffer.from("{}")), /^HEAD was changed$/], [(w, c) => c.files.delete(`vols/${FA}/HEAD`), /^HEAD was gone$/]]) { const { a, d } = await go(f, "middle"); assert.deepEqual(d.copied, []); assert.match(d.waits[0].why, says); assert.equal(a.words.length, 0); }
  // (a word that doesn't say what was read isn't one)
  const { w, a } = good, at = new Date(w.clock.now).toISOString(), read = { sum: sha("x"), files: 1, bytes: 1, from: at }, of = { hold: HOLD, made: 1, generation: null, written: true, read }, say = (more) => sign(COPIER.key, { v: 1, kind: "here", site: SITE, at, number: 1 }, JSON.stringify({ folder: FA, head: a.head(FA), ...of, ...more }));
  assert.equal(await a.hear(await say({})), true); assert.equal(await a.hear(await say({ hold: "", made: null })), true);
  for (const bad of [{ read: undefined }, ...[{ sum: "x" }, { files: -1 }, { bytes: "1" }, { from: "today" }, { from: new Date(w.clock.now + 1000).toISOString() }].map((x) => ({ read: { ...read, ...x } }))]) await assert.rejects(a.hear(await say(bad)), /doesn't say what was read/);
  for (const bad of [{ hold: "x" }, { hold: undefined }, { hold: "" }, { made: null }, { made: "1" }, { generation: undefined }, { generation: -1 }, { written: false }, { written: undefined }]) await assert.rejects(a.hear(await say(bad)), /doesn't say what holds it/);
});

test("one folder ahead of the night: the site gives no answer, or is shut: the word is sent again, and nothing is copied twice", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "x"); await a.write(ANN, FA); const say = { key: COPIER.key, site: SITE, now: () => new Date(w.clock.now) };
  await assert.rejects(a.copy({ shut: async () => { throw new Error("no"); } }), /is shut, or doesn't say/); assert.equal(w.files.log.length, 0);
  for (const post of [async () => { throw new Error("away"); }, async () => ({ ok: 1 })]) assert.equal((await a.copy({ say: { ...say, post } })).waits.length, 1);
  const n = w.files.log.length; assert.deepEqual((await a.copy()).copied, [FA]); assert.deepEqual(w.files.log.slice(n), ["here/000000000001"]); assert.equal(a.held.get(FA).here, true);
});

test("one folder ahead of the night: the word is only the copier's, for this site, fresh, while it's open; and only for the very version that is held", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "x"); await a.write(ANN, FA); const head = a.head(FA);
  const read = { sum: sha("x"), files: 1, bytes: 1, from: new Date(w.clock.now - 60_000).toISOString() }, all = (more) => ({ head, hold: "", made: null, generation: null, written: true, read, ...more });
  const word = (more = {}, text = all({ folder: FA }), key = COPIER.key) => sign(key, { v: 1, kind: "here", site: SITE, at: new Date(w.clock.now).toISOString(), number: 1, ...more }, JSON.stringify(text));
  for (const [x, says] of [[await word({}, undefined, OURS.key), /isn't the second copy's/], [await word({ site: "https://other.example" }), /isn't the second copy's/], [await word({ kind: "copied" }), /isn't the second copy's/], [await word({ at: new Date(w.clock.now - 11 * 60_000).toISOString() }), /too old/], [await word({}, all({ folder: VA })), /can't be read/], [await word({}, all({ folder: FA, head: undefined })), /can't be read/], [await word({}, all({ folder: FA, x: "x".repeat(5000) })), /longer/]]) await assert.rejects(a.hear(x), says);
  await assert.rejects(a.hear(await word(), { shut: async () => { throw new Error("no"); } }), /is shut/); assert.equal(await a.hear(await word({}, all({ folder: FA, head: sha("another") }))), false); assert.equal(await a.hear(await word({}, all({ folder: FB }))), false); assert.equal(a.held.get(FA).here, false); assert.equal(await a.hear(await word()), true);
});

test("one folder ahead of the night: the site writes none that isn't whole, has another version than the held one, or is to be deleted", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "x"); const none = async (more, says) => { await assert.rejects(a.write(ANN, FA, more), says); assert.ok(![...w.st.at.keys()].some((k) => k.startsWith("folder/"))); };
  await none({ head: sha("older") }, /another version than the one that is held/); await none({ lock: { ...lock, recipient: "public-2" } }, /public key isn't the one/);
  await none({ rows: async () => ({ account: ANN, drive: { ...a.row(FA), volume: FB }, wraps: [] }) }, /another folder's/); await none({ rows: async () => ({ account: ANN, drive: { ...a.row(FA), goes: 5 }, wraps: [] }) }, /its deletion was asked for/);
  const k = Object.keys(c.of(FA)).find((x) => x.includes("/snapshots/")), b = c.files.get(k); c.files.delete(k); await none({}, /can't be copied: its HEAD names repo\/snapshots/); c.files.set(k, b);
  const h = c.files.get(`vols/${FA}/HEAD`); a.head = () => sha(h); c.files.delete(`vols/${FA}/HEAD`); await none({}, /it has no HEAD/);
});

test("one folder ahead of the night: its list damaged, another's, or of a stranger's key: said, and the older one or the night's is taken", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "night"); const night = c.of(FA); await w.day(); w.clock.now -= DAY / 2; c.save(FA, "away"); const then = c.of(FA); await a.write(ANN, FA); await a.copy(); w.clock.now += 1000; c.save(FA, "away once more"); const last = c.of(FA); await a.write(ANN, FA); await a.copy();
  const same = async (want, says) => { const r = await w.back(); assert.deepEqual(inPlace(r, FA), sorts(want)); assert.match(r.said.tell.join("\n"), says); return r; }, L = (n) => `folder/${String(n).padStart(12, "0")}/list.age`, F = (n) => L(n).replace("list.age", "files");
  await same(last, /was put away after this night began/);
  w.records.damage(F(2)); await same(then, /One folder that was put away since that night can't be used: folder\/000000000002\/files is another one than its list names\./);
  w.records.damage(L(1), () => w.records.live(L(2)).bytes); const r = await same(night, /list\.age is of another number/); assert.ok(!r.said.tell.some((t) => /was put away after/.test(t)));
  const s = await peopled(), d = computers(s), e = away(s, d); await s.day(); s.clock.now -= DAY / 2; d.turnOn(ANN, FA); d.save(FA, "x"); await e.write(ANN, FA, { signingKey: COPIER.key }); await e.copy(); const x = await s.back(); assert.deepEqual(inPlace(x, FA), {}); assert.match(x.said.tell.join("\n"), /isn't signed by this site/);
});

test("one folder ahead of the night: a piece missing in the copy: the night's version, or it's named; an account or a place that isn't there: named", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "night"); const night = c.of(FA); await w.day(); w.clock.now -= DAY / 2; c.save(FA, "away"); c.turnOn(ANN, FC); c.save(FC, "only here"); for (const v of [FA, FC]) await a.write(ANN, v); await a.copy();
  for (const v of [FA, FC]) w.files.lose(Object.keys(c.of(v)).find((k) => k.includes("/data/") && !night[k]));
  const r = await w.back(); assert.deepEqual(inPlace(r, FA), sorts(night)); assert.match(r.said.tell.join("\n"), new RegExp(`Folder ${FA} can't be put back as it was put away on .* is missing in the copy\\. It is as this night has it\\.`)); assert.deepEqual(r.said.damaged.map((d) => d.volume), [FC]); assert.match(r.said.damaged[0].why, /is missing in the copy/); assert.ok(!r.folders.has(`vols/${FC}/HEAD`));
  const s = await peopled(), d = computers(s), e = away(s, d); d.turnOn(ANN, FA); d.save(FA, "x"); await s.day(); s.clock.now -= DAY / 2; d.turnOn(BEN, FB); d.save(FB, "y"); const row = e.row(FB);
  await e.write(BEN, FB, { rows: async () => ({ account: BEN, drive: { ...row, account_id: ANN, host: `host-${FA}` }, wraps: [] }) }); await e.copy(); const x = await s.back(); assert.match(x.said.damaged.find((q) => q.volume === FB).why, /another folder there/); assert.ok(x.said.volumes.includes(FA));
  d.turnOn(CAT, FC); d.save(FC, "z"); s.clock.now += 1000; for (const [account, id] of [[sha("nobody"), CAT], [CAT, "nobody"]]) { s.clock.now += 1000; await e.write(account, FC, { rows: async () => ({ account, drive: { ...e.row(FC), account_id: id }, wraps: [] }) }); await e.copy(); assert.match((await s.back()).said.damaged.find((q) => q.volume === FC).why, /its account isn't in this night/); }
});

const { handleCopy, poster, copyKeys, copyScheduled, copyStands } = await load("address.ts");
const { readSoon, writeSoon, stillRight } = await load("soon.ts");
test("one folder read while it still arrives: its pieces count once it's held, if they lie there as they lay; every other, HEAD and the configuration are read then", async () => {
  // (when each came to lie there, as the store says it)
  const go = async (between = () => {}, sees = true, late = () => {}) => {
    const w = await peopled(), c = computers(w), a = away(w, c), early = new Map(), got = [], sent = [], at = new Map(); c.turnOn(ANN, FA); c.save(FA, "one", 3); c.files.delete(`vols/${FA}/HEAD`);
    const b = w.s.buckets.folders; w.s.buckets.folders = { list: async (o) => { const p = await b.list(o); return { ...p, objects: p.objects.map((x) => ({ ...x, uploaded: at.get(x.key) ?? x.uploaded })) }; }, get: (n) => { got.push(n); return b.get(n); } };
    const files = { ...w.files.copier, add: (n, x) => { sent.push(n); return w.files.copier.add(n, x); } }, soon = (more = {}) => readSoon({ buckets: w.s.buckets, nights: w.st, files, hash: { md5 }, shut: async () => false, now: () => new Date(w.clock.now), wait: async () => {}, early, ...more });
    await writeSoon(w.st, FA, w.clock.now); const read = await soon(), first = [...got]; got.length = 0; w.clock.now += 60_000; c.save(FA, "two"); const t = { w, c, a, early, got, sent, at, soon, read, first }; await between(t); if (!sees) early.clear();
    await holding(w, c, ANN, FA, "hold"); await a.write(ANN, FA); await late(t); got.length = 0; t.d = await a.copy({ buckets: w.s.buckets, files, early }); return t;
  }, is = (k) => k.slice(`vols/${FA}/`.length), sure = (t) => { const text = Object.entries(t.c.of(FA)).map(([n, x]) => [is(n), x]).sort(([x], [y]) => (x < y ? -1 : 1)).map(([n, x]) => `${sha(x)} ${x.length} ${n}\n`).join(""), r = t.a.held.get(FA).read; assert.deepEqual(t.d, { copied: [FA], waits: [] }); assert.equal(r.sum, sha(text)); return r; };
  const t = await go(), r = sure(t); assert.equal(t.read, 6); assert.deepEqual(t.first.filter((k) => /config|HEAD/.test(k)), []); assert.equal(Date.parse(r.from), t.w.clock.now - 60_000); assert.equal(await t.soon(), 0);
  for (const k of Object.keys(t.c.of(FA))) assert.equal(t.got.includes(k), !t.first.includes(k), k); assert.ok(t.got.includes(`vols/${FA}/HEAD`) && t.got.includes(`vols/${FA}/repo/config`)); assert.equal(new Set(t.sent).size, t.sent.length);
  // (nothing read early: the same word, and all is read then)
  const none = await go(() => {}, false); assert.equal(sure(none).sum, r.sum); for (const k of Object.keys(none.c.of(FA))) assert.ok(none.got.includes(k));
  // (the next look reads only what came since)
  const twice = await go(async (x) => { assert.equal(await x.soon(), 3); assert.equal(await x.soon(), 0); }); sure(twice); assert.ok(!twice.got.some((k) => k.includes("/data/")));
  // (one written anew since, with the same bytes or with others)
  const one = (x) => Object.keys(x.c.of(FA)).find((k) => k.includes("/data/") && x.first.includes(k));
  const same = await go((x) => { x.k = one(x); x.at.set(x.k, new Date(x.w.clock.now)); }); sure(same); assert.ok(same.got.includes(same.k)); assert.equal(same.got.filter((k) => same.first.includes(k)).length, 1);
  const seen = await go(async (x) => { x.at.set(one(x), new Date(x.w.clock.now)); assert.equal(await x.soon(), 4); }); sure(seen); assert.ok(!seen.got.some((k) => k.includes("/data/")));
  // (one that came after the list was written isn't in its word)
  const after = await go(() => {}, true, async (x) => { x.files = Object.keys(x.c.of(FA)).length; const b = Buffer.from("late"); x.c.files.set(`vols/${FA}/repo/data/${sha(b).slice(0, 2)}/${sha(b)}`, b); await x.soon(); }); assert.equal(after.a.held.get(FA).read.files, after.files);
  const other = await go((x) => { x.k = one(x); const y = Buffer.from(x.c.files.get(x.k)); y[0] ^= 1; x.c.files.set(x.k, y); }); assert.deepEqual(other.d.copied, []); assert.match(other.d.waits[0].why, /isn't what its name says$/); assert.equal(other.a.words.length, 0);
  const gone = await go((x) => { x.k = one(x); x.c.files.delete(x.k); }); sure(gone); assert.ok(!gone.got.includes(gone.k));
  // (a bad piece, or a store that takes none, is nothing that was read; whom the site named long ago, or not at all, isn't looked at; nor after its time, or while the site is shut)
  const w = t.w, k = Object.keys(t.c.of(FA)).find((x) => x.includes("/data/")), good = t.c.files.get(k), y = Buffer.from(good); y[0] ^= 1; const n = Object.keys(t.c.of(FA)).length - 2;
  t.early.clear(); t.c.files.set(k, y); assert.equal(await t.soon(), n - 1); assert.ok(![...t.early.get(FA).sums.keys()].includes(is(k))); t.c.files.set(k, good); assert.equal(await t.soon(), 1);
  const s2 = new Map(); assert.equal(await t.soon({ early: s2, files: { ...w.files.copier, names: async function* () {}, add: async () => { throw new Error("no"); } } }), 0); assert.equal(s2.get(FA).sums.size, 0);
  let left = 2; assert.equal(await t.soon({ early: new Map(), go: () => left-- > 0 }), 1); for (const shut of [async () => true, async () => undefined]) assert.equal(await t.soon({ early: new Map(), shut }), 0);
  await assert.rejects(writeSoon(w.st, VA), /isn't a saved folder/); w.clock.now += DAY; assert.equal(await t.soon(), 0); assert.equal(t.early.size, 0);
});

test("one folder listed twice for one hold, as its first word was lost: a word for each list, and nothing is read or sent twice but HEAD and the configuration, for a day", async () => {
  const w = await peopled(), c = computers(w), a = away(w, c), early = new Map(); c.turnOn(ANN, FA); c.save(FA, "x", 2); await holding(w, c, ANN, FA, "hold"); await a.write(ANN, FA); await a.write(ANN, FA); const got = [], get = w.s.buckets.folders.get; w.s.buckets.folders.get = (n) => { got.push(n); return get(n); };
  assert.deepEqual(await a.copy({ early }), { copied: [FA, FA], waits: [] }); assert.equal(a.words.length, 2); assert.equal(a.held.get(FA).read.number, 2); const pieces = got.filter((k) => /\/(data|index|snapshots|keys)\//.test(k)); assert.equal(pieces.length, 5); assert.equal(new Set(pieces).size, 5); assert.equal(got.filter((k) => k.endsWith("/HEAD")).length, 2);
  const says = a.words.map((x) => { const { read } = JSON.parse(Buffer.from(x).toString().split("\n").at(-1)); return read.sum; }); assert.equal(says[0], says[1]);
  // (another folder, or a day later: read)
  got.length = 0; w.clock.now += DAY; const b = c.files.get(`_sb/held/${FA}`); assert.ok(b); await readSoon({ buckets: w.s.buckets, nights: w.st, files: w.files.copier, hash: { md5 }, shut: async () => false, now: () => new Date(w.clock.now), early, wait: async () => {} }); assert.equal(early.size, 0);
  await a.write(ANN, FA); await a.copy({ early }); assert.equal(got.filter((k) => k.includes("/data/")).length, 2);
});

test("one folder: its word waits for every piece to be in the copy now, whatever is remembered of it", async () => {
  for (const how of ["early", "again"]) {
    const w = await peopled(), c = computers(w), a = away(w, c), early = new Map(); c.turnOn(ANN, FA); c.save(FA, "x", 2);
    if (how === "early") { await writeSoon(w.st, FA, w.clock.now); assert.ok(await readSoon({ buckets: w.s.buckets, nights: w.st, files: w.files.copier, hash: { md5 }, shut: async () => false, now: () => new Date(w.clock.now), wait: async () => {}, early })); await holding(w, c, ANN, FA, "hold"); }
    else { await holding(w, c, ANN, FA, "hold"); await a.write(ANN, FA); await a.copy({ early }); }
    const k = [...w.files.all.keys()].find((n) => n.startsWith(`vols/${FA}/repo/data/`)), n = a.words.length; assert.ok(k); w.files.all.delete(k); await a.write(ANN, FA);
    w.files.fail = (x) => x === k; const d = await a.copy({ early }); assert.deepEqual(d.copied, []); assert.equal(a.words.length, n, how); w.files.fail = () => false;
    assert.deepEqual((await a.copy({ early })).copied, [FA]); assert.ok(w.files.all.has(k), how); assert.equal(a.words.length, n + 1);
  }
});

test("a folder named as about to go, again within the hour: once, and no error; one that couldn't be stored is", async () => {
  const w = await peopled(), of = () => [...w.st.at.keys()].filter((n) => n.startsWith("soon/")); await writeSoon(w.st, FA, w.clock.now); await writeSoon(w.st, FA, w.clock.now + 1000); assert.equal(of().length, 1); await writeSoon(w.st, FA, w.clock.now + 2 * 3600_000); assert.equal(of().length, 2);
  await assert.rejects(writeSoon({ ...w.st, add: async () => { throw new Error("no"); } }, FB, w.clock.now), /^Error: it couldn't be stored$/);
});

test("what the site says to the Worker that writes the records: yes or no, never an error", async () => {
  const { saySoon, sayHeld } = await load("away.ts"), asked = [], as = (f) => ({ RECORDS: { folderSoon: async (...x) => (asked.push(["soon", ...x]), f()), folderHeld: async (...x) => (asked.push(["held", ...x]), f()) } });
  for (const say of [saySoon, sayHeld]) { assert.equal(await say({}, FA), false); assert.equal(await say(as(() => true), FA), true); for (const no of [() => false, () => undefined, () => "yes", () => { throw new Error("no"); }]) assert.equal(await say(as(no), FA), false); }
  assert.deepEqual(asked.slice(0, 1).concat(asked.slice(5, 6)), [["soon", FA], ["held", FA]]);
});

const { folderSoon, folderHeld, readOnly, recordsOf } = await load("writer.ts");
test("the Worker that writes the records: a folder's list by its id alone, once for each hold as it is, signed by a key for nothing else, and nothing written among people's folders", async () => {
  const world = async () => {
    const w = await peopled(), c = computers(w), a = away(w, c), b = w.s.buckets.folders, wrote = [], logs = [], key = await pair(); c.turnOn(ANN, FA); c.save(FA, "x", 2); c.seal(ANN, FA, epochOf(w, ANN)); w.s.share.prepare("UPDATE host_drives SET folder = ? WHERE volume = ?").run("0a".repeat(16), FA); w.st.now = () => new Date(w.clock.now);
    // (as R2 gives it to a Worker: it could write)
    const folders = new Proxy(b, { get: (t, k) => (["list", "get"].includes(k) ? t[k] : (wrote.push(String(k)), undefined)) });
    const o = { db: w.s.db, folders, store: w.st, lock, signingKey: key.key, site: SITE, still: () => false, limit: async () => true, hash: async (x) => x, wraps: async (h, v) => w.s.objects.get(`acct:${h}`).prepare("SELECT * FROM e2e_volume_wraps WHERE vid = ?").all(v).map((r) => ({ ...r })), now: () => new Date(w.clock.now) };
    const t = { w, c, a, o, key, wrote, logs, lists: () => [...w.st.at.keys()].filter((n) => n.startsWith("folder/") && n.endsWith("list.age")).length, ask: async (f, v = FA, more = {}) => { const log = console.log; console.log = (x) => logs.push(x); try { return await f({ ...o, ...more }, v); } finally { console.log = log; } } }; return t;
  };
  const t = await world(), { w, c, a, ask } = t; assert.equal(await ask(folderHeld), false); assert.equal(t.lists(), 0);
  assert.equal(await ask(folderSoon), true); assert.equal(await ask(folderSoon), true); assert.equal([...w.st.at.keys()].filter((n) => n.startsWith("soon/")).length, 1); const log0 = t.logs.length; assert.equal(log0, 0);
  const before = [...c.files.keys()].length; await holding(w, c, ANN, FA, "hold"); assert.equal(await ask(folderSoon), false);
  // (first without what it needs of the account: a no, said in the log without a name)
  assert.equal(await ask(folderHeld, FA, { wraps: async () => { throw new Error(FA); } }), false); assert.deepEqual(t.logs, ['{"code":"records_held","person":false}']); assert.equal(t.lists(), 0);
  for (let i = 0; i < 3; i++) assert.equal(await ask(folderHeld), true); assert.equal(t.lists(), 1);
  // (the copier takes it like any other, and a restore opens it with this key, but not where it's known as a key for nights)
  a.held.set(FA, { head: a.head(FA) }); assert.deepEqual(await a.copy(), { copied: [FA], waits: [] }); assert.equal(JSON.parse(Buffer.from(a.words[0]).toString().split("\n").at(-1)).hold, HOLD);
  const { open } = await load("signed.ts"), n = [...w.st.at.keys()].find((x) => x.endsWith("list.age")), bytes = await decrypt(await w.st.get(n, 1 << 20)), as = (kinds) => open([{ ...good(t.key.pub), ...(kinds ? { kinds } : {}) }], { kind: "folder", site: SITE }, bytes);
  for (const k of [undefined, ["folder"], ["night", "folder"]]) { const l = JSON.parse((await as(k)).text); assert.deepEqual([l.volume, l.account, l.rows.wraps.length, l.rows.drive.volume], [FA, ANN, 1, FA]); } for (const k of [[], ["night"], ["here", "copied"]]) await assert.rejects(as(k), /signed by a key that isn't for "folder"/);
  // (final: once more, and no more)
  await holding(w, c, ANN, FA, "final"); for (let i = 0; i < 2; i++) assert.equal(await ask(folderHeld), true); assert.equal(t.lists(), 2);
  assert.deepEqual(t.wrote, []); assert.equal([...c.files.keys()].length, before + 1); assert.deepEqual(Object.keys(readOnly({ list() {}, get() {}, put() {}, delete() {} })), ["list", "get"]);
  // (what it says no to)
  for (const [what, change, more, v] of [["another form", () => {}, {}, "v_x' OR 1=1 --"], ["no text", () => {}, {}, { volume: FA }], ["My files", () => {}, {}, VA], ["none there", () => {}, {}, FB], ["shut or put back", () => {}, { still: () => true }], ["too many", () => {}, { limit: async () => false }],
    ["the folder that is always saved", (x) => x.w.s.share.exec("UPDATE host_drives SET folder = ''")], ["being deleted", (x) => x.w.s.share.exec("UPDATE host_drives SET deleting = 5")], ["to be deleted", (x) => x.w.s.share.exec("UPDATE host_drives SET goes = 5")], ["its account goes", (x) => x.w.s.share.exec("UPDATE accounts SET deleting = 5")],
    ["the row says held, the store doesn't", (x) => x.c.files.delete(`_sb/held/${FA}`)], ["the row knows another hold", (x) => x.w.s.share.exec(`UPDATE host_drives SET held = '${"cd".repeat(16)}'`)], ["the row knows another HEAD", (x) => x.w.s.share.exec(`UPDATE host_drives SET held_head = '${sha("z")}'`)], ["the row knows none", (x) => x.w.s.share.exec("UPDATE host_drives SET held = NULL")], ["the row changes meanwhile", (x) => { const f = x.o.wraps, l = x.o.db; let n = 0; x.o.db = { prepare: (q) => { if (/FROM host_drives/.test(q) && n++) x.w.s.share.exec("UPDATE host_drives SET held = NULL"); return l.prepare(q); } }; x.o.wraps = f; }], ["a mark that can't be read", (x) => x.c.files.set(`_sb/held/${FA}`, Buffer.from("{}"))], ["taken back", (x) => holding(x.w, x.c, ANN, FA, "take", { from: "begun" })], ["another HEAD", (x) => x.c.save(FA, "y")], ["a list being written", (x) => x.w.s.db.prepare("INSERT INTO meta (k, v) VALUES ('records_folder_writer', '99999999999999') RETURNING k").first()], ["the store of the records fails", (x) => { x.o.store = { ...x.w.st, add: async () => { throw new Error("no"); } }; }]]) {
    const x = await world(); await holding(x.w, x.c, ANN, FA, "hold"); await change(x); assert.equal(await x.ask(folderHeld, v ?? FA, more ?? {}), false, what); assert.equal(x.lists(), 0, what); assert.ok(!x.logs.join().includes("v_") && !x.logs.join().includes(ANN), what);
  }
  for (const [what, change, more] of [["shut", () => {}, { still: () => true }], ["too many", () => {}, { limit: async () => false }], ["to be deleted", (x) => x.w.s.share.exec("UPDATE host_drives SET goes = 5")]]) { const x = await world(); await change(x); assert.equal(await x.ask(folderSoon, FA, more), false, what); }
  // (what isn't a folder's id comes nowhere near the database)
  { const x = await world(); let n = 0; for (const v of ["v_x' OR 1=1 --", VA, "", null, { volume: FA }]) for (const f of [folderSoon, folderHeld]) assert.equal(await x.ask(f, v, { db: { prepare: () => { n++; throw new Error(); } } }), false); assert.equal(n, 0); }
  // (gone between the first look and the last)
  const y = await world(); await holding(y.w, y.c, ANN, FA, "hold"); assert.equal(await y.ask(folderHeld, FA, { limit: async () => { y.w.s.share.exec("UPDATE host_drives SET goes = 5"); return true; } }), false); assert.equal(y.lists(), 0);
});

test("a bucket as the records' store: a name is written once, a list is whole, and nothing larger than asked is taken", async () => {
  const at = new Map(), asked = [], b = { put: async (k, v, o) => { asked.push(o); if (at.has(k)) return null; at.set(k, v); return {}; }, get: async (k) => { const v = at.get(k); return v ? { size: v.length, arrayBuffer: async () => new Uint8Array(v).buffer } : null; }, head: async (k) => (at.has(k) ? { uploaded: new Date(5) } : null), list: async ({ prefix, cursor }) => { const l = [...at.keys()].filter((k) => k.startsWith(prefix)).sort(), i = Number(cursor ?? 0); return { objects: l.slice(i, i + 2).map((key) => ({ key })), truncated: l.length > i + 2, ...(l.length > i + 2 ? { cursor: String(i + 2) } : {}) }; } }, s = recordsOf(b);
  for (const n of ["a/1", "a/2", "a/3", "a/4", "a/5", "b"]) await s.add(n, Buffer.from(n)); await assert.rejects(s.add("b", Buffer.from("x")), /written once/); assert.deepEqual(asked[0], { onlyIf: { etagDoesNotMatch: "*" } });
  assert.deepEqual(await s.names("a/"), ["a/1", "a/2", "a/3", "a/4", "a/5"]); assert.equal(Buffer.from(await s.get("b", 1)).toString(), "b"); await assert.rejects(s.get("a/1", 2), /larger/); assert.equal(await s.get("c", 9), null); assert.deepEqual(await s.uploaded("b"), new Date(5)); await assert.rejects(s.uploaded("c"), /not there/);
  await assert.rejects(recordsOf({ ...b, list: async () => ({ objects: [], truncated: true }) }).names("a/"), /not listed whole/);
});

test("the address of the words: a whole night's and one folder's go from the copier to the site, and nothing else gets an answer", async () => {
  const w = await peopled(), c = computers(w), t = told(w, [VA]), a = away(w, c); c.turnOn(ANN, FA); c.save(FA, "x");
  const env = { COPY_KEY: COPIER.pub, SITE_ORIGIN: `${SITE}/`, SHARE_DB: w.s.db, SYNC_VOLUME: { idFromName: (n) => n, get: (n) => { assert.match(n, /^vol:/); return t.volume(n.slice(4)); } } }, now = () => new Date(w.clock.now);
  const here = async (v, head) => { const h = a.held.get(v); return h?.head === head && (h.here = true); }, seen = [], ask = (path, body, more = {}, e = env, o = { here, now }) => handleCopy(new Request(SITE + path, { method: "POST", body, ...more }), e, o);
  const net = async (url, init) => { seen.push([url, init.redirect]); return handleCopy(new Request(url, { method: init.method, body: init.body, headers: init.headers }), env, { here, now }); }, say = (what) => ({ key: COPIER.key, site: SITE, now, post: poster(SITE, what, net) });
  const d = await w.day({ copy: { say: say("copied") } }); assert.equal(d.told, 1); assert.equal(t.of(VA).copied, genOf(w, VA)); await a.write(ANN, FA); assert.deepEqual(await a.copy({ say: say("here") }), { copied: [FA], waits: [] }); assert.equal(a.held.get(FA).here, true);
  assert.deepEqual([...new Set(seen.map((x) => x.join()))], [`${SITE}/api/copy/v1/copied,error`, `${SITE}/api/copy/v1/here,error`]);
  const word = (more = {}, key = COPIER.key) => sign(key, { v: 1, kind: "here", site: SITE, at: now().toISOString(), number: 1, ...more }, JSON.stringify({ folder: FA, head: a.head(FA), hold: "", made: null, generation: null, written: true, read: { sum: sha("x"), files: 1, bytes: 1, from: now().toISOString() } })), H = "/api/copy/v1/here", C = "/api/copy/v1/copied", status = async (r) => (await r).status;
  assert.equal(await ask("/api/other", "x"), null); for (const [path, e, o] of [["/api/copy/v1/other"], [H, { ...env, COPY_KEY: undefined }], [H, { ...env, COPY_KEY: "x" }], [H, { ...env, SITE_ORIGIN: "" }], [H, env, { now }], [C, { ...env, SYNC_VOLUME: undefined }], [C, { ...env, SHARE_DB: undefined }]]) assert.equal(await status(ask(path, await word(), {}, e, o)), 404, path);
  assert.equal(await status(handleCopy(new Request(SITE + H), env, { here, now })), 405); assert.equal(await status(ask(H, new Uint8Array(4097))), 413); assert.equal(await status(ask(H, new Uint8Array(4097), { headers: { "content-length": "9" } })), 413); assert.equal(await status(ask(C, new Uint8Array((1 << 20) + 1))), 413);
  // (whoever has no key of the copier's reaches neither the database nor a folder)
  let asked = 0; const quiet = { ...env, SHARE_DB: { prepare() { asked++; throw new Error("asked"); } } }, no = { here: async () => { asked++; return true; }, now };
  for (const x of ["", "hello", await word({}, OURS.key), await word({ kind: "copied" }), await word({ site: "https://other.example" }), await word({ at: new Date(w.clock.now + 11 * 60_000).toISOString() })]) { const r = await ask(H, x, {}, quiet, no); assert.equal(r.status, 403); assert.deepEqual(await r.json(), { error: { code: "refused" } }); assert.equal(await status(ask(C, x, {}, quiet, no)), 403); } assert.equal(asked, 0);
  for (const [v, s] of [["1", 403], ["maybe", 403], ["0", 200], [" ", 200]]) assert.equal(await status(ask(H, await word(), {}, { ...env, SITE_SHUT: v })), s, v);
  assert.equal(await status(ask(H, await word(), {}, env, { now, here: async () => { throw new Error("the database is away"); } })), 503);
  // (another key while one takes the other's place)
  const next = await pair(); assert.equal(await status(ask(H, await word({}, next.key), {}, { ...env, COPY_KEY: `${COPIER.pub} ${next.pub}` })), 200); assert.equal(copyKeys(`${COPIER.pub} ${next.pub} ${next.pub}`).length, 0); assert.equal(copyKeys(`${COPIER.pub} x`).length, 0);
  // (a night's word, also one of which nothing has to be told, is written down; and once none has come for more than a day, the site says so itself)
  const heard = () => w.s.share.prepare("SELECT v FROM meta WHERE k = 'copy_word'").get()?.v, at = w.clock.now, look = (ms, e = env) => copyScheduled(e, at + ms), H1 = 3600_000, log = console.log; w.s.share.exec("DELETE FROM meta WHERE k = 'copy_word'"); console.log = () => {};
  try {
    await look(0, { ...env, COPY_KEY: "" }); await look(0, { ...env, SITE_SHUT: "1" }); assert.equal(heard(), undefined); await look(0); assert.equal(heard(), String(at)); await look(26 * H1); await assert.rejects(look(27 * H1), /^Error: the second copy has said nothing for 27 hours$/); await assert.rejects(look(50 * H1), /50 hours/); await look(50 * H1, { ...env, SITE_SHUT: "1" });
    const empty = () => sign(COPIER.key, { v: 1, kind: "copied", site: SITE, at: now().toISOString(), number: 1 }, JSON.stringify({ volumes: [], faults })); let faults = 0; w.clock.now += 49 * H1; for (const x of ["", await word({ kind: "copied" }, OURS.key), await word()]) assert.equal(await status(ask(C, x)), 403); assert.equal(heard(), String(at)); assert.deepEqual(await (await ask(C, await empty())).json(), { answers: [], hold: true }); assert.equal(heard(), String(at + 49 * H1)); await look(50 * H1);
    for (const [holds, says] of [[async () => false, false], [async () => true, true], [async () => undefined, true], [async () => { throw new Error("away"); }, true]]) assert.equal((await (await ask(C, await empty(), {}, env, { here, now, holds })).json()).hold, says);
    // (a time that can't be one: counted from the next look)
    for (const v of ["x", "", String(at + 90 * H1)]) { w.s.share.prepare("UPDATE meta SET v = ? WHERE k = 'copy_word'").run(v); await look(50 * H1); assert.equal(heard(), String(at + 50 * H1)); }
    // (a night that isn't whole names how much, and a person is told that and the silence, by mail, at most once a day; one that didn't go is sent the next time)
    const mails = []; let away = false; const post = { ...env, COPY_MAIL_FROM: "a@site.example", COPY_MAIL_TO: "b@site.example", COPY_MAIL: { send: async (m) => { if (away) throw new Error("away"); mails.push(m); } } };
    faults = 3; assert.equal(await status(ask(C, await empty())), 200); w.clock.now = at + 51 * H1; for (const bad of [undefined, -1, "3"]) { const was = faults; faults = bad; w.clock.now = at + 49 * H1; assert.equal(await status(ask(C, await empty())), 403); faults = was; }
    assert.deepEqual(await copyStands(env, at + 50 * H1), { heard: at + 49 * H1, hours: 1, faults: 3, bad: "the second copy is missing 3 volumes or files of the last night" }); assert.equal(await copyStands({ ...env, COPY_KEY: "" }), null);
    away = true; await assert.rejects(look(50 * H1, post), /away/); away = false; for (const h of [51, 52, 60]) await assert.rejects(look(h * H1, post), /missing 3 volumes/); assert.equal(mails.length, 1); await assert.rejects(look(76 * H1, post), /nothing for 27 hours/); assert.equal(mails.length, 2);
    assert.deepEqual([mails[1].from, mails[1].to, mails[1].subject], ["a@site.example", "b@site.example", `${SITE}/: the second copy needs a look`]); assert.match(mails[1].text, /has said nothing for 27 hours\./); assert.ok(!mails.some((m) => /v_|[0-9a-f]{32}/.test(m.text)));
    faults = 0; w.clock.now = at + 77 * H1; assert.equal(await status(ask(C, await empty())), 200); await look(78 * H1, post); assert.equal((await copyStands(env, at + 78 * H1)).bad, null); assert.equal(mails.length, 2);
  } finally { console.log = log; }
  const none = await peopled(), words = []; await none.day({ copy: { say: { key: COPIER.key, site: SITE, now, post: async (b) => { words.push(b); return { answers: [] }; } }, files: { ...none.files.copier, add: async (n, b) => { if (n.startsWith("v/")) throw new Error("no"); return none.files.copier.add(n, b); } } } }); assert.equal(words.length, 1); assert.equal(JSON.parse(Buffer.from(words[0]).toString().split("\n").at(-1)).faults, 3);
  // (what the copier takes for an answer)
  for (const r of [() => new Response("{}", { status: 503 }), () => new Response("x"), () => new Response("[" + " ".repeat(2 << 20) + "]"), () => { throw new Error("away"); }]) await assert.rejects(poster(SITE, "here", async () => r())(await word()));
  await assert.rejects(poster(SITE, "here", async () => new Response("{}", { status: 403 }))(await word()), /^Error: the site answered 403 to the copier's word$/);
});
