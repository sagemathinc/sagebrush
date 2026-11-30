// One charge for everything a SyncDoc stores (plan-sync-slice2-r9 §5.7,
// LIMIT-SS2-2, and its errata's addendum 1).  Each row is charged its encoded
// bytes plus a fixed overhead for its keys and indexes, or the pages it takes
// if more; the document keeps the sum (`do_bytes`) in meta,
// changed in the transaction that changes the rows.  Pure: the account
// object holds a batch's whole charge from this same function before it
// forwards the batch, so the two can't drift.

import { SyncError, clientOf } from "../../sync-protocol/protocol.ts";

/** r9 §5.7's charges, in bytes. */
export const CHARGE = {
  /** a `batches` row, beside its envelopes, body and chain */
  batch: 192,
  /** the chain, in each batch row */
  chain: 32,
  /** an envelope, inside its batch: at least this, whatever its payload's size (so empty payloads still cost) */
  envelope: 64,
  /** a `ranges` row, beside its ids */
  range: 160,
  /** each id in a `ranges` row: at least this */
  id: 16,
  clients: 128,
  releases: 160,
  /** a `snapshots` row (2b r4 §3.3) */
  snapshots: 192,
  fenced: 96,
  session_fences: 96,
  /** `meta`: fixed (r9 §5.7; the document's fixed charge, below, now covers it) */
  meta: 4096,
} as const;

/**
 * Charges that cover the physical bytes (r9 §5.7 errata, addendum 1): SQLite
 * stores the document in 4,096 B pages; every table and index takes at least
 * one, and rows appended in key order fill a page with as many whole records
 * as fit, so a record's real cost is its share of a page, and a record too
 * large for one spills into overflow pages (SQLite's file format, §1.6).  So:
 * - the fixed charge is the empty schema's floor plus the fence reserve;
 * - a batch or ranges row is charged r9's figure, or its pages' share / HEADROOM
 *   if that is more;
 * so that the physical size stays ≤ 0.95 × the charge (the fixture in
 * test-sync.mjs measures the Durable Object's databaseSize against it).
 */
export const PAGE = 4096;
/** A row's page share is charged / HEADROOM: what interior pages and a part-filled last page take. */
export const HEADROOM = 0.94;
/**
 * The pages of an empty document made with the WITHOUT ROWID schema, as real Durable Objects keep it: 14.  13 measured
 * on DEV (meta, the tables' and indexes' first pages, up to 32 fence pairs; Miniflare's is 12; the DEV probes of
 * 79baa257 and 781b074b), and 1 for the runtime's _cf_METADATA, which the first setAlarm makes and nothing removes:
 * every clear, migration and recount arms the alarm, and the probes' objects never had (#38's CI, a9786dcf).
 */
export const FLOOR_PAGES = 14;
/**
 * Its fixed floor: those pages / HEADROOM, as every row's page share is charged.  Not 13 pages: charged exactly, only
 * the fence reserve kept it under 0.95, and fewer than 15 fence rows (min 8) didn't (the DEV probe of 781b074b, f5).
 */
export const FLOOR = Math.ceil((FLOOR_PAGES * PAGE) / HEADROOM);
/**
 * The pages of a small document with the schema before WITHOUT ROWID (rowid tables keyed by text): 20.  An empty one is
 * 19 on DEV (18 in Miniflare), so 20 with the alarm's _cf_METADATA page; after a clear (which arms the alarm, so with
 * that page) it is 19 in Miniflare, so 20 on DEV by size-fixture.mts's DEV_EXTRA.
 */
