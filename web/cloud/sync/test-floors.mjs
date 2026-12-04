// ci: web-sync.12 order=110
// The force-reload floors on the cloud server (plan force-reload r7.2 §2; cloud PR A census r3 §8), in Miniflare with
// real Durable Objects (SQLite), D1 and R2: the endpoints, the SQL of Raise/Finalize and the compat read, admission at
// hello and at every commit site, D-1 delivery on both sockets, the caches' clock rules (a test clock: /__test/floors),
// fail-closed reads, and INV-A7 counted over the run.  Each row's name is the §8 table's.
//   node web/cloud/sync/test-floors.mjs                       (in the core overlay: scripts/with-core.sh)
import { buildEntry, makeSignIn, makeSocket, migrate } from "./test-harness.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test";
const J = JSON.stringify;
const results = [];
const check = (ok, what) => { results.push([!!ok, what]); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (each row its own account, so no row reads another's state)
const ACCT = Array.from({ length: 60 }, (_, i) => `f1f1f1f1-${String(i).padStart(4, "0")}-4f1f-8f1f-f1f1f1f1f1${String(i).padStart(2, "0")}`);
let acctN = 0;
const SHA1 = "1".repeat(40), SHA2 = "2".repeat(40), SHA3 = "3".repeat(40), SHA5 = "5".repeat(40);
const REG = [[1, SHA1], [2, SHA2], [3, SHA3], [5, SHA5]];

const limits = { storage_bytes: 64 << 20, max_file_bytes: 50 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script: buildEntry(), compatibilityDate: "2026-10-01", name: "sync",
    d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_ACCOUNTS: ACCT.join(","), SYNC_TEST_PIN_MS: "60000", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test" },
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    outboundService: async (req) => (new URL(req.url).pathname === "/api/v2/sagebrush/limits" ? Response.json(limits) : new Response("not found", { status: 404 })),
    ratelimits: { SYNC_PREAUTH: { namespace_id: "1101", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81101", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91101", simple: { limit: 1000000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "1102", simple: { limit: 100000, period: 60 } } },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "sync");
await migrate(db);
const fetchAt = (_o, path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const signIn = makeSignIn(fetchAt, SITE);
const socket = makeSocket(fetchAt, SITE, (id) => id.slice(id.indexOf("_") + 1));
const seam = async (b) => (await fetchAt(SITE, "/__test/floors", { method: "POST", headers: { "content-type": "application/json" }, body: J(b) })).json();
const sql = async (q, ...a) => db.prepare(q).bind(...a).all();
/** The floors in D1, set directly (the tests' only writer of them: no production code raises C in this PR) */
async function setFloors({ reload = 0, compat = 0 }) {
  await sql("UPDATE client_floor SET c = ?1 WHERE kind = 'reload'", reload);
  await sql("UPDATE client_floor SET c = ?1 WHERE kind = 'compat'", compat);
  await seam({ advance_ms: 30_000 });  // (every cache's entry now stale: the next use fills again)
}
/** A signed-in, enabled account and its account socket, past hello with `release` (or none); the welcome or refusal */
async function connect(release) {
  const id = ACCT[acctN++];
  const cookie = await signIn(id);
  const e = await fetchAt(SITE, "/api/sync/v1/enable", { method: "POST", headers: { cookie, origin: SITE, "content-type": "application/json" }, body: "{}" });
  const generation = (await e.json()).generation;
  const s = await socket(cookie);
  s.send({ t: "hello", v: 3, device: `dev-${acctN}-floors`, name: "floors", index_after: 0, generation, ...(release ? { release } : {}) });
  const first = await s.next((m) => m.t === "welcome" || m.t === "error");
  return { id, cookie, s, first, generation };
}
/** The next op of connection `c`'s device: its own dseq, 1, 2, … */
let fids = 0;
const op = (c) => { c.dseq = (c.dseq ?? 0) + 1; fids++; return { dseq: c.dseq, t: Date.now(), by: "person", op: "mkdir", path: `/f${fids}`, kind: "folder", fid: (fids.toString(16) + "0".repeat(16)).slice(0, 16) }; };

try {
  await seam({ registry: REG, served: null });

  // ---- the isolate question first: the Worker's seam reaches the objects' caches (one isolate), or every row below is void
  {
    await setFloors({ compat: 2 });
    const c = await connect({ n: 2, core: SHA2 });
    const d = await connect({ n: 1, core: SHA1 });
    check(c.first?.t === "welcome" && d.first?.t === "error" && d.first.code === "stale_build" && d.first.req === undefined,
      "isolate: the seam's registry and floors reach the account object (n 2 welcomed under C 2, n 1 refused): " + J({ c: c.first?.t, d: d.first }));
    await setFloors({ compat: 0 });
  }

  // ---- /api/client-floor (Q-A5, MT17/MT18): the stored R, the effective min(R, served), C and served; public, 30 s
  {
    await seam({ served: { n: 3, core: SHA3 } });
    await setFloors({ reload: 5, compat: 1 });
    const r = await fetchAt(SITE, "/api/client-floor");
    const b = await r.json();
    check(r.status === 200 && J(b) === J({ reload: 5, reload_effective: 3, compat: 1, served: 3 }) && r.headers.get("cache-control") === "public, max-age=30" && r.headers.get("x-content-type-options") === "nosniff",
      "client-floor: R=5, served=3 → reload 5, reload_effective 3, compat 1, served 3; public, max-age=30, nosniff: " + J({ status: r.status, b, cc: r.headers.get("cache-control") }));
    await seam({ served: null });
    await setFloors({});
  }

  // ---- T7: the admin endpoint is always 503 in this PR (MT14)
  {
    const r = await fetchAt(SITE, "/api/admin/client-floor", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ kind: "compat", value: 1, reason: "other" }) });
    check(r.status === 503, "admin: POST /api/admin/client-floor answers 503 (Raise dormant): " + r.status);
  }

  // ---- T3, caches 24/25/26 s (MT1: a 30 s threshold): the account object's entry filled at hello, under C 0; C then
  // raised to 2 (no cache told); writes by the n 1 client at +24 s admitted (the old C still cached), at +25 s refused
  // (the entry stale: a refill reads C 2), and, from a fresh start, at +26 s refused
  for (const [at, admit] of [[24_000, true], [25_000, false], [26_000, false]]) {
    await setFloors({});
    const c = await connect({ n: 1, core: SHA1 });
    await seam({ raise: 2 });
    await seam({ advance_ms: at });
    c.s.send({ t: "ops", req: 1, ops: [op(c)] });
    const a = await c.s.next((m) => m.req === 1 || (m.t === "error" && m.code === "stale_build"));
    await sleep(100);
    const ok = admit ? a?.t === "ack" && Number.isSafeInteger(a.ops?.[0]?.seq) && c.s.closed === null : a?.t === "error" && a.code === "stale_build" && a.req === undefined && c.s.closed === 4426;
    check(ok, `T3 caches: a write at +${at / 1000} s after the raise is ${admit ? "admitted (the entry still usable)" : "refused (pushed with no req, then 4426)"}: ` + J({ a, closed: c.s.closed }));
  }

  // ---- T3 held writes, every commit site (MT5/MA-held, one each), each with its POSITIVE control (the same flow, no
  // raise: the write succeeds, so the refusal row can't pass for another reason): batch (W2 :927), claim (W4a :1305),
  // fence (W4b :1357), init (W4c), clear (W3 :1395), snapshot (W7 :1174).  Each admitted at its receipt under C 0,
  // held at its seam, the floor raised (and the caches aged) or not, released: with the raise it is refused in its
  // commit turn, pushed with no req and closed 4426, and nothing it would write is written
  {
    const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
    const acctNs = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
    const hashOf = async (id) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\n" + id)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const pid = (t, client) => t.toString(36).padStart(11, "0") + "_" + client;
    const enc = new TextEncoder();
    const bat = (doc, epoch, cseq, id, parents, extra = {}) => ({ t: "batch", doc, epoch, patches: [{ cseq, id, parents, size: enc.encode(`{"p":"${id}"}`).length }], body: Buffer.from(`{"p":"${id}"}`).toString("base64"), ...extra });
    const claimOf = async (c, doc, epoch, client) => { c.r = (c.r ?? 500) + 1; const req = c.r; c.s.send({ t: "doc_claim", req, doc, epoch, client }); return c.s.next((m) => m.req === req); };
    let docN = 0;
    /** Each site: set up under C 0 (on connection `c`, document `doc`); answers the object, its gate, the held message,
     * a probe of what the write would change, and whether an answer is the write's success */
    const SITES = {
      "W2 batch, :927": async (c, doc) => {
        const k = await claimOf(c, doc, 1, "heldclient");
        await c.s.ask(bat(doc, 1, 1, pid(1, "heldclient"), [], { kind: "board", fgen: { heldclient: k?.claim?.fgen ?? 0 } }));
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: `prehash:${pid(2, "heldclient")}`, msg: bat(doc, 1, 2, pid(2, "heldclient"), [pid(1, "heldclient")], { fgen: { heldclient: k?.claim?.fgen ?? 0 } }), probe: () => d.info(), success: (a) => a?.t === "ack" && a.batch?.new === 1 };
      },
      "W4a claim, :1305": async (c, doc) => {
        await claimOf(c, doc, 1, "claimfirst");
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: "claim:claimheld", msg: { t: "doc_claim", doc, epoch: 1, client: "claimheld" }, probe: () => d.info(), success: (a) => a?.t === "ack" && a.claim?.client === "claimheld" };
      },
      "W4b fence, :1357": async (c, doc) => {
        await c.s.ask(bat(doc, 1, 1, pid(1, "fenceclient"), [], { kind: "board" }));
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: "fence:fenceclient", msg: { t: "doc_fence", doc, epoch: 1, clients: [{ client: "fenceclient", target: 5 }] }, probe: () => d.info(), success: (a) => a?.t === "ack" && a.fence?.clients?.[0]?.fgen === 5 };
      },
      "W4c init": async (c, doc) => {
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: `init:${doc}`, msg: { t: "doc_claim", doc, epoch: 1, client: "initclient" }, probe: async () => (await d.info()).exists, success: (a) => a?.t === "ack" && a.claim?.client === "initclient" };
      },
      "W3 clear, :1395": async (c, doc) => {
        const s1 = await c.s.ask(bat(doc, 1, 1, pid(1, "clearseed"), [], { kind: "board" }));
        const k = await claimOf(c, doc, 1, "clearroot1");
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: `clear:${pid(1000, "clearroot1")}`, msg: { t: "clear", doc, expect_head: { epoch: 1, seq: s1?.batch?.seq ?? 1 }, root: { patches: [{ cseq: 1, id: pid(1000, "clearroot1"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") }, fgen: { clearroot1: k?.claim?.fgen ?? 0 } }, probe: () => d.info(), success: (a) => a?.t === "ack" && a.batch?.head?.epoch === 2 };
      },
      "W7 snapshot, :1174": async (c, doc) => {
        const acct = acctNs.get(acctNs.idFromName("acct:" + (await hashOf(c.id))));
        await acct.testSnapshots({ on: true });
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        await c.s.ask(bat(doc, 1, 1, pid(1, "snapclient"), [], { kind: "board" }));
        await d.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
        const s2 = await c.s.ask(bat(doc, 1, 2, pid(2, "snapclient"), [pid(1, "snapclient")]));
        const bytes = Buffer.from(`a snapshot's blob ${doc}`);
        const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
        await fetchAt(SITE, `/api/sync/v1/blob/${h}`, { method: "PUT", headers: { cookie: c.cookie, origin: SITE, "content-length": String(bytes.length), "x-sb-ct-sha256": h, "x-sync-release": `1:${SHA1}` }, body: bytes });
        const at = s2?.batch?.seq ?? 2;
        return { d, acct, h, gate: `snapshot:${at}`, msg: { t: "snapshot", doc, at_seq: at, sha256: h, bytes: bytes.length }, probe: async () => J(await d.testSnapshotsKept()), success: (a) => a?.t === "ack" };
      },
    };
    for (const [site, setup] of Object.entries(SITES)) {
      for (const raise of [false, true]) {
        await setFloors({});
        const c = await connect({ n: 1, core: SHA1 });
        const doc = "e" + String(++docN).padStart(11, "0");
        const x = await setup(c, doc);
        const before = await x.probe();
        await x.d.hold({ name: x.gate });
        c.s.send({ ...x.msg, req: 99 });
        await sleep(300);
        if (raise) { await seam({ raise: 2 }); await seam({ advance_ms: 30_000 }); }
        await x.d.open({ name: x.gate });
        const a = await c.s.next((m) => m.req === 99 || (m.t === "error" && m.code === "stale_build"));
        await sleep(200);
        const after = await x.probe();
        if (!raise) check(x.success(a) && c.s.closed === null, `T3 held (${site}) control: held and released with no raise, the write succeeds: ` + J(a).slice(0, 300));
        else {
          check(a?.t === "error" && a.code === "stale_build" && a.req === undefined && c.s.closed === 4426 && J(after) === J(before),
            `T3 held (${site}): admitted at receipt, held across the raise, refused in its commit turn, pushed with no req, closed 4426, nothing written: ` + J({ a, closed: c.s.closed, same: J(after) === J(before) }));
          if (x.acct) {
            // (T-A7b: the late-refused snapshot's pins and hold given back: no false durable receipt)
            await x.acct.wakeNow();
            await sleep(300);
            const pins = (await x.acct.inspect({ sha256: x.h }))?.pins ?? [];
            check(!pins.some((p) => String(p.ref).startsWith("snapshot:") && p.state === "held"), "T-A7b: the late-refused snapshot leaves no held pin: " + J(pins));
          }
        }
        if (x.acct) await x.acct.testSnapshots({ on: null });
      }
    }

    // ---- O3-DATA-1 (MX-init, MX-clear): a commit's lease is checked at the time of its own transaction, after the
    // floors' fill.  Each held at its gate (its pre-await checks passed), the caches aged, the doc's own fill made slow
    // (slow_next_ms, the next fill in this isolate: nothing else fills meanwhile), released: a fill that outlasts the
    // account's 4 s lease ends in busy with nothing made or changed (the durable digest the same); its twin, a short
    // fill well inside the lease, commits.  The lease is the account's own (testPinMs), so the path is the real one
    const LEASE = 4000;
    // (a digest is evidence only if it is one: a sha256, or "none" for no document, with its counts; anything else (null,
    // an RPC's failure, overflow) fails the row, never compares equal (O3-DATA-2))
    const isDigest = (x) => !!x && typeof x === "object" && x.overflow === undefined && typeof x.digest === "string" && (x.digest === "none" || /^[0-9a-f]{64}$/.test(x.digest)) && Number.isSafeInteger(x.rows) && Number.isSafeInteger(x.bytes);
    // (the answer to `req`, waited for up to `ms`: the harness's next() gives up after 3 s, shorter than these fills)
    const answerTo = async (s, req, ms = 20_000) => { const end = Date.now() + ms; let m = null; while (!m && Date.now() < end && s.closed === null) m = await s.next((x) => x.req === req); return m; };
    let lastDoc = null;
    const EXPIRY = {
      init: async (c, doc) => {
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: `init:${doc}`, msg: { t: "doc_claim", doc, epoch: 1, client: "expclient" }, success: (a) => a?.t === "ack" && a.claim?.client === "expclient", made: async () => (await d.info()).exists };
      },
      clear: async (c, doc) => {
        const s1 = await c.s.ask(bat(doc, 1, 1, pid(1, "expseed"), [], { kind: "board" }));
        const k = await claimOf(c, doc, 1, "exproot");
        const d = docNs.get(docNs.idFromName(`doc:${await hashOf(c.id)}:${doc}`));
        return { d, gate: `clear:${pid(1000, "exproot")}`, msg: { t: "clear", doc, expect_head: { epoch: 1, seq: s1?.batch?.seq ?? 1 }, root: { patches: [{ cseq: 1, id: pid(1000, "exproot"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") }, fgen: { exproot: k?.claim?.fgen ?? 0 } }, success: (a) => a?.t === "ack" && a.batch?.head?.epoch === 2, made: async () => (await d.info()).head?.epoch === 2 };
      },
    };
    for (const [site, setup] of Object.entries(EXPIRY)) {
      for (const slow of [200, LEASE + 2000]) {
        await setFloors({});
        const c = await connect({ n: 1, core: SHA1 });
        const acct = acctNs.get(acctNs.idFromName("acct:" + (await hashOf(c.id))));
        const doc = "e" + String(++docN).padStart(11, "0");
        const x = await setup(c, doc);
        const before = await x.d.testDigest();
        await acct.testPinMs({ ms: LEASE });
        await x.d.hold({ name: x.gate });
        const t0 = Date.now();
        c.s.send({ ...x.msg, req: 98 });
        await sleep(300);
        await seam({ advance_ms: 30_000 });
        await seam({ slow_next_ms: slow });
        await x.d.open({ name: x.gate });
        const a = await answerTo(c.s, 98);
        const took = Date.now() - t0;
        // (a delay no fill took, as when a mutant skips the doc's fill, never slows a later row's)
        await seam({ slow_next_ms: 0 });
        await acct.testPinMs({ ms: 0 });
        const after = await x.d.testDigest();
        const made = await x.made();
        const both = isDigest(before) && isDigest(after);
        if (slow < LEASE) check(both && x.success(a) && made && after.digest !== before.digest, `O3-DATA-1 (${site}) twin: a fill of ${slow} ms inside the ${LEASE} ms lease commits: ` + J({ a, made, took, both }).slice(0, 300));
        else check(both && a?.t === "error" && a.code === "busy" && !made && after.digest === before.digest && took >= LEASE,
          `O3-DATA-1 (${site}): a fill held across the lease's end (checks passed before it) is busy at its commit, nothing made or changed (the durable digest the same): ` + J({ a, made, took, both, before: before?.digest?.slice(0, 12), after: after?.digest?.slice(0, 12) }));
        lastDoc = x.d;
      }
    }
    // ---- O3-DATA-2 (MD-cap): the digest's cap holds at every framed value, the meta's last one included: at exactly its
    // bytes (or rows) the digest is the same; one byte (or row) less is overflow, never a digest over the cap
    {
      const full = await lastDoc.testDigest();
      const atB = await lastDoc.testDigest({ max_bytes: full?.bytes });
      const underB = await lastDoc.testDigest({ max_bytes: (full?.bytes ?? 1) - 1 });
      const atR = await lastDoc.testDigest({ max_rows: full?.rows });
      const underR = await lastDoc.testDigest({ max_rows: (full?.rows ?? 1) - 1 });
      check(isDigest(full) && full.digest !== "none" && full.rows > 0 && isDigest(atB) && atB.digest === full.digest && underB?.overflow === true && underB.bytes <= full.bytes - 1 && isDigest(atR) && atR.digest === full.digest && underR?.overflow === true,
        "O3-DATA-2: the digest's cap: at its own bytes and rows the same digest; one byte less (the meta's last value crossing) or one row less, overflow: " + J({ full, atB, underB, atR, underR }));
    }
  }

  // ---- T8 (rollback): stored R 5 above served 3 → effective 3; a page loaded after the rollback (n 3) is admitted;
  // C 4 above served (C never min'd): an older writer (n 3) stays refused (MT15, MT16)
  {
    await seam({ served: { n: 3, core: SHA3 } });
    await setFloors({ reload: 5 });
    const a = await connect({ n: 3, core: SHA3 });
    check(a.first?.t === "welcome", "T8: R 5 above served 3: effective 3, so a page of the served release (n 3) is admitted: " + J(a.first));
    await setFloors({ reload: 5, compat: 5 });
    const b = await connect({ n: 3, core: SHA3 });
    check(b.first?.t === "error" && b.first.code === "stale_build" && b.first.detail?.bound === 5, "T8: C 5 above served 3 is never min'd: the n 3 writer stays refused (bound 5): " + J(b.first));
    await seam({ served: null });
    await setFloors({});
  }

  // ---- K3 and H2 (MT9, MT8): Raise is strict and pending; Finalize only the pending epoch, stamped in seconds
  {
    await setFloors({});
    const row = async () => (await sql("SELECT c, epoch, state, set_at FROM client_floor WHERE kind = 'compat'")).results[0];
    const r0 = await row();
    const rA = await seam({ raise: 1 });
    const rB = await seam({ raise: 2 });
    const pend = await row();
    const fA = await seam({ finalize: rA.raised[0] });
    const afterA = await row();
    const fB = await seam({ finalize: rB.raised[0] });
    const fin = await row();
    const now = (await sql("SELECT unixepoch('subsec') AS t")).results[0].t;
    check(pend.c === 2 && pend.state === "pending" && pend.set_at === null && fA.changes === 0 && J(afterA) === J(pend) && fB.changes === 1 && fin.state === "final" && typeof fin.set_at === "number" && now - fin.set_at >= 0 && now - fin.set_at < 30,
      "H2: raises A then B leave B pending, unstamped; A's finalize (an old epoch) changes nothing; B's makes it final, stamped by D1 in seconds: " + J({ r0, pend, fA, afterA, fB, fin, age_s: now - fin?.set_at }));
    const rSame = await seam({ raise: 2 });
    const again = await row();
    check(rSame.raised.length === 0 && again.c === fin.c && again.epoch === fin.epoch && again.state === fin.state && again.set_at === fin.set_at,
      "K3: a re-raise at v = C leaves c, epoch, state and set_at identical: " + J({ rSame, again, fin }));
    // (a pending C is enforced at once: admission reads C whatever its state)
    await seam({ raise: 3 });
    await seam({ advance_ms: 30_000 });
    const p = await connect({ n: 2, core: SHA2 });
    check(p.first?.t === "error" && p.first.code === "stale_build" && p.first.detail?.bound === 3, "H2: a crash after the Raise (pending, never finalized): admission already enforces the new C: " + J(p.first));
    // (back to C 0 for the rows after, its epoch kept: an epoch never goes back, and a cache never takes an older one)
    await sql("UPDATE client_floor SET c = 0, state = 'final', set_at = NULL WHERE kind = 'compat'");
    await setFloors({});
  }

  // ---- DATA-CA2, fail closed by kind (MT22a-…): no table, a missing row, a malformed row → busy, never zero
  {
    const kinds = [
      ["no table", "ALTER TABLE client_floor RENAME TO client_floor_gone", "ALTER TABLE client_floor_gone RENAME TO client_floor"],
      // (put back exactly as it was, its epoch included: a cache never takes an older epoch)
      ["a missing row", "DELETE FROM client_floor WHERE kind = 'compat'", "INSERT INTO client_floor (kind, c, epoch, state, set_at) VALUES ('compat', ?1, ?2, ?3, ?4)"],
    ];
    for (const [kind, breakIt, fix] of kinds) {
      const c = await connect({ n: 1, core: SHA1 });
      const was = (await sql("SELECT c, epoch, state, set_at FROM client_floor WHERE kind = 'compat'")).results[0];
      await sql(breakIt);
      await seam({ advance_ms: 30_000 });
      c.s.send({ t: "ops", req: 1, ops: [op(c)] });
      const a = await c.s.next((m) => m.req === 1);
      const cf = await fetchAt(SITE, "/api/client-floor");
      await sql(fix, ...(fix.includes("?1") ? [was.c, was.epoch, was.state, was.set_at] : []));
      await seam({ advance_ms: 30_000 });
      check(a?.t === "error" && a.code === "busy" && a.detail?.retry_after === 1000 && cf.status === 503,
        `DATA-CA2 (${kind}): a write is busy (retry_after 1000), and /api/client-floor 503, never floors 0: ` + J({ a, cf: cf.status }));
    }
  }

  // ---- the document socket (Q-A1, census r3 §2): the release travels by the ticket, from the authenticated account
  // socket; a legacy socket's ticket is n 0; a write on the document socket is checked at its own commit, and a stale
  // one is pushed with no req, then 4426, on THAT socket
  {
    const hashOf = async (id) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\n" + id)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const pid = (t, client) => t.toString(36).padStart(11, "0") + "_" + client;
    const enc = new TextEncoder();
    // (an account socket's batch names its kind; a document socket's grammar has none)
    const batchOf = (doc, cseq, id, kind) => ({ t: "batch", doc, epoch: 1, patches: [{ cseq, id, parents: [], size: enc.encode(`{"p":"${id}"}`).length }], body: Buffer.from(`{"p":"${id}"}`).toString("base64"), ...(kind ? { kind } : {}) });
    const docSocket = async (c, doc) => {
      const t = await c.s.ask({ t: "ticket", doc });
      return socket(c.cookie, SITE, `/api/sync/v1/doc/${await hashOf(c.id)}/${doc}?ticket=${t?.ticket}`);
    };
    for (const [what, release, raiseTo, refused] of [
      ["a legacy front (no release): its ticket is n 0", null, 1, true],
      ["n 2's ticket, under C 2: admitted", { n: 2, core: SHA2 }, 2, false],
      ["n 1's ticket, redeemed after a raise to 2: the socket opens, its write is refused", { n: 1, core: SHA1 }, 2, true],
    ]) {
      await setFloors({});
      const c = await connect(release);
      const doc = "d" + String(acctN).padStart(11, "0");
      const seed = await c.s.ask(batchOf(doc, 1, pid(1, "seedclient"), "board"));
      let d;
      if (raiseTo === 2 && release?.n === 1) {
        // (the ticket minted under C 0; C raised; then redeemed)
        const t = await c.s.ask({ t: "ticket", doc });
        await seam({ raise: 2 }); await seam({ advance_ms: 30_000 });
        d = await socket(c.cookie, SITE, `/api/sync/v1/doc/${await hashOf(c.id)}/${doc}?ticket=${t?.ticket}`);
      } else {
        d = await docSocket(c, doc);
        await setFloors({ compat: raiseTo });
      }
      const r = await d.ask(batchOf(doc, 1, pid(2, "docsocket1")));
      await sleep(200);
      const ok = refused ? r === null && d.queue.some((m) => m.t === "error" && m.code === "stale_build" && m.req === undefined) && d.closed === 4426
        : r?.t === "ack" && d.closed === null;
      check(seed?.t === "ack" && d.status === 101 && ok, `Q-A1 doc socket: ${what}: ` + J({ seed: seed?.t, status: d.status, r, closed: d.closed, pushed: d.queue.filter((m) => m.t === "error") }));
    }
  }

  // ---- W6, the blob PUT at the request's start: no release under C 1 → 409 stale_build, retry_after 60000, nothing
  // reserved; an exact registered pair at the bound → stored; an unregistered pair → 409 (why unknown)
  {
    const sha = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
    for (const [what, header, compat, want] of [
      ["no release, under C 1", null, 1, [409, "below"]],
      ["n 2's exact pair, at C 2", `2:${SHA2}`, 2, [201, null]],
      ["an unregistered pair (n 4)", `4:${"4".repeat(40)}`, 0, [409, "unknown"]],
    ]) {
      await setFloors({});
      const c = await connect({ n: 2, core: SHA2 });
      await setFloors({ compat });
      const bytes = new TextEncoder().encode(`blob ${what}`);
      const r = await fetchAt(SITE, `/api/sync/v1/blob/${await sha(bytes)}`, { method: "PUT", headers: { cookie: c.cookie, origin: SITE, "content-length": String(bytes.length), "x-sb-ct-sha256": await sha(bytes), "x-sync-account": await (async () => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\n" + c.id)))].map((b) => b.toString(16).padStart(2, "0")).join(""))(), "x-sync-generation": String(c.generation), ...(header ? { "x-sync-release": header } : {}) }, body: bytes });
      const b = await r.json().catch(() => null);
      const ok = want[0] === 409 ? r.status === 409 && b?.error === "stale_build" && b?.retry_after === 60000 && b?.why === want[1] : r.status === want[0];
      check(ok, `W6 blob PUT: ${what} → ${want[0]}${want[1] ? " (" + want[1] + ")" : ""}: ` + J({ status: r.status, b }));
    }
  }

  // ---- P0-fr (Q-A7) at the server: a write whose floors go stale between the stages every time ends in busy with
  // retry_after 1000 and reason floor_refresh, on its request; nothing stored; sent again later, admitted.  The same
  // over HTTP (the blob PUT): 503 busy, retry_after at the top level.  floor_refresh itself never on the wire.
  {
    await setFloors({});
    const c = await connect({ n: 2, core: SHA2 });
    await seam({ stale_checks: 3 });
    const o = op(c);
    c.s.send({ t: "ops", req: 1, ops: [o] });
    const a = await c.s.next((m) => m.req === 1);
    c.s.send({ t: "ops", req: 2, ops: [o] });
    const b = await c.s.next((m) => m.req === 2);
    check(a?.t === "error" && a.code === "busy" && a.detail?.retry_after === 1000 && a.detail?.reason === "floor_refresh" && b?.t === "ack" && Number.isSafeInteger(b.ops?.[0]?.seq),
      "P0-fr (account socket): busy, retry_after 1000, reason floor_refresh, on its request (never the code floor_refresh); sent again, admitted: " + J({ a, b }));
    await seam({ stale_checks: 3 });
    const bytes = new TextEncoder().encode("blob P0-fr");
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const r = await fetchAt(SITE, `/api/sync/v1/blob/${h}`, { method: "PUT", headers: { cookie: c.cookie, origin: SITE, "content-length": String(bytes.length), "x-sb-ct-sha256": h, "x-sync-release": `2:${SHA2}` }, body: bytes });
    const rb = await r.json().catch(() => null);
    check(r.status === 503 && rb?.error === "busy" && rb?.retry_after === 1000 && rb?.reason === "floor_refresh", "P0-fr (HTTP): the blob PUT answers 503 busy, retry_after 1000 at the top level: " + J({ status: r.status, rb }));
  }


  // ---- T23 (the registry pair, MT20: an n-only check) and T1's server row: under C 2, at hello
  {
    await setFloors({ compat: 2 });
    for (const [what, release, want] of [
      ["n = bound (2), its exact pair: admitted", { n: 2, core: SHA2 }, "welcome"],
      ["n = bound - 1 (1): refused, below", { n: 1, core: SHA1 }, "below"],
      ["a right n (2) with a wrong sha: refused, unknown", { n: 2, core: SHA1 }, "unknown"],
      ["an unregistered n (4): refused, unknown", { n: 4, core: "4".repeat(40) }, "unknown"],
      ["a dev build copying a real n (3) with its own sha: refused, unknown", { n: 3, core: "d".repeat(40) }, "unknown"],
      ["no release (n 0) above 0: refused, below", null, "below"],
    ]) {
      const c = await connect(release);
      const ok = want === "welcome" ? c.first?.t === "welcome" : c.first?.t === "error" && c.first.code === "stale_build" && c.first.detail?.why === want && c.first.req === undefined;
      await sleep(50);
      check(ok && (want === "welcome" || c.s.closed === 4426), `T23/T1 hello: ${what}: ` + J({ first: c.first, closed: c.s.closed }));
    }
    // (after a rollback, the Worker's bundled registry is the older one: a newer build's pair is unknown to it)
    await seam({ registry: [[1, SHA1], [2, SHA2]] });
    await setFloors({ compat: 0 });
    const newer = await connect({ n: 3, core: SHA3 });
    check(newer.first?.t === "error" && newer.first.code === "stale_build" && newer.first.detail?.why === "unknown", "T23: after a rollback (an older registry), a newer build's pair is refused as unknown, at any bound: " + J(newer.first));
    await seam({ registry: REG });
    await setFloors({});
  }

  // ---- T16/T24 (MT21): no production module runs Raise or Finalize, or calls compatConfirmed: in web/ (the site and
  // sync's server code: no test-, fixture or check file), the only file naming them is floors.ts, which defines them
  {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const web = join(here, "../..");
    const found = [], scanned = [];
    const walk = (d) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (n === "node_modules" || n === "dist" || n === "public" || n === "fixtures" || n.startsWith(".")) continue;
        if (statSync(p).isDirectory()) { walk(p); continue; }
        if (!/\.(ts|mts|js|mjs)$/.test(n) || /^test-|^check-/.test(n) || n === "floors.ts") continue;
        const t = readFileSync(p, "utf8");
        scanned.push(p.slice(web.length + 1));
        if (/\b(RAISE_SQL|FINALIZE_SQL|compatConfirmedFrom|setTestRegistry|setTestServed|testAdvance|testLateNext|testSlowNext|testStaleChecks)\b/.test(t)) found.push(p.slice(web.length + 1));
      }
    };
    walk(web);
    const must = ["cloud/sync/server.ts", "cloud/sync/account.ts", "cloud/sync/doc.ts", "cloud/site/src/index.ts", "cloud/site/src/prod.ts"];
    check(J(found) === "[]" && must.every((m) => scanned.includes(m)), "T16/T24: the floors' setters, Raise, Finalize and compatConfirmed are named by no production module (floors.ts defines them; tests aside), over a scan that read the server's and the site's modules: " + J({ found, scanned: scanned.length, missing: must.filter((m) => !scanned.includes(m)) }));
  }

  // ---- T11's server half (MT13b): GET /api/sync/v1/compat reads D1 at once, never a cache: a raise is seen at once,
  // pending and unstamped, with D1's own clock
  {
    await setFloors({});
    const c = await connect({ n: 2, core: SHA2 });
    const read = async () => (await fetchAt(SITE, "/api/sync/v1/compat", { headers: { cookie: c.cookie, origin: SITE } })).json();
    const r0 = await read();
    await seam({ raise: 1 });
    const r1 = await read();
    check(r1?.compat === 1 && r1.state === "pending" && r1.set_at === null && typeof r1.d1now === "number" && r0?.compat === 0, "T11 server: the compat read sees a raise at once (no cache), pending, unstamped, with d1now: " + J({ r0, r1 }));
    await sql("UPDATE client_floor SET c = 0, state = 'final', set_at = NULL WHERE kind = 'compat'");
    await setFloors({});
  }

  // ---- T3 held ops (W1 :578, MT5-ops): admitted at receipt, held before the commit across a raise: refused in the
  // ops transaction's FIRST statement, pushed with no req, closed 4426, nothing logged; the control (no raise) is acked
  for (const raise of [false, true]) {
    await setFloors({});
    const c = await connect({ n: 1, core: SHA1 });
    await fetchAt(SITE, "/__test/gate?name=ops-commit&on=1");
    c.s.send({ t: "ops", req: 7, ops: [op(c)] });
    await sleep(300);
    if (raise) { await seam({ raise: 2 }); await seam({ advance_ms: 30_000 }); }
    await fetchAt(SITE, "/__test/gate?name=ops-commit&on=0");
    const a = await c.s.next((m) => m.req === 7 || (m.t === "error" && m.code === "stale_build"));
    await sleep(200);
    if (!raise) check(a?.t === "ack" && Number.isSafeInteger(a.ops?.[0]?.seq) && c.s.closed === null, "T3 held (W1 ops, :578) control: held and released with no raise, the op is acked: " + J(a));
    else check(a?.t === "error" && a.code === "stale_build" && a.req === undefined && c.s.closed === 4426, "T3 held (W1 ops, :578): admitted at receipt, held across the raise, refused in its commit turn (before the per-record loop), pushed with no req, closed 4426: " + J({ a, closed: c.s.closed }));
    if (raise) await sql("UPDATE client_floor SET c = 0, state = 'final', set_at = NULL WHERE kind = 'compat'");
  }
} catch (e) {
  check(false, "threw: " + (e?.stack ?? e));
} finally {
  const st = await seam({}).catch(() => null);
  console.log("  INV-A7: " + J(st?.wire ?? null) + "; floors: " + J(st?.floors ?? null));
  check(st && st.wire.violations.length === 0 && st.wire.checked > 0, "INV-A7: every send inspected, none carrying a code 98a9f74f doesn't know: " + J(st?.wire));
  await mf.dispose();
}
const failed = results.filter(([ok]) => !ok);
for (const [ok, what] of results) console.log(`  ${ok ? "ok" : "FAIL"} ${what}`);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `${results.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
