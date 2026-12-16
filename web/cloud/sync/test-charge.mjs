// ci: web-sync.12 order=100 runner=bun
// The documents' charge (web/cloud/sync/charge.ts, plan-sync-slice2-r9 §5.7).
// Pure; synthetic data only.  Run with bun: `bun web/cloud/sync/test-charge.mjs`.

import { CHARGE, DOC_CAPS, DOC_CEILING, MIGRATE_SCHEMA_CHARGE, PAGE, clientsCharge, DOC_FENCE_ROWS, SNAPSHOTS_KEPT, CLAIMS_UNUSED, CLAIM_BOUNDS, claimsUnused, docCaps, docCeiling, snapshotsKept, FLOOR, FLOOR_PAGES, FLOOR_LEGACY, FLOOR_LEGACY_PAGES, HEADROOM, LEGACY_ROW, batchCharge, batchRowCharge, envsCharge, fenceReserve, fenceRows, fieldsBytes, fixedCharge, pageShare, rangeCharge } from "./charge.ts";

let failures = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else {
    failures++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}
function code(f) {
  try {
    f();
    return null;
  } catch (e) {
    return e?.code ?? String(e);
  }
}
const len = (s) => new TextEncoder().encode(s).length;
const pid = (t, client) => t.toString(36).padStart(11, "0") + "_" + client;
const env = (cseq, id, parents = [], size = 0) => ({ cseq, id, parents, size });
// (a socket batch's text fields: author "person", writer "session:<device>", the device)
const WR = "session:device-one-0001";
const F = fieldsBytes({ author: "person", writer: WR, device: "device-one-0001" });

check("CHARGE: r9 §5.7's values", CHARGE.batch === 192 && CHARGE.chain === 32 && CHARGE.envelope === 64 && CHARGE.range === 160 && CHARGE.id === 16 && CHARGE.clients === 128 && CHARGE.releases === 160 && CHARGE.fenced === 96 && CHARGE.session_fences === 96 && CHARGE.meta === 4096);
check("DOC_CAPS: course 24/32 MiB, own 128 MiB/1 GiB", DOC_CAPS.course.do_bytes === 24 << 20 && DOC_CAPS.course.total === 32 << 20 && DOC_CAPS.own.do_bytes === 128 << 20 && DOC_CAPS.own.total === 1 << 30);

// envelopes as stored, each at least 64 B
{
  const small = [env(1, pid(1, "c"))];
  const s = JSON.stringify(small);
  const e0 = JSON.stringify(small[0]);
  check("envsCharge: a short envelope is counted 64 B (plus the list's brackets)", len(e0) < 64 && envsCharge(s) === len(s) + (64 - len(e0)), `${envsCharge(s)} vs ${len(s)}`);
  const big = [env(1, pid(1, "c"), [pid(0, "a"), pid(0, "b"), pid(0, "d")], 9)];
  const b = JSON.stringify(big);
  check("envsCharge: a long envelope is counted as stored", len(JSON.stringify(big[0])) > 64 && envsCharge(b) === len(b));
  const many = Array.from({ length: 10 }, (_, i) => env(i + 1, pid(i + 1, "c")));
  const m = JSON.stringify(many);
  check("envsCharge: ten short envelopes: at least 640 B", envsCharge(m) >= 640 && envsCharge(m) === len(m) + many.reduce((n, e) => n + Math.max(0, 64 - len(JSON.stringify(e))), 0));
  const u = [{ ...env(1, pid(1, "c")), note: "é😀" }];
  check("envsCharge: UTF-8 bytes, not characters", envsCharge(JSON.stringify(u)) === Math.max(len(JSON.stringify(u)), len(JSON.stringify(u)) + 64 - len(JSON.stringify(u[0]))));
}

