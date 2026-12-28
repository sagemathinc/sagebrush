// ci: web-sync.10 order=47
// What a push uploaded that ended without a commit is deleted by its volume (web/cloud/sync/volume.ts deleteLeft), against the real
// route in Miniflare: an hour after the last moment it could be uploaded or committed, and nothing else ever.
//
//   node web/cloud/sync/test-cloud-left.mjs
import { createHash } from "node:crypto";
import { buildEntry, startCloud } from "./test-harness.mjs";

const { CloudClient } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-client.ts")));
const account = (n) => `c1c1c1c1-0004-4c1c-8c1c-c1c1c1c1d1${n}`, [A, B, C, D, E, F, G, H, I, J, K] = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map(account);
let count = 0, failures = 0, made = 0;
function ok(cond, what) {
  count++;
  if (!cond) failures++;
  console.log(`${cond ? "ok  " : "FAIL"} ${what}`);
}
const sha = (b) => createHash("sha256").update(b).digest("hex"), b64 = (s) => Buffer.from(s).toString("base64");
const refused = (p) => p.then(() => null, (e) => e), MIN = 60_000, HOUR = 60 * MIN, DAY = 150_000;
const object = (n) => { const b = Buffer.alloc(n, 7); b.write(`object ${++made} `); return new Uint8Array(b); };
const h = await startCloud({ accounts: [A, B, C, D, E, F, G, H, I, J, K], cloud: true, bindings: { CLOUD_BYTES_A_DAY: String(DAY) } });
try {
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync"), objects = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
  const browser = async (a) => {
    const cookie = await h.signIn(a);
    return new CloudClient(h.url, { fetch: (u, init = {}) => h.fetchAt(h.url, u.slice(h.url.length), { ...init, headers: { ...(init.headers ?? {}), cookie, origin: h.url, ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}) } }) });
  };
  /** an account's volume, and a browser of it */
  const start = async (a) => {
    const c = await browser(a), { vid } = await c.createVolume({ sealed_meta: "sealed", config: b64("config"), key_commitment: "kc" }), vol = objects.get(objects.idFromName("vol:" + vid));
    return {
      c, vid, vol,
      up: async (push, by = c, ...bytes) => { for (const b of bytes) await by.putObject(vid, push, sha(b), b); },
      commit: (push, base, snap, packs = [], more = {}, by = c) => by.commit(vid, { push_id: push, base_generation: base, snapshot: sha(snap), index: [], packs: packs.map(sha), locator: null, declared_bytes: 1, on_conflict: "reject", ...more }),
      /** its uploads, by name; all the volume's without `push` */
      left: async (push = "") => { const out = []; for (let cursor; ; ) { const l = await bucket.list({ prefix: `up/${vid}/${push && push + "/"}`, cursor }); out.push(...l.objects.map((x) => x.key.split("/").pop())); if (!l.truncated) return out; cursor = l.cursor; } },
      /** its lease ended `ago`, and the volume's alarm goes off; when it next does, from now */
      ends: async (push, ago, how = {}) => { const now = Date.now(); await vol.testLateAlarm({ late: true }); await vol.testLeaseUntil({ push_id: push, expires: now - ago, ...how }); await vol.testLateAlarm({ late: false }); const at = await vol.testAlarmAt(); return at === null ? null : at - Date.now(); },
    };
  };

  // ---- given up: its client went, or never came back
  {
    const v = await start(A), first = object(500), pack = object(600), p0 = await v.c.push(v.vid, 0, { bytes: 1100 });
    await v.up(p0.push_id, v.c, first, pack);
    await v.commit(p0.push_id, 0, first, [pack]);
    const gone = await v.c.push(v.vid, 1, { bytes: 1000 }), lost = object(400);
    await v.up(gone.push_id, v.c, lost, pack);
    const live = await (await browser(A)).push(v.vid, 1, { bytes: 900 }).then((p) => p, (e) => e);
    ok(live.push_id && (await v.left(gone.push_id)).length === 2, "a push under way: what it uploaded is there");
    const next = await v.ends(gone.push_id, HOUR - MIN);
    ok((await v.left(gone.push_id)).length === 2 && next > 0 && next <= MIN, "its lease over for 59 minutes: an upload begun at the last moment may still come, so nothing is deleted yet; looked at again in a minute: " + next);
    // (begun in time, and slow)
    const late = object(300);
    await bucket.put(`up/${v.vid}/${gone.push_id}/${sha(late)}`, late);
    ok((await refused(v.commit(gone.push_id, 1, lost)))?.status === 410 && (await refused(v.up(gone.push_id, v.c, late)))?.status === 410, "…while a retry of it is refused already: it can't commit, nor upload");
    const young = await v.c.push(v.vid, 1, { bytes: 300 });
    await v.up(young.push_id, v.c, late);
    await v.vol.testLeaseUntil({ push_id: young.push_id, expires: Date.now() - MIN });
    await v.ends(gone.push_id, HOUR + MIN);
    ok(!(await v.left(gone.push_id)).length, "an hour after: all of it is deleted, what came late too");
    ok((await v.left(young.push_id)).length === 1, "…and nothing of a push that ended a minute ago");
    ok((await refused(v.commit(gone.push_id, 1, lost)))?.status === 410 && (await refused(v.up(gone.push_id, v.c, lost)))?.status === 410 && (await v.c.head(v.vid)).generation === 1, "a retry later still: refused, and what is committed is as it was");
    ok(Buffer.from(await v.c.read(v.vid, "data", sha(pack))).equals(Buffer.from(pack)) && Buffer.from(await v.c.read(v.vid, "snapshots", sha(first))).equals(Buffer.from(first)), "a pack that push had sent too, and that a commit named: read all the same");
    const again = await v.c.push(v.vid, 1, { bytes: 400 });
    await v.up(again.push_id, v.c, lost);
    ok((await v.commit(again.push_id, 1, lost)).generation === 2, "…and the browser's next push commits");
  }

  // ---- beside one that is under way, with the same bytes
  {
    const v = await start(B), b2 = await browser(B), same = object(700), snap = object(100), one = await v.c.push(v.vid, 0, { bytes: 700 }), two = await b2.push(v.vid, 0, { bytes: 800 });
    await v.up(one.push_id, v.c, same);
    await v.up(two.push_id, b2, same, snap);
    await v.ends(one.push_id, 2 * HOUR);
    ok(!(await v.left(one.push_id)).length && (await v.left(two.push_id)).length === 2, "another push under way has sent the same: its own stays");
    ok((await v.commit(two.push_id, 0, snap, [same], {}, b2)).generation === 1 && Buffer.from(await v.c.read(v.vid, "data", sha(same))).length === 700, "…and is committed");
  }

  // ---- refused: another browser was first
  {
    const v = await start(C), c2 = await browser(C), a = object(500), b = object(600), mine = await v.c.push(v.vid, 0, { bytes: 500 }), theirs = await c2.push(v.vid, 0, { bytes: 600 });
    await v.up(mine.push_id, v.c, a);
    await v.up(theirs.push_id, c2, b);
    await v.commit(theirs.push_id, 0, b, [], {}, c2);
    ok((await refused(v.commit(mine.push_id, 0, a)))?.status === 409, "a commit refused, for HEAD moved");
    await v.vol.testAlarm();
    ok((await v.left(mine.push_id)).length === 1 && (await refused(v.commit(mine.push_id, 0, a)))?.status === 409, "…a retry may still name what it sent: that stays while its lease lives");
    await v.ends(mine.push_id, 2 * HOUR);
    ok(!(await v.left(mine.push_id)).length && (await v.c.head(v.vid)).snapshot === sha(b), "…and is deleted once it is over; HEAD is the other's");
  }

  // ---- its answer lost: HEAD names what it sent
  {
    const v = await start(D), snap = object(500), pack = object(600), p = await v.c.push(v.vid, 0, { bytes: 1100 });
    await v.up(p.push_id, v.c, snap, pack);
    await v.vol.testLosePut({ suffix: "/HEAD" });
    const e = await refused(v.commit(p.push_id, 0, snap, [pack])), head = await v.c.head(v.vid);
    ok(e && head.generation === 1 && head.snapshot === sha(snap), "a commit that lands, its answer lost: " + e?.status);
    ok((await refused(v.commit(p.push_id, 0, snap, [pack])))?.status === 409, "…its retry finds HEAD moved");
    await v.ends(p.push_id, 2 * HOUR);
    const at = await v.c.head(v.vid);
    ok(!(await v.left(p.push_id)).length && at.generation === 1 && Buffer.from(await v.c.read(v.vid, "snapshots", at.snapshot)).equals(Buffer.from(snap)) && Buffer.from(await v.c.read(v.vid, "data", sha(pack))).equals(Buffer.from(pack)), "its uploads deleted: all that HEAD names is read, for those are copies of their own");
  }

  // ---- renewed: its lease goes on, 24 hours at most
  {
    const v = await start(E), a = object(500), p = await v.c.push(v.vid, 0, { bytes: 500 }), now = Date.now();
    await v.up(p.push_id, v.c, a);
    await v.ends(p.push_id, -10 * MIN, { started: now - 23 * HOUR });
    ok((await v.left(p.push_id)).length === 1, "a push of 23 hours, renewed: nothing of it is deleted");
    await v.ends(p.push_id, -10 * MIN, { started: now - 25 * HOUR - MIN });
    ok(!(await v.left(p.push_id)).length, "…one whose 24 hours ended an hour ago, whatever its last renewal said: deleted");
  }

  // ---- counted before it is deleted, and once; what a push that committed left is not this one's to delete
  {
    const v = await start(F), snap = object(1000), extra = object(2000), p = await v.c.push(v.vid, 0, { bytes: 3000 });
    await v.up(p.push_id, v.c, snap, extra);
    await v.commit(p.push_id, 0, snap, [], { leave: true });
    const q = await v.c.push(v.vid, 1, { bytes: 90_000 }), big = object(90_000);
    await v.up(q.push_id, v.c, big);
    await v.ends(q.push_id, 2 * HOUR);
    ok(!(await v.left(q.push_id)).length && (await v.left(p.push_id)).includes(sha(extra)), "what a push that did commit left there stays, for staging's own rule");
    const full = (await refused(v.c.push(v.vid, 1, { bytes: DAY })))?.full;
    ok(full?.what === "day" && full.used === 93_000, "what was deleted had been sent all the same: " + JSON.stringify(full));
  }

  // ---- a slow upload, whose push's lease is over: another push's end doesn't count it too early
  {
    const v = await start(I), old = await v.c.push(v.vid, 0, { bytes: 100 }), slow = await v.c.push(v.vid, 0, { bytes: 90_000 }), big = object(90_000);
    await v.vol.testLeaseUntil({ push_id: slow.push_id, expires: Date.now() - MIN });
    await v.ends(old.push_id, HOUR + MIN);
    await bucket.put(`up/${v.vid}/${slow.push_id}/${sha(big)}`, big);
    await v.ends(slow.push_id, HOUR + MIN);
    const full = (await refused(v.c.push(v.vid, 0, { bytes: 70_000 })))?.full;
    ok(!(await v.left(slow.push_id)).length && full?.what === "day" && full.used === 90_000, "an upload that arrives after its lease, and after another push's end: counted before it is deleted: " + JSON.stringify(full));
  }

  // ---- what can't be counted stays
  {
    const v = await start(J), a = object(8000), p = await v.c.push(v.vid, 0, { bytes: 8000 });
    await v.up(p.push_id, v.c, a);
    await v.vol.testFailCount();
    const next = await v.ends(p.push_id, 2 * HOUR);
    ok((await v.left(p.push_id)).length === 1 && next > 59 * MIN && next <= HOUR, "counting failed: what it uploaded stays, to be tried again in an hour: " + next);
    await v.vol.testSet({ k: "left_again", v: "0" });
    await v.vol.testAlarm();
    const full = (await refused(v.c.push(v.vid, 0, { bytes: DAY })))?.full;
    ok(!(await v.left(p.push_id)).length && full?.used === 8000, "…then counted, and deleted: " + JSON.stringify(full));
  }

  // ---- a locator's set, begun by a push that ended: free for the next one at once
  {
    const v = await start(K), own = { owner: "acct-left", device: "dev" }, vid = "k".repeat(26), vol = objects.get(objects.idFromName("vol:" + vid)), object = "set-" + "a".repeat(32), shard = Buffer.from("a shard"), shards = [{ shard: "00", sha256: sha(shard) }];
    await vol.create({ ...own, vid, sealed_meta: "m", config: b64("config"), key_commitment: "kc", key: b64("key") });
    const send = async () => {
      const { push_id } = (await vol.push({ ...own, base_generation: 0 })).ok;
      await bucket.put(`up/${vid}/${push_id}/${sha(shard)}`, shard, { sha256: sha(shard) });
      return { push_id, go: () => vol.locatorShards({ ...own, push_id, object, shards }) };
    };
    const one = await send();
    await vol.testFailCopy();
    ok((await one.go()).error?.status === 503, "a set's first shard isn't stored: the bucket failed");
    const during = await send();
    ok((await during.go()).error?.status === 409, "…while that push lives, the set is its own");
    await vol.testLeaseUntil({ push_id: one.push_id, expires: Date.now() - MIN });
    const r = await (await send()).go();
    ok(r.ok?.stored === 1, "…its lease over, the next push may write it: " + JSON.stringify(r));
    ok((await bucket.list({ prefix: `up/${vid}/${one.push_id}/` })).objects.length === 1 && v.vid, "…and what it had uploaded waits for its hour all the same");
  }

  // ---- many, and a bucket that fails
  {
    const v = await start(G), p = await v.c.push(v.vid, 0, { bytes: 5000 }), names = Array.from({ length: 1100 }, (_, i) => sha("n" + i));
    for (let i = 0; i < names.length; i += 100) await Promise.all(names.slice(i, i + 100).map((n) => bucket.put(`up/${v.vid}/${p.push_id}/${n}`, "x")));
    await v.vol.testFailDelete();
    const next = await v.ends(p.push_id, 2 * HOUR);
    ok((await v.left(p.push_id)).length === 1100 && next > 59 * MIN && next <= HOUR, "the bucket failed: nothing is forgotten, and it is tried again in an hour: " + next);
    await v.vol.testRestart().catch(() => {});
    const again = objects.get(objects.idFromName("vol:" + v.vid));
    await v.c.push(v.vid, 0, { bytes: 10 });
    await new Promise((r) => setTimeout(r, 1500));
    const still = (await again.testAlarmAt()) - Date.now();
    ok((await v.left(p.push_id)).length === 1100 && still > 58 * MIN && still <= HOUR, "…also after a restart, and with another push begun: " + still);
    await again.testSet({ k: "left_again", v: "0" });
    for (const { push_id } of await again.testPushes()) await again.testLeaseUntil({ push_id, expires: Date.now() - 2 * HOUR });
    const after = await again.testAlarm();
    ok(!(await v.left(p.push_id)).length && after === null, "…and then all 1,100 are deleted, and no alarm is left: " + after);
  }

  // ---- a volume that is being deleted is left to that
  {
    const v = await start(H), a = object(500), p = await v.c.push(v.vid, 0, { bytes: 500 });
    await v.up(p.push_id, v.c, a);
    await v.vol.testSet({ k: "deleting", v: "1" });
    await v.ends(p.push_id, 2 * HOUR);
    ok((await v.left(p.push_id)).length === 1, "a volume that is being deleted: its own delete sees to all of it");
    await v.vol.testSet({ k: "deleting", v: "deciding" });
    const next = await v.ends(p.push_id, 30 * MIN);
    ok(next > 29 * MIN && next <= 30 * MIN, "one that the sweep only looks at, and may keep: its alarm stays: " + next);
  }
} finally {
  await h.stop();
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
