// ci: web-sync.1 order=22
// The copier as it runs all the time (keeper.ts), with stand-ins for the site and the stores: what it does when, what a person hears
// and when, and what is left of it after a cut.
//   node --test web/cloud/records/test-keeper.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { OURS, SITE, bucketOf, load, lock, night, pair, site, store } from "./rig.mjs";

const { Keeper, fresh, keep, statusFrom, EVERY } = await load("keeper.ts"), { writeStanding } = await load("standing.ts"), { writeFolder } = await load("folder.ts"), { writeSoon } = await load("soon.ts"), COPIER = await pair();
const sha = (b) => createHash("sha256").update(b).digest("hex"), md5 = (b) => createHash("md5").update(b).digest("hex"), MIN = 60_000, HOUR = 60 * MIN, T0 = Date.parse("2026-01-01T03:00:00.000Z"), ANN = sha("ann"), F = `v_${"f".repeat(21)}a`;

/** A site with one account and one saved folder, and the two stores of the copy */
async function world() {
  const s = site(), st = store(), clock = { now: T0 }, folders = new Map(), w = { s, st, clock, folders, stands: "open", words: [], answers: true, down: () => false }; s.share.exec("PRAGMA foreign_keys = OFF"); await s.account(ANN); s.buckets.folders = bucketOf(folders); st.now = () => new Date(clock.now);
  const outside = () => { const all = new Map(); return { all, names: async function* (p) { for (const [n, b] of [...all]) if (n.startsWith(p)) yield { name: n, size: b.length }; }, add: async (n, b) => { if (w.down(n)) throw new Error("the store said no"); all.set(n, Buffer.from(b)); }, hide: async () => { throw new Error("hidden"); }, keeps: async () => true }; };
  w.files = outside(); w.records = outside();
  const put = (dir, b) => { const h = sha(b); folders.set(`vols/${F}/repo/${dir}${dir === "data/" ? `${h.slice(0, 2)}/` : ""}${h}`, Buffer.from(b)); return h; };
  w.save = (text) => { folders.set(`vols/${F}/repo/config`, Buffer.from("config")); put("keys/", "key"); put("data/", text); folders.set(`vols/${F}/HEAD`, Buffer.from(JSON.stringify({ snapshot: put("snapshots/", `s ${text}`), generation: 1, index: [put("index/", `i ${text}`)] }))); };
  s.share.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?, ?, 'h', 1)").run(F, ANN); w.save("one");
  w.away = () => writeFolder({ buckets: s.buckets, volume: F, head: sha(folders.get(`vols/${F}/HEAD`)), rows: async () => ({ account: ANN, drive: { ...s.share.prepare("SELECT * FROM host_drives").get() }, wraps: [] }), store: st, lock, db: s.db, signingKey: OURS.key, site: SITE, now: () => new Date(clock.now), wait: async () => {} });
  w.night = () => night(s, st, { files: s.buckets, now: () => new Date(clock.now), wait: async () => {} });
  const ask = async (qs) => qs.map((q) => { const r = s.share.prepare(q).all(); if (r[0]?.what === "number") r[0].ms = clock.now; return r; });
  w.hour = () => writeStanding({ ask, hash: async (x) => x, store: st, lock, db: s.db, signingKey: OURS.key, site: SITE });
  w.keeper = (status = fresh(clock.now), more = {}) => new Keeper({ buckets: s.buckets, nights: st, files: w.files, records: w.records, lock, hash: { md5 }, wait: async () => {}, look: async () => { if (w.stands === "throw") throw new Error("no"); return w.stands; }, key: COPIER.key, site: SITE, copied: async () => ({ answers: [] }), here: async (b) => { w.words.push(b); return w.answers; }, ...more }, status, () => clock.now);
  return w;
}
const has = (w, p) => [...w.records.all.keys()].filter((n) => n.startsWith(p)).length;