export const FLOOR_LEGACY_PAGES = 20;
/** Its fixed floor, / HEADROOM like FLOOR: charged at exactly 20 pages, it reached 0.966 by DEV_EXTRA after a clear. */
export const FLOOR_LEGACY = Math.ceil((FLOOR_LEGACY_PAGES * PAGE) / HEADROOM);
/** Charges "3"'s floors, 13 and 20 pages exactly: what documents counted before charges "4" hold (tests' seams only). */
export const FLOOR_V3 = 13 * PAGE;
export const FLOOR_LEGACY_V3 = 20 * PAGE;
/** A legacy document's releases row, and its pair of fence rows: their hidden indexes double them (254 B and 258 B physical). */
export const LEGACY_ROW = 272;
/** A cell's bytes beside its record: its pointer, its length and its rowid (varints), an overflow pointer. */
const CELL = 12;
/**
 * A `batches` record's bytes beside its envelopes, body, blobs and text fields, at most: its header (a length and 11
 * serial types, ≤ 3 B each: 35), epoch and recv (≤ 8 each) and the chain (32).
 */
const BATCH_RECORD = 88;
/** A text column's serial type, in its record's header: the varint of 13 + 2 × its bytes (SQLite's file format §2.1). */
const textSerial = (n: number) => (13 + 2 * n < 0x80 ? 1 : 13 + 2 * n < 0x4000 ? 2 : 3);
/** The integers' widest payload: 8 bytes, for any value in the admitted safe-integer domain (2b r4 §2.1). */
const INT = 8;
/**
 * A record's bytes, at most (schema v3, LIMIT-36-2): its header (its size, one byte while the header is under 128 B,
 * as every record here is, and a serial type per column: 1 B for an integer, textSerial for a text) and its payload,
 * the texts' bytes and each integer at its widest (INT), whatever value it holds.
 */
const recordBytes = (texts: readonly number[], ints: number): number => 1 + ints + texts.reduce((n, t) => n + textSerial(t), 0) + INT * ints + texts.reduce((n, t) => n + t, 0);

/**
 * The bytes of the pages a record of `record` bytes takes in a table's
 * b-tree: its share of a leaf page (4,088 B for cells), as many to a page as
 * fit, and any overflow pages (4,092 B each) for what isn't kept in the leaf.
 * Non-decreasing in `record`, so a subset never costs more than the whole.
 */
export function pageShare(record: number): number {
  const maxLocal = PAGE - 35, minLocal = Math.floor(((PAGE - 12) * 32) / 255) - 23;
  let local = record, over = 0;
  if (record > maxLocal) {
    const k = minLocal + ((record - minLocal) % (PAGE - 4));
    local = k <= maxLocal ? k : minLocal;
    over = Math.ceil((record - local) / (PAGE - 4));
  }
  return over * PAGE + PAGE / Math.floor((PAGE - 8) / (local + CELL));
}
const covered = (logical: number, physical: number) => Math.max(logical, Math.ceil(physical / HEADROOM));

/** The documents' caps (r9 §5.7, first values): `do_bytes` and `total`. */
export const DOC_CAPS = {
  /** an LTI course document */
  course: { do_bytes: 24 << 20, total: 32 << 20 },
  /** one's own document (and the account's storage, sync-server §6.1) */
  own: { do_bytes: 128 << 20, total: 1 << 30 },
} as const;

/**
 * Fence rows per document (LIMIT-PR13-1): at most this many live `fenced`
 * rows and as many `session_fences` rows.  Their whole charge is a fixed
 * reserve, charged with the document at its creation (to the account, up
 * front) and kept while it lives, so a fence never needs room, never has to be
 * refused, and never moves the totals.  An admin-configurable default (the
 * account's limits, sync.doc_fence_rows), clamped to [min, max]; each document
 * keeps the value it was made with.  Past it, fencing fails closed (doc.ts).
 */
export const DOC_FENCE_ROWS = { default: 32, min: 8, max: 1024 } as const;
export const fenceRows = (configured: number | undefined): number =>
  Number.isSafeInteger(configured) ? Math.min(DOC_FENCE_ROWS.max, Math.max(DOC_FENCE_ROWS.min, configured as number)) : DOC_FENCE_ROWS.default;