// a batch row: 192 + envelopes + body + 32, or its pages / 0.94 if more (errata, addendum 1)
{
  const s = JSON.stringify([env(1, pid(1, "c"), [], 5)]);
  check("fieldsBytes: author + writer + device (+ admission), UTF-8", F === 6 + 23 + 15 && fieldsBytes({ author: "é", writer: "", device: "", admission: "ab" }) === 4);
  check("batchRowCharge: a small row: 192 + envelopes + body + 32", batchRowCharge(s, 5, F) === 192 + envsCharge(s) + 5 + 32);
  check("batchRowCharge: an empty body still costs the row", batchRowCharge(s, 0, F) === 192 + envsCharge(s) + 32);
  // (2,000 B: the record (≥ 2,045 B) takes a page alone; 4,096 / 0.94)
  const s2 = JSON.stringify([env(1, pid(1, "c"), [], 2000)]);
  check("batchRowCharge: a 2,000 B body is a whole page / 0.94: 4,358", batchRowCharge(s2, 2000, F) === Math.ceil(4096 / 0.94) && Math.ceil(4096 / 0.94) === 4358, String(batchRowCharge(s2, 2000, F)));
  // (1 MiB: 257 overflow pages and its leaf share, / 0.94: within 7% of the body)
  const s3 = JSON.stringify([env(1, pid(1, "c"), [], 1 << 20)]);
  const big = batchRowCharge(s3, 1 << 20, F);
  check("batchRowCharge: a 1 MiB body: its pages / 0.94, under 1.07 × the body", big > (1 << 20) / 0.94 && big < 1.07 * (1 << 20), String(big));
  // (its blobs column: each blob once more, beside the envelopes)
  const sha = (k) => k.toString(16).padStart(64, "0");
  const sb = JSON.stringify([env(1, pid(1, "c"), [], 1500)].map((e) => ({ ...e, blobs: [sha(1), sha(2)] })));
  check("batchRowCharge: the blobs column counts in the record", batchRowCharge(sb, 1500, F) >= Math.ceil(pageShare(Buffer.byteLength(sb) + 1500 + 133 + F + 88) / 0.94));
  check("batchRowCharge: non-decreasing in the body (a resend's subset never costs more)", (() => { let prev = 0; for (let b = 0; b <= 40_000; b += 7) { const c = batchRowCharge(s, b, F); if (c < prev) return false; prev = c; } return true; })());
  check("batchRowCharge refuses a negative or fractional fields length", code(() => batchRowCharge(s, 0, -1)) === "invalid" && code(() => batchRowCharge(s, 0, 0.5)) === "invalid");
}

// a record's pages (SQLite's file format §1.6): its leaf share, as many to a page as fit, and overflow pages
check("pageShare: a 100 B record: 36 to a page", pageShare(100) === 4096 / 36);
check("pageShare: 4,061 B is the most a leaf keeps: a page", pageShare(4061) === 4096 && pageShare(2100) === 4096);
check("pageShare: 4,062 B: 489 B in its leaf (8 to a page), the rest in an overflow page", pageShare(4062) === 4096 + 512);
check("pageShare: 8,153 B: 4,061 in the leaf after one overflow page", pageShare(8153) === 2 * 4096);
check("pageShare: non-decreasing", (() => { let prev = 0; for (let r = 0; r <= 300_000; r++) { const p = pageShare(r); if (p < prev) return false; prev = p; } return true; })());
check("HEADROOM: 0.94", HEADROOM === 0.94);

// ranges: 160 + ids, each at least 16 B
check("rangeCharge: short ids count 16 B", rangeCharge(["a", "bb"]) === 160 + 32);
// (a ranges row with one id: its record and two index entries' page shares, / 0.94, are over r9's figure; schema v3
// keys the record and both index entries by epoch, and every integer is taken at its widest, 8 B, for the admitted
// safe-integer domain (LIMIT-36-2): so within 1.5 ×, was 1.25 × at v2's 4-byte bound)
check("rangeCharge: a long id counts its bytes, or the row's pages if more (within 1.5 × r9's, schema v3)", rangeCharge([pid(1, "client2aXX")]) >= 160 + len(pid(1, "client2aXX")) && rangeCharge([pid(1, "client2aXX")]) <= 1.5 * (160 + len(pid(1, "client2aXX"))), String(rangeCharge([pid(1, "client2aXX")])));
check("rangeCharge: no ids is the row alone", rangeCharge([]) === 160);
{
  const ids = Array.from({ length: 200 }, (_, i) => pid(i + 1, "client2aXX"));
  const r9 = 160 + ids.reduce((n, id) => n + len(id), 0);
  check("rangeCharge: 200 ids (a 4.6 KiB record, an overflow page): its pages / 0.94, more than r9's figure", rangeCharge(ids) > r9 && rangeCharge(ids) >= Math.ceil(pageShare(len(JSON.stringify(ids))) / 0.94), `${rangeCharge(ids)} vs ${r9}`);
}

