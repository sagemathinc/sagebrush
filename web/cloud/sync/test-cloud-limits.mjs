// ci: web-sync.10 order=46
// What an account may keep in Cloud and send to it (web/cloud/sync/cloud-limits.ts), against the real route in Miniflare: refused
// when a push begins, before anything is uploaded; two browsers never given the last of it both; each object counted once;
// a push that only deletes files let through beyond it, so far and no further; and reading never refused.
//
//   node web/cloud/sync/test-cloud-limits.mjs
import { createHash } from "node:crypto";
import { buildEntry, startCloud } from "./test-harness.mjs";

const { CloudClient, CloudError } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-client.ts")));
const { AccountUse, fullFor, limitsOf } = await import("data:text/javascript," + encodeURIComponent(buildEntry("cloud-limits.ts")));
const account = (n) => `c1c1c1c1-0003-4c1c-8c1c-c1c1c1c1d1${n}`, [A, B, C, D, E] = [11, 12, 13, 14, 15].map(account);
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex"), b64 = (s) => Buffer.from(s).toString("base64");
const refused = (p) => p.then(() => null, (e) => e);
let made = 0;
const object = (n) => { const b = Buffer.alloc(n, 7); b.write(`object ${++made} `); return new Uint8Array(b); };
const STORED = 100_000, COMMITS = 20, DAY = 150_000, CONFIG = 12;
const h = await startCloud({ accounts: [A, B, C, D, E], cloud: true, bindings: { CLOUD_STORED_BYTES: String(STORED), CLOUD_COMMITS_A_DAY: String(COMMITS), CLOUD_BYTES_A_DAY: String(DAY) } });
try {
  /** a browser of that account, signed in by itself */
  const browser = async (a) => {
    const cookie = await h.signIn(a);
    return new CloudClient(h.url, { fetch: (u, init = {}) => h.fetchAt(h.url, u.slice(h.url.length), { ...init, headers: { ...(init.headers ?? {}), cookie, origin: h.url, ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}) } }) });
  };
  const volume = async (c) => (await c.createVolume({ sealed_meta: "sealed", config: b64("x".repeat(CONFIG)), key_commitment: "kc" })).vid;
  let generation = 0;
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
    ok((await refused(b.putObject(vid, p.push_id, sha(more), more)))?.status === 413, "a client that doesn't say how much uploads what there is room for, no more");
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

  // ---- the settings, and the account's sum, by themselves
  {
    ok(JSON.stringify(limitsOf({})) === JSON.stringify({ stored: 50e9, commits: 20_000, day: 20e9 }) && limitsOf({ CLOUD_STORED_BYTES: "7" }).stored === 7 && limitsOf({ CLOUD_STORED_BYTES: "lots" }).stored === 50e9, "the server's settings, and what holds without them");
    ok(limitsOf({ CLOUD_COMMITS_A_DAY: "0" }).commits === 0 && fullFor({ stored: 0, commits: 0, sent: 0 }, limitsOf({ CLOUD_COMMITS_A_DAY: "0" }), 0, false, 0)?.what === "commits", "…0 is none");
    const { DatabaseSync } = await import("node:sqlite"), db = new DatabaseSync(":memory:");
    const u = new AccountUse({ exec: (q, ...x) => { const s = db.prepare(q), rows = /^SELECT/.test(q) ? s.all(...x) : (s.run(...x), []); return { toArray: () => rows }; } }), day = 24 * 3600_000;
    u.told("v1", { stored: 10, commits: 1, sent: 10 }, 5);
    const twice = u.told("v1", { stored: 10, commits: 1, sent: 10 }, 6), late = u.told("v1", { stored: 5, commits: 0, sent: 5 }, 7), two = u.told("v2", { stored: 1, commits: 1, sent: 1 }, 8), next = u.told("v1", { stored: 30, commits: 3, sent: 30 }, day + 1);
    u.forget("v1");
    const gone = u.told("v2", { stored: 1, commits: 1, sent: 1 }, day + 2);
    ok(JSON.stringify([twice, late, two, next, gone]) === JSON.stringify([{ stored: 10, commits: 1, sent: 10 }, { stored: 10, commits: 1, sent: 10 }, { stored: 11, commits: 2, sent: 11 }, { stored: 31, commits: 2, sent: 20 }, { stored: 1, commits: 2, sent: 20 }]), "told twice, told late, another volume, the next day, one deleted: " + JSON.stringify([twice, late, two, next, gone]));
  }
} finally {
  await h.stop();
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