/**
 * The documents ceiling C(L) (2b plan r4 §5.2): how far document writes may
 * take the claim past L, the account's storage_bytes (design §6.1):
 * max(L / 10, 50 MB).  William's decision (Oct 25, about 3:03 PM PDT: "Keep the
 * quota + 50 MB ceiling"), the rule as built.  One function, used wherever the
 * ceiling is: the account's raise now, the compaction workspace W (inside it)
 * from stage 2b-9.
 */
export const DOC_CEILING = { floor: 50_000_000 } as const;
/** C(L), for a limit L ≥ 0 (whole bytes; `floor` is the 50 MB, smaller in tests). */
export function docCeiling(L: number, floor: number = DOC_CEILING.floor): number {
  return Math.max(Math.floor(L / 10), floor);
}

/**
 * Snapshots kept per document, K (2b plan r4 §5, D-M2): a per-tier limit
 * (sync.snapshots_kept), clamped to [min, max].  The default is a DEV default
 * only: the numeric K per tier is William's decision, still to come.  Nothing
 * reads it before stage 2b-7 (snapshots); here it is parsed and clamped.
 */
export const SNAPSHOTS_KEPT = { default: 3, min: 2, max: 8 } as const;
export const snapshotsKept = (configured: number | undefined): number =>
  Number.isSafeInteger(configured) ? Math.min(SNAPSHOTS_KEPT.max, Math.max(SNAPSHOTS_KEPT.min, configured as number)) : SNAPSHOTS_KEPT.default;

/**
 * A document's effective caps (2b plan r4 §5): resolved by the account from
 * its current limits, each clamped to its hard range, and sent with the calls
 * that use them; the document clamps what it is given again, and never falls
 * back on a remembered default.  Each later stage adds its caps here.
 */
export interface DocCaps { fence_rows: number; snapshots_kept: number; claims_unused: number }
export const docCaps = (sync: { doc_fence_rows?: number; snapshots_kept?: number; claims_unused?: number } | undefined): DocCaps => ({
  fence_rows: fenceRows(sync?.doc_fence_rows),
  snapshots_kept: snapshotsKept(sync?.snapshots_kept),
  claims_unused: claimsUnused(sync?.claims_unused),
});

/**
 * Claims (r9 §5.8, 2b r4 §2.6 and §5): a writer's claimed-but-unused clients (next_cseq 1) on a document, at most
 * this many: an admin-configurable default (the account's limits, sync.claims_unused), clamped to [min, max].  Over
 * it a claim is refused with `limit`, and the device reuses an unused claim of its own.
 */
export const CLAIMS_UNUSED = { default: 16, min: 8, max: 64 } as const;
export const claimsUnused = (configured: number | undefined): number =>
  Number.isSafeInteger(configured) ? Math.min(CLAIMS_UNUSED.max, Math.max(CLAIMS_UNUSED.min, configured as number)) : CLAIMS_UNUSED.default;
/**
 * The fixed claim and fence bounds (r9 §5.8): claims a minute per writer per document, clients per epoch (claims
 * and a clear's root count), and fences a second per document per writer.  Not configurable.
 */
export const CLAIM_BOUNDS = { perMinute: 8, epochClients: 4096, fencesPerSecond: 1 } as const;

/** The reserve for `rows` fence rows of each kind (a legacy document's pairs cost more: LEGACY_ROW each). */
export const fenceReserve = (rows: number, legacy = false): number => rows * (legacy ? LEGACY_ROW : CHARGE.fenced + CHARGE.session_fences);
/** A document's fixed charge: its schema's floor and its fence reserve. */
export const fixedCharge = (rows: number, legacy = false): number => (legacy ? FLOOR_LEGACY : FLOOR) + fenceReserve(rows, legacy);

const te = new TextEncoder();
const bytes = (s: string) => te.encode(s).length;
const bad = (why: string) => new SyncError("invalid", `batch charge: ${why}`);