test("each of the three does its own: a folder with its word, the hour's list, and a night once, when it is finished", async () => {
  const w = await world(), k = w.keeper(), all = async () => { await k.folders(); await k.hours(); await k.night(); };
  await all(); assert.deepEqual([w.files.all.size, w.records.all.size, k.status.night.number], [0, 0, 0]); assert.deepEqual(k.alarms(), []);
  await w.away(); await k.folders(); assert.equal(w.words.length, 1); assert.equal(k.status.folders.copied, 1); assert.equal(has(w, "folder/"), 2);
  await w.hour(); await k.hours(); assert.equal(has(w, "standing/"), 1); assert.equal(has(w, "night/"), 0);
  w.clock.now += MIN; await w.night(); await k.night(); assert.equal(k.status.night.number, 1); assert.ok(has(w, "night/") > 2); assert.ok([...w.files.all.keys()].some((n) => n.startsWith(`heads/${F}/`)));
  const n = w.files.all.size, puts = [], add = w.files.add; w.files.add = async (x, b) => { puts.push(x); return add(x, b); }; await all(); assert.deepEqual(puts, []); assert.equal(w.files.all.size, n);
  // (what a night says for a person is heard until the next one)
  assert.match(k.alarms().join(), /^Night 1: 1 saved folder can't be opened with a recovery code/);
});

test("one that fails holds up no other; it's tried again, and a person hears after half an hour, not before; once it goes well, no more", async () => {
  const w = await world(), k = w.keeper(); await w.away(); await w.hour(); w.down = (n) => n.startsWith("vols/"); await k.folders(); await k.hours(); assert.equal(has(w, "standing/"), 1); assert.equal(k.status.folders.waits.length, 1);
  const since = k.status.folders.waits[0].since; w.clock.now += 29 * MIN; await k.folders(); assert.equal(k.status.folders.waits[0].since, since); assert.deepEqual(k.alarms(), []); w.clock.now += MIN; await k.folders(); assert.match(k.alarms().join(), /^Folder list 1 has waited for 30 minutes, and somebody waits for it: .* couldn't be stored in the copy\.$/);
  w.down = () => false; await k.folders(); assert.deepEqual(k.alarms(), []); assert.equal(w.words.length, 1);
  w.down = (n) => n.startsWith("standing/"); await w.hour(); await k.hours(); w.clock.now += 30 * MIN; await k.folders(); await k.hours(); assert.match(k.alarms().join(), /^Copying the hours' lists has failed for 30 minutes: standing\/\d+\.age couldn't be stored in the copy\.$/); w.down = () => false; await k.hours(); assert.deepEqual(k.alarms(), []);
  // (an error that isn't in our words is never passed on)
  w.st.names = async () => { throw new Error("secret words of a store"); }; await k.night(); assert.equal(k.status.night.failed.why, "the site's nights couldn't be listed"); assert.ok(!JSON.stringify(k.status).includes("secret"));
});

test("nothing comes from the site any more: said for the hours after three, for the night after 26; and a site whose nights went back is said", async () => {
  const w = await world(), k = w.keeper(); await w.hour(); await k.hours(); await w.night(); await k.night(); k.status.night.tell = []; w.clock.now += 3 * HOUR; await k.folders(); await k.hours(); assert.deepEqual(k.alarms(), ["No hour's list has come from the site for 3 hours."]);
  w.clock.now += 23 * HOUR; await k.folders(); await k.night(); assert.deepEqual(k.alarms(), ["No hour's list has come from the site for 26 hours.", "No night has been copied for 26 hours."]);
  await w.night(); await k.night(); assert.equal(k.status.night.number, 2); k.status.night.tell = []; assert.deepEqual(k.alarms(), ["No hour's list has come from the site for 26 hours."]);
  const l = w.keeper({ ...k.status, night: { ...k.status.night, number: 9 } }); await l.night(); assert.equal(l.status.night.number, 2); assert.match(l.alarms().join("\n"), /Night 2: The site's newest night is 2, and it was 9 before\./);
});

test("the site is shut: nothing is copied and nothing is late; it can't be said how it stands: nothing is copied, and that is heard after half an hour", async () => {
  const w = await world(), k = w.keeper(); await w.away(); await w.night(); await w.hour(); w.stands = "shut"; const all = async () => { await k.folders(); await k.hours(); await k.night(); };
  await all(); w.clock.now += 40 * HOUR; await all(); assert.deepEqual([w.files.all.size, w.records.all.size], [0, 0]); assert.deepEqual(k.alarms(), []); assert.equal(k.status.folders.failed, null);
  for (const [stands, says] of [["throw", "no answer"], ["it answers 502", "it answers 502"]]) { w.stands = stands; k.status.unclear = null; await all(); assert.deepEqual(k.alarms(), []); w.clock.now += 30 * MIN; await all(); assert.deepEqual(k.alarms(), [`For 30 minutes it can't be said whether the site is open (${says}): nothing is copied.`]); assert.equal(w.files.all.size, 0); }
  // (shut in the middle: that isn't our failure)
  w.stands = "open"; let n = 0; const m = w.keeper(fresh(w.clock.now), { look: async () => (w.stands = n++ ? "shut" : "open") }); await m.folders(); assert.equal(m.status.folders.failed, null); assert.equal(w.files.all.size, 0);
  w.stands = "open"; await all(); assert.equal(k.status.folders.copied, 1); assert.equal(k.status.night.number, 1);
});

test("a new start goes on from what was written down; what can't be read, or is of a time to come, begins anew", async () => {
  const w = await world(), k = w.keeper(); await w.night(); await k.night(); w.clock.now += HOUR; const s = statusFrom(JSON.stringify(k.status), w.clock.now); assert.deepEqual([s.night.number, s.night.since, s.night.tell.length, s.began], [1, T0, 1, w.clock.now]);
  let asked = 0; const l = w.keeper(s, { copied: async () => { asked++; return { answers: [] }; } }); const before = w.files.all.size; await l.night(); assert.equal(w.files.all.size, before); assert.equal(asked, 0);
  for (const bad of [null, "", "{", "[]", JSON.stringify({ ...k.status, v: 2 }), JSON.stringify({ ...k.status, night: { ...k.status.night, since: w.clock.now + 1 } }), JSON.stringify({ ...k.status, night: { ...k.status.night, number: "1" } }), JSON.stringify({ ...k.status, night: { ...k.status.night, tell: [1] } })]) assert.deepEqual(statusFrom(bad, w.clock.now), fresh(w.clock.now), String(bad));
  // (without it the night is copied once more, and that changes nothing)
  const m = w.keeper(); await m.night(); assert.equal(m.status.night.number, 1); assert.equal(w.files.all.size, before);
});

test("the three go on beside each other: a night that takes long holds up no folder, and each comes again in its own time", async () => {
  const at = { folders: [], hours: [], night: [] }; let now = 0, wake = []; const sleep = (ms) => new Promise((r) => wake.push([now + ms, r])), k = Object.fromEntries(Object.keys(at).map((n) => [n, async () => { at[n].push(now); if (n === "night" && !now) await sleep(25 * MIN); }]));
  let stop = false, wrote = 0; const end = keep(k, { after: async () => void wrote++, stop: () => stop, sleep, now: () => now });
  while (now < 61 * MIN) { for (let i = 0; i < 20; i++) await null; wake.sort((a, b) => a[0] - b[0]); const [t, r] = wake.shift(); now = t; r(); }
  stop = true; for (let i = 0; i < 20; i++) await null; for (const [, r] of wake) r(); await end;
  assert.ok(at.folders.length >= 60 && at.folders.every((t, i) => t === i * EVERY.folders)); assert.deepEqual(at.hours.slice(0, 6), [0, 10, 20, 30, 40, 50].map((x) => x * MIN)); assert.equal(at.night[1], 25 * MIN + 1000); assert.ok(wrote > at.folders.length + at.hours.length + at.night.length + 58);
  // (none comes to an end: how it stands is looked at all the same)
  let looked = 0, over = false; wake = []; const never = new Promise(() => {}); void keep({ folders: () => never, hours: () => never, night: () => never }, { after: async () => void looked++, stop: () => over, sleep: async (ms) => { assert.equal(ms, MIN); if (looked === 3) over = true; }, now: () => now });
  for (let i = 0; i < 30; i++) await null; assert.ok(looked >= 3);
});

test("a store that never answers the folders: heard after half an hour, and hours and nights go on; not while the site is shut", async () => {
  const w = await world(), k = w.keeper(), { get } = w.s.buckets.folders; await w.away(); await w.hour(); let hangs = true, asked = 0; w.s.buckets.folders.get = (n) => (hangs ? (asked++, new Promise(() => {})) : get(n)); void k.folders();
  while (!asked) await new Promise((r) => setImmediate(r)); w.clock.now += 29 * MIN; await k.hours(); assert.equal(has(w, "standing/"), 1); assert.deepEqual(k.alarms(), []); assert.equal(k.status.folders.failed, null);
  w.clock.now += MIN; assert.deepEqual(k.alarms(), ["Copying the folders that were put away hasn't come to an end for 30 minutes: a large one is on its way, or something doesn't answer."]);
  // (also over a new start; the time the site was shut doesn't count)
  assert.equal(new Keeper({}, { ...statusFrom(JSON.stringify(k.status), w.clock.now), site: "open" }, () => w.clock.now).alarms().length, 1);
  w.stands = "shut"; await k.hours(); assert.deepEqual(k.alarms(), []); w.stands = "open"; await k.hours(); assert.deepEqual(k.alarms(), []); w.clock.now += 30 * MIN; assert.equal(k.alarms().length, 1);
  hangs = false; await k.folders(); assert.deepEqual(k.alarms(), []); assert.equal(k.status.folders.copied, 1);
});

test("what doesn't go well is remembered over a new start, with since when", async () => {
  const w = await world(); await w.away(); let k = w.keeper(undefined, { here: async () => { throw new Error("secret"); } }); await k.folders(); assert.match(k.status.folders.waits[0].why, /^the site took no word$/);
  k.status.hours.failed = { since: T0, why: "x" }; k.status.night.failed = { since: T0, why: "y" }; w.clock.now += 20 * MIN; k = w.keeper(statusFrom(JSON.stringify(k.status), w.clock.now), { here: async () => { throw new Error("secret"); } }); await k.folders(); w.clock.now += 10 * MIN;
  assert.deepEqual(k.alarms(), ["Copying the hours' lists has failed for 30 minutes: x.", "Copying the night has failed for 30 minutes: y.", "Folder list 1 has waited for 30 minutes, and somebody waits for it: the site took no word."]);
  k.status.unclear = T0; k.status.folders.failed = { since: T0, why: "z" }; const s = statusFrom(JSON.stringify(k.status), w.clock.now); assert.deepEqual([s.unclear, s.folders.failed, s.folders.waits], [T0, { since: T0, why: "z" }, k.status.folders.waits]);
  for (const bad of [{ ...k.status, folders: { ...k.status.folders, waits: [{ number: 1, since: w.clock.now + 1, why: "" }] } }, { ...k.status, shut: "0" }, { ...k.status, hours: { ...k.status.hours, failed: { since: T0, why: 1 } } }]) assert.deepEqual(statusFrom(JSON.stringify(bad), w.clock.now), fresh(w.clock.now));
});

test("a folder that is still arriving is read ahead, and that it can't be says nothing yet", async () => {
  const w = await world(), k = w.keeper(); await writeSoon(w.st, F, w.clock.now); await k.folders(); assert.equal(k.status.folders.early, 4); assert.deepEqual([k.status.folders.copied, w.words.length], [0, 0]);
  await w.away(); const get = w.s.buckets.folders.get, got = []; w.s.buckets.folders.get = (n) => { got.push(n); return get(n); }; await k.folders(); assert.equal(k.status.folders.copied, 1); assert.deepEqual(got.map((n) => n.slice(`vols/${F}/`.length)).sort(), ["HEAD", "repo/config"]); got.length = 0; await k.folders(); assert.deepEqual(got, []);
  const x = await world(), l = x.keeper(); await writeSoon(x.st, F, x.clock.now); x.down = () => true; await l.folders(); assert.equal(l.status.folders.failed, null); assert.equal(l.status.folders.early, 0);
});
