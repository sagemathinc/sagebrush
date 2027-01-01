// ci: web-sync.8 order=210
// ci: sync-slowed order=10
// Tests for the sync service (web/cloud/sync/, web/cloud/design/sync-server.md), in
// Miniflare with real Durable Objects (SQLite), D1 and R2.
//
//   node web/cloud/sync/test-sync.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { buildEntry, makeSignIn, makeSocket, migrate } from "./test-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333"; // signed in, never allowlisted
// (DEV's synthetic test accounts, SYNC_TEST_ACCOUNTS: on testdev.test (SHARE_DEV 1) TP1 in the test list only, TP2 in both
// lists (so the plan source's, the seam's here: an id in SYNC_ACCOUNTS always asks), TP3 in SYNC_ACCOUNTS only; on testnodev.test (no
// SHARE_DEV) TP4 in the test list.  A stored fixed plan after its guard is gone: test-sync-guard.mjs)
const TP1 = "6d6d6d6d-0001-4d6d-8d6d-6d6d6d6d6d01", TP2 = "6d6d6d6d-0002-4d6d-8d6d-6d6d6d6d6d02", TP3 = "6d6d6d6d-0003-4d6d-8d6d-6d6d6d6d6d03", TP4 = "6d6d6d6d-0004-4d6d-8d6d-6d6d6d6d6d04";
// (the status-limit plan r2: GET status's limit_bytes and used_bytes, and enable's and delete's account precondition)
const SL1 = "51515151-0001-4515-8515-515151515101", SL2 = "51515151-0002-4515-8515-515151515102", SL3 = "51515151-0003-4515-8515-515151515103"; // SL1 a control; SL2 (on) and SL3 (off) with the sharing read failing
const SL4 = "51515151-0004-4515-8515-515151515104", SL5 = "51515151-0005-4515-8515-515151515105", SL6 = "51515151-0006-4515-8515-515151515106"; // SL4 no plan (the seam bound too); SL5 and SL6 the precondition's
const D = "44444444-4444-4444-8444-444444444444"; // allowlisted
const E = "55555555-5555-4555-8555-555555555555"; // allowlisted; nothing pending but what a test makes (alarms)
const F = "66666666-6666-4666-8666-666666666666"; // allowlisted; a fetch of its limits held while a notice lands
const G = "77777777-7777-4777-8777-777777777777"; // allowlisted; an upload outlives its reservation
const H = "88888888-8888-4888-8888-888888888888"; // allowlisted; its first registration in D1 fails
const I = "99999999-9999-4999-8999-999999999999"; // allowlisted; its first enable is held after the account object answers, before D1
const K = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"; // allowlisted; its first enable is held too, while its synced data is deleted
const L = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"; // allowlisted; D1 answers held late at the Worker (a reviewer's staging)
const M = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"; // allowlisted, never synced; an admin purge deletes it while requests are past their session check
// (the one storage budget, §6.1: each has storage_bytes 10,000 unless said)
const T1 = "e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1"; // a sharing upload and a sync upload at the edge, at once
const T2 = "e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2"; // documents into the ceiling, then a downgrade
const T3 = "e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3"; // sharing at the edge: release and retry; a lost answer's hold; the purge
const T4 = "e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4"; // storage_bytes 1 MiB: D1 writes per growth
const T5 = "e5e5e5e5-e5e5-4e5e-8e5e-e5e5e5e5e5e5"; // storage_bytes 1 MiB, production's chunk (4 MiB, so L): the tail below a cap
const T6 = "e6e6e6e6-e6e6-4e6e-8e6e-e6e6e6e6e6e6"; // open holds at the cap
const T8 = "e8e8e8e8-0008-4e8e-8e8e-e8e8e8e8e808"; // K from the limits, clamped (2b r4 §5)
const T9 = "e8e8e8e8-0009-4e8e-8e8e-e8e8e8e8e809"; // K over its range, clamped
// (the shared claim and fence vectors' accounts, one a scenario: 2b-3)
const CV = Array.from({ length: 8 }, (_, i) => `c1a1c1a1-000${i + 1}-4c1a-8c1a-c1a1c1a1c1a${i + 1}`);
// (2b-3's own cases: the caps at the default, at 9 and at 1,000 (clamped to 64), and the clear's bootstrap)
const CW = Array.from({ length: 4 }, (_, i) => `c2b3c2b3-000${i + 1}-4c2b-8c2b-c2b3c2b3c2b${i + 1}`);
// (2b-4's cases through the account: a clear deleted by the alarm's steps, its pins released, the account told)
const CP = "c2b4c2b4-0001-4c2b-8c2b-c2b4c2b4c2b1";
// (2b-5's: a purge of two documents, one held deleting across an account restart)
const CQ = "c2b5c2b5-0001-4c2b-8c2b-c2b5c2b5c2b1";
// (#43's fix round: socket work suspended across a document's purge, CORR-43-REV-A-1)
const CT = "c2b5c2b5-0002-4c2b-8c2b-c2b5c2b5c2b2";
// (2b-6's: the charged outbox, R2 failing and recovering)
const CR = "c2b6c2b6-0001-4c2b-8c2b-c2b6c2b6c2b1";
// (2b-7's: snapshots, the switch, the cadence, exact retry, K kept, settlement, a clear)
const CS = "c2b7c2b7-0001-4c2b-8c2b-c2b7c2b7c2b1";
// (BH-0a-1's: the history tail's counters, the cap's gate, the prospective cap, a clear's root, uncounted)
const HC = "4b0a4b0a-0001-4b0a-8b0a-4b0a4b0a4b01";
// (BH-0a-2's: checkpoints: the store, eligibility, the token, settlement)
const CK = "4b0a4b0a-0002-4b0a-8b0a-4b0a4b0a4b02";
const CK2 = "4b0a4b0a-0003-4b0a-8b0a-4b0a4b0a4b03";
const CK3 = "4b0a4b0a-0004-4b0a-8b0a-4b0a4b0a4b04";
const CK4 = "4b0a4b0a-0005-4b0a-8b0a-4b0a4b0a4b05";
const T7 = "e6e6e6e6-0007-4e6e-8e6e-e6e6e6e6e607"; // storage_bytes 1 MiB: a lost answer's hold (a document's fixed charge is over 10,000)
const U1 = "e7e7e7e7-e7e7-4e7e-8e7e-e7e7e7e7e7e7"; // a raise's answer held across a purge and a new generation
const FN = "fe5ce000-0001-4e2e-8e2e-e2e2e2e2e2f1"; // a write in flight when its session is signed out (S07)
const U2 = "e8e8e8e8-e8e8-4e8e-8e8e-e8e8e8e8e8e8"; // a raise's answer held across a downgrade
const U3 = "e9e9e9e9-e9e9-4e9e-8e9e-e9e9e9e9e9e9"; // a batch refused before its forward
const V1 = "eaeaeaea-eaea-4eae-8eae-eaeaeaeaeaea"; // a grant made unusable by a downgrade: given back with no further request
// (after a membership ends, §6.2: retention_days 3, and a day is a second in tests)
const R1 = "d1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1"; // lapses, then renews inside the window
const R2 = "d2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2"; // lapses past the window
const R3 = "d3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3"; // repeated and late notices
const R4 = "d4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4"; // the clock at the boundary
const W1 = "d5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5"; // a purge with more expired reservations than one step takes
const W2 = "d6d6d6d6-d6d6-4d6d-8d6d-d6d6d6d6d6d6"; // the same, the alarm pacing the steps
const Y1 = "d7d7d7d7-d7d7-4d7d-8d7d-d7d7d7d7d7d7"; // a renewal 1 ms before the deadline
const Y2 = "d8d8d8d8-d8d8-4d8d-8d8d-d8d8d8d8d8d8"; // a renewal at the deadline exactly, its period omitted
const Y3 = "d9d9d9d9-d9d9-4d9d-8d9d-d9d9d9d9d9d9"; // a renewal 1 ms after the deadline, a longer period
const X1 = "dbdbdbdb-dbdb-4dbd-8dbd-dbdbdbdbdbdb"; // a plan without sync from the start
const X2 = "dcdcdcdc-dcdc-4dcd-8dcd-dcdcdcdcdcdc"; // a plan that ends between enable and the first batch
const Z0 = "dddddddd-0000-4ddd-8ddd-dddddddddd00"; // turned on with no plan known
const Z1 = "dddddddd-0001-4ddd-8ddd-dddddddddd01"; // a lapse while a claim raise is answered
const P1 = "9a9a9a9a-0001-4a9a-8a9a-9a9a9a9a9a01"; // index ops naming their folder by `parent` (§3)
const P2 = "9a9a9a9a-0002-4a9a-8a9a-9a9a9a9a9a02"; // the client's own wire ops (sync-outbox.ts wireOf), parent and all
const ST1 = "5a5a5a5a-0001-4a5a-8a5a-5a5a5a5a5a01"; // GET /status: never synced, plan with sync
const ST2 = "5a5a5a5a-0002-4a5a-8a5a-5a5a5a5a5a02"; // GET /status: not on the allowlist
const ST3 = "5a5a5a5a-0003-4a5a-8a5a-5a5a5a5a5a03"; // GET /status beside an enable
const ST4 = "5a5a5a5a-0004-4a5a-8a5a-5a5a5a5a5a04"; // GET /status with no plan to be had, then one
const ST5 = "5a5a5a5a-0005-4a5a-8a5a-5a5a5a5a5a05"; // cold statuses and an enable at once, the plan lookup held
const IC = "1c1c1c1c-0001-4c1c-8c1c-1c1c1c1c1c01"; // allowlisted; index_changed (plan-sync-index-changed r1)
const N13 = "c6c6c6c6-0013-4c6c-8c6c-c6c6c6c6c613"; // allowlisted; room for exactly one new document (CORR-SYNC13-3)
const N14 = "c6c6c6c6-0014-4c6c-8c6c-c6c6c6c6c614"; // allowlisted; a legacy account whose new document's init is refused (CORR-SYNC13-4)
const ST6 = "5a5a5a5a-0006-4a5a-8a5a-5a5a5a5a5a06"; // statuses polled with no plan to be had
const J = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab"; // on the seamless Worker only: the hold-enable seam is bound for it there
const AP = "5e5e7e7e-00a1-4e5e-8e5e-5e5e7e7e00a1"; // allowlisted; one object synced, then an account deletion's purge recorded before the account object got it
const AQ = "5e5e7e7e-00a2-4e5e-8e5e-5e5e7e7e00a2"; // allowlisted; as AP, with sync's part of the purge failing once, then with no hook at all
const AR = "5e5e7e7e-00a3-4e5e-8e5e-5e5e7e7e00a3"; // allowlisted; as AQ, sync's part failing once, with a sharing-only purge already draining
const AS = "5e5e7e7e-00a4-4e5e-8e5e-5e5e7e7e00a4"; // allowlisted; as AR, with no hook at all
const AT = "5e5e7e7e-00a5-4e5e-8e5e-5e5e7e7e00a5"; // allowlisted; synced data still being deleted when sharing's part of the purge is over
const AU = "5e5e7e7e-00a6-4e5e-8e5e-5e5e7e7e00a6"; // allowlisted; a sharing-only purge alone: its synced data stays
const AV = "5e5e7e7e-00a7-4e5e-8e5e-5e5e7e7e00a7"; // allowlisted; an 'active' row in D1 for an account object that never existed, then an account deletion
const AW = "5e5e7e7e-00a8-4e5e-8e5e-5e5e7e7e00a8"; // allowlisted; a row of a newer generation than its account object retired, then an account deletion
const AX = "5e5e7e7e-00a9-4e5e-8e5e-5e5e7e7e00a9"; // never turned sync on, then an account deletion
const AY = "5e5e7e7e-00b0-4e5e-8e5e-5e5e7e7e00b0"; // allowlisted; a registration held before its D1 row (SYNC_TEST_HOLD_ENABLE), resumed after an account deletion
const RS1 = "5e5e7e7e-0001-4e5e-8e5e-5e5e7e7e0001"; // allowlisted; synced documents, a blob and a shared file, then "Delete my synced data"

let failures = 0;
let count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}

const script = buildEntry("test-entry.ts");
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
// (an entry without the test seams' flag, as a deployed one is)
const plainScript = buildEntry("test-noseams-entry.ts");
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_TEST_CLEAR_HISTORY: "on" };
const URL_KEY = "url-key";
const LOSE = "fa17fa17fa17";
// ---- the accounts' plans (§6): collected here, then written to the test_plans table the test entry's plan seam reads
// (share/test-plans.ts) once D1 is migrated; a plan changed later with setPlan(account, l), null for none
const plans = new Map();
// (one storage_bytes for sharing and sync together, §6.1)
// (each document keeps 8 fence rows, the floor, unless said: its fixed charge is then 4 KiB + 8 × 192 B, LIMIT-PR13-1)
const sync = (storage, reads, rows = 8) => ({ storage_bytes: storage, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: reads, ...(rows === null ? {} : { doc_fence_rows: rows }) } });
// (A's storage is 16 MiB: its documents carry the errata's fixed charge, 13 pages / 0.94 each; the file test of storage_full
// lowers it for a moment, by a signed notice)
plans.set(A, sync(16 << 20, 60_000));
plans.set(B, sync(1 << 20, 1 << 20));
plans.set(AP, sync(1 << 20, 1 << 20));
plans.set(AQ, sync(1 << 20, 1 << 20));
plans.set(AR, sync(1 << 20, 1 << 20));
plans.set(AS, sync(1 << 20, 1 << 20));
plans.set(AT, sync(1 << 20, 1 << 20));
plans.set(AU, sync(1 << 20, 1 << 20));
plans.set(AV, sync(1 << 20, 1 << 20));
plans.set(AW, sync(1 << 20, 1 << 20));
plans.set(AY, sync(1 << 20, 1 << 20));
plans.set(D, sync(1 << 20, 1 << 20));
plans.set(E, sync(1 << 20, 1 << 20));
plans.set(F, { ...sync(1000, 1 << 20), issued: 10 });
plans.set(G, sync(1 << 20, 1 << 20));
plans.set(H, sync(1 << 20, 1 << 20));
plans.set(I, sync(1 << 20, 1 << 20));
plans.set(K, sync(1 << 20, 1 << 20));
plans.set(L, sync(1 << 20, 1 << 20));
plans.set(M, sync(1 << 20, 1 << 20));
for (const t of [T1, T3]) plans.set(t, sync(10_000, 1 << 20));
plans.set(T2, sync(100_000, 1 << 20)); // (room for a document's fixed charge, 13 pages / 0.94, and the batches past it)
plans.set(T7, sync(1 << 20, 1 << 20));
// (K: T8 asks for 5 snapshots kept, T9 for 20, clamped to 8)
const withK = (l, k) => ({ ...l, sync: { ...l.sync, snapshots_kept: k } });
plans.set(T8, withK(sync(100_000, 1 << 20), 5));
plans.set(T9, withK(sync(100_000, 1 << 20), 20));
for (const v of CV) plans.set(v, sync(1 << 20, 1 << 20));
const withClaims = (l, n) => ({ ...l, sync: { ...l.sync, claims_unused: n } });
plans.set(CW[0], sync(1 << 20, 1 << 20));
plans.set(CW[1], withClaims(sync(1 << 20, 1 << 20), 9));
plans.set(CW[2], withClaims(sync(1 << 20, 1 << 20), 1000));
plans.set(CW[3], sync(1 << 20, 1 << 20));
plans.set(CP, sync(1 << 20, 1 << 20));
plans.set(CQ, sync(1 << 20, 1 << 20));
plans.set(CT, sync(1 << 20, 1 << 20));
plans.set(CR, sync(1 << 20, 1 << 20));
plans.set(CS, sync(1 << 20, 1 << 20));
// (BH-0a-1: room for tails of 4 MiB in several documents, and the pulls that check them exactly)
plans.set(CK4, { ...sync(256 << 20, 1 << 30), sync: { ...sync(256 << 20, 1 << 30).sync, version_bytes: 256 << 20 } });
plans.set(CK3, { ...sync(256 << 20, 1 << 30), sync: { ...sync(256 << 20, 1 << 30).sync, version_bytes: 256 << 20 } });
// (CK2's files up to 31 MiB: the store's checkpoints are real 30 MiB uploads, their bytes the blobs' sizes, CK-3)
plans.set(CK2, { ...sync(256 << 20, 1 << 30), max_file_bytes: 31 << 20, sync: { ...sync(256 << 20, 1 << 30).sync, version_bytes: 256 << 20 } });
plans.set(CK, { ...sync(256 << 20, 1 << 30), sync: { ...sync(256 << 20, 1 << 30).sync, version_bytes: 256 << 20 } });
plans.set(HC, { ...sync(64 << 20, 1 << 30), sync: { ...sync(64 << 20, 1 << 30).sync, version_bytes: 256 << 20 } });
plans.set(T4, sync(1 << 20, 1 << 20, null)); // (no doc_fence_rows: the default, 32)
plans.set(T5, sync(1 << 20, 1 << 20));
plans.set(T6, sync(1 << 20, 1 << 20));
for (const id of [SL1, SL2, SL3, SL5, SL6]) plans.set(id, sync(1 << 20, 1 << 20)); // (SL4: none, so the seam says no plan)
for (const u of [U1, U2, V1]) plans.set(u, sync(10_000, 1 << 20));
plans.set(U3, sync(1 << 20, 1 << 20)); // (room for the document, so the batch reaches its blob's pin)
const plan = (enabled, days = 3) => ({ storage_bytes: 1 << 20, max_file_bytes: 50_000, sync: { enabled, version_bytes: 1000, read_bytes_per_day: 1 << 20, retention_days: days } });
for (const r of [R1, R2, R3, R4, W1, W2, Y1, Y2, Y3, X2]) plans.set(r, plan(true));
plans.set(X1, plan(false));
for (const st of [ST1, ST2, ST3, ST4, ST5, ST6]) plans.set(st, sync(1 << 20, 1 << 20));
plans.set(Z1, plan(true, 100));
plans.set(P1, sync(1 << 20, 1 << 20));
plans.set(P2, sync(1 << 20, 1 << 20));
plans.set(FN, sync(1 << 26, 1 << 26));
plans.set(IC, sync(1 << 20, 1 << 20));
for (const rs of [RS1]) plans.set(rs, sync(1 << 20, 1 << 20));
plans.set(TP3, sync(1 << 20, 1 << 20)); // (a SYNC_ACCOUNTS id beside the test list: the seam's plan, as always; TP1 and TP4 have none there)
plans.set(TP2, sync(1 << 20, 1 << 20)); // (in both lists: a real account, the seam's plan too, max_file_bytes 50,000)
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    {
      ...base,
      name: "sync",
      bindings: { ...shareBindings, SYNC_LAPSED_DELETES: "1", SYNC_ACCOUNTS: `${CV.join(",")},${CW.join(",")},${CP},${CQ},${CT},${CR},${CS},${HC},${CK},${CK2},${CK3},${CK4},${IC},${N13},${N14},${A}, ${AP}, ${AQ}, ${AR}, ${AS}, ${AT}, ${AU}, ${AV}, ${AW}, ${AY}, ${B},${D},${E},${F},${G},${H},${I},${K},${L},${M},${T1},${T2},${T3},${T4},${T5},${T6},${T7},${T8},${T9},${U1},${U2},${U3},${V1},${R1},${R2},${R3},${R4},${W1},${W2},${Y1},${Y2},${Y3},${X1},${X2},${Z0},${Z1},${ST1},${ST3},${ST4},${ST5},${ST6},${P1},${P2},${SL1},${SL2},${SL3},${SL4},${SL5},${SL6},${RS1},${FN}`, SYNC_URL_KEY: URL_KEY, FILES_ORIGIN: "https://files.test", SYNC_SITE_ORIGIN: SITE, SYNC_TEST_PIN_MS: "1000", SYNC_TEST_SLOW: process.env.SYNC_TEST_SLOW ?? "", SYNC_FENCE_SKEW_MS: "100", SYNC_TEST_LOSE: LOSE, SYNC_TEST_NO_WORKER_DELETE: "1", SYNC_TEST_FAIL_ENROLL: H, SYNC_TEST_HOLD_ENABLE: `${I},${K},${AY}`, SYNC_TEST_FAIL_SHARING_READ: `${SL2},${SL3},${SL4}` },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["sagebrush.test/*", "files.test/*"],
      ratelimits: { SYNC_PREAUTH: { namespace_id: "1001", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81001", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91001", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "1003", simple: { limit: 100000, period: 60 } } },
    },
    // the user-content Worker's signed reads with a tight per-IP limit, 2 a minute; and one with none
    {
      ...base,
      name: "files-tight",
      bindings: { SYNC_URL_KEY: URL_KEY },
      routes: ["tightfiles.test/*"],
      ratelimits: { SYNC_FILES_LIMIT: { namespace_id: "1004", simple: { limit: 2, period: 60 } } },
    },
    { ...base, name: "files-open", bindings: { SYNC_URL_KEY: URL_KEY }, routes: ["openfiles.test/*"] },
    // every seam's binding, but the entry doesn't turn the seams on (nor the plan seam: J has DEV's fixed plan, SHARE_DEV 1)
    {
      ...base,
      script: plainScript,
      name: "plain",
      bindings: { ...shareBindings, SYNC_ACCOUNTS: J, SYNC_TEST_PIN_MS: "1000", SYNC_TEST_SLOW: process.env.SYNC_TEST_SLOW ?? "", SYNC_TEST_HOLD_ENABLE: J, SYNC_TEST_FAIL_ENROLL: "nobody", SYNC_TEST_FAIL_SHARING_READ: J },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["plain.test/*"],
      ratelimits: { SYNC_PREAUTH: { namespace_id: "1007", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81007", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91007", simple: { limit: 1000000, period: 60 } } },
    },
    // sync's bindings, but none of the three ingress limits: off (LIMIT-321-1)
    {
      ...base,
      name: "nolimit",
      bindings: { ...shareBindings, SYNC_ACCOUNTS: A },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["nolimit.test/*"],
    },
    // a tight failure limit: 3 a minute
    {
      ...base,
      name: "tight",
      bindings: { ...shareBindings, SYNC_ACCOUNTS: A },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["tight.test/*"],
      ratelimits: { SYNC_PREAUTH: { namespace_id: "1002", simple: { limit: 3, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81002", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91002", simple: { limit: 1000000, period: 60 } } },
    },
    // the same code with no sync bindings, as a deployment without sync's has
    // DEV's synthetic test accounts: the test list beside the secret one (SHARE_DEV 1), and the test list bound where
    // SHARE_DEV isn't 1 (its fixed plan must not apply there)
    {
      ...base,
      name: "testdev",
      bindings: { ...shareBindings, SYNC_ACCOUNTS: `${TP2},${TP3}`, SYNC_TEST_ACCOUNTS: `${TP1},${TP2}` },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["testdev.test/*"],
      ratelimits: { SYNC_PREAUTH: { namespace_id: "1021", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81021", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91021", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "1022", simple: { limit: 100000, period: 60 } } },
    },
    {
      ...base,
      name: "testnodev",
      bindings: { ...Object.fromEntries(Object.entries(shareBindings).filter(([k]) => k !== "SHARE_DEV")), SYNC_TEST_ACCOUNTS: TP4 },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["testnodev.test/*"],
      ratelimits: { SYNC_PREAUTH: { namespace_id: "1024", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81024", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91024", simple: { limit: 1000000, period: 60 } } },
    },
    { ...base, name: "prod", bindings: shareBindings, routes: ["prod.test/*"] },
  ],
}));
const db = await mf.getD1Database("SHARE_DB", "sync");
await migrate(db);
// (one SHARE_DB for every Worker here: the plan seam of each test-entry Worker reads this table; an account with no row has
// no plan, as an account a plan source doesn't know.  The noseams Worker has no seam: DEV's fixed plan, SHARE_DEV 1)
await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
await db.batch([...plans].map(([a, l]) => db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, JSON.stringify(l))));
/** Set `a`'s plan (null: no plan). */
const setPlan = (a, l) => db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2) ON CONFLICT(account_id) DO UPDATE SET plan = ?2").bind(a, l === null ? null : JSON.stringify(l)).run();
/** Hold (true) or let go (false) every plan lookup for `a`, at the seam. */
const holdPlan = (a, on) => db.prepare("UPDATE test_plans SET held = ?2 WHERE account_id = ?1").bind(a, on ? 1 : 0).run();

// ---- G-3a (security audit G-3): every response with a body that the product sends is typed and nosniff, so a
// same-origin <script src> can't run it.  Redirects carry no body (not checked: the MIME check applies to where one
// leads).  Counted by kind and status; each miss is listed (G3A-MISS kind status), so a control's set can be compared.
const sniff = { counts: new Map(), misses: new Set() };
function sniffed(kind, r) {
  if (r.status >= 300 && r.status < 400) return r;
  const k = `${kind} ${r.status}`;
  sniff.counts.set(k, (sniff.counts.get(k) ?? 0) + 1);
  if (r.headers.get("x-content-type-options") !== "nosniff") sniff.misses.add(k);
  return r;
}
function sniffReport(need) {
  for (const [kind, test, what] of need) {
    const n = [...sniff.counts].filter(([k]) => k.split(" ")[0] === kind && test(+k.split(" ")[1])).reduce((a, [, c]) => a + c, 0);
    ok(n >= 1, `G-3a: ${kind} ${what} responses checked for nosniff (${n})`);
  }
  for (const m of [...sniff.misses].sort()) console.log(`G3A-MISS ${m}`);
  console.log(`G3A-COUNTS ${[...sniff.counts].sort().map(([k, c]) => `${k.replace(" ", ":")}=${c}`).join(" ")}`);
  const total = [...sniff.counts.values()].reduce((a, b) => a + b, 0);
  ok(sniff.misses.size === 0, `G-3a: every product response with a body is nosniff (${total} checked; by kind and status: ${[...sniff.counts].sort().map(([k, c]) => `${k}=${c}`).join(", ")})`);
}
// (/api/sync/ only, and not a WebSocket upgrade: those reach the Durable Objects, whose own answers are exempt, plan r4)
const syncApi = (path, init) => /^\/api\/sync\//.test(new URL("https://x" + path).pathname) && !/websocket/i.test(new Headers(init.headers ?? {}).get("upgrade") ?? "");
// (anything else is the very promise it was before G-3a, so no other request's timing changes)
const fetchAt = (origin, path, init = {}) => {
  const p = dispatch(mf, origin + path, { redirect: "manual", ...init });
  return syncApi(path, init) ? p.then((r) => sniffed("sync", r)) : p;
};
// (a read on the user-content domain (files., tightfiles., openfiles.): redirects not followed, so that dispatch() checks
// the answer is the files Worker's own and sets no cookie (review finding U1); a followed answer isn't checked (#5816))
const filesAt = (url, init = {}, via = dispatch) => via(mf, url, { redirect: "manual", ...init });
const signIn = makeSignIn(fetchAt, SITE);
const post = (session, path, body, extra = {}) => fetchAt(SITE, path, { method: "POST", headers: { cookie: session, origin: SITE, "content-type": "application/json", ...extra }, body: JSON.stringify(body ?? {}) });

/** A socket on the account object, with a queue of the messages it gets (test-harness.mjs). */
const socket = makeSocket(fetchAt, SITE, (id) => clientOfId(id), resendExpired);
async function hello(s, device, index_after = 0) {
  s.send({ t: "hello", v: 3, device, name: "test", index_after });
  const w = await s.next((m) => m.t === "welcome" || m.t === "error");
  const ix = await s.next((m) => m.t === "index");
  return { welcome: w, index: ix };
}

// ---- patches: ids, envelopes, bodies
const enc = new TextEncoder();
const pid = (t, client) => t.toString(36).padStart(11, "0") + "_" + client;
// Only these two refusals say the request expired without committing. A lost answer, for example,
// must stay visible to the tests. Each resend uses the same batch and a new request number.
const callExpired = (r) => r?.t === "error" && r.code === "busy" && r.detail?.message === "this call expired; send again";
const sendAgain = (r) => callExpired(r) || (r?.t === "error" && r.code === "busy" && r.detail?.message === "this forward expired; send again");
function resendExpired(send) {
  return sharedResends(4)(send); // first send plus four resends
}
// (several sends that share one retry budget (#6515, BH-0a-1's clear roots): each `resend(send)` is sent once, and again
// while its answer is "busy: this call expired; send again" or "busy: this forward expired; send again", word for word,
// at most `resends` times in all, across every call, so the sends stay bounded rather than multiplying per call)
function sharedResends(resends) {
  return async (send) => {
    let r = await send();
    while (resends > 0 && sendAgain(r)) resends--, r = await send();
    return r;
  };
}
// (a document's recount for rows that read its totals: none (no such document) fails a row naming the call's line, and
// gives back a recount whose numbers are NaN, so every comparison of them is false; the calls that pass them on skip
// a missing one)
const NO_RECOUNT = Object.freeze({ do_bytes: NaN, total: NaN, total_rev: NaN, recount: NaN, counting: NaN });
async function recountOf(d) {
  // (the caller's line, taken before the await, which would lose it)
  const at = new Error().stack.split("\n")[2]?.trim();
  const r = await d.testRecount();
  if (r === null) ok(false, `a recount found no such document (${at})`);
  return r ?? NO_RECOUNT;
}
// (the helper itself: it sends again on those two answers only, at most 5 times, and returns whatever came last)
{
  const EXP = { t: "error", code: "busy", detail: { message: "this call expired; send again" } };
  // (a scripted send that throws past 10 sends, so a helper without its cap fails here rather than looping forever)
  const script = (answers) => { let n = 0; return { send: async () => { if (++n > 10) throw new Error("sent more than 10 times"); return answers[Math.min(n - 1, answers.length - 1)]; }, sent: () => n }; };
  const capped = async (s) => { try { return await resendExpired(s.send); } catch (e) { return { thrown: e.message }; } };
  const a = script([EXP, EXP, { t: "ack" }]);
  ok((await resendExpired(a.send))?.t === "ack" && a.sent() === 3, `resendExpired: an expired call is sent again until it is answered (${a.sent()} sends)`);
  const b = script([{ t: "error", code: "busy", detail: { message: "another checkpoint of this document is being registered" } }, { t: "ack" }]);
  ok((await resendExpired(b.send))?.code === "busy" && b.sent() === 1, `resendExpired: any other answer, busy included, is the answer: sent once (${b.sent()})`);
  const c = script([EXP]);
  ok(callExpired(await capped(c)) && c.sent() === 5, `resendExpired: at most 5 sends, then the last answer, still expired (${c.sent()})`);
  // (only those refusals, word for word: another busy answer that also says "expired" is the answer, sent once)
  const d = script([{ t: "error", code: "busy", detail: { message: "this forward expired" } }, { t: "ack" }]);
  ok((await resendExpired(d.send))?.code === "busy" && d.sent() === 1, `resendExpired: a different "expired" message is the answer: sent once (${d.sent()})`);
  // (#6156: nor that refusal with more text around it)
  for (const m of ["this call expired; send again after reconnecting", "note: this call expired; send again"]) {
    const e = script([{ t: "error", code: "busy", detail: { message: m } }, { t: "ack" }]);
    ok((await resendExpired(e.send))?.code === "busy" && e.sent() === 1, `resendExpired: "${m}" is not that refusal word for word: the answer, sent once (${e.sent()})`);
  }
  const FWD = { t: "error", code: "busy", detail: { message: "this forward expired; send again" } };
  const mixed = script([FWD, EXP, { t: "ack" }]);
  ok((await resendExpired(mixed.send))?.t === "ack" && mixed.sent() === 3, "resendExpired: the same budget covers expired forwards and calls");
  const lost = { t: "error", code: "busy", detail: { message: "the document didn't answer; send again" } };
  const once = script([lost, { t: "ack" }]);
  ok((await resendExpired(once.send)) === lost && once.sent() === 1, "resendExpired: a lost answer is returned unchanged");
  // #6515: the claim and three clears together get at most two resends.
  for (const always of [EXP, FWD]) {
    const resend = sharedResends(2);
    const e = script([always]);
    const got = [];
    for (let i = 0; i < 4; i++) got.push(await resend(e.send));
    ok(got.every(sendAgain) && e.sent() === 6, `sharedResends: always "${always.detail.message}": 4 sends, 2 resends in all (${e.sent()} sends)`);
  }
  const f = script([FWD, { t: "ack" }]);
  const resendF = sharedResends(2);
  ok((await resendF(f.send))?.t === "ack" && f.sent() === 2, `sharedResends: an expired forward is sent again until it is answered (${f.sent()} sends)`);
  // (only those refusals, word for word: another busy, or one that only says "expired", is the answer, sent once)
  for (const other of [{ t: "error", code: "busy", detail: { message: "this forward expired" } }, { t: "error", code: "busy", detail: { message: "another checkpoint of this document is being registered" } }, { t: "error", code: "invalid", detail: { message: "this forward expired; send again" } }, { t: "error", code: "rate", detail: { message: "too many claims", retry_after: 1000 } }, { t: "error", code: "busy", detail: { message: ["this call expired; send again"] } }]) {
    const g = script([other, { t: "ack" }]);
    ok((await sharedResends(2)(g.send)) === other && g.sent() === 1, `sharedResends: ${JSON.stringify(other)} is the answer: sent once (${g.sent()})`);
  }
}

/** A batch for `doc`: each patch [cseq, id, parents, payload text, blobs?]. */
function batch(doc, epoch, patches, extra = {}) {
  const bodies = patches.map((p) => enc.encode(p[3] ?? `{"patch":${JSON.stringify(p[1])}}`));
  const body = Buffer.concat(bodies.map((b) => Buffer.from(b)));
  return { t: "batch", doc, epoch, patches: patches.map((p, i) => ({ cseq: p[0], id: p[1], parents: p[2], size: bodies[i].length, ...(p[4] ? { blobs: p[4] } : {}) })), body: body.toString("base64"), ...extra };
}
// r9 §5.7's charges and its errata's (addendum 1), recomputed here from the plan's tables, independently of
// web/cloud/sync/charge.ts: a batch row is 192 + its envelopes (each ≥ 64 B) + body + 32, a ranges row 160 + its ids
// (each ≥ 16 B), or either row's pages / 0.94 if more; a clients row 128, or its pages / 0.94 if more (2b-2). The account holds a batch's row plus a
// ranges row and a clients row for each of its clients.
// (a document's fixed charge: 14 pages / 0.94, 61,005 B (13 on DEV and the alarm's _cf_METADATA page), and its fence
// reserve, 192 B a fence row; 8 rows here, 32 by default)
const FLOOR14 = Math.ceil((14 * 4096) / 0.94);
const META = FLOOR14 + 8 * 192;
const META_DEFAULT = FLOOR14 + 32 * 192;
const envsC = (es) => Buffer.byteLength(JSON.stringify(es)) + es.reduce((n, e) => n + Math.max(0, 64 - Buffer.byteLength(JSON.stringify(e))), 0);
// (a record's pages, by SQLite's file format §1.6: a 4,096 B page keeps 4,088 B of cells, each its record + 12 B, as many
// to a page as fit; a record over 4,061 B keeps its first 489 B — or 489 + (r − 489) mod 4,092 when that is ≤ 4,061 —
// in its leaf, the rest in 4,092 B overflow pages)
function pagesOf(r) {
  let inLeaf = r, overflow = 0;
  if (r > 4061) {
    const k = 489 + ((r - 489) % 4092);
    inLeaf = k > 4061 ? 489 : k;
    overflow = (r - inLeaf) / 4092;
    if (!Number.isInteger(overflow)) overflow = Math.floor(overflow) + 1;
  }
  const perPage = Math.floor(4088 / (inLeaf + 12));
  return overflow * 4096 + 4096 / perPage;
}
const orPages = (r9, pages) => Math.max(r9, Math.ceil(pages / 0.94));
/** A batch row; its record: envelopes, body, the blobs once each, author + writer + device, and 88 B. */
const rowC = (es, bodyLen, dev = dev1) => {
  const blobs = [...new Set(es.flatMap((e) => e.blobs ?? []))];
  const record = Buffer.byteLength(JSON.stringify(es)) + bodyLen + (blobs.length ? Buffer.byteLength(JSON.stringify(blobs)) : 0) + "person".length + 2 * dev.length + "session:".length + 88;
  return orPages(192 + envsC(es) + bodyLen + 32, pagesOf(record));
};
// (a record, by SQLite's file format §2.1, at most: a 1-byte header size, a serial type per column (1 B for an
// integer, the varint of 13 + 2n for an n-byte text), the texts, and each integer at 8 B, the safe-integer domain's
// widest, LIMIT-36-2)
const recB = (texts, ints) => 1 + ints + texts.reduce((n, t) => n + (13 + 2 * t < 128 ? 1 : 13 + 2 * t < 16384 ? 2 : 3), 0) + 8 * ints + texts.reduce((n, t) => n + t, 0);
/** A ranges row (schema v3): its record (client, first and last id, the ids' JSON; epoch, first_cseq, last_cseq, seq) and its two index entries (client; epoch, first_cseq, rowid) and (client, first id; epoch, rowid). */
const rangeC = (ids) => {
  const r9 = 160 + ids.reduce((n, id) => n + Math.max(16, Buffer.byteLength(id)), 0);
  const client = ids[0].length - 12;
  return orPages(r9, pagesOf(recB([client, ids[0].length, ids.at(-1).length, JSON.stringify(ids).length], 4)) + pagesOf(recB([client], 3)) + pagesOf(recB([client, ids[0].length], 2)));
};
/** A clients row (schema v3, 2b-2): 128, or its record's pages / 0.94 if more (client, writer, last id; 4 integers); a legacy document's adds its key's index entry (client; epoch, rowid). */
const clientsC = (client, writer, lastId, legacy = false) =>
  orPages(128, pagesOf(recB([Buffer.byteLength(client), Buffer.byteLength(writer), Buffer.byteLength(lastId)], 4)) + (legacy ? pagesOf(recB([Buffer.byteLength(client)], 2)) : 0));
const clientOfId = (id) => id.slice(id.indexOf("_") + 1);
const clientIds = (es) => { const m = new Map(); for (const e of es) { const c = e.id.slice(e.id.indexOf("_") + 1); m.set(c, [...(m.get(c) ?? []), e.id]); } return [...m.values()]; };
/** The account's hold for batch message `m`. */
// (the account doesn't know a document's schema: it holds each clients row as a legacy document charges it, the larger)
const holdOf = (m, dev = dev1) => rowC(m.patches, Buffer.from(m.body, "base64").length, dev) + clientIds(m.patches).reduce((n, ids) => n + rangeC(ids) + clientsC(clientOfId(ids[0]), "session:" + dev, ids.at(-1), true), 0);
/** What batch message `m` adds when all of it is new, `fresh` of its clients new to the document. */
const chargeOf = (m, fresh, dev = dev1) => rowC(m.patches, Buffer.from(m.body, "base64").length, dev) + clientIds(m.patches).reduce((n, ids, i) => n + rangeC(ids) + (i < fresh ? clientsC(clientOfId(ids[0]), "session:" + dev, ids.at(-1)) : 0), 0);
const payloads = (item) => {
  const b = Buffer.from(item.body, "base64");
  let at = 0;
  return item.patches.map((e) => b.subarray(at, (at += e.size)).toString());
};

// ---- the flag and the gates (§2, §11)
{
  const sp = await signIn(A, "https://prod.test");
  let r = await fetchAt("https://prod.test", "/api/sync/v1/enable", { method: "POST", headers: { cookie: sp, origin: "https://prod.test", "content-type": "application/json" }, body: "{}" });
  ok(r.status === 404 && (await r.json()).error === "sync is not enabled here", "without the sync bindings, sync is a 404 (the flag)");
  // the test seams are off in any Worker not built from the test entry, whatever is bound
  const sj = await signIn(J, "https://plain.test");
  const ej = await fetchAt("https://plain.test", "/api/sync/v1/enable", { method: "POST", headers: { cookie: sj, origin: "https://plain.test", "content-type": "application/json" }, body: "{}" });
  const bj = await ej.json();
  ok(ej.status === 200 && bj.state === "active" && bj.held === undefined, "a Worker without the test entry ignores the seams' bindings: the hold-enable seam bound for this account does nothing");
  const pj = await fetchAt("https://plain.test", "/api/sync/v1/status", { headers: { cookie: sj, origin: "https://plain.test" } });
  const pjb = await pj.json();
  ok(pjb.marks === 40, "status says how many marks a hello may have: " + pjb.marks);
  ok(Number.isSafeInteger(pjb.limit_bytes) && Number.isSafeInteger(pjb.used_bytes) && pj.headers.get("x-sync-test-sharing-read") === null, "…and the sharing-read failure seam bound for it does nothing either: status gives its storage line (" + JSON.stringify({ limit_bytes: pjb.limit_bytes, used_bytes: pjb.used_bytes }) + ")");
  const sn = await signIn(A, "https://nolimit.test");
  r = await fetchAt("https://nolimit.test", "/api/sync/v1/enable", { method: "POST", headers: { cookie: sn, origin: "https://nolimit.test", "content-type": "application/json" }, body: "{}" });
  ok(r.status === 404, "with the objects bound but none of the three limits, sync is off too");
  // requests with no session count against the failure limit: past it they get 429, not 401
  await clearOfMinuteEdge();
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await fetchAt("https://tight.test", "/api/sync/v1/enable", { method: "POST", headers: { origin: "https://tight.test", "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: "{}" })).status);
  ok(codes.join() === "401,401,401,429,429", "failures (no session) count against a limit per IP, and past it get 429: " + codes.join());
  const r429 = await (await fetchAt("https://tight.test", "/api/sync/v1/enable", { method: "POST", headers: { origin: "https://tight.test", "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: "{}" })).json();
  ok(r429.error === "rate" && r429.limit === "failed_sync_per_ip" && r429.retry_after === 60_000, "and the 429 names the failure limit and says how long to wait: the limit's minute (LIMIT-SYNC-STATUS-1): " + JSON.stringify(r429));
  r = await fetchAt("https://tight.test", "/api/sync/v1/enable", { method: "POST", headers: { origin: "https://tight.test", "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" }, body: "{}" });
  ok(r.status === 401, "another IP has its own limit");
  const sa = await signIn(A);
  ok((await post(null, "/api/sync/v1/enable", {})).status === 401, "no session: 401");
  ok((await fetchAt(SITE, "/api/sync/v1/enable", { method: "POST", headers: { cookie: sa, origin: "https://evil.test" } })).status === 403, "a cross-site request is refused");
  const sc = await signIn(C);
  ok((await post(sc, "/api/sync/v1/enable", {})).status === 403, "an account not in SYNC_ACCOUNTS can't turn sync on");
  ok((await socket(sc)).status === 403, "nor open a socket");
  ok((await socket(sa)).status === 403, "a socket before sync is turned on is refused");
  const e = await post(sa, "/api/sync/v1/enable", {});
  ok(e.status === 200 && JSON.stringify(await e.json()) === JSON.stringify({ state: "active", generation: 1 }), "turning sync on: generation 1");
  ok((await post(sa, "/api/sync/v1/enable", {})).status === 200, "again is a no-op");
  ok((await socket(sa, "https://evil.test")).status === 403, "a socket upgrade from another origin is refused (cross-site WebSocket hijacking)");
}

const sa = await signIn(A);
await post(sa, "/api/sync/v1/enable", {});
const sb = await signIn(B);
await post(sb, "/api/sync/v1/enable", {});

// ---- hello, and ops decided once each in dseq order (§3, §5.2)
const dev1 = "device-one-0001";
const dev2 = "device-two-0002";
{
  // B1a (plan-exact-only-delta r1; version 3 since blobs are named by address on the wire): protocol version 3 only.
  // A v1 or v2 client is refused `invalid`, as is any other version, and nothing it sends after is taken: its ops are
  // refused (no hello); the v3 hello below then finds an empty log
  const s1 = await socket(sa);
  for (const v of [1, 2]) {
    s1.send({ t: "hello", v, device: "device-old-v1-01", name: "old", index_after: 0 });
    const e = await s1.next((m) => m.t === "welcome" || m.t === "error");
    ok(e?.t === "error" && e.code === "invalid" && /protocol version 3 only/.test(e.detail?.message ?? e.message ?? JSON.stringify(e)), `B1a: a v${v} hello is refused invalid, "protocol version 3 only": ` + JSON.stringify(e));
  }
  const e1 = await s1.ask({ t: "ops", ops: [{ dseq: 1, t: 1001, by: "person", kind: "folder", op: "mkdir", path: "/old" }] });
  ok(e1?.t === "error" && e1.code === "invalid", "B1a: after a refused hello, the old client's ops are refused too: " + JSON.stringify(e1));
  s1.ws.close();
  const s = await socket(sa);
  ok(s.status === 101, "the account socket opens");
  const { welcome, index } = await hello(s, dev1);
  ok(welcome?.t === "welcome" && welcome.v === 3 && welcome.next_dseq === 1 && welcome.state === "active" && welcome.generation === 1, "welcome, with the generation (for Delete my synced data)");
  ok(index?.t === "index" && index.ops.length === 0 && index.more === false, "an empty index");
  const nb = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const op = (dseq, o) => ({ dseq, t: 1000 + dseq, by: "person", kind: "folder", ...o });
  let a = await s.ask({ t: "ops", ops: [op(1, { op: "mkdir", path: "/A" }), op(2, { op: "create", path: "/A/n.ipynb", kind: "notebook", ref: nb })] });
  ok(a?.t === "ack" && a.ops.length === 2 && a.ops?.[0].seq === 1 && a.ops?.[1].seq === 2, "two ops accepted, in order");
  a = await s.ask({ t: "ops", ops: [op(1, { op: "mkdir", path: "/A" }), op(2, { op: "create", path: "/A/n.ipynb", kind: "notebook", ref: nb })] });
  ok(a?.ops?.[0].seq === 1 && a.ops?.[1].seq === 2, "resent ops get the same answer, and aren't applied twice");
  a = await s.ask({ t: "ops", ops: [op(4, { op: "mkdir", path: "/B" })] });
  ok(a?.t === "error" && a.code === "order" && a.detail.next_dseq === 3, "a gap in dseq is refused with next_dseq");
  a = await s.ask({ t: "ops", ops: [op(3, { op: "mkdir", path: "/x/../y" }), op(4, { op: "forget", path: "/A/n.ipynb", kind: "notebook", by: "agent:helper" }), op(5, { op: "mkdir", path: "/C" })] });
  ok(a?.ops?.[0].code === "invalid" && a.ops?.[1].code === "forbidden" && a.ops?.[2].seq === 3, "a bad path and an agent's forget are refused; the op after them applies");
  a = await s.ask({ t: "ops", ops: [op(3, { op: "mkdir", path: "/x/../y" }), op(4, { op: "mkdir", path: "/Z" })] });
  ok(a?.ops?.[0].code === "invalid" && a.ops?.[1].code === "forbidden", "a refusal is final: the same dseq gets the same refusal, whatever is sent");
  a = await s.ask({ t: "ops", ops: [op(6, { op: "mkdir", path: "/D", extra: 1 })] });
  ok(a?.ops?.[0]?.code === "invalid", "an unknown field in an op is refused");
  a = await s.ask({ t: "pull_index", after: 1 });
  ok(a?.t === "index" && a.ops.map((o) => o.seq).join() === "2,3", "pull_index from a seq");
  const s2 = await socket(sa);
  const h2 = await hello(s2, dev2, 0);
  ok(h2.welcome.next_dseq === 1 && h2.index.ops.length === 3, "another device gets the whole log, and its own dseq");
  // (marks.ts: a device proves its place in the log; one that sends none sees no `common`)
  {
    // (the digests computed here again, without marks.ts's code: none of these ops has nested fields)
    const COVERED = ["device", "dseq", "t", "by", "op", "path", "to", "kind", "ref", "fid", "sha256", "size", "base", "parent", "head", "adds", "releases", "chain_gen", "signer", "sig"];
    let upTo = "";
    const [m1, m2, m3] = h2.index.ops.map((o) => ({ seq: o.seq, digest: (upTo = createHash("sha256").update("sagebrush sync mark 1\n" + upTo + "\n" + JSON.stringify([o.seq, ...COVERED.map((k) => o[k] ?? null)])).digest("hex")) }));
    const asked = async (marks, index_after = 0) => {
      const x = await socket(sa);
      x.send({ t: "hello", v: 3, device: dev2, name: "test", index_after, marks });
      const r = await x.next((m) => m.t === "welcome" || m.t === "error");
      x.ws.close();
      return r;
    };
    const none = "0".repeat(64);
    ok(!("common" in h2.welcome) && !("place" in h2.welcome), "no marks sent: welcome has no common and no place");
    ok((await asked([m3, m1])).common === 3, "marks of entries as the page gave them: common is the newest");
    ok((await asked([{ ...m3, digest: none }, { ...m2, digest: none }, m1])).common === 1, "other entries at the newest marks' seqs: common is the next one's");
    ok((await asked([{ seq: 9, digest: m3.digest }, m1])).common === 1, "a mark past the log's end: common is the next one's");
    ok((await asked([{ ...m3, digest: m1.digest }])).common === 0, "none of them there: 0");
    const [p0, p2, p9] = [await asked([]), await asked([], 2), await asked([], 9)];
    ok(p0.common === 0 && !("place" in p0) && p2.place === m2.digest && !("place" in p9), "place: the digest at index_after, and none at 0 or past the end");
    ok((await asked([m1, m3])).code === "invalid" && (await asked("x")).code === "invalid" && (await asked(Array.from({ length: 41 }, (_, i) => ({ seq: 41 - i, digest: none })))).code === "limit", "marks out of order, not a list, or more than 40: refused");
  }
  const a2 = await s2.ask({ t: "ops", ops: [op(1, { op: "mkdir", path: "/E" })] });
  ok(a2?.ops?.[0].seq === 4, "the server's seq orders both devices' ops");
  s.ws.close();
  s2.ws.close();
}

// ---- batches: exact membership, framing, compare-and-swap (§4.1-4.4)
const docA = "0123456789ab";
{
  const s = await socket(sa);
  await hello(s, dev1);
  const X = "clientXXXX", Y = "clientYYYY";
  // (2b-3, r9 §5.8: a client is claimed before any batch of it, and the claim makes the document; a batch makes neither)
  let a = await s.ask({ ...batch(docA, 1, [[1, pid(100, X), []]]), fgen: { [X]: 0 }, noClaim: true });
  ok(a?.t === "error" && a.code === "unknown_client" && a.detail?.client === X, "2b-3: a batch before its client's claim is refused, unknown_client, and makes no document: " + JSON.stringify(a));
  a = await s.ask(batch(docA, 1, [[1, pid(100, X), [], "p1"], [2, pid(300, X), [pid(100, X)], "p2"]], { kind: "board" }));
  ok(a?.t === "ack" && a.batch.seq === 1 && a.batch.new === 2 && a.batch.head.seq === 1, "a new board's first batch");
  a = await s.ask(batch(docA, 1, [[1, pid(100, X), [], "p1"], [2, pid(300, X), [pid(100, X)], "p2"]]));
  ok(a?.batch?.new === 0 && a.batch.resent[pid(100, X)] === 1 && a.batch.resent[pid(300, X)] === 1, "a resend is acknowledged with its original seq, and stores nothing");
  // a reviewer's CORR-D81-1 trace: 300_X accepted; a parent 200_X was never sent
  a = await s.ask(batch(docA, 1, [[1, pid(400, Y), [pid(200, X)]]]));
  ok(a?.t === "error" && a.code === "order", "a parent that was never accepted is refused, though its id is below the client's newest");
  a = await s.ask(batch(docA, 1, [[3, pid(200, X), []]]));
  ok(a?.t === "error" && a.code === "order", "a client's next patch can't have a smaller id than its last");
  a = await s.ask(batch(docA, 1, [[2, pid(250, X), []]]));
  ok(a?.t === "error" && a.code === "conflict", "a cseq reused for another patch is refused, never taken as a resend");
  a = await s.ask(batch(docA, 1, [[4, pid(500, X), []]]));
  ok(a?.t === "error" && a.code === "order" && a.detail.next_cseq === 3, "a gap in cseq is refused with next_cseq");
  // a mixed resend: the old patch is dropped, the new one's payload sliced out
  a = await s.ask(batch(docA, 1, [[2, pid(300, X), [pid(100, X)], "p2"], [3, pid(600, X), [pid(300, X)], "p3-new"]]));
  ok(a?.batch?.new === 1 && a.batch.seq === 2 && a.batch.resent[pid(300, X)] === 1, "a mixed resend stores only the new patch");
  let p = await s.ask({ t: "pull", doc: docA, epoch: 1, after: 1 });
  ok(p?.t === "batches" && p.items.length === 1 && p.items[0].patches.length === 1 && payloads(p.items[0])[0] === "p3-new" && p.items[0].author === "person", "its stored batch holds only that patch, with its own payload, and the server's author");
  const bad = batch(docA, 1, [[4, pid(700, X), [], "abc"]]);
  bad.patches[0].size = 2;
  a = await s.ask(bad);
  ok(a?.t === "error" && a.code === "invalid", "envelopes whose sizes don't add up to the body are refused");
  a = await s.ask({ ...batch(docA, 1, [[4, pid(700, X), []]]), author: "agent:x" });
  ok(a?.t === "error" && a.code === "invalid", "a batch can't name its own author");
  // compare-and-swap (CORR-D81-4)
  a = await s.ask(batch(docA, 1, [[1, pid(800, Y), [pid(600, X)], "y1"]], { expect_head: { epoch: 1, seq: 1 } }));
  ok(a?.t === "error" && a.code === "conflict" && a.detail.head.seq === 2, "expect_head behind the head is a conflict");
  a = await s.ask(batch(docA, 1, [[1, pid(800, Y), [pid(600, X)], "y1"]], { expect_head: { epoch: 1, seq: 2 } }));
  ok(a?.batch?.seq === 3, "expect_head at the head commits");
  a = await s.ask(batch(docA, 1, [[1, pid(800, Y), [pid(600, X)], "y1"]], { expect_head: { epoch: 1, seq: 2 } }));
  ok(a?.batch?.new === 0 && a.batch.resent[pid(800, Y)] === 3, "the same write resent after a lost answer gets its seq, not a conflict");
  // a patchflow client belongs to one writer
  const s2 = await socket(sa);
  await hello(s2, dev2);
  a = await s2.ask(batch(docA, 1, [[2, pid(900, Y), [pid(800, Y)]]]));
  ok(a?.t === "error" && a.code === "forbidden", "another device can't write as a client that isn't its own");
  // another device is told of a change
  const changed = s2.next((m) => m.t === "changed");
  a = await s.ask(batch(docA, 1, [[2, pid(900, Y), [pid(800, Y)], "y2"]]));
  const ch = await changed;
  ok(ch?.doc === docA && ch.head.seq === 4 && ch.by_device === dev1, "the account's other sockets hear `changed`");
  // pull's bounds
  p = await s.ask({ t: "pull", doc: docA, epoch: 1, after: 0, limit: 2 });
  ok(p?.items.length === 2 && p.more === true, "pull pages with `more`");
  p = await s.ask({ t: "pull", doc: docA, epoch: 1, after: 0, limit: 10_000 });
  ok(p?.items.length === 4 && p.more === false, "a limit over the maximum is the maximum");
  s.ws.close();
  s2.ws.close();
}

// ---- isolation (§2)
{
  const s = await socket(sb);
  await hello(s, "device-b-000001");
  let a = await s.ask({ t: "pull", doc: docA, epoch: 1, after: 0 });
  ok(a?.t === "error" && a.code === "unknown_doc", "another account can't pull A's document by its id");
  a = await s.ask(batch(docA, 1, [[1, pid(100, "clientBBBB"), [], "b"]], { kind: "board" }));
  ok(a?.t === "ack" && a.batch.seq === 1, "the same id in another account is another document");
  a = await s.ask({ ...batch(docA, 1, [[2, pid(200, "clientBBBB"), [pid(100, "clientBBBB")]]]), owner: "a".repeat(64) });
  ok(a?.t === "error" && a.code === "unknown_doc", "naming another owner reaches nothing");
  s.ws.close();
}

// ---- the epoch: clear history keeps the document (§4.6, CORR-D81-6)
{
  const s = await socket(sa);
  await hello(s, dev1);
  const R = "clientROOT";
  let a = await s.ask({ t: "clear", doc: docA, expect_head: { epoch: 1, seq: 3 }, root: { patches: [{ cseq: 1, id: pid(1000, R), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(a?.t === "error" && a.code === "conflict", "clear with a stale expect_head is refused");
  a = await s.ask({ t: "clear", doc: docA, expect_head: { epoch: 1, seq: 4 }, root: { patches: [{ cseq: 1, id: pid(1000, R), parents: [pid(900, "clientYYYY")], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(a?.t === "error" && a.code === "invalid", "the root has no parents");
  a = await s.ask({ t: "clear", doc: docA, expect_head: { epoch: 1, seq: 4 }, root: { patches: [{ cseq: 1, id: pid(1000, R), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(a?.t === "ack" && a.batch.head.epoch === 2 && a.batch.seq === 5, "clear: a new epoch, whose first batch is the root" + " " + JSON.stringify(typeof a === "undefined" ? null : a).slice(0, 400));
  s.ws.close();
  // a fresh device, at once
  const f = await socket(sa);
  await hello(f, "device-fresh-01");
  let p = await f.ask({ t: "pull", doc: docA, epoch: 1, after: 0 });
  ok(p?.t === "error" && p.code === "epoch" && p.detail.epoch === 2, "the old epoch can't be pulled");
  p = await f.ask({ t: "pull", doc: docA, epoch: 2, after: 0 });
  ok(p?.items.length === 1 && payloads(p.items[0])[0] === "root", "a fresh device opens the document from its root");
  a = await f.ask(batch(docA, 1, [[3, pid(1100, "clientXXXX"), []]]));
  ok(a?.t === "error" && a.code === "epoch", "a batch of the old epoch is refused, so the old history can't come back");
  a = await f.ask(batch(docA, 2, [[1, pid(1200, "clientNEW1"), [pid(1000, R)], "rebased"]]));
  ok(a?.batch?.seq === 6, "the new epoch takes patches on the root");
  f.ws.close();
}

// ---- the ops rate counts ops, not messages (LIMIT-321-2); messages are bounded in UTF-8 bytes (LIMIT-321-3)
{
  const sd = await signIn(D);
  await post(sd, "/api/sync/v1/enable", {});
  const s = await socket(sd);
  const { welcome } = await hello(s, "device-d-000001");
  let d = welcome.next_dseq;
  const many = (n) => Array.from({ length: n }, () => ({ dseq: d++, t: 1, by: "person", op: "mkdir", path: `/m${d}`, kind: "folder" }));
  let a = await s.ask({ t: "ops", ops: many(500) });
  ok(a?.ops?.length === 500, "500 ops in a message");
  for (let i = 0; i < 3; i++) a = await s.ask({ t: "ops", ops: many(500) });
  ok(a?.ops?.length === 500, "2,000 ops: the whole minute's budget");
  a = await s.ask({ t: "ops", ops: many(100) });
  ok(a?.t === "error" && a.code === "rate" && a.detail.retry_after > 0, "the next 100 ops are over the budget: rate, with retry_after");
  const max = 2 << 20;
  const pad = (n) => JSON.stringify({ t: "x", req: 1, pad: "a".repeat(n) });
  const exact = pad(max - pad(0).length);
  ok(Buffer.byteLength(exact) === max, "(a message of exactly the limit)");
  s.send(JSON.parse(exact));
  const e = await s.next((m) => m.t === "error");
  ok(e?.code === "invalid" && s.closed === null, "a message of exactly 2 MiB is read (and refused only for what it says)");
  // (UTF-16 length under the limit, UTF-8 bytes over it)
  const wide = JSON.stringify({ t: "x", req: 2, pad: "é".repeat(max / 2) });
  ok(wide.length < max && Buffer.byteLength(wide) > max, "(a message under the limit in characters, over it in bytes)");
  s.ws.send(wide);
  const code = await s.whenClosed();
  ok(code === 1009, "is closed with 1009: the limit is in UTF-8 bytes: " + code);
}

// ---- blobs: upload, reads, pins (§4.3, §5.4)
const sha = (b) => createHash("sha256").update(b).digest("hex");
/** Poll `f` until it is truthy, at most `ms` (alarms run in real time, slower under load): its last value. */
/**
 * Miniflare's rate limits count in fixed windows on the clock (epoch = now / period): a sequence that
 * straddles a minute's edge starts again in a new window, and sees no 429.  So a test of one waits
 * until it has `need` ms of its window left (at most that long).
 */
async function clearOfMinuteEdge(need = 10_000) {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < need) await new Promise((r) => setTimeout(r, left + 50));
}
async function until(f, ms = 15_000) {
  const end = Date.now() + ms;
  let v = await f();
  while (!v && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    v = await f();
  }
  return v;
}
/**
 * An account found full is refused for 500 ms (testMode) without asking D1 again; such a refusal carries retry_after, the
 * time left, and one that asked doesn't. On a slow machine that time can be over before the next request, so a refusal is
 * held to what the clock around it says: none asks before the time can be over, and retry_after gives its end where the
 * last one that asked put it. `ask` sends one and answers [code, retry_after]; the first to be seen can be of either kind.
 */
function fullWindow() {
  const w = { asked: 0, kept: 0, wrong: [], ends: null };
  w.see = async (ask) => {
    const t = Date.now(), [code, left] = await ask(), done = Date.now();
    if (code !== "storage_full") return;
    const cached = Number(left) > 0, ends = cached ? [t + left, done + left] : [t + 500, done + 500];
    // (5 ms for the two processes' clocks)
    if (w.ends && (cached ? ends[1] < w.ends[0] - 5 || ends[0] > w.ends[1] + 5 : done < w.ends[0] - 5)) w.wrong.push({ cached, t, done, ends: w.ends, left });
    cached ? w.kept++ : w.asked++;
    if (!cached || !w.ends) w.ends = ends;
  };
  return w;
}
// (an upload's reservation lives 3 s in tests, for the rows that wait for its end. A row that holds one across calls of
// its own sets the deployment's hour first: on a slow machine those calls take longer than 3 s, and the reservation is
// then gone, its object left in R2)
const REAL_WINDOW = 3600_000, TEST_WINDOW = 3000;
const uploadWindow = async (acct, ms) => ok((await acct.testRealUploadWindow({ on: ms === REAL_WINDOW })) === ms, `(uploads reserved for ${ms / 1000} s from here)`);
// (a checkpoint's reservation must reach its document inside the account's reserve window, which the BH-0a-2 blocks
// shorten to 300 ms (testReserveMs): on a loaded runner it can arrive past it, refused invalid {why: late}, nothing
// reserved, its hold kept until the window's end.  As resendExpired does for an expired call, that one answer is sent
// again, at most 5 times, once `settled` has the hold gone; any other answer is the answer.  The rows that test a late
// or held reservation, or a race at a gate, send once)
const reserveLate = (r) => r?.code === "invalid" && r.detail?.why === "late";
async function resendLate(send, settled, tries = 5) {
  let r;
  for (let i = 0; i < tries; i++) {
    r = await send();
    if (!reserveLate(r) || i === tries - 1) break;
    await settled();
  }
  return r;
}
/**
 * A batch from a section that sends many for one account: 20 at once, then 4 a second (LIMITS.batchBurst, batchRate), so
 * a fast machine uses them up where a slow one doesn't. A `rate` refusal is waited out as its answer says, at most
 * three times; any other answer is the answer. (30 s for each: a machine slow for more than 3 s isn't a lost answer.)
 */
async function askRate(s, m) {
  let r = await s.ask(m, { wait: 30_000 });
  for (let i = 0; i < 3 && r?.code === "rate"; i++) {
    await new Promise((ok) => setTimeout(ok, Number(r.detail?.retry_after ?? 1000) + 50));
    r = await s.ask(m, { wait: 30_000 });
  }
  return r;
}
/** Until `doc` has no checkpoint hold left at the account object `acct`, each pass a settlement (as its alarm's) */
const ckGone = (acct, doc) => until(async () => { await acct.testSettleCks(); return !((await acct.testCkHolds()) ?? []).some((h) => h.doc === doc); });
// The store and count fixtures register one checkpoint at a time. Keep the normal
// reservation window and run the final reconciliation at the hold's recorded due time.
async function settleCheckpoint(acct) {
  const holds = await acct.testCkHolds();
  for (const h of holds) {
    ok(h.state === "settled" && Number(h.acked) === 1 && h.due > h.expires, `checkpoint acknowledged before reconciliation: ${h.doc}`);
    await acct.testSettleCks({ at: h.due });
  }
  ok((await acct.testCkHolds()).length === 0, "checkpoint holds gone after final reconciliation");
}

async function waitsAt(doc, name) {
  ok(await until(async () => (await doc.testWaiting()).includes(name)), `the document reached the gate ${name}`);
}
const acctNs = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
/** Set `a`'s plan and have its account object ask for it at once (its testReplan, as limits() asks once the plan's TTL
 * passes): the plan the account holds after, or null. */
const replan = async (a, l) => { await setPlan(a, l); return acctNs.get(acctNs.idFromName("acct:" + hashOf(a))).testReplan(); };
// "Delete my synced data", naming the generation the account's record holds (as its device was given it)
const genOf = async (id) => (await db.prepare("SELECT generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first())?.generation;
const del = async (session, id) => post(session, "/api/sync/v1/delete", { confirm: "delete", generation: await genOf(id) });
let acctA = acctNs.get(acctNs.idFromName("acct:" + hashOf(A)));
// (an address `h`, and the bytes' declared SHA-256 `ct`, which R2 checks: both the bytes' hash unless a row says otherwise)
const put = (session, bytes, h = sha(bytes), ct = sha(bytes)) => fetchAt(SITE, `/api/sync/v1/blob/${h}`, { method: "PUT", headers: { cookie: session, origin: SITE, "content-type": "application/octet-stream", ...(ct === null ? {} : { "x-sb-ct-sha256": ct }) }, body: bytes });
const big = Buffer.alloc(6000, 7), small = Buffer.from("small file"), other = Buffer.alloc(6000, 9);
{
  let r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: sha(big), ct_sha256: sha(big), size: big.length }, { address: sha(small), ct_sha256: sha(small), size: small.length }] });
  ok(r.status === 200 && (await r.json()).missing.length === 2, "check: both missing");
  r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: sha(big), ct_sha256: sha(big), size: 1, extra: 1 }] });
  ok(r.status === 400, "check: an unknown field is refused");
  r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: sha(big), size: big.length }] });
  ok(r.status === 400, "check: an item without ct_sha256 is refused");
  // (protocol 3, e2e PR 3a: a blob is named by its address; version 2's name for it is an unknown field now)
  r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ sha256: sha(big), ct_sha256: sha(big), size: big.length }] });
  ok(r.status === 400, "check: an item naming its blob `sha256` (protocol 2) is refused");
  r = await put(sa, big);
  ok(r.status === 201 && (await r.json()).address === sha(big), "an upload");
  r = await put(sa, big);
  ok(r.status === 200 && (await r.json()).have === true, "the same bytes again: already held, nothing stored");
  r = await put(sa, small, sha(big).replace(/^./, "0"), sha(big));
  ok(r.status === 400, "bytes that don't match their declared SHA-256 (x-sb-ct-sha256) are refused by R2");
  r = await put(sa, small, sha(small), null);
  ok(r.status === 400 && /x-sb-ct-sha256/.test((await r.json()).message ?? ""), "an upload without x-sb-ct-sha256 is refused, even at its bytes' own hash: the address is never taken as their hash");
  let i = await acctA.inspect({ sha256: sha(big) });
  ok(i?.refs === 0 && i.used === 6000, "a held blob counts in usage from its upload; the refused upload gave its reservation back");
  r = await put(sa, Buffer.alloc(60_000, 1));
  ok(r.status === 413, "a file over max_file_bytes is refused");
  r = await put(sa, other);
  ok(r.status === 201, "a second blob");
  // (e2e PR 3a: an address names bytes but needn't be their hash; the first (ct_sha256, size) held at an address stays,
  // the same again is "have", and other bytes there are a conflict naming what is held, never adopted or replaced)
  const one = Buffer.from("x"), two = Buffer.from("y"), addr = sha(Buffer.from("e2e: an address that isn't its bytes' hash"));
  r = await put(sa, one, addr);
  ok(r.status === 201 && (await r.json()).address === addr, "bytes under an address that isn't their hash, with their ct_sha256: held");
  r = await put(sa, one, addr);
  ok(r.status === 200 && (await r.json()).have === true, "the same bytes again at that address: have");
  r = await put(sa, two, addr);
  let rj = await r.json();
  ok(r.status === 409 && rj.error === "conflict" && JSON.stringify(rj.held) === JSON.stringify({ address: addr, ct_sha256: sha(one), size: 1 }), "other bytes at a held address: 409 conflict naming what is held: " + JSON.stringify(rj));
  i = await acctA.inspect({ sha256: addr });
  ok(i?.used === 12_001, "…nothing stored for the conflict: its reservation came back (" + i?.used + ")");
  const sizeOnly = await acctA.reserve({ account: A, sha256: addr, ct_sha256: sha(one), size: 2 });
  ok(sizeOnly.error?.code === "conflict" && JSON.stringify(sizeOnly.error.detail?.held) === JSON.stringify({ address: addr, ct_sha256: sha(one), size: 1 }), "a reservation at a held address with its ct but another size: a conflict, never \"have\": " + JSON.stringify(sizeOnly));
  i = await acctA.inspect({ sha256: addr });
  ok(i?.used === 12_001 && i.reservations === 0, "…and it reserved nothing: usage and reservations unchanged (" + JSON.stringify({ used: i?.used, reservations: i?.reservations }) + ")");
  r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: addr, ct_sha256: sha(two), size: 1 }, { address: addr, ct_sha256: sha(one), size: 2 }, { address: addr, ct_sha256: sha(one), size: 1 }] });
  rj = await r.json();
  ok(r.status === 200 && rj.missing.length === 0 && rj.conflicts?.length === 2, "check: held as other bytes or another size is a conflict, never present or missing: " + JSON.stringify(rj));
  // (the race: two uploads to one new address, both reserved before either finalizes; the first finalized wins, the
  // other is a conflict naming the winner, and its bytes come back.  The loser's reservation is made and finalized by
  // the object's own calls around the winner's whole upload, so the two are interleaved exactly so)
  const addr2 = sha(Buffer.from("e2e: the race's address")), late = Buffer.from("l"), early = Buffer.from("m");
  await uploadWindow(acctA, REAL_WINDOW);
  const lose = await acctA.reserve({ account: A, sha256: addr2, ct_sha256: sha(late), size: 1 });
  ok(lose.ok?.id !== undefined, "the race: the first upload reserves");
  r = await put(sa, early, addr2);
  ok(r.status === 201, "the race: the second upload, finished first, is held");
  // (the loser's bytes, as its streamed upload would have left them at its reserved key: what its refusal must delete)
  const raceBucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  await raceBucket.put(lose.ok.key, late);
  ok((await raceBucket.head(lose.ok.key)) !== null, "(the race: the loser's bytes are in R2 at its reserved key)");
  const fin = await acctA.finalize({ account: A, id: lose.ok.id, size: 1 });
  ok(fin.error?.code === "conflict" && JSON.stringify(fin.error.detail?.held) === JSON.stringify({ address: addr2, ct_sha256: sha(early), size: 1 }), "the race: the first upload, finalized second, is a conflict naming the winner, never \"finalized\": " + JSON.stringify(fin));
  i = await acctA.inspect({ sha256: addr2 });
  ok(i?.used === 12_002 && i.reservations === 0, "the race: the loser's bytes came back and its reservation is gone (" + JSON.stringify({ used: i?.used, reservations: i?.reservations }) + ")");
  // (its object queued for deletion, and deleted: waited for as that event, the object gone from R2, since the
  // account's alarm may drain the queue before any look at it)
  ok(await until(async () => (await raceBucket.head(lose.ok.key)) === null), "the race: the loser's object is deleted from R2 (queued for deletion, then drained)");
  const again2 = await acctA.finalize({ account: A, id: lose.ok.id, size: 1 });
  ok(again2.error !== undefined, "the race: the loser's finalize again is still refused, never \"finalized\": " + JSON.stringify(again2));
  await uploadWindow(acctA, TEST_WINDOW);
  // (e2e PR 3b-1: a versioned keyed address, "a1:" and 64 hex, is an address wherever one is taken: the PUT and its
  // answer, a check, the read. Anything else after "a1:", another version, or a prefix that isn't exactly "a1:" is
  // none; and ct_sha256 is never an address)
  const vh = sha(Buffer.from("e2e: a keyed address")), v1 = "a1:" + vh, vb = Buffer.from("v"), vNone = "a1:" + sha(Buffer.from("e2e: not held"));
  r = await put(sa, vb, v1);
  ok(r.status === 201 && (await r.json()).address === v1, "bytes at a versioned keyed address (a1: and 64 hex): held, the answer naming it");
  r = await put(sa, vb, v1);
  ok(r.status === 200 && (await r.json()).have === true, "…the same bytes there again: have");
  r = await put(sa, Buffer.from("w"), v1);
  ok(r.status === 409 && (await r.json()).held?.address === v1, "…other bytes there: a conflict naming it, as for any address");
  r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: v1, ct_sha256: sha(vb), size: 1 }, { address: vNone, ct_sha256: sha(vb), size: 1 }] });
  rj = await r.json();
  ok(r.status === 200 && JSON.stringify(rj.missing) === JSON.stringify([vNone]) && !rj.conflicts, "check: a held a1: address is present, one not held is missing: " + JSON.stringify(rj));
  // (the read as another account, B, holding its own copy: A's read budget is measured below)
  const sbv = await signIn(B);
  ok((await put(sbv, vb, v1)).status === 201, "(B holds the same bytes at the same a1: address: its own)");
  r = await fetchAt(SITE, `/api/sync/v1/blob/${v1}`, { headers: { cookie: sbv, "sec-fetch-site": "same-origin" } });
  const vloc = r.headers.get("location") ?? "";
  const vgot = r.status === 303 ? Buffer.from(await (await filesAt(vloc)).arrayBuffer()) : null;
  ok(r.status === 303 && vgot?.equals(vb), "a read at the a1: address: a 303 to a signed URL, and its bytes");
  r = await fetchAt(SITE, `/api/sync/v1/blob/${vh}`, { headers: { cookie: sbv, "sec-fetch-site": "same-origin" } });
  ok(r.status === 404, "…the same 64 hex without its version is another address: nothing there");
  for (const bad of ["a2:" + vh, "a1:" + vh.slice(1), "A1:" + vh, "a1:" + vh.toUpperCase(), "a1:a1:" + vh, ":" + vh, "a1" + vh, "a1:" + vh + "0"]) {
    const pr = await put(sa, vb, bad);
    const cr = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: bad, ct_sha256: sha(vb), size: 1 }] });
    ok(pr.status >= 400 && pr.status < 500 && cr.status === 400, `not an address (${bad.slice(0, 8)}…, ${bad.length} characters): the PUT and a check refuse it (${pr.status}, ${cr.status})`);
  }
  r = await put(sa, vb, vNone, v1);
  ok(r.status === 400, "an a1: address as x-sb-ct-sha256 is refused: the bytes' SHA-256 is 64 hex, never an address");
  r = await post(sa, "/api/sync/v1/blobs/check", { blobs: [{ address: vNone, ct_sha256: v1, size: 1 }] });
  ok(r.status === 400, "…and as a check's ct_sha256");
  // (storage_bytes lowered to what A uses + 10,000, so a 20,000-byte file is over it; then raised back)
  const limitA = async (storage) => (await replan(A, sync(storage, 60_000)))?.storage_bytes === storage;
  const bA = await acctA.budget();
  ok(await limitA(bA.files + bA.documents + bA.held + 10_000), "(A's storage lowered to its use + 10,000)");
  r = await put(sa, Buffer.alloc(20_000, 3));
  ok(r.status === 507 && (await r.json()).error === "storage_full", "over storage_bytes: storage_full");
  ok(await limitA(16 << 20), "(A's storage back to 16 MiB)");
  // a read: debited at issue, a 303 to a signed URL on the user-content domain
  r = await fetchAt(SITE, `/api/sync/v1/blob/${sha(big)}`, { headers: { cookie: sa, "sec-fetch-site": "same-origin" } });
  const loc = r.headers.get("location") ?? "";
  ok(r.status === 303 && loc.startsWith("https://files.test/p/s/"), "a read redirects to a signed URL on the user-content domain");
  r = await fetchAt(SITE, `/api/sync/v1/blob/${sha(big)}`, { headers: { cookie: sa, "sec-fetch-site": "cross-site" } });
  ok(r.status === 403, "a cross-site GET is refused");
  r = await fetchAt(SITE, `/api/sync/v1/blob/${sha(big)}`, { headers: { cookie: await signIn(B), "sec-fetch-site": "same-origin" } });
  ok(r.status === 404, "another account can't read A's blob by its hash");
  const asked = filesAt(loc, { headers: { range: "bytes=10-19" } }, (m, url, init) => ({ m, url, init }));
  ok(asked.m === mf && asked.url === loc && asked.init.redirect === "manual" && asked.init.headers.range === "bytes=10-19", "(a signed read here doesn't follow redirects, so dispatch() fails it on a Set-Cookie from the files domain, review finding U1)");
  const f = await filesAt(loc);
  const body = Buffer.from(await f.arrayBuffer());
  ok(f.status === 200 && body.equals(big) && f.headers.get("content-disposition") === "attachment" && f.headers.get("x-content-type-options") === "nosniff" && f.headers.get("access-control-allow-origin") === SITE && /sandbox/.test(f.headers.get("content-security-policy") ?? ""), "the signed URL serves the bytes as an attachment, nosniff, sandboxed, CORS for the site only");
  const rg = await filesAt(loc, { headers: { range: "bytes=10-19" } });
  ok(rg.status === 206 && (await rg.arrayBuffer()).byteLength === 10, "a range of a device's URL");
  const u = new URL(loc);
  u.searchParams.set("sig", "0".repeat(64));
  ok((await filesAt(u)).status === 403, "a forged signature reads nothing");
  const key = u.pathname.slice(3);
  const exp = Date.now() - 1000;
  const old = new URL(loc);
  old.searchParams.set("exp", String(exp));
  old.searchParams.set("sig", createHmac("sha256", URL_KEY).update(`p\n${key}\n${exp}`).digest("hex"));
  ok((await filesAt(old)).status === 403, "an expired URL reads nothing, though signed");
  // the read budget: 60,000 bytes a day of bytes authorized; 6,000 already
  let n = 1;
  while (n < 20 && (await fetchAt(SITE, `/api/sync/v1/blob/${sha(big)}`, { headers: { cookie: sa, "sec-fetch-site": "same-origin" } })).status === 303) n++;
  ok(n === 10, "the read budget is debited at issue: the tenth 6,000-byte read is refused");
}

// (from here on, A's documents carry r9 §5.7's whole charge and its errata's, 13 pages / 0.94 each and every row: its
// plan keeps A's storage at 16 MiB, so the document tests below aren't limited by it)
ok((await replan(A, sync(16 << 20, 60_000)))?.storage_bytes === 16 << 20, "(A's storage at 16 MiB for the document tests)");
// ---- no plan known (§6): turning sync on asks for the plan first, and with none to be had it isn't turned on at all,
// never "active" with nothing known; once a plan is there, it is
{
  await setPlan(Z0, null);
  const sd = await signIn(Z0);
  const acctZ0 = acctNs.get(acctNs.idFromName("acct:" + hashOf(Z0)));
  await acctZ0.testPlanClock({ now: 0 });
  const ez = await post(sd, "/api/sync/v1/enable", {});
  const ezb = await ez.json();
  ok(ez.status === 503 && ezb.error === "busy" && /can't be checked right now/.test(ezb.message) && !/CoCalc/.test(ezb.message) && (await acctZ0.lifecycle())?.state === null && (await db.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(Z0)).first()) === null,
    "no plan known: enable says the plan can't be had, and registers nothing (no row, no state): " + JSON.stringify(ezb));
  let r = await put(sd, Buffer.from("d with no plan"));
  ok(r.status === 403, "and the account takes no upload: sync isn't on");
  await setPlan(Z0, sync(1 << 20, 1 << 20));
  await acctZ0.testPlanClock({ now: 500 });
  const ez2 = await (await post(sd, "/api/sync/v1/enable", {})).json();
  await acctZ0.testPlanClock({ now: null });
  r = await put(sd, Buffer.from("d with no plan"));
  ok(ez2.state === "active" && r.status === 201, "once a plan is there, enable turns it on, and the upload goes");
}
// ---- an op that names a data file's bytes (§3)
{
  const s = await socket(sa);
  const { welcome } = await hello(s, dev1);
  const d = welcome.next_dseq;
  let a = await s.ask({ t: "ops", ops: [{ dseq: d, t: 1, by: "person", op: "create", path: "/data.csv", kind: "file", fid: "0123456789abcdef", sha256: sha(small), size: small.length }] });
  ok(a?.ops?.[0]?.code === "missing", "an op naming bytes not uploaded is refused");
  a = await s.ask({ t: "ops", ops: [{ dseq: d + 1, t: 1, by: "person", op: "create", path: "/big.bin", kind: "file", fid: "0123456789abcdee", sha256: sha(big), size: big.length }] });
  ok(typeof a?.ops?.[0]?.seq === "number", "an op naming held bytes is accepted");
  ok((await acctA.inspect({ sha256: sha(big) }))?.refs === 1, "and its entry holds a reference");
  // pins: a large patch's blob (CORR-D81-3)
  const P = "clientPINS";
  const docP = "0123456789cd";
  a = await s.ask(batch(docP, 1, [[1, pid(10, P), [], "big-patch", [sha(other)]]], { kind: "notebook" }));
  let i = await acctA.inspect({ sha256: sha(other) });
  ok(a?.batch?.seq === 1 && i?.refs === 1 && i.pins.length === 1 && i.pins[0].state === "held", "a patch's blob is pinned and held once the batch is accepted");
  a = await s.ask(batch(docP, 1, [[1, pid(10, P), [], "big-patch", [sha(other)]]]));
  ok((await acctA.inspect({ sha256: sha(other) }))?.refs === 1, "a resend doesn't pin twice");
  a = await s.ask(batch(docP, 1, [[2, pid(20, P), [pid(10, P)], "x", [sha(big)]]], { expect_head: { epoch: 1, seq: 0 } }));
  i = await acctA.inspect({ sha256: sha(big) });
  ok(a?.code === "conflict" && i?.refs === 1 && i.pins.length === 0, "a refused batch gives back the pins it made");
  a = await s.ask(batch(docP, 1, [[2, pid(20, P), [pid(10, P)], "x", ["e".repeat(64)]]]));
  ok(a?.code === "missing", "a patch naming a blob that isn't held is refused");
  // a lost answer: the batch committed, the answer never came (§4.3)
  a = await s.ask(batch(LOSE, 1, [[1, pid(30, P + "L"), [], "lost", [sha(big)]]], { kind: "board" }));
  i = await acctA.inspect({ sha256: sha(big) });
  ok(a?.code === "busy" && i?.pins.length === 1 && i.pins[0].state === "pending", "a lost answer leaves its pin pending");
  // (the account object's own alarm, set for when the forward lapses: real time, with the test's 300 ms pins)
  await until(async () => (await acctA.inspect({ sha256: sha(big) }))?.pins[0]?.state === "held");
  i = await acctA.inspect({ sha256: sha(big) });
  ok(i?.pins.length === 1 && i.pins[0].state === "held" && i.refs === 2, "once the forward can't commit any more, the alarm asks the document: it committed, so the pin is held");
  a = await s.ask(batch(LOSE, 1, [[1, pid(30, P + "L"), [], "lost", [sha(big)]]]));
  ok(a?.batch?.resent?.[pid(30, P + "L")] === 1 && (await acctA.inspect({ sha256: sha(big) }))?.refs === 2, "the client's resend is acknowledged with its seq, and pins nothing twice");
  // a delayed release from an old epoch can't remove a new pin with the same identity but its epoch (CORR-D81-3).
  // (2b-3: a clear's root is its client's next patch, so the old epoch's first patch's client, cseq and blob come back
  // in the new epoch's next batch, that client claimed there afresh)
  const cl = await s.ask({ t: "clear", doc: docP, expect_head: { epoch: 1, seq: 1 }, root: { patches: [{ cseq: 1, id: pid(11, P + "R"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  a = await s.ask(batch(docP, 2, [[1, pid(10, P), [], "big-patch", [sha(other)]]]));
  ok(cl?.batch?.head?.epoch === 2 && a?.batch?.new === 1, "clear, then the new epoch's patch with the same client, cseq and blob as the old epoch's first patch: " + JSON.stringify({ cl, a }).slice(0, 400));
  // (the new pin is made before the clear commits; the document's alarm then releases the old epoch's pins)
  ok(await until(async () => (await acctA.inspect({ sha256: sha(other) }))?.pins.every((p) => p.epoch !== 1)), "the alarm released the old epoch's pins");
  i = await acctA.inspect({ sha256: sha(other) });
  ok(i?.pins.length === 1 && i.pins[0].epoch === 2 && i.pins[0].state === "held" && i.refs === 1, "the document's release of the old epoch, after the new pin with the same client, cseq and blob, removed only the old pin");
  await acctA.release({ doc: docP, pins: [{ epoch: 1, ref: `patch:${P}:1`, sha256: sha(other) }] });
  await acctA.release({ doc: docP, pins: [{ epoch: 1, ref: `patch:${P}:1`, sha256: sha(other) }] });
  i = await acctA.inspect({ sha256: sha(other) });
  ok(i?.pins.length === 1 && i.pins[0].epoch === 2 && i.refs === 1, "the old epoch's release, late and twice, removes only the old pin");
  s.ws.close();
}

// ---- a reviewer's slice-2 limits (LIMIT-7FB-1..3)
{
  // a dead upload on an otherwise idle account: its reservation ends, and its bytes come back, by the alarm alone
  const before = (await acctA.inspect({}))?.used;
  const r = await acctA.reserve({ account: A, sha256: "d".repeat(64), ct_sha256: "d".repeat(64), size: 1234 });
  ok(r?.ok?.id && (await acctA.inspect({}))?.used === before + 1234, "a reservation charges its bytes");
  await until(async () => (await acctA.inspect({}))?.used === before);
  ok((await acctA.inspect({}))?.used === before, "with nothing else happening, the reservation's end gives its bytes back (the alarm was armed at reserve)");
  // signed URLs: at most 600 a minute per account, counted at issue
  const sd = await signIn(D);
  const tiny = Buffer.from("t");
  await put(sd, tiny);
  let n = 0, last = 0;
  const t1 = Date.now();
  for (; n < 3000; n++) {
    last = (await fetchAt(SITE, `/api/sync/v1/blob/${sha(tiny)}`, { headers: { cookie: sd, "sec-fetch-site": "same-origin" } })).status;
    if (last !== 303) break;
  }
  // (600 at once, refilled at 10 a second while the loop runs)
  const refill = Math.ceil(((Date.now() - t1) / 1000) * 10) + 1;
  ok(last === 429 && n >= 600 && n <= 600 + refill, `urls_per_minute: 600 signed URLs at once, then 429 (${n} in ${Date.now() - t1} ms)`);
  // the files Worker: a per-IP limit before R2, and no signed read without one
  const bb = Buffer.from("a blob of B's for the files tests");
  await put(sb, bb);
  const loc = new URL((await fetchAt(SITE, `/api/sync/v1/blob/${sha(bb)}`, { headers: { cookie: sb, "sec-fetch-site": "same-origin" } })).headers.get("location") ?? "https://files.test/");
  ok(loc.pathname.startsWith("/p/s/"), "(a signed URL for the files tests)");
  await clearOfMinuteEdge();
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await filesAt(`https://tightfiles.test${loc.pathname}${loc.search}`, { headers: { "cf-connecting-ip": "198.51.100.7" } })).status);
  ok(codes[2] === 429, "a reused signed URL is limited per IP at the files Worker, before R2: " + codes.join());
  ok((await filesAt(`https://openfiles.test${loc.pathname}${loc.search}`)).status === 404, "without the per-IP limit bound, the files Worker serves no signed read");
  // a malformed plan (the seam's here) is as none: the last good limits stay
  await setPlan(B, { storage_bytes: 1 << 30, max_file_bytes: 50_000 });
  await new Promise((res) => setTimeout(res, 1200));
  let up = await put(sb, Buffer.from("b after a malformed plan"));
  ok(up.status === 201, "a plan without its sync part keeps the last good limits, never sync off");
  await setPlan(B, { storage_bytes: 1 << 30, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: "lots", read_bytes_per_day: 1 } });
  await new Promise((res) => setTimeout(res, 1200));
  up = await put(sb, Buffer.from("b after a second malformed plan"));
  ok(up.status === 201, "nor does a malformed number");
  await setPlan(B, { storage_bytes: 1 << 30, max_file_bytes: 50_000, sync: { enabled: false, storage_bytes: 0, version_bytes: 0, read_bytes_per_day: 0 } });
  await new Promise((res) => setTimeout(res, 1200));
  up = await put(sb, Buffer.from("b after sync was turned off"));
  ok(up.status === 409, "a well-formed plan without sync does make the account read-only");
  await setPlan(B, sync(1 << 20, 1 << 20));
  await new Promise((res) => setTimeout(res, 1200));
}

// ---- the opaque collection-blob URL, /p/x/<token> (LTI amendment 5 r5 §4.3)
{
  const { hkdfSync, createDecipheriv, createCipheriv, randomBytes } = await import("node:crypto");
  const blob = Buffer.from("a collection's blob, for the opaque URL tests");
  await put(sb, blob);
  const signed = new URL((await fetchAt(SITE, `/api/sync/v1/blob/${sha(blob)}`, { headers: { cookie: sb, "sec-fetch-site": "same-origin" } })).headers.get("location") ?? "https://files.test/");
  const key = signed.pathname.slice(3);
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const etag = (await bucket.head(key))?.etag;
  ok(typeof etag === "string" && etag.length > 0 && etag.length <= 64, "(the blob's etag)");
  const ck = "0123456789abcdef0123456789abcdef";
  const dayOf = (ms) => { const d = new Date(ms); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
  const today = dayOf(Date.now()), yesterday = () => dayOf(Date.now() - 86_400_000);   // (asked for when it is used: the run may cross midnight)
  const cid = "c".repeat(64);
  const grant = (o = {}) => ({ course_key: ck, day: today, exp: Date.now() + 300_000, cid, sha256: sha(blob), etag, key, ...o });
  const seal = async (g) => (await (await dispatch(mf, `${SITE}/__test/seal-blob-token`, { method: "POST", body: JSON.stringify(g) })).json());
  const read = (token, init = {}) => filesAt(`https://files.test/p/x/${token}`, init);
  // an independent reading of the format, with node's crypto: the header in clear, the rest sealed under (course, day)
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const kOf = (day) => Buffer.from(hkdfSync("sha256", Buffer.from(URL_KEY), Buffer.alloc(32), Buffer.concat([Buffer.from("sync-blob-url-v1|"), Buffer.from(ck, "hex"), Buffer.from("|"), u32(day)]), 32));
  const aadOf = (day) => Buffer.concat([Buffer.from("sync-blob-url"), Buffer.of(1), u32(day), Buffer.from(ck, "hex")]);
  const openNode = (token) => {
    const b = Buffer.from(token, "base64url");
    const day = b.readUInt32BE(1);
    const d = createDecipheriv("aes-256-gcm", kOf(day), b.subarray(21, 33));
    d.setAAD(aadOf(day));
    d.setAuthTag(b.subarray(b.length - 16));
    return { b, day, p: Buffer.concat([d.update(b.subarray(33, b.length - 16)), d.final()]) };
  };
  // a token sealed here, with any plaintext: for the canonical-decoding cases
  const sealNode = (p, { day = today, version = 1 } = {}) => {
    const nonce = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", kOf(day), nonce);
    c.setAAD(Buffer.concat([Buffer.from("sync-blob-url"), Buffer.of(version), u32(day), Buffer.from(ck, "hex")]));
    const body = Buffer.concat([c.update(p), c.final()]);
    return Buffer.concat([Buffer.of(version), u32(day), Buffer.from(ck, "hex"), nonce, body, c.getAuthTag()]).toString("base64url");
  };
  const plain = ({ exp = Date.now() + 300_000, etagS = etag, keyS = key, purpose = 1, pad = 0, etagLen, keyLen } = {}) => {
    const p = Buffer.alloc(256, 0);
    let o = 0;
    p[o++] = purpose;
    p.writeBigUInt64BE(BigInt(exp), o); o += 8;
    Buffer.from(cid, "hex").copy(p, o); o += 32;
    Buffer.from(sha(blob), "hex").copy(p, o); o += 32;
    p[o++] = etagLen ?? etagS.length; p.write(etagS, o, "ascii"); o += etagS.length;
    p.writeUInt16BE(keyLen ?? keyS.length, o); o += 2; p.write(keyS, o, "ascii"); o += keyS.length;
    if (pad) p[255] = pad;
    return p;
  };

  const t = await seal(grant());
  ok(typeof t.token === "string" && t.token.length === 407 && /^[A-Za-z0-9_-]+$/.test(t.token), "a token is 407 base64url characters");
  const n = openNode(t.token);
  ok(n.b.length === 305 && n.b[0] === 1 && n.day === today && n.b.subarray(5, 21).toString("hex") === ck && n.p.length === 256, "it is 305 B: version, day and course key in clear, then 12 + 256 + 16 sealed under HKDF(course, day)");
  ok(n.p[0] === 1 && n.p.subarray(9, 41).toString("hex") === cid && n.p.subarray(41, 73).toString("hex") === sha(blob) && n.p.includes(Buffer.from(key)) && !t.token.includes(key.slice(2, 34)), "the plaintext holds purpose, cid, sha256, etag and key; the key's account-hash prefix isn't in the URL");
  const t2 = await seal(grant({ key: "s/" + "e".repeat(32) + "/" + "f".repeat(36) }));
  ok(t2.token?.length === 407, "every token is the same length, whatever its key");
  ok(t.token !== (await seal(grant())).token, "two tokens for one grant differ (a fresh nonce)");
  let r = await read(t.token);
  ok(r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(blob) && r.headers.get("content-disposition") === "attachment" && r.headers.get("cache-control") === "private, no-store", "a token reads its object, served as signed reads are");
  r = await read(t.token, { method: "HEAD" });
  ok(r.status === 200 && r.headers.get("content-length") === String(blob.length), "HEAD answers the length");
  r = await read(t.token, { headers: { range: "bytes=2-5" } });
  ok(r.status === 206 && Buffer.from(await r.arrayBuffer()).equals(blob.subarray(2, 6)), "a range reads its bytes");
  r = await read((await seal(grant({ day: yesterday() }))).token);
  ok(r.status === 200, "yesterday's key is accepted (a URL issued before midnight)");
  // refused: 403, never a redirect, never the /p/<key> form
  const refused = async (token, what, code = 403) => { const x = await read(token, { redirect: "manual" }); ok(x.status === code && !x.headers.get("location"), `${what}: ${code}, no redirect (${x.status})`); };
  await refused((await seal(grant({ day: dayOf(Date.now() - 2 * 86_400_000) }))).token, "a key two days old");
  await refused((await seal(grant({ day: dayOf(Date.now() + 86_400_000) }))).token, "tomorrow's key");
  await refused((await seal(grant({ exp: Date.now() - 1 }))).token, "an expiry passed");
  await refused(sealNode(plain({ exp: Date.now() + 10 * 60_000 })), "an expiry further ahead than a token's lifetime");
  const flip = Buffer.from(t.token, "base64url"); flip[100] ^= 1;
  await refused(flip.toString("base64url"), "a changed ciphertext byte");
  const hdr = Buffer.from(t.token, "base64url"); hdr[20] ^= 1;
  await refused(hdr.toString("base64url"), "a changed course key (another key and AAD)");
  await refused(sealNode(plain(), { version: 2 }), "version 2");
  await refused(sealNode(plain({ purpose: 2 })), "another purpose");
  await refused(sealNode(plain({ pad: 1 })), "nonzero padding (trailing bytes)");
  await refused(sealNode(plain({ etagLen: 65 })), "an etag length past its slot");
  await refused(sealNode(plain({ keyLen: 250 })), "a key length past the plaintext");
  await refused(t.token.slice(0, 406), "406 characters");
  await refused(t.token + "A", "408 characters");
  ok((await read(sealNode(plain()))).status === 200, "(a token sealed by the test reads, so the refusals above are for their one change)");
  // the one 404: another version of the key, a missing key, a malformed etag all look the same
  const shape = async (x) => ({ s: x.status, b: await x.text(), h: [...x.headers.entries()].filter(([k]) => k !== "date").sort().join("|") });
  const missing = await shape(await read(sealNode(plain({ keyS: "s/" + "0".repeat(32) + "/" + "0".repeat(36) }))));
  const wrongEtag = await shape(await read(sealNode(plain({ etagS: "0".repeat(32) }))));
  ok(missing.s === 404 && JSON.stringify(missing) === JSON.stringify(wrongEtag), "a missing object and another etag answer the same 404: status, body and headers");
  // the etag binds the version: the same key with new bytes refuses the old token
  const other = Buffer.from("another version, under the same key");
  const keep = Buffer.from(await (await bucket.get(key)).arrayBuffer());
  await bucket.put(key, other);
  const replaced = await shape(await read(t.token));
  ok(JSON.stringify(replaced) === JSON.stringify(missing), "after the object's bytes change under its key, the old token answers the same 404 (onlyIf etagMatches)");
  await bucket.put(key, keep);
  // the files Worker's per-IP limit and flag apply to this form too
  await clearOfMinuteEdge();
  const codes = [];
  const t3 = (await seal(grant())).token;
  for (let i = 0; i < 3; i++) codes.push((await filesAt(`https://tightfiles.test/p/x/${t3}`, { headers: { "cf-connecting-ip": "198.51.100.8" } })).status);
  ok(codes[2] === 429, "a token is limited per IP before anything else: " + codes.join());
  ok((await filesAt(`https://openfiles.test/p/x/${t3}`)).status === 404, "without the per-IP limit bound, no token is redeemed");
  // the sealer refuses what doesn't fit, issuing nothing
  ok((await seal(grant({ etag: "e".repeat(65) }))).error, "an etag over 64 B isn't sealed");
  ok((await seal(grant({ key: "k".repeat(117), etag: "e".repeat(64) }))).error && (await seal(grant({ key: "k".repeat(116), etag: "e".repeat(64) }))).token, "a key over the plaintext's room isn't sealed; one that fits exactly is");
  ok((await seal(grant({ course_key: "00" }))).error, "a course key other than 16 B isn't sealed");
}

// ---- CORR-BLOBTOKEN-1: the derived-key cache is bound to the secret, in one warm module (a reviewer's repro, then both orders)
{
  const { hkdfSync, createDecipheriv } = await import("node:crypto");
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const code = execFileSync("bun", ["build", join(here, "blob-token.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" });
  const file = join(mkdtempSync(join(tmpdir(), "blob-token-")), "blob-token.mjs");
  writeFileSync(file, code);
  const { sealBlobToken, openBlobToken, utcDay } = await import(file);
  const now = Date.UTC(2026, 9, 23, 0, 0, 1), day = utcDay(now), ck = new Uint8Array(16).fill(7);
  const g = { exp: now + 300000, cid: "c".repeat(64), sha256: "a".repeat(64), etag: "e".repeat(32), key: "s/" + "a".repeat(32) + "/" + "b".repeat(36) };
  const d4 = Buffer.alloc(4); d4.writeUInt32BE(day);
  const decrypts = (token, secret) => {
    const raw = Buffer.from(token, "base64url");
    const k = hkdfSync("sha256", Buffer.from(secret), Buffer.alloc(32), Buffer.concat([Buffer.from("sync-blob-url-v1|"), ck, Buffer.from("|"), d4]), 32);
    const c = createDecipheriv("aes-256-gcm", Buffer.from(k), raw.subarray(21, 33));
    c.setAAD(Buffer.concat([Buffer.from("sync-blob-url"), Buffer.of(1), d4, ck]));
    c.setAuthTag(raw.subarray(289));
    try { return Buffer.concat([c.update(raw.subarray(33, 289)), c.final()]).length === 256; } catch { return false; }
  };
  // a reviewer's repro, exactly: seal with A (warming the cache), open with B, then seal with B
  const A = "synthetic-secret-A", B = "synthetic-secret-B";
  const a = await sealBlobToken(A, ck, day, g);
  ok(a.length === 407 && "ok" in (await openBlobToken(A, a, now)), "CORR-BLOBTOKEN-1 repro: A seals and opens its own token");
  const wrong = await openBlobToken(B, a, now);
  ok(wrong.error === "invalid", "CORR-BLOBTOKEN-1 repro: after A warmed the cache, opening A's token with B is refused: " + JSON.stringify(wrong));
  const b = await sealBlobToken(B, ck, day, g);
  ok(decrypts(b, B) && !decrypts(b, A), "CORR-BLOBTOKEN-1 repro: sealing with B after A gives a token that node:crypto decrypts under B, not A");
  // the other order, on fresh course keys so nothing is pre-warmed: B first, then A
  const ck2 = new Uint8Array(16).fill(9);
  const g2 = { ...g };
  const decrypts2 = (token, secret) => {
    const raw = Buffer.from(token, "base64url");
    const k = hkdfSync("sha256", Buffer.from(secret), Buffer.alloc(32), Buffer.concat([Buffer.from("sync-blob-url-v1|"), ck2, Buffer.from("|"), d4]), 32);
    const c = createDecipheriv("aes-256-gcm", Buffer.from(k), raw.subarray(21, 33));
    c.setAAD(Buffer.concat([Buffer.from("sync-blob-url"), Buffer.of(1), d4, ck2]));
    c.setAuthTag(raw.subarray(289));
    try { return Buffer.concat([c.update(raw.subarray(33, 289)), c.final()]).length === 256; } catch { return false; }
  };
  const b2 = await sealBlobToken(B, ck2, day, g2);
  ok(decrypts2(b2, B) && !decrypts2(b2, A), "CORR-BLOBTOKEN-1 B→A: B's seal is under B");
  ok((await openBlobToken(A, b2, now)).error === "invalid", "CORR-BLOBTOKEN-1 B→A: after B warmed the cache, A can't open B's token");
  const a2 = await sealBlobToken(A, ck2, day, g2);
  ok(decrypts2(a2, A) && !decrypts2(a2, B), "CORR-BLOBTOKEN-1 B→A: A's seal after B is under A");
  ok("ok" in (await openBlobToken(A, a2, now)) && "ok" in (await openBlobToken(B, b2, now)), "CORR-BLOBTOKEN-1: each secret still opens its own tokens, interleaved");
  // interleaved many times, and past the cache's bound (256 entries): never crossed
  let crossed = 0;
  for (let i = 0; i < 300; i++) {
    const c = new Uint8Array(16); c[0] = i & 255; c[1] = i >> 8;
    const s = i % 2 ? A : B, o = i % 2 ? B : A;
    const t = await sealBlobToken(s, c, day, g);
    if ("ok" in (await openBlobToken(o, t, now)) || !("ok" in (await openBlobToken(s, t, now)))) crossed++;
  }
  ok(crossed === 0, `CORR-BLOBTOKEN-1: 300 interleaved A/B seal-and-open rounds across the cache bound, none crossed (${crossed})`);
  // a reviewer's baseline checks
  const y = await sealBlobToken(A, ck, utcDay(now - 86400000), g);
  ok("ok" in (await openBlobToken(A, y, now)), "baseline: yesterday's key opens");
  const altered = Buffer.from(a, "base64url"); altered[100] ^= 1;
  ok("error" in (await openBlobToken(A, altered.toString("base64url"), now)) && "error" in (await openBlobToken(A, a + "=", now)), "baseline: a tampered and a padded token are refused");
}

// ---- a reviewer's slice-2 findings (CORR-796-1..2)
{
  // a finalize answered again: the same answer for the same size, a conflict for another
  await uploadWindow(acctA, REAL_WINDOW);
  const r = await acctA.reserve({ account: A, sha256: sha(Buffer.from("fin")), ct_sha256: sha(Buffer.from("fin")), size: 3 });
  ok(r?.ok?.id, "(a reservation)");
  const f1 = await acctA.finalize({ account: A, id: r.ok.id, size: 3 });
  const f2 = await acctA.finalize({ account: A, id: r.ok.id, size: 3 });
  const f3 = await acctA.finalize({ account: A, id: r.ok.id, size: 4 });
  ok(f1?.ok?.address === sha(Buffer.from("fin")) && f2?.ok?.address === f1.ok.address && f3?.error?.code === "conflict", "finalize repeated gives its first answer; another size is a conflict (CORR-796-2)");
  await uploadWindow(acctA, TEST_WINDOW);
  // an outbox bigger than one alarm's 100: the alarm runs again until it is empty
  const n = await acctA.seed({ outbox: 250 });
  ok(n >= 250, "(250 keys in the outbox)");
  await until(async () => (await acctA.inspect({}))?.outbox === 0);
  ok((await acctA.inspect({}))?.outbox === 0, "an outbox of 250 is emptied by successive alarms (CORR-796-1)");
}

// ---- #5986: the harness's automatic claim, held past the 1 s pin (as on a loaded host): the document refuses it, "this
// call expired; send again", and claims nothing; makeSocket sends it again before batch 1, and batches 1 and 2 are
// stored (before #5986: unknown_client for batch 1, then a gap). The document's own gate holds the claim.
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docE = "5986aaaa5986", E1 = "clientEXP1";
  const d = docNs.get(docNs.idFromName(`doc:${hashOf(A)}:${docE}`));
  const s = await socket(sa);
  await hello(s, dev1);
  ok((await s.ask(batch(docE, 1, [[1, pid(1, "clientSEEE"), [], "seed"]])))?.t === "ack", "(#5986: the document made)");
  const [c0, r0] = await Promise.all([d.testCounts(), recountOf(d)]);
  await d.hold({ name: `claim:${E1}` });
  const n0 = s.claims.length;
  const b1P = s.ask(batch(docE, 1, [[1, pid(2, E1), [], "one"]]), { wait: 30_000 });
  await waitsAt(d, `claim:${E1}`);
  await d.testFreezeExpiry({ on: true, at: Date.now() + 1001 });
  // (#6511: the claim sent again is held too, so the document is read between the refusal and it: a refused claim
  // that committed its row anyway, and was answered "send again" after, would leave clientEXP1's row here)
  await d.hold({ name: `claim:${E1}` });
  await d.open({ name: `claim:${E1}`, waiting: true });
  ok(await until(async () => s.claims.length === n0 + 2 && (await d.testWaiting()).includes(`claim:${E1}`)), "#5986: the second claim reached its gate");
  await d.testFreezeExpiry({ on: false });
  const [c1, r1] = await Promise.all([d.testCounts(), recountOf(d)]);
  await d.open({ name: `claim:${E1}` });
  ok(c1?.clients === c0?.clients && c1?.batches === c0?.batches && r1.total === r0.total && r1.do_bytes === r0.do_bytes, "#5986 (#6511): the refused claim left the document as it was, no clientEXP1 row and the same totals, until it was sent again: " + JSON.stringify({ c0, c1, r0, r1 }));
  const b1 = await b1P;
  const cl = s.claims.slice(n0);
  ok(cl.length === 2 && cl[0].answer?.t === "error" && cl[0].answer.code === "busy" && cl[0].answer.detail?.message === "this call expired; send again", "#5986: the claim held past its pin is refused, 'this call expired; send again': " + JSON.stringify(cl.map((c) => c.answer)));
  ok(cl[1]?.answer?.t === "ack" && cl[1].req > cl[0].req && cl[1].client === E1, "#5986: sent again, a new request, before batch 1, and claimed: " + JSON.stringify(cl[1]));
  ok(b1?.t === "ack" && b1.batch?.new === 1, "#5986: batch 1 stored after the claim was sent again: " + JSON.stringify(b1));
  // Expire the forward itself this time. Stop after the decision, before the socket can resend it.
  const id = pid(3, E1), sent = [], send = s.send;
  s.send = (m) => { sent.push(m); send(m); };
  let first;
  s.ws.addEventListener("message", (e) => {
    const r = JSON.parse(e.data);
    if (r.req === sent[0]?.req) first = r;
  });
  await d.hold({ name: `before:${id}` });
  await d.hold({ name: `after:${id}` });
  const pending = s.ask(batch(docE, 1, [[2, id, [pid(2, E1)], "two"]]), { wait: 30_000 });
  await waitsAt(d, `before:${id}`);
  await d.testFreezeExpiry({ on: true, at: Date.now() + 1001 });
  await d.open({ name: `before:${id}` });
  await waitsAt(d, `after:${id}`);
  ok((await d.testCounts()).batches === c0.batches + 1, "the expired forward did not commit batch 2");
  await d.testFreezeExpiry({ on: false });
  await d.open({ name: `after:${id}` });
  const b2 = await pending;
  s.send = send;
  ok(first?.t === "error" && first.code === "busy" && first.detail?.message === "this forward expired; send again", "the document refused the expired forward: " + JSON.stringify(first));
  ok(sent.length === 2 && sent[1].req > sent[0].req && JSON.stringify({ ...sent[0], req: sent[1].req }) === JSON.stringify(sent[1]), "an expired forward resends the identical batch with a new request number");
  ok(b2?.t === "ack" && b2.batch?.new === 1 && s.claims.length === n0 + 2, "#5986: batch 2 stored, no gap, no claim again: " + JSON.stringify(b2));
  const b3 = await s.ask(batch(docE, 1, [[3, pid(4, E1), [id], "three"]]));
  ok(b3?.t === "ack" && b3.batch?.new === 1 && b3.batch.seq === b2?.batch?.seq + 1, "the next cseq commits immediately after the resent batch: " + JSON.stringify(b3));
  ok((await d.testCounts())?.clients === c0?.clients + 1, "#5986 (#6511): the claim sent again made clientEXP1's row (the reading above sees one)");
  s.ws.close();
}

// ---- a reviewer's slice-1 interleavings (CORR-321-1..3), with the test's gates in the document object
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docOf = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(A)}:${doc}`));
  const s1 = await socket(sa);
  await hello(s1, dev1);
  const s2 = await socket(sa);
  await hello(s2, dev1);
  const H = Buffer.from("blob H for the interleavings");
  await put(sa, H);
  const refsH = async () => (await acctA.inspect({ sha256: sha(H) }))?.refs;
  // CORR-321-1: A (C, cseq 1, id 100) waits before the document; B (C, cseq 1, id 200) is accepted and its answer held; A is refused
  const docI = "1111aaaa2222";
  await s1.ask(batch(docI, 1, [[1, pid(1, "clientSEED"), [], "seed"]], { kind: "board" }));
  const C = "clientCCCC";
  const d = docOf(docI);
  await acctA.testGateAlarm({ on: true });
  await d.testFreezeExpiry({ on: true });
  await d.hold({ name: `before:${pid(100, C)}` });
  // (each step waits for the state it needs, not a time: the document object's own list of the gates a batch waits at)
  const aP = s1.ask(batch(docI, 1, [[1, pid(100, C), [], "A", [sha(H)]]]));
  await waitsAt(d, `before:${pid(100, C)}`);
  await d.hold({ name: `after:${pid(200, C)}` });
  const bP = s2.ask(batch(docI, 1, [[1, pid(200, C), [], "B", [sha(H)]]]));
  await waitsAt(d, `after:${pid(200, C)}`);
  await d.open({ name: `before:${pid(100, C)}` });
  const aR = await aP;
  ok(aR?.t === "error" && aR.code === "conflict", "A, whose cseq B took, is refused");
  await d.open({ name: `after:${pid(200, C)}` });
  const bR = await bP;
  await d.testFreezeExpiry({ on: false });
  const i1 = await acctA.inspect({ sha256: sha(H) });
  ok(bR?.batch?.new === 1 && i1?.refs === 1 && i1.pins.length === 1 && i1.pins[0].state === "held" && String(i1.pins[0].ref).endsWith(pid(200, C)), "B's patch keeps its pin, held: A's refusal took back only A's own (CORR-321-1)");
  // the same patch twice: A (stale expect_head) waits, B commits and its answer waits, then A is answered
  const docJ = "1111aaaa3333";
  await s1.ask(batch(docJ, 1, [[1, pid(1, "clientSEEE"), [], "seed"]], { kind: "board" }));
  const dj = docOf(docJ);
  const X = "clientXSAM";
  await dj.testFreezeExpiry({ on: true });
  await dj.hold({ name: `before:${pid(50, X)}` });
  const aP2 = s1.ask(batch(docJ, 1, [[1, pid(50, X), [], "same", [sha(H)]]], { expect_head: { epoch: 1, seq: 0 } }));
  await waitsAt(dj, `before:${pid(50, X)}`);
  await dj.hold({ name: `after:${pid(50, X)}` });
  const bP2 = s2.ask(batch(docJ, 1, [[1, pid(50, X), [], "same", [sha(H)]]]));
  await waitsAt(dj, `after:${pid(50, X)}`);
  await dj.open({ name: `before:${pid(50, X)}` });
  const aR2 = await aP2;
  let i2 = await acctA.inspect({ sha256: sha(H) });
  ok(aR2?.t === "ack" && aR2.batch.new === 0 && i2.pins.filter((p) => String(p.ref).endsWith(pid(50, X)))[0]?.state === "pending", "the same patch: A is answered as a resend, and the pin stays pending while B's attempt is in flight");
  await dj.open({ name: `after:${pid(50, X)}` });
  await bP2;
  await dj.testFreezeExpiry({ on: false });
  await acctA.testGateAlarm({ on: false });
  i2 = await acctA.inspect({ sha256: sha(H) });
  ok(i2.refs === 2 && i2.pins.filter((p) => String(p.ref).endsWith(pid(50, X)))[0]?.state === "held", "and is held, once, when B answers");
  // CORR-321-2: seq 2's answer arrives after seq 3's; a lost answer, then a resend
  const docK = "1111aaaa4444";
  const K = "clientKKKK";
  const mK = [batch(docK, 1, [[1, pid(1, K), [], "one"]], { kind: "board" }), batch(docK, 1, [[2, pid(2, K), [pid(1, K)], "two"]]), batch(docK, 1, [[3, pid(3, K), [pid(2, K)], "three"]])];
  const kTotal = META + chargeOf(mK[0], 1) + chargeOf(mK[1], 0) + chargeOf(mK[2], 0);
  await s1.ask(mK[0]);
  const dk = docOf(docK);
  await dk.hold({ name: `after:${pid(2, K)}` });
  const two = s1.ask(mK[1]);
  await waitsAt(dk, `after:${pid(2, K)}`);
  const three = await s2.ask(mK[2]);
  ok(three?.batch?.seq === 3, "seq 3 is answered first");
  await dk.open({ name: `after:${pid(2, K)}` });
  await two;
  let ik = await acctA.inspect({ doc: docK });
  ok(Number(ik?.doc?.head_seq) === 3 && Number(ik.doc.bytes) === kTotal, "seq 2's late answer doesn't move the account's head back, and the bytes are the document's own total (CORR-321-2)");
  const lostDoc = LOSE;
  const before = Number((await acctA.inspect({ doc: lostDoc }))?.doc?.bytes);
  const L = "clientLOS2";
  const mLost = batch(lostDoc, 1, [[1, pid(40, L), [], "lostbytes"]]);
  const lr = await s1.ask(mLost);
  ok(lr?.code === "busy", "an answer lost after the commit");
  const told = s2.next((m) => m.t === "changed" && m.doc === lostDoc && m.by_device === dev1);
  const again = await s1.ask(batch(lostDoc, 1, [[1, pid(40, L), [], "lostbytes"]]));
  ok(again?.batch?.head?.seq >= 1 && (await told)?.head?.seq === again.batch.head.seq, "the resend tells the account's other sockets `changed`: the lost commit told nobody");
  ik = await acctA.inspect({ doc: lostDoc });
  ok(again?.batch?.new === 0 && Number(ik?.doc?.bytes) === before + chargeOf(mLost, 1), "the resend's answer carries the document's total, so the account's bytes include the lost commit");
  // CORR-321-3: on an account with nothing else pending, the alarm is armed by the pin itself, and
  // again by the constructor after a crash that lost it
  {
    const se = await signIn(E);
    await post(se, "/api/sync/v1/enable", {});
    const acctE = () => acctNs.get(acctNs.idFromName("acct:" + hashOf(E)));
    const HE = Buffer.from("E's blob");
    await put(se, HE);
    const se1 = await socket(se);
    await hello(se1, "device-e-000001");
    const docM = "1111aaaa5555";
    await se1.ask(batch(docM, 1, [[1, pid(1, "clientMSED"), [], "seed"]], { kind: "board" }));
    const dm = docNs.get(docNs.idFromName(`doc:${hashOf(E)}:${docM}`));
    const M = "clientMMMM";
    // (its client claimed now (2b-3), before the account is let go quiet below)
    await se1.ask({ t: "doc_claim", doc: docM, epoch: 1, client: M });
    await dm.hold({ name: `after:${pid(60, M)}` });
    // (a lapse longer than a restart and its poll take under load, so the pin is still pending when
    // the restarted object is inspected: 1 s didn't always outlast them in a crowded CI run)
    const LAPSE = 10_000;
    await acctE().testPinMs({ ms: LAPSE });
    // (a document's fixed charge raises the claim by several chunks at once; the give-back check that arms
    // passes in 300 ms, finding nothing past 2 chunks to give back)
    await until(async () => { const q = await acctE().inspect({}); return q?.alarm === null || q.alarm > Date.now() + 3600_000; }, 5000);
    const quiet = await acctE().inspect({});
    ok(quiet?.alarm === null || quiet.alarm > Date.now() + 3600_000, "(account E has no alarm soon before the pin: only the unused holding's, a day away): " + JSON.stringify({ alarm: quiet?.alarm === null ? null : quiet.alarm - Date.now(), budget: await acctE().budget() }));
    const t0 = Date.now();
    se1.send({ ...batch(docM, 1, [[1, pid(60, M), [], "crash", [sha(HE)]]]), fgen: { [M]: 0 }, req: 9999 });
    await waitsAt(dm, `after:${pid(60, M)}`);
    const ia = await acctE().inspect({ sha256: sha(HE) });
    ok(ia?.alarm !== null && ia.alarm >= t0 + LAPSE && ia.alarm <= t0 + LAPSE + 200, "the pending pin arms the alarm for its lapse, before the forward answers" + " " + JSON.stringify(typeof a === "undefined" ? null : a).slice(0, 400));
    await acctE().crash().catch(() => {});
    // (the restarted object, with the document still holding the answer: polled until it answers, since a
    // restart under load takes longer than any fixed wait)
    let ib = null;
    await until(async () => (ib = await acctE().inspect({ sha256: sha(HE) }).catch(() => null)) !== null, 8_000);
    ok(Date.now() < t0 + LAPSE, "(the restarted object answered before the pin lapsed: " + (Date.now() - t0) + " ms of " + LAPSE + ")");
    ok(ib?.alarm !== null && ib?.alarm !== undefined && ib.alarm < Date.now() + 3600_000 && ib.pins.length === 1 && ib.pins[0].state === "pending", "after a crash that lost the alarm, the restarted object arms it again for the pending pin: " + JSON.stringify({ alarm: ib?.alarm, pins: ib?.pins?.map((p) => p.state) }));
    await dm.open({ name: `after:${pid(60, M)}` });
    await until(async () => (await acctE().inspect({ sha256: sha(HE) }).catch(() => null))?.pins[0]?.state === "held", 30_000);
    const ic = await acctE().inspect({ sha256: sha(HE) });
    ok(ic?.pins[0]?.state === "held" && ic.refs === 1, "and the alarm decides it from the document: committed, so held (CORR-321-3)");
  }
  // CORR-796-1: an alarm earlier than a pending pin's lapse arms the next one for that lapse
  // (a new socket: the crash above closed the old ones)
  const s3 = await socket(sa);
  await hello(s3, dev1);
  // (a lost answer, so only the alarm can decide the pin; and an alarm forced before its lapse)
  const N = "clientNNNN";
  const lostN = await s3.ask(batch(LOSE, 1, [[1, pid(70, N), [], "early", [sha(H)]]]));
  ok(lostN?.code === "busy", "(the answer is lost)");
  await acctA.seed({ alarmNow: true });
  await new Promise((r) => setTimeout(r, 100));
  ok((await acctA.inspect({ sha256: sha(H) }))?.pins.filter((p) => String(p.ref).endsWith(pid(70, N)))[0]?.state === "pending", "(the early alarm, before the lapse, leaves it pending)");
  await until(async () => (await acctA.inspect({ sha256: sha(H) }))?.pins.find((p) => String(p.ref).endsWith(pid(70, N)))?.state === "held");
  const ie = await acctA.inspect({ sha256: sha(H) });
  ok(ie?.pins.filter((p) => String(p.ref).endsWith(pid(70, N)))[0]?.state === "held", "an alarm that fires before a pin's lapse leaves the next armed: the pin is decided");
  s3.ws.close();
  s1.ws.close();
  s2.ws.close();
}

// ---- a reviewer's b8a77721 residuals (CORR-B8A-1..2)
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docOf = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(A)}:${doc}`));
  const q1 = await socket(sa);
  await hello(q1, dev1);
  const q2 = await socket(sa);
  await hello(q2, dev1);
  const H = Buffer.from("blob H for the interleavings");
  // CORR-B8A-1: A's lookup (no) is asked for before B's attempt begins, and answered after B's (yes)
  const docQ = "3333cccc4444";
  await q1.ask(batch(docQ, 1, [[1, pid(1, "clientQSED"), [], "seed"]], { kind: "board" }));
  const dq = docOf(docQ);
  const P = pid(80, "clientQQQQ");
  await dq.hold({ name: `accepted:${P}#1` });
  await dq.hold({ name: `accepted:${P}#2` });
  const refs0 = (await acctA.inspect({ sha256: sha(H) }))?.refs;
  const aP = q1.ask(batch(docQ, 1, [[1, P, [], "P", [sha(H)]]], { expect_head: { epoch: 1, seq: 0 } }));
  await waitsAt(dq, `accepted:${P}#1`);
  const bP = q2.ask(batch(docQ, 1, [[1, P, [], "P", [sha(H)]]]));
  await waitsAt(dq, `accepted:${P}#2`);
  await dq.open({ name: `accepted:${P}#1` });
  const aR = await aP;
  await dq.open({ name: `accepted:${P}#2` });
  const bR = await bP;
  const iq = await acctA.inspect({ sha256: sha(H) });
  const pinP = iq?.pins.find((p) => String(p.ref).endsWith(P));
  ok(aR?.code === "conflict" && bR?.batch?.new === 1 && pinP?.state === "held" && iq.refs === refs0 + 1, "a lookup asked for before a later attempt began never decides the pin: B's patch keeps it (CORR-B8A-1)");
  // CORR-6D6-1: a pin dropped and made again gets a new generation, so A's stale answer can't name it
  const docR = "3333cccc5555";
  await q1.ask(batch(docR, 1, [[1, pid(1, "clientRSED"), [], "seed"]], { kind: "board" }));
  const dr = docOf(docR);
  const P2 = pid(81, "clientRRRR");
  await dr.hold({ name: `accepted:${P2}#1` });
  await dr.hold({ name: `accepted:${P2}#3` });
  const refs1 = (await acctA.inspect({ sha256: sha(H) }))?.refs;
  const aP3 = q1.ask(batch(docR, 1, [[1, P2, [], "P", [sha(H)]]], { expect_head: { epoch: 1, seq: 0 } }));
  await waitsAt(dr, `accepted:${P2}#1`);
  const cR = await q2.ask(batch(docR, 1, [[1, P2, [], "P", [sha(H)]]], { expect_head: { epoch: 1, seq: 0 } }));
  ok(cR?.code === "conflict" && !(await acctA.inspect({ sha256: sha(H) }))?.pins.some((p) => String(p.ref).endsWith(P2)), "(C is refused too, and its own answer drops the pin)");
  // (B's answer, "yes", is held too, and A's stale "no" is given first: a reviewer's order)
  const bP3 = q2.ask(batch(docR, 1, [[1, P2, [], "P", [sha(H)]]]));
  await waitsAt(dr, `accepted:${P2}#3`);
  await dr.open({ name: `accepted:${P2}#1` });
  await aP3;
  await dr.open({ name: `accepted:${P2}#3` });
  const bR3 = await bP3;
  const ir = await acctA.inspect({ sha256: sha(H) });
  ok(bR3?.batch?.new === 1 && ir?.pins.find((p) => String(p.ref).endsWith(P2))?.state === "held" && ir.refs === refs1 + 1, "a pin dropped and made again has a new generation: A's stale answer doesn't take B's (CORR-6D6-1)");
  // CORR-B8A-2: the document unavailable for a while: the pin's lookups back off, and the alarm doesn't loop
  const L = "clientOUTG";
  const dl = docOf(LOSE);
  const lost = await q1.ask(batch(LOSE, 1, [[1, pid(90, L), [], "outage", [sha(H)]]]));
  ok(lost?.code === "busy", "(an answer lost, so only the alarm decides this pin)");
  await dl.setFailAccepted({ on: true });
  const a0 = (await acctA.inspect({}))?.alarms;
  await new Promise((r) => setTimeout(r, 3500));
  const io = await acctA.inspect({ sha256: sha(H) });
  const pinL = io?.pins.find((p) => String(p.ref).endsWith(pid(90, L)));
  ok(pinL?.state === "pending" && Number(pinL.tries) >= 2 && io.alarms - a0 <= 8, `an outage of 3.5 s: the lookups back off (tries ${pinL?.tries}, alarms ${io?.alarms - a0}), never a loop (CORR-B8A-2)`);
  await dl.setFailAccepted({ on: false });
  let held = false;
  for (let w = 0; w < 30 && !held; w++) {
    await new Promise((r) => setTimeout(r, 250));
    held = (await acctA.inspect({ sha256: sha(H) }))?.pins.find((p) => String(p.ref).endsWith(pid(90, L)))?.state === "held";
  }
  ok(held, "and once the document answers, the pin is decided: committed, so held");
  q1.ws.close();
  q2.ws.close();
}

// ---- document sockets: single-use tickets, fences, leases, live batches (§2, §5.1)
{
  const docS = "2222bbbb3333";
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(A)}/${docS}?ticket=${t}`;
  const a1 = await socket(sa);
  await hello(a1, dev1);
  await a1.ask(batch(docS, 1, [[1, pid(1, "clientDS01"), [], "seed"]], { kind: "board" }));
  let t = await a1.ask({ t: "ticket", doc: docS });
  ok(t?.t === "ticket" && /^[0-9a-f]{32}$/.test(t.ticket), "a ticket for a document socket");
  const d1 = await socket(sa, SITE, docPath(t.ticket));
  ok(d1.status === 101, "the document socket opens with it");
  ok((await socket(sa, SITE, docPath(t.ticket))).status === 403, "a ticket is used once: a replay is refused");
  ok((await socket(await signIn(A), SITE, docPath((await a1.ask({ t: "ticket", doc: docS })).ticket))).status === 403, "another session of the same account can't use this session's ticket");
  ok((await socket(sb, SITE, `/api/sync/v1/doc/${hashOf(A)}/${docS}?ticket=${(await a1.ask({ t: "ticket", doc: docS })).ticket}`)).status === 404, "another account can't reach A's document socket");
  const a2 = await socket(sa);
  await hello(a2, dev2);
  const t2 = await a2.ask({ t: "ticket", doc: docS });
  const d2 = await socket(sa, SITE, docPath(t2.ticket));
  ok(d2.status === 101 && (await d2.next((m) => m.t === "watching"))?.n === 2, "a second device's document socket: both hear `watching`, 2");
  // live batches and presence
  const live = d2.next((m) => m.t === "batches");
  const changed = a2.next((m) => m.t === "changed" && m.doc === docS);
  let r = await d1.ask(batch(docS, 1, [[1, pid(10, "clientDS02"), [pid(1, "clientDS01")], "live"]]));
  const lb = await live;
  ok(r?.batch?.seq === 2 && lb?.items?.[0]?.seq === 2 && payloads(lb.items[0])[0] === "live", "a batch over a document socket reaches the other at once" + " " + JSON.stringify(typeof a === "undefined" ? null : a).slice(0, 400));
  ok((await changed)?.head?.seq === 2, "and the account's other sockets hear `changed`");
  // (a batch over a document socket whose answer is lost after its commit told nobody: the resend, with nothing new, does.
  // by_device: a notice the account's alarm sends by itself, once it settles the lost answer, names no device)
  {
    const m = batch(LOSE, 1, [[1, pid(1, "clientDSL1"), [], "lost over a document socket"]]);
    const dl = await socket(sa, SITE, docPath((await a1.ask({ t: "ticket", doc: LOSE })).ticket).replace(docS, LOSE));
    ok(dl.status === 101 && (await dl.ask(m))?.code === "busy", "a document socket's batch, its answer lost after the commit");
    const told = a2.next((x) => x.t === "changed" && x.doc === LOSE && x.by_device === dev1);
    const again = await dl.ask(m);
    ok(again?.batch?.new === 0 && again.batch.head.seq >= 1 && (await told)?.head?.seq === again.batch.head.seq, "its resend over the document socket tells the account's other sockets `changed`: " + JSON.stringify(again));
    dl.ws.close();
  }
  ok(Number((await acctA.inspect({ doc: docS }))?.doc?.head_seq) === 2, "the account object records the head itself: a document socket's batch is decided through it (CORR-6D6-3)");
  r = await d1.ask(batch(docS, 1, [[2, pid(20, "clientDS02"), [pid(10, "clientDS02")], "x", [sha(big)]]]));
  ok(r?.batch?.new === 1 && (await acctA.inspect({ sha256: sha(big) }))?.pins.some((p) => String(p.ref).endsWith(pid(20, "clientDS02")) && p.state === "held"), "a batch with blobs over a document socket is pinned by the account object too");
  const pres = d2.next((m) => m.t === "presence");
  d1.send({ t: "presence", state: { cursor: [1, 2] } });
  ok((await pres)?.state?.cursor?.[1] === 2, "presence is relayed, never stored");
  d1.send({ t: "presence", state: { big: "é".repeat(2100) } });
  ok((await d1.next((m) => m.t === "error"))?.code === "limit", "presence is small, in UTF-8 bytes: 2,100 two-byte characters are over 4,096 (LIMIT-6D6-2)");
  // coalesced: 40 at once reach a peer as at most a few, the last one last
  await new Promise((res) => setTimeout(res, 200));
  d2.queue.length = 0;
  // (at most 10 a second, for as long as the 40 take to get there: a slow box needs more than half a second for them)
  const from = Date.now();
  for (let i = 0; i < 40; i++) d1.send({ t: "presence", state: { i } });
  const relayed = () => d2.queue.filter((m) => m.t === "presence");
  await until(() => relayed().some((m) => m.state.i === 39));
  const took = Date.now() - from;
  await new Promise((res) => setTimeout(res, 300));
  const seen = relayed(), most = 2 + Math.ceil(took / 100);
  ok(seen.length >= 1 && seen.length <= Math.min(most, 39) && seen[seen.length - 1].state.i === 39, `presence is coalesced per socket, the latest kept (${seen.length} of 40 relayed in ${took} ms, at most ${most})`);
  // the batch rate holds on a document socket too (LIMIT-6D6-1)
  // (20 at once, then 4 a second: how many it takes to be refused depends on how fast the box is, so until one is; and
  // never more taken than that allows for the time it took)
  const rates = [], ratesFrom = Date.now();
  for (let i = 0; i < 200 && !rates.includes("rate"); i++) {
    const r = await d1.ask(batch(docS, 1, [[3 + i, pid(100 + i, "clientDS02"), [pid(i === 0 ? 20 : 99 + i, "clientDS02")], "r"]]));
    rates.push(r?.batch ? "ok" : (r?.code ?? "no answer"));
  }
  const taken = rates.length - 1, allowed = 20 + Math.ceil(((Date.now() - ratesFrom) / 1000) * 4);
  ok(taken >= 1 && taken <= allowed && rates.at(-1) === "rate" && rates.slice(0, -1).every((x) => x === "ok"), `batches over a document socket count against the account's batch rate (${taken} taken, at most ${allowed}, then ${rates.at(-1)})`);
  // the per-message fence: a fenced session's socket that wasn't closed (a test seam) can't write
  const docNsF = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const sessA = createHash("sha256").update(decodeURIComponent(sa.split("=")[1])).digest("hex");
  await new Promise((res) => setTimeout(res, 1100));
  await docNsF.get(docNsF.idFromName(`doc:${hashOf(A)}:${docS}`)).fenceSession({ session: sessA, expires: Date.now() + 3600_000, keepOpen: true });
  // (a valid batch, a new client's first patch: only the fence can refuse it)
  const fenced = await d1.ask(batch(docS, 1, [[1, pid(500, "clientDSF1"), [], "fenced"]]));
  ok(fenced === null && d1.queue.some((m) => m.t === "revoked"), "a socket whose session is fenced, though still open, can't write: the check on every message refuses it");
  // a reviewer's race (CORR-D81-7): a redemption answered only after the session is revoked doesn't attach
  const s9 = await signIn(A);
  const a9 = await socket(s9);
  await hello(a9, "device-race-0001");
  const t9 = await a9.ask({ t: "ticket", doc: docS });
  await acctA.holdRedeem({});
  const pending = socket(s9, SITE, docPath(t9.ticket));
  await new Promise((res) => setTimeout(res, 150));
  await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: s9, origin: SITE } });
  await new Promise((res) => setTimeout(res, 150));
  await acctA.holdRedeem({ release: true });
  const late = await pending;
  ok(late.status === 403, "a ticket redeemed before the revoke, whose socket would attach after it, is refused at the attach");
  ok(a9.closed === 4401, "signing out closed the session's account socket");
  // a fence after the attach closes the socket
  const s8 = await signIn(A);
  const a8 = await socket(s8);
  await hello(a8, "device-race-0002");
  const d8 = await socket(s8, SITE, docPath((await a8.ask({ t: "ticket", doc: docS })).ticket));
  ok(d8.status === 101, "(another session's document socket)");
  await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: s8, origin: SITE } });
  await new Promise((res) => setTimeout(res, 300));
  await new Promise((res) => setTimeout(res, 300));
  ok(d8.queue.some((m) => m.t === "revoked"), "signing out tells the session's document sockets: revoked");
  d8.queue.length = 0;
  const after = await d8.ask(batch(docS, 1, [[1, pid(30, "clientDS08"), [pid(10, "clientDS02")], "after"]])).catch(() => null);
  ok(!after || after.t !== "ack", "and they can't write after it");
  ok((await socket(s8)).status === 401, "and the session is gone");
  // a revoke recorded whose fences haven't arrived yet: the document socket still can't write, since its
  // batches are decided by the account object, which knows (CORR-6D6-2)
  const s4 = await signIn(A);
  const a4 = await socket(s4);
  await hello(a4, "device-nofence-1");
  const d4 = await socket(s4, SITE, docPath((await a4.ask({ t: "ticket", doc: docS })).ticket));
  const sess4 = createHash("sha256").update(decodeURIComponent(s4.split("=")[1])).digest("hex");
  await acctA.revoke({ session: sess4, expires: Date.now() + 3600_000, testNoFence: true });
  const w4 = await d4.ask(batch(docS, 1, [[1, pid(600, "clientDSN1"), [], "unfenced"]]));
  ok(w4?.t === "error" && w4.code === "forbidden", "a revoked session's document socket, not yet fenced, can't write");
  d4.ws.close();
  // sign-out fails, keeping the session, if the revoke can't be recorded (CORR-6D6-2)
  const s6 = await signIn(A);
  const a6 = await socket(s6);
  await hello(a6, "device-fail-0001");
  await acctA.setFailRevoke({ on: true });
  const lo = await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: s6, origin: SITE } });
  await acctA.setFailRevoke({ on: false });
  ok(lo.status === 503 && (await socket(s6)).status === 101, "a sign-out whose revoke fails says so, and keeps the session");
  // a revoke with many documents: the first 100 fences now, the rest from the alarm (LIMIT-6D6-4)
  const sess6 = createHash("sha256").update(decodeURIComponent(s6.split("=")[1])).digest("hex");
  await acctA.seedTicketDocs({ session: sess6, n: 250 });
  const lo2 = await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: s6, origin: SITE } });
  // (250 made up, 100 sent at once; and the unfenced session above has one more due)
  const due0 = (await acctA.inspect({}))?.fences_due;
  ok(lo2.status === 200 && due0 >= 100 && due0 <= 151, `a revoke fences 100 documents at once and leaves the rest to the alarm (${due0} due)`);
  for (let w = 0; w < 40 && (await acctA.inspect({}))?.fences_due > 0; w++) await new Promise((res) => setTimeout(res, 250));
  ok((await acctA.inspect({}))?.fences_due === 0, "and the alarm sends the rest, a page at a time");
  // tickets are issued at a rate, used or not (LIMIT-6D6-3)
  const s5 = await signIn(A);
  const a5 = await socket(s5);
  await hello(a5, "device-tick-0001");
  const sess5 = createHash("sha256").update(decodeURIComponent(s5.split("=")[1])).digest("hex");
  let issued = 0, why = null;
  for (let i = 0; i < 80 && !why; i++) {
    const tk = await a5.ask({ t: "ticket", doc: docS });
    if (tk?.t !== "ticket") why = tk?.code;
    else {
      issued++;
      // (a socket that opens and closes at once: the ticket used, its lease given back)
      const rd = await acctA.redeem({ nonce: tk.ticket, doc: docS, account: A, session: sess5 });
      if (rd?.ok) await acctA.lease({ socket: rd.ok.socket, release: true });
    }
  }
  ok(why === "rate" && issued >= 60 && issued <= 66, `sockets opened and closed at once still meet the ticket rate: ${issued}, then ${why}`);
  a5.ws.close();
  // leases: at most 16 sockets per session; a lost close frees its slot when the lease ends (1 s in this test)
  const s7 = await signIn(A);
  const a7 = await socket(s7);
  await hello(a7, "device-lease-001");
  const docNs7 = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const sess7 = createHash("sha256").update(decodeURIComponent(s7.split("=")[1])).digest("hex");
  const tickets7 = [];
  for (let i = 0; i < 17; i++) tickets7.push((await a7.ask({ t: "ticket", doc: docS })).ticket);
  // (redeemed straight from the account object, as the document's upgrade would, with no socket to close; all at once, as
  // the first lease may not end before the last is asked for, however slow the machine)
  const redeemed7 = await Promise.all(tickets7.map((nonce) => acctA.redeem({ nonce, doc: docS, account: A, session: sess7 })));
  const got = redeemed7.filter((x) => x?.ok).length, refusedAt = redeemed7.find((x) => !x?.ok)?.error?.code ?? null;
  ok(got === 16 && refusedAt === "busy", `16 document sockets per session, then busy (${got}, ${refusedAt})`);
  await new Promise((res) => setTimeout(res, 1200));
  const rd = await acctA.redeem({ nonce: (await a7.ask({ t: "ticket", doc: docS })).ticket, doc: docS, account: A, session: sess7 });
  ok(rd?.ok?.socket, "leases whose close was never reported end by themselves, and free their slots");
  for (const x of [a1, a2, d1, d2, a7, a8]) x.ws?.close();
}

// ---- the access list, behind the owner-qualified name (§2): a document object refuses an account not on it
{
  const ns = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const { createHash } = await import("node:crypto");
  const hashA = createHash("sha256").update("sagebrush-account\n" + A).digest("hex");
  const doc = ns.get(ns.idFromName(`doc:${hashA}:${docA}`));
  const r = await doc.pull({ account: B, epoch: 2, after: 0 });
  ok(r?.error?.code === "unknown_doc", "the document object itself refuses an account not on its access list, as if it didn't exist");
  const w = await doc.batch({ account: B, writer: "session:x", author: "person", device: "x", pin_expires: Date.now() + 60_000, fgen: { clientEVIL: 0 }, batch: { doc: docA, epoch: 2, patches: [{ cseq: 1, id: pid(5000, "clientEVIL"), parents: [], size: 1 }], body: new Uint8Array([1]) } });
  ok(w?.error?.code === "unknown_doc", "and its writes");
  const own = await doc.pull({ account: A, epoch: 2, after: 0 });
  ok(own?.ok?.items?.length === 2, "while its owner reads it");
  const late = await doc.batch({ account: A, writer: "session:" + dev1, author: "person", device: dev1, pin_expires: Date.now() - 1, fgen: { clientLATE: 0 }, batch: { doc: docA, epoch: 2, patches: [{ cseq: 1, id: pid(5000, "clientLATE"), parents: [], size: 1 }], body: new Uint8Array([1]) } });
  ok(late?.error?.code === "busy", "a forward past its pin_expires is refused (§4.3)");
}

// ---- a plan changed while sync is on (§6): the account asks its plan source again (the plan seam here) and applies it
// at once.  (CoCalc's signed plan notice, POST /api/admin/limits, is removed: its signature, key, age and ordering checks
// went with it)
{
  const tiny = { storage_bytes: 5, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 0, read_bytes_per_day: 0 } };
  ok((await replan(D, tiny))?.storage_bytes === 5, "a changed plan is applied");
  const sd = await signIn(D);
  ok((await put(sd, Buffer.from("over the new limit"))).status === 507, "at once: the new, smaller limit holds");
  // (the membership's name and the least larger membership, when CoCalc sends them: both membership refusals carry
  // them; the one-file refusal only when the membership's value binds, not the upload route's. Without them, as in
  // the records above, a refusal carries neither)
  // (200 when D now holds exactly this plan's storage and membership name, as a notice's "applied" said)
  const noteD = async (limits) => { const l = await replan(D, limits); return l?.storage_bytes === limits.storage_bytes && (l.tier ?? null) === (limits.tier ?? null) ? 200 : 400; };
  const member = (storage, upgrade, more = {}) => ({ ...tiny, storage_bytes: storage, tier: "Basic", ...(upgrade === undefined ? {} : { upgrade }), ...more });
  const winD = fullWindow();
  const refusal = async (bytes) => {
    let f;
    await winD.see(async () => { const p = await put(sd, bytes); f = { status: p.status, ...(await p.json()) }; return [f.error, f.retry_after]; });
    return f;
  };
  let f = await refusal(Buffer.from("over the new limit"));
  ok(f.status === 507 && f.error === "storage_full" && !("tier" in f) && !("upgrade_tier" in f), "a record without a membership's name: storage_full as before, naming none: " + JSON.stringify(f));
  ok((await noteD(member(5, { storage_bytes: { tier: "Standard", value: 1 << 30 }, max_file_bytes: null }))) === 200, "(D's record now names its membership, Basic, and a larger one for storage, Standard)");
  // (refused a moment ago, so this is the short-lived "full a moment ago" answer: it names them too. It is given for 500 ms
  // after a refusal, so on a slow machine the next one may have to be asked for again; never while it can't be over)
  for (let i = 0; i < 20; i++) if ((f = await refusal(Buffer.from("over the new limit"))).retry_after > 0) break;
  ok(f.status === 507 && f.error === "storage_full" && f.tier === "Basic" && f.upgrade_tier === "Standard" && f.upgrade_max === 1 << 30 && f.retry_after > 0 && winD.wrong.length === 0, "storage_full names the membership and the larger one, even while it was full a moment ago: " + JSON.stringify({ ...f, wrong: winD.wrong }));
  await new Promise((res) => setTimeout(res, 600));
  f = await refusal(Buffer.from("over the new limit"));
  ok(f.status === 507 && f.error === "storage_full" && f.tier === "Basic" && f.upgrade_tier === "Standard" && f.upgrade_max === 1 << 30 && f.limit === 5, "…and once that moment has passed, the full refusal names them with its limit: " + JSON.stringify(f));
  ok((await noteD(member(1 << 20, { storage_bytes: { tier: "Standard", value: 1 << 30 }, max_file_bytes: null }))) === 200, "(D's storage raised, so a large file meets the one-file limit first)");
  f = await refusal(Buffer.alloc(60_000, 7));
  ok(f.status === 413 && f.limit === "max_file_bytes" && f.max === 50_000 && f.tier === "Basic" && !("upgrade_tier" in f) && !("upgrade_max" in f), "a file over the membership's one-file limit names the membership, and no larger one where CoCalc offers none: " + JSON.stringify(f));
  ok((await noteD(member(1 << 20, { max_file_bytes: { tier: "Standard", value: 100_000 } }))) === 200, "(a larger one-file limit offered)");
  f = await refusal(Buffer.alloc(60_000, 8));
  ok(f.status === 413 && f.tier === "Basic" && f.upgrade_tier === "Standard" && f.upgrade_max === 100_000, "…and names it when CoCalc offers one: " + JSON.stringify(f));
  // (a membership's fields, when present, must be valid: otherwise the plan is refused and the last good record kept)
  const bad = [
    ["an upgrade map with no membership name", { ...tiny, storage_bytes: 1 << 20, upgrade: { storage_bytes: null } }],
    ["an offer no larger than this membership's value", member(1 << 20, { storage_bytes: { tier: "Standard", value: 1 << 20 } })],
    ["an offer with no name", member(1 << 20, { storage_bytes: { tier: "", value: 1 << 30 } })],
    ["an offer that isn't a whole number", member(1 << 20, { storage_bytes: { tier: "Standard", value: 1.5e9 + 0.5 } })],
    ["an empty membership name", { ...member(1 << 20), tier: "" }],
    ["a membership name with a control character", { ...member(1 << 20), tier: "Basic\n" }],
    ["a membership name over 64 characters", { ...member(1 << 20), tier: "B".repeat(65) }],
    ["an upgrade map that is a list", member(1 << 20, [])],
    ["a membership name with a C1 control character", { ...member(1 << 20), tier: "Basic\u0085" }],
    ["an offer's name with a C1 control character", member(1 << 20, { storage_bytes: { tier: "Standard\u009f", value: 1 << 30 } })],
    ["a membership name of 65 characters outside the BMP", { ...member(1 << 20), tier: "\u{1d539}".repeat(65) }],
    ["an offer's name of 65 characters outside the BMP", member(1 << 20, { storage_bytes: { tier: "\u{1d54a}".repeat(65), value: 1 << 30 } })],
  ];
  const badCodes = [];
  const good = JSON.stringify(await acctNs.get(acctNs.idFromName("acct:" + hashOf(D))).testLimitsNow());
  for (const [, l] of bad) badCodes.push(JSON.stringify(await replan(D, l)) === good ? 400 : 200);
  f = await refusal(Buffer.alloc(60_000, 9));
  ok(badCodes.every((c) => c === 400) && f.upgrade_tier === "Standard" && f.upgrade_max === 100_000, "malformed membership fields are refused, and the last good record stays: " + JSON.stringify(Object.fromEntries(bad.map(([w], i) => [w, badCodes[i]]))));
  // (64 characters is counted in characters, not UTF-16 units: 64 outside the BMP are 128 units, and allowed)
  const tier64 = "\u{1d539}".repeat(64), offer64 = "\u{1d54a}".repeat(64);
  ok((await noteD(member(1 << 20, { max_file_bytes: { tier: offer64, value: 100_000 } }, { tier: tier64 }))) === 200, "(a membership name and an offer's name, each of 64 characters outside the BMP)");
  f = await refusal(Buffer.alloc(60_000, 10));
  ok(f.status === 413 && f.tier === tier64 && f.upgrade_tier === offer64, "a name of 64 characters outside the BMP is allowed, for the membership and for an offer: " + JSON.stringify({ tier: [...(f.tier ?? "")].length, upgrade_tier: [...(f.upgrade_tier ?? "")].length }));
  // (a membership one-file limit equal to the upload route's own: the route binds as much, so a larger membership
  // couldn't make the file fit, and the refusal names none. Asked of the account directly, so no such file is sent)
  const acctD = acctNs.get(acctNs.idFromName("acct:" + hashOf(D)));
  const maxPut = (await acctD.budget()).max_put;
  ok((await noteD(member(1 << 20, { max_file_bytes: { tier: "Standard", value: maxPut + 1 } }, { max_file_bytes: maxPut }))) === 200, "(D's one-file limit now the route's own, and a larger one offered)");
  const atRoute = (await acctD.reserve({ account: D, sha256: "ab".repeat(32), ct_sha256: "ab".repeat(32), size: maxPut + 1 })).error;
  ok(atRoute?.code === "limit" && atRoute.detail?.limit === "max_file_bytes" && atRoute.detail.max === maxPut && !("tier" in atRoute.detail) && !("upgrade_tier" in atRoute.detail) && !("upgrade_max" in atRoute.detail), "a one-file limit equal to the route's: the refusal names no membership: " + JSON.stringify(atRoute));
  ok((await noteD(member(1 << 20, { storage_bytes: null, documents: { tier: "Standard", value: 9 } }))) === 200, "an offer for a limit this service doesn't know yet is ignored, not refused");
  ok((await noteD({ ...tiny, storage_bytes: 1 << 20, upgrade: {} })) === 200, "an empty upgrade map needs no membership name");
}

// ---- (the admin routes' bounds, LIMIT-5E2-1, went with CoCalc's signed routes; those paths are now not found)
{
  const got = [];
  for (const [m, path] of [["POST", "/api/admin/limits"], ["POST", "/api/admin/purge"], ["POST", "/api/admin/sync-reset"], ["GET", "/api/admin/sync-retention/" + A], ["GET", "/api/admin/sync-purge/00000000-0000-4000-8000-000000000000"]]) {
    const r = await fetchAt(SITE, path, { method: m, ...(m === "POST" ? { headers: { "content-type": "application/json" }, body: "{}" } : {}) });
    got.push([path, r.status]);
  }
  ok(got.every(([, st]) => st === 404), "CoCalc's signed sync routes are removed: each is 404: " + JSON.stringify(got));
}

// ---- deleting (§7, §9): "Delete my synced data", and an admin purge an account object already has
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const listed = async (prefix) => (await bucket.list({ prefix })).objects.length;
  const sP = (id) => `s/${hashOf(id).slice(0, 32)}/`;
  // A shares a file too: sharing's data must survive the deletion of synced data
  const shared = Buffer.from("A's shared file");
  const up = await fetchAt(SITE, `/api/share/blob/${sha(shared)}`, { method: "PUT", headers: { cookie: sa, origin: SITE, "content-type": "application/octet-stream" }, body: shared });
  ok(up.status === 201 || up.status === 200, "(A uploads a file to share)");
  const aShared = await listed(`a/${hashOf(A).slice(0, 32)}/`);
  ok((await listed(sP(A))) > 0 && aShared > 0, "(A has synced and shared bytes in R2)");
  const s = await socket(sa);
  await hello(s, dev1);
  let r = await post(sa, "/api/sync/v1/delete", { confirm: "yes", generation: 1 });
  ok(r.status === 400, "deleting synced data needs {confirm: \"delete\"}");
  ok((await post(sa, "/api/sync/v1/delete", { confirm: "delete" })).status === 400, "and the generation it deletes");
  const acctA2 = acctNs.get(acctNs.idFromName("acct:" + hashOf(A)));
  await acctA2.holdPurge({ on: true });
  r = await del(sa, A);
  ok(r.status === 202, "Delete my synced data");
  for (let w = 0; w < 40 && s.closed === null; w++) await new Promise((res) => setTimeout(res, 50));
  ok(s.closed === 4410, "the account's sockets close at once");
  ok((await post(sa, "/api/sync/v1/enable", {})).status === 409, "turning sync on again waits for the deletion");
  await acctA2.holdPurge({ on: false });
  let state = null;
  for (let w = 0; w < 60 && state !== "purged"; w++) {
    await new Promise((res) => setTimeout(res, 250));
    state = (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(A)).first())?.state;
  }
  ok(state === "purged", "the deletion finishes, from the account object's alarm");
  ok((await listed(sP(A))) === 0, "no synced byte of A's is left in R2");
  ok((await listed(`a/${hashOf(A).slice(0, 32)}/`)) === aShared, "and sharing's bytes are untouched");
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const gone = await docNs.get(docNs.idFromName(`doc:${hashOf(A)}:${docA}`)).pull({ account: A, epoch: 2, after: 0 });
  ok(gone?.error?.code === "unknown_doc", "A's documents are gone");
  ok((await acctNs.get(acctNs.idFromName("acct:" + hashOf(A))).inspect({})) === null, "and the account object holds nothing");
  const rec = await db.prepare("SELECT * FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(A)).first();
  ok(rec && !JSON.stringify(rec).includes(A) && rec.kind === "self", "the record keeps counts and no account id");
  r = await post(sa, "/api/sync/v1/enable", {});
  ok(r.status === 200, "afterwards, sync can be turned on again");
  const s2 = await socket(sa);
  const h2 = await hello(s2, dev1);
  ok(h2.welcome?.next_dseq === 1 && h2.index?.ops?.length === 0 && h2.welcome.generation === 2, "and starts empty, as generation 2");
  s2.ws.close();
  // an admin purge (kind admin: CoCalc's signed purge of a deleted account, whose route is removed; an account object
  // already in that state, as the RPC makes it here, still finishes it)
  const rid = crypto.randomUUID();
  const acctB0 = acctNs.get(acctNs.idFromName("acct:" + hashOf(B)));
  const pB = await acctB0.purge({ request_id: rid, kind: "admin" });
  ok(pB?.state === "deleting" && pB.kind === "admin" && pB.request_id === rid, "an admin purge started in the account object: deleting, kind admin: " + JSON.stringify(pB));
  state = null;
  for (let w = 0; w < 60 && state !== "purged"; w++) {
    await new Promise((res) => setTimeout(res, 250));
    state = (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(B)).first())?.state;
  }
  const recB = await db.prepare("SELECT kind, request_id FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(B)).first();
  ok(state === "purged" && (await listed(sP(B))) === 0 && recB?.kind === "admin" && recB.request_id === rid, "and it deletes B's synced data, its record (kind admin, its request id) written by the account object: " + JSON.stringify(recB));
  const stB = await (await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: await signIn(B), origin: SITE } })).json();
  ok(stB.available === false && stB.reason === "deleted", "and the account stays deleted: status says so: " + JSON.stringify(stB));
}

// ---- an account deletion's purge (kind admin) an older deployment recorded in sharing as pending, before the account
// object ever got it (Codex #5161 r1, item 1): sharing's scheduled job runs it, and delivers sync's part through the
// internal hook (onAccountPurge: the account object's purge, never an HTTP route), so sync's data goes too
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const sP = `s/${hashOf(AP).slice(0, 32)}/`;
  const objects = async () => (await bucket.list({ prefix: sP })).objects.length;
  const syncRow = async () => db.prepare("SELECT state, kind, request_id FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(AP)).first();
  const sa = await signIn(AP);
  ok((await post(sa, "/api/sync/v1/enable", {})).status === 200, "(AP turns sync on)");
  ok((await put(sa, Buffer.from("AP's one synced object"))).status === 201, "(and uploads one object)");
  const rid = crypto.randomUUID();
  await db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, 'admin', 'pending', ?4)").bind(rid, hashOf(AP), AP, Math.floor(Date.now() / 1000)).run();
  // (the control: recorded, and nothing has run it yet: sync still active, its object there)
  ok((await syncRow())?.state === "active" && (await objects()) === 1, "an admin purge recorded as pending, before the account object got it: sync still active, its one object there: " + JSON.stringify(await syncRow()));
  // (sharing's purge is done only at a run after sync's deletion finished, so both are waited for)
  const sharingDone = async () => (await db.prepare("SELECT status FROM purges WHERE request_id = ?1").bind(rid).first())?.status === "done";
  let st = null;
  for (let w = 0; w < 80 && !(st === "purged" && (await sharingDone())); w++) {
    await fetchAt(SITE, "/__test/share-scheduled");
    await new Promise((res) => setTimeout(res, 250));
    st = (await syncRow())?.state;
  }
  const rec = await syncRow();
  const tomb = await db.prepare("SELECT 1 AS x FROM tombstones WHERE account_hash = ?1").bind(hashOf(AP)).first();
  const sharing = await db.prepare("SELECT status FROM purges WHERE request_id = ?1").bind(rid).first();
  ok(st === "purged" && (await objects()) === 0 && rec?.kind === "admin" && rec.request_id === rid && !!tomb && sharing?.status === "done",
    "after sharing's scheduled jobs: sync purged (kind admin, the purge's own request id), zero objects, a tombstone, sharing's purge done: " + JSON.stringify({ rec, objects: await objects(), tomb: !!tomb, sharing }));
}

// ---- the same purge when sync's part fails: it throws once, so sharing's purge stays running and the
// next run completes it; and with no hook registered at all while sync is bound (an entry that never imported
// sync/server.ts), it fails closed: sharing's purge never finishes with the synced data left behind
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const sP = `s/${hashOf(AQ).slice(0, 32)}/`;
  const objects = async () => (await bucket.list({ prefix: sP })).objects.length;
  const syncRow = async () => db.prepare("SELECT state, kind, request_id FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(AQ)).first();
  const sharing = (rid) => db.prepare("SELECT status FROM purges WHERE request_id = ?1").bind(rid).first();
  // (a run's lease ended, as the scheduled job would find it once its time passed: the next run may take it over)
  const leaseEnds = (rid) => db.prepare("UPDATE purges SET lease = 0 WHERE request_id = ?1 AND status = 'running'").bind(rid).run();
  const sq = await signIn(AQ);
  ok((await post(sq, "/api/sync/v1/enable", {})).status === 200, "(AQ turns sync on)");
  ok((await put(sq, Buffer.from("AQ's one synced object"))).status === 201, "(and uploads one object)");
  const rid = crypto.randomUUID();
  // (no hook: the purge must not finish)
  await fetchAt(SITE, "/__test/purge-hook?mode=off");
  await db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, 'admin', 'pending', ?4)").bind(rid, hashOf(AQ), AQ, Math.floor(Date.now() / 1000)).run();
  for (let w = 0; w < 6; w++) { await leaseEnds(rid); await fetchAt(SITE, "/__test/share-scheduled"); await new Promise((res) => setTimeout(res, 250)); }
  const held = await sharing(rid);
  ok(held?.status !== "done" && (await objects()) === 1, "with sync bound and no purge hook registered, sharing's admin purge doesn't finish, and the synced object stays for it: " + JSON.stringify({ held, objects: await objects() }));
  // (sync's part fails once: still not done; then the next runs complete it)
  await fetchAt(SITE, "/__test/purge-hook?mode=fail-once");
  let st = null, sawRunning = false;
  for (let w = 0; w < 80 && !(st === "purged" && (await sharing(rid))?.status === "done"); w++) {
    await leaseEnds(rid);
    await fetchAt(SITE, "/__test/share-scheduled");
    await new Promise((res) => setTimeout(res, 250));
    if ((await sharing(rid))?.status !== "done" && (await syncRow())?.state !== "purged") sawRunning = true;
    st = (await syncRow())?.state;
  }
  ok(sawRunning && st === "purged" && (await objects()) === 0 && (await sharing(rid))?.status === "done",
    "sync's part failing once leaves sharing's purge running; a later run completes it: sync purged, zero objects, sharing done: " + JSON.stringify({ sawRunning, st, objects: await objects(), sharing: await sharing(rid) }));
  await fetchAt(SITE, "/__test/purge-hook?mode=on");
}

// ---- an account deletion's purge beside a sharing-only one of the same account ("Delete my shared data") already
// draining: the sharing-only one finishes, and must not finish the account deletion whose sync
// part failed (AR) or was never registered (AS): that one keeps its lease, isn't retried before the lease ends,
// is retried after, and only then is done.  AT: sync's part accepted but its deletion still running: not done until it
// is.  AU: a sharing-only purge alone finishes and leaves the synced data
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const objects = async (id) => (await bucket.list({ prefix: `s/${hashOf(id).slice(0, 32)}/` })).objects.length;
  const syncState = async (id) => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first())?.state;
  const purgeOf = (id, kind) => db.prepare("SELECT request_id, status, lease, collections FROM purges WHERE account_hash = ?1 AND kind = ?2").bind(hashOf(id), kind).first();
  const hook = async (mode) => (await fetchAt(SITE, "/__test/purge-hook" + (mode ? `?mode=${mode}` : ""))).json();
  const tick = () => fetchAt(SITE, "/__test/share-scheduled");
  const leaseEnds = (id) => db.prepare("UPDATE purges SET lease = 0 WHERE account_hash = ?1 AND status = 'running'").bind(hashOf(id)).run();
  const adminPurge = (id) => db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, 'admin', 'pending', ?4)").bind(crypto.randomUUID(), hashOf(id), id, Math.floor(Date.now() / 1000)).run();
  const synced = async (id, name) => {
    const s = await signIn(id);
    ok((await post(s, "/api/sync/v1/enable", {})).status === 200 && (await put(s, Buffer.from(`${name}'s one synced object`))).status === 201, `(${name} turns sync on and uploads one object)`);
    return s;
  };
  // (the sharing-only purge, by its route, held at its files by an upload still running, and then let go)
  const deleteShared = async (id, s, name) => {
    await db.prepare("INSERT INTO reservations (id, account_id, bytes, key, expires) VALUES (?1, ?2, 1, ?1, ?3)").bind(`res-${name}`, id, Math.floor(Date.now() / 1000) + 3600).run();
    ok((await post(s, "/api/share/delete-everything", { confirm: "delete" })).status === 200, `(${name}: Delete my shared data)`);
    ok(await until(async () => (await purgeOf(id, "self"))?.status === "files"), `(${name}'s sharing-only purge is draining: ${JSON.stringify(await purgeOf(id, "self"))})`);
    await db.prepare("DELETE FROM reservations WHERE id = ?1").bind(`res-${name}`).run();
  };
  for (const [id, name, mode, calls] of [[AR, "AR", "fail-once", 1], [AS, "AS", "off", 0]]) {
    const how = mode === "off" ? "no hook registered" : "sync's part failing once";
    await deleteShared(id, await synced(id, name), name);
    await adminPurge(id);
    await hook(mode);
    await tick();
    const t = Math.floor(Date.now() / 1000);
    const [self, admin] = [await purgeOf(id, "self"), await purgeOf(id, "admin")];
    ok(self?.status === "done" && admin?.status === "running" && admin.lease > t && (await hook()).calls === calls && (await objects(id)) === 1 && (await syncState(id)) === "active",
      `${how}, beside a sharing-only purge: that one is done, the account deletion still running under its lease, the synced object there: ` + JSON.stringify({ self, admin, t, objects: await objects(id), sync: await syncState(id) }));
    // (a run before the lease ends: with the real hook in place now, a call would be counted, and would delete)
    if (mode === "off") await hook("on");
    await tick();
    const early = await purgeOf(id, "admin");
    ok(early?.status === "running" && early.lease === admin?.lease && (await hook()).calls === calls && (await objects(id)) === 1 && (await syncState(id)) === "active",
      `${how}: a run before the lease ends makes no further call and changes nothing: ` + JSON.stringify({ early, hook: await hook(), objects: await objects(id), sync: await syncState(id) }));
    await leaseEnds(id);
    await tick();
    ok((await hook()).calls === calls + 1, `${how}: the first run after the lease ends calls sync's part again: ` + JSON.stringify(await hook()));
    ok(await until(async () => { await tick(); return (await purgeOf(id, "admin"))?.status === "done"; }) && (await objects(id)) === 0 && (await syncState(id)) === "purged",
      `${how}: and the account deletion is then done, with no synced object left: ` + JSON.stringify({ admin: await purgeOf(id, "admin"), objects: await objects(id), sync: await syncState(id) }));
  }
  await hook("on");
  // AT: one shared collection, so the record's count is seen to outlive the runs that wait
  {
    const s = await synced(AT, "AT");
    ok((await post(s, "/api/share/collections", { title: "AT's" })).status === 201, "(AT has one shared collection)");
    const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(AT)));
    await acct.holdPurge({ on: true });
    await adminPurge(AT);
    for (let i = 0; i < 3; i++) await tick();
    const admin = await purgeOf(AT, "admin");
    ok(admin && admin.status !== "done" && (await objects(AT)) === 1 && (await syncState(AT)) === "deleting", "an account deletion isn't done while sync's part, accepted, is still deleting: " + JSON.stringify({ admin, objects: await objects(AT), sync: await syncState(AT) }));
    await acct.holdPurge({ on: false });
    ok(await until(async () => { await tick(); return (await purgeOf(AT, "admin"))?.status === "done"; }) && (await objects(AT)) === 0 && (await syncState(AT)) === "purged" && (await purgeOf(AT, "admin")).collections === 1,
      "and is done once it has, its record still counting the shared collection: " + JSON.stringify({ admin: await purgeOf(AT, "admin"), objects: await objects(AT), sync: await syncState(AT) }));
  }
  // AU
  await hook("on");
  await deleteShared(AU, await synced(AU, "AU"), "AU");
  await tick();
  ok((await purgeOf(AU, "self"))?.status === "done" && (await hook()).calls === 0 && (await objects(AU)) === 1 && (await syncState(AU)) === "active" && (await fetchAt(SITE, "/api/share/me", { headers: { cookie: await signIn(AU) } })).status === 200,
    "a sharing-only purge alone is done without sync's part: the synced object stays, and the account can sign in again: " + JSON.stringify({ self: await purgeOf(AU, "self"), hook: await hook(), objects: await objects(AU), sync: await syncState(AU) }));
  // an account deletion always ends, whatever row D1 has.  AV: a row for an account object that never existed; its mark
  // is held while the account asks to turn sync on, which the object refuses, being marked deleted
  const deletionDone = (id) => until(async () => { await tick(); return (await purgeOf(id, "admin"))?.status === "done"; }, 5000);
  const seen = async (id) => JSON.stringify({ admin: await purgeOf(id, "admin"), row: await db.prepare("SELECT state, generation, kind FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first() });
  const rowAt = (id, generation) => db.prepare("INSERT INTO sync_accounts (account_hash, prefix, state, created, generation) VALUES (?1, substr(?1, 1, 32), 'active', 1, ?2) ON CONFLICT(account_hash) DO UPDATE SET state = 'active', generation = ?2").bind(hashOf(id), generation).run();
  const gateNone = (on) => fetchAt(SITE, `/__test/gate?name=record-none&on=${on ? 1 : 0}`, { method: "POST" });
  {
    const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(AV)));
    await rowAt(AV, 1);
    await adminPurge(AV);
    await gateNone(true);
    const run = tick();
    const fenced = await until(async () => (await acct.lifecycle())?.deleted, 5000);
    const e = await acct.enable({ account: AV, hash: hashOf(AV) });
    ok(fenced && e?.error?.code === "forbidden" && (await purgeOf(AV, "admin")).status === "running", "turning sync on between the account object's answer and its record in D1 is refused: " + JSON.stringify({ fenced, e }) + " " + (await seen(AV)));
    await gateNone(false);
    await run;
    ok((await deletionDone(AV)) && (await syncState(AV)) === "purged", "an account deletion ends though D1 has an active row its account object never knew: " + (await seen(AV)));
  }
  // AW
  {
    const s = await synced(AW, "AW");
    ok((await post(s, "/api/sync/v1/delete", { confirm: "delete", generation: 1 })).status === 202 && (await until(async () => (await syncState(AW)) === "purged")), "(AW: Delete my synced data, generation 1)");
    await rowAt(AW, 5);
    await adminPurge(AW);
    ok((await deletionDone(AW)) && (await syncState(AW)) === "purged" && (await objects(AW)) === 0, "and though the row's generation is newer than any its account object retired: " + (await seen(AW)));
  }
  // AX
  await signIn(AX);
  await adminPurge(AX);
  await tick();
  ok((await purgeOf(AX, "admin"))?.status === "done" && (await syncState(AX)) === undefined, "the deletion of an account that never turned sync on is done in one run, sync bound: " + (await seen(AX)));
  // AY
  {
    const held = await (await post(await signIn(AY), "/api/sync/v1/enable", {})).json();
    ok(held.held === 1 && (await syncState(AY)) === undefined, "(AY's registration held: its account object has it, D1 has no row): " + JSON.stringify(held));
    await adminPurge(AY);
    ok(await deletionDone(AY), "(AY's account deletion ends): " + (await seen(AY)));
    const late = await fetchAt(SITE, `/__test/register?account=${AY}&generation=1`, { method: "POST" });
    ok(late.status === 409 && (await syncState(AY)) === undefined, `a registration going on after the account's deletion writes no row (${late.status}): ` + (await seen(AY)));
  }
  // the job takes 20 purges a run: 20 account deletions whose synced data is never done (the hook accepts and does
  // nothing) come back every run, and one recorded after them still gets its turn
  {
    const stuck = Array.from({ length: 20 }, () => crypto.randomUUID()), last = crypto.randomUUID();
    await hook("skip");
    for (const id of stuck) {
      await rowAt(id, 1);
      await adminPurge(id);
    }
    await adminPurge(last);
    for (let i = 0; i < 3; i++) await tick();
    const waiting = (await Promise.all(stuck.map((id) => purgeOf(id, "admin")))).filter((p) => p.status !== "done").length;
    ok(waiting === 20 && (await purgeOf(last, "admin")).status === "done", `20 account deletions waiting for sync don't keep a later one from its turn: ${waiting} waiting, ` + (await seen(last)));
    for (const id of stuck) for (const t of ["purges", "sync_accounts", "tombstones"]) await db.prepare(`DELETE FROM ${t} WHERE account_hash = ?1`).bind(hashOf(id)).run();
    await hook("on");
  }
}

// ---- "Delete my synced data" of an account with documents, a blob and a shared file (purge kind self; once also the
// operators' signed sync reset, POST /api/admin/sync-reset, which ran exactly this and is removed): its synced data goes,
// sharing's stays, the account isn't marked deleted, and turning sync on again starts empty as the next generation.
// B1b (fencing) and R1 (the deletion) on it
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const listed = async (prefix) => (await bucket.list({ prefix })).objects.length;
  const sP = (id) => `s/${hashOf(id).slice(0, 32)}/`, aP = (id) => `a/${hashOf(id).slice(0, 32)}/`;
  const row = (id) => db.prepare("SELECT * FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first();
  const sharingPurges = async (id) => Number((await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE account_hash = ?1").bind(hashOf(id)).first())?.n ?? 0);
  const reset = (generation) => post(s1, "/api/sync/v1/delete", { confirm: "delete", generation });
  const untilPurged = async (id) => {
    let st = null;
    for (let w = 0; w < 60 && st !== "purged"; w++) {
      await new Promise((r) => setTimeout(r, 250));
      st = (await row(id))?.state;
    }
    return st;
  };
  const pullOf = (id, doc, epoch) => docNs.get(docNs.idFromName(`doc:${hashOf(id)}:${doc}`)).pull({ account: id, epoch, after: 0 });
  // RS1: on, a notebook and a board synced, a blob uploaded, a file shared
  const s1 = await signIn(RS1);
  ok((await post(s1, "/api/sync/v1/enable", {})).status === 200, "(RS1 turns sync on)");
  const nbR = "5e5e00000001", bdR = "5e5e00000002", C1 = "clientRS1a";
  const a1 = await socket(s1);
  const h1 = await hello(a1, "device-rs1-0001");
  ok(h1.welcome?.generation === 1 && h1.welcome.v === 3, "(RS1 on, generation 1, protocol 3): " + JSON.stringify(h1.welcome));
  ok((await a1.ask(batch(nbR, 1, [[1, pid(100, C1), [], "nb-1"]], { kind: "notebook" })))?.t === "ack", "(RS1 syncs a notebook)");
  ok((await a1.ask(batch(bdR, 1, [[1, pid(110, C1), [], "bd-1"]], { kind: "board" })))?.t === "ack", "(and a board)");
  ok((await put(s1, Buffer.from("RS1's synced blob"))).status === 201, "(and uploads a blob)");
  const shared = Buffer.from("RS1's shared file");
  const up = await fetchAt(SITE, `/api/share/blob/${sha(shared)}`, { method: "PUT", headers: { cookie: s1, origin: SITE, "content-type": "application/octet-stream" }, body: shared });
  ok(up.status === 201 || up.status === 200, "(and shares a file)");
  const before = { synced: await listed(sP(RS1)), shared: await listed(aP(RS1)), row: await row(RS1), sharingPurges: await sharingPurges(RS1) };
  ok(before.synced > 0 && before.shared > 0 && before.row?.state === "active" && before.row.generation === 1 && before.sharingPurges === 0, "(RS1 has synced and shared bytes, an active row of generation 1, no purge of sharing's): " + JSON.stringify(before));
  // (B1b's subjects: a document socket attached before the reset, a ticket issued and kept, unused, and the account socket)
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(RS1)}/${nbR}?ticket=${t}`;
  const d1 = await socket(s1, SITE, docPath((await a1.ask({ t: "ticket", doc: nbR })).ticket));
  ok(d1.status === 101, "(a document socket attached before the reset)");
  const tCached = (await a1.ask({ t: "ticket", doc: nbR }))?.ticket;
  ok(/^[0-9a-f]{32}$/.test(tCached ?? ""), "(and a ticket issued before it, kept, not used)");

  // the deletion
  let r = await reset(1);
  let j = await r.json();
  ok(r.status === 202 && j.state === "deleting" && j.generation === 1, "delete: accepted, 202 deleting, generation 1: " + JSON.stringify(j));
  for (let w = 0; w < 40 && a1.closed === null; w++) await new Promise((res) => setTimeout(res, 50));
  ok(a1.closed === 4410, "B1b: the account socket opened before the reset is closed (4410), so its next op goes nowhere: " + a1.closed);
  // (the document socket's batch is decided by the account object, which may be busy purging: its answer is waited for,
  // up to 15 s, by its own req; an ack would be a write)
  const answerOf = async (sock, req) => {
    for (let w = 0; w < 5; w++) {
      const m = await sock.next((x) => x.req === req);
      if (m || sock.closed !== null) return m;
    }
    return null;
  };
  for (let w = 0; w < 40 && d1.closed === null; w++) await new Promise((res) => setTimeout(res, 50));
  if (d1.closed === null) d1.send({ ...batch(nbR, 1, [[2, pid(150, C1), [pid(100, C1)], "after-reset"]]), fgen: { [C1]: 0 }, req: 9101 });
  const dAns = d1.closed === null ? await answerOf(d1, 9101) : null;
  ok(d1.closed !== null || (dAns?.t === "error" && dAns.code !== undefined), "B1b: the document socket attached before it: its next batch is refused, never acknowledged (or it is closed): " + JSON.stringify({ closed: d1.closed, dAns }));
  const late = await socket(s1, SITE, docPath(tCached));
  ok(late.status !== 101, "B1b: the ticket issued before the reset, used after it, opens nothing: " + late.status);
  ok((await untilPurged(RS1)) === "purged", "R1: the reset finishes, from the account object's alarm");
  // R1: what the route guarantees
  const after = await row(RS1);
  ok(after?.state === "purged" && after.kind === "self" && after.generation === 1 && after.claim_bytes === 0 && after.docs === 2 && !JSON.stringify(after).includes(RS1), "R1: its row: purged, kind self (the account's own deletion ran), generation 1, claim_bytes 0, the 2 documents it deleted, no account id: " + JSON.stringify(after));
  ok((await listed(sP(RS1))) === 0, "R1: no synced byte of RS1's is left under s/<hash>/");
  ok((await pullOf(RS1, nbR, 1))?.error?.code === "unknown_doc" && (await pullOf(RS1, bdR, 1))?.error?.code === "unknown_doc", "R1: its notebook and board are gone");
  ok((await acctNs.get(acctNs.idFromName("acct:" + hashOf(RS1))).inspect({})) === null, "R1: the account object holds nothing");
  ok((await listed(aP(RS1))) === before.shared && (await sharingPurges(RS1)) === 0, "R1: sharing's bytes are untouched, and no purge of sharing's was started for RS1");
  // R1: turned on again (a cleared browser, a v3 client): the next generation, empty, and it syncs
  const st = await (await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: s1, origin: SITE } })).json();
  ok(st.reason !== "deleted", "R1: the account isn't marked deleted: " + JSON.stringify(st));
  r = await post(s1, "/api/sync/v1/enable", {});
  ok(r.status === 200, "R1: sync can be turned on again: " + r.status);
  const a2 = await socket(s1);
  // (the same device id as before the reset, the strictest case for B1b below: the generation-2 claims are then this
  // device's, so the account's writer binding (a client belongs to the device that claimed it) doesn't refuse the old
  // document socket; only the reset's ending of that socket does)
  const h2 = await hello(a2, "device-rs1-0001");
  ok(h2.welcome?.v === 3 && h2.welcome.generation === 2 && h2.welcome.next_dseq === 1 && h2.index?.ops?.length === 0, "R1: a v3 client's welcome: generation 2, an empty log: " + JSON.stringify({ w: h2.welcome, n: h2.index?.ops?.length }));
  ok((await pullOf(RS1, nbR, 1))?.error?.code === "unknown_doc", "R1: the old notebook isn't there in generation 2");
  const nb2 = "5e5e00000003", C2 = "clientRS1b";
  const ack = await a2.ask(batch(nb2, 1, [[1, pid(200, C2), [], "nb2-1"]], { kind: "notebook" }));
  const pl = await a2.ask({ t: "pull", doc: nb2, epoch: 1, after: 0 });
  ok(ack?.t === "ack" && ack.batch.seq === 1 && pl?.items?.length === 1 && payloads(pl.items[0])[0] === "nb2-1", "R1: and a first notebook syncs in it: " + JSON.stringify({ ack, n: pl?.items?.length }));
  ok((await row(RS1))?.state === "active" && (await row(RS1))?.generation === 2, "R1: its row is active, generation 2");
  // B1b: the document socket from generation 1 writes nothing into generation 2, even into a document made again under
  // the same id there (the reset's document purge ended that socket: doc.ts purge)
  const re = await a2.ask(batch(nbR, 1, [[1, pid(300, C2), [], "gen2-same-id"]], { kind: "notebook" }));
  ok(re?.t === "ack" && re.batch.seq === 1, "(generation 2 makes a notebook under the old notebook's id): " + JSON.stringify(re));
  // (the worst case: it writes as C2, the client generation 2 claimed for this very document, its next patch, well formed;
  // only the reset's ending of the socket stands in the way)
  if (d1.closed === null) d1.send({ ...batch(nbR, 1, [[2, pid(310, C2), [pid(300, C2)], "old-socket"]]), fgen: { [C2]: 0 }, req: 9102 });
  const dAns2 = d1.closed === null ? await answerOf(d1, 9102) : null;
  const pl2 = await a2.ask({ t: "pull", doc: nbR, epoch: 1, after: 0 });
  ok((d1.closed !== null || dAns2?.t === "error") && pl2?.items?.length === 1 && payloads(pl2.items[0])[0] === "gen2-same-id", "B1b: the document socket from before the reset is refused (or closed), and the same-id document of generation 2 holds only its own patch: " + JSON.stringify({ closed: d1.closed, dAns2, n: pl2?.items?.length }));
  // B1b's second defense, the writer binding: in generation 2, another device of the account writes as C2, which this
  // device claimed: refused, and nothing written (a stale tab or device of before the reset never takes over a client)
  const a3 = await socket(s1);
  await hello(a3, "device-rs1-0003");
  const n3 = (await a2.ask({ t: "pull", doc: nbR, epoch: 1, after: 0 }))?.items?.length;
  const wr = await a3.ask({ ...batch(nbR, 1, [[2, pid(320, C2), [pid(300, C2)], "other-device"]]), fgen: { [C2]: 0 }, noClaim: true });
  const pl3 = await a2.ask({ t: "pull", doc: nbR, epoch: 1, after: 0 });
  ok(wr?.t === "error" && wr.code === "forbidden" && n3 >= 1 && pl3?.items?.length === n3, "B1b: another device writing as a client this device claimed in generation 2 is refused forbidden (the writer binding), and nothing is written: " + JSON.stringify({ wr, before: n3, after: pl3?.items?.length }));
  a3.ws.close();
  // a late deletion of generation 1 (a retry, after the account turned on again) deletes nothing of generation 2
  r = await reset(1);
  j = await r.json();
  ok(r.status === 202 && j.state === "stale" && j.generation === 2 && (await row(RS1))?.state === "active" && a2.closed === null && (await a2.ask({ t: "pull", doc: nb2, epoch: 1, after: 0 }))?.items?.length === 1, "delete: a late deletion of generation 1 after the account is on generation 2 is stale, and generation 2 is untouched: " + JSON.stringify(j));
  a2.ws.close();
  // (R-3, N-2, an account never on and one CoCalc's purge deleted were the signed reset's own answers: removed with it)
}

// ---- a reviewer's slice-4 findings (CORR-5E2-1..3)
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  // (CORR-5E2-3, a fetch of the limits held while a newer CoCalc plan notice landed, went with the notice)
  const sf = await signIn(F);
  await post(sf, "/api/sync/v1/enable", {});
  // CORR-5E2-1: a purge while F's first document is being made
  // (F's plan has 1,000 bytes; a document needs room for its 4 KiB of meta first, r9 §5.7, so F gets room)
  ok((await replan(F, sync(1 << 20, 1 << 20)))?.storage_bytes === 1 << 20, "(F: room for a document)");
  const acctF = acctNs.get(acctNs.idFromName("acct:" + hashOf(F)));
  const sxf = await socket(sf);
  await hello(sxf, "device-f-purge01");
  const docY = "4444dddd6666";
  const dy = docNs.get(docNs.idFromName(`doc:${hashOf(F)}:${docY}`));
  await dy.hold({ name: `init:${docY}` });
  const firstY = sxf.ask(batch(docY, 1, [[1, pid(1, "clientFYFY"), [], "first"]], { kind: "board" }));
  await new Promise((r) => setTimeout(r, 50));
  ok((await del(sf, F)).status === 202, "(F: Delete my synced data, while its first document is being made)");
  // (within the test's 300 ms forward: after it, the held call would be refused, and the purge go on)
  await new Promise((r) => setTimeout(r, 120));
  ok((await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(F)).first())?.state === "deleting", "the purge waits while a call to a document can still commit");
  await dy.open({ name: `init:${docY}` });
  await firstY;
  let stF = null;
  for (let w = 0; w < 60 && stF !== "purged"; w++) {
    await new Promise((r) => setTimeout(r, 250));
    stF = (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(F)).first())?.state;
  }
  ok(stF === "purged" && (await dy.pull({ account: F, epoch: 1, after: 0 }))?.error?.code === "unknown_doc", "and then the document made meanwhile is deleted too (CORR-5E2-1)");
  // CORR-5E2-2: a purge while an upload is outstanding
  const se = await signIn(E);
  const acctE = acctNs.get(acctNs.idFromName("acct:" + hashOf(E)));
  await uploadWindow(acctE, REAL_WINDOW);
  const late = await acctE.reserve({ account: E, sha256: sha(Buffer.from("late put")), ct_sha256: sha(Buffer.from("late put")), size: 8 });
  ok(late?.ok?.key, "(an upload reserved, its bytes not yet in R2)");
  ok((await del(se, E)).status === 202, "(E: Delete my synced data, meanwhile)");
  await new Promise((r) => setTimeout(r, 300));
  ok((await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(E)).first())?.state === "deleting", "the purge waits while an upload is outstanding");
  await bucket.put(late.ok.key, "late put");
  const fin = await acctE.finalize({ account: E, id: late.ok.id, size: 8 });
  const iE = await acctE.inspect({});
  ok(fin?.error?.code === "deleting" && (iE === null || iE.reservations === 0), "a finalize during the purge is refused, and hands its object to the purge at once");
  await uploadWindow(acctE, TEST_WINDOW);
  let state = null;
  for (let w = 0; w < 60 && state !== "purged"; w++) {
    await new Promise((r) => setTimeout(r, 250));
    state = (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(E)).first())?.state;
  }
  ok(state === "purged", "and then it finishes");
  ok((await bucket.head(late.ok.key)) === null && (await bucket.list({ prefix: `s/${hashOf(E).slice(0, 32)}/` })).objects.length === 0, "with the late upload's bytes gone (CORR-5E2-2)");
}

// ---- an upload that outlives its reservation, with the Worker's immediate delete off (CORR-5E2-2)
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const sg = await signIn(G);
  await post(sg, "/api/sync/v1/enable", {});
  const bytes = Buffer.from("late");
  let send2;
  const second = new Promise((r) => (send2 = r));
  const body = new ReadableStream({
    async start(c) {
      c.enqueue(bytes.subarray(0, 2));
      await second;
      try {
        c.enqueue(bytes.subarray(2));
        c.close();
      } catch {}
    },
  });
  const upload = fetchAt(SITE, `/api/sync/v1/blob/${sha(bytes)}`, { method: "PUT", headers: { cookie: sg, origin: SITE, "content-type": "application/octet-stream", "content-length": "4", "x-sb-ct-sha256": sha(bytes) }, body, duplex: "half" });
  await new Promise((r) => setTimeout(r, 200));
  ok((await del(sg, G)).status === 202, "(G: Delete my synced data, while an upload's bytes are still coming)");
  // (the test's reservation is 3 s and the cut-off a second before it: just after the cut-off, the
  // reservation is already given back; then, past the reservation's end, the rest of the bytes are sent)
  await new Promise((r) => setTimeout(r, 2300));
  const iG = await acctNs.get(acctNs.idFromName("acct:" + hashOf(G))).inspect({}).catch(() => null);
  ok(iG === null || iG.reservations === 0, "an upload cut off gives its reservation back at once");
  await new Promise((r) => setTimeout(r, 1200));
  send2();
  const res = await upload.then((r) => r.status).catch(() => "aborted");
  let state = null;
  for (let w = 0; w < 60 && state !== "purged"; w++) {
    await new Promise((r) => setTimeout(r, 250));
    state = (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(G)).first())?.state;
  }
  await new Promise((r) => setTimeout(r, 500));
  ok(res === 408, `an upload still streaming at its cut-off is ended (${res}), before its reservation does`);
  ok(state === "purged" && (await bucket.list({ prefix: `s/${hashOf(G).slice(0, 32)}/` })).objects.length === 0, "and no object of it ever appears, though the purge finished and the Worker's own delete is off (CORR-5E2-2)");
}

// ---- the daily inventory: a late commit, whenever it lands (CORR-5E2-2, §9)
{
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  // G's account is purged; a put that had sent its last byte commits only now, after the purge (a reviewer's held commit)
  const lateG = `s/${hashOf(G).slice(0, 32)}/${"a".repeat(36)}`;
  await bucket.put(lateG, "late");
  // A's account is live again (turned on after its deletion): one of its keys is a holding, one is unknown
  const sa2 = await signIn(A);
  const kept = Buffer.from("A's file after re-enabling");
  ok((await put(sa2, kept)).status === 201, "(A uploads a file of its own)");
  const unknownA = `s/${hashOf(A).slice(0, 32)}/${"b".repeat(36)}`;
  await bucket.put(unknownA, "stray");
  await new Promise((r) => setTimeout(r, 1200)); // (the test's age threshold is 1 s; in a deployment, 2 days)
  const worker = await mf.getWorker("sync");
  // (the test's pages are 50 objects, 2 a run: run until the cursor wraps)
  for (let i = 0; i < 6; i++) await worker.scheduled({ cron: "17 3 * * *" });
  ok((await bucket.head(lateG)) === null, "the inventory deletes a late commit under a purged account's prefix, whenever it lands");
  ok((await bucket.head(unknownA)) === null, "and an object a live account doesn't know");
  const keys = (await bucket.list({ prefix: `s/${hashOf(A).slice(0, 32)}/` })).objects.map((o) => o.key);
  ok(keys.length === 1, "while the live account keeps the object it holds, and only that");
  // many distinct prefixes in a page (LIMIT-268-1): 230 objects, each under an account nobody has
  for (let i = 0; i < 230; i++) await bucket.put(`s/${i.toString(16).padStart(32, "0")}/${"d".repeat(36)}`, "x");
  await new Promise((r) => setTimeout(r, 1200));
  const runs = [];
  // (the scheduled handler's own stats: run syncScheduled through the test entry's route)
  for (let i = 0; i < 6; i++) {
    const r = await fetchAt(SITE, "/__test/inventory", { method: "POST" });
    runs.push(await r.json());
  }
  const left = (await bucket.list({ prefix: "s/0000000000000000000000000000", limit: 1000 })).objects.length;
  ok(runs.every((r) => r.pages <= 2 && r.calls <= 2 * 3 + 2 * (2 + 1 + 50 + 1 + 1)), "each run is bounded: the receipts' prune (2 kinds, at most 3 pages each), then at most 2 pages, and per page the cursor read, one list, one lookup, one call per live account, one delete, the cursor write");
  ok(runs[0].deleted <= 100 && runs.slice(0, 3).reduce((n, r) => n + r.deleted, 0) >= 230 && left === 0, `the cursor continues across runs until every page is done (${runs.map((r) => r.deleted).join(",")})`);
  // one account owning a whole page (LIMIT-268-2): knownKeys is set-wise
  const many = Array.from({ length: 1000 }, (_, i) => `s/${hashOf(A).slice(0, 32)}/${i.toString(16).padStart(36, "0")}`);
  const kk = await acctNs.get(acctNs.idFromName("acct:" + hashOf(A))).knownKeys({ keys: [...many, ...keys] });
  ok(kk.statements <= 11 && kk.known.length === 1 && kk.known[0] === keys[0], `knownKeys of 1,001 keys: ${kk.statements} statements, and it knows exactly the held one`);
  // LIMIT-SYNC-CRON-1: a run has a wall-clock deadline.  Past it no call starts; and a page whose
  // account call outlasts it is left whole (nothing of it deleted, its cursor unmoved) for the next run
  const inv = async (q = "") => JSON.parse(await (await fetchAt(SITE, "/__test/inventory" + q, {})).text());
  const r0 = await inv("?deadline_ms=0");
  ok(r0.stopped === true && r0.pages === 0 && r0.calls === 0 && r0.pruned === 0, "past the deadline no call starts, not even the prune's: " + JSON.stringify(r0));
  const cursor = async () => (await db.prepare("SELECT v FROM meta WHERE k = 'sync_inventory_cursor'").first())?.v ?? "";
  // every call counted (LIMIT-SYNC-CRON-1), on a page of 3 old objects under an account nobody has (a
  // test-only list prefix, the cursor reset around it): the prune's 2 statements (nothing left to
  // prune), then the cursor read, the list, the lookup, no account call, the delete, the cursor write
  await inv(); // (whatever receipts are due go first)
  const lone = "s/" + "f".repeat(32) + "/";
  for (let i = 0; i < 3; i++) await bucket.put(lone + i.toString(16).padStart(36, "0"), "x");
  await new Promise((r) => setTimeout(r, 1200));
  const savedCursor = await cursor();
  await db.prepare("DELETE FROM meta WHERE k = 'sync_inventory_cursor'").run();
  const rx = await inv("?prefix=" + lone);
  await db.prepare("INSERT INTO meta (k, v) VALUES ('sync_inventory_cursor', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(savedCursor).run();
  ok(rx.pruned === 0 && rx.pages === 1 && rx.deleted === 3 && rx.calls === 2 + 5 && !rx.stopped, "a page's calls are counted exactly, its cursor write too (2 + 5): " + JSON.stringify(rx));
  const strayA = `s/${hashOf(A).slice(0, 32)}/${"e".repeat(36)}`;
  await bucket.put(strayA, "stray, under a slow account");
  await new Promise((r) => setTimeout(r, 1200));
  const acctA = acctNs.get(acctNs.idFromName("acct:" + hashOf(A)));
  await acctA.testSlowKnown({ ms: 4000 });
  let slow = null;
  for (let i = 0; i < 40 && !slow; i++) {
    const c0 = await cursor();
    const t0 = Date.now();
    const r = await inv("?deadline_ms=600");
    if (r.stopped) slow = { r, ms: Date.now() - t0, moved: (await cursor()) !== c0 };
  }
  ok(slow !== null && slow.ms < 3000 && !slow.moved && (await bucket.head(strayA)) !== null, "a slow account object (4 s) ends the run at its deadline (0.6 s), not when the object answers: its page's cursor unmoved, nothing of it deleted: " + JSON.stringify(slow));
  await acctA.testSlowKnown({ ms: 0 });
  for (let i = 0; i < 40 && (await bucket.head(strayA)) !== null; i++) await inv();
  ok((await bucket.head(strayA)) === null && (await bucket.list({ prefix: `s/${hashOf(A).slice(0, 32)}/` })).objects.length === 1, "and once it answers again, a later run finishes the page: the stray is deleted, the held object kept");
  // CORR-00F-1: H's registration in D1 fails; no write is taken; the inventory never deletes a held file
  const sh = await signIn(H);
  const en = await post(sh, "/api/sync/v1/enable", {});
  ok(en.status === 503, "turning sync on fails if its D1 registration does");
  const hp = await put(sh, Buffer.from("H's file"));
  ok(hp.status === 403 && (await acctNs.get(acctNs.idFromName("acct:" + hashOf(H))).lifecycle())?.state === "registering", "and the account then takes no write: its object is registering, never confirmed (" + hp.status + ")");
  ok((await db.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(H)).first()) === null && (await bucket.list({ prefix: `s/${hashOf(H).slice(0, 32)}/` })).objects.length === 0, "nothing of H's is in D1 or R2");
  // ---- the lifecycle (CORR-02C-1): the account object decides every enable and purge, one transaction
  // each; D1 is written after, only as its answer says, and its row only moves forward
  const acctE = acctNs.get(acctNs.idFromName("acct:" + hashOf(E)));
  const seE = await signIn(E);
  const rowOf = async (id) => db.prepare("SELECT state, generation, request_id FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first();
  const resume = (id, generation) => fetchAt(SITE, `/__test/register?account=${id}&generation=${generation}`, { method: "POST" });
  // a confirm of a generation the account object never made, or for another account, changes nothing (H: registering at 1)
  const acctH = acctNs.get(acctNs.idFromName("acct:" + hashOf(H)));
  const ahead2 = await acctH.confirm({ account: H, generation: 2 });
  const other = await acctH.confirm({ account: A, generation: 1 });
  ok(ahead2?.error?.code === "conflict" && other?.error?.code === "conflict" && (await acctH.lifecycle())?.state === "registering" && (await put(sh, Buffer.from("H's file, after"))).status === 403, "a confirm naming a generation not made, or another account, is refused; H stays registering");
  // CORR-A9B-1: a registration of E's generation 1, held past E's purge, can't make storage under it
  const regE = await rowOf(E);
  ok(regE?.state === "purged" && regE.generation === 1, "(E is purged; its row keeps the generation it had)");
  const staleE = await acctE.confirm({ account: E, generation: 1 });
  ok(staleE?.error?.code === "forbidden" && staleE.error.detail?.retired === 1 && (await put(seE, Buffer.from("E after a stale confirm"))).status === 403, "a late confirm of the purged generation is refused, as retired, and no write is taken (CORR-A9B-1)");
  const en2 = await post(seE, "/api/sync/v1/enable", {});
  const b2 = await en2.json();
  ok(en2.status === 200 && b2.state === "active" && b2.generation === 2, "turning sync on again: the account object makes the next generation, 2");
  const regE2 = await rowOf(E);
  ok(regE2?.state === "active" && regE2.generation === 2 && (await put(seE, Buffer.from("E after turning sync on"))).status === 201, "D1 records it, and the account takes writes under it");
  // CORR-DE7-1: two cycles. Generation 2 is purged, 3 is turned on and purged: a late confirm of 1, 2 or 3 is refused
  const purgeE = async () => {
    ok((await del(seE, E)).status === 202, "(E: Delete my synced data)");
    ok(await until(async () => (await rowOf(E))?.state === "purged" && (await acctE.lifecycle())?.record_pending === false), "(the purge finishes, and D1 records it)");
  };
  await purgeE();
  ok((await (await post(seE, "/api/sync/v1/enable", {})).json()).generation === 3, "(generation 3)");
  await purgeE();
  const stale = [];
  for (const g of [1, 2, 3]) stale.push((await acctE.confirm({ account: E, generation: g }))?.error?.detail?.retired ?? "admitted");
  ok(stale.join() === "3,3,3" && (await put(seE, Buffer.from("E after stale confirms"))).status === 403, "after two cycles, a late confirm of every retired generation is refused, and no write is taken (CORR-DE7-1): " + stale.join());
  const lc3 = await acctE.lifecycle();
  ok(lc3?.state === null && lc3.retired === 3, "(the account object is a tombstone: retired 3)");
  const en4 = await (await post(seE, "/api/sync/v1/enable", {})).json();
  ok(en4.generation === 4 && (await put(seE, Buffer.from("E, generation 4"))).status === 201, "and turning sync on again (generation 4) takes writes");
  // a registration of generation 3, held past all that, resumes: D1's row is at 4, and stays there
  const r3 = await resume(E, 3);
  const reg4a = await rowOf(E);
  ok(r3.status === 409 && reg4a?.state === "active" && reg4a.generation === 4, "a held registration of an older generation can't take D1's row back (" + r3.status + ")");
  // CORR-3ED-1: a purge of generation 3, held while 3 was purged and 4 turned on, arrives last; and one of 5, which no device was given
  const latePurge = await acctE.purge({ request_id: crypto.randomUUID(), kind: "self", generation: 3 });
  const ahead = await acctE.purge({ request_id: crypto.randomUUID(), kind: "self", generation: 5 });
  const noGen = await post(seE, "/api/sync/v1/delete", { confirm: "delete" });
  await new Promise((r) => setTimeout(r, 500));
  const reg4 = await rowOf(E);
  ok(latePurge.state === "stale" && ahead.state === "stale" && noGen.status === 400 && reg4?.state === "active" && reg4.generation === 4, "a purge of another generation, older or newer, is stale, and one naming none is refused: the live one is untouched (CORR-3ED-1)");
  ok((await put(seE, Buffer.from("E, generation 4, after the late purge"))).status === 201 && (await acctE.inspect({}))?.used > 0, "and generation 4's storage and writes are untouched");
  // CORR-02C-1, a reviewer's trace: while generation 4 is being deleted, no newer generation can be made, so
  // none can be left behind its deletion; a purge naming a newer one is stale
  await acctE.holdPurge({ on: true });
  ok((await del(seE, E)).status === 202, "(E: Delete my synced data, generation 4, held)");
  const during = await post(seE, "/api/sync/v1/enable", {});
  const duringB = await during.json();
  const aheadDuring = await acctE.purge({ request_id: crypto.randomUUID(), kind: "self", generation: 5 });
  const lcDuring = await acctE.lifecycle();
  const regDuring = await rowOf(E);
  ok(during.status === 409 && duringB.error === "deleting" && aheadDuring.state === "stale" && lcDuring?.state === "deleting" && lcDuring.generation === 4 && regDuring?.state === "deleting" && regDuring.generation === 4,
    "an enable while generation 4 is being deleted is refused by the account object, and makes no generation, in it or in D1 (CORR-02C-1)");
  await acctE.holdPurge({ on: false });
  ok(await until(async () => (await rowOf(E))?.state === "purged" && (await acctE.lifecycle())?.retired === 4), "(the deletion of 4 finishes)");
  const en5 = await (await post(seE, "/api/sync/v1/enable", {})).json();
  ok(en5.generation === 5 && (await rowOf(E))?.generation === 5 && (await put(seE, Buffer.from("E, generation 5"))).status === 201, "afterwards, the next generation is 5, and takes writes");
  // a purge's D1 record that can't be written yet is written later, from the tombstone; a registration
  // meanwhile, of the next generation, is never touched by it
  await acctE.setFailRecord({ on: true });
  ok((await del(seE, E)).status === 202, "(E: Delete my synced data, generation 5, with D1's record failing)");
  ok(await until(async () => (await acctE.lifecycle())?.state === null), "(the deletion of 5 is done: a tombstone)");
  const lcPending = await acctE.lifecycle();
  ok(lcPending?.retired === 5 && lcPending.record_pending === true && lcPending.alarm !== null && (await rowOf(E))?.state === "deleting", "the tombstone keeps the D1 record still to write, with its alarm armed; D1 still says deleting");
  const en6 = await (await post(seE, "/api/sync/v1/enable", {})).json();
  ok(en6.generation === 6 && (await rowOf(E))?.state === "active" && (await rowOf(E))?.generation === 6, "turning sync on meanwhile: generation 6, recorded in D1 over 5's row");
  await acctE.setFailRecord({ on: false });
  ok(await until(async () => (await acctE.lifecycle())?.record_pending === false), "(5's record is written, from the alarm)");
  const reg6 = await rowOf(E);
  ok(reg6?.state === "active" && reg6.generation === 6 && (await put(seE, Buffer.from("E, generation 6"))).status === 201, "and it was for 5's row only: generation 6 is untouched and takes writes");
  await acctE.setFailRecord({ on: true });
  ok((await del(seE, E)).status === 202, "(E: Delete my synced data, generation 6, with D1's record failing)");
  ok(await until(async () => (await acctE.lifecycle())?.state === null), "(a tombstone)");
  await new Promise((r) => setTimeout(r, 900)); // (several retries, every one failing)
  const lcRetry = await acctE.lifecycle();
  ok(lcRetry?.record_pending === true && lcRetry.alarm !== null, "while D1 keeps failing, the tombstone keeps its alarm armed for the record");
  await acctE.setFailRecord({ on: false });
  ok(await until(async () => (await rowOf(E))?.state === "purged" && (await acctE.lifecycle())?.record_pending === false), "with nothing else happening, the tombstone writes the record later: D1 says purged");
  // two purges while D1's record fails: generation 7's, then 8's, registered in the account object but
  // never in D1; 8's record replaces 7's, and covers its row (LIMIT-B92-1)
  // (and two enables at once, for 7: one generation, both on)
  const both = await Promise.all([post(seE, "/api/sync/v1/enable", {}), post(seE, "/api/sync/v1/enable", {})]);
  const bothB = await Promise.all(both.map((r) => r.json()));
  ok(both.every((r) => r.status === 200) && bothB.every((b) => b.state === "active" && b.generation === 7) && (await rowOf(E))?.generation === 7 && (await put(seE, Buffer.from("E, generation 7"))).status === 201, "two enables at once get the same generation, 7, and both answer active: " + JSON.stringify(bothB));
  await acctE.setFailRecord({ on: true });
  ok((await del(seE, E)).status === 202 && (await until(async () => (await acctE.lifecycle())?.state === null)), "(7 is deleted, its record failing: D1 still says deleting)");
  const e8 = await acctE.enable({ account: E, hash: hashOf(E) });
  ok(e8?.ok?.generation === 8 && e8.ok.state === "registering", "(the account object makes 8, registering; it never reaches D1)");
  ok((await acctE.purge({ request_id: crypto.randomUUID(), kind: "self", generation: 8 })).state === "deleting" && (await until(async () => (await acctE.lifecycle())?.retired === 8)), "(8 is deleted too)");
  ok((await rowOf(E))?.state === "deleting" && (await rowOf(E))?.generation === 7 && (await acctE.lifecycle())?.record_pending === true, "(D1: 7, deleting; both records wait)");
  await acctE.setFailRecord({ on: false });
  ok(await until(async () => (await acctE.lifecycle())?.record_pending === false), "(the records are written)");
  ok((await rowOf(E))?.state === "purged" && (await rowOf(E))?.generation === 7, "8's record covers 7's, coalesced: D1's row of 7 is purged");
  // LIMIT-B92-1: many cycles while D1's records fail: the tombstone keeps one record, of constant size
  await acctE.setFailRecord({ on: true });
  for (let g = 9; g <= 14; g++) {
    ok((await (await post(seE, "/api/sync/v1/enable", {})).json()).generation === g && (await del(seE, E)).status === 202 && (await until(async () => (await acctE.lifecycle())?.state === null && (await acctE.lifecycle())?.retired === g)), `(cycle: generation ${g} on and deleted, D1's record failing)`);
  }
  const lcMany = await acctE.lifecycle();
  ok(lcMany?.meta_rows === 2 && lcMany.record_pending === true && (await rowOf(E))?.generation === 14 && (await rowOf(E))?.state === "deleting", "after 6 cycles with D1 failing, the tombstone holds 2 rows (retired, one record): " + lcMany?.meta_rows);
  // LIMIT-B92-2: each failure waits a capped exponential backoff with jitter; one D1 call per attempt
  const w0 = lcMany.record_waits.length, c0 = lcMany.record_calls, t0 = lcMany.record_tries;
  await new Promise((r) => setTimeout(r, 2500));
  const lcB = await acctE.lifecycle();
  const waits = lcB.record_waits.slice(w0);
  const bk = (t) => Math.min(4000, 200 * 2 ** t);
  ok(waits.length >= 2 && waits.every((w, i) => w >= bk(t0 + i + 1) / 2 - 1 && w <= bk(t0 + i + 1)) && lcB.record_calls - c0 === waits.length, "retries back off exponentially, with jitter, one D1 call each: " + JSON.stringify({ t0, waits }));
  await acctE.setRecordTries({ tries: 30 });
  const w1 = lcB.record_waits.length + (waits.length ? 0 : 0);
  ok(await until(async () => (await acctE.lifecycle()).record_waits.length > (await acctE.lifecycle()).record_waits.length - 1 && (await acctE.lifecycle()).record_tries > 30, 8000), "(an attempt after 30 failures)");
  const capW = (await acctE.lifecycle()).record_waits.at(-1);
  ok(capW >= 2000 - 1 && capW <= 4000 && w1 >= 0, "and the backoff is capped (test cap 4 s): " + capW);
  const lcCap = await acctE.lifecycle();
  ok(lcCap.alarm !== null && lcCap.alarm >= lcCap.record_retry_at - 5, "the alarm is armed for the record's own retry time, not sooner: " + JSON.stringify([lcCap.alarm - Date.now(), lcCap.record_retry_at - Date.now()]));
  await acctE.wakeNow();
  await new Promise((r) => setTimeout(r, 400));
  const lcEarly = await acctE.lifecycle();
  ok(lcEarly.record_calls === lcCap.record_calls && lcEarly.alarm >= lcEarly.record_retry_at - 5, "an alarm before the record is due makes no D1 call, and arms again for it");
  await acctE.setFailRecord({ on: false });
  ok(await until(async () => (await acctE.lifecycle())?.record_pending === false, 10000), "D1 recovers: the record is written at its next attempt");
  ok((await rowOf(E))?.state === "purged" && (await rowOf(E))?.generation === 14 && (await acctE.lifecycle())?.meta_rows === 1, "D1's row of 14 is purged; the tombstone holds only retired");
  // a purge of an account with no storage ("Delete my synced data" of its last generation, again): every generation the
  // object retired is purged in D1, and nothing more (a stray row left active, as a lost write would leave it)
  await db.prepare("UPDATE sync_accounts SET state = 'active' WHERE account_hash = ?1").bind(hashOf(E)).run();
  const dE = await post(seE, "/api/sync/v1/delete", { confirm: "delete", generation: 14 });
  const dEB = await dE.json();
  ok(dE.status === 202 && dEB.state === "none" && dEB.retired === 14, "(E: Delete my synced data again, though it holds nothing: none, retired 14)");
  const regE6 = await rowOf(E);
  ok(regE6?.state === "purged" && regE6.generation === 14 && regE6.request_id === dEB.request_id, "the account object answers none, retired 14: D1's row of 14 is purged, under that request's id");

  // CORR-A62-1: I's first enable is answered (generation 1, registering) and held before D1; a delete; the held registration arrives last
  const si = await signIn(I);
  const acctI = acctNs.get(acctNs.idFromName("acct:" + hashOf(I)));
  const held = await (await post(si, "/api/sync/v1/enable", {})).json();
  const lcI = await acctI.lifecycle();
  ok(held.held === 1 && lcI?.state === "registering" && lcI.generation === 1 && (await rowOf(I)) === null, "(I's first enable: generation 1, registering, not yet in D1, held)");
  ok((await put(si, Buffer.from("I's early file"))).status === 403 && (await socket(si)).status === 403, "a registering account takes no write and no socket");
  const dI = await post(si, "/api/sync/v1/delete", { confirm: "delete", generation: held.held });
  ok(dI.status === 202 && (await dI.json()).state === "deleting", "(I: Delete my synced data, generation 1, while registering)");
  ok(await until(async () => (await acctI.lifecycle())?.state === null && (await acctI.lifecycle())?.retired === 1), "(the deletion finishes: a tombstone, retired 1)");
  const lateI = await resume(I, 1);
  const lateIB = await lateI.json();
  const regI = await rowOf(I);
  ok(lateI.status === 403 && lateIB.retired === 1 && regI?.state === "purged" && regI.generation === 1 && (await put(si, Buffer.from("I's file"))).status === 403,
    "the held registration, arriving after, is refused as retired, and the row it made is marked purged; no write is taken (CORR-A62-1)");
  const enI = await (await post(si, "/api/sync/v1/enable", {})).json();
  ok(enI.generation === 2 && enI.state === "active" && (await rowOf(I))?.generation === 2 && (await put(si, Buffer.from("I's file, generation 2"))).status === 201, "a fresh enable makes generation 2, which takes writes");
  // K: a registration held while the account's synced data is deleted ("Delete my synced data" of the generation it
  // registers), and resumed during the deletion, then again after it
  const sk = await signIn(K);
  const acctK = acctNs.get(acctNs.idFromName("acct:" + hashOf(K)));
  ok((await (await post(sk, "/api/sync/v1/enable", {})).json()).held === 1, "(K's first enable: generation 1, held before D1)");
  await acctK.holdPurge({ on: true });
  ok((await post(sk, "/api/sync/v1/delete", { confirm: "delete", generation: 1 })).status === 202 && (await acctK.lifecycle())?.state === "deleting", "(K: Delete my synced data while it registers: the account object, not D1, has it)");
  const midK = await resume(K, 1);
  const midKB = await midK.json();
  const regMidK = await rowOf(K);
  ok(midK.status === 409 && midKB.error === "deleting" && regMidK?.generation === 1, "the held registration, resumed during the purge, is refused (deleting): its row exists, and nothing is taken");
  await acctK.holdPurge({ on: false });
  ok(await until(async () => (await rowOf(K))?.state === "purged"), "the purge's record, from the tombstone, marks that row purged");
  const lastK = await resume(K, 1);
  const regLastK = await rowOf(K);
  ok(lastK.status === 409 && regLastK?.state === "purged" && regLastK.generation === 1 && [401, 403].includes((await put(sk, Buffer.from("K's file"))).status), "the same registration once more, after: D1 stays purged, nothing is taken");
  // the guards on late D1 writes, staged with D1 answers held at the Worker (a reviewer's staging of item 11)
  const gateSet = (name, on) => fetchAt(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`, { method: "POST" });
  const sl = await signIn(L);
  const acctL = acctNs.get(acctNs.idFromName("acct:" + hashOf(L)));
  ok((await (await post(sl, "/api/sync/v1/enable", {})).json()).generation === 1, "(L: generation 1)");
  await gateSet("record-deleting", true);
  const dL1 = post(sl, "/api/sync/v1/delete", { confirm: "delete", generation: 1 });
  ok(await until(async () => (await acctL.lifecycle())?.state === null && (await rowOf(L))?.state === "purged"), "(the purge of 1 finishes and its record marks the row purged, while the deletion's own D1 write waits)");
  await gateSet("record-deleting", false);
  ok((await dL1).status === 202 && (await rowOf(L))?.state === "purged", "the deletion's late `deleting` write doesn't take a purged row back");
  await gateSet("record-none", true);
  const dL2 = post(sl, "/api/sync/v1/delete", { confirm: "delete", generation: 1 });
  await new Promise((r) => setTimeout(r, 200));
  const enL2 = await (await post(sl, "/api/sync/v1/enable", {})).json();
  await gateSet("record-none", false);
  const rL2 = await rowOf(L);
  ok(enL2.generation === 2 && (await dL2).status === 202 && rL2?.state === "active" && rL2.generation === 2 && (await put(sl, Buffer.from("L, generation 2"))).status === 201, "a late `none` write (retired 1) leaves generation 2, registered meanwhile, alone " + JSON.stringify([enL2, rL2]));
  await gateSet("record-deleting", true);
  await acctL.setFailRecord({ on: true });
  const dL3 = post(sl, "/api/sync/v1/delete", { confirm: "delete", generation: 2 });
  ok(await until(async () => (await acctL.lifecycle())?.retired === 2 && (await acctL.lifecycle())?.state === null) && (await rowOf(L))?.state === "active", "(2 is deleted; its D1 writes wait or fail, so its row still says active)");
  await gateSet("register-cleanup", true);
  const late2 = resume(L, 2);
  await new Promise((r) => setTimeout(r, 300));
  const enL3 = await (await post(sl, "/api/sync/v1/enable", {})).json();
  await gateSet("register-cleanup", false);
  const late2r = await late2;
  const rL3 = await rowOf(L);
  ok(enL3.generation === 3 && late2r.status === 403 && rL3?.state === "active" && rL3.generation === 3 && (await put(sl, Buffer.from("L, generation 3"))).status === 201, "a held registration of 2, refused as retired, marks only 2's row: generation 3, registered meanwhile, is untouched " + JSON.stringify([enL3, late2r.status, rL3]));
  await acctL.setFailRecord({ on: false });
  await gateSet("record-deleting", false);
  await dL3;
  ok(await until(async () => (await acctL.lifecycle())?.record_pending === false) && (await rowOf(L))?.state === "active" && (await rowOf(L))?.generation === 3, "and 2's late writes, when they land, leave 3 alone");
  // LIMIT-BF3-1: a pending record with no D1 bound waits its backoff, as a failure does; its alarm doesn't spin
  await acctL.setNoDb({ on: true });
  ok((await post(sl, "/api/sync/v1/delete", { confirm: "delete", generation: 3 })).status === 202 && (await until(async () => (await acctL.lifecycle())?.state === null && (await acctL.lifecycle())?.record_tries >= 1)), "(L: 3 is deleted with no D1 bound: its record waits)");
  const nd0 = await acctL.lifecycle();
  await acctL.wakeNow();
  await new Promise((r) => setTimeout(r, 1000));
  const nd1 = await acctL.lifecycle();
  ok(nd1.record_pending && nd1.record_calls - nd0.record_calls <= 3 && nd1.record_tries >= nd0.record_tries && nd1.record_calls - nd0.record_calls === nd1.record_tries - nd0.record_tries && nd1.alarm !== null && nd1.alarm >= nd1.record_retry_at - 5, "with no D1 bound, an alarm doesn't re-arm at once: at most a backed-off attempt or two in a second, the alarm at the record's retry: " + JSON.stringify([nd1.record_calls - nd0.record_calls, nd1.record_tries]));
  await acctL.setNoDb({ on: false });
  ok(await until(async () => (await acctL.lifecycle())?.record_pending === false && (await rowOf(L))?.state === "purged"), "once D1 is bound again, the record is written at its next attempt");
  // (CORR-BF3-1, CORR-1C2-1, CORR-E0D-1, LIMIT-233-1, CORR-5D0-1 and CORR-E9C-1 were CoCalc's signed purge: its request
  // ids, receipts and status route, removed.  Receipts already stored are still pruned by the daily job:)
  const nowS = () => Math.floor(Date.now() / 1000);
  // the prune drains a backlog beyond one run's capacity (test: 2 kinds x 3 pages x 50 = 300 a run)
  await new Promise((r) => setTimeout(r, 1100));
  await (await fetchAt(SITE, "/__test/inventory", {})).text(); // (whatever is due now goes first)
  for (let i = 0; i < 400; i++) await db.prepare("INSERT INTO sync_admin_requests (request_id, account_hash, state, created, finished) VALUES (?1, 'seed', 'purged', ?2, ?2)").bind(`seed-done-${i}`, nowS() - 100).run();
  for (let i = 0; i < 400; i++) await db.prepare("INSERT INTO sync_admin_requests (request_id, account_hash, state, created) VALUES (?1, 'seed', 'deleting', ?2)").bind(`seed-open-${i}`, nowS() - 100).run();
  const seedLeft = async () => (await db.prepare("SELECT COUNT(*) AS n FROM sync_admin_requests WHERE account_hash = 'seed'").first()).n;
  const runsP = [];
  for (let i = 0; i < 3; i++) {
    const r = JSON.parse(await (await fetchAt(SITE, "/__test/inventory", {})).text());
    runsP.push([r.pruned, await seedLeft()]);
  }
  ok(runsP.every(([n]) => n <= 300) && runsP[0][0] === 300 && runsP[2][1] === 0, "a backlog of 800 expired receipts drains in 3 runs, at most 300 each: " + JSON.stringify(runsP));
  // each prune uses its own index
  const plan = async (sql, ...b) => JSON.stringify((await db.prepare("EXPLAIN QUERY PLAN " + sql).bind(...b).all()).results.map((r) => r.detail));
  const pDone = await plan("SELECT request_id FROM sync_admin_requests WHERE state = 'purged' AND finished < ?1 LIMIT ?2", 1, 1);
  const pOpen = await plan("SELECT request_id FROM sync_admin_requests WHERE state = 'deleting' AND created < ?1 LIMIT ?2", 1, 1);
  ok(pDone.includes("sync_admin_requests_finished") && pOpen.includes("sync_admin_requests_open") && !/SCAN sync_admin_requests(?! USING)/.test(pDone + pOpen), "the query plans use their indexes, no table scan: " + [pDone, pOpen].join(" | "));
  // CORR-B92-1: an admin purge (kind admin: CoCalc's signed purge, removed; an account object already in that state, as
  // the RPC makes it here, keeps it) leaves the account deleted for good, storage or none: an enable or a request
  // already past its session check (a reviewer's probe) is refused when it arrives
  const sm = await signIn(M);
  const acctM = acctNs.get(acctNs.idFromName("acct:" + hashOf(M)));
  ok((await acctM.purge({ request_id: crypto.randomUUID(), kind: "admin" }))?.state === "none", "(an admin purge of M, which never synced)");
  const lcM = await acctM.lifecycle();
  const lateEnM = await acctM.enable({ account: M, hash: hashOf(M) });
  const lateResM = await acctM.reserve({ account: M, sha256: sha(Buffer.from("m")), ct_sha256: sha(Buffer.from("m")), size: 1 });
  ok(lcM?.deleted === true && lcM.state === null && lateEnM?.error?.code === "forbidden" && lateResM?.error?.code === "forbidden" && (await acctM.lifecycle())?.state === null && (await rowOf(M)) === null,
    "an enable and an upload that were past their session check, arriving after, are refused: no storage, no row");
  ok([401, 403].includes((await post(sm, "/api/sync/v1/enable", {})).status) && (await acctM.lifecycle())?.state === null, "and so is every later enable");
  const acctB = acctNs.get(acctNs.idFromName("acct:" + hashOf(B)));
  const lateEnB = await acctB.enable({ account: B, hash: hashOf(B) });
  const lateConfB = await acctB.confirm({ account: B, generation: 2 });
  ok((await acctB.lifecycle())?.deleted === true && lateEnB?.error?.code === "forbidden" && lateConfB?.error?.code === "forbidden" && (await acctB.lifecycle())?.state === null, "an account deleted by an admin purge with storage keeps the fence through its tombstone: a late enable or confirm is refused");
  // and a fresh object is left alone, whatever its account
  const fresh = `s/${hashOf(G).slice(0, 32)}/${"c".repeat(36)}`;
  await bucket.put(fresh, "fresh");
  await worker.scheduled({ cron: "17 3 * * *" });
  ok((await bucket.head(fresh)) !== null, "an object younger than the threshold is never touched (an upload may be finishing)");
}

// ---- the one storage budget for sharing and sync (§6.1)
{
  const L = 10_000;
  const sharePut = (session, bytes) => fetchAt(SITE, `/api/share/blob/${sha(bytes)}`, { method: "PUT", headers: { cookie: session, origin: SITE, "content-type": "application/octet-stream" }, body: bytes });
  const claimOf = async (id) => (await db.prepare("SELECT claim_bytes FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first())?.claim_bytes;
  const sharingOf = async (id) => (await db.prepare("SELECT (SELECT COALESCE(SUM(size), 0) FROM holdings WHERE account_id = ?1) + (SELECT COALESCE(SUM(manifest_bytes), 0) FROM versions WHERE owner = ?1) + (SELECT COALESCE(SUM(bytes), 0) FROM reservations WHERE account_id = ?1 AND expires > ?2) AS n").bind(id, Math.floor(Date.now() / 1000)).first()).n;
  // T1: one sharing upload and one sync upload, each fitting alone, not both, at once
  const st1 = await signIn(T1);
  ok((await post(st1, "/api/sync/v1/enable", {})).status === 200, "(T1: sync on, storage_bytes 10,000 for both)");
  const [sh1, sy1] = await Promise.all([sharePut(st1, Buffer.alloc(6000, 11)), put(st1, Buffer.alloc(6000, 12))]);
  const won = [sh1.status === 200 || sh1.status === 201, sy1.status === 201];
  const tot1 = (await sharingOf(T1)) + (await claimOf(T1));
  ok(won.filter(Boolean).length === 1 && tot1 <= L && [413, 507].includes(won[0] ? sy1.status : sh1.status),
    "a sharing upload and a sync upload at the edge, at once: exactly one goes, the other is refused, and sharing + claim stays within storage_bytes: " + JSON.stringify({ sharing: sh1.status, sync: sy1.status, tot1 }));
  // T3: sync's claim holds slack it doesn't use; sharing at the edge asks it back, once, and goes
  const st3 = await signIn(T3);
  const acctT3 = acctNs.get(acctNs.idFromName("acct:" + hashOf(T3)));
  ok((await post(st3, "/api/sync/v1/enable", {})).status === 200, "(T3: sync on)");
  // (the alarm's own give-back held: the slack is the share upload's to ask back, below; 2b-6 makes the test wait for an
  // alarm, the outbox's delete, before it can)
  await acctT3.testHoldSlack({ on: true });
  const r3 = await acctT3.reserve({ account: T3, sha256: sha(Buffer.from("t3 slack")), ct_sha256: sha(Buffer.from("t3 slack")), size: 8000 });
  await acctT3.abandon({ id: r3.ok.id });
  // (2b-6: the abandoned object's bytes count in the outbox until R2 has deleted it, then leave)
  const ob3 = await acctT3.budget();
  ok(ob3.outbox === 8000 && ob3.files === 0, "2b-6: an abandoned upload's 8,000 bytes move from files into the outbox, still counted: " + JSON.stringify({ outbox: ob3.outbox, files: ob3.files }));
  ok(await until(async () => (await acctT3.budget()).outbox === 0), "2b-6: …and leave once R2 has deleted the object");
  const b3 = await acctT3.budget();
  ok(r3?.ok?.id && b3.claim >= 8000 && b3.files === 0 && (await claimOf(T3)) === b3.claim, "(T3: an upload reserved and abandoned leaves the claim holding " + b3.claim + " it doesn't use)");
  // (3,000: still more than the claim's slack leaves room for, and room for a document's fixed charge after it)
  const sh3 = await sharePut(st3, Buffer.alloc(3000, 31));
  ok([200, 201].includes(sh3.status) && (await claimOf(T3)) === 0 && (await acctT3.budget()).claim === 0, "sharing at the edge: sync gives back its unused claim, and the upload goes (" + sh3.status + ")");
  await acctT3.testHoldSlack({ on: false });
  // (fail closed: the give-back can't reach D1, so the refusal stands)
  const r3b = await acctT3.reserve({ account: T3, sha256: sha(Buffer.from("t3 slack 2")), ct_sha256: sha(Buffer.from("t3 slack 2")), size: 4900 });
  await acctT3.abandon({ id: r3b.ok.id });
  ok(await until(async () => (await acctT3.budget()).outbox === 0), "2b-6: (the second abandoned object deleted, its bytes gone from the outbox)");
  // (the alarm's give-back no longer held: the raise left more than 2 chunks of slack, which it gives back 300 ms later,
  // settled first, so no alarm is pending to write the give-back below for it; the chunk in tests is account.ts's
  // chunk(): L / 64, 64 at least. 6,900 then needs that give-back: 3,000 shared + 6,900 fits L, the claim's 2 chunks
  // on top don't)
  await acctT3.testHoldSlack({ on: false });
  const C3 = Math.max(64, Math.floor(L / 64));
  ok(await until(async () => { const b = await acctT3.budget(); return !b.dirty && b.claim <= 2 * C3 && (await claimOf(T3)) === b.claim; }), "(T3: the alarm has given back the slack beyond 2 chunks, in D1 too)");
  const held3 = await claimOf(T3);
  ok((await sharingOf(T3)) + 6900 <= L && (await sharingOf(T3)) + 6900 + held3 > L, "(T3: 6,900 more fits only if sync gives back its claim)");
  await acctT3.setFailClaim({ on: true });
  const sh3b = await sharePut(st3, Buffer.alloc(6900, 32));
  const after3 = await claimOf(T3);
  ok(sh3b.status === 413 && after3 === held3, "if sync's give-back can't reach D1, sharing's refusal stands: never fail open (" + sh3b.status + ", D1's claim " + held3 + " before, " + after3 + " after)");
  await acctT3.setFailClaim({ on: false });
  ok(await until(async () => (await acctT3.budget()).dirty === false && (await claimOf(T3)) === (await acctT3.budget()).claim), "(the alarm writes the give-back D1 missed)");
  ok((await claimOf(T3)) + (await sharingOf(T3)) <= L, "and sharing + claim is within storage_bytes throughout");
  // T7: a lost answer's hold stays until its attempt can't commit, then the document's total replaces it
  const st7 = await signIn(T7);
  const acctT7 = acctNs.get(acctNs.idFromName("acct:" + hashOf(T7)));
  ok((await post(st7, "/api/sync/v1/enable", {})).status === 200, "(T7: sync on, storage_bytes 1 MiB)");
  const s3 = await socket(st7);
  await hello(s3, dev1);
  const s3b = await socket(st7);
  await hello(s3b, dev2);
  const mT3 = batch(LOSE, 1, [[1, pid(1, "clientT3LO"), [], "x".repeat(300)]], { kind: "board" });
  const toldT3 = s3b.next((m) => m.t === "changed" && m.doc === LOSE);
  const lostT3 = await s3.ask(mT3);
  const bh = await acctT7.budget();
  ok(lostT3?.code === "busy" && bh.holds === 1 && bh.held === holdOf(mT3) && bh.documents === META + clientsC("clientT3LO", "session:" + dev1, pid(1, "clientT3LO")), "a batch whose answer is lost keeps its whole charge held against the budget (" + holdOf(mT3) + " B, beside the new document's 4 KiB): " + JSON.stringify(bh));
  ok(await until(async () => { const b = await acctT7.budget(); return b.holds === 0 && b.held === 0 && b.documents === META + chargeOf(mT3, 1); }), "once its attempt can no longer commit, the alarm asks the document: its total (meta + the batch's charge) replaces the hold");
  ok((await toldT3)?.head?.seq === 1, "…and tells the account's other sockets `changed`, though its device never sent it again");
  s3b.ws.close();
  s3.ws.close();
  // T3: the purge gives the claim back
  ok((await del(st3, T3)).status === 202 && (await until(async () => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(T3)).first())?.state === "purged")), "(T3: Delete my synced data)");
  ok((await claimOf(T3)) === 0, "the purge sets the claim to 0, so the space is sharing's again");
  // T2: documents may take the claim past storage_bytes into the ceiling (max(L2 / 10, 256 in tests) = 10,000), no further
  const L2 = 100_000;
  const st2 = await signIn(T2);
  const acctT2 = acctNs.get(acctNs.idFromName("acct:" + hashOf(T2)));
  ok((await post(st2, "/api/sync/v1/enable", {})).status === 200, "(T2: sync on)");
  const s2 = await socket(st2);
  await hello(s2, dev1);
  const docT2 = "7272cafe7272";
  const codes = [];
  // (the expectation, from r9 §5.7's charges: a batch goes while documents + its hold fit in storage_bytes + the ceiling)
  const want = [];
  let t2Documents = META;
  let okT2 = 0;
  for (let i = 1; i <= 16; i++) {
    const m = batch(docT2, 1, [[i, pid(i, "clientT2CE"), i > 1 ? [pid(i - 1, "clientT2CE")] : [], "d".repeat(4000)]], i === 1 ? { kind: "board" } : {});
    const fits = want.every((w) => w === "ok") && t2Documents + holdOf(m) <= L2 + 10_000;
    want.push(fits ? "ok" : "storage_full");
    if (fits) (t2Documents += chargeOf(m, i === 1 ? 1 : 0), okT2++);
    const a = await s2.ask(m);
    codes.push(a?.batch?.new === 1 ? "ok" : a?.code);
  }
  const b2 = await acctT2.budget();
  const c2 = await claimOf(T2);
  ok(JSON.stringify(codes) === JSON.stringify(want) && okT2 >= 2 && want.includes("storage_full") && b2.documents === t2Documents && t2Documents > L2 && c2 > L2 && c2 <= L2 + 10_000,
    "document batches go past storage_bytes into the ceiling (" + t2Documents + " of 100,000 + 10,000, with every row charged), and the one past the ceiling is refused, storage_full: " + JSON.stringify({ codes, want, documents: b2.documents, claim: c2 }));
  const shIn = await sharePut(st2, Buffer.from("1"));
  const syIn = await put(st2, Buffer.from("1"));
  ok(shIn.status === 413 && syIn.status === 507, "with sync in the ceiling, sharing refuses even one byte (its check is already over, never wrapped), and so do sync's files: " + JSON.stringify([shIn.status, syIn.status]));
  // T2: a downgrade below what is held refuses growth and deletes nothing
  // (as a plan source would: its plan says 5,000, asked again at once)
  ok((await replan(T2, sync(5000, 1 << 20)))?.storage_bytes === 5000, "(T2 downgraded to 5,000)");
  const after = await s2.ask(batch(docT2, 1, [[okT2 + 1, pid(okT2 + 1, "clientT2CE"), [pid(okT2, "clientT2CE")], "e"]]));
  const pulled = await s2.ask({ t: "pull", doc: docT2, epoch: 1, after: 0 });
  ok(after?.code === "storage_full" && (await acctT2.budget()).documents === t2Documents && (pulled?.items?.length ?? 0) === okT2, "after the downgrade, a new batch is refused and nothing is deleted: the document still reads in full");
  s2.ws.close();
  // T8, T9: K, the snapshots kept, is what the limits say, clamped to [2, 8]; the fence rows too (2b r4 §5)
  for (const [T, K] of [[T8, 5], [T9, 8]]) {
    const st = await signIn(T);
    const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(T)));
    ok((await post(st, "/api/sync/v1/enable", {})).status === 200, `(K ${K}: sync on)`);
    const tc = await acct.testCaps();
    ok(tc?.caps.snapshots_kept === K && tc?.caps.fence_rows === 8, `the limits' K (${K}, clamped to [2, 8]) and fence rows are what the account resolves: ` + JSON.stringify(tc));
  }
  // T4: D1 writes per growth: one raise per chunk (storage_bytes / 64), not one per edit
  const st4 = await signIn(T4);
  const acctT4 = acctNs.get(acctNs.idFromName("acct:" + hashOf(T4)));
  ok((await post(st4, "/api/sync/v1/enable", {})).status === 200, "(T4: sync on, storage_bytes 1 MiB, chunk 16,384)");
  const s4 = await socket(st4);
  await hello(s4, dev1);
  const docT4 = "7474cafe7474";
  let t4Documents = META_DEFAULT;
  for (let i = 1; i <= 20; i++) {
    const m = batch(docT4, 1, [[i, pid(i, "clientT4WR"), i > 1 ? [pid(i - 1, "clientT4WR")] : [], "w".repeat(1000)]], i === 1 ? { kind: "board" } : {});
    if ((await s4.ask(m))?.batch?.new === 1) t4Documents += chargeOf(m, i === 1 ? 1 : 0);
  }
  const b4 = await acctT4.budget();
  ok(b4.documents === t4Documents && t4Documents > META_DEFAULT + 20_000 && b4.calls <= Math.ceil(t4Documents / 16_384) + 1 && b4.calls < 20, "20 batches of 1,000 bytes (" + t4Documents + " charged): " + b4.calls + " D1 claim writes, at most one a chunk, not one an edit");
  s4.ws.close();
  // LIMIT-97A-1: production's chunk (4 MiB, so L itself), with less than a chunk left below the cap: the
  // tail is taken in one write, and a full budget is refused without a D1 call an edit
  const st5 = await signIn(T5);
  const acctT5 = acctNs.get(acctNs.idFromName("acct:" + hashOf(T5)));
  ok((await post(st5, "/api/sync/v1/enable", {})).status === 200, "(T5: sync on, storage_bytes 1 MiB)");
  await acctT5.setChunk({ bytes: 4 << 20 });
  ok([200, 201].includes((await sharePut(st5, Buffer.alloc(40_000, 51))).status), "(sharing holds 40,000 first: less than a chunk is left)");
  const s5 = await socket(st5);
  await hello(s5, dev1);
  const docT5 = "7575cafe7575";
  const c5 = [], win5 = fullWindow();
  for (let i = 1; i <= 14; i++) {
    let a;
    await win5.see(async () => { a = await s5.ask(batch(docT5, 1, [[i, pid(i, "clientT5TL"), i > 1 ? [pid(i - 1, "clientT5TL")] : [], "t".repeat(100_000)]], i === 1 ? { kind: "board" } : {})); return [a?.code, a?.detail?.retry_after]; });
    c5.push(a?.batch?.new === 1 ? "ok" : a?.code);
    if (a?.batch?.new !== 1) break;
  }
  const calls5 = (await acctT5.budget()).calls;
  const more = [];
  const writes5 = (await acctT5.budget()).writes;
  // (each as large as the one refused: none fits.  Until three were refused without asking D1, however slow the machine)
  const asked5 = win5.asked;
  for (let i = 0; i < 30 && (i < 6 || win5.kept < 3); i++) {
    await win5.see(async () => {
      const r = await s5.ask(batch(docT5, 1, [[1, pid(100 + i, `clientT5M${i.toString(36)}`), [], "v".repeat(100_000)]]));
      more.push(r?.code ?? "ok");
      return [r?.code, r?.detail?.retry_after];
    });
  }
  const b5 = await acctT5.budget();
  const c5d = await claimOf(T5);
  // (each 100,000 B batch is charged its pages, about 109.5 KB, and the document 13 pages / 0.94: 9 fit below L + the ceiling)
  ok(c5.filter((c) => c === "ok").length >= 9 && c5.at(-1) === "storage_full" && writes5 === 2 && calls5 <= 5 && c5d + 40_000 <= (1 << 20) + Math.max(256, Math.floor((1 << 20) / 10)),
    "with production's chunk and less than one left, edits of 100,000 B until full: the tail below L and the ceiling's are one D1 write each (2), with " + calls5 + " statements in all: " + JSON.stringify({ batches: c5, writes: writes5, calls: calls5, claim: c5d }));
  ok(more.every((c) => c === "storage_full") && win5.wrong.length === 0 && win5.kept >= 3 && b5.calls - calls5 <= 2 * (win5.asked - asked5) && b5.writes === writes5, "and, full, more edits are refused with at most 2 D1 statements each time it asks, a while without asking after that, none a write: " + JSON.stringify({ more: more.length, asked: win5.asked - asked5, kept: win5.kept, wrong: win5.wrong, calls: b5.calls - calls5 }));
  s5.ws.close();
  // LIMIT-97A-2: at most 200 open holds; a zero-byte batch takes one too
  const st6 = await signIn(T6);
  const acctT6 = acctNs.get(acctNs.idFromName("acct:" + hashOf(T6)));
  ok((await post(st6, "/api/sync/v1/enable", {})).status === 200, "(T6: sync on)");
  const s6 = await socket(st6);
  await hello(s6, dev1);
  const z1 = await s6.ask(batch(LOSE, 1, [[1, pid(1, "clientT6ZB"), [], ""]], { kind: "board" }));
  ok(z1?.code === "busy" && (await acctT6.budget()).holds === 1, "(a zero-byte batch whose answer is lost holds a row)");
  ok((await acctT6.seedHolds({ n: 198 })) === 199, "(199 open holds)");
  const z2 = await s6.ask(batch("7676cafe7676", 1, [[1, pid(2, "clientT6ZB"), [], ""]], { kind: "board" }));
  ok(z2?.batch?.new === 1 && (await acctT6.budget()).holds === 199, "the 200th, answered, goes, and its hold is gone at once");
  await acctT6.seedHolds({ n: 1 });
  // (2b-3: a new document's first step is its client's claim, which holds too: refused at the cap, and makes no row)
  const z3c = await s6.ask({ t: "doc_claim", doc: "7777cafe7777", epoch: 1, client: "clientT6ZB" });
  ok(z3c?.code === "busy" && (await acctT6.budget()).holds === 200, "2b-3: with 200 open, a claim (a new document's first) is refused, busy, and makes no row: " + JSON.stringify(z3c));
  const z3 = await s6.ask(batch("7676cafe7676", 1, [[2, pid(3, "clientT6ZB"), [pid(2, "clientT6ZB")], ""]]));
  ok(z3?.code === "busy" && (await acctT6.budget()).holds === 200, "with 200 open, a new batch is refused, busy with retry_after, and makes no row (LIMIT-97A-2)" + " " + JSON.stringify(typeof a === "undefined" ? null : a).slice(0, 400));
  s6.ws.close();
  // CORR-97A-1: a raise's D1 answer, held across a purge of its generation and a new one: never installed
  const gs = (name, on) => fetchAt(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`, { method: "POST" });
  const su1 = await signIn(U1);
  const acctU1 = acctNs.get(acctNs.idFromName("acct:" + hashOf(U1)));
  ok((await post(su1, "/api/sync/v1/enable", {})).status === 200, "(U1: sync on, generation 1)");
  await gs("claim-raise-answer", true);
  const pr1 = acctU1.reserve({ account: U1, sha256: sha(Buffer.from("u1 raise")), ct_sha256: sha(Buffer.from("u1 raise")), size: 5000 });
  ok(await until(async () => (await claimOf(U1)) >= 5000), "(the raise's statement ran in D1: 5,000 granted, its answer held)");
  ok((await del(su1, U1)).status === 202 && (await until(async () => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(U1)).first())?.state === "purged")), "(meanwhile, Delete my synced data: generation 1 purged, its claim 0)");
  const en2u = await (await post(su1, "/api/sync/v1/enable", {})).json();
  ok(en2u.generation === 2 && en2u.state === "active", "(sync on again: generation 2)");
  await gs("claim-raise-answer", false);
  const rr1 = await pr1;
  const bu1 = await acctU1.budget();
  ok(rr1?.error && bu1.claim === 0 && bu1.files === 0 && (await claimOf(U1)) === 0, "the old raise's answer, arriving now, is not installed in generation 2: no claim, no reservation (CORR-97A-1): " + JSON.stringify({ r: rr1, claim: bu1.claim, files: bu1.files }));
  // CORR-97A-2: a raise's answer held across a downgrade: the downgrade's zeroed caps stand
  const su2 = await signIn(U2);
  const acctU2 = acctNs.get(acctNs.idFromName("acct:" + hashOf(U2)));
  ok((await post(su2, "/api/sync/v1/enable", {})).status === 200, "(U2: sync on, storage_bytes 10,000)");
  await gs("claim-raise-answer", true);
  const pr2 = acctU2.reserve({ account: U2, sha256: sha(Buffer.from("u2 raise")), ct_sha256: sha(Buffer.from("u2 raise")), size: 5000 });
  ok(await until(async () => (await claimOf(U2)) >= 5000), "(the raise's statement ran: its answer held)");
  // (and a second upload's raise queued behind it, with the limit as it was when it asked)
  const pr2b = acctU2.reserve({ account: U2, sha256: sha(Buffer.from("u2 raise, queued")), ct_sha256: sha(Buffer.from("u2 raise, queued")), size: 4000 });
  await new Promise((r) => setTimeout(r, 200));
  ok((await replan(U2, sync(0, 1 << 20)))?.storage_bytes === 0, "(meanwhile, a downgrade to 0)");
  await gs("claim-raise-answer", false);
  const rr2 = await pr2;
  const rr2b = await pr2b;
  const bu2 = await acctU2.budget();
  ok(rr2b?.error !== undefined, "the raise queued behind it, run after the downgrade, reads the new limit, not the one it was queued with, and admits nothing: " + JSON.stringify(rr2b));
  ok(rr2?.error && bu2.blob_cap === 0 && bu2.files === 0 && (await put(su2, Buffer.from("u2 after"))).status !== 201, "the older raise's answer doesn't restore the caps the downgrade zeroed, and nothing is reserved or taken (CORR-97A-2): " + JSON.stringify({ r: rr2, blob_cap: bu2.blob_cap, files: bu2.files }));
  // CORR-97A-3: a batch refused before its forward (its blob was never uploaded) gives its hold back
  const su3 = await signIn(U3);
  const acctU3 = acctNs.get(acctNs.idFromName("acct:" + hashOf(U3)));
  ok((await post(su3, "/api/sync/v1/enable", {})).status === 200, "(U3: sync on)");
  const s3u = await socket(su3);
  await hello(s3u, dev1);
  const nb = await s3u.ask(batch("7979cafe7979", 1, [[1, pid(1, "clientU3NB"), [], "abc", [sha(Buffer.from("never uploaded"))]]], { kind: "board" }));
  const bu3 = await acctU3.budget();
  ok(nb?.code && nb.code !== "busy" && bu3.holds === 0 && bu3.held === 0, "a batch refused before its forward (a blob not uploaded) leaves no hold: " + JSON.stringify({ code: nb?.code, holds: bu3.holds, held: bu3.held }));
  s3u.ws.close();
  // CORR-BDA-1: a raise D1 granted, answered after a downgrade: no caps, and the grant is given back by
  // the alarm alone, even with the first give-back failing
  const sv1 = await signIn(V1);
  const acctV1 = acctNs.get(acctNs.idFromName("acct:" + hashOf(V1)));
  ok((await post(sv1, "/api/sync/v1/enable", {})).status === 200, "(V1: sync on, empty, storage_bytes 10,000)");
  await gs("claim-raise-answer", true);
  const prv = acctV1.reserve({ account: V1, sha256: sha(Buffer.from("v1 raise")), ct_sha256: sha(Buffer.from("v1 raise")), size: 5000 });
  ok(await until(async () => (await claimOf(V1)) >= 5000), "(the raise's statement ran in D1: its answer held)");
  ok((await replan(V1, sync(0, 1 << 20)))?.storage_bytes === 0, "(meanwhile, a downgrade to 0)");
  await acctV1.setFailClaim({ on: true });
  await gs("claim-raise-answer", false);
  const rv = await prv;
  const bv = await acctV1.budget();
  ok(rv?.error && bv.blob_cap === 0 && bv.files === 0 && bv.alarm !== null, "the grant arrives after the downgrade: no caps, nothing reserved, and the alarm is armed for it: " + JSON.stringify({ r: rv?.error?.code, claim: bv.claim, alarm: bv.alarm !== null }));
  await new Promise((r) => setTimeout(r, 800));
  const bv2 = await acctV1.budget();
  ok((await claimOf(V1)) >= 5000 && bv2.alarm !== null && bv2.dirty === true, "while the give-back can't reach D1, it is retried from the alarm, which stays armed: D1 still holds the grant");
  await acctV1.setFailClaim({ on: false });
  ok(await until(async () => (await claimOf(V1)) <= 1 && (await acctV1.budget()).claim <= 1 && (await acctV1.budget()).dirty === false), "with no further request, the alarm gives the unusable grant back, in D1 too (CORR-BDA-1): " + (await claimOf(V1)));
  // (and a lower limit alone: slack within 2 chunks of the old one, beyond 2 of the new, is given back)
  await replan(V1, sync(10_000, 1 << 20));
  const rv2 = await acctV1.reserve({ account: V1, sha256: sha(Buffer.from("v1 small")), ct_sha256: sha(Buffer.from("v1 small")), size: 100 });
  await acctV1.abandon({ id: rv2.ok.id });
  // (until no alarm is pending at all: the upload's own end has passed, so only the plan change can arm one)
  ok(await until(async () => (await acctV1.budget()).alarm === null, 10_000), "(nothing pending: no alarm)");
  const slack = await claimOf(V1);
  ok(rv2?.ok?.id && slack >= 100 && slack <= 2 * 156, "(an unused claim of " + slack + ", within 2 chunks of 10,000: kept)");
  await replan(V1, sync(1000, 1 << 20));
  ok(await until(async () => (await claimOf(V1)) <= 64), "a plan lowering the limit to 1,000 (chunk 64) has the alarm give back what is beyond 2 chunks of it, with no further request: " + (await claimOf(V1)));
  // (the cache's refusal says it is temporary)
  const full1 = await s3u_full_probe();
  async function s3u_full_probe() {
    const sx = await signIn(T5);
    const so = await socket(sx);
    await hello(so, dev2);
    // (it is given for 500 ms after a refusal, so on a slow machine it may take another edit; never while it can't be over)
    const w = fullWindow();
    let b;
    const edit = (i, who) => w.see(async () => { b = await so.ask(batch("7575cafe7575", 1, [[1, pid(i, who), [], "w".repeat(100_000)]])); return [b?.code, b?.detail?.retry_after]; });
    await edit(300, "clientT5RA");
    for (let i = 0; i < 20 && (i < 1 || !(Number(b?.detail?.retry_after) > 0)); i++) await edit(301 + i, "clientT5RB");
    so.ws.close();
    return [w.wrong, b];
  }
  ok(full1[1]?.code === "storage_full" && Number(full1[1]?.detail?.retry_after) > 0 && full1[0].length === 0, "a refusal from the full cache is storage_full with retry_after, the time left: try again shortly: " + JSON.stringify({ ...full1[1]?.detail, wrong: full1[0] }));
  // the breakdown: sharing's files and versions, sync's files and documents, against the one storage_bytes
  const me = await (await fetchAt(SITE, "/api/share/me", { headers: { cookie: st2 } })).json();
  ok(me.usage_breakdown?.sync_documents === t2Documents && me.usage_breakdown.sync_files === 0 && me.usage_breakdown.sharing_files === 0 && me.usage === t2Documents, "the usage breakdown shows each part, sync's documents on their own line, and their sum: " + JSON.stringify({ usage: me.usage, parts: me.usage_breakdown }));
}

// ---- bodies past their limits: a stream that sends more than the limit and then never ends is answered 413 at once
{
  const stalled = (n) => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(n).fill(32)); } });
  const quick = async (path, n) => {
    const r = await Promise.race([
      fetchAt(SITE, path, { method: "POST", headers: { cookie: sa, origin: SITE, "content-type": "application/json" }, body: stalled(n), duplex: "half" }),
      new Promise((res) => setTimeout(() => res(null), 4000)),
    ]);
    return r?.status ?? "no answer";
  };
  const got = [await quick("/api/sync/v1/enable", 2048), await quick("/api/sync/v1/delete", 2048), await quick("/api/sync/v1/blobs/check", (128 << 10) + 4096)];
  ok(got.join() === "413,413,413", "enable's, delete's and blobs/check's bodies past their limits, never ending: refused 413 once the limit is passed: " + got.join());
  // (a valid delete with a body past the limit is refused, and nothing is deleted)
  const row = () => db.prepare("SELECT state, generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(A)).first();
  const gen = (await row())?.generation;
  const big = await fetchAt(SITE, "/api/sync/v1/delete", { method: "POST", headers: { cookie: sa, origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete", generation: gen, pad: " ".repeat(2000) }) });
  const st = await row();
  ok(big.status === 413 && Number.isInteger(gen) && st?.state === "active" && st.generation === gen, `a delete with a 2 KB body is refused 413 before it is read as a delete, and the account's sync stays: ${big.status}, ${st?.state}`);
}

// ---- after a membership ends (§6.2): read-only, then the purge at sync.retention_days, unless renewed
{
  // (a membership's end or renewal: the account's plan changed and asked again at once, replan; where it stands, as /me says)
  const notice = async (account, enabled) => (await replan(account, plan(enabled)))?.sync?.enabled === enabled;
  const retentionOf = async (session) => (await (await fetchAt(SITE, "/api/share/me", { headers: { cookie: session } })).json()).sync_retention;
  const rowState = async (id) => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first())?.state;
  const bkt = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  // R1: lapse, then renew inside the window: read-only meanwhile, no purge
  const sr1 = await signIn(R1);
  ok((await post(sr1, "/api/sync/v1/enable", {})).status === 200 && (await put(sr1, Buffer.from("R1's file"))).status === 201, "(R1: on, with a file)");
  const t1 = Date.now();
  ok(await notice(R1, false), "(R1's membership ends: its plan, sync off)");
  const t1b = Date.now();
  const b1 = await retentionOf(sr1);
  ok(b1?.state === "readonly" && b1.readonly_since >= t1 && b1.readonly_since <= t1b && b1.purge_after === b1.readonly_since + 3000, "the account is read-only, its clock started when the plan changed, the deletion due retention_days later: " + JSON.stringify(b1));
  const x1 = await socket(sr1);
  await hello(x1, dev1);
  const rb = await x1.ask(batch("5151aaaa5151", 1, [[1, pid(1, "clientR1RO"), [], "edit"]], { kind: "board" }));
  const ru = await put(sr1, Buffer.from("R1, read-only"));
  ok(rb?.code === "readonly" && ru.status === 409, "every write is refused, readonly: a batch and an upload (" + rb?.code + ", " + ru.status + ")");
  const me1 = await (await fetchAt(SITE, "/api/share/me", { headers: { cookie: sr1 } })).json();
  ok(me1.sync_retention?.purge_after === b1.purge_after, "and /me says when the synced data will be deleted");
  ok(await notice(R1, true), "(R1 renews, inside the window)");
  const b1b = await retentionOf(sr1);
  ok(b1b.state === "active" && b1b.readonly_since === null && b1b.purge_after === null && (await put(sr1, Buffer.from("R1, renewed"))).status === 201, "renewed inside the window: the clock ends, and writes go again");
  await new Promise((r) => setTimeout(r, 3500));
  ok((await acctNs.get(acctNs.idFromName("acct:" + hashOf(R1))).lifecycle())?.state === "active" && (await rowState(R1)) === "active", "past the old deadline, nothing was deleted");
  x1.ws.close();
  // R2: lapse past the window: the same purge as Delete my synced data
  const sr2 = await signIn(R2);
  ok((await post(sr2, "/api/sync/v1/enable", {})).status === 200 && (await put(sr2, Buffer.from("R2's file"))).status === 201, "(R2: on, with a file)");
  ok(await notice(R2, false), "(R2's membership ends)");
  ok(await until(async () => (await rowState(R2)) === "purged", 10_000), "past retention_days, the account object deletes its synced data, as Delete my synced data does");
  ok((await bkt.list({ prefix: `s/${hashOf(R2).slice(0, 32)}/` })).objects.length === 0 && (await acctNs.get(acctNs.idFromName("acct:" + hashOf(R2))).lifecycle())?.state === null, "nothing of R2's is left in R2, and its account object is a tombstone");
  // R3: the plan without sync again, later, doesn't reset the clock.  (A late CoCalc notice saying sync was back, issued
  // before the lapse, was refused by its `issued`: that rule went with the notice)
  const sr3 = await signIn(R3);
  ok((await post(sr3, "/api/sync/v1/enable", {})).status === 200, "(R3: on)");
  await notice(R3, false);
  const b3a = await retentionOf(sr3);
  await new Promise((r) => setTimeout(r, 500));
  const again = await notice(R3, false);
  const b3 = await retentionOf(sr3);
  ok(again && b3a?.readonly_since > 0 && b3.readonly_since === b3a.readonly_since && b3.purge_after === b3a.readonly_since + 3000, "the plan without sync, asked again later, doesn't reset the clock: readonly_since stays the first: " + JSON.stringify([b3a, b3]));
  // R4: the clock at the boundary
  const sr4 = await signIn(R4);
  const acctR4 = acctNs.get(acctNs.idFromName("acct:" + hashOf(R4)));
  ok((await post(sr4, "/api/sync/v1/enable", {})).status === 200, "(R4: on)");
  await notice(R4, false);
  // (the purge runs at the deadline plus a delay of 0 to an hour, a 24th of a day, fixed per account: never before)
  const pat = await acctR4.retentionPurgeAt();
  const b4 = await retentionOf(sr4);
  ok(b4?.purge_after === b4.readonly_since + 3000 && pat >= b4.purge_after && pat < b4.purge_after + 1000 / 24, "the purge time is the deadline plus this account's delay, within an hour after it, never before; purge_after stays the deadline: " + JSON.stringify({ deadline: b4.purge_after, purge_at: pat }));
  const atDeadline = await acctR4.retainAt({ at: b4.purge_after - 1 });
  const before = await acctR4.retainAt({ at: pat - 1 });
  ok(atDeadline === "keep" && before === "keep" && (await acctR4.lifecycle())?.state === "readonly", "before the deadline, and one millisecond before the purge time: kept, read-only");
  const at = await acctR4.retainAt({ at: pat });
  ok(at === "purge" && (await until(async () => (await acctR4.lifecycle())?.state !== "readonly")), "at the purge time exactly: the purge starts");
  // LIMIT-445-1: a purge step takes at most 200 expired reservations; the purge still finishes
  const sw1 = await signIn(W1);
  const acctW1 = acctNs.get(acctNs.idFromName("acct:" + hashOf(W1)));
  ok((await post(sw1, "/api/sync/v1/enable", {})).status === 200, "(W1: on)");
  ok((await acctW1.seedReservations({ n: 450 })) === 450, "(450 expired reservations, as if their uploads died and no alarm tidied them)");
  await acctW1.holdPurge({ on: true });
  ok((await del(sw1, W1)).status === 202, "(W1: Delete my synced data, its steps held)");
  const steps = [];
  for (let i = 0; i < 4; i++) steps.push((await acctW1.purgeStepOnce())?.reservations);
  ok(steps[0] === 250 && steps[1] === 50 && steps[2] === 0, "each purge step takes at most 200 of them: " + JSON.stringify(steps));
  await acctW1.holdPurge({ on: false });
  ok(await until(async () => (await rowState(W1)) === "purged"), "and the purge finishes");
  // (pacing, a reviewer: a full page goes on after 250 ms at the least, so at most 4 steps a second)
  const sw2 = await signIn(W2);
  const acctW2 = acctNs.get(acctNs.idFromName("acct:" + hashOf(W2)));
  ok((await post(sw2, "/api/sync/v1/enable", {})).status === 200 && (await acctW2.seedReservations({ n: 900 })) === 900, "(W2: on, 900 expired reservations)");
  ok((await del(sw2, W2)).status === 202 && (await until(async () => (await rowState(W2)) === "purged", 15_000)), "(W2: Delete my synced data, run by the alarm alone, finishes)");
  const tw = await acctW2.purgeStepTimes();
  const gaps = tw.slice(1).map((t, i) => t - tw[i]);
  ok(tw.length >= 5 && gaps.slice(0, 4).every((g) => g >= 250), "each step after a full page waits 250 ms at the least: " + JSON.stringify(gaps.slice(0, 6)));
  // CORR-445-1: the deadline is fixed when the lapse is recorded; a renewal with a longer, or no, period can't move it
  const lapseThen = async (id, renew, at) => {
    const se = await signIn(id);
    const a = acctNs.get(acctNs.idFromName("acct:" + hashOf(id)));
    ok((await post(se, "/api/sync/v1/enable", {})).status === 200, `(${id.slice(0, 2)}: on)`);
    const t = Date.now();
    const lapsed = await a.planAt({ limits: plan(false, 100), issued: t, now: t });
    const r = await a.planAt({ limits: renew, issued: t + 1, now: lapsed.purge_after + at });
    return [lapsed, r];
  };
  const omitted = (() => { const p = plan(true, 90); delete p.sync.retention_days; return p; })();
  const [y1a, y1b] = await lapseThen(Y1, plan(true, 90), -1);
  ok(y1b.state === "active" && y1b.purge_after === null, "renewed 1 ms before the deadline: the clock ends");
  const [y2a, y2b] = await lapseThen(Y2, omitted, 0);
  ok(y2b.state === "readonly" && y2b.purge_after === y2a.purge_after, "renewed at the deadline exactly, its period omitted: the purge stands, the deadline unmoved (CORR-445-1)");
  const [y3a, y3b] = await lapseThen(Y3, plan(true, 90), 1);
  ok(y3b.state === "readonly" && y3b.purge_after === y3a.purge_after, "renewed 1 ms after it, with a longer period: the purge stands, the deadline unmoved");
  // (the clock rule's floor, max(issued + retention_days, received + 14 days), was shown with a CoCalc notice issued 100
  // days before it arrived: removed with the notice)
  // CORR-445-2: the plan is read before sync admits any write
  // and a plan without sync from the start isn't turned on at all: enable says so, and nothing is made
  const sx1 = await signIn(X1);
  const rx1 = await post(sx1, "/api/sync/v1/enable", {});
  const ex1 = await rx1.json();
  const acctX1 = acctNs.get(acctNs.idFromName("acct:" + hashOf(X1)));
  const ox1 = await socket(sx1);
  const hx1 = ox1.status === 101 ? await hello(ox1, dev1) : null;
  ok(rx1.status === 403 && ex1.message === "sync isn't available for this account" && (await acctX1.lifecycle())?.state === null && (await db.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(X1)).first()) === null && hx1?.welcome?.t !== "welcome",
    "a plan without sync from the start: enable says sync isn't available for this account, and registers nothing; no socket session is welcomed: " + JSON.stringify([rx1.status, ex1, hx1?.welcome]));
  if (ox1.status === 101) ox1.ws.close();
  const sx2 = await signIn(X2);
  const acctX2 = acctNs.get(acctNs.idFromName("acct:" + hashOf(X2)));
  ok((await (await post(sx2, "/api/sync/v1/enable", {})).json()).state === "active", "(X2: on)");
  await setPlan(X2, plan(false));
  await new Promise((r) => setTimeout(r, 1100)); // (its cached plan grows old: the next write that needs room fetches it)
  const ox2 = await socket(sx2);
  await hello(ox2, dev1);
  const docX2 = "8282cafe8282";
  const bx2 = await ox2.ask(batch(docX2, 1, [[1, pid(1, "clientX2RO"), [], "abc"]], { kind: "board" }));
  const ix2 = await docNs.get(docNs.idFromName(`doc:${hashOf(X2)}:${docX2}`)).info();
  const bgx2 = await acctX2.budget();
  ok(bx2?.code === "readonly" && ix2.head.seq === 0 && ix2.total === 0 && bgx2.holds === 0 && bgx2.held === 0, "a plan that ended since: the first batch fetches it, is refused readonly, and commits nothing, holding nothing: " + JSON.stringify({ code: bx2?.code, head: ix2.head, holds: bgx2.holds }));
  ox2.ws.close();
  // an account already on asks its plan again when enable is sent: read-only now, it says so, never "active"
  const ex2 = await post(sx2, "/api/sync/v1/enable", {});
  const ex2b = await ex2.json();
  ok(ex2.status === 200 && ex2b.state === "readonly", "enable on an account whose plan ended answers readonly, not active: " + JSON.stringify(ex2b));
  // (its status, at once: its retention is 3 "days", 3 s in tests, so a later check can find it purged)
  const stx2 = await (await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: sx2, "sec-fetch-site": "same-origin" } })).json();
  ok(stx2.available === true && stx2.state === "readonly", "GET /status: an account whose plan ended: readonly: " + JSON.stringify(stx2));
  // CORR-AB4-1: a lapse while a raise's grant is on its way back (storage_bytes unchanged): the upload is
  // refused readonly, and the grant is given back by the alarm, with no further request
  const sz1 = await signIn(Z1);
  const acctZ1 = acctNs.get(acctNs.idFromName("acct:" + hashOf(Z1)));
  ok((await post(sz1, "/api/sync/v1/enable", {})).status === 200, "(Z1: on, storage_bytes 1 MiB, retention 100 days)");
  const gz = (name, on) => fetchAt(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`, { method: "POST" });
  await gz("claim-raise-answer", true);
  const prz = acctZ1.reserve({ account: Z1, sha256: sha(Buffer.from("z1 raise")), ct_sha256: sha(Buffer.from("z1 raise")), size: 40_000 });
  ok(await until(async () => ((await db.prepare("SELECT claim_bytes FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(Z1)).first())?.claim_bytes ?? 0) >= 40_000), "(the raise's statement ran in D1: its answer held)");
  // (a 100-day retention: its deadline's alarm is far off, so only the grant's own can give it back soon)
  ok((await replan(Z1, plan(false, 100)))?.sync?.enabled === false, "(meanwhile, the membership ends: sync off, storage_bytes unchanged)");
  await gz("claim-raise-answer", false);
  const rz = await prz;
  const bz = await acctZ1.budget();
  ok(rz?.error?.code === "readonly" && bz.files === 0 && bz.alarm !== null && bz.alarm < Date.now() + 60_000, "the upload is refused readonly, nothing reserved, and the alarm is armed for the unused grant, not the deadline 100 days away: " + JSON.stringify({ r: rz?.error?.code, claim: bz.claim, alarm_in: bz.alarm - Date.now() }));
  ok(await until(async () => ((await db.prepare("SELECT claim_bytes FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(Z1)).first())?.claim_bytes ?? 0) <= 16_384), "with no further request, the alarm gives the grant back, to at most a chunk (CORR-AB4-1)");
}

// ---- an op may name the folder it puts something in by its fid, `parent` (§3): checked for its form only,
// stored, and echoed; the reducer decides what it means
{
  const sp = await signIn(P1);
  ok((await post(sp, "/api/sync/v1/enable", {})).status === 200, "(P1: on)");
  const acctP = () => acctNs.get(acctNs.idFromName("acct:" + hashOf(P1)));
  const s = await socket(sp);
  await hello(s, "device-parent-01");
  const F1 = "aaaaaaaaaaaaaaaa", F2 = "bbbbbbbbbbbbbbbb", nbP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const op = (dseq, o) => ({ dseq, t: 1000 + dseq, by: "person", ...o });
  let a = await s.ask({ t: "ops", ops: [
    op(1, { op: "mkdir", path: "/F1", kind: "folder", fid: F1 }),
    op(2, { op: "mkdir", path: "/F1/F2", kind: "folder", fid: F2, parent: F1 }),
    op(3, { op: "create", path: "/F1/F2/n.ipynb", kind: "notebook", ref: nbP, parent: F2 }),
    op(4, { op: "rename", path: "/F1/F2/n.ipynb", to: "/F1/n.ipynb", kind: "notebook", ref: nbP, parent: F1 }),
    op(5, { op: "duplicate", path: "/F1/n.ipynb", to: "/F1/F2/m.ipynb", kind: "notebook", ref: nbP, parent: F2 }),
    op(6, { op: "restore", path: "/F1/F2", kind: "folder", fid: F2, parent: F1 }),
    op(7, { op: "adopt", path: "/F1/x", kind: "folder", parent: F1 }),
  ] });
  ok(a?.t === "ack" && a.ops.length === 7 && a.ops.every((o) => o.seq), "parent is accepted on mkdir, create, rename (the destination's), duplicate, restore and adopt: " + JSON.stringify(a?.ops));
  a = await s.ask({ t: "ops", ops: [
    op(8, { op: "remove", path: "/F1/x", kind: "folder", parent: F1 }),
    op(9, { op: "forget", path: "/F1/x", kind: "folder", parent: F1 }),
    op(10, { op: "dropVersions", path: "/F1/n.ipynb", kind: "notebook", ref: nbP, parent: F1 }),
    op(11, { op: "mkdir", path: "/F3", kind: "folder", parent: "AAAAAAAAAAAAAAAA" }),
    op(12, { op: "mkdir", path: "/F3", kind: "folder", parent: "aaaaaaaaaaaaaaa" }),
    op(13, { op: "mkdir", path: "/F3", kind: "folder", parent: 7 }),
    op(14, { op: "mkdir", path: "/F3", kind: "folder", parent: "ffffffffffffffff" }),
  ] });
  ok(a?.ops?.slice(0, 6).every((o) => o.code === "invalid") && a.ops[6].seq, "and refused on remove, forget and dropVersions, or when it isn't 16 lowercase hex; a parent the index doesn't have is still accepted (not checked here): " + JSON.stringify(a?.ops));
  const ix = await s.ask({ t: "pull_index", after: 0 });
  const parents = ix?.ops?.map((o) => o.parent ?? null);
  ok(JSON.stringify(parents) === JSON.stringify([null, F1, F2, F1, F2, F1, F1, "ffffffffffffffff"]), "the index echoes each op's parent, and leaves it out where there is none: " + JSON.stringify(parents));
  s.ws.close();
  // an object made before `parent`: its restart adds the column; its old ops come back without it, new ones carry it
  await acctP().testOldOps();
  await acctP().crash().catch(() => {});
  await until(async () => (await acctP().inspect({}).catch(() => null)) !== null, 10_000);
  const s2 = await socket(sp);
  const { welcome } = await hello(s2, "device-parent-01");
  const a2 = await s2.ask({ t: "ops", ops: [op(welcome.next_dseq, { op: "mkdir", path: "/F4", kind: "folder", parent: F1 })] });
  const ix2 = await s2.ask({ t: "pull_index", after: 0 });
  ok(a2?.ops?.[0]?.seq && ix2?.ops?.length === 9 && ix2.ops.slice(0, 8).every((o) => o.parent === undefined) && ix2.ops[8].parent === F1,
    "an object whose ops table predates parent gains the column on restart: old ops come back without it, a new op carries it: " + JSON.stringify(ix2?.ops?.map((o) => o.parent ?? null)));
  s2.ws.close();
  // (e2e PR 3a) an object made before blobs had a ciphertext hash: its restart adds the column; its old holdings read as
  // ct = their address (what R2 checked them against), and every new holding stores its own
  const old = Buffer.from("held before ct_sha256");
  ok((await put(sp, old)).status === 201, "(P holds a blob)");
  ok((await acctP().testOldBlobs()) === true, "(P's holdings and reservations lose ct_sha256, as before the column)");
  await acctP().crash().catch(() => {});
  await until(async () => (await acctP().inspect({}).catch(() => null)) !== null, 10_000);
  ok((await acctP().testHeldCt({ sha256: sha(old) })) === null, "after a restart the column is back, and the old row's is NULL");
  const c3 = await (await post(sp, "/api/sync/v1/blobs/check", { blobs: [{ address: sha(old), ct_sha256: sha(old), size: old.length }] })).json();
  ok(c3.missing.length === 0 && c3.conflicts === undefined, "an old holding reads as ct = its address: present, no conflict: " + JSON.stringify(c3));
  const r3 = await put(sp, old);
  ok(r3.status === 200 && (await r3.json()).have === true, "…and the same bytes again are \"have\"");
  const fresh = Buffer.from("held after ct_sha256"), freshAt = sha(Buffer.from("e2e: P's new address"));
  ok((await put(sp, fresh, freshAt)).status === 201 && (await acctP().testHeldCt({ sha256: freshAt })) === sha(fresh), "a holding made after the migration stores its own ct_sha256");
}

// ---- the client's side of the contract: ops made by the client's own outbox (web/workspace/sync-outbox.ts
// wireOf, as step 2b-2 will send them), `parent` and all, are taken by this server (the case that would break
// 2b-2 if the field were refused).  The client sets parent only where the op's result is in a folder
// (api.ts log(): never on a remove into Trash, or a forget)
{
  const sp = await signIn(P2);
  ok((await post(sp, "/api/sync/v1/enable", {})).status === 200, "(P2: on)");
  const bytes = Buffer.from("a data file the client syncs"), bytes2 = Buffer.from("its next version");
  ok((await put(sp, bytes)).status === 201 && (await put(sp, bytes2)).status === 201, "(P2's two versions uploaded)");
  const W = "1111111111111111", X = "2222222222222222", Fd = "3333333333333333", nb = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const local = [
    { op: "mkdir", path: "/W", kind: "folder", fid: W },
    { op: "mkdir", path: "/W/X", kind: "folder", fid: X, parent: W },
    { op: "create", path: "/W/X/n.ipynb", kind: "notebook", ref: nb, parent: X },
    { op: "rename", path: "/W/X/n.ipynb", to: "/W/n.ipynb", kind: "notebook", ref: nb, parent: W },
    { op: "restore", path: "/W/X", kind: "folder", fid: X, parent: W },
    { op: "adopt", path: "/W/old", kind: "folder", fid: "4444444444444444", parent: W },
    { op: "create", path: "/W/X/d.csv", kind: "file", fid: Fd, sha256: sha(bytes), size: bytes.length, parent: X },
    { op: "write", path: "/W/X/d.csv", kind: "file", fid: Fd, sha256: sha(bytes2), size: bytes2.length, base: sha(bytes), parent: X },
    // (a remove and a restore say where: into Trash, and back; the client's log has `to` on both, as the reducer does)
    { op: "remove", path: "/W/X/d.csv", to: "/Trash/d.csv", kind: "file", fid: Fd, sha256: sha(bytes2), size: bytes2.length },
    { op: "restore", path: "/Trash/d.csv", to: "/W/X/d.csv", kind: "file", fid: Fd, sha256: sha(bytes2), size: bytes2.length, parent: X },
  ];
  const code = `import { wireOf } from ${JSON.stringify(join(here, "../../workspace/sync-outbox.ts"))};
const local = ${JSON.stringify(local)};
console.log(JSON.stringify(local.map((o, i) => wireOf({ ...o, t: 7, by: "person", device: "d", after: {} }, i + 1))));`;
  const wire = JSON.parse(execFileSync("bun", ["-e", code], { encoding: "utf8" }));
  ok(wire.length === local.length && wire.every((w, i) => w && w.parent === local[i].parent && w.to === local[i].to), "(the client's wireOf keeps each op's parent: " + JSON.stringify(wire.map((w) => w?.parent ?? null)) + ")");
  const s = await socket(sp);
  await hello(s, "device-wire-0002");
  const a = await s.ask({ t: "ops", ops: wire });
  ok(a?.t === "ack" && a.ops.length === local.length && a.ops.every((o) => o.seq && !o.code), "the server takes the client's own wire ops with parent: mkdir, create, rename, restore, adopt, a data file's create and write, and a remove and restore saying `to`: " + JSON.stringify(a?.ops));
  const ix = await s.ask({ t: "pull_index", after: 0 });
  ok(JSON.stringify(ix?.ops?.map((o) => o.parent ?? null)) === JSON.stringify(local.map((o) => o.parent ?? null)), "and gives each one's parent back in the index");
  ok(JSON.stringify(ix?.ops?.map((o) => o.to ?? null)) === JSON.stringify(local.map((o) => o.to ?? null)), "and each one's `to`");
  const bad = await s.ask({ t: "ops", ops: [{ dseq: local.length + 1, t: 7, by: "person", op: "mkdir", path: "/Z", to: "/Y", kind: "folder", fid: "5555555555555555" }] });
  ok(bad?.ops?.[0]?.code === "invalid", "`to` on another op (mkdir) is still refused: " + JSON.stringify(bad?.ops));
  s.ws.close();
  // (a data file's versions on the server, read only: version-history note r1, PR 1.  d.csv was made, written over,
  // removed and restored: its two contents, newest first, once each; the one it was made with still held, so restorable)
  const versions = (session, fid) => fetchAt(SITE, `/api/sync/v1/versions?fid=${fid}`, { headers: { cookie: session, origin: SITE } });
  const vr = await versions(sp, Fd), vj = await vr.json().catch(() => null);
  ok(vr.status === 200 && JSON.stringify(vj?.versions?.map((v) => [v.sha256, v.size, v.path, v.by])) === JSON.stringify([[sha(bytes2), bytes2.length, "/W/X/d.csv", "person"], [sha(bytes), bytes.length, "/W/X/d.csv", "person"]]),
    "GET versions: a data file's contents on the server, newest first, once each (its restore, its write's, then its create's): " + JSON.stringify(vj));
  ok(vj?.versions?.[0]?.seq > vj?.versions?.[1]?.seq && vj.versions.every((v) => v.t === 7), "…each with the op's seq and the device's time");
  const old = await fetchAt(SITE, `/api/sync/v1/blob/${sha(bytes)}`, { headers: { cookie: sp, origin: SITE }, redirect: "manual" });
  ok(old.status === 303 || old.status === 404, "…and the older one's bytes are still held: a read of it is answered as any held blob's (" + old.status + ")");
  ok(JSON.stringify((await (await versions(sp, "9999999999999999")).json())?.versions) === "[]", "…a file id with no ops: none");
  ok((await versions(sp, "XYZ")).status === 400 && (await versions(sp, "33333333333333333")).status === 400, "…a fid that isn't 16 lowercase hex: 400");
  ok((await versions(await signIn(C), Fd)).status === 403, "…an account off the allowlist: refused before any object");
  ok(JSON.stringify((await (await versions(await signIn(P1), Fd)).json())?.versions) === "[]", "…another account's object never lists P2's file: its own (none)");
  ok((await fetchAt(SITE, `/api/sync/v1/versions?fid=${Fd}`, { headers: { cookie: sp } })).status === 403, "…a request without this site's Origin: refused (cross-site)");
  // (the client's binding, CORR-PR58-1: hello and blob requests name the account hash and generation they are for;
  // a session of another account, or another generation, is refused before anything is sent or stored)
  const mine = sha("sagebrush-account\n" + P2), other = sha("sagebrush-account\n" + P1);
  const sb = await socket(sp);
  sb.send({ t: "hello", v: 3, device: "device-bind-0001", name: "t", index_after: 0, account: other, generation: 1 });
  const refusedHello = await sb.next((m) => m.t === "welcome" || m.t === "error");
  ok(refusedHello?.t === "error" && refusedHello.code === "forbidden" && refusedHello.detail?.reason === "account", "hello bound to another account's hash: refused, no welcome: " + JSON.stringify(refusedHello));
  sb.send({ t: "hello", v: 3, device: "device-bind-0001", name: "t", index_after: 0, account: mine, generation: 2 });
  const refusedGen = await sb.next((m) => m.t === "welcome" || m.t === "error");
  ok(refusedGen?.t === "error" && refusedGen.code === "conflict" && refusedGen.detail?.reason === "generation", "hello bound to another generation: refused: " + JSON.stringify(refusedGen));
  sb.send({ t: "hello", v: 3, device: "device-bind-0001", name: "t", index_after: 0, account: mine, generation: 1 });
  ok((await sb.next((m) => m.t === "welcome" || m.t === "error"))?.t === "welcome", "hello bound to its own account and generation: welcome");
  sb.ws.close();
  const bytes3 = Buffer.from("bound bytes");
  const checkAs = (h) => fetchAt(SITE, "/api/sync/v1/blobs/check", { method: "POST", headers: { cookie: sp, origin: SITE, "content-type": "application/json", ...h }, body: JSON.stringify({ blobs: [{ address: sha(bytes3), ct_sha256: sha(bytes3), size: bytes3.length }] }) });
  const putAs = (h) => fetchAt(SITE, `/api/sync/v1/blob/${sha(bytes3)}`, { method: "PUT", headers: { cookie: sp, origin: SITE, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes3), ...h }, body: bytes3 });
  ok((await checkAs({ "x-sync-account": other })).status === 403 && (await checkAs({ "x-sync-account": mine, "x-sync-generation": "2" })).status === 409 && (await checkAs({ "x-sync-account": mine, "x-sync-generation": "1" })).status === 200, "blobs/check bound: another account 403, another generation 409, its own 200");
  ok((await putAs({ "x-sync-account": other })).status === 403 && (await putAs({ "x-sync-account": mine, "x-sync-generation": "2" })).status === 409, "PUT bound to another account or generation: refused");
  const still = await (await checkAs({ "x-sync-account": mine, "x-sync-generation": "1" })).json();
  ok(still.missing?.includes(sha(bytes3)), "…and nothing stored by them");
  ok((await putAs({ "x-sync-account": mine, "x-sync-generation": "1" })).status === 201, "PUT bound to its own: stored");
}

// ---- the page's question: GET /api/sync/v1/status, which never creates or registers anything
{
  const status = async (session) => {
    const r = await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: session, "sec-fetch-site": "same-origin" } });
    return [r.status, await r.json()];
  };
  const nothing = async (id) => (await acctNs.get(acctNs.idFromName("acct:" + hashOf(id))).lifecycle())?.state === null && (await db.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first()) === null;
  const s1 = await signIn(ST1);
  let [c, b] = await status(s1);
  ok(c === 200 && b.available === true && b.state === "off" && b.generation === undefined && b.reason === undefined && (await nothing(ST1)), "status of an account never synced, whose plan has sync: available, off, and nothing is made: " + JSON.stringify(b));
  // (the account echo, core PR #130: the hash of this request's own session, whatever the caller sends)
  ok(b.account === hashOf(ST1), "status says which account it was computed for: this session's account hash: " + JSON.stringify(b.account));
  {
    const r = await fetchAt(SITE, "/api/sync/v1/status?account=" + hashOf(ST2), { headers: { cookie: s1, "sec-fetch-site": "same-origin", "x-account": hashOf(ST2) } });
    const bb = await r.json();
    ok(bb.account === hashOf(ST1), "…from the session alone: an account named in the query or a header changes nothing: " + JSON.stringify(bb.account));
  }
  for (let i = 0; i < 5; i++) await status(s1);
  await new Promise((r) => setTimeout(r, 1100)); // (past the object's minute, a second in tests: it asks for the plan again)
  [c, b] = await status(s1);
  ok(b.available === true && (await nothing(ST1)), "asked again and again, before and after the plan it remembers grows old: still nothing is made");
  const s2 = await signIn(ST2);
  [c, b] = await status(s2);
  ok(c === 200 && b.available === false && b.reason === "not_allowlisted" && b.state === "off" && b.account === hashOf(ST2) && (await nothing(ST2)), "off the allowlist: not available, not_allowlisted (for the page's logic: it hides the switch), its account echoed");
  const sx = await signIn(X1);
  [c, b] = await status(sx);
  ok(b.available === false && b.reason === "plan_has_no_sync" && b.state === "off" && (await nothing(X1)), "a plan without sync: plan_has_no_sync, nothing made: " + JSON.stringify(b));
  await setPlan(ST4, null);
  const s4 = await signIn(ST4);
  const acct4 = acctNs.get(acctNs.idFromName("acct:" + hashOf(ST4)));
  await acct4.testPlanClock({ now: 0 });
  [c, b] = await status(s4);
  await setPlan(ST4, sync(1 << 20, 1 << 20));
  ok(b.available === false && b.reason === "plan_unavailable" && b.retry_after === 5000 && b.state === "off" && (await nothing(ST4)), "no plan to be had: plan_unavailable, with retry_after, nothing made: " + JSON.stringify(b));
  await acct4.testPlanClock({ now: 500 });
  [c, b] = await status(s4);
  await acct4.testPlanClock({ now: null });
  ok(b.available === true, "and once there is a plan, after the moment it isn't asked: available");
  [c, b] = await status(sa);
  ok(b.available === true && b.state === "active" && b.generation === (await genOf(A)) && b.account === hashOf(A), "an account on: its state and generation, its account echoed: " + JSON.stringify(b));
  // beside an enable: the statuses are answered from whatever is so, and the one enable registers once
  const s3 = await signIn(ST3);
  const [en, ...st] = await Promise.all([post(s3, "/api/sync/v1/enable", {}), status(s3), status(s3), status(s3), status(s3)]);
  const enb = await en.json();
  const [, after] = await status(s3);
  ok(en.status === 200 && enb.state === "active" && enb.generation === 1 && st.every(([c2, b2]) => c2 === 200 && b2.available === true && ["off", "registering", "active"].includes(b2.state)) && after.state === "active" && after.generation === 1 && (await genOf(ST3)) === 1,
    "statuses beside an enable: each answers off, registering or active, the enable registers generation 1 once, and status then says active 1: " + JSON.stringify({ enb, st: st.map(([, x]) => x.state), after }));
  // LIMIT-SYNC-STATUS-1: cold, at once, four statuses and an enable, the plan lookup held
  const s5 = await signIn(ST5);
  await holdPlan(ST5, true);
  const cold = Promise.all([status(s5), status(s5), post(s5, "/api/sync/v1/enable", {}).then(async (r) => [r.status, await r.json()]), status(s5), status(s5)]);
  // (all five have arrived in the account object while the plan lookup waits: counted there, not timed.  The whole
  // wait, its RPCs included, is one race against 20 s, and the hold ends in finally, whatever happened)
  const acct5 = acctNs.get(acctNs.idFromName("acct:" + hashOf(ST5)));
  let asks5 = null, arrived5 = false, timer5;
  try {
    const waited = (async () => {
      return until(async () => (asks5 = await acct5.testPlanAsks()) >= 5, 15_000);
    })().catch((e) => "threw: " + String(e?.message ?? e));
    const late = new Promise((r) => (timer5 = setTimeout(() => r("timed out"), 20_000)));
    arrived5 = await Promise.race([waited, late]);
  } finally {
    clearTimeout(timer5);
    await holdPlan(ST5, false);
  }
  ok(arrived5 === true, "cold statuses and an enable at once: all five reach the account object while the plan lookup is held: " + JSON.stringify({ asks: asks5, arrived: arrived5 }));
  // (the answers, bounded too: 30 s after the hold ended)
  let timer5b;
  const coldRes = await Promise.race([cold.catch(() => null), new Promise((r) => (timer5b = setTimeout(() => r(null), 30_000)))]);
  clearTimeout(timer5b);
  ok(coldRes !== null && coldRes[2][0] === 200 && coldRes[2][1].state === "active" && coldRes.every(([c5]) => c5 === 200),
    "cold statuses and an enable at once: all answered, and the enable turns sync on: " + JSON.stringify({ res: coldRes && coldRes.map(([, x]) => x.state ?? x) }));
  // polled with no plan to be had: each poll unreachable with retry_after, also after the retry gate; an enable meanwhile
  // makes nothing
  await setPlan(ST6, null);
  const s6 = await signIn(ST6);
  const acct6 = acctNs.get(acctNs.idFromName("acct:" + hashOf(ST6)));
  await acct6.testPlanClock({ now: 0 });
  const polls = [(await status(s6))[1]];
  await acct6.testPlanClock({ now: 499 });
  for (let i = 1; i < 8; i++) polls.push((await status(s6))[1]);
  const en6 = await post(s6, "/api/sync/v1/enable", {});
  const calls6 = await acct6.testPlanClock({ now: 500 });
  polls.push((await status(s6))[1]);
  ok(polls.every((x) => x.reason === "plan_unavailable" && x.retry_after === 5000) && en6.status === 503 && (await nothing(ST6)),
    "8 statuses and an enable with no plan to be had, then one more status after the retry gate: each unreachable with retry_after, nothing made: " + JSON.stringify({ en: en6.status }));
  const calls6b = await acct6.testPlanClock({ now: null });
  ok(calls6 === 1 && calls6b === 2, "one plan lookup before the retry gate, one more at the boundary: " + JSON.stringify({ calls6, calls6b }));
  // and a status from another site is refused like every sync request
  const xr = await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: s1, origin: "https://evil.test" } });
  ok(xr.status === 403, "a status asked from another site is refused (403)");
}

// ---- slice 2, stage 2a-i: recv, recv_floor, the chain and pull upto (plan-sync-slice2-r9 §5.1, §5.5).
// The chain is recomputed here independently, with node:crypto, from the contract's definition.
{
  const lpEnc = (x) => {
    const b = Buffer.from(x);
    const out = Buffer.alloc(4 + b.length);
    out.writeUInt32BE(b.length, 0);
    b.copy(out, 4);
    return out;
  };
  const u64 = (n) => {
    const o = Buffer.alloc(8);
    o.writeBigUInt64BE(BigInt(n));
    return o;
  };
  const H = (...parts) => createHash("sha256").update(Buffer.concat(parts)).digest();
  const owner = hashOf(A);
  const seedOf = (doc, epoch) => H(Buffer.from("sb-sync-chain-v1"), lpEnc(owner), lpEnc(doc), u64(epoch));
  const hbOf = (it) => H(Buffer.from("sb-sync-batch-v1"), lpEnc(JSON.stringify(it.patches)), Buffer.from(it.body, "base64"));
  /** The chain over `items` from `start` (the epoch's seed by default): the last chain, or why it fails. */
  const verify = (doc, epoch, items, start) => {
    let c = start ?? seedOf(doc, epoch);
    let last = 0;
    for (const it of items) {
      if (!Number.isSafeInteger(it.recv) || it.recv < last) return { why: `recv went back at ${it.seq}` };
      c = H(Buffer.from("sb-sync-chain-v1"), c, u64(it.seq), u64(it.recv), u64(epoch), lpEnc(it.author), lpEnc(it.writer), hbOf(it));
      if (c.toString("hex") !== it.chain) return { why: `the chain differs at ${it.seq}` };
      last = it.recv;
    }
    return { chain: c.toString("hex") };
  };
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docOf = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(A)}:${doc}`));
  const s = await socket(sa);
  await hello(s, dev1);
  const X = "client2aXX", Y = "client2aYY";
  const dc = "c4a1200000a1"; // (document ids are a UUID or 12 hex digits)
  let a = await s.ask(batch(dc, 1, [[1, pid(100, X), [], "x1"], [2, pid(200, X), [pid(100, X)], "x2"]], { kind: "notebook" }));
  ok(a?.t === "ack" && /^[0-9a-f]{64}$/.test(a.batch?.head?.chain ?? ""), "2a-i: the ack's head carries the chain (lowercase hex): " + JSON.stringify(a));
  const first = a?.batch?.head?.chain;
  a = await s.ask(batch(dc, 1, [[1, pid(300, Y), [pid(200, X)], "y1"]]));
  // a mixed resend: only the new patch is stored, and h_b covers exactly it
  a = await s.ask(batch(dc, 1, [[2, pid(200, X), [pid(100, X)], "x2"], [3, pid(400, X), [pid(300, Y)], "x3"]]));
  ok(a?.batch?.new === 1 && a.batch.seq === 3, "2a-i: (a mixed resend stores its new patch)");
  let p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 0 });
  ok(p?.t === "batches" && p.items.length === 3 && p.items.every((it) => Number.isSafeInteger(it.recv) && /^[0-9a-f]{64}$/.test(it.chain)), "2a-i: each pulled batch carries recv and chain");
  let v = verify(dc, 1, p.items);
  ok(v.chain !== undefined && v.chain === a.batch.head.chain && v.chain === p.head.chain && p.items[0].chain === first, "2a-i: the chain recomputed from the stored bytes (the mixed resend's subset included) matches every item, the ack and the pull's head: " + JSON.stringify(v));
  ok(p.items[2].patches.length === 1, "2a-i: the mixed resend's stored batch is just its new patch");
  // pull upto (§5.5)
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 0, upto: 2 });
  ok(p?.items.length === 2 && p.items[1].seq === 2 && p.more === false, "2a-i: pull upto 2 reads batches 1..2 only");
  ok(verify(dc, 1, p.items).chain === p.items[1].chain, "2a-i: a prefix verifies on its own");
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 1, upto: 1 });
  ok(p?.t === "batches" && p.items.length === 0, "2a-i: upto = after reads nothing");
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 0, upto: 4 });
  ok(p?.t === "error" && p.code === "invalid", "2a-i: upto beyond the head is refused");
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 2, upto: 1 });
  ok(p?.t === "error" && p.code === "invalid", "2a-i: upto below after is refused");
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 0, upto: -1 });
  ok(p?.t === "error" && p.code === "invalid", "2a-i: a negative upto is refused");
  // recv_floor (CORR-SS2-4): a collection's cutoff ahead of the clock; recv never falls below it, and it only rises
  const floor = Date.now() + 3_600_000;
  const rf = await docOf(dc).raiseRecvFloor({ floor });
  ok(rf?.ok?.recv_floor === floor, "2a-i: recv_floor raised");
  const low = await docOf(dc).raiseRecvFloor({ floor: 5 });
  ok(low?.ok?.recv_floor === floor, "2a-i: recv_floor only rises");
  a = await s.ask(batch(dc, 1, [[2, pid(500, Y), [pid(400, X)], "y2"]]));
  a = await s.ask(batch(dc, 1, [[3, pid(600, Y), [pid(500, Y)], "y3"]]));
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 3 });
  ok(p?.items.length === 2 && p.items.every((it) => it.recv === floor), "2a-i: batches after the raise get recv = recv_floor, though the clock is behind it");
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 0 });
  v = verify(dc, 1, p.items);
  ok(v.chain === p.head.chain, "2a-i: the chain still verifies across the floor: " + JSON.stringify(v));
  // the prehash raced by another batch of the same client: recomputed, so the stored bytes and h_b agree (§5.1)
  const d = docOf(dc);
  await d.hold({ name: `prehash:${pid(700, X)}` });
  const slow = s.ask(batch(dc, 1, [[4, pid(700, X), [pid(600, Y)], "x4"], [5, pid(800, X), [pid(700, X)], "x5"]]));
  await new Promise((r) => setTimeout(r, 300));
  const s2 = await socket(sa);
  await hello(s2, dev1);
  a = await s2.ask(batch(dc, 1, [[4, pid(700, X), [pid(600, Y)], "x4"]]));
  ok(a?.batch?.new === 1, "2a-i: (another socket of the same device commits the client's next patch while the first batch is between its prehash and its transaction)");
  await d.open({ name: `prehash:${pid(700, X)}` });
  a = await slow;
  ok(a?.t === "ack" && a.batch.new === 1 && a.batch.resent[pid(700, X)] !== undefined, "2a-i: the raced batch is recomputed and stores only its remaining new patch: " + JSON.stringify(a?.batch ?? a));
  p = await s.ask({ t: "pull", doc: dc, epoch: 1, after: 0 });
  v = verify(dc, 1, p.items);
  ok(v.chain === p.head.chain && p.items[p.items.length - 1].patches.length === 1, "2a-i: after the race the chain verifies (h_b was over the stored subset): " + JSON.stringify(v));
  // clear: the new epoch's root gets recv by the rule and a chain from the epoch's seed
  const head = p.head;
  a = await s.ask({ t: "clear", doc: dc, expect_head: { epoch: head.epoch, seq: head.seq }, root: { patches: [{ cseq: 1, id: pid(2000, "client2aRR"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(a?.t === "ack" && a.batch.head.epoch === 2, "2a-i: (cleared)" + " " + JSON.stringify(typeof a === "undefined" ? null : a).slice(0, 400));
  p = await s.ask({ t: "pull", doc: dc, epoch: 2, after: 0 });
  v = verify(dc, 2, p.items);
  ok(p?.items.length === 1 && v.chain === p.items[0].chain && v.chain === a.batch.head.chain && p.items[0].recv >= floor, "2a-i: the root's chain starts at epoch 2's seed, at its global seq, and its recv keeps the floor: " + JSON.stringify({ v, recv: p.items[0].recv }));
  // a document made before slice 2: its epoch has no chain (null) until its next clear
  const dl = "c4a1200000a2";
  a = await s.ask(batch(dl, 1, [[1, pid(100, "client2aLL"), [], "l1"]], { kind: "board" }));
  await docOf(dl).testForgetChain();
  a = await s.ask(batch(dl, 1, [[2, pid(200, "client2aLL"), [pid(100, "client2aLL")], "l2"]]));
  ok(a?.t === "ack" && a.batch.head.chain === null, "2a-i: a pre-slice-2 epoch: the ack's chain is null");
  p = await s.ask({ t: "pull", doc: dl, epoch: 1, after: 0 });
  ok(p?.items.length === 2 && p.items.every((it) => it.chain === null && Number.isSafeInteger(it.recv)) && p.head.chain === null, "2a-i: …and every batch of that epoch serves chain: null, with recv");
  ok(p.items[1].recv >= p.items[0].recv, "2a-i: …and recv still never goes back (last_recv recovered from the stored batches)");
  a = await s.ask({ t: "clear", doc: dl, expect_head: p.head.seq ? { epoch: 1, seq: p.head.seq } : p.head, root: { patches: [{ cseq: 1, id: pid(3000, "client2aLR"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  p = await s.ask({ t: "pull", doc: dl, epoch: 2, after: 0 });
  ok(p?.items.length === 1 && verify(dl, 2, p.items).chain === p.items[0].chain, "2a-i: its next clear starts a chained epoch");
  // CORR-SYNC12-1: a real old schema (no `chain` column) whose first request on an instance is refused: the
  // migration commits on its own, before the request's transaction, so the refusal can't roll it back
  const d3 = "c4a1200000a3", M = "client2aMM";
  a = await s.ask(batch(d3, 1, [[1, pid(100, M), [], "m1"]], { kind: "board" }));
  a = await s.ask(batch(d3, 1, [[2, pid(200, M), [pid(100, M)], "m2"]]));
  p = await s.ask({ t: "pull", doc: d3, epoch: 1, after: 0 });
  const recvBefore = p.items[1].recv;
  await docOf(d3).testForgetChain({ dropColumn: true });
  a = await s.ask(batch(d3, 2, [[3, pid(300, M), [pid(200, M)], "m3"]]));
  ok(a?.t === "error" && a.code === "epoch", "CORR-SYNC12-1: (the old-schema document's first request is refused: another epoch)");
  p = await s.ask({ t: "pull", doc: d3, epoch: 1, after: 0 });
  ok(p?.t === "batches" && p.items.length === 2 && p.items.every((it) => it.chain === null && Number.isSafeInteger(it.recv)), "CORR-SYNC12-1: then a valid pull on the same instance works (the migration committed): " + JSON.stringify(p?.t === "batches" ? p.items.length : p));
  a = await s.ask(batch(d3, 1, [[3, pid(300, M), [pid(200, M)], "m3"]]));
  ok(a?.t === "ack" && a.batch.seq === 3 && a.batch.head.chain === null, "CORR-SYNC12-1: …and a valid write: stored, chain null in the old epoch: " + JSON.stringify(a?.batch ?? a));
  p = await s.ask({ t: "pull", doc: d3, epoch: 1, after: 2 });
  ok(p?.items.length === 1 && p.items[0].recv >= recvBefore, "CORR-SYNC12-1: …with last_recv recovered from the stored batches (recv never goes back)");
  p = await s.ask({ t: "pull", doc: d3, epoch: 1, after: 0, upto: 3 });
  ok(p?.t === "batches" && p.items.length === 3, "CORR-SYNC12-1: …and upto reads it");
  // the same with a refused pull first, on a fresh instance's view of the old schema
  await docOf(d3).testForgetChain({ dropColumn: true });
  p = await s.ask({ t: "pull", doc: d3, epoch: 1, after: 0, upto: 9 });
  ok(p?.t === "error" && p.code === "invalid", "CORR-SYNC12-1: (an old-schema document's first request is a refused pull)");
  a = await s.ask(batch(d3, 1, [[4, pid(400, M), [pid(300, M)], "m4"]]));
  ok(a?.t === "ack" && a.batch.seq === 4, "CORR-SYNC12-1: …then a valid write on the same instance works");
  // an empty epoch on the old schema: the migration seeds its chain, so its first batch is chained
  const d4 = "c4a1200000a4", NN = "client2aNN";
  a = await s.ask(batch(d4, 1, [[1, pid(100, NN), [pid(50, "client2aZZ")], "n1"]], { kind: "board" }));
  ok(a?.t === "error" && a.code === "order", "CORR-SYNC12-1: (a new document's first batch is refused; the document exists with an empty epoch)");
  await docOf(d4).testForgetChain({ dropColumn: true });
  a = await s.ask(batch(d4, 2, [[1, pid(100, NN), [], "n1"]]));
  ok(a?.t === "error" && a.code === "epoch", "CORR-SYNC12-1: (its first request after is refused)");
  a = await s.ask(batch(d4, 1, [[1, pid(100, NN), [], "n1"]]));
  p = await s.ask({ t: "pull", doc: d4, epoch: 1, after: 0 });
  v = verify(d4, 1, p?.items ?? []);
  ok(a?.t === "ack" && p?.items.length === 1 && v.chain === p.items[0].chain && v.chain === a.batch.head.chain, "CORR-SYNC12-1: an empty old-schema epoch gets the seed: its first batch chains from it: " + JSON.stringify(v));
  s.ws.close();
  s2.ws.close();
}

// ---- slice 2, stage 2a-ii: the document's whole budget (plan-sync-slice2-r9 §5.7), and the account's hold of the
// whole charge (sync-server §6.1). The charges are recomputed here from r9's table, independently of web/cloud/sync/charge.ts.
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docOf = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(A)}:${doc}`));
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(A)));
  const s = await socket(sa);
  await hello(s, dev1);
  // (the account's batch rate is per account and A has sent so many by now that one more or none may be left: every
  // batch below goes through this)
  const askR = (m) => askRate(s, m);
  const X = "client2bXX", Y = "client2bYY";
  const db1 = "c4a1200000b1";
  const envOf = (m) => m.patches;
  let m = batch(db1, 1, [[1, pid(100, X), [], "hello"], [2, pid(200, X), [pid(100, X)], "world!"]], { kind: "notebook" });
  let a = await askR(m);
  const c1 = rowC(envOf(m), 11) + rangeC([pid(100, X), pid(200, X)]) + clientsC(X, "session:" + dev1, pid(200, X));
  let rc = await recountOf(docOf(db1));
  ok(a?.t === "ack" && rc.do_bytes === META + c1 && rc.total === rc.do_bytes && rc.recount === rc.do_bytes, "2a-ii: a new document: meta's 4 KiB + the batch row + its ranges row + its clients row: " + JSON.stringify({ rc, want: META + c1 }));
  let ins = await acct.inspect({ doc: db1 });
  ok(Number(ins?.doc?.bytes) === rc.total, "2a-ii: the account records the document's total from the answer: " + JSON.stringify(ins?.doc));
  // an existing client: no second clients row; a new client: one
  m = batch(db1, 1, [[3, pid(300, X), [pid(200, X)], "x3"], [1, pid(400, Y), [pid(300, X)], "y1"]]);
  a = await askR(m);
  const c2 = rowC(envOf(m), 4) + rangeC([pid(300, X)]) + rangeC([pid(400, Y)]) + clientsC(Y, "session:" + dev1, pid(400, Y));
  rc = await recountOf(docOf(db1));
  ok(a?.t === "ack" && rc.do_bytes === META + c1 + c2 && rc.recount === rc.do_bytes, "2a-ii: a batch of an existing and a new client: two ranges rows, one clients row: " + JSON.stringify({ rc, want: META + c1 + c2 }));
  // a mixed resend: charged for its stored subset only
  m = batch(db1, 1, [[3, pid(300, X), [pid(200, X)], "x3"], [4, pid(500, X), [pid(400, Y)], "x4"]]);
  a = await askR(m);
  const c3 = rowC([m.patches[1]], 2) + rangeC([pid(500, X)]);
  rc = await recountOf(docOf(db1));
  ok(a?.batch?.new === 1 && rc.do_bytes === META + c1 + c2 + c3 && rc.recount === rc.do_bytes, "2a-ii: a mixed resend is charged its stored subset: " + JSON.stringify({ rc, want: META + c1 + c2 + c3 }));
  // the account holds the WHOLE charge before the forward: held while the document is gated, released once
  const d = docOf(db1);
  m = batch(db1, 1, [[5, pid(600, X), [pid(500, X)], "x5-held"]]);
  // (held as a legacy document charges a clients row: the account doesn't know the schema, 2b-2)
  const hold = rowC(m.patches, 7) + rangeC([pid(600, X)]) + clientsC(X, "session:" + dev1, pid(600, X), true);
  await acct.testGateAlarm({ on: true });
  await d.testFreezeExpiry({ on: true });
  await d.hold({ name: `before:${pid(600, X)}` });
  const pending = askR(m);
  await waitsAt(d, `before:${pid(600, X)}`);
  let bg = await acct.budget();
  ok(bg.holds === 1 && bg.held === hold, "2a-ii: while the document holds the batch, the account holds its whole charge (row + ranges + a clients row): " + JSON.stringify({ held: bg.held, holds: bg.holds, want: hold }));
  await d.open({ name: `before:${pid(600, X)}` });
  a = await pending;
  await d.testFreezeExpiry({ on: false });
  await acct.testGateAlarm({ on: false });
  bg = await acct.budget();
  rc = await recountOf(d);
  ok(a?.t === "ack" && bg.holds === 0 && bg.held === 0 && Number((await acct.inspect({ doc: db1 }))?.doc?.bytes) === rc.total, "2a-ii: answered: the hold is gone and the total replaced it, once: " + JSON.stringify(bg));
  // a document at its cap: refused `limit doc_bytes` before anything is written; the hold given back
  // (each call below that passes rc on is skipped when there was no document to recount: that check has already failed)
  if (rc !== NO_RECOUNT) await d.testSetCaps({ do_bytes: rc.do_bytes + 100, total: 1 << 30 });
  a = await askR(batch(db1, 1, [[6, pid(700, X), [pid(600, X)], "x".repeat(200)]]));
  bg = await acct.budget();
  const rc2 = await recountOf(d);
  ok(a?.t === "error" && a.code === "limit" && a.detail?.limit === "doc_bytes", "2a-ii: over the cap: `limit doc_bytes`: " + JSON.stringify(a));
  ok(rc2.do_bytes === rc.do_bytes && rc2.recount === rc.do_bytes && bg.holds === 0 && bg.held === 0, "2a-ii: …nothing written, and the hold given back exactly once: " + JSON.stringify({ rc2, bg }));
  if (rc !== NO_RECOUNT) await d.testSetCaps({ do_bytes: 1 << 30, total: rc.total + 100 });
  a = await askR(batch(db1, 1, [[6, pid(700, X), [pid(600, X)], "x".repeat(200)]]));
  ok(a?.t === "error" && a.code === "limit" && a.detail?.limit === "doc_bytes", "2a-ii: over the total's cap: refused the same way: " + JSON.stringify(a));
  await d.testSetCaps(null);
  a = await askR(batch(db1, 1, [[6, pid(700, X), [pid(600, X)], "x".repeat(200)]]));
  ok(a?.t === "ack", "2a-ii: the same batch under the caps commits: " + JSON.stringify(a?.batch ?? a));
  // a malformed batch is refused before any hold (fail closed): nothing held
  const badm = batch(db1, 1, [[7, pid(800, X), [pid(700, X)], "z"]]);
  badm.patches[0].size = 5;
  a = await askR(badm);
  bg = await acct.budget();
  ok(a?.t === "error" && a.code === "invalid" && bg.holds === 0 && bg.held === 0, "2a-ii: a malformed batch is refused, holding nothing: " + JSON.stringify({ a, bg }));
  // clear: the old epoch is retired, its rows still charged; the root charged with them (2b-4: the alarm then deletes
  // the old rows in steps, below)
  rc = await recountOf(d);
  const p0 = await s.ask({ t: "pull", doc: db1, epoch: 1, after: 0 });
  a = await resendExpired(() => s.ask({ t: "clear", doc: db1, expect_head: { epoch: 1, seq: p0.head.seq }, root: { patches: [{ cseq: 1, id: pid(3000, "client2bRR"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } }));
  // The alarm can lower both totals between RPCs. Read the account first, then the document
  // it reports on, so a newer account total is never compared to an older, larger recount.
  const acctAfter = Number((await acct.inspect({ doc: db1 }))?.doc?.bytes);
  rc = await recountOf(d);
  const rootC = rowC([{ cseq: 1, id: pid(3000, "client2bRR"), parents: [], size: 4 }], 4) + rangeC([pid(3000, "client2bRR")]) + clientsC("client2bRR", "session:" + dev1, pid(3000, "client2bRR"));
  ok(a?.t === "ack" && rc.recount === rc.do_bytes && rc.do_bytes >= META + rootC && acctAfter >= rc.total, "2a-ii: after clear: meta + the releases + the root, recounted; the account's figure is the answer's, never below the document's (its alarm drains the releases without a new head): " + JSON.stringify({ rc, rootC, acctAfter, pulled: p0?.items?.length }));
  // (the alarm's deletion of the old epoch, and its releases handed back, run to their end before the totals are read)
  ok(await until(async () => { const r = await d.testRetired(); return r.retired.length === 0 && r.releases === 0; }), "2b-4: (the cleared epoch deleted by the alarm's steps)");
  const drained = await recountOf(d);
  ok(drained.recount === drained.do_bytes && await until(async () => Number((await acct.inspect({ doc: db1 }))?.doc?.bytes) === drained.total), "2a-ii: the alarm reports the drained total before another batch");
  a = await askR(batch(db1, 2, [[2, pid(3100, "client2bRR"), [pid(3000, "client2bRR")], "r2"]]));
  rc = await recountOf(d);
  ok(a?.t === "ack" && rc.recount === rc.do_bytes && Number((await acct.inspect({ doc: db1 }))?.doc?.bytes) === rc.total, "2a-ii: …and the next batch's answer makes them equal again: " + JSON.stringify({ rc, a: a?.batch ?? a }));
  // a session's fence and its row are charged, and recount agrees
  await d.fenceSession({ session: "f".repeat(64), expires: Date.now() + 3_600_000, keepOpen: true });
  const rc3 = await recountOf(d);
  ok(rc3.do_bytes === rc.do_bytes && rc3.recount === rc3.do_bytes, "2a-ii: a session fence row sits in the document's fixed fence reserve: the totals don't move (LIMIT-PR13-1): " + JSON.stringify(rc3));
  await d.fenceSession({ session: "f".repeat(64), expires: Date.now() + 7_200_000, keepOpen: true });
  ok((await recountOf(d)).do_bytes === rc3.do_bytes, "2a-ii: …nor a renewed one");
  // a document made before §5.7: its totals are counted once from its rows
  await d.testForgetChain({ totals: true });
  ok((await d.testRecountPages({ pages: 10 })) === true, "2a-ii: (its paged recount finishes)");
  const rc4 = await recountOf(d);
  ok(rc4.do_bytes === rc3.do_bytes && rc4.recount === rc4.do_bytes, "2a-ii: a document without totals gets them recounted from its rows: " + JSON.stringify(rc4));
  s.ws.close();
}

// ---- #13's fix round: totals ordered by revision (CORR-SYNC13-1/2), a new document's charge held (CORR-SYNC13-3,
// LIMIT-PR13-3), fences in a fixed reserve (LIMIT-PR13-1), and the paged legacy recount (LIMIT-PR13-2)
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docOf = (owner, doc) => docNs.get(docNs.idFromName(`doc:${hashOf(owner)}:${doc}`));
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(A)));
  const s = await socket(sa);
  await hello(s, dev1);
  const askR = (m) => askRate(s, m);
  // CORR-SYNC13-2: the account installs a total only by a newer revision, at any head; stale ones change nothing
  const dr = "c4a1200000c1", R = "client2cRR";
  let a = await askR(batch(dr, 1, [[1, pid(100, R), [], "r1"]], { kind: "board" }));
  let rc = await recountOf(docOf(A, dr));
  let row = (await acct.inspect({ doc: dr }))?.doc;
  ok(a?.t === "ack" && a.batch.total_rev === undefined && Number(row?.bytes) === rc.total, "CORR-SYNC13-2: (a document's first batch; the account has its total)");
  // (each call below that passes rc on is skipped when there was no document to recount: that check has already failed)
  if (rc !== NO_RECOUNT) await acct.noteTotal({ doc: dr, head: { epoch: 1, seq: 1 }, total: rc.total + 500, total_rev: rc.total_rev + 1 });
  row = (await acct.inspect({ doc: dr }))?.doc;
  ok(Number(row?.bytes) === rc.total + 500, "CORR-SYNC13-2: a newer revision at the same head lands (up)");
  if (rc !== NO_RECOUNT) await acct.noteTotal({ doc: dr, head: { epoch: 1, seq: 1 }, total: rc.total - 100, total_rev: rc.total_rev + 2 });
  ok(Number((await acct.inspect({ doc: dr }))?.doc?.bytes) === rc.total - 100, "CORR-SYNC13-2: …and down");
  if (rc !== NO_RECOUNT) await acct.noteTotal({ doc: dr, head: { epoch: 1, seq: 1 }, total: 999_999, total_rev: rc.total_rev + 1 });
  if (rc !== NO_RECOUNT) await acct.noteTotal({ doc: dr, head: { epoch: 1, seq: 1 }, total: 999_999, total_rev: rc.total_rev + 2 });
  ok(Number((await acct.inspect({ doc: dr }))?.doc?.bytes) === rc.total - 100, "CORR-SYNC13-2: a late (reordered) or replayed report at an older or equal revision changes nothing");
  // (the document's own answers pass the injected revisions: the first one past them sets the true total)
  const injected = rc.total_rev + 2;
  let k = 1;
  do {
    k++;
    a = await askR(batch(dr, 1, [[k, pid(100 + 50 * k, R), [pid(100 + 50 * (k - 1), R)], "r" + k]].map((p, i) => (k === 2 ? [2, pid(200, R), [pid(100, R)], "r2"] : p))));
    rc = await recountOf(docOf(A, dr));
  } while (a?.t === "ack" && rc.total_rev <= injected && k < 6);
  ok(a?.t === "ack" && Number((await acct.inspect({ doc: dr }))?.doc?.bytes) === rc.total, "CORR-SYNC13-2: the next answer, a newer revision, sets the true total: " + JSON.stringify({ rc, bytes: (await acct.inspect({ doc: dr }))?.doc?.bytes }));
  // CORR-SYNC13-2: a release drain moves the total without a head; the document reports it
  a = await askR({ t: "clear", doc: dr, expect_head: { epoch: 1, seq: k }, root: { patches: [{ cseq: 1, id: pid(3000, "client2cRT"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(a?.t === "ack", "CORR-SYNC13-2: (cleared: releases pending)");
  ok(await until(async () => { const r = await docOf(A, dr).testRecount(); return Number((await acct.inspect({ doc: dr }))?.doc?.bytes) === r?.total && r?.recount === r?.do_bytes; }), "CORR-SYNC13-2: after the release drain (no new head), the document's report makes the account's figure equal its total");
  // CORR-SYNC13-1 + LIMIT-PR13-2: a legacy document, counted in pages (an abort between them), never reports 0
  const dg = "c4a1200000c2", G2 = "client2cGG";
  a = await askR(batch(dg, 1, [[1, pid(100, G2), [], "g1"]], { kind: "board" }));
  const dgo = docOf(A, dg);
  await dgo.testSeedLegacy({ n: 1300 });
  await dgo.testForgetChain({ totals: true });
  let pg = await dgo.testRecountPages({ pages: 1 });
  rc = await recountOf(dgo);
  ok(pg === false && rc.counting === true, "LIMIT-PR13-2: a 1,300-batch legacy history isn't counted in one page");
  await dgo.testAbort().catch(() => {});
  a = await askR(batch(dg, 1, [[2, pid(200, G2), [pid(100, G2)], "g2"]]));
  ok(a?.t === "error" && a.code === "busy" && a.detail?.retry_after > 0, "LIMIT-PR13-2: while it is counted, a write answers busy with retry_after: " + JSON.stringify(a));
  ok(await until(async () => (await docOf(A, dg).testRecount())?.counting === false, 30_000), "LIMIT-PR13-2: after an abort, the count resumes from its cursor and finishes (the alarm continues it)");
  rc = await recountOf(docOf(A, dg));
  ok(rc.do_bytes === rc.recount && rc.do_bytes > META + 1300 * (192 + 64 + 32 + 160 + 16), "LIMIT-PR13-2: the paged total equals the whole recount: " + JSON.stringify(rc));
  ok(await until(async () => Number((await acct.inspect({ doc: dg }))?.doc?.bytes) === rc.total), "CORR-SYNC13-1: the account gets the counted total (the document reports it), never 0");
  a = await askR(batch(dg, 1, [[2, pid(200, G2), [pid(100, G2)], "g2"]]));
  ok(a?.t === "ack" && a.batch.total_rev === undefined, "LIMIT-PR13-2: writes go again once counted");
  // CORR-SYNC13-1: a legacy document's lost answer is settled by info() with its counted total, never 0
  const lost = LOSE;
  // (A's synced data was purged by earlier cases, so the document is made again first; every answer of it is lost)
  await askR(batch(lost, 1, [[1, pid(50, "clientLOS3"), [], "made again"]], { kind: "board" }));
  ok(await until(async () => (await acct.budget()).holds === 0), "CORR-SYNC13-1: (the document made again; its lost answer settled)");
  await docOf(A, lost).testForgetChain({ totals: true });
  const lr = await askR(batch(lost, 1, [[2, pid(60, "clientLOS3"), [pid(50, "clientLOS3")], "lost again"]]));
  ok(lr?.code === "busy", "CORR-SYNC13-1: (an answer lost, on a document whose totals were forgotten): " + JSON.stringify(lr));
  ok(await until(async () => { const b = await acct.budget(); const r = await docOf(A, lost).testRecount(); return b.holds === 0 && Number((await acct.inspect({ doc: lost }))?.doc?.bytes) === r?.total && r?.total > 0; }), "CORR-SYNC13-1: the alarm's info() counts first, then its total replaces the hold");
  // charges "4", the floor through HEADROOM: a v3 document counted under "3" (its floor 13 pages exactly; at the 8
  // fence rows here, the DEV probe of 781b074b measured 0.972) is counted again on its first request, and its account
  // gets the corrected total; after that it is counted, and stays exact
  const dv = "c4a1200000c9", GV = "client2cVV";
  a = await askR(batch(dv, 1, [[1, pid(100, GV), [], "v1"]], { kind: "board" }));
  const dvo = docOf(A, dv);
  const v4 = await dvo.testRecount();
  await dvo.testChargesV3();
  rc = await recountOf(dvo);
  ok(v4 && !v4.counting && rc.counting === true && rc.do_bytes === v4.do_bytes - (FLOOR14 - 13 * 4096) && rc.recount === v4.do_bytes,
    "charges 4: (a document as charges 3 counted it: 7,757 B under its recount, and not counted under 4): " + JSON.stringify({ v4, rc }));
  a = await askR(batch(dv, 1, [[2, pid(200, GV), [pid(100, GV)], "v2"]]));
  ok(await until(async () => (await docOf(A, dv).testRecount())?.counting === false, 30_000), "charges 4: its first request counts it again");
  rc = await recountOf(docOf(A, dv));
  ok(rc.do_bytes === rc.recount && rc.total === rc.do_bytes && rc.total_rev > v4.total_rev && rc.do_bytes >= META, "charges 4: counted again, its totals are its recount with the corrected floor: " + JSON.stringify(rc));
  ok(await until(async () => Number((await acct.inspect({ doc: dv }))?.doc?.bytes) === rc.total), "charges 4: the account gets the corrected total (the document reports it)");
  const sv = await docOf(A, dv).testSize();
  ok(sv.databaseSize + 4096 <= 0.95 * sv.do_bytes, "charges 4: the upgraded document, with DEV's extra page, is within 0.95: " + JSON.stringify(sv));
  a = await askR(batch(dv, 1, [[3, pid(300, GV), [pid(200, GV)], "v3"]]));
  rc = await recountOf(docOf(A, dv));
  ok(a?.t === "ack" && !rc.counting && rc.do_bytes === rc.recount, "charges 4: once: the next write is an ordinary one, and the totals stay exact: " + JSON.stringify({ rc, a, closed: s.closed }));
  // CORR-38-REV-A-1: a recount charges "3"'s code left in progress (no charges version; its acc holding the floors of
  // then) is counted again from the start under "4", once, in both schemas; progress made under "4" survives a restart
  for (const [dp, legacy] of [["c4a1200000ca", false], ["c4a1200000cb", true]]) {
    const what = legacy ? "legacy" : "new", GP = legacy ? "client2cLP" : "client2cNP";
    if (legacy) await docOf(A, dp).testLegacySchema();
    a = await askR(batch(dp, 1, [[1, pid(100, GP), [], "p1"]], { kind: "board" }));
    let dpo = docOf(A, dp);
    ok((await dpo.testSize())?.legacy === legacy, `CORR-38-REV-A-1 (${what}): (the ${what} schema)`);
    await dpo.testSeedLegacy({ n: 1300 });
    await dpo.testForgetChain({ totals: true });
    const p1 = await dpo.testRecountPages({ pages: 1 });
    ok(p1 === false && (await dpo.testRecountV3()) === true, `CORR-38-REV-A-1 (${what}): (a recount one page in, as charges 3's code left it)`);
    const s0 = await dpo.testRecountState();
    const rev0 = (await recountOf(dpo)).total_rev;
    ok(s0 && s0.charges === undefined, `CORR-38-REV-A-1 (${what}): (its progress has no charges version): ` + JSON.stringify(s0));
    // (two pages under "4": the old progress is dropped, the count starts again with the corrected floor)
    await dpo.testRecountPages({ pages: 1 });
    await dpo.testRecountPages({ pages: 1 });
    const s1 = await dpo.testRecountState();
    ok(s1 && s1.charges === "4", `CORR-38-REV-A-1 (${what}): the progress is kept under charges 4: ` + JSON.stringify(s1));
    // (a restart: the progress under "4" is resumed, never started again; the alarm may only have moved it on)
    await dpo.testAbort().catch(() => {});
    dpo = docOf(A, dp);
    const s2 = await dpo.testRecountState();
    const order = ["batches", "ranges", "clients"];
    const atOrPast = (x, y) => order.indexOf(x.phase) > order.indexOf(y.phase) || (x.phase === y.phase && (typeof x.after === "number" ? x.after >= y.after : String(x.after) >= String(y.after)));
    ok(s2 === null || (s2.charges === "4" && atOrPast(s2, s1)), `CORR-38-REV-A-1 (${what}): after a restart, the progress under 4 resumes where it was: ` + JSON.stringify({ s1, s2 }));
    ok(await until(async () => (await docOf(A, dp).testRecountPages({ pages: 1 })) === true, 30_000), `CORR-38-REV-A-1 (${what}): the count finishes`);
    rc = await docOf(A, dp).testRecount();
    ok(rc && !rc.counting && rc.do_bytes === rc.recount && rc.total === rc.do_bytes && rc.total_rev > rev0,
      `CORR-38-REV-A-1 (${what}): its totals are exactly its recount under 4, with the corrected floor: ` + JSON.stringify(rc));
    // (the seam finished the count outside a request, so nothing answered the account: the alarm reports report_pending)
    await docOf(A, dp).testArmAlarm();
    ok(await until(async () => Number((await acct.inspect({ doc: dp }))?.doc?.bytes) === rc.total), `CORR-38-REV-A-1 (${what}): the account gets the corrected total`);
  }
  // CORR-38-R3-REV-A-1: a short recount finished inside a request that is then refused (a batch for an epoch the
  // document isn't at): the answer carries no total, so the alarm armed by the count reports it, with no later request
  for (const [dr, legacy] of [["c4a1200000cc", false], ["c4a1200000cd", true]]) {
    const what = legacy ? "legacy" : "new", GR = legacy ? "client2cLR" : "client2cNR";
    if (legacy) await docOf(A, dr).testLegacySchema();
    a = await askR(batch(dr, 1, [[1, pid(100, GR), [], "r1"]], { kind: "board" }));
    const dro = docOf(A, dr);
    ok((await dro.testSize())?.legacy === legacy, `CORR-38-R3-REV-A-1 (${what}): (the ${what} schema)`);
    // (the account holds the document's charges-3 total, told as charges 3's code would have; no alarm is armed for it,
    // since the alarm would count the document again first)
    await dro.testChargesV3({ report: true });
    const r3 = await recountOf(dro);
    // (not when there was no document to recount: that check has already failed, and its NaNs aren't passed on)
    if (r3 !== NO_RECOUNT) await acct.noteTotal({ doc: dr, head: { epoch: 1, seq: 1 }, total: r3.total, total_rev: r3.total_rev });
    ok(r3.counting && Number((await acct.inspect({ doc: dr }))?.doc?.bytes) === r3.total, `CORR-38-R3-REV-A-1 (${what}): (the account holds the charges-3 total): ` + JSON.stringify(r3));
    a = await askR(batch(dr, 7, [[2, pid(200, GR), [pid(100, GR)], "r2"]]));
    rc = await recountOf(docOf(A, dr));
    ok(a?.t === "error" && !rc.counting && rc.do_bytes === rc.recount && rc.total === r3.recount && rc.total > r3.total,
      `CORR-38-R3-REV-A-1 (${what}): the refused request counted it again, with the corrected floor: ` + JSON.stringify({ a, rc }));
    // (no later request, no test alarm: only the one the count armed)
    ok(await until(async () => Number((await acct.inspect({ doc: dr }))?.doc?.bytes) === rc.total), `CORR-38-R3-REV-A-1 (${what}): the account still gets the corrected total`);
  }
  // LIMIT-PR13-1: fences live in the fixed reserve: they never move the totals; past the rows' cap, fail closed
  const df = "c4a1200000c3";
  // (the block's document is made by its first batch, sent again only if its call expired; under load it can go
  // unanswered, and then the block fails here, saying what came, rather than reading a document that isn't there)
  a = await askR(batch(df, 1, [[1, pid(100, "client2cFF"), [], "f1"]], { kind: "board" }));
  const dfo = docOf(A, df);
  const before = await dfo.testRecount();
  ok(a?.t === "ack" && before !== null, "LIMIT-PR13-1: (the block's document is made: " + JSON.stringify({ a, before }).slice(0, 400) + ")");
  if (a?.t === "ack" && before !== null) {
    for (let i = 0; i < 8; i++) await dfo.fenceSession({ session: (i.toString(16) + "e").repeat(32).slice(0, 64), expires: Date.now() + 3_600_000, keepOpen: true });
    let after = await dfo.testRecount();
    ok(after?.do_bytes === before.do_bytes && after?.total_rev === before.total_rev && after?.recount === after?.do_bytes, "LIMIT-PR13-1: 8 session fences (the cap) sit in the reserve: the totals don't move");
    // (an attach with a ticket minted before the overflow is refused; one minted after it, past the margin, attaches)
    const tBefore = await s.ask({ t: "ticket", doc: df });
    await dfo.fenceSession({ session: "9e".repeat(32), expires: Date.now() + 3_600_000, keepOpen: true });
    after = await dfo.testRecount();
    ok(after?.do_bytes === before.do_bytes, "LIMIT-PR13-1: a 9th session fence overflows: no row, no charge");
    const att = (ticket) => socket(sa, SITE, `/api/sync/v1/doc/${hashOf(A)}/${df}?ticket=${ticket}`);
    const r1 = await att(tBefore?.ticket);
    ok(tBefore?.ticket && r1.status === 403, "LIMIT-PR13-1: after the overflow, a ticket minted before it doesn't attach: " + JSON.stringify({ status: r1.status, tBefore }));
    await new Promise((r) => setTimeout(r, 250));
    const tAfter = await s.ask({ t: "ticket", doc: df });
    const r2 = await att(tAfter?.ticket);
    ok(tAfter?.ticket && r2.status === 101, "LIMIT-PR13-1: a ticket minted after it (past the margin) attaches: " + JSON.stringify({ status: r2.status }));
    if (r2.status === 101) r2.ws.close();
    // (grants: past the fenced rows' cap, every grant write is refused until the overflowing fences expire)
    await dfo.fence({ ids: Array.from({ length: 9 }, (_, i) => ({ id: "adm" + i, expires: Date.now() + 60_000 })) });
    after = await dfo.testRecount();
    const gw = await dfo.batch({ account: A, writer: "grant:zz", author: "agent:x", device: "x", pin_expires: Date.now() + 60_000, fgen: { client2cGW: 0 }, admit: { id: "adm-fresh", expires: Date.now() + 60_000 }, batch: { doc: df, epoch: 1, patches: [{ cseq: 1, id: pid(900, "client2cGW"), parents: [pid(100, "client2cFF")], size: 1 }], body: new Uint8Array([120]) } });
    ok(after?.do_bytes === before.do_bytes && gw?.error?.code === "forbidden", "LIMIT-PR13-1: 9 grant fences (one over the cap): no charge, and any grant's write is refused, fail closed: " + JSON.stringify(gw));
  }
  s.ws.close();
}

// CORR-SYNC13-3 / LIMIT-PR13-3: a new document's charge is HELD before it is made: of two creations with room for one,
// exactly one goes; a refused creation holds nothing and leaves no row
{
  await setPlan(N13, sync(META + 3000, 1 << 20));
  const st = await signIn(N13);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "(N13: sync on, room for one new document and a small batch)");
  const acct6 = acctNs.get(acctNs.idFromName("acct:" + hashOf(N13)));
  const s6 = await socket(st);
  await hello(s6, dev1);
  // (2b-3: a document is made by its first claim, r9 §5.8: so two first claims, at once)
  const [x, y] = await Promise.all([
    s6.ask({ t: "doc_claim", doc: "c4a12000d001", epoch: 1, client: "client2dXX" }),
    s6.ask({ t: "doc_claim", doc: "c4a12000d002", epoch: 1, client: "client2dYY" }),
  ]);
  const okN = [x, y].filter((a) => a?.t === "ack").length;
  const b6 = await acct6.budget();
  ok(okN === 1 && [x, y].some((a) => a?.code === "storage_full" || a?.code === "busy"), "CORR-SYNC13-3: two new documents at once with room for one: exactly one is made: " + JSON.stringify([x?.code ?? x?.t, y?.code ?? y?.t]));
  ok(b6.holds === 0 && b6.held === 0 && b6.documents <= META + 3000 + 1000, "CORR-SYNC13-3: …nothing left held, and the documents within the claim's ceiling: " + JSON.stringify(b6));
  const refusedDoc = [["c4a12000d001", x], ["c4a12000d002", y]].find(([, a]) => a?.t !== "ack")?.[0];
  const refusedRow = (await acct6.inspect({ doc: refusedDoc }))?.doc;
  ok(refusedDoc && refusedRow == null, "CORR-SYNC13-3: the refused creation left no docs row (it can be made later): " + JSON.stringify(refusedRow));
  s6.ws.close();
}

// CORR-SYNC13-4: an account made before docs.total_rev, whose new document's init is refused (its call expired, a
// known refusal): the cleanup migrates first, so nothing stays held, the placeholder row goes, and a retry makes it
{
  await setPlan(N14, sync(1 << 20, 1 << 20));
  const st = await signIn(N14);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "(N14: sync on)");
  const acct7 = acctNs.get(acctNs.idFromName("acct:" + hashOf(N14)));
  const docNs7 = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const s7 = await socket(st);
  await hello(s7, dev1);
  await acct7.testDocsLegacy();
  const dl = "c4a12000e001";
  const dObj = docNs7.get(docNs7.idFromName(`doc:${hashOf(N14)}:${dl}`));
  // (2b-3: its first claim makes it; then its first batch)
  const first = { t: "doc_claim", doc: dl, epoch: 1, client: "client2eLL" };
  // (its init held past the call's expiry: the document refuses it, "this call expired")
  await dObj.hold({ name: `init:${dl}` });
  const pending = s7.ask(first);
  await waitsAt(dObj, `init:${dl}`);
  await dObj.testFreezeExpiry({ on: true, at: Date.now() + 1001 });
  await dObj.open({ name: `init:${dl}` });
  const a1 = await pending;
  ok(a1?.t === "error" && callExpired(a1), "CORR-SYNC13-4: (a legacy account's new document: its init is refused, expired): " + JSON.stringify(a1));
  const b1 = await acct7.budget();
  const row1 = (await acct7.inspect({ doc: dl }))?.doc;
  ok(b1.holds === 0 && b1.held === 0 && row1 == null, "CORR-SYNC13-4: …nothing stays held and the placeholder row is gone (the cleanup didn't roll back): " + JSON.stringify({ holds: b1.holds, held: b1.held, row1 }));
  await dObj.testFreezeExpiry({ on: false });
  const a2c = await s7.ask(first);
  const a2 = await s7.ask(batch(dl, 1, [[1, pid(1, "client2eLL"), [], "legacy"]], { kind: "board" }));
  const b2 = await acct7.budget();
  const row2 = (await acct7.inspect({ doc: dl }))?.doc;
  ok(a2c?.t === "ack" && a2?.t === "ack" && a2.batch.seq === 1, "CORR-SYNC13-4: …and the retried claim makes the document, and its batch goes: " + JSON.stringify({ a2c, a2: a2?.batch ?? a2 }));
  ok(b2.holds === 0 && b2.held === 0 && Number(row2?.bytes) > 0, "CORR-SYNC13-4: …accounted once, with nothing held: " + JSON.stringify({ holds: b2.holds, held: b2.held, row2 }));
  s7.ws.close();
}

// ---- S07: a write in flight when its session is signed out is not committed. Held at the document (its test gate)
// after the account object's checks passed and the forward left, the session is signed out through /auth/logout, then
// the write goes on: the document refuses it (the revoke fenced it there), and nothing of it is stored. Once each for
// an account socket's batch, a document socket's batch and a clear; another session of the account checks the result
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const docOf = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(FN)}:${doc}`));
  const acctF = acctNs.get(acctNs.idFromName("acct:" + hashOf(FN)));
  const keep = await signIn(FN);
  ok((await post(keep, "/api/sync/v1/enable", {})).status === 200, "(S07: sync on for the account)");
  const k = await socket(keep);
  await hello(k, "fence-keep-0001");
  const signOut = async (session) => (await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: session, origin: SITE } })).status;
  const sendBig = (m) => askRate(k, m);
  const ids = async (doc) => {
    const r = await k.ask({ t: "pull", doc, epoch: 1, after: 0 }, { wait: 15_000 });
    return r?.t === "batches" ? r.items.flatMap((it) => it.patches.map((e) => e.id)) : null;
  };
  const blobF = Buffer.from("a blob of S07's held batch");
  await put(keep, blobF);
  const refsF = async () => (await acctF.inspect({ sha256: sha(blobF) }))?.refs;

  // (an account socket's batch, with a blob)
  {
    const doc = "fe5c00000001";
    const s = await signIn(FN);
    const w = await socket(s);
    await hello(w, "fence-acct-0001");
    await askRate(w, batch(doc, 1, [[1, pid(1, "clientFN01"), [], "seed"]], { kind: "board" }));
    const refs0 = await refsF();
    const held = pid(2, "clientFN01");
    await docOf(doc).hold({ name: `before:${held}` });
    const p = askRate(w, batch(doc, 1, [[2, held, [pid(1, "clientFN01")], "late", [sha(blobF)]]]));
    await waitsAt(docOf(doc), `before:${held}`);
    ok((await signOut(s)) === 200, "(S07: the batch's session signs out while the batch waits at its document)");
    await docOf(doc).open({ name: `before:${held}` });
    await p;
    const got = await ids(doc);
    const pins = (await acctF.inspect({ sha256: sha(blobF) }))?.pins ?? [];
    ok(got !== null && !got.includes(held) && got.length === 1, `an account socket's batch held across its session's sign-out is not committed: the document has only the seed (${JSON.stringify(got)})`);
    ok(await until(async () => (await refsF()) === refs0 && !((await acctF.inspect({ sha256: sha(blobF) }))?.pins ?? []).some((x) => String(x.ref).endsWith(held)), 5000), `and its blob's pin is gone, the blob's references as before (${JSON.stringify(pins)})`);
  }

  // (an account socket's batch whose session signs out before the forward leaves: held after the account object's
  // last await, before its checks; refused there, and the document never sees it)
  {
    const doc = "fe5c00000006";
    const s = await signIn(FN);
    const w = await socket(s);
    await hello(w, "fence-acct-0002");
    // (seeded by the other session: this session has forwarded nothing to this document, so no fence can reach it there,
    // and only the account object's own check can refuse the batch)
    await askRate(k, batch(doc, 1, [[1, pid(1, "clientFN06"), [], "seed"]], { kind: "board" }));
    const gateF = (on) => fetchAt(SITE, `/__test/gate?name=forward-checks&on=${on ? 1 : 0}`, { method: "POST" });
    // (its own patchflow client: the seed's belongs to the other session's device)
    const held = pid(2, "clientFN6B");
    await gateF(true);
    const p = askRate(w, batch(doc, 1, [[1, held, [pid(1, "clientFN06")], "late"]]));
    await new Promise((r) => setTimeout(r, 200));
    ok((await signOut(s)) === 200, "(S07: the batch's session signs out before its forward leaves)");
    await gateF(false);
    await p;
    const got = await ids(doc);
    ok(got !== null && !got.includes(held) && got.length === 1, `an account socket's batch whose session signed out before the forward is refused at the account object (${JSON.stringify(got)})`);
  }

  // (a document socket's batch)
  {
    const doc = "fe5c00000002";
    const s = await signIn(FN);
    const w = await socket(s);
    await hello(w, "fence-docs-0001");
    await askRate(w, batch(doc, 1, [[1, pid(1, "clientFN02"), [], "seed"]], { kind: "board" }));
    const t = await w.ask({ t: "ticket", doc });
    const d = await socket(s, SITE, `/api/sync/v1/doc/${hashOf(FN)}/${doc}?ticket=${t.ticket}`);
    ok(d.status === 101, "(S07: a document socket open)");
    const held = pid(2, "clientFN02");
    await docOf(doc).hold({ name: `before:${held}` });
    const p = askRate(d, batch(doc, 1, [[2, held, [pid(1, "clientFN02")], "late"]]));
    await waitsAt(docOf(doc), `before:${held}`);
    ok((await signOut(s)) === 200, "(S07: the document socket's session signs out while its batch waits)");
    await docOf(doc).open({ name: `before:${held}` });
    await p;
    const got = await ids(doc);
    ok(got !== null && !got.includes(held) && got.length === 1, `a document socket's batch held across its session's sign-out is not committed (${JSON.stringify(got)})`);
  }

  // (a clear)
  {
    const doc = "fe5c00000003";
    const s = await signIn(FN);
    const w = await socket(s);
    await hello(w, "fence-clr-00001");
    await askRate(w, batch(doc, 1, [[1, pid(1, "clientFN03"), [], "seed"]], { kind: "board" }));
    const root = pid(9, "clientFN03");
    await docOf(doc).hold({ name: `clear:${root}` });
    const p = w.ask({ t: "clear", doc, expect_head: { epoch: 1, seq: 1 }, root: { patches: [{ cseq: 1, id: root, parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
    await waitsAt(docOf(doc), `clear:${root}`);
    ok((await signOut(s)) === 200, "(S07: the clear's session signs out while the clear waits)");
    await docOf(doc).open({ name: `clear:${root}` });
    await p;
    const after = await k.ask({ t: "pull", doc, epoch: 1, after: 0 });
    ok(after?.t === "batches" && after.head?.epoch === 1 && after.items.length === 1, `a clear held across its session's sign-out is not committed: still epoch 1, its history kept (${JSON.stringify(after?.head)})`);
  }

  // (S07 P2: a pull reads from storage only the bodies it returns: seven batches of 690 KB (three 230 KB patches each),
  // a default pull returns the four that fit 4 MiB, says there's more, and has read exactly those four bodies, not the
  // seven it could have)
  {
    const doc = "fe5c00000005";
    const C5 = "clientFN05", B = 690_000;
    // (batch i: cseq 3i-2..3i, each patch's parent the one before it)
    const bigBatch = (i) => {
      const ps = [];
      for (let j = 3 * i - 2; j <= 3 * i; j++) ps.push([j, pid(j, C5), j === 1 ? [] : [pid(j - 1, C5)], Buffer.alloc(B / 3, 96 + i).toString()]);
      return batch(doc, 1, ps, i === 1 ? { kind: "board" } : {});
    };
    for (let i = 1; i <= 7; i++) {
      const r = await sendBig(bigBatch(i));
      ok(r?.t === "ack" && r.batch?.seq === i && r.batch.new === 3, `S07 P2: batch ${i} stored in full: ` + JSON.stringify(r)?.slice(0, 200));
    }
    const p = await k.ask({ t: "pull", doc, epoch: 1, after: 0 });
    const read = await docOf(doc).testPullRead();
    ok(p?.items?.length === 4 && p.more === true && p.items.map((it) => it.seq).join() === "1,2,3,4", `a pull of seven 690 KB batches returns the four that fit, in order, with more (${p?.items?.length}, more ${p?.more})`);
    ok(read?.rows === 4 && read.bodyBytes === 4 * B && read.sizingText === 0, `and it read only those four rows from storage: ${JSON.stringify(read)}, not the ${7 * B} body bytes of all seven`);
    const p2 = await k.ask({ t: "pull", doc, epoch: 1, after: 4 });
    const read2 = await docOf(doc).testPullRead();
    ok(p2?.items?.map((it) => it.seq).join() === "5,6,7" && p2.more === false && read2?.rows === 3 && read2.bodyBytes === 3 * B, `the next page: the other three, no more, three rows read (${JSON.stringify(read2)})`);
    const one = await k.ask({ t: "pull", doc, epoch: 1, after: 0, limit: 1 });
    const read1 = await docOf(doc).testPullRead();
    ok(one?.items?.length === 1 && one.more === true && read1?.rows === 1 && read1.bodyBytes === B, `limit 1: one item, more, one row read (${JSON.stringify(read1)})`);
  }

  // (S07 P2, envelopes: twelve batches whose envelopes are what's large (2,000 tiny patches each, 8 parents apiece,
  // about half a MB of envelope text a batch), a default pull returns the ones that fit and reads only those rows'
  // envelopes, not the twelve its limit would have read)
  {
    const doc = "fe5c00000007";
    const C7 = "clientFN07", N = 2000;
    let cseq = 0;
    const heavy = () => {
      const ps = [];
      for (let j = 0; j < N; j++) {
        cseq++;
        const parents = [];
        for (let q = Math.max(1, cseq - 8); q < cseq; q++) parents.push(pid(q, C7));
        ps.push([cseq, pid(cseq, C7), parents, "x"]);
      }
      return batch(doc, 1, ps, cseq === N ? { kind: "board" } : {});
    };
    for (let i = 1; i <= 12; i++) {
      const r = await sendBig(heavy());
      ok(r?.t === "ack" && r.batch?.seq === i && r.batch.new === N, `S07 P2: envelope-heavy batch ${i} stored in full: ` + JSON.stringify(r)?.slice(0, 200));
    }
    const p = await k.ask({ t: "pull", doc, epoch: 1, after: 0 });
    const read = await docOf(doc).testPullRead();
    const n = p?.items?.length ?? 0;
    ok(n > 1 && n < 12 && p.more === true, `a pull of twelve envelope-heavy batches returns the ones that fit 4 MiB, with more (${n})`);
    ok(read?.rows === n && read.sizingText === 0, `and it read only those rows' envelopes and bodies from storage, deciding from lengths alone (${JSON.stringify(read)}), not the twelve rows' envelopes the limit allows`);
  }

  // The socket carries the session end from D1. Move the document's session clock past it only
  // once the write is waiting there, leaving the forward live.
  const shortSession = async (secs) => {
    const s = await signIn(FN);
    const until = Math.floor(Date.now() / 1000) + secs;
    await db.prepare("UPDATE sessions SET expires = ?1 WHERE token_hash = ?2").bind(until, createHash("sha256").update(decodeURIComponent(s.split("=")[1])).digest("hex")).run();
    return { s, until };
  };
  const endWhileHeld = async (doc, held, end) => {
    const d = docOf(doc);
    await waitsAt(d, `before:${held}`);
    await d.testSessionAt({ at: end * 1000 + 1 });
    await d.open({ name: `before:${held}` });
  };
  {
    const doc = "fe5c00000008";
    const { s, until } = await shortSession(120);
    const w = await socket(s);
    await hello(w, "fence-time-0001");
    await askRate(w, batch(doc, 1, [[1, pid(1, "clientFN08"), [], "seed"]], { kind: "board" }));
    const held = pid(2, "clientFN08");
    await docOf(doc).hold({ name: `before:${held}` });
    const p = askRate(w, batch(doc, 1, [[2, held, [pid(1, "clientFN08")], "late"]]));
    await endWhileHeld(doc, held, until);
    ok((await p)?.code === "forbidden", "the document refused the held write at session expiry");
    await docOf(doc).testSessionAt({ at: null });
    const got = await ids(doc);
    ok(got !== null && !got.includes(held) && got.length === 1, `an account socket's batch whose session reaches its end while it waits at its document is not committed (${JSON.stringify(got)})`);
  }
  {
    const doc = "fe5c00000009";
    const { s, until } = await shortSession(120);
    const w = await socket(s);
    await hello(w, "fence-time-0002");
    await askRate(w, batch(doc, 1, [[1, pid(1, "clientFN09"), [], "seed"]], { kind: "board" }));
    const t = await w.ask({ t: "ticket", doc });
    const d = await socket(s, SITE, `/api/sync/v1/doc/${hashOf(FN)}/${doc}?ticket=${t.ticket}`);
    ok(d.status === 101, "(S07: a document socket open, its session ending in seconds)");
    const held = pid(2, "clientFN09");
    await docOf(doc).hold({ name: `before:${held}` });
    const p = askRate(d, batch(doc, 1, [[2, held, [pid(1, "clientFN09")], "late"]]));
    await endWhileHeld(doc, held, until);
    ok((await p)?.code === "forbidden", "the document refused the held write at session expiry");
    await docOf(doc).testSessionAt({ at: null });
    const got = await ids(doc);
    ok(got !== null && !got.includes(held) && got.length === 1, `a document socket's batch whose session reaches its end while it waits is not committed: the forward carries the socket's real session end (${JSON.stringify(got)})`);
  }

  // (plaintext ops whose session is revoked while the socket's periodic D1 recheck is awaited: held at a test gate that
  // makes the recheck due; the session is revoked in the account object (its D1 row kept, so the recheck itself
  // passes); only the check inside the ops' own transaction can refuse them)
  {
    const s = await signIn(FN);
    const w = await socket(s);
    await hello(w, "fence-ops-00001");
    const sess = createHash("sha256").update(decodeURIComponent(s.split("=")[1])).digest("hex");
    const gs = (name, on) => fetchAt(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`, { method: "POST" });
    await gs("session-recheck", true);
    w.send({ t: "ops", req: 1, ops: [{ dseq: 1, t: 1, by: "person", op: "mkdir", path: "/s07-recheck", kind: "folder" }] });
    await new Promise((r) => setTimeout(r, 300));
    await acctF.revoke({ session: sess, expires: Date.now() + 3600_000 });
    await gs("session-recheck", false);
    await new Promise((r) => setTimeout(r, 500));
    const log = (await k.ask({ t: "pull_index", after: 0 }))?.ops ?? [];
    const w2 = await socket(await signIn(FN));
    const h = await hello(w2, "fence-ops-00001");
    ok(!log.some((o) => o.path === "/s07-recheck") && h.welcome?.next_dseq === 1, `ops whose session is revoked during their socket's D1 recheck are not committed, and the device's order didn't move (next dseq ${h.welcome?.next_dseq})`);
    w2.ws.close();
  }

  // (the session's end, to the millisecond, with the document's session clock fixed (its test seam): a write at exactly
  // its session's end is refused, one a millisecond before it is committed. Every other clock of the write is the real
  // one, so the forward itself is live and only the session check decides)
  {
    const doc = "fe5c0000000b";
    const { s, until } = await shortSession(120);
    const w = await socket(s);
    await hello(w, "fence-edge-0001");
    await askRate(w, batch(doc, 1, [[1, pid(1, "clientFN0b"), [], "seed"]], { kind: "board" }));
    const end = until * 1000;
    await docOf(doc).testSessionAt({ at: end });
    const atEnd = await askRate(w, batch(doc, 1, [[2, pid(2, "clientFN0b"), [pid(1, "clientFN0b")], "at the end"]]));
    await docOf(doc).testSessionAt({ at: end - 1 });
    const before = await askRate(w, batch(doc, 1, [[2, pid(3, "clientFN0b"), [pid(1, "clientFN0b")], "just before"]]));
    await docOf(doc).testSessionAt({ at: null });
    const got = await ids(doc);
    ok(atEnd?.t === "error" && atEnd.code === "forbidden" && !got?.includes(pid(2, "clientFN0b")), "a write at exactly its session's end is refused (forbidden), not committed: " + JSON.stringify(atEnd));
    ok(before?.batch?.new === 1 && got?.includes(pid(3, "clientFN0b")), "…and one a millisecond before its end is committed: " + JSON.stringify(before));
    w.ws.close();
  }

  // (control: the same hold with no sign-out commits, so the rows above are the sign-out's doing)
  {
    const doc = "fe5c00000004";
    const seed = await askRate(k, batch(doc, 1, [[1, pid(1, "clientFN04"), [], "seed"]], { kind: "board" }));
    ok(seed?.batch?.new === 1, "(S07: the control's document made: " + JSON.stringify(seed)?.slice(0, 200) + ")");
    const held = pid(2, "clientFN04");
    await docOf(doc).hold({ name: `before:${held}` });
    const p = askRate(k, batch(doc, 1, [[2, held, [pid(1, "clientFN04")], "kept"]]));
    await waitsAt(docOf(doc), `before:${held}`);
    await docOf(doc).open({ name: `before:${held}` });
    const r = await p;
    ok(r?.batch?.new === 1 && (await ids(doc))?.includes(held), "control: the same held batch, its session kept, is committed: " + JSON.stringify(r)?.slice(0, 200));
  }
  k.ws.close();
}

// ---- a reviewer's narrowed CORR-PR58-1, last: it waits for a whole purge, so it runs after the cases whose clocks a
// retention of "days" (seconds here) drives, and can't push them past their windows
{
  const sp = await signIn(P2);
  const mine = sha("sagebrush-account\n" + P2);
  // (a reviewer's narrowed CORR-PR58-1: the generation retired and the next turned on while a PUT bound to the old one is
  // past its first check, held just before its allocation: refused there, nothing allocated or stored in the new one)
  const gateP2 = (on) => fetchAt(SITE, `/__test/gate?name=reserve-allocate&on=${on ? 1 : 0}`, { method: "POST" });
  const bytes4 = Buffer.from("bytes of generation 1, late");
  await gateP2(true);
  const latePut = fetchAt(SITE, `/api/sync/v1/blob/${sha(bytes4)}`, { method: "PUT", headers: { cookie: sp, origin: SITE, "content-type": "application/octet-stream", "x-sync-account": mine, "x-sync-generation": "1", "x-sb-ct-sha256": sha(bytes4) }, body: bytes4 });
  await new Promise((r) => setTimeout(r, 300));
  const acctP2 = acctNs.get(acctNs.idFromName("acct:" + mine));
  ok((await del(sp, P2)).status === 202, "(P2: Delete my synced data, generation 1, while the PUT waits)");
  ok(await until(async () => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(mine).first())?.state === "purged" && (await acctP2.lifecycle())?.record_pending === false), "(the purge finishes)");
  const en2P2 = await (await post(sp, "/api/sync/v1/enable", {})).json();
  ok(en2P2.generation === 2, "(P2 turned on again: generation 2)");
  await gateP2(false);
  const lr = await latePut;
  const lrb = await lr.json().catch(() => ({}));
  ok(lr.status === 409 && lrb.reason === "generation", "a PUT bound to generation 1, held across its purge and generation 2's start, is refused at its allocation: " + JSON.stringify({ status: lr.status, body: lrb }));
  const chk2 = await (await fetchAt(SITE, "/api/sync/v1/blobs/check", { method: "POST", headers: { cookie: sp, origin: SITE, "content-type": "application/json", "x-sync-account": mine, "x-sync-generation": "2" }, body: JSON.stringify({ blobs: [{ address: sha(bytes4), ct_sha256: sha(bytes4), size: bytes4.length }] }) })).json();
  ok(chk2.missing?.includes(sha(bytes4)), "…and generation 2 holds nothing of it");
}

// ---- stage 2b-2: the v3 migration (plan 2b r4 §2.3, LIMIT-SS2B-MIGRATE-1), crash-resumable and charged throughout.
// A v2 document (clients and ranges as before 2b-2) is seeded with 2,500 of the longest rows (3 pages of each table),
// then migrated a page at a time with the object aborted after every page: after each, databaseSize ≤ 0.95 × the
// charge; mid-way every request answers busy; at the end every row is there exactly once, keyed by epoch, a resend of
// a seeded patch is recognised, the next seq is the old head's + 1, and the recount is exact.
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const owner = "fefefefe-0002-4fef-8fef-fefefefefe02", oh = hashOf(owner), doc = "a2b2a2b2a2b2";
  const name = `doc:${oh}:${doc}`;
  let d = docNs.get(docNs.idFromName(name));
  const N = 2500;
  await d.testV2Schema();
  const made = await d.init({ owner_account: owner, owner_hash: oh, doc, kind: "notebook", fence_rows: 8, expires: Date.now() + 60_000 });
  ok(made?.ok?.made === true, "2b-2: (a v2 document made)");
  await d.testSeedV2({ n: N });
  const sizes = [];
  const sample = async (what) => { const z = await d.testSize(); sizes.push({ what, ...z, ok: z.databaseSize <= 0.95 * z.do_bytes }); return z; };
  await sample("seeded");
  // (busy, on a document of its own: a request advances a migration by 4 pages and arms the alarm, which finishes it,
  // by design; so the stepped document below sees no request until it is done.  6,000 rows: 14 pages, more than 4)
  {
    const doc2 = "a2b2a2b2a2b3", d2 = docNs.get(docNs.idFromName(`doc:${oh}:${doc2}`));
    await d2.testV2Schema();
    ok((await d2.init({ owner_account: owner, owner_hash: oh, doc: doc2, kind: "notebook", fence_rows: 8, expires: Date.now() + 60_000 }))?.ok?.made === true, "2b-2: (a second v2 document made)");
    await d2.testSeedV2({ n: 6000 });
    const busy = await d2.pull({ account: owner, epoch: 1, after: 0 });
    ok(busy?.error?.code === "busy", "2b-2: mid-migration, a request answers busy: " + JSON.stringify(busy).slice(0, 200));
    // (and the alarm it armed finishes the migration with no request at all)
    ok(await until(async () => (await d2.testMigratePages({ pages: 0 })).done), "2b-2: the alarm finishes a migration a request started");
  }
  // (an empty v2 document: its first page makes the shadow schema, charged at once, LIMIT-36-1: sampled right after it,
  // and after the rest, the cutover and the recount)
  {
    const doc0 = "a2b2a2b2a2b0", d0 = docNs.get(docNs.idFromName(`doc:${oh}:${doc0}`));
    await d0.testV2Schema();
    ok((await d0.init({ owner_account: owner, owner_hash: oh, doc: doc0, kind: "notebook", fence_rows: 8, expires: Date.now() + 60_000 }))?.ok?.made === true, "2b-2: (an empty v2 document made)");
    const z = [];
    z.push({ at: "made", ...(await d0.testSize()) });
    let r0 = await d0.testMigratePages({ pages: 1 });
    z.push({ at: "after the shadow DDL", ...(await d0.testSize()) });
    for (let i = 0; i < 10 && !r0.done; i++) (r0 = await d0.testMigratePages({ pages: 1 })), z.push({ at: `page ${i + 2} (${r0.phase})`, ...(await d0.testSize()) });
    ok(await until(async () => { try { return (await d0.info()).exists === true; } catch { return false; } }, 30_000), "2b-2: (the empty v2 document's recount after the cutover)");
    z.push({ at: "counted again", ...(await d0.testSize()) });
    const rc0 = await recountOf(d0);
    ok(r0.done && z.every((x) => x.databaseSize <= 0.95 * x.do_bytes) && rc0.do_bytes === rc0.recount, "2b-2: an empty v2 document migrates within 0.95 of its charge at every page, the shadow schema's included, and is counted exactly after: " + JSON.stringify(z));
  }
  // (an unexpected failure in a page, with no request after it: the alarm re-arms and rethrows, and the migration
  // still finishes, CORR-36-REV-A-1)
  {
    const doc1 = "a2b2a2b2a2b1", d1 = docNs.get(docNs.idFromName(`doc:${oh}:${doc1}`));
    await d1.testV2Schema();
    ok((await d1.init({ owner_account: owner, owner_hash: oh, doc: doc1, kind: "notebook", fence_rows: 8, expires: Date.now() + 60_000 }))?.ok?.made === true, "2b-2: (a v2 document for the alarm's recovery)");
    await d1.testSeedV2({ n: 20 });
    await d1.testMigratePages({ pages: 1 });
    await d1.testFailNextMigratePage();
    await d1.testArmAlarm();
    ok(await until(async () => (await d1.testMigratePages({ pages: 0 })).done, 30_000), "2b-2: a page that throws in the alarm, with no request after it, doesn't strand the migration: the alarm re-arms and it finishes");
  }
  let r = await d.testMigratePages({ pages: 1 }), steps = 1, aborts = 0;
  while (!r.done && steps < 100) {
    await sample(`after page ${steps} (${r.phase})`);
    // (a crash after every durable page: the instance is gone, its storage kept)
    try {
      await d.testAbort();
    } catch {}
    aborts++;
    d = docNs.get(docNs.idFromName(name));
    r = await d.testMigratePages({ pages: 1 });
    steps++;
  }
  await sample("cut over");
  ok(r.done && steps === 8 && aborts === 7, `2b-2: the migration completes across ${aborts} aborts, one after each page (${steps} pages: the start, 3 of clients, 3 of ranges, the cutover)`);
  ok(sizes.every((z) => z.ok), "2b-2: databaseSize ≤ 0.95 × the charge after every page, the old and shadow tables both full included: " + JSON.stringify(sizes.filter((z) => !z.ok).slice(0, 3)));
  // (counted again from the v3 rows, in pages, as any request does: info() answers busy until the recount is done;
  // the cutover set a charges version that isn't the current one, which ensureTotals sees)
  ok(await until(async () => { try { return (await d.info()).exists === true; } catch { return false; } }, 30_000), "2b-2: (the recount after the cutover completes)");
  const rc = await d.testRecount();
  ok(rc && !rc.counting && rc.do_bytes === rc.recount && rc.total === rc.do_bytes, "2b-2: after the cutover, the paged recount makes the totals exact: " + JSON.stringify(rc));
  const z = await d.testSize();
  ok(z.databaseSize <= 0.95 * z.do_bytes, "2b-2: …and within 0.95 of them: " + JSON.stringify(z));
  // (every row, once, keyed by the current epoch; a seeded patch resent is recognised; the next seq follows the old head)
  const device = "d".repeat(64), writer = `session:${device}`;
  const client = "v2c7_".padEnd(64, "x"), id = `${(7).toString(36).padStart(11, "0")}_${client}`;
  const resend = await d.batch({ account: owner, writer, author: "person", device, fgen: { [client]: 0 }, batch: { doc, epoch: 1, patches: [{ cseq: 1, id, parents: [], size: 1 }], body: new Uint8Array(1) }, pin_expires: Date.now() + 60_000 });
  ok(resend?.ok?.new === 0 && resend.ok.resent?.[id] === 7, "2b-2: a seeded patch, resent after the migration, is recognised through the migrated ranges: " + JSON.stringify(resend).slice(0, 300));
  const fresh = await d.batch({ account: owner, writer, author: "person", device, fgen: { [client]: 0 }, batch: { doc, epoch: 1, patches: [{ cseq: 2, id: `${(N + 1).toString(36).padStart(11, "0")}_${client}`, parents: [id], size: 1 }], body: new Uint8Array(1) }, pin_expires: Date.now() + 60_000 });
  ok(fresh?.ok?.new === 1 && fresh.ok.seq === N + 1 && fresh.ok.head.seq === N + 1, "2b-2: the next patch of a migrated client is accepted at cseq 2 (its next_cseq kept), at seq N + 1 (no seq reused): " + JSON.stringify(fresh).slice(0, 300));
  const st = await d.status({ client });
  ok(st.next_cseq === 3, "2b-2: the migrated client's row is this epoch's: " + JSON.stringify(st));
  const rc2 = await recountOf(d);
  ok(rc2.do_bytes === rc2.recount, "2b-2: after more writes, still exact: " + JSON.stringify(rc2));
  // (the seq's domain: at 2^53 - 1, the next batch is refused with limit, and nothing is written)
  await d.testSetHeadSeq({ seq: Number.MAX_SAFE_INTEGER });
  const before = await recountOf(d);
  const past = await d.batch({ account: owner, writer, author: "person", device, fgen: { [client]: 0 }, batch: { doc, epoch: 1, patches: [{ cseq: 3, id: `${(N + 2).toString(36).padStart(11, "0")}_${client}`, parents: [], size: 1 }], body: new Uint8Array(1) }, pin_expires: Date.now() + 60_000 });
  const after = await recountOf(d);
  ok(past?.error?.code === "limit" && past.error.detail?.limit === "seq" && after.do_bytes === before.do_bytes && (await d.status({ client })).next_cseq === 3, "2b-2: a seq past 2^53 - 1 is refused (limit), and nothing is written: " + JSON.stringify(past).slice(0, 200));
}

// ---- the databaseSize fixture (plan-sync-slice2-r9 §5.7 errata, addendum 1 §6): the document object's own SQLite
// size against its charge, step by step, driven at the document object directly (no account, no rates).  The driver
// and its predicates are web/cloud/sync/size-fixture.mts, the one source the DEV probe (web/cloud/sync/dev-probe.ts) runs too:
// databaseSize ≤ 0.95 × do_bytes after every step; where a step's charge grew, its growth ≤ 0.95 × that + 4 pages;
// do_bytes is the document's recount; every operation succeeded.  Each step prints a SIZE line with both numbers.
{
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const code = execFileSync("bun", ["build", join(here, "size-fixture.mts"), "--format", "esm", "--target", "node"], { encoding: "utf8" });
  const file = join(mkdtempSync(join(tmpdir(), "size-fixture-")), "size-fixture.mjs");
  writeFileSync(file, code);
  const { SPECS, OWNER, runFixture, evaluate, devModel, devExtraPages } = await import(file);
  // (DEV_EXTRA covers every pair DEV and Miniflare both measured: dev-size-deltas.json, 781b074b)
  {
    const { readFileSync } = await import("node:fs");
    const deltas = JSON.parse(readFileSync(join(here, "dev-size-deltas.json"), "utf8"));
    const over = deltas.pairs.filter((p) => p.dev - p.miniflare > devExtraPages(p.miniflare) * 4096 || p.dev < p.miniflare);
    ok(deltas.pairs.length === 66 && over.length === 0, "DEV_EXTRA covers every measured DEV/Miniflare pair: " + JSON.stringify(over.slice(0, 5)));
  }
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const oh = hashOf(OWNER);
  const ids = { t: 1 };
  async function fixture(doc, spec) {
    const what = spec.legacy ? "legacy" : "new";
    const d = docNs.get(docNs.idFromName(`doc:${oh}:${doc}`));
    if (spec.legacy) await d.testLegacySchema();
    if (spec.v2) await d.testV2Schema();
    // (the fixture's calls, named: a stub answers any name, so the optional v2 ones go to their test seams)
    const dd = {
      init: (a) => d.init(a), fence: (a) => d.fence(a), fenceSession: (a) => d.fenceSession(a), batch: (a) => d.batch(a), clear: (a) => d.clear(a),
      claim: (a) => d.claim(a), liftClaimCaps: () => d.testClaimCaps({ unused: Number.MAX_SAFE_INTEGER, perMinute: Number.MAX_SAFE_INTEGER }),
      seedV2: (a) => d.testSeedV2(a), migratePages: (a) => d.testMigratePages(a), setHeadSeq: (a) => d.testSetHeadSeq(a),
      holdAlarm: () => d.testHoldAlarm({ on: true }), retireSteps: (a) => d.testRetireSteps(a), dropReleases: (a) => d.testDropReleases(a),
      snapshot: (a) => d.snapshot(a), liftSnapshotCadence: () => d.testSnapshotCadence({ batches: 0, bytes: 0, everyMs: 0 }),
    };
    const size = async () => {
      const z = await d.testSize(), c = await d.testRecount();
      return { databaseSize: z.databaseSize, do_bytes: z.do_bytes, legacy: z.legacy, recount: c?.recount, counted: c ? !c.counting : false };
    };
    const rec = await runFixture(dd, size, { owner_hash: oh, doc, spec, ids });
    for (const s of rec.steps) console.log("SIZE " + JSON.stringify({ what, ...s }));
    for (const f of evaluate(spec, rec)) ok(f.ok, `errata §6 (${what}): ${f.what}: ` + JSON.stringify(f.detail).slice(0, 400));
    for (const f of devModel(rec)) ok(f.ok, `DEV's pages (${what}): ${f.what}: ` + JSON.stringify(f.detail).slice(0, 400));
  }
  await fixture("f1f1f1f1f1f1", SPECS.f1);
  await fixture("f2f2f2f2f2f2", SPECS.f2);
  await fixture("f3f3f3f3f3f3", SPECS.f3);
  await fixture("f4f4f4f4f4f4", SPECS.f4);
  await fixture("f5f5f5f5f5f5", SPECS.f5);
  await fixture("f6f6f6f6f6f6", SPECS.f6);
}

// ---- DEV's synthetic test accounts (SYNC_TEST_ACCOUNTS): the fixed DEV plan, never the plan seam's, only with SHARE_DEV 1
{
  const TD = "https://testdev.test", TN = "https://testnodev.test";
  const at = (origin, session, path, init = {}) => fetchAt(origin, path, { ...init, headers: { cookie: session, origin, ...(init.headers ?? {}) } });
  const rowState = async (id) => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first())?.state;
  // (1) a test-list id, the whole life: enable, its status, an upload (the quota), delete, and the purge to its end
  const s1 = await signIn(TP1, TD);
  const e1 = await at(TD, s1, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const e1b = await e1.json();
  ok(e1.status === 200 && e1b.state === "active" && e1b.generation === 1, "a DEV test account turns sync on: 200, active (the fixed plan; the seam has no plan for it): " + JSON.stringify(e1b));
  const st1 = await (await at(TD, s1, "/api/sync/v1/status")).json();
  ok(st1.available === true && st1.state === "active", "its status: available, active: " + JSON.stringify(st1).slice(0, 200));
  const bytes1 = Buffer.from("a DEV test account's file");
  const u1 = await at(TD, s1, `/api/sync/v1/blob/${sha(bytes1)}`, { method: "PUT", headers: { "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes1) }, body: bytes1 });
  ok(u1.status === 201 || u1.status === 200, "it uploads under that plan's quota: " + u1.status);
  const d1 = await at(TD, s1, "/api/sync/v1/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete", generation: await genOf(TP1) }) });
  ok(d1.status === 200 || d1.status === 202, "Delete my synced data: " + d1.status);
  ok(await until(async () => (await rowState(TP1)) === "purged"), "…and the purge runs to its end (purged), with no admin purge for it");
  // (2) an id in both lists: a real account, so its plan source's plan (the seam's here), not the fixed one (auth's note A, decided)
  const s2 = await signIn(TP2, TD);
  const e2 = await at(TD, s2, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  ok(e2.status === 200 && (await e2.json()).state === "active", "an id in both lists: 200, active, on its plan source's plan");
  const big2 = Buffer.alloc(60_000, 7);
  const u2 = await at(TD, s2, `/api/sync/v1/blob/${sha(big2)}`, { method: "PUT", headers: { "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(big2) }, body: big2 });
  ok(u2.status === 413, "…its plan is the plan source's: 60,000 bytes refused by that plan's max_file_bytes (the fixed plan's would take it): " + u2.status);
  // (3) an id in SYNC_ACCOUNTS only, beside the test list: its plan source's plan, as always
  const s3 = await signIn(TP3, TD);
  const e3 = await at(TD, s3, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  ok(e3.status === 200, "an id in SYNC_ACCOUNTS alone: on its plan source's plan, as before: " + e3.status);
  // (4) the test list where SHARE_DEV isn't 1: it admits nobody (allowed(), a reviewer's PROD sync r1 ruling): refused before
  // any plan is read, here before the allowlist, since no session counts there
  const s4 = await signIn(TP4, TD); // (signed in through DEV's sign-in; the session is the same D1's)
  // (a /auth/dev session counts only where DEV's gates are on, so it is signed out here; and with no sign-in provider
  // bound, no other session counts either, an old 'legacy' row included: nobody reaches the allowlist there at all)
  const n4 = await at(TN, s4, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const n4b = await n4.json().catch(() => ({}));
  ok(n4.status === 401 && n4b.error === "sign in first", "DEV's sign-in, where SHARE_DEV isn't 1: not a session there (401): " + n4.status + " " + JSON.stringify(n4b).slice(0, 160));
  await db.prepare("UPDATE sessions SET kind = 'legacy' WHERE token_hash = ?1").bind(createHash("sha256").update(decodeURIComponent(s4.split("=")[1])).digest("hex")).run();
  const e4 = await at(TN, s4, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const e4b = await e4.json().catch(() => ({}));
  ok(e4.status === 401 && e4b.error === "sign in first", "the test list bound without SHARE_DEV 1: admits nobody, the same row as an old 'legacy' session not a session either (401), no fixed plan: " + JSON.stringify(e4b).slice(0, 160));
  const st4 = await at(TN, s4, "/api/sync/v1/status");
  const st4b = await st4.json().catch(() => ({}));
  ok(st4.status === 401 && st4b.error === "sign in first", "…and its status: 401 too: " + JSON.stringify(st4b).slice(0, 160));
}

// ---- index_changed (§5.2, plan-sync-index-changed r1): the account's other sockets told the index log grew
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sIC = await signIn(IC);
  ok((await post(sIC, "/api/sync/v1/enable", {})).status === 200, "index_changed: the account on");
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(IC)));
  const quiet = () => sleep(320); // (past the 250 ms window: the next commit flushes at once)
  // (each socket's notices, taken from its queue; the socket helper keeps every unmatched message there)
  const notices = (x) => {
    const got = x.queue.filter((m) => m.t === "index_changed");
    x.queue.splice(0, x.queue.length, ...x.queue.filter((m) => m.t !== "index_changed"));
    return got.map((m) => m.head);
  };
  const devs = { a: "device-ic-aaaa", b: "device-ic-bbbb", d: "device-ic-dddd" };
  const a = await socket(sIC), b = await socket(sIC), c = await socket(sIC), d = await socket(sIC);
  for (const [x, dev] of [[a, devs.a], [b, devs.b], [d, devs.d]]) await hello(x, dev);
  const op = (dseq, path) => ({ dseq, t: 5000 + dseq, by: "person", kind: "folder", op: "mkdir", path });
  const next = { a: 1, b: 1, d: 1 };
  const commit = async (x, who, path) => {
    const r = await x.ask({ t: "ops", ops: [op(next[who]++, path)] });
    return r?.ops?.[0]?.seq;
  };
  // (1) A commits: B is told the head; A (the sender) and C (no hello) are not
  await quiet();
  const s1 = await commit(a, "a", "/ic1");
  await sleep(150);
  ok(JSON.stringify(notices(b)) === JSON.stringify([s1]) && notices(a).length === 0 && notices(c).length === 0, `index_changed (1): the other socket is told the head ${s1}; the sender and a socket before hello are not`);
  // (2) A and B commit inside one window: A is told B's head, B gets nothing (auth's known-head case).  (The window is
  // 60 s from s2a's flush until both commits are in, so they land in one window however slow this box is; back to
  // 250 ms, the pending flush is sent at that window's end, and its notice to A awaited)
  await quiet();
  const s2a = await commit(a, "a", "/ic2a"); // (flushed at once: B and D told s2a)
  await acct.testNotifyMs({ ms: 60_000 });
  const s2b = await commit(a, "a", "/ic2b"); // (inside the window: the timer)
  const s2c = await commit(b, "b", "/ic2c");
  const held2 = await acct.notifyPending();
  await acct.testNotifyMs({ ms: 0 });
  const na = [], nb = [];
  await until(async () => (na.push(...notices(a)), na.includes(s2c)), 5000);
  await sleep(150);
  na.push(...notices(a));
  nb.push(...notices(b));
  ok(held2 === true && JSON.stringify(na) === JSON.stringify([s2c]) && JSON.stringify(nb) === JSON.stringify([s2a]), `index_changed (2): in one window (pending ${held2}), A is told B's head ${s2c} and B nothing after its own commit (A ${JSON.stringify(na)}, B ${JSON.stringify(nb)})`);
  notices(d);
  // (3) another device commits after the window's first send: A and B are both told its head
  await quiet();
  const s3 = await commit(d, "d", "/ic3");
  await sleep(150);
  ok(JSON.stringify(notices(a)) === JSON.stringify([s3]) && JSON.stringify(notices(b)) === JSON.stringify([s3]) && notices(d).length === 0, `index_changed (3): a third device's commit (${s3}) is told to A and B, not to itself`);
  // (4) a burst from A: B gets at most one notice per window, the last carrying the final head
  await quiet();
  const t0 = Date.now();
  let last = 0;
  for (let i = 0; i < 50; i++) last = await commit(a, "a", `/ic4-${i}`);
  const ms = Date.now() - t0;
  await sleep(400);
  const n4 = notices(b);
  ok(n4.length >= 1 && n4.length <= 1 + Math.ceil(ms / 250) && n4.at(-1) === last, `index_changed (4): 50 ops messages in ${ms} ms: B got ${n4.length} notice(s) (at most ${1 + Math.ceil(ms / 250)}, one per 250 ms window), the last the final head ${last}: ${JSON.stringify(n4)}`);
  notices(d);
  // (5) resent ops (stored decisions) and a refusal-only message move no head and tell no one
  await quiet();
  const again = await a.ask({ t: "ops", ops: [op(1, "/ic1")] });
  const refused = await a.ask({ t: "ops", ops: [op(next.a++, "/x/../y")] });
  await sleep(400);
  ok(again?.ops?.[0]?.seq === s1 && refused?.ops?.[0]?.code && notices(b).length === 0 && notices(d).length === 0, `index_changed (5): a resend (${JSON.stringify(again?.ops)}) and a refusal (${JSON.stringify(refused?.ops)}) tell no one`);
  // (6a) a socket revoked during a pending window gets nothing at its flush
  await quiet();
  const sRev = await signIn(IC);
  const e = await socket(sRev);
  await hello(e, "device-ic-eeee");
  await commit(a, "a", "/ic6a"); // (at once: everyone told)
  notices(e);
  // (a 60 s window from that flush, so the next commit is pending however slow this box is; back to 250 ms after the
  // logout, which has the pending flush sent at once)
  await acct.testNotifyMs({ ms: 60_000 });
  const s6 = await commit(a, "a", "/ic6b"); // (pending)
  const pending = await acct.notifyPending();
  await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: sRev, origin: SITE, "content-type": "application/json" }, body: "{}" });
  await acct.testNotifyMs({ ms: 0 });
  await sleep(400);
  ok(pending === true && !notices(e).includes(s6) && notices(b).includes(s6), `index_changed (6a): a socket revoked while a flush was pending (${pending}) gets none of it (closed ${e.closed}); B does`);
  // (6b) the timer is cleared when the last socket closes
  await quiet();
  await commit(a, "a", "/ic6c");
  await acct.testNotifyMs({ ms: 60_000 });
  await commit(a, "a", "/ic6d"); // (pending again)
  const pending2 = await acct.notifyPending();
  for (const x of [a, b, c, d]) x.ws.close(1000, "done");
  await until(async () => (await acct.notifyPending()) === false, 2000);
  ok(pending2 === true && (await acct.notifyPending()) === false, `index_changed (6b): the pending flush's timer is cleared when the last socket closes (pending ${pending2}, then ${await acct.notifyPending()})`);
  await acct.testNotifyMs({ ms: 0 });
  // (6c) after a purge, no notice: the timer cleared and every socket closed
  const f = await socket(sIC), g = await socket(sIC);
  await hello(f, "device-ic-ffff");
  await hello(g, "device-ic-gggg");
  let nf = 1;
  await quiet();
  await f.ask({ t: "ops", ops: [op(nf++, "/ic6e")] });
  await acct.testNotifyMs({ ms: 60_000 });
  await f.ask({ t: "ops", ops: [op(nf++, "/ic6f")] }); // (pending)
  notices(g);
  const pending3 = await acct.notifyPending();
  const del = await post(sIC, "/api/sync/v1/delete", { confirm: "delete", generation: await genOf(IC) });
  await sleep(400);
  ok(pending3 === true && (del.status === 202 || del.status === 200) && (await acct.notifyPending()) === false && notices(g).length === 0, `index_changed (6c): a purge (${del.status}) clears the pending flush (pending ${pending3}, then ${await acct.notifyPending()}): no notice after it`);
  await acct.testNotifyMs({ ms: 0 });
  // (the window's seam does nothing outside test mode: on a Worker not built from the test entry, a 60 s window asked
  // for leaves the 250 ms one, so a commit inside it is still told when that window ends)
  const plainSocket = makeSocket(fetchAt, "https://plain.test", (id) => clientOfId(id));
  const sp = await signIn(J, "https://plain.test");
  const pNs = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "plain");
  const pAcct = pNs.get(pNs.idFromName("acct:" + hashOf(J)));
  const pa = await plainSocket(sp, "https://plain.test"), pb = await plainSocket(sp, "https://plain.test");
  await hello(pa, "device-ic-pppa");
  await hello(pb, "device-ic-pppb");
  let np = 1;
  await quiet();
  await pa.ask({ t: "ops", ops: [op(np++, "/icp1")] });
  await pAcct.testNotifyMs({ ms: 60_000 });
  const sp2 = (await pa.ask({ t: "ops", ops: [op(np++, "/icp2")] }))?.ops?.[0]?.seq;
  const seen = [];
  const told = await until(async () => (seen.push(...notices(pb)), seen.includes(sp2)), 5000);
  ok(Number.isSafeInteger(sp2) && told && (await pAcct.notifyPending()) === null, `index_changed: the window's seam does nothing outside test mode: the commit inside a 60 s window asked for is told at the 250 ms window's end (${sp2}: ${JSON.stringify(seen)})`);
  for (const x of [pa, pb]) x.ws.close(1000, "done");
}

// ---- the status-limit plan r2: GET status's storage line (limit_bytes and used_bytes, both known or both null), and
// enable's and delete's account precondition (409 account_mismatch, changing nothing)
{
  const stOf = async (session, origin = SITE) => {
    const r = await fetchAt(origin, "/api/sync/v1/status", { headers: { cookie: session, origin } });
    return { status: r.status, read: r.headers.get("x-sync-test-sharing-read"), b: await r.json() };
  };
  const raw = (session, path, body, origin = SITE) => fetchAt(origin, path, { method: "POST", headers: { cookie: session, origin, "content-type": "application/json" }, body });
  const keyed = (b) => Object.hasOwn(b, "limit_bytes") && Object.hasOwn(b, "used_bytes");
  const paired = (b) => (b.limit_bytes === null) === (b.used_bytes === null);
  const rowOf = async (id) => db.prepare("SELECT state, generation, claim_bytes FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(id)).first();
  const acctOf = (id) => acctNs.get(acctNs.idFromName("acct:" + hashOf(id)));
  const pick = (u) => u && { claim: u.claim, blob_cap: u.blob_cap, files: u.files, documents: u.documents, held: u.held, holds: u.holds, limits: u.limits, limits_rev: u.limits_rev };

  // (1) off the allowlist: both keys, both null, and no sharing read
  const sc = await signIn(C);
  const c0 = await stOf(sc);
  ok(c0.status === 200 && c0.b.reason === "not_allowlisted" && keyed(c0.b) && c0.b.limit_bytes === null && c0.b.used_bytes === null && c0.read === null, "status off the allowlist: limit_bytes and used_bytes present, both null, sharing not read: " + JSON.stringify(c0.b));

  // (2) SL1, the control: off, then on, its storage line counting sharing's bytes and sync's settled ones
  const s1 = await signIn(SL1);
  const a0 = await stOf(s1);
  ok(a0.b.state === "off" && a0.b.available === true && a0.b.limit_bytes === 1 << 20 && a0.b.used_bytes === 0 && a0.read === "ok", "status before enabling: the plan's storage_bytes, and 0 used: " + JSON.stringify(a0.b));
  await db.prepare("INSERT INTO holdings (account_id, sha256, size, key, created) VALUES (?1, ?2, ?3, ?4, ?5)").bind(SL1, sha(Buffer.from("sl1 shared")), 1234, "h/sl1", Math.floor(Date.now() / 1000)).run();
  const a1 = await stOf(s1);
  ok(a1.b.used_bytes === 1234, "…sharing's bytes count (its holdings): " + a1.b.used_bytes);
  const e1 = await raw(s1, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(SL1) }));
  ok(e1.status === 200 && (await e1.json()).state === "active", "enable with the matching account: 200, active (as today)");
  const acct1 = acctOf(SL1);
  const bytes1 = Buffer.from("status-limit: a file of SL1's, 43 bytes long");
  const u1 = await fetchAt(SITE, `/api/sync/v1/blob/${sha(bytes1)}`, { method: "PUT", headers: { cookie: s1, origin: SITE, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes1) }, body: bytes1 });
  const b1 = await acct1.budget();
  const a2 = await stOf(s1);
  ok((u1.status === 201 || u1.status === 200) && a2.b.limit_bytes === 1 << 20 && a2.b.used_bytes === 1234 + b1.files + b1.documents && b1.files === bytes1.length, "after an upload: used = sharing + sync's files + documents, the file's bytes exactly (" + JSON.stringify({ used: a2.b.used_bytes, files: b1.files, documents: b1.documents }) + ")");
  // (an open hold: a batch whose answer is lost holds its charge until it settles; never counted while open)
  const s1w = await socket(s1);
  await hello(s1w, dev1);
  await acct1.testGateAlarm({ on: true });
  const lostSL = await s1w.ask(batch(LOSE, 1, [[1, pid(1, "clientSL1LO"), [], "s".repeat(300)]], { kind: "board" }));
  ok(await until(() => acct1.testAlarmWaiting()), "the settlement alarm reached its gate before status");
  const bh = await acct1.budget();
  const a3 = await stOf(s1);
  const bh2 = await acct1.budget();
  ok(bh2.held === bh.held && bh2.files === bh.files && bh2.documents === bh.documents, "(the hold still open, nothing settled, across status's read: " + JSON.stringify({ before: pick(bh), after: pick(bh2) }) + ")");
  await acct1.testGateAlarm({ on: false });
  ok(lostSL?.code === "busy" && lostSL.detail?.message === "the document didn't answer; send again" && bh.held > 0 && a3.b.used_bytes === 1234 + bh.files + bh.documents, "with a batch held (its answer lost): used counts settled bytes only, not the hold (" + JSON.stringify({ used: a3.b.used_bytes, held: bh.held, files: bh.files, documents: bh.documents }) + ")");
  ok(a3.b.used_bytes !== 1234 + bh.files + bh.documents + bh.held, "(the control a mutation counting held_bytes would fail: " + (1234 + bh.files + bh.documents + bh.held) + " is not what status says)");
  ok(await until(async () => (await acct1.budget()).held === 0), "(the hold settles: the alarm asks the document)");
  const bs = await acct1.budget();
  const a4 = await stOf(s1);
  ok(a4.b.used_bytes === 1234 + bs.files + bs.documents && bs.documents > bh.documents, "…and once settled, the batch's bytes count: " + JSON.stringify({ used: a4.b.used_bytes, documents: bs.documents }));
  s1w.ws.close();

  // (3) the sharing read failing (the seam), with a known plan: both null, everything else as ever, nothing changed
  const s2 = await signIn(SL2);
  ok((await raw(s2, "/api/sync/v1/enable", "{}")).status === 200, "(SL2: sync on)");
  const acct2 = acctOf(SL2);
  const bb = pick(await acct2.budget()), rb = await rowOf(SL2);
  const f2 = await stOf(s2);
  const ba = pick(await acct2.budget()), ra = await rowOf(SL2);
  ok(f2.status === 200 && f2.read === "failed" && keyed(f2.b) && f2.b.limit_bytes === null && f2.b.used_bytes === null && f2.b.available === true && f2.b.state === "active" && f2.b.generation === 1 && f2.b.account === hashOf(SL2), "the sharing read fails, on (a plan stored): limit_bytes and used_bytes both null, both keys, available, active, its generation and account: " + JSON.stringify(f2.b));
  ok(JSON.stringify(ba) === JSON.stringify(bb) && bb.limits !== null && JSON.stringify(ra) === JSON.stringify(rb), "…and nothing changed: the stored plan, limits_rev, the caps, the claim, D1's row: " + JSON.stringify({ before: bb, after: ba }));
  const s3 = await signIn(SL3);
  const f3 = await stOf(s3);
  ok(f3.read === "failed" && keyed(f3.b) && f3.b.limit_bytes === null && f3.b.used_bytes === null && f3.b.available === true && f3.b.state === "off" && f3.b.account === hashOf(SL3), "the sharing read fails, off (its plan known): both null, available, off: " + JSON.stringify(f3.b));
  ok(paired(a2.b) && paired(f2.b) && paired(f3.b) && Number.isSafeInteger(a2.b.limit_bytes), "(the pairing: the control's both numbers, the failures' both null)");
  // (no plan: the read isn't made at all, so the seam bound for SL4 is never reached)
  const s4 = await signIn(SL4);
  const f4 = await stOf(s4);
  ok(f4.read === null && f4.b.reason === "plan_unavailable" && keyed(f4.b) && f4.b.limit_bytes === null && f4.b.used_bytes === null, "no plan known: both null, and the sharing read skipped (its seam never reached): " + JSON.stringify(f4.b));

  // (4) the precondition
  const s5 = await signIn(SL5), s6 = await signIn(SL6);
  ok((await raw(s5, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(SL5) }))).status === 200, "(SL5: sync on, with its account)");
  const g5 = await genOf(SL5);
  const bad = [null, "", 7, {}, [], hashOf(SL5).toUpperCase(), hashOf(SL5).slice(1), hashOf(SL5) + "0"];
  const badE = [], badD = [];
  for (const v of bad) {
    badE.push((await raw(s5, "/api/sync/v1/enable", JSON.stringify({ account: v }))).status);
    badD.push((await raw(s5, "/api/sync/v1/delete", JSON.stringify({ confirm: "delete", generation: g5, account: v }))).status);
  }
  ok(badE.every((x) => x === 400) && badD.every((x) => x === 400) && (await rowOf(SL5)).state === "active", "a present but malformed account (null, empty, a number, an object, an array, upper case, 63 and 65 hex): 400 on both routes, nothing changed: " + JSON.stringify({ enable: badE, delete: badD }));
  const absentE = [];
  for (const body of ["", "not json", "[]", '"x"', "{}"]) absentE.push((await raw(s5, "/api/sync/v1/enable", body)).status);
  ok(absentE.every((x) => x === 200), "enable's body with no account (empty, not JSON, an array, a string, {}): today's answer, 200: " + JSON.stringify(absentE));
  const mm = await raw(s5, "/api/sync/v1/delete", JSON.stringify({ confirm: "delete", generation: g5, account: hashOf(SL6) }));
  const mmb = await mm.json();
  const r5 = await rowOf(SL5), st5 = await stOf(s5);
  ok(mm.status === 409 && mmb.error === "account_mismatch" && r5.state === "active" && r5.generation === g5 && st5.b.state === "active", "delete for another account than the session's: 409 account_mismatch, and nothing deleted (D1 active, the same generation): " + JSON.stringify({ mmb, r5 }));
  // (the page bound to SL5, its cookie now SL6's: the account the page means isn't the one signed in)
  const sw = await raw(s6, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(SL5) }));
  ok(sw.status === 409 && (await sw.json()).error === "account_mismatch" && (await rowOf(SL6)) === null && (await stOf(s6)).b.state === "off", "enable from a page bound to another account than the cookie's: 409, and nothing enabled (no D1 row, still off)");
  const swd = await raw(s6, "/api/sync/v1/delete", JSON.stringify({ confirm: "delete", generation: g5, account: hashOf(SL5) }));
  ok(swd.status === 409 && (await rowOf(SL5)).state === "active", "…and delete from it: 409, SL5's data untouched");
  // (off the allowlist: the mismatch is said first, before the allowlist's 403; its own account gets today's 403)
  const cm = await raw(sc, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(SL5) }));
  const co = await raw(sc, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(C) }));
  ok(cm.status === 409 && co.status === 403, "a session off the allowlist: a mismatch is 409 (before the allowlist), its own account 403 as today: " + JSON.stringify([cm.status, co.status]));
  // (absent: exactly as today, both routes)
  const e6 = await raw(s6, "/api/sync/v1/enable", "{}");
  ok(e6.status === 200 && (await e6.json()).state === "active", "enable with no account: 200, active (as today)");
  const d6 = await raw(s6, "/api/sync/v1/delete", JSON.stringify({ confirm: "delete", generation: await genOf(SL6) }));
  ok(d6.status === 202 && (await until(async () => (await rowOf(SL6))?.state === "purged")), "delete with no account: 202, then purged (as today)");
  // (the matching account: delete goes)
  const d5 = await raw(s5, "/api/sync/v1/delete", JSON.stringify({ confirm: "delete", generation: g5, account: hashOf(SL5) }));
  ok(d5.status === 202 && (await until(async () => (await rowOf(SL5))?.state === "purged")), "delete with the matching account: 202, then purged");
  // (a DEV test-list account, cloud #26: the same rule)
  const TD = "https://testdev.test";
  const tp = await signIn(TP1, TD);
  const tm = await raw(tp, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(SL5) }), TD);
  const te = await raw(tp, "/api/sync/v1/enable", JSON.stringify({ account: hashOf(TP1) }), TD);
  const tst = await stOf(tp, TD);
  ok(tm.status === 409 && te.status === 200 && tst.b.limit_bytes !== null && Number.isSafeInteger(tst.b.used_bytes), "a DEV test-list account: a mismatch 409, its own account 200, and its storage line from the fixed plan: " + JSON.stringify({ limit: tst.b.limit_bytes, used: tst.b.used_bytes }));
  const td = await raw(tp, "/api/sync/v1/delete", JSON.stringify({ confirm: "delete", generation: (await (await stOf(tp, TD)).b).generation, account: hashOf(TP1) }), TD);
  ok(td.status === 202 && (await until(async () => (await rowOf(TP1))?.state === "purged")), "(…and its data deleted again: purged)");
}

// ---- the shared claim and fence vectors (r9 §5.8, 2b r4 §2.4; core's web/sync-protocol/doc-claim-vectors.json), run
// exactly as given against this server, as core's reference server runs them.  Each scenario on a fresh account, two
// sockets a and b past hello.  Controls: `drop` (the next answer of a kind is taken and not compared: a lost answer),
// `hold` (the next batch of a client held before its commit, by the document's gate) and `release`.  Fences are spaced
// a second apart: this server takes at most one a second per document per writer (r9 §5.8), which the vectors don't
// exercise; no expected answer changes
{
  const { readFileSync } = await import("node:fs");
  const V = JSON.parse(readFileSync(join(here, "../../sync-protocol/doc-claim-vectors.json"), "utf8"));
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const sub = (want, got) => {
    if (Array.isArray(want)) return JSON.stringify(want) === JSON.stringify(got);
    if (want && typeof want === "object") return !!got && typeof got === "object" && Object.entries(want).every(([k, v]) => sub(v, got[k]));
    return want === got;
  };
  const expand = (ps) => {
    const patches = ps.map((p) => ({ cseq: p.cseq, id: pid(p.n, p.client), parents: (p.parents ?? []).map(([n, c]) => pid(n, c)), size: Buffer.byteLength(JSON.stringify({ n: p.n })) }));
    const body = Buffer.concat(ps.map((p) => Buffer.from(JSON.stringify({ n: p.n })))).toString("base64");
    return { patches, body };
  };
  const msg = (m) => {
    if (m.t === "batch") return { t: "batch", doc: V.doc, epoch: m.epoch, fgen: m.fgen, ...expand(m.patches), noClaim: true };
    if (m.t === "clear") return { t: "clear", doc: V.doc, expect_head: m.expect_head, fgen: m.fgen, root: expand(m.root), noClaim: true };
    return { ...m, doc: V.doc };
  };
  const quiet = (p, ms = 200) => Promise.race([p.then(() => "answered"), new Promise((r) => setTimeout(() => r("none"), ms))]);
  ok(V.version === 1 && V.scenarios.length === 8, "the claim vectors: version 1, 8 scenarios");
  // (every step that sends or releases is compared: counted, so a runner that skipped some can't pass)
  let compared = 0;
  const want = V.scenarios.reduce((n, sc) => n + sc.steps.filter((st) => st.send || st.control === "release").length, 0);
  for (const [i, sc] of V.scenarios.entries()) {
    const account = CV[i];
    const st = await signIn(account);
    ok((await post(st, "/api/sync/v1/enable", {})).status === 200, `vector ${i + 1}: (sync on)`);
    const so = { a: await socket(st), b: await socket(st) };
    await hello(so.a, "devV000a");
    await hello(so.b, "devV000b");
    const doc = docNs.get(docNs.idFromName(`doc:${hashOf(account)}:${V.doc}`));
    const drop = new Set(), held = {}, lastFence = {};
    let hold = null;
    for (const [j, step] of sc.steps.entries()) {
      const what = `vector ${i + 1} (${sc.name}), step ${j + 1}`;
      if (step.control === "drop") { drop.add(step.t); continue; }
      if (step.control === "hold") { hold = step.client; continue; }
      if (step.control === "release") {
        const h = held[step.answer];
        await doc.open({ name: h.gate });
        const got = await h.answer;
        ok(sub(step.expect, got), `${what}: the held answer ` + JSON.stringify({ want: step.expect, got }));
        compared++;
        continue;
      }
      const s = so[step.from], m = msg(step.send);
      if (m.t === "doc_fence") {
        const wait = 1050 - (Date.now() - (lastFence[step.from] ?? 0));
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
      if (m.t === "batch" && hold !== null && m.patches.some((p) => clientOfId(p.id) === hold)) {
        const gate = `before:${m.patches[0].id}`;
        await doc.hold({ name: gate });
        hold = null;
        const answer = s.ask(m);
        held[step.keep] = { gate, answer };
        ok(step.expect?.none === true && (await quiet(answer)) === "none", `${what}: held, no answer yet`);
        compared++;
        continue;
      }
      const got = await s.ask(m);
      // (counted from its answer: the server counts from when it came, which on a slow machine is well after it was sent)
      if (m.t === "doc_fence") lastFence[step.from] = Date.now();
      if (drop.has(m.t)) {
        drop.delete(m.t);
        ok(step.expect?.none === true && !!got, `${what}: (its answer taken as lost)`);
        compared++;
        continue;
      }
      ok(sub(step.expect, got), `${what}: ` + JSON.stringify({ want: step.expect, got }).slice(0, 600));
      compared++;
    }
    so.a.ws.close();
    so.b.ws.close();
  }
  ok(compared === want && want === 43, `the claim vectors: all ${want} steps compared (${compared})`);
}

// ---- 2b-3 beyond the vectors (r9 §5.8, 2b r4 §2.4, §2.6, §5): the caps, the charge, a stale claim holding nothing, the
// kind, document sockets, and each of the clear's bootstrap conditions and the fgen checks on batches and clears
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const open = async (account, devs = [dev1]) => {
    const st = await signIn(account);
    ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "2b-3: (sync on)");
    const ss = [];
    for (const d of devs) {
      const s = await socket(st);
      await hello(s, d);
      ss.push(s);
    }
    return { st, ss, acct: acctNs.get(acctNs.idFromName("acct:" + hashOf(account))), doc: (d) => docNs.get(docNs.idFromName(`doc:${hashOf(account)}:${d}`)) };
  };
  // (the account's own claim rate, a batch's, waited out: the cases here are the document's caps)
  const claim = async (s, doc, client, epoch = 1) => {
    for (;;) {
      const x = await resendExpired(() => s.ask({ t: "doc_claim", doc, epoch, client }));
      if (!(x?.code === "rate" && x.detail?.message === "too many claims")) return x;
      await new Promise((r) => setTimeout(r, x.detail.retry_after + 10));
    }
  };
  const W1 = "session:" + dev1;
  // ---- the claim's charge, its resend, and the kind
  {
    const { ss: [s], acct, doc } = await open(CW[0]);
    const dc = "c2b3a0000001", K1 = "clientK001";
    const c1 = await claim(s, dc, K1);
    const rc1 = await doc(dc).testRecount();
    ok(c1?.t === "ack" && c1.claim?.client === K1 && c1.claim.fgen === 0 && c1.claim.next_cseq === 1, "2b-3: a first claim: {client, fgen 0, next_cseq 1}: " + JSON.stringify(c1));
    ok(rc1 && rc1.do_bytes === rc1.recount && rc1.do_bytes === META + clientsC(K1, W1, pid(1, K1)), "2b-3: the claim makes the document, and its row is charged as its first batch will leave it, the recount agreeing: " + JSON.stringify(rc1));
    const b1 = await acct.budget();
    ok(b1.holds === 0 && b1.held === 0 && b1.documents === rc1.total, "2b-3: …nothing held after its answer; the account has the document's total: " + JSON.stringify({ held: b1.held, documents: b1.documents }));
    const c2 = await claim(s, dc, K1);
    const rc2 = await recountOf(doc(dc));
    ok(JSON.stringify(c2?.claim) === JSON.stringify(c1.claim) && rc2.total_rev === rc1.total_rev && rc2.do_bytes === rc1.do_bytes, "2b-3: a claim resent gets the same answer and changes nothing: " + JSON.stringify(c2));
    ok((await acct.inspect({ doc: dc }))?.doc?.kind === "", "2b-3: (a document a claim made has no kind yet)");
    const a1 = await s.ask(batch(dc, 1, [[1, pid(1, K1), [], "k"]], { kind: "board" }));
    const rc3 = await recountOf(doc(dc));
    ok(a1?.batch?.new === 1 && (await acct.inspect({ doc: dc }))?.doc?.kind === "board" && rc3.do_bytes === rc3.recount && rc3.do_bytes === rc1.do_bytes + chargeOf(batch(dc, 1, [[1, pid(1, K1), [], "k"]]), 0), "2b-3: its first batch with a kind gives it; the batch charges no clients row again: " + JSON.stringify({ a1: a1?.batch, rc3 }));
    // ---- a stale claim holds nothing and makes nothing; a fence on a document not made is all absent
    const st0 = await claim(s, "c2b3a0000002", "clientK002", 2);
    const bS = await acct.budget();
    ok(st0?.code === "stale_epoch" && st0.detail?.epoch === 1 && st0.detail?.head?.epoch === 1 && (await acct.inspect({ doc: "c2b3a0000002" }))?.doc == null && bS.holds === 0 && bS.held === 0, "2b-3: a claim for epoch 2 of a document not made: stale_epoch {epoch 1}, no hold and no document: " + JSON.stringify(st0));
    const f0 = await s.ask({ t: "doc_fence", doc: "c2b3a0000003", epoch: 1, clients: [{ client: "clientK003", target: 1 }] });
    ok(f0?.t === "ack" && JSON.stringify(f0.fence) === JSON.stringify({ clients: [{ client: "clientK003", absent: true }] }) && (await acct.inspect({ doc: "c2b3a0000003" }))?.doc == null, "2b-3: a fence on a document not made: absent, and nothing made: " + JSON.stringify(f0));
    // ---- the fence's bounds: 8 clients a message (the protocol's), 1 a second per document per writer
    const f9 = await s.ask({ t: "doc_fence", doc: dc, epoch: 1, clients: Array.from({ length: 9 }, (_, i) => ({ client: `clientF00${i}`, target: 1 })) });
    ok(f9?.code === "limit" && f9.detail?.max === 8, "2b-3: a fence of 9 clients is refused, limit 8: " + JSON.stringify(f9));
    await new Promise((r) => setTimeout(r, 1100));
    const fa = await s.ask({ t: "doc_fence", doc: dc, epoch: 1, clients: [{ client: K1, target: 1 }] });
    const fb = await s.ask({ t: "doc_fence", doc: dc, epoch: 1, clients: [{ client: K1, target: 1 }] });
    ok(fa?.t === "ack" && fb?.code === "rate" && fb.detail?.retry_after > 0, "2b-3: a second fence within a second, the same document and writer: rate: " + JSON.stringify({ fa: fa?.fence, fb }));
    // ---- claims: at most 8 a minute per writer per document; at most 16 unused (the default)
    const dm = "c2b3a0000004";
    const m8 = [];
    for (let i = 0; i < 9; i++) m8.push(await claim(s, dm, `clientM00${i}`));
    ok(m8.slice(0, 8).every((x) => x?.t === "ack") && m8[8]?.code === "rate", "2b-3: the 9th claim in a minute, one writer, one document: rate: " + JSON.stringify(m8[8]));
    await doc(dm).testClaimCaps({ perMinute: 1000 });
    const mu = [];
    for (let i = 8; i < 17; i++) mu.push(await claim(s, dm, `clientM0${String(i).padStart(2, "0")}`));
    ok(mu.slice(0, 8).every((x) => x?.t === "ack") && mu[8]?.code === "limit" && mu[8].detail?.limit === "unused_claims" && mu[8].detail.max === 16, "2b-3: the 17th unused claim of a writer: limit unused_claims, 16 (the default): " + JSON.stringify(mu[8]));
    const used = await s.ask(batch(dm, 1, [[1, pid(1, "clientM000"), [], "u"]]));
    const again = await claim(s, dm, "clientM016");
    ok(used?.batch?.new === 1 && again?.t === "ack", "2b-3: a claim used by a batch frees a slot: " + JSON.stringify(again));
    // ---- 4,096 clients an epoch (claims count; the caps lifted to reach it)
    const de = "c2b3a0000005";
    await new Promise((r) => setTimeout(r, 3000));
    await claim(s, de, "clientE0000");
    await doc(de).testClaimCaps({ unused: Number.MAX_SAFE_INTEGER, perMinute: Number.MAX_SAFE_INTEGER });
    let bad = 0;
    for (let i = 1; i < 4096; i++) {
      const x = await doc(de).claim({ account: CW[0], writer: W1, epoch: 1, client: `clientE${String(i).padStart(4, "0")}`, claims_unused: 16, expires: Date.now() + 60_000 });
      if (!x?.ok) bad++;
    }
    const over = await claim(s, de, "clientE4096");
    ok(bad === 0 && over?.code === "limit" && over.detail?.limit === "epoch_clients" && over.detail.max === 4096, "2b-3: the 4,097th client of an epoch: limit epoch_clients, 4,096: " + JSON.stringify({ bad, over }));
    for (const x of [s]) x.ws.close();
  }
  // ---- the admin-set unused claims, clamped: 9, and 1,000 as 64
  for (const [acc, max] of [[CW[1], 9], [CW[2], 64]]) {
    const { ss: [s], doc } = await open(acc);
    const d = "c2b3b0000001";
    await claim(s, d, "clientU000");
    await doc(d).testClaimCaps({ perMinute: 1000 });
    const r = [];
    for (let i = 1; i <= max; i++) r.push(await claim(s, d, `clientU${String(i).padStart(3, "0")}`));
    ok(r.slice(0, max - 1).every((x) => x?.t === "ack") && r[max - 1]?.code === "limit" && r[max - 1].detail?.max === max, `2b-3: claims_unused ${max === 9 ? 9 : "1,000"}: the cap is ${max}: ` + JSON.stringify(r[max - 1]) + " (the first claim not acked: " + JSON.stringify(r.slice(0, max - 1).find((x) => x?.t !== "ack") ?? null) + ")");
    s.ws.close();
  }
  // ---- document sockets: an rw document socket claims and fences through the account object, as its own socket would
  {
    const { st, ss: [s], acct } = await open(CW[3]);
    const dd = "c2b3c0000001";
    await s.ask(batch(dd, 1, [[1, pid(1, "clientD000"), [], "seed"]], { kind: "board" }));
    const t = await s.ask({ t: "ticket", doc: dd });
    const ds = await socket(st, SITE, `/api/sync/v1/doc/${hashOf(CW[3])}/${dd}?ticket=${t.ticket}`);
    const dc = await ds.ask({ t: "doc_claim", doc: dd, epoch: 1, client: "clientD001" });
    const df = await ds.ask({ t: "doc_fence", doc: dd, epoch: 1, clients: [{ client: "clientD001", target: 2 }, { client: "clientD009", target: 1 }] });
    ok(dc?.t === "ack" && dc.claim?.client === "clientD001" && dc.claim.next_cseq === 1, "2b-3: a claim over a document socket: " + JSON.stringify(dc));
    ok(df?.t === "ack" && JSON.stringify(df.fence?.clients) === JSON.stringify([{ client: "clientD001", fgen: 2, next_cseq: 1 }, { client: "clientD009", absent: true }]), "2b-3: a fence over a document socket: " + JSON.stringify(df));
    const ddb = await ds.ask({ ...batch(dd, 1, [[1, pid(2, "clientD001"), [], "d"]]), fgen: { clientD001: 2 }, noClaim: true });
    ok(ddb?.batch?.new === 1 && (await acct.inspect({ doc: dd }))?.doc?.head_seq === 2, "2b-3: …and a batch over it under the new fgen: " + JSON.stringify(ddb));
    ds.ws.close();
    // ---- the clear's bootstrap, each condition (2b r4 §2.4 step 2): the clearing client claimed in the current epoch,
    // by this writer, under its current fgen; the root its next patch; the new-epoch row with fgen carried over
    const dk = "c2b3c0000002", R = "clientR000", O = "clientR001";
    const sb = await socket(st);
    await hello(sb, dev2);
    await s.ask(batch(dk, 1, [[1, pid(1, O), [], "o"]], { kind: "board" }));
    const head1 = { epoch: 1, seq: 1 };
    const root = (client, cseq, n = 50) => ({ patches: [{ cseq, id: pid(n, client), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") });
    const clr = (sock, client, cseq, fgen, n) => sock.ask({ t: "clear", doc: dk, expect_head: head1, fgen: { [client]: fgen }, root: root(client, cseq, n), noClaim: true });
    let x = await clr(s, R, 1, 0);
    ok(x?.code === "unknown_client" && x.detail?.client === R, "2b-3 bootstrap (i): a root from a client not claimed in the current epoch: unknown_client: " + JSON.stringify(x));
    await claim(sb, dk, R);
    x = await clr(s, R, 1, 0);
    ok(x?.code === "forbidden", "2b-3 bootstrap (i): a root from another writer's client: forbidden: " + JSON.stringify(x));
    await claim(s, dk, "clientR002");
    await new Promise((r) => setTimeout(r, 1100));
    await s.ask({ t: "doc_fence", doc: dk, epoch: 1, clients: [{ client: "clientR002", target: 3 }] });
    x = await clr(s, "clientR002", 1, 2);
    ok(x?.code === "fenced" && x.detail?.fgen === 3, "2b-3 bootstrap (i): a root under an older fgen: fenced: " + JSON.stringify(x));
    x = await clr(s, "clientR002", 1, 4);
    ok(x?.code === "invalid" && x.detail?.fgen === 3, "2b-3 bootstrap (i): a root under a newer fgen: invalid: " + JSON.stringify(x));
    x = await clr(s, "clientR002", 2, 3);
    ok(x?.code === "order" && x.detail?.next_cseq === 1, "2b-3 bootstrap (ii): a root not its client's next patch: order: " + JSON.stringify(x));
    const okc = await clr(s, "clientR002", 1, 3);
    ok(okc?.t === "ack" && okc.batch.head.epoch === 2 && okc.batch.new === 1, "2b-3: the clear, its root the next patch under the current fgen: " + JSON.stringify(okc));
    // (iii) the new-epoch row: fgen carried over (3), next_cseq the root's + 1; the clear's resend rule: a resend that
    // isn't its root (another client's) is a new clear on a moved head, conflict
    const c3 = await claim(s, dk, "clientR002", 2);
    ok(c3?.t === "ack" && c3.claim.fgen === 3 && c3.claim.next_cseq === 2, "2b-3 bootstrap (iii): the root's client's new-epoch row, fgen carried over, next_cseq the root's + 1: " + JSON.stringify(c3));
    x = await clr(s, O, 2, 0, 51);
    ok(x?.code === "conflict", "2b-3: a resend whose root isn't the stored root is no resend: conflict: " + JSON.stringify(x));
    const n0 = await s.ask({ ...batch(dk, 2, [[2, pid(60, "clientR002"), [pid(50, "clientR002")], "n"]]), fgen: { clientR002: 2 }, noClaim: true });
    const n1 = await s.ask({ ...batch(dk, 2, [[2, pid(60, "clientR002"), [pid(50, "clientR002")], "n"]]), fgen: { clientR002: 3 }, noClaim: true });
    ok(n0?.code === "fenced" && n1?.batch?.new === 1, "2b-3: in the new epoch, the carried fgen holds: older fenced, current accepted: " + JSON.stringify({ n0, n1: n1?.batch }));
    // ---- checkFgen on batches: one generation for each client, no fewer and no other
    const g1 = await s.ask({ ...batch(dk, 2, [[3, pid(70, "clientR002"), [pid(60, "clientR002")], "g"]]), fgen: {}, noClaim: true });
    const g2 = await s.ask({ ...batch(dk, 2, [[3, pid(70, "clientR002"), [pid(60, "clientR002")], "g"]]), fgen: { clientR002: 3, clientZZZZ: 0 }, noClaim: true });
    const g3 = await s.ask({ ...batch(dk, 2, [[3, pid(70, "clientR002"), [pid(60, "clientR002")], "g"]]), fgen: { clientR002: 4 }, noClaim: true });
    ok(g1?.code === "invalid" && g2?.code === "invalid" && g3?.code === "invalid" && g3.detail?.fgen === 3, "2b-3: a batch's fgen: missing, extra and never given are invalid: " + JSON.stringify([g1?.code, g2?.code, g3]));
    s.ws.close();
    sb.ws.close();
  }
}

// ---- 2b-4, the paged clear (2b r4 §2.4): a clear retires the old epoch, its rows kept and charged until the alarm's
// steps delete them, a stage at a time, bounded in rows, bytes and releases; at most 4 retired epochs; every read and
// answer is the current epoch's.  Driven at the document object (the alarm held), then through the account.
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const own = "c2b4fefe-0001-4fef-8fef-c2b4fefefe01", oh4 = hashOf(own);
  const w4 = { account: own, writer: "session:dev2b4", author: "person", device: "dev2b4" };
  const MAX = Number.MAX_SAFE_INTEGER;
  let t4 = 1;
  const D = (doc) => docNs.get(docNs.idFromName(`doc:${oh4}:${doc}`));
  const mk = async (doc) => {
    const d = D(doc);
    await d.testHoldAlarm({ on: true });
    const m = await d.init({ owner_account: own, owner_hash: oh4, doc, kind: "board", fence_rows: 8, expires: Date.now() + 60_000 });
    await d.testClaimCaps({ unused: MAX, perMinute: MAX });
    ok(m?.ok?.made === true, "2b-4: (a document made) " + JSON.stringify(m));
    return d;
  };
  const claim4 = (d, epoch, client) => d.claim({ account: own, writer: w4.writer, epoch, client, claims_unused: 64, expires: Date.now() + 60_000 });
  const cseq4 = new Map();
  // (a batch of [client, size, blobs?] patches, each client claimed in `epoch` first; its cseqs kept per epoch and client)
  const put = async (d, doc, epoch, patches, extra = {}) => {
    for (const [c] of patches) if (!cseq4.has(`${doc}:${epoch}:${c}`)) await claim4(d, epoch, c);
    const es = patches.map(([c, size, blobs, parents]) => {
      const k = `${doc}:${epoch}:${c}`, n = (cseq4.get(k) ?? 0) + 1;
      cseq4.set(k, n);
      return { cseq: n, id: pid(t4++, c), parents: parents ?? [], size, ...(blobs ? { blobs } : {}) };
    });
    const body = new Uint8Array(es.reduce((n, e) => n + e.size, 0)).fill(97);
    const r = await d.batch({ ...w4, batch: { doc, epoch, patches: es, body }, fgen: Object.fromEntries(es.map((e) => [e.id.slice(12), 0])), pin_expires: Date.now() + 60_000, ...extra });
    return { r, es };
  };
  const clear4 = async (d, doc, head, root = "clientQ0") => {
    const k = `${doc}:${head.epoch}:${root}`;
    if (!cseq4.has(k)) await claim4(d, head.epoch, root);
    const n = (cseq4.get(k) ?? 0) + 1;
    const r = await d.clear({ ...w4, expect_head: head, root: { doc, epoch: head.epoch + 1, patches: [{ cseq: n, id: pid(t4++, root), parents: [], size: 4 }], body: new TextEncoder().encode("root") }, fgen: { [root]: 0 }, pin_expires: Date.now() + 60_000 });
    // (the root's client's row is carried into the new epoch, its next cseq the root's + 1)
    if (r?.ok) cseq4.set(`${doc}:${head.epoch + 1}:${root}`, n);
    return r;
  };
  const exact = async (d) => {
    const rc = await recountOf(d);
    return rc.do_bytes === rc.recount;
  };
  const sha4 = (k) => (0x2b4000 + k).toString(16).padStart(64, "0");

  // ---- the stages, each bounded: 9 batches of 1 MiB (the 8 MiB bound), 3 of 500 blobs each (the releases' bound), and
  // 3 of 500 new clients (1,500 ranges and clients rows: the 1,000-row bound)
  {
    const doc = "c2b4d0000001";
    const d = await mk(doc);
    let head;
    for (let i = 0; i < 9; i++) ({ r: { ok: { head } } } = await put(d, doc, 1, [["clientA0", 1 << 18], ["clientA0", 1 << 18], ["clientA0", 1 << 18], ["clientA0", 1 << 18]]));
    for (let i = 0; i < 3; i++) ({ r: { ok: { head } } } = await put(d, doc, 1, Array.from({ length: 500 }, (_, j) => ["clientB0", 1, [sha4(i * 500 + j)]])));
    for (let i = 0; i < 3; i++) ({ r: { ok: { head } } } = await put(d, doc, 1, Array.from({ length: 500 }, (_, j) => [`clientN${i * 500 + j}`, 1])));
    // (an admission committed in epoch 1: answered as committed before the clear, not after)
    const adm = await put(d, doc, 1, [["clientA1", 3]], { admit: { id: "adm2b4-1", expires: Date.now() + 60_000 } });
    head = adm.r.ok.head;
    const st1 = await d.status({ client: "clientA1", admission: "adm2b4-1" });
    ok(st1.committed === head.seq, "2b-4: (an admission committed in epoch 1, status answers its seq) " + JSON.stringify(st1));
    // (the root's client claimed first, so the rows read before the clear are all the old epoch keeps)
    await claim4(d, 1, "clientQ0");
    cseq4.set(`${doc}:1:clientQ0`, 0);
    const before = await recountOf(d);
    const r0 = await d.testRetired();
    const cl = await clear4(d, doc, head);
    const after = await recountOf(d);
    const r1 = await d.testRetired();
    ok(cl?.ok?.head?.epoch === 2 && cl.ok.head.seq === head.seq + 1 && JSON.stringify(r1.retired) === JSON.stringify([[1, "compaction"]]), "2b-4: the clear raises the epoch and retires the old one, at its first stage: " + JSON.stringify({ head: cl?.ok?.head, retired: r1.retired }));
    ok(JSON.stringify(r1.rows["1"]) === JSON.stringify(r0.rows["1"]) && r1.releases === 0 && after.do_bytes === after.recount && after.do_bytes > before.do_bytes, "2b-4: …the old epoch's rows all kept and still charged, nothing released yet, the charge the recount: " + JSON.stringify({ old: r1.rows["1"], before: before.do_bytes, after: after.do_bytes }));
    // ---- every read and answer is the current epoch's
    const st2 = await d.status({ client: "clientA1", admission: "adm2b4-1" });
    const fz = await d.fence({ ids: [{ id: "adm2b4-1", expires: Date.now() + 60_000 }] });
    ok(st2.committed === undefined && JSON.stringify(fz) === "{}", "2b-4: a retired epoch's admission answers uncommitted, in status and in fence (as when the clear deleted at once): " + JSON.stringify({ st2, fz }));
    const pl = await d.pull({ account: own, epoch: 1, after: 0 });
    const ob = await d.batch({ ...w4, batch: { doc, epoch: 1, patches: [{ cseq: 2, id: pid(t4++, "clientA1"), parents: [], size: 1 }], body: new Uint8Array(1) }, fgen: { clientA1: 0 }, pin_expires: Date.now() + 60_000 });
    const oc = await claim4(d, 1, "clientZ9");
    ok(pl?.error?.code === "epoch" && ob?.error?.code === "epoch" && oc?.error?.code === "stale_epoch", "2b-4: the retired epoch's pull, batch and claim: epoch, epoch, stale_epoch: " + JSON.stringify([pl?.error?.code, ob?.error?.code, oc?.error?.code]));
    // (a parent accepted in the retired epoch isn't accepted in the new one: known() reads the current epoch only)
    const par = await put(d, doc, 2, [["clientA1", 1, undefined, [adm.es[0].id]]]);
    ok(par.r?.error?.code === "order" && par.r.error.detail?.parent === adm.es[0].id, "2b-4: a parent from the retired epoch, its ranges row still there: order, not accepted: " + JSON.stringify(par.r));
    // (a client of the retired epoch claimed again: its patch with the old id's cseq 1 is new, not a resend of the old)
    cseq4.delete(`${doc}:2:clientA1`);
    const again = await d.claim({ account: own, writer: w4.writer, epoch: 2, client: "clientA0", claims_unused: 64, expires: Date.now() + 60_000 });
    const raEnv = { cseq: 1, id: pid(t4++, "clientA0"), parents: [], size: 1 };
    const ra = await d.batch({ ...w4, batch: { doc, epoch: 2, patches: [raEnv], body: new Uint8Array(1) }, fgen: { clientA0: 0 }, pin_expires: Date.now() + 60_000 });
    ok(again?.ok?.next_cseq === 1 && ra?.ok?.new === 1 && Object.keys(ra.ok.resent).length === 0, "2b-4: a retired epoch's client, claimed in the new epoch: next_cseq 1, its first patch new (the old ranges rows unread): " + JSON.stringify({ again, ra: ra?.ok ?? ra }));
    head = ra.ok.head;
    // (its resend: matched against the new epoch's ranges row for cseq 1, never the retired epoch's, whose id differs)
    const ra2 = await d.batch({ ...w4, batch: { doc, epoch: 2, patches: [raEnv], body: new Uint8Array(1) }, fgen: { clientA0: 0 }, pin_expires: Date.now() + 60_000 });
    ok(ra2?.ok?.new === 0 && ra2.ok.resent?.[raEnv.id] === head.seq, "2b-4: …and its resend is acknowledged with the new epoch's seq, the retired epoch's cseq 1 unread: " + JSON.stringify(ra2?.ok ?? ra2));
    // ---- the steps: each its own transaction, the charge the recount after each
    const trace = [];
    let exactAll = true;
    for (let i = 0; i < 40; i++) {
      const s = await d.testRetireSteps({ steps: 1 });
      const r = await d.testRetired();
      exactAll &&= await exact(d);
      trace.push({ stage: s.retired[0]?.[1] ?? "gone", batches: r.rows["1"]?.batches ?? 0, ranges: r.rows["1"]?.ranges ?? 0, clients: r.rows["1"]?.clients ?? 0, releases: s.releases });
      if (!s.more) break;
      // (the releases handed back once 1,000 wait, as the account's acknowledgement would)
      if (s.releases >= 1000 && trace.filter((x) => x.releases >= 1000).length === 2) await d.testDropReleases({ n: 1000 });
    }
    console.log("RETIRE " + JSON.stringify(trace));
    const b0 = r0.rows["1"].batches;
    ok(exactAll, "2b-4: after every deletion step the charge is the recount");
    ok(trace[0].stage === "batches" && trace[0].batches === b0 - 7, "2b-4: the first step: the stages of tables not made pass at once; 7 batches of 1 MiB, the 8 MiB bound: " + JSON.stringify(trace[0]));
    ok(trace[1].batches === b0 - 11 && trace[1].releases === 1000, "2b-4: the next: the last 2 of 1 MiB and 2 of 500 blobs, their 1,000 releases, not the third (the releases' bound): " + JSON.stringify(trace[1]));
    ok(trace[2].batches === trace[1].batches && trace[2].releases === 1000, "2b-4: with 1,000 releases waiting, a step waits: nothing deleted: " + JSON.stringify(trace[2]));
    ok(trace[3].stage === "ranges" && trace[3].batches === 0 && trace[3].releases === 500, "2b-4: once they are handed back, the rest of the batches, the third 500 blobs released; the stage then ranges: " + JSON.stringify(trace[3]));
    const firstR = trace.find((x) => x.ranges < r0.rows["1"].ranges);
    ok(firstR && r0.rows["1"].ranges - firstR.ranges === 1000, "2b-4: ranges, 1,000 rows a step: " + JSON.stringify({ firstR, total: r0.rows["1"].ranges }));
    const firstC = trace.find((x) => x.clients < r0.rows["1"].clients);
    ok(firstC && r0.rows["1"].clients - firstC.clients === 1000, "2b-4: clients, 1,000 rows a step: " + JSON.stringify({ firstC, total: r0.rows["1"].clients }));
    const fin = await d.testRetired();
    ok(trace.at(-1).stage === "gone" && fin.retired.length === 0 && fin.rows["1"] === undefined && fin.rows["2"]?.batches === 2, "2b-4: the old epoch gone, the new epoch's rows untouched: " + JSON.stringify(fin));
    // ---- the current epoch reads as before: its root, and the patch after it
    const p2 = await d.pull({ account: own, epoch: 2, after: 0 });
    ok(p2?.ok?.items?.length === 2 && p2.ok.items[0].seq === cl.ok.head.seq, "2b-4: the new epoch's pull: the root and the patch after it: " + JSON.stringify(p2?.ok?.items?.map((x) => x.seq)));
  }

  // ---- at most 4 retired epochs: a fifth clear is refused with limit, changing nothing, until a deletion ends
  {
    const doc = "c2b4d0000002";
    const d = await mk(doc);
    let { r: { ok: { head } } } = await put(d, doc, 1, [["clientA0", 10]]);
    for (let i = 0; i < 4; i++) {
      const c = await clear4(d, doc, head);
      ok(c?.ok?.head?.epoch === head.epoch + 1, `2b-4: (clear ${i + 1} of 4) ` + JSON.stringify(c));
      head = c.ok.head;
    }
    const r4 = await d.testRetired(), rc4 = await recountOf(d);
    const c5 = await clear4(d, doc, head);
    const r5 = await d.testRetired(), rc5 = await recountOf(d);
    ok(c5?.error?.code === "limit" && c5.error.detail?.limit === "retired_epochs" && c5.error.detail.max === 4 && c5.error.detail.retry_after > 0, "2b-4: a fifth clear while 4 epochs are retired: limit retired_epochs, 4: " + JSON.stringify(c5));
    ok(JSON.stringify(r5) === JSON.stringify(r4) && rc5.do_bytes === rc4.do_bytes && rc5.total_rev === rc4.total_rev, "2b-4: …and nothing changed: the head, the retired epochs, the charge: " + JSON.stringify({ r5: r5.retired, rc5 }));
    ok(JSON.stringify(r4.retired) === JSON.stringify([[1, "compaction"], [2, "compaction"], [3, "compaction"], [4, "compaction"]]), "2b-4: (4 retired, lowest first) " + JSON.stringify(r4.retired));
    // (the lowest epoch's deletion first; once it ends, the fifth clear is admitted)
    let s;
    for (let i = 0; i < 10 && (s = await d.testRetireSteps({ steps: 1 })) && s.retired[0]?.[0] === 1; i++);
    ok(JSON.stringify(s.retired.map(([e]) => e)) === JSON.stringify([2, 3, 4]), "2b-4: the lowest retired epoch is deleted first: " + JSON.stringify(s.retired));
    const c6 = await clear4(d, doc, head);
    ok(c6?.ok?.head?.epoch === 6 && (await exact(d)), "2b-4: …then the fifth clear is admitted: " + JSON.stringify(c6?.ok?.head ?? c6));
  }

  // ---- a document at its caps still clears: the root is the one write over them; the next batch waits for the deletion
  {
    const doc = "c2b4d0000003";
    const d = await mk(doc);
    let head;
    for (let i = 0; i < 4; i++) ({ r: { ok: { head } } } = await put(d, doc, 1, [["clientA0", 4000]]));
    // (the root's client claimed before the caps are reached: a claim is a charged row too)
    await claim4(d, 1, "clientQ0");
    cseq4.set(`${doc}:1:clientQ0`, 0);
    const rc = await recountOf(d);
    // (not when there was no document to recount: that check has already failed, and its NaNs aren't passed on)
    if (rc !== NO_RECOUNT) await d.testSetCaps({ do_bytes: rc.do_bytes + 100, total: rc.total + 100 });
    const full = await put(d, doc, 1, [["clientA0", 4000]]);
    ok(full.r?.error?.code === "limit" && full.r.error.detail?.limit === "doc_bytes", "2b-4: (the document at its caps: a batch refused, limit) " + JSON.stringify(full.r));
    cseq4.set(`${doc}:1:clientA0`, 4);
    const c = await clear4(d, doc, head);
    const rcc = await recountOf(d);
    ok(c?.ok?.head?.epoch === 2 && rcc.do_bytes > rc.do_bytes + 100 && rcc.do_bytes === rcc.recount, "2b-4: at its caps the clear is admitted, its root over them (the old rows still count): " + JSON.stringify({ head: c?.ok?.head ?? c, do_bytes: rcc.do_bytes }));
    const wait = await put(d, doc, 2, [["clientQ0", 10]]);
    ok(wait.r?.error?.code === "limit", "2b-4: …the next batch refused until the old epoch is deleted: " + JSON.stringify(wait.r?.error?.code));
    while ((await d.testRetireSteps({ steps: 1 })).more);
    cseq4.set(`${doc}:2:clientQ0`, 1);
    const go = await put(d, doc, 2, [["clientQ0", 10]]);
    ok(go.r?.ok?.new === 1, "2b-4: …and accepted once it is: " + JSON.stringify(go.r?.ok ?? go.r));
    await d.testSetCaps(null);
  }

  // ---- an abort between steps: the next step finds what is left (no cursor), nothing deleted twice, the charge exact
  {
    const doc = "c2b4d0000004";
    const d = await mk(doc);
    let head;
    for (let i = 0; i < 3; i++) ({ r: { ok: { head } } } = await put(d, doc, 1, Array.from({ length: 500 }, (_, j) => [`clientN${i * 500 + j}`, 1])));
    await clear4(d, doc, head);
    let steps = 0, aborted = 0;
    for (; steps < 40; steps++) {
      const s = await D(doc).testRetireSteps({ steps: 1 });
      if (!s.more) break;
      if (steps % 2 === 0) {
        try {
          await D(doc).testAbort();
        } catch {
          aborted++;
        }
        await D(doc).testHoldAlarm({ on: true });
      }
    }
    const fin = await D(doc).testRetired();
    ok(aborted > 0 && fin.retired.length === 0 && fin.rows["1"] === undefined && (await exact(D(doc))), "2b-4: deletion steps with the object aborted between them: resumed, the old epoch gone, the charge exact: " + JSON.stringify({ aborted, steps, fin: fin.rows }));
  }

  // ---- through the account: the alarm deletes the old epoch in steps, and reports the totals to the account
  {
    const st = await signIn(CP);
    ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "2b-4: (sync on)");
    const s = await socket(st);
    await hello(s, dev1);
    const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CP)));
    const doc = "c2b4e0000001", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CP)}:${doc}`));
    for (let i = 0; i < 3; i++) await s.ask(batch(doc, 1, [[i + 1, pid(100 + i, "clientP000"), i ? [pid(99 + i, "clientP000")] : [], "p".repeat(1000)]], i ? {} : { kind: "board" }));
    const before = await dd.testRetired();
    const c = await s.ask({ t: "clear", doc, expect_head: { epoch: 1, seq: 3 }, root: { patches: [{ cseq: 1, id: pid(200, "clientPR00"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
    ok(c?.t === "ack" && c.batch.head.epoch === 2 && before.rows["1"]?.batches === 3, "2b-4: a clear through the account: " + JSON.stringify(c?.batch?.head ?? c));
    ok(await until(async () => (await dd.testRetired()).retired.length === 0), "2b-4: …the alarm deletes the old epoch, step by step, to its end");
    const rc = await recountOf(dd);
    ok(await until(async () => Number((await acct.inspect({ doc }))?.doc?.bytes) === rc.total), "2b-4: …and the account hears the document's total after the deletion: " + JSON.stringify({ doc: rc.total, acct: (await acct.inspect({ doc }))?.doc?.bytes }));
    const p1 = await s.ask({ t: "pull", doc, epoch: 1, after: 0 });
    const p2 = await s.ask({ t: "pull", doc, epoch: 2, after: 0 });
    ok(p1?.code === "epoch" && p2?.items?.length === 1, "2b-4: the old epoch's pull answers epoch; the new one's has its root: " + JSON.stringify({ p1: p1?.code, p2: p2?.items?.length }));
    // ---- CORR-42-REV-A-1: a document socket's batch committed in epoch 1, its answer held across a clear, and a
    // watcher attached after the clear: the answer reaches its sender, and no retired body reaches anyone
    {
      const dw = "c2b4e0000002", dwd = docNs.get(docNs.idFromName(`doc:${hashOf(CP)}:${dw}`));
      const path = (t) => `/api/sync/v1/doc/${hashOf(CP)}/${dw}?ticket=${t}`;
      await s.ask(batch(dw, 1, [[1, pid(300, "clientPW00"), [], "seed"]], { kind: "board" }));
      const d1 = await socket(st, SITE, path((await s.ask({ t: "ticket", doc: dw })).ticket));
      const held = pid(310, "clientPW01");
      await dwd.hold({ name: `after:${held}` });
      const pending = d1.ask(batch(dw, 1, [[1, held, [], "OLD-PRIVATE"]]));
      ok(await until(async () => (await dwd.testRetired())?.rows?.["1"]?.batches === 2), "CORR-42-REV-A-1: (the socket's batch committed in epoch 1, its answer held)");
      // (the alarm held too, so the retired row is still there when the answer comes: the deletion's progress must not
      // be what hides it)
      await dwd.testHoldAlarm({ on: true });
      const cw = await s.ask({ t: "clear", doc: dw, expect_head: { epoch: 1, seq: 2 }, root: { patches: [{ cseq: 1, id: pid(320, "clientPWR0"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
      const s2 = await socket(st);
      await hello(s2, dev2);
      const w = await socket(st, SITE, path((await s2.ask({ t: "ticket", doc: dw })).ticket));
      ok(cw?.t === "ack" && cw.batch.head.epoch === 2 && w.status === 101, "CORR-42-REV-A-1: (cleared to epoch 2 meanwhile; a watcher attached after the clear) " + JSON.stringify(cw?.batch?.head ?? cw));
      const heard = w.next((m) => m.t === "batches");
      await dwd.open({ name: `after:${held}` });
      const ack = await pending;
      const got = await heard;
      ok(ack?.t === "ack" && ack.batch?.seq === 2 && ack.batch.new === 1, "CORR-42-REV-A-1: the held answer reaches its sender: its own batch, committed in epoch 1: " + JSON.stringify(ack?.batch ?? ack));
      const kept = await dwd.testRetired();
      ok(kept?.rows?.["1"]?.batches === 2, "CORR-42-REV-A-1: (the retired batch still stored when its answer came) " + JSON.stringify(kept?.rows));
      ok(got === null && !w.queue.some((m) => m.t === "batches"), "CORR-42-REV-A-1: …and no retired body reaches the watcher (nor anyone): " + JSON.stringify(got).slice(0, 300));
      await dwd.testHoldAlarm({ on: false });
      // (a current-epoch batch over the same socket still reaches the watcher)
      const live = w.next((m) => m.t === "batches");
      const now2 = await d1.ask({ ...batch(dw, 2, [[2, pid(330, "clientPWR0"), [pid(320, "clientPWR0")], "NEW"]]), fgen: { clientPWR0: 0 }, noClaim: true });
      const lv = await live;
      ok(now2?.batch?.new === 1 && lv?.epoch === 2 && lv.items?.[0]?.seq === now2.batch.seq && payloads(lv.items[0])[0] === "NEW", "CORR-42-REV-A-1: a current-epoch batch still reaches the watcher at once: " + JSON.stringify(lv).slice(0, 300));
      for (const x of [d1, s2, w]) x.ws.close();
    }
    s.ws.close();
  }
}

// ---- 2b-5, the two-phase purge (2b r4 §2.5): a document answers `deleting` while its alarm deletes it in bounded
// pages, then `done` once its storage is gone, every time; an expired call is refused before any storage access; a
// deleted document takes no write; the account's row is `deleting` (docs.deleted) before the first call and goes only
// with the `done`, through lost answers, a duplicate purge, an account restart and a document crash between pages
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const own = "c2b5fefe-0001-4fef-8fef-c2b5fefefe01", oh5 = hashOf(own);
  const w5 = { account: own, writer: "session:dev2b5", author: "person", device: "dev2b5" };
  const D = (doc) => docNs.get(docNs.idFromName(`doc:${oh5}:${doc}`));
  const later = () => Date.now() + 60_000;
  // ---- at the document: the phases, the bounds, the refusals
  {
    const doc = "c2b5d0000001", d = D(doc);
    await d.testHoldAlarm({ on: true });
    const old = await d.init({ owner_account: own, owner_hash: oh5, doc, kind: "board", fence_rows: 8, expires: Date.now() - 1 });
    const none = await d.init({ owner_account: own, owner_hash: oh5, doc, kind: "board", fence_rows: 8 });
    ok(old?.error?.code === "busy" && none?.error?.code === "busy" && (await d.purge({ expires: later() }))?.ok?.state === "done", "2b-5: an init past its expiry, or with none, is refused and makes nothing (purge: done)");
    ok((await d.init({ owner_account: own, owner_hash: oh5, doc, kind: "board", fence_rows: 8, expires: later() }))?.ok?.made === true, "2b-5: (a document made)");
    await d.testClaimCaps({ unused: Number.MAX_SAFE_INTEGER, perMinute: Number.MAX_SAFE_INTEGER });
    // (1,500 clients rows and ranges rows, 3 batches: a purge of more than one page)
    let t = 1;
    for (let i = 0; i < 3; i++) {
      const es = Array.from({ length: 500 }, (_, j) => ({ cseq: 1, id: pid(t++, `clientN${i * 500 + j}`), parents: [], size: 1 }));
      for (const e of es) await d.claim({ account: own, writer: w5.writer, epoch: 1, client: e.id.slice(12), claims_unused: 64, expires: later() });
      const r = await d.batch({ ...w5, batch: { doc, epoch: 1, patches: es, body: new Uint8Array(500) }, fgen: Object.fromEntries(es.map((e) => [e.id.slice(12), 0])), pin_expires: later() });
      ok(r?.ok?.new === 500, `2b-5: (a batch of 500 new clients, ${i + 1} of 3)`);
    }
    const expired = await d.purge({ expires: Date.now() - 1 });
    ok(expired?.error?.code === "busy" && (await d.testRetired())?.rows?.["1"]?.batches === 3, "2b-5: a purge past its expiry is refused before any storage access: nothing marked: " + JSON.stringify(expired));
    const p1 = await d.purge({ expires: later() });
    const p2 = await d.purge({ expires: later() });
    ok(p1?.ok?.state === "deleting" && p2?.ok?.state === "deleting", "2b-5: a purge of a document with storage: deleting, and again for its repeat (a lost answer, a duplicate purge)");
    // (a deleted document takes no write and answers no read but purge, info and its alarm)
    const b = await d.batch({ ...w5, batch: { doc, epoch: 1, patches: [{ cseq: 2, id: pid(t++, "clientN0"), parents: [], size: 1 }], body: new Uint8Array(1) }, fgen: { clientN0: 0 }, pin_expires: later() });
    const c = await d.claim({ account: own, writer: w5.writer, epoch: 1, client: "clientZ0", claims_unused: 64, expires: later() });
    const pl = await d.pull({ account: own, epoch: 1, after: 0 });
    const re = await d.init({ owner_account: own, owner_hash: oh5, doc, kind: "board", fence_rows: 8, expires: later() });
    const fz = await d.fence({ ids: [{ id: "adm2b5", expires: later() }] });
    ok([b, c, pl, re].every((x) => x?.error?.code === "unknown_doc") && JSON.stringify(fz) === "{}", "2b-5: while deleting: batch, claim, pull and init answer unknown_doc, and a fence writes nothing: " + JSON.stringify([b?.error?.code, c?.error?.code, pl?.error?.code, re?.error?.code, fz]));
    // (and nothing is written: a fence, a session fence, an access change; accepted answers nothing; CORR-43-REV-A-1's note)
    const n0 = await d.testCounts();
    await d.fence({ ids: [{ id: "adm2b5-2", expires: later() }] });
    await d.fenceSession({ session: "e".repeat(64), expires: later(), keepOpen: true });
    const sa = await d.setAccess({ account: "c2b5fefe-0002-4fef-8fef-c2b5fefefe02", role: "editor" });
    const ac = await d.accepted({ ids: [{ epoch: 1, id: pid(1, "clientN0") }] });
    const n1 = await d.testCounts();
    ok(n1.fenced === n0.fenced && n1.session_fences === n0.session_fences && n1.acl === n0.acl && sa?.error?.code === "unknown_doc" && JSON.stringify(ac?.ok) === "[]", "2b-5: while deleting, a fence, a session fence and an access change write no row (fenced, session_fences and acl unchanged), and accepted answers nothing: " + JSON.stringify({ n0, n1, sa: sa?.error?.code, ac }));
    // ---- the pages: each its own transaction, at most 1,000 rows; an abort between them loses nothing
    const trace = [];
    for (let i = 0; i < 20; i++) {
      const r0 = await D(doc).testRetired();
      const pg = await D(doc).testPurgePages({ pages: 1 });
      const r1 = await D(doc).testRetired();
      const n = (r) => (r?.rows?.["1"]?.batches ?? 0) + (r?.rows?.["1"]?.ranges ?? 0) + (r?.rows?.["1"]?.clients ?? 0);
      trace.push({ before: n(r0), after: n(r1), more: pg?.more });
      if (!pg?.more) break;
      if (i === 1) {
        try {
          await D(doc).testAbort();
        } catch {}
        await D(doc).testHoldAlarm({ on: true });
        ok((await D(doc).purge({ expires: later() }))?.ok?.state === "deleting", "2b-5: …after an abort between pages: still deleting");
      }
    }
    console.log("PURGE " + JSON.stringify(trace));
    ok(trace.length >= 4 && trace.every((x) => x.before - x.after <= 1000) && trace.at(-1).after === 0 && trace.at(-1).more === false, "2b-5: the pages: at most 1,000 rows each, to the end, across an abort: " + JSON.stringify(trace));
    ok((await D(doc).purge({ expires: later() }))?.ok?.state === "deleting", "2b-5: rows gone but the storage not yet: still deleting");
    const fin = await D(doc).testPurgePages({ pages: 1, finish: true });
    const dn = [await D(doc).purge({ expires: later() }), await D(doc).purge({ expires: later() })];
    ok(fin?.storage === false && dn.every((x) => x?.ok?.state === "done"), "2b-5: the storage deleted: done, and done again (a lost done)");
    const late = await D(doc).init({ owner_account: own, owner_hash: oh5, doc, kind: "board", fence_rows: 8, expires: Date.now() - 1 });
    ok(late?.error?.code === "busy" && (await D(doc).purge({ expires: later() }))?.ok?.state === "done", "2b-5: an old init arriving after the deletion, past its expiry: refused, nothing made again");
  }
  // ---- the alarm runs the pages by itself, to done
  {
    const doc = "c2b5d0000002", d = D(doc);
    await d.init({ owner_account: own, owner_hash: oh5, doc, kind: "board", fence_rows: 8, expires: later() });
    await d.claim({ account: own, writer: w5.writer, epoch: 1, client: "clientA0", claims_unused: 64, expires: later() });
    await d.batch({ ...w5, batch: { doc, epoch: 1, patches: [{ cseq: 1, id: pid(1, "clientA0"), parents: [], size: 3 }], body: new Uint8Array(3) }, fgen: { clientA0: 0 }, pin_expires: later() });
    ok((await d.purge({ expires: later() }))?.ok?.state === "deleting", "2b-5: (a small document's purge: deleting)");
    ok(await until(async () => (await D(doc).purge({ expires: later() }))?.ok?.state === "done"), "2b-5: …its alarm deletes it to the end: done");
  }
  // ---- through the account: the rows marked before the first call, kept while deleting, across a restart
  {
    const st = await signIn(CQ);
    ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "2b-5: (sync on)");
    const s = await socket(st);
    await hello(s, dev1);
    const acct = () => acctNs.get(acctNs.idFromName("acct:" + hashOf(CQ)));
    const da = "c2b5e0000001", db2 = "c2b5e0000002";
    const dd = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(CQ)}:${doc}`));
    await s.ask(batch(da, 1, [[1, pid(1, "clientQA00"), [], "a"]], { kind: "board" }));
    await s.ask(batch(db2, 1, [[1, pid(2, "clientQB00"), [], "b"]], { kind: "notebook" }));
    // (A's document held deleting: its alarm does nothing until released)
    await dd(da).testHoldAlarm({ on: true });
    await acct().holdPurge({ on: true });
    ok((await del(st, CQ)).status === 202, "2b-5: (Delete my synced data)");
    const s1 = await acct().purgeStepOnce();
    const ia = await acct().inspect({ doc: da }), ib = await acct().inspect({ doc: db2 });
    ok(s1?.done === false && ia?.doc?.deleted != null && ib?.doc?.deleted != null, "2b-5: the account marks each document's row deleting before its first purge call, and keeps them while the documents answer deleting: " + JSON.stringify({ a: ia?.doc, b: ib?.doc }));
    ok((await dd(da).purge({ expires: later() }))?.ok?.state === "deleting", "2b-5: (A's document still deleting, its alarm held)");
    // (an account restart mid-purge: its rows are durable, and it goes on)
    await acct().crash().catch(() => {});
    await until(async () => (await acct().lifecycle().catch(() => null)) !== null);
    await acct().wakeNow();
    const woke = Date.now();
    // (an alarm that finds the account deleting sets the next one as it ends: one set for later than this means it ran)
    ok(await until(async () => ((await acct().lifecycle())?.alarm ?? 0) > woke), "2b-5: (the restarted account's alarm ran)");
    ok((await acct().purgeStepTimes()).length === 0 && (await acct().lifecycle())?.state === "deleting", "2b-5: a held purge stays held through the restart: its alarm took no step, the account still deleting");
    ok(await until(async () => { await acct().purgeStepOnce(); return (await acct().inspect({ doc: db2 }))?.doc == null; }), "2b-5: after an account restart, B's document answers done and its row goes, in the transaction that records it");
    ok((await acct().inspect({ doc: da }))?.doc?.deleted != null, "2b-5: …while A's row stays deleting: it hasn't answered done");
    await dd(da).testHoldAlarm({ on: false });
    await dd(da).purge({ expires: later() });
    // (the restart dropped the account's alarm, as a lost alarm would: its steps are driven here to the end)
    ok(await until(async () => { const r = await acct().purgeStepOnce(); return r === null || r.done; }, 20_000), "2b-5: (the account's purge steps, to the end)");
    ok(await until(async () => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(CQ)).first())?.state === "purged", 20_000), "2b-5: A's document then finishes, and the purge runs to its end: purged");
    ok((await dd(da).purge({ expires: later() }))?.ok?.state === "done" && (await dd(db2).purge({ expires: later() }))?.ok?.state === "done", "2b-5: both documents' objects hold nothing: done");
  }
}

// ---- #43's fix round (CORR-43-REV-A-1, LIMIT-43-REV-D-1): socket work suspended across a document's purge is
// fenced, and purge pages bound ranges' bytes
{
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const later = () => Date.now() + 60_000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // ---- large ranges rows: a page stops on bytes before 1,000 rows, and the next pages finish (LIMIT-43-REV-D-1)
  {
    const own = "c2b5fefe-0003-4fef-8fef-c2b5fefefe03", oh = hashOf(own), doc = "c2b5d0000009";
    const d = docNs.get(docNs.idFromName(`doc:${oh}:${doc}`));
    await d.testHoldAlarm({ on: true });
    await d.init({ owner_account: own, owner_hash: oh, doc, kind: "board", fence_rows: 8, expires: later() });
    await d.testSeedRanges({ rows: 600, ids: 200 });
    ok((await d.purge({ expires: later() }))?.ok?.state === "deleting", "LIMIT-43-REV-D-1: (600 ranges rows of 200 76-character ids each, about 16 KB each; purged: deleting)");
    const left = [600];
    for (let i = 0; i < 10; i++) {
      const pg = await d.testPurgePages({ pages: 1 });
      const n = (await d.testCounts())?.ranges ?? 0;
      left.push(n);
      if (!pg?.more) break;
    }
    const first = left[0] - left[1];
    ok(first > 0 && first < 600 && first * 200 * 79 <= (8 << 20) + 200 * 79, "LIMIT-43-REV-D-1: a page stops on the 8 MiB byte bound before 1,000 rows: the first deleted " + first + " of 600 ranges rows: " + JSON.stringify(left));
    ok(left.at(-1) === 0 && left.length >= 3, "LIMIT-43-REV-D-1: …and the next pages finish them: " + JSON.stringify(left));
  }
  // ---- through the sockets
  const st = await signIn(CT);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "CORR-43-REV-A-1: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CT)));
  const path = (doc, t) => `/api/sync/v1/doc/${hashOf(CT)}/${doc}?ticket=${t}`;
  const ticket = async (doc) => (await s.ask({ t: "ticket", doc })).ticket;
  const leases = async () => (await acct.inspect({}))?.leases;
  // (1) a redemption held across the purge: no attach after it; the redeemed lease released
  {
    const doc = "c2b5f0000001", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CT)}:${doc}`));
    await s.ask(batch(doc, 1, [[1, pid(1, "clientT000"), [], "t"]], { kind: "board" }));
    const c0 = await socket(st, SITE, path(doc, await ticket(doc)));
    ok(c0.status === 101, "CORR-43-REV-A-1: (the live control: an attach before the purge)");
    const L0 = await leases();
    const t1 = await ticket(doc);
    await acct.holdRedeem({});
    const pend = socket(st, SITE, path(doc, t1));
    ok(await until(() => acct.redeemHeld()), "CORR-43-REV-A-1: (the redemption reached its hold)");
    await dd.testHoldAlarm({ on: true });
    ok((await dd.purge({ expires: later() }))?.ok?.state === "deleting", "CORR-43-REV-A-1: (the document purged while the redemption is held: deleting, its pages held)");
    await acct.holdRedeem({ release: true });
    const late = await pend;
    ok(late.status === 404, "CORR-43-REV-A-1: a redemption that resumes after the purge attaches nothing: 404 (" + late.status + ")");
    ok(await until(async () => (await leases()) <= L0), "CORR-43-REV-A-1: …and its lease is released: " + JSON.stringify({ L0, now: await leases() }));
    ok(await until(() => c0.closed !== null || c0.queue.some((m) => m.t === "revoked")), "CORR-43-REV-A-1: (the socket attached before the purge was told and closed by it) " + JSON.stringify({ closed: c0.closed, got: c0.queue.map((m) => m.t) }));
  }
  // (2) a socket batch's answer held across the purge, with a watcher's redemption held across it too: the watcher
  // doesn't attach, and no retained body reaches anyone
  {
    const doc = "c2b5f0000002", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CT)}:${doc}`));
    await s.ask(batch(doc, 1, [[1, pid(10, "clientT001"), [], "seed"]], { kind: "board" }));
    const d1 = await socket(st, SITE, path(doc, await ticket(doc)));
    const held = pid(20, "clientT002");
    await dd.hold({ name: `after:${held}` });
    d1.ask(batch(doc, 1, [[1, held, [], "DELETED-BODY"]]));
    ok(await until(async () => (await dd.testCounts())?.batches === 2), "CORR-43-REV-A-1: (the socket's batch committed, its answer held)");
    const tw = await ticket(doc);
    await acct.holdRedeem({});
    const pendW = socket(st, SITE, path(doc, tw));
    ok(await until(() => acct.redeemHeld()), "CORR-43-REV-A-1: (the redemption reached its hold)");
    await dd.testHoldAlarm({ on: true });
    await dd.purge({ expires: later() });
    await acct.holdRedeem({ release: true });
    const w = await pendW;
    await dd.open({ name: `after:${held}` });
    await sleep(500);
    ok(w.status === 404 && !(w.queue ?? []).some((m) => m.t === "batches"), "CORR-43-REV-A-1: the watcher whose redemption resumes after the purge doesn't attach, and no retained body reaches anyone: " + JSON.stringify({ status: w.status, got: (w.queue ?? []).filter((m) => m.t === "batches").length }));
    ok(await until(() => d1.closed !== null), "CORR-43-REV-A-1: (the sender's socket was closed by the purge)");
  }
  // (3) a redemption resuming after deleteAll and a new document of the same name: refused, nothing read from tables gone
  {
    const doc = "c2b5f0000003", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CT)}:${doc}`));
    await s.ask(batch(doc, 1, [[1, pid(30, "clientT003"), [], "old"]], { kind: "board" }));
    const t3 = await ticket(doc);
    await acct.holdRedeem({});
    const pend = socket(st, SITE, path(doc, t3));
    ok(await until(() => acct.redeemHeld()), "CORR-43-REV-A-1: (the redemption reached its hold)");
    await dd.testHoldAlarm({ on: true });
    await dd.purge({ expires: later() });
    const fin = await dd.testPurgePages({ pages: 100, finish: true });
    const re = await dd.init({ owner_account: CT, owner_hash: hashOf(CT), doc, kind: "board", fence_rows: 8, expires: later() });
    ok(fin?.storage === false && re?.ok?.made === true, "CORR-43-REV-A-1: (the document deleted to the end, then made again: a new generation of the same name)");
    await acct.holdRedeem({ release: true });
    const late = await pend;
    ok(late.status === 404, "CORR-43-REV-A-1: a redemption from before the deletion, resuming after it and the new document, attaches nothing: 404 (" + late.status + ")");
  }
  // (4) a redemption resuming after deleteAll, with no document made again: 404, no exception, the lease released
  {
    const doc = "c2b5f0000004", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CT)}:${doc}`));
    await s.ask(batch(doc, 1, [[1, pid(40, "clientT004"), [], "gone"]], { kind: "board" }));
    const L0 = await leases();
    const t4 = await ticket(doc);
    await acct.holdRedeem({});
    const pend = socket(st, SITE, path(doc, t4));
    ok(await until(() => acct.redeemHeld()), "CORR-43-R2-REV-A-1: (the redemption reached its hold)");
    await dd.testHoldAlarm({ on: true });
    await dd.purge({ expires: later() });
    const fin = await dd.testPurgePages({ pages: 100, finish: true });
    ok(fin?.storage === false, "CORR-43-R2-REV-A-1: (deleted to the end, nothing made again)");
    await acct.holdRedeem({ release: true });
    const late = await pend;
    ok(late.status === 404, "CORR-43-R2-REV-A-1: a redemption resuming after deleteAll, with no document left, answers 404 and throws nothing (" + late.status + ")");
    ok(await until(async () => (await leases()) <= L0), "CORR-43-R2-REV-A-1: …and its lease is released to the account: " + JSON.stringify({ L0, now: await leases() }));
  }
  // (5) a same-clock remake: the new document's created set to the old one's; the incarnation still tells them apart
  {
    const doc = "c2b5f0000005", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CT)}:${doc}`));
    await s.ask(batch(doc, 1, [[1, pid(50, "clientT005"), [], "one"]], { kind: "board" }));
    const t5 = await ticket(doc);
    const was = await dd.testSetCreated({ created: 1_800_000_000_000 });
    await acct.holdRedeem({});
    const pend = socket(st, SITE, path(doc, t5));
    ok(await until(() => acct.redeemHeld()), "CORR-43-R2-REV-A-2: (the redemption reached its hold)");
    await dd.testHoldAlarm({ on: true });
    await dd.purge({ expires: later() });
    await dd.testPurgePages({ pages: 100, finish: true });
    const re = await dd.init({ owner_account: CT, owner_hash: hashOf(CT), doc, kind: "board", fence_rows: 8, expires: later() });
    const now = await dd.testSetCreated({ created: 1_800_000_000_000 });
    ok(re?.ok?.made === true && now.created === was.created && now.incarnation !== was.incarnation, "CORR-43-R2-REV-A-2: (remade with the same created, a new incarnation) " + JSON.stringify({ was, now }));
    await acct.holdRedeem({ release: true });
    const late = await pend;
    ok(late.status === 404, "CORR-43-R2-REV-A-2: a redemption from before the deletion, resuming after a same-clock remake, attaches nothing: 404 (" + late.status + ")");
  }

  s.ws.close();
}

// ---- 2b-6, the charged outbox (2b r4 §4.4): a key's bytes move from files into its outbox row and are counted until R2
// has deleted the object; a row of unknown size (from before 2b-6) counts MAX_PUT until the alarm's HEAD learns it,
// or deletes the row if the object is gone; a repeat keeps the larger; the charge never undercounts, through R2
// failing, a HEAD failing and a restart mid-backfill
{
  const st = await signIn(CR);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "2b-6: (sync on)");
  const acct = () => acctNs.get(acctNs.idFromName("acct:" + hashOf(CR)));
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "sync");
  const b0 = await acct().budget();
  const M = b0.max_put;
  ok(b0.outbox === 0 && M > 0, "2b-6: (an empty outbox counts nothing) " + JSON.stringify({ outbox: b0.outbox, M }));
  // ---- legacy rows (NULL): MAX_PUT each, while R2 fails both ways
  await acct().testFailR2({ delete: true, head: true });
  await bucket.put("s/test/0", Buffer.alloc(1234, 1));
  ok((await acct().seed({ outbox: 3 })) === 3, "2b-6: (3 rows of unknown size, as an account made before 2b-6 holds; s/test/0 exists in R2, 1 and 2 don't)");
  const b1 = await acct().budget();
  ok(b1.outbox === 3 * M, "2b-6: each unknown row counts MAX_PUT: " + JSON.stringify({ outbox: b1.outbox }));
  ok(b1.sync_used === b1.files + b1.documents + b1.held + b1.outbox && b1.sync_used >= 3 * M, "2b-6: …and the outbox counts in the budget sync is held to (syncUsed): " + JSON.stringify({ sync_used: b1.sync_used, files: b1.files, documents: b1.documents, held: b1.held, outbox: b1.outbox }));
  await acct().wakeNow();
  await new Promise((r) => setTimeout(r, 600));
  const b2 = await acct().budget();
  ok(b2.outbox === 3 * M && b2.outbox_rows.every((r) => r.bytes === null), "2b-6: with R2's delete and HEAD failing, the rows stay unknown and still count MAX_PUT each: never under: " + JSON.stringify(b2.outbox_rows));
  // ---- a restart mid-backfill; then HEAD works (delete still failing): sizes learned, absent objects' rows gone
  await acct().crash().catch(() => {});
  // (its first alarm comes while R2 still fails, as before it: nothing deleted, nothing learned)
  await until(async () => (await acct().budget().catch(() => null)) !== null, 8_000);
  await acct().wakeNow();
  // (alarms: counted at an alarm's end, from 0 in the restarted object)
  ok(await until(async () => (await acct().inspect({})).alarms > 0), "2b-6: (the restarted object's first alarm ran to its end)");
  const br = await acct().budget();
  ok(br.outbox === 3 * M && br.outbox_rows.length === 3 && br.outbox_rows.every((r) => r.bytes === null) && (await bucket.head("s/test/0")) !== null, "2b-6: after a restart, with R2 still failing, the rows and the object stay: " + JSON.stringify({ outbox: br.outbox, rows: br.outbox_rows }));
  await acct().testFailR2({ delete: true, head: false });
  await acct().wakeNow();
  // (rows listed again and all sized: an empty list, before the backfill has relisted them, isn't done)
  ok(await until(async () => { const rows = (await acct().budget()).outbox_rows; return rows.length > 0 && rows.every((r) => r.bytes !== null); }), "2b-6: after a restart, the backfill HEADs the unknown rows");
  const b3 = await acct().budget();
  ok(b3.outbox === 1234 && JSON.stringify(b3.outbox_rows) === JSON.stringify([{ key: "s/test/0", bytes: 1234 }]), "2b-6: …a row whose object exists gets its exact size, rows whose object is gone are deleted; the charge only fell: " + JSON.stringify({ outbox: b3.outbox, rows: b3.outbox_rows }));
  // ---- a new row: an abandoned upload, its bytes moved from files to the outbox, kept while R2's delete fails
  await uploadWindow(acct(), REAL_WINDOW);
  const r = await acct().reserve({ account: CR, sha256: sha(Buffer.from("cr abandoned")), ct_sha256: sha(Buffer.from("cr abandoned")), size: 777 });
  ok(r?.ok?.id !== undefined, "2b-6: (an upload reserved: " + JSON.stringify(r) + ")");
  const f0 = (await acct().budget()).files;
  if (r?.ok?.id !== undefined) await acct().abandon({ id: r.ok.id });
  await uploadWindow(acct(), TEST_WINDOW);
  const b4 = await acct().budget();
  ok(b4.files === f0 - 777 && b4.outbox === 1234 + 777, "2b-6: an abandoned upload's 777 bytes move from files into the outbox, in one transaction: " + JSON.stringify({ files: [f0, b4.files], outbox: b4.outbox }));
  for (let i = 0; i < 3; i++) {
    await acct().wakeNow();
    await new Promise((res) => setTimeout(res, 300));
  }
  ok((await acct().budget()).outbox === 1234 + 777, "2b-6: …and stay counted while R2's delete keeps failing");
  // ---- a repeat keeps the larger; an unknown row becomes known
  ok((await acct().testOutboxPut({ key: "s/test/rep", bytes: 500 })) === 1234 + 777 + 500, "2b-6: (a key into the outbox with 500)");
  ok((await acct().testOutboxPut({ key: "s/test/rep", bytes: 300 })) === 1234 + 777 + 500, "2b-6: a repeated insert with less keeps the larger (500)");
  ok((await acct().testOutboxPut({ key: "s/test/rep", bytes: 900 })) === 1234 + 777 + 900, "2b-6: …and with more takes it (900)");
  // ---- eventual success: R2 deletes, and every charge leaves with its row
  await acct().testFailR2({});
  ok(await until(async () => { await acct().wakeNow(); return (await acct().budget()).outbox === 0; }, 20_000), "2b-6: once R2 deletes, the rows go and their charge with them: outbox 0");
  ok((await bucket.head("s/test/0")) === null, "2b-6: (the object deleted from R2 first)");
  // ---- an account made before 2b-6: no bytes column at all, until its restart's first alarm adds it
  await acct().testFailR2({ delete: true, head: true });
  await bucket.put("s/test/L0", Buffer.alloc(4321, 2));
  await acct().testOutboxLegacy({ keys: ["s/test/L0", "s/test/L1"] });
  await acct().crash().catch(() => {});
  const l0 = await acct().budget();
  ok(l0.outbox === 2 * M && l0.outbox_rows.length === 0, "2b-6: an account whose outbox has no bytes column: before its alarm adds it, each old row counts MAX_PUT (read only): " + JSON.stringify({ outbox: l0.outbox, rows: l0.outbox_rows }));
  await acct().testFailR2({ delete: true, head: true });
  await acct().wakeNow();
  ok(await until(async () => (await acct().budget()).outbox_rows.length === 2), "2b-6: …its alarm adds the column, the old rows unknown (NULL)");
  const l1 = await acct().budget();
  ok(l1.outbox === 2 * M && l1.outbox_rows.every((r) => r.bytes === null), "2b-6: …still MAX_PUT each while HEAD fails: " + JSON.stringify({ outbox: l1.outbox, rows: l1.outbox_rows }));
  await acct().testFailR2({ delete: true, head: false });
  await acct().wakeNow();
  ok(await until(async () => (await acct().budget()).outbox_rows.every((r) => r.bytes !== null)), "2b-6: …then the backfill HEADs them");
  const l2 = await acct().budget();
  ok(l2.outbox === 4321 && JSON.stringify(l2.outbox_rows) === JSON.stringify([{ key: "s/test/L0", bytes: 4321 }]), "2b-6: …the migrated row whose object exists gets its exact size, the absent one is deleted: " + JSON.stringify({ outbox: l2.outbox, rows: l2.outbox_rows }));
  await acct().testFailR2({});
  ok(await until(async () => { await acct().wakeNow(); return (await acct().budget()).outbox === 0; }, 20_000), "2b-6: …and once R2 deletes it, outbox 0");
}

// ---- 2b-7, snapshots (design §4.7; 2b r4 §3.1, §3.3): behind the deployment's switch (off by default); from the
// owner's session, its blob pinned as snapshot:<at_seq>; at a batch of the current epoch; the cadence; exact retry
// (the same answers the same, another digest is conflict); the newest K kept, the rest released; settlement by
// `pinned`; a clear retires them
{
  const st = await signIn(CS);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "2b-7: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CS)));
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const doc = "c2b7d0000001", dd = docNs.get(docNs.idFromName(`doc:${hashOf(CS)}:${doc}`));
  let n = 0;
  // (the socket itself sends a batch again that outlived the pin, at most 5 times in all: nothing around it here)
  const nextBatch = () => (n++, s.ask(batch(doc, 1, [[n, pid(1000 + n, "clientS000"), n > 1 ? [pid(999 + n, "clientS000")] : [], "s" + n]], n === 1 ? { kind: "board" } : {})));
  const more = async (k) => {
    for (let i = 0; i < k; i++) {
      const a = await nextBatch();
      ok(a?.batch?.seq === n, `2b-7: (batch ${n})` + (a?.batch?.seq === n ? "" : ": " + JSON.stringify(a).slice(0, 300)));
    }
  };
  // (…and one that never gets through stays a failure after those 5: none of these leaves this test)
  {
    const { send } = s, expired = { code: "busy", detail: { message: "this forward expired; send again" } };
    let sent = 0;
    s.send = (m) => { if (m.t !== "batch") return send(m); sent++; s.queue.push({ t: "error", req: m.req, ...expired }); };
    const a = await nextBatch();
    s.send = send;
    n--;
    ok(sent === 5 && a?.code === "busy", `2b-7: a batch that always outlives the pin is sent 5 times, and fails (${sent}: ${JSON.stringify(a)})`);
  }
  const blob = async (text) => {
    const b = Buffer.from(text);
    ok([200, 201].includes((await put(st, b)).status), `2b-7: (the snapshot blob "${text}" uploaded)`);
    return { sha256: sha(b), bytes: b.length };
  };
  // (sent again when it outlived the tests' 1 s pin on a slow machine: such a refusal changes nothing)
  const snap = (at_seq, b) => resendExpired(() => s.ask({ t: "snapshot", doc, at_seq, ...b }));
  // (the cadence's residuals, exactly: each batch's body here is "s<n>", so the bytes since the latest are known; the
  // hour's is bounded by the two requests' windows: everyMs - (t3 - t0) <= retry_after_ms <= everyMs - (t2 - t1), with
  // [t0, t1] the latest registration's request and [t2, t3] the refusal's)
  const bodyBytes = (after, upto) => { let b = 0; for (let k = after + 1; k <= upto; k++) b += Buffer.byteLength("s" + k); return b; };
  const timed = async (f) => { const t0 = Date.now(); const r = await f(); return { r, t0, t1: Date.now() }; };
  const msWithin = (ms, everyMs, reg, req) => ms >= everyMs - (req.t1 - reg.t0) && ms <= everyMs - (req.t0 - reg.t1);
  const refs = async (b) => (await acct.inspect({ sha256: b.sha256 }))?.refs;
  const exact = async () => { const r = await recountOf(dd); return r.do_bytes === r.recount; };
  // (the refusals' contract is core's doc-vectors.json `refusals` (core #216), read from the overlaid core, never
  // copied: a refusal matches its case if its code, its detail's keys and strings are the vector's, and each number
  // is a non-negative integer that is 0 exactly where the vector's is (the vector's numbers are examples))
  const refusals = JSON.parse(readFileSync(join(here, "../../sync-protocol/doc-vectors.json"), "utf8")).refusals;
  const vec = (when) => refusals.find((r) => r.for === "snapshot" && r.when === when)?.error;
  const shaped = (got, want) => {
    if (!want || got?.code !== want.code) return false;
    // (the socket's error carries its human-readable `message` in detail, beside the refusal's own fields: not part of the case)
    const { message: _m, ...gd } = got.detail ?? {}, wd = want.detail ?? {};
    if (JSON.stringify(Object.keys(gd).sort()) !== JSON.stringify(Object.keys(wd).sort())) return false;
    return Object.entries(wd).every(([k, v]) => typeof v === "number" ? Number.isSafeInteger(gd[k]) && gd[k] >= 0 && (gd[k] === 0) === (v === 0) : gd[k] === v);
  };
  const matched = [];
  const asVector = (when, got) => { const ok1 = shaped(got, vec(when)); if (ok1) matched.push(when); return ok1; };
  ok(refusals?.filter((r) => r.for === "snapshot").length === 5, "2b-7: (core's doc-vectors.json has the 5 snapshot refusals: " + refusals?.length + ")");
  await more(1);
  const A = await blob("snapshot A"), B = await blob("snapshot B"), C = await blob("snapshot C"), D = await blob("snapshot D"), E = await blob("snapshot E");
  // ---- the switch: off by default
  const off = await snap(1, A);
  const b0 = await acct.budget();
  ok(asVector("the deployment's snapshot switch is off", off) && off.detail?.why === "snapshots_off" && (await refs(A)) === 0 && b0.holds === 0, "2b-7: with the deployment's switch off, a snapshot is refused as the vector's unavailable {why: snapshots_off}, holding and pinning nothing: " + JSON.stringify(off));
  await acct.testSnapshots({ on: true });
  // ---- the cadence: not enough history since the epoch's start
  const early = await snap(1, A);
  ok(early?.code === "limit" && early.detail?.limit === "snapshot_cadence" && early.detail.retry_after_batches === 499 && early.detail.retry_after_bytes === (4 << 20) - bodyBytes(0, 1) && early.detail.retry_after_ms === 0 && (await refs(A)) === 0 && (await acct.budget()).holds === 0, "2b-7: a snapshot without enough history since the last: limit snapshot_cadence; its pin dropped, its hold given back: " + JSON.stringify(early));
  await dd.testSnapshotCadence({ batches: 2, bytes: 2 ** 40, everyMs: 0 });
  await more(3);
  // ---- registered; resent; a conflict; stale; not a batch
  const reg4 = await timed(() => snap(4, A));
  const s4 = reg4.r;
  const t4 = await recountOf(dd);
  ok(s4?.t === "ack" && JSON.stringify(s4.snapshot) === "{}" && JSON.stringify(await dd.testSnapshotsKept()) === "[4]" && (await refs(A)) === 1 && (await exact()), "2b-7: a snapshot at batch 4: registered, its ack {} (nothing more), kept [4]; its blob pinned (refs 1); the charge (the table's first pages and its row) the recount: " + JSON.stringify(s4));
  const s4b = await snap(4, A);
  const t4b = await recountOf(dd);
  ok(JSON.stringify(s4b?.snapshot) === JSON.stringify(s4.snapshot) && (await refs(A)) === 1 && t4b.do_bytes === t4.do_bytes && t4b.total_rev === t4.total_rev, "2b-7: its exact resend answers the same and changes nothing: " + JSON.stringify(s4b));
  const c4 = await snap(4, B);
  ok(asVector("another sha256 or byte count at an at_seq already taken", c4) && Object.keys(c4.detail ?? {}).every((k) => k === "message") && (await refs(B)) === 0 && (await refs(A)) === 1, "2b-7: another digest at the same at_seq: the vector's bare conflict; nothing changes, and the other blob's pin is dropped: " + JSON.stringify(c4));
  const st3 = await snap(3, B);
  ok(asVector("an at_seq at or before the epoch's latest snapshot", st3) && st3.detail.latest_at_seq === 4 && (await refs(B)) === 0, "2b-7: a snapshot before the latest: the vector's conflict {latest_at_seq: 4}: " + JSON.stringify(st3));
  // ---- the cadence's two vector cases, each with the latest (4) within the hour
  await dd.testSnapshotCadence({ batches: 100, bytes: 2 ** 40, everyMs: 3_600_000 });
  await more(1);
  const lhT = await timed(() => snap(n, B)), lh = lhT.r;
  ok(asVector("too little history since the last snapshot", lh) && lh.detail.retry_after_batches === 99 && (await refs(B)) === 0, "2b-7: too little history, within the hour: the vector's limit, all three left (batches 99): " + JSON.stringify(lh));
  ok(lh.detail.retry_after_bytes === 2 ** 40 - bodyBytes(4, n) && msWithin(lh.detail.retry_after_ms, 3_600_000, reg4, lhT), "2b-7: …its residuals exact: bytes 2^40 less the bodies since the latest (" + bodyBytes(4, n) + " B), and the hour less the time since it: " + JSON.stringify({ detail: lh.detail, reg: [reg4.t0, reg4.t1], req: [lhT.t0, lhT.t1] }));
  await dd.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 3_600_000 });
  const ehT = await timed(() => snap(n, B)), eh = ehT.r;
  ok(asVector("enough history, within the hour", eh) && eh.detail.retry_after_ms > 0 && (await refs(B)) === 0, "2b-7: enough batches, within the hour: the vector's limit, batches 0 and the hour left: " + JSON.stringify(eh));
  ok(eh.detail.retry_after_bytes === 2 ** 40 - bodyBytes(4, n) && msWithin(eh.detail.retry_after_ms, 3_600_000, reg4, ehT), "2b-7: …its residuals exact (bytes) and bounded (the hour): " + JSON.stringify(eh.detail));
  ok(matched.length === 5 && new Set(matched).size === 5, "2b-7: every one of the vectors' 5 snapshot refusals is matched by the server's own answer: " + JSON.stringify(matched));
  await dd.testSnapshotCadence({ batches: 2, bytes: 2 ** 40, everyMs: 0 });
  const nb = await snap(99, B);
  ok(nb?.code === "invalid" && (await refs(B)) === 0, "2b-7: at a seq that isn't a batch of this epoch: invalid: " + JSON.stringify(nb));
  // ---- the newest K (3, the default) kept; the oldest released, by its identity
  const kept = [];
  let regLast;
  for (const [k, b] of [[6, B], [8, C], [10, D]]) {
    await more(2);
    regLast = await timed(() => snap(k, b));
    const r = regLast.r;
    kept.push(r?.t === "ack" ? await dd.testSnapshotsKept() : r);
  }
  ok(JSON.stringify(kept.at(-1)) === "[10,8,6]" && (await exact()), "2b-7: four registered, the newest 3 kept: " + JSON.stringify(kept));
  ok(await until(async () => (await refs(A)) === 0) && (await refs(B)) === 1 && (await refs(D)) === 1, "2b-7: …the oldest one's blob released by its identity, through releases (refs 0); the kept ones held");
  // ---- `pinned`: the exact identity of the current epoch only
  const pd = await dd.pinned({ items: [{ epoch: 1, ref: "snapshot:10", sha256: D.sha256 }, { epoch: 1, ref: "snapshot:10", sha256: A.sha256 }, { epoch: 2, ref: "snapshot:10", sha256: D.sha256 }, { epoch: 1, ref: "snapshot:4", sha256: A.sha256 }, { epoch: 1, ref: "outputs:1", sha256: D.sha256 }] });
  ok(JSON.stringify(pd?.ok) === "[true,false,false,false,false]", "2b-7: pinned: held only for the exact (epoch, ref, sha256) now held; a pruned one isn't; nor any other type: " + JSON.stringify(pd));
  const pmax = await dd.pinned({ items: Array.from({ length: 1001 }, () => ({ epoch: 1, ref: "snapshot:10", sha256: D.sha256 })) });
  ok(pmax?.error?.code === "limit" && pmax.error.detail?.max === 1000, "2b-7: pinned answers at most 1,000 items: " + JSON.stringify(pmax?.error));
  // ---- one an hour per document
  await dd.testSnapshotCadence({ batches: 0, bytes: 0, everyMs: 3_600_000 });
  await more(1);
  const hrT = await timed(() => snap(n, E)), hr = hrT.r;
  ok(hr?.code === "limit" && hr.detail?.limit === "snapshot_cadence" && hr.detail.retry_after_batches === 0 && hr.detail.retry_after_bytes === 0 && hr.detail.retry_after_ms > 0 && msWithin(hr.detail.retry_after_ms, 3_600_000, regLast, hrT) && (await refs(E)) === 0, "2b-7: a second snapshot within the hour (history enough): limit snapshot_cadence, only the hour left: " + JSON.stringify(hr));
  // ---- a clear retires them: the alarm's deletion releases each kept snapshot's identity
  const cl = await s.ask({ t: "clear", doc, expect_head: { epoch: 1, seq: n }, root: { patches: [{ cseq: 1, id: pid(2000, "clientSR00"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(cl?.t === "ack" && cl.batch.head.epoch === 2, "2b-7: (cleared)");
  ok(await until(async () => (await refs(B)) === 0 && (await refs(C)) === 0 && (await refs(D)) === 0), "2b-7: the retired epoch's snapshots are deleted by the alarm's steps, their blobs released");
  ok(await exact(), "2b-7: (the charge the recount after the deletion)");
  await acct.testSnapshots({ on: null });
  s.ws.close();
  // ---- the switch stays off on every deployment until core.lock includes the client's 2d, which reads snapshots
  // (agent note 2b-deploy-switch-condition): the deployments' config binds no SYNC_SNAPSHOTS at all, so it can't be
  // turned on by a deploy; enabling it is a reviewed change to this line and to that config together
  const cfg = readFileSync(join(here, "../site/cloudflare.config.ts"), "utf8");
  ok(!/SYNC_SNAPSHOTS/.test(cfg), "2b-7: no deployment's config binds SYNC_SNAPSHOTS: the switch is off on DEV and PROD until the client's 2d is in core.lock");
}

// BH-0a-1 (BH-0 server design r9, 83f3dd5a, §2-§4): the history tail's counters, exact against what `pull` serves; the
// cap's gate (both switches, the committed minimum release, the served release, the store), inert unless all hold;
// with it effective, the prospective cap (busy split / required, nothing stored, nothing acknowledged), the due field,
// all-resent acks at the cap, an uncounted document fail closed, a clear's root counted; and BH-0a-1 deploying alone:
// with every switch on and the store absent, nothing is capped
{
  const st = await signIn(HC);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "BH-0a-1: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const stub = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(HC)}:${doc}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // (the account's batch bucket refuses a burst past 20 with `rate`: each request here waits its turn)
  // (a batch's answer awaited up to 30 s: a fresh document's first one can take more than the harness's 3 s on a
  // loaded runner (cloud #98 b3bee38a's CI))
  const ask = async (m, o = m.t === "batch" ? { wait: 30_000 } : undefined) => {
    for (let i = 0; ; i++) {
      const a = await s.ask(m, o);
      if (a?.t !== "error" || a.code !== "rate" || i > 40) return a;
      await sleep(300);
    }
  };
  // (every item `pull` serves for the epoch, paged; its patches and its bytes as JSON.stringify writes them, UTF-8)
  const served = async (doc, epoch) => {
    const items = [];
    for (let after = 0; ;) {
      const p = await ask({ t: "pull", doc, epoch, after, limit: 500 });
      if (p?.t !== "batches") return { error: p };
      items.push(...p.items);
      if (!p.more || !p.items.length) break;
      after = p.items.at(-1).seq;
    }
    return { items, patches: items.reduce((n, it) => n + it.patches.length, 0), bytes: items.reduce((n, it) => n + Buffer.byteLength(JSON.stringify(it)), 0) };
  };
  const TAIL_ITEM_CAP = (4 << 20) - (8 << 10);
  // (the invariant, after every step: the counters as kept are exactly what pull serves, and within both caps)
  const exactTail = async (doc, epoch, what) => {
    const t = (await stub(doc).testTail())?.tail, sv = await served(doc, epoch);
    ok(t && t.patches === sv.patches && t.bytes === sv.bytes && t.patches <= 1000 && t.bytes <= TAIL_ITEM_CAP, `BH-0a-1: ${what}: the tail as kept (${JSON.stringify(t)}) is exactly what pull serves (${sv.patches} patches, ${sv.bytes} B), within both caps`);
    return t;
  };
  // (a batch of k patches of client c, from cseq `from`, each body `size` bytes, linearly parented)
  const run = (doc, c, from, k, size, t0, prev = null, extra = {}) => {
    const ps = [];
    for (let i = 0; i < k; i++) {
      const id = pid(t0 + from + i, c);
      ps.push([from + i, id, prev ? [prev] : [], "x".repeat(size)]);
      prev = id;
    }
    return { m: batch(doc, 1, ps, extra), last: prev };
  };
  const ON = { snapshots: "on", cap: "on", min: 1, served: 1, storeReady: true };

  // ---- the gate (§2): inert unless every input holds; each reason as capState says it
  const g = stub("b0a100000001");
  let r = await ask(batch("b0a100000001", 1, [[1, pid(1, "clientG000"), [], "g"]], { kind: "board" }));
  ok(r?.batch?.seq === 1, "BH-0a-1: (a document)");
  const states = [];
  for (const [inputs, want] of [
    [null, "switch_off"], // (the deployment's own: no switch bound)
    [{ ...ON, snapshots: undefined }, "switch_off"], [{ ...ON, cap: "off" }, "switch_off"], [{ ...ON, cap: "ON" }, "switch_off"],
    [{ ...ON, min: null }, "min_missing"], [{ ...ON, min: "1" }, "min_missing"], [{ ...ON, min: 0 }, "min_missing"], [{ ...ON, min: 1.5 }, "min_missing"],
    [{ ...ON, min: 999 }, "min_unknown"],
    [{ ...ON, served: 0 }, "core_too_old"], [{ ...ON, min: 6, served: 5 }, "core_too_old"],
    [{ ...ON, storeReady: false }, "store_absent"],
    [ON, "on"], [{ ...ON, min: 6, served: 6 }, "on"],
  ]) states.push([JSON.stringify(inputs), await g.testHistoryCap(inputs), want]);
  ok(states.every(([, got, want]) => got === want), "BH-0a-1: the cap's gate: off unless both switches are \"on\", the committed minimum is a registered release n, the Worker serves it or later, and the store exists: " + JSON.stringify(states.filter(([, got, want]) => got !== want)));
  const cfg = readFileSync(join(here, "../site/cloudflare.config.ts"), "utf8");
  ok(!/SYNC_HISTORY_CAP/.test(cfg), "BH-0a-1: no deployment's config binds SYNC_HISTORY_CAP: the cap is off on DEV and PROD until the coordinator's GO");
  const committed = JSON.parse(readFileSync(join(here, "checkpoint-release.json"), "utf8"));
  ok(JSON.stringify(committed) === '{"min_n":null}', "BH-0a-1: checkpoint-release.json commits no minimum yet (the core-bump PR with BH-0b sets it): " + JSON.stringify(committed));
  ok(/export const CHECKPOINT_STORE_READY = true;/.test(readFileSync(join(here, "tail.ts"), "utf8")), "BH-0a-2: the store is built (CHECKPOINT_STORE_READY true); the cap still inert while the committed minimum is null");
  await g.testHistoryCap(null);

  // ---- the counters (§3): a document is counted from its first batch, the cap off; exact against pull after each step,
  // across clients, sizes, a resend and a mixed resend
  const dC = "b0a100000002";
  let x = run(dC, "clientC000", 1, 3, 10, 100, null, { kind: "board" });
  ok((await ask(x.m))?.batch?.seq === 1, "BH-0a-1: (counted 1)");
  await exactTail(dC, 1, "after a first batch");
  const yc = "c" + "y".repeat(63);
  const y = run(dC, yc, 1, 40, 700, 5000, x.last);
  ok((await ask(y.m))?.batch?.seq === 2, "BH-0a-1: (counted 2: a 64-character client, 40 patches)");
  await exactTail(dC, 1, "after a second client's batch");
  ok((await ask(y.m))?.batch?.new === 0, "BH-0a-1: (counted: a resend)");
  await exactTail(dC, 1, "after a resend (nothing stored, nothing counted)");
  const mixed = batch(dC, 1, [[40, pid(5000 + 40, yc), [pid(5000 + 39, yc)], "x".repeat(700)], [41, pid(5000 + 41, yc), [pid(5000 + 40, yc)], "new"]]);
  r = await ask(mixed);
  ok(r?.batch?.new === 1, "BH-0a-1: (counted: a mixed resend stores one)");
  await exactTail(dC, 1, "after a mixed resend (only the new patch counted)");
  ok(!("checkpoint" in (r?.batch ?? {})), "BH-0a-1: with the cap inert, no ack carries `checkpoint`");

  // ---- the cap effective (the store forced on for this object only): due, split, required; nothing stored on a refusal
  const dP = "b0a100000003", P = stub(dP);
  ok((await P.testHistoryCap(ON)) === "on", "BH-0a-1: (the cap on for this document's object)");
  x = run(dP, "clientP000", 1, 400, 1, 10_000, null, { kind: "board" });
  r = await ask(x.m);
  ok(r?.batch?.seq === 1 && !r.batch.checkpoint, "BH-0a-1: 400 patches: admitted, no checkpoint due yet: " + JSON.stringify(r?.batch?.checkpoint));
  await exactTail(dP, 1, "400 patches");
  x = run(dP, "clientP000", 401, 400, 1, 10_000, x.last);
  r = await ask(x.m);
  let t = await exactTail(dP, 1, "800 patches");
  ok(r?.batch?.seq === 2 && r.batch.checkpoint?.due === true && r.batch.checkpoint.tail_patches === 800 && r.batch.checkpoint.tail_bytes === t.bytes, "BH-0a-1: past 500 patches the ack carries checkpoint {due, tail_patches, tail_bytes}: " + JSON.stringify(r?.batch?.checkpoint));
  const before = await P.testDigest();
  const x3 = run(dP, "clientP000", 801, 400, 1, 10_000, x.last);
  r = await ask(x3.m);
  ok(r?.t === "error" && r.code === "busy" && r.detail?.checkpoint === "split" && r.detail.room_patches === 200 && r.detail.room_bytes === TAIL_ITEM_CAP - t.bytes && r.detail.tail_patches === 800 && r.detail.tail_bytes === t.bytes, "BH-0a-1: 400 more would make 1200: refused whole, busy {checkpoint: split, room_patches: 200, room_bytes, tail_*}: " + JSON.stringify(r?.detail));
  ok(JSON.stringify(await P.testDigest()) === JSON.stringify(before), "BH-0a-1: …and nothing was stored (the document's digest unchanged)");
  await exactTail(dP, 1, "after the split refusal");
  const x4 = run(dP, "clientP000", 801, 200, 1, 10_000, x.last);
  r = await ask(x4.m);
  ok(r?.batch?.seq === 3, "BH-0a-1: the 200 that fit: admitted (1000 exactly)");
  t = await exactTail(dP, 1, "1000 patches");
  ok(t.patches === 1000, "BH-0a-1: (the tail at the patch cap)");
  const one = run(dP, "clientP000", 1001, 1, 1, 10_000, x4.last);
  r = await ask(one.m);
  ok(r?.t === "error" && r.code === "busy" && r.detail?.checkpoint === "required" && r.detail.room_patches === 0, "BH-0a-1: at the cap, one more patch: busy {checkpoint: required, room_patches: 0}: " + JSON.stringify(r?.detail));
  r = await ask(x4.m);
  ok(r?.batch?.new === 0 && Object.keys(r.batch.resent).length === 200, "BH-0a-1: at the cap, an all-resent batch is still acknowledged with its seqs, never busy: " + JSON.stringify(r?.code ?? r?.batch?.new));
  const overlap = batch(dP, 1, [[1000, pid(10_000 + 1000, "clientP000"), [pid(10_000 + 999, "clientP000")], "x"], [1001, pid(10_000 + 1001, "clientP000"), [pid(10_000 + 1000, "clientP000")], "x"]]);
  r = await ask(overlap);
  ok(r?.t === "error" && r.code === "busy" && r.detail?.checkpoint === "required" && !r.batch, "BH-0a-1: a partial overlap at the cap (one resent, one new) is refused whole and acknowledges nothing: " + JSON.stringify(r));
  await exactTail(dP, 1, "after the refusals at the cap");
  // ---- BH-0a-1 alone (the coordinator's condition): every switch on, the minimum valid, the store absent → inert, so a
  // document at its cap still admits; and so does the committed minimum missing
  for (const inert of [{ ...ON, storeReady: false }, { ...ON, min: null }, null]) {
    ok((await P.testHistoryCap(inert)) !== "on", "BH-0a-1: (inert: " + JSON.stringify(inert) + ")");
  }
  await P.testHistoryCap({ ...ON, storeReady: false });
  r = await ask(one.m);
  ok(r?.batch?.seq === 4 && !r.batch.checkpoint, "BH-0a-1: deployed alone (both switches on, the minimum valid, the store absent), a document past its cap still admits: nothing wedges: " + JSON.stringify(r?.code ?? r?.batch));
  ok((await ask(one.m))?.batch?.new === 0, "BH-0a-1: (a second request while inert: its resend)");
  const two = run(dP, "clientP000", 1002, 1, 1, 10_000, one.last);
  ok((await ask(two.m))?.batch?.seq === 5, "BH-0a-1: (a third request while inert: admitted)");
  await P.testHistoryCap({ ...ON, min: null });
  const two2 = run(dP, "clientP000", 1003, 1, 1, 10_000, two.last);
  ok((await ask(two2.m))?.batch?.seq === 6, "BH-0a-1: the committed minimum missing: inert, admitted");
  const two3 = run(dP, "clientP000", 1004, 1, 1, 10_000, two2.last);
  ok((await ask(two3.m))?.batch?.seq === 7, "BH-0a-1: (a second request with the minimum missing)");
  const logged = (await P.testTail())?.logged ?? [];
  ok(logged.filter((w) => w === "store_absent").length === 1 && logged.filter((w) => w === "min_missing").length === 1, "BH-0a-1: each inert reason is logged once per isolate, not per request: " + JSON.stringify(logged));
  // (the counters were kept all along, the cap inert: 1002 now, over the cap; with it on again, nothing new fits)
  await P.testHistoryCap(ON);
  ok(((await stub(dP).testTail())?.tail?.patches) === 1004, "BH-0a-1: (the counters kept while inert)");
  r = await ask(run(dP, "clientP000", 1005, 1, 1, 10_000, two3.last).m);
  ok(r?.code === "busy" && r.detail?.checkpoint === "required", "BH-0a-1: the cap on again over a tail past it: required: " + JSON.stringify(r?.detail));

  // ---- a clear's root (§4): ONE patch (doc.ts:1526); the new epoch's tail is that root's item, counted, never 0
  // (a large root's forward can outlive the tests' 1 s pin (SYNC_TEST_PIN_MS): "this forward expired; send again" is
  // sent again, as is an expired call, from ONE budget of 2 resends shared by the claim and the three roots (#6515: per
  // root, with the socket helper claiming again before each, they multiplied to 30 sends); the roots' client is claimed
  // once, here, so no clear claims it again.  Each goes by the socket's own ask, not this block's `ask`, whose `rate`
  // retries would be sends outside the budget (a clear is never answered `rate`; a claim refused `rate` is the answer))
  const resendRoot = sharedResends(2);
  // (the claims and clears put on the wire, counted: at most 4 + 2 here, and the valid clear's one send after them)
  const wire = [];
  const send0 = s.send;
  s.send = (m) => ((m.t === "doc_claim" || m.t === "clear") && wire.push(m.t), send0(m));
  const claimR = await resendRoot(() => s.ask({ t: "doc_claim", doc: dP, epoch: 1, client: "clientR000" }, { wait: 30_000 }));
  ok(claimR?.t === "ack", "BH-0a-1: (the clear roots' client claimed): " + JSON.stringify(claimR));
  for (const k of [2, 1001, 2000]) {
    // (consecutive cseqs, increasing ids, all parentless: past every other check, to the document's own one-patch rule)
    const patches = Array.from({ length: k }, (_, i) => ({ cseq: 1 + i, id: pid(900_000 + i, "clientR000"), parents: [], size: 1 }));
    r = await resendRoot(() => s.ask({ t: "clear", doc: dP, expect_head: { epoch: 1, seq: 7 }, fgen: { clientR000: 0 }, root: { patches, body: Buffer.from("r".repeat(k)).toString("base64") }, noClaim: true }));
    ok(r?.t === "error" && ["invalid", "order"].includes(r.code) && (await served(dP, 1)).items?.length === 7, `BH-0a-1: a clear root of ${k} patches is refused before anything changes (the root is one patch, doc.ts:1526): ` + JSON.stringify(r?.t === "error" ? [r.code, r.detail] : r?.t));
  }
  const roots = wire.splice(0);
  ok(roots.filter((t) => t === "doc_claim").length >= 1 && roots.filter((t) => t === "clear").length >= 3 && roots.length <= 6, "BH-0a-1: the claim and the three malformed roots: one budget, at most 6 sends on the wire (#6515): " + JSON.stringify(roots));
  // (the valid clear: its client claimed above, so it is sent as it is, with no second claim (#6515 review))
  r = await ask({ t: "clear", doc: dP, expect_head: { epoch: 1, seq: 7 }, fgen: { clientR000: 0 }, root: { patches: [{ cseq: 1, id: pid(900_000, "clientR000"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") }, noClaim: true });
  s.send = send0;
  ok(JSON.stringify(wire) === '["clear"]', "BH-0a-1: the valid clear claims nothing again: one clear on the wire (#6515): " + JSON.stringify(wire));
  ok(r?.t === "ack" && r.batch.head.epoch === 2, "BH-0a-1: (cleared, the cap on)");
  t = await exactTail(dP, 2, "after a clear");
  ok(t.patches === 1 && t.bytes > 0, "BH-0a-1: a clear's root is the new epoch's tail (1 patch, its item's bytes), not 0: " + JSON.stringify(t));
  r = await ask(batch(dP, 2, [[2, pid(900_001, "clientR000"), [pid(900_000, "clientR000")], "after"]]));
  ok(r?.batch?.head?.epoch === 2, "BH-0a-1: (a batch after the clear)");
  await exactTail(dP, 2, "a batch after the clear");

  // ---- the byte cap (§3): items of 1 MiB bodies; the third would pass TAIL_ITEM_CAP: split, with the bytes' room
  const dB = "b0a100000004", Bs = stub(dB);
  ok((await Bs.testHistoryCap(ON)) === "on", "BH-0a-1: (the cap on for the byte document)");
  let prev = null;
  const mega = (cseq, t0) => {
    // (four 256 KiB patches: 1 MiB of body, the batch limit)
    const ps = [];
    for (let i = 0; i < 4; i++) {
      const id = pid(t0 + i, "clientB000");
      ps.push([cseq + i, id, prev ? [prev] : [], "b".repeat(256 << 10)]);
      prev = id;
    }
    return batch(dB, 1, ps, cseq === 1 ? { kind: "board" } : {});
  };
  for (const [cseq, t0] of [[1, 20_000], [5, 20_010]]) ok((await ask(mega(cseq, t0)))?.t === "ack", `BH-0a-1: (1 MiB batch at cseq ${cseq})`);
  t = await exactTail(dB, 1, "two 1 MiB batches");
  ok(t.bytes >= 2 << 20, "BH-0a-1: (over 2 MiB charged)");
  const savedPrev = prev;
  r = await ask(mega(9, 20_020));
  ok(r?.code === "busy" && r.detail?.checkpoint === "split" && r.detail.room_bytes === TAIL_ITEM_CAP - t.bytes && r.detail.room_patches === 1000 - 8, "BH-0a-1: a third 1 MiB batch would pass TAIL_ITEM_CAP (4,186,112 B): split, with the bytes' room: " + JSON.stringify(r?.detail));
  prev = savedPrev;
  ok((await ask(batch(dB, 1, [[9, pid(20_020, "clientB000"), [prev], "small"]])))?.t === "ack", "BH-0a-1: a batch that fits the room: admitted");
  await exactTail(dB, 1, "after the byte refusal and a small batch");

  // ---- the review's four pins on #96 (C4, C7, C8, C9): the byte cap's exact edge; due at exactly 500 patches; due by
  // bytes under 500 patches; a snapshot registration leaves the tail uncounted (fail closed until BH-0a-2 recounts)
  // (C8) 499 patches: not due; the 500th: due
  const dD = "b0a100000006", Dd = stub(dD);
  ok((await Dd.testHistoryCap(ON)) === "on", "BH-0a-1 pins: (the cap on for the due document)");
  const d499 = run(dD, "clientD000", 1, 499, 1, 30_000, null, { kind: "board" });
  r = await ask(d499.m);
  ok(r?.batch?.seq === 1 && !r.batch.checkpoint && (await Dd.testTail())?.tail?.patches === 499, "BH-0a-1 pins: 499 patches in the tail: not due (no checkpoint field): " + JSON.stringify(r?.batch?.checkpoint));
  r = await ask(run(dD, "clientD000", 500, 1, 1, 30_000, d499.last).m);
  ok(r?.batch?.checkpoint?.due === true && r.batch.checkpoint.tail_patches === 500, "BH-0a-1 pins: the 500th patch: due (TAIL_DUE_PATCHES is >=): " + JSON.stringify(r?.batch?.checkpoint));
  // (C9) due by bytes: two 1 MiB batches, 8 patches in all, past TAIL_DUE_BYTES
  const dY = "b0a100000007", Yd = stub(dY);
  ok((await Yd.testHistoryCap(ON)) === "on", "BH-0a-1 pins: (the cap on for the bytes document)");
  let yprev = null;
  const ymega = (cseq) => {
    const ps = [];
    for (let i = 0; i < 4; i++) { const id = pid(40_000 + cseq + i, "clientY000"); ps.push([cseq + i, id, yprev ? [yprev] : [], "y".repeat(256 << 10)]); yprev = id; }
    return batch(dY, 1, ps, cseq === 1 ? { kind: "board" } : {});
  };
  r = await ask(ymega(1));
  ok(r?.t === "ack" && !r.batch.checkpoint, "BH-0a-1 pins: (one 1 MiB batch: under 2 MiB charged, not due)");
  r = await ask(ymega(5));
  ok(r?.batch?.checkpoint?.due === true && r.batch.checkpoint.tail_patches === 8 && r.batch.checkpoint.tail_bytes >= 2 << 20, "BH-0a-1 pins: 8 patches but over 2 MiB charged: due by bytes (TAIL_DUE_BYTES): " + JSON.stringify(r?.batch?.checkpoint));
  // (C4) the byte cap's exact edge: a batch whose charged bytes take the tail to exactly TAIL_ITEM_CAP is admitted; the
  // same shape one byte over is refused.  Its bytes are learned from an identical-shaped batch first (one patch with a
  // parent: the same envelope, seq and recv widths)
  const dX = "b0a100000008", Xd = stub(dX);
  ok((await Xd.testHistoryCap(ON)) === "on", "BH-0a-1 pins: (the cap on for the edge document)");
  let xr = run(dX, "clientX000", 1, 1, 10, 50_000, null, { kind: "board" });
  ok((await ask(xr.m))?.t === "ack", "BH-0a-1 pins: (a first batch)");
  const t1 = (await Xd.testTail()).tail;
  xr = run(dX, "clientX000", 2, 1, 10, 50_000, xr.last);
  ok((await ask(xr.m))?.t === "ack", "BH-0a-1 pins: (a batch of the measured shape)");
  const b2 = (await Xd.testTail()).tail.bytes - t1.bytes;
  await Xd.testTail({ raw: JSON.stringify([2, TAIL_ITEM_CAP - b2]) });
  xr = run(dX, "clientX000", 3, 1, 10, 50_000, xr.last);
  r = await ask(xr.m);
  ok(r?.t === "ack" && (await Xd.testTail()).tail.bytes === TAIL_ITEM_CAP, `BH-0a-1 pins: a batch taking the tail to exactly TAIL_ITEM_CAP (${TAIL_ITEM_CAP} B) is admitted: ` + JSON.stringify(r?.code ?? (await Xd.testTail()).tail));
  await Xd.testTail({ raw: JSON.stringify([3, TAIL_ITEM_CAP - b2 + 1]) });
  xr = run(dX, "clientX000", 4, 1, 10, 50_000, xr.last);
  r = await ask(xr.m);
  ok(r?.code === "busy" && r.detail?.room_bytes === b2 - 1 && JSON.stringify((await Xd.testTail()).tail) === JSON.stringify({ patches: 3, bytes: TAIL_ITEM_CAP - b2 + 1 }), "BH-0a-1 pins: the same shape one byte over TAIL_ITEM_CAP: refused, nothing counted: " + JSON.stringify(r?.detail));
  // (C7) a snapshot registration (2b-7's path) leaves the document uncounted: fail closed until BH-0a-2 recounts
  const acctH = acctNs.get(acctNs.idFromName("acct:" + hashOf(HC)));
  await acctH.testSnapshots({ on: true });
  await Dd.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
  const sb = Buffer.from("bh0a1 snapshot");
  ok([200, 201].includes((await put(st, sb)).status), "BH-0a-1 pins: (the snapshot's blob)");
  r = await ask({ t: "snapshot", doc: dD, at_seq: 2, sha256: sha(sb), bytes: sb.length });
  ok(r?.t === "ack" && (await Dd.testTail())?.tail === null, "BH-0a-1 pins: a snapshot registered: the document's tail uncounted (testTail null), fail closed: " + JSON.stringify(r?.code ?? (await Dd.testTail())?.tail));
  await acctH.testSnapshots({ on: null });

  // ---- uncounted (§8.1, fail closed): a document without counters admits no new patch with the cap on; resends still ack
  await P.testTail({ forget: true });
  ok((await P.testTail())?.tail === null, "BH-0a-1: (the document made uncounted)");
  r = await ask(batch(dP, 2, [[3, pid(900_002, "clientR000"), [pid(900_001, "clientR000")], "more"]]));
  ok(r?.code === "busy" && r.detail?.checkpoint === "required" && r.detail.room_patches === 0 && r.detail.room_bytes === 0, "BH-0a-1: an uncounted document, the cap on: a new patch is busy {checkpoint: required}, nothing admitted unchecked: " + JSON.stringify(r?.detail));
  r = await ask(batch(dP, 2, [[2, pid(900_001, "clientR000"), [pid(900_000, "clientR000")], "after"]]));
  ok(r?.batch?.new === 0, "BH-0a-1: …an all-resent batch is still acknowledged");
  await P.testHistoryCap({ ...ON, storeReady: false });
  r = await ask(batch(dP, 2, [[3, pid(900_002, "clientR000"), [pid(900_001, "clientR000")], "more"]]));
  ok(r?.batch?.new === 1 && (await P.testTail())?.tail === null, "BH-0a-1: uncounted with the cap inert: admitted as today, and still uncounted (no counting from the middle)");

  // ---- the largest batch the socket takes (§4.1): the formula is the served item's UTF-8 length exactly, under the
  // closed bound and TAIL_ITEM_CAP, so it fits an empty tail
  const dW = "b0a100000005", W = stub(dW);
  await W.testHistoryCap(ON);
  const wc = "w".repeat(64);
  const blobs = [];
  for (let i = 0; i < 8; i++) {
    const b = Buffer.from("bh0a1 blob " + i);
    ok([200, 201].includes((await put(st, b)).status), "BH-0a-1: (blob " + i + ")");
    blobs.push(sha(b));
  }
  const ids = Array.from({ length: 2008 }, (_, i) => pid(36 ** 10 + i, wc));
  ok((await ask(batch(dW, 1, ids.slice(0, 8).map((id, i) => [i + 1, id, i ? [ids[i - 1]] : [], "w"]), { kind: "board" })))?.t === "ack", "BH-0a-1: (the eight parents)");
  const wide = (k) => batch(dW, 1, Array.from({ length: k }, (_, i) => [9 + i, ids[8 + i], ids.slice(i, i + 8), "w", blobs]));
  let k = 2000;
  while (Buffer.byteLength(JSON.stringify(wide(k))) > (2 << 20) - 4096) k -= 50;
  // Computing thousands of pins can itself outlast a test pin. Hold both expiry and
  // the alarm that settles those pins until the two cap decisions have answered.
  await acctH.testGateAlarm({ on: true });
  await W.testFreezeExpiry({ on: true });
  r = await ask(wide(k), { wait: 30_000 });
  ok(r?.code === "busy" && r.detail?.checkpoint === "split" && r.detail.room_patches === 992 && r.detail.tail_patches === 8, `BH-0a-1: the widest batch the socket takes (${k} patches of 76-character ids, 8 parents and 8 blobs each) is over the patch cap: split, room 992: ` + JSON.stringify(r?.detail));
  k = Math.min(k, 992);
  r = await ask(wide(k), { wait: 30_000 });
  ok(r?.t === "ack" && r.batch.new === k, `BH-0a-1: …split to the room (${k} such patches): admitted, to exactly the cap: ` + JSON.stringify(r?.t === "error" ? r : r?.batch?.new));
  await W.testFreezeExpiry({ on: false });
  await acctH.testGateAlarm({ on: false });
  const wv = await served(dW, 1);
  const widest = Buffer.byteLength(JSON.stringify(wv.items.at(-1)));
  t = await exactTail(dW, 1, "the widest batch");
  ok(widest <= 4_046_617 && widest < TAIL_ITEM_CAP, `BH-0a-1: its item (${widest} B) is within the closed worst case (4,046,617 B) and TAIL_ITEM_CAP`);
  // (the closed worst case itself (§4.1), which no 2 MiB socket message can carry: 2,000 envelopes of 16-digit cseq
  // and size, 76-character ids, 8 parents, 8 blobs, a 1 MiB body, every item field at its widest: the formula against
  // the real JSON.stringify, in UTF-8 bytes)
  const wid = (i) => (36 ** 10 + i).toString(36).padStart(11, "0") + "_" + wc;
  const maxEnvs = Array.from({ length: 2000 }, (_, i) => ({ cseq: Number.MAX_SAFE_INTEGER - i, id: wid(i + 8), parents: Array.from({ length: 8 }, (_, j) => wid(i + j)), size: Number.MAX_SAFE_INTEGER, blobs: Array.from({ length: 8 }, (_, j) => "f".repeat(63) + j) }));
  const maxFields = { seq: Number.MAX_SAFE_INTEGER, author: "person", writer: "session:" + "d".repeat(64), device: "d".repeat(64), recv: Number.MAX_SAFE_INTEGER, chain: "a".repeat(64) };
  const maxJson = JSON.stringify(maxEnvs);
  const formula = await W.testItemBytes({ fields: maxFields, envsJson: maxJson, bodyLength: 1 << 20 });
  const real = Buffer.byteLength(JSON.stringify({ ...maxFields, patches: maxEnvs, body: "A".repeat(Math.ceil((1 << 20) / 3) * 4) }));
  ok(formula === real && real <= 4_046_617 && real < TAIL_ITEM_CAP, `BH-0a-1: the closed worst-case item: the formula (${formula} B) is its real UTF-8 JSON length (${real} B), within 4,046,617 B and under TAIL_ITEM_CAP`);
  // (UTF-8, not JS length: 2-, 3- and 4-byte characters (a surrogate pair) in the fields and the envelopes, and every
  // body length mod 3 for base64's ceiling; the formula against the real JSON.stringify each time)
  const intl = [];
  for (const [author, envs, bodyLength] of [
    ["agent:é", [{ cseq: 1, id: "é" }], 1], ["agent:€uro", [{ cseq: 2, id: "€" }], 2], ["agent:😀", [{ cseq: 3, id: "😀😀" }], 3],
    ["person", [{ cseq: 4, id: "a\u0000\"quote\"" }], 4], ["agent:Ωé€😀", [{ cseq: 5, id: "Ωé€😀x" }], 5], ["person", [], 0],
  ]) {
    const fields = { seq: 7, author, writer: "grant:é", device: "dev", recv: 1234567890123, chain: null };
    const envsJson = JSON.stringify(envs);
    const got = await W.testItemBytes({ fields, envsJson, bodyLength });
    const want = Buffer.byteLength(JSON.stringify({ ...fields, patches: JSON.parse(envsJson), body: "A".repeat(Math.ceil(bodyLength / 3) * 4) }));
    intl.push([author, bodyLength, got, want]);
  }
  ok(intl.every(([, , got, want]) => got === want), "BH-0a-1: charged bytes are UTF-8 bytes (2-, 3- and 4-byte characters, escapes) and base64's ceiling for every body length mod 3: " + JSON.stringify(intl.filter(([, , g, w]) => g !== w)));
  // (a stored tail that isn't exactly two non-negative safe integers is uncounted: fail closed, never a lower count)
  const parsed = [];
  for (const raw of ["[-1,5]", "[5,-1]", "[1]", "[1,2,3]", "[1.5,2]", "x", "{}", "[\"1\",2]", "[9007199254740992,0]"]) {
    await W.testTail({ raw });
    parsed.push([raw, (await W.testTail())?.tail]);
  }
  ok(parsed.every(([, t]) => t === null), "BH-0a-1: a malformed or negative stored tail reads as uncounted: " + JSON.stringify(parsed.filter(([, t]) => t !== null)));
  r = await ask(batch(dW, 1, [[9 + 992, ids[8 + 992], [ids[8 + 991]], "w"]]));
  ok(r?.code === "busy" && r.detail?.checkpoint === "required", "BH-0a-1: …and with the cap on, admits no new patch: " + JSON.stringify(r?.detail));
  s.ws.close();
}

// BH-0a-2 (BH-0 server design r9, 83f3dd5a, §5-§8; the implementation map de912fd1 with a reviewer's MAP-1): checkpoints.
// The switch; the exact cut; eligibility (served coverage, the token); a registration's reserve → pin → commit →
// settlement → acknowledgment; `pull {start: "snapshot"}`; the store's caps over the whole document; and, after every
// step, the physical liability (the account's snapshot pins) within what the document counts (R + D + C)
{
  const st = await signIn(CK);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "BH-0a-2: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CK)));
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const stub = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(CK)}:${doc}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ask = async (sock, m) => {
    for (let i = 0; ; i++) {
      const a = await sock.ask(m);
      if (a?.t !== "error" || a.code !== "rate" || i > 40) return a;
      await sleep(300);
    }
  };
  const blob = async (text) => {
    const b = Buffer.from(text);
    ok([200, 201].includes((await put(st, b)).status), `BH-0a-2: (blob "${text}")`);
    return { sha256: sha(b), bytes: b.length };
  };
  // (the liability check (r9 §6.4): every snapshot pin the account holds for the document is a checkpoint the document
  // counts (a kept row, a debt row, the slot's or the marker's candidate); rows <= K + 1; bytes <= 96 MiB)
  const liability = async (doc, what) => {
    const d = await stub(doc).testCk(), p = await acct.testCkPins({ doc });
    const ids = new Set([...d.kept, ...d.debt].map((r) => `${r.epoch}:snapshot:${r.at_seq}:${r.sha256}`));
    for (const c of [d.slot, d.marker]) if (c) ids.add(`${c.id.epoch}:snapshot:${c.id.at_seq}:${c.id.sha256}`);
    const stray = p.pins.filter((x) => !ids.has(`${x.epoch}:${x.ref}:${x.sha256}`));
    const rows = d.store.rRows + d.store.dRows + d.store.cRows, bytes = d.store.rBytes + d.store.dBytes + d.store.cBytes;
    ok(stray.length === 0 && rows <= 9 && bytes <= 96 << 20, `BH-0a-2: ${what}: liability within the store (pins ${p.pins.length}, rows ${rows}, bytes ${bytes}): ` + JSON.stringify(stray));
    return d;
  };
  let n = 0;
  const doc = "c0a200000001", dd = stub(doc);
  const ids = [];
  const more = async (k, size = 10) => {
    for (let i = 0; i < k; i++) {
      n++;
      const id = pid(1000 + n, "clientK000");
      const a = await ask(s, batch(doc, 1, [[n, id, n > 1 ? [ids[n - 2]] : [], "k".repeat(size)]], n === 1 ? { kind: "board" } : {}));
      ids.push(id);
      ok(a?.batch?.seq === n, `BH-0a-2: (batch ${n})`);
    }
  };
  const reg = (sock, at_seq, b, extra = {}) => ask(sock, { t: "snapshot", doc, at_seq, ...b, cut_patch: ids[at_seq - 1], ...extra });
  const inTime = (send) => resendLate(send, () => ckGone(acct, doc));
  const pull = (sock, after, extra = {}) => ask(sock, { t: "pull", doc, epoch: 1, after, ...extra });
  await more(3);
  const A = await blob("checkpoint A"), B = await blob("checkpoint B"), C = await blob("checkpoint C");

  // ---- the switch off: start, token and a checkpoint are refused as the vectors' unavailable; nothing held
  for (const m of [{ t: "pull", doc, epoch: 1, after: 0, start: "snapshot" }, { t: "pull", doc, epoch: 1, after: 0, token: null }, { t: "snapshot", doc, at_seq: 3, ...A, cut_patch: ids[2] }]) {
    const r = await ask(s, m);
    ok(r?.code === "unavailable" && r.detail?.why === "snapshots_off", "BH-0a-2: switch off: " + JSON.stringify(Object.keys(m)) + " refused unavailable {why: snapshots_off}: " + JSON.stringify(r?.code));
  }
  ok(((await acct.testCkHolds()) ?? []).length === 0, "BH-0a-2: (switch off: no hold made)");
  await acct.testSnapshots({ on: true });
  // (a candidate's fixed window, shortened for the test: reserve_deadline 300 ms, then the pin's 1 s)
  await acct.testReserveMs({ ms: 300 });

  // ---- eligibility (r9 §5.3): a connection never served the history isn't eligible; a pull serves it
  let r = await inTime(() => reg(s, 3, A));
  ok(r?.code === "invalid" && r.detail?.why === "not_materialized" && r.detail.served_through === 0, "BH-0a-2: no pull on this connection yet: invalid {why: not_materialized, served_through: 0}: " + JSON.stringify(r));
  await acct.testSettleCks();
  await liability(doc, "after a refused registration");
  // (the refused candidate's hold waits out its window (fixed): the next registration of this document is refused meanwhile)
  r = await reg(s, 3, A);
  ok(r?.code === "busy" && r.detail?.why === "checkpoint_staging", "BH-0a-2: one candidate a document: while a hold waits out its window, busy {why: checkpoint_staging}: " + JSON.stringify(r?.detail));
  await sleep(1500);
  await acct.testSettleCks();
  ok(((await acct.testCkHolds()) ?? []).length === 0, "BH-0a-2: after its window, the final reconcile, then the hold is gone: " + JSON.stringify(await acct.testCkHolds()));
  const p0 = await pull(s, 0, { token: null });
  ok(p0?.t === "batches" && p0.items.length === 3 && /^1\.\d+\.[0-9a-f]{64}$/.test(p0.token ?? ""), "BH-0a-2: a pull asking for a token: the page and a token: " + JSON.stringify(p0?.token));
  // ---- the exact cut (r9 §5.1): cut_patch is the last patch of batch at_seq
  r = await inTime(() => ask(s, { t: "snapshot", doc, at_seq: 3, ...A, cut_patch: ids[1] }));
  ok(r?.code === "invalid" && r.detail?.why === "cut", "BH-0a-2: cut_patch not batch 3's last patch: invalid {why: cut}: " + JSON.stringify(r));
  await sleep(1500);
  await acct.testSettleCks();
  await liability(doc, "after a cut refusal");
  ok(((await acct.testCkHolds()) ?? []).length === 0 && (await dd.testCk()).slot === null, "BH-0a-2: …its candidate released through settlement, its slot freed");
  // ---- a registration: reserve, pin, commit, settle, acknowledge; the tail counted from the cut (the cadence lifted
  // for this document: 3 patches aren't due, and the old cadence asks 500 batches; both are tested below)
  await dd.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
  r = await inTime(() => reg(s, 3, A));
  let d = await liability(doc, "after a registration");
  ok(r?.t === "ack" && JSON.stringify(r.snapshot) === "{}" && d.kept.length === 1 && d.kept[0].at_seq === 3 && d.marker === null && d.slot === null, "BH-0a-2: registered at 3: ack {}, kept, the marker acknowledged and cleared, the slot free: " + JSON.stringify({ r, kept: d.kept, marker: d.marker }));
  ok(d.tail && d.tail.patches === 0 && d.tail.bytes === 0, "BH-0a-2: the tail counted from the cut: nothing after 3: " + JSON.stringify(d.tail));
  ok(((await acct.inspect({ sha256: A.sha256 })).pins ?? []).some((x) => x.ref === "snapshot:3" && x.state === "held"), "BH-0a-2: its blob's pin held (decided by the document's pinned)");
  // ---- start: the newest checkpoint's descriptor and the tail after it, one answer, with a token
  await more(2);
  const p1 = await pull(s, 0, { start: "snapshot" });
  const desc = p1?.checkpoint;
  ok(p1?.t === "batches" && desc && desc.at_seq === 3 && desc.cut_patch === ids[2] && desc.sha256 === A.sha256 && desc.bytes === A.bytes && /^[0-9a-f]{64}$/.test(desc.chain_at) && Number.isSafeInteger(desc.recv_at) && p1.items.map((x) => x.seq).join() === "4,5" && p1.more === false && typeof p1.token === "string", "BH-0a-2: start: the descriptor {epoch, at_seq, recv_at, chain_at, cut_patch, sha256, bytes}, the items after 3, a token: " + JSON.stringify({ desc, items: p1?.items?.map((x) => x.seq), more: p1?.more }));
  // ---- the token (r9 §5.3): a new connection of the same device, presenting the token for its cursor, is eligible
  // without pulling from 0; another device's, or a wrong cursor, isn't
  const s2 = await socket(st);
  await hello(s2, dev1);
  const p2 = await pull(s2, 5, { token: p1.token });
  ok(p2?.t === "batches" && p2.items.length === 0, "BH-0a-2: (a new connection's pull from its cursor, with its token)");
  await sleep(1500);
  await acct.testSettleCks();
  r = await inTime(() => reg(s2, 5, B));
  d = await liability(doc, "after a registration through a token");
  ok(r?.t === "ack" && d.kept.map((x) => x.at_seq).join() === "3,5", "BH-0a-2: through the token: eligible, registered at 5: " + JSON.stringify(r?.code ?? d.kept));
  const s3 = await socket(st);
  await hello(s3, dev2);
  await pull(s3, 5, { token: p1.token });
  await more(1);
  await sleep(1500);
  await acct.testSettleCks();
  r = await inTime(() => reg(s3, 6, C));
  ok(r?.code === "invalid" && r.detail?.why === "not_materialized", "BH-0a-2: another device's token doesn't count: not_materialized: " + JSON.stringify(r?.detail));

  // ---- r9 §6.4 step 0: hold a valid registration at the reserve gate through the 300 ms window and
  // final reconcile. A late delivery must use the original deadline, even though its hold is gone.
  ok(await ckGone(acct, doc), "BH-0a-2 late: the preceding hold is gone");
  const before = await dd.testCk(), pins = await acct.testCkPins({ doc });
  const history = (await pull(s, 0)).items;
  ok(history.length === 6 && (await pull(s2, 0)).items.length === 6, "BH-0a-2 late: both writers saw all six batches");
  const gate = { name: `reserve:${doc}` };
  const request = { t: "snapshot", doc, at_seq: 6, ...C, cut_patch: ids[5] };
  await acct.testCkHold(gate);
  const pending = s.ask(request, { wait: 30_000 });
  ok(await until(() => acct.testCkWaiting(gate)), "BH-0a-2 late: stopped before reservation");
  ok((await acct.testCkPins({ doc })).held > pins.held, "BH-0a-2 late: the hold charged bytes");
  ok(await ckGone(acct, doc), "BH-0a-2 late: the hold expires without renewal");
  await acct.testCkOpen(gate);
  const late = await pending;
  ok(late?.t === "error" && reserveLate(late), "BH-0a-2 late: the client sees invalid {why: late}: " + JSON.stringify(late));
  ok(JSON.stringify(await dd.testCk()) === JSON.stringify(before), "BH-0a-2 late: checkpoints, slot, marker, debt and tail unchanged");
  ok(JSON.stringify((await pull(s, 0)).items) === JSON.stringify(history), "BH-0a-2 late: all six batches unchanged");
  ok(JSON.stringify(await acct.testCkPins({ doc })) === JSON.stringify(pins), "BH-0a-2 late: pins unchanged and held bytes returned");

  // Pause the retry with the normal window so the second writer definitely overlaps it.
  await acct.testReserveMs({ ms: 0 });
  await acct.testCkHold(gate);
  const retry = s.ask(request, { wait: 30_000 });
  ok(await until(() => acct.testCkWaiting(gate)), "BH-0a-2 late: the retry acquired the hold");
  const other = await s2.ask(request);
  await acct.testCkOpen(gate);
  ok(other?.code === "busy" && other.detail?.why === "checkpoint_staging", "BH-0a-2 late: second writer refused: " + JSON.stringify(other));
  ok((await retry)?.t === "ack", "BH-0a-2 late: retry acknowledged");
  const after = await dd.testCk();
  ok(after.kept.map((k) => k.at_seq).join() === "3,5,6" && after.kept[2].sha256 === C.sha256 && !after.slot && !after.marker, "BH-0a-2 late: one new checkpoint, no unfinished registration");
  s2.ws.close();
  s3.ws.close();
  s.ws.close();
}

// BH-0a-2, the store and the races (r9 §6.4's traces, a reviewer's MAP-1): the caps over the whole document, debt until the
// account acknowledges, the one slot, the overlay marker across a lost reply and a clear, the pin's compare-and-set,
// a late reservation, expiry, the residual's bound, progress with the cap on, and an uncounted document's first
// checkpoint at its exact head; the liability checked after every step
{
  const st = await signIn(CK2);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "BH-0a-2 store: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CK2)));
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const stub = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(CK2)}:${doc}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Wait for the matching reply through the reservation and acknowledgement RPCs.
  const ask = async (m, o = { wait: 30_000 }) => {
    for (let i = 0; ; i++) {
      const a = await s.ask(m, o);
      if (a?.t !== "error" || a.code !== "rate" || i > 40) return a;
      await sleep(300);
    }
  };
  const blob = async (text) => {
    const b = Buffer.from(text);
    ok([200, 201].includes((await put(st, b)).status), `BH-0a-2 store: (blob "${text}")`);
    return { sha256: sha(b), bytes: b.length };
  };
  const liability = async (doc, what) => {
    const d = await stub(doc).testCk(), p = await acct.testCkPins({ doc });
    const idset = new Set([...d.kept, ...d.debt].map((r) => `${r.epoch}:snapshot:${r.at_seq}:${r.sha256}`));
    for (const c of [d.slot, d.marker]) if (c) idset.add(`${c.id.epoch}:snapshot:${c.id.at_seq}:${c.id.sha256}`);
    const stray = p.pins.filter((x) => !idset.has(`${x.epoch}:${x.ref}:${x.sha256}`));
    const rows = d.store.rRows + d.store.dRows + d.store.cRows, bytes = d.store.rBytes + d.store.dBytes + d.store.cBytes;
    ok(stray.length === 0 && rows <= 4 && bytes <= 96 << 20, `BH-0a-2 store: ${what}: liability within the store (rows ${rows} <= K + 1, bytes ${bytes} <= 96 MiB): ` + JSON.stringify(stray));
    return d;
  };
  await acct.testSnapshots({ on: true });
  // (a document with its own patches; `ids[k - 1]` is batch k's only patch)
  const mk = async (doc, k, size = 10) => {
    const ids = [];
    for (let i = 1; i <= k; i++) {
      const id = pid(5000 + i, "clientM000");
      const a = await ask(batch(doc, 1, [[i, id, i > 1 ? [ids[i - 2]] : [], "m".repeat(size)]], i === 1 ? { kind: "board" } : {}));
      ok(a?.batch?.seq === i, `BH-0a-2 store: (${doc} batch ${i})` + (a?.batch?.seq === i ? "" : ": " + JSON.stringify(a).slice(0, 300)));
      ids.push(id);
    }
    await stub(doc).testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
    return ids;
  };
  const served = async (doc) => ask({ t: "pull", doc, epoch: 1, after: 0, limit: 500 });
  const reg = (doc, ids, at_seq, b, extra = {}) => ask({ t: "snapshot", doc, at_seq, ...b, cut_patch: ids[at_seq - 1], ...extra });

  // ---- the caps over the whole document (r9 §6.4): three claimed 30 MiB checkpoints; after the third, reclamation
  // moves the two older to debt (retained + debt over the keep line), never the newest; the fourth's reservation waits
  // for the debt's acknowledgment (draining), then fits
  const dS = "c0a200000002", S = stub(dS);
  const ids = await mk(dS, 4);
  // (the document's alarm held, so its debt stays until the test lets the drain run)
  await S.testHoldAlarm({ on: true });
  await served(dS);
  const big = [];
  // Exercise the real upload contract here. The accelerated expiry in the stalled upload
  // test can cut off a 30 MiB stream before storage acknowledges it.
  ok(await acct.testRealUploadWindow({ on: true }) === 3600_000, "BH-0a-2 store: the four uploads use the one-hour reservation");
  for (let i = 0; i < 4; i++) {
    const b = Buffer.alloc(30 << 20, 0x61 + i);
    const pr = await put(st, b);
    ok([200, 201].includes(pr.status), `BH-0a-2 store: (a 30 MiB blob, ${i}): ${pr.status} ` + (pr.status > 201 ? await pr.text() : ""));
    big.push({ sha256: sha(b), bytes: b.length });
  }
  ok(await acct.testRealUploadWindow({ on: false }) === 3000, "BH-0a-2 store: the test upload window is restored");
  for (const at of [1, 2, 3]) {
    const r = await reg(dS, ids, at, big[at - 1]);
    ok(r?.t === "ack", `BH-0a-2 store: (a 30 MiB checkpoint at ${at}): ` + JSON.stringify(r?.code ?? "") + (r?.detail ? " " + JSON.stringify(r.detail) : ""));
    await liability(dS, `after the 30 MiB checkpoint at ${at}`);
    await settleCheckpoint(acct);
  }
  let d = await S.testCk();
  ok(d.kept.map((x) => x.at_seq).join() === "3" && d.debt.map((x) => x.at_seq).join() === "1,2" && d.store.rBytes === 30 << 20 && d.store.dBytes === 60 << 20, "BH-0a-2 store: after three: the newest kept, the two older moved to debt (counted until acknowledged): " + JSON.stringify({ kept: d.kept.map((x) => x.at_seq), debt: d.debt.map((x) => x.at_seq), store: d.store }));
  // ---- the old request (no cut_patch) obeys the same store (CK-2): over the keep line, refused draining, its pin back
  const old4 = await ask({ t: "snapshot", doc: dS, at_seq: 4, ...big[3] });
  ok(old4?.code === "busy" && old4.detail?.why === "checkpoint_store_draining" && (await S.testCk()).kept.length === 1, "BH-0a-2 store: CK-2: the old request, retained + debt over the keep line: refused, busy {why: checkpoint_store_draining}: " + JSON.stringify(old4?.detail ?? old4?.t));
  await liability(dS, "after the old request's refusal");
  const r4 = await reg(dS, ids, 4, big[3]);
  ok(r4?.code === "busy" && r4.detail?.why === "checkpoint_store_draining", "BH-0a-2 store: retained + debt over the keep line: the next reservation waits, busy {why: checkpoint_store_draining}: " + JSON.stringify(r4?.detail));
  await liability(dS, "after the draining refusal");
  await settleCheckpoint(acct);
  await S.testHoldAlarm({ on: false });
  await S.testArmAlarm();
  ok(await until(async () => (await S.testCk()).debt.length === 0), "BH-0a-2 store: the debt goes when the account acknowledges its release (the alarm's drain)");
  ok(await until(async () => (await acct.testCkPins({ doc: dS })).pins.length === 1), "BH-0a-2 store: …and with it the released checkpoints' pins: " + JSON.stringify((await acct.testCkPins({ doc: dS })).pins));
  const r4b = await reg(dS, ids, 4, big[3]);
  ok(r4b?.t === "ack", "BH-0a-2 store: drained: the fourth fits: " + JSON.stringify(r4b?.code ?? ""));
  await liability(dS, "after the fourth");
  await settleCheckpoint(acct);

  // ---- the one slot and the overlay marker, at the document (r9 §6.4 step 2; a reviewer r7/r8): A commits and its answer is
  // lost; B's reservation is refused while A's marker stands; A settles committed, its pin stays held across a clear
  // (a reviewer's MAP-1: pinned() follows the marker into the retired epoch); A's acknowledgment frees the slot; B reserves
  const dM = "c0a200000003", M = stub(dM);
  const mids = await mk(dM, 2);
  const MA = await blob("marker A"), MB = await blob("marker B");
  const hA = "a".repeat(32), hB = "b".repeat(32), now = Date.now();
  const idA = { epoch: 1, at_seq: 2, ...MA };
  let x = await M.reserveCheckpoint({ account: CK2, hold: hA, reserve_deadline: now + 60_000, expires: now + 120_000, id: idA, kept: 3 });
  ok(x?.ok?.cgen >= 1, "BH-0a-2 store: (A reserved): " + JSON.stringify(x));
  const cgA = x?.ok?.cgen;
  await M.pull({ account: CK2, epoch: 1, after: 0, conn: "c".repeat(32), device: dev1 });
  x = await M.snapshot({ account: CK2, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 2, ...MA, kept: 3, pin_expires: now + 120_000, cut_patch: mids[1], hold: hA, cgen: cgA, conn: "c".repeat(32), device: dev1 });
  ok(x?.ok?.at_seq === 2, "BH-0a-2 store: (A committed; its answer taken as lost): " + JSON.stringify(x));
  x = await M.reserveCheckpoint({ account: CK2, hold: hB, reserve_deadline: now + 60_000, expires: now + 120_000, id: { epoch: 1, at_seq: 2, ...MB }, kept: 3 });
  ok(x?.error?.code === "busy" && x.error.detail?.why === "checkpoint_staging", "BH-0a-2 store: B while A's marker stands: busy {why: checkpoint_staging} (the slot held until A's acknowledgment): " + JSON.stringify(x));
  await M.testHoldAlarm({ on: true });
  const cl = await ask({ t: "clear", doc: dM, expect_head: { epoch: 1, seq: 2 }, root: { patches: [{ cseq: 3, id: pid(9000, "clientM000"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
  ok(cl?.t === "ack" && cl.batch.head.epoch === 2, "BH-0a-2 store: (cleared after A's commit, before its settlement): " + JSON.stringify(cl?.code ?? cl?.batch?.head));
  x = await M.pinned({ items: [{ epoch: 1, ref: "snapshot:2", sha256: MA.sha256 }] });
  ok(JSON.stringify(x?.ok) === "[true]", "BH-0a-2 store: MAP-1: A's pin is held though its row is in a retired epoch now (the live marker's exact identity): " + JSON.stringify(x));
  // (the retired epoch's steps move A's row to debt while it is still marked: held, and its release waits for the
  // acknowledgment; the drain skips it)
  await M.testRetireSteps({ steps: 20 });
  let dmk = await M.testCk();
  ok(dmk.debt.some((r) => r.epoch === 1 && r.at_seq === 2) && !dmk.kept.some((r) => r.epoch === 1), "BH-0a-2 store: MAP-1: retirement moved A's still-marked row to debt: " + JSON.stringify({ kept: dmk.kept, debt: dmk.debt }));
  x = await M.pinned({ items: [{ epoch: 1, ref: "snapshot:2", sha256: MA.sha256 }] });
  ok(JSON.stringify(x?.ok) === "[true]", "BH-0a-2 store: MAP-1: …and A's pin is still held, as marked debt");
  await M.testHoldAlarm({ on: false });
  await M.testArmAlarm();
  await sleep(800);
  dmk = await M.testCk();
  ok(dmk.debt.some((r) => r.epoch === 1 && r.at_seq === 2), "BH-0a-2 store: MAP-1: the drain skips the marked debt: not released before the acknowledgment: " + JSON.stringify(dmk.debt));
  x = await M.settleCheckpoint({ hold: hA });
  ok(x?.ok?.outcome === "committed" && x?.ok?.cgen === cgA, "BH-0a-2 store: A settles: committed (from the marker), never none: " + JSON.stringify(x));
  x = await M.releaseCheckpoint({ hold: hA, cgen: cgA + 1, outcome: "committed" });
  ok(x?.ok?.freed === false && (await M.testCk()).marker !== null, "BH-0a-2 store: an acknowledgment with another cgen frees nothing");
  x = await M.releaseCheckpoint({ hold: hA, cgen: cgA, outcome: "committed" });
  const x2 = await M.releaseCheckpoint({ hold: hA, cgen: cgA, outcome: "committed" });
  ok(x?.ok?.freed === true && x2?.ok?.freed === false && (await M.testCk()).marker === null, "BH-0a-2 store: A's acknowledgment clears the marker once; a duplicate is a no-op");
  await M.testArmAlarm();
  ok(await until(async () => !(await M.testCk()).debt.some((r) => r.epoch === 1 && r.at_seq === 2)), "BH-0a-2 store: MAP-1: acknowledged, A's debt is released by the drain");
  x = await M.reserveCheckpoint({ account: CK2, hold: hB, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 2, at_seq: 3, ...MB }, kept: 3 });
  ok(x?.ok?.cgen === cgA + 1, "BH-0a-2 store: then B reserves (the next cgen): " + JSON.stringify(x));
  // (the review's D6: a releasing acknowledgment before its settlement turned the slot releasing frees nothing)
  x = await M.releaseCheckpoint({ hold: hB, cgen: cgA + 1, outcome: "releasing" });
  ok(x?.ok?.freed === false && (await M.testCk()).slot?.state === "reserved", "BH-0a-2 store: a releasing acknowledgment while the slot is still reserved: frees nothing, the slot reserved: " + JSON.stringify(x));
  x = await M.settleCheckpoint({ hold: hB });
  x = await M.releaseCheckpoint({ hold: hB, cgen: cgA + 1, outcome: "releasing" });
  ok(x?.ok?.freed === true && (await M.testCk()).slot === null, "BH-0a-2 store: (B settled releasing and acknowledged: the slot free)");
  // ---- a late reservation and expiry (r9 §6.4 steps 1 and 3): at or past its deadline, refused; reserved then
  // expired: releasing, still counted, never committing; a reserve after a `none` settlement (in time) is caught by the
  // final reconcile's settle → releasing → release
  const hC = "c".repeat(32);
  x = await M.reserveCheckpoint({ account: CK2, hold: hC, reserve_deadline: Date.now() - 1, expires: Date.now() + 1000, id: { epoch: 2, at_seq: 3, ...MB }, kept: 3 });
  ok(x?.error?.code === "invalid" && x.error.detail?.why === "late" && (await M.testCk()).slot === null, "BH-0a-2 store: a reservation delivered at or past its deadline is refused, no candidate made: " + JSON.stringify(x));
  x = await M.settleCheckpoint({ hold: hC });
  ok(x?.ok?.outcome === "none", "BH-0a-2 store: (settled first: none)");
  x = await M.reserveCheckpoint({ account: CK2, hold: hC, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 200, id: { epoch: 2, at_seq: 3, ...MB }, kept: 3 });
  ok(x?.ok?.cgen >= 1, "BH-0a-2 store: (a late but in-time reservation after that: a candidate)");
  await sleep(400);
  const dx = await M.testCk();
  ok(dx.slot?.state === "releasing" && dx.store.cRows === 1 && dx.store.cBytes === MB.bytes, "BH-0a-2 store: past its expiry: releasing, still counted (expiry is not release): " + JSON.stringify(dx.slot));
  x = await M.snapshot({ account: CK2, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 2, at_seq: 3, ...MB, kept: 3, pin_expires: Date.now() + 60_000, cut_patch: pid(9000, "clientM000"), hold: hC, cgen: x?.ok?.cgen, conn: "c".repeat(32), device: dev1 });
  ok(x?.error?.code === "busy" && (await M.testCk()).marker === null, "BH-0a-2 store: an expired candidate's commit is refused (busy), nothing committed: " + JSON.stringify(x?.error));
  const fin = await M.settleCheckpoint({ hold: hC });
  x = await M.releaseCheckpoint({ hold: hC, cgen: fin?.ok?.cgen, outcome: fin?.ok?.outcome });
  ok(fin?.ok?.outcome === "releasing" && x?.ok?.freed === true && (await M.testCk()).slot === null, "BH-0a-2 store: the final reconcile: settle → releasing → released; the slot free");
  // (the review's D9: a commit whose forward's pin_expires has passed, its slot still reserved and in time: busy, its
  // candidate releasing, nothing committed)
  const hD = "d".repeat(32);
  x = await M.reserveCheckpoint({ account: CK2, hold: hD, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 2, at_seq: 3, ...MB }, kept: 3 });
  const cgD = x?.ok?.cgen;
  x = await M.snapshot({ account: CK2, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 2, at_seq: 3, ...MB, kept: 3, pin_expires: Date.now() - 1, cut_patch: pid(9000, "clientM000"), hold: hD, cgen: cgD, conn: "c".repeat(32), device: dev1 });
  const dD = await M.testCk();
  ok(cgD >= 1 && x?.error?.code === "busy" && dD.slot?.state === "releasing" && dD.marker === null && !dD.kept.some((r) => r.epoch === 2 && r.at_seq === 3), "BH-0a-2 store: a commit past its forward's pin_expires (the slot reserved, in time): busy, its candidate releasing, nothing committed: " + JSON.stringify(x?.error ?? x?.ok));
  const finD = await M.settleCheckpoint({ hold: hD });
  x = await M.releaseCheckpoint({ hold: hD, cgen: finD?.ok?.cgen, outcome: finD?.ok?.outcome });
  ok(x?.ok?.freed === true && (await M.testCk()).slot === null, "BH-0a-2 store: (D9's candidate settled releasing and released)");

  // ---- the pin's compare-and-set (r9 §6.4 step 2, a reviewer r7): a pin continuation that arrives after its hold has
  // settled is refused; no pin is created, nothing forwarded
  const dP = "c0a200000004", P = stub(dP);
  const pids = await mk(dP, 2);
  await served(dP);
  const PA = await blob("late pin A");
  await acct.testCkHold({ name: `pin:${dP}` });
  const late = reg(dP, pids, 2, PA);
  ok(await until(async () => (await P.testCk())?.slot?.state === "reserved"), "BH-0a-2 store: (reserved, its pin held back)");
  ok(await until(() => acct.testCkWaiting({ name: `pin:${dP}` })), "BH-0a-2 store: pin continuation at the gate");
  const pendingHold = (await acct.testCkHolds()).find((h) => h.doc === dP);
  ok(pendingHold?.state === "intent", "BH-0a-2 store: the pin still has a live intent");
  if (pendingHold) await acct.testSettleCks({ at: pendingHold.due });
  const hp = ((await acct.testCkHolds()) ?? []).find((h) => h.doc === dP);
  ok(!hp || hp.state === "settled", "BH-0a-2 store: (the hold settled meanwhile, after its expiry: settled, or already reconciled and gone): " + JSON.stringify(hp));
  await acct.testCkOpen({ name: `pin:${dP}` });
  const lr = await late;
  ok(lr?.code === "busy" && (await acct.testCkPins({ doc: dP })).pins.length === 0 && (await P.testCk()).kept.length === 0, "BH-0a-2 store: the late pin continuation is refused: no pin, no forward, nothing kept: " + JSON.stringify(lr));
  await liability(dP, "after the late pin");

  // ---- the residual's bound (r9 §6.1(a)): more than 1000 patches after at_seq: refused limit residual
  const dR = "c0a200000005";
  const rids = await mk(dR, 1);
  let prev = rids[0];
  for (let k = 0; k < 3; k++) {
    const ps = [];
    for (let i = 0; i < 400; i++) { const id = pid(20_000 + k * 400 + i, "clientM000"); ps.push([2 + k * 400 + i, id, [prev], "r"]); prev = id; }
    const r = await ask(batch(dR, 1, ps), { wait: 30_000 });
    ok(r?.t === "ack", "BH-0a-2 store: (400 patches): " + JSON.stringify(r?.t === "ack" ? "ack" : r));
  }
  await served(dR);
  const RA = await blob("residual A");
  x = await reg(dR, rids, 1, RA);
  ok(x?.code === "limit" && x.detail?.limit === "residual" && x.detail.max_patches === 1000, "BH-0a-2 store: 1200 patches after the cut: limit {limit: residual}: " + JSON.stringify(x?.detail));
  await settleCheckpoint(acct);

  // ---- an uncounted document's first checkpoint (r9 §8.1): at its exact head only; from a connection served through
  // the head, or once an epoch from the device's verified cursor (its chain the head's)
  const dU = "c0a200000006", U = stub(dU);
  const uids = await mk(dU, 3);
  await U.testTail({ forget: true });
  await served(dU);
  const UA = await blob("uncounted A"), UB = await blob("uncounted B");
  x = await reg(dU, uids, 2, UA);
  ok(x?.code === "invalid" && x.detail?.why === "not_head" && x.detail.head_seq === 3, "BH-0a-2 store: uncounted, not at the head: invalid {why: not_head, head_seq}: " + JSON.stringify(x?.detail));
  await settleCheckpoint(acct);
  x = await reg(dU, uids, 3, UA);
  ok(x?.t === "ack" && JSON.stringify((await U.testCk()).tail) === JSON.stringify({ patches: 0, bytes: 0 }), "BH-0a-2 store: uncounted, at the head, served: registered, and counted from it (residual 0): " + JSON.stringify(x?.code ?? (await U.testCk()).tail));
  await settleCheckpoint(acct);
  // (the chain path: a fresh connection, nothing served, the head's chain)
  const dV = "c0a200000007", V = stub(dV);
  const vids = await mk(dV, 2);
  await V.testTail({ forget: true });
  const head = await ask({ t: "pull", doc: dV, epoch: 1, after: 1 });
  const chain = head.items.at(-1).chain;
  const sV = await socket(st);
  await hello(sV, dev1);
  const VA = await blob("chain A");
  x = await sV.ask({ t: "snapshot", doc: dV, at_seq: 2, ...VA, cut_patch: vids[1], chain: "0".repeat(64) }, { wait: 30_000 });
  ok(x?.code === "invalid" && x.detail?.why === "not_materialized", "BH-0a-2 store: uncounted, a wrong chain: not_materialized: " + JSON.stringify(x?.detail));
  await settleCheckpoint(acct);
  x = await sV.ask({ t: "snapshot", doc: dV, at_seq: 2, ...VA, cut_patch: vids[1], chain }, { wait: 30_000 });
  ok(x?.t === "ack", "BH-0a-2 store: uncounted, at the head, the device's verified cursor (its chain the head's): registered once: " + JSON.stringify(x));
  await settleCheckpoint(acct);
  await V.testTail({ forget: true });
  const v3 = pid(5003, "clientM000");
  ok((await ask(batch(dV, 1, [[3, v3, [vids[1]], "m3"]])))?.t === "ack", "BH-0a-2 store: (a third batch)");
  const chain3 = (await ask({ t: "pull", doc: dV, epoch: 1, after: 2 })).items.at(-1).chain;
  const VB = await blob("chain B");
  x = await sV.ask({ t: "snapshot", doc: dV, at_seq: 3, ...VB, cut_patch: v3, chain: chain3 }, { wait: 30_000 });
  ok(x?.code === "invalid" && x.detail?.why === "not_materialized", "BH-0a-2 store: …the chain path once an epoch: a second, at the new head with its right chain, is refused: " + JSON.stringify(x));
  sV.ws.close();
  s.ws.close();
}

// BH-0a-2, the rest (r9 §5.3, §6.1, §6.3, §6.4, §8): a start with no checkpoint yet; progress with the cap effective
// (500 patches since the cut, within the hour); the count bound (K); served coverage's bound (the oldest evicted); and
// the residual scan's measured time at its bound
{
  const st = await signIn(CK3);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "BH-0a-2 rest: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CK3)));
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const stub = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(CK3)}:${doc}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Wait for the matching reply through the reservation and acknowledgement RPCs.
  const ask = async (m, o = { wait: 30_000 }) => {
    for (let i = 0; ; i++) {
      const a = await s.ask(m, o);
      if (a?.t !== "error" || a.code !== "rate" || i > 40) return a;
      await sleep(300);
    }
  };
  const blob = async (text) => {
    const b = Buffer.from(text);
    ok([200, 201].includes((await put(st, b)).status), `BH-0a-2 rest: (blob "${text}")`);
    return { sha256: sha(b), bytes: b.length };
  };
  await acct.testSnapshots({ on: true });
  // (`k` more batches of `per` patches each on `doc`, linear, its client's cseq and parent carried on; returns each
  // batch's last patch id.  `direct`: through the document's own batch() (the account's batch bucket would take minutes
  // for a thousand), after the first batch made the document and claimed the client on the socket)
  const docState = new Map();
  const mk = async (doc, k, per = 1, direct = false) => {
    const st0 = docState.get(doc) ?? { cseq: 0, prev: null };
    const last = [];
    for (let b = 0; b < k; b++) {
      const ps = [];
      for (let i = 0; i < per; i++) { st0.cseq++; const id = pid(st0.cseq, "clientQ000"); ps.push([st0.cseq, id, st0.prev ? [st0.prev] : [], "q"]); st0.prev = id; }
      const m = batch(doc, 1, ps, st0.cseq === per ? { kind: "board" } : {});
      if (direct && st0.cseq > per) {
        const t = Date.now();
        const r = await stub(doc).batch({ account: CK3, writer: `session:${dev1}`, author: "person", device: dev1, batch: { doc, epoch: 1, patches: m.patches, body: new Uint8Array(Buffer.from(m.body, "base64")) }, fgen: { clientQ000: 0 }, pin_expires: t + 60_000 });
        if (!r?.ok) ok(false, `BH-0a-2 rest: (${doc} batch ${b + 1} direct): ` + JSON.stringify(r));
      } else {
        const r = await ask(m);
        ok(r?.t === "ack", `BH-0a-2 rest: (${doc} batch ${b + 1}): ` + JSON.stringify(r?.t === "ack" ? "ack" : r));
      }
      last.push(st0.prev);
    }
    docState.set(doc, st0);
    return last;
  };
  // ---- a start with no checkpoint yet: checkpoint null, the tail from 0, a token
  const d0 = "c0a200000011";
  await mk(d0, 2);
  let p = await ask({ t: "pull", doc: d0, epoch: 1, after: 0, start: "snapshot" });
  ok(p?.t === "batches" && p.checkpoint === null && p.items.length === 2 && typeof p.token === "string", "BH-0a-2 rest: start with no checkpoint: checkpoint null, the tail from the start, a token: " + JSON.stringify({ checkpoint: p?.checkpoint, items: p?.items?.length }));
  // ---- progress with the cap effective (r9 §6.1(b)): the old cadence's hour not met; under 500 patches since the cut,
  // refused; at 500, allowed
  const dG = "c0a200000012", G = stub(dG);
  let last = await mk(dG, 2);
  await G.testHistoryCap({ snapshots: "on", cap: "on", min: 1, served: 1, storeReady: true });
  await G.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
  await ask({ t: "pull", doc: dG, epoch: 1, after: 0 });
  const GA = await blob("progress A"), GB = await blob("progress B"), GC = await blob("progress C");
  let r = await ask({ t: "snapshot", doc: dG, at_seq: 2, ...GA, cut_patch: last[1] });
  ok(r?.t === "ack", "BH-0a-2 rest: (a first checkpoint at 2)");
  await settleCheckpoint(acct);
  await G.testSnapshotCadence({ batches: 500, bytes: 2 ** 40, everyMs: 3_600_000 });
  last = last.concat(await mk(dG, 1, 400));
  await ask({ t: "pull", doc: dG, epoch: 1, after: 2 });
  r = await ask({ t: "snapshot", doc: dG, at_seq: 3, ...GB, cut_patch: last[2] });
  ok(r?.code === "limit" && r.detail?.limit === "snapshot_cadence", "BH-0a-2 rest: 400 patches since the cut, within the hour: refused (no progress, no cadence): " + JSON.stringify(r?.detail));
  await settleCheckpoint(acct);
  last = last.concat(await mk(dG, 1, 100));
  await ask({ t: "pull", doc: dG, epoch: 1, after: 3 });
  r = await ask({ t: "snapshot", doc: dG, at_seq: 4, ...GC, cut_patch: last[3] });
  ok(r?.t === "ack", "BH-0a-2 rest: 500 patches since the cut, within the hour: allowed (the due exception's progress): " + JSON.stringify(r?.code ?? r?.detail));
  await settleCheckpoint(acct);
  // ---- the count bound (r9 §6.4): K kept (3, the default); a fourth registration moves the oldest to debt
  const dK = "c0a200000013", Kd = stub(dK);
  last = await mk(dK, 4);
  await Kd.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
  await Kd.testHoldAlarm({ on: true });
  await ask({ t: "pull", doc: dK, epoch: 1, after: 0 });
  for (let at = 1; at <= 4; at++) {
    const b = await blob("count " + at);
    r = await ask({ t: "snapshot", doc: dK, at_seq: at, ...b, cut_patch: last[at - 1] });
    ok(r?.t === "ack", `BH-0a-2 rest: (checkpoint ${at}): ` + JSON.stringify(r));
    await settleCheckpoint(acct);
  }
  let d = await Kd.testCk();
  ok(d.kept.map((x) => x.at_seq).join() === "2,3,4" && d.debt.map((x) => x.at_seq).join() === "1" && d.store.rRows + d.store.dRows + d.store.cRows <= 4, "BH-0a-2 rest: four registered: K = 3 kept, the oldest in debt; rows <= K + 1: " + JSON.stringify({ kept: d.kept.map((x) => x.at_seq), debt: d.debt.map((x) => x.at_seq) }));
  await Kd.testHoldAlarm({ on: false });
  // ---- served coverage's bound (r9 §5.3): SERVED_MAX (64) connections; the 65th evicts the oldest, whose coverage is gone
  const dE = "c0a200000014", E = stub(dE);
  last = await mk(dE, 1);
  const conns = Array.from({ length: 65 }, (_, i) => i.toString(16).padStart(32, "0"));
  for (const c of conns) await E.pull({ account: CK3, epoch: 1, after: 0, conn: c, device: dev1 });
  await E.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
  const EA = await blob("evicted A"), EB = await blob("evicted B"), now = Date.now();
  for (const [hold, conn, b, want] of [["e".repeat(32), conns[0], EA, "not_materialized"], ["f".repeat(32), conns[64], EB, "ok"]]) {
    const res = await E.reserveCheckpoint({ account: CK3, hold, reserve_deadline: now + 60_000, expires: now + 120_000, id: { epoch: 1, at_seq: 1, ...b }, kept: 3 });
    const c = await E.snapshot({ account: CK3, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 1, ...b, kept: 3, pin_expires: now + 120_000, cut_patch: last[0], hold, cgen: res?.ok?.cgen, conn, device: dev1 });
    ok(want === "ok" ? c?.ok?.at_seq === 1 : c?.error?.detail?.why === want, `BH-0a-2 rest: 65 connections served: ${conn === conns[0] ? "the oldest, evicted, isn't eligible" : "the newest is"}: ` + JSON.stringify(c?.error ?? c?.ok?.at_seq));
    const st2 = await E.settleCheckpoint({ hold });
    if (st2?.ok) await E.releaseCheckpoint({ hold, cgen: st2?.ok?.cgen, outcome: st2?.ok?.outcome });
  }
  // ---- the residual scan's SQL lengths (r9 §6.3: length() only, no decode) are tail.ts's JS definitions, the UTF-8
  // length and the envelope count, on non-ASCII text too (2, 3 and 4 byte characters)
  const ITEM_CAP = (4 << 20) - (8 << 10);
  for (const text of ["[]", JSON.stringify([{ id: "a", parents: [] }]), JSON.stringify([{ s: "é" }, { s: "€" }, { s: "𝄞中" }, "\u{10FFFF}"]), "é€𝄞, not JSON"]) {
    const L = await stub("c0a200000015").testLengths({ text });
    ok(L && L.sql === L.js && L.n === L.jsN, "BH-0a-2 rest: SQL length(CAST(envs AS BLOB)) and json_array_length are utf8Length and the array's length: " + JSON.stringify({ text, ...L }));
  }
  // ---- the residual scan at its bound (r9 §6.3), both worst fixtures: 1000 single-patch batches after the cut, and one
  // row after the cut as wide as a batch gets.  Each: 20 registrations timed over the stub call (an upper bound on the
  // transaction), each a fresh candidate refused by progress after its scan, so nothing changes between runs; the rows
  // read and bytes summed (the largest of the 20), the bytes exactly what pull serves after the cut
  const timeScan = async (name, doc, cut, wantRows) => {
    const D = stub(doc), A = await blob("timing " + name), times = [];
    await D.testSnapshotCadence({ batches: 10_000, bytes: 2 ** 40, everyMs: 3_600_000 });
    await D.pull({ account: CK3, epoch: 1, after: 0, conn: "d".repeat(32), device: dev1 });
    await D.testScan();
    for (let i = 0; i < 20; i++) {
      const hold = (i + 1).toString(16).padStart(32, "a"), t = Date.now();
      const res = await D.reserveCheckpoint({ account: CK3, hold, reserve_deadline: t + 60_000, expires: t + 120_000, id: { epoch: 1, at_seq: 1, ...A }, kept: 3 });
      const t0 = performance.now();
      const c = await D.snapshot({ account: CK3, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 1, ...A, kept: 3, pin_expires: t + 120_000, cut_patch: cut, hold, cgen: res?.ok?.cgen, conn: "d".repeat(32), device: dev1 });
      times.push(performance.now() - t0);
      ok(c?.error?.code === "limit" && c.error.detail?.limit === "snapshot_cadence", `BH-0a-2 rest: (${name}: the timed registration scanned and was refused by progress): ` + JSON.stringify(c?.error?.detail ?? c));
      const st2 = await D.settleCheckpoint({ hold });
      await D.releaseCheckpoint({ hold, cgen: st2?.ok?.cgen, outcome: st2?.ok?.outcome });
    }
    const sc = await D.testScan();
    let want = 0;
    for (let after = 1; ;) {
      const p = await ask({ t: "pull", doc, epoch: 1, after, limit: 500 });
      if (p?.t !== "batches") { ok(false, `BH-0a-2 rest: (${name}: pull): ` + JSON.stringify(p)); break; }
      for (const it of p.items) want += Buffer.byteLength(JSON.stringify(it));
      if (!p.more || !p.items.length) break;
      after = p.items.at(-1).seq;
    }
    ok(sc && sc.rows === wantRows && sc.rows <= 1000 && sc.bytes === want && sc.bytes <= ITEM_CAP, `BH-0a-2 rest: ${name}: the scan read ${wantRows} row(s) (<= 1000) and summed exactly what pull serves after the cut (${want} B, <= TAIL_ITEM_CAP): ` + JSON.stringify(sc));
    times.sort((a, b) => a - b);
    console.log("BH0A2-SCAN " + JSON.stringify({ fixture: name, rows: sc?.rows, bytes: sc?.bytes, median_ms: +times[10].toFixed(2), p95_ms: +times[18].toFixed(2), max_ms: +times[19].toFixed(2) }));
    // (an anti-hang bound only: the 50 ms budget binds to an unloaded review run, not shared CI)
    ok(times[19] < 1000, `BH-0a-2 rest: (${name}: the scan's time measured: see BH0A2-SCAN)`);
  };
  const dT = "c0a200000015";
  last = await mk(dT, 1001, 1, true);
  await timeScan("1000 single-patch rows", dT, last[0], 1000);
  // (the wide row: 1000 patches, each of 8 parents and 8 blobs, bodies of 1 MiB in all, through the document's batch())
  const dM = "c0a200000016", mid = (c) => pid(c, "clientQ000");
  await mk(dM, 1, 8);
  const mblobs = [];
  for (let i = 0; i < 8; i++) mblobs.push((await blob("max row " + i)).sha256);
  const wm = batch(dM, 1, Array.from({ length: 1000 }, (_, i) => [9 + i, mid(9 + i), Array.from({ length: 8 }, (_, j) => mid(1 + i + j)), "m".repeat(1048), mblobs]));
  const tm = Date.now();
  const wr = await stub(dM).batch({ account: CK3, writer: `session:${dev1}`, author: "person", device: dev1, batch: { doc: dM, epoch: 1, patches: wm.patches, body: new Uint8Array(Buffer.from(wm.body, "base64")) }, fgen: { clientQ000: 0 }, pin_expires: tm + 60_000 });
  ok(wr?.ok, "BH-0a-2 rest: (the wide row, admitted): " + JSON.stringify(wr?.error ?? null));
  docState.set(dM, { cseq: 1008, prev: mid(1008) });
  await timeScan("1 max row", dM, mid(8), 1);
  s.ws.close();
}

// BH-0a-2, the store's bounds and the token, as functions (the review's K2, K4, K5): checkpoint.ts bundled alone
{
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const code = execFileSync("bun", ["build", join(here, "checkpoint.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" });
  const file = join(mkdtempSync(join(tmpdir(), "checkpoint-")), "checkpoint.mjs");
  writeFileSync(file, code);
  const { reserveRefusal, CANDIDATE_RESERVE, issueToken, tokenCovers } = await import(file);
  const st = (rRows, dRows) => ({ rRows, rBytes: 1, dRows, dBytes: 1, cRows: 0, cBytes: 0 });
  ok(reserveRefusal(st(2, 1), 3, 1, false, false) === null && reserveRefusal(st(3, 1), 3, 1, false, false) === "checkpoint_store_draining" && reserveRefusal(st(0, 4), 3, 1, false, false) === "checkpoint_store_draining",
    "BH-0a-2 bounds: retained + debt rows at K: admitted; over K (in R, or in D), bytes tiny: checkpoint_store_draining");
  ok(reserveRefusal(st(0, 0), 3, CANDIDATE_RESERVE, false, false) === null && reserveRefusal(st(0, 0), 3, CANDIDATE_RESERVE + 1, false, false) === "checkpoint_store_draining",
    "BH-0a-2 bounds: a candidate of CANDIDATE_RESERVE bytes: admitted; one byte over, the store empty: checkpoint_store_draining");
  // (a token of generation 1 under generation 2, the same key: no coverage; the HMAC binds the current generation too)
  const key = new Uint8Array(32).fill(5), scope = { owner_hash: "o".repeat(64), doc: "c0a2000000ff", epoch: 1, device: "d".repeat(32) }, t0 = Date.now();
  const t1 = await issueToken(key, 1, scope, 7, t0);
  ok((await tokenCovers(key, 1, scope, 7, t1, t0)) === true && (await tokenCovers(key, 2, scope, 7, t1, t0)) === false && (await tokenCovers(key, 2, scope, 7, "2" + t1.slice(1), t0)) === false,
    "BH-0a-2 bounds: a generation-1 token: covers under 1; under 2, or relabelled 2, no coverage");
  // (the review's K5: a generation-2 token relabelled 1, its HMAC still generation 2's: only the explicit comparison
  // of the token's generation with the key's refuses it)
  const t2 = await issueToken(key, 2, scope, 7, t0);
  ok((await tokenCovers(key, 2, scope, 7, t2, t0)) === true && (await tokenCovers(key, 2, scope, 7, "1" + t2.slice(1), t0)) === false,
    "BH-0a-2 bounds (K5): a token labelled with an older generation than the key's: no coverage, its HMAC right or not");
}

// BH-0a-2, the guards' own cases (each a mutant's witness): a stale cgen's commit; a refused commit's candidate releasing
// at once; served coverage bound to its device; the token's HMAC and its cursor; the pin's compare-and-set against a
// hold settled inside its window
{
  const st = await signIn(CK4);
  ok((await post(st, "/api/sync/v1/enable", {})).status === 200, "BH-0a-2 guards: (sync on)");
  const s = await socket(st);
  await hello(s, dev1);
  const acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(CK4)));
  const docNs = await mf.getDurableObjectNamespace("SYNC_DOC", "sync");
  const stub = (doc) => docNs.get(docNs.idFromName(`doc:${hashOf(CK4)}:${doc}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ask = async (sock, m) => {
    for (let i = 0; ; i++) {
      const a = await sock.ask(m);
      if (a?.t !== "error" || a.code !== "rate" || i > 40) return a;
      await sleep(300);
    }
  };
  const blob = async (text) => {
    const b = Buffer.from(text);
    ok([200, 201].includes((await put(st, b)).status), `BH-0a-2 guards: (blob "${text}")`);
    return { sha256: sha(b), bytes: b.length };
  };
  await acct.testSnapshots({ on: true });
  // (no row here waits on real time for a hold: the reservation, pin and upload windows (10 min, 10 min, 1 h) outlast any
  // step, so a slow box can't have a reservation refused as late, or a forward as expired, in a row about something else;
  // the final reconcile runs as of each hold's due time (gone))
  await acct.testReserveMs({ ms: 600_000 });
  await acct.testPinMs({ ms: 600_000 });
  await acct.testRealUploadWindow({ on: true });
  const doc = "c0a200000021", D = stub(doc);
  const ids = [];
  for (let i = 1; i <= 6; i++) {
    const id = pid(100 + i, "clientW000");
    ok((await ask(s, batch(doc, 1, [[i, id, i > 1 ? [ids[i - 2]] : [], "w"]], i === 1 ? { kind: "board" } : {})))?.t === "ack", `BH-0a-2 guards: (batch ${i})`);
    ids.push(id);
  }
  await D.testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
  const A = await blob("guard A"), B = await blob("guard B"), C = await blob("guard C"), E = await blob("guard E");
  const now = Date.now(), conn = "9".repeat(32);
  await D.pull({ account: CK4, epoch: 1, after: 0, conn, device: dev1 });
  // ---- a stale cgen: the same hold, the next cgen: refused, the candidate untouched by a commit
  const hA = "1".repeat(32);
  let x = await D.reserveCheckpoint({ account: CK4, hold: hA, reserve_deadline: now + 60_000, expires: now + 120_000, id: { epoch: 1, at_seq: 2, ...A }, kept: 3 });
  x = await D.snapshot({ account: CK4, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 2, ...A, kept: 3, pin_expires: now + 120_000, cut_patch: ids[1], hold: hA, cgen: x?.ok?.cgen + 1, conn, device: dev1 });
  ok(x?.error?.code === "conflict" && (await D.testCk()).kept.length === 0, "BH-0a-2 guards: a commit naming its hold with another cgen: conflict, nothing committed: " + JSON.stringify(x?.error?.code));
  // ---- a refused commit turns the candidate to releasing at once (D-M2: nothing else moves)
  const cg = (await D.testCk()).slot.cgen;
  x = await D.snapshot({ account: CK4, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 2, ...A, kept: 3, pin_expires: now + 120_000, cut_patch: ids[0], hold: hA, cgen: cg, conn, device: dev1 });
  ok(x?.error?.detail?.why === "cut" && (await D.testCk()).slot?.state === "releasing", "BH-0a-2 guards: a refused commit (the cut): its candidate releasing at once, still counted: " + JSON.stringify((await D.testCk()).slot?.state));
  await D.releaseCheckpoint({ hold: hA, cgen: cg, outcome: "releasing" });
  // ---- served coverage is its device's: the same connection handle with another device isn't eligible
  const hB = "2".repeat(32);
  x = await D.reserveCheckpoint({ account: CK4, hold: hB, reserve_deadline: now + 60_000, expires: now + 120_000, id: { epoch: 1, at_seq: 2, ...B }, kept: 3 });
  x = await D.snapshot({ account: CK4, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 2, ...B, kept: 3, pin_expires: now + 120_000, cut_patch: ids[1], hold: hB, cgen: x?.ok?.cgen, conn, device: dev2 });
  ok(x?.error?.detail?.why === "not_materialized", "BH-0a-2 guards: a connection's coverage, presented as another device: not_materialized: " + JSON.stringify(x?.error));
  await D.releaseCheckpoint({ hold: hB, cgen: (await D.testCk()).slot.cgen, outcome: "releasing" });
  // ---- the token: one with a forged HMAC, or a valid one for another cursor, gives no coverage
  const tok = (await ask(s, { t: "pull", doc, epoch: 1, after: 0, token: null })).token;
  const forged = tok.slice(0, -1) + (tok.endsWith("0") ? "1" : "0");
  for (const [label, after, token] of [["a forged HMAC", 6, forged], ["a valid token for another cursor", 5, tok]]) {
    const hX = (label.length % 7 + 3).toString().repeat(32);
    const c2 = (label.length % 5 + 3).toString().repeat(32);
    await D.pull({ account: CK4, epoch: 1, after, conn: c2, device: dev1, token });
    x = await D.reserveCheckpoint({ account: CK4, hold: hX, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 6, ...C }, kept: 3 });
    x = await D.snapshot({ account: CK4, session: "0".repeat(64), session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 6, ...C, kept: 3, pin_expires: Date.now() + 120_000, cut_patch: ids[5], hold: hX, cgen: x?.ok?.cgen, conn: c2, device: dev1 });
    ok(x?.error?.detail?.why === "not_materialized", `BH-0a-2 guards: ${label}: no coverage, not_materialized: ` + JSON.stringify(x?.error ?? x?.ok?.at_seq));
    await D.releaseCheckpoint({ hold: hX, cgen: (await D.testCk()).slot?.cgen, outcome: "releasing" });
  }
  // ---- the pin's compare-and-set against a hold settled inside its window (not yet reconciled away)
  await ask(s, { t: "pull", doc, epoch: 1, after: 0 });
  await acct.testCkHold({ name: `pin:${doc}` });
  const late = ask(s, { t: "snapshot", doc, at_seq: 6, ...E, cut_patch: ids[5] });
  ok(await until(async () => (await D.testCk())?.slot?.state === "reserved"), "BH-0a-2 guards: (reserved, its pin held back)");
  const stt = await acct.testSettleCkNow({ doc });
  ok(stt === "settled", "BH-0a-2 guards: (settled inside its window, the row still there): " + stt);
  await acct.testCkOpen({ name: `pin:${doc}` });
  let lr = await late;
  for (let j = 0; lr === null && j < 10; j++) lr = await s.next((m) => m.t === "error" || m.t === "ack");
  const row = ((await acct.testCkHolds()) ?? []).find((h) => h.doc === doc);
  ok(lr?.code === "busy" && row?.state === "settled" && row.cgen !== null && (await acct.testCkPins({ doc })).pins.every((p) => p.sha256 !== E.sha256), "BH-0a-2 guards: the pin continuation after its hold settled (the row settled, not intent): refused; the row stays settled, no pin: " + JSON.stringify({ lr, state: row?.state }));
  // ==== a reviewer's SECURITY/DATA findings on cloud #98 4b642341 (CK-1 to CK-4), each with its witness
  // (a fresh document of six one-patch batches; returns their ids.  Its expiry clock is held while they commit
  // (testFreezeExpiry): what these witnesses test isn't expiry, and a slow box would otherwise let one batch's
  // forward pass its 1 s pin and leave a gap every later batch is refused for, #13309)
  const mk6 = async (d, base) => {
    const out = [];
    await stub(d).testFreezeExpiry({ on: true });
    for (let i = 1; i <= 6; i++) {
      const id = pid(base + i, "clientW000");
      const r = await ask(s, batch(d, 1, [[i, id, i > 1 ? [out[i - 2]] : [], "w"]], i === 1 ? { kind: "board" } : {}));
      ok(r?.t === "ack", `BH-0a-2 CK: (${d} batch ${i}): ` + JSON.stringify(r?.t === "ack" ? "ack" : r));
      out.push(id);
    }
    await stub(d).testFreezeExpiry({ on: false });
    await stub(d).testSnapshotCadence({ batches: 1, bytes: 2 ** 40, everyMs: 0 });
    return out;
  };
  const holdsOf = async (d) => ((await acct.testCkHolds()) ?? []).filter((h) => h.doc === d);
  /** `d`'s hold settled and reconciled away, as of its due time (called once its request has been answered) */
  const gone = (d) => until(async () => {
    for (const h of await holdsOf(d)) await acct.testSettleCks({ at: Number(h.due) });
    return (await holdsOf(d)).length === 0;
  });
  const inTime = (d, send) => resendLate(send, () => gone(d));
  // ---- CK-3: a snapshot's declared bytes are its blob's size: under or over, by either request, refused before any
  // hold, pin or candidate; at its true size, registered
  const d3 = "c0a200000022", D3 = stub(d3), i3 = await mk6(d3, 200);
  await ask(s, { t: "pull", doc: d3, epoch: 1, after: 0 });
  const F = await blob("ck3 declared");
  for (const [label, extra] of [["a checkpoint", { cut_patch: i3[1] }], ["the old request", {}]]) {
    for (const bytes of [0, F.bytes - 1, F.bytes + 1]) {
      x = await ask(s, { t: "snapshot", doc: d3, at_seq: 2, sha256: F.sha256, bytes, ...extra });
      const hs = await holdsOf(d3), ps = (await acct.testCkPins({ doc: d3 })).pins, c = await D3.testCk();
      ok(x?.code === "invalid" && x.detail?.why === "bytes" && hs.length === 0 && ps.length === 0 && !c.slot && c.kept.length === 0, `BH-0a-2 CK-3: ${label} declaring ${bytes} B for a ${F.bytes} B blob: invalid {why: bytes}; no hold, pin or candidate: ` + JSON.stringify({ x: x?.detail ?? x?.t, holds: hs.length, pins: ps.length, slot: c.slot }));
    }
  }
  x = await inTime(d3, () => ask(s, { t: "snapshot", doc: d3, at_seq: 2, ...F, cut_patch: i3[1] }));
  ok(x?.t === "ack" && (await D3.testCk()).kept.length === 1, "BH-0a-2 CK-3: …at its true size: registered: " + JSON.stringify(x?.code ?? x?.t));

  // ---- CK-1: settlement decides the hold's own pin before it acknowledges, though decidePins' lookup failed: a refused
  // commit's pin dropped, a committed one's held, each in the settlement itself
  const d1 = "c0a200000023", i1 = await mk6(d1, 300);
  await ask(s, { t: "pull", doc: d1, epoch: 1, after: 0 });
  const G1 = await blob("ck1 refused"), G2 = await blob("ck1 committed");
  await acct.testFailPinned({ n: 1 });
  x = await inTime(d1, () => ask(s, { t: "snapshot", doc: d1, at_seq: 2, ...G1, cut_patch: i1[0] }));
  let h1 = (await holdsOf(d1))[0], p1 = await acct.testCkPins({ doc: d1 });
  ok(x?.code === "invalid" && x.detail?.why === "cut" && h1?.state === "settled" && Number(h1.acked) === 1 && p1.pins.length === 0, "BH-0a-2 CK-1: a refused commit, decidePins' lookup failing: acknowledged only with its pin dropped: " + JSON.stringify({ x: x?.detail, hold: h1?.state, acked: h1?.acked, pins: p1.pins }));
  ok(await gone(d1), "BH-0a-2 CK-1: (the refused one's row reconciled away)");
  await acct.testFailPinned({ n: 1 });
  x = await inTime(d1, () => ask(s, { t: "snapshot", doc: d1, at_seq: 2, ...G2, cut_patch: i1[1] }));
  h1 = (await holdsOf(d1))[0];
  p1 = await acct.testCkPins({ doc: d1 });
  ok(x?.t === "ack" && h1?.state === "settled" && Number(h1.acked) === 1 && p1.pins.length === 1 && p1.pins[0].state === "held" && p1.pins[0].sha256 === G2.sha256, "BH-0a-2 CK-1: a committed one, decidePins' lookup failing: its pin held by the settlement, before the acknowledgment: " + JSON.stringify({ x: x?.t, hold: h1?.state, pins: p1.pins }));
  await acct.testFailPinned({ n: 0 });

  // ---- CK-2: the old request's pruning moves the oldest into debt, counted and pinned until the account acknowledges;
  // and a queued snapshot release the store has no bytes for holds both requests back until it is gone
  const d2 = "c0a200000024", D2 = stub(d2), i2 = await mk6(d2, 400);
  await D2.testHoldAlarm({ on: true });
  const O = [];
  for (let k = 1; k <= 4; k++) {
    const b = await blob("ck2 old " + k);
    O.push(b);
    x = await ask(s, { t: "snapshot", doc: d2, at_seq: k, ...b });
    ok(x?.t === "ack", `BH-0a-2 CK-2: (the old request at ${k}): ` + JSON.stringify(x?.code ?? x?.t));
  }
  let c2 = await D2.testCk(), p2 = await acct.testCkPins({ doc: d2 });
  ok(c2.kept.map((r) => r.at_seq).join() === "2,3,4" && c2.debt.map((r) => r.at_seq).join() === "1" && c2.store.dBytes === O[0].bytes && p2.pins.length === 4, "BH-0a-2 CK-2: the old request's fourth: the oldest moved into debt, counted, its pin kept until acknowledged: " + JSON.stringify({ kept: c2.kept.map((r) => r.at_seq), debt: c2.debt.map((r) => r.at_seq), d: c2.store.dBytes, pins: p2.pins.length }));
  await D2.testHoldAlarm({ on: false });
  await D2.testArmAlarm();
  ok(await until(async () => (await D2.testCk()).debt.length === 0 && (await acct.testCkPins({ doc: d2 })).pins.length === 3), "BH-0a-2 CK-2: …the debt and its pin go with the account's acknowledgment");
  const U = "f".repeat(64);
  // (the document's alarm held meanwhile: a run still due from the steps above would hand the release back and drop it)
  await D2.testHoldAlarm({ on: true });
  await D2.testQueueRelease({ epoch: 1, ref: "snapshot:9", sha256: U });
  const O5 = await blob("ck2 old 5"), O6 = await blob("ck2 new 6");
  x = await ask(s, { t: "snapshot", doc: d2, at_seq: 5, ...O5 });
  const y = await inTime(d2, () => ask(s, { t: "snapshot", doc: d2, at_seq: 6, ...O6, cut_patch: i2[5] }));
  ok(x?.detail?.why === "checkpoint_store_draining" && y?.detail?.why === "checkpoint_store_draining", "BH-0a-2 CK-2: a queued snapshot release with no debt row: the old request and a checkpoint both wait, draining: " + JSON.stringify([x?.detail ?? x?.t, y?.detail ?? y?.t]));
  ok(await gone(d2), "BH-0a-2 CK-2: (the refused checkpoint's row reconciled away)");
  await D2.testDropReleases({ n: 10 });
  x = await ask(s, { t: "snapshot", doc: d2, at_seq: 5, ...O5 });
  ok(x?.t === "ack", "BH-0a-2 CK-2: …once it is gone, admitted: " + JSON.stringify(x?.t === "ack" ? "ack" : x));
  await D2.testHoldAlarm({ on: false });

  // ---- CK-4: a session revoked while its checkpoint waits (at the reservation, or at the forward) commits nothing and
  // leaves no pin or candidate; and the document refuses a fenced session's commit at the effect
  for (const [step, d4, base] of [["reserve", "c0a200000025", 500], ["forward", "c0a200000026", 600]]) {
    const D4 = stub(d4), i4 = await mk6(d4, base);
    const st2 = await signIn(CK4);
    const s2 = await socket(st2);
    await hello(s2, dev1);
    await ask(s2, { t: "pull", doc: d4, epoch: 1, after: 0 });
    const H = await blob("ck4 " + step);
    const held0 = (await acct.testCkPins({ doc: d4 })).held;
    await acct.testCkHold({ name: `${step}:${d4}` });
    const pend = s2.ask({ t: "snapshot", doc: d4, at_seq: 2, ...H, cut_patch: i4[1] }).catch(() => null);
    ok(await until(async () => (await holdsOf(d4)).some((h) => h.state === (step === "reserve" ? "intent" : "pinned"))), `BH-0a-2 CK-4: (held at the ${step})`);
    const heldMid = (await acct.testCkPins({ doc: d4 })).held;
    await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: st2, origin: SITE } });
    // (the sign-out awaits the revocation, which fences the hold itself, its continuation still held at the gate: not
    // left to that continuation's own check)
    const hs4 = (await holdsOf(d4)).map((h) => h.state);
    ok(hs4.length === 1 && (hs4[0] === "settling" || hs4[0] === "settled"), `BH-0a-2 CK-4: revoked while held at the ${step}: the revocation has fenced its hold (settling or settled) before the continuation runs: ` + JSON.stringify(hs4));
    await acct.testCkOpen({ name: `${step}:${d4}` });
    await pend;
    ok(await gone(d4), `BH-0a-2 CK-4: (${step}: the row reconciled away)`);
    const c4 = await D4.testCk(), p4 = await acct.testCkPins({ doc: d4 });
    ok(c4.kept.length === 0 && !c4.marker && !c4.slot && p4.pins.length === 0, `BH-0a-2 CK-4: revoked while held at the ${step}: nothing committed, no pin, no candidate: ` + JSON.stringify({ kept: c4.kept, slot: c4.slot, marker: c4.marker, pins: p4.pins }));
    // (the review's A3: the hold's charge is the account's while it is held, and comes back when it settles)
    ok(heldMid > held0 && p4.held === held0, `BH-0a-2 CK-4 (A3): the hold's charge is held while it waits and given back when it settles (${step}): ` + JSON.stringify({ held0, heldMid, after: p4.held }));
  }
  // (the revocation's own fence, in its transaction: a revoke whose fences and settlements haven't run (the test seam)
  // has already moved the session's held checkpoint out of intent, so its continuation can never pin)
  {
    const d8 = "c0a20000002a", i8 = await mk6(d8, 1000);
    const st8 = await signIn(CK4);
    const s8 = await socket(st8);
    await hello(s8, dev1);
    await ask(s8, { t: "pull", doc: d8, epoch: 1, after: 0 });
    const H8 = await blob("ck4 the revocation's own fence");
    await acct.testCkHold({ name: `reserve:${d8}` });
    const pend8 = s8.ask({ t: "snapshot", doc: d8, at_seq: 2, ...H8, cut_patch: i8[1] }).catch(() => null);
    ok(await until(async () => (await holdsOf(d8)).some((h) => h.state === "intent")), "BH-0a-2 CK-4: (held at the reserve: intent)");
    const sess8 = createHash("sha256").update(decodeURIComponent(st8.split("=")[1])).digest("hex");
    await acct.revoke({ session: sess8, expires: Date.now() + 3_600_000, testNoFence: true });
    const hs8 = (await holdsOf(d8)).map((h) => h.state);
    ok(JSON.stringify(hs8) === '["settling"]', "BH-0a-2 CK-4: a revocation whose fences and settlements haven't run: its own transaction has fenced the session's held checkpoint (settling): " + JSON.stringify(hs8));
    await acct.testCkOpen({ name: `reserve:${d8}` });
    await pend8;
    ok(await gone(d8), "BH-0a-2 CK-4: (the revoked one's row reconciled away)");
    const c8 = await stub(d8).testCk(), p8 = await acct.testCkPins({ doc: d8 });
    ok(c8.kept.length === 0 && !c8.marker && p8.pins.length === 0, "BH-0a-2 CK-4: …nothing committed, no pin: " + JSON.stringify({ kept: c8.kept, marker: c8.marker, pins: p8.pins }));
  }
  const d5 = "c0a200000027", D5 = stub(d5), i5 = await mk6(d5, 700);
  const c5 = "7".repeat(32), J = await blob("ck4 effect"), hJ = "e".repeat(32), fenced = "5".repeat(64);
  await D5.pull({ account: CK4, epoch: 1, after: 0, conn: c5, device: dev1 });
  await D5.fenceSession({ session: fenced, expires: Date.now() + 3_600_000 });
  x = await D5.reserveCheckpoint({ account: CK4, hold: hJ, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 2, ...J }, kept: 3 });
  x = await D5.snapshot({ account: CK4, session: fenced, session_expires: Date.now() + 3_600_000, epoch: 1, at_seq: 2, ...J, kept: 3, pin_expires: Date.now() + 120_000, cut_patch: i5[1], hold: hJ, cgen: x?.ok?.cgen, conn: c5, device: dev1 });
  const k5 = await D5.testCk();
  ok(x?.error?.code === "forbidden" && k5.kept.length === 0 && k5.slot?.state === "releasing", "BH-0a-2 CK-4: a commit from a session its document was told is revoked: forbidden at the effect, its candidate releasing: " + JSON.stringify({ x: x?.error?.code, slot: k5.slot?.state }));

  // ---- CK-4 at the effect, a reviewer's b3bee38a findings: a forward held in the document (its snapshot gate) while its
  // session expires is refused at the commit; and one held while a revocation overflows the fence rows (no row of its
  // own: fence_all_before) is refused too, while a forward sent after the overflow (the control) commits
  const effect = async (d, base, label, during, sessionMs, live = false, extra = {}) => {
    const Dx = stub(d), ix = await mk6(d, base), cx = "8".repeat(32), Jx = await blob("ck4 effect " + label), hx = "f".repeat(32);
    await Dx.pull({ account: CK4, epoch: 1, after: 0, conn: cx, device: dev1 });
    let r = await Dx.reserveCheckpoint({ account: CK4, hold: hx, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 2, ...Jx }, kept: 3 });
    await Dx.hold({ name: "snapshot:2" });
    const sent = Date.now();
    const held = Dx.snapshot({ account: CK4, session: "9".repeat(64), session_expires: sent + sessionMs, sent, epoch: 1, at_seq: 2, ...Jx, kept: 3, pin_expires: sent + 120_000, cut_patch: ix[1], hold: hx, cgen: r?.ok?.cgen, conn: cx, device: dev1, ...extra });
    await sleep(200);
    await during(Dx);
    await Dx.open({ name: "snapshot:2" });
    r = await held;
    const kx = await Dx.testCk();
    if (live) ok(r?.ok?.at_seq === 2 && kx.kept.length === 1 && kx.marker?.hold === hx, `BH-0a-2 CK-4: (the live control) a forward held in the document while ${label}: committed, marked: ` + JSON.stringify({ r: r?.error ?? r?.ok?.at_seq, kept: kx.kept.length }));
    else ok(r?.error?.code === "forbidden" && kx.kept.length === 0 && !kx.marker && kx.slot?.state === "releasing", `BH-0a-2 CK-4: a forward held in the document while ${label}: forbidden at the commit, nothing committed, its candidate releasing: ` + JSON.stringify({ r: r?.error ?? r?.ok, slot: kx.slot?.state }));
    const fin = await Dx.settleCheckpoint({ hold: hx });
    const rel = await Dx.releaseCheckpoint({ hold: hx, cgen: fin?.ok?.cgen, outcome: fin?.ok?.outcome });
    const ky = await Dx.testCk();
    ok(fin?.ok?.outcome === (live ? "committed" : "releasing") && rel?.ok?.freed === true && !ky.slot && !ky.marker, `BH-0a-2 CK-4: (${label}: settled ${live ? "committed" : "releasing"} and acknowledged; no slot or marker left)`);
    return { Dx, ix, cx, Jx };
  };
  await effect("c0a20000002b", 1100, "its session expires", () => sleep(400), 300);
  await effect("c0a20000002d", 1300, "its session stays live", () => sleep(400), 3_600_000, true);
  const ov = await effect("c0a20000002c", 1200, "a revocation overflows the fence rows", async (Dx) => {
    // (40 other revoked sessions fill the rows; then the forward's own, past the cap: no row of its own)
    for (let i = 0; i < 40; i++) await Dx.fenceSession({ session: i.toString(16).padStart(64, "e"), expires: Date.now() + 3_600_000 });
    await Dx.fenceSession({ session: "9".repeat(64), expires: Date.now() + 3_600_000 });
  }, 3_600_000);
  // (the control: another, live session's forward, sent after the overflow and its skew margin: committed)
  await sleep(300);
  const hy = "1".repeat(32), now9 = Date.now();
  x = await ov.Dx.reserveCheckpoint({ account: CK4, hold: hy, reserve_deadline: now9 + 60_000, expires: now9 + 120_000, id: { epoch: 1, at_seq: 2, ...ov.Jx }, kept: 3 });
  x = await ov.Dx.snapshot({ account: CK4, session: "7".repeat(64), session_expires: now9 + 3_600_000, sent: now9, epoch: 1, at_seq: 2, ...ov.Jx, kept: 3, pin_expires: now9 + 120_000, cut_patch: ov.ix[1], hold: hy, cgen: x?.ok?.cgen, conn: ov.cx, device: dev1 });
  ok(x?.ok?.at_seq === 2, "BH-0a-2 CK-4: (the control) a forward the account sent after the overflow (+ its margin) commits: " + JSON.stringify(x?.error ?? x?.ok?.at_seq));
  // (review P5, P6 on 87a60463: while the overflow stands, a forward with no `sent` is refused; and one whose `sent` is
  // ahead of the document's clock, past the margin, is refused with or without an overflow: a wrong clock source in the
  // account (a forward sent before the overflow, stamped after it) can't carry it through)
  const fill = async (Dx) => {
    for (let i = 0; i < 40; i++) await Dx.fenceSession({ session: i.toString(16).padStart(64, "e"), expires: Date.now() + 3_600_000 });
    await Dx.fenceSession({ session: "9".repeat(64), expires: Date.now() + 3_600_000 });
  };
  await effect("c0a20000002e", 1400, "a revocation overflows the fence rows, the forward carrying no sent time", fill, 3_600_000, false, { sent: undefined });
  await effect("c0a20000002f", 1500, "its session stays live, the forward stamped an hour ahead", () => sleep(400), 3_600_000, false, { sent: Date.now() + 3_600_000 });
  // (review P8: the overflow (fence_all_before) is kept a ticket's + a lease's life + the margin, and dropped after it,
  // at the next fence; the margin alone is not enough. The test env's margin is SYNC_FENCE_SKEW_MS = 100)
  const fenceLife = 2 * 60_000 + 15 * 60_000 + 100;
  const refence = () => ov.Dx.fenceSession({ session: (0).toString(16).padStart(64, "e"), expires: Date.now() + 3_600_000 });
  const faWell = Date.now() - 60_000, faEdge = Date.now() - fenceLife + 30_000, faPast = Date.now() - fenceLife - 1_000;
  await ov.Dx.testFenceAll({ at: faWell });
  await refence();
  const keptWell = await ov.Dx.testFenceAll({});
  await ov.Dx.testFenceAll({ at: faEdge });
  await refence();
  const keptEdge = await ov.Dx.testFenceAll({});
  await ov.Dx.testFenceAll({ at: faPast });
  await refence();
  const goneAfter = await ov.Dx.testFenceAll({});
  ok(keptWell === faWell && keptEdge === faEdge && goneAfter === null, "BH-0a-2 CK-4 (P8): the fence overflow is kept a ticket's + a lease's life + the margin (a minute in, and 30 s before its end), and gone after it: " + JSON.stringify({ keptWell: keptWell === faWell, keptEdge: keptEdge === faEdge, goneAfter }));

  // ==== the review's survivors on 87a60463 (r98c): D8, D26, N21, N17, N16 (A3 is in the CK-4 loop above)
  // ---- D8: a commit naming another candidate than the one reserved: refused (conflict) before anything else, nothing
  // committed, its candidate releasing
  {
    const d = "c0a200000030", Dd = stub(d), i8 = await mk6(d, 1600), c8 = "6".repeat(32), h8 = "a".repeat(32);
    const R8 = await blob("d8 the reserved one"), O8 = await blob("d8 another");
    await Dd.pull({ account: CK4, epoch: 1, after: 0, conn: c8, device: dev1 });
    const r8 = await Dd.reserveCheckpoint({ account: CK4, hold: h8, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 2, ...R8 }, kept: 3 });
    const t8 = Date.now();
    const y8 = await Dd.snapshot({ account: CK4, session: "4".repeat(64), session_expires: t8 + 3_600_000, sent: t8, epoch: 1, at_seq: 2, ...O8, kept: 3, pin_expires: t8 + 120_000, cut_patch: i8[1], hold: h8, cgen: r8?.ok?.cgen, conn: c8, device: dev1 });
    const k8 = await Dd.testCk();
    ok(y8?.error?.code === "conflict" && /isn't the one reserved/.test(y8.error.message ?? "") && k8.kept.length === 0 && !k8.marker && k8.slot?.state === "releasing", "BH-0a-2 (D8): a commit for another candidate than the one reserved: conflict, nothing committed, its candidate releasing: " + JSON.stringify({ y: y8?.error ?? y8?.ok?.at_seq, slot: k8.slot?.state }));
    const f8 = await Dd.settleCheckpoint({ hold: h8 });
    await Dd.releaseCheckpoint({ hold: h8, cgen: f8?.ok?.cgen, outcome: f8?.ok?.outcome });
  }
  // ---- D26: a clear rotates the token key: a token issued after it is of the next generation (every token of the
  // old one dead, r9 §5.3)
  {
    const d = "c0a200000031";
    await mk6(d, 1700);
    const gen = (t) => (typeof t === "string" ? Number(t.split(".")[0]) : NaN);
    const t1 = (await ask(s, { t: "pull", doc: d, epoch: 1, after: 0, token: null }))?.token;
    const cl = await ask(s, { t: "clear", doc: d, expect_head: { epoch: 1, seq: 6 }, root: { patches: [{ cseq: 7, id: pid(1707, "clientW000"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
    const t2 = (await ask(s, { t: "pull", doc: d, epoch: 2, after: 0, token: null }))?.token;
    ok(cl?.t === "ack" && cl.batch?.head?.epoch === 2 && gen(t1) >= 1 && gen(t2) === gen(t1) + 1, "BH-0a-2 (D26): a clear rotates the document's token key (the next generation): " + JSON.stringify({ clear: cl?.t === "ack" ? cl.batch?.head : cl, g1: gen(t1), g2: gen(t2) }));
  }
  // ---- N21: a session revoked before its checkpoint takes a hold (held at the session check, the account's gate
  // `live`): refused there, no hold taken, no reservation
  {
    const d = "c0a200000032", i21 = await mk6(d, 1800);
    const st21 = await signIn(CK4), s21 = await socket(st21);
    await hello(s21, dev1);
    await ask(s21, { t: "pull", doc: d, epoch: 1, after: 0 });
    const H21 = await blob("n21");
    await acct.testCkHold({ name: `live:${d}` });
    await acct.testCkHold({ name: `reserve:${d}` });
    const pend21 = s21.ask({ t: "snapshot", doc: d, at_seq: 2, ...H21, cut_patch: i21[1] }).catch(() => null);
    ok(await until(() => acct.testCkWaiting({ name: `live:${d}` })), "BH-0a-2 (N21): (held at the session check)");
    const sess21 = createHash("sha256").update(decodeURIComponent(st21.split("=")[1])).digest("hex");
    await acct.revoke({ session: sess21, expires: Date.now() + 3_600_000 });
    await acct.testCkOpen({ name: `live:${d}` });
    await sleep(1000);
    const h21 = (await holdsOf(d)).map((h) => h.state), k21 = await stub(d).testCk();
    await acct.testCkOpen({ name: `reserve:${d}` });
    await pend21;
    ok(h21.length === 0 && !k21.slot, "BH-0a-2 (N21): a session revoked while its checkpoint waited for the session check: refused there, no hold, no reservation: " + JSON.stringify({ holds: h21, slot: k21.slot?.state }));
    ok(await gone(d), "BH-0a-2 (N21): (nothing left)");
  }
  // ---- N17: a session that expires while its checkpoint waits for the pin: the pin's compare-and-set refuses it (the
  // hold never pinned, no pin); N16: a blob whose size changed meanwhile, likewise
  // (the hold's own window outlasts both, so its expiry can't be what refuses them; the session's end is a step of the
  // account's checkpoint clock, testCkSessionSkew, not a wait)
  const session3h = async () => {
    const st = await signIn(CK4);
    const sess = createHash("sha256").update(decodeURIComponent(st.split("=")[1])).digest("hex");
    const exp = Math.floor(Date.now() / 1000) + 3 * 3600;
    await db.prepare("UPDATE sessions SET expires = ? WHERE token_hash = ?").bind(exp, sess).run();
    const so = await socket(st);
    await hello(so, dev1);
    return { so, expMs: exp * 1000 };
  };
  /** Until `f` holds, or `pend` (a request's answer) has come without it: false then */
  const beforeAnswer = async (pend, f) => {
    let over = false;
    pend.then(() => (over = true));
    for (;;) {
      if (await f()) return true;
      if (over) return false;
      await sleep(50);
    }
  };
  /** `o`'s checkpoint session clock at the moment `t` while `f` runs; the real clock again however it goes (the account is shared by later rows) */
  const atSessionTime = async (o, t, f) => {
    await o.testCkSessionSkew({ ms: t - Date.now() });
    try {
      return await f();
    } finally {
      await o.testCkSessionSkew({ ms: 0 });
    }
  };
  /** `sock`'s checkpoint held at the account's pin, then let on by `letOn(open)`: refused there as `refusal`, before the forward */
  const atPin = async (label, d, base, H, sock, letOn, refusal) => {
    const ix = await mk6(d, base);
    await sock.ask({ t: "pull", doc: d, epoch: 1, after: 0 }, { wait: 30_000 });
    await acct.testCkHold({ name: `pin:${d}` });
    await acct.testCkHold({ name: `forward:${d}` });
    const pend = sock.ask({ t: "snapshot", doc: d, at_seq: 2, ...H, cut_patch: ix[1] }, { wait: 120_000 }).catch(() => null);
    ok(await beforeAnswer(pend, () => acct.testCkWaiting({ name: `pin:${d}` })) && (await holdsOf(d))[0]?.state === "intent", `BH-0a-2 (${label}): (held at the pin)`);
    // (answered, or at the forward's gate, which a refusal at the pin never reaches)
    const reached = await letOn(async () => {
      await acct.testCkOpen({ name: `pin:${d}` });
      return beforeAnswer(pend, () => acct.testCkWaiting({ name: `forward:${d}` }));
    });
    const hs = (await holdsOf(d)).map((h) => h.state), ps = (await acct.testCkPins({ doc: d })).pins;
    await acct.testCkOpen({ name: `forward:${d}` });
    const a = await pend;
    ok(!reached && a?.t === "error" && refusal(a) && JSON.stringify(hs) === '["settled"]' && ps.every((p) => p.sha256 !== H.sha256), `BH-0a-2 (${label}): refused at the pin's compare-and-set: the hold never pinned, no pin: ` + JSON.stringify({ reached, answer: a, holds: hs, pins: ps.length }));
    ok(await gone(d), `BH-0a-2 (${label}): (nothing left)`);
  };
  {
    const { so, expMs } = await session3h(), H17 = await blob("n17");
    await atPin("N17", "c0a200000033", 1900, H17, so, (open) => atSessionTime(acct, expMs + 1000, open), (a) => a.code === "forbidden" && a.detail?.message === "this session was ended");
  }
  {
    const H16 = await blob("n16");
    await atPin("N16", "c0a200000034", 2000, H16, s, async (open) => { await acct.testHoldingSize({ sha256: H16.sha256, size: H16.bytes + 1 }); return open(); }, (a) => a.code === "invalid" && a.detail?.why === "bytes");
  }
  // ---- P2: a forward with no session expiry is refused at the commit (the expiry is required, not only checked)
  await effect("c0a200000035", 2100, "its forward carrying no session expiry", () => sleep(400), 3_600_000, false, { session_expires: undefined });
  // ---- P4: while the overflow stands, a forward sent after it but inside the skew margin is refused (the control above:
  // one sent past the margin commits)
  {
    const d = "c0a200000036", Dz = stub(d), iz = await mk6(d, 2200), cz = "5".repeat(32), hz = "b".repeat(32), Jz = await blob("p4 inside the margin");
    await Dz.pull({ account: CK4, epoch: 1, after: 0, conn: cz, device: dev1 });
    await fill(Dz);
    const fa = await Dz.testFenceAll({});
    const rz = await Dz.reserveCheckpoint({ account: CK4, hold: hz, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 2, ...Jz }, kept: 3 });
    const yz = await Dz.snapshot({ account: CK4, session: "3".repeat(64), session_expires: Date.now() + 3_600_000, sent: (fa ?? 0) + 50, epoch: 1, at_seq: 2, ...Jz, kept: 3, pin_expires: Date.now() + 120_000, cut_patch: iz[1], hold: hz, cgen: rz?.ok?.cgen, conn: cz, device: dev1 });
    const kz = await Dz.testCk();
    ok(typeof fa === "number" && fa > 0 && yz?.error?.code === "forbidden" && kz.kept.length === 0, "BH-0a-2 (P4): a forward sent after the overflow but inside its skew margin (fa + 50 ms, margin 100): forbidden, nothing committed: " + JSON.stringify({ fa: typeof fa, y: yz?.error ?? yz?.ok?.at_seq }));
    const fz = await Dz.settleCheckpoint({ hold: hz });
    await Dz.releaseCheckpoint({ hold: hz, cgen: fz?.ok?.cgen, outcome: fz?.ok?.outcome });
  }
  // ---- N6: a commit carrying a revocation count the document hasn't seen rotates its token key first, refused or not
  {
    const d = "c0a200000037", Dn = stub(d), i6 = await mk6(d, 2300), cn = "2".repeat(32), hn = "c".repeat(32), Jn = await blob("n6");
    const genOf = (t) => (typeof t === "string" ? Number(t.split(".")[0]) : NaN);
    const g0 = (await Dn.pull({ account: CK4, epoch: 1, after: 0, conn: cn, device: dev1, token: null }))?.ok?.token;
    const rn = await Dn.reserveCheckpoint({ account: CK4, hold: hn, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 2, ...Jn }, kept: 3 });
    const yn = await Dn.snapshot({ account: CK4, session: "2".repeat(64), rev: 1_000_000, epoch: 1, at_seq: 2, ...Jn, kept: 3, pin_expires: Date.now() + 120_000, cut_patch: i6[1], hold: hn, cgen: rn?.ok?.cgen, conn: cn, device: dev1 });
    const g1 = (await Dn.pull({ account: CK4, epoch: 1, after: 0, conn: "3".repeat(32), device: dev1, token: null }))?.ok?.token;
    ok(yn?.error?.code === "forbidden" && genOf(g0) >= 1 && genOf(g1) === genOf(g0) + 1, "BH-0a-2 (N6): a commit with a newer revocation count (refused: no session expiry) has rotated the token key: " + JSON.stringify({ y: yn?.error?.code ?? yn?.ok, g0: genOf(g0), g1: genOf(g1) }));
    const fn = await Dn.settleCheckpoint({ hold: hn });
    await Dn.releaseCheckpoint({ hold: hn, cgen: fn?.ok?.cgen, outcome: fn?.ok?.outcome });
  }
  // ---- A5: a reservation the document refuses (its slot taken) settles the hold at once: no intent left, the charge back
  {
    const d = "c0a200000038", ia = await mk6(d, 2400), Da = stub(d), Ha = await blob("a5"), Xa = await blob("a5 the slot's own"), hx = "d".repeat(32);
    await ask(s, { t: "pull", doc: d, epoch: 1, after: 0 });
    const rx = await Da.reserveCheckpoint({ account: CK4, hold: hx, reserve_deadline: Date.now() + 60_000, expires: Date.now() + 120_000, id: { epoch: 1, at_seq: 2, ...Xa }, kept: 3 });
    const held0 = (await acct.testCkPins({ doc: d })).held;
    const ra = await inTime(d, () => ask(s, { t: "snapshot", doc: d, at_seq: 2, ...Ha, cut_patch: ia[1] }));
    const ha = (await holdsOf(d)).map((h) => h.state), heldA = (await acct.testCkPins({ doc: d })).held;
    ok(rx?.ok && ra?.t === "error" && ha.length === 1 && ha[0] !== "intent" && ha[0] !== "pinned" && heldA === held0, "BH-0a-2 (A5): a reservation refused by the document (its slot taken): the hold settled at once, its charge back: " + JSON.stringify({ r: ra?.code, holds: ha, held0, heldA }));
    const fx = await Da.settleCheckpoint({ hold: hx });
    await Da.releaseCheckpoint({ hold: hx, cgen: fx?.ok?.cgen, outcome: fx?.ok?.outcome });
    ok(await gone(d), "BH-0a-2 (A5): (nothing left)");
  }
  // ---- N14: a settlement whose pinned lookup fails isn't taken as "not kept": the hold stays settling, its pin kept,
  // until a lookup answers (then settled, the pin held)
  {
    const d = "c0a200000039", ib = await mk6(d, 2500), Db = stub(d), Hb = await blob("n14");
    await ask(s, { t: "pull", doc: d, epoch: 1, after: 0 });
    await Db.testFailPinned({ n: 1000 });
    const rb = await inTime(d, () => ask(s, { t: "snapshot", doc: d, at_seq: 2, ...Hb, cut_patch: ib[1] }));
    const hb = (await holdsOf(d)).map((h) => h.state), pb = (await acct.testCkPins({ doc: d })).pins.filter((p) => p.sha256 === Hb.sha256);
    await Db.testFailPinned({ n: 0 });
    ok(rb?.t !== "error" && JSON.stringify(hb) === '["settling"]' && pb.length === 1 && (await Db.testCk()).kept.length === 1, "BH-0a-2 (N14): committed, its settlement's pinned lookup failing: the hold stays settling, its pin kept: " + JSON.stringify({ r: rb?.t === "error" ? rb : rb?.t, holds: hb, pins: pb.map((p) => p.state) }));
    const st14 = await acct.testSettleCkNow({ doc: d }), pb2 = (await acct.testCkPins({ doc: d })).pins.filter((p) => p.sha256 === Hb.sha256);
    ok(st14 === "settled" && pb2.length === 1 && pb2[0].state === "held", "BH-0a-2 (N14): …and once a lookup answers: settled, the pin held: " + JSON.stringify({ st14, pins: pb2.map((p) => p.state) }));
    ok(await gone(d), "BH-0a-2 (N14): (nothing left)");
  }
  // ---- P7 and N18, with a session that ends while its checkpoint waits: P7, held in the document after the account
  // forwarded it: refused at the commit once the session's attested expiry has passed, and committed before it, though
  // the forward's own deadline has passed on that clock (so the expiry forwarded is the session's, not the pin's); N18,
  // held at the account's forward: refused there, never forwarded (the document's own gate, held too, never reached).
  // Neither waits on real time: the session lasts 3 h, and its clock is stepped on the object that judges it (#13335)
  {
    const d = "c0a20000003a", i7 = await mk6(d, 2600), D7 = stub(d), H7 = await blob("p7");
    const { so, expMs } = await session3h();
    await so.ask({ t: "pull", doc: d, epoch: 1, after: 0 }, { wait: 30_000 });
    // (the same checkpoint twice, held in the document each time while its session's clock is stepped; both answers and holds)
    const held = async (label, when) => {
      await D7.hold({ name: "snapshot:2" });
      const pend = so.ask({ t: "snapshot", doc: d, at_seq: 2, ...H7, cut_patch: i7[1] }, { wait: 120_000 }).catch(() => null);
      ok(await beforeAnswer(pend, async () => (await D7.testWaiting()).includes("snapshot:2")), `BH-0a-2 (P7): (forwarded, held in the document: ${label})`);
      const h = (await holdsOf(d))[0], t = when(Number(h?.expires));
      const a = await atSessionTime(D7, t, async () => { await D7.open({ name: "snapshot:2" }); return pend; });
      const k = await D7.testCk(), hs = (await holdsOf(d)).map((x) => x.state);
      ok(await gone(d), `BH-0a-2 (P7): (nothing left: ${label})`);
      return { a, t, pin: Number(h?.expires), kept: k.kept.length, marker: !!k.marker, holds: hs };
    };
    const end = await held("past the session's end", () => expMs + 1000);
    ok(end.a?.t === "error" && end.a.code === "forbidden" && end.a.detail?.message === "this session has expired" && end.kept === 0 && !end.marker && JSON.stringify(end.holds) === '["settled"]', "BH-0a-2 (P7): its session expired while the forward was held in the document: refused at the commit, nothing committed: " + JSON.stringify(end));
    const live = await held("before the session's end", (pin) => Math.floor((pin + expMs) / 2));
    ok(live.pin < live.t && live.t < expMs && live.a?.t === "ack" && live.kept === 1, "BH-0a-2 (P7): …and with that clock past the forward's deadline but before the session's end: acknowledged and kept (the forward carried the attested expiry, not its own): " + JSON.stringify(live));
  }
  {
    const d = "c0a20000003b", i18 = await mk6(d, 2700), D18 = stub(d), H18 = await blob("n18");
    const { so, expMs } = await session3h();
    await so.ask({ t: "pull", doc: d, epoch: 1, after: 0 }, { wait: 30_000 });
    await acct.testCkHold({ name: `forward:${d}` });
    await D18.hold({ name: "snapshot:2" });
    const pend = so.ask({ t: "snapshot", doc: d, at_seq: 2, ...H18, cut_patch: i18[1] }, { wait: 120_000 }).catch(() => null);
    ok(await beforeAnswer(pend, () => acct.testCkWaiting({ name: `forward:${d}` })) && (await holdsOf(d))[0]?.state === "pinned", "BH-0a-2 (N18): (held at the account's forward)");
    // (the account settles the hold before it answers, so the hold is looked at once, after its answer; or once the
    // document's gate is reached, which a refusal at the account never does)
    let reached = false;
    const a18 = await atSessionTime(acct, expMs + 1000, async () => {
      await acct.testCkOpen({ name: `forward:${d}` });
      reached = await beforeAnswer(pend, async () => (await D18.testWaiting()).includes("snapshot:2"));
      return reached ? null : pend;
    });
    const h18 = (await holdsOf(d)).map((h) => h.state);
    await D18.open({ name: "snapshot:2" });
    await pend;
    const k18 = await D18.testCk();
    // (the account's own refusal, not any answer)
    ok(!reached && a18?.t === "error" && a18.code === "forbidden" && a18.detail?.message === "this session was ended" && JSON.stringify(h18) === '["settled"]' && k18.kept.length === 0, "BH-0a-2 (N18): its session expired while held at the account's forward: refused there, its hold settled while the document's gate was still held (never forwarded), nothing committed: " + JSON.stringify({ reached, answer: a18, holds: h18, kept: k18.kept.length }));
    ok(await gone(d), "BH-0a-2 (N18): (nothing left)");
  }
  // ---- D18: a commit's reclaim takes a retired epoch's checkpoints before the current epoch's (r9 §6.4 step 2): one
  // checkpoint in epoch 1, a clear (its retirement held), then two in epoch 2 with K = 2: the epoch-1 one goes to debt
  {
    const d = "c0a20000003c", Dr = stub(d), ir = await mk6(d, 2800), cr = "1".repeat(32);
    const commit = async (epoch, at_seq, cut, J, hold) => {
      const t = Date.now();
      const r = await Dr.reserveCheckpoint({ account: CK4, hold, reserve_deadline: t + 60_000, expires: t + 120_000, id: { epoch, at_seq, ...J }, kept: 2 });
      const y = await Dr.snapshot({ account: CK4, session: "1".repeat(64), session_expires: t + 3_600_000, sent: t, epoch, at_seq, ...J, kept: 2, pin_expires: t + 120_000, cut_patch: cut, hold, cgen: r?.ok?.cgen, conn: cr, device: dev1 });
      const f = await Dr.settleCheckpoint({ hold });
      await Dr.releaseCheckpoint({ hold, cgen: f?.ok?.cgen, outcome: f?.ok?.outcome });
      return y?.ok?.at_seq ?? y?.error;
    };
    await Dr.pull({ account: CK4, epoch: 1, after: 0, conn: cr, device: dev1 });
    const c1 = await commit(1, 6, ir[5], await blob("d18 epoch 1"), "a".repeat(31) + "1");
    await Dr.testHoldAlarm({ on: true });
    const root = pid(2807, "clientW000");
    const cl = await ask(s, { t: "clear", doc: d, expect_head: { epoch: 1, seq: 6 }, root: { patches: [{ cseq: 7, id: root, parents: [], size: 4 }], body: Buffer.from("root").toString("base64") } });
    let prev = root, seq = cl?.batch?.head?.seq;
    const c2 = [];
    for (let i = 8; i <= 9; i++) {
      const id = pid(2800 + i, "clientW000");
      const b = await ask(s, batch(d, 2, [[i, id, [prev], "w"]]));
      prev = id;
      seq = b?.batch?.head?.seq ?? b?.head?.seq ?? (seq + 1);
      await Dr.pull({ account: CK4, epoch: 2, after: 0, conn: cr, device: dev1 });
      c2.push(await commit(2, seq, id, await blob("d18 epoch 2 " + i), "a".repeat(31) + i));
    }
    const kr = await Dr.testCk();
    await Dr.testHoldAlarm({ on: false });
    const kept = kr.kept.map((r) => `${r.epoch}:${r.at_seq}`), debt = kr.debt.map((r) => `${r.epoch}:${r.at_seq}`);
    ok(c1 === 6 && cl?.t === "ack" && c2.every((x) => typeof x === "number") && !kept.includes("1:6") && kept.filter((k) => k.startsWith("2:")).length === 2 && debt.includes("1:6"), "BH-0a-2 (D18): with K = 2, a retired epoch's checkpoint and two of the current epoch: the retired one reclaimed first, both current ones kept: " + JSON.stringify({ c1, c2, clear: cl?.t, kept, debt }));
  }

  // ---- CK-1, its own pin only: a checkpoint held at its forward (pinned); the old request takes the same pin (the
  // same ref and blob: a newer generation) and is refused (the slot is taken), still in flight for the held one; the
  // held one's settlement finds its candidate not kept, and drops nothing another attempt took since
  const d7 = "c0a200000029", i7 = await mk6(d7, 900);
  await ask(s, { t: "pull", doc: d7, epoch: 1, after: 0 });
  const Q = await blob("ck1 another attempt");
  await acct.testCkHold({ name: `forward:${d7}` });
  const pend7 = s.ask({ t: "snapshot", doc: d7, at_seq: 2, ...Q, cut_patch: i7[1] }).catch(() => null);
  ok(await until(async () => (await holdsOf(d7)).some((h) => h.state === "pinned")), "BH-0a-2 CK-1: (held at the forward, pinned)");
  x = await ask(s, { t: "snapshot", doc: d7, at_seq: 2, ...Q });
  const q1 = (await acct.testCkPins({ doc: d7 })).pins.filter((p) => p.sha256 === Q.sha256);
  ok(x?.code === "busy" && x.detail?.why === "checkpoint_staging" && q1.length === 1 && q1[0].state === "pending", "BH-0a-2 CK-1: (the old request, the same pin, refused: staging; the pin pending): " + JSON.stringify({ x: x?.detail ?? x?.t, q1 }));
  ok((await acct.testSettleCkNow({ doc: d7 })) === "settled", "BH-0a-2 CK-1: (the held one settled: releasing)");
  const q2 = (await acct.testCkPins({ doc: d7 })).pins.filter((p) => p.sha256 === Q.sha256);
  ok(q2.length === 1 && q2[0].state === "pending", "BH-0a-2 CK-1: a settlement drops only its own pin's generation: the one the old request took since stays, pending: " + JSON.stringify(q2));
  await acct.testCkOpen({ name: `forward:${d7}` });
  await pend7;
  ok(await gone(d7), "BH-0a-2 CK-1: (its row reconciled away)");

  // ---- r9 §5.3: a revoked owner session's tokens are dead: the same device's other live connection can use one before
  // the revocation (the control), not after
  const d6 = "c0a200000028", i6 = await mk6(d6, 800);
  const st3 = await signIn(CK4);
  const s3 = await socket(st3);
  await hello(s3, dev1);
  const tA = (await ask(s3, { t: "pull", doc: d6, epoch: 1, after: 0, token: null })).token;
  const tB = (await ask(s3, { t: "pull", doc: d6, epoch: 1, after: 0, token: null })).token;
  const K1 = await blob("token control"), K2 = await blob("token revoked");
  await ask(s, { t: "pull", doc: d6, epoch: 1, after: 6, token: tA });
  x = await inTime(d6, () => ask(s, { t: "snapshot", doc: d6, at_seq: 5, ...K1, cut_patch: i6[4] }));
  ok(x?.t === "ack", "BH-0a-2 §5.3: (the control) another session's token, the same device, before any revocation: eligible: " + JSON.stringify(x?.code ? x : x?.t));
  ok(await gone(d6), "BH-0a-2 §5.3: (the control's row reconciled away)");
  await fetchAt(SITE, "/auth/logout", { method: "POST", headers: { cookie: st3, origin: SITE } });
  const pB = await ask(s, { t: "pull", doc: d6, epoch: 1, after: 6, token: tB });
  // (the pull itself carries the account's revocation count: the document rotates its key there, so the token it
  // answers is of a newer generation, before any commit)
  const genOf = (tok) => Number(/^(\d+)\./.exec(tok ?? "")?.[1]);
  ok(pB?.t === "batches" && genOf(pB.token) > genOf(tB), "BH-0a-2 §5.3: the first pull after the revocation rotates the key: its token's generation is newer: " + JSON.stringify({ was: genOf(tB), now: genOf(pB?.token) }));
  x = await inTime(d6, () => ask(s, { t: "snapshot", doc: d6, at_seq: 6, ...K2, cut_patch: i6[5] }));
  ok(x?.code === "invalid" && x.detail?.why === "not_materialized", "BH-0a-2 §5.3: after that session is revoked, its token gives no coverage (nor does what was served before): not_materialized: " + JSON.stringify(x?.detail ?? x?.t));
  s.ws.close();
}

// ---- the marks on a long log: a device proves its place, also where the log went back (marks.ts)
{
  const s0 = await signIn(A), acct = acctNs.get(acctNs.idFromName("acct:" + hashOf(A)));
  const COVERED = ["device", "dseq", "t", "by", "op", "path", "to", "kind", "ref", "fid", "sha256", "size", "base", "parent", "head", "adds", "releases", "chain_gen", "signer", "sig"];
  const say = async (device, extra, after = 0) => {
    const x = await socket(s0);
    x.send({ t: "hello", v: 3, device, name: "test", index_after: after, ...extra });
    const w = await x.next((m) => m.t === "welcome" || m.t === "error");
    return { x, w, ix: w.t === "welcome" ? await x.next((m) => m.t === "index") : null };
  };
  /** The whole log and its digest at every seq, computed here without marks.ts's code */
  const read = async () => {
    const { x, ix } = await say("device-reader-1", {});
    const ops = [...ix.ops], at = new Map();
    for (let more = ix.more; more; ) {
      const p = await x.ask({ t: "pull_index", after: ops.at(-1).seq });
      ops.push(...p.ops);
      more = p.more;
    }
    x.ws.close();
    let d = "";
    for (const o of ops) at.set(o.seq, (d = createHash("sha256").update("sagebrush sync mark 1\n" + d + "\n" + JSON.stringify([o.seq, ...COVERED.map((k) => o[k] ?? null)])).digest("hex")));
    return { ops, at, head: ops.at(-1)?.seq ?? 0 };
  };
  const marksAt = (at, seqs) => seqs.map((seq) => ({ seq, digest: at.get(seq) }));
  const asked = async (marks, after) => {
    const { x, w } = await say("device-reader-1", { marks }, after);
    x.ws.close();
    return w;
  };
  const real = (await read()).head;
  await acct.testLog({ to: real + 200 });
  let { at, head } = await read();
  const some = [head, head - 1, head - 63, head - 64, head - 65, real, 65, 64, 63, 1].filter((x, i, l) => l.indexOf(x) === i && x > 0).sort((a, b) => b - a);
  let bad = "";
  for (const q of some) {
    const w = await asked(marksAt(at, some.filter((x) => x <= q)), q);
    if (w.common !== q || w.place !== at.get(q)) bad += ` ${q}`;
  }
  ok(bad === "", `the digest at any place of a log of ${head} changes is the one a device computes from the pages:${bad}`);
  // a log longer than one hello reads, as one from before the digests is
  await acct.testLog({ to: head + 16_384 + 200 });
  ({ at, head } = await read());
  const first = await asked(marksAt(at, [head]), head), second = await asked(marksAt(at, [head]), head);
  ok(first.t === "welcome" && !("common" in first) && !("place" in first) && second.common === head && second.place === at.get(head), "a log not read yet: no common and no place, then both on a later hello: " + JSON.stringify([first.common, second.common, head]));
  // back to an older copy, then another change, and a change sent again: the same entry at the same seq
  const send1 = async (device, path, t) => {
    const { x, w } = await say(device, {}, head);
    const r = await x.ask({ t: "ops", ops: [{ dseq: w.next_dseq, t, by: "person", op: "mkdir", path, kind: "folder" }] });
    x.ws.close();
    return r.ops?.[0].seq;
  };
  const base = head;
  await send1("device-marks-01", "/marks old", 1790000000001);
  await send1("device-marks-02", "/marks again", 1790000000002);
  const was = await read(), marks = marksAt(was.at, [base + 2, base + 1, base]);
  ok((await asked(marks, base + 2)).common === base + 2, "two changes more: in step");
  await acct.testLog({ seq: base });
  ok((await asked(marks, base)).common === base, "the server went back: the newest mark it still has");
  await send1("device-marks-03", "/marks new", 1790000000003);
  await send1("device-marks-02", "/marks again", 1790000000002);
  await send1("device-marks-03", "/marks more", 1790000000004);
  const now = await read(), w = await asked(marks, base + 2);
  ok(JSON.stringify(now.ops.find((o) => o.seq === base + 2)) === JSON.stringify(was.ops.at(-1)) && w.common === base && w.place === now.at.get(base + 2) && w.place !== was.at.get(base + 2), "a change sent again that got its old seq doesn't hide another one before it: common is the last entry both logs have: " + JSON.stringify([w.common, base]));
}

// G-3a: the minimums (plan r4): sync JSON 2xx and 4xx
sniffReport([
  ["sync", (s) => s >= 200 && s < 300, "2xx"],
  ["sync", (s) => s >= 400 && s < 500, "4xx"],
]);

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