/** The envelopes of a batch as stored (their JSON), checked: refused, never charged, if they aren't a list of envelopes with ids. */
function envelopes(envsJson: string): { id: string }[] {
  let v: unknown;
  try {
    v = JSON.parse(envsJson);
  } catch {
    throw bad("the envelopes aren't JSON");
  }
  if (!Array.isArray(v) || v.length === 0) throw bad("a batch has at least one envelope");
  for (const e of v) if (!e || typeof e !== "object" || Array.isArray(e) || typeof (e as { id?: unknown }).id !== "string") throw bad("an envelope without an id");
  return v as { id: string }[];
}

/** The envelopes' charge: their JSON as stored, each envelope counted at least CHARGE.envelope bytes. */
export function envsCharge(envsJson: string): number {
  let n = bytes(envsJson);
  for (const e of envelopes(envsJson)) n += Math.max(0, CHARGE.envelope - bytes(JSON.stringify(e)));
  return n;
}

/** The bytes of a batch row's text fields as stored: its author, writer, device and admission. */
export const fieldsBytes = (w: { author: string; writer: string; device: string; admission?: string | null }): number =>
  bytes(w.author) + bytes(w.writer) + bytes(w.device) + (w.admission ? bytes(w.admission) : 0);

/**
 * A `batches` row: r9's 192 B + its envelopes as stored (each ≥ 64 B) + its
 * body + the 32 B chain, or its record's pages (pageShare) / HEADROOM if more.
 * Its record: the envelopes, the body, the blobs column (the envelopes'
 * blobs, once each), its text fields (`fields`, fieldsBytes) and BATCH_RECORD.
 */
export function batchRowCharge(envsJson: string, bodyLen: number, fields: number): number {
  if (!Number.isSafeInteger(bodyLen) || bodyLen < 0) throw bad("the body's length");
  if (!Number.isSafeInteger(fields) || fields < 0) throw bad("the fields' length");
  const logical = CHARGE.batch + envsCharge(envsJson) + bodyLen + CHARGE.chain;
  const blobs = [...new Set(envelopes(envsJson).flatMap((e) => { const b = (e as { blobs?: unknown }).blobs; return Array.isArray(b) ? b.map(String) : []; }))];
  const record = bytes(envsJson) + bodyLen + (blobs.length ? bytes(JSON.stringify(blobs)) : 0) + fields + BATCH_RECORD;
  return covered(logical, pageShare(record));
}

/**
 * A `ranges` row: r9's 160 B + its ids, each charged at least 16 B, or, if
 * more, its pages / HEADROOM: the record (the client, the first and last id,
 * the ids' JSON) and its two index entries ((client, first_cseq) and
 * (client, first_id)).
 */
export function rangeCharge(ids: readonly string[]): number {
  let logical = CHARGE.range;
  for (const id of ids) logical += Math.max(CHARGE.id, bytes(id));
  if (ids.length === 0) return logical;
  const client = bytes(clientOf(ids[0])), first = bytes(ids[0]);
  // (the row: client, first_id, last_id and the ids' JSON, and its integers epoch, first_cseq, last_cseq, seq; its
  // key's hidden index: client, and epoch, first_cseq, rowid; ranges_id: client, first_id, and epoch, rowid)
  const record = recordBytes([client, first, bytes(ids[ids.length - 1]), bytes(JSON.stringify(ids))], 4);
  return covered(logical, pageShare(record) + pageShare(recordBytes([client], 3)) + pageShare(recordBytes([client, first], 2)));
}

/**
 * A `clients` row (schema v3, 2b r4 §2.1): r9's 128 B, or, if more, its
 * record's page share / HEADROOM.  Its record: the client, the writer, the
 * last id and its four integers (recordBytes).  A legacy (rowid) document also keeps the
 * (epoch, client) key in a hidden index: its entry is added.  (Before v3 every
 * row was 128 B, which a long client id or device could exceed: up to 64
 * characters each, so a row's page share reached about 273 B.)
 */