// the account's hold: the row, plus a ranges row and a clients row for each client in it
{
  const es = [env(1, pid(1, "cA")), env(2, pid(2, "cA"), [pid(1, "cA")]), env(1, pid(3, "cB"), [pid(2, "cA")])];
  const s = JSON.stringify(es);
  const want = batchRowCharge(s, 12, F) + rangeCharge([pid(1, "cA"), pid(2, "cA")]) + rangeCharge([pid(3, "cB")]) + clientsCharge("cA", WR, pid(2, "cA"), true) + clientsCharge("cB", WR, pid(3, "cB"), true);
  check("batchCharge: the row, a ranges row per client, a clients row per client", batchCharge(s, 12, F, WR) === want, `${batchCharge(s, 12, F, WR)} vs ${want}`);
  // a resend stores a subset: never more than the hold
  const sub = JSON.stringify([es[2]]);
  const stored = batchRowCharge(sub, 4, F) + rangeCharge([pid(3, "cB")]);
  check("batchCharge: never less than what a resend stores (its subset, an existing client)", batchCharge(s, 12, F, WR) >= stored);
  const esBig = [env(1, pid(1, "cA"), [], 3000), env(2, pid(2, "cA"), [pid(1, "cA")], 3000)];
  const subBig = JSON.stringify([esBig[1]]);
  check("batchCharge: …nor when its pages decide (a 6,000 B batch, a 3,000 B subset)", batchCharge(JSON.stringify(esBig), 6000, F, WR) >= batchRowCharge(subBig, 3000, F) + rangeCharge([pid(2, "cA")]));
}

// clients rows (schema v3, 2b-2): 128 B, or the record's page share / 0.94 if more; the longest the protocol allows
{
  const longClient = "c".repeat(64), longWriter = "session:" + "d".repeat(64), longId = pid(1, longClient);
  check("clientsCharge: a short row is r9's 128 B", clientsCharge("cA", WR, pid(2, "cA")) === 128);
  const worst = clientsCharge(longClient, longWriter, longId);
  // (its record: a header of 1 + 4 integer serial types + 3 text ones of 2 B each (each text over 57 B), 4 integers at 8 B, and the texts)
  check("clientsCharge: the longest row (a 64-character client, a 76-character id, a 72-character writer) is over 128 B: its page share / 0.94", longId.length === 76 && worst > 128 && worst >= Math.ceil(pageShare(1 + 4 + 6 + 32 + 64 + 72 + 76) / 0.94), String(worst));
  check("clientsCharge: a legacy (rowid) row adds its key's hidden index entry", clientsCharge(longClient, longWriter, longId, true) > worst && clientsCharge("cA", WR, pid(2, "cA"), true) >= 128);
  check("clientsCharge: non-decreasing in each string", clientsCharge("c".repeat(10), WR, pid(1, "c".repeat(10))) <= clientsCharge("c".repeat(40), WR, pid(1, "c".repeat(40))) && clientsCharge(longClient, WR, longId) <= worst);
  // (the account's hold: a batch of new long clients is held at least what the document then charges, legacy or not)
  const es = Array.from({ length: 3 }, (_, i) => env(1, pid(i + 1, (`L${i}_`).padEnd(64, "y"))));
  const j = JSON.stringify(es);
  const stored = batchRowCharge(j, 0, F) + es.reduce((n, e) => n + rangeCharge([e.id]) + clientsCharge(e.id.slice(12), longWriter, e.id, true), 0);
  check("batchCharge: holds the longest clients rows a legacy document charges", batchCharge(j, 0, F, longWriter) >= stored);
}

// the page cliff (LIMIT-36-2): 98 17-byte ids with a 5-byte client make a ranges record of about 2,040 B with every
// integer at 8 B: one to a page, so the row is charged at least a whole page / 0.94, beside its index entries
{
  const ids = Array.from({ length: 98 }, (_, i) => pid(i + 1, "fixq0"));
  const r = rangeCharge(ids);
  const json = len(JSON.stringify(ids));
  const record = 1 + 4 + 3 + 2 + 32 + 5 + 17 + 17 + json; // (header: size, 4 integers, 3 short texts, the ids' JSON's 2-byte serial type)
  check("rangeCharge: at the page cliff, 98 17-byte ids take a whole page (a record over 2,032 B, 4,096 / 0.94 at least)", ids[0].length === 17 && json === 1961 && record > 2032 && pageShare(record) === PAGE && r >= Math.ceil(PAGE / 0.94), JSON.stringify({ r, record }));
  check("rangeCharge: …and the 4-byte seq bound before LIMIT-36-2 would have charged half a page", pageShare(5 + 17 + 17 + json + 32) === PAGE / 2);
}
// the v3 migration's shadow schema (LIMIT-36-1): its first pages, 5 at most, / 0.94
check("MIGRATE_SCHEMA_CHARGE: 5 pages / 0.94", MIGRATE_SCHEMA_CHARGE === Math.ceil((5 * 4096) / 0.94) && MIGRATE_SCHEMA_CHARGE === 21_788);

