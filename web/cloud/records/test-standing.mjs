// ci: web-sync.1 order=18
// The hour's list of what stands (standing.ts), with stand-ins: what is on it, which one a restore uses, and what it says.
//   node --test web/cloud/records/test-standing.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { migrations } from "../share/migrations.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const load = async (f) => import(`data:text/javascript;base64,${Buffer.from(execFileSync("bun", ["build", join(here, f), "--format", "esm", "--target", "browser"], { encoding: "utf8" })).toString("base64")}`);
const { SHARES_MANY, fate, newestStanding, raiseNumber, shareHash, versionHash, writeStanding } = await load("standing.ts");
const { sign } = await load("signed.ts");
const pair = async () => { const k = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]); return { key: Buffer.from(await crypto.subtle.exportKey("pkcs8", k.privateKey)).toString("base64"), pub: Buffer.from(await crypto.subtle.exportKey("raw", k.publicKey)).toString("base64") }; };
const OURS = await pair(), OTHER = await pair(), SITE = "https://records.example";
// (the test's own "encryption": its bytes turned round)
const turn = async (b) => Uint8Array.from(b, (x) => x ^ 0x55), sha = (s) => createHash("sha256").update(s).digest("hex");
const hash = async (id) => sha("sagebrush-account\n" + id), T0 = Date.parse("2026-01-02T03:00:00.000Z"), hour = (n) => new Date(T0 + n * 3600_000);

function site() {
  const db = new DatabaseSync(":memory:"); for (const m of migrations()) db.exec(readFileSync(m.path, "utf8"));
  const at = new Map(), took = new Map(), store = { took, at, add: async (n, b) => { if (at.has(n)) throw new Error("there already"); at.set(n, b); took.set(n, s.clock); }, uploaded: async (n) => took.get(n) ?? s.clock, get: async (n) => at.get(n) ?? null, names: async (p) => [...at.keys()].filter((n) => n.startsWith(p)) };
  const s = {
    // (one transaction, as D1's batch is; the clock is the test's)
    db, store, clock: hour(0), ask: async (qs) => { db.exec("BEGIN"); const r = qs.map((q) => db.prepare(q).all()); db.exec("COMMIT"); if (r[0][0].what === "number") r[0][0].ms = s.clock.getTime(); return r; },
    account: (id, ...shares) => { db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?, 1, 1)").run(id); for (const c of shares) db.prepare("INSERT INTO collections (id, owner, title, created, updated) VALUES (?, ?, 't', 1, 1)").run(c, id); },
    write: (n = 0, more = {}) => (s.clock = hour(n), writeStanding({ ask: s.ask, hash, store, lock: { recipient: "public-1", fingerprint: sha("public-1"), encrypt: (_, b) => turn(b) }, db: { prepare: (q) => ({ first: async () => db.prepare(q).get() ?? null }) }, signingKey: OURS.key, site: SITE, ...more })),
    read: (n = 0, more = {}) => newestStanding({ store, decrypt: turn, keys: [{ publicKey: OURS.pub, from: hour(-99).toISOString(), ended: null }], site: SITE, names: [...at.keys()], now: hour(n), night: { at: hour(-9).toISOString(), ended: hour(-8).toISOString() }, ...more }),
  };
  return s;
}