export function clientsCharge(client: string, writer: string, lastId: string, legacy = false): number {
  // (a patch id is 11 characters, "_" and its client (protocol.ts's PATCH_ID): a row's last_id is always that long,
  // or empty while it's claimed and unused, which is charged as its first batch will leave it: 2b-3)
  if (lastId === "") lastId = "0".repeat(11) + "_" + client;
  // (the row: client, writer, last_id, and epoch, next_cseq, fgen, claimed_at; a legacy document's key index: client,
  // and epoch, rowid)
  const record = recordBytes([bytes(client), bytes(writer), bytes(lastId)], 4);
  return covered(CHARGE.clients, pageShare(record) + (legacy ? pageShare(recordBytes([bytes(client)], 2)) : 0));
}

/**
 * A `snapshots` row (2b r4 §3.3; r1 §2.2: 192 B): r1's figure, or, if more, its record's page share / HEADROOM.  Its
 * record: the 64-hex sha256 and its four integers (epoch, at_seq, bytes, recv); a legacy (rowid) document also keeps
 * its (epoch, at_seq) key in a hidden index.
 */
export function snapshotCharge(legacy = false): number {
  return covered(CHARGE.snapshots, pageShare(recordBytes([64], 4)) + (legacy ? pageShare(recordBytes([], 3)) : 0));
}
/**
 * The `snapshots` table's first pages (2b r4 §2.1, D-M3: made when first used), charged by the transaction that makes
 * it, and held by the account before it, / HEADROOM as every page here: 2 (its b-tree's root, and the schema's growth,
 * as Miniflare measured the table's first registration: +8,192 B on both schemas), and on a legacy document one more
 * for its key's hidden index.  The size fixture measures it, in Miniflare and on DEV (2b r4 §6).
 */
export const snapshotsTableCharge = (legacy = false): number => Math.ceil(((legacy ? 3 : 2) * PAGE) / HEADROOM);
/**
 * When a snapshot is taken (r1 §3.1, fixed, the protocol's): after at least `batches` batches or `bytes` bytes of
 * patches since the epoch's latest snapshot (or its start), and at most one an hour per document.
 */
export const SNAPSHOT_CADENCE = { batches: 500, bytes: 4 << 20, everyMs: 3_600_000 } as const;

/**
 * The v3 migration's shadow schema (LIMIT-36-1, CORR-36-REV-A-2): the first pages of the structures its first
 * transaction makes (clients_v3, with its key's index on a legacy document; ranges_v3 and its key's index; ranges_id),
 * 5 pages at most, / HEADROOM.  Charged in that transaction, before any row is copied, and kept after the cutover:
 * the old tables' pages stay in the file, free, until later writes reuse them.  Only documents made before v3 (DEV
 * and test documents) carry it.
 */
export const MIGRATE_SCHEMA_CHARGE = Math.ceil((5 * PAGE) / HEADROOM);

/**
 * The account's hold for a batch (sync-server §6.1, r9 §5.7): the most that
 * storing it can add to its document's charge.  That is its row, plus one
 * `ranges` row and one new `clients` row for each patchflow client in it
 * (clientsCharge, with `writer` and the client's last id in the batch; as a
 * legacy document's, the larger, since the account doesn't know the schema).
 * Computed from the envelopes as the document stores them (their JSON) and
 * the row's text fields (fieldsBytes); a resend stores a subset, so this is
 * never less than what is stored (each charge is non-decreasing in its row).
 * Malformed envelopes are refused (`invalid`): nothing is held for them.
 */
export function batchCharge(envsJson: string, bodyLen: number, fields: number, writer: string): number {
  let n = batchRowCharge(envsJson, bodyLen, fields);
  const byClient = new Map<string, string[]>();
  for (const e of envelopes(envsJson)) {
    const c = clientOf(e.id);
    byClient.set(c, [...(byClient.get(c) ?? []), e.id]);
  }
  for (const [c, ids] of byClient) n += rangeCharge(ids) + clientsCharge(c, writer, ids[ids.length - 1], true);
  return n;
}