// fail closed: malformed envelopes are refused, never charged
for (const [what, s] of [
  ["not JSON", "[{"],
  ["not a list", "{}"],
  ["an empty list", "[]"],
  ["an envelope without an id", '[{"cseq":1}]'],
  ["an id that isn't a string", '[{"id":1}]'],
  ["a null envelope", "[null]"],
  ["a list as an envelope", "[[1]]"],
]) {
  check(`batchCharge refuses ${what} (invalid)`, code(() => batchCharge(s, 0, F, WR)) === "invalid");
  check(`envsCharge refuses ${what} (invalid)`, code(() => envsCharge(s)) === "invalid");
}
check("batchRowCharge refuses a negative or fractional body length", code(() => batchRowCharge(JSON.stringify([env(1, pid(1, "c"))]), -1, F)) === "invalid" && code(() => batchRowCharge(JSON.stringify([env(1, pid(1, "c"))]), 1.5, F)) === "invalid");

// the bound: a batch's hold stays bounded by its message (each envelope's overhead is bounded)
{
  const es = Array.from({ length: 1000 }, (_, i) => env(i + 1, pid(i + 1, "c" + (i % 50))));
  const s = JSON.stringify(es);
  const h = batchCharge(s, 1 << 20, F, WR);
  check("batchCharge: 1,000 envelopes over 50 clients and a 1 MiB body stay within body + 600 KiB", h > (1 << 20) && h < (1 << 20) + 600 * 1024, String(h));
}

// the fence reserve (LIMIT-PR13-1): configurable rows, clamped; the document's fixed charge
check("fenceRows: the default is 32", fenceRows(undefined) === 32 && DOC_FENCE_ROWS.default === 32);
check("fenceRows: a configured value is kept within [8, 1024]", fenceRows(64) === 64 && fenceRows(1) === 8 && fenceRows(10_000) === 1024 && fenceRows(8) === 8);
check("fenceRows: a non-integer falls back to the default", fenceRows(2.5) === 32 && fenceRows(NaN) === 32);
check("fenceReserve: 192 B a row (a fenced and a session_fences row each)", fenceReserve(32) === 6144 && fenceReserve(8) === 1536);
check("fixedCharge: 14 pages / HEADROOM + the reserve", FLOOR_PAGES === 14 && FLOOR === Math.ceil((14 * 4096) / 0.94) && FLOOR === 61_005 && fixedCharge(32) === 61_005 + 6144 && fixedCharge(8) === 61_005 + 1536);
// (the floor's cover for every fence-row count an admin may set, both schemas, by DEV's pages: 14 (13 empty and the
// alarm's _cf_METADATA page), and 20 for the rowid schema (19 empty and that page; 20 after a clear, by DEV_EXTRA).  At 13 pages exactly, fewer than 15 rows broke 0.95:
// the DEV probe of 781b074b, f5)
{
  const bad = [];
  for (let r = DOC_FENCE_ROWS.min; r <= DOC_FENCE_ROWS.max; r++) {
    if (!(14 * PAGE <= HEADROOM * fixedCharge(r))) bad.push(["new", r]);
    if (!(20 * PAGE <= HEADROOM * fixedCharge(r, true))) bad.push(["legacy", r]);
  }
  check("fixedCharge covers DEV's empty document at every allowed fence-row count (≤ 0.94, both schemas)", bad.length === 0, JSON.stringify(bad.slice(0, 5)));
  check("…and the old floor would not have: 13 pages + 8 rows is 0.972", 13 * PAGE / (13 * PAGE + fenceReserve(8)) > 0.95);
}
check("fixedCharge, legacy (rowid) schema: 20 pages / HEADROOM + 272 B a fence pair", FLOOR_LEGACY_PAGES === 20 && FLOOR_LEGACY === Math.ceil((20 * 4096) / 0.94) && FLOOR_LEGACY === 87_149 && LEGACY_ROW === 272 && fenceReserve(8, true) === 2176 && fixedCharge(8, true) === 87_149 + 2176 && fixedCharge(32, true) === 87_149 + 8704);