test("on the list: accounts and shares as hashes, the blocked ones; not a closed account, a deleted share, or those of an account being emptied", async () => {
  const s = site(); s.account("ann", "c1", "c2"); s.account("ben", "c3"); s.account("eve", "c4"); s.account("zoe", "c5"); s.account("kim");
  s.db.exec("DELETE FROM collections WHERE id = 'c2'; UPDATE accounts SET disabled = 5 WHERE account_id = 'ben'; UPDATE accounts SET deleting = 5 WHERE account_id IN ('eve', 'zoe')");
  s.db.prepare("INSERT INTO tombstones VALUES (?, 5)").run(await hash("eve"));   // (closed; zoe only deletes what she shared)
  await s.write(); const { list, tell } = await s.read(), h = async (...ids) => (await Promise.all(ids.map(hash))).sort();
  const [ben] = await h("ben"); assert.deepEqual(list, { count: { accounts: 4, blocked: 1, shares: 2, taken: 0, refused: 0 }, accounts: (await h("ann", "ben", "kim", "zoe")).map((x) => [x, x === ben ? "blocked" : "open"]), shares: (await Promise.all(["c1", "c3"].map(shareHash))).sort().map((x) => [x, "open"]), end: "standing" }); assert.deepEqual(tell, []);
  assert.ok(![...s.store.at.values()].some((b) => Buffer.from(b).includes(list.accounts[0][0])));
});
test("by the list, a night's accounts and shares: open, blocked, or shut, and all still there; made within a minute of it, or after it: held; and the numbers", async () => {
  const s = site(); s.account("ann", "c1"); s.account("ben"); s.db.exec("UPDATE accounts SET disabled = 5 WHERE account_id = 'ben'"); await s.write(0);
  const { list, said } = await s.read(), t = T0 / 1000, made = async (f, l) => Promise.all(l.map(async ([id, created]) => ({ hash: await f(id), created }))), h = (f, ...ids) => Promise.all(ids.map(f));
  const f = fate(said, list, { accounts: await made(hash, [["ann", 1], ["ben", t + 90], ["gone", t - 61], ["same", t], ["new", t + 61]]), shares: await made(shareHash, [["c1", t], ["c2", t - 61], ["c3", t - 60], ["c4", t], ["c5", t + 60], ["c6", t + 9999], ["c7", undefined]]) });
  assert.deepEqual(f.accounts, { open: await h(hash, "ann"), blocked: await h(hash, "ben"), shut: await h(hash, "gone"), held: await h(hash, "same", "new") });
  assert.deepEqual(f.shares, { open: await h(shareHash, "c1"), taken: [], shut: await h(shareHash, "c2"), held: await h(shareHash, "c3", "c4", "c5", "c6", "c7") }); assert.deepEqual(f.ask, []);
  assert.deepEqual(f.numbers, ["Of the night's 5 accounts: 1 open, 1 blocked, 1 shut, 2 held for an admin.", "Of the night's 7 shares: 1 open, 0 taken down, 1 shut, 5 held for their owners. 0 of their versions were refused."]);
});
/** Migration 0030's columns, where the database hasn't them yet */
const withStates = (s) => { if (!s.db.prepare("SELECT 1 FROM pragma_table_info('versions') WHERE name = 'state'").get()) s.db.exec("ALTER TABLE versions ADD COLUMN state TEXT NOT NULL DEFAULT 'waiting'; ALTER TABLE collections ADD COLUMN taken_at INTEGER"); return s; };
test("a share that we took down, or a version that we refused, since the night: it stays so", async () => {
  const s = withStates(site()); s.account("ann", "c1", "c2", "c3"); s.account("zoe", "c4");
  const v = (c, hash, state) => s.db.prepare("INSERT INTO versions (collection, hash, owner, created, size, manifest_key, manifest_bytes, state) VALUES (?, ?, 'x', 1, 1, 'k', 1, ?)").run(c, hash, state);
  v("c1", "v0", "shown"); v("c2", "v1", "refused"); v("c2", "v2", "refused"); v("c2", "v3", "waiting"); v("c4", "v4", "refused");
  s.db.exec("UPDATE collections SET taken_at = 9 WHERE id = 'c3'; UPDATE accounts SET deleting = 5 WHERE account_id = 'zoe'");
  await s.write(0); const { list, said } = await s.read(), [c1, c2, c3] = await Promise.all(["c1", "c2", "c3"].map(shareHash)), no = (await Promise.all(["v1", "v2"].map((x) => versionHash("c2", x)))).sort();
  assert.deepEqual(list.count, { accounts: 2, blocked: 0, shares: 3, taken: 1, refused: 2 }); assert.deepEqual(new Map(list.shares.map((x) => [x[0], x.slice(1)])), new Map([[c1, ["open"]], [c2, ["open", no]], [c3, ["taken"]]]));
  const f = fate(said, list, { accounts: [], shares: [c1, c2, c3].map((hash) => ({ hash, created: 1 })) });
  assert.deepEqual([f.shares, f.refused, f.numbers[1]], [{ open: [c1, c2], taken: [c3], shut: [], held: [] }, no, "Of the night's 3 shares: 2 open, 1 taken down, 0 shut, 0 held for their owners. 2 of their versions were refused."]);
  // one of the two columns alone: no list
  for (const sql of ["ALTER TABLE collections DROP COLUMN taken_at", "ALTER TABLE versions DROP COLUMN state"]) { const h = withStates(site()); h.db.exec("DROP INDEX IF EXISTS versions_waiting; DROP INDEX IF EXISTS versions_refused; DROP INDEX IF EXISTS collections_taken"); h.db.exec(sql); await assert.rejects(h.write(0), /couldn't be read whole/); assert.equal(h.store.at.size, 0); }
});
test("a list that the store took more than a day from its signed time isn't used", async () => {
  const s = site(); s.account("ann"); await s.write(0); await s.write(1); const two = "standing/000000000002.age", at = hour(1).getTime(), DAY = 86_400_000;
  for (const [d, n] of [[DAY, 2], [-DAY, 2], [DAY + 1, 1], [-DAY - 1, 1]]) { s.store.took.set(two, new Date(at + d)); assert.equal((await s.read(1)).said.number, n, `${d}`); }
  assert.match((await s.read(1)).tell[0], /^List 2 is newer and can't be used: standing\/000000000002\.age is signed as of 2026-01-02T04:00:00\.000Z, and the store took it on .*, more than a day apart\.$/);
  for (const uploaded of [async () => { throw new Error("MARKER"); }, async () => null, async () => new Date(NaN)]) await assert.rejects(s.read(1, { store: { ...s.store, uploaded } }), (e) => /couldn't say when it took/.test(e.message) && !/MARKER/.test(e.stack));
});
test("the minute is counted in whole seconds, as the creations are: a list's time within a second doesn't shorten it", async () => {
  const t = T0 / 1000, h = sha("x"), of = (ms, created) => { const f = fate({ at: new Date(T0 + ms).toISOString() }, { accounts: [], shares: [] }, { accounts: [{ hash: h, created }], shares: [{ hash: h, created }] }), k = (o) => Object.keys(o).filter((x) => o[x].length).join(); return `${k(f.accounts)} ${k(f.shares)}`; };
  for (const ms of [0, 1, 100, 999]) assert.deepEqual([-61, -60, 0, 60, 61].map((d) => of(ms, t + d)), ["shut shut", "held held", "held held", "held held", "held held"], `${ms} ms`);
});
test("a list that is whole and far too short: a person is asked, with the numbers; an ordinary day asks nothing", async () => {
  const s = site(); await s.write(); const { list, said } = await s.read(), many = (n, k) => Array.from({ length: n }, (_, i) => ({ hash: sha(k + i), created: 1 }));
  assert.deepEqual(fate(said, list, { accounts: many(40, "a"), shares: many(7, "s") }).ask, ["The list shuts 40 of the night's 40 accounts. Is that right?", "The list shuts 7 of the night's 7 shares. Is that right?"]);
  assert.deepEqual(fate(said, list, { accounts: [], shares: [] }).ask, []);
  const of = (gone) => { const a = many(40, "a"), on = a.slice(gone).map((x) => x.hash).sort(); return fate(said, { accounts: on.map((h) => [h, "open"]), shares: on.map((h) => [h, "open"]) }, { accounts: a, shares: a }).ask.length; };
  assert.deepEqual([0, 1, 2, 3, 39, 40].map(of), [0, 0, 0, 2, 2, 2]); assert.equal(fate(said, list, { accounts: many(2, "a"), shares: [] }).ask.length, 1);
});
test("answers of another form are never signed, however many rows they have", async () => {
  const swap = (a, b) => (r) => { [r[a], r[b]] = [r[b], r[a]]; }, HEX = "a".repeat(64);
  const bad = { "accounts and shares exchanged": swap(1, 3), "closed and shares": swap(2, 3), "accounts as shares, with the ids": (r) => { r[3] = r[3].map((x, i) => ({ ...x, id: undefined, account_id: r[1][i].account_id })); }, "no blocked": (r) => { delete r[1][0].blocked; }, "blocked null": (r) => { r[1][0].blocked = null; }, "blocked as text": (r) => { r[1][0].blocked = "1"; },
    "no closed hash": (r) => { delete r[2][0].account_hash; }, "an id for a hash": (r) => { r[2][0].account_hash = "zoe"; }, "a share twice": (r) => { r[3][1] = r[3][0]; }, "an account twice": (r) => { r[1][1] = r[1][0]; }, "a closed one twice": (r) => { r[2][1] = r[2][0]; }, "an empty id": (r) => { r[3][0].id = ""; }, "a share too few": (r) => { r[3].pop(); }, "an account too few": (r) => { r[1].pop(); }, "a closed one too few": (r) => { r[2].pop(); },
    "no counts": (r) => { r[4] = []; }, "counts of nothing": (r) => { r[4] = [{ what: "counts" }]; }, "an answer too few": (r) => { r.pop(); }, "one too many": (r) => { r.push([]); }, "no number": (r) => { r[0] = []; }, "no time": (r) => { delete r[0][0].ms; }, "a number as a number": (r) => { r[0][0].v = 1; }, "another name": (r) => { r[1][0].what = "share"; }, "no taken": (r) => { delete r[3][0].taken; }, "taken as text": (r) => { r[3][0].taken = "1"; },
    "a refused one too many": (r) => { r[5].push({ what: "refused", collection: "c1", hash: "v" }); }, "a refused row of another kind": (r) => { r[5].push({ what: "share", collection: "c1", hash: "v" }); r[4][0].refused = 1; }, "a refused one of no share": (r) => { r[5].push({ what: "refused", collection: "c9", hash: "v" }); r[4][0].refused = 1; }, "a refused one too few": (r) => { r[4][0].refused = 1; }, "states since the first look": (r) => { const n = 1 - r[6][0].taken; r[6] = [{ what: "states", taken: n, state: n }]; }, "no word of the states": (r) => { r[6] = []; } };
  for (const [name, f] of Object.entries(bad)) {
    const s = site(); s.account("ann", "c1"); s.account("ben", "c2"); s.db.prepare("INSERT INTO tombstones VALUES (?, 5), (?, 5)").run(HEX, "b".repeat(64));
    await assert.rejects(s.write(0, { ask: async (q) => { const r = await s.ask(q); if (q.length > 1) f(r); return r; } }), /the hour's list wasn't written: the accounts and shares couldn't be read whole/, name); assert.equal(s.store.at.size, 0, name);
  }
  for (const h of [async () => "x", async () => HEX, async () => undefined]) { const s = site(); s.account("ann"); s.account("ben"); await assert.rejects(s.write(0, { hash: h }), /couldn't be read whole/); assert.equal(s.store.at.size, 0); }
});
test("two writers: one at a time; and one that was overtaken signs nothing", async () => {
  const s = site(); s.account("ann", "c1"); s.account("ben");
  let go, there; const wait = new Promise((r) => (go = r)), asked = new Promise((r) => (there = r)), slow = async (id) => { there(); await wait; return hash(id); };
  const first = s.write(0, { hash: slow }); await asked;
  await assert.rejects(s.write(1), /another one is being written/); assert.equal(s.store.at.size, 0);
  // (its place has run out while it still waits: another writes, and the first ends after it)
  s.db.exec("UPDATE meta SET v = '1' WHERE k = 'records_standing_writer'"); s.db.exec("DELETE FROM accounts WHERE account_id = 'ann'; DELETE FROM collections"); s.db.prepare("INSERT INTO tombstones VALUES (?, 5)").run(await hash("ann"));
  const was = crypto.subtle.sign, signed = []; crypto.subtle.sign = function (how, k, b) { signed.push(Buffer.from(b).toString().split("\n")[4]); return was.call(crypto.subtle, how, k, b); };
  try { assert.equal((await s.write(1)).number, 2); go(); await assert.rejects(first, /another one was begun meanwhile/); } finally { crypto.subtle.sign = was; }
  assert.deepEqual([signed, [...s.store.at.keys()]], [["2"], ["standing/000000000002.age"]]);
  const { said, list, tell } = await s.read(1); assert.deepEqual([said.number, list.accounts, list.shares, tell], [2, [[await hash("ben"), "open"]], [], []]);
  // (the place is given back, after a failure too, and only one's own)
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM meta WHERE k = 'records_standing_writer'").get().n, 0); await assert.rejects(s.write(2, { hash: async () => "x" })); await s.write(3);
  const late = s.write(4, { hash: async (id) => { s.db.exec("UPDATE meta SET v = '9999999999999' WHERE k = 'records_standing_writer'"); return hash(id); } }); await assert.rejects(late, /another one was begun meanwhile/); await assert.rejects(s.write(5), /another one is being written/);
});
test("a later number with an earlier time: the restore stops; numbers that are missing are named", async () => {
  const s = site(); await s.write(1); await s.write(0); await assert.rejects(s.read(2), /Lists 1 and 2 contradict each other/);
  const g = site(); for (let i = 0; i < 9; i++) await g.write(i); for (const n of [1, 3, 5, 6]) g.store.at.delete(`standing/00000000000${n}.age`);
  assert.deepEqual((await g.read(8)).tell, ["Missing between the lists: 3, 5 to 6. They were never finished, or were taken away."]);
  g.store.at.set("standing/000000000008.age", new Uint8Array([1])); assert.deepEqual((await g.read(8)).said.number, 9); assert.match((await g.read(8)).tell[0], /^List 8 is older and can't be used/);
});
test("the reader: what the store or the decryption says isn't passed on, nor what a signed list holds that isn't one", async () => {
  const s = site(); s.account("ann"); await s.write(0); await s.write(1); const no = async () => { throw new Error("MARKER"); };
  const r = await s.read(1, { store: { ...s.store, get: (n) => (n.endsWith("2.age") ? no() : s.store.get(n)) } }); assert.equal(r.said.number, 1); assert.deepEqual(r.tell, ["List 2 is newer and can't be used: standing/000000000002.age couldn't be read from the store."]);
  await assert.rejects(s.read(1, { decrypt: no }), (e) => /the restore stops here/.test(e.message) && !/MARKER/.test(e.stack));
  const h = [sha("1"), sha("2")].sort(), O = h.map((x) => [x, "open"]), C = { accounts: 2, blocked: 0, shares: 0, taken: 0, refused: 0 }, l = (o) => ({ count: C, accounts: O, shares: [], end: "standing", ...o }), B = [O[0], [h[1], "blocked"]];
  const cases = [[1, l({})], [1, l({ accounts: B, count: { ...C, blocked: 1 } })], [1, l({ shares: O, count: { ...C, shares: 2 } })], [1, l({ shares: [[h[0], "taken"], [h[1], "open", h]], count: { ...C, shares: 2, taken: 1, refused: 2 } })], [0, "MARKER"], [0, null], [0, []], [0, {}], [0, l({ shares: undefined })], [0, l({ shares: [["MARKER", "open"]], count: { ...C, shares: 1 } })], [0, l({ accounts: [O[1], O[0]] })], [0, l({ shares: [O[0], O[0]], count: { ...C, shares: 2 } })],
    // (short, or saying another number than it has, for each kind; without its end, or with more after it)
    [0, l({ accounts: [O[0]] })], [0, l({ accounts: B })], [0, l({ shares: [O[0]], count: { ...C, shares: 2 } })], [0, l({ count: { ...C, blocked: 1 } })], [0, l({ count: undefined })], [0, l({ end: undefined })], [0, l({ end: "MARKER" })], [0, { ...l({}), more: 1 }], [0, { end: "standing", ...l({}) }],
    // (an account without its state, or with another)
    [0, l({ accounts: h })], [0, l({ accounts: [O[0], [h[1]]] })], [0, l({ accounts: [O[0], [h[1], "closed"]] })], [0, l({ accounts: [O[0], [h[1], "open", 1]] })],
    ...[h[0], [h[0]], [h[0], "blocked"], [h[0], "open", []], [h[0], "open", "x"], [h[0], "open", ["x"]], [h[0], "open", [h[1], h[0]]], [h[0], "open", [h[0]], 1]].map((x) => [0, l({ shares: [x], count: { ...C, shares: 1, refused: Array.isArray(x[2]) ? x[2].length : 0 } })]),
    [0, l({ shares: [[h[0], "taken"]], count: { ...C, shares: 1 } })], [0, l({ shares: [[h[0], "open", [h[1]]]], count: { ...C, shares: 1 } })]];
  for (const [ok, x] of cases.map(([ok, x]) => [ok, x === "MARKER" ? x : JSON.stringify(x)])) {
    s.store.at.set("standing/000000000002.age", await turn(await sign(OURS.key, { v: 1, kind: "standing", site: SITE, at: hour(1).toISOString(), number: 2 }, x))); const r = await s.read(1); assert.equal(r.said.number, ok ? 2 : 1, x); if (!ok) assert.deepEqual(r.tell, ["List 2 is newer and can't be used: it isn't a list of what stands."]);
  }
});
test("the newest is used; older than two hours, or than the night, or of a time to come: it says so", async () => {
  const s = site(); s.account("ann"); await s.write(0); s.account("ben"); await s.write(1);
  const r = await s.read(3); assert.deepEqual([r.said.number, r.list.accounts.length, r.tell], [2, 2, []]);
  assert.match((await s.read(4)).tell.join(), /^The list is 3 hours old/); const by = async (ended) => (await s.read(1, { night: { at: hour(ended - 0.5).toISOString(), ended: hour(ended).toISOString() } })).ask;
  assert.match((await by(1.001)).join(), /^The list \(2026-01-02T04:00:00\.000Z\) is older than the night \(.*Go by it all the same\?$/); for (const h of [1, 0, -46.9]) assert.deepEqual(await by(h), []); assert.match((await by(-47.1)).join(), /is 2 days newer than the night .*Is this the night to put back\?$/);
  assert.match((await s.read(0)).tell.join(), /still to come/);
});
test("an older list in the newest one's place, one of another key, of dev, a night, a spoiled one: not used, and said; none left: the restore stops", async () => {
  const bad = [async (s) => s.store.at.get("standing/000000000001.age"), async (s) => { await s.write(1, { signingKey: OTHER.key }); }, async (s) => { await s.write(1, { site: "https://dev.records.example" }); }, async () => new Uint8Array([1, 2]),
    async () => turn(await sign(OURS.key, { v: 1, kind: "night", site: SITE, at: hour(1).toISOString(), number: 2 }, "{}"))];
  for (const [i, f] of bad.entries()) {
    const s = site(); s.account("ann"); await s.write(0); const b = await f(s); if (b) s.store.at.set("standing/000000000002.age", b);
    const r = await s.read(1); assert.equal(r.said.number, 1, `case ${i}`); assert.match(r.tell[0], /^List 2 is newer and can't be used: /);
    s.store.at.delete("standing/000000000001.age"); await assert.rejects(s.read(1), /the restore stops here\. List 2 is newer/);
  }
  await assert.rejects(site().read(), /the restore stops here/);
});
test("another public key, a failure outside: no list, and the error quotes nothing", async () => {
  const no = async () => { throw new Error("MARKER"); };
  for (const [i, f] of [() => ({ db: { prepare: () => ({ first: no }) } }), () => ({ db: { prepare: () => { throw new Error("MARKER"); } } }), () => ({ ask: no }), () => ({ hash: no }), () => ({ signingKey: "MARKER" }), () => ({ lock: { recipient: "public-2", fingerprint: sha("public-1"), encrypt: (_, b) => turn(b) } }), () => ({ lock: { recipient: "public-1", fingerprint: sha("public-1"), encrypt: no } }), (s) => ({ store: { ...s.store, add: no } })].entries()) {
    const s = site(); s.account("ann", "c1"); await assert.rejects(s.write(0, f(s)), (e) => !/MARKER|ann/.test(e.stack), `case ${i}`); assert.equal(s.store.at.size, 0);
  }
});
test("its numbers are its own: a night's don't jump because of the hours", async () => {
  const s = site(); await s.write(); await s.write();
  assert.deepEqual(s.db.prepare("SELECT k, v FROM meta").all().map((r) => [r.k, r.v]), [["records_standing", "2"]]);
});
test("the database put back to an earlier day: no number is signed again until it's raised; and an ended key's lists", async () => {
  const s = site(); s.account("ann"); for (let i = 0; i < 3; i++) await s.write(i);
  s.db.exec("UPDATE meta SET v = '1' WHERE k = 'records_standing'"); await assert.rejects(s.write(3), (e) => /its number, 2, isn't above the newest one's, 3\. A person must look today: if the database was put back/.test(e.message) && e.person === true); assert.equal(s.store.at.size, 3);
  await raiseNumber({ prepare: (q) => ({ first: async () => s.db.prepare(q).get() ?? null }) }, (await s.read(3)).said); assert.equal((await s.write(3)).number, 4);
  await assert.rejects(s.write(4, { store: { ...s.store, names: async () => { throw new Error("MARKER"); } } }), (e) => /couldn't be listed/.test(e.message) && !/MARKER/.test(e.stack));
  // (the old key's list 4, with a true time or an earlier one, isn't used; the new one's is)
  const old = (at) => ({ publicKey: OURS.pub, from: hour(-99).toISOString(), ended: { at: at.toISOString(), night: 99, standing: 3 } }), keys = [old(hour(9)), { publicKey: OTHER.pub, from: hour(3).toISOString(), ended: null }];
  const r = await s.read(4, { keys }); assert.equal(r.said.number, 3); assert.match(r.tell[0], /^List 4 is newer and can't be used: signed by a key that wasn't good then, or had ended/);
  await s.write(5, { signingKey: OTHER.key }); assert.equal((await s.read(5, { keys })).said.number, 6);
});
test("a list with 100,000 shares says that it needs another form, and is still written whole", async () => {
  const s = site(); s.account("ann"); const many = (n) => async (qs) => { const r = await s.ask(qs); if (qs.length < 2) return r; r[3] = Array.from({ length: n }, (_, i) => ({ what: "share", id: "c" + i, taken: 0 })); r[4][0].shares = n; return r; };
  // (the same hashes, made at once: a hundred thousand turns of waiting take seconds)
  const was = crypto.subtle.digest; crypto.subtle.digest = async (_, b) => new Uint8Array(createHash("sha256").update(b).digest()).buffer;
  try { assert.equal((await s.write(0, { ask: many(20) })).note, null); assert.match((await s.write(1, { ask: many(SHARES_MANY) })).note, /^The hour's list has 100000 shares: it needs another form/); } finally { crypto.subtle.digest = was; }
  assert.equal((await s.read(1)).list.count.shares, 100_000);
});
