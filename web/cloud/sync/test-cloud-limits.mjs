// ci: web-sync.8 order=246
// What an account may keep in Cloud and send to it (web/cloud/sync/cloud-limits.ts), against the real route in Miniflare: refused
// when a push begins, before anything is uploaded; two browsers never given the last of it both; each object counted once;
// a push that only deletes files let through beyond it, so far and no further, also where the account has far more than its
// room by now; and reading never refused.
//
//   node web/cloud/sync/test-cloud-limits.mjs
import { createHash } from "node:crypto";
import { buildEntry, startCloud } from "./test-harness.mjs";

const { CloudClient, CloudError } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-client.ts")));
const { AccountUse, VolumeUse, fullFor, limitsOf } = await import("data:text/javascript," + encodeURIComponent(buildEntry("cloud-limits.ts")));
const account = (n) => `c1c1c1c1-0003-4c1c-8c1c-c1c1c1c1d1${n}`, [A, B, C, D, E, F, G, H, I, K, L, M, N, O, P, Q, R, S, T, U, V, W] = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].map(account);
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex"), b64 = (s) => Buffer.from(s).toString("base64");
const hashOf = (id) => sha("sagebrush-account\n" + id);
const refused = (p) => p.then(() => null, (e) => e);
let made = 0;
const object = (n) => { const b = Buffer.alloc(n, 7); b.write(`object ${++made} `); return new Uint8Array(b); };
const STORED = 100_000, COMMITS = 20, DAY = 150_000, CONFIG = 12;
const h = await startCloud({ accounts: [A, B, C, D, E, F, G, H, I, K, L, M, N, O, P, Q, R, S, T, U, V, W], cloud: true, bindings: { CLOUD_STORED_BYTES: String(STORED), CLOUD_COMMITS_A_DAY: String(COMMITS), CLOUD_BYTES_A_DAY: String(DAY), CLOUD_DELETES_BYTES: "10000" } });
try {
  /** a browser of that account, signed in by itself */
  const browser = async (a) => {
    const cookie = await h.signIn(a);
    return new CloudClient(h.url, { fetch: (u, init = {}) => h.fetchAt(h.url, u.slice(h.url.length), { ...init, headers: { ...(init.headers ?? {}), cookie, origin: h.url, ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}) } }) });
  };
  const volume = async (c) => (await c.createVolume({ sealed_meta: "sealed", config: b64("x".repeat(CONFIG)), key_commitment: "kc" })).vid;
  let generation = 0;
  const objects = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), vol = (vid) => objects.get(objects.idFromName("vol:" + vid)), own = (a) => objects.get(objects.idFromName("own:" + hashOf(a)));
  const upload = async (c, vid, push, ...sizes) => { for (const n of sizes) { const b = object(n); await c.putObject(vid, push, sha(b), b); } };
  /** a push of a snapshot of `size` bytes, and of `also`, committed on `base` */
  const send = async (c, vid, base, size, { said = true, deletes = false, also = [] } = {}) => {
    const snap = object(size), bytes = size + also.reduce((n, b) => n + b.length, 0);
    const p = await c.push(vid, base, { ...(said ? { bytes } : {}), ...(deletes ? { deletes } : {}) });
    for (const b of [snap, ...also]) await c.putObject(vid, p.push_id, sha(b), b);
    generation = (await c.commit(vid, { push_id: p.push_id, base_generation: base, snapshot: sha(snap), index: [], packs: also.map(sha), locator: null, declared_bytes: 1, on_conflict: "reject" })).generation;
    return { ...p, snap };
  };

  // ---- bytes stored
  {
    const a = await browser(A), a2 = await browser(A), vid = await volume(a), pack = object(30_000);
    const p1 = await send(a, vid, 0, 10_000, { also: [pack] });
    ok(p1.stored === CONFIG && p1.stored_max === STORED, "a push is told what is stored and how much may be: " + JSON.stringify([p1.stored, p1.stored_max]));
    // (the same pack once more: one object there)
    const p2 = await send(a, vid, 1, 10_000, { also: [pack] });
    ok(p2.stored === CONFIG + 40_000, "…all that went up: " + p2.stored);
    const e = await refused(a.push(vid, 2, { bytes: 50_001 - CONFIG }));
    ok(e instanceof CloudError && e.status === 507 && e.code === "full" && e.full?.what === "stored" && e.full.used === CONFIG + 50_000 && e.full.max === STORED, "…an object stored twice counted once; and one byte more than there is room for is refused as the push begins: " + JSON.stringify([e?.status, e?.code, e?.full]));
    ok((await a.head(vid)).generation === 2 && Buffer.from(await a.read(vid, "data", sha(pack))).equals(Buffer.from(pack)), "…all of it still read");
    // (two browsers, each with room for its own: not for both)
    const first = await a.push(vid, 2, { bytes: 30_000 }), second = await refused(a2.push(vid, 2, { bytes: 30_000 }));
    ok(second?.full?.what === "stored", "what one browser is about to send isn't given to another: " + JSON.stringify(second?.full));
    ok((await a2.push(vid, 2, { bytes: 19_000 })).push_id.length === 26, "…what is left is");
    ok((await a.push(vid, 2, { bytes: 30_000 })).push_id !== first.push_id, "…and a browser that begins again isn't in its own way");
    // (no more than it said; the same object again is no more)
    const p = await a.push(vid, 2, { bytes: 1000 }), some = object(1000);
    await a.putObject(vid, p.push_id, sha(some), some);
    await a.putObject(vid, p.push_id, sha(some), some);
    const more = await refused(a.putObject(vid, p.push_id, sha(object(1)), object(1)));
    ok(more?.status === 413, "a push uploads no more than it said: " + more?.status);
    ok((await refused(a.push(vid, 2, { bytes: -1 })))?.status === 400 && (await refused(a.push(vid, 2, { bytes: 1.5 })))?.status === 400, "…which is a number of bytes");
  }

  // ---- a client that doesn't say how much: what there is room for
  {
    const b = await browser(B), vid = await volume(b);
    await send(b, vid, 0, 90_000, { said: false });
    const p = await b.push(vid, 1), some = object(9_000), more = object(2_000);
    await b.putObject(vid, p.push_id, sha(some), some);
    ok((await refused(b.putObject(vid, p.push_id, sha(more), more)))?.full?.what === "stored", "a client that doesn't say how much uploads what there is room for, no more");
    // ---- one that only deletes files, beyond it: a tenth
    const d = await send(b, vid, 1, 14_000, { deletes: true });
    ok(d.stored === CONFIG + 90_000 && generation === 2, "a push that only deletes files goes through beyond the limit: " + d.stored);
    ok((await refused(b.push(vid, 2)))?.status === 507 && (await refused(b.push(vid, 2, { bytes: 1 })))?.status === 507, "…nothing else does");
    ok((await refused(b.push(vid, 2, { bytes: 6_001, deletes: true })))?.full?.what === "stored", "…and it no further than a tenth");
    ok((await b.head(vid)).generation === 2, "…read all the same");
    // (what is the account's, whichever volume it is in)
    const other = await volume(b);
    ok((await refused(b.push(other, 0, { bytes: 1 })))?.full?.used === 2 * CONFIG + 104_000, "another volume of the account: the same limit");
    // (keys are no pushes: a new volume with its key file, and this one's key ids)
    ok((await b.createVolume({ sealed_meta: "s", config: b64("c"), key_commitment: "kc", key: b64("a key file") })).generation === 0, "…and a volume's key is stored all the same");
  }

  // ---- bytes sent a day: also those of a push that was never committed
  {
    const c = await browser(C), vid = await volume(c);
    for (const n of [60_000, 60_000]) { const p = await c.push(vid, 0, { bytes: n }), b = object(n); await c.putObject(vid, p.push_id, sha(b), b); }
    const e = await refused(c.push(vid, 0, { bytes: 30_001 }));
    ok(e?.status === 429 && e.code === "full" && e.full?.what === "day" && e.full.used === 120_000 && e.full.again_ms > 0 && e.full.again_ms <= 24 * 3600_000, "bytes sent in a day: refused, and when to try again: " + JSON.stringify([e?.status, e?.full]));
    ok((await c.push(vid, 0, { bytes: 30_000 })).stored === CONFIG, "…to the last one; and what was never committed isn't stored");
  }

  // ---- commits a day
  {
    const d = await browser(D), vid = await volume(d);
    for (let i = 0; i < COMMITS; i++) await send(d, vid, i, 50);
    const e = await refused(d.push(vid, COMMITS, { bytes: 50 }));
    ok(e?.status === 429 && e.full?.what === "commits" && e.full.used === COMMITS && e.full.max === COMMITS, "commits in a day: " + JSON.stringify([e?.status, e?.full]));
    for (let i = 0; i < 2; i++) await send(d, vid, COMMITS + i, 50, { deletes: true });
    ok(generation === COMMITS + 2 && (await refused(d.push(vid, COMMITS + 2, { bytes: 50, deletes: true })))?.full?.what === "commits", "…those that only delete files, a tenth more");
  }

  // ---- a volume from before anything was counted: counted at its first push
  {
    const e = await browser(E), vid = await volume(e);
    await send(e, vid, 0, 1_000, { also: [object(2_000)] });
    const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
    await ns.get(ns.idFromName("vol:" + vid)).testUncounted();
    const head = (await (await h.mf.getR2Bucket("CLOUD_BUCKET", "sync")).head(`v/${vid}/HEAD`)).size;
    ok((await e.push(vid, 1, { bytes: 1 })).stored === CONFIG + 3_000 + head, "a volume from before: what is there is counted");
    await send(e, vid, 1, 500);
    ok((await e.push(vid, 2, { bytes: 1 })).stored === CONFIG + 3_500 + head, "…and what comes after");
  }

  // ---- one account, two volumes: what one has done, or is about to do, counts for the other at once
  {
    const f = await browser(F), one = await volume(f), two = await volume(f);
    await send(f, one, 0, 60_000);
    const e = await refused(f.push(two, 0, { bytes: 50_000 }));
    ok(e?.status === 507 && e.full.used === 60_000 + 2 * CONFIG, "what was just committed to another volume: " + JSON.stringify([e?.status, e?.full]));
    const g = await browser(G), g2 = await browser(G), v1 = await volume(g), v2 = await volume(g2);
    ok((await g.push(v1, 0, { bytes: 60_000 })).push_id && (await refused(g2.push(v2, 0, { bytes: 60_000 })))?.status === 507, "two browsers, each with its own volume: not both given the last of it");
    // (sent and never committed, also once its lease has run out unheard of)
    const h1 = await browser(H), w1 = await volume(h1), w2 = await volume(h1), p = await h1.push(w1, 0, { bytes: 90_000 });
    await upload(h1, w1, p.push_id, 50_000, 40_000);
    const now = await refused(h1.push(w2, 0, { bytes: 70_000 }));
    await vol(w1).testEndLease({ push_id: p.push_id }); await own(H).testRunOut();
    const later = await refused(h1.push(w2, 0, { bytes: 70_000 }));
    ok(now?.full && later?.full?.what === "day" && later.full.used === 90_000 && (await h1.push(w2, 0, { bytes: 60_000 })).stored === 2 * CONFIG, "…sent to another volume today and never committed: " + JSON.stringify([now?.full, later?.full]));
    const i = await browser(I), x1 = await volume(i), x2 = await volume(i);
    for (let n = 0; n < COMMITS; n++) await send(i, x1, n, 50);
    ok((await refused(i.push(x2, 0, { bytes: 50 })))?.full?.what === "commits", "…and the day's commits");
  }

  // ---- two browsers of one volume
  {
    const a = await browser(K), b = await browser(K), vid = await volume(a);
    // (one that begins again leaves nothing behind)
    await a.push(vid, 0, { bytes: 40_000 }); await a.push(vid, 0, { bytes: 40_000 });
    ok((await b.push(vid, 0, { bytes: 30_000 })).push_id, "a browser that begins again: what it said first isn't kept for it");
    // (each of its pushes is asked for as if it were alone)
    {
      const c = await browser(P), v = await volume(c), l = []; for (let i = 0; i < 4; i++) l.push((await c.push(v, 0, { bytes: 40_000 })).push_id);
      const last = object(40_000), early = object(40_000);
      await c.putObject(v, l[3], sha(last), last);
      await c.putObject(v, l[0], sha(early), early); // (there is room for two)
      const third = await refused(c.putObject(v, l[1], sha(object(9)), object(9)));
      ok(third?.full?.what === "stored" && third.full.used === CONFIG + 80_000, "…and one from before asks again before it uploads: " + JSON.stringify(third?.full ?? third?.message));
      const at = (push, base, o) => ({ push_id: push, base_generation: base, snapshot: sha(o), index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" });
      await c.push(v, 0, { bytes: 40_000 }); // (…both of those wait again)
      const p6 = await (await browser(P)).push(v, 0, { bytes: 30_000 });
      const none = await refused(c.commit(v, at(l[3], 0, last)));
      ok(p6.push_id && none?.full?.what === "stored" && (await c.head(v)).generation === 0, "…and before it commits: " + JSON.stringify(none?.full ?? none?.message));
      await vol(v).testEndLease({ push_id: p6.push_id }); await vol(v).testHold({ name: "swap" });
      const commit = c.commit(v, at(l[3], 0, last)).catch((e) => e);
      while (!(await vol(v).testWaiting({ name: "swap" }))) await new Promise((r) => setTimeout(r, 20));
      const again = await refused(c.push(v, 0, { bytes: 70_000 }));
      await vol(v).testOpen({ name: "swap" });
      const done = await commit;
      ok(done.generation === 1 && again?.full?.what === "stored", "…one whose commit is under way is counted all the same: " + JSON.stringify([done.message ?? done.generation, again?.full]));
    }
    await send(b, vid, 0, 100);
    const lost = await a.push(vid, 0, { bytes: 40_000 }), o = object(40_000);
    await a.putObject(vid, lost.push_id, sha(o), o);
    const moved = await refused(a.commit(vid, { push_id: lost.push_id, base_generation: 0, snapshot: sha(o), index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" }));
    // (and what a commit has stored already isn't also still to come)
    const p = await a.push(vid, 1, { bytes: 40_000 }), kept = object(40_000);
    ok(moved?.status === 409 && (await b.push(vid, 1, { bytes: 30_000 })).push_id, "…nor after a commit that came too late");
    await a.putObject(vid, p.push_id, sha(kept), kept);
    await vol(vid).testHold({ name: "swap" });
    const commit = a.commit(vid, { push_id: p.push_id, base_generation: 1, snapshot: sha(kept), index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" });
    while (!(await vol(vid).testWaiting({ name: "swap" }))) await new Promise((r) => setTimeout(r, 20));
    const during = await b.push(vid, 1, { bytes: 30_000 }).catch((e) => e);
    await vol(vid).testOpen({ name: "swap" });
    ok(during.push_id && (await commit).generation === 2, "…and a commit under way counts what it has stored once: " + JSON.stringify(during.full ?? null));
    // (…one that came too late, begun again and committed: the first counts for nothing after that)
    {
      const c = await browser(Q), d = await browser(Q), v = await volume(c), o = object(40_000);
      const at = (push, base, x) => ({ push_id: push, base_generation: base, snapshot: sha(x), index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" });
      const first = await c.push(v, 0, { bytes: 40_000 });
      await c.putObject(v, first.push_id, sha(o), o);
      await send(d, v, 0, 100);
      const late = await refused(c.commit(v, at(first.push_id, 0, o))), next = await c.push(v, 1, { bytes: 40_000 });
      await c.putObject(v, next.push_id, sha(o), o);
      const done = await c.commit(v, at(next.push_id, 1, o)), now = await d.push(v, 2, { bytes: 30_000 }).catch((e) => e), full = await d.push(v, 2, { bytes: STORED - CONFIG - 40_100 }).catch((e) => e);
      ok(late?.status === 409 && done.generation === 2 && now.stored === CONFIG + 40_100 && full.stored === CONFIG + 40_100, "a commit that came too late, sent again and committed: stored once, and the first is no longer to come: " + JSON.stringify([late?.status, now.stored ?? now.full, full.stored ?? full.full]));
    }
    // (80,000 sent today: two that don't say how much can't both have what is left)
    const p1 = await a.push(vid, 2), p2 = await b.push(vid, 2);
    await upload(a, vid, p1.push_id, 25_000);
    await upload(b, vid, p2.push_id, 25_000);
    const e = await refused(upload(a, vid, p1.push_id, 25_000));
    ok(e?.status === 429 && e.full.what === "day" || e?.status === 507, "two clients that don't say how much: what one uploads isn't there for the other: " + JSON.stringify([e?.status, e?.full]));
  }

  // ---- what was sent today stays sent, whatever becomes of the push; and one refused at its commit is no commit to come
  {
    const at = (push, base, x) => ({ push_id: push, base_generation: base, snapshot: sha(x), index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" });
    const a = await browser(R), b = await browser(R), v = await volume(a), w = await volume(a), o = object(55_000);
    const lost = await a.push(v, 0, { bytes: 55_000 });
    await a.putObject(v, lost.push_id, sha(o), o);
    await send(b, v, 0, 100);
    const late = await refused(a.commit(v, at(lost.push_id, 0, o))), next = await a.push(v, 1, { bytes: 55_000 });
    await a.putObject(v, next.push_id, sha(o), o);
    await vol(v).testEndLease({ push_id: lost.push_id });
    await a.commit(v, at(next.push_id, 1, o));
    const e = await refused(b.push(w, 0, { bytes: 42_000 }));
    ok(late?.status === 409 && e?.full?.what === "day" && e.full.used === 110_100, "a push that came too late, its lease over before the next one is committed: its bytes were sent all the same: " + JSON.stringify([late?.status, e?.full]));
    const c = await browser(S), x = await volume(c), y = await volume(c), big = object(60_000), small = object(45_000), n = COMMITS - 2;
    for (let i = 0; i < n; i++) await send(c, x, i, 50);
    const p = await c.push(x, n, { bytes: 60_000 });
    await c.putObject(x, p.push_id, sha(big), big);
    const q = await c.push(x, n, { bytes: 45_000 }).catch((e) => e);
    if (q.push_id) await c.putObject(x, q.push_id, sha(small), small);
    const no = await refused(c.commit(x, at(p.push_id, n, big))), day = await refused(c.push(y, 0, { bytes: 50_000 })), one = await c.push(y, 0, { bytes: 1_500 }).catch((e) => e);
    ok(q.push_id && no?.full?.what === "stored" && day?.full?.what === "day" && day.full.used === 105_000 + 50 * n, "one refused at its commit: what it had sent stays sent: " + JSON.stringify([q.full ?? null, no?.full, day?.full]));
    ok(one.push_id && (await c.commit(x, at(q.push_id, n, small))).generation === n + 1, "…and it is no commit to come: the day's last two are for the others: " + JSON.stringify(one.full ?? null));
  }

  // ---- one of a browser's pushes runs out: that changes nothing for its others, and what it sent is counted first
  {
    const at = (push, base, x) => ({ push_id: push, base_generation: base, snapshot: sha(x), index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" });
    const begun = async (c, vid, n) => { const p = await c.push(vid, 0, { bytes: n }), o = object(n); await c.putObject(vid, p.push_id, sha(o), o); return { ...p, o }; };
    const over = (vid, p) => vol(vid).testEndLease({ push_id: p.push_id });
    const t = await browser(T), t1 = await volume(t), p1 = await begun(t, t1, 1_000), p2 = await t.push(t1, 0);
    await over(t1, p1);
    const room = await refused(upload(t, t1, p2.push_id, STORED));
    ok(room?.full?.what === "stored" && room.full.used === CONFIG, "an earlier push has run out: the next one's upload is held to what may be stored: " + JSON.stringify(room?.full ?? null));
    const u = await browser(U), u1 = await volume(u), q1 = await begun(u, u1, 1_000);
    await begun(u, u1, 80_000);
    const q3 = await u.push(u1, 0);
    await over(u1, q1);
    const day = await refused(upload(u, u1, q3.push_id, 75_000));
    ok(day?.full?.what === "day" && day.full.used === 81_000, "…and to the day's bytes, with those of the one that ran out: " + JSON.stringify(day?.full ?? null));
    const v = await browser(V), v1 = await volume(v), v2 = await volume(v), r1 = await begun(v, v1, 1_000), r2 = await begun(v, v1, 1_000);
    ok((await refused(v.push(v1, 0, { bytes: STORED })))?.full?.what === "stored", "(a third is refused: the second waits)");
    for (let i = 0; i < COMMITS; i++) await send(v, v2, i, 50);
    await over(v1, r1);
    const commits = await refused(v.commit(v1, at(r2.push_id, 0, r2.o)));
    ok(commits?.full?.what === "commits" && commits.full.used === COMMITS && (await v.head(v1)).generation === 0, "…and to the day's commits: " + JSON.stringify(commits?.full ?? null));
    const w = await browser(W), w2 = await browser(W), x = await volume(w), s1 = await begun(w, x, 90_000), s2 = await w2.push(x, 0);
    await over(x, s1);
    const same = await refused(upload(w2, x, s2.push_id, 70_000));
    ok(same?.full?.what === "day" && same.full.used === 90_000, "another browser's push to the same volume has run out: what it sent is counted before the next upload: " + JSON.stringify(same?.full ?? null));
    await upload(w2, x, s2.push_id, 60_000);
  }

  // ---- only a number that was counted refuses: where counting fails, or never answers, the push goes on, and that is logged
  await Promise.all([[L, "throws"], [M, "silent"]].map(async ([who, fault]) => {
    const a = await browser(who), vid = await volume(a), said = `the account's object ${fault === "throws" ? "throws" : "doesn't answer"}: `;
    await send(a, vid, 0, 80_000);
    const before = await refused(a.push(vid, 1, { bytes: 30_000 }));
    await own(who).testFault({ fault });
    const p = await send(a, vid, 1, 30_000).catch((e) => e), q = await send(a, vid, 2, 1_000, { said: false }).catch((e) => e);
    await own(who).testFault({ fault: "" });
    const after = await refused(a.push(vid, 3, { bytes: 1 }));
    ok(before?.full?.what === "stored" && p.push_id && p.stored === undefined && q.push_id && (await a.head(vid)).generation === 3, said + "a push it would have refused goes on, also of a client that doesn't say how much: " + JSON.stringify([before?.full, p, q].map((x) => x?.message ?? x?.push_id ?? x)));
    ok(after?.full?.what === "stored" && after.full.used === CONFIG + 111_000, "…and what went up meanwhile is counted once it answers: " + JSON.stringify(after?.full));
  }));
  {
    const n = await browser(N), vid = await volume(n);
    await send(n, vid, 0, 90_000);
    await vol(vid).testUncounted(); await own(N).testRunOut(); await vol(vid).testFault({ fault: "throws" });
    const p = await send(n, vid, 1, 20_000).catch((e) => e);
    await vol(vid).testFault({ fault: "" });
    const after = await refused(n.push(vid, 2, { bytes: 1 }));
    ok(p.push_id && (await n.head(vid)).generation === 2, "a volume's old numbers can't be read: its push goes on: " + (p.message ?? p.push_id));
    ok(after?.full?.what === "stored" && after.full.used > 110_000, "…and they are counted once they can be: " + JSON.stringify(after?.full));
    const o = await browser(O), w1 = await volume(o), w2 = await volume(o), q = await o.push(w1, 0, { bytes: 90_000 });
    await upload(o, w1, q.push_id, 90_000);
    await vol(w1).testEndLease({ push_id: q.push_id }); await own(O).testRunOut(); await vol(w1).testFault({ fault: "throws" });
    const went = await o.push(w2, 0, { bytes: 70_000 }).catch((e) => e);
    await vol(w1).testFault({ fault: "" });
    const then = await refused(o.push(w2, 0, { bytes: 70_000 }));
    ok(went.push_id && then?.full?.what === "day" && then.full.used === 90_000, "another volume can't say what its push that ran out has sent: that refuses nothing until it can: " + JSON.stringify([went.message ?? went.push_id, then?.full]));
  }

  // ---- the settings, and the numbers, by themselves
  {
    ok(JSON.stringify(limitsOf({})) === JSON.stringify({ stored: 50e9, commits: 20_000, day: 20e9, deletes: 1e9 }) && limitsOf({ CLOUD_STORED_BYTES: "7" }).stored === 7 && limitsOf({ CLOUD_STORED_BYTES: "lots" }).stored === 50e9, "the server's settings, and what holds without them");
    ok(limitsOf({ CLOUD_COMMITS_A_DAY: "0" }).commits === 0 && fullFor({ stored: 0, commits: 0, sent: 0 }, limitsOf({ CLOUD_COMMITS_A_DAY: "0" }), { stored: 0, sent: 0, for: "begins" }, false, 0)?.what === "commits", "…0 is none");
    const { DatabaseSync } = await import("node:sqlite"), day = 24 * 3600_000, J = JSON.stringify;
    const sql = () => { const db = new DatabaseSync(":memory:"); return { exec: (q, ...x) => { const s = db.prepare(q), rows = /^(SELECT|PRAGMA)/.test(q) ? s.all(...x) : (s.run(...x), []); return { toArray: () => rows }; } }; };
    const u = new AccountUse(sql()), told = (n, stored, commits, sent, on = 0, held = []) => ({ n, stored, commits, sent, day: on, held }), use = (now, held) => { const { pushes: _, ...x } = u.use(now, held); return x; };
    u.told("v1", told(2, 10, 1, 10)); u.told("v1", told(2, 10, 1, 10)); u.told("v1", told(1, 5, 0, 5));
    const late = use(5); u.told("v2", told(1, 1, 1, 1));
    const two = use(6), next = use(day + 1); u.told("v1", told(3, 30, 2, 20, 1));
    const then = use(day + 1); u.forget("v1"); u.told("v1", told(4, 30, 2, 20, 1));
    ok(J([late, two, next, then, use(day + 2)]) === J([{ stored: 10, commits: 1, sent: 10 }, { stored: 11, commits: 2, sent: 11 }, { stored: 11, commits: 0, sent: 0 }, { stored: 31, commits: 2, sent: 20 }, { stored: 1, commits: 2, sent: 20 }]), "told twice, told late, another volume, the next day, one deleted: " + J([late, two, next, then, use(day + 2)]));
    // ---- more stored than there is room for, once the room was made smaller, or none is left: nothing more goes up but
    // what deletes files: of that a tenth of what else is there, or a GB, counted since there was room
    const GB = 1e9, lim = (stored) => ({ stored, commits: 1e6, day: 1e15, deletes: GB });
    const account_ = (db = sql()) => {
      let w = new AccountUse(db), n = 0, until = 9; const has = {};
      const tell = (v, held = []) => ({ n: ++n, day: 0, commits: 0, sent: 0, stored: has[v].stored, deletes: has[v].deletes, held });
      const at = (v) => (has[v] ??= { stored: 0, deletes: 0 });
      return {
        has: (v, stored, told = true) => { at(v).stored = stored; if (told) w.told(v, tell(v)); },
        /** asked for: whether it has room; `then`: and stored */
        ask: (max, v, more, deletes, then = false) => { at(v); const p = "p" + n, r = w.ask(v, tell(v, [{ push: p, stored: more, sent: more, pushes: 1, until, deletes }]), p, { stored: more, sent: more, for: "begins" }, deletes, lim(max), 1).full?.what ?? "goes"; if (then && r === "goes") { has[v].stored += more; if (deletes) has[v].deletes += more; } if (then || r !== "goes") w.told(v, tell(v)); return r; },
        settle: (v) => w.told(v, tell(v)), gone: (v) => w.forget(v), again: () => { w = new AccountUse(db); },
      };
    };
    const s = account_(); s.has("v", 60 * GB);
    ok(J([s.ask(100 * GB, "v", 5, false), s.ask(20 * GB, "v", 1, false), s.ask(20 * GB, "v", 7 * GB, true), s.ask(20 * GB, "v", 5 * GB, true, true)]) === J(["goes", "stored", "stored", "goes"]), "60 GB there, and room for 20 by now: no byte is added, files are still deleted, up to a tenth of what is there");
    s.again();
    ok(J([s.ask(20 * GB, "v", GB / 2, true), s.ask(20 * GB, "v", 1.2 * GB, true)]) === J(["goes", "stored"]), "…counted from the 60, not from what those pushes added");
    s.settle("v"); const back = [s.ask(100 * GB, "v", 1, false)]; s.settle("v");
    ok(J([...back, s.ask(20 * GB, "v", 6 * GB, true)]) === J(["goes", "goes"]), "…and anew once there was room again");
    const z = account_(); z.has("v", 5000);
    ok(J([z.ask(0, "v", 0, false), z.ask(0, "v", 1, false), z.ask(0, "v", GB + 1, true), z.ask(0, "v", GB, true, true), z.ask(0, "v", 1, true), z.ask(0, "v", 0, false)]) === J(["stored", "stored", "stored", "goes", "stored", "stored"]), "no room at all: nothing is added, and files are still deleted, up to a GB");
    // (the room made smaller by a little, too: just above, at, and just below a tenth beyond it)
    ok([41_294, 41_295, 41_293, 37_541, 37_540].every((n) => { const x = account_(); x.has("v", n); x.ask(1e6, "v", 1, false); x.settle("v"); return x.ask(37_540, "v", 420, true) === "goes"; }), "…however little there is beyond the room by now");
    // (what else comes and goes meanwhile takes nothing of it)
    const y = account_(); y.has("old", 2 * GB); y.has("late", 2 * GB, false); y.ask(0, "old", 5000, false);
    ok(J([y.ask(0, "late", 420, true, true), y.ask(0, "old", 420, true, true), (y.again(), y.ask(0, "late", 420, true))]) === J(["goes", "goes", "goes"]), "a volume from before, counted only now: files in both are still deleted");
    const u2 = account_(); u2.has("v", 18 * GB); u2.ask(0, "v", 420, true, true); u2.has("v", 23 * GB + 420);
    ok(u2.ask(0, "v", 420, true) === "goes", "an upload that was under way as the room was made smaller, there by now: files are still deleted");
    const g3 = account_(); g3.has("v", 30 * GB); g3.has("small", 5000); g3.ask(20 * GB, "v", 420, true); g3.gone("small"); g3.has("v", 30 * GB + 420);
    ok(J([g3.ask(20 * GB, "v", 3 * GB, true), g3.ask(20 * GB, "v", 3 * GB + 43, true)]) === J(["goes", "stored"]), "a volume deleted meanwhile: a tenth of what is there");
    const two_ = account_(); two_.has("a", 5000); two_.has("b", 5000);
    ok(J([two_.ask(0, "a", 0.6 * GB, true), two_.ask(0, "b", 0.6 * GB, true)]) === J(["goes", "stored"]), "two at once that delete files: not both given the last of it");
    // (an account's object as it was made before)
    const o1 = sql(); o1.exec("CREATE TABLE volume_use (vid TEXT PRIMARY KEY, n INTEGER NOT NULL, stored INTEGER NOT NULL, day INTEGER NOT NULL, commits INTEGER NOT NULL, sent INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0)"); o1.exec("CREATE TABLE push_held (vid TEXT NOT NULL, push TEXT NOT NULL, stored INTEGER NOT NULL, sent INTEGER NOT NULL, pushes INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (vid, push))"); o1.exec("INSERT INTO volume_use (vid, n, stored, day, commits, sent) VALUES ('was', 1, 7000, 0, 0, 0)");
    const w1 = account_(o1); w1.has("v", 5000);
    ok(J([w1.ask(20_000, "v", 8001, false), w1.ask(0, "v", 420, true)]) === J(["stored", "goes"]), "an account's object from before this was counted keeps its numbers");
    // (a commit just before midnight is that day's)
    const q = sql(); q.exec("CREATE TABLE pushes (push_id TEXT PRIMARY KEY, device TEXT, started INTEGER, expires INTEGER)");
    const v = new VolumeUse(q), push = (id, at, said) => { q.exec("INSERT INTO pushes VALUES (?, 'dev', ?, ?)", id, at, at + 1000); v.begin(id, "dev", said, false); };
    v.count(0); push("p", day - 60_000, 1000); v.sends("p", [{ name: "x", size: 1000 }]); v.arrived("p", [{ name: "x", size: 1000, at: day - 60_000 }], day - 60_000); v.committed(day - 60_000);
    const eve = v.tell(day - 60_000, day), new_ = (q.exec("DELETE FROM pushes"), v.forget("p"), v.tell(day + 1000, day));
    ok(J([eve.commits, eve.sent, eve.held[0].sent, new_.commits, new_.sent, new_.day]) === "[1,1000,0,0,0,1]", "a commit just before midnight is that day's: " + J([eve, new_]));
    // (given leave to upload, and nothing came: held while the lease lives, then nothing)
    push("w", day + 2000, null); v.sends("w", [{ name: "y", size: 700 }]);
    const live = v.tell(day + 2500, day), over = v.over(day + 9000, day); v.arrived("w", [], day + 9000); v.forget("w");
    const after = v.tell(day + 9000, day);
    ok(live.held[0]?.sent === 700 && live.sent === 0 && over.join() === "w" && after.sent === 0 && after.held.length === 0, "leave to upload that wasn't used counts for nothing once the lease has ended: " + J([live, after]));
    // (one that ran out and isn't counted yet, beside one under way: each told by itself, and the end of one takes nothing of the other's)
    {
      const q = sql(); q.exec("CREATE TABLE pushes (push_id TEXT PRIMARY KEY, device TEXT, started INTEGER, expires INTEGER)");
      const v = new VolumeUse(q), a = new AccountUse(sql());
      v.count(0);
      for (const [id, end, said] of [["old", 1000, 300], ["next", 5000, 700]]) { q.exec("INSERT INTO pushes VALUES (?, 'dev', 0, ?)", id, end); v.begin(id, "dev", said, false); }
      v.sends("old", [{ name: "x", size: 300 }]);
      a.told("v", v.tell(500, day));
      const both = a.use(600, true), one = a.use(1500, true), ask = a.unheard("other", 1500);
      a.told("v", v.tell(1500, day));
      ok(J([both, one, ask, a.use(1500, true)]) === J([{ stored: 1000, commits: 0, sent: 1000, pushes: 2 }, { stored: 700, commits: 0, sent: 700, pushes: 1 }, ["v"], { stored: 700, commits: 0, sent: 700, pushes: 1 }]), "two pushes of a browser, one of them run out: the other's room is held: " + J([both, one, ask, a.use(1500, true)]));
    }
    // (a push that ended before its lease: nothing is stored of it any more, and what it may still upload counts as sent till then)
    push("u", day + 10_000, 900); v.sends("u", [{ name: "a", size: 300 }, { name: "b", size: 400 }]); v.arrived("u", [{ name: "a", size: 300, at: day + 10_000 }], day + 10_000);
    v.end("u", day + 11_000); q.exec("DELETE FROM pushes");
    const ended = v.tell(day + 10_500, day), none = v.over(day + 10_500, day), gone = v.over(day + 11_000, day); v.forget("u"); v.arrived("u", [{ name: "a", size: 300, at: day }], day + 11_000);
    ok(J([ended.sent, ended.held, none, gone, v.tell(day + 11_000, day).sent]) === J([300, [{ push: "u", stored: 0, sent: 400, pushes: 0, until: day + 11_000 }], [], ["u"], 300]), "a push that ended early: what it may still upload counts as sent until its lease would have ended: " + J([ended, none, gone]));
  }
} finally {
  await h.stop();
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