// claims (2b-3, r9 §5.8, 2b r4 §2.6 and §5): the unused-claims cap, admin-set within [8, 64], 16 by default; the fixed bounds
check("claimsUnused: a configured value is kept within [8, 64]", CLAIMS_UNUSED.default === 16 && claimsUnused(9) === 9 && claimsUnused(1000) === 64 && claimsUnused(1) === 8 && claimsUnused(undefined) === 16 && claimsUnused(2.5) === 16);
check("docCaps carries claims_unused, clamped", docCaps({ claims_unused: 1000 }).claims_unused === 64 && docCaps(undefined).claims_unused === 16);
check("the claim bounds: 8 a minute, 4,096 clients an epoch, 1 fence a second", CLAIM_BOUNDS.perMinute === 8 && CLAIM_BOUNDS.epochClients === 4096 && CLAIM_BOUNDS.fencesPerSecond === 1);
check("a claimed, unused row is charged as its first batch leaves it (a patch id: 11 characters, '_', the client)", clientsCharge("clientK001", "session:d", "") === clientsCharge("clientK001", "session:d", "00000000001_clientK001") && clientsCharge("c".repeat(64), "session:" + "d".repeat(64), "", true) === clientsCharge("c".repeat(64), "session:" + "d".repeat(64), "0".repeat(11) + "_" + "c".repeat(64), true));

// the documents ceiling C(L) (2b r4 §5.2): max(L / 10, 50 MB), William's decision (Oct 25: "Keep the quota + 50 MB ceiling")
const MB50 = 50_000_000;
check("DOC_CEILING: the floor is 50 MB", DOC_CEILING.floor === MB50);
check("docCeiling: max(L / 10, 50 MB)", docCeiling(0) === MB50 && docCeiling(16 << 20) === MB50 && docCeiling(256_000_000) === MB50 && docCeiling(500_000_000) === MB50 && docCeiling(500_000_010) === 50_000_001 && docCeiling(1 << 30) === Math.floor((1 << 30) / 10));
check("docCeiling: a smaller floor (tests' 256)", docCeiling(100_000, 256) === 10_000 && docCeiling(100, 256) === 256 && docCeiling(2560, 256) === 256 && docCeiling(2570, 256) === 257);
check("docCeiling: a safe integer, never below its floor or L / 10", [0, 1, 255, 4096, 16 << 20, MB50, 1 << 30, 2 ** 40].every((L) => { const c = docCeiling(L); return Number.isSafeInteger(c) && c >= MB50 && c >= Math.floor(L / 10); }));

// snapshots kept, K (2b r4 §5, D-M2): a per-tier limit clamped to [2, 8], default 3 (a DEV default)
check("snapshotsKept: the default is 3, the range [2, 8]", SNAPSHOTS_KEPT.default === 3 && SNAPSHOTS_KEPT.min === 2 && SNAPSHOTS_KEPT.max === 8 && snapshotsKept(undefined) === 3);
check("snapshotsKept: a configured value is kept within [2, 8]", snapshotsKept(2) === 2 && snapshotsKept(8) === 8 && snapshotsKept(5) === 5 && snapshotsKept(0) === 2 && snapshotsKept(1) === 2 && snapshotsKept(9) === 8 && snapshotsKept(1e9) === 8);
check("snapshotsKept: a non-integer falls back to the default", snapshotsKept(2.5) === 3 && snapshotsKept(NaN) === 3 && snapshotsKept(Infinity) === 3);

// the effective caps (2b r4 §5): resolved from the limits' sync part, each clamped
check("docCaps: no sync part is every default", JSON.stringify(docCaps(undefined)) === JSON.stringify({ fence_rows: 32, snapshots_kept: 3, claims_unused: 16 }));
check("docCaps: configured values, clamped", JSON.stringify(docCaps({ doc_fence_rows: 4, snapshots_kept: 20 })) === JSON.stringify({ fence_rows: 8, snapshots_kept: 8, claims_unused: 16 }) && JSON.stringify(docCaps({ doc_fence_rows: 64, snapshots_kept: 2, claims_unused: 9 })) === JSON.stringify({ fence_rows: 64, snapshots_kept: 2, claims_unused: 9 }));

console.log(`test-charge: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
